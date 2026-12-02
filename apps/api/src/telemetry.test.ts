import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import Fastify from 'fastify';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { inspectRestorePlan, parseRestoreArguments } from '../../../scripts/observability-restore-plan.mjs';
import { buildObservabilityEvidenceReport } from '../../../scripts/observability-evidence-report.mjs';
import { createBackupManifest, responsibilityDigest, auditArchiveAnchor } from '../../../packages/db/src/backup.js';
import { createTelemetry, parseTraceparent, registerTelemetryHooks, type TelemetryConfig, type ExportRequest } from './telemetry.js';
import { createTelemetryRuntime, validateObservabilityPolicy, type HealthSource, type WorkerTelemetryPort } from '../../worker/src/telemetry-runtime.js';
import { createInitialState, createDemoUser, requestApproval, decideApproval, type Actor, type DomainRecord } from '@anygrok/domain';
import { digest } from '../../../packages/domain/src/utils.js';
const valid = '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01';
const endpoint = 'https://telemetry.example.invalid/v1/traces';
const now = '2026-12-02T09:00:00.000Z';
function config(overrides: Partial<TelemetryConfig> = {}): TelemetryConfig { return { serviceName: 'api', environment: 'synthetic', instanceId: 'local-test', buildVersion: 'v0.5.0', routes: [{ method: 'GET', pattern: '/api/v1/operations/:id', operationId: 'getOperation' }], ...overrides }; }
function bufferLogger() { const chunks: string[] = []; return { chunks, destination: { write(chunk: string) { chunks.push(chunk); } }, text: () => chunks.join('') }; }
function enabled(overrides: Partial<NonNullable<TelemetryConfig['exporter']>> = {}) { return { endpoint, allowedEndpoints: [endpoint], environment: 'synthetic', timeoutMs: 30, flushTimeoutMs: 100, batchSize: 2, queueSize: 4, ...overrides }; }
function runtimeFixture(rules: DomainRecord[] = [], notify?: Parameters<typeof createTelemetryRuntime>[0]['notify']) {
    let clock = now;
    const state = createInitialState({ demo: true, now });
    const preparer = createDemoUser(state, { name: 'Preparer', subject: randomUUID(), role: 'operator' }, now), reviewer = createDemoUser(state, { name: 'Reviewer', subject: randomUUID(), role: 'operator' }, now), owner = createDemoUser(state, { name: 'Owner', subject: randomUUID(), role: 'operator' }, now);
    reviewer.roles = ['config_reviewer']; owner.roles = ['risk_reviewer'];
    const actor = (user = owner): Actor => ({ userId: user.id, roles: [...user.roles], audience: 'ops' });
    const gauges: Record<string, unknown> = {}, logs: unknown[] = [];
    const port: WorkerTelemetryPort = { businessGauge(name, value, observedAt, status) { gauges[name] = { value, observedAt, status }; }, log(event, data) { logs.push({ event, ...data }); }, flush: async () => {}, close: async () => {}, exportStats: () => ({ queued: 0, dropped: 0, failures: 0, accepted: 0, enabled: true }) };
    const deps = { now: () => clock, id: randomUUID, environment: 'synthetic', demo: false, telemetry: port, ...(notify ? { notify } : {}), deliveryTimeoutMs: 20 };
    const rule = (changes: DomainRecord = {}): DomainRecord => ({ id: 'unknown-operations', metric: 'unknown_backlog', threshold: 0, comparison: 'gt', severity: 'high', owner_id: owner.id, channel_ref: randomUUID(), runbook_ref: 'docs/remediation/observability/runbook.md', for_ms: 0, resolve_after_ms: 1000, ...changes });
    const configId = randomUUID(), payload: DomainRecord = { environment: 'synthetic', expires_at: '2026-12-03T00:00:00.000Z', heartbeat_stale_ms: 5000, sources: ['business_store', 'native_read', 'queue', 'telemetry_export', 'audit_store'], rules: rules.length ? rules : [rule()] };
    const approval = requestApproval(state, actor(preparer), { action: 'activateConfig', subject_id: configId, target_digest: digest(payload), expires_at: '2026-12-03T00:00:00.000Z', evidence_refs: [] }, deps);
    decideApproval(state, actor(reviewer), String(approval.approval_id), { decision: 'approve', reason_code: 'SYNTHETIC_ONLY', expected_digest: digest(payload), permission: 'config:approve' }, deps);
    state.configs[configId] = { config_id: configId, kind: 'observability_policy', state: 'active', environment: 'synthetic', payload, payload_digest: digest(payload), approval_ids: [approval.approval_id!] };
    state.gates.observability_policy = { policy_ref: configId, expires_at: '2026-12-03T00:00:00.000Z' };
    state.demo = false;
    const runtime = createTelemetryRuntime(deps);
    const healthy = () => { for (const source of payload.sources as HealthSource[]) runtime.recordSource(state, source, 'healthy'); };
    const store = { inTransaction: false, async transaction<T>(work: (s: typeof state) => T | Promise<T>): Promise<T> { expect(store.inTransaction).toBe(false); store.inTransaction = true; try { return await work(state); } finally { store.inTransaction = false; } } };
    return { state, owner, reviewer, preparer, actor, port, gauges, logs, deps, runtime, rule, payload, configId, approval, healthy, store, clock(value: string) { clock = value; } };
}
describe('W53 safe Pino and W3C request traces', () => {
    it('parses valid trace context and preserves only supported version 00 fields', () => {
        expect(parseTraceparent(valid)).toEqual({ traceId: '0123456789abcdef0123456789abcdef', spanId: '0123456789abcdef', sampled: true });
        expect(parseTraceparent(valid.slice(0, -2) + '00')?.sampled).toBe(false);
    });
    it.each([undefined, ['trace'], 'ff-' + valid.slice(3), '01-' + valid.slice(3), valid.toUpperCase(), valid + '-extension', valid + ' ', valid.replace('0123456789abcdef0123456789abcdef', '0'.repeat(32)), valid.replace('-0123456789abcdef-01', '-' + '0'.repeat(16) + '-01'), valid + '\nCANARY'])('rejects invalid/untrusted parent %j', value => expect(parseTraceparent(value)).toBeNull());
    it('parser properties never accept malformed length or all-zero identifiers', () => fc.assert(fc.property(fc.string({ maxLength: 120 }), text => { const result = parseTraceparent(text); if (result) { expect(text).toHaveLength(55); expect(result.traceId).not.toBe('0'.repeat(32)); expect(result.spanId).not.toBe('0'.repeat(16)); } }), { numRuns: 200 }));
    it('real Fastify hooks retain only registered route patterns and correlate request/operation/audit refs', async () => {
        const sink = bufferLogger(), sent: ExportRequest[] = []; let wall = Date.parse(now), mono = 0;
        const telemetry = createTelemetry(config({ exporter: enabled() }), { destination: sink.destination, now: () => wall, monotonicNow: () => mono, transport: async request => { sent.push(request); return { status: 200 }; } });
        const server = Fastify({ logger: false }); registerTelemetryHooks(server, telemetry);
        const operation_id = randomUUID(), audit_ref = randomUUID();
        server.get('/api/v1/operations/:id', async request => telemetry.observeRequest(request, async () => { telemetry.attach(request, { operation_id, audit_ref }); await telemetry.observe({ kind: 'db', task: 'db.read' }, async context => { expect(context.traceId).toBe('0123456789abcdef0123456789abcdef'); mono += 12; wall += 12; }); return { okay: true }; }));
        const response = await server.inject({ method: 'GET', url: '/api/v1/operations/SECRET_PATH?token=SECRET_QUERY', headers: { traceparent: valid, authorization: 'SECRET_AUTH', cookie: 'SECRET_COOKIE', baggage: 'prompt=SECRET_BAGGAGE' } });
        expect(response.statusCode).toBe(200); expect(response.headers['x-request-id']).toMatch(/^[a-f0-9-]{36}$/); expect(response.headers.traceparent).toMatch(/^00-0123456789abcdef0123456789abcdef-/);
        await telemetry.flush();
        const exported = sent.map(x => x.body).join(''); expect(exported).toContain(operation_id); expect(exported).toContain(audit_ref); expect(exported).toContain('http.route'); expect(exported).toContain('/api/v1/operations/:id');
        expect(sink.text() + exported + telemetry.metrics()).not.toMatch(/SECRET_PATH|SECRET_QUERY|SECRET_AUTH|SECRET_COOKIE|SECRET_BAGGAGE/);
        expect(telemetry.metrics()).toContain('anygrok_control_duration_seconds_bucket'); expect(telemetry.metrics()).not.toContain(operation_id);
        const spans = sent.flatMap(r => JSON.parse(r.body).resourceSpans[0].scopeSpans[0].spans); expect(spans.some(s => s.name === 'db.read' && s.parentSpanId)).toBe(true);
        await server.close();
    });
    it('filters logger fields at source and bounds route/task/metric cardinality', async () => {
        const sink = bufferLogger(), telemetry = createTelemetry(config(), { destination: sink.destination });
        telemetry.log('http.complete', { body: 'BODY_CANARY', query: 'QUERY_CANARY', prompt: 'PROMPT_CANARY', token: 'TOKEN_CANARY', code: 'SECRET_ERROR_CANARY', request_id: 'SECRET_REQUEST_CANARY', operation_id: randomUUID(), route_pattern: '/api/v1/users/SECRET_ROUTE_CANARY', method: 'GET', duration_ms: 1, outcome: 'error' });
        expect(sink.text()).not.toMatch(/BODY_CANARY|QUERY_CANARY|PROMPT_CANARY|TOKEN_CANARY|SECRET_ERROR_CANARY|SECRET_REQUEST_CANARY|SECRET_ROUTE_CANARY/); expect(sink.text()).toContain('INTERNAL_ERROR');
        telemetry.log('unregistered-CANARY', { secret: 'CANARY' });
        expect(() => telemetry.startSpan({ kind: 'worker', task: 'per-user-CANARY' })).toThrow('INVALID_TELEMETRY_TASK');
        expect(() => telemetry.businessGauge('user-id-CANARY', 1, now)).toThrow('INVALID_TELEMETRY_METRIC');
        telemetry.businessGauge('usage_scan_lag_seconds', null, now, 'unknown'); expect(telemetry.metrics()).toContain('anygrok_usage_scan_lag_seconds_known 0'); expect(telemetry.metrics()).not.toMatch(/anygrok_usage_scan_lag_seconds 0/);
        expect(telemetry.exportStats().dropped).toBe(0); await telemetry.close();
    });
    it('never retries or wraps business exceptions; error histograms are actual outcomes', async () => {
        const sink = bufferLogger(), telemetry = createTelemetry(config(), { destination: sink.destination }); const original = new Error('SECRET_STACK_CANARY'); let calls = 0;
        await expect(telemetry.withSpan({ kind: 'queue', task: 'queue.consume' }, async () => { calls++; throw original; })).rejects.toBe(original);
        expect(calls).toBe(1); expect(sink.text()).not.toContain('SECRET_STACK_CANARY'); expect(telemetry.metrics()).toContain('outcome="error"} 1'); await telemetry.close();
    });
});
describe('bounded standards-shaped OTLP HTTP JSON port (not an SDK)', () => {
    it.each(['http://telemetry.example.invalid/v1/traces', 'https://user:pass@telemetry.example.invalid/v1/traces', endpoint + '?token=CANARY', endpoint + '#fragment', 'https://telemetry.example.invalid/v1/logs', 'https://127.0.0.1/v1/traces', 'https://localhost/v1/traces', 'https://169.254.169.254/v1/traces'])('refuses unsafe exporter URL %s', target => expect(() => createTelemetry(config({ exporter: enabled({ endpoint: target, allowedEndpoints: [target] }) }))).toThrow('OTLP_ENDPOINT_NOT_APPROVED'));
    it('requires exact allowlist/environment and references, and defaults to no transport', async () => {
        expect(() => createTelemetry(config({ exporter: enabled({ allowedEndpoints: [] }) }))).toThrow('OTLP_ENDPOINT_NOT_APPROVED');
        expect(() => createTelemetry(config({ exporter: enabled({ environment: 'production' }) }))).toThrow('OTLP_ENDPOINT_NOT_APPROVED');
        expect(() => createTelemetry(config({ exporter: enabled({ authRef: 'PLAINTEXT_CANARY' }) }))).toThrow('OTLP_AUTH_REFERENCE_REQUIRED');
        const telemetry = createTelemetry(config({ exporter: enabled() }), { destination: bufferLogger().destination }); telemetry.startSpan({ kind: 'worker' }).end(); await telemetry.flush(); expect(telemetry.exportStats()).toMatchObject({ enabled: false, queued: 0, dropped: 1 }); await telemetry.close();
    });
    it('exports actual standard resources/spans, retries only bounded telemetry, counts backpressure and accepted partials', async () => {
        const sink = bufferLogger(), sent: ExportRequest[] = [];
        const telemetry = createTelemetry(config({ exporter: enabled({ authRef: 'secret-ref:telemetry/testing' }) }), { destination: sink.destination, resolveAuth: async () => 'SYNTHETIC_TRANSPORT_ONLY_TOKEN', transport: async req => { sent.push(req); return sent.length === 1 ? { status: 503 } : { status: 200, body: { partialSuccess: { rejectedSpans: '1' } } }; } });
        for (let i = 0; i < 6; i++) telemetry.startSpan({ kind: 'worker', task: 'worker.tick' }).end('unknown');
        expect(telemetry.exportStats()).toMatchObject({ queued: 4, dropped: 2 }); await telemetry.flush();
        expect(sent).toHaveLength(3); expect(sent.every(r => r.endpoint === endpoint && r.redirect === 'error' && r.method === 'POST')).toBe(true);
        const payload = JSON.parse(sent[0]!.body); expect(payload.resourceSpans[0].resource.attributes).toContainEqual({ key: 'service.name', value: { stringValue: 'api' } });
        const span = payload.resourceSpans[0].scopeSpans[0].spans[0]; expect(span.traceId).toMatch(/^[a-f0-9]{32}$/); expect(span.spanId).toMatch(/^[a-f0-9]{16}$/); expect(span.startTimeUnixNano).toMatch(/^[0-9]+$/); expect(span.status.code).toBe(2);
        expect(telemetry.exportStats()).toMatchObject({ queued: 0, dropped: 4, accepted: 2, failures: 1 }); expect(sink.text() + JSON.stringify(payload)).not.toContain('SYNTHETIC_TRANSPORT_ONLY_TOKEN'); await telemetry.close();
    });
    it('deadline aborts a hung exporter and close flush cannot wait forever', async () => {
        const signals: AbortSignal[] = [], telemetry = createTelemetry(config({ exporter: enabled({ timeoutMs: 10, maxRetries: 1, flushTimeoutMs: 30 }) }), { destination: bufferLogger().destination, transport: req => { signals.push(req.signal); return new Promise(() => {}); } });
        telemetry.startSpan({ kind: 'worker' }).end(); const before = Date.now(); await telemetry.close(); expect(Date.now() - before).toBeLessThan(500); expect(signals.length).toBeLessThanOrEqual(2); expect(signals.every(s => s.aborted)).toBe(true); expect(telemetry.exportStats()).toMatchObject({ queued: 0, dropped: 1 });
    });
});
describe('worker business health and durable alert lifecycle', () => {
    it('metrics reflect actual persisted unknowns/payouts/statements and never infer green from missing heartbeat', () => {
        const f = runtimeFixture(); const oid = randomUUID(); f.state.operations[oid] = { operation_id: oid, status: 'result_unknown', updated_at: '2026-12-02T08:59:50.000Z' }; f.state.payouts[randomUUID()] = { status: 'result_unknown' }; f.state.settlements[randomUUID()] = { status: 'blocked' };
        expect(f.runtime.sample(f.state).state).toBe('unknown'); expect((f.gauges.unknown_backlog as { value: unknown }).value).toBeNull();
        f.healthy(); const sampled = f.runtime.sample(f.state); expect(sampled.state).toBe('degraded'); expect(sampled.metrics.unknown_backlog!.value).toBe(1); expect(sampled.metrics.oldest_unknown_seconds!.value).toBe(10); expect(sampled.metrics.payout_unresolved!.value).toBe(1); expect(sampled.metrics.statement_unresolved!.value).toBe(1); expect(sampled.metrics.usage_scan_lag_seconds!.value).toBeNull();
        f.clock('2026-12-02T09:00:06.000Z'); const stale = f.runtime.sample(f.state); expect(stale.state).toBe('unknown'); expect(stale.source_observed_at).toBe(now); expect(stale.metrics.unknown_backlog!.value).toBeNull();
    });
    it('policy must be active, immutable, environment-bound and independently approved; no boolean grants', () => {
        const f = runtimeFixture(); f.healthy(); delete f.state.gates.observability_policy; expect(f.runtime.sample(f.state)).toMatchObject({ state: 'unknown', policy_status: 'unavailable' });
        f.state.gates.observability_policy = { policy_ref: f.configId, expires_at: '2026-12-03T00:00:00.000Z', verified: true }; f.state.configs[f.configId]!.approval_ids = []; expect(f.runtime.sample(f.state).policy_status).toBe('unavailable');
        expect(() => validateObservabilityPolicy({ ...f.payload, heartbeat_stale_ms: 0 })).toThrow(); expect(() => validateObservabilityPolicy({ ...f.payload, rules: [f.rule({ metric: 'per_user_secret' })] })).toThrow(); expect(() => validateObservabilityPolicy({ ...f.payload, rules: [f.rule({ runbook_ref: 'https://evil.invalid/?token=CANARY' })] })).toThrow();
    });
    it('deduplicates open alerts, requires designated owner ack, waits stable recovery and reopens same incident', () => {
        const f = runtimeFixture(); f.healthy(); f.state.operations[randomUUID()] = { status: 'result_unknown', created_at: now };
        f.runtime.sample(f.state); f.runtime.sample(f.state); const incident = Object.values(f.state.incidents)[0]!; expect(incident.state).toBe('open'); expect(Object.values(f.state.notificationOutbox)).toHaveLength(1);
        expect(() => f.runtime.acknowledge(f.state, f.actor(f.reviewer), String(incident.incident_id), 'ACK')).toThrow('INCIDENT_OWNER_REQUIRED');
        f.runtime.acknowledge(f.state, f.actor(), String(incident.incident_id), 'INVESTIGATING'); expect(incident.state).toBe('acknowledged'); expect(Object.values(f.state.notificationOutbox)).toHaveLength(2);
        f.state.operations = {}; f.runtime.sample(f.state); expect(incident.state).toBe('acknowledged'); f.clock('2026-12-02T09:00:01.000Z'); f.healthy(); f.runtime.sample(f.state); expect(incident.state).toBe('resolved');
        f.state.operations[randomUUID()] = { status: 'result_unknown', created_at: now }; f.runtime.sample(f.state); expect(Object.values(f.state.incidents)).toHaveLength(1); expect(incident.state).toBe('open'); expect(incident.cycle).toBe('2'); expect(Object.values(f.state.notificationOutbox)).toHaveLength(4);
    });
    it('notifier runs outside transaction; delivery requires actual receipt and stale fence cannot overwrite', async () => {
        let fixture: ReturnType<typeof runtimeFixture>;
        fixture = runtimeFixture([], async message => { expect(fixture.store.inTransaction).toBe(false); expect(message.ownerId).toBe(fixture.owner.id); expect(Object.keys(message)).not.toContain('body'); return { accepted: true, deliveryRef: 'local-synthetic-delivery' }; });
        fixture.healthy(); fixture.state.operations[randomUUID()] = { status: 'result_unknown', created_at: now }; fixture.runtime.sample(fixture.state);
        expect(await fixture.runtime.flushNotifications(fixture.store)).toEqual({ delivered: 1, unconfirmed: 0 }); const notification = Object.values(fixture.state.notificationOutbox)[0]!; expect(notification.state).toBe('delivered');
        const other = runtimeFixture([], async () => ({ accepted: true, deliveryRef: 'synthetic' })); other.healthy(); other.state.operations[randomUUID()] = { status: 'result_unknown', created_at: now }; other.runtime.sample(other.state); const claim = other.runtime.claimNotifications(other.state)[0]!;
        other.clock('2026-12-02T09:00:02.000Z'); expect(other.runtime.recoverNotificationLeases(other.state)).toBe(1); expect(other.runtime.completeNotification(other.state, claim, { accepted: true, deliveryRef: 'late' })).toBe(false); expect(Object.values(other.state.notificationOutbox)[0]!.state).toBe('held');
    });
    it('timeout/revocation cannot be called delivered; retries are bounded and do not run business tasks', async () => {
        let calls = 0; const f = runtimeFixture([], async () => { calls++; return { accepted: false, deliveryRef: 'no' }; }); f.healthy(); f.state.operations[randomUUID()] = { status: 'result_unknown', created_at: now }; f.runtime.sample(f.state);
        for (let i = 0; i < 3; i++) { f.clock('2026-12-02T09:00:0' + (i * 2) + '.000Z'); await f.runtime.flushNotifications(f.store); }
        expect(calls).toBe(3); expect(Object.values(f.state.notificationOutbox)[0]!.state).toBe('held'); expect(Object.values(f.state.operations)[0]!.status).toBe('result_unknown');
        const noAuth = runtimeFixture([], async () => { throw Error('CANARY'); }); noAuth.healthy(); noAuth.state.operations[randomUUID()] = { status: 'result_unknown', created_at: now }; noAuth.runtime.sample(noAuth.state); noAuth.state.users[noAuth.owner.id]!.status = 'suspended'; expect(noAuth.runtime.claimNotifications(noAuth.state)).toEqual([]); expect(Object.values(noAuth.state.notificationOutbox)[0]!.state).toBe('held');
    });
});

