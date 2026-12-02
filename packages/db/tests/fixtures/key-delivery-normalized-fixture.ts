import { randomUUID, generateKeyPairSync, sign } from 'node:crypto';
import { recordNativeKeyCreateReceipt, registerEvidence, commandDigest, type DomainRecord, type EngineInput, type PlatformState } from '@anygrok/domain';
import { nativeKeyNormalizedFixture } from './native-key-normalized-fixture.js';
import { normalizedDigest } from '../../src/normalized-validation.js';
import { verifyRawEvidenceReceipt, type RawReceiptAuthority } from '../../src/normalized-source-port.js';
export function keyDeliveryNormalizedFixture() {
    const f = nativeKeyNormalizedFixture(), keys = generateKeyPairSync('ed25519');
    const authority: RawReceiptAuthority = { issuer: 'synthetic-delivery-source', keyId: 'synthetic-delivery-key', publicKey: keys.publicKey, environment: f.environment, method: 'native_http_verifier', allowedKinds: ['native_key_create_receipt', 'native_key_secret_ready', 'native_key_secret_consumption'], validUntil: '2026-12-03T00:00:00.000Z' };
    function signed(kind: string, subjectId: string, target: string, payload: DomainRecord, sourceRef: string, expiresAt = '2026-12-02T13:00:00.000Z') {
        const body = { schema_version: 'anygrok.evidence-receipt.v1', event_id: randomUUID(), key_id: authority.keyId, kind, subject_id: subjectId, target_digest: target, payload, environment: f.environment, instance: f.instance, epoch: f.epoch, issued_at: f.now(), expires_at: expiresAt, source_ref: sourceRef, simulation: false };
        const bytes = Buffer.from(JSON.stringify(body)), signature = sign(null, bytes, keys.privateKey).toString('base64url'), envelope = { raw_body_base64: bytes.toString('base64'), signature };
        const evidence = verifyRawEvidenceReceipt(bytes, signature, f.environment, [authority], f.now());
        return { envelope, evidence };
    }
    function register(source: ReturnType<typeof signed>, target: PlatformState = f.state) {
        const e = source.evidence;
        registerEvidence(target, { evidence_id: e.id, kind: e.kind, subject_id: e.subjectId, target_digest: e.targetDigest!, payload: e.payload, environment: e.environment, instance: e.instance!, epoch: e.epoch!, issued_at: e.issuedAt, expires_at: e.expiresAt, source_ref: e.sourceRef, simulation: false }, { now: f.now, id: randomUUID }, { authorityId: e.issuer, method: e.method, environment: e.environment, instance: e.instance!, epoch: e.epoch!, allowedKinds: [e.kind], verify: row => normalizedDigest(row.payload) === e.payloadDigest });
        target.evidenceRecords[e.id]!.source_raw_digest = e.rawDigest!; f.rows.set(e.id, e); return e.id;
    }
    const pending = f.claim(), createId = pending.operationId, create = f.state.operations[createId]!, plan = create.fixed_plan as DomainRecord;
    const original = signed('native_key_create_receipt', createId, String(create.intent_digest), { operation_id: createId, consumer_id: f.ids.consumer, native_user_id: String(plan.native_user_id), native_key_id: '88', group_id: plan.expected_group!, marker: plan.native_name!, command_digest: normalizedDigest(plan), dispatch_id: createId }, 'native-response-sha256:' + 'a'.repeat(64));
    recordNativeKeyCreateReceipt(f.state, f.deps, createId, register(original));
    f.advance(); f.apply(createId);
    const ns: DomainRecord = { environment: f.environment, instance: f.instance, epoch: f.epoch }, scope: DomainRecord = { create_operation_id: createId, key_ref_id: f.ids.key, user_id: f.ids.user, consumer_id: f.ids.consumer, session_id: f.ids.session, native_user_id: String(plan.native_user_id), native_key_id: '88', native_namespace: ns };
    const readyExpires = new Date(Date.parse(original.evidence.issuedAt) + 120000).toISOString();
    const ready = signed('native_key_secret_ready', createId, String(f.state.operations[createId]!.intent_digest), { ...scope, expires_at: readyExpires }, 'native-key-secret-store-sha256:' + 'b'.repeat(64), readyExpires), readyId = register(ready);
    const csrf = 'synthetic-delivery-csrf', token = f.ids.session;
    Object.values(f.state.sessions)[0]!.csrfToken = csrf;
    function request(idempotency = randomUUID()): EngineInput {
        const step = randomUUID(), input: EngineInput = { params: { id: f.ids.key }, query: {}, headers: { 'idempotency-key': idempotency, 'x-step-up-id': step, 'if-match': '"' + String(f.state.keys[f.ids.key]!.revision) + '"' }, body: { reason_code: 'view' } };
        f.state.stepUps[step] = { ceremony_id: step, user_id: f.ids.user, session_id: f.ids.session, audience: 'app', credential_id: f.ids.authenticator, action: 'deliverKeySecret', target_id: f.ids.key, intent_digest: commandDigest('deliverKeySecret', input), challenge_hash: normalizedDigest('synthetic-delivery-grant'), verified_at: f.now(), expires_at: readyExpires, verified: true, simulation: false, consumed_at: null, policy_version: 'policy-1' }; return input;
    }
    function consumption(deliveryId: string, state: PlatformState = f.state, patch: DomainRecord = {}) { return signed('native_key_secret_consumption', deliveryId, String(state.operations[deliveryId]!.intent_digest), { ...scope, delivery_operation_id: deliveryId, intent_digest: state.operations[deliveryId]!.intent_digest!, consumed_at: f.now(), ...patch }, 'native-key-secret-consumption-sha256:' + 'c'.repeat(64)); }
    return { ...f, createId, ready, readyId, scope, authority, signed, registerSigned: register, requestDelivery: request, consumption, token, csrf, proof: { token, csrfToken: csrf, origin: 'https://app.example.invalid' } };
}
