import type { Actor, DomainRecord, EngineDependencies, PlatformState } from './types.js';
import { assertPermission } from './access-control.js';
import { assertApprovalRecords } from './evidence-registry.js';
import { assert, bump, digest } from './utils.js';

/** Transaction-local dependencies only: no delivery, network, credentials or role claims. */
export interface IncidentServiceDependencies extends Pick<EngineDependencies, 'now' | 'id'> { environment: string; }
export interface ApprovedAlertRule {
    id: string; metric: string; threshold: number; comparison: 'gt' | 'gte'; severity: 'high' | 'critical'; owner_id: string;
    channel_ref: string; runbook_ref: string; for_ms: number; resolve_after_ms: number;
}
export type ObservabilityHealthSource = 'business_store' | 'native_read' | 'queue' | 'telemetry_export' | 'audit_store' | 'notification_delivery';
export interface ApprovedObservabilityPolicy {
    id: string; payloadDigest: string; heartbeatStaleMs: number; rules: ApprovedAlertRule[]; sources: ObservabilityHealthSource[];
}
export type IncidentNotificationKind = 'opened' | 'acknowledged' | 'resolved' | 'reopened';
export interface AcknowledgeApprovedIncidentInput {
    incidentId: string; reasonCode: string;
    /** Exact unquoted decimal revision, extracted only after validating the real If-Match header. */
    expectedRevision: string;
}

const SOURCES: readonly ObservabilityHealthSource[] = ['business_store', 'native_read', 'queue', 'telemetry_export', 'audit_store', 'notification_delivery'];
const METRICS = ['unknown_backlog', 'oldest_unknown_seconds', 'usage_scan_lag_seconds', 'outbox_pending', 'payout_unresolved', 'statement_unresolved', 'signature_failures', 'credential_failures', 'source_health_unknown', 'audit_gap', 'telemetry_export_failures'];
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const REVISION = /^(0|[1-9][0-9]*)$/;
function timestamp(value: unknown): number | null { return typeof value === 'string' && /T.*Z$/.test(value) && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null; }
function uint(value: unknown, low: number, high: number): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= low && value <= high; }
function stringArray(value: unknown): string[] { return Array.isArray(value) && value.every(x => typeof x === 'string') ? value : []; }
function record(value: unknown): DomainRecord {
    assert(value !== null && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null), 'OBSERVABILITY_CONFIG_INVALID', 422);
    return value as DomainRecord;
}

/** Shared by API acknowledgement and worker sampling: a boolean is never an approval. */
export function validateObservabilityPolicy(payload: DomainRecord): void {
    assert(Object.keys(payload).every(k => ['environment', 'expires_at', 'heartbeat_stale_ms', 'rules', 'sources'].includes(k)), 'OBSERVABILITY_CONFIG_INVALID', 422);
    assert(typeof payload.environment === 'string' && /^[a-zA-Z0-9_.-]{1,80}$/.test(payload.environment) && timestamp(payload.expires_at) !== null, 'OBSERVABILITY_CONFIG_INVALID', 422);
    assert(uint(payload.heartbeat_stale_ms, 1000, 3600000) && Array.isArray(payload.rules) && payload.rules.length <= 50, 'OBSERVABILITY_CONFIG_INVALID', 422);
    const sources = stringArray(payload.sources);
    assert(sources.length > 0 && sources.every(source => SOURCES.includes(source as ObservabilityHealthSource)) && new Set(sources).size === sources.length, 'OBSERVABILITY_CONFIG_INVALID', 422);
    const ids = new Set<string>();
    for (const raw of payload.rules) {
        const rule = record(raw);
        assert(Object.keys(rule).sort().join(',') === 'channel_ref,comparison,for_ms,id,metric,owner_id,resolve_after_ms,runbook_ref,severity,threshold', 'OBSERVABILITY_RULE_INVALID', 422);
        assert(typeof rule.id === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(rule.id) && !ids.has(rule.id), 'OBSERVABILITY_RULE_INVALID', 422); ids.add(rule.id);
        assert(typeof rule.metric === 'string' && METRICS.includes(rule.metric) && typeof rule.threshold === 'number' && Number.isSafeInteger(rule.threshold) && rule.threshold >= 0 && ['gt', 'gte'].includes(String(rule.comparison)) && ['high', 'critical'].includes(String(rule.severity)), 'OBSERVABILITY_RULE_INVALID', 422);
        assert(typeof rule.owner_id === 'string' && UUID.test(rule.owner_id) && typeof rule.channel_ref === 'string' && UUID.test(rule.channel_ref), 'OBSERVABILITY_RULE_INVALID', 422);
        assert(typeof rule.runbook_ref === 'string' && /^docs[/]remediation[/][A-Za-z0-9_/-]+[.]md$/.test(rule.runbook_ref) && !rule.runbook_ref.includes('..') && uint(rule.for_ms, 0, 3600000) && uint(rule.resolve_after_ms, 0, 3600000), 'OBSERVABILITY_RULE_INVALID', 422);
    }
}

