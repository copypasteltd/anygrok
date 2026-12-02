import { isIP } from 'node:net';
import {nativeKeySessionPolicy} from './native-key-session-policy.js';
import { keyRotationChildAuthorization, type NativeKeyRotationStage } from './key-rotation.js';
import {verifiedSessionContinuation} from './session-continuity.js';
import type { Actor, DomainRecord, EngineDependencies, EngineInput, PlatformState } from './types.js';
import { assertPermission } from './access-control.js';
import { commandDigest } from './context.js';
import { assertEvidenceRecords } from './evidence-registry.js';
import { financialAtomic } from './financial-evidence.js';
import { assert, bump, digest, object, required } from './utils.js';

export type NativeKeyOperationId = 'createKey' | 'updateKey' | 'revokeKey';
export type NativeKeyTransitionDependencies = Pick<EngineDependencies, 'now' | 'environment' | 'sessionIdleTtlMs'>;
export interface NativeKeyWriteIdentity {
    readonly environment: string;
    readonly instance: string;
    readonly epoch: string;
    readonly credentialVersionRef: string;
    readonly contractDigest: string;
    readonly approvedAt: string;
}
/** Server-owned policy. evidenceRef must name an independently registered policy, not a request assertion. */
export interface NativeKeyPolicy {
    readonly writeIdentity: NativeKeyWriteIdentity;
    readonly evidenceRef: string;
    readonly groups: { readonly official: string; readonly market: string };
    readonly accessProfiles: Readonly<Record<string, { readonly group: 'official' | 'market' }>>;
    readonly keyFields?: readonly ('expiry' | 'ip_allowlist')[];
}
export interface NativeKeyClaimInput extends NativeKeyPolicy {
    readonly operationId: NativeKeyOperationId;
    readonly input: EngineInput;
    /** Proposed identifiers only: existence, ownership and collisions are checked in the draft. */
    readonly operationUuid: string;
    readonly keyRefUuid: string;
}
export interface NativeKeyClaimResult { fresh: boolean; operationId: string; keyRefId: string }
export interface NativeKeyHoldInput { sendFence: string; reasonCode: string }
export interface NativeKeySourcePage { page: number; pages: number; total: number; response_digest: string }
export interface NativeKeyReadbackPayload {
    operation_id: string; consumer_id: string; native_user_id: string; native_key_id: string;
    group_id: string; name: string; prefix: string; status: 'active' | 'inactive';
    expires_at: string | null; ip_allowlist: string[]; command_digest: string; dispatch_id: string;
    observed_at: string; coverage: 'complete'; source_pages: NativeKeySourcePage[];
}

