import { randomUUID } from 'node:crypto';
import { keyDeliveryFixture, secretExpiry } from './key-delivery-fixture.js';
import { commandDigest } from '../../../domain/src/context.js';
import { digest, object } from '../../../domain/src/utils.js';
import { beginKeyRotation, type KeyRotationRequest, type NativeKeyRotationStage, type NativeKeyRotationPolicy } from '../../../domain/src/key-rotation.js';
import { claimNativeKeyRotationChild, recordNativeKeyCreateReceipt, applyNativeKeyReadback } from '../../../domain/src/native-key-transitions.js';
import { beginKeySecretDelivery, applyKeySecretDelivery } from '../../../domain/src/key-delivery.js';
import type { DomainRecord, EngineInput } from '../../../domain/src/types.js';
import type { TrustedNormalizedEvidence } from '../../src/normalized-source-validation.js';

/** Only source-backed, actual domain transitions. No desired-after fixtures. */
export function rotationFixture(options: { overlap?: boolean; expiryCapability?: boolean } = {}) {
    const f = keyDeliveryFixture(), parentId = randomUUID(), newKeyId = randomUUID();
    const sourceProof = (kind: string, subject: string, target: string, payload: DomainRecord, fields: Partial<TrustedNormalizedEvidence> = {}) => f.proof(kind, subject, target, payload, { sourceRef: 'native-response-sha256:' + digest([kind, subject, payload]).slice(7), ...fields });
    const childIds = { expire_old: randomUUID(), create: randomUUID(), revoke_old: randomUUID(), revoke_new: randomUUID() };
    const policy: NativeKeyRotationPolicy = { native: structuredClone(f.policy) };
    if (options.overlap) {
        const ns: DomainRecord = { environment: 'synthetic', instance: 'native-a', epoch: '1' }, configId = randomUUID();
        const p: DomainRecord = { config_version_id: configId, seconds: 60, native_namespace: ns };
        const e = sourceProof('native_key_rotation_overlap_policy', configId, digest(p), p); f.register(e);
        f.state.configs[configId] = { config_id: configId, kind: 'key_rotation_overlap', state: 'active', environment: 'synthetic', simulation: false, revoked_at: null, effective_at: f.now(), expires_at: '2026-12-02T12:04:00.000Z', payload: p, payload_digest: digest(p), evidence_refs: [e.id] };
        policy.overlap = { configVersionId: configId, seconds: 60, evidenceRef: e.id };
        if (options.expiryCapability) {
            policy.native = { ...policy.native, keyFields: ['expiry'] };
            const snapshot: DomainRecord = { write_identity: policy.native.writeIdentity as unknown as DomainRecord, groups: policy.native.groups as unknown as DomainRecord, access_profiles: policy.native.accessProfiles as unknown as DomainRecord, key_fields: ['expiry'] };
            const native = sourceProof('native_key_policy', 'native-a', digest(snapshot), snapshot); f.register(native); policy.native = { ...policy.native, evidenceRef: native.id };
            const cap: DomainRecord = { capability: 'native_old_key_expiry', enforcement: 'native', readback: 'independent_inventory', native_namespace: ns, contract_digest: policy.native.writeIdentity.contractDigest };
            const proof = sourceProof('native_key_expiry_capability', 'native-a', digest(cap), cap); f.register(proof); policy.overlap.expiryCapabilityEvidenceRef = proof.id;
        }
    }
    function stepUp(action: string, input: EngineInput): EngineInput {
        const step = randomUUID(), existing = Object.values(f.state.authenticators)[0]!; input.headers['x-step-up-id'] = step;
        f.state.stepUps[step] = { ceremony_id: step, user_id: f.actor.userId, session_id: f.actor.sessionId!, audience: 'app', credential_id: existing.credential_id!, action, target_id: input.params.id ?? null, intent_digest: commandDigest(action, input), challenge_hash: digest(['synthetic-rotation-challenge', action]), verified_at: f.now(), expires_at: '2026-12-02T12:04:00.000Z', verified: true, simulation: false, consumed_at: null, policy_version: 'policy-1' };
        return input;
    }
    const input = stepUp('rotateKey', { params: { id: f.kid }, query: {}, headers: { 'idempotency-key': randomUUID(), 'if-match': String(f.state.keys[f.kid]!.revision) }, body: options.overlap ? { overlap_policy: 'approved_overlap', overlap_policy_version_id: policy.overlap!.configVersionId } : { overlap_policy: 'revoke_old_after_new' } });
    const request: KeyRotationRequest = { input, operationUuid: parentId, newKeyRefUuid: newKeyId, childOperationIds: childIds, policy };
    const claim = () => beginKeyRotation(f.state, f.deps, f.actor, request);
    function finishChild(stage: NativeKeyRotationStage, nativeKeyId = stage === 'create' || stage === 'revoke_new' ? '89' : '88') {
        const result = claimNativeKeyRotationChild(f.state, f.deps, parentId, stage), op = f.state.operations[result.operationId]!, plan = object(op.fixed_plan), intent = object(op.intent), p = object(intent.expected_policy);
        if (stage === 'create') registerOriginal(result.operationId, nativeKeyId);
        const proof = sourceProof('native_key_readback', result.operationId, String(op.intent_digest), { operation_id: result.operationId, consumer_id: f.actor.consumerId!, native_user_id: '12', native_key_id: nativeKeyId, group_id: plan.expected_group!, name: stage === 'create' ? plan.native_name! : object(plan.body).name ?? plan.native_name!, prefix: '[redacted]', status: stage === 'revoke_old' || stage === 'revoke_new' ? 'inactive' : 'active', expires_at: p.expires_at!, ip_allowlist: p.ip_allowlist!, command_digest: digest(plan), dispatch_id: result.operationId, observed_at: f.now(), coverage: 'complete', source_pages: [{ page: 1, pages: 1, total: 2, response_digest: digest(['rotation-page', stage]) }] });
        const eid = f.register(proof); applyNativeKeyReadback(f.state, f.deps, result.operationId, eid); return result;
    }
    const registerOriginal = (id: string, nativeKeyId = '89') => {
        const op = f.state.operations[id]!, plan = object(op.fixed_plan), e = sourceProof('native_key_create_receipt', id, String(op.intent_digest), { operation_id: id, consumer_id: f.actor.consumerId!, native_user_id: '12', native_key_id: nativeKeyId, group_id: plan.expected_group!, marker: plan.native_name!, command_digest: digest(plan), dispatch_id: id });
        const eid = f.register(e); recordNativeKeyCreateReceipt(f.state, f.deps, id, eid); return e;
    };
    function ready() {
        const create = f.state.operations[childIds.create]!, key = f.state.keys[newKeyId]!;
        const scope: DomainRecord = { create_operation_id: childIds.create, key_ref_id: newKeyId, user_id: f.actor.userId, consumer_id: f.actor.consumerId!, session_id: create.request_session_id!, native_user_id: '12', native_key_id: key.native_id!, native_namespace: { environment: 'synthetic', instance: 'native-a', epoch: '1' } };
        const e = sourceProof('native_key_secret_ready', childIds.create, String(create.intent_digest), { ...scope, expires_at: secretExpiry }, { expiresAt: secretExpiry, sourceRef: 'native-key-secret-store-sha256:' + 'd'.repeat(64) });
        f.register(e); return { e, scope };
    }
    function consume() {
        const { e, scope } = ready(), input = stepUp('deliverKeySecret', { params: { id: newKeyId }, query: {}, headers: { 'idempotency-key': randomUUID(), 'if-match': String(f.state.keys[newKeyId]!.revision) }, body: { reason_code: 'rotation_new_secret' } });
        const delivery = beginKeySecretDelivery(f.state, f.deps, f.actor, { input, operationUuid: randomUUID(), readyEvidenceId: e.id });
        const op = f.state.operations[delivery.operationId]!, proof = sourceProof('native_key_secret_consumption', delivery.operationId, String(op.intent_digest), { ...scope, delivery_operation_id: delivery.operationId, intent_digest: op.intent_digest!, consumed_at: f.now() }, { sourceRef: 'native-key-secret-consumption-sha256:' + 'e'.repeat(64) });
        const eid = f.register(proof); applyKeySecretDelivery(f.state, f.deps, delivery.operationId, eid); return delivery;
    }
    return { ...f, proof: sourceProof, policy, input, request, parentId, newKeyId, childIds, claim, finishChild, registerOriginal, ready, consume, stepUp };
}