/** Resolve a fresh approved snapshot before inspecting or mutating incident data. */
export function approvedObservabilityPolicy(state: PlatformState, deps: Pick<IncidentServiceDependencies, 'now' | 'environment'>): ApprovedObservabilityPolicy {
    const now = deps.now(), clock = timestamp(now);
    assert(clock !== null, 'OBSERVABILITY_CLOCK_INVALID', 422);
    assert(typeof deps.environment === 'string' && /^[a-zA-Z0-9_.-]{1,80}$/.test(deps.environment), 'OBSERVABILITY_CONFIG_INVALID', 422);
    const gate = state.gates.observability_policy, gateExpiry = timestamp(gate?.expires_at);
    assert(gate && typeof gate.policy_ref === 'string' && gateExpiry !== null && gateExpiry > clock, 'OBSERVABILITY_POLICY_UNAVAILABLE', 503);
    const config = state.configs[gate.policy_ref];
    assert(config?.state === 'active' && config.kind === 'observability_policy' && config.environment === deps.environment && config.revoked_at == null, 'OBSERVABILITY_POLICY_UNAVAILABLE', 503);
    const payload = record(config.payload); validateObservabilityPolicy(payload);
    assert(config.payload_digest === digest(payload) && payload.environment === deps.environment && timestamp(payload.expires_at)! > clock, 'OBSERVABILITY_POLICY_UNAVAILABLE', 503);
    // Legacy active rows can omit these fields; a present bound can never be ignored.
    for (const field of ['created_at', 'effective_at', 'activated_at'] as const) if (config[field] !== undefined && config[field] !== null) {
        const at = timestamp(config[field]); assert(at !== null && at <= clock, 'OBSERVABILITY_POLICY_UNAVAILABLE', 503);
    }
    if (config.expires_at !== undefined && config.expires_at !== null) {
        const at = timestamp(config.expires_at); assert(at !== null && at > clock, 'OBSERVABILITY_POLICY_UNAVAILABLE', 503);
    }
    const approvals = assertApprovalRecords(state, { ids: stringArray(config.approval_ids), action: 'activateConfig', subjectId: gate.policy_ref, targetDigest: String(config.payload_digest), now });
    for (const approval of approvals) for (const field of ['created_at', 'decided_at'] as const) {
        const at = timestamp(approval[field]); assert(at !== null && at <= clock, 'OBSERVABILITY_POLICY_UNAVAILABLE', 503);
    }
    return { id: gate.policy_ref, payloadDigest: String(config.payload_digest), heartbeatStaleMs: Number(payload.heartbeat_stale_ms), rules: structuredClone(payload.rules) as unknown as ApprovedAlertRule[], sources: [...payload.sources as ObservabilityHealthSource[]] };
}

/** Exact existing worker outbox schema and incident/cycle/event dedupe; does not claim delivery. */
export function queueIncidentNotification(state: PlatformState, deps: IncidentServiceDependencies, incident: DomainRecord, kind: IncidentNotificationKind, rule: ApprovedAlertRule): void {
    const owner = state.users[rule.owner_id];
    if (!owner || owner.status !== 'active') { incident.routing_state = 'owner_unavailable'; return; }
    const key = digest({ incident: incident.incident_id, cycle: incident.cycle, kind });
    if (Object.values(state.notificationOutbox).some(n => n.business_key === key)) return;
    const nid = deps.id();
    assert(typeof nid === 'string' && UUID.test(nid) && !state.notificationOutbox[nid], 'INCIDENT_NOTIFICATION_ID_CONFLICT', 409);
    state.notificationOutbox[nid] = { notification_id: nid, business_key: key, kind: 'operational_alert', event_kind: kind,
        incident_id: incident.incident_id!, owner_id: rule.owner_id, channel_ref: rule.channel_ref, severity: rule.severity, runbook_ref: rule.runbook_ref,
        state: 'queued', created_at: deps.now(), attempts: 0, delivered_at: null, delivery_ref: null, lease_until: null, revision: '1', environment: deps.environment };
    incident.routing_state = 'queued';
}