const sha = /^sha256:[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const kinds = { createKey: 'create_key', updateKey: 'update_key', revokeKey: 'revoke_key' } as const;
const permissions = { createKey: 'key:create', updateKey: 'key:update', revokeKey: 'key:revoke' } as const;
const s = (v: unknown): string => typeof v === 'string' ? v : '';
const nativeId = (v: unknown): v is string => typeof v === 'string' && /^[1-9][0-9]{0,18}$/.test(v) && BigInt(v) <= 9223372036854775807n;
function exact(value: unknown, allowed: readonly string[], mandatory: readonly string[] = allowed): DomainRecord {
    const row = object(value);
    assert(Object.keys(row).every(k => allowed.includes(k)) && mandatory.every(k => Object.hasOwn(row, k)), 'INVALID_REQUEST', 422);
    return row;
}
function safeText(value: unknown, max: number, empty = false): string {
    assert(typeof value === 'string' && (empty || value.length > 0) && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value), 'INVALID_REQUEST', 422);
    return value;
}
/** Date.parse alone accepts rolled-over days and offset-less local times. Reject both. */
function instant(value: unknown): number {
    const valueText = s(value);
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(valueText);
    assert(match, 'INVALID_TIMESTAMP', 422);
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    assert(year >= 1000 && month >= 1 && month <= 12 && day >= 1 && day <= days && Number(match[4]) < 24 && Number(match[5]) < 60 && Number(match[6]) < 60 && Number(match[7] ?? 0) <= 23 && Number(match[8] ?? 0) < 60 && Number.isFinite(Date.parse(valueText)), 'INVALID_TIMESTAMP', 422);
    return Date.parse(valueText);
}
function alias(row: DomainRecord, camel: string, snake: string): unknown {
    assert(row[camel] === undefined || row[snake] === undefined || row[camel] === row[snake], 'NATIVE_SESSION_AMBIGUOUS', 403);
    return row[camel] ?? row[snake];
}
function currentSession(state: PlatformState, deps: NativeKeyTransitionDependencies, actor: Actor, now: string): void {
    assert(actor.audience === 'app' && actor.sessionId, 'UNAUTHENTICATED', 401);
    const sessions = Object.values(state.sessions).filter(r => alias(r, 'sessionId', 'session_id') === actor.sessionId);
    assert(sessions.length === 1, 'UNAUTHENTICATED', 401);
    const session = sessions[0]!;
    assert(alias(session, 'userId', 'user_id') === actor.userId && session.audience === 'app' && !session.revokedAt && !session.revoked_at && session.simulation !== true && (session.status === undefined || session.status === 'active' || session.status === 'completed'), 'UNAUTHENTICATED', 401);
    const nowMs = instant(now), created = instant(alias(session, 'createdAt', 'created_at'));
    assert(created <= nowMs && instant(alias(session, 'expiresAt', 'expires_at')) > nowMs, 'NATIVE_SESSION_EXPIRED', 403);
    const last = instant(session.lastSeenAt ?? session.lastSeen ?? session.last_seen_at ?? alias(session, 'createdAt', 'created_at'));
    const idle = nativeKeySessionPolicy(state,{environment:deps.environment??String(state.consumers[actor.consumerId??'']?.environment??''),now,sessionId:actor.sessionId,...(deps.sessionIdleTtlMs===undefined?{}:{expectedIdleTtlMs:deps.sessionIdleTtlMs})}).idleTtlMs;
    assert(Number.isSafeInteger(idle) && idle > 0 && last <= nowMs && last >= created && nowMs - last < idle, 'NATIVE_SESSION_EXPIRED', 403);
}
interface Mapping { consumer: DomainRecord; consumerId: string; nativeId: string; environment: string; instance: string; epoch: string }
function mapping(state: PlatformState, deps: NativeKeyTransitionDependencies, actor: Actor, action: NativeKeyOperationId, now: string): Mapping {
    const user = state.users[actor.userId];
    assert(user && user.status === 'active', 'UNAUTHENTICATED', 401);
    currentSession(state, deps, actor, now);
    assert(user.roles.some(r => (r === 'consumer' || r === 'supplier') && actor.roles.includes(r)), 'FORBIDDEN', 403);
    assertPermission(state, actor, permissions[action], now);
    assert(actor.consumerId && actor.consumerId === user.consumerId, 'NOT_FOUND', 404);
    const con = required(state.consumers[actor.consumerId]);
    assert(con.consumer_id === actor.consumerId && con.user_id === user.id, 'NOT_FOUND', 404);
    assert(!state.demo && con.simulation === false && con.status === 'ready' && con.barrier !== true && nativeId(con.native_user_id), 'CAPABILITY_UNAVAILABLE', 503);
    const environment = safeText(con.environment, 100), instance = safeText(con.native_instance, 200), epoch = safeText(con.native_epoch, 200);
    assert(deps.environment === undefined || deps.environment === environment, 'NATIVE_MAPPING_CHANGED', 409);
    return { consumer: con, consumerId: actor.consumerId, nativeId: con.native_user_id, environment, instance, epoch };
}
/** Validate the immutable receipt projection too: a later aggregate verified boolean is not a source. */
function evidence(state: PlatformState, id: string, kind: string | readonly string[], subject: string, target: string, m: Mapping, now: string): DomainRecord {
    const row = assertEvidenceRecords(state, { ids: [id], kind, subjectId: subject, targetDigest: target, environment: m.environment, instance: m.instance, epoch: m.epoch, now, methods: ['native_http_verifier'] })[0]!;
    const receipt: DomainRecord = { kind: row.kind!, subject_id: row.subject_id!, target_digest: row.target_digest!, payload: row.payload!, payload_digest: row.payload_digest!, environment: row.environment!, instance: row.instance!, epoch: row.epoch!, issued_at: row.issued_at!, expires_at: row.expires_at!, source_ref: row.source_ref!, simulation: row.simulation! };
    assert(row.evidence_id === id && row.simulation === false && row.revoked_at === null && row.receipt_digest === digest(receipt) && safeText(row.issuer_id, 200) === row.verified_by && safeText(row.source_ref, 500), 'NATIVE_EVIDENCE_CORRUPT', 409);
    assert(instant(row.issued_at) <= instant(row.verified_at) && instant(row.verified_at) <= instant(now) && instant(row.expires_at) > instant(now), 'EVIDENCE_TIME_INVALID', 403);
    return row;
}
function policySnapshot(policy: NativeKeyPolicy): DomainRecord {
    return { write_identity: structuredClone(policy.writeIdentity) as unknown as DomainRecord, groups: structuredClone(policy.groups), access_profiles: structuredClone(policy.accessProfiles), key_fields: [...(policy.keyFields ?? [])] };
}
function checkedPolicy(state: PlatformState, policy: NativeKeyPolicy, m: Mapping, now: string): DomainRecord {
    const i = exact(policy.writeIdentity, ['environment', 'instance', 'epoch', 'credentialVersionRef', 'contractDigest', 'approvedAt']);
    assert(i.environment === m.environment && i.instance === m.instance && i.epoch === m.epoch && sha.test(s(i.contractDigest)), 'NATIVE_MAPPING_CHANGED', 409);
    const mappedNamespace = m.consumer.native_namespace === undefined ? {} : object(m.consumer.native_namespace);
    if (mappedNamespace.contract_digest !== undefined) assert(mappedNamespace.contract_digest === i.contractDigest, 'NATIVE_MAPPING_CONTRACT_CHANGED', 409);
    safeText(i.credentialVersionRef, 200);
    assert(instant(i.approvedAt) <= instant(now), 'NATIVE_POLICY_TIME_INVALID', 403);
    exact(policy.groups, ['official', 'market']);
    assert(nativeId(policy.groups.official) && nativeId(policy.groups.market) && policy.groups.official !== policy.groups.market, 'NATIVE_POLICY_INVALID', 422);
    object(policy.accessProfiles);
    assert(Object.keys(policy.accessProfiles).length > 0, 'NATIVE_POLICY_INVALID', 422);
    for (const [id, profile] of Object.entries(policy.accessProfiles)) {
        exact(profile, ['group']);
        assert(uuid.test(id) && (profile.group === 'official' || profile.group === 'market'), 'NATIVE_POLICY_INVALID', 422);
    }
    const fields = policy.keyFields ?? [];
    assert(fields.every(f => f === 'expiry' || f === 'ip_allowlist') && new Set(fields).size === fields.length, 'NATIVE_POLICY_INVALID', 422);
    const snapshot = policySnapshot(policy), target = digest(snapshot);
    const proof = evidence(state, safeText(policy.evidenceRef, 200), 'native_key_policy', m.instance, target, m, now);
    assert(digest(proof.payload) === target && instant(i.approvedAt) <= instant(proof.issued_at), 'NATIVE_POLICY_MISMATCH', 409);
    return snapshot;
}
function fromSnapshot(snapshot: DomainRecord, evidenceRef: string): NativeKeyPolicy {
    exact(snapshot, ['write_identity', 'groups', 'access_profiles', 'key_fields']);
    assert(Array.isArray(snapshot.key_fields), 'NATIVE_POLICY_INVALID', 422);
    return { writeIdentity: snapshot.write_identity as unknown as NativeKeyWriteIdentity, groups: snapshot.groups as unknown as NativeKeyPolicy['groups'], accessProfiles: snapshot.access_profiles as unknown as NativeKeyPolicy['accessProfiles'], keyFields: snapshot.key_fields as unknown as NonNullable<NativeKeyPolicy['keyFields']>, evidenceRef };
}
function ips(value: unknown): string[] {
    assert(Array.isArray(value) && value.length <= 32 && value.every(v => typeof v === 'string'), 'KEY_IP_PATTERN_UNSUPPORTED', 422);
    const list = value as string[];
    assert(new Set(list).size === list.length && list.every(v => v.length <= 80 && (isIP(v) !== 0 || /^([0-9]{1,3}[.]){3}[0-9]{1,3}[/](?:[0-9]|[12][0-9]|3[0-2])$/.test(v) && isIP(v.split('/')[0]!) === 4)), 'KEY_IP_PATTERN_UNSUPPORTED', 422);
    return list;
}
function keyPolicy(value: unknown, policy: NativeKeyPolicy, m: Mapping, now: string, fresh: boolean, revoke = false): DomainRecord {
    const row = exact(value, ['access_profile_id', 'expires_at', 'budget', 'ip_allowlist']);
    const profileId = s(row.access_profile_id), profile = Object.hasOwn(policy.accessProfiles, profileId) ? policy.accessProfiles[profileId] : undefined;
    assert(uuid.test(profileId) && profile, 'KEY_PROFILE_UNSUPPORTED', 422);
    assert(revoke || m.consumer.official_only !== true || profile.group === 'official', 'KEY_POLICY_RESTRICTED', 403);
    assert(row.budget === null, 'KEY_BUDGET_UNSUPPORTED', 422);
    if (row.expires_at !== null) {
        const expiry = instant(row.expires_at);
        assert(policy.keyFields?.includes('expiry'), 'KEY_EXPIRY_UNSUPPORTED', 422);
        if (fresh) assert(expiry > instant(now) + 1000 && expiry <= instant(now) + 3650 * 86400000, 'KEY_EXPIRY_UNSUPPORTED', 422);
    }
    const list = ips(row.ip_allowlist);
    assert(list.length === 0 || policy.keyFields?.includes('ip_allowlist'), 'KEY_IP_PATTERN_UNSUPPORTED', 422);
    return structuredClone(row);
}
function requestBody(action: NativeKeyOperationId, input: EngineInput): DomainRecord {
    exact(input.params, action === 'createKey' ? [] : ['id']);
    exact(input.query, []);
    if (action !== 'createKey') assert(uuid.test(s(input.params.id)), 'INVALID_REQUEST', 422);
    const row = action === 'createKey' ? exact(input.body, ['name', 'policy']) : action === 'updateKey' ? exact(input.body, ['name', 'policy', 'enabled'], []) : exact(input.body, ['reason_code', 'comment'], ['reason_code']);
    if (Object.hasOwn(row, 'name')) safeText(row.name, 80);
    if (action === 'updateKey') assert(Object.keys(row).length > 0 && (!Object.hasOwn(row, 'enabled') || typeof row.enabled === 'boolean'), 'INVALID_REQUEST', 422);
    if (action === 'revokeKey') assert(/^[a-zA-Z0-9_:-]{1,80}$/.test(s(row.reason_code)), 'INVALID_REQUEST', 422);
    if (action === 'revokeKey' && row.comment !== undefined) { const comment=safeText(row.comment,1000,true); assert(!/(?:Bearer[ ]+[A-Za-z0-9_.-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:access_token|refresh_token|authorization_code|client_secret|password|cookie)[ ]*[:=])/i.test(comment),'SENSITIVE_REASON_CONTENT_REJECTED',422); }
    if (row.policy !== undefined) exact(row.policy, ['access_profile_id', 'expires_at', 'budget', 'ip_allowlist']);
    digest(row); // Reject non-JSON input before taking a clone or consuming a grant.
    return structuredClone(row);
}
function ownedKey(state: PlatformState, actor: Actor, keyId: string, m: Mapping): DomainRecord {
    const row = required(state.keys[keyId]);
    assert(row.key_ref_id === keyId && row.user_id === actor.userId && row.consumer_id === m.consumerId && row.native_instance === m.instance && row.native_epoch === m.epoch && row.simulation === false && (row.native_environment === undefined || row.native_environment === m.environment), 'NOT_FOUND', 404);
    assert(/^[1-9][0-9]*$/.test(s(row.revision)), 'KEY_REVISION_INVALID', 409);
    return row;
}
function consumeStepUp(state: PlatformState, actor: Actor, action: NativeKeyOperationId, input: EngineInput, now: string): void {
    const id = input.headers['x-step-up-id'], grant = id ? state.stepUps[id] : undefined;
    assert(grant && grant.user_id === actor.userId && grant.session_id === actor.sessionId && grant.audience === 'app' && grant.verified === true && grant.simulation === false && grant.consumed_at === null && !grant.revoked_at, 'STEP_UP_REQUIRED', 403);
    assert(grant.action === action && grant.target_id === (input.params.id ?? null) && grant.intent_digest === commandDigest(action, input), 'STEP_UP_INTENT_MISMATCH', 403);
    assert(sha.test(s(grant.challenge_hash)) && safeText(grant.policy_version, 200) && instant(grant.verified_at) <= instant(now) && instant(grant.verified_at) < instant(grant.expires_at) && instant(grant.expires_at) > instant(now), 'STEP_UP_REQUIRED', 403);
    const credential = state.authenticators[s(grant.credential_id)];
    assert(credential && credential.credential_id === grant.credential_id && credential.user_id === actor.userId && credential.audience === 'app' && credential.status === 'active' && !credential.revoked_at && credential.simulation !== true, 'STEP_UP_REQUIRED', 403);
    grant.consumed_at = now;
}
function actionOf(op: DomainRecord): NativeKeyOperationId {
    const action = s(object(op.intent).action);
    assert(action === 'createKey' || action === 'updateKey' || action === 'revokeKey', 'KEY_OPERATION_INVALID', 409);
    assert(kinds[action] === op.kind, 'KEY_OPERATION_INVALID', 409);
    return action;
}
function integrity(op: DomainRecord, opId: string): { intent: DomainRecord; plan: DomainRecord; action: NativeKeyOperationId } {
    const intent = object(op.intent), plan = object(op.fixed_plan), action = actionOf(op);
    assert(op.operation_id === opId && uuid.test(opId) && op.subject_type === 'key' && op.simulation === false && op.intent_digest === digest(intent) && op.fixed_plan_digest === digest(plan).slice(7) && intent.fixed_plan_digest === op.fixed_plan_digest && intent.key_ref_id === op.subject_id && op.native_key_policy_digest === intent.native_key_policy_digest && op.native_key_policy_evidence_id === intent.native_key_policy_evidence_id && plan.expected_group === intent.expected_group && plan.operation_id === opId && plan.idempotency_key === 'native-control:' + opId && intent.idempotency_key === plan.idempotency_key && plan.actor === intent.native_actor_ref && plan.native_user_id === intent.native_user_ref && plan.native_instance === intent.native_instance && plan.native_epoch === intent.native_epoch && plan.native_environment === intent.environment && intent.request_user_id === op.user_id && intent.first_send_at === op.first_send_at && op.created_at === op.first_send_at && digest(plan.body) === digest(intent.payload) && op.send_fence === '1' && intent.send_fence === '1', 'KEY_PLAN_DIGEST_CHANGED', 409);
    assert(intent.request_digest === commandDigest(action, { params: action === 'createKey' ? {} : { id: s(op.subject_id) }, body: plan.body }), 'KEY_PLAN_DIGEST_CHANGED', 409);
    return { intent, plan, action };
}
function operationContext(state: PlatformState, deps: NativeKeyTransitionDependencies, opId: string, now: string) {
    const op = required(state.operations[opId]), data = integrity(op, opId);
    const roles = data.intent.requested_roles;
    assert(Array.isArray(roles) && roles.every(r => typeof r === 'string'), 'KEY_OPERATION_INVALID', 409);
    let actor: Actor = { userId: s(op.user_id), consumerId: s(op.consumer_id), sessionId: s(op.request_session_id), audience: 'app', roles: roles as string[] };
    if (op.rotation_parent_operation_id !== undefined || op.rotation_stage !== undefined || data.intent.rotation_parent_operation_id !== undefined || data.intent.rotation_stage !== undefined) {
        assert(op.rotation_parent_operation_id === data.intent.rotation_parent_operation_id && op.rotation_stage === data.intent.rotation_stage, 'KEY_ROTATION_CHILD_SCOPE_CHANGED', 409);
        const authorization = keyRotationChildAuthorization(state, deps, s(op.rotation_parent_operation_id), s(op.rotation_stage) as NativeKeyRotationStage);
        assert(authorization.request.operationUuid === opId && authorization.request.keyRefUuid === op.subject_id && authorization.actor.userId === op.user_id && authorization.actor.consumerId === op.consumer_id && verifiedSessionContinuation(state, s(op.user_id), 'app', s(authorization.actor.sessionId), s(op.request_session_id), now), 'KEY_ROTATION_CHILD_SCOPE_CHANGED', 409);
        actor = authorization.actor;
    }
    const m = mapping(state, deps, actor, data.action, now);
    assert(data.intent.consumer_id === m.consumerId && data.intent.native_user_ref === m.nativeId && data.intent.environment === m.environment && data.intent.native_instance === m.instance && data.intent.native_epoch === m.epoch && (op.rotation_parent_operation_id ? verifiedSessionContinuation(state, actor.userId, 'app', s(actor.sessionId), s(data.intent.request_session_id), now) : data.intent.request_session_id === actor.sessionId), 'NATIVE_MAPPING_CHANGED', 409);
    const snapshot = object(op.native_key_policy);
    assert(digest(snapshot) === data.intent.native_key_policy_digest && op.native_key_policy_digest === data.intent.native_key_policy_digest && op.native_key_policy_evidence_id === data.intent.native_key_policy_evidence_id, 'NATIVE_POLICY_MISMATCH', 409);
    const policy = fromSnapshot(snapshot, s(data.intent.native_key_policy_evidence_id));
    checkedPolicy(state, policy, m, now);
    const identity = policy.writeIdentity, ns = object(data.intent.native_namespace);
    assert(data.intent.credential_version_ref === identity.credentialVersionRef && data.intent.native_contract_digest === identity.contractDigest && ns.environment === m.environment && ns.instance === m.instance && ns.epoch === m.epoch && ns.actor_scope_ref === data.intent.native_actor_ref && ns.credential_version_ref === identity.credentialVersionRef && ns.contract_digest === identity.contractDigest && ns.created_at === identity.approvedAt, 'NATIVE_POLICY_MISMATCH', 409);
    const key = ownedKey(state, actor, s(op.subject_id), m);
    return { op, ...data, actor, m, key, policy };
}
/** Read-only final dispatch admission. It never consumes another grant or authorizes recovery resend. */
export function nativeKeyDispatchPlan(state: PlatformState, deps: NativeKeyTransitionDependencies, opId: string): DomainRecord {
    const now = deps.now(), current = operationContext(state, deps, opId, now);
    assert(current.op.status === 'running' && current.op.remote_effect === 'may_have_sent' && current.op.revision === '1' && instant(now) - instant(current.op.first_send_at) <= 30000, 'NATIVE_KEY_FIRST_SEND_NOT_CURRENT', 409);
    unchangedKey(current.key, current.op, current.intent); noSuccessor(state, current.op);
    return structuredClone(current.plan);
}
function unchangedKey(key: DomainRecord, op: DomainRecord, intent: DomainRecord): void {
    assert(key.revision === (op.held_key_revision ?? intent.key_revision), 'REVISION_CONFLICT', 409);
    assert(key.state !== 'revoked', 'KEY_REVOKED', 409);
}

