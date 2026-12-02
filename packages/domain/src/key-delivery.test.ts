import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { beginKeySecretDelivery, applyKeySecretDelivery, holdKeySecretDelivery, keySecretDeliveryDispatch, keySecretDeliveryReadiness } from './key-delivery.js';
import { commandDigest } from './context.js';
import { keyDeliveryFixture, deliveryNow } from '../../db/tests/fixtures/key-delivery-fixture.js';
const claim = (f: ReturnType<typeof keyDeliveryFixture>, input = f.request()) => beginKeySecretDelivery(f.state, f.deps, f.actor, { input, operationUuid: randomUUID(), readyEvidenceId: f.readyId });
function unchanged(f: ReturnType<typeof keyDeliveryFixture>, run: () => unknown) { const before = structuredClone(f.state); expect(run).toThrow(); expect(f.state).toEqual(before); }
describe('pure original-session single Key secret delivery', () => {
    it('claims one permanent delivery op with a real intent-bound grant and no native write', () => {
        const f = keyDeliveryFixture(), input = f.request(), original = structuredClone(f.state);
        expect(keySecretDeliveryReadiness(f.state, f.deps, f.actor, f.kid)).toEqual({ evidenceId: f.readyId, expiresAt: f.ready.expiresAt });
        expect(f.state).toEqual(original);
        const r = claim(f, input), op = f.state.operations[r.operationId]!;
        expect(keySecretDeliveryReadiness(f.state, f.deps, f.actor, f.kid)).toBeUndefined();
        expect(r.fresh).toBe(true); expect(op).toMatchObject({ kind: 'key_secret_delivery', status: 'running', remote_effect: 'none', claim_fence: '1', request_session_id: f.actor.sessionId, original_create_operation_id: f.opid, one_time_response: true });
        expect(op.fixed_plan).toBeUndefined(); expect(f.state.outbox).toEqual({});
        expect(f.state.stepUps[input.headers['x-step-up-id']!]!.consumed_at).toBe(deliveryNow);
        expect(f.state.operations[f.opid]!.key_secret_delivery_operation_id).toBe(r.operationId);
        expect(f.state.keys[f.kid]!.secret_delivery_available).toBe(false);
        expect(Object.values(f.state.idempotency).some(i => i.namespace === 'key-secret-delivery' && i.permanent === true)).toBe(true);
        expect(keySecretDeliveryDispatch(f.state, f.deps, r.operationId).session_id).toBe(f.actor.sessionId);
    });
    it('duplicate and different idempotency keys return the same op without a second grant', () => {
        const f = keyDeliveryFixture(), input = f.request(), first = claim(f, input), before = structuredClone(f.state);
        expect(claim(f, input)).toEqual({ ...first, fresh: false }); expect(f.state).toEqual(before);
        const other = { ...input, headers: { ...input.headers, 'idempotency-key': randomUUID(), 'x-step-up-id': '' } };
        expect(claim(f, other)).toEqual({ ...first, fresh: false }); expect(f.state).toEqual(before);
    });
    it('rejects a same-idempotency changed reason rather than replaying the secret', () => {
        const f = keyDeliveryFixture(), input = f.request(); claim(f, input);
        unchanged(f, () => claim(f, { ...input, body: { reason_code: 'another' } }));
    });
    it('requires exactly the original session even for another active same-user session', () => {
        const f = keyDeliveryFixture(), sid = randomUUID(), s = structuredClone(Object.values(f.state.sessions)[0]!);
        s.sessionId = sid; f.state.sessions['b'.repeat(64)] = s; const input = f.request();
        expect(keySecretDeliveryReadiness(f.state, f.deps, { ...f.actor, sessionId: sid }, f.kid)).toBeUndefined();
        unchanged(f, () => beginKeySecretDelivery(f.state, f.deps, { ...f.actor, sessionId: sid }, { input, operationUuid: randomUUID(), readyEvidenceId: f.readyId }));
    });
    it('accepts a verified step-up rotation while preserving the exact original secret-store session', () => {
        const f = keyDeliveryFixture(), originalSession = f.actor.sessionId!, currentId = randomUUID(), at = '2026-12-02T12:00:01.000Z';
        const parent = Object.values(f.state.sessions)[0]!, child = structuredClone(parent);
        parent.rotatedTo = currentId; parent.revocationReason = 'session_rotation'; parent.revokedAt = at;
        child.sessionId = currentId; child.rotatedFrom = originalSession; child.createdAt = at; child.lastSeenAt = at; child.revokedAt = null;
        f.state.sessions['c'.repeat(64)] = child; f.advance(at); f.actor.sessionId = currentId;
        expect(keySecretDeliveryReadiness(f.state, f.deps, f.actor, f.kid)?.evidenceId).toBe(f.readyId);
        const r = claim(f), intent = keySecretDeliveryDispatch(f.state, f.deps, r.operationId);
        expect(intent.session_id).toBe(originalSession); expect(intent.current_session_id).toBe(currentId);
        expect(f.state.operations[r.operationId]!.request_session_id).toBe(currentId);
        expect(f.state.stepUps[String(intent.step_up_id)]!.session_id).toBe(currentId);
        const eid = f.register(f.consumption(r.operationId)); applyKeySecretDelivery(f.state, f.deps, r.operationId, eid);
        expect(f.state.evidenceRecords[eid]!.payload).toMatchObject({ session_id: originalSession });
    });
    it('rejects forged rotation backlinks, logout ancestors and changed absolute expiry', () => {
        for (const corrupt of ['backlink', 'logout', 'expiry']) {
            const f = keyDeliveryFixture(), currentId = randomUUID(), at = '2026-12-02T12:00:01.000Z', parent = Object.values(f.state.sessions)[0]!, child = structuredClone(parent);
            parent.rotatedTo = currentId; parent.revocationReason = 'session_rotation'; parent.revokedAt = at;
            child.sessionId = currentId; child.rotatedFrom = f.actor.sessionId!; child.createdAt = at; child.lastSeenAt = at; child.revokedAt = null;
            if (corrupt === 'backlink') parent.rotatedTo = randomUUID();
            if (corrupt === 'logout') parent.revocationReason = 'logout';
            if (corrupt === 'expiry') child.expiresAt = '2026-12-02T12:05:00.000Z';
            f.state.sessions['c'.repeat(64)] = child; f.advance(at); f.actor.sessionId = currentId; const input = f.request();
            expect(keySecretDeliveryReadiness(f.state, f.deps, f.actor, f.kid)).toBeUndefined(); unchanged(f, () => claim(f, input));
        }
    });
    it('rejects revoked, expired and permission-revoked current authority atomically', () => {
        for (const mutate of [ (f: ReturnType<typeof keyDeliveryFixture>) => { Object.values(f.state.sessions)[0]!.revokedAt = deliveryNow; }, (f: ReturnType<typeof keyDeliveryFixture>) => { Object.values(f.state.sessions)[0]!.expiresAt = deliveryNow; }, (f: ReturnType<typeof keyDeliveryFixture>) => { f.state.users[f.actor.userId]!.roles = ['registered']; } ]) {
            const f = keyDeliveryFixture(), input = f.request(); mutate(f); unchanged(f, () => claim(f, input));
        }
    });
    it('requires a succeeded original typed create and original source-create receipt', () => {
        for (const mutate of [ (f: ReturnType<typeof keyDeliveryFixture>) => { f.state.operations[f.opid]!.status = 'result_unknown'; }, (f: ReturnType<typeof keyDeliveryFixture>) => { delete f.state.operations[f.opid]!.native_create_receipt_evidence_id; } ]) {
            const f = keyDeliveryFixture(), input = f.request(); mutate(f); unchanged(f, () => claim(f, input));
        }
    });
    it('rejects wrong native ID, namespace, session or added secret in independently registered readiness', () => {
        for (const patch of [{ native_key_id: '89' }, { session_id: randomUUID() }, { native_namespace: { environment: 'synthetic', instance: 'other', epoch: '1' } }, { secret: 'synthetic-forbidden' }]) {
            const f = keyDeliveryFixture(), input = f.request(), e = f.proof('native_key_secret_ready', f.opid, String(f.state.operations[f.opid]!.intent_digest), { ...f.ready.payload, ...patch }, { sourceRef: 'native-key-secret-store-sha256:' + 'd'.repeat(64), expiresAt: f.ready.expiresAt });
            const readyEvidenceId = f.register(e); unchanged(f, () => beginKeySecretDelivery(f.state, f.deps, f.actor, { input, operationUuid: randomUUID(), readyEvidenceId }));
        }
    });
    it('rejects stale ready evidence and stale revision without consuming the grant', () => {
        const f = keyDeliveryFixture(), input = f.request(); input.headers['if-match'] = '"1"'; unchanged(f, () => claim(f, input));
        f.advance(f.ready.expiresAt); unchanged(f, () => claim(f, input));
    });
    it('uses the actual existing deliverKeySecret commandDigest including the reason body', () => {
        const f = keyDeliveryFixture(), input = f.request(), step = f.state.stepUps[input.headers['x-step-up-id']!]!;
        step.intent_digest = commandDigest('deliverKeySecret', { ...input, body: { reason_code: 'different' } }); unchanged(f, () => claim(f, input));
    });
    it('applies exact independent consumption only and never claims browser receipt', () => {
        const f = keyDeliveryFixture(), r = claim(f), proof = f.consumption(r.operationId), eid = f.register(proof);
        const op = applyKeySecretDelivery(f.state, f.deps, r.operationId, eid);
        expect(op).toMatchObject({ status: 'succeeded', effect_state: 'confirmed', remote_effect: 'none', source_consumed_at: deliveryNow });
        expect(f.state.keys[f.kid]).toMatchObject({ secret_delivery_available: false, secret_consumed_at: deliveryNow });
        expect(f.state.keys[f.kid]!.delivered_at).toBeUndefined(); expect(op.browser_received_at).toBeUndefined();
        const before = structuredClone(f.state); expect(applyKeySecretDelivery(f.state, f.deps, r.operationId, eid)).toEqual(op); expect(f.state).toEqual(before);
        expect(JSON.stringify(f.state)).not.toContain('synthetic-plaintext');
    });
    it('rejects wrong consumption session, delivery, intent, key or time atomically', () => {
        for (const patch of [{ session_id: randomUUID() }, { delivery_operation_id: randomUUID() }, { intent_digest: 'sha256:' + 'a'.repeat(64) }, { native_key_id: '89' }, { consumed_at: '2026-12-02T11:59:59.000Z' }]) {
            const f = keyDeliveryFixture(), r = claim(f), eid = f.register(f.consumption(r.operationId, patch));
            unchanged(f, () => applyKeySecretDelivery(f.state, f.deps, r.operationId, eid));
        }
    });
    it('holds unknown consumption permanently and prevents further dispatch after restart', () => {
        const f = keyDeliveryFixture(), input = f.request(), r = claim(f, input);
        holdKeySecretDelivery(f.state, f.deps, r.operationId, { reasonCode: 'SOURCE_UNKNOWN' });
        expect(f.state.operations[r.operationId]).toMatchObject({ status: 'result_unknown', manual_hold: true });
        expect(() => keySecretDeliveryDispatch(structuredClone(f.state), f.deps, r.operationId)).toThrow('KEY_DELIVERY_FIRST_CONSUMPTION_ONLY');
        expect(claim(f, input)).toEqual({ ...r, fresh: false });
    });
});
