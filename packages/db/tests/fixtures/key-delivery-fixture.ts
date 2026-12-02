import { randomUUID } from 'node:crypto';
import { claimNativeKeyOperation, recordNativeKeyCreateReceipt, applyNativeKeyReadback, commandDigest, type DomainRecord, type EngineInput, type PlatformState } from '@anygrok/domain';
import { nativeKeyFixture } from './native-key-fixture.js';
import { normalizedDigest } from '../../src/normalized-validation.js';
import type { TrustedNormalizedEvidence } from '../../src/normalized-source-validation.js';
export const deliveryNow = '2026-12-02T12:00:00.000Z';
export const secretExpiry = '2026-12-02T12:02:00.000Z';
export function keyDeliveryFixture() {
    const f = nativeKeyFixture(), state = structuredClone(f.before), rows: Map<string, TrustedNormalizedEvidence> = f.rows;
    let clock = deliveryNow;
    const now = () => clock, deps = { ...f.deps, now };
    const register = (e: TrustedNormalizedEvidence, target: PlatformState = state) => { rows.set(e.id, structuredClone(e)); f.register(target, e, now()); if (e.rawDigest) target.evidenceRecords[e.id]!.source_raw_digest = e.rawDigest; return e.id; };
    const proof = (kind: string, subject: string, target: string, payload: DomainRecord, fields: Partial<TrustedNormalizedEvidence> = {}): TrustedNormalizedEvidence => ({ id: randomUUID(), kind, subjectId: subject, environment: 'synthetic', instance: 'native-a', epoch: '1', issuer: 'independent-native-source', method: 'native_http_verifier', sourceRef: 'native-response-sha256:' + 'a'.repeat(64), payload, payloadDigest: normalizedDigest(payload), targetDigest: target, issuedAt: now(), expiresAt: '2026-12-02T12:04:00.000Z', revokedAt: null, rawDigest: normalizedDigest(['synthetic-original', kind, payload]), ...fields });
    claimNativeKeyOperation(state, deps, f.actor, f.claim);
    const create = state.operations[f.opid]!, plan = create.fixed_plan as DomainRecord;
    const original = proof('native_key_create_receipt', f.opid, String(create.intent_digest), { operation_id: f.opid, consumer_id: f.actor.consumerId!, native_user_id: '12', native_key_id: '88', group_id: plan.expected_group!, marker: plan.native_name!, command_digest: normalizedDigest(plan), dispatch_id: f.opid });
    recordNativeKeyCreateReceipt(state, deps, f.opid, register(original));
    const readback = proof('native_key_readback', f.opid, String(create.intent_digest), { operation_id: f.opid, consumer_id: f.actor.consumerId!, native_user_id: '12', native_key_id: '88', group_id: plan.expected_group!, name: plan.native_name!, prefix: '[redacted]', status: 'active', expires_at: null, ip_allowlist: [], command_digest: normalizedDigest(plan), dispatch_id: f.opid, observed_at: now(), coverage: 'complete', source_pages: [{ page: 1, pages: 1, total: 1, response_digest: normalizedDigest('fixture-page') }] });
    applyNativeKeyReadback(state, deps, f.opid, register(readback));
    const scope: DomainRecord = { create_operation_id: f.opid, key_ref_id: f.kid, user_id: f.actor.userId, consumer_id: f.actor.consumerId!, session_id: f.actor.sessionId!, native_user_id: '12', native_key_id: '88', native_namespace: { environment: 'synthetic', instance: 'native-a', epoch: '1' } };
    const ready = proof('native_key_secret_ready', f.opid, String(state.operations[f.opid]!.intent_digest), { ...scope, expires_at: secretExpiry }, { expiresAt: secretExpiry, sourceRef: 'native-key-secret-store-sha256:' + 'b'.repeat(64) });
    const readyId = register(ready);
    function request(idempotency = randomUUID()): EngineInput {
        const step = randomUUID(), input: EngineInput = { params: { id: f.kid }, query: {}, body: { reason_code: 'view' }, headers: { 'idempotency-key': idempotency, 'x-step-up-id': step, 'if-match': '"' + String(state.keys[f.kid]!.revision) + '"' } };
        const existing = Object.values(state.authenticators)[0]!;
        state.stepUps[step] = { ceremony_id: step, user_id: f.actor.userId, session_id: f.actor.sessionId!, audience: 'app', credential_id: existing.credential_id!, action: 'deliverKeySecret', target_id: f.kid, intent_digest: commandDigest('deliverKeySecret', input), challenge_hash: normalizedDigest('synthetic-delivery-challenge'), verified_at: now(), expires_at: '2026-12-02T12:04:00.000Z', verified: true, simulation: false, consumed_at: null, policy_version: 'policy-1' };
        return input;
    }
    function consumption(deliveryId: string, changes: DomainRecord = {}) {
        const op = state.operations[deliveryId]!;
        return proof('native_key_secret_consumption', deliveryId, String(op.intent_digest), { ...scope, delivery_operation_id: deliveryId, intent_digest: op.intent_digest!, consumed_at: now(), ...changes }, { sourceRef: 'native-key-secret-consumption-sha256:' + 'c'.repeat(64) });
    }
    return { ...f, rows, state, now, deps, scope, ready, readyId, original, readback, proof, register, request, consumption, advance(at: string) { clock = at; } };
}
