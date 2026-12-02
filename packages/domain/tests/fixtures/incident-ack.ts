import { randomUUID } from 'node:crypto';
import { createInitialState } from '../../src/state.js';
import { requestApproval, decideApproval } from '../../src/evidence-registry.js';
import type { Actor, DomainRecord, EngineDependencies, User } from '../../src/types.js';
import { digest } from '../../src/utils.js';

/** Synthetic aggregate only: actual approval functions and live scoped grant, no broad demo permissions. */
export function incidentAckFixture(now = '2026-12-02T09:00:00.000Z') {
    let clock = now;
    const state = createInitialState({ demo: false, now }), later = new Date(Date.parse(now) + 3600000).toISOString();
    const deps: EngineDependencies & { environment: string } = { now: () => clock, id: randomUUID, environment: 'incident-fixture', demo: false };
    const user = (name: string, roles: string[]): User => {
        const id = randomUUID(), row: User = { id, userId: id, subject: 'synthetic/' + id, name, roles, status: 'active', consumerId: null, supplierId: null, createdAt: now, revision: '1', locale: 'en', timezone: 'UTC' };
        state.users[id] = row; return row;
    };
    const preparer = user('Policy preparer', ['config_preparer']), reviewer = user('Independent config reviewer', ['config_reviewer']);
    const owner = user('Assigned incident owner', ['staff:assigned']), outsider = user('Other controller', ['security_admin']);
    const actor = (u = owner): Actor => ({ userId: u.id, roles: [...u.roles], audience: 'ops' });
    const incidentId = randomUUID(), policyId = randomUUID(), channel = randomUUID(), grantId = randomUUID();
    const rule: DomainRecord = { id: 'unknown-operations', metric: 'unknown_backlog', threshold: 0, comparison: 'gt', severity: 'high', owner_id: owner.id, channel_ref: channel, runbook_ref: 'docs/remediation/observability/runbook.md', for_ms: 0, resolve_after_ms: 1000 };
    const payload: DomainRecord = { environment: deps.environment, expires_at: later, heartbeat_stale_ms: 5000, sources: ['business_store', 'native_read', 'queue'], rules: [rule] };
    const approve = (action: string, subject: string, target: string) => {
        const requested = requestApproval(state, actor(preparer), { action, subject_id: subject, target_digest: target, expires_at: later, evidence_refs: [] }, deps);
        return String(decideApproval(state, actor(reviewer), String(requested.approval_id), { decision: 'approve', reason_code: 'SYNTHETIC_INDEPENDENT_REVIEW', expected_digest: target, permission: 'config:approve' }, deps).approval_id);
    };
    const approvalId = approve('activateConfig', policyId, digest(payload));
    state.configs[policyId] = { config_id: policyId, state: 'active', kind: 'observability_policy', environment: deps.environment, payload, payload_digest: digest(payload), approval_ids: [approvalId], created_at: now, effective_at: now, expires_at: later, revoked_at: null, revision: '1' };
    state.gates.observability_policy = { policy_ref: policyId, expires_at: later };
    state.roleGrants[grantId] = { grant_id: grantId, kind: 'personnel', subject_id: owner.id, target_id: incidentId, audience: 'ops', permissions: ['incident:control'], status: 'active', expires_at: later, revoked_at: null, issued_at: now, issued_by: reviewer.id, revision: '1' };
    const incident: DomainRecord = { incident_id: incidentId, kind: 'business_alert', dedup_key: digest({ environment: deps.environment, policy_id: policyId, rule_id: rule.id }), scope: 'observability', metric: rule.metric!, rule_id: rule.id!, policy_ref: policyId, policy_digest: digest(payload), state: 'unknown', status: 'unknown', severity: 'high', owner_id: owner.id, created_at: now, updated_at: now, first_observed_at: now, last_observed_at: now, source_observed_at: now, condition_started_at: null, healthy_since: null, acknowledged_at: null, resolved_at: null, cycle: '1', occurrence_count: '1', value: null, reason_codes: ['SOURCE_HEALTH_UNKNOWN'], routing_state: 'not_sent', operation_id: null, revision: '7' };
    state.incidents[incidentId] = incident;
    state.operations.synthetic_unknown = { operation_id: 'synthetic_unknown', kind: 'credit', status: 'result_unknown', remote_effect: 'may_have_sent', effect_state: 'unknown', created_at: now, first_unknown_at: now, revision: '1' };
    const input = () => ({ incidentId, reasonCode: 'INVESTIGATING', expectedRevision: String(incident.revision) });
    const ackEvents = () => Object.values(state.notificationOutbox).filter(row => row.event_kind === 'acknowledged');
    return { state, deps, owner, outsider, preparer, reviewer, actor, incident, incidentId, policyId, channel, rule, payload, approvalId, grantId, later, approve, input, ackEvents, clock: (next: string) => { clock = next; } };
}