/** Pure claim only; it neither dispatches nor enables any caller/factory. */
export function claimNativeKeyOperation(state: PlatformState, deps: NativeKeyTransitionDependencies, actor: Actor, request: NativeKeyClaimInput): NativeKeyClaimResult {
    return claimNativeKeyCore(state, deps, actor, request);
}
/** Only this narrowly named internal claim derives authority from the original, real rotateKey grant. */
export function claimNativeKeyRotationChild(state: PlatformState, deps: NativeKeyTransitionDependencies, parentId: string, stage: NativeKeyRotationStage): NativeKeyClaimResult {
    const authorization = keyRotationChildAuthorization(state, deps, parentId, stage);
    return claimNativeKeyCore(state, deps, authorization.actor, authorization.request, { parentId, stage });
}
function claimNativeKeyCore(state: PlatformState, deps: NativeKeyTransitionDependencies, actor: Actor, request: NativeKeyClaimInput, rotation?: { parentId: string; stage: NativeKeyRotationStage }): NativeKeyClaimResult {
    return financialAtomic(state, draft => {
        if (rotation) {
            const authority = keyRotationChildAuthorization(draft, deps, rotation.parentId, rotation.stage);
            assert(digest(authority.actor) === digest(actor) && digest(authority.request) === digest(request), 'KEY_ROTATION_PARENT_AUTHORIZATION_CHANGED', 409);
        }
        const now = deps.now(); instant(now);
        const action = request.operationId;
        assert(Object.hasOwn(kinds, action), 'KEY_OPERATION_INVALID', 422);
        const body = requestBody(action, request.input), m = mapping(draft, deps, actor, action, now);
        const snapshot = checkedPolicy(draft, request, m, now), fingerprint = commandDigest(action, request.input);
        const header = safeText(request.input.headers['idempotency-key'], 200);
        assert(header.length >= 8, 'IDEMPOTENCY_KEY_REQUIRED', 422);
        const index = 'native-control/' + digest([action, actor.userId, m.consumerId, request.input.params.id ?? '', header]).slice(7);
        const prior = draft.idempotency[index];
        if (prior) {
            assert(prior.namespace === 'native-control' && prior.permanent === true && prior.fingerprint === fingerprint, 'IDEMPOTENCY_CONFLICT', 409);
            const op = required(draft.operations[s(prior.operation_id)]), { intent } = integrity(op, s(prior.operation_id));
            ownedKey(draft, actor, s(prior.key_ref_id), m);
            assert(op.user_id === actor.userId && op.consumer_id === m.consumerId && op.subject_id === prior.key_ref_id && intent.action === action && intent.native_key_policy_digest === digest(snapshot) && intent.native_user_ref === m.nativeId && intent.native_instance === m.instance && intent.native_epoch === m.epoch && intent.environment === m.environment, 'NATIVE_MAPPING_CHANGED', 409);
            return { fresh: false, operationId: s(op.operation_id), keyRefId: s(prior.key_ref_id) };
        }
        assert(uuid.test(request.operationUuid) && uuid.test(request.keyRefUuid), 'INVALID_REQUEST', 422);
        assert(!draft.operations[request.operationUuid] && !draft.keys[request.operationUuid], 'NATIVE_KEY_ID_CONFLICT', 409);
        const keyId = action === 'createKey' ? request.keyRefUuid : s(request.input.params.id);
        assert(action === 'createKey' || request.keyRefUuid === keyId, 'NATIVE_KEY_ID_CONFLICT', 409);
        let key: DomainRecord | undefined, expectedPolicy: DomainRecord, expectedGroup: string;
        if (action === 'createKey') {
            assert(keyId !== request.operationUuid && !draft.keys[keyId] && !draft.operations[keyId], 'NATIVE_KEY_ID_CONFLICT', 409);
            assert(!Object.values(draft.operations).some(o => o.user_id === actor.userId && o.consumer_id === m.consumerId && o.kind === 'create_key' && ['running', 'result_unknown'].includes(s(o.status))), 'OPERATION_IN_PROGRESS', 409);
            expectedPolicy = keyPolicy(body.policy, request, m, now, true);
            expectedGroup = request.groups[request.accessProfiles[s(expectedPolicy.access_profile_id)]!.group];
        } else {
            key = ownedKey(draft, actor, keyId, m);
            assert(nativeId(key.native_id), 'STATE_UNMAPPED', 409);
            if (key.state === 'revoked') {
                assert(action === 'revokeKey', 'KEY_REVOKED', 409);
                const old = required(draft.operations[s(key.operation_id)]); integrity(old, s(old.operation_id));
                assert(old.kind === 'revoke_key' && old.subject_id === keyId && old.user_id === actor.userId && old.consumer_id === m.consumerId && old.status === 'succeeded' && old.remote_effect === 'verified', 'KEY_OPERATION_INVALID', 409);
                draft.idempotency[index] = { namespace: 'native-control', fingerprint, operation_id: old.operation_id!, key_ref_id: keyId, permanent: true };
                return { fresh: false, operationId: s(old.operation_id), keyRefId: keyId };
            }
            let controlled = false;
            if (key.state === 'result_unknown' && action === 'revokeKey') {
                const original = required(draft.operations[s(key.mapping_operation_id)]);
                const c = operationContext(draft, deps, s(original.operation_id), now);
                const proof = evidence(draft, s(key.native_key_mapping_evidence_id), 'native_key_mapping', s(original.operation_id), s(original.intent_digest), m, now);
                const fact = readback(proof, c.op, c.plan, m, now);
                assert(c.action === 'createKey' && c.op.native_key_mapping_evidence_id === proof.evidence_id && fact.native_key_id === key.native_id && fact.group_id === key.native_group_ref && fact.name === c.plan.native_name, 'STATE_UNMAPPED', 409);
                controlled = true;
            }
            assert(key.state === 'active' || key.state === 'disabled' || controlled, 'STATE_UNMAPPED', 409);
            const match = request.input.headers['if-match'] ?? request.input.headers['If-Match'];
            assert(typeof match === 'string' && /^(?:[1-9][0-9]*|"[1-9][0-9]*")$/.test(match) && match.replaceAll('"', '') === key.revision, 'REVISION_CONFLICT', 409);
            assert(!Object.values(draft.operations).some(o => o.subject_id === keyId && o.operation_id !== rotation?.parentId && ['running', 'result_unknown'].includes(s(o.status)) && !(controlled && o.operation_id === key!.mapping_operation_id && o.kind === 'create_key')), 'OPERATION_IN_PROGRESS', 409);
            expectedPolicy = keyPolicy(body.policy ?? key.policy, request, m, now, body.policy !== undefined, action === 'revokeKey');
            if (body.policy !== undefined) {
                const previous = object(key.policy);
                assert(previous.expires_at === expectedPolicy.expires_at || request.keyFields?.includes('expiry'), 'KEY_EXPIRY_UNSUPPORTED', 422);
                assert(digest(previous.ip_allowlist) === digest(expectedPolicy.ip_allowlist) || request.keyFields?.includes('ip_allowlist'), 'KEY_IP_PATTERN_UNSUPPORTED', 422);
            }
            const configuredGroup = request.groups[request.accessProfiles[s(expectedPolicy.access_profile_id)]!.group];
            const currentGroup = key.native_group_ref ?? key.native_group_id;
            assert(nativeId(currentGroup) && (key.native_group_id === undefined || key.native_group_id === currentGroup), 'STATE_UNMAPPED', 409);
            assert(controlled || body.policy !== undefined || currentGroup === configuredGroup, 'KEY_POLICY_MISMATCH', 409);
            expectedGroup = controlled ? currentGroup : configuredGroup;
        }
        if (!rotation) consumeStepUp(draft, actor, action, request.input, now);
        const id = request.operationUuid, nativeActor = 'user:' + m.nativeId, identity = request.writeIdentity;
        const plan: DomainRecord = { operation_id: id, actor: nativeActor, idempotency_key: 'native-control:' + id, native_user_id: m.nativeId, native_key_id: key?.native_id ?? null, native_instance: m.instance, native_epoch: m.epoch, native_environment: m.environment, native_name: action === 'createKey' ? 'agk_' + id.replaceAll('-', '') : key?.native_name ?? body.name ?? key?.name ?? '', body: structuredClone(body), expected_group: expectedGroup };
        const intent: DomainRecord = { consumer_id: m.consumerId, native_user_ref: m.nativeId, native_instance: m.instance, native_epoch: m.epoch, environment: m.environment, native_actor_ref: nativeActor, credential_version_ref: identity.credentialVersionRef, idempotency_key: plan.idempotency_key!, native_contract_digest: identity.contractDigest, native_namespace: { environment: m.environment, instance: m.instance, epoch: m.epoch, created_at: identity.approvedAt, contract_digest: identity.contractDigest, actor_scope_ref: nativeActor, credential_version_ref: identity.credentialVersionRef }, request_digest: fingerprint, action, payload: structuredClone(body), key_ref_id: keyId, key_revision: key?.revision ?? '1', expected_policy: structuredClone(expectedPolicy), expected_group: expectedGroup, expected_native_status: action === 'revokeKey' ? 'inactive' : action === 'createKey' ? 'active' : typeof body.enabled === 'boolean' ? body.enabled ? 'active' : 'inactive' : key?.state === 'active' ? 'active' : 'inactive', native_key_policy_digest: digest(snapshot), native_key_policy_evidence_id: request.evidenceRef, fixed_plan_digest: digest(plan).slice(7), requested_roles: [...actor.roles], request_user_id: actor.userId, request_session_id: actor.sessionId!, first_send_at: now, send_fence: '1' };
        if (rotation) { intent.rotation_parent_operation_id = rotation.parentId; intent.rotation_stage = rotation.stage; }
        const op: DomainRecord = { operation_id: id, kind: kinds[action], status: 'running', effect_state: 'unknown', credit_state: null, manual_hold: true, handling_case_id: null, subject_type: 'key', subject_id: keyId, consumer_id: m.consumerId, resource_id: null, binding_epoch: null, revision: '1', created_at: now, updated_at: now, first_send_at: now, replay_deadline: null, status_url: '/api/v1/operations/' + id, result_ref: { type: 'key', id: keyId }, error: null, processing_disposition: 'normal', user_id: actor.userId, simulation: false, remote_effect: 'may_have_sent', send_fence: '1', native_actor: nativeActor, native_key: 'native-control:' + id, intent, intent_digest: digest(intent), request_session_id: actor.sessionId!, fixed_plan: plan, fixed_plan_digest: digest(plan).slice(7), native_key_policy: snapshot, native_key_policy_digest: digest(snapshot), native_key_policy_evidence_id: request.evidenceRef };
        if (rotation) { op.rotation_parent_operation_id = rotation.parentId; op.rotation_stage = rotation.stage; }
        draft.operations[id] = op;
        draft.idempotency[index] = { namespace: 'native-control', fingerprint, operation_id: id, key_ref_id: keyId, permanent: true };
        if (action === 'createKey') draft.keys[keyId] = { key_ref_id: keyId, consumer_id: m.consumerId, user_id: actor.userId, name: body.name!, masked_prefix: '', state: 'creating', policy: structuredClone(expectedPolicy), revision: '1', created_at: now, observed_at: now, operation_id: id, secret_delivery_available: false, native_environment: m.environment, native_instance: m.instance, native_epoch: m.epoch, simulation: false };
        return { fresh: true, operationId: id, keyRefId: keyId };
    });
}

