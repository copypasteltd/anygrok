import { Context } from './context.js';
import {assertSupplyRefreshFacts} from './supply-refresh.js';
import type { Actor, DomainRecord, EngineDependencies, PlatformState } from './types.js';
import { assert, bump, digest, object, required, str, strings, text, utc } from './utils.js';
import { assertApprovalRecords, assertEvidenceRecords } from './evidence-registry.js';
import { assertPermission } from './access-control.js';
import { approvedSupplyPolicy, assertActivationEvidence, assertSharePolicyEnforceable, createPolicyVersion, namespaceRecord, setSupplyStage, shutdownSupplyPolicy, supplyNamespace } from './supply-lifecycle.js';
import type { SupplyNamespace, SupplyStage } from './supply-lifecycle.js';

export interface EconomicSubject { issuer: string; subject: string; team: string; product: string; }
export interface SupplyJobCommand {
    operationId: string; stage: SupplyStage; dispatchId: string; leaseToken: string; sendFence: string;
    userId: string; authorizationId: string | null; resourceId: string | null; bindingEpoch: string | null;
    namespace: SupplyNamespace; nativeAccountId: string | null; payload: DomainRecord; commandDigest: string;
}
export interface SupplyJobClaim { mode: 'dispatch' | 'resolve'; command: SupplyJobCommand; }
export interface SupplyIsolationSubject { user_id: string; consumer_id: string; native_user_id: string; platform_subject: string; identity_refs: DomainRecord[]; }
export interface SupplyLegacyKey { nativeKeyId: string; groupId: string | null; state: 'active' | 'inactive' | 'revoked'; }
interface IsolationProofScope { consumerUserId: string; consumerId: string; nativeUserId: string; }
interface ProofScope { userId: string; }
export type SupplyProofFacts =
    | (ProofScope & { stage: 'supply_auth_url'; authorizationId: string; callbackConfigId: string; nativeSessionRef: string; stateDigest: string; authorizationUrl: string; expiresAt: string })
    | (ProofScope & { stage: 'supply_exchange'; authorizationId: string; nativeSessionRef: string; credentialHandleRef: string; credentialHandleDigest: string; credentialExpiresAt: string; economicSubject: EconomicSubject; authorizationStatus: 'valid'; entitlementStatus: 'eligible'; entitlementEvidenceIds?: string[] })
    | (ProofScope & { stage: 'supply_create'; nativeAccountId: string; groupIds: string[]; bindingMarker: string; economicSubjectDigest: string })
    | (ProofScope & { stage: 'supply_stop'; nativeAccountId: string; schedulable: false; groupIds: string[]; stopEvidenceIds?: string[] })
    | (ProofScope & { stage: 'supply_policy_apply'; nativeAccountId: string; schedulable: false; groupIds: string[]; policyDigest: string; concurrencyLimit: number; enforcementEvidenceIds?: string[] })
    | (ProofScope & { stage: 'supply_enable'; nativeAccountId: string; schedulable: true; groupIds: string[]; policyDigest: string; activationEvidenceIds?: string[] })
    | (ProofScope & { stage: 'supply_credentials_destroy'; nativeAccountId: string; credentialHandleRef: string; disposition: 'destroyed' | 'account_deleted' })
    | (ProofScope & { stage: 'supply_upstream_revoke'; nativeAccountId: string; grantRef: string; revokedAt: string })
    | (ProofScope & IsolationProofScope & { stage: 'supply_consumer_stop'; userStatus: 'inactive'; drainEvidenceIds: string[] })
    | (ProofScope & IsolationProofScope & { stage: 'supply_consumer_inventory'; keys: SupplyLegacyKey[]; pages: { page: number; totalPages: number; totalItems: number; keyIds: string[]; evidenceId: string }[] })
    | (ProofScope & IsolationProofScope & { stage: 'supply_consumer_groups'; userStatus: 'inactive'; allowedGroupIds: string[]; restrictPublicGroups: true })
    | (ProofScope & IsolationProofScope & { stage: 'supply_legacy_key_migrate'; nativeKeyId: string; groupId: string; state: 'inactive' })
    | (ProofScope & IsolationProofScope & { stage: 'supply_isolation_readback'; userStatus: 'inactive'; allowedGroupIds: string[]; restrictPublicGroups: true; keys: SupplyLegacyKey[]; propagationEvidenceIds: string[]; enforcementEvidenceIds: string[] })
    | (ProofScope & { stage: 'supply_abort_resolve'; authorizationId: string; originalDispatchId: string | null; disposition: 'account_found' | 'no_account_created'; nativeAccountId: string | null; credentialHandleRef: string | null; resolutionEvidenceIds: string[] })
    | (ProofScope & { stage: 'supply_abort_stop'; authorizationId: string; nativeAccountId: string; schedulable: false; groupIds: string[] })
    | (ProofScope & { stage: 'supply_abort_credentials'; authorizationId: string; credentialHandleRef: string; nativeAccountId: string | null; disposition: 'local_destroyed' | 'account_deleted'; destructionEvidenceIds: string[] })
    | (ProofScope & { stage: 'supply_refresh'; nativeAccountId: string; health: 'healthy' | 'rate_limited' | 'exhausted' | 'reauth_required' | 'unknown'; observedAt: string; sourceUpdatedAt: string | null; includedRemaining: string | null; unit: string | null; source: string; upstreamObservation?:DomainRecord; capacityEvidenceIds?:string[] });
