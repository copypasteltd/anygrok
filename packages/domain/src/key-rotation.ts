import {nativeKeySessionPolicy} from './native-key-session-policy.js';
import { isIP } from 'node:net';
import type { Actor, DomainRecord, EngineInput, PlatformState } from './types.js';
import type { NativeKeyClaimInput, NativeKeyPolicy, NativeKeyTransitionDependencies } from './native-key-transitions.js';
import { nativeKeyVerifiedCreateForDelivery } from './native-key-transitions.js';
import { applyKeySecretDelivery } from './key-delivery.js';
import { assertPermission } from './access-control.js';
import { assertEvidenceRecords } from './evidence-registry.js';
import { commandDigest } from './context.js';
import { financialAtomic } from './financial-evidence.js';
import { verifiedSessionContinuation } from './session-continuity.js';
import { assert, bump, digest, object, required } from './utils.js';

export type NativeKeyRotationStage = 'expire_old' | 'create' | 'revoke_old' | 'revoke_new';
export interface KeyRotationChildIds { expire_old: string; create: string; revoke_old: string; revoke_new: string }
export interface NativeKeyRotationPolicy {
    native: NativeKeyPolicy;
    overlap?: { configVersionId: string; evidenceRef: string; seconds: number; expiryCapabilityEvidenceRef?: string };
}
export interface KeyRotationRequest { input: EngineInput; operationUuid: string; newKeyRefUuid: string; childOperationIds: KeyRotationChildIds; policy: NativeKeyRotationPolicy }
export interface KeyRotationClaim { fresh: boolean; operationId: string; keyRefId: string; newKeyRefId: string }
export type KeyRotationDependencies = NativeKeyTransitionDependencies;
const text = (value: unknown): string => typeof value === 'string' ? value : '';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sha = /^sha256:[a-f0-9]{64}$/;
const nativeId = (v: unknown): boolean => /^[1-9][0-9]{0,18}$/.test(text(v)) && BigInt(text(v)) <= 9223372036854775807n;
function exact(value: unknown, fields: readonly string[], mandatory: readonly string[] = fields): DomainRecord {
    const row = object(value);
    assert(Object.keys(row).every(k => fields.includes(k)) && mandatory.every(k => Object.hasOwn(row, k)), 'KEY_ROTATION_SCOPE_INVALID', 422);
    return row;
}
function instant(value: unknown): number {
    const time = text(value), parsed = Date.parse(time);
    assert(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(time) && Number.isFinite(parsed) && new Date(parsed).toISOString() === time, 'KEY_ROTATION_TIME_INVALID', 422);
    return parsed;
}
function alias(row: DomainRecord, a: string, b: string): unknown {
    assert(row[a] === undefined || row[b] === undefined || row[a] === row[b], 'KEY_ROTATION_SESSION_AMBIGUOUS', 403);
    return row[a] ?? row[b];
}
function owner(state: PlatformState, deps: KeyRotationDependencies, actor: Actor, keyId: string, now: string) {
    assert(!state.demo && actor.audience === 'app' && uuid.test(text(actor.sessionId)), 'UNAUTHENTICATED', 401);
    const user = state.users[actor.userId];
    assert(user?.status === 'active' && user.consumerId && user.consumerId === actor.consumerId, 'UNAUTHENTICATED', 401);
    assertPermission(state, actor, 'key:rotate', now);
    const sessions = Object.values(state.sessions).filter(s => alias(s, 'sessionId', 'session_id') === actor.sessionId);
    assert(sessions.length === 1, 'UNAUTHENTICATED', 401);
    const session = sessions[0]!, at = instant(now), created = instant(alias(session, 'createdAt', 'created_at'));
    const seen = instant(session.lastSeenAt ?? session.lastSeen ?? session.last_seen_at ?? alias(session, 'createdAt', 'created_at')), idle = nativeKeySessionPolicy(state,{environment:deps.environment??String(state.consumers[actor.consumerId??'']?.environment??''),now,sessionId:actor.sessionId!,...(deps.sessionIdleTtlMs===undefined?{}:{expectedIdleTtlMs:deps.sessionIdleTtlMs})}).idleTtlMs;
    assert(alias(session, 'userId', 'user_id') === actor.userId && session.audience === 'app' && !session.revokedAt && !session.revoked_at && session.simulation !== true && (session.status === undefined || session.status === 'active' || session.status === 'completed') && created <= seen && seen <= at && instant(alias(session, 'expiresAt', 'expires_at')) > at && Number.isSafeInteger(idle) && idle > 0 && at - seen < idle, 'KEY_ROTATION_SESSION_INACTIVE', 403);
    const consumer = required(state.consumers[user.consumerId]), key = required(state.keys[keyId]);
    assert(consumer.consumer_id === user.consumerId && consumer.user_id === actor.userId && consumer.status === 'ready' && consumer.barrier !== true && consumer.simulation === false && nativeId(consumer.native_user_id), 'KEY_ROTATION_OWNER_INACTIVE', 403);
    assert(key.key_ref_id === keyId && key.user_id === actor.userId && key.consumer_id === actor.consumerId && key.simulation === false && nativeId(key.native_id) && key.native_environment === consumer.environment && key.native_instance === consumer.native_instance && key.native_epoch === consumer.native_epoch && (!deps.environment || consumer.environment === deps.environment), 'KEY_ROTATION_OWNER_MISMATCH', 404);
    return { key, consumer };
}
function evidence(state: PlatformState, id: string, kind: string, subject: string, target: string, ns: DomainRecord, now: string): DomainRecord {
    const row = assertEvidenceRecords(state, { ids: [id], kind, subjectId: subject, targetDigest: target, environment: text(ns.environment), instance: text(ns.instance), epoch: text(ns.epoch), now, methods: ['native_http_verifier'] })[0]!;
    const receipt: DomainRecord = { kind: row.kind!, subject_id: row.subject_id!, target_digest: row.target_digest!, payload: row.payload!, payload_digest: row.payload_digest!, environment: row.environment!, instance: row.instance!, epoch: row.epoch!, issued_at: row.issued_at!, expires_at: row.expires_at!, source_ref: row.source_ref!, simulation: row.simulation! };
    assert(row.evidence_id === id && row.simulation === false && row.revoked_at === null && row.receipt_digest === digest(receipt) && text(row.issuer_id) && row.issuer_id === row.verified_by && instant(row.issued_at) <= instant(row.verified_at) && instant(row.verified_at) <= instant(now) && instant(row.expires_at) > instant(now), 'KEY_ROTATION_SOURCE_CORRUPT', 409);
    return row;
}
export function keyRotationNativePolicy(snapshot: DomainRecord, evidenceRef: string): NativeKeyPolicy {
    exact(snapshot, ['write_identity', 'groups', 'access_profiles', 'key_fields']);
    return { writeIdentity: snapshot.write_identity as unknown as NativeKeyPolicy['writeIdentity'], groups: snapshot.groups as unknown as NativeKeyPolicy['groups'], accessProfiles: snapshot.access_profiles as unknown as NativeKeyPolicy['accessProfiles'], keyFields: snapshot.key_fields as unknown as NonNullable<NativeKeyPolicy['keyFields']>, evidenceRef };
}
function policySnapshot(state: PlatformState, policy: NativeKeyPolicy, consumer: DomainRecord, now: string): DomainRecord {
    const i = exact(policy.writeIdentity, ['environment', 'instance', 'epoch', 'credentialVersionRef', 'contractDigest', 'approvedAt']);
    assert(i.environment === consumer.environment && i.instance === consumer.native_instance && i.epoch === consumer.native_epoch && sha.test(text(i.contractDigest)) && text(i.credentialVersionRef) && instant(i.approvedAt) <= instant(now), 'KEY_ROTATION_POLICY_CHANGED', 409);
    exact(policy.groups, ['official', 'market']);
    assert(nativeId(policy.groups.official) && nativeId(policy.groups.market) && policy.groups.official !== policy.groups.market && Object.keys(policy.accessProfiles).length > 0, 'KEY_ROTATION_POLICY_INVALID', 422);
    for (const [id, profile] of Object.entries(policy.accessProfiles)) { exact(profile, ['group']); assert(uuid.test(id) && ['official', 'market'].includes(profile.group), 'KEY_ROTATION_POLICY_INVALID', 422); }
    const fields = policy.keyFields ?? [];
    assert(new Set(fields).size === fields.length && fields.every(f => f === 'expiry' || f === 'ip_allowlist'), 'KEY_ROTATION_POLICY_INVALID', 422);
    const snapshot: DomainRecord = { write_identity: structuredClone(policy.writeIdentity) as unknown as DomainRecord, groups: structuredClone(policy.groups), access_profiles: structuredClone(policy.accessProfiles), key_fields: [...fields] };
    const proof = evidence(state, policy.evidenceRef, 'native_key_policy', text(i.instance), digest(snapshot), i, now);
    assert(digest(proof.payload) === digest(snapshot) && instant(i.approvedAt) <= instant(proof.issued_at), 'KEY_ROTATION_POLICY_CHANGED', 409);
    return snapshot;
}
function newPolicy(key: DomainRecord, policy: NativeKeyPolicy, consumer: DomainRecord, now: string): DomainRecord {
    const p = exact(key.policy, ['access_profile_id', 'expires_at', 'budget', 'ip_allowlist']), profile = policy.accessProfiles[text(p.access_profile_id)];
    assert(profile && p.budget === null && (consumer.official_only !== true || profile.group === 'official') && key.native_group_ref === policy.groups[profile.group], 'KEY_ROTATION_POLICY_UNSUPPORTED', 409);
    assert(p.expires_at === null || policy.keyFields?.includes('expiry') && instant(p.expires_at) > instant(now) + 1000, 'KEY_ROTATION_POLICY_UNSUPPORTED', 409);
    assert(Array.isArray(p.ip_allowlist) && p.ip_allowlist.length <= 32 && new Set(p.ip_allowlist).size === p.ip_allowlist.length && p.ip_allowlist.every(v => typeof v === 'string' && v.length <= 80 && (isIP(v) !== 0 || /^([0-9]{1,3}[.]){3}[0-9]{1,3}[/](?:[0-9]|[12][0-9]|3[0-2])$/.test(v) && isIP(v.split('/')[0]!) === 4)) && (!p.ip_allowlist.length || policy.keyFields?.includes('ip_allowlist')), 'KEY_ROTATION_POLICY_UNSUPPORTED', 409);
    return structuredClone(p);
}
function overlap(state: PlatformState, policy: NativeKeyRotationPolicy, body: DomainRecord, ns: DomainRecord, now: string): DomainRecord {
    if (body.overlap_policy === 'revoke_old_after_new') {
        assert(body.overlap_policy_version_id === undefined || body.overlap_policy_version_id === null, 'KEY_ROTATION_OVERLAP_POLICY_INVALID', 422);
        return { policy: 'revoke_old_after_new', seconds: 0, config_version_id: null, evidence_id: null, expiry_capability_evidence_id: null, old_expires_at: null };
    }
    const approved = policy.overlap;
    assert(body.overlap_policy === 'approved_overlap' && approved && uuid.test(approved.configVersionId) && body.overlap_policy_version_id === approved.configVersionId && Number.isSafeInteger(approved.seconds) && approved.seconds > 0 && approved.seconds <= 86400, 'KEY_ROTATION_OVERLAP_UNAPPROVED', 403);
    const payload: DomainRecord = { config_version_id: approved.configVersionId, seconds: approved.seconds, native_namespace: ns };
    const config = required(state.configs[approved.configVersionId]);
    const current = Object.values(state.configs).filter(r => r.kind === 'key_rotation_overlap' && r.state === 'active' && r.environment === ns.environment);
    assert(current.length === 1 && current[0] === config && config.config_id === approved.configVersionId && config.simulation === false && config.revoked_at === null && instant(config.effective_at) <= instant(now) && instant(config.expires_at) > instant(now) && config.payload_digest === digest(payload) && digest(config.payload) === digest(payload) && Array.isArray(config.evidence_refs) && config.evidence_refs.includes(approved.evidenceRef), 'KEY_ROTATION_OVERLAP_UNAPPROVED', 403);
    const proof = evidence(state, approved.evidenceRef, 'native_key_rotation_overlap_policy', approved.configVersionId, digest(payload), ns, now);
    assert(digest(proof.payload) === digest(payload), 'KEY_ROTATION_OVERLAP_UNAPPROVED', 403);
    return { policy: 'approved_overlap', seconds: approved.seconds, config_version_id: approved.configVersionId, evidence_id: approved.evidenceRef, expiry_capability_evidence_id: approved.expiryCapabilityEvidenceRef ?? null, old_expires_at: new Date(instant(now) + approved.seconds * 1000).toISOString() };
}
function expiryCapability(state: PlatformState, c: ReturnType<typeof context>, now: string): void {
    const o = object(c.intent.overlap);
    assert(Array.isArray(c.snapshot.key_fields) && c.snapshot.key_fields.includes('expiry') && text(o.expiry_capability_evidence_id), 'KEY_ROTATION_NATIVE_EXPIRY_UNAVAILABLE', 503);
    const payload: DomainRecord = { capability: 'native_old_key_expiry', enforcement: 'native', readback: 'independent_inventory', native_namespace: c.ns, contract_digest: object(c.snapshot.write_identity).contractDigest! };
    const proof = evidence(state, text(o.expiry_capability_evidence_id), 'native_key_expiry_capability', text(c.ns.instance), digest(payload), c.ns, now);
    assert(digest(proof.payload) === digest(payload), 'KEY_ROTATION_NATIVE_EXPIRY_UNAVAILABLE', 503);
}
function consumeGrant(state: PlatformState, actor: Actor, input: EngineInput, now: string): string {
    const id = text(input.headers['x-step-up-id']), step = state.stepUps[id];
    assert(step && step.user_id === actor.userId && step.session_id === actor.sessionId && step.audience === 'app' && step.verified === true && step.simulation === false && step.consumed_at === null && !step.revoked_at, 'STEP_UP_REQUIRED', 403);
    assert(step.action === 'rotateKey' && step.target_id === input.params.id && step.intent_digest === commandDigest('rotateKey', input), 'STEP_UP_INTENT_MISMATCH', 403);
    assert(sha.test(text(step.challenge_hash)) && text(step.policy_version) && instant(step.verified_at) <= instant(now) && instant(step.verified_at) < instant(step.expires_at) && instant(step.expires_at) > instant(now), 'STEP_UP_REQUIRED', 403);
    const credential = state.authenticators[text(step.credential_id)];
    assert(credential && credential.credential_id === step.credential_id && credential.user_id === actor.userId && credential.audience === 'app' && credential.status === 'active' && !credential.revoked_at && credential.simulation !== true, 'STEP_UP_REQUIRED', 403);
    step.consumed_at = now; return id;
}
function integrity(state: PlatformState, id: string) {
    const op = required(state.operations[id]), intent = object(op.intent), ids = exact(intent.child_operation_ids, ['expire_old', 'create', 'revoke_old', 'revoke_new']);
    assert(op.operation_id === id && uuid.test(id) && op.kind === 'rotate_key' && op.simulation === false && op.subject_type === 'key' && op.remote_effect === 'none' && op.claim_fence === '1' && op.intent_digest === digest(intent) && intent.action === 'rotateKey' && intent.old_key_ref_id === op.subject_id && intent.user_id === op.user_id && intent.consumer_id === op.consumer_id && intent.request_session_id === op.request_session_id && op.created_at === op.claimed_at && !op.fixed_plan && !op.send_fence, 'KEY_ROTATION_PARENT_CORRUPT', 409);
    const all = [id, text(intent.new_key_ref_id), ...Object.values(ids).map(text)];
    assert(all.every(v => uuid.test(v)) && new Set(all).size === all.length, 'KEY_ROTATION_FIXED_IDS_CORRUPT', 409);
    const originalInput: EngineInput = { params: { id: text(intent.old_key_ref_id) }, query: {}, body: intent.request_body, headers: { 'idempotency-key': text(intent.idempotency_key), 'if-match': text(intent.initial_if_match), 'x-step-up-id': text(intent.step_up_id) } };
    assert(intent.request_digest === commandDigest('rotateKey', originalInput) && intent.idempotency_index === 'key-rotation/' + digest([intent.user_id, intent.consumer_id, intent.old_key_ref_id, intent.idempotency_key]).slice(7), 'KEY_ROTATION_PARENT_AUTHORIZATION_CORRUPT', 409);
    const index = state.idempotency[text(intent.idempotency_index)], step = state.stepUps[text(intent.step_up_id)];
    assert(index && index.namespace === 'key-rotation' && index.permanent === true && index.operation_id === id && index.fingerprint === intent.request_digest && index.old_key_ref_id === intent.old_key_ref_id && index.new_key_ref_id === intent.new_key_ref_id && step && step.consumed_at === op.claimed_at && step.action === 'rotateKey' && step.target_id === op.subject_id && step.user_id === op.user_id && step.session_id === op.request_session_id && step.intent_digest === intent.request_digest && step.verified === true && step.simulation === false && !step.revoked_at, 'KEY_ROTATION_PARENT_AUTHORIZATION_CORRUPT', 409);
    return { op, intent, ids };
}
function context(state: PlatformState, deps: KeyRotationDependencies, id: string) {
    const now = deps.now(), c = integrity(state, id), user = required(state.users[text(c.op.user_id)]);
    const sessions = Object.values(state.sessions).filter(s => alias(s, 'userId', 'user_id') === user.id && s.audience === 'app' && !s.revokedAt && !s.revoked_at && verifiedSessionContinuation(state, user.id, 'app', text(alias(s, 'sessionId', 'session_id')), text(c.op.request_session_id), now));
    assert(sessions.length === 1, 'KEY_ROTATION_SESSION_INACTIVE', 403);
    const actor: Actor = { userId: user.id, consumerId: text(c.op.consumer_id), sessionId: text(alias(sessions[0]!, 'sessionId', 'session_id')), roles: [...user.roles], audience: 'app' };
    const current = owner(state, deps, actor, text(c.op.subject_id), now), ns = object(c.intent.native_namespace), snapshot = object(c.intent.native_key_policy);
    assert(ns.environment === current.consumer.environment && ns.instance === current.consumer.native_instance && ns.epoch === current.consumer.native_epoch && c.intent.old_native_key_id === current.key.native_id && c.intent.native_user_id === current.consumer.native_user_id, 'KEY_ROTATION_MAPPING_CHANGED', 409);
    const policy = keyRotationNativePolicy(snapshot, text(c.intent.native_key_policy_evidence_id));
    assert(digest(policySnapshot(state, policy, current.consumer, now)) === c.intent.native_key_policy_digest, 'KEY_ROTATION_POLICY_CHANGED', 409);
    const credential = state.authenticators[text(state.stepUps[text(c.intent.step_up_id)]!.credential_id)];
    assert(credential?.user_id === actor.userId && credential.status === 'active' && !credential.revoked_at, 'KEY_ROTATION_PARENT_AUTHORIZATION_REVOKED', 403);
    if (object(c.intent.overlap).policy === 'approved_overlap') {
        const o = object(c.intent.overlap);
        const approved: NativeKeyRotationPolicy = { native: policy, overlap: { configVersionId: text(o.config_version_id), evidenceRef: text(o.evidence_id), seconds: Number(o.seconds), ...(o.expiry_capability_evidence_id ? { expiryCapabilityEvidenceRef: text(o.expiry_capability_evidence_id) } : {}) } };
        const checked = overlap(state, approved, { overlap_policy: 'approved_overlap', overlap_policy_version_id: o.config_version_id! }, ns, now);
        assert(checked.seconds === o.seconds && checked.evidence_id === o.evidence_id && instant(o.old_expires_at) === instant(c.op.claimed_at) + Number(o.seconds) * 1000, 'KEY_ROTATION_OVERLAP_CHANGED', 409);
    }
    return { ...c, ...current, actor, ns, snapshot, policy };
}