function markHeld(op: DomainRecord, key: DomainRecord, intent: DomainRecord, now: string, reason: string): void {
    assert(['running', 'result_unknown'].includes(s(op.status)) && op.remote_effect === 'may_have_sent', 'KEY_OPERATION_NOT_PENDING', 409);
    unchangedKey(key, op, intent);
    if (key.state !== 'result_unknown') { key.state = 'result_unknown'; key.secret_delivery_available = false; bump(key); }
    op.held_key_revision = key.revision!;
    op.status = 'result_unknown'; op.effect_state = 'unknown'; op.manual_hold = true; op.processing_disposition = 'manual_hold';
    op.error = { error: { code: reason, message: 'Native key operation requires independent evidence review.', request_id: op.operation_id!, operation_id: op.operation_id!, effect_state: 'unknown', retry: 'query_original_operation', details: [{ field: null, reason_code: reason }] } };
    op.updated_at = now; bump(op);
}
/** No caller-supplied outcome/status: this transition can only retain uncertainty. */
export function holdNativeKeyOperation(state: PlatformState, deps: NativeKeyTransitionDependencies, opId: string, input: NativeKeyHoldInput): DomainRecord {
    return financialAtomic(state, draft => {
        const now = deps.now(); instant(now);
        exact(input, ['sendFence', 'reasonCode']);
        assert(/^[A-Z][A-Z0-9_]{0,79}$/.test(input.reasonCode), 'INVALID_REQUEST', 422);
        const op = required(draft.operations[opId]), { intent } = integrity(op, opId);
        assert(input.sendFence === op.send_fence, 'STALE_SEND_FENCE', 409);
        const key = required(draft.keys[s(op.subject_id)]);
        assert(key.user_id === op.user_id && key.consumer_id === op.consumer_id && key.native_instance === intent.native_instance && key.native_epoch === intent.native_epoch, 'NOT_FOUND', 404);
        markHeld(op, key, intent, now, input.reasonCode);
        return structuredClone(op);
    });
}
function readback(proof: DomainRecord, op: DomainRecord, plan: DomainRecord, m: Mapping, now: string): DomainRecord {
    const fact = exact(proof.payload, ['operation_id', 'consumer_id', 'native_user_id', 'native_key_id', 'group_id', 'name', 'prefix', 'status', 'expires_at', 'ip_allowlist', 'command_digest', 'dispatch_id', 'observed_at', 'coverage', 'source_pages']);
    assert(fact.operation_id === op.operation_id && fact.dispatch_id === op.operation_id && fact.consumer_id === m.consumerId && fact.native_user_id === m.nativeId && nativeId(fact.native_key_id) && nativeId(fact.group_id) && fact.command_digest === digest(plan), 'NATIVE_KEY_READBACK_MISMATCH', 409);
    assert(fact.status === 'active' || fact.status === 'inactive', 'NATIVE_KEY_READBACK_INCOMPLETE', 409);
    safeText(fact.name, 200); safeText(fact.prefix, 160); ips(fact.ip_allowlist);
    if (fact.expires_at !== null) instant(fact.expires_at);
    assert(fact.coverage === 'complete' && instant(fact.observed_at) >= instant(op.first_send_at) && instant(fact.observed_at) <= instant(proof.issued_at) && instant(fact.observed_at) <= instant(now), 'NATIVE_KEY_READBACK_TIME_INVALID', 409);
    assert(Array.isArray(fact.source_pages) && fact.source_pages.length > 0 && fact.source_pages.length <= 1000, 'NATIVE_KEY_READBACK_INCOMPLETE', 409);
    const rows = fact.source_pages.map(p => exact(p, ['page', 'pages', 'total', 'response_digest']));
    const total = rows[0]!.total;
    assert(typeof total === 'number' && Number.isSafeInteger(total) && total >= 1, 'NATIVE_KEY_READBACK_INCOMPLETE', 409);
    assert(rows.every((r, i) => r.page === i + 1 && r.pages === rows.length && r.total === total && sha.test(s(r.response_digest))) && rows.length === Math.max(1, Math.ceil(total / 100)), 'NATIVE_KEY_READBACK_INCOMPLETE', 409);
    return fact;
}
function collision(state: PlatformState, keyId: string, fact: DomainRecord, m: Mapping): void {
    assert(!Object.entries(state.keys).some(([id, key]) => id !== keyId && key.native_instance === m.instance && key.native_epoch === m.epoch && key.native_id === fact.native_key_id), 'NATIVE_KEY_MAPPING_CONFLICT', 409);
}
function noSuccessor(state: PlatformState, op: DomainRecord): void {
    const originalRevision = BigInt(s(object(op.intent).key_revision));
    assert(!Object.values(state.operations).some(other => {
        if (other.operation_id === op.operation_id || other.subject_id !== op.subject_id || !['create_key', 'update_key', 'revoke_key'].includes(s(other.kind))) return false;
        const revision = s(object(other.intent).key_revision);
        return /^[1-9][0-9]*$/.test(revision) && BigInt(revision) >= originalRevision && (op.kind === 'create_key' || other.kind !== 'create_key');
    }), 'KEY_OPERATION_SUPERSEDED', 409);
}
function matchingFields(fact: DomainRecord, plan: DomainRecord, intent: DomainRecord, action: NativeKeyOperationId): void {
    const body = object(plan.body), policy = object(intent.expected_policy);
    assert(fact.group_id === plan.expected_group && fact.group_id === intent.expected_group, 'KEY_POLICY_MISMATCH', 409);
    assert(action === 'createKey' ? fact.name === plan.native_name : fact.native_key_id === plan.native_key_id && fact.name === (body.name ?? plan.native_name), 'NATIVE_KEY_READBACK_MISMATCH', 409);
    const expectedStatus = action === 'revokeKey' ? 'inactive' : typeof body.enabled === 'boolean' ? body.enabled ? 'active' : 'inactive' : action === 'createKey' ? 'active' : null;
    assert((expectedStatus === null || fact.status === expectedStatus) && fact.status === intent.expected_native_status, 'NATIVE_KEY_READBACK_MISMATCH', 409);
    if (action !== 'revokeKey') {
        assert(policy.expires_at === null ? fact.expires_at === null : fact.expires_at !== null && instant(fact.expires_at) === instant(policy.expires_at), 'KEY_POLICY_MISMATCH', 409);
        const expected = ips(policy.ip_allowlist).slice().sort(), observed = ips(fact.ip_allowlist).slice().sort();
        assert(digest(expected) === digest(observed), 'KEY_POLICY_MISMATCH', 409);
    }
}
function assertOriginalCreateIdentity(state: PlatformState, op: DomainRecord, fact: DomainRecord, m: Mapping, now: string): void {
    if (op.kind !== 'create_key' || op.native_create_receipt_evidence_id === undefined) return;
    const opId = s(op.operation_id), original = evidence(state, s(op.native_create_receipt_evidence_id), 'native_key_create_receipt', opId, s(op.intent_digest), m, now);
    const captured = exact(original.payload, ['operation_id', 'consumer_id', 'native_user_id', 'native_key_id', 'group_id', 'marker', 'command_digest', 'dispatch_id']);
    assert(captured.operation_id === opId && captured.consumer_id === op.consumer_id && captured.native_user_id === m.nativeId && captured.native_key_id === fact.native_key_id && captured.group_id === fact.group_id && captured.marker === fact.name && captured.command_digest === fact.command_digest && captured.dispatch_id === fact.dispatch_id && captured.dispatch_id === opId, 'NATIVE_KEY_ORIGINAL_CREATE_MISMATCH', 409);
}