export interface SupplyJobProof { evidenceIds: string[]; observedAt: string; facts: SupplyProofFacts; }
export type SupplyJobOutcome = { kind: 'confirmed'; proof: SupplyJobProof } | { kind: 'unknown' | 'unsupported' | 'not_applied'; reason: string; evidenceIds?: string[] };
const sha = /^sha256:[0-9a-f]{64}$/;
const nativeId = (s: string) => /^[1-9][0-9]{0,18}$/.test(s) && BigInt(s) <= 9223372036854775807n;
function ownerContext(state: PlatformState, deps: EngineDependencies, op: DomainRecord): Context {
    const user = required(state.users[str(op, 'user_id')]);
    const actor: Actor = { userId: user.id, roles: user.roles, audience: 'app' };
    return new Context(state, deps, actor, { params: {}, query: {}, body: {}, headers: {} });
}
/** Economic identity NEVER falls back to a rotating credential handle, nickname or email. */
export function economicSubjectKey(namespace: SupplyNamespace, subject: EconomicSubject): string {
    for (const value of [namespace.environment, namespace.instanceId, namespace.instanceEpoch, subject.issuer, subject.subject, subject.team, subject.product]) assert(typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 300 && !['unknown', 'undefined', 'null'].includes(value.toLowerCase()), 'STABLE_ECONOMIC_SUBJECT_REQUIRED', 422);
    return digest({ environment: namespace.environment, issuer: subject.issuer, subject: subject.subject, team: subject.team, product: subject.product });
}
function proofPayload(command: SupplyJobCommand, proof: SupplyJobProof): DomainRecord {
    return { operation_id: command.operationId, dispatch_id: command.dispatchId, user_id: command.userId, authorization_id: command.authorizationId, resource_id: command.resourceId, binding_epoch: command.bindingEpoch, native_account_id: command.nativeAccountId, observed_at: proof.observedAt, facts: structuredClone(proof.facts) as unknown as DomainRecord };
}
export function supplyProofPayload(command: SupplyJobCommand, proof: SupplyJobProof): DomainRecord { return proofPayload(command, proof); }
const isolationStages: readonly SupplyStage[] = ['supply_consumer_stop', 'supply_consumer_inventory', 'supply_consumer_groups', 'supply_legacy_key_migrate', 'supply_isolation_readback'];
function identitySnapshot(state: PlatformState, userId: string): DomainRecord[] {
    return Object.values(state.identities).filter(i => i.userId === userId).map(i => ({ provider: i.provider, subject: i.subject })).sort((a, b) => digest(a).localeCompare(digest(b)));
}
function isolationResourceDigest(resource: DomainRecord): string { return digest({ resource_id: resource.resource_id, binding_epoch: resource.binding_epoch, economic_subject_key: resource.economic_subject_key }); }
function assertIsolationSubject(state: PlatformState, subject: DomainRecord, namespace: SupplyNamespace): void {
    const u = required(state.users[str(subject, 'user_id')]), consumer = required(state.consumers[str(subject, 'consumer_id')]);
    assert(u.consumerId === subject.consumer_id && u.subject === subject.platform_subject && consumer.user_id === u.id && consumer.native_user_id === subject.native_user_id && nativeId(str(subject, 'native_user_id')), 'RELATED_CONSUMER_MAPPING_CHANGED');
    assert(consumer.environment === namespace.environment && consumer.native_instance === namespace.instanceId && consumer.native_epoch === namespace.instanceEpoch, 'RELATED_CONSUMER_NAMESPACE_CHANGED');
    assert(Array.isArray(subject.identity_refs) && subject.identity_refs.length > 0 && digest(identitySnapshot(state, u.id)) === digest(subject.identity_refs), 'RELATED_IDENTITY_GRAPH_CHANGED');
}
/** Build from authority-reviewed identity/beneficiary graph, never infer relatedness from one user flag. */
export function prepareSupplierConsumerIsolation(c: Context, resource: DomainRecord, relatednessEvidenceIds: string[]): DomainRecord {
    const config = approvedSupplyPolicy(c, str(resource, 'policy_config_id')), policy = object(config.payload), namespace = supplyNamespace(policy);
    const rows = assertEvidenceRecords(c.state, { ids: relatednessEvidenceIds, kind: 'supply_actor_relatedness', subjectId: str(resource, 'resource_id'), targetDigest: isolationResourceDigest(resource), environment: namespace.environment, instance: namespace.instanceId, epoch: namespace.instanceEpoch, now: c.now, methods: ['independent_reconciliation', 'human_attestation', 'provider_signature'] });
    assert(rows.length === 1, 'RELATEDNESS_SNAPSHOT_AMBIGUOUS');
    const graph = object(rows[0]!.payload), subjects = graph.subjects;
    assert(Array.isArray(subjects) && subjects.length > 0 && subjects.length <= 100 && graph.coverage === 'reviewed_economic_subject_graph' && graph.economic_subject_key === resource.economic_subject_key && graph.supplier_user_id === resource.user_id && Array.isArray(graph.unresolved_identity_refs) && graph.unresolved_identity_refs.length === 0, 'RELATEDNESS_GRAPH_INCOMPLETE');
    const official = text(policy.official_group_id), market = [text(policy.market_group_id)];
    assert(nativeId(official) && official !== market[0] && graph.official_group_id === official && sameGroups(strings(graph.market_group_ids), market), 'ISOLATION_GROUP_SCOPE_MISMATCH');
    const keys = new Set<string>(), users = new Set<string>(), nativeUsers = new Set<string>();
    for (const value of subjects) {
        const subject = object(value); assertIsolationSubject(c.state, subject, namespace);
        const key = str(subject, 'consumer_id'); assert(!keys.has(key) && !users.has(str(subject, 'user_id')) && !nativeUsers.has(str(subject, 'native_user_id')), 'DUPLICATE_RELATED_SUBJECT'); keys.add(key); users.add(str(subject, 'user_id')); nativeUsers.add(str(subject, 'native_user_id'));
    }
    const owner = required(c.state.users[str(resource, 'user_id')]);
    assert(!owner.consumerId || keys.has(owner.consumerId), 'SUPPLIER_CONSUMER_OMITTED');
    const relation = { relation_version_id: str(graph, 'relation_version_id'), source_snapshot_ref: str(graph, 'source_snapshot_ref'), subjects: structuredClone(subjects).sort((a, b) => str(object(a), 'consumer_id').localeCompare(str(object(b), 'consumer_id'))) };
    return { resource_id: resource.resource_id!, binding_epoch: resource.binding_epoch!, economic_subject_key: resource.economic_subject_key!, native_namespace: namespaceRecord(namespace), official_group_id: official, market_group_ids: market, official_access_profile_id: text(policy.official_access_profile_id), relatedness_evidence_refs: relatednessEvidenceIds, relation, root_digest: isolationResourceDigest(resource), policy_config_id: config.config_id!, policy_digest: config.payload_digest! };
}
export function requestSupplierConsumerIsolation(c: Context, resource: DomainRecord, input: { relatednessEvidenceIds: string[]; approvalIds: string[] }): DomainRecord {
    assert(c.actor?.audience === 'ops' && c.user.id !== resource.user_id && c.user.status === 'active', 'ISOLATION_REVIEW_REQUIRED', 403);
    assertPermission(c.state, c.actor, 'supply:review', c.now, str(resource, 'resource_id'));
    assert(resource.sharing === 'paused' && resource.effective_schedulability === 'blocked' && ['pending_review', 'active'].includes(String(resource.lifecycle)), 'SUPPLY_STOP_REQUIRED');
    const plan = prepareSupplierConsumerIsolation(c, resource, input.relatednessEvidenceIds), planDigest = digest(plan);
    const prior = Object.values(c.state.operations).find(o => o.kind === 'supply_consumer_isolation' && o.subject_id === resource.resource_id && o.binding_epoch === resource.binding_epoch && ['queued', 'running', 'result_unknown'].includes(String(o.status)));
    if (prior) { assert(object(prior.intent).isolation_plan_digest === planDigest, 'ISOLATION_PLAN_CONFLICT'); return prior; }
    assert(!Object.values(c.state.operations).some(o => o.subject_id === resource.resource_id && o.binding_epoch === resource.binding_epoch && ['queued', 'running', 'result_unknown'].includes(String(o.status))), 'OPERATION_IN_PROGRESS');
    assertApprovalRecords(c.state, { ids: input.approvalIds, action: 'supply_isolate_consumers', subjectId: str(resource, 'resource_id'), targetDigest: planDigest, requesterId: str(resource, 'user_id'), now: c.now, consume: true });
    const op = c.operation('supply_consumer_isolation', 'supply', str(resource, 'resource_id'), { resource_id: resource.resource_id!, binding_epoch: resource.binding_epoch!, policy_config_id: resource.policy_config_id!, namespace: resource.native_namespace!, native_account_id: resource.native_account_id!, isolation_plan: plan, isolation_plan_digest: planDigest, approval_ids: input.approvalIds, requester_id: resource.user_id! }, str(resource, 'user_id'));
    op.binding_epoch = resource.binding_epoch!; op.isolation_subject_index = 0; op.isolation_results = []; op.isolation_inventory = null;
    const subjects = object(plan.relation).subjects as DomainRecord[];
    for (const subject of subjects) { const consumer = required(c.state.consumers[str(subject, 'consumer_id')]); consumer.barrier = true; consumer.supplier_isolation_state = 'stop_pending'; consumer.supplier_isolation_operation_id = op.operation_id!; bump(consumer); }
    resource.control_barrier = true; resource.isolation_state = 'migration_pending'; resource.isolation_operation_id = op.operation_id!; bump(resource);
    setIsolationStage(c, op, 'supply_consumer_stop'); return op;
}
/** Abort compensates only with new stop/delete intents; original exchange/create is never replayed. */
export function requestSupplyAuthorizationAbort(c: Context, auth: DomainRecord, reason: string): DomainRecord {
    assert(auth.user_id === c.user.id || c.actor?.audience === 'ops', 'NOT_FOUND', 404);
    if (auth.user_id !== c.user.id) assertPermission(c.state, c.actor!, 'supply:review', c.now, str(auth, 'authorization_id'));
    const r = typeof auth.resource_id === 'string' ? c.state.supplies[auth.resource_id] : null;
    assert(!r || r.lifecycle === 'pending_review' && r.effective_schedulability === 'blocked', 'ACTIVE_RESOURCE_REQUIRES_REVOKE');
    const existing = Object.values(c.state.operations).find(o => o.kind === 'supply_abort' && o.subject_id === auth.authorization_id && ['queued', 'running', 'result_unknown'].includes(String(o.status)));
    if (existing) return existing;
    const config = shutdownSupplyPolicy(c, str(auth, 'policy_config_id')), namespace = supplyNamespace(object(config.payload));
    const original = typeof auth.operation_id === 'string' ? c.state.operations[auth.operation_id] : null;
    const originalCommand = original?.stage_command ? structuredClone(original.stage_command) : null;
    const knownAccount = typeof auth.native_account_id === 'string' ? auth.native_account_id : null;
    const op = c.operation('supply_abort', 'authorization', str(auth, 'authorization_id'), { authorization_id: auth.authorization_id!, policy_config_id: config.config_id!, namespace: namespaceRecord(namespace), original_operation_id: original?.operation_id ?? null, original_dispatch_id: originalCommand ? object(originalCommand).dispatchId! : null, original_command_digest: originalCommand ? object(originalCommand).commandDigest! : null, original_stage: original?.supply_stage ?? null, reason_code: text(reason), native_account_id: knownAccount, credential_handle_ref: auth.credential_handle_ref ?? auth.credential_cleanup_ref ?? null }, str(auth, 'user_id'));
    if (original) { const alreadySucceeded = original.status === 'succeeded'; original.stage_lease_token = c.id(); original.stage_status = 'aborted_no_replay'; original.status = alreadySucceeded ? 'succeeded' : original.stage_sent_at ? 'result_unknown' : 'definitively_not_applied'; original.manual_hold = true; original.processing_disposition = 'abort_compensation_pending'; original.abort_operation_id = op.operation_id!; c.finishOutbox(original); bump(original); }
    auth.state = 'abort_requested'; auth.cleanup_status = 'resolution_pending'; auth.cleanup_operation_id = op.operation_id!; auth.upstream_revocation_status = 'pending'; bump(auth);
    if (r) { r.control_barrier = true; r.effective_schedulability = 'blocked'; r.cleanup_operation_id = op.operation_id!; bump(r); }
    setSupplyStage(c, op, 'supply_abort_resolve', { authorization_id: auth.authorization_id!, original_operation_id: original?.operation_id ?? null, original_dispatch_id: originalCommand ? object(originalCommand).dispatchId! : null, original_command_digest: originalCommand ? object(originalCommand).commandDigest! : null, original_stage: original?.supply_stage ?? null, native_account_id: knownAccount, credential_handle_ref: auth.credential_handle_ref ?? auth.credential_cleanup_ref ?? null });
    return op;
}
function currentIsolationSubject(op: DomainRecord): DomainRecord { return object((object(object(object(op.intent).isolation_plan).relation).subjects as DomainRecord[])[Number(op.isolation_subject_index)]); }
function setIsolationStage(c: Context, op: DomainRecord, stage: SupplyStage, extra: DomainRecord = {}): void {
    const plan = object(object(op.intent).isolation_plan), subject = currentIsolationSubject(op);
    setSupplyStage(c, op, stage, { isolation_plan_digest: object(op.intent).isolation_plan_digest!, resource_id: op.resource_id!, binding_epoch: op.binding_epoch!, consumer_user_id: subject.user_id!, consumer_id: subject.consumer_id!, native_user_id: subject.native_user_id!, official_group_id: plan.official_group_id!, allowed_group_ids: [plan.official_group_id!], restrict_public_groups: true, user_status: 'inactive', ...extra });
}
function assertIsolationPlan(c: Context, resource: DomainRecord, op: DomainRecord): void {
    const intent = object(op.intent), plan = object(intent.isolation_plan), namespace = supplyNamespace(object(c.state.configs[str(intent, 'policy_config_id')]!.payload));
    assert(intent.isolation_plan_digest === digest(plan) && plan.root_digest === isolationResourceDigest(resource), 'ISOLATION_PLAN_CHANGED');
    assertApprovalRecords(c.state, { ids: strings(intent.approval_ids), action: 'supply_isolate_consumers', subjectId: str(resource, 'resource_id'), targetDigest: str(intent, 'isolation_plan_digest'), requesterId: str(resource, 'user_id'), now: c.now });
    assertEvidenceRecords(c.state, { ids: strings(plan.relatedness_evidence_refs), kind: 'supply_actor_relatedness', subjectId: str(resource, 'resource_id'), targetDigest: str(plan, 'root_digest'), environment: namespace.environment, instance: namespace.instanceId, epoch: namespace.instanceEpoch, now: c.now });
    for (const subject of object(plan.relation).subjects as DomainRecord[]) { assertIsolationSubject(c.state, subject, namespace); const consumer = c.state.consumers[str(subject, 'consumer_id')]!; assert(consumer.barrier === true && consumer.supplier_isolation_operation_id === op.operation_id, 'RELATED_CONSUMER_BARRIER_CHANGED'); }
}
/** Call inside a short local transaction; commit the send marker BEFORE any HTTP dispatch. */
export function claimSupplyJob(state: PlatformState, deps: EngineDependencies, operationId: string): SupplyJobClaim | null {
    const op = required(state.operations[operationId]);
    if (!op.supply_stage || ['succeeded', 'definitively_not_applied'].includes(String(op.status)) || ['expired', 'aborted_no_replay'].includes(String(op.stage_status)) || op.stage_status === 'held' && !op.stage_command) return null;
    assert(!state.demo && !deps.demo && op.simulation !== true, 'NATIVE_ONLY', 503);
    const c = ownerContext(state, deps, op), intent = object(op.intent);
    const stopping = ['supply_stop', 'supply_credentials_destroy', 'supply_upstream_revoke', 'supply_abort_resolve', 'supply_abort_stop', 'supply_abort_credentials', ...isolationStages].includes(String(op.supply_stage));
    assert(c.user.status === 'active' || stopping, 'ACCOUNT_RESTRICTED', 403);
    const policy = stopping ? shutdownSupplyPolicy(c, str(intent, 'policy_config_id')) : approvedSupplyPolicy(c, str(intent, 'policy_config_id')), namespace = supplyNamespace(object(policy.payload));
    if (deps.environment) assert(deps.environment === namespace.environment, 'NATIVE_MAPPING_CHANGED');
    assert(digest(intent.namespace) === digest(namespaceRecord(namespace)), 'NATIVE_MAPPING_CHANGED');
    const resourceId = op.subject_type === 'supply' ? str(op, 'subject_id') : typeof op.resource_id === 'string' ? op.resource_id : null;
    const authId = op.subject_type === 'authorization' ? str(op, 'subject_id') : null;
    const resource = resourceId ? required(state.supplies[resourceId]) : null;
    if (resource) {
        if (op.kind === 'supply_consumer_isolation') assertIsolationPlan(c, resource, op);
        if (['supply_resume', 'supply_activate'].includes(String(op.kind)) && ['supply_policy_apply', 'supply_enable'].includes(String(op.supply_stage))) assertActivationEvidence(c, resource);
        assert(resource.user_id === op.user_id && resource.binding_epoch === op.binding_epoch && digest(resource.native_namespace) === digest(namespaceRecord(namespace)), 'NATIVE_MAPPING_CHANGED');
        if (intent.native_account_id) assert(intent.native_account_id === resource.native_account_id, 'NATIVE_MAPPING_CHANGED');
    }
    if (op.stage_status === 'ready' && ['supply_exchange', 'supply_create'].includes(String(op.supply_stage))) {
        const expiry = object(op.stage_payload)[op.supply_stage === 'supply_exchange' ? 'handle_expires_at' : 'credential_expires_at'];
        if (!expiry || utc(expiry) <= c.now) { hold(c, op, 'SUPPLY_SECRET_HANDLE_EXPIRED'); return null; }
    }
    const previous = op.stage_command ? object(op.stage_command) : null;
    const mode = op.stage_status === 'ready' && op.stage_sent_at === null ? 'dispatch' : 'resolve';
    const dispatchId = str(op, 'stage_dispatch_id');
    if (mode === 'resolve') assert(previous && previous.dispatchId === dispatchId, 'SUPPLY_COMMAND_MISSING');
    // Lease replacement is resolution-only, so no second sender can be authorized.
    const lease = c.id(), fence = (BigInt(String(op.stage_fence ?? '0')) + 1n).toString();
    const base: DomainRecord = previous ? { ...previous } : { operationId, stage: str(op, 'supply_stage'), dispatchId, userId: str(op, 'user_id'), authorizationId: authId, resourceId, bindingEpoch: resource ? str(resource, 'binding_epoch') : null, namespace: { ...namespace }, nativeAccountId: resource ? resource.native_account_id ?? null : object(op.stage_payload).native_account_id ?? null, payload: structuredClone(object(op.stage_payload)) };
    delete base.commandDigest; delete base.leaseToken; delete base.sendFence;
    const commandDigest = digest(base);
    const command = { ...base, commandDigest, leaseToken: lease, sendFence: fence } as unknown as SupplyJobCommand;
    op.stage_command = structuredClone(command) as unknown as DomainRecord;
    op.stage_fence = fence; op.stage_lease_token = lease; op.stage_status = mode === 'dispatch' ? 'sent' : 'resolving';
    if (mode === 'dispatch') op.stage_sent_at = c.now;
    op.status = 'running'; op.effect_state = 'unknown'; op.remote_effect = 'may_have_sent'; bump(op);
    return { mode, command };
}
function hold(c: Context, op: DomainRecord, reason: string): void {
    op.status = 'result_unknown'; op.stage_status = 'held'; op.effect_state = 'unknown'; op.manual_hold = true; op.processing_disposition = 'manual_hold'; op.error = { code: reason }; op.updated_at = c.now; bump(op); c.finishOutbox(op);
    if (typeof op.resource_id === 'string' && c.state.supplies[op.resource_id]) { const r = c.state.supplies[op.resource_id]!;if(op.kind==='supply_refresh'){r.capacity_refresh_failed=true;r.last_operation_id=op.operation_id!;} r.control_barrier = true; r.native_sync = 'unknown'; if (r.effective_schedulability !== 'blocked') r.effective_schedulability = 'disabling'; bump(r); }
    if (!op.handling_case_id) { const id = c.id(); op.handling_case_id = id; c.state.reconciliationCases[id] = { case_id: id, status: 'open', subject_type: op.subject_type!, subject_id: op.subject_id!, reason_codes: [reason], evidence_refs: [], manual_hold: true, revision: '1' }; }
}
function complete(c: Context, op: DomainRecord): void {
    op.stage_status = 'confirmed'; op.manual_hold = false; op.processing_disposition = 'normal'; op.error = null; c.done(op);
}
function sameGroups(actual: string[], expected: string[]): boolean { return new Set(actual).size === actual.length && digest([...actual].sort()) === digest([...expected].sort()); }
function bindingProvenance(c: Context, resource: DomainRecord, policy: DomainRecord): DomainRecord {
    const auth = typeof resource.authorization_id === 'string' ? c.state.supplyAuthorizations[resource.authorization_id] : undefined;
    const app = auth && typeof auth.application_id === 'string' ? c.state.supplyApplications[auth.application_id] : undefined;
    return { share_policy_version_id: policy.policy_version_id ?? null, sharing_rule_version_id: policy.sharing_rule_version_id ?? null, policy_config_id: resource.policy_config_id ?? null, consent_record_ref: app?.consent_record_ref ?? null, consent_digest: app?.consent_digest ?? null, agreement_version_ids: app?.agreement_version_ids ?? [], qualification_approval_ids: app?.qualification_approval_ids ?? [], qualification_evidence_refs: app?.qualification_evidence_refs ?? [], activation_approval_ids: resource.activation_approval_ids ?? [], approval_ref: resource.activation_approval_ids ?? [] };
}
function persistBinding(c: Context, r: DomainRecord, nextPolicy: DomainRecord): void {
    const next = (BigInt(str(r, 'binding_epoch')) + 1n).toString();
    assert(!c.state.bindingEpochs[str(r, 'resource_id') + '/' + next], 'BINDING_EPOCH_EXISTS');
    r.binding_epoch = next; r.ownership_version_id = c.id(); r.policy = structuredClone(nextPolicy);
    c.state.bindingEpochs[str(r, 'resource_id') + '/' + next] = { resource_id: r.resource_id!, binding_epoch: next, user_id: r.user_id!, supplier_id: r.supplier_id!, ownership_version_id: r.ownership_version_id, economic_subject_key: r.economic_subject_key ?? null, native_namespace: r.native_namespace ?? null, native_account_id: r.native_account_id ?? null, policy: structuredClone(nextPolicy), ...bindingProvenance(c, r, nextPolicy), started_at: c.now, simulation: c.state.demo };
}
export function createNativeQuarantinedSupply(c: Context, auth: DomainRecord, policy: DomainRecord): DomainRecord {
    const namespace = supplyNamespace(policy), economic = object(auth.economic_subject) as unknown as EconomicSubject;
    const key = economicSubjectKey(namespace, economic), account = str(auth, 'native_account_id');
    assert(nativeId(account), 'INVALID_NATIVE_ACCOUNT');
    const economicConflict = Object.values(c.state.supplies).find(r => r.economic_subject_key === key && r.user_id !== auth.user_id);
    assert(!economicConflict, 'ECONOMIC_SUBJECT_OWNER_CONFLICT');
    const duplicateNative = [...Object.values(c.state.supplies), ...Object.values(c.state.bindingEpochs)].find(r => digest(r.native_namespace ?? null) === digest(namespaceRecord(namespace)) && r.native_account_id === account && r.economic_subject_key !== key);
    assert(!duplicateNative, 'NATIVE_ACCOUNT_OWNER_CONFLICT');
    let row = Object.values(c.state.supplies).find(r => r.economic_subject_key === key && r.user_id === auth.user_id);
    if (row) {
        assert(['revoked', 'local_disabled', 'reauth_required'].includes(String(row.lifecycle)) && row.effective_schedulability === 'blocked', 'ECONOMIC_SUBJECT_ALREADY_BOUND');
        const oldBindings = Array.isArray(row.native_binding_history) ? row.native_binding_history : [];
        row.native_binding_history = [...oldBindings, { native_namespace: row.native_namespace!, native_account_id: row.native_account_id!, binding_epoch: row.binding_epoch!, credential_handle_ref: row.credential_handle_ref ?? null }];
        row.native_namespace = namespaceRecord(namespace); row.policy_config_id = auth.policy_config_id!;
        row.native_account_id = account; row.credential_handle_ref = auth.credential_handle_ref!; row.authorization_id = auth.authorization_id!;
        persistBinding(c, row, createPolicyVersion(c, row, { ...object(row.policy), sharing_enabled: false, window_policy_version_id: null, window_policy_snapshot: null })); row.lifecycle = 'pending_review'; row.sharing = 'paused'; row.risk_eligibility = 'pending'; row.authorization_status = 'valid'; bump(row);
        return row;
    }
    const id = c.id(), ownerVersion = c.id();
    row = { resource_id: id, binding_epoch: '1', ownership_version_id: ownerVersion, economic_subject_key: key, economic_subject: structuredClone(auth.economic_subject!), native_namespace: namespaceRecord(namespace), native_account_id: account, credential_handle_ref: auth.credential_handle_ref!, authorization_id: auth.authorization_id!, policy_config_id: auth.policy_config_id!, lifecycle: 'pending_review', sharing: 'paused', health: 'healthy', authorization_status: 'valid', risk_eligibility: 'pending', paid_isolation: 'included_only_verified', effective_schedulability: 'blocked', native_sync: 'observed', control_barrier: true, observed_at: c.now, revision: '1', blocking_reasons: ['OPS_REVIEW_REQUIRED'], user_id: auth.user_id!, supplier_id: auth.supplier_id!, last_operation_id: auth.operation_id!, simulation: false };
    const initialPolicy = { sharing_enabled: false, access_profile_id: strings(policy.access_profile_ids)[0]!, commercial_permission_version_id: auth.policy_config_id!, paid_boundary: 'included_only', concurrency_limit: 1, window_policy_version_id: null, sharing_rule_version_id: policy.sharing_rule_version_id ?? null };
    row.policy = createPolicyVersion(c, row, initialPolicy);
    c.state.supplies[id] = row;
    c.state.bindingEpochs[id + '/1'] = { resource_id: id, binding_epoch: '1', supplier_id: auth.supplier_id!, user_id: auth.user_id!, ownership_version_id: ownerVersion, economic_subject_key: key, native_namespace: namespaceRecord(namespace), native_account_id: account, policy: structuredClone(row.policy), ...bindingProvenance(c, row, object(row.policy)), started_at: c.now, simulation: false };
    return row;
}
/** Apply only after the adapter persisted and verified the exact immutable evidence receipt. */
export function applySupplyJobOutcome(state: PlatformState, deps: EngineDependencies, claim: SupplyJobClaim, outcome: SupplyJobOutcome): DomainRecord {
    const command = claim.command, op = required(state.operations[command.operationId]), c = ownerContext(state, deps, op);
    assert(op.stage_lease_token === command.leaseToken && op.stage_fence === command.sendFence && op.stage_dispatch_id === command.dispatchId && op.supply_stage === command.stage, 'STALE_SUPPLY_WORKER');
    assert(digest(object(op.stage_command)) === digest(command), 'SUPPLY_COMMAND_MISMATCH');
    const stopping = ['supply_stop', 'supply_credentials_destroy', 'supply_upstream_revoke', 'supply_abort_resolve', 'supply_abort_stop', 'supply_abort_credentials', ...isolationStages].includes(command.stage);
    const resource = command.resourceId ? required(state.supplies[command.resourceId]) : null;
    if (resource) assert(resource.user_id === command.userId && resource.binding_epoch === command.bindingEpoch && resource.native_account_id === command.nativeAccountId && digest(resource.native_namespace) === digest(namespaceRecord(command.namespace)), 'NATIVE_MAPPING_CHANGED');
    if (resource && op.kind === 'supply_consumer_isolation') assertIsolationPlan(c, resource, op);
    const auth = command.authorizationId ? required(state.supplyAuthorizations[command.authorizationId]) : null;
    if (outcome.kind !== 'confirmed') {
        if (command.stage === 'supply_refresh' && resource) resource.capacity_refresh_failed = true;
        if (auth && op.kind === 'supply_abort') { auth.cleanup_status = outcome.kind === 'unsupported' ? 'capability_unavailable' : 'result_unknown'; auth.upstream_revocation_status = 'pending'; bump(auth); }
        if (['supply_credentials_destroy', 'supply_upstream_revoke'].includes(command.stage) && outcome.kind === 'unsupported' && resource) {
            resource.lifecycle = 'local_disabled'; resource.upstream_revocation_status = 'pending'; resource.effective_schedulability = 'blocked'; resource.control_barrier = true; resource.blocking_reasons = ['UPSTREAM_REVOCATION_PENDING'];
            if (command.stage === 'supply_credentials_destroy') { resource.credential_status = 'destruction_pending'; resource.blocking_reasons = ['CREDENTIAL_DESTRUCTION_PENDING', 'UPSTREAM_REVOCATION_PENDING']; }
            op.local_disposition = 'local_disabled'; op.upstream_revocation_status = 'pending';
        }
        hold(c, op, outcome.kind === 'unsupported' ? 'SUPPLY_CAPABILITY_UNSUPPORTED' : outcome.reason); return op;
    }
    const config = stopping ? shutdownSupplyPolicy(c, str(object(op.intent), 'policy_config_id')) : approvedSupplyPolicy(c, str(object(op.intent), 'policy_config_id')), p = object(config.payload), n = supplyNamespace(p);
    const proof = outcome.proof, facts = proof.facts;
    assert(facts.stage === command.stage && facts.userId === command.userId && utc(proof.observedAt) <= c.now && utc(proof.observedAt) >= utc(op.stage_sent_at), 'SUPPLY_PROOF_SCOPE_MISMATCH');
    const records = assertEvidenceRecords(state, { ids: proof.evidenceIds, kind: 'native_' + command.stage, subjectId: command.operationId, targetDigest: command.commandDigest, environment: n.environment, instance: n.instanceId, epoch: n.instanceEpoch, now: c.now, methods: ['native_http_verifier', 'independent_reconciliation'] });
    assert(records.some(r => digest(r.payload) === digest(proofPayload(command, proof))), 'SUPPLY_PROOF_PAYLOAD_MISMATCH');
    const history = Array.isArray(op.supply_stage_history) ? op.supply_stage_history : [];
    op.supply_stage_history = [...history, { stage: command.stage, dispatch_id: command.dispatchId, command_digest: command.commandDigest, evidence_refs: proof.evidenceIds, observed_at: proof.observedAt }];
    if (isolationStages.includes(facts.stage)) {
        assert(resource && op.kind === 'supply_consumer_isolation', 'ISOLATION_OPERATION_MISMATCH');
        applyIsolationStage(c, op, resource, command, proof); bump(op); return op;
    }
    switch (facts.stage) {
        case 'supply_abort_resolve': {
            assert(auth && op.kind === 'supply_abort' && facts.authorizationId === auth.authorization_id && facts.originalDispatchId === object(op.intent).original_dispatch_id, 'ABORT_ORIGINAL_SCOPE_MISMATCH');
            const rows = assertEvidenceRecords(state, { ids: facts.resolutionEvidenceIds, kind: 'supply_abort_resolution', subjectId: str(auth, 'authorization_id'), targetDigest: command.commandDigest, environment: n.environment, instance: n.instanceId, epoch: n.instanceEpoch, now: c.now, methods: ['independent_reconciliation', 'provider_signature'] });
            for (const row of rows) { const x = object(row.payload); assert(x.user_id === auth.user_id && x.authorization_id === auth.authorization_id && x.original_dispatch_id === facts.originalDispatchId && x.original_command_digest === object(op.intent).original_command_digest && x.original_execution_closed === true && x.disposition === facts.disposition && x.native_account_id === facts.nativeAccountId && x.credential_handle_ref === facts.credentialHandleRef, 'ABORT_RESOLUTION_PROOF_MISMATCH'); }
            const knownRef = auth.credential_handle_ref ?? auth.credential_cleanup_ref;
            if (typeof knownRef === 'string') assert(facts.credentialHandleRef === knownRef, 'ABORT_CREDENTIAL_REFERENCE_MISMATCH');
            if (typeof auth.native_account_id === 'string') assert(facts.disposition === 'account_found' && facts.nativeAccountId === auth.native_account_id, 'ABORT_ACCOUNT_MAPPING_UNKNOWN');
            if (facts.disposition === 'account_found') {
                assert(facts.nativeAccountId && nativeId(facts.nativeAccountId), 'ABORT_ACCOUNT_MAPPING_UNKNOWN');
                assert(!Object.values(state.supplies).some(r => r.native_account_id === facts.nativeAccountId && digest(r.native_namespace ?? null) === digest(namespaceRecord(n)) && r.authorization_id !== auth.authorization_id), 'ABORT_ACCOUNT_OTHER_BINDING');
                auth.native_account_id = facts.nativeAccountId; auth.cleanup_account_found = true;
                setSupplyStage(c, op, 'supply_abort_stop', { authorization_id: auth.authorization_id!, native_account_id: facts.nativeAccountId, group_ids: [text(p.quarantine_group_id)], schedulable: false, credential_handle_ref: facts.credentialHandleRef });
            } else {
                assert(facts.nativeAccountId === null, 'ABORT_ACCOUNT_MAPPING_UNKNOWN'); auth.cleanup_account_found = false;
                if (facts.credentialHandleRef) setSupplyStage(c, op, 'supply_abort_credentials', { authorization_id: auth.authorization_id!, native_account_id: null, credential_handle_ref: facts.credentialHandleRef });
                else { auth.state = 'cancelled'; auth.cleanup_status = 'no_account_created'; auth.upstream_revocation_status = 'pending'; bump(auth); complete(c, op); }
            }
            break;
        }
        case 'supply_abort_stop': {
            assert(auth && facts.authorizationId === auth.authorization_id && facts.nativeAccountId === auth.native_account_id && facts.schedulable === false && sameGroups(facts.groupIds, [text(p.quarantine_group_id)]), 'ABORT_STOP_PROOF_MISMATCH');
            auth.cleanup_status = 'account_locally_disabled'; auth.upstream_revocation_status = 'pending'; bump(auth);
            const ref = text(command.payload.credential_handle_ref);
            setSupplyStage(c, op, 'supply_abort_credentials', { authorization_id: auth.authorization_id!, native_account_id: auth.native_account_id!, credential_handle_ref: ref }); break;
        }
        case 'supply_abort_credentials': {
            assert(auth && facts.authorizationId === auth.authorization_id && facts.nativeAccountId === command.nativeAccountId && facts.credentialHandleRef === command.payload.credential_handle_ref, 'ABORT_CREDENTIAL_PROOF_MISMATCH');
            const rows = assertEvidenceRecords(state, { ids: facts.destructionEvidenceIds, kind: 'supply_abort_destruction', subjectId: str(auth, 'authorization_id'), targetDigest: command.commandDigest, environment: n.environment, instance: n.instanceId, epoch: n.instanceEpoch, now: c.now, methods: ['independent_reconciliation', 'native_http_verifier'] });
            for (const row of rows) { const x = object(row.payload); assert(x.user_id === auth.user_id && x.authorization_id === auth.authorization_id && x.native_account_id === facts.nativeAccountId && x.credential_handle_ref === facts.credentialHandleRef && x.disposition === facts.disposition, 'ABORT_DESTRUCTION_PROOF_MISMATCH'); }
            if (auth.cleanup_account_found === true && facts.disposition !== 'account_deleted') { auth.cleanup_status = 'native_credential_destruction_pending'; hold(c, op, 'NATIVE_CREDENTIAL_DESTRUCTION_PENDING'); break; }
            auth.state = 'cancelled'; auth.cleanup_status = facts.disposition; auth.upstream_revocation_status = 'pending'; bump(auth);
            const oldResource = typeof auth.resource_id === 'string' && state.supplies[auth.resource_id]; if (oldResource) { oldResource.lifecycle = 'local_disabled'; oldResource.credential_status = 'destroyed'; oldResource.effective_schedulability = 'blocked'; oldResource.upstream_revocation_status = 'pending'; bump(oldResource); }
            complete(c, op); break;
        }
        case 'supply_auth_url': {
            assert(auth && auth.state === 'requested' && auth.authorization_id === facts.authorizationId && auth.callback_config_id === facts.callbackConfigId && utc(auth.expires_at) > c.now, 'AUTHORIZATION_STATE_CONFLICT');
            const callback = object(command.payload.callback), url = new URL(facts.authorizationUrl), redirect = text(callback.redirect_uri);
            assert(url.protocol === 'https:' && !url.username && !url.password && url.origin === callback.authorization_origin && url.searchParams.get('client_id') === callback.client_id && url.searchParams.get('redirect_uri') === redirect && url.searchParams.get('scope') === callback.scope && url.searchParams.has('state') && facts.stateDigest === digest(url.searchParams.get('state')), 'AUTHORIZATION_URL_NOT_ALLOWED', 403);
            assert(sha.test(facts.stateDigest) && utc(facts.expiresAt) <= utc(auth.expires_at) && utc(facts.expiresAt) > c.now, 'AUTHORIZATION_PROOF_EXPIRED');
            auth.native_session_ref = text(facts.nativeSessionRef); auth.state_digest = facts.stateDigest; auth.authorization_url = facts.authorizationUrl; auth.authorization_origin = text(callback.authorization_origin); auth.expires_at = utc(facts.expiresAt); auth.state = 'awaiting_authorization'; bump(auth); complete(c, op); break;
        }
        case 'supply_exchange': {
            assert(auth && auth.state === 'exchanging' && facts.authorizationId === auth.authorization_id && facts.nativeSessionRef === auth.native_session_ref && utc(facts.credentialExpiresAt) > c.now && sha.test(facts.credentialHandleDigest), 'AUTHORIZATION_PROOF_MISMATCH');
            assert(facts.authorizationStatus === 'valid' && facts.entitlementStatus === 'eligible', 'ENTITLEMENT_REQUIRED');
            const entitlement = assertEvidenceRecords(state, { ids: facts.entitlementEvidenceIds ?? [], kind: 'supply_entitlement', subjectId: str(auth, 'authorization_id'), targetDigest: command.commandDigest, environment: n.environment, instance: n.instanceId, epoch: n.instanceEpoch, now: c.now, methods: ['provider_signature', 'independent_reconciliation'] });
            for (const row of entitlement) { const x = object(row.payload); assert(x.user_id === command.userId && x.native_session_ref === auth.native_session_ref && digest(x.economic_subject) === digest(facts.economicSubject) && x.authorization_status === 'valid' && x.entitlement_status === 'eligible', 'ENTITLEMENT_PROOF_SCOPE_MISMATCH'); }
            const key = economicSubjectKey(n, facts.economicSubject);
            const conflict = Object.values(state.supplies).find(r => r.economic_subject_key === key && r.user_id !== command.userId);
            const reservation = Object.values(state.supplyAuthorizations).find(r => r.authorization_id !== auth.authorization_id && r.economic_subject_key === key && !['expired', 'denied', 'cancelled', 'consumed'].includes(String(r.state)));
            if (conflict || reservation && reservation.user_id !== command.userId) { auth.state = 'denied'; auth.credential_cleanup_ref = text(facts.credentialHandleRef); hold(c, op, 'ECONOMIC_SUBJECT_OWNER_CONFLICT'); break; }
            if (reservation && !Object.values(state.supplies).some(r => r.economic_subject_key === key)) { auth.credential_cleanup_ref = text(facts.credentialHandleRef); hold(c, op, 'ECONOMIC_SUBJECT_BINDING_IN_PROGRESS'); break; }
            const app = required(state.supplyApplications[str(auth, 'application_id')]);
            const productScopes = object(p.economic_product_scopes);
            assert(strings(productScopes[text(app.product_scope_id)]).includes(facts.economicSubject.product), 'ECONOMIC_PRODUCT_SCOPE_MISMATCH');
            const existing = Object.values(state.supplies).find(r => r.economic_subject_key === key && r.user_id === command.userId && !['revoked', 'local_disabled', 'reauth_required'].includes(String(r.lifecycle)));
            if (existing) { auth.resource_id = existing.resource_id!; auth.binding_epoch = existing.binding_epoch!; auth.state = 'consumed'; op.result_ref = { type: 'supply', id: existing.resource_id! }; complete(c, op); break; }
            auth.economic_subject = structuredClone(facts.economicSubject) as unknown as DomainRecord; auth.economic_subject_key = key; auth.credential_handle_ref = text(facts.credentialHandleRef); auth.credential_handle_digest = facts.credentialHandleDigest; auth.credential_expires_at = utc(facts.credentialExpiresAt); auth.binding_marker = 'anygrok-binding/' + auth.authorization_id;
            setSupplyStage(c, op, 'supply_create', { authorization_id: auth.authorization_id!, credential_handle_ref: auth.credential_handle_ref, credential_handle_digest: auth.credential_handle_digest, credential_expires_at: auth.credential_expires_at, group_ids: [text(p.quarantine_group_id)], binding_marker: auth.binding_marker, economic_subject_digest: key }); break;
        }
        case 'supply_create': {
            assert(auth && nativeId(facts.nativeAccountId) && sameGroups(facts.groupIds, [text(p.quarantine_group_id)]) && facts.bindingMarker === auth.binding_marker && facts.economicSubjectDigest === auth.economic_subject_key, 'SUPPLY_MAPPING_PROOF_MISMATCH');
            assert(![...Object.values(state.supplies), ...Object.values(state.bindingEpochs)].some(r => r.native_account_id === facts.nativeAccountId && digest(r.native_namespace ?? null) === digest(namespaceRecord(n)) && r.economic_subject_key !== auth.economic_subject_key), 'NATIVE_ACCOUNT_OWNER_CONFLICT');
            auth.native_account_id = facts.nativeAccountId;
            setSupplyStage(c, op, 'supply_stop', { authorization_id: auth.authorization_id!, native_account_id: facts.nativeAccountId, group_ids: [text(p.quarantine_group_id)], schedulable: false }); break;
        }
        case 'supply_stop': {
            assert(facts.nativeAccountId === (resource ? command.nativeAccountId : auth?.native_account_id) && facts.schedulable === false, 'SUPPLY_MAPPING_PROOF_MISMATCH');
            if (auth && !resource) {
                assert(sameGroups(facts.groupIds, [text(p.quarantine_group_id)]), 'QUARANTINE_MEMBERSHIP_MISMATCH');
                const r = createNativeQuarantinedSupply(c, auth, p); auth.resource_id = r.resource_id!; auth.binding_epoch = r.binding_epoch!; auth.state = 'authorized_quarantined'; bump(auth); op.resource_id = r.resource_id!; op.binding_epoch = r.binding_epoch!; op.result_ref = { type: 'supply', id: r.resource_id! }; complete(c, op); break;
            }
            assert(resource, 'SUPPLY_MAPPING_PROOF_MISMATCH');
            // Account GET proves only the flag. Cache propagation/inflight drain is separate evidence.
            if (!facts.stopEvidenceIds?.length) { resource.native_schedulable = false; hold(c, op, 'STOP_DRAIN_EVIDENCE_REQUIRED'); break; }
            const stopRows = assertEvidenceRecords(state, { ids: facts.stopEvidenceIds, kind: 'supply_stop_drain', subjectId: str(resource, 'resource_id'), targetDigest: command.commandDigest, environment: n.environment, instance: n.instanceId, epoch: n.instanceEpoch, now: c.now });
            for (const row of stopRows) { const x = object(row.payload); assert(x.native_account_id === resource.native_account_id && x.user_id === resource.user_id && x.binding_epoch === resource.binding_epoch && x.dispatch_id === command.dispatchId && utc(x.drained_at) <= c.now && utc(x.cache_propagation_deadline) <= c.now, 'STOP_DRAIN_PROOF_MISMATCH'); }
            resource.stop_drain_evidence_refs = facts.stopEvidenceIds; resource.sharing = 'paused'; resource.effective_schedulability = 'blocked'; resource.native_schedulable = false; resource.native_sync = 'observed'; resource.observed_at = proof.observedAt; resource.control_barrier = true; bump(resource);
            if (op.kind === 'supply_revoke') setSupplyStage(c, op, 'supply_credentials_destroy', { native_account_id: resource.native_account_id!, credential_handle_ref: resource.credential_handle_ref!, resource_id: resource.resource_id!, binding_epoch: resource.binding_epoch! });
            else { if (op.kind === 'supply_activate') { const decision = object(op.intent).decision; resource.risk_eligibility = decision === 'reject' ? 'rejected' : decision === 'suspend' ? 'suspended' : 'pending'; if (decision === 'reject') resource.lifecycle = 'rejected'; } complete(c, op); }
            break;
        }
        case 'supply_policy_apply': {
            assert(resource && facts.nativeAccountId === command.nativeAccountId && facts.schedulable === false && sameGroups(facts.groupIds, strings(command.payload.group_ids)), 'SUPPLY_POLICY_PROOF_MISMATCH');
            const desired = op.kind === 'supply_policy' ? object(object(op.intent).changes) : object(resource.policy);
            assertSharePolicyEnforceable(c, resource, desired);
            assert(facts.policyDigest === digest(desired) && facts.concurrencyLimit === desired.concurrency_limit, 'SUPPLY_POLICY_PROOF_MISMATCH');
            const enforcement = assertEvidenceRecords(state, { ids: facts.enforcementEvidenceIds ?? [], kind: 'supply_policy_enforcement', subjectId: str(resource, 'resource_id'), targetDigest: command.commandDigest, environment: n.environment, instance: n.instanceId, epoch: n.instanceEpoch, now: c.now });
            for (const row of enforcement) { const x = object(row.payload); assert(x.user_id === resource.user_id && x.native_account_id === resource.native_account_id && x.binding_epoch === resource.binding_epoch && x.policy_digest === digest(desired) && x.access_profile_id === desired.access_profile_id && x.concurrency_limit === desired.concurrency_limit && sameGroups(strings(x.group_ids), facts.groupIds), 'POLICY_ENFORCEMENT_PROOF_MISMATCH'); if (desired.window_policy_version_id != null) assert(x.window_policy_version_id === desired.window_policy_version_id && x.window_policy_digest === object(desired.window_policy_snapshot).payload_digest, 'WINDOW_ENFORCEMENT_PROOF_MISMATCH'); }
            if (op.kind === 'supply_policy') { persistBinding(c, resource, desired); op.binding_epoch = resource.binding_epoch!; resource.pending_policy = null; resource.effective_schedulability = 'blocked'; resource.native_sync = 'observed'; resource.sharing = 'paused'; resource.observed_at = proof.observedAt; complete(c, op); }
            else { assert(desired.sharing_enabled === true && resource.paid_isolation === 'included_only_verified' && resource.health === 'healthy' && resource.risk_eligibility !== 'suspended' && resource.authorization_status === 'valid', 'SUPPLY_NOT_ELIGIBLE'); setSupplyStage(c, op, 'supply_enable', { native_account_id: resource.native_account_id!, resource_id: resource.resource_id!, binding_epoch: resource.binding_epoch!, policy_digest: digest(desired), group_ids: [text(p.market_group_id)], schedulable: true }); }
            break;
        }
        case 'supply_enable': {
            assert(resource && facts.nativeAccountId === command.nativeAccountId && facts.schedulable === true && sameGroups(facts.groupIds, [text(p.market_group_id)]) && facts.policyDigest === digest(resource.policy), 'SUPPLY_ENABLE_PROOF_MISMATCH');
            assert(object(resource.policy).sharing_enabled === true && resource.authorization_status === 'valid' && resource.health === 'healthy' && resource.risk_eligibility !== 'suspended', 'SUPPLY_NOT_ELIGIBLE');
            assertActivationEvidence(c, resource);
            const propagation = assertEvidenceRecords(state, { ids: facts.activationEvidenceIds ?? [], kind: 'supply_activation_propagation', subjectId: str(resource, 'resource_id'), targetDigest: command.commandDigest, environment: n.environment, instance: n.instanceId, epoch: n.instanceEpoch, now: c.now });
            for (const row of propagation) { const x = object(row.payload); assert(x.native_account_id === resource.native_account_id && x.user_id === resource.user_id && x.binding_epoch === resource.binding_epoch && x.dispatch_id === command.dispatchId && utc(x.cache_propagation_deadline) <= c.now, 'SUPPLY_ACTIVATION_PROPAGATION_MISMATCH'); }
            resource.lifecycle = 'active'; resource.sharing = 'enabled'; resource.risk_eligibility = 'allowed'; resource.native_schedulable = true; resource.control_barrier = false; resource.effective_schedulability = 'enabled'; resource.native_sync = 'observed'; resource.observed_at = proof.observedAt; resource.blocking_reasons = []; bump(resource); complete(c, op); break;
        }
        case 'supply_credentials_destroy': {
            assert(resource && facts.nativeAccountId === command.nativeAccountId && facts.credentialHandleRef === resource.credential_handle_ref && ['destroyed', 'account_deleted'].includes(facts.disposition), 'SUPPLY_CREDENTIAL_PROOF_MISMATCH');
            resource.credential_status = 'destroyed'; resource.lifecycle = 'local_disabled'; resource.effective_schedulability = 'blocked'; resource.upstream_revocation_status = 'pending'; resource.control_barrier = true; resource.credential_destroyed_at = proof.observedAt; bump(resource);
            setSupplyStage(c, op, 'supply_upstream_revoke', { native_account_id: resource.native_account_id!, resource_id: resource.resource_id!, binding_epoch: resource.binding_epoch!, grant_ref: resource.authorization_id! }); break;
        }
        case 'supply_upstream_revoke': {
            assert(resource && resource.credential_status === 'destroyed' && facts.nativeAccountId === command.nativeAccountId && facts.grantRef === resource.authorization_id && utc(facts.revokedAt) <= c.now, 'SUPPLY_REVOCATION_PROOF_MISMATCH');
            resource.upstream_revocation_status = 'confirmed'; resource.lifecycle = 'revoked'; resource.revoked_at = utc(facts.revokedAt); resource.effective_schedulability = 'blocked'; bump(resource); complete(c, op); break;
        }
        case 'supply_refresh': {
            assert(resource && facts.nativeAccountId === command.nativeAccountId && utc(facts.observedAt) === utc(proof.observedAt) && (facts.sourceUpdatedAt === null || utc(facts.sourceUpdatedAt) <= utc(facts.observedAt)), 'SUPPLY_OBSERVATION_MISMATCH');
            assert(facts.includedRemaining === null || /^(0|[1-9][0-9]*)([.][0-9]+)?$/.test(facts.includedRemaining), 'INVALID_CAPACITY_QUANTITY');
            assertSupplyRefreshFacts(state,deps,command,facts);
            resource.health = facts.health;resource.last_operation_id=command.operationId; resource.capacity_observation = { evidence_refs:facts.capacityEvidenceIds??[],...(facts.upstreamObservation?{upstream_observation:facts.upstreamObservation}:{}), status: facts.includedRemaining === null ? 'unknown' : 'observed', source: text(facts.source), observed_at: utc(facts.observedAt), source_updated_at: facts.sourceUpdatedAt === null ? null : utc(facts.sourceUpdatedAt), included_remaining: facts.includedRemaining, unit: facts.unit }; resource.capacity_refresh_failed = false;
            if (facts.health === 'reauth_required') { resource.authorization_status = 'reauth_required'; resource.control_barrier = true; resource.effective_schedulability = 'blocked'; }
            // Health refresh NEVER re-enables a user pause/risk barrier or changes policy.
            bump(resource); complete(c, op); break;
        }
    }
    bump(op); return op;
}
function applyIsolationStage(c: Context, op: DomainRecord, resource: DomainRecord, command: SupplyJobCommand, proof: SupplyJobProof): void {
    const f = proof.facts as Extract<SupplyProofFacts, IsolationProofScope>, subject = currentIsolationSubject(op), plan = object(object(op.intent).isolation_plan);
    assert(f.consumerUserId === subject.user_id && f.consumerId === subject.consumer_id && f.nativeUserId === subject.native_user_id, 'ISOLATION_SUBJECT_PROOF_MISMATCH');
    const consumer = required(c.state.consumers[f.consumerId]), namespace = command.namespace, official = str(plan, 'official_group_id');
    if (f.stage === 'supply_consumer_stop') {
        assert(f.userStatus === 'inactive', 'CONSUMER_STOP_NOT_PROVEN');
        const rows = assertEvidenceRecords(c.state, { ids: f.drainEvidenceIds, kind: 'supply_consumer_stop_drain', subjectId: f.consumerId, targetDigest: command.commandDigest, environment: namespace.environment, instance: namespace.instanceId, epoch: namespace.instanceEpoch, now: c.now, methods: ['independent_reconciliation', 'native_http_verifier'] });
        for (const row of rows) { const x = object(row.payload); assert(x.resource_id === resource.resource_id && x.binding_epoch === resource.binding_epoch && x.user_id === f.consumerUserId && x.native_user_id === f.nativeUserId && x.dispatch_id === command.dispatchId && utc(x.drained_at) >= utc(op.stage_sent_at) && utc(x.drained_at) <= c.now && utc(x.cache_propagation_deadline) <= c.now, 'CONSUMER_DRAIN_PROOF_MISMATCH'); }
        consumer.supplier_isolation_state = 'inventory_pending'; consumer.native_isolation_status = 'inactive'; bump(consumer);
        setIsolationStage(c, op, 'supply_consumer_inventory'); return;
    }
    if (f.stage === 'supply_consumer_inventory') {
        const keys = validateKeyInventory(c.state, command, f, c.now);
        op.isolation_inventory = keys as unknown as DomainRecord[]; op.isolation_key_index = 0;
        // Every platform-known native key must occur, not only the caller's selected keys.
        const known = Object.values(c.state.keys).filter(k => k.consumer_id === f.consumerId && k.native_instance === namespace.instanceId && k.native_epoch === namespace.instanceEpoch && typeof k.native_id === 'string');
        assert(known.every(k => keys.some(x => x.nativeKeyId === k.native_id)), 'LEGACY_KEY_INVENTORY_INCOMPLETE');
        setIsolationStage(c, op, 'supply_consumer_groups'); return;
    }
    if (f.stage === 'supply_consumer_groups') {
        assert(f.userStatus === 'inactive' && f.restrictPublicGroups === true && sameGroups(f.allowedGroupIds, [official]), 'CONSUMER_GROUP_RESTRICTION_NOT_PROVEN');
        const keys = op.isolation_inventory as unknown as SupplyLegacyKey[];
        if (keys.length) setIsolationStage(c, op, 'supply_legacy_key_migrate', { native_key_id: keys[0]!.nativeKeyId, group_id: official, key_status: 'inactive', inventory_digest: digest(keys) });
        else setIsolationStage(c, op, 'supply_isolation_readback', { inventory_digest: digest(keys) }); return;
    }
    if (f.stage === 'supply_legacy_key_migrate') {
        const keys = op.isolation_inventory as unknown as SupplyLegacyKey[], i = Number(op.isolation_key_index), original = keys[i];
        assert(original && f.nativeKeyId === original.nativeKeyId && f.groupId === official && f.state === 'inactive', 'LEGACY_KEY_MIGRATION_PROOF_MISMATCH');
        const matched = Object.values(c.state.keys).filter(k => k.consumer_id === f.consumerId && k.native_id === f.nativeKeyId && k.native_instance === namespace.instanceId && k.native_epoch === namespace.instanceEpoch);
        for (const key of matched) { key.supplier_isolation_state = 'migrated_pending_readback'; key.observed_native_group = official; key.observed_native_status = 'inactive'; key.secret_delivery_available = false; bump(key); }
        op.isolation_key_index = i + 1;
        if (i + 1 < keys.length) setIsolationStage(c, op, 'supply_legacy_key_migrate', { native_key_id: keys[i + 1]!.nativeKeyId, group_id: official, key_status: 'inactive', inventory_digest: digest(keys) });
        else setIsolationStage(c, op, 'supply_isolation_readback', { inventory_digest: digest(keys) }); return;
    }
    assert(f.stage === 'supply_isolation_readback', 'ISOLATION_STAGE_UNEXPECTED');
    assert(f.userStatus === 'inactive' && f.restrictPublicGroups === true && sameGroups(f.allowedGroupIds, [official]), 'CONSUMER_GROUP_RESTRICTION_NOT_PROVEN');
    const keys = op.isolation_inventory as unknown as SupplyLegacyKey[];
    assert(f.keys.length === keys.length && new Set(f.keys.map(k => k.nativeKeyId)).size === f.keys.length && keys.every(k => f.keys.some(x => x.nativeKeyId === k.nativeKeyId)) && f.keys.every(k => k.groupId === official && k.state === 'inactive'), 'LEGACY_KEY_FINAL_READBACK_MISMATCH');
    const scopePayload: DomainRecord = { resource_id: resource.resource_id!, binding_epoch: resource.binding_epoch!, user_id: f.consumerUserId, consumer_id: f.consumerId, native_user_id: f.nativeUserId, official_group_id: official, allowed_group_ids: [official], native_key_ids: f.keys.map(k => k.nativeKeyId).sort(), isolation_plan_digest: object(op.intent).isolation_plan_digest! };
    for (const [kind, ids] of [['supply_consumer_group_enforcement', f.enforcementEvidenceIds], ['supply_consumer_propagation', f.propagationEvidenceIds]] as const) {
        const rows = assertEvidenceRecords(c.state, { ids, kind, subjectId: f.consumerId, targetDigest: command.commandDigest, environment: namespace.environment, instance: namespace.instanceId, epoch: namespace.instanceEpoch, now: c.now, methods: ['independent_reconciliation', 'native_http_verifier'] });
        for (const row of rows) { const x = object(row.payload); assert(digest(x.scope) === digest(scopePayload) && x.dispatch_id === command.dispatchId && utc(x.cache_propagation_deadline) >= utc(op.stage_sent_at) && utc(x.cache_propagation_deadline) <= c.now, 'CONSUMER_ISOLATION_ENFORCEMENT_MISMATCH'); }
    }
    const results = Array.isArray(op.isolation_results) ? op.isolation_results : [];
    op.isolation_results = [...results, { ...scopePayload, proof_evidence_refs: proof.evidenceIds, propagation_evidence_refs: f.propagationEvidenceIds, enforcement_evidence_refs: f.enforcementEvidenceIds, command_digest: command.commandDigest, confirmed_at: c.now }];
    const subjects = object(plan.relation).subjects as DomainRecord[], next = Number(op.isolation_subject_index) + 1; op.isolation_subject_index = next;
    consumer.official_only = true; consumer.barrier = true; consumer.barrier_reason = 'SUPPLIER_OFFICIAL_ONLY_DISABLED'; consumer.supplier_isolation_state = 'verified_official_only_disabled'; consumer.allowed_group_ids = [official]; consumer.supplier_isolation_plan_digest = object(op.intent).isolation_plan_digest!; bump(consumer);
    for (const key of Object.values(c.state.keys).filter(k => k.consumer_id === f.consumerId && f.keys.some(x => x.nativeKeyId === k.native_id))) { key.state = 'disabled'; key.supplier_isolation_state = 'verified_official_only_disabled'; key.policy = { ...object(key.policy), access_profile_id: plan.official_access_profile_id! }; bump(key); }
    if (next < subjects.length) { setIsolationStage(c, op, 'supply_consumer_stop'); return; }
    resource.isolation_state = 'verified_official_only_disabled'; resource.isolation_plan_digest = object(op.intent).isolation_plan_digest!; resource.isolation_snapshot = { plan, results: op.isolation_results!, operation_id: op.operation_id!, confirmed_at: c.now }; bump(resource); complete(c, op);
}
function validateKeyInventory(state: PlatformState, command: SupplyJobCommand, facts: Extract<SupplyProofFacts, {stage:'supply_consumer_inventory'}>, now: string): SupplyLegacyKey[] {
    const pages = facts.pages;
    assert(pages.length > 0 && pages.length <= 10000, 'LEGACY_KEY_INVENTORY_INCOMPLETE');
    const totalPages = pages[0]!.totalPages, totalItems = pages[0]!.totalItems;
    assert(Number.isSafeInteger(totalPages) && totalPages === pages.length && Number.isSafeInteger(totalItems) && totalItems >= 0, 'LEGACY_KEY_INVENTORY_INCOMPLETE');
    const ids: string[] = [];
    for (let i = 0; i < pages.length; i++) {
        const page = pages[i]!; assert(page.page === i + 1 && page.totalPages === totalPages && page.totalItems === totalItems, 'LEGACY_KEY_PAGE_GAP');
        const rows = assertEvidenceRecords(state, { ids: [page.evidenceId], kind: 'supply_consumer_keys_page', subjectId: facts.consumerId, targetDigest: command.commandDigest, environment: command.namespace.environment, instance: command.namespace.instanceId, epoch: command.namespace.instanceEpoch, now, methods: ['native_http_verifier', 'independent_reconciliation'] });
        const payload = object(rows[0]!.payload);
        assert(payload.user_id === facts.consumerUserId && payload.native_user_id === facts.nativeUserId && payload.page === page.page && payload.total_pages === totalPages && payload.total_items === totalItems && digest(payload.key_ids) === digest(page.keyIds), 'LEGACY_KEY_PAGE_PROOF_MISMATCH');
        ids.push(...page.keyIds);
    }
    assert(ids.length === totalItems && new Set(ids).size === ids.length && facts.keys.length === ids.length && new Set(facts.keys.map(k => k.nativeKeyId)).size === facts.keys.length && facts.keys.every(k => nativeId(k.nativeKeyId) && ids.includes(k.nativeKeyId) && (k.groupId === null || nativeId(k.groupId)) && ['active', 'inactive'].includes(k.state)), 'LEGACY_KEY_INVENTORY_CONFLICT');
    return [...facts.keys].sort((a, b) => a.nativeKeyId.localeCompare(b.nativeKeyId));
}
/** Only the explicit synthetic demo executor calls this. No native proof is manufactured. */
export function advanceDemoSupplyOperation(c: Context, op: DomainRecord): boolean {
    assert(c.state.demo && c.deps.demo && op.simulation === true, 'SIMULATION_DISABLED', 503);
    const intent = object(op.intent), subject = str(op, 'subject_id');
    if (!['supply_activate', 'supply_pause', 'supply_resume', 'supply_revoke', 'supply_policy'].includes(String(op.kind))) return false;
    const r = required(c.state.supplies[subject]);
    assert(r.binding_epoch === intent.binding_epoch || op.kind === 'supply_activate' && intent.binding_epoch === undefined, 'BINDING_EPOCH_MISMATCH');
    if (op.kind === 'supply_activate') {
        assert(intent.reviewer !== r.user_id, 'SELF_APPROVAL_FORBIDDEN', 403);
        if (['approve', 'resume'].includes(String(intent.decision))) { persistBinding(c, r, createPolicyVersion(c, r, { ...object(r.policy), sharing_enabled: true })); op.binding_epoch = r.binding_epoch!; r.lifecycle = 'active'; r.risk_eligibility = 'allowed'; r.sharing = 'enabled'; r.effective_schedulability = 'enabled'; }
        else { r.sharing = 'paused'; r.effective_schedulability = 'blocked'; r.risk_eligibility = intent.decision === 'reject' ? 'rejected' : intent.decision === 'suspend' ? 'suspended' : 'pending'; if (intent.decision === 'reject') r.lifecycle = 'rejected'; }
    }
    if (op.kind === 'supply_pause') { r.sharing = 'paused'; r.effective_schedulability = 'blocked'; r.simulated_drained_at = c.now; }
    if (op.kind === 'supply_resume') { assert(object(r.policy).sharing_enabled === true && r.health === 'healthy' && r.risk_eligibility === 'allowed' && r.lifecycle === 'active', 'SUPPLY_NOT_ELIGIBLE'); r.sharing = 'enabled'; r.effective_schedulability = 'enabled'; }
    if (op.kind === 'supply_policy') { assert(r.sharing === 'paused' && r.effective_schedulability === 'blocked', 'STOP_DRAIN_REQUIRED'); persistBinding(c, r, object(intent.changes)); op.binding_epoch = r.binding_epoch!; r.pending_policy = null; }
    if (op.kind === 'supply_revoke') { r.lifecycle = 'revoked'; r.sharing = 'paused'; r.effective_schedulability = 'blocked'; r.simulated_drained_at = c.now; r.revoked_at = c.now; r.upstream_revocation_status = 'simulated'; }
    r.native_sync = 'observed'; r.observed_at = c.now; bump(r); return true;
}
