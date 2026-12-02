import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes, randomUUID } from 'node:crypto';
import pino, { type DestinationStream } from 'pino';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { redactSecretContent } from '@anygrok/domain';

export interface TraceContext { traceId: string; spanId: string; sampled: boolean; requestId: string; }
export interface TelemetryRoute { method: string; pattern: string; operationId?: string; }
export interface TelemetryReferences { operation_id?: string; audit_ref?: string; event_id?: string; case_id?: string; }
export type TelemetryOutcome = 'ok' | 'error' | 'denied' | 'unknown';
export type SpanKind = 'http' | 'db' | 'queue' | 'worker';
export interface TelemetryExportConfig { endpoint: string; allowedEndpoints: readonly string[]; environment: string; authRef?: string;
    batchSize?: number; queueSize?: number; maxBatchBytes?: number; timeoutMs?: number; maxRetries?: number; flushTimeoutMs?: number; }
export interface TelemetryConfig { serviceName: 'api' | 'worker'; environment: string; instanceId: string; buildVersion: string;
    routes: readonly TelemetryRoute[]; exporter?: TelemetryExportConfig; }
export interface ExportRequest { endpoint: string; method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal; redirect: 'error'; }
export interface TelemetryDependencies { now?: () => number; monotonicNow?: () => number; destination?: DestinationStream;
    transport?: (request: ExportRequest) => Promise<{ status: number; body?: unknown }>;
    resolveAuth?: (ref: string) => Promise<string | undefined>; }
export interface SpanInput { kind: SpanKind; routePattern?: string; method?: string; task?: string; parent?: TraceContext; refs?: TelemetryReferences; }
export interface TelemetrySpan { context: TraceContext; end(outcome?: TelemetryOutcome, code?: string): void; }
type Attributes = { key: string; value: { stringValue?: string; intValue?: string; boolValue?: boolean } }[];
interface OtlpSpan { traceId: string; spanId: string; parentSpanId?: string; name: string; kind: number;
    startTimeUnixNano: string; endTimeUnixNano: string; attributes: Attributes; status: { code: number }; flags: number; }