/** Independently registered full readback only. Failed checks roll back the entire draft, including bindings. */
export function applyNativeKeyReadback(state: PlatformState, deps: NativeKeyTransitionDependencies, opId: string, evidenceId: string): DomainRecord {
    return financialAtomic(state, draft => {
        const now = deps.now(); instant(now);
        const c = operationContext(draft, deps, opId, now), { op, key, intent, plan, m, action } = c;
        const proof = evidence(draft, evidenceId, ['native_key_readback', 'native_key_mapping'], opId, s(op.intent_digest), m, now);
        const fact = readback(proof, op, plan, m, now);
        if (proof.kind === 'native_key_mapping') return recordNativeKeyMapping(draft, { ...deps, now: () => now }, opId, evidenceId);
        matchingFields(fact, plan, intent, action);
        assertOriginalCreateIdentity(draft, op, fact, m, now);
        if (op.status === 'succeeded') {
            assert(op.remote_effect === 'verified' && op.effect_state === 'confirmed' && op.evidence_id === evidenceId && key.native_id === fact.native_key_id, 'KEY_OPERATION_ALREADY_APPLIED', 409);
            return structuredClone(op);
        }
        assert(['running', 'result_unknown'].includes(s(op.status)) && op.remote_effect === 'may_have_sent', 'KEY_OPERATION_NOT_PENDING', 409);
        unchangedKey(key, op, intent); noSuccessor(draft, op); collision(draft, s(op.subject_id), fact, m);
        keyPolicy(intent.expected_policy, c.policy, m, now, false, action === 'revokeKey');
        if (action !== 'revokeKey') assert(c.policy.groups[c.policy.accessProfiles[s(object(intent.expected_policy).access_profile_id)]!.group] === fact.group_id, 'KEY_POLICY_MISMATCH', 409);
        assert(action === 'createKey' ? key.native_id === undefined || key.native_id === fact.native_key_id : key.native_id === plan.native_key_id, 'NATIVE_KEY_READBACK_MISMATCH', 409);
        key.native_id = fact.native_key_id!; key.native_group_id = fact.group_id!; key.native_group_ref = fact.group_id!;
        key.native_name = fact.name!; key.masked_prefix = fact.prefix!; key.native_expires_at = fact.expires_at!;
        key.native_ip_allowlist = structuredClone(fact.ip_allowlist!); key.native_environment = m.environment;
        key.native_status = fact.status!; key.native_observed_at = fact.observed_at!; key.observed_at = fact.observed_at!;
        key.native_observation_meta = { evidence_id: evidenceId, verification_method: proof.verification_method!, issuer_id: proof.issuer_id!, payload_digest: proof.payload_digest!, observed_at: fact.observed_at!, coverage: fact.coverage!, source_pages: structuredClone(fact.source_pages!) };
        key.evidence_id = evidenceId; key.evidence_refs = [evidenceId]; key.operation_id = opId;
        key.name = action === 'createKey' ? object(plan.body).name! : object(plan.body).name ?? key.name!;
        key.policy = structuredClone(intent.expected_policy!);
        key.state = action === 'revokeKey' ? 'revoked' : fact.status === 'active' ? 'active' : 'disabled';
        if (action === 'revokeKey') { key.revoked_at = fact.observed_at!; key.secret_delivery_available = false; }
        // Never assert secret availability here: only a separate trusted delivery store can do that.
        bump(key);
        op.status = 'succeeded'; op.effect_state = 'confirmed'; op.remote_effect = 'verified'; op.manual_hold = false;
        op.processing_disposition = 'normal'; op.error = null; op.evidence_id = evidenceId; op.native_evidence_ref = evidenceId;
        op.evidence_refs = [evidenceId]; op.updated_at = now; op.verified_at = now; bump(op);
        return structuredClone(op);
    });
}
/** Bind a signed original create response without claiming current Key state or secret delivery. */
export function recordNativeKeyCreateReceipt(state: PlatformState, deps: NativeKeyTransitionDependencies, opId: string, evidenceId: string): DomainRecord {
    return financialAtomic(state, draft => {
        const now = deps.now(); instant(now);
        const {op, key, intent, plan, m, action} = operationContext(draft, deps, opId, now);
        assert(action === 'createKey', 'KEY_OPERATION_INVALID', 409);
        const proof = evidence(draft, evidenceId, 'native_key_create_receipt', opId, s(op.intent_digest), m, now);
        const fact = exact(proof.payload, ['operation_id', 'consumer_id', 'native_user_id', 'native_key_id', 'group_id', 'marker', 'command_digest', 'dispatch_id']);
        assert(fact.operation_id === opId && fact.dispatch_id === opId && fact.consumer_id === m.consumerId && fact.native_user_id === m.nativeId && nativeId(fact.native_key_id) && fact.group_id === plan.expected_group && fact.marker === plan.native_name && fact.command_digest === digest(plan) && /^native-response-sha256:[a-f0-9]{64}$/.test(s(proof.source_ref)) && instant(proof.issued_at) >= instant(op.first_send_at), 'NATIVE_KEY_ORIGINAL_CREATE_MISMATCH', 409);
        if (op.native_create_receipt_evidence_id !== undefined) {
            assert(op.native_create_receipt_evidence_id === evidenceId, 'NATIVE_KEY_ORIGINAL_CREATE_CONFLICT', 409);
            return structuredClone(op);
        }
        assert(['running', 'result_unknown'].includes(s(op.status)) && op.remote_effect === 'may_have_sent' && key.state !== 'revoked', 'KEY_OPERATION_NOT_PENDING', 409);
        unchangedKey(key, op, intent); noSuccessor(draft, op);
        assert(key.native_id === undefined || key.native_id === fact.native_key_id, 'NATIVE_KEY_ORIGINAL_CREATE_MISMATCH', 409);
        assert(!Object.entries(draft.keys).some(([id, row]) => id !== op.subject_id && row.native_instance === m.instance && row.native_epoch === m.epoch && row.native_id === fact.native_key_id), 'NATIVE_KEY_MAPPING_CONFLICT', 409);
        op.native_create_receipt_evidence_id = evidenceId;
        op.native_create_receipt_source_ref = proof.source_ref!;
        op.original_create_captured_at = proof.issued_at!;
        op.evidence_refs = [...new Set([...(Array.isArray(op.evidence_refs) ? op.evidence_refs.filter((id): id is string => typeof id === 'string') : []), evidenceId])];
        op.updated_at = now; bump(op);
        return structuredClone(op);
    });
}

