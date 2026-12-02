import { createHash, randomUUID } from 'node:crypto';
import { acknowledgeApprovedIncident,approvedObservabilityPolicy,validateObservabilityPolicy,queueIncidentNotification,type ApprovedAlertRule as AlertRule,type ApprovedObservabilityPolicy as ObservabilityPolicy,type Actor,type DomainRecord,type PlatformState } from '@anygrok/domain';
export {validateObservabilityPolicy};

export interface WorkerTelemetryPort {
    businessGauge(name: string, value: number | null, observedAt: string, status?: 'known' | 'unknown'): void;
    log(event: string, input?: Record<string, unknown>): void;
    flush(): Promise<void>;
    close(): Promise<void>;
    exportStats?(): { queued: number; dropped: number; failures: number; accepted: number; enabled: boolean };
}
export type HealthSource = 'business_store' | 'native_read' | 'queue' | 'telemetry_export' | 'audit_store' | 'notification_delivery';
export type SourceHealth = 'healthy' | 'degraded' | 'unavailable';
export interface NotificationMessage { notificationId: string; incidentId: string; ownerId: string; channelRef: string;
    kind: 'opened' | 'acknowledged' | 'resolved' | 'reopened'; severity: 'high' | 'critical'; runbookRef: string; observedAt: string; }
export interface NotificationReceipt { accepted: boolean; deliveryRef: string; }
export interface TelemetryStateStore { transaction<T>(work: (state: PlatformState) => T | Promise<T>): Promise<T>; }
export interface NotificationClaim { notificationId: string; leaseToken: string; message: NotificationMessage; }
export interface TelemetryRuntimeDependencies { now: () => string; id?: () => string; environment: string; demo: boolean; telemetry: WorkerTelemetryPort;
    notify?: (message: Readonly<NotificationMessage>, signal: AbortSignal) => Promise<NotificationReceipt>;
    deliveryTimeoutMs?: number; }
export interface MetricObservation { value: number | null; status: 'known' | 'unknown'; observed_at: string; }
export interface BusinessHealthSnapshot { state: 'healthy' | 'degraded' | 'unknown'; source_observed_at: string | null;
    evaluated_at: string; policy_status: 'approved' | 'unavailable'; metrics: Record<string, MetricObservation>; sources: Record<string, { state: SourceHealth | 'unknown'; observed_at: string | null }>; active_incident_ids: string[]; }