interface Histogram { count: number; sum: number; buckets: number[]; }
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const SLUG = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/;
function blockedExporterHost(hostname: string): boolean { const host = hostname.toLowerCase(); return ['localhost', '[::1]', '[::]', '169.254.169.254'].includes(host) || host.startsWith('127.') || host.startsWith('0.'); }
const CODE = new Set(['HTTP_ERROR', 'HTTP_DENIED', 'HTTP_UNKNOWN', 'SPAN_FAILED', 'WORKER_TICK_FAILED', 'DB_UNAVAILABLE', 'QUEUE_UNAVAILABLE', 'SOURCE_UNAVAILABLE', 'AUDIT_UNAVAILABLE', 'AUTH_DENIED', 'CSRF_REJECTED', 'STEP_UP_REJECTED', 'RESPONSE_CONTRACT_VIOLATION', 'OTLP_TIMEOUT', 'OTLP_REJECTED', 'OTLP_DISABLED', 'OTLP_AUTH_UNAVAILABLE', 'OBSERVABILITY_POLICY_UNAVAILABLE', 'INTERNAL_ERROR']);
const TASKS = new Set(['db.read', 'db.transaction', 'queue.publish', 'queue.consume', 'worker.tick', 'usage.scan', 'export.generate', 'settlement.prepare', 'payout.query', 'credit.query', 'notification.deliver']);
const BUSINESS = new Set(['unknown_backlog', 'oldest_unknown_seconds', 'usage_scan_lag_seconds', 'outbox_pending', 'payout_unresolved', 'statement_unresolved', 'signature_failures', 'credential_failures', 'source_health_unknown', 'audit_gap', 'telemetry_export_failures']);
const EVENTS = new Set(['http.complete', 'span.complete', 'telemetry.export', 'worker.sample', 'alert.opened', 'alert.acknowledged', 'alert.resolved', 'notification.delivery', 'service.start', 'service.stop']);
const BOUNDS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
function check(condition: unknown, code: string): asserts condition { if (!condition) throw new Error(code); }
function bounded(value: number | undefined, fallback: number, min: number, max: number): number { const actual = value ?? fallback; check(Number.isSafeInteger(actual) && actual >= min && actual <= max, 'INVALID_TELEMETRY_LIMIT'); return actual; }
function attrs(values: Record<string, string | boolean | number>): Attributes { return Object.entries(values).map(([key, value]) => ({ key, value: typeof value === 'string' ? { stringValue: redactSecretContent(value) } : typeof value === 'boolean' ? { boolValue: value } : { intValue: String(value) } })); }
function safeRefs(value: TelemetryReferences | undefined): TelemetryReferences {
    const output: TelemetryReferences = {};
    for (const name of ['operation_id', 'audit_ref', 'event_id', 'case_id'] as const) if (typeof value?.[name] === 'string' && UUID.test(value[name])) output[name] = value[name];
    return output;
}
function codeOf(value: unknown): string { return typeof value === 'string' && CODE.has(value) ? value : 'INTERNAL_ERROR'; }
/** Only W3C version 00 is supported. Invalid/unsupported context starts a new trace, never an identity. */
export function parseTraceparent(value: unknown): { traceId: string; spanId: string; sampled: boolean } | null {
    if (typeof value !== 'string' || value.length !== 55) return null;
    const match = /^00-([a-f0-9]{32})-([a-f0-9]{16})-([a-f0-9]{2})$/.exec(value);
    if (!match || /^0+$/.test(match[1]!) || /^0+$/.test(match[2]!)) return null;
    return { traceId: match[1]!, spanId: match[2]!, sampled: (parseInt(match[3]!, 16) & 1) === 1 };
}
export function formatTraceparent(context: TraceContext): string { return '00-' + context.traceId + '-' + context.spanId + '-' + (context.sampled ? '01' : '00'); }
function exportEndpoint(config: TelemetryConfig): string | null {
    if (!config.exporter) return null;
    const policy = config.exporter;
    check(policy.environment === config.environment && policy.allowedEndpoints.includes(policy.endpoint), 'OTLP_ENDPOINT_NOT_APPROVED');
    const url = new URL(policy.endpoint);
    check(!blockedExporterHost(url.hostname) && url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/v1/traces' && url.port !== '0' && url.href === policy.endpoint, 'OTLP_ENDPOINT_NOT_APPROVED');
    check(policy.allowedEndpoints.length >= 1 && policy.allowedEndpoints.length <= 10, 'OTLP_ENDPOINT_NOT_APPROVED');
    if (policy.authRef !== undefined) check(/^secret-ref:[a-zA-Z0-9][a-zA-Z0-9_./-]{0,127}$/.test(policy.authRef), 'OTLP_AUTH_REFERENCE_REQUIRED');
    return url.href;
}
export class Telemetry {
    private readonly now: () => number;
    private readonly mono: () => number;
    private readonly logger: ReturnType<typeof pino>;
    private readonly context = new AsyncLocalStorage<TraceContext>();
    private readonly routes = new Map<string, TelemetryRoute>();
    private readonly requests = new WeakMap<object, { span: TelemetrySpan; refs: TelemetryReferences }>();
    private readonly histograms = new Map<string, Histogram>();
    private readonly counts = new Map<string, number>();
    private readonly business = new Map<string, { value: number | null; observedAt: string; status: 'known' | 'unknown' }>();
    private readonly queue: OtlpSpan[] = [];
    private readonly endpoint: string | null;
    private readonly maxQueue: number;
    private readonly batchSize: number;
    private readonly maxBatchBytes: number;
    private readonly timeoutMs: number;
    private readonly retries: number;
    private readonly flushTimeoutMs: number;
    private flushing: Promise<void> | null = null;
    private closed = false;
    private loggerDrops = 0;
    private exportDrops = 0;
    private exportFailures = 0;
    private exportAccepted = 0;
    constructor(private readonly config: TelemetryConfig, private readonly deps: TelemetryDependencies = {}) {
        check(['api', 'worker'].includes(config.serviceName) && SLUG.test(config.environment) && SLUG.test(config.instanceId) && SLUG.test(config.buildVersion), 'INVALID_TELEMETRY_RESOURCE');
        this.now = deps.now ?? Date.now; this.mono = deps.monotonicNow ?? (() => performance.now());
        this.endpoint = exportEndpoint(config);
        this.maxQueue = bounded(config.exporter?.queueSize, 1000, 1, 10000); this.batchSize = bounded(config.exporter?.batchSize, 100, 1, 500);
        check(this.batchSize <= this.maxQueue, 'INVALID_TELEMETRY_LIMIT');
        this.maxBatchBytes = bounded(config.exporter?.maxBatchBytes, 256 * 1024, 1024, 1024 * 1024);
        this.timeoutMs = bounded(config.exporter?.timeoutMs, 2000, 10, 10000); this.retries = bounded(config.exporter?.maxRetries, 1, 0, 2);
        this.flushTimeoutMs = bounded(config.exporter?.flushTimeoutMs, 5000, 10, 30000);
        check(config.routes.length <= 500, 'TOO_MANY_TELEMETRY_ROUTES');
        for (const route of config.routes) {
            check(/^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)$/.test(route.method) && /^[/][A-Za-z0-9_/:{}.-]*$/.test(route.pattern) && !route.pattern.includes('//') && !route.pattern.includes('..') && route.pattern.length <= 200, 'INVALID_TELEMETRY_ROUTE');
            if (route.operationId !== undefined) check(/^[a-zA-Z][a-zA-Z0-9]{0,99}$/.test(route.operationId), 'INVALID_TELEMETRY_ROUTE');
            this.routes.set(route.method + ' ' + route.pattern, { ...route, pattern: redactSecretContent(route.pattern), ...(route.operationId ? { operationId: redactSecretContent(route.operationId) } : {}) });
        }
        const options = { level: 'info', base: { service: config.serviceName, environment: redactSecretContent(config.environment), instance: redactSecretContent(config.instanceId), build: redactSecretContent(config.buildVersion) }, timestamp: () => ',"time":' + Math.trunc(this.now()),
            redact: { paths: ['password', 'token', 'secret', 'authorization', 'cookie', 'body', 'query', 'prompt', 'output', '*.password', '*.token'], remove: true } };
        this.logger = deps.destination ? pino(options, deps.destination) : pino(options);
    }
    private registered(method: string | undefined, pattern: string | undefined): TelemetryRoute | null { return method && pattern ? this.routes.get(method + ' ' + pattern) ?? null : null; }
    private histogram(key: string, seconds: number): void {
        const h = this.histograms.get(key) ?? { count: 0, sum: 0, buckets: BOUNDS.map(() => 0) };
        h.count++; h.sum += seconds; BOUNDS.forEach((bound, i) => { if (seconds <= bound) h.buckets[i] = h.buckets[i]! + 1; }); this.histograms.set(key, h);
    }
    log(event: string, input: Record<string, unknown> = {}): void {
        if (!EVENTS.has(event)) { this.loggerDrops++; return; }
        const record: Record<string, string | number | boolean> = { event };
        const current = this.context.getStore();
        if (current) { record.trace_id = current.traceId; record.span_id = current.spanId; record.request_id = current.requestId; }
        for (const name of ['request_id', 'operation_id', 'audit_ref', 'event_id', 'case_id', 'incident_id'] as const) if (typeof input[name] === 'string' && UUID.test(input[name])) record[name] = input[name];
        for (const [name, length] of [['trace_id', 32], ['span_id', 16]] as const) if (typeof input[name] === 'string' && new RegExp('^[a-f0-9]{' + length + '}$').test(input[name]) && !/^0+$/.test(input[name])) record[name] = input[name];
        if (typeof input.code === 'string') record.code = codeOf(input.code);
        if (['ok', 'error', 'denied', 'unknown'].includes(String(input.outcome))) record.outcome = String(input.outcome);
        if (typeof input.duration_ms === 'number' && Number.isFinite(input.duration_ms) && input.duration_ms >= 0) record.duration_ms = input.duration_ms;
        const route = this.registered(typeof input.method === 'string' ? input.method : undefined, typeof input.route_pattern === 'string' ? input.route_pattern : undefined);
        if (route) { record.route_pattern = route.pattern; record.method = route.method; if (route.operationId) record.operation = route.operationId; }
        if (typeof input.task === 'string' && TASKS.has(input.task)) record.task = input.task;
        for (const [name, value] of Object.entries(record)) if (typeof value === 'string') record[name] = redactSecretContent(value);
        try { this.logger.info(record, event); } catch { this.loggerDrops++; }
    }
    currentContext(): TraceContext | undefined { return this.context.getStore(); }
    startSpan(input: SpanInput): TelemetrySpan {
        check(['http', 'db', 'queue', 'worker'].includes(input.kind), 'INVALID_TELEMETRY_SPAN');
        const candidate = input.parent ?? this.context.getStore();
        const parent = candidate && /^[a-f0-9]{32}$/.test(candidate.traceId) && !/^0+$/.test(candidate.traceId) && /^[a-f0-9]{16}$/.test(candidate.spanId) && !/^0+$/.test(candidate.spanId) && UUID.test(candidate.requestId) ? candidate : undefined;
        const started = this.now(), mono = this.mono();
        const context: TraceContext = { traceId: parent?.traceId ?? randomBytes(16).toString('hex'), spanId: randomBytes(8).toString('hex'), sampled: parent?.sampled ?? true, requestId: parent?.requestId ?? randomUUID() };
        if (input.task !== undefined) check(TASKS.has(input.task), 'INVALID_TELEMETRY_TASK');
        const route = this.registered(input.method, input.routePattern), task = input.task ?? (input.kind === 'db' ? 'db.read' : input.kind === 'queue' ? 'queue.consume' : 'worker.tick');
        let done = false;
        return { context, end: (outcome = 'ok', code) => {
            if (done) return; done = true;
            if (!['ok', 'error', 'denied', 'unknown'].includes(outcome)) outcome = 'unknown';
            const durationMs = Math.max(0, this.mono() - mono), refs = safeRefs(input.refs);
            const label = input.kind === 'http' ? (route ? route.method + ' ' + route.pattern : 'unmatched') : input.kind + ' ' + task;
            this.histogram(label, durationMs / 1000); this.counts.set(label + '|' + outcome, (this.counts.get(label + '|' + outcome) ?? 0) + 1);
            this.log(input.kind === 'http' ? 'http.complete' : 'span.complete', { ...refs, request_id: context.requestId, trace_id: context.traceId, span_id: context.spanId, duration_ms: durationMs, outcome,
                ...(code ? { code } : {}), ...(route ? { method: route.method, route_pattern: route.pattern } : {}), ...(input.kind !== 'http' ? { task } : {}) });
            const values: Record<string, string | number | boolean> = { 'anygrok.outcome': outcome, 'anygrok.request_id': context.requestId, ...refs };
            if (route) { values['http.route'] = route.pattern; values['http.request.method'] = route.method; if (route.operationId) values['anygrok.operation'] = route.operationId; }
            if (input.kind !== 'http') values['anygrok.task'] = task;
            if (code) values['error.type'] = codeOf(code);
            const span: OtlpSpan = { traceId: context.traceId, spanId: context.spanId, ...(parent ? { parentSpanId: parent.spanId } : {}),
                name: input.kind === 'http' ? label : task, kind: input.kind === 'http' ? 2 : input.kind === 'queue' ? 5 : 1,
                startTimeUnixNano: (BigInt(Math.trunc(started)) * 1000000n).toString(), endTimeUnixNano: (BigInt(Math.trunc(started)) * 1000000n + BigInt(Math.trunc(durationMs * 1000000))).toString(),
                attributes: attrs(values), status: { code: outcome === 'error' || outcome === 'unknown' ? 2 : 1 }, flags: context.sampled ? 1 : 0 };
            if (!context.sampled || !this.endpoint || !this.deps.transport || this.closed) { this.exportDrops++; return; }
            if (this.queue.length >= this.maxQueue || Buffer.byteLength(JSON.stringify(span)) > this.maxBatchBytes - 1024) { this.exportDrops++; return; }
            this.queue.push(span);
        } };
    }
    async withSpan<T>(input: SpanInput, work: (context: TraceContext) => Promise<T>): Promise<T> {
        const span = this.startSpan(input);
        return this.context.run(span.context, async () => { try { const result = await work(span.context); span.end('ok'); return result; } catch (error) { span.end('error', 'SPAN_FAILED'); throw error; } });
    }
    /** Preserves the original thrown value; telemetry never retries business work. */
    async observe<T>(input: SpanInput, work: (context: TraceContext) => Promise<T>): Promise<T> {
        const span = this.startSpan(input);
        return this.context.run(span.context, async () => { try { const result = await work(span.context); span.end('ok'); return result; } catch (error) { span.end('error', 'SPAN_FAILED'); throw error; } });
    }
    beginHttp(request: object, traceparent: unknown, method: string, routePattern: string | undefined): TraceContext {
        const parent = parseTraceparent(traceparent), requestId = randomUUID();
        const input: SpanInput = { kind: 'http', method, ...(routePattern ? { routePattern } : {}), ...(parent ? { parent: { ...parent, requestId } } : {}) };
        const refs: TelemetryReferences = {}; input.refs = refs;
        const span = this.startSpan(input); this.requests.set(request, { span, refs }); return span.context;
    }
    attach(request: object, refs: TelemetryReferences): void { const entry = this.requests.get(request); if (!entry) return; Object.assign(entry.refs, safeRefs(refs)); }
    async observeRequest<T>(request: object, work: () => Promise<T>): Promise<T> {
        const entry = this.requests.get(request);
        return entry ? this.context.run(entry.span.context, work) : work();
    }
    requestReferences(request: object): { trace_id: string; span_id: string; request_id: string } | null {
        const entry = this.requests.get(request); return entry ? { trace_id: entry.span.context.traceId, span_id: entry.span.context.spanId, request_id: entry.span.context.requestId } : null;
    }
    endHttp(request: object, status: number): void {
        const entry = this.requests.get(request); if (!entry) return;
        this.requests.delete(request);
        // The span reads only safe attached references; no bodies or framework serializers enter Pino.
        entry.span.end(status >= 500 ? 'error' : status >= 400 ? 'denied' : 'ok', status >= 500 ? 'HTTP_ERROR' : status >= 400 ? 'HTTP_DENIED' : undefined);
    }
    businessGauge(name: string, value: number | null, observedAt: string, status: 'known' | 'unknown' = value === null ? 'unknown' : 'known'): void {
        check(BUSINESS.has(name) && (value === null || Number.isFinite(value) && value >= 0) && Number.isFinite(Date.parse(observedAt)), 'INVALID_TELEMETRY_METRIC');
        this.business.set(name, { value, observedAt, status: value === null ? 'unknown' : status });
    }
    metrics(): string {
        const lines: string[] = ['# TYPE anygrok_control_duration_seconds histogram'];
        for (const [route, h] of [...this.histograms].sort(([a], [b]) => a.localeCompare(b))) {
            const label = 'service="' + this.config.serviceName + '",route="' + route + '"';
            BOUNDS.forEach((bound, i) => lines.push('anygrok_control_duration_seconds_bucket{' + label + ',le="' + bound + '"} ' + h.buckets[i]));
            lines.push('anygrok_control_duration_seconds_bucket{' + label + ',le="+Inf"} ' + h.count, 'anygrok_control_duration_seconds_sum{' + label + '} ' + h.sum, 'anygrok_control_duration_seconds_count{' + label + '} ' + h.count);
        }
        lines.push('# TYPE anygrok_control_requests_total counter');
        for (const [label, count] of [...this.counts].sort(([a], [b]) => a.localeCompare(b))) { const [route, outcome] = label.split('|'); lines.push('anygrok_control_requests_total{service="' + this.config.serviceName + '",route="' + route + '",outcome="' + outcome + '"} ' + count); }
        for (const [name, value] of [...this.business].sort(([a], [b]) => a.localeCompare(b))) {
            lines.push('anygrok_' + name + '_known ' + (value.status === 'known' ? 1 : 0));
            if (value.status === 'known' && value.value !== null) lines.push('anygrok_' + name + ' ' + value.value);
            lines.push('anygrok_' + name + '_observed_timestamp_seconds ' + Date.parse(value.observedAt) / 1000);
        }
        lines.push('anygrok_telemetry_dropped_total ' + this.exportDrops, 'anygrok_telemetry_logger_dropped_total ' + this.loggerDrops, 'anygrok_telemetry_export_failures_total ' + this.exportFailures, 'anygrok_telemetry_exported_total ' + this.exportAccepted, 'anygrok_telemetry_queue_size ' + this.queue.length);
        return lines.join('\n') + '\n';
    }
    exportStats(): { queued: number; dropped: number; failures: number; accepted: number; enabled: boolean } { return { queued: this.queue.length, dropped: this.exportDrops, failures: this.exportFailures, accepted: this.exportAccepted, enabled: !!this.endpoint && !!this.deps.transport && !this.closed }; }
    private payload(spans: OtlpSpan[]): string {
        return JSON.stringify({ resourceSpans: [{ resource: { attributes: attrs({ 'service.name': this.config.serviceName, 'service.version': this.config.buildVersion, 'deployment.environment.name': this.config.environment, 'service.instance.id': this.config.instanceId }) }, scopeSpans: [{ scope: { name: 'anygrok.telemetry.http-json', version: '0.5.0' }, spans }] }] });
    }
    async flush(): Promise<void> {
        if (this.flushing) return this.flushing;
        this.flushing = this.drain(); try { await this.flushing; } finally { this.flushing = null; }
    }
    private async drain(): Promise<void> {
        if (!this.endpoint || !this.deps.transport) return;
        const deadline = Date.now() + this.flushTimeoutMs; let remaining = this.queue.length;
        while (this.queue.length && remaining > 0) {
            if (Date.now() >= deadline) { this.exportDrops += this.queue.length; this.queue.length = 0; break; }
            const batch: OtlpSpan[] = [];
            while (batch.length < this.batchSize && this.queue.length) { const candidate = this.queue[0]!; if (batch.length && Buffer.byteLength(this.payload([...batch, candidate])) > this.maxBatchBytes) break; batch.push(this.queue.shift()!); }
            remaining -= batch.length;
            let accepted = false;
            for (let attempt = 0; attempt <= this.retries && !accepted && Date.now() < deadline; attempt++) {
                const abort = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
                try {
                    const task = (async () => {
                        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
                        if (this.config.exporter?.authRef) { const token = await this.deps.resolveAuth?.(this.config.exporter.authRef); if (!token || /[\r\n]/.test(token)) throw new Error('OTLP_AUTH_UNAVAILABLE'); headers.Authorization = 'Bearer ' + token; }
                        if (abort.signal.aborted) throw new Error('OTLP_TIMEOUT');
                        return this.deps.transport!({ endpoint: this.endpoint!, method: 'POST', body: this.payload(batch), headers, signal: abort.signal, redirect: 'error' });
                    })();
                    const timed = new Promise<never>((_, reject) => { timer = setTimeout(() => { abort.abort(); reject(new Error('OTLP_TIMEOUT')); }, Math.max(1, Math.min(this.timeoutMs, deadline - Date.now()))); });
                    const response = await Promise.race([task, timed]);
                    if (response.status >= 200 && response.status < 300) {
                        const partial = response.body && typeof response.body === 'object' ? (response.body as Record<string, unknown>).partialSuccess : undefined;
                        const rejected = partial && typeof partial === 'object' ? Number((partial as Record<string, unknown>).rejectedSpans ?? '0') : 0;
                        if (Number.isSafeInteger(rejected) && rejected >= 0 && rejected <= batch.length) { this.exportAccepted += batch.length - rejected; this.exportDrops += rejected; accepted = true; }
                    }
                    if (!accepted) { this.exportFailures++; if (response.status < 500 && ![408, 429].includes(response.status)) break; }
                } catch { this.exportFailures++; }
                finally { if (timer) clearTimeout(timer); abort.abort(); }
            }
            if (!accepted) this.exportDrops += batch.length;
        }
    }
    async close(): Promise<void> { if (this.closed) return; this.closed = true; await this.flush(); }
}
export function createTelemetry(config: TelemetryConfig, deps: TelemetryDependencies = {}): Telemetry { return new Telemetry(config, deps); }
export function registerTelemetryHooks(server: FastifyInstance, telemetry: Telemetry): void {
    server.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => { const context = telemetry.beginHttp(request, request.headers.traceparent, request.method, request.routeOptions?.url); reply.header('x-request-id', context.requestId); reply.header('traceparent', formatTraceparent(context)); });
    server.addHook('onResponse', async (request: FastifyRequest, reply: FastifyReply) => { telemetry.endHttp(request, reply.statusCode); });
    server.addHook('onClose', async () => { await telemetry.close(); });
}