/** A mapping is sufficient only for controlled revoke, never for pretending an unknown create is active. */
export function recordNativeKeyMapping(state: PlatformState, deps: NativeKeyTransitionDependencies, opId: string, evidenceId: string): DomainRecord {
    return financialAtomic(state, draft => {
        const now = deps.now(); instant(now);
        const c = operationContext(draft, deps, opId, now), { op, key, intent, plan, m } = c;
        assert(c.action === 'createKey', 'KEY_OPERATION_INVALID', 409);
        const proof = evidence(draft, evidenceId, 'native_key_mapping', opId, s(op.intent_digest), m, now);
        const fact = readback(proof, op, plan, m, now);
        assert(fact.name === plan.native_name, 'NATIVE_KEY_READBACK_MISMATCH', 409);
        assertOriginalCreateIdentity(draft, op, fact, m, now);
        assert(key.native_id === undefined || key.native_id === fact.native_key_id, 'NATIVE_KEY_MAPPING_CONFLICT', 409);
        noSuccessor(draft, op); collision(draft, s(op.subject_id), fact, m);
        markHeld(op, key, intent, now, 'NATIVE_KEY_MAPPING_ONLY');
        key.native_id = fact.native_key_id!; key.native_name = fact.name!; key.native_group_id = fact.group_id!; key.native_group_ref = fact.group_id!;
        key.masked_prefix = fact.prefix!; key.native_status = fact.status!; key.native_expires_at = fact.expires_at!; key.native_ip_allowlist = structuredClone(fact.ip_allowlist!);
        key.mapping_operation_id = opId; key.native_key_mapping_evidence_id = evidenceId; key.mapping_authority_verified = true;
        key.observed_at = fact.observed_at!; key.secret_delivery_available = false; key.evidence_id = evidenceId; key.evidence_refs = [evidenceId]; bump(key);
        op.native_key_mapping_evidence_id = evidenceId; op.held_key_revision = key.revision!;
        return structuredClone(op);
    });
}

