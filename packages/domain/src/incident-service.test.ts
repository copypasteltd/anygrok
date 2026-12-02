import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { extendedOperationCatalog, remediationBodies, validateOperationHeaders, parseOperationResponse } from '@anygrok/contracts';
import { acknowledgeApprovedIncident, approvedObservabilityPolicy, queueIncidentNotification, validateObservabilityPolicy } from './incident-service.js';
import { PlatformError, type DomainRecord } from './types.js';
import { digest } from './utils.js';
import { incidentAckFixture } from '../tests/fixtures/incident-ack.js';

function rejected(f: ReturnType<typeof incidentAckFixture>, code: string, work = () => acknowledgeApprovedIncident(f.state, f.deps, f.actor(), f.input())) {
    const before = structuredClone(f.state);
    expect(work).toThrow(code); expect(f.state).toEqual(before);
}

describe('batch02 W53 assigned-owner approved incident acknowledgement', () => {
    it('acknowledges real approved unknown incident using current scoped grant without changing business evidence', () => {
        const f = incidentAckFixture(), before = structuredClone(f.state), result = acknowledgeApprovedIncident(f.state, f.deps, f.actor(), f.input());
        expect(f.state.demo).toBe(false); expect(f.owner.roles).toEqual(['staff:assigned']); expect(f.state.approvals[f.approvalId]).toMatchObject({ status: 'approved', requested_by: f.preparer.id, approved_by: [f.reviewer.id] });
        expect(result).toMatchObject({ state: 'acknowledged', status: 'acknowledged', owner_id: f.owner.id, acknowledged_by: f.owner.id, ack_reason_code: 'INVESTIGATING', revision: '8' });
        expect(f.incident.value).toBeNull(); expect(f.incident.reason_codes).toEqual(['SOURCE_HEALTH_UNKNOWN']); expect(f.incident.source_observed_at).toBe(before.incidents[f.incidentId]!.source_observed_at);
        for (const table of ['operations', 'outbox', 'gates', 'journals', 'ledgerAccounts', 'paymentReceipts', 'evidenceRecords', 'approvals', 'roleGrants'] as const) expect(f.state[table]).toEqual(before[table]);
        result.owner_id = 'mutated detached result'; expect(f.incident.owner_id).toBe(f.owner.id);
    });
    it('emits exactly the existing worker notification schema, cycle/key and empty lease fields', () => {
        const f = incidentAckFixture(); acknowledgeApprovedIncident(f.state, f.deps, f.actor(), f.input());
        const row = f.ackEvents()[0]!;
        expect(row).toEqual({ notification_id: row.notification_id, business_key: digest({ incident: f.incidentId, cycle: '1', kind: 'acknowledged' }), kind: 'operational_alert', event_kind: 'acknowledged', incident_id: f.incidentId, owner_id: f.owner.id, channel_ref: f.channel, severity: 'high', runbook_ref: f.rule.runbook_ref, state: 'queued', created_at: f.deps.now(), attempts: 0, delivered_at: null, delivery_ref: null, lease_until: null, revision: '1', environment: f.deps.environment });
        const snapshot = structuredClone(f.state); queueIncidentNotification(f.state, f.deps, f.incident, 'acknowledged', approvedObservabilityPolicy(f.state, f.deps).rules[0]!); expect(f.state).toEqual(snapshot);
    });
    it('refuses a privileged non-owner without rewriting the assigned owner', () => {
        const f = incidentAckFixture(); rejected(f, 'INCIDENT_OWNER_REQUIRED', () => acknowledgeApprovedIncident(f.state, f.deps, f.actor(f.outsider), f.input())); expect(f.incident.owner_id).toBe(f.owner.id);
    });
    it('refuses inactive owner, wrong audience and missing explicit ownership', () => {
        for (const change of ['inactive', 'audience', 'owner'] as const) { const f = incidentAckFixture(), actor = f.actor(); if (change === 'inactive') f.owner.status = 'suspended'; if (change === 'audience') actor.audience = 'app'; if (change === 'owner') delete f.incident.owner_id; rejected(f, 'INCIDENT_OWNER_REQUIRED', () => acknowledgeApprovedIncident(f.state, f.deps, actor, f.input())); }
    });
    it('refuses caller-claimed incident roles when current state no longer grants them', () => {
        const f = incidentAckFixture(); delete f.state.roleGrants[f.grantId]; const actor = { ...f.actor(), roles: ['risk_reviewer', 'security_admin', 'incident:control'] }; rejected(f, 'FORBIDDEN', () => acknowledgeApprovedIncident(f.state, f.deps, actor, f.input()));
    });
    it('rechecks revoked/expired/other-target or wrong-audience role grants', () => {
        for (const change of ['revoked', 'expired', 'target', 'audience', 'future', 'invalid_expiry'] as const) { const f = incidentAckFixture(), grant = f.state.roleGrants[f.grantId]!; if (change === 'revoked') grant.revoked_at = f.deps.now(); if (change === 'expired') grant.expires_at = f.deps.now(); if (change === 'target') grant.target_id = randomUUID(); if (change === 'audience') grant.audience = 'app'; if (change === 'future') grant.issued_at = f.later; if (change === 'invalid_expiry') grant.expires_at = 'not-a-timestamp'; rejected(f, 'FORBIDDEN'); }
    });
    it('requires current approved policy before any incident lookup or write', () => {
        const f = incidentAckFixture(); delete f.state.gates.observability_policy; rejected(f, 'OBSERVABILITY_POLICY_UNAVAILABLE', () => acknowledgeApprovedIncident(f.state, f.deps, f.actor(f.outsider), { ...f.input(), incidentId: randomUUID() }));
    });
    it('rejects expired, revoked, retired and wrong-environment policy snapshots', () => {
        for (const change of ['gate_expired', 'config_expired', 'payload_expired', 'revoked', 'retired', 'environment'] as const) { const f = incidentAckFixture(), config = f.state.configs[f.policyId]!; if (change === 'gate_expired') f.state.gates.observability_policy!.expires_at = f.deps.now(); if (change === 'config_expired') config.expires_at = f.deps.now(); if (change === 'payload_expired') { f.payload.expires_at = f.deps.now(); config.payload_digest = digest(f.payload); } if (change === 'revoked') config.revoked_at = f.deps.now(); if (change === 'retired') config.state = 'retired'; if (change === 'environment') config.environment = 'wrong'; rejected(f, 'OBSERVABILITY_POLICY_UNAVAILABLE'); }
    });
    it('rejects payload changes and boolean approvals; rechecks actual approval revocation/scope', () => {
        for (const change of ['payload', 'boolean', 'revoked', 'scope'] as const) { const f = incidentAckFixture(); if (change === 'payload') f.rule.threshold = 100; if (change === 'boolean') { f.state.configs[f.policyId]!.approval_ids = []; f.state.configs[f.policyId]!.approved = true; } if (change === 'revoked') f.state.approvals[f.approvalId]!.revoked_at = f.deps.now(); if (change === 'scope') f.state.approvals[f.approvalId]!.subject_id = randomUUID(); const codes = { payload: 'OBSERVABILITY_POLICY_UNAVAILABLE', boolean: 'APPROVAL_REQUIRED', revoked: 'APPROVAL_EXPIRED_OR_REVOKED', scope: 'APPROVAL_SCOPE_MISMATCH' }; rejected(f, codes[change]); }
    });
    it('rejects independently reapproved owner/rule/policy-digest and policy-ref drift', () => {
        for (const change of ['owner', 'rule', 'digest', 'ref'] as const) { const f = incidentAckFixture(); if (change === 'owner') f.rule.owner_id = f.outsider.id; if (change === 'rule') f.rule.id = 'other-rule'; if (change === 'owner' || change === 'rule') { f.state.configs[f.policyId]!.payload_digest = digest(f.payload); f.state.configs[f.policyId]!.approval_ids = [f.approve('activateConfig', f.policyId, digest(f.payload))]; f.incident.policy_digest = digest(f.payload); } if (change === 'digest') f.incident.policy_digest = digest('other-policy'); if (change === 'ref') f.incident.policy_ref = randomUUID(); rejected(f, 'INCIDENT_POLICY_CHANGED'); }
    });
    it('uses exact arbitrary precision revision strings and rejects stale or malformed versions', () => {
        const f = incidentAckFixture(); f.incident.revision = '900719925474099312345'; const result = acknowledgeApprovedIncident(f.state, f.deps, f.actor(), f.input()); expect(result.revision).toBe('900719925474099312346');
        for (const expectedRevision of ['7', '900719925474099312345']) { const before = structuredClone(f.state); try { acknowledgeApprovedIncident(f.state, f.deps, f.actor(), { ...f.input(), expectedRevision }); throw new Error('unreachable'); } catch (error) { expect(error).toBeInstanceOf(PlatformError); expect((error as PlatformError).httpStatus).toBe(412); } expect(f.state).toEqual(before); }
        for (const expectedRevision of ['07', '7.0', '7e0', '"7"', '*', '', '-1']) rejected(f, 'INVALID_IF_MATCH', () => acknowledgeApprovedIncident(f.state, f.deps, f.actor(), { ...f.input(), expectedRevision }));
    });
    it('only no-ops matching owner/reason at the current revision; stale repeat and changed reason fail', () => {
        const f = incidentAckFixture(), original = f.input(); acknowledgeApprovedIncident(f.state, f.deps, f.actor(), original); const before = structuredClone(f.state);
        f.clock(new Date(Date.parse(f.deps.now()) + 1000).toISOString()); acknowledgeApprovedIncident(f.state, f.deps, f.actor(), f.input()); expect(f.state).toEqual(before); expect(f.ackEvents()).toHaveLength(1);
        rejected(f, 'PRECONDITION_FAILED', () => acknowledgeApprovedIncident(f.state, f.deps, f.actor(), original)); rejected(f, 'INCIDENT_ACK_CONFLICT', () => acknowledgeApprovedIncident(f.state, f.deps, f.actor(), { ...f.input(), reasonCode: 'DIFFERENT_REASON' }));
    });
    it('revalidates policy and owner permission even for an exact acknowledgement no-op', () => {
        const f = incidentAckFixture(); acknowledgeApprovedIncident(f.state, f.deps, f.actor(), f.input()); f.state.roleGrants[f.grantId]!.status = 'revoked'; rejected(f, 'FORBIDDEN'); f.state.roleGrants[f.grantId]!.status = 'active'; f.state.approvals[f.approvalId]!.status = 'revoked'; rejected(f, 'APPROVAL_EXPIRED_OR_REVOKED');
    });
    it('refuses pending/resolved/non-business or inconsistent workflow states and malformed reasons', () => {
        for (const state of ['pending', 'resolved', 'controlled', 'execution_pending']) { const f = incidentAckFixture(); f.incident.state = state; f.incident.status = state; rejected(f, 'INCIDENT_ACK_INVALID'); }
        const wrongKind = incidentAckFixture(); wrongKind.incident.kind = 'emergency_control'; rejected(wrongKind, 'INCIDENT_OWNER_REQUIRED'); const mismatch = incidentAckFixture(); mismatch.incident.status = 'open'; rejected(mismatch, 'INCIDENT_ACK_INVALID');
        for (const reasonCode of ['', 'ack', 'SPACE NOT_ALLOWED', 'X'.repeat(81), 'ACK' + String.fromCharCode(10)]) { const f = incidentAckFixture(); rejected(f, 'INCIDENT_ACK_INVALID', () => acknowledgeApprovedIncident(f.state, f.deps, f.actor(), { ...f.input(), reasonCode })); }
    });
    it('rejects future observations, incident updates and policy activation/approval times', () => {
        for (const field of ['created_at', 'updated_at', 'first_observed_at', 'last_observed_at', 'source_observed_at', 'condition_started_at', 'healthy_since', 'acknowledged_at']) { const f = incidentAckFixture(); f.incident[field] = f.later; rejected(f, 'INCIDENT_TIME_INVALID'); }
        for (const field of ['created_at', 'effective_at', 'activated_at']) { const f = incidentAckFixture(); f.state.configs[f.policyId]![field] = f.later; rejected(f, 'OBSERVABILITY_POLICY_UNAVAILABLE'); }
        for (const field of ['created_at', 'decided_at']) { const f = incidentAckFixture(); f.state.approvals[f.approvalId]![field] = f.later; rejected(f, 'OBSERVABILITY_POLICY_UNAVAILABLE'); }
        const invalidClock = incidentAckFixture(); invalidClock.clock('not a timestamp'); rejected(invalidClock, 'OBSERVABILITY_CLOCK_INVALID');
    });
    it('rejects invalid policy schemas and keeps detached approved snapshots immutable from callers', () => {
        const f = incidentAckFixture(), policy = approvedObservabilityPolicy(f.state, f.deps); policy.rules[0]!.owner_id = f.outsider.id; expect(f.rule.owner_id).toBe(f.owner.id);
        const invalid: DomainRecord[] = [{ ...f.payload, unexpected: true }, { ...f.payload, rules: [{ ...f.rule, owner_id: 'not-a-uuid' }] }, { ...f.payload, rules: [{ ...f.rule, runbook_ref: 'https://canary.invalid' }] }, { ...f.payload, rules: [{ ...f.rule, metric: 'user-secret' }] }, { ...f.payload, sources: ['queue', 'queue'] }];
        for (const payload of invalid) expect(() => validateObservabilityPolicy(payload)).toThrow();
    });
    it('keeps incident untouched when notification allocation collides or fails', () => {
        const f = incidentAckFixture(), id = randomUUID(); f.state.notificationOutbox[id] = { notification_id: id, kind: 'operational_alert', business_key: 'other-key' }; rejected(f, 'INCIDENT_NOTIFICATION_ID_CONFLICT', () => acknowledgeApprovedIncident(f.state, { ...f.deps, id: () => id }, f.actor(), f.input()));
        rejected(f, 'synthetic id failure', () => acknowledgeApprovedIncident(f.state, { ...f.deps, id: () => { throw Error('synthetic id failure'); } }, f.actor(), f.input()));
    });
    it('preserves actual strict acknowledge contract and required If-Match/idempotency/permission metadata', () => {
        const def = extendedOperationCatalog.find(row => row.operationId === 'acknowledgeIncident')!; expect(def).toMatchObject({ path: '/ops/incidents/{id}/acknowledge', method: 'POST', requiresIfMatch: true, requiresCsrf: true, requiresIdempotency: true, permissions: ['incident:control'] });
        expect(remediationBodies.acknowledgeIncident!.parse({ reason_code: 'INVESTIGATING' })).toEqual({ reason_code: 'INVESTIGATING' }); expect(() => remediationBodies.acknowledgeIncident!.parse({ reason_code: 'INVESTIGATING', owner_id: randomUUID() })).toThrow();
        expect(() => validateOperationHeaders(def, {})).toThrow(); expect(() => validateOperationHeaders(def, { 'if-match': '7', 'idempotency-key': 'fixture-key-123', 'x-csrf-token': 'SYNTHETIC_ONLY_NOT_VALID_D0402AD756BD' })).toThrow();
        const f = incidentAckFixture(), row = acknowledgeApprovedIncident(f.state, f.deps, f.actor(), f.input()); expect(parseOperationResponse(def, row, 200)).toEqual(row);
    });
});