const SOURCES: readonly HealthSource[] = ['business_store', 'native_read', 'queue', 'telemetry_export', 'audit_store', 'notification_delivery'];
const METRICS = ['unknown_backlog', 'oldest_unknown_seconds', 'usage_scan_lag_seconds', 'outbox_pending', 'payout_unresolved', 'statement_unresolved', 'signature_failures', 'credential_failures', 'source_health_unknown', 'audit_gap', 'telemetry_export_failures'];
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const HASH = /^sha256:[a-f0-9]{64}$/;
function check(condition: unknown, code: string): asserts condition { if (!condition) throw new Error(code); }
function record(value: unknown): DomainRecord { check(value !== null && typeof value === 'object' && !Array.isArray(value), 'OBSERVABILITY_CONFIG_INVALID'); return value as DomainRecord; }
function canonical(value: unknown): string {
    if (value === null || typeof value === 'boolean' || typeof value === 'string' || typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical((value as Record<string, unknown>)[key])).join(',') + '}';
    throw new Error('NON_JSON_TELEMETRY_STATE');
}
function digest(value: unknown): string { return 'sha256:' + createHash('sha256').update(canonical(value)).digest('hex'); }
function timestamp(value: unknown): string | null { return typeof value === 'string' && /T.*Z$/.test(value) && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null; }
function uint(value: unknown, low: number, high: number): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= low && value <= high; }
function stringArray(value: unknown): string[] { return Array.isArray(value) && value.every(x => typeof x === 'string') ? value : []; }
function bumped(row: DomainRecord): void { row.revision = (BigInt(typeof row.revision === 'string' ? row.revision : '0') + 1n).toString(); }
function observation(value: number | null, observedAt: string): MetricObservation { return { value, status: value === null ? 'unknown' : 'known', observed_at: observedAt }; }
export function createTelemetryRuntime(deps: TelemetryRuntimeDependencies) {
    check(/^[a-zA-Z0-9_.-]{1,80}$/.test(deps.environment), 'OBSERVABILITY_CONFIG_INVALID');
    const id = deps.id ?? randomUUID, timeoutMs = deps.deliveryTimeoutMs ?? 2000;
    check(uint(timeoutMs, 10, 10000), 'OBSERVABILITY_DELIVERY_LIMIT');
    let closed = false;
    /** Only call after a real dependency observation; sample() never refreshes heartbeats. */
    function recordSource(state: PlatformState, source: HealthSource, health: SourceHealth): void {
        check(SOURCES.includes(source) && ['healthy', 'degraded', 'unavailable'].includes(health), 'OBSERVABILITY_SOURCE_INVALID');
        const now = deps.now(); check(timestamp(now), 'OBSERVABILITY_CLOCK_INVALID');
        const existing = state.gates.observability_sources;
        const sources: DomainRecord = existing && existing.kind === 'observability_sources' ? record(existing.sources) : {};
        const previous = sources[source] ? record(sources[source]) : null;
        check(!previous || typeof previous.observed_at !== 'string' || previous.observed_at <= now, 'OBSERVABILITY_CLOCK_REGRESSION');
        sources[source] = { state: health, observed_at: now, environment: deps.environment };
        state.gates.observability_sources = { kind: 'observability_sources', sources };
    }
    function sourceHealth(state: PlatformState, policy: ObservabilityPolicy | null): Record<string, { state: SourceHealth | 'unknown'; observed_at: string | null }> {
        const now = Date.parse(deps.now()), values = state.gates.observability_sources?.sources;
        const sources = values ? record(values) : {};
        return Object.fromEntries((policy?.sources ?? SOURCES).map(source => {
            const row = sources[source] ? record(sources[source]) : null, at = timestamp(row?.observed_at);
            const fresh = !!policy && !!at && now >= Date.parse(at) && now - Date.parse(at) <= policy.heartbeatStaleMs && row?.environment === deps.environment;
            return [source, { state: fresh && ['healthy', 'degraded', 'unavailable'].includes(String(row?.state)) ? row!.state as SourceHealth : 'unknown', observed_at: at }];
        }));
    }
    function metrics(state: PlatformState, sources: ReturnType<typeof sourceHealth>): Record<string, MetricObservation> {
        const now = deps.now(), clock = Date.parse(now), values: Record<string, MetricObservation> = {};
        const unknown = Object.values(state.operations).filter(o => o.status === 'result_unknown' || o.remote_effect === 'may_have_sent' && o.status !== 'succeeded');
        const timestamps = unknown.map(o => timestamp(o.first_unknown_at) ?? timestamp(o.first_send_at) ?? timestamp(o.created_at) ?? timestamp(o.updated_at)).filter((v): v is string => !!v);
        values.unknown_backlog = observation(unknown.length, now);
        values.oldest_unknown_seconds = observation(unknown.length ? timestamps.length === unknown.length && timestamps.every(t => Date.parse(t) <= clock) ? Math.max(0, ...timestamps.map(t => Math.floor((clock - Date.parse(t)) / 1000))) : null : 0, now);
        values.outbox_pending = observation(Object.values(state.outbox).filter(o => o.state !== 'done').length, now);
        values.payout_unresolved = observation(Object.values(state.payouts).filter(p => ['result_unknown', 'submitting', 'cancel_requested'].includes(String(p.status))).length, now);
        values.statement_unresolved = observation(Object.values(state.settlements).filter(s => s.status === 'blocked' || s.status === 'collecting' || s.status === 'review_required').length, now);
        const scans = Object.values(state.scanRuns).filter(s => s.kind === 'usage_scan' && s.namespace && record(s.namespace).environment === deps.environment);
        const scanTimes = scans.map(s => timestamp(s.as_of)).filter((v): v is string => !!v);
        values.usage_scan_lag_seconds = observation(scanTimes.length && sources.native_read?.state === 'healthy' ? Math.max(0, Math.floor((clock - Math.max(...scanTimes.map(Date.parse))) / 1000)) : null, scanTimes.sort().at(-1) ?? now);
        values.signature_failures = observation(Object.values(state.serviceInbox).filter(s => ['rejected', 'quarantined'].includes(String(s.state ?? s.status)) && ['SIGNATURE_INVALID', 'EVIDENCE_SIGNATURE_INVALID', 'UNTRUSTED_SIGNATURE'].includes(String(s.error_code ?? s.reason_code))).length, now);
        values.credential_failures = observation(Object.values(state.operations).filter(o => ['NATIVE_AUTH_FAILED', 'CREDENTIAL_REVOKED', 'CREDENTIAL_EXPIRED'].includes(String(o.error_code)) || o.error && typeof o.error === 'object' && ['NATIVE_AUTH_FAILED', 'CREDENTIAL_REVOKED', 'CREDENTIAL_EXPIRED'].includes(String(record(o.error).code))).length, now);
        values.source_health_unknown = observation(Object.values(sources).filter(s => s.state === 'unknown').length, now);
        values.audit_gap = observation(sources.audit_store?.state === 'healthy' ? 0 : null, now);
        const exportStats = deps.telemetry.exportStats?.();
        values.telemetry_export_failures = observation(exportStats?.enabled ? exportStats.failures : null, now);
        if (sources.business_store?.state !== 'healthy') for (const name of METRICS) if (!['source_health_unknown', 'telemetry_export_failures'].includes(name)) values[name] = observation(null, values[name]!.observed_at);
        return values;
    }
    function notification(state:PlatformState,incident:DomainRecord,kind:NotificationMessage['kind'],rule:AlertRule):void {queueIncidentNotification(state,{now:deps.now,id,environment:deps.environment},incident,kind,rule);}
    function evaluateRule(state: PlatformState, rule: AlertRule, policy: ObservabilityPolicy, metric: MetricObservation): void {
        const now = deps.now(), key = digest({ environment: deps.environment, policy_id: policy.id, rule_id: rule.id });
        let incident = Object.values(state.incidents).find(i => i.kind === 'business_alert' && i.dedup_key === key);
        const breach = metric.status === 'known' && metric.value !== null ? rule.comparison === 'gt' ? metric.value > rule.threshold : metric.value >= rule.threshold : null;
        if (breach === false && !incident) return;
        if (!incident) {
            const iid = id(); incident = { incident_id: iid, kind: 'business_alert', dedup_key: key, scope: 'observability', metric: rule.metric, rule_id: rule.id,
                policy_ref: policy.id, policy_digest: policy.payloadDigest, state: 'pending', status: 'pending', severity: rule.severity, owner_id: rule.owner_id,
                created_at: now, updated_at: now, first_observed_at: now, last_observed_at: now, source_observed_at: metric.observed_at,
                condition_started_at: now, healthy_since: null, acknowledged_at: null, resolved_at: null, cycle: '1', occurrence_count: '1', value: metric.value,
                reason_codes: [breach === null ? 'SOURCE_HEALTH_UNKNOWN' : 'APPROVED_THRESHOLD_EXCEEDED'], routing_state: 'not_sent', operation_id: null, revision: '1' };
            state.incidents[iid] = incident;
        } else {
            incident.updated_at = now; incident.last_observed_at = now; incident.source_observed_at = metric.observed_at; incident.value = metric.value;
            incident.occurrence_count = (BigInt(String(incident.occurrence_count)) + 1n).toString();
        }
        if (breach === null) { incident.healthy_since = null; incident.condition_started_at = null; if (incident.state !== 'resolved') { incident.state = 'unknown'; incident.status = 'unknown'; } incident.reason_codes = ['SOURCE_HEALTH_UNKNOWN']; bumped(incident); return; }
        if (breach) {
            incident.healthy_since = null;
            const reopening = incident.state === 'resolved';
            if (reopening) { incident.cycle = (BigInt(String(incident.cycle)) + 1n).toString(); incident.state = 'pending'; incident.status = 'pending'; incident.condition_started_at = now; incident.acknowledged_at = null; incident.resolved_at = null; }
            const since = timestamp(incident.condition_started_at) ?? now; incident.condition_started_at = since;
            if (Date.parse(now) - Date.parse(since) >= rule.for_ms && !['open', 'acknowledged'].includes(String(incident.state))) {
                incident.state = 'open'; incident.status = 'open'; notification(state, incident, reopening || BigInt(String(incident.cycle)) > 1n ? 'reopened' : 'opened', rule);
                deps.telemetry.log('alert.opened', { incident_id: incident.incident_id, outcome: 'unknown' });
            }
        } else if (incident.state !== 'resolved') {
            incident.condition_started_at = null; incident.healthy_since ??= now;
            if (Date.parse(now) - Date.parse(String(incident.healthy_since)) >= rule.resolve_after_ms) {
                incident.state = 'resolved'; incident.status = 'resolved'; incident.resolved_at = now; notification(state, incident, 'resolved', rule);
                deps.telemetry.log('alert.resolved', { incident_id: incident.incident_id, outcome: 'ok' });
            }
        }
        bumped(incident);
    }
    function sample(state: PlatformState): BusinessHealthSnapshot {
        const now = deps.now(); check(timestamp(now), 'OBSERVABILITY_CLOCK_INVALID');
        let policy: ObservabilityPolicy | null = null;
        try { policy = approvedObservabilityPolicy(state, deps); } catch { deps.telemetry.log('worker.sample', { code: 'OBSERVABILITY_POLICY_UNAVAILABLE', outcome: 'unknown' }); }
        const sources = sourceHealth(state, policy), values = metrics(state, sources);
        for (const [name, value] of Object.entries(values)) deps.telemetry.businessGauge(name, value.value, value.observed_at, value.status);
        if (policy) for (const rule of policy.rules) evaluateRule(state, rule, policy, values[rule.metric]!);
        const active = Object.values(state.incidents).filter(i => i.kind === 'business_alert' && i.state !== 'resolved' && i.state !== 'pending');
        const unknown = !policy || Object.values(sources).some(s => s.state === 'unknown');
        const degraded = Object.values(sources).some(s => s.state !== 'healthy') || active.length > 0;
        const times = Object.values(sources).map(s => s.observed_at).filter((v): v is string => !!v);
        return { state: unknown ? 'unknown' : degraded ? 'degraded' : 'healthy', source_observed_at: times.length === Object.keys(sources).length ? times.sort()[0]! : null,
            evaluated_at: now, policy_status: policy ? 'approved' : 'unavailable', metrics: values, sources, active_incident_ids: active.map(i => String(i.incident_id)) };
    }
    function acknowledge(state:PlatformState,actor:Actor,incidentId:string,reasonCode:string,expectedRevision=String(state.incidents[incidentId]?.revision??'')):DomainRecord{const result=acknowledgeApprovedIncident(state,{now:deps.now,id,environment:deps.environment},actor,{incidentId,reasonCode,expectedRevision});deps.telemetry.log('alert.acknowledged',{incident_id:incidentId,outcome:'unknown'});return result;}
    /** Persist the fence before network I/O. Leases are notification-only, never financial dispatch rights. */
    function claimNotifications(state: PlatformState, maximum = 20): NotificationClaim[] {
        check(uint(maximum, 1, 100), 'OBSERVABILITY_DELIVERY_LIMIT');
        if (closed || !deps.notify) return [];
        const policy = approvedObservabilityPolicy(state, deps), now = deps.now();
        const pending = Object.values(state.notificationOutbox).filter(n => n.kind === 'operational_alert' && n.environment === deps.environment && ['queued', 'retry'].includes(String(n.state)) && (!n.next_attempt_at || String(n.next_attempt_at) <= now)).slice(0, maximum);
        const claims: NotificationClaim[] = [];
        for (const row of pending) {
            const incident = state.incidents[String(row.incident_id)], rule = policy.rules.find(r => r.id === incident?.rule_id);
            if (!incident || !rule || rule.owner_id !== row.owner_id || state.users[rule.owner_id]?.status !== 'active' || rule.channel_ref !== row.channel_ref || incident.policy_digest !== policy.payloadDigest) { row.state = 'held'; row.error_code = 'ALERT_ROUTING_CHANGED'; bumped(row); continue; }
            const attempts = Number(row.attempts);
            if (!uint(attempts, 0, 2)) { row.state = 'held'; row.error_code = 'ALERT_DELIVERY_EXHAUSTED'; bumped(row); continue; }
            const token = id();
            row.state = 'sending'; row.attempts = attempts + 1; row.lease_token = token; row.lease_until = new Date(Date.parse(now) + timeoutMs + 1000).toISOString(); bumped(row);
            claims.push({ notificationId: String(row.notification_id), leaseToken: token, message: { notificationId: String(row.notification_id), incidentId: String(row.incident_id), ownerId: rule.owner_id, channelRef: rule.channel_ref,
                kind: row.event_kind as NotificationMessage['kind'], severity: rule.severity, runbookRef: rule.runbook_ref, observedAt: String(incident.source_observed_at) } });
        }
        return claims;
    }
    function completeNotification(state: PlatformState, claim: NotificationClaim, receipt: NotificationReceipt | null): boolean {
        const row = state.notificationOutbox[claim.notificationId];
        if (!row || row.kind !== 'operational_alert' || row.state !== 'sending' || row.lease_token !== claim.leaseToken) return false;
        const confirmed = receipt?.accepted === true && /^[A-Za-z0-9_.:-]{1,120}$/.test(receipt.deliveryRef);
        if (confirmed) { row.state = 'delivered'; row.delivery_ref = receipt.deliveryRef; row.delivered_at = deps.now(); row.error_code = null; const incident = state.incidents[String(row.incident_id)]; if (incident) incident.routing_state = 'delivered'; }
        else { row.state = Number(row.attempts) >= 3 ? 'held' : 'retry'; row.error_code = 'ALERT_DELIVERY_UNCONFIRMED'; row.next_attempt_at = new Date(Date.parse(deps.now()) + 1000 * Number(row.attempts)).toISOString(); }
        row.lease_token = null; row.lease_until = null; bumped(row); return confirmed;
    }
    async function flushNotifications(store: TelemetryStateStore, maximum = 20): Promise<{ delivered: number; unconfirmed: number }> {
        const claims = await store.transaction(state => claimNotifications(state, maximum)); let delivered = 0, unconfirmed = 0;
        // No transaction spans transport: the claim is already durable, late replies must match its fence.
        for (const claim of claims) {
            const abort = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined, receipt: NotificationReceipt | null = null;
            try {
                const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { abort.abort(); reject(new Error('NOTIFICATION_TIMEOUT')); }, timeoutMs); });
                receipt = await Promise.race([deps.notify!(Object.freeze(claim.message), abort.signal), timeout]);
            } catch { /* Unknown delivery is notification retry/hold, never a business or payment retry. */ }
            finally { if (timer) clearTimeout(timer); abort.abort(); }
            const confirmed = await store.transaction(state => completeNotification(state, claim, receipt));
            if (confirmed) delivered++; else unconfirmed++;
        }
        return { delivered, unconfirmed };
    }
    function recoverNotificationLeases(state: PlatformState): number {
        let count = 0; for (const row of Object.values(state.notificationOutbox)) if (row.kind === 'operational_alert' && row.state === 'sending' && timestamp(row.lease_until) && String(row.lease_until) <= deps.now()) { row.state = 'held'; row.error_code = 'ALERT_DELIVERY_RESULT_UNKNOWN'; row.lease_token = null; row.lease_until = null; bumped(row); count++; }
        return count;
    }
    return { sample, recordSource, acknowledge, claimNotifications, completeNotification, flushNotifications, recoverNotificationLeases, flush: () => deps.telemetry.flush(), close: async () => { closed = true; await deps.telemetry.close(); } };
}
