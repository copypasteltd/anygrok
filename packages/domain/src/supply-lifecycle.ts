import { Context } from './context.js';
import type { DomainRecord, EngineResult, PlatformState } from './types.js';
import { assert, after, bump, digest, object, required, str, strings, text, utc } from './utils.js';
import { DEMO_IDS } from './money.js';
import { assertApprovalRecords, assertEvidenceRecords } from './evidence-registry.js';

/** A synchronous local port: HTTP encrypts the code first. Never performs network I/O. */
export interface SupplyCallbackInput {
    authorizationId: string; userId: string; callbackConfigId: string; state: string;
    authorizationCode?: string; resultHandle?: string;
}
export interface SupplyNamespace { environment: string; instanceId: string; instanceEpoch: string; }
export type SupplyStage = 'supply_auth_url' | 'supply_exchange' | 'supply_create' | 'supply_stop' | 'supply_policy_apply' | 'supply_enable' | 'supply_credentials_destroy' | 'supply_upstream_revoke' | 'supply_refresh' | 'supply_consumer_stop' | 'supply_consumer_inventory' | 'supply_consumer_groups' | 'supply_legacy_key_migrate' | 'supply_isolation_readback' | 'supply_abort_resolve' | 'supply_abort_stop' | 'supply_abort_credentials';
const activeOperation = (r: DomainRecord) => ['queued', 'running', 'result_unknown'].includes(String(r.status));
const permissionKinds = ['commercial_supply', 'oauth_client', 'upstream_privacy', 'paid_isolation', 'quarantine_isolation', 'standard_groups'] as const;