/** One real rotateKey authorization, no remote effect and no child create yet. */
export function beginKeyRotation(state: PlatformState, deps: KeyRotationDependencies, actor: Actor, request: KeyRotationRequest): KeyRotationClaim {
    return financialAtomic(state, draft => {
        const now = deps.now(), input = request.input; instant(now); exact(input.params, ['id']); exact(input.query, []);
        assert(uuid.test(text(input.params.id)), 'INVALID_REQUEST', 422);
        const body = exact(input.body, ['overlap_policy', 'overlap_policy_version_id'], ['overlap_policy']), { key, consumer } = owner(draft, deps, actor, input.params.id!, now);
        const snapshot = policySnapshot(draft, request.policy.native, consumer, now), fingerprint = commandDigest('rotateKey', input), header = text(input.headers['idempotency-key']);
        assert(header.length >= 8 && header.length <= 200 && !/[\u0000-\u001f\u007f]/.test(header), 'IDEMPOTENCY_KEY_REQUIRED', 422);
        const index = 'key-rotation/' + digest([actor.userId, actor.consumerId, input.params.id, header]).slice(7), prior = draft.idempotency[index];
        if (prior) {
            const c = context(draft, deps, text(prior.operation_id));
            assert(prior.fingerprint === fingerprint && c.intent.native_key_policy_digest === digest(snapshot) && verifiedSessionContinuation(draft, actor.userId, 'app', text(actor.sessionId), text(c.op.request_session_id), now), 'IDEMPOTENCY_CONFLICT', 409);
            return { fresh: false, operationId: text(c.op.operation_id), keyRefId: text(key.key_ref_id), newKeyRefId: text(c.intent.new_key_ref_id) };
        }
        assert(key.state === 'active' && !key.revoked_at && /^[1-9][0-9]*$/.test(text(key.revision)), 'KEY_ROTATION_OLD_KEY_UNAVAILABLE', 409);
        const match = text(input.headers['if-match']);
        assert(/^(?:[1-9][0-9]*|"[1-9][0-9]*")$/.test(match) && match.replaceAll('"', '') === key.revision, 'REVISION_CONFLICT', 409);
        assert(!Object.values(draft.operations).some(o => o.subject_id === key.key_ref_id && ['running', 'result_unknown', 'queued'].includes(text(o.status))), 'OPERATION_IN_PROGRESS', 409);
        const ns: DomainRecord = { environment: consumer.environment!, instance: consumer.native_instance!, epoch: consumer.native_epoch! };
        const p = newPolicy(key, request.policy.native, consumer, now), approved = overlap(draft, request.policy, body, ns, now);
        const oldOp = required(draft.operations[text(key.operation_id)]), oldProof = evidence(draft, text(key.evidence_id), 'native_key_readback', text(oldOp.operation_id), text(oldOp.intent_digest), ns, now), oldFact = object(oldProof.payload);
        assert(oldOp.status === 'succeeded' && oldOp.effect_state === 'confirmed' && oldOp.remote_effect === 'verified' && oldOp.evidence_id === key.evidence_id && oldOp.subject_id === key.key_ref_id && oldOp.user_id === actor.userId && oldOp.consumer_id === actor.consumerId && oldOp.intent_digest === digest(oldOp.intent) && oldOp.fixed_plan_digest === digest(oldOp.fixed_plan).slice(7) && oldFact.native_key_id === key.native_id && oldFact.native_user_id === consumer.native_user_id && oldFact.status === 'active' && oldFact.coverage === 'complete' && oldFact.command_digest === digest(oldOp.fixed_plan) && oldFact.dispatch_id === oldOp.operation_id && oldFact.group_id === key.native_group_ref && oldFact.name === key.native_name && oldFact.expires_at === key.native_expires_at && digest(oldFact.ip_allowlist) === digest(key.native_ip_allowlist), 'KEY_ROTATION_OLD_SOURCE_REQUIRED', 409);
        const ids = exact(request.childOperationIds, ['expire_old', 'create', 'revoke_old', 'revoke_new']), all = [request.operationUuid, request.newKeyRefUuid, ...Object.values(ids).map(text)];
        assert(all.every(id => uuid.test(id) && !draft.operations[id] && !draft.keys[id]) && new Set(all).size === all.length, 'KEY_ROTATION_ID_CONFLICT', 409);
        const stepId = consumeGrant(draft, actor, input, now);
        const intent: DomainRecord = { action: 'rotateKey', user_id: actor.userId, consumer_id: actor.consumerId!, request_session_id: actor.sessionId!, requested_roles: [...actor.roles], request_digest: fingerprint, request_body: structuredClone(body), idempotency_key: header, initial_if_match: match, step_up_id: stepId, idempotency_index: index, old_key_ref_id: key.key_ref_id!, old_native_key_id: key.native_id!, old_revision: key.revision!, old_operation_id: key.operation_id!, old_evidence_id: key.evidence_id!, old_policy: structuredClone(key.policy!), old_name: key.name!, native_user_id: consumer.native_user_id!, native_namespace: ns, new_key_ref_id: request.newKeyRefUuid, new_policy: p, new_name: key.name!, child_operation_ids: structuredClone(ids), native_key_policy: snapshot, native_key_policy_digest: digest(snapshot), native_key_policy_evidence_id: request.policy.native.evidenceRef, overlap: approved };
        const id = request.operationUuid;
        draft.operations[id] = { operation_id: id, kind: 'rotate_key', status: 'running', stage: Number(approved.seconds) ? 'expiry_required' : 'create_required', effect_state: 'unknown', remote_effect: 'none', credit_state: null, manual_hold: false, handling_case_id: null, subject_type: 'key', subject_id: key.key_ref_id!, consumer_id: actor.consumerId!, user_id: actor.userId, request_session_id: actor.sessionId!, resource_id: null, binding_epoch: null, revision: '1', created_at: now, claimed_at: now, updated_at: now, status_url: '/api/v1/operations/' + id, result_ref: { type: 'key', id: request.newKeyRefUuid }, error: null, processing_disposition: 'normal', simulation: false, claim_fence: '1', intent, intent_digest: digest(intent), evidence_refs: [request.policy.native.evidenceRef, text(key.evidence_id), ...(approved.evidence_id ? [text(approved.evidence_id)] : [])] };
        draft.idempotency[index] = { namespace: 'key-rotation', permanent: true, fingerprint, operation_id: id, old_key_ref_id: key.key_ref_id!, new_key_ref_id: request.newKeyRefUuid };
        return { fresh: true, operationId: id, keyRefId: text(key.key_ref_id), newKeyRefId: request.newKeyRefUuid };
    });
}
function child(state: PlatformState, c: ReturnType<typeof context>, stage: NativeKeyRotationStage): DomainRecord | undefined {
    const op = state.operations[text(c.ids[stage])];
    if (!op) return undefined;
    assert(op.operation_id === c.ids[stage] && op.rotation_parent_operation_id === c.op.operation_id && op.rotation_stage === stage && object(op.intent).rotation_parent_operation_id === c.op.operation_id && object(op.intent).rotation_stage === stage && op.user_id === c.op.user_id && op.consumer_id === c.op.consumer_id && op.simulation === false && op.send_fence === '1' && op.intent_digest === digest(op.intent) && op.fixed_plan_digest === digest(op.fixed_plan).slice(7) && object(op.intent).native_key_policy_digest === c.intent.native_key_policy_digest && object(op.intent).native_user_ref === c.intent.native_user_id && object(op.intent).native_instance === c.ns.instance && object(op.intent).native_epoch === c.ns.epoch && object(op.intent).environment === c.ns.environment, 'KEY_ROTATION_CHILD_SCOPE_CHANGED', 409);
    assert(op.kind === (stage === 'create' ? 'create_key' : stage === 'expire_old' ? 'update_key' : 'revoke_key') && op.subject_id === (stage === 'create' || stage === 'revoke_new' ? c.intent.new_key_ref_id : c.intent.old_key_ref_id), 'KEY_ROTATION_CHILD_SCOPE_CHANGED', 409);
    const boundKey = required(state.keys[text(op.subject_id)]);
    assert(boundKey.user_id === c.op.user_id && boundKey.consumer_id === c.op.consumer_id && boundKey.native_environment === c.ns.environment && boundKey.native_instance === c.ns.instance && boundKey.native_epoch === c.ns.epoch && boundKey.simulation === false, 'KEY_ROTATION_CHILD_OWNER_CHANGED', 409);
    const plan = object(op.fixed_plan), body = object(plan.body);
    if (stage === 'create') assert(digest(body) === digest({ name: c.intent.new_name!, policy: c.intent.new_policy! }), 'KEY_ROTATION_CHILD_SCOPE_CHANGED', 409);
    if (stage === 'expire_old') assert(digest(body) === digest({ policy: { ...object(c.intent.old_policy), expires_at: object(c.intent.overlap).old_expires_at! } }), 'KEY_ROTATION_CHILD_SCOPE_CHANGED', 409);
    if (stage === 'revoke_old' || stage === 'revoke_new') assert(digest(body) === digest({ reason_code: stage === 'revoke_old' ? 'rotation_old_after_consumption' : 'rotation_new_compensation' }), 'KEY_ROTATION_CHILD_SCOPE_CHANGED', 409);
    return op;
}
function confirmed(state: PlatformState, c: ReturnType<typeof context>, stage: NativeKeyRotationStage, now: string): DomainRecord {
    const op = child(state, c, stage);
    assert(op?.status === 'succeeded' && op.effect_state === 'confirmed' && op.remote_effect === 'verified', 'KEY_ROTATION_CHILD_NOT_CONFIRMED', 409);
    const proof = evidence(state, text(op.evidence_id), 'native_key_readback', text(op.operation_id), text(op.intent_digest), c.ns, now), fact = object(proof.payload), plan = object(op.fixed_plan);
    const key = required(state.keys[text(op.subject_id)]);
    assert(fact.operation_id === op.operation_id && fact.dispatch_id === op.operation_id && fact.consumer_id === c.op.consumer_id && fact.native_user_id === c.intent.native_user_id && fact.native_key_id === key.native_id && fact.command_digest === digest(plan) && fact.coverage === 'complete' && instant(fact.observed_at) >= instant(op.first_send_at) && instant(fact.observed_at) <= instant(proof.issued_at) && fact.group_id === plan.expected_group && key.user_id === c.op.user_id && key.consumer_id === c.op.consumer_id && key.native_environment === c.ns.environment && key.native_instance === c.ns.instance && key.native_epoch === c.ns.epoch, 'KEY_ROTATION_CHILD_SOURCE_MISMATCH', 409);
    if (stage === 'expire_old') assert(fact.native_key_id === c.intent.old_native_key_id && fact.expires_at === object(c.intent.overlap).old_expires_at && fact.status === 'active', 'KEY_ROTATION_NATIVE_EXPIRY_NOT_ENFORCED', 409);
    if (stage === 'revoke_old' || stage === 'revoke_new') assert(fact.status === 'inactive' && key.state === 'revoked' && key.operation_id === op.operation_id && key.evidence_id === op.evidence_id, 'KEY_ROTATION_REVOKE_NOT_CONFIRMED', 409);
    return op;
}
function consumption(state: PlatformState, deps: KeyRotationDependencies, c: ReturnType<typeof context>, now: string): DomainRecord {
    const create = confirmed(state, c, 'create', now), key = required(state.keys[text(c.intent.new_key_ref_id)]);
    assert(key.native_id !== c.intent.old_native_key_id, 'KEY_ROTATION_NEW_EQUALS_OLD', 409);
    nativeKeyVerifiedCreateForDelivery(state, deps, c.actor, text(create.operation_id));
    const deliveryId = text(create.key_secret_delivery_operation_id), delivery = required(state.operations[deliveryId]);
    assert(delivery.kind === 'key_secret_delivery' && delivery.subject_id === c.intent.new_key_ref_id && delivery.original_create_operation_id === create.operation_id && delivery.status === 'succeeded' && delivery.effect_state === 'confirmed' && delivery.user_id === c.op.user_id && delivery.consumer_id === c.op.consumer_id && key.secret_delivery_operation_id === deliveryId && key.secret_consumption_evidence_id === delivery.evidence_id && key.secret_consumed_at === delivery.source_consumed_at, 'KEY_ROTATION_INDEPENDENT_CONSUMPTION_REQUIRED', 409);
    // Idempotent exact receipt validation, on a clone. Source consumption is NOT browser receipt.
    applyKeySecretDelivery(structuredClone(state), deps, deliveryId, text(delivery.evidence_id));
    return delivery;
}
function unchangedOld(state: PlatformState, c: ReturnType<typeof context>, now: string): void {
    const expiry = Number(object(c.intent.overlap).seconds) ? confirmed(state, c, 'expire_old', now) : undefined;
    const expectedRevision = expiry ? String(BigInt(text(object(expiry.intent).key_revision)) + 1n) : text(c.intent.old_revision);
    assert(c.key.state === 'active' && !c.key.revoked_at && c.key.revision === expectedRevision && c.key.operation_id === (expiry?.operation_id ?? c.intent.old_operation_id) && digest(c.key.policy) === digest(expiry ? object(expiry.intent).expected_policy : c.intent.old_policy), 'KEY_ROTATION_OLD_KEY_CHANGED', 409);
}
/** Narrow internal authorization ONLY for the root's claimNativeKeyRotationChild helper. Not a user step-up bypass. */
export function keyRotationChildAuthorization(state: PlatformState, deps: KeyRotationDependencies, parentId: string, stage: NativeKeyRotationStage): { actor: Actor; request: NativeKeyClaimInput } {
    assert(['expire_old', 'create', 'revoke_old', 'revoke_new'].includes(stage), 'KEY_ROTATION_STAGE_INVALID', 422);
    const now = deps.now(), c = context(state, deps, parentId), existing = child(state, c, stage);
    if (existing) {
        // Reconstruct the exact original command for duplicate-query admission, never a new send.
        const action = text(object(existing.intent).action) as NativeKeyClaimInput['operationId'];
        return { actor: c.actor, request: { ...c.policy, operationId: action, operationUuid: text(existing.operation_id), keyRefUuid: text(existing.subject_id), input: { params: action === 'createKey' ? {} : { id: text(existing.subject_id) }, query: {}, body: structuredClone(object(existing.fixed_plan).body), headers: { 'idempotency-key': 'rotation-child:' + text(existing.operation_id), 'if-match': text(object(existing.intent).key_revision) } } } };
    }
    assert(c.op.status === 'running' && c.op.manual_hold === false, 'KEY_ROTATION_HELD_NO_NEW_CHILD', 409);
    let action: NativeKeyClaimInput['operationId'], keyId: string, body: DomainRecord;
    if (stage === 'expire_old') {
        assert(c.op.stage === 'expiry_required' && Number(object(c.intent.overlap).seconds) > 0 && c.key.revision === c.intent.old_revision && c.key.state === 'active', 'KEY_ROTATION_STAGE_INVALID', 409);
        expiryCapability(state, c, now);
        assert(instant(object(c.intent.overlap).old_expires_at) > instant(now) + 1000, 'KEY_ROTATION_NATIVE_EXPIRY_WINDOW_ELAPSED', 409);
        action = 'updateKey'; keyId = text(c.intent.old_key_ref_id); body = { policy: { ...object(c.intent.old_policy), expires_at: object(c.intent.overlap).old_expires_at! } };
    } else if (stage === 'create') {
        assert(c.op.stage === 'create_required', 'KEY_ROTATION_STAGE_INVALID', 409); unchangedOld(state, c, now);
        if (Number(object(c.intent.overlap).seconds)) { expiryCapability(state, c, now); assert(instant(object(c.intent.overlap).old_expires_at) > instant(now), 'KEY_ROTATION_NATIVE_EXPIRY_WINDOW_ELAPSED', 409); }
        action = 'createKey'; keyId = text(c.intent.new_key_ref_id); body = { name: c.intent.new_name!, policy: c.intent.new_policy! };
    } else if (stage === 'revoke_old') {
        assert(c.op.stage === 'revoke_required', 'KEY_ROTATION_STAGE_INVALID', 409); unchangedOld(state, c, now); consumption(state, deps, c, now);
        action = 'revokeKey'; keyId = text(c.intent.old_key_ref_id); body = { reason_code: 'rotation_old_after_consumption' };
    } else {
        assert(c.op.stage === 'compensation_required', 'KEY_ROTATION_STAGE_INVALID', 409);
        const create = child(state, c, 'create'), key = required(state.keys[text(c.intent.new_key_ref_id)]);
        assert(create?.status === 'succeeded' && create.remote_effect === 'verified' && !create.key_secret_delivery_operation_id && key.state === 'active' && key.native_id !== c.intent.old_native_key_id && key.operation_id === create.operation_id, 'KEY_ROTATION_COMPENSATION_NOT_SAFE', 409);
        nativeKeyVerifiedCreateForDelivery(state, deps, c.actor, text(create.operation_id));
        action = 'revokeKey'; keyId = text(c.intent.new_key_ref_id); body = { reason_code: 'rotation_new_compensation' };
    }
    return { actor: c.actor, request: { ...c.policy, operationId: action, operationUuid: text(c.ids[stage]), keyRefUuid: keyId, input: { params: action === 'createKey' ? {} : { id: keyId }, query: {}, body: structuredClone(body), headers: { 'idempotency-key': 'rotation-child:' + text(c.ids[stage]), ...(action === 'createKey' ? {} : { 'if-match': text(required(state.keys[keyId]).revision) }) } } } };
}
/** Evidence-gated stage progression; no caller-selected desired after-state. */
export function advanceKeyRotation(state: PlatformState, deps: KeyRotationDependencies, id: string): DomainRecord {
    return financialAtomic(state, draft => {
        const now = deps.now(), c = context(draft, deps, id), op = c.op;
        if (op.stage === 'complete' || op.stage === 'compensated') return structuredClone(op);
        const finish = (stage: string, proofs: string[]) => { op.stage = stage; op.status = stage === 'complete' ? 'succeeded' : stage === 'compensated' ? 'failed' : 'running'; op.effect_state = stage === 'complete' || stage === 'compensated' ? 'confirmed' : 'unknown'; op.manual_hold = false; op.processing_disposition = 'normal'; op.error = null; op.evidence_refs = [...new Set([...(op.evidence_refs as string[]), ...proofs])]; op.updated_at = now; bump(op); return structuredClone(op); };
        if (op.stage === 'expiry_required') { const expiry = confirmed(draft, c, 'expire_old', now); expiryCapability(draft, c, now); return finish('create_required', [text(expiry.evidence_id)]); }
        if (op.stage === 'create_required') { const create = confirmed(draft, c, 'create', now); nativeKeyVerifiedCreateForDelivery(draft, deps, c.actor, text(create.operation_id)); assert(draft.keys[text(c.intent.new_key_ref_id)]!.native_id !== c.intent.old_native_key_id, 'KEY_ROTATION_NEW_EQUALS_OLD', 409); return finish('consumption_required', [text(create.native_create_receipt_evidence_id), text(create.evidence_id)]); }
        if (op.stage === 'consumption_required') { const consumed = consumption(draft, deps, c, now); op.consumption_evidence_id = consumed.evidence_id!; op.source_consumed_at = consumed.source_consumed_at!; return finish('revoke_required', [text(consumed.evidence_id)]); }
        if (op.stage === 'revoke_required') { consumption(draft, deps, c, now); const revoked = confirmed(draft, c, 'revoke_old', now); return finish('complete', [text(revoked.evidence_id)]); }
        if (op.stage === 'compensation_required') { const revoked = confirmed(draft, c, 'revoke_new', now); return finish('compensated', [text(revoked.evidence_id)]); }
        assert(false, 'KEY_ROTATION_STAGE_INVALID', 409);
    });
}
/** Source uncertainty retains every original ID. Holding never authorizes a new create or an expiry promise. */
export function holdKeyRotation(state: PlatformState, deps: KeyRotationDependencies, id: string, input: { reasonCode: string }): DomainRecord {
    return financialAtomic(state, draft => {
        exact(input, ['reasonCode']); instant(deps.now());
        assert(/^[A-Z][A-Z0-9_]{1,79}$/.test(input.reasonCode), 'KEY_ROTATION_HOLD_REASON_INVALID', 422);
        const { op } = integrity(draft, id);
        if (op.stage === 'complete' || op.stage === 'compensated' || op.status === 'result_unknown') return structuredClone(op);
        op.status = 'result_unknown'; op.effect_state = 'unknown'; op.manual_hold = true; op.processing_disposition = 'manual_hold'; op.error = { code: input.reasonCode, retry: 'query_original_operation' }; op.updated_at = deps.now(); bump(op); return structuredClone(op);
    });
}
/** Expired unavailable plaintext may be compensated only for a positively confirmed, never-consumed new key. */
export function requestKeyRotationCompensation(state: PlatformState, deps: KeyRotationDependencies, id: string): DomainRecord {
    return financialAtomic(state, draft => {
        const c = context(draft, deps, id), create = confirmed(draft, c, 'create', deps.now()), key = required(draft.keys[text(c.intent.new_key_ref_id)]);
        assert(c.op.stage === 'consumption_required' && !create.key_secret_delivery_operation_id && !key.secret_delivery_operation_id && key.state === 'active' && key.operation_id === create.operation_id && key.native_id !== c.intent.old_native_key_id && !child(draft, c, 'revoke_old'), 'KEY_ROTATION_COMPENSATION_NOT_SAFE', 409);
        const ready = Object.values(draft.evidenceRecords).filter(e => e.kind === 'native_key_secret_ready' && e.subject_id === create.operation_id && e.target_digest === create.intent_digest);
        assert(ready.length === 1 && instant(ready[0]!.expires_at) <= instant(deps.now()), 'KEY_ROTATION_COMPENSATION_NOT_READY', 409);
        c.op.stage = 'compensation_required'; c.op.status = 'running'; c.op.manual_hold = false; c.op.error = null; c.op.processing_disposition = 'normal'; c.op.updated_at = deps.now(); bump(c.op); return structuredClone(c.op);
    });
}
