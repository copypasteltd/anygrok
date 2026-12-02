import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInitialState, createDemoUser, usageScanNamespace, requestApproval, decideApproval, type PlatformState } from '@anygrok/domain';
import { normalizedDigest, type PlatformStore } from '@anygrok/db';
import { createDependencyProbes, applyDependencyObservations, approvedObserverConfigDigest, dependencyProbesConfigSchema, type DependencyProbesConfig, type DependencyProbeOptions, type ProbeSqlClient } from './dependency-probes.js';
import { createTelemetryRuntime } from './telemetry-runtime.js';
import { createWorkerTelemetryExporter, workerOtlpConfigDigest, type WorkerOtlpConfig } from './worker-telemetry-exporter.js';
import { createServiceRuntime } from './service-runtime.js';

const at = '2026-12-03T00:00:00.000Z', later = '2027-01-01T00:00:00.000Z';
const dirs: string[] = [];
afterEach(async () => { vi.useRealTimers(); for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });
class Store implements PlatformStore {
    state = createInitialState({ demo: false, now: at }); inTransaction = false;
    async read() { expect(this.inTransaction).toBe(false); return structuredClone(this.state); }
    async transaction<T>(fn: (state: PlatformState) => T | Promise<T>): Promise<T> { this.inTransaction = true; try { return await fn(this.state); } finally { this.inTransaction = false; } }
    async close() {}
}
function approval(store: Store, config: { config_id: string; approved_digest: string }, action = 'activateDependencyProbes') {
    store.state.demo = true;
    const a = createDemoUser(store.state, { name: 'Synthetic requester', subject: randomUUID(), role: 'operator' }, at), b = createDemoUser(store.state, { name: 'Synthetic reviewer', subject: randomUUID(), role: 'operator' }, at); b.roles = ['security_admin'];
    store.state.demo = false; const deps = { now: () => at, id: randomUUID };
    const row = requestApproval(store.state, { userId: a.id, roles: a.roles, audience: 'ops' }, { action, subject_id: config.config_id, target_digest: config.approved_digest, expires_at: later, evidence_refs: [] }, deps);
    decideApproval(store.state, { userId: b.id, roles: b.roles, audience: 'ops' }, String(row.approval_id), { decision: 'approve', expected_digest: config.approved_digest, reason_code: 'LOCAL_SYNTHETIC_TEST' }, deps);
    return String(row.approval_id);
}
async function artifact(value: unknown) { const dir = await mkdtemp(join(tmpdir(), 'anygrok-dependency-probes-')); dirs.push(dir); const file = join(dir, 'config.json'); await writeFile(file, JSON.stringify(value)); return file; }
async function fixture(patch: Partial<DependencyProbesConfig> = {}) {
    const store = new Store(), ns = { ...usageScanNamespace({ environment: 'fixture', instance: 'synthetic_native', epoch: '1', native_commit: 'a'.repeat(40), native_artifact_sha256: 'b'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1' }), adapter_version: 'anygrok-sub2api-v0.5' as const, schema_version: 'native-http-v1' as const };
    const cfg: DependencyProbesConfig = { schema_version: 'anygrok.dependency-probes.v1', config_id: randomUUID(), environment: 'fixture', expires_at: later, timeout_ms: 100, native_read: { base_url: 'https://native.fixture.invalid', credential_env: 'OBSERVER_NATIVE_READ_KEY', namespace: ns }, queue: { credential_env: 'OBSERVER_QUEUE_REDIS_URL', redis_identity: 'rediss://queue.fixture.invalid:6380/0' }, audit_store: { credential_env: 'OBSERVER_AUDIT_DATABASE_URL', business_database_identity: 'postgresql://business.fixture.invalid/business', native_database_identity: 'postgresql://native.fixture.invalid/native' }, approval_ids: [], approved_digest: 'sha256:' + '0'.repeat(64), ...patch };
    cfg.approved_digest = approvedObserverConfigDigest(cfg); cfg.approval_ids = [approval(store, cfg)];
    store.state.audit.push({ audit_id: randomUUID(), action: 'synthetic.probe', target_type: 'test', occurred_at: at });
    const file = await artifact(cfg), env: NodeJS.ProcessEnv = { ANYGROK_ENVIRONMENT: 'fixture', OBSERVABILITY_PROBES_CONFIG_FILE: file, OBSERVER_NATIVE_READ_KEY: 'synthetic-read-only-token', OBSERVER_QUEUE_REDIS_URL: 'rediss://observer:synthetic@queue.fixture.invalid:6380/0', OBSERVER_AUDIT_DATABASE_URL: 'postgresql://observer:synthetic@business.fixture.invalid/business' };
    const telemetry = createWorkerTelemetryExporter({ environment: 'fixture', now: () => at, logger: { info() {} } });
    const connect = vi.fn(async () => { expect(store.inTransaction).toBe(false); }), ping = vi.fn(async () => { expect(store.inTransaction).toBe(false); return 'PONG'; }), disconnect = vi.fn(), redisFactory = vi.fn(() => { expect(store.inTransaction).toBe(false); return { connect, ping, disconnect, on() {} }; });
    let roleSafe = true, auditMissing = false, auditMismatch = false;
    const query = vi.fn(async (sql: TemplateStringsArray, ...params: unknown[]) => {
        expect(store.inTransaction).toBe(false); expect(sql.join('?').trim()).toMatch(/^SELECT/); expect(sql.join('?')).not.toMatch(/UPDATE\s+anygrok|INSERT\s+INTO|DELETE\s+FROM/);
        if (sql.join('').includes('has_table_privilege')) return [{ safe: roleSafe }];
        expect(params).toEqual([store.state.audit.at(-1)!.audit_id]); const row = store.state.audit.at(-1)!;
        return auditMissing ? [] : [{ id: row.audit_id, event_digest: auditMismatch ? 'f'.repeat(64) : normalizedDigest(row).slice(7), previous_digest: store.state.audit.length > 1 ? normalizedDigest(store.state.audit.at(-2)).slice(7) : null, payload_redacted: row, required_audit: row }];
    });
    const sqlClose = vi.fn(async () => {}), openAuditDatabase = vi.fn(async () => ({ $queryRaw: query as ProbeSqlClient['$queryRaw'], $disconnect: sqlClose }));
    const fetcher = vi.fn<typeof fetch>(async (url, init) => { expect(store.inTransaction).toBe(false); const target = new URL(String(url)); expect(target.origin).toBe('https://native.fixture.invalid'); expect(target.pathname).toBe('/api/v1/admin/usage'); expect([...target.searchParams.keys()].sort()).toEqual(['end_date', 'page', 'page_size', 'sort_order', 'start_date', 'timezone']); expect(target.searchParams.get('page_size')).toBe('1'); expect(init?.method).toBe('GET'); expect(new Headers(init?.headers).get('x-api-key')).toBe(env.OBSERVER_NATIVE_READ_KEY); expect(init?.redirect).toBe('error'); return new Response(JSON.stringify({ code: 0, data: { items: [], page: 1, page_size: 1, total: 0, pages: 1 } }), { status: 200 }); });
    const options: DependencyProbeOptions = { now: () => at, fetcher, redisFactory, openAuditDatabase };
    return { store, cfg, env, telemetry, options, file, fetcher, redisFactory, connect, ping, disconnect, query, sqlClose, openAuditDatabase, role: (safe: boolean) => { roleSafe = safe; }, missing: () => { auditMissing = true; }, mismatch: () => { auditMismatch = true; } };
}
const bySource = (rows: Awaited<ReturnType<Awaited<ReturnType<typeof createDependencyProbes>>['observe']>>) => Object.fromEntries(rows.map(row => [row.source, row]));

describe('actual read-only dependency probes (injected transports; no external services)', () => {
    it('missing configuration is unknown and does not call fetch/Redis/SQL', async () => {
        const f = await fixture(), probes = await createDependencyProbes({ ANYGROK_ENVIRONMENT: 'fixture' }, f.store, f.telemetry, f.options), rows = bySource(await probes.observe());
        for (const source of ['native_read', 'queue', 'audit_store', 'telemetry_export']) expect(rows[source]).toMatchObject({ state: 'unknown', observed_at: null });
        expect(rows.business_store?.code).toBe('BUSINESS_STORE_SNAPSHOT_READ'); expect(f.fetcher).not.toHaveBeenCalled(); expect(f.redisFactory).not.toHaveBeenCalled(); expect(f.query).not.toHaveBeenCalled(); probes.close();
    });
    it('awaits fixed native GET, independent Redis PING and readonly persisted audit match', async () => {
        const f = await fixture(), probes = await createDependencyProbes(f.env, f.store, f.telemetry, f.options); expect(f.fetcher).not.toHaveBeenCalled();
        const rows = bySource(await probes.observe());
        expect(rows.native_read).toMatchObject({ state: 'healthy', code: 'NATIVE_USAGE_GET_OBSERVED', scope: normalizedDigest(f.cfg.native_read!.namespace) });
        expect(rows.queue).toMatchObject({ state: 'healthy', code: 'REDIS_PING_PONG' }); expect(rows.audit_store).toMatchObject({ state: 'healthy', code: 'AUDIT_LAST_EVENT_PERSISTED' }); expect(rows.telemetry_export?.state).toBe('unknown');
        expect(f.redisFactory).toHaveBeenCalledWith(f.env.OBSERVER_QUEUE_REDIS_URL, expect.objectContaining({ lazyConnect: true, enableReadyCheck: false, enableOfflineQueue: false, maxRetriesPerRequest: 0, commandTimeout: 100 }));
        expect(f.connect).toHaveBeenCalledTimes(1); expect(f.ping).toHaveBeenCalledTimes(1); expect(f.disconnect).toHaveBeenCalled(); expect(f.sqlClose).toHaveBeenCalled(); expect(f.openAuditDatabase).toHaveBeenCalledWith(f.env.OBSERVER_AUDIT_DATABASE_URL, 'postgresql://native.fixture.invalid/native');
        expect(f.store.state.journals).toEqual({}); expect(f.store.state.operations).toEqual({}); probes.close();
    });
    it('HTTP 200 invalid page is unavailable, never a financial-success fallback', async () => {
        const f = await fixture(); f.fetcher.mockImplementation(async () => new Response('{"code":0,"data":{"paid":true}}'));
        const probes = await createDependencyProbes(f.env, f.store, f.telemetry, f.options); expect(bySource(await probes.observe()).native_read?.state).toBe('unavailable'); expect(f.store.state.journals).toEqual({}); probes.close();
    });
    it('missing dedicated credentials is unknown even if generic admin/queue/DB credentials exist', async () => {
        const f = await fixture(), env = { ...f.env, OBSERVER_NATIVE_READ_KEY: '', OBSERVER_QUEUE_REDIS_URL: '', OBSERVER_AUDIT_DATABASE_URL: '', NATIVE_READ_KEY: 'not-usable', REDIS_URL: 'rediss://admin@queue.fixture.invalid', DATABASE_URL: 'postgresql://writer@business.fixture.invalid/business' };
        const probes = await createDependencyProbes(env, f.store, f.telemetry, f.options), rows = bySource(await probes.observe());
        for (const source of ['native_read', 'queue', 'audit_store']) expect(rows[source]?.state).toBe('unknown'); expect(f.fetcher).not.toHaveBeenCalled(); expect(f.redisFactory).not.toHaveBeenCalled(); probes.close();
    });
    it('revoked approval is rechecked on every observation and cannot reuse prior healthy', async () => {
        const f = await fixture(), probes = await createDependencyProbes(f.env, f.store, f.telemetry, f.options); await probes.observe(); f.store.state.approvals[f.cfg.approval_ids[0]!]!.revoked_at = at;
        const rows = bySource(await probes.observe()); expect(rows.queue?.code).toBe('PROBE_APPROVAL_UNAVAILABLE'); expect(rows.queue?.state).toBe('unknown'); expect(f.fetcher).toHaveBeenCalledTimes(1); expect(f.ping).toHaveBeenCalledTimes(1); probes.close();
    });
    it('config substitution, environment mismatch, stale approval and unapproved namespace block I/O', async () => {
        for (const change of ['digest', 'environment', 'expired', 'namespace'] as const) {
            const f = await fixture(), probes = await createDependencyProbes(f.env, f.store, f.telemetry, f.options);
            if (change === 'expired') f.store.state.approvals[f.cfg.approval_ids[0]!]!.expires_at = at;
            else { const cfg = structuredClone(f.cfg); if (change === 'digest') cfg.timeout_ms = 101; if (change === 'environment') cfg.environment = 'other'; if (change === 'namespace') cfg.native_read!.namespace.epoch = '2'; await writeFile(f.file, JSON.stringify(cfg)); }
            expect(bySource(await probes.observe()).native_read?.state).toBe('unknown'); expect(f.fetcher).not.toHaveBeenCalled(); expect(f.redisFactory).not.toHaveBeenCalled(); probes.close();
        }
    });
    it('namespace contract mismatch/unsafe native origin never touches transport', async () => {
        for (const patch of [{ base_url: 'http://127.0.0.1' }, { namespace: { ...usageScanNamespace({ environment: 'fixture', instance: 'synthetic_native', epoch: '1', native_commit: 'a'.repeat(40), native_artifact_sha256: 'b'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1' }), contract_digest: 'sha256:' + 'f'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5' as const, schema_version: 'native-http-v1' as const } }]) {
            const f = await fixture(); f.cfg.native_read = { ...f.cfg.native_read!, ...patch }; f.cfg.approved_digest = approvedObserverConfigDigest(f.cfg); f.cfg.approval_ids = [approval(f.store, f.cfg)]; await writeFile(f.file, JSON.stringify(f.cfg));
            const probes = await createDependencyProbes(f.env, f.store, f.telemetry, f.options); expect(bySource(await probes.observe()).native_read?.state).toBe('unknown'); expect(f.fetcher).not.toHaveBeenCalled(); probes.close();
        }
    });
    it('Redis response failure, rejection and timeout are unavailable and always disconnect', async () => {
        for (const mode of ['reply', 'reject', 'timeout']) {
            const f = await fixture(); f.ping.mockImplementation(async () => { if (mode === 'reject') throw Error('synthetic secret must not leak'); if (mode === 'timeout') return new Promise<string>(() => {}); return 'not-PONG'; });
            const probes = await createDependencyProbes(f.env, f.store, f.telemetry, f.options), row = bySource(await probes.observe()).queue; expect(row?.state).toBe('unavailable'); expect(f.disconnect).toHaveBeenCalled(); expect(JSON.stringify(row)).not.toContain('secret'); probes.close();
        }
    });
    it('audit missing row or wrong digest is degraded; missing expected source state remains unknown', async () => {
        for (const mode of ['missing', 'digest', 'no_source']) {
            const f = await fixture(); if (mode === 'missing') f.missing(); if (mode === 'digest') f.mismatch(); if (mode === 'no_source') f.store.state.audit = [];
            const probes = await createDependencyProbes(f.env, f.store, f.telemetry, f.options); expect(bySource(await probes.observe()).audit_store?.state).toBe(mode === 'no_source' ? 'unknown' : 'degraded'); if (mode === 'no_source') expect(f.query).not.toHaveBeenCalled(); probes.close();
        }
    });
    it('audit helper role denial or query rejection is unavailable and SQL is closed', async () => {
        for (const denied of [true, false]) { const f = await fixture(); if (denied) f.role(false); else f.query.mockRejectedValue(Error('synthetic DB unavailable'));
            const probes = await createDependencyProbes(f.env, f.store, f.telemetry, f.options); expect(bySource(await probes.observe()).audit_store?.state).toBe('unavailable'); expect(f.sqlClose).toHaveBeenCalled(); probes.close(); }
    });
    it('unknown, stale and foreign-scope observations do not manufacture healthy heartbeats', async () => {
        const f = await fixture(), probes = await createDependencyProbes(f.env, f.store, f.telemetry, f.options), rows = await probes.observe(); applyDependencyObservations(f.store.state, rows, 'fixture');
        const original = f.store.state.gates.observability_sources!; const unknown = { ...rows.find(row => row.source === 'native_read')!, state: 'unknown' as const, observed_at: null }; applyDependencyObservations(f.store.state, [unknown], 'fixture');
        expect((original.sources as Record<string, unknown>).native_read).toMatchObject({ state: 'unknown', observed_at: at }); applyDependencyObservations(f.store.state, [{ ...unknown, state: 'healthy', environment: 'other', observed_at: later }], 'fixture');
        expect((original.sources as Record<string, unknown>).native_read).toMatchObject({ state: 'unknown', observed_at: at }); probes.close(); expect(bySource(await probes.observe()).native_read?.state).toBe('unknown');
    });
    it('actual observability service composition keeps native/Redis/SQL/OTLP outside transactions and other state untouched', async () => {
        const f = await fixture(); const otlp: WorkerOtlpConfig = { schema_version: 'anygrok.worker-otlp.v1', config_id: randomUUID(), environment: 'fixture', expires_at: later, endpoint: 'https://otlp.fixture.invalid/v1/metrics', allowed_endpoints: ['https://otlp.fixture.invalid/v1/metrics'], authorization_env: 'OBSERVER_OTLP_AUTHORIZATION', timeout_ms: 100, max_queue: 100, max_batch: 50, approval_ids: [], approved_digest: 'sha256:' + '0'.repeat(64) }; otlp.approved_digest = workerOtlpConfigDigest(otlp); otlp.approval_ids = [approval(f.store, otlp, 'activateWorkerTelemetryExport')];
        let exports = 0; const fetcher: typeof fetch = async (url, init) => { expect(f.store.inTransaction).toBe(false); if (String(url).includes('otlp.fixture.invalid')) { exports++; expect(init?.method).toBe('POST'); return new Response('{}', { headers: { 'content-type': 'application/json' } }); } return f.fetcher(url, init); };
        const runtime = await createServiceRuntime(f.store, { ...f.env, WORKER_SERVICE_PROFILE: 'observability', OBSERVER_OTLP_CONFIG_FILE: await artifact(otlp), OBSERVER_OTLP_AUTHORIZATION: 'Bearer synthetic-observer' }, { now: () => at, fetcher, dependencyProbes: f.options });
        expect(exports).toBe(0); await runtime!.tick(); await runtime!.tick(); expect(exports).toBeGreaterThan(0); const source = f.store.state.gates.observability_sources!.sources as Record<string, unknown>; expect(source.native_read).toMatchObject({ state: 'healthy' }); expect(source.audit_store).toMatchObject({ state: 'healthy' }); expect(source.telemetry_export).toMatchObject({ state: 'healthy', code: 'OTLP_BATCH_ACCEPTED' });
        expect(f.store.state.operations).toEqual({}); expect(f.store.state.journals).toEqual({}); expect(f.store.state.scanRuns).toEqual({}); expect(f.store.state.outbox).toEqual({}); const nativeCalls = f.fetcher.mock.calls.length; await runtime!.close(); await runtime!.tick(); expect(f.fetcher).toHaveBeenCalledTimes(nativeCalls);
    });
    it('approved queue/business target substitutions and native database reuse are rejected without I/O', async () => {
        for (const kind of ['queue', 'business', 'native_database', 'host_override']) {
            const f = await fixture();
            if (kind === 'queue') f.env.OBSERVER_QUEUE_REDIS_URL = 'rediss://observer:synthetic@other.fixture.invalid:6380/0';
            if (kind === 'business') f.env.OBSERVER_AUDIT_DATABASE_URL = 'postgresql://observer:synthetic@other.fixture.invalid/business';
            if (kind === 'native_database') f.env.OBSERVER_AUDIT_DATABASE_URL = 'postgresql://observer:synthetic@native.fixture.invalid/native';
            if (kind === 'host_override') f.env.OBSERVER_AUDIT_DATABASE_URL += '?host=native.fixture.invalid';
            const probes = await createDependencyProbes(f.env, f.store, f.telemetry, f.options), rows = bySource(await probes.observe());
            if (kind === 'queue') { expect(rows.queue?.state).toBe('unknown'); expect(f.redisFactory).not.toHaveBeenCalled(); }
            else { expect(rows.audit_store?.state).not.toBe('healthy'); expect(f.openAuditDatabase).not.toHaveBeenCalled(); }
            probes.close();
        }
    });
    it('SQL timeout is bounded and closes the dedicated connection, concurrent persisted tail mismatch is not healthy', async () => {
        const f = await fixture(); f.query.mockImplementation(async () => new Promise<never>(() => {}));
        const probes = await createDependencyProbes(f.env, f.store, f.telemetry, f.options), started = Date.now(); expect(bySource(await probes.observe()).audit_store?.state).toBe('unavailable'); expect(Date.now() - started).toBeLessThan(1000); expect(f.sqlClose).toHaveBeenCalled(); probes.close();
        const g = await fixture(); g.query.mockImplementation(async sql => sql.join('').includes('has_table_privilege') ? [{ safe: true }] : [{ id: g.store.state.audit.at(-1)!.audit_id, event_digest: normalizedDigest(g.store.state.audit.at(-1)).slice(7), previous_digest: null, payload_redacted: g.store.state.audit.at(-1)!, required_audit: { audit_id: randomUUID() } }]);
        const changed = await createDependencyProbes(g.env, g.store, g.telemetry, g.options); expect(bySource(await changed.observe()).audit_store?.state).toBe('degraded'); changed.close();
    });
    it('sampling does not rejuvenate old probe timestamps and missing ports override cached healthy', async () => {
        const f = await fixture(); f.store.state.gates.observability_sources = { kind: 'observability_sources', sources: { native_read: { state: 'healthy', observed_at: at, environment: 'fixture' } } };
        const runtime = await createServiceRuntime(f.store, { ANYGROK_ENVIRONMENT: 'fixture', WORKER_SERVICE_PROFILE: 'observability' }, { now: () => later, telemetry: f.telemetry }); await runtime!.tick();
        expect((f.store.state.gates.observability_sources!.sources as Record<string, unknown>).native_read).toMatchObject({ state: 'unknown', observed_at: at });
        const health = createTelemetryRuntime({ now: () => later, environment: 'fixture', demo: false, telemetry: f.telemetry }).sample(f.store.state); expect(health.sources.native_read).toMatchObject({ state: 'unknown', observed_at: at }); await runtime!.close();
    });
    it('config parser is strict and rejects cross-domain env aliases before transport', async () => { const f = await fixture(); expect(() => dependencyProbesConfigSchema.parse({ ...f.cfg, source_url: 'https://user.invalid' })).toThrow(); expect(() => dependencyProbesConfigSchema.parse({ ...f.cfg, native_read: { ...f.cfg.native_read, credential_env: 'NATIVE_READ_KEY' } })).toThrow(); });
});