export function supplyNamespace(policy: DomainRecord): SupplyNamespace {
    const n = object(policy.native_namespace);
    return { environment: str(n, 'environment'), instanceId: str(n, 'instance_id'), instanceEpoch: str(n, 'instance_epoch') };
}
export function namespaceRecord(n: SupplyNamespace): DomainRecord {
    return { environment: n.environment, instance_id: n.instanceId, instance_epoch: n.instanceEpoch };
}
/** Registry evidence, not request booleans, authorizes every real resource mutation. */
export function approvedSupplyPolicy(c: Context, configId?: string): DomainRecord {
    assert(c.state.gates.new_supply?.stopped !== true, 'NEW_SUPPLY_STOPPED', 503);
    const row = configId ? c.state.configs[configId] : Object.values(c.state.configs).find(r => r.kind === 'supply_policy' && r.state === 'active' && r.simulation !== true);
    assert(row && row.kind === 'supply_policy' && row.state === 'active' && row.simulation !== true, 'SUPPLY_POLICY_UNAPPROVED', 503);
    assert(utc(row.effective_at) <= c.now && (!row.expires_at || utc(row.expires_at) > c.now), 'SUPPLY_POLICY_EXPIRED', 503);
    const p = object(row.payload), id = str(row, 'config_id'), n = supplyNamespace(p);
    assert(row.payload_digest === digest(p), 'SUPPLY_POLICY_DIGEST_MISMATCH', 503);
    assertApprovalRecords(c.state, { ids: strings(row.approval_ids), action: 'activateConfig', subjectId: id, targetDigest: str(row, 'payload_digest'), requesterId: str(row, 'created_by'), now: c.now });
    const refs = object(p.evidence_refs);
    for (const kind of permissionKinds) {
        const ids = strings(refs[kind]);
        assertEvidenceRecords(c.state, { ids, kind, subjectId: id, targetDigest: row.payload_digest as string, environment: n.environment, instance: n.instanceId, epoch: n.instanceEpoch, now: c.now });
    }
    return row;
}
function ensureSupplier(c: Context): DomainRecord {
    if (c.user.supplierId) return c.supplier();
    if (c.state.demo) return c.supplier(true);
    const id = c.id();
    c.user.supplierId = id;
    c.state.suppliers[id] = { supplier_id: id, user_id: c.user.id, status: 'pending', revision: '1', created_at: c.now, simulation: false };
    if (!c.user.roles.includes('supplier')) c.user.roles.push('supplier');
    const consumer = c.user.consumerId && c.state.consumers[c.user.consumerId];
    // This local barrier is NOT a claim that native existing keys have migrated.
    if (consumer) { consumer.official_only = true; consumer.barrier = true; consumer.barrier_reason = 'SUPPLIER_CONSUMER_ISOLATION_REQUIRED'; bump(consumer); }
    return c.state.suppliers[id]!;
}
function createApplication(c: Context): EngineResult {
    const b = c.body;
    assert(c.state.gates.new_supply?.stopped !== true, 'NEW_SUPPLY_STOPPED', 503);
    const simulation = c.state.demo && c.deps.demo;
    let configId: string | null = null, period = 'simulation', agreementIds: string[], consent: string, documents: DomainRecord[] = [], mode = 'manual';
    if (simulation) {
        assert(b.region_config_id === DEMO_IDS.region && b.product_scope_id === DEMO_IDS.product, 'PRODUCT_SCOPE_UNAPPROVED', 503);
        agreementIds = [DEMO_IDS.agreement]; consent = digest({ simulation: true, agreement: DEMO_IDS.agreement }); mode = 'simulation';
    } else {
        const config = approvedSupplyPolicy(c), p = object(config.payload);
        configId = str(config, 'config_id'); period = str(p, 'application_period');
        assert(strings(p.region_config_ids).includes(text(b.region_config_id)) && strings(p.product_scope_ids).includes(text(b.product_scope_id)), 'PRODUCT_SCOPE_UNAPPROVED', 503);
        agreementIds = strings(p.agreement_version_ids); consent = str(p, 'consent_digest'); mode = String(p.qualification_mode ?? 'manual');
        documents = agreementIds.map(id => {
            const d = required(c.state.configs[id], 'AGREEMENT_VERSION_UNAVAILABLE');
            assert(d.kind === 'supply_agreement' && ['active', 'retired'].includes(String(d.state)) && d.payload_digest === digest(d.payload), 'AGREEMENT_VERSION_UNAVAILABLE', 503);
            return { agreement_version_id: id, payload_digest: d.payload_digest!, payload: structuredClone(d.payload!) };
        });
    }
    assert(digest([...strings(b.agreement_version_ids)].sort()) === digest([...agreementIds].sort()) && b.consent_digest === consent, 'CONSENT_REQUIRED', 422);
    const businessKey = digest({ user: c.user.id, product: b.product_scope_id, region: b.region_config_id, period });
    const old = Object.values(c.state.supplyApplications).find(r => r.business_key === businessKey);
    if (old) return c.ok('SupplyApplication', old,201);
    const supplier = ensureSupplier(c), id = c.id();
    let status = simulation ? 'approved_to_authorize' : 'submitted';
    if (!simulation && mode === 'automatic_evidence') {
        const target = digest({ policy_config_id: configId, product_scope_id: b.product_scope_id, region_config_id: b.region_config_id, application_period: period });
        assertEvidenceRecords(c.state, { ids: strings(b.qualification_evidence_refs), kind: 'supply_qualification', subjectId: c.user.id, targetDigest: target, now: c.now });
        status = 'approved_to_authorize';
    }
    const row: DomainRecord = { application_id: id, business_key: businessKey, application_period: period, policy_config_id: configId, status, product_scope_id: b.product_scope_id!, region_config_id: b.region_config_id!, blocking_reasons: simulation ? ['SIMULATION_ONLY'] : status === 'submitted' ? ['QUALIFICATION_REVIEW_REQUIRED'] : [], revision: '1', created_at: c.now, user_id: c.user.id, supplier_id: supplier.supplier_id!, agreement_version_ids: agreementIds, agreement_snapshot: documents, qualification_evidence_refs: Array.isArray(b.qualification_evidence_refs) ? b.qualification_evidence_refs : [], qualification_approval_ids: [], consent_digest: consent, accepted_at: c.now, simulation };
    c.state.supplyApplications[id] = row;
    const agreementId = c.id();
    row.consent_record_ref = agreementId;
    c.state.agreements[agreementId] = { agreement_version_id: agreementIds[0]!, agreement_version_ids: agreementIds, purpose: simulation ? 'simulation_supply' : 'supply', digest: consent, accepted_at: c.now, user_id: c.user.id, application_id: id, documents, simulation };
    return c.ok('SupplyApplication', row, 201);
}
export function reviewSupplyApplication(c: Context, decision: string): EngineResult {
    const app = required(c.state.supplyApplications[c.input.params.id ?? '']);
    assert(['submitted', 'needs_information'].includes(String(app.status)), 'APPLICATION_REVIEW_STATE');
    assert(['approve', 'reject', 'request_information'].includes(decision), 'INVALID_DECISION', 422);
    assert(c.actor?.audience === 'ops' && app.user_id !== c.user.id, 'SELF_APPROVAL_FORBIDDEN', 403);
    assertApprovalRecords(c.state, { ids: strings(c.body.approval_ids), action: 'supply_application_' + decision, subjectId: str(app, 'application_id'), targetDigest: digest({ application_id: app.application_id, consent_digest: app.consent_digest, decision }), requesterId: str(app, 'user_id'), now: c.now, consume: true });
    approvedSupplyPolicy(c, str(app, 'policy_config_id'));
    app.qualification_approval_ids = structuredClone(c.body.approval_ids!); app.qualification_reviewed_by = c.user.id; app.qualification_evidence_refs = Array.isArray(c.body.evidence_refs) ? c.body.evidence_refs : []; app.qualification_decided_at = c.now;
    app.status = decision === 'approve' ? 'approved_to_authorize' : decision === 'reject' ? 'rejected' : 'needs_information';
    app.blocking_reasons = decision === 'approve' ? [] : [text(c.body.reason_code)]; bump(app);
    return c.ok('SupplyApplication', app);
}
export function setSupplyStage(c: Context, operation: DomainRecord, stage: SupplyStage, payload: DomainRecord): void {
    operation.supply_stage = stage; operation.stage_status = 'ready'; operation.stage_payload = structuredClone(payload);
    operation.stage_dispatch_id = c.id(); operation.stage_fence = '0'; operation.stage_lease_token = null;
    delete operation.stage_command;
    operation.stage_sent_at = null; operation.status = 'queued'; operation.remote_effect = 'not_sent'; operation.effect_state = 'none'; operation.updated_at = c.now;
    for (const e of Object.values(c.state.outbox)) if (e.operation_id === operation.operation_id) e.state = 'ready';
}
function beginAuthorization(c: Context): EngineResult {
    const app = c.owned(c.state.supplyApplications, text(c.body.application_id));
    assert(app.status === 'approved_to_authorize', 'APPLICATION_NOT_APPROVED');
    const simulation = c.state.demo && c.deps.demo;
    const config = simulation ? null : approvedSupplyPolicy(c, str(app, 'policy_config_id'));
    const p = config ? object(config.payload) : null;
    const callbackId = text(c.body.callback_config_id);
    let callback: DomainRecord | null = null;
    if (simulation) assert(callbackId === DEMO_IDS.callback, 'CALLBACK_NOT_ALLOWED', 422);
    else callback = required(object(p!.callback_configs)[callbackId] as DomainRecord | undefined, 'CALLBACK_NOT_ALLOWED');
    // Client-controlled redirect/client/scope overrides are never accepted, even if ignored upstream.
    for (const key of ['redirect_uri', 'client_id', 'scope', 'authorization_url']) assert(c.body[key] === undefined, 'CALLBACK_NOT_ALLOWED', 422);
    for (const auth of Object.values(c.state.supplyAuthorizations).filter(r => r.application_id === app.application_id)) {
        if (['requested', 'awaiting_authorization', 'auth_url_ready'].includes(String(auth.state)) && utc(auth.expires_at) <= c.now) {
            auth.state = 'expired'; auth.expired_at = c.now; bump(auth);
            const previous = typeof auth.operation_id === 'string' && c.state.operations[auth.operation_id];
            if (previous && previous.supply_stage === 'supply_auth_url') { previous.status = previous.stage_sent_at === null ? 'definitively_not_applied' : 'result_unknown'; previous.stage_status = 'expired'; c.finishOutbox(previous); }
        }
        const oldResource = typeof auth.resource_id === 'string' && c.state.supplies[auth.resource_id];
        if (auth.state === 'authorized_quarantined' && oldResource && oldResource.effective_schedulability === 'blocked' && (oldResource.lifecycle === 'revoked' || oldResource.lifecycle === 'local_disabled' && oldResource.credential_status === 'destroyed')) { auth.state = 'consumed'; bump(auth); }
        if (!['expired', 'denied', 'cancelled', 'consumed'].includes(String(auth.state))) return c.ok('SupplyAuthorization', auth);
    }
    const id = c.id(), ttl = callback ? Number(callback.ttl_ms) : 600000;
    assert(Number.isSafeInteger(ttl) && ttl > 0 && ttl <= 600000, 'INVALID_AUTHORIZATION_TTL', 503);
    const row: DomainRecord = { authorization_id: id, application_id: app.application_id!, state: simulation ? 'awaiting_authorization' : 'requested', authorization_url: null, authorization_origin: null, expires_at: after(c.now, ttl), resource_id: null, binding_epoch: null, operation_id: null, revision: '1', user_id: c.user.id, supplier_id: app.supplier_id!, callback_config_id: callbackId, policy_config_id: app.policy_config_id ?? null, state_digest: simulation ? digest(id) : null, native_session_ref: null, simulation };
    c.state.supplyAuthorizations[id] = row;
    if (!simulation) {
        const operation = c.operation('supply_authorization_url', 'authorization', id, { authorization_id: id, policy_config_id: config!.config_id!, namespace: namespaceRecord(supplyNamespace(p!)) });
        row.operation_id = operation.operation_id!;
        setSupplyStage(c, operation, 'supply_auth_url', { authorization_id: id, callback_config_id: callbackId, callback: structuredClone(callback!) });
    }
    return c.ok('SupplyAuthorization', row, 201);
}
function completeAuthorization(c: Context): EngineResult {
    const auth = c.owned(c.state.supplyAuthorizations);
    if (auth.state === 'exchanging' || auth.state === 'authorized_quarantined') {
        const prior = required(c.state.operations[str(auth, 'operation_id')]);
        assert(auth.callback_config_id === c.body.callback_config_id && auth.state_digest === digest(text(c.body.state)), 'AUTHORIZATION_INVALID', 403);
        return c.accepted(prior);
    }
    assert(auth.state === 'awaiting_authorization' && utc(auth.expires_at) > c.now, 'AUTHORIZATION_CONSUMED_OR_EXPIRED');
    assert(auth.callback_config_id === c.body.callback_config_id && auth.state_digest === digest(text(c.body.state)), 'AUTHORIZATION_INVALID', 403);
    let payload: DomainRecord = { authorization_id: auth.authorization_id! };
    if (c.state.demo && c.deps.demo) assert(c.body.authorization_code === 'DEMO_ONLY_NOT_VALID_AUTHORIZATION_CODE', 'AUTHORIZATION_INVALID', 403);
    else {
        const config = approvedSupplyPolicy(c, str(auth, 'policy_config_id'));
        assert((typeof c.body.authorization_code === 'string') !== (typeof c.body.result_handle === 'string'), 'AUTHORIZATION_RESULT_REQUIRED', 422);
        const resolver = c.deps.supplyAuthorizationResolver;
        assert(resolver, 'SUPPLY_AUTHORIZATION_RESOLVER_REQUIRED', 503);
        const resolved = resolver.resolveCallback({ authorizationId: str(auth, 'authorization_id'), userId: c.user.id, callbackConfigId: str(auth, 'callback_config_id'), state: text(c.body.state), ...(typeof c.body.authorization_code === 'string' ? { authorizationCode: c.body.authorization_code } : {}), ...(typeof c.body.result_handle === 'string' ? { resultHandle: c.body.result_handle } : {}) });
        assert(resolved, 'SUPPLY_AUTHORIZATION_RESOLUTION_REQUIRED', 503);
        assert(resolved.authorizationId === auth.authorization_id && resolved.userId === auth.user_id && resolved.callbackConfigId === auth.callback_config_id && resolved.stateDigest === auth.state_digest && resolved.nativeSessionRef === auth.native_session_ref && utc(resolved.expiresAt) > c.now, 'AUTHORIZATION_RESOLUTION_MISMATCH', 403);
        assert(/^sha256:[0-9a-f]{64}$/.test(resolved.handleDigest), 'AUTHORIZATION_RESOLUTION_MISMATCH', 403);
        payload = { ...payload, code_handle_ref: text(resolved.codeHandleRef), handle_digest: resolved.handleDigest, handle_expires_at: utc(resolved.expiresAt), native_session_ref: resolved.nativeSessionRef, policy_config_id: config.config_id!, namespace: namespaceRecord(supplyNamespace(object(config.payload))) };
    }
    const operation = c.operation('supply_authorize', 'authorization', str(auth, 'authorization_id'), payload);
    auth.state = 'exchanging'; auth.operation_id = operation.operation_id!; auth.consumed_at = c.now; bump(auth);
    if (!c.state.demo) setSupplyStage(c, operation, 'supply_exchange', payload);
    return c.accepted(operation);
}
export function assertSharePolicyEnforceable(c: Context, resource: DomainRecord, policy: DomainRecord, forActivation = false): void {
    assert(policy.self_reservation_policy_version_id == null && policy.hard_self_reservation == null && policy.self_reservation_percent == null, 'SELF_RESERVATION_UNPROVEN', 422);
    if (policy.window_policy_version_id == null) return;
    assert(!c.state.demo, 'POLICY_UNSUPPORTED', 422);
    const config = approvedSupplyPolicy(c, str(resource, 'policy_config_id')), supplyPolicy = object(config.payload), namespace = supplyNamespace(supplyPolicy), id = text(policy.window_policy_version_id);
    assert(strings(supplyPolicy.window_policy_ids).includes(id), 'WINDOW_POLICY_UNAPPROVED', 422);
    const window = required(c.state.configs[id], 'WINDOW_POLICY_UNAPPROVED');
    assert(window.kind === 'supply_window' && window.state === 'active' && window.payload_digest === digest(window.payload) && utc(window.effective_at) <= c.now && (!window.expires_at || utc(window.expires_at) > c.now), 'WINDOW_POLICY_UNAPPROVED', 503);
    assertApprovalRecords(c.state, { ids: strings(window.approval_ids), action: 'activateConfig', subjectId: id, targetDigest: str(window, 'payload_digest'), requesterId: str(window, 'created_by'), now: c.now });
    const w = object(window.payload), starts = utc(w.starts_at), ends = utc(w.ends_at);
    assert(w.timezone === 'UTC' && w.enforcement_mode === 'native_hard_window' && digest(w.native_namespace) === digest(namespaceRecord(namespace)) && strings(w.access_profile_ids).includes(text(policy.access_profile_id)) && starts < ends && Number.isSafeInteger(supplyPolicy.max_window_ms) && Number(supplyPolicy.max_window_ms) > 0 && Date.parse(ends) - Date.parse(starts) <= Number(supplyPolicy.max_window_ms), 'WINDOW_POLICY_UNSUPPORTED', 422);
    assert(ends > c.now && (!forActivation || starts <= c.now), 'SHARING_WINDOW_CLOSED');
    const rows = assertEvidenceRecords(c.state, { ids: strings(w.evidence_refs), kind: 'supply_window_enforcement', subjectId: id, targetDigest: str(window, 'payload_digest'), environment: namespace.environment, instance: namespace.instanceId, epoch: namespace.instanceEpoch, now: c.now, methods: ['independent_reconciliation', 'native_http_verifier'] });
    for (const row of rows) { const x = object(row.payload); assert(x.window_config_id === id && x.starts_at === starts && x.ends_at === ends && x.timezone === 'UTC' && x.enforcement_mode === 'native_hard_window', 'WINDOW_ENFORCEMENT_PROOF_MISMATCH'); }
    const snapshot = { window_policy_version_id: id, payload_digest: window.payload_digest!, starts_at: starts, ends_at: ends, timezone: 'UTC', enforcement_mode: 'native_hard_window' };
    if (policy.window_policy_snapshot) assert(digest(policy.window_policy_snapshot) === digest(snapshot), 'WINDOW_POLICY_SNAPSHOT_CHANGED');
    else policy.window_policy_snapshot = snapshot;
}
export function createPolicyVersion(c: Context, resource: DomainRecord, policy: DomainRecord): DomainRecord {
    assertSharePolicyEnforceable(c, resource, policy);
    assert(typeof policy.sharing_enabled === 'boolean', 'INVALID_SHARING_POLICY', 422);
    assert(Number.isSafeInteger(policy.concurrency_limit) && Number(policy.concurrency_limit) > 0, 'INVALID_CONCURRENCY', 422);
    const result = { ...structuredClone(policy), policy_version_id: c.id() };
    const id = str(result, 'policy_version_id');
    c.state.configs[id] = { config_id: id, kind: 'supply_policy_version', resource_id: resource.resource_id!, payload: result, payload_digest: digest(result), state: 'frozen', effective_at: c.now, created_at: c.now, revision: '1', simulation: c.state.demo };
    return result;
}
export function assertSupplierConsumerIsolation(c: Context, resource: DomainRecord): void {
    const snapshot = object(resource.isolation_snapshot), plan = object(snapshot.plan), relation = object(plan.relation), results = snapshot.results;
    assert(resource.isolation_state === 'verified_official_only_disabled' && resource.isolation_plan_digest === digest(plan) && plan.root_digest === digest({ resource_id: resource.resource_id, binding_epoch: resource.binding_epoch, economic_subject_key: resource.economic_subject_key }), 'SUPPLIER_CONSUMER_MIGRATION_REQUIRED');
    const operation = required(c.state.operations[str(snapshot, 'operation_id')]);
    assert(operation.kind === 'supply_consumer_isolation' && operation.status === 'succeeded' && object(operation.intent).isolation_plan_digest === resource.isolation_plan_digest, 'ISOLATION_OPERATION_NOT_VERIFIED');
    assertApprovalRecords(c.state, { ids: strings(object(operation.intent).approval_ids), action: 'supply_isolate_consumers', subjectId: str(resource, 'resource_id'), targetDigest: str(resource, 'isolation_plan_digest'), requesterId: str(resource, 'user_id'), now: c.now });
    const namespace = object(plan.native_namespace), subjects = relation.subjects;
    assert(Array.isArray(subjects) && Array.isArray(results) && subjects.length === results.length && subjects.length > 0, 'RELATEDNESS_GRAPH_INCOMPLETE');
    assertEvidenceRecords(c.state, { ids: strings(plan.relatedness_evidence_refs), kind: 'supply_actor_relatedness', subjectId: str(resource, 'resource_id'), targetDigest: str(plan, 'root_digest'), environment: str(namespace, 'environment'), instance: str(namespace, 'instance_id'), epoch: str(namespace, 'instance_epoch'), now: c.now });
    for (const raw of subjects) {
        const subject = object(raw), user = required(c.state.users[str(subject, 'user_id')]), consumer = required(c.state.consumers[str(subject, 'consumer_id')]);
        const identities = Object.values(c.state.identities).filter(i => i.userId === user.id).map(i => ({ provider: i.provider, subject: i.subject })).sort((a, b) => digest(a).localeCompare(digest(b)));
        assert(user.subject === subject.platform_subject && user.consumerId === subject.consumer_id && consumer.user_id === user.id && consumer.native_user_id === subject.native_user_id && digest(subject.identity_refs) === digest(identities), 'RELATED_IDENTITY_GRAPH_CHANGED');
        assert(consumer.barrier === true && consumer.supplier_isolation_state === 'verified_official_only_disabled' && consumer.supplier_isolation_plan_digest === resource.isolation_plan_digest, 'RELATED_CONSUMER_BARRIER_CHANGED');
        const result = (results as DomainRecord[]).find(r => r.consumer_id === subject.consumer_id); assert(result, 'ISOLATION_RESULT_MISSING');
        for (const [kind, refs] of [['native_supply_isolation_readback', result.proof_evidence_refs], ['supply_consumer_group_enforcement', result.enforcement_evidence_refs], ['supply_consumer_propagation', result.propagation_evidence_refs]] as const) {
            assertEvidenceRecords(c.state, { ids: strings(refs), kind, subjectId: kind === 'native_supply_isolation_readback' ? str(operation, 'operation_id') : str(subject, 'consumer_id'), targetDigest: str(result, 'command_digest'), environment: str(namespace, 'environment'), instance: str(namespace, 'instance_id'), epoch: str(namespace, 'instance_epoch'), now: c.now });
        }
        const ids = strings(result.native_key_ids);
        for (const key of Object.values(c.state.keys).filter(k => k.consumer_id === subject.consumer_id && typeof k.native_id === 'string')) assert(ids.includes(str(key, 'native_id')) && key.state === 'disabled' && key.supplier_isolation_state === 'verified_official_only_disabled' && object(key.policy).access_profile_id === plan.official_access_profile_id, 'LEGACY_KEY_ISOLATION_CHANGED');
    }
}
export function assertActivationEvidence(c: Context, r: DomainRecord): void {
    assertSupplierConsumerIsolation(c, r);
    assertSharePolicyEnforceable(c, r, object(r.policy), true);
    assert(r.activation_binding_digest === digest({ resource_id: r.resource_id, binding_epoch: r.binding_epoch, policy: r.policy, native_namespace: r.native_namespace, native_account_id: r.native_account_id }), 'SUPPLY_ACTIVATION_SCOPE_CHANGED');
    assertApprovalRecords(c.state, { ids: strings(r.activation_approval_ids), action: str(r, 'activation_approval_action'), subjectId: str(r, 'resource_id'), targetDigest: str(r, 'activation_digest'), requesterId: str(r, 'user_id'), now: c.now });
    for (const kind of ['supply_entitlement', 'supplier_consumer_isolation']) {
        const ids = strings(r.activation_evidence_refs).filter(id => c.state.evidenceRecords[id]?.kind === kind);
        assertEvidenceRecords(c.state, { ids, kind, subjectId: str(r, 'resource_id'), targetDigest: str(r, 'activation_digest'), now: c.now });
    }
}
/** Revoking permissions must never remove the ability to stop a known local mapping. */
export function shutdownSupplyPolicy(c: Context, configId: string): DomainRecord {
    const row = required(c.state.configs[configId], 'SUPPLY_POLICY_UNAVAILABLE');
    assert(row.kind === 'supply_policy' && row.payload_digest === digest(row.payload), 'SUPPLY_POLICY_DIGEST_MISMATCH', 503);
    supplyNamespace(object(row.payload));
    return row;
}
export function assertResumeEligible(c: Context, r: DomainRecord): void {
    assert(r.lifecycle === 'active' && r.risk_eligibility === 'allowed' && r.sharing === 'paused', 'SUPPLY_NOT_ELIGIBLE');
    assert(object(r.policy).sharing_enabled === true, 'SHARING_POLICY_DISABLED');
    assert(r.health === 'healthy' && r.paid_isolation === 'included_only_verified' && r.authorization_status !== 'reauth_required' && r.control_barrier !== 'risk', 'SUPPLY_NOT_ELIGIBLE');
    if (!c.state.demo) { approvedSupplyPolicy(c, str(r, 'policy_config_id')); assertActivationEvidence(c, r); }
}
function commandSupply(c: Context, action: string): EngineResult {
    const r = c.owned(c.state.supplies), b = c.body;
    for (const field of ['self_reservation_policy_version_id', 'hard_self_reservation', 'self_reservation_percent']) assert(b[field] == null, 'SELF_RESERVATION_UNPROVEN', 422);
    assert(r.binding_epoch === b.binding_epoch, 'BINDING_EPOCH_MISMATCH');
    const kind = action === 'updateSupplyPolicy' ? 'supply_policy' : action === 'pauseSupply' ? 'supply_pause' : action === 'resumeSupply' ? 'supply_resume' : 'supply_revoke';
    const pending = Object.values(c.state.operations).find(o => o.subject_id === r.resource_id && o.binding_epoch === r.binding_epoch && activeOperation(o));
    if (pending) {
        assert(pending.kind === kind && pending.binding_epoch === r.binding_epoch, 'OPERATION_IN_PROGRESS');
        if (kind === 'supply_policy') {
            const requested = { ...object(r.policy) }, queued = { ...object(object(pending.intent).changes) };
            for (const key of ['sharing_enabled', 'access_profile_id', 'concurrency_limit', 'window_policy_version_id']) if (b[key] !== undefined) requested[key] = b[key]!;
            delete requested.policy_version_id; delete queued.policy_version_id;
            assert(digest(requested) === digest(queued), 'SUPPLY_POLICY_INTENT_CONFLICT');
        }
        return c.accepted(pending);
    }
    assert(!['revoked', 'rejected', 'revoking', 'local_disabled'].includes(String(r.lifecycle)), 'SUPPLY_TERMINAL');
    if (kind === 'supply_pause' && r.sharing === 'paused' && r.effective_schedulability === 'blocked' && typeof r.last_operation_id === 'string') {
        const prior = c.state.operations[r.last_operation_id]; if (prior?.kind === kind && prior.status === 'succeeded') return c.accepted(prior);
    }
    let config: DomainRecord | null = null;
    if (!c.state.demo) config = ['supply_pause', 'supply_revoke'].includes(kind) ? shutdownSupplyPolicy(c, str(r, 'policy_config_id')) : approvedSupplyPolicy(c, str(r, 'policy_config_id'));
    let changes: DomainRecord = {};
    if (kind === 'supply_policy') {
        assert(r.sharing === 'paused' && r.effective_schedulability === 'blocked', 'STOP_DRAIN_REQUIRED');
        if (!c.state.demo && r.lifecycle !== 'pending_review') assert(r.stop_drain_evidence_refs && strings(r.stop_drain_evidence_refs).length, 'STOP_DRAIN_REQUIRED');
        changes = { ...object(r.policy) };
        for (const key of ['sharing_enabled', 'access_profile_id', 'concurrency_limit', 'window_policy_version_id']) if (b[key] !== undefined) changes[key] = b[key]!;
        const p = config ? object(config.payload) : { access_profile_ids: [DEMO_IDS.access], max_concurrency: 10 };
        assert(strings(p.access_profile_ids).includes(text(changes.access_profile_id)), 'ACCESS_PROFILE_UNAPPROVED', 503);
        assert(Number.isSafeInteger(changes.concurrency_limit) && Number(changes.concurrency_limit) > 0 && Number(changes.concurrency_limit) <= Number(p.max_concurrency), 'INVALID_CONCURRENCY', 422);
        if (b.window_policy_version_id !== undefined) delete changes.window_policy_snapshot;
        changes = createPolicyVersion(c, r, changes);
    }
    if (kind === 'supply_resume') assertResumeEligible(c, r);
    const operation = c.operation(kind, 'supply', str(r, 'resource_id'), { resource_id: r.resource_id!, binding_epoch: r.binding_epoch!, changes, ...(config ? { policy_config_id: config.config_id!, namespace: r.native_namespace!, native_account_id: r.native_account_id! } : {}) });
    operation.binding_epoch = r.binding_epoch!; r.last_operation_id = operation.operation_id!;
    if (kind === 'supply_policy') r.pending_policy = changes;
    if (kind === 'supply_pause') r.sharing = 'pause_requested';
    if (kind === 'supply_resume') r.sharing = 'resume_requested';
    if (kind === 'supply_revoke') { r.lifecycle = 'revoking'; r.upstream_revocation_status = 'pending'; }
    r.effective_schedulability = ['supply_resume', 'supply_policy'].includes(kind) ? 'blocked' : 'disabling'; r.control_barrier = true; bump(r);
    if (!c.state.demo) setSupplyStage(c, operation, kind === 'supply_resume' ? 'supply_policy_apply' : kind === 'supply_policy' ? 'supply_policy_apply' : 'supply_stop', { resource_id: r.resource_id!, binding_epoch: r.binding_epoch!, native_account_id: r.native_account_id!, policy: kind === 'supply_policy' ? changes : r.policy!, group_ids: [text(object(config!.payload)[kind === 'supply_policy' && r.lifecycle === 'pending_review' ? 'quarantine_group_id' : 'market_group_id'])], schedulable: false });
    return c.accepted(operation);
}
/** Called only by root governance after it has authorized the operator decision. */
export function requestSupplyActivation(c: Context, resource: DomainRecord, decision: string): EngineResult {
    assert(['approve', 'resume', 'reject', 'suspend', 'pause', 'request_changes'].includes(decision), 'INVALID_DECISION', 422);
    assert(resource.user_id !== c.user.id && c.actor?.audience === 'ops', 'SELF_APPROVAL_FORBIDDEN', 403);
    const config = ['approve', 'resume'].includes(decision) ? approvedSupplyPolicy(c, str(resource, 'policy_config_id')) : shutdownSupplyPolicy(c, str(resource, 'policy_config_id'));
    const target = digest({ resource_id: resource.resource_id, binding_epoch: resource.binding_epoch, policy: resource.policy, decision });
    assertApprovalRecords(c.state, { ids: strings(c.body.approval_ids), action: 'supply_' + decision, subjectId: str(resource, 'resource_id'), targetDigest: target, requesterId: str(resource, 'user_id'), now: c.now, consume: true });
    assert(!Object.values(c.state.operations).some(o => o.subject_id === resource.resource_id && o.binding_epoch === resource.binding_epoch && activeOperation(o)), 'OPERATION_IN_PROGRESS');
    if (['approve', 'resume'].includes(decision)) {
        assertSupplierConsumerIsolation(c, resource);
        assertSharePolicyEnforceable(c, resource, object(resource.policy), true);
        assert(resource.lifecycle === 'pending_review' || resource.lifecycle === 'active', 'SUPPLY_NOT_ELIGIBLE');
        assert(object(resource.policy).sharing_enabled === true, 'SHARING_POLICY_DISABLED');
        assert(resource.paid_isolation === 'included_only_verified' && resource.health === 'healthy', 'SUPPLY_NOT_ELIGIBLE');
        for (const kind of ['supply_entitlement', 'supplier_consumer_isolation']) {
            const ids = strings(c.body.evidence_refs).filter(id => c.state.evidenceRecords[id]?.kind === kind);
            assertEvidenceRecords(c.state, { ids, kind, subjectId: str(resource, 'resource_id'), targetDigest: target, now: c.now });
        }
    }
    const operation = c.operation('supply_activate', 'supply', str(resource, 'resource_id'), { decision, reviewer: c.user.id, resource_id: resource.resource_id!, binding_epoch: resource.binding_epoch!, policy_config_id: config.config_id!, namespace: resource.native_namespace!, native_account_id: resource.native_account_id!, approval_ids: c.body.approval_ids!, activation_digest: target }, str(resource, 'user_id'));
    operation.binding_epoch = resource.binding_epoch!; resource.last_operation_id = operation.operation_id!; resource.control_barrier = true;
    if (['approve', 'resume'].includes(decision)) { resource.activation_evidence_refs = c.body.evidence_refs!; resource.activation_approval_ids = c.body.approval_ids!; resource.activation_approval_action = 'supply_' + decision; resource.activation_digest = target; resource.activation_binding_digest = digest({ resource_id: resource.resource_id, binding_epoch: resource.binding_epoch, policy: resource.policy, native_namespace: resource.native_namespace, native_account_id: resource.native_account_id }); }
    const enabling = ['approve', 'resume'].includes(decision);
    setSupplyStage(c, operation, enabling ? 'supply_policy_apply' : 'supply_stop', { resource_id: resource.resource_id!, binding_epoch: resource.binding_epoch!, native_account_id: resource.native_account_id!, policy: resource.policy!, group_ids: [text(object(config.payload)[enabling ? 'market_group_id' : 'quarantine_group_id'])], schedulable: false });
    return c.accepted(operation);
}
export function bindingEpochAt(state: PlatformState, resourceId: string, epoch: string, ownershipId: string, occurredAt?: string): DomainRecord {
    const binding = state.bindingEpochs[resourceId + '/' + epoch];
    assert(binding && binding.resource_id === resourceId && binding.binding_epoch === epoch && binding.ownership_version_id === ownershipId, 'UNKNOWN_BINDING_EPOCH', 422);
    const later = Object.values(state.bindingEpochs).filter(b => b.resource_id === resourceId && BigInt(str(b, 'binding_epoch')) > BigInt(epoch)).sort((a, b) => Date.parse(str(a, 'started_at')) - Date.parse(str(b, 'started_at')))[0];
    if (occurredAt) { const at = utc(occurredAt); assert(at >= utc(binding.started_at) && (!later || at < utc(later.started_at)), 'BINDING_INTERVAL_MISMATCH', 422); }
    else assert(!later, 'BINDING_INTERVAL_EVIDENCE_REQUIRED', 422);
    return binding;
}
export function capacityView(c: Context, r: DomainRecord): DomainRecord {
    const last = r.capacity_observation && object(r.capacity_observation);
    const observed = last && typeof last.observed_at === 'string' ? last.observed_at : null;
    const upstream=last&&last.upstream_observation?object(last.upstream_observation):{},age=Number(upstream.max_snapshot_age_ms),nativeSnapshot=upstream.classification==='upstream_snapshot_only',sourceTime=last?last.source_updated_at:null;
    const stale = observed === null || Date.parse(c.now) - Date.parse(observed) > 300000 || r.capacity_refresh_failed === true || nativeSnapshot&&(typeof sourceTime!=='string'||!Number.isSafeInteger(age)||age<1000||age>600000||Date.parse(c.now)-Date.parse(sourceTime)>age);
    return { status: last ? last.status ?? 'unknown' : 'unknown', source: last ? last.source ?? 'unavailable' : c.state.demo ? 'simulation' : 'unavailable', observed_at: observed, source_updated_at: last ? last.source_updated_at ?? null : null, as_of: c.now, stale, included_remaining: last ? last.included_remaining ?? null : null, unit: last ? last.unit ?? null : null, hard_self_reservation_supported: false,unknown_reason:(()=>{const op=c.state.operations[String(r.last_operation_id)],error=op?.error?object(op.error):{},wrapped=error.error?object(error.error):{},code=wrapped.code??error.code;return typeof code==='string'&&/^[A-Z][A-Z0-9_]{0,99}$/.test(code)?code:!last?'CAPACITY_AUTHORITY_UNAVAILABLE':stale?'CAPACITY_OBSERVATION_STALE':nativeSnapshot?'CAPACITY_ENTITLEMENT_NOT_VERIFIED':null;})() };
}
export function requestSupplyRefresh(c: Context, resource: DomainRecord): EngineResult {
    assert(resource.user_id === c.user.id || c.actor?.audience === 'ops', 'NOT_FOUND', 404);
    const prior = Object.values(c.state.operations).find(o => o.subject_id === resource.resource_id && o.kind === 'supply_refresh' && activeOperation(o));
    if (prior) return c.accepted(prior);
    const config = approvedSupplyPolicy(c, str(resource, 'policy_config_id'));
    const operation = c.operation('supply_refresh', 'supply', str(resource, 'resource_id'), { resource_id: resource.resource_id!, binding_epoch: resource.binding_epoch!, policy_config_id: config.config_id!, namespace: resource.native_namespace!, native_account_id: resource.native_account_id! }, str(resource, 'user_id'));
    operation.binding_epoch = resource.binding_epoch!;resource.last_operation_id=operation.operation_id!;bump(resource);
    setSupplyStage(c, operation, 'supply_refresh', { resource_id: resource.resource_id!, binding_epoch: resource.binding_epoch!, native_account_id: resource.native_account_id! });
    return c.accepted(operation);
}
export function supplyLifecycle(c: Context, op: string): EngineResult | undefined {
    switch (op) {
        case 'createSupplyApplication': return createApplication(c);
        case 'beginSupplyAuthorization': return beginAuthorization(c);
        case 'completeSupplyAuthorization': return completeAuthorization(c);
        case 'refreshSupplyStatus': return requestSupplyRefresh(c, c.owned(c.state.supplies));
        case 'getSupplyStatus': { const r = c.owned(c.state.supplies); return { status: 200, body: { resource: c.project('Supply', r), capacity: capacityView(c, r), last_operation_id: r.last_operation_id ?? null } }; }
        case 'updateSupplyPolicy': case 'pauseSupply': case 'resumeSupply': case 'revokeSupply': return commandSupply(c, op);
    }
    return undefined;
}