/** Validate a confirmed create using a current continued session without replaying or changing the original operation. */
export function nativeKeyVerifiedCreateForDelivery(state:PlatformState,deps:NativeKeyTransitionDependencies,actor:Actor,opId:string):DomainRecord{const now=deps.now(),op=required(state.operations[opId]),{intent,plan,action}=integrity(op,opId);if(op.rotation_parent_operation_id!==undefined){const authorization=keyRotationChildAuthorization(state,deps,s(op.rotation_parent_operation_id),s(op.rotation_stage) as NativeKeyRotationStage);assert(authorization.request.operationUuid===opId&&authorization.actor.userId===actor.userId&&authorization.actor.consumerId===actor.consumerId,'KEY_ROTATION_CHILD_SCOPE_CHANGED',409);}assert(action==='createKey'&&op.user_id===actor.userId&&op.consumer_id===actor.consumerId&&op.request_session_id===intent.request_session_id&&op.status==='succeeded'&&op.remote_effect==='verified'&&op.effect_state==='confirmed'&&verifiedSessionContinuation(state,actor.userId,'app',s(actor.sessionId),s(op.request_session_id),now),'KEY_DELIVERY_ORIGINAL_CREATE_REQUIRED',409);const m=mapping(state,deps,actor,action,now),key=ownedKey(state,actor,s(op.subject_id),m),policy=fromSnapshot(object(op.native_key_policy),s(op.native_key_policy_evidence_id));checkedPolicy(state,policy,m,now);assert(digest(op.native_key_policy)===op.native_key_policy_digest&&intent.native_key_policy_digest===op.native_key_policy_digest&&intent.consumer_id===m.consumerId&&intent.native_user_ref===m.nativeId&&intent.environment===m.environment&&intent.native_instance===m.instance&&intent.native_epoch===m.epoch,'NATIVE_POLICY_MISMATCH',409);const proof=evidence(state,s(op.evidence_id),'native_key_readback',opId,s(op.intent_digest),m,now),fact=readback(proof,op,plan,m,now);matchingFields(fact,plan,intent,action);assert(op.native_create_receipt_evidence_id,'NATIVE_KEY_ORIGINAL_CREATE_REQUIRED',409);assertOriginalCreateIdentity(state,op,fact,m,now);assert(key.operation_id===opId&&key.evidence_id===op.evidence_id&&key.native_id===fact.native_key_id&&key.native_group_ref===fact.group_id&&key.state==='active'&&fact.status==='active'&&key.native_name===fact.name&&key.masked_prefix===fact.prefix&&key.native_expires_at===fact.expires_at&&digest(key.native_ip_allowlist)===digest(fact.ip_allowlist),'KEY_DELIVERY_CURRENT_SCOPE_CHANGED',409);noSuccessor(state,op);return structuredClone(op);}
