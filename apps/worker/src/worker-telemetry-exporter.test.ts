import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createInitialState, createDemoUser, requestApproval, decideApproval } from '@anygrok/domain';
import { createWorkerTelemetryPort } from './service-runtime.js';
import { createWorkerTelemetryExporter, loadWorkerTelemetryExporterOptions, workerOtlpConfigDigest, type WorkerOtlpConfig } from './worker-telemetry-exporter.js';

const at = '2026-12-03T00:00:00.000Z', later = '2027-01-01T00:00:00.000Z', dirs: string[] = [];
afterEach(async () => { vi.useRealTimers(); for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }); });
function config(patch: Partial<WorkerOtlpConfig> = {}): WorkerOtlpConfig {
    const value: WorkerOtlpConfig = { schema_version: 'anygrok.worker-otlp.v1', config_id: randomUUID(), environment: 'fixture', expires_at: later, endpoint: 'https://otlp.fixture.invalid/v1/metrics', allowed_endpoints: ['https://otlp.fixture.invalid/v1/metrics'], authorization_env: 'OBSERVER_OTLP_AUTHORIZATION', timeout_ms: 100, max_queue: 10, max_batch: 3, approval_ids: [randomUUID()], approved_digest: 'sha256:' + '0'.repeat(64), ...patch }; value.approved_digest = workerOtlpConfigDigest(value); return value;
}
function setup(patch: Partial<WorkerOtlpConfig> = {}) {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('{}', { headers: { 'content-type': 'application/json' } })), authorize = vi.fn(async () => {}), info = vi.fn();
    const port = createWorkerTelemetryPort({ config: config(patch), environment: 'fixture', authorization: () => 'Bearer synthetic-telemetry-only', authorize, now: () => at, fetcher, logger: { info } });
    return { port, fetcher, authorize, info };
}
describe('bounded worker OTLP exporter (injected fetch only)', () => {
    it('disabled exporter has no queue or healthy observation and preserves local gauges', async () => {
        const fetcher = vi.fn<typeof fetch>(), port = createWorkerTelemetryExporter({ environment: 'fixture', fetcher, now: () => at, logger: { info() {} } });
        port.businessGauge('unknown_backlog', 2, at); port.businessGauge('audit_gap', null, at); await port.flush(); expect(port.exportStats!()).toMatchObject({ enabled: false, queued: 0, accepted: 0 }); expect(port.exportObservation()).toMatchObject({ state: 'unknown', observed_at: null });
        expect(port.metrics()).toContain('anygrok_unknown_backlog 2'); expect(port.metrics()).toContain('anygrok_audit_gap_known 0'); expect(port.metrics()).not.toContain('anygrok_audit_gap null'); expect(fetcher).not.toHaveBeenCalled(); await port.close();
    });
    it('admission sanitizes event refs and never sends transport inside gauge/log calls', async () => {
        const f = setup(), incident = randomUUID(); f.port.businessGauge('unknown_backlog', 4, at); f.port.businessGauge('audit_gap', null, at); f.port.businessGauge('card', 123, at); f.port.businessGauge('outbox_pending', -1, at); f.port.businessGauge('payout_unresolved', NaN, at);
        f.port.log('alert.opened', { incident_id: incident, notification_id: 'not-a-uuid', body: 'never-export-body', error: 'never-export-error', token: 'SYNTHETIC_ONLY_NOT_VALID_2E7267B32679', outcome: 'unknown' }); f.port.log('arbitrary.event', { body: 'never-export' }); expect(f.fetcher).not.toHaveBeenCalled();
        await f.port.flush(); await f.port.flush(); const raw = f.fetcher.mock.calls.map(call => String(call[1]?.body)).join(''); expect(raw).toContain(incident); expect(raw).not.toMatch(/never-export|not-a-uuid|card|NaN/); expect(f.info).toHaveBeenCalledWith({ event: 'alert.opened', incident_id: incident, outcome: 'unknown' });
        const first = f.fetcher.mock.calls[0]!; expect(first[0]).toBe('https://otlp.fixture.invalid/v1/metrics'); expect(new Headers(first[1]?.headers).get('authorization')).toBe('Bearer synthetic-telemetry-only'); expect(first[1]?.redirect).toBe('error'); expect(f.port.exportStats!()).toMatchObject({ accepted: 4, failures: 0, queued: 0 }); expect(f.port.exportObservation()).toMatchObject({ state: 'healthy', observed_at: at }); await f.port.close();
    });
    it('limits queue including in-flight points, batches flush once and boundedly drops overflow', async () => {
        const f = setup({ max_queue: 3, max_batch: 2 }); f.port.businessGauge('unknown_backlog', 1, at); f.port.log('worker.sample'); f.port.log('worker.sample'); expect(f.port.exportStats!()).toMatchObject({ queued: 3, dropped: 1 });
        let release: ((response: Response) => void) | undefined; f.fetcher.mockImplementationOnce(async () => new Promise<Response>(resolve => { release = resolve; })); const pending = f.port.flush(); await vi.waitFor(() => expect(f.fetcher).toHaveBeenCalledTimes(1)); f.port.log('worker.sample'); expect(f.port.exportStats!()).toMatchObject({ queued: 3, dropped: 2 }); const parallel = f.port.flush(); expect(f.fetcher).toHaveBeenCalledTimes(1); release!(new Response('{}', { headers: { 'content-type': 'application/json' } })); await Promise.all([pending, parallel]);
        expect(f.port.exportStats!()).toMatchObject({ queued: 1, accepted: 2 }); await f.port.close(); expect(f.port.exportStats!()).toMatchObject({ queued: 0, accepted: 3 }); expect(f.fetcher).toHaveBeenCalledTimes(2);
    });
    it('HTTP success with partial rejection/wrong content/redirect never counts exporter acceptance', async () => {
        for (const response of [() => new Response('{"partialSuccess":{"rejectedDataPoints":"1"}}', { headers: { 'content-type': 'application/json' } }), () => new Response('{}'), () => new Response('{}', { status: 202, headers: { 'content-type': 'application/json' } }), () => new Response('{}', { headers: { 'content-type': 'application/json', 'content-length': '999999' } })]) {
            const f = setup(); f.fetcher.mockImplementation(async () => response()); f.port.log('worker.sample'); await f.port.flush(); expect(f.port.exportStats!()).toMatchObject({ accepted: 0, failures: 1, dropped: 1 }); expect(f.port.exportObservation().state).toBe('unavailable'); await f.port.close();
        }
    });
    it('later failed attempt supersedes prior acceptance and bounded timeout aborts hung fetch', async () => {
        const f = setup(); f.port.log('worker.sample'); await f.port.flush(); expect(f.port.exportObservation().state).toBe('healthy'); let signal: AbortSignal | undefined;
        f.fetcher.mockImplementation(async (_url, init) => { signal = init?.signal as AbortSignal; return new Promise<Response>(() => {}); }); f.port.log('worker.sample'); await f.port.flush(); expect(signal?.aborted).toBe(true); expect(f.port.exportObservation().state).toBe('unavailable'); expect(f.port.exportStats!()).toMatchObject({ accepted: 1, failures: 1, queued: 0 }); await f.port.close();
    });
    it('fixed endpoint validation rejects HTTP, local, path/query/userinfo and missing allowlist without fetch', () => {
        for (const endpoint of ['http://evil.fixture.invalid/v1/metrics', 'https://127.0.0.1/v1/metrics', 'https://otlp.fixture.invalid/v1/logs', 'https://otlp.fixture.invalid/v1/metrics?url=evil', 'https://secret@otlp.fixture.invalid/v1/metrics']) expect(() => setup({ endpoint, allowed_endpoints: [endpoint] })).toThrow(); expect(() => setup({ allowed_endpoints: ['https://other.fixture.invalid/v1/metrics'] })).toThrow();
    });
    it('absolute artifact + real independent approvals are checked for every outbound batch', async () => {
        const cfg = config(), state = createInitialState({ demo: true, now: at }), a = createDemoUser(state, { name: 'Synthetic requester', subject: randomUUID(), role: 'operator' }, at), b = createDemoUser(state, { name: 'Synthetic approver', subject: randomUUID(), role: 'operator' }, at); b.roles = ['security_admin']; state.demo = false;
        const deps = { now: () => at, id: randomUUID }, req = requestApproval(state, { userId: a.id, roles: a.roles, audience: 'ops' }, { action: 'activateWorkerTelemetryExport', subject_id: cfg.config_id, target_digest: cfg.approved_digest, expires_at: later, evidence_refs: [] }, deps);
        decideApproval(state, { userId: b.id, roles: b.roles, audience: 'ops' }, String(req.approval_id), { decision: 'approve', expected_digest: cfg.approved_digest, reason_code: 'SYNTHETIC_TEST' }, deps); cfg.approval_ids = [String(req.approval_id)];
        const dir = await mkdtemp(join(tmpdir(), 'anygrok-otlp-')); dirs.push(dir); const file = join(dir, 'otlp.json'); await writeFile(file, JSON.stringify(cfg)); const read = vi.fn(async () => structuredClone(state)), fetcher = vi.fn<typeof fetch>(async () => new Response('{}', { headers: { 'content-type': 'application/json' } }));
        const options = await loadWorkerTelemetryExporterOptions({ ANYGROK_ENVIRONMENT: 'fixture', OBSERVER_OTLP_CONFIG_FILE: file, OBSERVER_OTLP_AUTHORIZATION: 'Bearer synthetic' }, { read }, { now: () => at, fetcher }), port = createWorkerTelemetryExporter({ ...options, logger: { info() {} } });
        port.log('worker.sample'); await port.flush(); expect(port.exportObservation().state).toBe('healthy'); state.approvals[String(req.approval_id)]!.revoked_at = at; port.log('worker.sample'); await port.flush(); expect(fetcher).toHaveBeenCalledTimes(1); expect(read).toHaveBeenCalledTimes(2); expect(port.exportObservation().state).toBe('unavailable'); await port.close();
    });
    it('close drains only bounded deadline, aborts active request and no later telemetry is admitted', async () => {
        const f = setup(); let signal: AbortSignal | undefined; f.fetcher.mockImplementation(async (_url, init) => { signal = init?.signal as AbortSignal; return new Promise<Response>(() => {}); }); f.port.log('worker.sample'); const start = Date.now(); await f.port.close(); expect(Date.now() - start).toBeLessThan(1000); expect(signal?.aborted).toBe(true); expect(f.port.exportObservation().state).toBe('unknown'); f.port.log('worker.sample'); f.port.businessGauge('audit_gap', 0, at); await f.port.flush(); expect(f.fetcher).toHaveBeenCalledTimes(1);
    });
});
