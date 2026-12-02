import pino from 'pino';
import { z } from 'zod';
import type { PlatformStore } from '@anygrok/db';
import type { WorkerTelemetryPort } from './telemetry-runtime.js';
import { approvedHttpsOrigin, approvedObserverConfigDigest, assertObserverApproval, readObserverArtifact, type DependencyObservation } from './dependency-probes.js';

export const workerOtlpConfigSchema = z.object({
    schema_version: z.literal('anygrok.worker-otlp.v1'), config_id: z.uuid(), environment: z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/), expires_at: z.iso.datetime(),
    endpoint: z.string().max(2048), allowed_endpoints: z.array(z.string().max(2048)).min(1).max(10), authorization_env: z.literal('OBSERVER_OTLP_AUTHORIZATION'),
    timeout_ms: z.number().int().min(100).max(10000), max_queue: z.number().int().min(1).max(1000), max_batch: z.number().int().min(1).max(100),
    approval_ids: z.array(z.uuid()).min(1).max(20), approved_digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
}).strict();
export type WorkerOtlpConfig = z.infer<typeof workerOtlpConfigSchema>;
export const workerOtlpConfigDigest = approvedObserverConfigDigest;
const gaugesAllowed = new Set(['unknown_backlog', 'oldest_unknown_seconds', 'usage_scan_lag_seconds', 'outbox_pending', 'payout_unresolved', 'statement_unresolved', 'signature_failures', 'credential_failures', 'source_health_unknown', 'audit_gap', 'telemetry_export_failures']);
const eventsAllowed = new Set(['worker.sample', 'alert.opened', 'alert.acknowledged', 'alert.resolved', 'notification.delivery']);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
interface Gauge { value: number | null; at: string; status: 'known' | 'unknown'; }
interface Point { name: string; at: string; value: number; attributes: Record<string, string>; }
export interface WorkerTelemetryExporterOptions {
    environment?: string; config?: WorkerOtlpConfig; authorization?: () => string | undefined; authorize?: () => Promise<void>;
    now?: () => string; fetcher?: typeof fetch; logger?: { info(value: Record<string, string>): unknown };
}
function validateEndpoint(config: WorkerOtlpConfig): void {
    const url = new URL(config.endpoint);
    approvedHttpsOrigin(url.origin);
    if (url.pathname !== '/v1/metrics' || url.search || url.hash || url.username || url.password || url.href !== config.endpoint || !config.allowed_endpoints.includes(config.endpoint) || config.allowed_endpoints.some(value => { const candidate = new URL(value); approvedHttpsOrigin(candidate.origin); return candidate.href !== value || candidate.pathname !== '/v1/metrics' || !!candidate.search || !!candidate.hash || !!candidate.username || !!candidate.password; })) throw Error('OTLP_FIXED_ENDPOINT_REJECTED');
    if (config.max_batch > config.max_queue) throw Error('OTLP_BATCH_EXCEEDS_QUEUE');
}
/** Only an absolute approved operator artifact may select an endpoint. No OTEL_* or request supplied URL fallbacks. */
export async function loadWorkerTelemetryExporterOptions(env: NodeJS.ProcessEnv, store: Pick<PlatformStore, 'read'>, options: Pick<WorkerTelemetryExporterOptions, 'now' | 'fetcher'> = {}): Promise<WorkerTelemetryExporterOptions> {
    const environment = env.ANYGROK_ENVIRONMENT ?? '', file = env.OBSERVER_OTLP_CONFIG_FILE, now = options.now ?? (() => new Date().toISOString());
    if (!file) return { environment, ...options };
    const config = workerOtlpConfigSchema.parse(await readObserverArtifact(file)); validateEndpoint(config);
    // No network or store mutation at construction. Every outbound batch rechecks current artifact + approval.
    return { environment, ...options, config, authorization: () => env.OBSERVER_OTLP_AUTHORIZATION, authorize: async () => {
        const current = workerOtlpConfigSchema.parse(await readObserverArtifact(file)); validateEndpoint(current);
        if (current.approved_digest !== config.approved_digest) throw Error('OTLP_CONFIG_CHANGED');
        assertObserverApproval(current, await store.read(), environment, now(), 'activateWorkerTelemetryExport');
    } };
}
async function acceptedResponse(response: Response, endpoint: string, signal: AbortSignal): Promise<boolean> {
    if (response.status !== 200 || response.redirected || response.url && response.url !== endpoint || !response.body) { void response.body?.cancel().catch(() => {}); return false; }
    const declared = response.headers.get('content-length');
    if (declared !== null && (!/^[0-9]+$/.test(declared) || Number(declared) > 8192)) { void response.body.cancel().catch(() => {}); return false; }
    const reader = response.body.getReader(), chunks: Uint8Array[] = []; let length = 0;
    try {
        for (;;) { if (signal.aborted) return false; const next = await reader.read(); if (next.done) break; length += next.value.byteLength; if (length > 8192) return false; chunks.push(next.value); }
        if (signal.aborted || (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() !== 'application/json') return false;
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
        if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
        const row = body as Record<string, unknown>;
        if (Object.keys(row).some(k => k !== 'partialSuccess')) return false;
        if (row.partialSuccess === undefined) return true;
        if (!row.partialSuccess || typeof row.partialSuccess !== 'object' || Array.isArray(row.partialSuccess)) return false;
        const part = row.partialSuccess as Record<string, unknown>;
        return Object.keys(part).every(k => ['rejectedDataPoints', 'errorMessage'].includes(k)) && (part.rejectedDataPoints === undefined || part.rejectedDataPoints === '0' || part.rejectedDataPoints === 0) && (part.errorMessage === undefined || part.errorMessage === '');
    } catch { return false; }
    finally { void reader.cancel().catch(() => {}); }
}
/** Gauges and whitelisted event counters only. Admission never sends I/O, so sample/log are safe inside the store callback. */
export function createWorkerTelemetryExporter(options: WorkerTelemetryExporterOptions = {}): WorkerTelemetryPort & { metrics(): string; exportObservation(): DependencyObservation } {
    const environment = options.environment ?? '', now = options.now ?? (() => new Date().toISOString()), logger = options.logger ?? pino({ base: { service: 'anygrok-worker', version: '0.5.0' } });
    const config = options.config ? workerOtlpConfigSchema.parse(options.config) : undefined;
    if (config) { validateEndpoint(config); if (config.environment !== environment || config.approved_digest !== workerOtlpConfigDigest(config)) throw Error('OTLP_CONFIG_SCOPE_REJECTED'); }
    const enabled = !!config, gauges = new Map<string, Gauge>(), queue: Point[] = [];
    let dropped = 0, failures = 0, accepted = 0, inFlightCount = 0, closing = false, closed = false, inFlight: Promise<void> | undefined, active: AbortController | undefined;
    let last: DependencyObservation = { source: 'telemetry_export', state: 'unknown', observed_at: null, environment, code: enabled ? 'OTLP_NOT_OBSERVED' : 'OTLP_NOT_CONFIGURED', scope: config?.approved_digest ?? null, source_ref: null };
    function enqueue(points: Point[]): void {
        if (!enabled || closing || closed) return;
        if (queue.length + inFlightCount + points.length > config!.max_queue) { dropped += points.length; return; }
        queue.push(...points);
    }
    function sample(name: string, value: number, at: string, attributes: Record<string, string> = {}): Point { return { name, value, at, attributes }; }
    async function exportBatch(): Promise<void> {
        if (!config || closed || !queue.length) return;
        const points = queue.splice(0, config.max_batch); inFlightCount = points.length;
        const controller = new AbortController(); active = controller; let timer: ReturnType<typeof setTimeout> | undefined, acceptedBatch = false;
        try {
            const work = (async () => {
                if (!options.authorize || !options.authorization) throw Error('OTLP_APPROVAL_REQUIRED');
                await options.authorize();
                if (controller.signal.aborted || closed) throw Error('OTLP_CANCELLED');
                const authorization = options.authorization();
                if (!authorization || authorization.length > 4096 || /[\r\n\x00]/.test(authorization)) throw Error('OTLP_AUTHORIZATION_UNAVAILABLE');
                const grouped = new Map<string, { timeUnixNano: string; asDouble: number; attributes: { key: string; value: { stringValue: string } }[] }[]>();
                for (const point of points) { const data = grouped.get(point.name) ?? []; data.push({ timeUnixNano: (BigInt(Date.parse(point.at)) * 1000000n).toString(), asDouble: point.value, attributes: Object.entries(point.attributes).map(([key, value]) => ({ key, value: { stringValue: value } })) }); grouped.set(point.name, data); }
                const metrics = [...grouped].map(([name, dataPoints]) => name === 'anygrok_worker_event' ? { name, sum: { aggregationTemporality: 1, isMonotonic: true, dataPoints } } : { name, gauge: { dataPoints } });
                const body = JSON.stringify({ resourceMetrics: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'anygrok-worker' } }, { key: 'deployment.environment.name', value: { stringValue: environment } }] }, scopeMetrics: [{ scope: { name: 'anygrok.worker', version: '0.5.0' }, metrics }] }] });
                const response = await (options.fetcher ?? fetch)(config.endpoint, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', authorization }, body, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: controller.signal });
                return await acceptedResponse(response, config.endpoint, controller.signal);
            })();
            acceptedBatch = await Promise.race([work, new Promise<boolean>(resolve => { timer = setTimeout(() => { controller.abort(); resolve(false); }, config.timeout_ms); })]);
        } catch { /* Bounded loss is recorded, not retried unboundedly or promoted to business success. */ }
        finally {
            if (timer) clearTimeout(timer); controller.abort(); if (active === controller) active = undefined;
            if (acceptedBatch && !closed) accepted += points.length; else { failures++; dropped += points.length; }
            if (!closed) last = { source: 'telemetry_export', state: acceptedBatch ? 'healthy' : 'unavailable', observed_at: now(), environment, code: acceptedBatch ? 'OTLP_BATCH_ACCEPTED' : 'OTLP_BATCH_UNCONFIRMED', scope: config.approved_digest, source_ref: acceptedBatch ? 'otlp-export-response:accepted' : null };
            inFlightCount = 0;
        }
    }
    async function flush(): Promise<void> {
        if (inFlight) return inFlight;
        if (closed || !config || !queue.length) return;
        inFlight = exportBatch();
        try { await inFlight; } finally { inFlight = undefined; }
    }
    return {
        businessGauge(name, value, at, status = value === null ? 'unknown' : 'known') {
            if (closing || closed || !gaugesAllowed.has(name) || !Number.isFinite(Date.parse(at)) || value !== null && (!Number.isFinite(value) || value < 0) || !['known', 'unknown'].includes(status) || status === 'known' && value === null) return;
            const gauge = { value, at: new Date(at).toISOString(), status }; gauges.set(name, gauge);
            enqueue([sample('anygrok_' + name + '_known', status === 'known' ? 1 : 0, gauge.at), ...(status === 'known' && value !== null ? [sample('anygrok_' + name, value, gauge.at)] : [])]);
        },
        log(event, input = {}) {
            if (closing || closed || !eventsAllowed.has(event)) return;
            const safe: Record<string, string> = { event };
            for (const key of ['incident_id', 'notification_id', 'case_id']) if (typeof input[key] === 'string' && uuid.test(input[key])) safe[key] = input[key];
            if (['ok', 'unknown', 'error', 'denied'].includes(String(input.outcome))) safe.outcome = String(input.outcome);
            if (['OBSERVABILITY_POLICY_UNAVAILABLE', 'ALERT_DELIVERY_UNKNOWN'].includes(String(input.code))) safe.code = String(input.code);
            logger.info(safe); const at = now(); if (Number.isFinite(Date.parse(at))) enqueue([sample('anygrok_worker_event', 1, at, safe)]);
        },
        flush,
        async close() {
            if (closing || closed) return; closing = true;
            // One overall close deadline, not max_queue multiplied by per-batch timeout.
            let timer: ReturnType<typeof setTimeout> | undefined;
            try { await Promise.race([(async () => { if (inFlight) await inFlight; while (queue.length && !closed) await flush(); })(), new Promise<void>(resolve => { timer = setTimeout(() => { closed = true; active?.abort(); resolve(); }, config?.timeout_ms ?? 100); })]); }
            finally { if (timer) clearTimeout(timer); closed = true; active?.abort(); dropped += queue.length; queue.length = 0; last = { ...last, state: 'unknown', code: 'OTLP_CLOSED' }; }
        },
        exportStats() { return { queued: queue.length + inFlightCount, dropped, failures, accepted, enabled }; },
        exportObservation() { return { ...last }; },
        metrics() {
            return [...gauges].map(([key, value]) => 'anygrok_' + key + '_known ' + (value.status === 'known' ? 1 : 0) + '\n' + (value.status === 'known' && value.value !== null ? 'anygrok_' + key + ' ' + value.value + '\n' : '') + 'anygrok_' + key + '_observed_timestamp_seconds ' + Math.floor(Date.parse(value.at) / 1000) + '\n').join('');
        },
    };
}
