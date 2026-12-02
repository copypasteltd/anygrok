import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type DomainRecord, type PlatformState } from '@anygrok/domain';
import { currentNormalizedProposalContext, normalizedDigest, type PlatformStore, type TrustedNormalizedEvidence } from '@anygrok/db';
import type { NativeSub2Api, NativeKey, RuntimeBinding } from '@anygrok/sub2api-adapter';
import { rotationFixture } from '../../../packages/db/tests/fixtures/key-rotation-fixture.js';
import { NativeKeyCoordinator } from './native-key-coordinator.js';
import { KeyRotationCoordinator, type NativeKeyRotationChildPort } from './key-rotation-coordinator.js';
import type { NativeKeyCreatePort } from './native-key-create-runtime.js';
import type { NativeKeyEvidencePort } from './native-key-evidence-runtime.js';
let fetchGuard: { mock: { calls: unknown[][] } };
beforeEach(() => { fetchGuard = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('REAL_NETWORK_FORBIDDEN')); });
afterEach(() => { expect(fetchGuard).not.toHaveBeenCalled(); vi.restoreAllMocks(); });
function setup(mode: 'ok' | 'lost-ack' | 'childfail' | 'revokeunknown' = 'ok', overlap = false) {
    const f = rotationFixture({ overlap }), contexts: string[] = [], calls: string[] = [], captures = new Map<string, TrustedNormalizedEvidence>();
    const store: PlatformStore = { async read() { return structuredClone(f.state); }, async transaction<T>(fn: (state: PlatformState) => T | Promise<T>) { const draft = structuredClone(f.state), result = await fn(draft); contexts.push(currentNormalizedProposalContext()?.kind ?? 'missing'); Object.assign(f.state, draft); return structuredClone(result); }, async close() {} };
    const ns = f.policy.native.writeIdentity, binding: RuntimeBinding = { profile: 'bff', environment: 'synthetic', instance: 'native-a', epoch: '1', native_commit: 'a'.repeat(40), native_artifact_sha256: ns.contractDigest.slice(7), config_sha256: 'c'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1' };
    const native = new Map<string, NativeKey>();
    native.set('88', { id: '88', userId: '12', groupId: String(f.state.keys[f.kid]!.native_group_ref), name: String(f.state.keys[f.kid]!.native_name), prefix: '[redacted]', status: 'active', expiresAt: null, ipAllowlist: [] } as NativeKey);
    const client = { async listKeys() { calls.push('inventory'); return { effectState: 'none', evidenceRef: 'native-response-sha256:' + normalizedDigest([...native.values()]).slice(7), data: { items: [...native.values()], total: String(native.size), page: '1', pages: '1', pageSize: '100' } }; }, async createKey() { throw Error('BFF_DIRECT_CREATE_FORBIDDEN'); }, async revokeKey(_session: string, id: string) { calls.push('revoke:' + id); if (mode !== 'revokeunknown') native.get(id)!.status = 'inactive'; return { effectState: mode === 'revokeunknown' ? 'unknown' : 'confirmed' }; } } as unknown as NativeSub2Api;
    const source: NativeKeyCreatePort = { supportsCreate: true, binding, async preflight() {}, async execute(id) {
        calls.push('source-nativecreate:' + id); const op = f.state.operations[id]!, p = op.fixed_plan as DomainRecord;
        expect(op.rotation_parent_operation_id).toBe(f.parentId); expect(f.state.operations[f.parentId]!.stage).toBe('create_required');
        if (mode === 'childfail') return undefined;
        native.set('89', { id: '89', userId: '12', groupId: String(p.expected_group), name: String(p.native_name), prefix: '[redacted]', status: 'active', expiresAt: null, ipAllowlist: [] } as NativeKey);
        const proof = f.proof('native_key_create_receipt', id, String(op.intent_digest), { operation_id: id, consumer_id: f.actor.consumerId!, native_user_id: '12', native_key_id: '89', group_id: p.expected_group!, marker: p.native_name!, command_digest: normalizedDigest(p), dispatch_id: id });
        captures.set(id, proof); f.rows.set(proof.id, proof); return mode === 'lost-ack' ? undefined : proof;
    }, async lookupOriginal(id) { calls.push('original-query:' + id); return captures.get(id); } };
    const evidence: NativeKeyEvidencePort = { binding, supportsCreate: false, async preflight() {}, async attest(input) {
        calls.push('independent-readback:' + input.subject_id); const proof = f.proof(input.kind, input.subject_id, input.target_digest, input.payload, { id: input.evidence_id!, sourceRef: input.source_ref, issuedAt: input.issued_at, expiresAt: input.expires_at }); f.rows.set(proof.id, proof); return proof;
    } };
    const nativeCoordinator = new NativeKeyCoordinator({ store, client, policy: f.policy.native, evidence, createSource: source, resolveUserSession: async () => 'synthetic-delegated-session', now: f.now });
    const ids = [f.parentId, f.newKeyId, f.childIds.expire_old, f.childIds.create, f.childIds.revoke_old, f.childIds.revoke_new];
    const options = { store, native: nativeCoordinator, policy: f.policy, environment: 'synthetic', now: f.now, id: () => ids.shift() ?? randomUUID() };
    const coordinator = new KeyRotationCoordinator(options), proof = { token: 'SYNTHETIC_ONLY_NOT_VALID_ROTATION_SESSION', csrfToken: 'synthetic-csrf', origin: 'https://app.example.invalid' };
    return { ...f, contexts, calls, coordinator, nativeCoordinator, options, proof, run: () => coordinator.execute('rotateKey', f.actor, f.input, proof), native };
}
test('actual native coordinator makes one isolated captured create, then revokes only after independent consumption', async () => {
    const f = setup(); await f.run();
    expect(f.calls.filter(c => c.startsWith('source-nativecreate:'))).toHaveLength(1); expect(f.calls.filter(c => c.startsWith('revoke:'))).toEqual([]);
    expect(f.state.operations[f.parentId]!.stage).toBe('consumption_required'); expect(f.contexts).toContain('key_rotation_child'); expect(f.contexts).not.toContain('missing');
    f.consume(); await f.coordinator.reconcilePending();
    expect(f.state.operations[f.parentId]).toMatchObject({ status: 'succeeded', stage: 'complete' }); expect(f.calls.filter(c => c.startsWith('revoke:'))).toEqual(['revoke:88']);
    expect(f.calls.filter(c => c.startsWith('source-nativecreate:'))).toHaveLength(1); expect(f.state.keys[f.newKeyId]!.state).toBe('active');
    expect(f.state.operations[f.parentId]!.browser_received_at).toBeUndefined();
});
test('lost create ACK recovers exclusively original capture; child failure never produces replacement create', async () => {
    for (const mode of ['lost-ack', 'childfail'] as const) { const f = setup(mode); await f.run(); expect(f.state.operations[f.parentId]!.status).toBe('result_unknown');
        await f.coordinator.reconcilePending(); await f.run(); expect(f.calls.filter(c => c.startsWith('source-nativecreate:'))).toHaveLength(1); expect(f.calls.some(c => c.startsWith('original-query:'))).toBe(true);
        expect((f.state.operations[f.parentId]!.intent as DomainRecord).child_operation_ids).toEqual(f.childIds);
        expect(f.state.operations[f.parentId]!.stage).toBe(mode === 'lost-ack' ? 'consumption_required' : 'create_required');
        expect(f.calls.filter(c => c.startsWith('revoke:'))).toEqual([]);
    }
});
test('revoke unknown retains parent hold and original revoke fence, never a second write', async () => {
    const f = setup('revokeunknown'); await f.run(); f.consume(); await f.coordinator.reconcilePending();
    expect(f.state.operations[f.parentId]).toMatchObject({ status: 'result_unknown', stage: 'revoke_required', manual_hold: true });
    await f.coordinator.reconcilePending(); expect(f.calls.filter(c => c.startsWith('revoke:'))).toEqual(['revoke:88']); expect(f.calls.filter(c => c.startsWith('source-nativecreate:'))).toHaveLength(1);
    expect(f.state.operations[f.childIds.revoke_old]!.send_fence).toBe('1'); expect(f.state.keys[f.newKeyId]!.state).toBe('active');
});
test('absent actual captured ports fail closed and unverified nonzero expiry holds before create', async () => {
    const f = setup('ok', true); expect(() => new KeyRotationCoordinator({ ...f.options, native: {} as NativeKeyRotationChildPort })).toThrow('KEY_ROTATION_CAPTURED_NATIVE_PORT_REQUIRED');
    await f.run(); expect(f.state.operations[f.parentId]).toMatchObject({ status: 'result_unknown', stage: 'expiry_required', manual_hold: true });
    expect(f.calls.filter(c => c.startsWith('source-nativecreate:') || c.startsWith('revoke:'))).toEqual([]); expect(f.state.operations[f.childIds.create]).toBeUndefined();
});
