import {nativeKeySessionPolicy} from './native-key-session-policy.js';
import type { Actor, DomainRecord, EngineDependencies, EngineInput, PlatformState } from './types.js';
import { assertPermission } from './access-control.js';
import { commandDigest } from './context.js';
import { assertEvidenceRecords } from './evidence-registry.js';
import { financialAtomic } from './financial-evidence.js';
import { nativeKeyVerifiedCreateForDelivery } from './native-key-transitions.js';
import { verifiedSessionContinuation } from './session-continuity.js';
import { assert, bump, digest, object, required } from './utils.js';

export type KeySecretDeliveryDependencies = Pick<EngineDependencies, 'now' | 'environment' | 'sessionIdleTtlMs'>;
export interface KeySecretDeliveryRequest { input: EngineInput; operationUuid: string; readyEvidenceId: string }
export interface KeySecretDeliveryClaim { fresh: boolean; operationId: string; keyRefId: string }
export interface KeySecretDeliveryHold { reasonCode: string }
export interface KeySecretNamespace { environment: string; instance: string; epoch: string }
export interface KeySecretReadyPayload {
    create_operation_id: string; key_ref_id: string; user_id: string; consumer_id: string; session_id: string;
    native_user_id: string; native_key_id: string; native_namespace: KeySecretNamespace; expires_at: string;
}
export interface KeySecretConsumptionPayload extends Omit<KeySecretReadyPayload, 'expires_at'> {
    delivery_operation_id: string; intent_digest: string; consumed_at: string;
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sha = /^sha256:[a-f0-9]{64}$/;
const text = (v: unknown): string => typeof v === 'string' ? v : '';
function exact(value: unknown, fields: readonly string[], mandatory: readonly string[] = fields): DomainRecord {
    const row = object(value);
    assert(Object.keys(row).every(k => fields.includes(k)) && mandatory.every(k => Object.hasOwn(row, k)), 'KEY_DELIVERY_SCOPE_INVALID', 422);
    return row;
}
function instant(value: unknown): number {
    const time = text(value), parsed = Date.parse(time);
    assert(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(time) && Number.isFinite(parsed) && new Date(parsed).toISOString() === time, 'KEY_DELIVERY_TIME_INVALID', 422);
    return parsed;
}
function alias(row: DomainRecord, camel: string, snake: string): unknown {
    assert(row[camel] === undefined || row[snake] === undefined || row[camel] === row[snake], 'KEY_DELIVERY_SESSION_AMBIGUOUS', 403);
    return row[camel] ?? row[snake];
}
function currentOwner(state: PlatformState, deps: KeySecretDeliveryDependencies, actor: Actor, keyId: string, now: string) {
    assert(!state.demo && actor.audience === 'app' && uuid.test(text(actor.sessionId)), 'UNAUTHENTICATED', 401);
    const user = state.users[actor.userId];
    assert(user && user.status === 'active' && user.consumerId && actor.consumerId === user.consumerId, 'UNAUTHENTICATED', 401);
    assertPermission(state, actor, 'key:secret.deliver', now);
    const sessions = Object.values(state.sessions).filter(r => alias(r, 'sessionId', 'session_id') === actor.sessionId);
    assert(sessions.length === 1, 'UNAUTHENTICATED', 401);
    const session = sessions[0]!, at = instant(now), created = instant(alias(session, 'createdAt', 'created_at'));
    const seen = instant(session.lastSeenAt ?? session.lastSeen ?? session.last_seen_at ?? alias(session, 'createdAt', 'created_at'));
    const idle = nativeKeySessionPolicy(state,{environment:deps.environment??String(state.consumers[actor.consumerId??'']?.environment??''),now,sessionId:actor.sessionId!,...(deps.sessionIdleTtlMs===undefined?{}:{expectedIdleTtlMs:deps.sessionIdleTtlMs})}).idleTtlMs;
    assert(alias(session, 'userId', 'user_id') === actor.userId && session.audience === 'app' && !session.revokedAt && !session.revoked_at && session.simulation !== true && (session.status === undefined || session.status === 'active' || session.status === 'completed') && created <= seen && seen <= at && instant(alias(session, 'expiresAt', 'expires_at')) > at && Number.isSafeInteger(idle) && idle > 0 && at - seen < idle, 'KEY_DELIVERY_SESSION_INACTIVE', 403);
    const consumer = required(state.consumers[user.consumerId]), key = required(state.keys[keyId]);
    assert(consumer.consumer_id === user.consumerId && consumer.user_id === actor.userId && consumer.status === 'ready' && consumer.barrier !== true && consumer.simulation === false, 'KEY_DELIVERY_OWNER_INACTIVE', 403);
    assert(key.key_ref_id === keyId && key.user_id === actor.userId && key.consumer_id === actor.consumerId && key.state === 'active' && !key.revoked_at && key.simulation === false && key.native_instance === consumer.native_instance && key.native_epoch === consumer.native_epoch && key.native_environment === consumer.environment && (!deps.environment || consumer.environment === deps.environment) && /^[1-9][0-9]{0,18}$/.test(text(key.native_id)) && BigInt(text(key.native_id)) <= 9223372036854775807n, 'KEY_DELIVERY_KEY_UNAVAILABLE', 409);
    return { key, consumer };
}
function sourceEvidence(state: PlatformState, evidenceId: string, kind: string, subject: string, target: string, ns: DomainRecord, now: string): DomainRecord {
    const row = assertEvidenceRecords(state, { ids: [evidenceId], kind, subjectId: subject, targetDigest: target, environment: text(ns.environment), instance: text(ns.instance), epoch: text(ns.epoch), now, methods: ['native_http_verifier'] })[0]!;
    const receipt: DomainRecord = { kind: row.kind!, subject_id: row.subject_id!, target_digest: row.target_digest!, payload: row.payload!, payload_digest: row.payload_digest!, environment: row.environment!, instance: row.instance!, epoch: row.epoch!, issued_at: row.issued_at!, expires_at: row.expires_at!, source_ref: row.source_ref!, simulation: row.simulation! };
    assert(row.evidence_id === evidenceId && row.simulation === false && row.revoked_at === null && row.receipt_digest === digest(receipt) && typeof row.issuer_id === 'string' && row.issuer_id.length > 0 && row.issuer_id === row.verified_by && instant(row.issued_at) <= instant(row.verified_at) && instant(row.verified_at) <= instant(now) && instant(row.expires_at) > instant(now), 'KEY_DELIVERY_SOURCE_CORRUPT', 409);
    return row;
}
function original(state: PlatformState, deps: KeySecretDeliveryDependencies, actor: Actor, keyId: string, now: string) {
    const { key, consumer } = currentOwner(state, deps, actor, keyId, now), createId = text(key.operation_id), create = required(state.operations[createId]);
    assert(create.kind === 'create_key' && create.operation_id === createId && create.subject_id === keyId && create.subject_type === 'key' && create.user_id === actor.userId && create.consumer_id === actor.consumerId && verifiedSessionContinuation(state, actor.userId, 'app', text(actor.sessionId), text(create.request_session_id), now) && create.status === 'succeeded' && create.effect_state === 'confirmed' && create.remote_effect === 'verified' && create.simulation === false, 'KEY_DELIVERY_ORIGINAL_CREATE_REQUIRED', 409);
    const intent = object(create.intent), plan = object(create.fixed_plan);
    assert(intent.action === 'createKey' && intent.request_session_id === create.request_session_id && intent.native_user_ref === consumer.native_user_id && intent.key_ref_id === keyId && intent.native_instance === key.native_instance && intent.native_epoch === key.native_epoch && intent.environment === key.native_environment && create.intent_digest === digest(intent) && create.fixed_plan_digest === digest(plan).slice(7), 'KEY_DELIVERY_ORIGINAL_CREATE_MISMATCH', 409);
    // Read-only typed original-create validation accepts only the verified continuation chain.
    nativeKeyVerifiedCreateForDelivery(state, { ...deps, now: () => now }, actor, createId);
    const ns: DomainRecord = { environment: intent.environment!, instance: intent.native_instance!, epoch: intent.native_epoch! };
    const scope: DomainRecord = { create_operation_id: createId, key_ref_id: keyId, user_id: actor.userId, consumer_id: actor.consumerId!, session_id: text(create.request_session_id), native_user_id: intent.native_user_ref!, native_key_id: key.native_id!, native_namespace: ns };
    return { key, create, createId, scope, ns };
}
function ready(state: PlatformState, c: ReturnType<typeof original>, evidenceId: string, now: string): DomainRecord {
    const proof = sourceEvidence(state, evidenceId, 'native_key_secret_ready', c.createId, text(c.create.intent_digest), c.ns, now);
    const payload = exact(proof.payload, [...Object.keys(c.scope), 'expires_at']);
    assert(Object.entries(c.scope).every(([k, v]) => digest(payload[k]) === digest(v)) && /^native-key-secret-store-sha256:[a-f0-9]{64}$/.test(text(proof.source_ref)) && payload.expires_at === proof.expires_at && instant(proof.issued_at) >= instant(c.create.first_send_at) && instant(payload.expires_at) > instant(now) && instant(payload.expires_at) <= instant(state.evidenceRecords[text(c.create.native_create_receipt_evidence_id)]!.issued_at) + 120000, 'KEY_DELIVERY_READY_MISMATCH', 409);
    return proof;
}
function requestBody(input: EngineInput): void {
    exact(input.params, ['id']); exact(input.query, []);
    assert(uuid.test(text(input.params.id)), 'INVALID_REQUEST', 422);
    const body = exact(input.body, ['reason_code', 'comment'], ['reason_code']);
    assert(/^[a-zA-Z0-9_:-]{1,80}$/.test(text(body.reason_code)) && (body.comment === undefined || typeof body.comment === 'string' && body.comment.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(body.comment)), 'INVALID_REQUEST', 422);
    digest(body);
}
function grant(state: PlatformState, actor: Actor, stepId: string, keyId: string, requestDigest: string, now: string): void {
    const row = state.stepUps[stepId];
    assert(row && row.user_id === actor.userId && row.session_id === actor.sessionId && row.audience === 'app' && row.verified === true && row.simulation === false && row.consumed_at === null && !row.revoked_at, 'STEP_UP_REQUIRED', 403);
    assert(row.action === 'deliverKeySecret' && row.target_id === keyId && row.intent_digest === requestDigest, 'STEP_UP_INTENT_MISMATCH', 403);
    assert(sha.test(requestDigest) && sha.test(text(row.challenge_hash)) && text(row.policy_version) && instant(row.verified_at) <= instant(now) && instant(row.verified_at) < instant(row.expires_at) && instant(row.expires_at) > instant(now), 'STEP_UP_REQUIRED', 403);
    const credential = state.authenticators[text(row.credential_id)];
    assert(credential && credential.credential_id === row.credential_id && credential.user_id === actor.userId && credential.audience === 'app' && credential.status === 'active' && !credential.revoked_at && credential.simulation !== true, 'STEP_UP_REQUIRED', 403);
    row.consumed_at = now;
}
function delivery(state: PlatformState, id: string) {
    const op = required(state.operations[id]), intent = object(op.intent);
    assert(op.operation_id === id && uuid.test(id) && op.kind === 'key_secret_delivery' && op.subject_type === 'key' && op.simulation === false && op.remote_effect === 'none' && op.claim_fence === '1' && op.intent_digest === digest(intent) && intent.action === 'deliverKeySecret' && intent.key_ref_id === op.subject_id && intent.create_operation_id === op.original_create_operation_id && intent.ready_evidence_id === op.ready_evidence_id && intent.user_id === op.user_id && intent.consumer_id === op.consumer_id && intent.current_session_id === op.request_session_id && op.created_at === op.claimed_at && op.one_time_response === true && !op.fixed_plan && !op.send_fence, 'KEY_DELIVERY_CLAIM_CORRUPT', 409);
    const index = state.idempotency[text(intent.idempotency_index)], step = state.stepUps[text(intent.step_up_id)];
    assert(index && index.namespace === 'key-secret-delivery' && index.permanent === true && index.fingerprint === intent.request_digest && index.operation_id === id && index.create_operation_id === op.original_create_operation_id && index.key_ref_id === op.subject_id && step && step.consumed_at === op.claimed_at && step.user_id === op.user_id && step.session_id === op.request_session_id && step.action === 'deliverKeySecret' && step.target_id === op.subject_id && step.intent_digest === intent.request_digest, 'KEY_DELIVERY_PERMANENT_FENCE_CORRUPT', 409);
    return { op, intent };
}
export interface KeySecretDeliveryReplayClaim { operationUuid: string; keyRefId: string; readyEvidenceId: string; requestDigest: string; stepUpId: string; idempotencyIndex: string; keyRevision: string }
function freshClaim(draft: PlatformState, deps: KeySecretDeliveryDependencies, actor: Actor, c: ReturnType<typeof original>, request: KeySecretDeliveryReplayClaim, now: string): KeySecretDeliveryClaim {
    assert(sha.test(request.requestDigest) && /^key-secret-delivery\/[a-f0-9]{64}$/.test(request.idempotencyIndex) && !draft.idempotency[request.idempotencyIndex] && !c.create.key_secret_delivery_operation_id, 'KEY_DELIVERY_REPLAY_CLAIM_INVALID', 409);
        ready(draft, c, request.readyEvidenceId, now);
        assert(uuid.test(request.operationUuid) && !draft.operations[request.operationUuid] && !draft.keys[request.operationUuid], 'KEY_DELIVERY_ID_CONFLICT', 409);
        assert(request.keyRevision === c.key.revision, 'REVISION_CONFLICT', 409);
        assert(!Object.values(draft.operations).some(o => o.subject_id === c.key.key_ref_id && ['running', 'result_unknown'].includes(text(o.status))), 'OPERATION_IN_PROGRESS', 409);
        grant(draft, actor, request.stepUpId, text(c.key.key_ref_id), request.requestDigest, now);
        const intent: DomainRecord = { action: 'deliverKeySecret', ...structuredClone(c.scope), current_session_id: actor.sessionId!, ready_evidence_id: request.readyEvidenceId, expires_at: draft.evidenceRecords[request.readyEvidenceId]!.expires_at!, request_digest: request.requestDigest, step_up_id: request.stepUpId, idempotency_index: request.idempotencyIndex, key_revision: c.key.revision! };
        const id = request.operationUuid;
        draft.operations[id] = { operation_id: id, kind: 'key_secret_delivery', status: 'running', effect_state: 'unknown', remote_effect: 'none', credit_state: null, manual_hold: false, handling_case_id: null, subject_type: 'key', subject_id: c.key.key_ref_id!, consumer_id: actor.consumerId!, resource_id: null, binding_epoch: null, user_id: actor.userId, request_session_id: actor.sessionId!, original_create_operation_id: c.createId, ready_evidence_id: request.readyEvidenceId, intent, intent_digest: digest(intent), claim_fence: '1', claimed_at: now, created_at: now, updated_at: now, revision: '1', status_url: '/api/v1/operations/' + id, result_ref: { type: 'key', id: c.key.key_ref_id! }, error: null, processing_disposition: 'normal', simulation: false, one_time_response: true, evidence_refs: [request.readyEvidenceId] };
        draft.idempotency[request.idempotencyIndex] = { namespace: 'key-secret-delivery', permanent: true, fingerprint: request.requestDigest, operation_id: id, key_ref_id: c.key.key_ref_id!, create_operation_id: c.createId };
        c.create.key_secret_delivery_operation_id = id; c.create.updated_at = now; bump(c.create);
        c.key.secret_delivery_available = false; c.key.secret_delivery_operation_id = id; c.key.secret_delivery_expires_at = intent.expires_at!; bump(c.key);
        return { fresh: true, operationId: id, keyRefId: text(c.key.key_ref_id) };
}
/** Verifier-only reconstruction from an already bound real grant; no request body or plaintext is persisted. */
export function replayKeySecretDeliveryClaim(state: PlatformState, deps: KeySecretDeliveryDependencies, actor: Actor, request: KeySecretDeliveryReplayClaim): KeySecretDeliveryClaim {
    return financialAtomic(state, draft => { const now = deps.now(), c = original(draft, deps, actor, request.keyRefId, now); return freshClaim(draft, deps, actor, c, request, now); });
}

/** Pure claim. Permanent create linkage fences every duplicate/restart before source consumption. */
export function beginKeySecretDelivery(state: PlatformState, deps: KeySecretDeliveryDependencies, actor: Actor, request: KeySecretDeliveryRequest): KeySecretDeliveryClaim {
    return financialAtomic(state, draft => {
        const now = deps.now(); requestBody(request.input);
        const c = original(draft, deps, actor, text(request.input.params.id), now), fingerprint = commandDigest('deliverKeySecret', request.input), header = text(request.input.headers['idempotency-key']);
        assert(header.length >= 8 && header.length <= 200 && !/[\u0000-\u001f\u007f]/.test(header), 'IDEMPOTENCY_KEY_REQUIRED', 422);
        const index = 'key-secret-delivery/' + digest([actor.userId, actor.consumerId, c.createId, header]).slice(7), prior = draft.idempotency[index];
        if (prior) {
            const { op, intent } = delivery(draft, text(prior.operation_id));
            assert(prior.namespace === 'key-secret-delivery' && prior.permanent === true && prior.fingerprint === fingerprint && prior.create_operation_id === c.createId && prior.key_ref_id === c.key.key_ref_id && c.create.key_secret_delivery_operation_id === op.operation_id && intent.session_id === c.create.request_session_id, 'IDEMPOTENCY_CONFLICT', 409);
            return { fresh: false, operationId: text(op.operation_id), keyRefId: text(c.key.key_ref_id) };
        }
        if (c.create.key_secret_delivery_operation_id) {
            const { op, intent } = delivery(draft, text(c.create.key_secret_delivery_operation_id));
            assert(intent.create_operation_id === c.createId && intent.key_ref_id === c.key.key_ref_id && intent.session_id === c.create.request_session_id, 'KEY_DELIVERY_CLAIM_CORRUPT', 409);
            return { fresh: false, operationId: text(op.operation_id), keyRefId: text(c.key.key_ref_id) };
        }
        const match = request.input.headers['if-match'];
        assert(typeof match === 'string' && /^(?:[1-9][0-9]*|"[1-9][0-9]*")$/.test(match) && match.replaceAll('"', '') === c.key.revision, 'REVISION_CONFLICT', 409);
        return freshClaim(draft, deps, actor, c, { operationUuid: request.operationUuid, keyRefId: text(c.key.key_ref_id), readyEvidenceId: request.readyEvidenceId, requestDigest: fingerprint, stepUpId: text(request.input.headers['x-step-up-id']), idempotencyIndex: index, keyRevision: text(c.key.revision) }, now);
    });
}
/** Read-only app projection: readiness is independent evidence, never an aggregate availability assertion. */
export function keySecretDeliveryReadiness(state: PlatformState, deps: KeySecretDeliveryDependencies, actor: Actor, keyId: string): { evidenceId: string; expiresAt: string } | undefined {
    try {
        const now = deps.now(), c = original(state, deps, actor, keyId, now);
        if (c.create.key_secret_delivery_operation_id) return undefined;
        const candidates = Object.values(state.evidenceRecords).filter(e => e.kind === 'native_key_secret_ready' && e.subject_id === c.createId && e.target_digest === c.create.intent_digest);
        if (candidates.length !== 1) return undefined;
        const proof = ready(state, c, text(candidates[0]!.evidence_id), now);
        return { evidenceId: text(proof.evidence_id), expiresAt: text(proof.expires_at) };
    } catch { return undefined; }
}
/** Read-only source admission; a source must reread its own durable snapshot before consume. */
export function keySecretDeliveryDispatch(state: PlatformState, deps: KeySecretDeliveryDependencies, id: string): DomainRecord {
    const now = deps.now(), { op, intent } = delivery(state, id);
    assert(op.status === 'running' && op.revision === '1' && instant(now) >= instant(op.claimed_at) && instant(now) - instant(op.claimed_at) <= 30000, 'KEY_DELIVERY_FIRST_CONSUMPTION_ONLY', 409);
    const user = required(state.users[text(op.user_id)]), actor: Actor = { userId: user.id, consumerId: text(op.consumer_id), sessionId: text(op.request_session_id), audience: 'app', roles: user.roles };
    const c = original(state, deps, actor, text(op.subject_id), now);
    assert(c.create.key_secret_delivery_operation_id === id && c.key.secret_delivery_operation_id === id && c.key.secret_delivery_available === false && String(BigInt(text(intent.key_revision)) + 1n) === c.key.revision && Object.entries(c.scope).every(([k, v]) => digest(intent[k]) === digest(v)), 'KEY_DELIVERY_CURRENT_SCOPE_CHANGED', 409);
    ready(state, c, text(intent.ready_evidence_id), now);
    return structuredClone(intent);
}
/** A consumption receipt proves only source consumption. It never proves browser receipt. */
export function applyKeySecretDelivery(state: PlatformState, deps: KeySecretDeliveryDependencies, id: string, evidenceId: string): DomainRecord {
    return financialAtomic(state, draft => {
        const now = deps.now(), { op, intent } = delivery(draft, id), ns = object(intent.native_namespace);
        const proof = sourceEvidence(draft, evidenceId, 'native_key_secret_consumption', id, text(op.intent_digest), ns, now);
        const scope = Object.fromEntries(['create_operation_id', 'key_ref_id', 'user_id', 'consumer_id', 'session_id', 'native_user_id', 'native_key_id', 'native_namespace'].map(k => [k, intent[k]!])) as DomainRecord;
        const fact = exact(proof.payload, [...Object.keys(scope), 'delivery_operation_id', 'intent_digest', 'consumed_at']);
        assert(Object.entries(scope).every(([k, v]) => digest(fact[k]) === digest(v)) && fact.delivery_operation_id === id && fact.intent_digest === op.intent_digest && /^native-key-secret-consumption-sha256:[a-f0-9]{64}$/.test(text(proof.source_ref)) && fact.consumed_at === proof.issued_at && instant(fact.consumed_at) >= instant(op.claimed_at) && instant(fact.consumed_at) <= instant(now) && instant(fact.consumed_at) < instant(intent.expires_at), 'KEY_DELIVERY_CONSUMPTION_MISMATCH', 409);
        const key = required(draft.keys[text(op.subject_id)]), create = required(draft.operations[text(op.original_create_operation_id)]);
        assert(create.key_secret_delivery_operation_id === id && key.secret_delivery_operation_id === id && key.user_id === intent.user_id && key.consumer_id === intent.consumer_id && key.native_id === intent.native_key_id && key.native_instance === ns.instance && key.native_epoch === ns.epoch && key.native_environment === ns.environment && key.secret_delivery_available === false, 'KEY_DELIVERY_CURRENT_SCOPE_CHANGED', 409);
        if (op.status === 'succeeded') {
            assert(op.evidence_id === evidenceId && op.effect_state === 'confirmed' && op.source_consumed_at === fact.consumed_at, 'KEY_DELIVERY_ALREADY_APPLIED', 409);
            return structuredClone(op);
        }
        assert(['running', 'result_unknown'].includes(text(op.status)), 'KEY_DELIVERY_NOT_PENDING', 409);
        key.secret_delivery_available = false; key.secret_consumed_at = fact.consumed_at!; key.secret_consumption_evidence_id = evidenceId; bump(key);
        op.status = 'succeeded'; op.effect_state = 'confirmed'; op.manual_hold = false; op.processing_disposition = 'normal'; op.error = null;
        op.evidence_id = evidenceId; op.native_evidence_ref = evidenceId; op.evidence_refs = [text(op.ready_evidence_id), evidenceId]; op.source_consumed_at = fact.consumed_at!; op.updated_at = now; bump(op);
        return structuredClone(op);
    });
}
/** Unknown consumption is permanent uncertainty; hold does not permit another source POST. */
export function holdKeySecretDelivery(state: PlatformState, deps: KeySecretDeliveryDependencies, id: string, input: KeySecretDeliveryHold): DomainRecord {
    return financialAtomic(state, draft => {
        const now = deps.now(); instant(now); exact(input, ['reasonCode']);
        assert(/^[A-Z][A-Z0-9_]{1,79}$/.test(input.reasonCode), 'KEY_DELIVERY_HOLD_REASON_INVALID', 422);
        const { op } = delivery(draft, id), key = required(draft.keys[text(op.subject_id)]);
        if (op.status === 'succeeded' || op.status === 'result_unknown') return structuredClone(op);
        assert(op.status === 'running' && key.secret_delivery_operation_id === id, 'KEY_DELIVERY_NOT_PENDING', 409);
        key.secret_delivery_available = false; bump(key);
        op.status = 'result_unknown'; op.effect_state = 'unknown'; op.manual_hold = true; op.processing_disposition = 'manual_hold'; op.error = { code: input.reasonCode }; op.updated_at = now; bump(op);
        return structuredClone(op);
    });
}
