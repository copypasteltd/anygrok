import { randomUUID, generateKeyPairSync } from 'node:crypto';
import { expect, test } from 'vitest';
import type { DomainRecord, PlatformState } from '@anygrok/domain';
import { currentNormalizedProposalContext, admitSessionProposal, createNormalizedStoreUnit, replayAuthoritativeProposal, normalizedDigest, verifyRawEvidenceReceipt, type PlatformStore, type VerifierServiceOptions, type VerifiedCommandProposal } from '@anygrok/db';
import { validateNativeKeySources } from '../../../packages/db/src/native-key-source-validation.js';
import { keyDeliveryNormalizedFixture } from '../../../packages/db/tests/fixtures/key-delivery-normalized-fixture.js';
import { KeySecretDeliveryCoordinator, type KeySecretDeliverySourcePort } from './key-delivery-coordinator.js';
const secret = 'synthetic-one-time-delivery-fixture';
function harness() {
    const f = keyDeliveryNormalizedFixture(), input = f.requestDelivery(), keys = generateKeyPairSync('ed25519'), signer = { issuer: 'synthetic-verifier', keyId: 'synthetic-key', privateKey: keys.privateKey, publicKey: keys.publicKey };
    let live = structuredClone(f.state), inside = false, revision = 0, rejectApply = false, unknown = false, wrongReceipt = false, wrongAck = false, revokeBeforeApply = false;
    let serial: Promise<void> = Promise.resolve();
    let pendingReceipt: ReturnType<typeof f.consumption> | undefined;
    const contexts: string[] = [], sourceCalls: DomainRecord[] = [], persisted: string[] = [];
    const store: PlatformStore = { read: async () => structuredClone(live), close: async () => {}, async transaction(run) {
        const preceding = serial; let release!: () => void; serial = new Promise<void>(resolve => { release = resolve; }); await preceding;
        expect(inside).toBe(false); inside = true;
        try {
            const before = structuredClone(live), after = structuredClone(live), result = await run(after);
            if (normalizedDigest(after) === normalizedDigest(before)) return structuredClone(result);
            const context = currentNormalizedProposalContext(); expect(context).toBeDefined();
            contexts.push(context!.kind);
            const unit = createNormalizedStoreUnit(before, after, { environment: f.environment, expectedRevision: String(revision), issuedAt: context!.occurredAt, expiresAt: new Date(Date.parse(context!.occurredAt) + 30000).toISOString() });
            let proposal: VerifiedCommandProposal = { id: unit.id, environment: f.environment, expectedRevision: String(revision), expectedStateDigest: unit.stateDigest, kind: context!.kind, subjectId: context!.subjectId, actorSessionId: context!.actorSessionId, operationId: context!.operationId, input: context!.input, evidenceId: context!.evidenceId, evidenceIds: context!.evidenceIds, generatedIds: context!.generatedIds, occurredAt: context!.occurredAt, expiresAt: unit.expiresAt, ...(context!.nativeKeyMetadata ? { nativeKeyMetadata: context!.nativeKeyMetadata } : {}) };
            const options: VerifierServiceOptions = { environment: f.environment, serviceToken: 'synthetic-token', sessionHmacKey: 'synthetic-fixture-session-index', allowedSessionOrigins: { app: 'https://app.example.invalid', ops: 'https://ops.example.invalid' }, signer, nativeKeyPolicy: f.policy, trustedSourceIssuers: [], trustedCommandIssuers: [], readSnapshot: async () => ({ state: before, revision: String(revision) }), lookup: async id => f.rows.get(id), loadProposal: async () => proposal, persistProposal: async () => {}, transaction: async () => { throw Error('No real DB'); }, now: f.now };
            if (proposal.kind === 'key_delivery_claim') proposal = admitSessionProposal(before, proposal, context!.sessionProof, options, f.now());
            const replay = await replayAuthoritativeProposal(options, unit); expect(replay.after).toEqual(after);
            await validateNativeKeySources(before, after, f.environment, f.now(), options.lookup);
            if (proposal.kind === 'key_delivery_apply' && rejectApply) throw Error('Synthetic durable apply unavailable');
            live = structuredClone(after); revision++; return structuredClone(result);
        } finally { inside = false; release(); }
    } };
    const source: KeySecretDeliverySourcePort = { binding: { environment: f.environment, instance: f.instance, epoch: f.epoch }, async preflight() { expect(inside).toBe(false); expect(Object.values(live.operations).some(op => op.kind === 'key_secret_delivery' && op.status === 'running')).toBe(true); }, async deliver(body) {
        expect(inside).toBe(false); expect(Object.keys(body)).toEqual(['delivery_operation_id']); sourceCalls.push({ ...body });
        const independentlyRead = await store.read(), op = independentlyRead.operations[body.delivery_operation_id]!; expect(op).toMatchObject({ kind: 'key_secret_delivery', status: 'running', claim_fence: '1' }); expect(independentlyRead.operations[f.createId]!.key_secret_delivery_operation_id).toBe(body.delivery_operation_id);
        if (unknown) throw Error('Synthetic source consumed then disconnected');
        pendingReceipt = f.consumption(body.delivery_operation_id, independentlyRead, wrongReceipt ? { session_id: randomUUID() } : {});
        return { secret, receipt: pendingReceipt.envelope };
    }, async persistReceipt(receipt) { expect(inside).toBe(false); const e = verifyRawEvidenceReceipt(Buffer.from(receipt.raw_body_base64, 'base64'), receipt.signature, f.environment, [f.authority], f.now()); f.rows.set(e.id, e); persisted.push(e.id); if (revokeBeforeApply) Object.values(live.sessions)[0]!.revokedAt = f.now(); return wrongAck ? { ...e, payloadDigest: normalizedDigest('wrong') } : e; } };
    const options = { store, source, authorities: [f.authority], environment: f.environment, now: f.now };
    return { ...f, input, store, source, contexts, sourceCalls, persisted, options, coordinator: new KeySecretDeliveryCoordinator(options), state: () => live, revoke: () => { Object.values(live.sessions)[0]!.revokedAt = f.now(); }, setUnknown: () => { unknown = true; }, setWrongReceipt: () => { wrongReceipt = true; }, setWrongAck: () => { wrongAck = true; }, setRejectApply: () => { rejectApply = true; }, setRevokeBeforeApply: () => { revokeBeforeApply = true; } };
}
test('coordinator commits the real claim before source POST and exact signed consumption before first response', async () => {
    const h = harness(), result = await h.coordinator.execute('deliverKeySecret', h.actor, h.input, h.proof);
    expect(result).toMatchObject({ status: 200, body: { key_ref_id: h.ids.key, secret }, headers: { 'Cache-Control': 'no-store' } });
    expect(h.contexts).toEqual(['key_delivery_claim', 'key_delivery_apply']); expect(h.sourceCalls).toHaveLength(1); expect(h.persisted).toHaveLength(1);
    expect(JSON.stringify(h.state())).not.toContain(secret); expect(JSON.stringify(h.state().audit)).not.toContain(secret); expect(JSON.stringify(h.state().idempotency)).not.toContain(secret);
    const delivery = Object.values(h.state().operations).find(op => op.kind === 'key_secret_delivery')!; expect(delivery).toMatchObject({ status: 'succeeded', remote_effect: 'none' }); expect(delivery.browser_received_at).toBeUndefined(); expect(h.state().keys[h.ids.key]!.delivered_at).toBeUndefined();
});
test('concurrent duplicate and restart never call source again or replay the response plaintext', async () => {
    const h = harness(), concurrent = await Promise.all([h.coordinator.execute('deliverKeySecret', h.actor, h.input, h.proof), h.coordinator.execute('deliverKeySecret', h.actor, h.input, h.proof)]);
    expect(concurrent.map(r => r!.status).sort()).toEqual([200, 202]); expect(concurrent.filter(r => JSON.stringify(r).includes(secret))).toHaveLength(1);
    const duplicate = await h.coordinator.execute('deliverKeySecret', h.actor, h.input, h.proof), restarted = new KeySecretDeliveryCoordinator(h.options), replay = await restarted.execute('deliverKeySecret', h.actor, h.input, h.proof);
    expect(duplicate?.status).toBe(202); expect(replay?.status).toBe(202); expect(JSON.stringify([duplicate, replay])).not.toContain(secret); expect(h.sourceCalls).toHaveLength(1);
});
test('coordinator requires the independent source port and signed public authorities', () => {
    const h = harness(); expect(() => new KeySecretDeliveryCoordinator({ ...h.options, source: undefined! })).toThrow('KEY_DELIVERY_INDEPENDENT_SOURCE_REQUIRED'); expect(() => new KeySecretDeliveryCoordinator({ ...h.options, authorities: [] })).toThrow('KEY_DELIVERY_INDEPENDENT_SOURCE_REQUIRED');
});
test('missing or invalid real session proof never commits claim or calls source', async () => {
    const h = harness(), before = structuredClone(h.state()); await expect(h.coordinator.execute('deliverKeySecret', h.actor, h.input)).rejects.toThrow('KEY_DELIVERY_SESSION_PROOF_REQUIRED');
    await expect(h.coordinator.execute('deliverKeySecret', h.actor, h.input, { ...h.proof, csrfToken: 'wrong' })).rejects.toThrow('PROPOSAL_SESSION_CSRF_OR_ORIGIN_REJECTED'); expect(h.sourceCalls).toHaveLength(0); expect(h.state()).toEqual(before);
});
test('wrong original session and revoked owner fail before source I/O', async () => {
    const h = harness(); await expect(h.coordinator.execute('deliverKeySecret', { ...h.actor, sessionId: randomUUID() }, h.input, h.proof)).rejects.toThrow(); h.revoke(); await expect(h.coordinator.execute('deliverKeySecret', h.actor, h.input, h.proof)).rejects.toThrow(); expect(h.sourceCalls).toHaveLength(0);
});
test('unknown source consumption holds permanently and restart returns no secret without a second POST', async () => {
    const h = harness(); h.setUnknown(); const result = await h.coordinator.execute('deliverKeySecret', h.actor, h.input, h.proof); expect(result?.status).toBe(202); expect(h.contexts).toEqual(['key_delivery_claim', 'key_delivery_hold']); const restarted = new KeySecretDeliveryCoordinator(h.options); expect((await restarted.execute('deliverKeySecret', h.actor, h.input, h.proof))?.status).toBe(202); expect(h.sourceCalls).toHaveLength(1); expect(JSON.stringify(result)).not.toContain(secret);
});
test('wrong signed source scope or registry ACK discards plaintext and fences further POST', async () => {
    for (const setup of [(h: ReturnType<typeof harness>) => h.setWrongReceipt(), (h: ReturnType<typeof harness>) => h.setWrongAck()]) { const h = harness(); setup(h); const result = await h.coordinator.execute('deliverKeySecret', h.actor, h.input, h.proof); expect(result?.status).toBe(202); expect(JSON.stringify(result)).not.toContain(secret); await h.coordinator.execute('deliverKeySecret', h.actor, h.input, h.proof); expect(h.sourceCalls).toHaveLength(1); expect(Object.values(h.state().operations).find(op => op.kind === 'key_secret_delivery')?.status).toBe('result_unknown'); }
});
test('durable apply failure or current revocation after consumption discards plaintext and never retries source', async () => {
    for (const setup of [(h: ReturnType<typeof harness>) => h.setRejectApply(), (h: ReturnType<typeof harness>) => h.setRevokeBeforeApply()]) { const h = harness(); setup(h); const result = await h.coordinator.execute('deliverKeySecret', h.actor, h.input, h.proof); expect(result?.status).toBe(202); expect(JSON.stringify(result)).not.toContain(secret); expect(h.persisted).toHaveLength(1); expect(h.sourceCalls).toHaveLength(1); const restarted = new KeySecretDeliveryCoordinator(h.options); try { const again = await restarted.execute('deliverKeySecret', h.actor, h.input, h.proof); expect(JSON.stringify(again)).not.toContain(secret); } catch { /* Revoked sessions remain denied. */ } expect(h.sourceCalls).toHaveLength(1); }
});