/**
 * A human workflow acknowledgement only. This is transaction-local and leaves business facts,
 * source observations, operation outcomes, source health, money and delivery receipts untouched.
 * The assigned owner is mandatory even for a globally privileged incident controller.
 */
export function acknowledgeApprovedIncident(state: PlatformState, deps: IncidentServiceDependencies, actor: Actor, input: AcknowledgeApprovedIncidentInput): DomainRecord {
    const now = deps.now(), stableDeps = { ...deps, now: () => now }, policy = approvedObservabilityPolicy(state, stableDeps);
    const incident = state.incidents[input.incidentId];
    assert(incident?.kind === 'business_alert' && incident.incident_id === input.incidentId && incident.owner_id === actor.userId && actor.audience === 'ops' && state.users[actor.userId]?.status === 'active', 'INCIDENT_OWNER_REQUIRED', 403);
    // Validate applicable current grant times directly; never rewrite authority or hide persisted rows.
    const clock = timestamp(now)!;
    for (const grant of Object.values(state.roleGrants)) {
        if (grant.subject_id !== actor.userId || grant.status !== 'active' || grant.revoked_at || grant.audience !== 'ops' || grant.target_id && grant.target_id !== input.incidentId || !Array.isArray(grant.permissions) || !grant.permissions.includes('incident:control') || typeof grant.expires_at !== 'string' || grant.expires_at <= now) continue;
        const expires = timestamp(grant.expires_at); assert(expires !== null && expires > clock, 'FORBIDDEN', 403);
        for (const field of ['issued_at', 'created_at', 'valid_from']) if (grant[field] != null) {
            const at = timestamp(grant[field]); assert(at !== null && at <= clock, 'FORBIDDEN', 403);
        }
    }
    assertPermission(state, actor, 'incident:control', now, input.incidentId);
    assert(typeof input.expectedRevision === 'string' && REVISION.test(input.expectedRevision) && !/\s/.test(input.expectedRevision), 'INVALID_IF_MATCH', 422);
    assert(typeof incident.revision === 'string' && REVISION.test(incident.revision) && input.expectedRevision === incident.revision, 'PRECONDITION_FAILED', 412);
    assert(['open', 'unknown', 'acknowledged'].includes(String(incident.state)) && incident.status === incident.state && typeof input.reasonCode === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/.test(input.reasonCode) && !/\s/.test(input.reasonCode), 'INCIDENT_ACK_INVALID', 422);
    const rule = policy.rules.find(r => r.id === incident.rule_id && r.owner_id === actor.userId);
    assert(rule && incident.policy_ref === policy.id && incident.policy_digest === policy.payloadDigest, 'INCIDENT_POLICY_CHANGED', 409);
    assert(typeof incident.cycle === 'string' && /^[1-9][0-9]*$/.test(incident.cycle), 'INCIDENT_ACK_INVALID', 422);
    for (const field of ['created_at', 'updated_at', 'first_observed_at', 'last_observed_at', 'source_observed_at', 'condition_started_at', 'healthy_since', 'acknowledged_at'] as const) if (incident[field] !== undefined && incident[field] !== null) {
        const at = timestamp(incident[field]); assert(at !== null && at <= clock, 'INCIDENT_TIME_INVALID', 409);
    }
    if (incident.state === 'acknowledged') {
        assert(incident.acknowledged_at != null && (incident.acknowledged_by == null || incident.acknowledged_by === actor.userId) && incident.ack_reason_code === input.reasonCode, 'INCIDENT_ACK_CONFLICT', 409);
        return structuredClone(incident);
    }
    // Build the notification against a detached row first; allocation errors leave the incident unchanged.
    const next: DomainRecord = { ...incident, state: 'acknowledged', status: 'acknowledged', acknowledged_at: now, acknowledged_by: actor.userId, updated_at: now, ack_reason_code: input.reasonCode };
    bump(next); queueIncidentNotification(state, stableDeps, next, 'acknowledged', rule);
    Object.assign(incident, next);
    return structuredClone(incident);
}
