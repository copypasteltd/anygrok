import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { randomUUID, createHash } from 'node:crypto';
import { createInitialState, createDemoUser } from './state.js';
import { Context } from './context.js';
import { canonical, digest, object, str } from './utils.js';
import { queryProjections, approvedQueryPolicy, projectUsageObservation } from './query-projections.js';
import { exportService, generateExport, getExportDownload, cleanupExpiredExports, csvCell } from './export-service.js';
import { cleanupQuerySnapshots, snapshotPage } from './pagination.js';
import { requestApproval, decideApproval } from './evidence-registry.js';
import { schemas } from '../../contracts/src/schemas.js';
import type { Actor, DomainRecord, EngineDependencies, User } from './types.js';
const now = '2026-12-02T12:00:00.000Z';
const start = '2026-12-01T00:00:00.000Z', end = '2026-12-02T00:00:00.000Z';
function fixture(native = false) {
    let clock = now;
    const state = createInitialState({ demo: true, now: start });
    const alice = createDemoUser(state, { name: 'Alice', subject: randomUUID() }, start);
    const bob = createDemoUser(state, { name: 'Bob', subject: randomUUID(), role: 'supplier' }, start);
    const auditor = createDemoUser(state, { name: 'Auditor', subject: randomUUID(), role: 'operator' }, start);
    const reviewer = createDemoUser(state, { name: 'Reviewer', subject: randomUUID(), role: 'operator' }, start);
    auditor.roles = ['auditor']; reviewer.roles = ['config_reviewer'];
    const deps: EngineDependencies = { now: () => clock, id: randomUUID, demo: !native, cursorKey: 'local-synthetic-cursor-key-only-0123456789', environment: 'local-test' };
    const actor = (user: User, audience: 'app' | 'ops' = 'app'): Actor => ({ userId: user.id, roles: [...user.roles], audience });
    const context = (user = alice, query: Record<string, unknown> = {}, body: unknown = {}, params: Record<string, string> = {}, audience: 'app' | 'ops' = 'app') => new Context(state, deps, actor(user, audience), { params, query, body, headers: {} });
    const add = (user = alice, changes: DomainRecord = {}): DomainRecord => {
        const id = randomUUID();
        const row: DomainRecord = { observation_id: id, consumer_id: user.consumerId, user_id: user.id, key_ref_id: null, model_id: null, state: 'held',
            occurred_at: '2026-12-01T12:00:00.000Z', observed_at: '2026-12-01T12:30:00.000Z', measurement: { status: 'partial', source: 'native_usage_log', input_tokens: '10', output_tokens: null, cache_read_tokens: null, cache_write_tokens: null, unknown_reason: 'NOT_MEASURED' },
            source_cost: null, debit_receipt: null, pricing_version_id: null, financial_posted: false, eligibility: 'held_pending_verification', reason_codes: ['USAGE_NOT_DEBIT_RECEIPT'], request_ref: null, attempt_coverage: 'not_complete', ...changes };
        state.usage[id] = row; return row;
    };
    const list = (query: Record<string, unknown> = {}, user = alice) => queryProjections(context(user, query), 'listUsage')!;
    const summary = (query: Record<string, unknown> = {}, user = alice) => queryProjections(context(user, query), 'getUsageSummary')!;
    const createExport = (body: DomainRecord = {}, user = alice, op = 'createUsageExport', params: Record<string, string> = {}, audience: 'app' | 'ops' = 'app') => {
        const accepted = exportService(context(user, {}, { format: 'csv', window_start: start, window_end: end, projection: 'consumer', ...body }, params, audience), op)!;
        return state.exports[str(object(object(accepted.body).operation), 'subject_id')]!;
    };
    function policy(payloadChanges: DomainRecord = {}) {
        const id = randomUUID(), payload: DomainRecord = { timezone: 'UTC', default_window_ms: 7 * 86400000, max_window_ms: 31 * 86400000, snapshot_ttl_ms: 900000, max_export_rows: 10000, max_export_bytes: 8388608, ...payloadChanges };
        const config: DomainRecord = { config_id: id, kind: 'query_policy', state: 'active', payload, payload_digest: digest(payload), approval_ids: [], created_by: alice.id };
        state.configs[id] = config;
        const approval = requestApproval(state, actor(alice), { action: 'activateConfig', subject_id: id, target_digest: digest(payload), expires_at: '2026-12-03T00:00:00.000Z', evidence_refs: [] }, deps);
        decideApproval(state, actor(reviewer, 'ops'), str(approval, 'approval_id'), { decision: 'approve', reason_code: 'LOCAL_SYNTHETIC_POLICY_TEST_ONLY', expected_digest: digest(payload), permission: 'config:approve' }, deps);
        config.approval_ids = [approval.approval_id!];
        state.gates.query_policy = { policy_ref: id, expires_at: '2026-12-03T00:00:00.000Z' }; return { config, approval, payload };
    }
    if (native) { policy(); state.demo = false; }
    return { state, deps, alice, bob, auditor, reviewer, context, actor, add, list, summary, createExport, policy, clock: (value: string) => { clock = value; } };
}
function body(result: { body: unknown }): DomainRecord { return object(result.body); }
function items(result: { body: unknown }): DomainRecord[] { return body(result).items as DomainRecord[]; }
function totals(result: { body: unknown }): DomainRecord[] { return body(result).totals as DomainRecord[]; }
function cost(amount: string, currency = randomUUID(), scale = randomUUID()): DomainRecord { return { amount, currency_config_id: currency, monetary_scale_version_id: scale }; }
function parseCsv(text: string): string[][] {
    const rows: string[][] = [], row: string[] = []; let field = '', quoted = false;
    for (let i = 0; i < text.length; i++) { const char = text[i]!;
        if (char === '"') { if (quoted && text[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
        else if (char === ',' && !quoted) { row.push(field); field = ''; }
        else if (char === '\r' && text[i + 1] === '\n' && !quoted) { row.push(field); rows.push([...row]); row.length = 0; field = ''; i++; }
        else field += char;
    }
    expect(quoted).toBe(false); return rows;
}
describe('W20/W21/W57 signed immutable query snapshots', () => {
    it.each([null, 0, 101, 200, -1, 1.5, '', '01', '1e2', [], {}])('rejects noncontract limit %j', limit => { const f = fixture(); expect(() => f.list({ limit })).toThrow('INVALID_PAGINATION'); });
    it('binds owner, audience, filter, path, schema and signed offset', () => {
        const f = fixture(); for (let i = 0; i < 3; i++) f.add();
        const first = f.list({ limit: 1 }), cursor = object(body(first).page).next_cursor!;
        expect(typeof cursor).toBe('string'); expect(String(cursor)).not.toMatch(/^v1:/);
        expect(() => f.list({ cursor, limit: 1, model_id: randomUUID() })).toThrow('CURSOR_SCOPE_MISMATCH');
        expect(() => f.list({ cursor, limit: 1 }, f.bob)).toThrow('NOT_FOUND');
        const altered = String(cursor).slice(0, -1) + (String(cursor).endsWith('a') ? 'b' : 'a');
        expect(() => f.list({ cursor: altered })).toThrow('INVALID_CURSOR');
        const input = { params: {}, query: { cursor }, body: {}, headers: {} };
        expect(() => snapshotPage({ state: f.state, deps: f.deps, actor: f.actor(f.alice, 'ops'), input, schema: 'UsageObservation', scope: 'consumer_usage', rows: [] })).toThrow('NOT_FOUND');
    });
    it('does not recalculate global offsets/default windows after clock, insertion, removal or mutation', () => {
        const f = fixture(), original = [f.add(), f.add(), f.add()];
        const first = f.list({ limit: 1 }), seen = items(first).map(r => r.observation_id);
        const snapshotAt = object(body(first).page).snapshot_at;
        let cursor = object(body(first).page).next_cursor;
        for (const row of original) delete f.state.usage[str(row, 'observation_id')];
        f.add(f.alice, { observed_at: '2026-12-02T12:03:00.000Z' }); f.clock('2026-12-02T12:05:00.000Z');
        while (cursor) { const next = f.list({ cursor, limit: 1 }); seen.push(...items(next).map(r => r.observation_id)); expect(object(body(next).page).snapshot_at).toBe(snapshotAt); cursor = object(body(next).page).next_cursor; }
        expect([...seen].sort()).toEqual(original.map(r => r.observation_id).sort());
        expect(new Set(seen).size).toBe(3);
    });
    it('survives JSON state hydration with the stable server key and contains no signing secret', () => {
        const f = fixture(); f.add(); f.add(); const first = f.list({ limit: 1 });
        expect(canonical(f.state)).not.toContain(f.deps.cursorKey);
        const cloned = JSON.parse(JSON.stringify(f.state));
        const c = new Context(cloned, f.deps, f.actor(f.alice), { query: { cursor: object(body(first).page).next_cursor }, params: {}, body: {}, headers: {} });
        expect(items(queryProjections(c, 'listUsage')!)).toHaveLength(1);
        expect(() => f.list({ cursor: 'v1:1' })).toThrow('INVALID_CURSOR');
        expect(() => f.list({ model_id: undefined })).toThrow('NON_JSON_VALUE');
    });
    it('rejects expiry, policy/permission changes and snapshot tampering without silently resnapshotting', () => {
        const f = fixture(); f.add(); f.add(); const a = f.list({ limit: 1 });
        const id = a.headers!['X-Query-Snapshot']!, cursor = object(body(a).page).next_cursor;
        f.state.querySnapshots[id]!.metadata = { evil: true };
        expect(() => f.list({ cursor })).toThrow('SNAPSHOT_INTEGRITY_FAILED');
        f.state.querySnapshots[id]!.metadata = {}; f.state.querySnapshots[id]!.metadata_digest = digest({});
        f.alice.roles = ['registered']; expect(() => f.list({ cursor })).toThrow('FORBIDDEN'); f.alice.roles = ['consumer'];
        f.clock('2026-12-02T12:16:00.000Z'); expect(() => f.list({ cursor })).toThrow('SNAPSHOT_EXPIRED');
        expect(cleanupQuerySnapshots(f.state, f.deps.now())).toBe(1);
    });
    it('requires native signing keys and approved immutable query policies', () => {
        const f = fixture(true); f.add(); expect(items(f.list())).toHaveLength(1);
        f.deps.cursorKey = undefined; expect(() => f.list()).toThrow('CURSOR_KEY_UNAVAILABLE'); f.deps.cursorKey = 'short'; expect(() => f.list()).toThrow('CURSOR_KEY_UNAVAILABLE');
        f.deps.cursorKey = '012345678901234567890123456789012345';
        const ref = str(f.state.gates.query_policy!, 'policy_ref'); f.state.configs[ref]!.approval_ids = [];
        expect(() => f.list()).toThrow('APPROVAL_REQUIRED');
        delete f.state.gates.query_policy; expect(() => approvedQueryPolicy(f.state, f.deps)).toThrow('QUERY_POLICY_UNAVAILABLE');
    });
});
describe('additional canonical-boundary regressions', () => {
    it('Context.page is backward compatible, snapshots canonical public rows and rejects cross-schema/path/environment reuse', () => {
        const f = fixture();
        const raw = [{ key_ref_id: 'b', created_at: start, name: 'b', user_id: f.alice.id }, { key_ref_id: 'a', created_at: start, name: 'a', user_id: f.alice.id }];
        const page = f.context(f.alice, { limit: 1 }).page('KeyRef', raw), cursor = object(body(page).page).next_cursor;
        expect(items(page)[0]!.key_ref_id).toBe('a'); expect(items(page)[0]!.user_id).toBeUndefined();
        expect(() => f.context(f.alice, { cursor }, {}, { id: randomUUID() }).page('KeyRef', raw)).toThrow('CURSOR_SCOPE_MISMATCH');
        expect(() => f.context(f.alice, { cursor }).page('Session', raw)).toThrow('CURSOR_SCOPE_MISMATCH');
        f.deps.environment = 'other'; expect(() => f.context(f.alice, { cursor }).page('KeyRef', raw)).toThrow('CURSOR_SCOPE_MISMATCH');
    });
    it('state owner/namespace changes invalidate old cursors and do not enable forged consumer mappings', () => {
        const f = fixture(); f.add(); f.add(); const cursor = object(body(f.list({ limit: 1 })).page).next_cursor;
        f.state.consumers[f.alice.consumerId!]!.native_epoch = '2'; expect(() => f.list({ cursor })).toThrow('SNAPSHOT_SCOPE_CHANGED');
        f.alice.consumerId = f.bob.consumerId; expect(() => f.list()).toThrow('CONSUMER_NOT_READY');
    });
    it('snapshot export exactly reuses frozen detail selection and rejects filter widening', () => {
        const f = fixture(), model = randomUUID(); f.add(f.alice, { model_id: model });
        const page = f.list({ window_start: start, window_end: end, model_id: model });
        const id = page.headers!['X-Query-Snapshot']!; f.state.usage = {};
        const task = f.createExport({ snapshot_id: id, model_ids: [model], format: 'jsonl' });
        expect(generateExport(f.state, str(task, 'export_id'), f.deps).state).toBe('ready'); expect(task.row_count).toBe('1');
        expect(() => f.createExport({ snapshot_id: id })).toThrow('EXPORT_SNAPSHOT_SCOPE_MISMATCH');
        expect(() => f.createExport({ snapshot_id: id, model_ids: [model] }, f.bob)).toThrow('NOT_FOUND');
    });
    it('snapshot membership survives arbitrary insertions and deletions in between pages', () => fc.assert(fc.property(fc.integer({ min: 1, max: 45 }), fc.integer({ min: 1, max: 10 }), (length, limit) => {
        const f = fixture(); const ids = Array.from({ length }, () => f.add().observation_id);
        const first = f.list({ limit }), collected = items(first).map(r => r.observation_id); let cursor = object(body(first).page).next_cursor;
        f.state.usage = {}; for (let i = 0; i < 4; i++) f.add();
        while (cursor) { const next = f.list({ cursor, limit }); collected.push(...items(next).map(r => r.observation_id)); cursor = object(body(next).page).next_cursor; }
        expect(collected.length).toBe(ids.length); expect(new Set(collected)).toEqual(new Set(ids));
    }), { numRuns: 80 }));
});
describe('W20/W23 scoped filters, privacy and exact Money buckets', () => {
    it('applies UTC half-open windows and all server-side filters before pagination', () => {
        const f = fixture(), key = randomUUID(), model = randomUUID(); f.state.keys[key] = { key_ref_id: key, consumer_id: f.alice.consumerId, user_id: f.alice.id, alias: 'alias' };
        const good = f.add(f.alice, { key_ref_id: key, model_id: model, state: 'reconciled', execution_status: 'failed', billing_status: 'pending_verification' });
        f.add(f.alice, { occurred_at: end }); f.add(f.alice, { occurred_at: '2026-11-30T23:59:59.999Z' }); f.add(f.bob, { key_ref_id: key, model_id: model });
        const result = f.list({ window_start: start, window_end: end, key_ref_id: key, key_alias: 'alias', model_id: model, state: 'reconciled', measurement_status: 'partial', source_status: 'reconciled', execution_status: 'unknown', billing_status: 'source_only', limit: 1 });
        expect(items(result).map(r => r.observation_id)).toEqual([good.observation_id]);
        // Source-only cached flags are deliberately not execution/debit authority.
        expect(items(result)[0]).toMatchObject({ execution_status: 'unknown', billing_status: 'source_only', debit_receipt: null });
        expect(items(f.list({ window_start: start, window_end: end, execution_status: 'failed' }))).toEqual([]);
        expect(object(body(result).coverage).as_of).toBe(good.observed_at); expect(object(body(result).coverage).complete_for_declared_window).toBe(false);
        const otherKey = randomUUID(); f.state.keys[otherKey] = { user_id: f.bob.id, consumer_id: f.bob.consumerId };
        expect(() => f.list({ key_ref_id: otherKey })).toThrow('NOT_FOUND');
        expect(() => f.list({ window_start: start })).toThrow('WINDOW_REQUIRED');
        expect(() => f.list({ window_start: '2026-12-01', window_end: end })).toThrow('INVALID_TIMESTAMP');
        expect(() => f.list({ window_start: start, window_end: start })).toThrow('INVALID_QUERY_WINDOW');
        expect(() => f.list({ window_start: '2026-01-01T00:00:00Z', window_end: end })).toThrow('INVALID_QUERY_WINDOW');
        expect(() => f.list({ arbitrary: 'unapproved' })).toThrow('INVALID_QUERY_FILTER');
    });
    it('preserves currencies/scales, null unknowns and marks known amounts as a subtotal', () => {
        const f = fixture(), currency = randomUUID(), scale = randomUUID();
        f.add(f.alice, { source_cost: cost('0.1', currency, scale), measurement: { status: 'complete', source: 'native_usage_log' } });
        f.add(f.alice, { source_cost: cost('0.2', currency, scale), measurement: { status: 'complete', source: 'native_usage_log' } });
        f.add(f.alice, { source_cost: cost('9', currency, randomUUID()) }); f.add(f.alice, { source_cost: cost('7', randomUUID(), scale) }); f.add();
        const summary = f.summary({ window_start: start, window_end: end }), buckets = totals(summary);
        expect(buckets).toHaveLength(4);
        expect(buckets.find(row => object(row.source_cost ?? {}).amount === '0.3')).toMatchObject({ measurement_status: 'partial', count: '2', source_cost: { currency_config_id: currency, monetary_scale_version_id: scale }, proven_posted_amount: null });
        expect(buckets.find(row => row.source_cost === null)).toEqual({ measurement_status: 'unknown', count: '1', source_cost: null, proven_posted_amount: null });
        expect(object(body(summary).coverage).gaps).toContain('KNOWN_SOURCE_COST_SUBTOTAL_ONLY');
        const onlyUnknown = fixture(); onlyUnknown.add(); expect(totals(onlyUnknown.summary())[0]!.source_cost).toBeNull();
        expect(totals(f.summary({ window_start: end, window_end: '2026-12-03T00:00:00Z' }))).toEqual([]);
    });
    it('rebuilds totals from the same immutable detail snapshot after source state changes', () => {
        const f = fixture(), m = cost('3.1'); f.add(f.alice, { source_cost: m }); f.add(f.alice, { source_cost: m });
        const page = f.list({ limit: 1 }), snapshot_id = page.headers!['X-Query-Snapshot']; f.state.usage = {}; f.add(f.alice, { source_cost: cost('100') });
        const summary = f.summary({ snapshot_id }); expect(totals(summary)).toHaveLength(1); expect(object(totals(summary)[0]!.source_cost).amount).toBe('6.2');
        expect(object(body(summary).coverage).as_of).toBe('2026-12-01T12:30:00.000Z');
    });
    it('owned detail remains accessible when original occurrence time is unknown and other owners stay hidden', () => {
        const f = fixture(), row = f.add(f.alice, { occurred_at: null });
        expect(body(queryProjections(f.context(f.alice, {}, {}, { id: str(row, 'observation_id') }), 'getUsageDetail')!).occurred_at).toBeNull();
        expect(() => queryProjections(f.context(f.bob, {}, {}, { id: str(row, 'observation_id') }), 'getUsageDetail')).toThrow('NOT_FOUND');
    });
    it('projects nested whitelists and does not turn receipt existence or posted booleans into proof', () => {
        const f = fixture(); const row = f.add(f.alice, { secret: 'NEVER_EXPORT', measurement: { status: 'partial', source: 'native_usage_log', token: 'NESTED_SECRET' }, source_cost: { ...cost('2'), password: 'MONEY_SECRET' }, financial_posted: true });
        const output = projectUsageObservation(row); expect(canonical(output)).not.toMatch(/NEVER_EXPORT|NESTED_SECRET|MONEY_SECRET/); expect(output.debit_receipt).toBeNull();
        expect(output.execution_status).toBe('unknown'); expect(output.billing_status).toBe('unknown'); expect(output.latency_ms).toBeNull();
        expect(totals(f.summary())[0]!.proven_posted_amount).toBeNull();
        expect(() => projectUsageObservation({ ...row, state: 'unrecognized' })).toThrow('INVALID_SOURCE_STATE');
    });
    it('supplier scope uses historical epochs and opaque owner-bound references without buyer identifiers', () => {
        const f = fixture(), resource = randomUUID(); f.state.supplies[resource] = { resource_id: resource, user_id: f.bob.id, supplier_id: f.bob.supplierId, binding_epoch: '2' };
        f.state.bindingEpochs[resource + '/1'] = { resource_id: resource, binding_epoch: '1', user_id: f.alice.id, supplier_id: null };
        f.state.bindingEpochs[resource + '/2'] = { resource_id: resource, binding_epoch: '2', user_id: f.bob.id, supplier_id: f.bob.supplierId };
        f.add(f.alice, { resource_id: resource, binding_epoch: '1' }); const good = f.add(f.alice, { resource_id: resource, binding_epoch: '2', request_ref: 'BUYER_REQUEST', prompt: 'SECRET_PROMPT', source_cost: cost('1') });
        const result = queryProjections(f.context(f.bob, {}, {}, { id: resource }), 'listSupplyUsage')!;
        expect(items(result)).toHaveLength(1); expect(items(result)[0]!.contribution_ref).toMatch(/^[a-f0-9-]{36}$/); expect(items(result)[0]!.contribution_ref).not.toBe(good.observation_id);
        expect(canonical(result.body)).not.toMatch(/BUYER_REQUEST|SECRET_PROMPT|consumer_id|key_ref_id|source_cost/);
        expect(() => queryProjections(f.context(f.bob, { key_alias: 'probe' }, {}, { id: resource }), 'listSupplyUsage')).toThrow('FILTER_NOT_AVAILABLE_FOR_PROJECTION');
        expect(() => queryProjections(f.context(f.alice, {}, {}, { id: resource }), 'listSupplyUsage')).toThrow();
    });
});
describe('W24/W25 frozen, authorized real exports', () => {
    it.each(['csv', 'jsonl'])('creates native local %s with correct bytes, range, MIME, digest and no remote receipt claim', format => {
        const f = fixture(true), model = randomUUID(); f.add(f.alice, { model_id: model, request_ref: 'RAW_REQUEST_MUST_NOT_EXPORT', error_class: '=SUM(1,2) "quoted"\nrow' });
        f.add(f.alice, { occurred_at: end, model_id: model }); f.add(f.alice, { model_id: randomUUID() }); f.add(f.bob, { model_id: model });
        const row = f.createExport({ format, model_ids: [model], state_filter: ['held'] });
        f.state.usage = {}; f.add(f.alice, { model_id: model, request_ref: 'LATE_NOT_IN_SNAPSHOT' });
        expect(generateExport(f.state, str(row, 'export_id'), f.deps).state).toBe('ready');
        const output = getExportDownload(f.context(f.alice, {}, {}, { id: str(row, 'export_id') })), text = String(output.body);
        expect(output.headers!['Content-Type']).toBe(format === 'csv' ? 'text/csv; charset=utf-8' : 'application/x-ndjson; charset=utf-8');
        expect(text).not.toContain('RAW_REQUEST_MUST_NOT_EXPORT'); expect(text).not.toContain('LATE_NOT_IN_SNAPSHOT'); expect(output.headers!['X-Export-Row-Count']).toBe('1'); expect(output.headers!['X-Export-Complete']).toBe('false');
        expect(row.content_digest).toBe('sha256:' + createHash('sha256').update(text).digest('hex'));
        if (format === 'csv') { const parsed = parseCsv(text); expect(parsed).toHaveLength(2); expect(parsed[0]).toContain('snapshot_digest'); expect(parsed[1]).toContain("'=SUM(1,2) \"quoted\"\nrow".replaceAll('\\"','"')); }
        else { const parsed = text.trimEnd().split('\n').map(line => JSON.parse(line)); expect(parsed).toHaveLength(1); expect(parsed[0]._export.row_count).toBe('1'); }
        expect(f.state.operations[str(row, 'operation_id')]!.remote_effect).toBe('not_sent');
        expect(() => getExportDownload(f.context(f.bob, {}, {}, { id: str(row, 'export_id') }))).toThrow('NOT_FOUND');
        const again = generateExport(f.state, str(row, 'export_id'), f.deps); expect(again.content_digest).toBe(row.content_digest);
    });
    it('CSV quoted roundtrip and formula escaping hold over arbitrary text', () => fc.assert(fc.property(fc.string({ maxLength: 250 }), value => {
        const decoded = parseCsv(csvCell(value) + '\r\n')[0]![0]!;
        expect(decoded === value || decoded === "'" + value).toBe(true);
        if (/^[\s\x00-\x1f]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value)) expect(decoded).toBe("'" + value);
    }), { numRuns: 200 }));
    it.each(['=A1', '+1+2', '-2', '@SUM(1)', '\t=CMD()', '\n@SUM(1)', '  =x', 'line,"quote"'])('safely escapes spreadsheet cell %j', value => {
        const parsed = parseCsv(csvCell(value) + '\r\n')[0]![0]!; expect(parsed).toBe(value === 'line,"quote"' ? value : "'" + value);
    });
    it('freezes format/projection/filter/snapshot and fails on tampering, size excess or unsupported filters', () => {
        const f = fixture(); f.add(); const row = f.createExport(); row.format = 'jsonl'; expect(generateExport(f.state, str(row, 'export_id'), f.deps).state).toBe('failed'); expect(row.error_code).toBe('EXPORT_SCOPE_CHANGED');
        expect(() => f.createExport({ projection: 'audit' })).toThrow('EXPORT_PROJECTION_MISMATCH');
        expect(() => f.createExport({ model_ids: 'not-array' })).toThrow('INVALID_EXPORT_FILTER');
        expect(() => f.createExport({ format: 'xlsx' })).toThrow('INVALID_EXPORT_FORMAT');
        expect(() => f.createExport({ arbitrary: 'unapproved' })).toThrow('INVALID_EXPORT_FILTER');
        const large = fixture(); large.policy({ max_export_rows: 1 }); large.add(); large.add(); expect(() => large.createExport()).toThrow('EXPORT_TOO_LARGE');
        const bytes = fixture(); bytes.policy({ max_export_bytes: 1500 }); bytes.add(bytes.alice, { reason_codes: Array.from({ length: 5 }, (_, i) => 'SOURCE_GAP_' + i + '_' + 'X'.repeat(80)) }); const task = bytes.createExport(); expect(generateExport(bytes.state, str(task, 'export_id'), bytes.deps).state).toBe('failed'); expect(task.error_code).toBe('EXPORT_TOO_LARGE');
    });
    it('export status and operation outputs stay inside the strict existing schemas across success/failure/hold', () => {
        const f = fixture(); f.add();
        const ready = f.createExport(); expect(() => schemas.Export.parse(generateExport(f.state, str(ready, 'export_id'), f.deps))).not.toThrow();
        expect(() => schemas.Operation.parse(f.context().project('Operation', f.state.operations[str(ready, 'operation_id')]!))).not.toThrow();
        const failed = f.createExport(); failed.format = 'jsonl'; generateExport(f.state, str(failed, 'export_id'), f.deps);
        expect(() => schemas.Export.parse(f.context().project('Export', failed))).not.toThrow();
        expect(() => schemas.Operation.parse(f.context().project('Operation', f.state.operations[str(failed, 'operation_id')]!))).not.toThrow();
        const held = f.createExport(); f.alice.status = 'suspended'; generateExport(f.state, str(held, 'export_id'), f.deps);
        expect(() => schemas.Export.parse(f.context().project('Export', held))).not.toThrow();
        expect(() => schemas.Operation.parse(f.context().project('Operation', f.state.operations[str(held, 'operation_id')]!))).not.toThrow();
    });
    it('rejects stale digest/content, destroys expired artifacts and keeps export state truthful', () => {
        const f = fixture(); f.add(); const row = f.createExport(); generateExport(f.state, str(row, 'export_id'), f.deps);
        const original = row.content; row.content = String(original) + 'MUTATION'; expect(() => getExportDownload(f.context(f.alice, {}, {}, { id: str(row, 'export_id') }))).toThrow('EXPORT_CONTENT_CHANGED'); row.content = original;
        f.clock('2026-12-02T12:16:00Z'); expect(cleanupExpiredExports(f.state, f.deps)).toBe(1); expect(row.state).toBe('expired'); expect(row.content).toBeNull(); expect(row.snapshot_rows).toEqual([]);
        expect(() => getExportDownload(f.context(f.alice, {}, {}, { id: str(row, 'export_id') }))).toThrow('EXPORT_EXPIRED');
    });
    it('revocation of just audit:export prevents old download and queued generation', () => {
        const f = fixture(); f.auditor.roles = ['operator']; const grantId = randomUUID(); f.state.roleGrants[grantId] = { subject_id: f.auditor.id, audience: 'ops', permissions: ['audit:read', 'audit:export'], status: 'active', expires_at: '2026-12-03T00:00:00Z' };
        f.state.audit.push({ audit_id: randomUUID(), actor_ref: f.auditor.id, action: 'test', target_type: 'test', target_id: randomUUID(), occurred_at: '2026-12-01T12:00:00Z', outcome: 'accepted', before_digest: null, after_digest: digest({}), evidence_refs: [] });
        const ready = f.createExport({ projection: 'audit' }, f.auditor, 'exportAudit', {}, 'ops'); generateExport(f.state, str(ready, 'export_id'), f.deps);
        const queued = f.createExport({ projection: 'audit' }, f.auditor, 'exportAudit', {}, 'ops'); f.state.roleGrants[grantId]!.permissions = ['audit:read'];
        expect(() => getExportDownload(f.context(f.auditor, {}, {}, { id: str(ready, 'export_id') }, 'ops'))).toThrow('FORBIDDEN');
        expect(generateExport(f.state, str(queued, 'export_id'), f.deps).state).toBe('held'); expect(queued.content).toBeNull();
    });
    it('a revoked originating session stops a queued export without using credentials', () => {
        const f = fixture(); f.add(); const sid = randomUUID(); f.state.sessions[sid] = { sessionId: sid, userId: f.alice.id, audience: 'app', expiresAt: '2026-12-03T00:00:00Z', revokedAt: null };
        const actor = { ...f.actor(f.alice), sessionId: sid }; const c = new Context(f.state, f.deps, actor, { params: {}, query: {}, body: { format: 'csv', window_start: start, window_end: end, projection: 'consumer' }, headers: {} });
        exportService(c, 'createUsageExport'); const row = Object.values(f.state.exports)[0]!; f.state.sessions[sid]!.revokedAt = now;
        expect(generateExport(f.state, str(row, 'export_id'), f.deps).state).toBe('held'); expect(row.error_code).toBe('EXPORT_SESSION_REVOKED');
    });
    it('statement export cannot include another period, another supplier, or partial un-timestamped lines', () => {
        const f = fixture(), one = randomUUID(), two = randomUUID();
        f.state.settlements[one] = { settlement_id: one, supplier_ids: [f.bob.supplierId!], period_start: start, period_end: end, published_at: end, evidence_watermark: 'local-statement' };
        f.state.settlements[two] = { settlement_id: two, supplier_ids: [f.bob.supplierId!], period_start: end, period_end: '2026-12-03T00:00:00.000Z', published_at: end };
        const a = randomUUID(); f.state.settlementLines[a] = { settlement_line_id: a, settlement_id: one, supplier_id: f.bob.supplierId, user_id: f.bob.id, amount: cost('2'), earning_id: randomUUID(), adjustment_id: null, resource_id: randomUUID(), binding_epoch: '1', evidence_refs: [] };
        const b = randomUUID(); f.state.settlementLines[b] = { ...f.state.settlementLines[a]!, settlement_line_id: b, settlement_id: two };
        const task = f.createExport({ projection: 'settlement', format: 'jsonl' }, f.bob, 'exportSettlement', { id: one }); generateExport(f.state, str(task, 'export_id'), f.deps);
        const output = String(getExportDownload(f.context(f.bob, {}, {}, { id: str(task, 'export_id') })).body); expect(output).toContain(a); expect(output).not.toContain(b);
        expect(() => f.createExport({ projection: 'settlement', window_start: '2026-12-01T01:00:00Z' }, f.bob, 'exportSettlement', { id: one })).toThrow('EXPORT_WINDOW_MUST_INCLUDE_STATEMENT');
    });
});
