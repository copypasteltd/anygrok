import { lstat, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { Redis, type RedisOptions } from 'ioredis';
import { z } from 'zod';
import { assertApprovalRecords, usageScanNamespace, type DomainRecord, type PlatformState, type UsageScanRequest } from '@anygrok/domain';
import { normalizedDigest, openReadOnlyBusinessDatabase, parseUsageScanRawPage, validateBusinessDatabaseUrl, type PlatformStore } from '@anygrok/db';
import { createNativeUsageReadSource } from '@anygrok/sub2api-adapter';
import type { HealthSource, SourceHealth, WorkerTelemetryPort } from './telemetry-runtime.js';

const word = z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/), sha = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const namespace = z.object({ environment: word, instance: word, epoch: z.string().regex(/^[1-9][0-9]{0,18}$/), native_commit: z.string().regex(/^[a-f0-9]{40}$/), native_artifact_sha256: z.string().regex(/^[a-f0-9]{64}$/), adapter_version: z.literal('anygrok-sub2api-v0.5'), schema_version: z.literal('native-http-v1'), contract_digest: sha }).strict();
export const dependencyProbesConfigSchema = z.object({
    schema_version: z.literal('anygrok.dependency-probes.v1'), config_id: z.uuid(), environment: word, expires_at: z.iso.datetime(),
    timeout_ms: z.number().int().min(100).max(10000),
    native_read: z.object({ base_url: z.string().max(2048), credential_env: z.literal('OBSERVER_NATIVE_READ_KEY'), namespace }).strict().optional(),
    queue: z.object({ credential_env: z.literal('OBSERVER_QUEUE_REDIS_URL'), redis_identity: z.string().max(2048) }).strict().optional(),
    audit_store: z.object({ credential_env: z.literal('OBSERVER_AUDIT_DATABASE_URL'), business_database_identity: z.string().max(2048), native_database_identity: z.string().max(2048) }).strict().optional(),
    approval_ids: z.array(z.uuid()).min(1).max(20), approved_digest: sha,
}).strict();
export type DependencyProbesConfig = z.infer<typeof dependencyProbesConfigSchema>;
export interface DependencyObservation {
    source: HealthSource; state: SourceHealth | 'unknown'; observed_at: string | null; environment: string;
    code: string; scope: string | null; source_ref: string | null;
}
export interface ProbeRedisClient { connect(): Promise<unknown>; ping(): Promise<string>; disconnect(): void; on(event: 'error', listener: () => void): unknown; }
export interface ProbeSqlClient { $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>; $disconnect(): Promise<void>; }
export interface DependencyProbeOptions {
    now?: () => string; fetcher?: typeof fetch;
    redisFactory?: (url: string, options: RedisOptions) => ProbeRedisClient;
    openAuditDatabase?: (url: string, nativeIdentity: string) => Promise<ProbeSqlClient>;
}
export interface TelemetryExportObservation { exportObservation(): DependencyObservation; }
export function approvedObserverConfigDigest(config: object): string {
    const { approval_ids: _ids, approved_digest: _digest, ...payload } = config as Record<string, unknown>;
    return normalizedDigest(payload);
}
export async function readObserverArtifact(file: string): Promise<unknown> {
    if (!isAbsolute(file) || file.startsWith('\\') || file.includes('://')) throw Error('OBSERVER_ABSOLUTE_CONFIG_REQUIRED');
    const before = await lstat(file);
    if (!before.isFile() || before.isSymbolicLink() || before.size > 65536) throw Error('OBSERVER_CONFIG_UNSAFE');
    const raw = await readFile(file), after = await lstat(file);
    if (raw.byteLength > 65536 || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ino !== after.ino) throw Error('OBSERVER_CONFIG_CHANGED');
    return JSON.parse(raw.toString('utf8'));
}
export function assertObserverApproval(config: { config_id: string; environment: string; expires_at: string; approval_ids: string[]; approved_digest: string }, state: PlatformState, environment: string, at: string, action: string): void {
    if (state.demo || config.environment !== environment || !Number.isFinite(Date.parse(at)) || Date.parse(config.expires_at) <= Date.parse(at) || config.approved_digest !== approvedObserverConfigDigest(config)) throw Error('OBSERVER_CONFIG_NOT_APPROVED');
    assertApprovalRecords(state, { ids: config.approval_ids, action, subjectId: config.config_id, targetDigest: config.approved_digest, now: at });
    if (config.approval_ids.some(id => state.approvals[id]?.simulation !== false)) throw Error('OBSERVER_SIMULATION_APPROVAL_REJECTED');
}
export function approvedHttpsOrigin(raw: string): string {
    const url = new URL(raw), hostname = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.origin !== raw || url.username || url.password || url.search || url.hash || url.pathname !== '/' || ['localhost', '[::1]', '[::]', '169.254.169.254'].includes(hostname) || hostname.startsWith('127.') || hostname.startsWith('0.')) throw Error('OBSERVER_ENDPOINT_REJECTED');
    return url.origin;
}
const safeCredential = (v: string | undefined): v is string => !!v && v.length <= 32768 && !/[\r\n\x00]/.test(v);
function publicConnectionIdentity(raw: string): string {
    const url = new URL(raw); url.username = ''; url.password = ''; url.search = ''; url.hash = '';
    if (url.protocol === 'postgres:') url.protocol = 'postgresql:';
    return url.origin === 'null' ? url.protocol + '//' + url.host + url.pathname : url.origin + url.pathname;
}
function observation(source: HealthSource, environment: string, state: DependencyObservation['state'], at: string | null, code: string, scope: string | null = null, ref: string | null = null): DependencyObservation {
    return { source, state, observed_at: at, environment, code, scope, source_ref: ref };
}
async function deadline<T>(work: Promise<T>, timeout: number, cancel: () => void): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => { cancel(); reject(Error('OBSERVER_PROBE_DEADLINE')); }, timeout); })]); }
    finally { if (timer) clearTimeout(timer); }
}
/** Fixed read-only transports only. No job, payment, command, SQL-write or user-selected URL port. */
export async function createDependencyProbes(env: NodeJS.ProcessEnv, store: Pick<PlatformStore, 'read'>, telemetry: WorkerTelemetryPort, options: DependencyProbeOptions = {}) {
    const environment = env.ANYGROK_ENVIRONMENT ?? '', now = options.now ?? (() => new Date().toISOString()), file = env.OBSERVABILITY_PROBES_CONFIG_FILE;
    const initial = file ? dependencyProbesConfigSchema.parse(await readObserverArtifact(file)) : undefined;
    let closed = false;
    const active = new Set<() => void>();
    const unknown = (source: HealthSource, code = 'PROBE_NOT_CONFIGURED') => observation(source, environment, 'unknown', null, code);
    async function native(config: DependencyProbesConfig): Promise<DependencyObservation> {
        if (closed) return unknown('native_read', 'PROBE_CLOSED');
        const cfg = config.native_read, key = env.OBSERVER_NATIVE_READ_KEY;
        if (!cfg || !safeCredential(key)) return unknown('native_read', cfg ? 'NATIVE_READ_CREDENTIAL_MISSING' : undefined);
        const scope = normalizedDigest(cfg.namespace);
        if (cfg.namespace.environment !== environment || normalizedDigest(usageScanNamespace(cfg.namespace)) !== scope) return unknown('native_read', 'NATIVE_READ_NAMESPACE_REJECTED');
        approvedHttpsOrigin(cfg.base_url);
        const source = createNativeUsageReadSource({ baseUrl: cfg.base_url + '/', readCredential: async () => key, now, timeoutMs: config.timeout_ms, maxResponseBytes: 65536, ...(options.fetcher ? { fetcher: options.fetcher } : {}) });
        const cancel = () => source.close(); active.add(cancel);
        try {
            const today = now().slice(0, 10), request: UsageScanRequest = { method: 'GET', operation: 'native.usage.list', query: { page: '1', page_size: '1', start_date: today, end_date: today, timezone: 'UTC', sort_order: 'asc' } };
            const result = await source.read(request.query);
            if (!result) return observation('native_read', environment, 'unavailable', now(), 'NATIVE_READ_UNCONFIRMED', scope);
            parseUsageScanRawPage(result.rawBody, request);
            // A parsed usage page is transport/read availability, NEVER debit, credit or financial-success evidence.
            return observation('native_read', environment, 'healthy', result.observedAt, 'NATIVE_USAGE_GET_OBSERVED', scope, 'native-response-sha256:' + createHash('sha256').update(result.rawBody).digest('hex'));
        } catch { return observation('native_read', environment, 'unavailable', now(), 'NATIVE_READ_FAILED', scope); }
        finally { cancel(); active.delete(cancel); }
    }
    async function queue(config: DependencyProbesConfig): Promise<DependencyObservation> {
        if (closed) return unknown('queue', 'PROBE_CLOSED');
        const raw = env.OBSERVER_QUEUE_REDIS_URL;
        if (!config.queue || !raw) return unknown('queue', config.queue ? 'QUEUE_CREDENTIAL_MISSING' : undefined);
        let client: ProbeRedisClient | undefined, cancelled = false;
        const cancel = () => { cancelled = true; client?.disconnect(); };
        try {
            const url = new URL(raw);
            if (url.protocol !== 'rediss:' || !url.hostname || url.hash || url.search || publicConnectionIdentity(raw) !== config.queue.redis_identity) return unknown('queue', 'QUEUE_CONFIG_REJECTED');
            const cfg: RedisOptions = { lazyConnect: true, enableReadyCheck: false, enableOfflineQueue: false, disableClientInfo: true, maxRetriesPerRequest: 0, connectTimeout: config.timeout_ms, commandTimeout: config.timeout_ms, retryStrategy: () => null };
            client = options.redisFactory ? options.redisFactory(raw, cfg) : new Redis(raw, cfg);
            client.on('error', () => {}); active.add(cancel);
            const pong = await deadline((async () => { await client!.connect(); if (cancelled || closed) throw Error('QUEUE_PROBE_CANCELLED'); return client!.ping(); })(), config.timeout_ms, cancel);
            return observation('queue', environment, pong === 'PONG' ? 'healthy' : 'unavailable', now(), pong === 'PONG' ? 'REDIS_PING_PONG' : 'REDIS_PING_REJECTED', normalizedDigest({ redis_identity: config.queue.redis_identity }));
        } catch { return observation('queue', environment, 'unavailable', now(), 'REDIS_PING_FAILED', normalizedDigest({ redis_identity: config.queue.redis_identity })); }
        finally { cancel(); active.delete(cancel); }
    }
    async function audit(config: DependencyProbesConfig, snapshot: PlatformState): Promise<DependencyObservation> {
        if (closed) return unknown('audit_store', 'PROBE_CLOSED');
        const cfg = config.audit_store, raw = env.OBSERVER_AUDIT_DATABASE_URL;
        if (!cfg || !raw) return unknown('audit_store', cfg ? 'AUDIT_CREDENTIAL_MISSING' : undefined);
        const expected = snapshot.audit.at(-1), previous = snapshot.audit.at(-2);
        if (!expected || typeof expected.audit_id !== 'string' || !z.uuid().safeParse(expected.audit_id).success) return unknown('audit_store', 'AUDIT_SOURCE_STATE_MISSING');
        const expectedDigest = normalizedDigest(expected).slice(7), scope = normalizedDigest({ business_database_identity: cfg.business_database_identity, audit_id: expected.audit_id });
        let db: ProbeSqlClient | undefined, cancelled = false;
        const cancel = () => { cancelled = true; void db?.$disconnect().catch(() => {}); }; active.add(cancel);
        try {
            // This identity is public configuration, never a credential or a native DB connection.
            const identity = new URL(cfg.native_database_identity);
            if (!['postgres:', 'postgresql:'].includes(identity.protocol) || identity.username || identity.password || identity.search || identity.hash) return unknown('audit_store', 'AUDIT_NATIVE_IDENTITY_REJECTED');
            validateBusinessDatabaseUrl(raw, cfg.native_database_identity);
            const business = new URL(raw), keys = [...business.searchParams.keys()];
            if (new Set(keys).size !== keys.length || keys.some(key => !['schema', 'sslmode', 'connect_timeout', 'connection_limit', 'pool_timeout'].includes(key)) || business.searchParams.has('sslmode') && !['require', 'verify-ca', 'verify-full'].includes(business.searchParams.get('sslmode')!) || ['connect_timeout', 'connection_limit', 'pool_timeout'].some(key => business.searchParams.has(key) && !/^[1-9][0-9]{0,2}$/.test(business.searchParams.get(key)!))) return unknown('audit_store', 'AUDIT_DATABASE_OPTIONS_REJECTED');
            if (publicConnectionIdentity(raw) !== cfg.business_database_identity) return unknown('audit_store', 'AUDIT_BUSINESS_IDENTITY_REJECTED');
            const result = await deadline((async () => {
                const connection = await (options.openAuditDatabase ?? openReadOnlyBusinessDatabase)(raw, cfg.native_database_identity); db = connection;
                if (cancelled) { await db.$disconnect(); throw Error('AUDIT_CANCELLED'); }
                // The shared helper checks business/native separation and the read-only role. Tighten it for audit specifically.
                const roles = await db.$queryRaw<{ safe: boolean }[]>`SELECT has_table_privilege(current_user,'anygrok_business.audit_events','SELECT') AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='anygrok_business' AND c.relkind IN ('r','p','v','m','f') AND (has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') OR has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE'))) AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='anygrok_business' AND p.prosecdef AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS safe`;
                if (cancelled || roles.length !== 1 || roles[0]?.safe !== true) throw Error('AUDIT_READONLY_ROLE_REQUIRED');
                return db.$queryRaw<{ id: string; event_digest: string; previous_digest: string | null; payload_redacted: unknown; required_audit: unknown }[]>`SELECT a.id::text,a.event_digest::text,a.previous_digest::text,CASE WHEN octet_length(a.payload_redacted::text)<=65536 THEN a.payload_redacted ELSE NULL END AS payload_redacted,CASE WHEN octet_length((s.payload->'audit'->-1)::text)<=65536 THEN s.payload->'audit'->-1 ELSE NULL END AS required_audit FROM anygrok_business.runtime_state s LEFT JOIN anygrok_business.audit_events a ON a.id=${expected.audit_id}::uuid WHERE s.id='platform' LIMIT 1`;
            })(), config.timeout_ms, cancel);
            const row = result[0];
            const matches = result.length === 1 && row?.id === expected.audit_id && row.event_digest === expectedDigest && row.previous_digest === (previous ? normalizedDigest(previous).slice(7) : null) && normalizedDigest(row.payload_redacted) === normalizedDigest(expected) && normalizedDigest(row.required_audit) === normalizedDigest(expected);
            return observation('audit_store', environment, matches ? 'healthy' : 'degraded', now(), matches ? 'AUDIT_LAST_EVENT_PERSISTED' : 'AUDIT_PERSISTENCE_GAP', scope, 'sha256:' + expectedDigest);
        } catch { return observation('audit_store', environment, 'unavailable', now(), 'AUDIT_READ_FAILED', scope); }
        finally { active.delete(cancel); if (db) await deadline(db.$disconnect().catch(() => {}), config.timeout_ms, () => {}).catch(() => {}); }
    }
    return {
        async observe(): Promise<DependencyObservation[]> {
            if (closed) return ['business_store', 'native_read', 'queue', 'audit_store', 'telemetry_export'].map(s => unknown(s as HealthSource, 'PROBE_CLOSED'));
            let snapshot: PlatformState;
            try { snapshot = await store.read(); } catch { return [observation('business_store', environment, 'unavailable', now(), 'BUSINESS_STORE_READ_FAILED'), ...(['native_read', 'queue', 'audit_store', 'telemetry_export'] as const).map(s => unknown(s, 'PROBE_SOURCE_SNAPSHOT_UNAVAILABLE'))]; }
            const business = observation('business_store', environment, 'healthy', now(), 'BUSINESS_STORE_SNAPSHOT_READ');
            const exp = 'exportObservation' in telemetry && typeof telemetry.exportObservation === 'function' ? (telemetry as WorkerTelemetryPort & TelemetryExportObservation).exportObservation() : unknown('telemetry_export', 'EXPORT_OBSERVATION_UNAVAILABLE');
            if (!initial || !file) return [business, unknown('native_read'), unknown('queue'), unknown('audit_store'), exp];
            let config: DependencyProbesConfig;
            try {
                config = dependencyProbesConfigSchema.parse(await readObserverArtifact(file));
                if (config.approved_digest !== initial.approved_digest) throw Error('OBSERVER_CONFIG_CHANGED');
                assertObserverApproval(config, snapshot, environment, now(), 'activateDependencyProbes');
            } catch { return [business, ...(['native_read', 'queue', 'audit_store'] as const).map(s => unknown(s, 'PROBE_APPROVAL_UNAVAILABLE')), exp]; }
            if (closed) return [business, ...(['native_read', 'queue', 'audit_store', 'telemetry_export'] as const).map(s => unknown(s, 'PROBE_CLOSED'))];
            const results = await Promise.all([native(config).catch(() => unknown('native_read', 'NATIVE_READ_CONFIG_REJECTED')), queue(config), audit(config, snapshot)]);
            return [business, ...results, exp];
        },
        close() { closed = true; for (const cancel of active) cancel(); active.clear(); },
    };
}
/** Merge only this process's actual observations; a missing port clears a prior healthy heartbeat without rejuvenating it. */
export function applyDependencyObservations(state: PlatformState, rows: readonly DependencyObservation[], environment: string): void {
    const gate = state.gates.observability_sources, sources = gate?.kind === 'observability_sources' && gate.sources && typeof gate.sources === 'object' && !Array.isArray(gate.sources) ? gate.sources as Record<string, unknown> : {};
    for (const row of rows) {
        if (row.environment !== environment) continue;
        const previous = sources[row.source] as DependencyObservation | undefined;
        if (row.observed_at && previous?.observed_at && row.observed_at < previous.observed_at) continue;
        if (row.state === 'unknown' && !previous && row.observed_at === null) continue;
        sources[row.source] = { ...row, observed_at: row.observed_at ?? previous?.observed_at ?? null };
    }
    state.gates.observability_sources = { kind: 'observability_sources', sources: sources as DomainRecord };
}
