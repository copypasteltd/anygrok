/** Synthetic domain bootstrap copied for worker HTTP-isolation tests only; never imported by runtime. */
import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createDemoUser, createInitialState } from '../../../../packages/domain/src/state.js';
import { Context } from '../../../../packages/domain/src/context.js';
import { supply, createQuarantinedSupply } from '../../../../packages/domain/src/supply.js';
import { approvedSupplyPolicy, bindingEpochAt, capacityView, requestSupplyActivation, assertSharePolicyEnforceable, assertSupplierConsumerIsolation, reviewSupplyApplication, setSupplyStage, supplyLifecycle } from '../../../../packages/domain/src/supply-lifecycle.js';
import { prepareSupplierConsumerIsolation, requestSupplierConsumerIsolation, requestSupplyAuthorizationAbort, advanceDemoSupplyOperation, applySupplyJobOutcome, claimSupplyJob, createNativeQuarantinedSupply, economicSubjectKey, supplyProofPayload } from '../../../../packages/domain/src/supply-jobs.js';
import type { EconomicSubject, SupplyJobClaim, SupplyJobProof, SupplyProofFacts } from '../../../../packages/domain/src/supply-jobs.js';
import { registerEvidence } from '../../../../packages/domain/src/evidence-registry.js';
import type { Actor, DomainRecord, EngineDependencies, User } from '../../../../packages/domain/src/types.js';
import { DEMO_IDS } from '../../../../packages/domain/src/money.js';
import { digest, object, str } from '../../../../packages/domain/src/utils.js';
const START = '2026-12-02T00:00:00.000Z', LATER = '2026-12-02T00:01:00.000Z';
const kinds = ['commercial_supply', 'oauth_client', 'upstream_privacy', 'paid_isolation', 'quarantine_isolation', 'standard_groups'];
const namespace = { environment: 'local-synthetic', instanceId: 'native-synthetic', instanceEpoch: '1' };
const economic: EconomicSubject = { issuer: 'https://issuer.invalid', subject: 'subject-1', team: 'team-1', product: 'included-product' };
export function nativeSetup() {
    let clock = START;
    const state = createInitialState({ demo: false, now: clock });
    const user = (id: string): User => ({ id, userId: id, subject: 'x:' + id, name: id, roles: ['supplier'], status: 'active', consumerId: null, supplierId: 'supplier-' + id, createdAt: START, revision: '1', locale: 'en', timezone: 'UTC' });
    const alice = user('alice'), bob = user('bob'), reviewer = user('reviewer'); reviewer.roles.push('supply_reviewer');
    for (const u of [alice, bob, reviewer]) { state.identities['x/' + u.id] = { userId: u.id, provider: 'x', subject: u.subject }; state.users[u.id] = u; state.suppliers[u.supplierId!] = { supplier_id: u.supplierId!, user_id: u.id, status: 'active', revision: '1', simulation: false }; }
    const deps: EngineDependencies = { now: () => clock, id: randomUUID, demo: false, environment: namespace.environment };
    const actor = (u = alice, audience: 'app' | 'ops' = 'app'): Actor => ({ userId: u.id, supplierId: u.supplierId!, roles: u.roles, audience });
    const context = (body: DomainRecord = {}, id?: string, u = alice, audience: 'app' | 'ops' = 'app') => new Context(state, deps, actor(u, audience), { body, params: id ? { id } : {}, query: {}, headers: {} });
    // This exact-receipt verifier authorizes only fixtures constructed inside this test process.
    // It is deliberately not connected to HTTP and is not evidence of any real upstream capability.
    const evidence = (kind: string, subjectId: string, target: string, payload: DomainRecord, id: string = randomUUID(), method: 'native_http_verifier' | 'independent_reconciliation' | 'human_attestation' = 'native_http_verifier') => {
        const sourceRef = 'synthetic/' + id;
        const expected = { kind, subject_id: subjectId, target_digest: target, payload, payload_digest: digest(payload), environment: namespace.environment, instance: namespace.instanceId, epoch: namespace.instanceEpoch, issued_at: clock, expires_at: '2027-01-01T00:00:00.000Z', source_ref: sourceRef, simulation: false };
        return registerEvidence(state, { evidence_id: id, kind, subject_id: subjectId, target_digest: target, payload, environment: namespace.environment, instance: namespace.instanceId, epoch: namespace.instanceEpoch, issued_at: clock, expires_at: '2027-01-01T00:00:00.000Z', source_ref: sourceRef }, deps, { authorityId: 'synthetic-test-verifier', method, environment: namespace.environment, instance: namespace.instanceId, epoch: namespace.instanceEpoch, allowedKinds: [kind], verify: receipt => digest(receipt) === digest(expected) });
    };
    const agreement = { text: 'Synthetic test agreement. Not a real commercial permission.', version: '1' };
    state.configs.agreement = { config_id: 'agreement', kind: 'supply_agreement', state: 'active', payload: agreement, payload_digest: digest(agreement) };
    const refs = Object.fromEntries(kinds.map(k => [k, ['evidence-' + k]]));
    const payload: DomainRecord = { native_namespace: { environment: namespace.environment, instance_id: namespace.instanceId, instance_epoch: namespace.instanceEpoch }, region_config_ids: ['region'], product_scope_ids: ['product'], economic_product_scopes: { product: ['included-product'] }, agreement_version_ids: ['agreement'], consent_digest: digest(agreement), application_period: 'period-1', qualification_mode: 'manual', callback_configs: { callback: { authorization_origin: 'https://auth.invalid', client_id: 'synthetic-client', redirect_uri: 'https://anygrok.invalid/callback', scope: 'openid offline_access', ttl_ms: 600000 } }, access_profile_ids: ['access'], max_concurrency: 4, quarantine_group_id: '303', market_group_id: '202', official_group_id: '404', official_access_profile_id: 'official-access', sharing_rule_version_id: 'rule', evidence_refs: refs };
    state.configs.policy = { config_id: 'policy', kind: 'supply_policy', state: 'active', effective_at: START, payload, payload_digest: digest(payload), simulation: false, approval_ids: ['policy-approval'], created_by: 'alice' };
    state.approvals['policy-approval'] = { approval_id: 'policy-approval', action: 'activateConfig', subject_id: 'policy', target_digest: digest(payload), status: 'approved', requested_by: 'alice', approved_by: ['reviewer'], expires_at: '2027-01-01T00:00:00.000Z', consumed_at: null, revoked_at: null };
    for (const k of kinds) evidence(k, 'policy', digest(payload), { product_scope_ids: ['product'] }, 'evidence-' + k, 'human_attestation');
    const apply = (op: string, facts: SupplyProofFacts, existing?: SupplyJobClaim) => {
        const claim = existing ?? claimSupplyJob(state, deps, op)!;
        if (facts.stage === 'supply_exchange' && !facts.entitlementEvidenceIds) {
            const e = evidence('supply_entitlement', facts.authorizationId, claim.command.commandDigest, { user_id: facts.userId, native_session_ref: facts.nativeSessionRef, economic_subject: facts.economicSubject as unknown as DomainRecord, authorization_status: facts.authorizationStatus, entitlement_status: facts.entitlementStatus }, randomUUID(), 'independent_reconciliation');
            facts = { ...facts, entitlementEvidenceIds: [str(e, 'evidence_id')] };
        }
        if (facts.stage === 'supply_policy_apply' && !facts.enforcementEvidenceIds) {
            const desired = object(claim.command.payload.policy);
            const e = evidence('supply_policy_enforcement', claim.command.resourceId!, claim.command.commandDigest, { user_id: facts.userId, native_account_id: facts.nativeAccountId, binding_epoch: claim.command.bindingEpoch!, policy_digest: facts.policyDigest, access_profile_id: desired.access_profile_id!, group_ids: facts.groupIds, concurrency_limit: facts.concurrencyLimit });
            facts = { ...facts, enforcementEvidenceIds: [str(e, 'evidence_id')] };
        }
        const proof: SupplyJobProof = { observedAt: clock, evidenceIds: [], facts };
        const row = evidence('native_' + claim.command.stage, op, claim.command.commandDigest, supplyProofPayload(claim.command, proof));
        proof.evidenceIds = [str(row, 'evidence_id')];
        applySupplyJobOutcome(state, deps, claim, { kind: 'confirmed', proof });
        return claim;
    };
    const application = (u = alice) => { const response = supplyLifecycle(context({ region_config_id: 'region', product_scope_id: 'product', agreement_version_ids: ['agreement'], consent_digest: digest(agreement) }, undefined, u), 'createSupplyApplication')!; return state.supplyApplications[(response.body as DomainRecord).application_id as string]!; };
    const authorize = (u = alice) => {
        const app = application(u); app.status = 'approved_to_authorize'; // synthetic qualification fixture, never a production shortcut
        const authResult = supplyLifecycle(context({ application_id: app.application_id!, callback_config_id: 'callback' }, undefined, u), 'beginSupplyAuthorization')!;
        const auth = state.supplyAuthorizations[(authResult.body as DomainRecord).authorization_id as string]!;
        const stateValue = 'synthetic-state-' + u.id;
        const url = new URL('https://auth.invalid/authorize'); url.searchParams.set('client_id', 'synthetic-client'); url.searchParams.set('redirect_uri', 'https://anygrok.invalid/callback'); url.searchParams.set('scope', 'openid offline_access'); url.searchParams.set('state', stateValue);
        apply(str(auth, 'operation_id'), { stage: 'supply_auth_url', userId: u.id, authorizationId: str(auth, 'authorization_id'), callbackConfigId: 'callback', nativeSessionRef: 'native-session-' + u.id, stateDigest: digest(stateValue), authorizationUrl: url.toString(), expiresAt: '2026-12-02T00:10:00.000Z' });
        deps.supplyAuthorizationResolver = { resolveCallback: input => ({ authorizationId: input.authorizationId, userId: input.userId, callbackConfigId: input.callbackConfigId, stateDigest: digest(input.state), codeHandleRef: 'encrypted:code:' + u.id, handleDigest: digest('synthetic-code'), expiresAt: '2026-12-02T00:10:00.000Z', nativeSessionRef: 'native-session-' + u.id }) };
        supplyLifecycle(context({ state: stateValue, callback_config_id: 'callback', authorization_code: 'SYNTHETIC_ONLY_NOT_VALID_6253FD8CE6A4' }, str(auth, 'authorization_id'), u), 'completeSupplyAuthorization');
        return { auth, op: str(auth, 'operation_id'), stateValue };
    };
    const bind = (u = alice, account = '101') => {
        const a = authorize(u);
        apply(a.op, { stage: 'supply_exchange', userId: u.id, authorizationId: str(a.auth, 'authorization_id'), nativeSessionRef: str(a.auth, 'native_session_ref'), credentialHandleRef: 'encrypted:credential:' + account, credentialHandleDigest: digest('synthetic-credential'), credentialExpiresAt: '2026-12-02T01:00:00.000Z', economicSubject: economic, authorizationStatus: 'valid', entitlementStatus: 'eligible' });
        apply(a.op, { stage: 'supply_create', userId: u.id, nativeAccountId: account, groupIds: ['303'], bindingMarker: str(a.auth, 'binding_marker'), economicSubjectDigest: str(a.auth, 'economic_subject_key') });
        apply(a.op, { stage: 'supply_stop', userId: u.id, nativeAccountId: account, schedulable: false, groupIds: ['303'] });
        return state.supplies[str(a.auth, 'resource_id')]!;
    };
    const startIsolation = (r: DomainRecord, includeBob = true, legacyIds = ['51', '52'], nativeKeyStride = 100) => {
        const users = includeBob ? [alice, bob] : [alice];
        for (const [i, u] of users.entries()) {
            const cid = 'consumer-' + u.id; u.consumerId = cid;
            state.consumers[cid] = { consumer_id: cid, user_id: u.id, native_user_id: String(201 + i), environment: namespace.environment, native_instance: namespace.instanceId, native_epoch: namespace.instanceEpoch, status: 'ready', revision: '1', barrier: false };
            for (const [j, id] of legacyIds.entries()) { const kid = id + '-' + u.id; state.keys[kid] = { key_ref_id: kid, user_id: u.id, consumer_id: cid, native_id: String(Number(id) + i * nativeKeyStride), native_instance: namespace.instanceId, native_epoch: namespace.instanceEpoch, state: 'active', revision: '1', policy: { access_profile_id: 'access' } }; }
        }
        const subjects = users.map(u => ({ user_id: u.id, consumer_id: u.consumerId!, native_user_id: str(state.consumers[u.consumerId!]!, 'native_user_id'), platform_subject: u.subject, identity_refs: [{ provider: 'x', subject: u.subject }] }));
        const relation = evidence('supply_actor_relatedness', str(r, 'resource_id'), digest({ resource_id: r.resource_id, binding_epoch: r.binding_epoch, economic_subject_key: r.economic_subject_key }), { supplier_user_id: r.user_id!, economic_subject_key: r.economic_subject_key!, subjects, official_group_id: '404', market_group_ids: ['202'], coverage: 'reviewed_economic_subject_graph', unresolved_identity_refs: [], relation_version_id: 'reviewed-graph-v1', source_snapshot_ref: 'synthetic-graph' }, randomUUID(), 'independent_reconciliation');
        const plan = prepareSupplierConsumerIsolation(context(), r, [str(relation, 'evidence_id')]);
        const aid = randomUUID(); state.approvals[aid] = { approval_id: aid, action: 'supply_isolate_consumers', subject_id: r.resource_id!, target_digest: digest(plan), requested_by: 'alice', approved_by: ['reviewer'], status: 'approved', consumed_at: null, revoked_at: null, expires_at: '2027-01-01T00:00:00.000Z' };
        const op = requestSupplierConsumerIsolation(context({}, undefined, reviewer, 'ops'), r, { relatednessEvidenceIds: [str(relation, 'evidence_id')], approvalIds: [aid] });
        return { op, subjects, relatedness: relation };
    };
    const finishIsolation = (r: DomainRecord, started = startIsolation(r)) => {
        const id = str(started.op, 'operation_id'); let guard = 0;
        while (state.operations[id]!.status !== 'succeeded') {
            if (++guard > 100) throw new Error('synthetic isolation did not finish');
            const claim = claimSupplyJob(state, deps, id)!, p = claim.command.payload, scope = { userId: 'alice', consumerUserId: str(p, 'consumer_user_id'), consumerId: str(p, 'consumer_id'), nativeUserId: str(p, 'native_user_id') };
            const keys = Object.values(state.keys).filter(k => k.consumer_id === scope.consumerId).map(k => ({ nativeKeyId: str(k, 'native_id'), groupId: '404', state: 'inactive' as const })).sort((a, b) => a.nativeKeyId.localeCompare(b.nativeKeyId));
            if (claim.command.stage === 'supply_consumer_stop') {
                const e = evidence('supply_consumer_stop_drain', scope.consumerId, claim.command.commandDigest, { resource_id: r.resource_id!, binding_epoch: r.binding_epoch!, user_id: scope.consumerUserId, native_user_id: scope.nativeUserId, dispatch_id: claim.command.dispatchId, drained_at: clock, cache_propagation_deadline: clock });
                apply(id, { ...scope, stage: 'supply_consumer_stop', userStatus: 'inactive', drainEvidenceIds: [str(e, 'evidence_id')] }, claim);
            } else if (claim.command.stage === 'supply_consumer_inventory') {
                const e = evidence('supply_consumer_keys_page', scope.consumerId, claim.command.commandDigest, { user_id: scope.consumerUserId, native_user_id: scope.nativeUserId, page: 1, total_pages: 1, total_items: keys.length, key_ids: keys.map(k => k.nativeKeyId) });
                apply(id, { ...scope, stage: 'supply_consumer_inventory', keys, pages: [{ page: 1, totalPages: 1, totalItems: keys.length, keyIds: keys.map(k => k.nativeKeyId), evidenceId: str(e, 'evidence_id') }] }, claim);
            } else if (claim.command.stage === 'supply_consumer_groups') apply(id, { ...scope, stage: 'supply_consumer_groups', userStatus: 'inactive', allowedGroupIds: ['404'], restrictPublicGroups: true }, claim);
            else if (claim.command.stage === 'supply_legacy_key_migrate') apply(id, { ...scope, stage: 'supply_legacy_key_migrate', nativeKeyId: str(p, 'native_key_id'), groupId: '404', state: 'inactive' }, claim);
            else {
                const payload = { scope: { resource_id: r.resource_id!, binding_epoch: r.binding_epoch!, user_id: scope.consumerUserId, consumer_id: scope.consumerId, native_user_id: scope.nativeUserId, official_group_id: '404', allowed_group_ids: ['404'], native_key_ids: keys.map(k => k.nativeKeyId).sort(), isolation_plan_digest: p.isolation_plan_digest! }, dispatch_id: claim.command.dispatchId, cache_propagation_deadline: clock };
                const propagation = evidence('supply_consumer_propagation', scope.consumerId, claim.command.commandDigest, payload), enforcement = evidence('supply_consumer_group_enforcement', scope.consumerId, claim.command.commandDigest, payload);
                apply(id, { ...scope, stage: 'supply_isolation_readback', userStatus: 'inactive', allowedGroupIds: ['404'], restrictPublicGroups: true, keys, propagationEvidenceIds: [str(propagation, 'evidence_id')], enforcementEvidenceIds: [str(enforcement, 'evidence_id')] }, claim);
            }
        }
        return started;
    };
    return { state, deps, alice, bob, reviewer, context, application, authorize, bind, evidence, apply, startIsolation, finishIsolation, clock: (value: string) => { clock = value; } };
}