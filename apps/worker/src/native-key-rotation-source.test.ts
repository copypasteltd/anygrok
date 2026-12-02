import { generateKeyPairSync } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';
import { claimNativeKeyRotationChild, nativeKeyDispatchPlan, type DomainRecord } from '@anygrok/domain';
import { normalizedDigest } from '@anygrok/db';
import { NativeSub2ApiClient, MemorySingleDispatchStore, type RuntimeBinding, type FileKeySecretStore } from '@anygrok/sub2api-adapter';
import { rotationFixture } from '../../../packages/db/tests/fixtures/key-rotation-fixture.js';
import { NativeKeyCreateExecutor, type NativeKeyCreateExecutorOptions, type FileNativeKeyCreateReceiptStore } from './native-key-create-executor.js';
import { NativeKeyOriginalExecutor } from './native-key-original-executor.js';
import type { NativeKeyCaptureJournal } from './native-key-capture-journal.js';
const resources: { close(): unknown }[] = [];
afterEach(() => { for (const r of resources.splice(0)) r.close(); vi.restoreAllMocks(); });
function setup() {
    const f = rotationFixture(), pair = generateKeyPairSync('ed25519'), p = f.policy.native;
    const snapshot: DomainRecord = { write_identity: p.writeIdentity as unknown as DomainRecord, groups: p.groups as unknown as DomainRecord, access_profiles: p.accessProfiles as unknown as DomainRecord, key_fields: [...(p.keyFields ?? [])] };
    const policyProof = f.proof('native_key_policy', p.writeIdentity.instance, normalizedDigest(snapshot), snapshot);
    // The independent registry authenticates this exact synthetic policy capture, with real digest/raw-byte identity.
    f.register(policyProof); f.policy.native = { ...p, evidenceRef: policyProof.id };
    f.claim(); claimNativeKeyRotationChild(f.state, f.deps, f.parentId, 'create');
    expect(nativeKeyDispatchPlan(f.state, f.deps, f.childIds.create).operation_id).toBe(f.childIds.create);
    const binding: RuntimeBinding = { profile: 'bff', environment: 'synthetic', instance: 'native-a', epoch: '1', native_commit: 'a'.repeat(40), native_artifact_sha256: p.writeIdentity.contractDigest.slice(7), config_sha256: 'c'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1' };
    const posts = vi.fn(async () => { throw Error('NATIVE_POST_FORBIDDEN'); }), persist = vi.fn(async () => { throw Error('SOURCE_PERSIST_FORBIDDEN'); });
    const policy = f.policy.native, persistence = { environment: 'synthetic', capabilityKinds: ['native_key_create_receipt'], persistOriginalReceipt: persist };
    const signer = { issuer: 'synthetic-isolated-source', keyId: 'source-1', privateKey: pair.privateKey };
    const lookupEvidence = async (id: string) => f.rows.has(id) ? structuredClone(f.state.evidenceRecords[id]) : undefined;
    const readSnapshot = async () => structuredClone(f.state);
    const client = new NativeSub2ApiClient({ profile: 'bff', baseURL: 'https://native.rotation.invalid', dispatchStore: new MemorySingleDispatchStore() }, posts); resources.push(client);
    const journal = { reserve: vi.fn(async () => { throw Error('JOURNAL_RESERVATION_FORBIDDEN'); }), load: async () => undefined, close() {} } as unknown as NativeKeyCaptureJournal;
    const original = new NativeKeyOriginalExecutor({ binding, policy, client, readSnapshot, lookupEvidence, resolveUserSession: async () => 'synthetic-delegation', journal, signer, persistence, now: f.now }); resources.push(original);
    const options: NativeKeyCreateExecutorOptions = { binding, policy, capabilities: { binding, scopes: ['native.user.delegate', 'native.key.write'], manifestDigest: 'd'.repeat(64), expiresAt: '2026-12-03T00:00:00.000Z' }, nativeBaseURL: 'https://native.rotation.invalid', registryEndpoint: 'https://registry.rotation.invalid/evidence-receipt', quarantineGroupId: '301',
        secretStore: { ready: async () => true } as unknown as FileKeySecretStore, receipts: { ready: async () => true, load: async () => undefined } as unknown as FileNativeKeyCreateReceiptStore, readSnapshot, lookupEvidence, delegation: { ready: async () => true, readCredential: async () => { throw Error('DELEGATION_FORBIDDEN'); } }, signer, persistence, probeRegistry: async () => {}, now: f.now, fetcher: posts };
    const captured = new NativeKeyCreateExecutor(options); resources.push(captured);
    return { ...f, posts, persist, original, captured };
}
test('U05 isolated original source rejects revoked real parent grant and intent-stage substitution before native POST', async () => {
    for (const corrupt of ['grant', 'stage']) { const f = setup(); await f.original.preflight();
        if (corrupt === 'grant') f.state.stepUps[f.input.headers['x-step-up-id']!]!.revoked_at = f.now();
        else (f.state.operations[f.childIds.create]!.intent as DomainRecord).rotation_stage = 'revoke_old';
        expect((await f.original.execute(f.childIds.create)).status).toBe('result_unknown'); expect(f.posts).not.toHaveBeenCalled(); expect(f.persist).not.toHaveBeenCalled();
    }
});
test('U05 isolated captured-create source rejects revoked real parent grant and intent-stage substitution before native POST', async () => {
    for (const corrupt of ['grant', 'stage']) { const f = setup(); await f.captured.preflight();
        if (corrupt === 'grant') f.state.stepUps[f.input.headers['x-step-up-id']!]!.revoked_at = f.now();
        else (f.state.operations[f.childIds.create]!.intent as DomainRecord).rotation_stage = 'revoke_old';
        expect((await f.captured.execute(f.childIds.create))).toMatchObject({ status: 'result_unknown' }); expect(f.posts).not.toHaveBeenCalled(); expect(f.persist).not.toHaveBeenCalled();
    }
});
