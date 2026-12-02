import { randomUUID, generateKeyPairSync } from 'node:crypto';
import { expect, test } from 'vitest';
import { beginKeyRotation, commandDigest, claimNativeKeyRotationChild, advanceKeyRotation, type EngineInput, type PlatformState } from '@anygrok/domain';
import { rotationFixture } from '../tests/fixtures/key-rotation-fixture.js';
import { keyDeliveryNormalizedFixture } from '../tests/fixtures/key-delivery-normalized-fixture.js';
import { replayKeyRotationProposal, requireKeyRotationSources, validateKeyRotationSources, type KeyRotationProposal } from './key-rotation-replay.js';
import { normalizedDigest } from './normalized-validation.js';
import { admitSessionProposal } from './normalized-session-admission.js';
import { createNormalizedStoreUnit } from './normalized-plan.js';
import { replayAuthoritativeProposal, type VerifiedCommandProposal, type VerifierServiceOptions } from './normalized-verifier-service.js';
import { VerifierPersistencePort, signNormalizedUnit } from './normalized-unit.js';
import type { RelationalTransaction } from './relational.js';

function proposal(f: ReturnType<typeof rotationFixture>): KeyRotationProposal { return { kind: 'key_rotation_claim', subjectId: f.parentId, actorSessionId: f.actor.sessionId!, operationId: 'rotateKey', input: f.input, evidenceId: null, evidenceIds: [], generatedIds: [], occurredAt: f.now(), rotationMetadata: { newKeyRefId: f.newKeyId, childIds: f.childIds } }; }
test('signed current-session rotation claim survives real authoritative proposal replay and normalized persistence', async () => {
    const f = keyDeliveryNormalizedFixture(), id = randomUUID(), newKeyId = randomUUID(), step = randomUUID(), childIds = { expire_old: randomUUID(), create: randomUUID(), revoke_old: randomUUID(), revoke_new: randomUUID() };
    const input: EngineInput = { params: { id: f.ids.key }, query: {}, body: { overlap_policy: 'revoke_old_after_new' }, headers: { 'idempotency-key': randomUUID(), 'if-match': String(f.state.keys[f.ids.key]!.revision), 'x-step-up-id': step } };
    f.state.stepUps[step] = { ceremony_id: step, user_id: f.ids.user, session_id: f.ids.session, audience: 'app', credential_id: f.ids.authenticator, action: 'rotateKey', target_id: f.ids.key, intent_digest: commandDigest('rotateKey', input), challenge_hash: normalizedDigest('synthetic-rotation'), verified_at: f.now(), expires_at: '2026-12-02T12:20:00.000Z', verified: true, simulation: false, consumed_at: null, policy_version: 'policy-1' };
    const before = structuredClone(f.state), policy = { native: f.policy };
    beginKeyRotation(f.state, f.deps, f.actor, { input, operationUuid: id, newKeyRefUuid: newKeyId, childOperationIds: childIds, policy });
    const unit = createNormalizedStoreUnit(before, f.state, { environment: f.environment, expectedRevision: '0', issuedAt: f.now(), expiresAt: new Date(Date.parse(f.now()) + 30000).toISOString() });
    const keys = generateKeyPairSync('ed25519'), signer = { issuer: 'synthetic-unit', keyId: 'unit-1', privateKey: keys.privateKey, publicKey: keys.publicKey }, sql: string[] = [];
    let p: VerifiedCommandProposal = { id: unit.id, environment: f.environment, expectedRevision: '0', expectedStateDigest: unit.stateDigest, kind: 'key_rotation_claim', subjectId: id, actorSessionId: f.ids.session, operationId: 'rotateKey', input, evidenceId: null, evidenceIds: [], generatedIds: [], occurredAt: f.now(), expiresAt: unit.expiresAt, rotationMetadata: { newKeyRefId: newKeyId, childIds } };
    const tx: RelationalTransaction = { async $executeRaw(q) { sql.push(q.join('?')); return 1; }, async $queryRaw<T>() { return [{ state_digest: unit.stateDigest.slice(7), unit_digest: unit.digest.slice(7) }] as T; } };
    const options: VerifierServiceOptions = { environment: f.environment, serviceToken: 'synthetic-verifier', sessionHmacKey: 'synthetic-fixture-session-index', allowedSessionOrigins: { app: f.proof.origin, ops: 'https://ops.example.invalid' }, nativeKeyPolicy: f.policy, keyRotationPolicy: policy, signer, trustedSourceIssuers: [], trustedCommandIssuers: [], transaction: async fn => fn(tx), readSnapshot: async () => ({ state: structuredClone(before), revision: '0' }), lookup: async eid => f.rows.get(eid), loadProposal: async () => p, persistProposal: async () => {}, now: f.now };
    p = admitSessionProposal(before, p, f.proof, options, f.now());
    expect((await replayAuthoritativeProposal(options, unit)).after).toEqual(f.state);
    await new VerifierPersistencePort(tx, [{ issuer: signer.issuer, keyId: signer.keyId, environment: f.environment, publicKey: signer.publicKey }], f.environment, options.lookup, u => replayAuthoritativeProposal(options, u)).persist(signNormalizedUnit(unit, signer));
    expect(sql.filter(s => s.includes('INSERT INTO anygrok_business.normalized_prepared_units'))).toHaveLength(1);
    expect(unit.changes.filter(c => c.table === 'native_operations').map(c => c.row.id)).not.toContain(id);
    const unsigned = { ...p }; delete unsigned.admission; p = unsigned; await expect(replayAuthoritativeProposal(options, unit)).rejects.toThrow();
});
test('typed claim replay independently resolves old source and rejects caller-chosen stage after-state', async () => {
    const f = rotationFixture(), p = proposal(f), before = structuredClone(f.state);
    await replayKeyRotationProposal(f.state, p, f.deps, f.actor, f.policy, async id => f.rows.get(id), f.now());
    expect(f.state.operations[f.parentId]!.stage).toBe('create_required');
    f.rows.delete(String(before.keys[f.kid]!.evidence_id));
    await expect(replayKeyRotationProposal(before, p, f.deps, f.actor, f.policy, async id => f.rows.get(id), f.now())).rejects.toThrow();
    const { rotationMetadata: _metadata, ...internal } = p;
    await expect(replayKeyRotationProposal(f.state, { ...internal, kind: 'key_rotation_advance', actorSessionId: null, operationId: null, input: { params: {}, query: {}, headers: {}, body: { stage: 'complete' } } }, f.deps, null, f.policy, async id => f.rows.get(id), f.now())).rejects.toThrow();
});
test('exact parent validation rejects grant, index, fence, forged completion and old-key writes', async () => {
    const f = rotationFixture(), before = structuredClone(f.state); f.claim();
    await expect(validateKeyRotationSources(before, f.state, 'synthetic', f.now(), async id => f.rows.get(id))).resolves.toBeDefined();
    const mutations = [(s: PlatformState) => { s.stepUps[f.input.headers['x-step-up-id']!]!.consumed_at = null; }, (s: PlatformState) => { s.operations[f.parentId]!.claim_fence = '2'; }, (s: PlatformState) => { s.operations[f.parentId]!.stage = 'complete'; s.operations[f.parentId]!.status = 'succeeded'; }, (s: PlatformState) => { Object.values(s.idempotency).find(i => i.namespace === 'key-rotation')!.permanent = false; }, (s: PlatformState) => { s.keys[f.kid]!.state = 'revoked'; }];
    for (const mutate of mutations) { const after = structuredClone(f.state); mutate(after); await expect(validateKeyRotationSources(before, after, 'synthetic', f.now(), async id => f.rows.get(id))).rejects.toThrow(); }
    const removed = structuredClone(f.state); delete removed.operations[f.parentId]; await expect(validateKeyRotationSources(f.state, removed, 'synthetic', f.now(), async id => f.rows.get(id))).rejects.toThrow();
});
test('child typed replay derives only original IDs and source-gates subsequent stage advancement', async () => {
    const f = rotationFixture(); f.claim(); const before = structuredClone(f.state);
    const p: KeyRotationProposal = { kind: 'key_rotation_child', subjectId: f.childIds.create, actorSessionId: null, operationId: null, input: null, evidenceId: null, evidenceIds: [], generatedIds: [], occurredAt: f.now(), rotationMetadata: { parentId: f.parentId, stage: 'create' } };
    const replay = structuredClone(before); await replayKeyRotationProposal(replay, p, f.deps, null, f.policy, async id => f.rows.get(id), f.now());
    claimNativeKeyRotationChild(f.state, f.deps, f.parentId, 'create'); expect(replay).toEqual(f.state);
    await expect(replayKeyRotationProposal(structuredClone(before), { ...p, subjectId: randomUUID() }, f.deps, null, f.policy, async id => f.rows.get(id), f.now())).rejects.toThrow();
    f.finishChild('create'); const advanceBefore = structuredClone(f.state); advanceKeyRotation(f.state, f.deps, f.parentId);
    await expect(validateKeyRotationSources(advanceBefore, f.state, 'synthetic', f.now(), async id => f.rows.get(id))).resolves.toBeDefined();
    f.rows.delete(String(f.state.operations[f.childIds.create]!.native_create_receipt_evidence_id));
    await expect(requireKeyRotationSources(advanceBefore, f.parentId, 'synthetic', f.now(), async id => f.rows.get(id))).rejects.toThrow();
});