describe('W59/W62 readonly recovery and layered evidence checks', () => {
    it('restore preview computes actual artifact SHA/size and never writes or restores even when ready for an authorized drill', async () => {
        const root = await mkdtemp(join(tmpdir(), 'anygrok-observability-'));
        try {
            const state = createInitialState({ demo: true, now }), payloads = ['business_database', 'native_database', 'config', 'secrets', 'evidence', 'responsibilities'] as const;
            const artifacts = [], index = [];
            for (const [position, domain] of payloads.entries()) { const bytes = Buffer.from('ENCRYPTED-SYNTHETIC-ONLY:' + domain), file = domain + '.bin'; await writeFile(join(root, file), bytes);
                artifacts.push({ domain, artifactId: domain, sha256: 'sha256:' + createHash('sha256').update(bytes).digest('hex'), bytes: bytes.byteLength, snapshotId: 'local-snapshot-' + domain, lsn: domain === 'business_database' ? '0/123AB' : null, encryptedKeyRef: 'reference-only-no-key', version: 'test-v1', faultDomain: position % 2 ? 'synthetic-independent' : 'synthetic-primary' });
                index.push({ artifactId: domain, file, snapshotId: 'local-snapshot-' + domain, lsn: domain === 'business_database' ? '0/123AB' : null, version: 'test-v1' });
            }
            const manifest = createBackupManifest({ backupSetId: randomUUID(), createdAt: now, maintenanceBarrierRef: 'synthetic-maintenance', binaryDigest: digest({}), configVersion: 'synthetic-config-v1', secretVersions: ['ref-v1-no-secret'], auditAnchor: auditArchiveAnchor(state), artifacts, responsibilityDigest: responsibilityDigest(state), retentionPolicyRef: 'synthetic-retention-ref', backupActorRef: 'backup-custodian', restoreActorRef: 'restore-custodian', keyCustodianRef: 'key-custodian' });
            const manifestPath = join(root, 'manifest.json'), statePath = join(root, 'state.json'), artifactIndexPath = join(root, 'index.json'); await writeFile(manifestPath, JSON.stringify(manifest)); await writeFile(statePath, JSON.stringify(state)); await writeFile(artifactIndexPath, JSON.stringify(index));
            const before = await readFile(statePath), args = { manifestPath, statePath, artifactIndexPath, artifactRoot: root };
            const result = await inspectRestorePlan(args); expect(result).toMatchObject({ mode: 'read_only', restoration_attempted: false, status: 'ready_for_authorized_drill', byte_checks: 'matched_selected_local_artifacts' }); expect(result.externalChecksPending).toContain('NATIVE_DATABASE_SNAPSHOT_AUTHORITY'); expect(await readFile(statePath)).toEqual(before);
            const cli = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/observability-restore-plan.mjs', '--manifest', manifestPath, '--state', statePath, '--artifact-index', artifactIndexPath, '--artifact-root', root], { encoding: 'utf8', timeout: 10000 });
            expect(cli.status).toBe(0); expect(JSON.parse(cli.stdout)).toMatchObject({ status: 'ready_for_authorized_drill', restoration_attempted: false });
            await writeFile(join(root, 'business_database.bin'), 'TAMPERED'); expect(await inspectRestorePlan(args)).toMatchObject({ status: 'held', byte_checks: 'mismatch_or_incomplete' });
            await writeFile(artifactIndexPath, JSON.stringify([{ ...index[0], file: '../outside-file' }])); await expect(inspectRestorePlan(args)).rejects.toThrow();
            expect(() => parseRestoreArguments(['--apply', 'true'])).toThrow('RESTORE_ARGUMENT_INVALID');
        } finally { await rm(root, { recursive: true, force: true }); }
    });
    it('synthetic evidence never promotes missing native/human cases to a claim PASS', () => {
        const specification = { schema_version: 'anygrok.observability-evidence.v1', claims: [{ gap_id: 'GAP-137', requirements: ['NFR-OPS-001'], required_cases: [{ case_id: 'synthetic-canary', layer: 'synthetic' }, { case_id: 'native-alert', layer: 'native_contract' }] }] };
        const run = { case_id: 'synthetic-canary', layer: 'synthetic', result: 'PASS', version: 'v0.5.0', environment: 'synthetic', exit_code: 0, observed: true, artifact_sha256: digest({}), command: 'local-test' };
        const result = buildObservabilityEvidenceReport(specification, [run]); expect(result.claims[0].result).toBe('NOT_RUN'); expect(result.external_authorization_inferred).toBe(false);
        expect(() => buildObservabilityEvidenceReport(specification, [{ ...run, observed: false }])).toThrow('EVIDENCE_PASS_UNPROVEN');
        expect(() => buildObservabilityEvidenceReport(specification, [{ ...run, result: 'NOT_APPLICABLE' }])).toThrow('EVIDENCE_NA_UNAPPROVED');
        expect(() => buildObservabilityEvidenceReport(specification, [run, run])).toThrow('DUPLICATE_EVIDENCE_CASE');
    });
});

