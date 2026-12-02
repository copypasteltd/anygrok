import { randomUUID, generateKeyPairSync } from 'node:crypto';
import { expect, test } from 'vitest';
import { beginKeySecretDelivery, applyKeySecretDelivery, holdKeySecretDelivery, type PlatformState } from '@anygrok/domain';
import { admitSessionProposal } from '../src/normalized-session-admission.js';
import { createNormalizedStoreUnit } from '../src/normalized-plan.js';
import { replayAuthoritativeProposal, type VerifiedCommandProposal, type VerifierServiceOptions } from '../src/normalized-verifier-service.js';
import { VerifierPersistencePort, signNormalizedUnit } from '../src/normalized-unit.js';
import { validateNativeKeySources } from '../src/native-key-source-validation.js';
import { keyDeliveryNormalizedFixture } from './fixtures/key-delivery-normalized-fixture.js';
import type { RelationalTransaction } from '../src/relational.js';
function setup(f: ReturnType<typeof keyDeliveryNormalizedFixture>, before: PlatformState, after: PlatformState, kind: VerifiedCommandProposal['kind'], subjectId: string, input: VerifiedCommandProposal['input'], eid: string | null) {
    const unit = createNormalizedStoreUnit(before, after, { environment: f.environment, expectedRevision: '0', issuedAt: f.now(), expiresAt: new Date(Date.parse(f.now()) + 30000).toISOString() });
    const keys = generateKeyPairSync('ed25519'), signer = { issuer: 'synthetic-verifier', keyId: 'synthetic-verifier-key', publicKey: keys.publicKey, privateKey: keys.privateKey };
    let proposal: VerifiedCommandProposal = { id: unit.id, environment: f.environment, expectedRevision: '0', expectedStateDigest: unit.stateDigest, kind, subjectId, actorSessionId: kind === 'key_delivery_claim' ? f.ids.session : null, operationId: kind === 'key_delivery_claim' ? 'deliverKeySecret' : null, input, evidenceId: eid, evidenceIds: eid ? [eid] : [], generatedIds: [], occurredAt: f.now(), expiresAt: unit.expiresAt, ...(kind === 'key_delivery_claim' ? { nativeKeyMetadata: { keyRefId: f.ids.key } } : {}) };
    const stored = new Map<string, { unit_digest: string; state_digest: string }>(), sql: string[] = [];
    const tx: RelationalTransaction = { async $executeRaw(q, ...values) { const text = q.join('?'); sql.push(text); if (text.includes('INSERT INTO anygrok_business.normalized_prepared_units')) stored.set(String(values[0]), { state_digest: String(values[3]), unit_digest: String(values[4]) }); return 1; }, async $queryRaw<T>(q: TemplateStringsArray, ...values: unknown[]): Promise<T> { const text = q.join('?'); sql.push(text); if (text.includes('SELECT unit_digest,state_digest')) return [stored.get(String(values[0]))].filter(Boolean) as T; throw Error('Unexpected synthetic SQL'); } };
    const options: VerifierServiceOptions = { environment: f.environment, serviceToken: 'synthetic-verifier-token', sessionHmacKey: 'synthetic-fixture-session-index', allowedSessionOrigins: { app: 'https://app.example.invalid', ops: 'https://ops.example.invalid' }, nativeKeyPolicy: f.policy, signer, trustedSourceIssuers: [], trustedCommandIssuers: [], transaction: async fn => fn(tx), readSnapshot: async () => ({ state: structuredClone(before), revision: '0' }), lookup: async id => f.rows.get(id), loadProposal: async () => structuredClone(proposal), persistProposal: async () => {}, now: f.now };
    if (kind === 'key_delivery_claim') proposal = admitSessionProposal(before, proposal, f.proof, options, f.now());
    const persist = () => new VerifierPersistencePort(tx, [{ issuer: signer.issuer, keyId: signer.keyId, environment: f.environment, publicKey: signer.publicKey }], f.environment, options.lookup, u => replayAuthoritativeProposal(options, u)).persist(signNormalizedUnit(unit, signer));
    return { unit, options, persist, sql, getProposal: () => proposal, setProposal: (p: VerifiedCommandProposal) => { proposal = p; } };
}
test('delivery claim survives real session admission, complete unit remap and independent verifier persistence', async () => {
    const f = keyDeliveryNormalizedFixture(), input = f.requestDelivery(), before = structuredClone(f.state), id = randomUUID();
    beginKeySecretDelivery(f.state, f.deps, f.actor, { input, operationUuid: id, readyEvidenceId: f.readyId });
    const a = setup(f, before, f.state, 'key_delivery_claim', id, input, f.readyId);
    expect((await replayAuthoritativeProposal(a.options, a.unit)).after).toEqual(f.state); await a.persist();
    expect(a.unit.changes.filter(c => c.table === 'native_operations').map(c => c.row.id)).not.toContain(id);
    expect(a.unit.changes.find(c => c.table === 'api_key_refs')?.row).toMatchObject({ external_key_id: '88', state: 'active', secret_ref_id: null, revision: '3' });
    expect(a.sql.filter(s => s.includes('INSERT INTO anygrok_business.normalized_prepared_units'))).toHaveLength(1);
    expect(JSON.stringify(a.unit)).not.toContain('synthetic-delivery-csrf');
});
test('claim rejects missing HMAC admission, independent readiness or original-create source', async () => {
    const f = keyDeliveryNormalizedFixture(), input = f.requestDelivery(), before = structuredClone(f.state), id = randomUUID(); beginKeySecretDelivery(f.state, f.deps, f.actor, { input, operationUuid: id, readyEvidenceId: f.readyId });
    const a = setup(f, before, f.state, 'key_delivery_claim', id, input, f.readyId), noAdmission = { ...a.getProposal() }; delete noAdmission.admission; a.setProposal(noAdmission); await expect(replayAuthoritativeProposal(a.options, a.unit)).rejects.toThrow();
    const valid = setup(f, before, f.state, 'key_delivery_claim', id, input, f.readyId); f.rows.delete(f.readyId); await expect(valid.persist()).rejects.toThrow('KEY_DELIVERY_INDEPENDENT_SOURCE_REQUIRED');
    f.rows.set(f.readyId, f.ready.evidence); f.rows.delete(String(before.operations[f.createId]!.native_create_receipt_evidence_id)); await expect(valid.persist()).rejects.toThrow('ORIGINAL_NATIVE_KEY_CREATE_RECEIPT_REQUIRED');
});
test('consumption apply and permanent unknown hold replay complete normalized units without native writes', async () => {
    const f = keyDeliveryNormalizedFixture(), input = f.requestDelivery(), id = randomUUID(); beginKeySecretDelivery(f.state, f.deps, f.actor, { input, operationUuid: id, readyEvidenceId: f.readyId });
    const claimed = structuredClone(f.state), consumed = f.consumption(id), eid = f.registerSigned(consumed); applyKeySecretDelivery(f.state, f.deps, id, eid);
    const a = setup(f, claimed, f.state, 'key_delivery_apply', id, null, eid); expect((await replayAuthoritativeProposal(a.options, a.unit)).after).toEqual(f.state); await a.persist();
    const held = structuredClone(claimed); holdKeySecretDelivery(held, f.deps, id, { reasonCode: 'SOURCE_UNKNOWN' }); const h = setup(f, claimed, held, 'key_delivery_hold', id, { params: {}, query: {}, headers: {}, body: { reason_code: 'SOURCE_UNKNOWN' } }, null); await h.persist();
    expect(h.unit.changes.some(c => c.table === 'native_operations')).toBe(false);
});
test('independent validator rejects arbitrary key, original-create, claim and idempotency substitutions', async () => {
    const f = keyDeliveryNormalizedFixture(), input = f.requestDelivery(), before = structuredClone(f.state), id = randomUUID(); beginKeySecretDelivery(f.state, f.deps, f.actor, { input, operationUuid: id, readyEvidenceId: f.readyId });
    await expect(validateNativeKeySources(before, f.state, f.environment, f.now(), async eid => f.rows.get(eid))).resolves.toBeDefined();
    for (const mutate of [ (s: PlatformState) => { s.keys[f.ids.key]!.name = 'forged'; }, (s: PlatformState) => { s.operations[f.createId]!.native_evidence_ref = randomUUID(); }, (s: PlatformState) => { s.operations[id]!.status = 'succeeded'; }, (s: PlatformState) => { const entry = Object.values(s.idempotency).find(i => i.namespace === 'key-secret-delivery')!; entry.permanent = false; } ]) { const forged = structuredClone(f.state); mutate(forged); await expect(validateNativeKeySources(before, forged, f.environment, f.now(), async eid => f.rows.get(eid))).rejects.toThrow(); }
});
