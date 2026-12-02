import { createHash } from 'node:crypto';
import { Context } from './context.js';
import { assertPermission } from './access-control.js';
import type { Actor, DomainRecord, EngineDependencies, EngineResult, JsonValue, PlatformState } from './types.js';
import { PlatformError } from './types.js';
import { after, assert, bump, canonical, digest, fields, object, str, utc } from './utils.js';
import { approvedQueryPolicy, consumerUsageRows, projectUsageObservation, usageCoverage, usageFilter, type UsageFilter } from './query-projections.js';
import { snapshotAuthorization } from './pagination.js';
import { validateMoney } from './money.js';
import { featureFlagEnabled } from './config-runtime.js';

const publicExportFields = ['export_id', 'state', 'operation_id', 'projection', 'coverage', 'expires_at', 'content_digest', 'download_path', 'revision'];
const statementFields = ['settlement_line_id', 'settlement_id', 'earning_id', 'adjustment_id', 'resource_id', 'binding_epoch', 'amount', 'evidence_refs'];
const auditFields = ['audit_id', 'actor_ref', 'action', 'target_type', 'target_id', 'occurred_at', 'outcome', 'before_digest', 'after_digest', 'evidence_refs'];
const requestFields = ['format', 'window_start', 'window_end', 'model_ids', 'state_filter', 'projection', 'key_ref_id', 'key_alias', 'measurement_status', 'source_status', 'execution_status', 'billing_status', 'snapshot_id'];
const usageColumns = ['execution_status', 'billing_status', 'source_status', 'latency_ms', 'error_class', 'observation_id', 'consumer_id', 'key_ref_id', 'model_id', 'state', 'occurred_at', 'observed_at', 'measurement.status', 'measurement.source', 'measurement.input_tokens', 'measurement.output_tokens', 'measurement.cache_read_tokens', 'measurement.cache_write_tokens', 'measurement.unknown_reason', 'source_cost.amount', 'source_cost.currency_config_id', 'source_cost.monetary_scale_version_id', 'debit_receipt', 'pricing_version_id', 'financial_posted', 'eligibility', 'reason_codes', 'request_ref', 'attempt_coverage'];
const manifestColumns = ['export_id', 'projection', 'window_start', 'window_end', 'snapshot_at', 'snapshot_digest', 'row_count', 'complete_for_declared_window', 'coverage_gaps'];
function arrayFilter(value: JsonValue | undefined, allowed?: readonly string[]): string[] {
    if (value === undefined) return [];
    assert(Array.isArray(value) && value.length <= 100 && value.every(v => typeof v === 'string' && v.length > 0 && v.length <= 200 && (!allowed || allowed.includes(v))), 'INVALID_EXPORT_FILTER', 422);
    return [...new Set(value as string[])].sort();
}
function projectionFor(operationId: string): string { return operationId === 'createUsageExport' ? 'consumer_usage' : operationId === 'exportSettlement' ? 'supplier_statement' : 'ops_audit'; }
function requiredPermission(projection: JsonValue | undefined): string { return projection === 'consumer_usage' ? 'usage:export' : projection === 'supplier_statement' ? 'settlement:export' : 'audit:export'; }
function ownerActor(state: PlatformState, row: DomainRecord): Actor {
    const user = typeof row.user_id === 'string' ? state.users[row.user_id] : undefined;
    assert(user && user.status === 'active', 'EXPORT_OWNER_RESTRICTED', 403);
    assert(row.audience === 'app' || row.audience === 'ops', 'EXPORT_SCOPE_CHANGED', 409);
    return { userId: user.id, roles: [...user.roles], audience: row.audience };
}
function authorizeExport(state: PlatformState, row: DomainRecord, actor: Actor, now: string): void {
    assert(row.user_id === actor.userId && row.audience === actor.audience, 'NOT_FOUND', 404);
    const user = state.users[actor.userId];
    assert(user?.status === 'active', 'EXPORT_OWNER_RESTRICTED', 403);
    if (typeof row.session_id === 'string') {
        const session = state.sessions[row.session_id] ?? Object.values(state.sessions).find(s => s.sessionId === row.session_id);
        assert(session && (session.userId ?? session.user_id) === actor.userId && session.audience === actor.audience && !session.revokedAt && !session.revoked_at && typeof (session.expiresAt ?? session.expires_at) === 'string' && String(session.expiresAt ?? session.expires_at) > now, 'EXPORT_SESSION_REVOKED', 403);
    }
    assertPermission(state, actor, requiredPermission(row.projection), now, typeof row.settlement_id === 'string' ? row.settlement_id : undefined);
    assert(row.authorization_digest === snapshotAuthorization(state, actor, now), 'EXPORT_SCOPE_CHANGED', 403);
    const frozen = object(row.frozen);
    assert(row.scope_digest === digest(frozen), 'EXPORT_SCOPE_CHANGED', 409);
    assert(frozen.owner_id === actor.userId && frozen.audience === actor.audience && frozen.projection === row.projection && frozen.format === row.format, 'EXPORT_SCOPE_CHANGED', 409);
    if (row.projection === 'consumer_usage') {
        const consumerId = frozen.consumer_id;
        assert(user.consumerId === consumerId && typeof consumerId === 'string' && state.consumers[consumerId]?.user_id === user.id, 'EXPORT_SCOPE_CHANGED', 403);
    } else if (row.projection === 'supplier_statement') {
        const statement = typeof row.settlement_id === 'string' ? state.settlements[row.settlement_id] : undefined;
        assert(statement && Array.isArray(statement.supplier_ids) && statement.supplier_ids.includes(user.supplierId) && frozen.supplier_id === user.supplierId, 'EXPORT_SCOPE_CHANGED', 403);
        assert(frozen.statement_digest === digest(statement), 'EXPORT_STATEMENT_CHANGED', 409);
    }
}
function requestFilter(c: Context): UsageFilter {
    const q: Record<string, unknown> = { window_start: c.body.window_start, window_end: c.body.window_end };
    for (const name of ['key_ref_id', 'key_alias', 'measurement_status', 'source_status', 'execution_status', 'billing_status']) if (c.body[name] !== undefined) q[name] = c.body[name];
    const filter = usageFilter(c, q, true);
    filter.model_ids = arrayFilter(c.body.model_ids);
    filter.states = arrayFilter(c.body.state_filter, ['source_only', 'provisional', 'reconciled', 'held']);
    return filter;
}
function frozenRows(c: Context, projection: string, filter: UsageFilter): { rows: DomainRecord[]; coverage: DomainRecord; statement: DomainRecord | null } {
    if (projection === 'consumer_usage') {
        const rows = consumerUsageRows(c, filter);
        return { rows: rows.map(projectUsageObservation), coverage: usageCoverage(c, filter, rows), statement: null };
    }
    if (projection === 'supplier_statement') {
        assert(!filter.model_ids.length && !filter.states.length && filter.key_ref_id === null && filter.key_alias === null && filter.measurement_status === null && filter.source_status === null && filter.execution_status === null && filter.billing_status === null, 'FILTER_NOT_AVAILABLE_FOR_PROJECTION', 422);
        const supplier = c.supplier(), statement = c.state.settlements[c.input.params.id ?? ''];
        assert(statement && Array.isArray(statement.supplier_ids) && statement.supplier_ids.includes(supplier.supplier_id!), 'NOT_FOUND', 404);
        assert(typeof statement.period_start === 'string' && typeof statement.period_end === 'string' && statement.period_start < statement.period_end, 'EXPORT_STATEMENT_INVALID', 409);
        // Statement lines do not carry a reliable event time. Reject partial periods instead of inventing one.
        assert(filter.window_start <= utc(statement.period_start) && filter.window_end >= utc(statement.period_end), 'EXPORT_WINDOW_MUST_INCLUDE_STATEMENT', 422);
        const rows = Object.values(c.state.settlementLines).filter(line => line.settlement_id === statement.settlement_id && line.supplier_id === supplier.supplier_id && line.user_id === c.user.id)
            .map(line => ({ ...fields(line, statementFields), amount: { ...validateMoney(line.amount) } }));
        return { rows, coverage: { as_of: statement.published_at ?? statement.created_at ?? c.state.createdAt, source_watermark: statement.evidence_watermark ?? null,
            window_start: filter.window_start, window_end: filter.window_end, complete_for_declared_window: false, attempt_coverage: 'not_complete', debit_receipt_coverage: 'none', gaps: ['STATEMENT_LINES_ONLY_NOT_FULL_NATIVE_USAGE', 'ATTEMPT_COVERAGE_UNAVAILABLE'] }, statement };
    }
    assert(c.actor?.audience === 'ops', 'AUDIENCE_MISMATCH', 403);
    assertPermission(c.state, c.actor, 'audit:read', c.now);
    assert(!filter.model_ids.length && !filter.states.length && filter.key_ref_id === null && filter.key_alias === null && filter.measurement_status === null && filter.source_status === null && filter.execution_status === null && filter.billing_status === null, 'FILTER_NOT_AVAILABLE_FOR_PROJECTION', 422);
    const rows = c.state.audit.filter(row => typeof row.occurred_at === 'string' && utc(row.occurred_at) >= filter.window_start && utc(row.occurred_at) < filter.window_end).map(row => fields(row, auditFields));
    return { rows, coverage: { as_of: rows.map(r => String(r.occurred_at)).sort().at(-1) ?? c.state.createdAt, source_watermark: null,
        window_start: filter.window_start, window_end: filter.window_end, complete_for_declared_window: false, attempt_coverage: 'not_complete', debit_receipt_coverage: 'none', gaps: ['PLATFORM_AUDIT_ONLY', 'AUDIT_COMPLETENESS_NOT_ATTESTED'] }, statement: null };
}
export function exportService(c: Context, operationId: string): EngineResult | undefined {
    if (operationId === 'downloadExport') return getExportDownload(c);
    if (operationId === 'getExport') {
        const row = c.state.exports[c.input.params.id ?? ''];
        assert(row && c.actor, 'NOT_FOUND', 404);
        authorizeExport(c.state, row, c.actor, c.now);
        if (typeof row.expires_at === 'string' && row.expires_at <= c.now) expire(c.state, row, c.now);
        const view = fields(row, publicExportFields); if (typeof row.expires_at === 'string' && row.expires_at <= c.now) { view.state = 'expired'; view.download_path = null; }
        return { status: 200, body: view, headers: { 'Cache-Control': 'no-store' } };
    }
    if (!['createUsageExport', 'exportSettlement', 'exportAudit'].includes(operationId)) return undefined;
    assert(c.actor, 'UNAUTHENTICATED', 401);
    assert(Object.keys(c.body).every(k => requestFields.includes(k)), 'INVALID_EXPORT_FILTER', 422);
    assert(c.body.format === 'csv' || c.body.format === 'jsonl', 'INVALID_EXPORT_FORMAT', 422);
    const projection = projectionFor(operationId), expected = projection === 'consumer_usage' ? 'consumer' : projection === 'supplier_statement' ? 'settlement' : 'audit';
    assert(c.body.projection === expected, 'EXPORT_PROJECTION_MISMATCH', 422);
    assertPermission(c.state, c.actor, requiredPermission(projection), c.now, c.input.params.id);
    assert(c.user.status === 'active', 'EXPORT_OWNER_RESTRICTED', 403);
    if (projection === 'consumer_usage') assert(featureFlagEnabled(c.state, c.deps, 'exports', true), 'EXPORT_CREATION_DISABLED', 503);
    const policy = approvedQueryPolicy(c.state, c.deps), filter = requestFilter(c);
    const selected = frozenRows(c, projection, filter);
    let rows = selected.rows, coverage = selected.coverage, snapshotAt = c.now;
    if (c.body.snapshot_id !== undefined) {
        assert(typeof c.body.snapshot_id === 'string' && projection === 'consumer_usage', 'INVALID_EXPORT_SNAPSHOT', 422);
        const snapshot = c.state.querySnapshots[c.body.snapshot_id];
        assert(snapshot && snapshot.user_id === c.user.id && snapshot.audience === c.actor.audience, 'NOT_FOUND', 404);
        assert(typeof snapshot.expires_at === 'string' && snapshot.expires_at > c.now && snapshot.schema === 'UsageObservation', 'SNAPSHOT_EXPIRED', 410);
        assert(snapshot.authorization_digest === snapshotAuthorization(c.state, c.actor, c.now), 'SNAPSHOT_SCOPE_CHANGED', 403);
        assert(Array.isArray(snapshot.rows) && snapshot.rows_digest === digest(snapshot.rows) && snapshot.metadata_digest === digest(snapshot.metadata) && digest(object(snapshot.metadata).filter) === digest({ ...filter }), 'EXPORT_SNAPSHOT_SCOPE_MISMATCH', 422);
        rows = structuredClone(snapshot.rows) as DomainRecord[];
        coverage = structuredClone(object(object(snapshot.metadata).coverage));
        snapshotAt = str(snapshot, 'snapshot_at');
    }
    assert(rows.length <= policy.maxRows && Buffer.byteLength(canonical(rows)) <= policy.maxBytes, 'EXPORT_TOO_LARGE', 422);
    const id = c.id(), op = c.operation('export', 'export', id, { export_id: id });
    const frozen: DomainRecord = { owner_id: c.user.id, audience: c.actor.audience, projection, format: c.body.format, filter: { ...filter },
        consumer_id: projection === 'consumer_usage' ? c.user.consumerId : null, supplier_id: projection === 'supplier_statement' ? c.user.supplierId : null,
        settlement_id: selected.statement?.settlement_id ?? null, statement_digest: selected.statement ? digest(selected.statement) : null,
        snapshot_at: snapshotAt, rows_digest: digest(rows), row_count: String(rows.length), coverage_digest: digest(coverage), max_rows: policy.maxRows, max_bytes: policy.maxBytes };
    const row: DomainRecord = { export_id: id, state: 'queued', operation_id: op.operation_id!, projection, format: c.body.format,
        coverage, expires_at: after(c.now, Math.min(3600_000, policy.snapshotTtlMs)), content_digest: null, download_path: null, revision: '1',
        user_id: c.user.id, audience: c.actor.audience, session_id: c.actor.sessionId ?? null, created_at: c.now, settlement_id: selected.statement?.settlement_id ?? null,
        authorization_digest: snapshotAuthorization(c.state, c.actor, c.now), frozen, scope_digest: digest(frozen), snapshot_rows: rows,
        content: null, byte_count: null, row_count: String(rows.length), error_code: null, simulation: c.state.demo };
    canonical(row); c.state.exports[id] = row;
    return c.accepted(op);
}
function bytesDigest(value: string): string { return 'sha256:' + createHash('sha256').update(value, 'utf8').digest('hex'); }
/** Quote every cell; prefix formula/control leaders before quote escaping (Excel/LibreOffice). */
export function csvCell(value: unknown): string {
    let text = value == null ? '' : typeof value === 'string' ? value : canonical(value);
    if (/^[\s\x00-\x1f]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
}
function valueAt(row: DomainRecord, path: string): JsonValue | null {
    let value: JsonValue | undefined = row;
    for (const part of path.split('.')) {
        if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
        value = value[part];
    }
    return value ?? null;
}
function manifest(row: DomainRecord): DomainRecord {
    const frozen = object(row.frozen), filter = object(frozen.filter), coverage = object(row.coverage);
    return { export_id: row.export_id!, projection: row.projection!, window_start: filter.window_start!, window_end: filter.window_end!,
        snapshot_at: frozen.snapshot_at!, snapshot_digest: frozen.rows_digest!, row_count: frozen.row_count!,
        complete_for_declared_window: coverage.complete_for_declared_window!, coverage_gaps: coverage.gaps! };
}
function encode(row: DomainRecord, rows: DomainRecord[]): string {
    const metadata = manifest(row);
    if (row.format === 'jsonl') return rows.map(item => JSON.stringify({ ...item, _export: metadata })).join('\n') + (rows.length ? '\n' : '');
    const columns = row.projection === 'consumer_usage' ? usageColumns : row.projection === 'supplier_statement' ? statementFields : auditFields;
    return [[...columns, ...manifestColumns].map(csvCell).join(','), ...rows.map(item => [...columns.map(name => valueAt(item, name)), ...manifestColumns.map(name => metadata[name] ?? null)].map(csvCell).join(','))].join('\r\n') + '\r\n';
}
function finishOperation(state: PlatformState, row: DomainRecord, now: string): void {
    const op = typeof row.operation_id === 'string' ? state.operations[row.operation_id] : undefined;
    if (!op) return;
    if (op.status === 'succeeded' && row.state === 'expired') return;
    op.status = row.state === 'ready' ? 'succeeded' : 'definitively_not_applied';
    op.manual_hold = row.state === 'held'; op.processing_disposition = row.state === 'held' ? 'manual_hold' : 'normal';
    op.effect_state = row.state === 'ready' ? 'confirmed' : 'none';
    // This is a local output fact, not evidence of an upstream debit or receipt.
    op.remote_effect = 'not_sent'; op.updated_at = now;
    op.error = row.error_code === null ? null : { code: row.error_code!, effect_state: 'none' }; bump(op);
    for (const message of Object.values(state.outbox)) if (message.operation_id === row.operation_id) message.state = 'done';
}
function expire(state: PlatformState, row: DomainRecord, now: string): void {
    // Runtime-managed copies can only be physically expired by typed independent maintenance replay.
    if (state.gates['config_runtime/data_retention'] || Object.values(state.configs).some(r => r.kind === 'data_retention' && ['active', 'retired'].includes(String(r.state)))) return;
    if (row.state === 'expired') return;
    row.state = 'expired'; row.content = null; row.snapshot_rows = []; row.download_path = null; row.error_code = 'EXPORT_EXPIRED'; bump(row); finishOperation(state, row, now);
}
export function cleanupExpiredExports(state: PlatformState, deps: EngineDependencies): number {
    const now = utc(deps.now()); let count = 0;
    for (const row of Object.values(state.exports)) if (typeof row.expires_at === 'string' && row.expires_at <= now && row.state !== 'expired') { expire(state, row, now); if (row.state === 'expired') count++; }
    return count;
}
/** Purely local generation. Never fetches a native endpoint, provider, credential, or current model price. */
export function generateExport(state: PlatformState, exportId: string, deps: EngineDependencies): DomainRecord {
    const row = state.exports[exportId]; assert(row, 'NOT_FOUND', 404);
    const now = utc(deps.now());
    if (typeof row.expires_at !== 'string' || row.expires_at <= now) { expire(state, row, now); return { ...fields(row, publicExportFields), state: 'expired', download_path: null }; }
    if (['ready', 'failed', 'held', 'expired'].includes(String(row.state))) return fields(row, publicExportFields);
    try {
        assert(['queued', 'building'].includes(String(row.state)), 'EXPORT_STATE_CONFLICT', 409);
        const actor = ownerActor(state, row); authorizeExport(state, row, actor, now);
        if (row.projection === 'consumer_usage') assert(featureFlagEnabled(state, deps, 'exports', true), 'EXPORT_CREATION_DISABLED', 503);
        // Revalidate approval expiry and policy bounds when the asynchronous task actually runs.
        const policy = approvedQueryPolicy(state, deps), frozen = object(row.frozen), rows = row.snapshot_rows;
        assert(Array.isArray(rows) && rows.length <= policy.maxRows && frozen.rows_digest === digest(rows) && frozen.row_count === String(rows.length) && frozen.coverage_digest === digest(row.coverage), 'EXPORT_SNAPSHOT_CHANGED', 409);
        assert(row.projection !== 'consumer_usage' || rows.every(item => object(item).consumer_id === frozen.consumer_id), 'EXPORT_SCOPE_CHANGED', 403);
        const content = encode(row, rows as DomainRecord[]), bytes = Buffer.byteLength(content, 'utf8');
        assert(bytes <= policy.maxBytes && bytes <= Number(frozen.max_bytes), 'EXPORT_TOO_LARGE', 422);
        row.content = content; row.content_digest = bytesDigest(content); row.byte_count = String(bytes);
        row.download_path = '/api/v1/exports/' + exportId + '/content'; row.state = 'ready'; row.error_code = null; bump(row); finishOperation(state, row, now);
    } catch (error) {
        row.state = error instanceof PlatformError && error.httpStatus === 403 ? 'held' : 'failed';
        row.error_code = error instanceof PlatformError ? error.code : 'EXPORT_GENERATION_FAILED';
        row.content = null; row.download_path = null; bump(row); finishOperation(state, row, now);
    }
    return fields(row, publicExportFields);
}
export function getExportDownload(c: Context): EngineResult {
    const row = c.state.exports[c.input.params.id ?? ''];
    assert(row && c.actor, 'NOT_FOUND', 404); authorizeExport(c.state, row, c.actor, c.now);
    if (typeof row.expires_at !== 'string' || row.expires_at <= c.now) { expire(c.state, row, c.now); throw new PlatformError('EXPORT_EXPIRED', 410); }
    approvedQueryPolicy(c.state, c.deps);
    assert(row.state === 'ready' && typeof row.content === 'string', 'EXPORT_NOT_READY', 409);
    assert(row.content_digest === bytesDigest(row.content) && row.byte_count === String(Buffer.byteLength(row.content)), 'EXPORT_CONTENT_CHANGED', 409);
    c.audit('export.download', 'export', str(row, 'export_id'), { projection: row.projection!, content_digest: row.content_digest!, row_count: row.row_count! });
    const suffix = row.format === 'jsonl' ? 'jsonl' : 'csv';
    return { status: 200, body: row.content, headers: { 'Content-Type': suffix === 'jsonl' ? 'application/x-ndjson; charset=utf-8' : 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="anygrok-export-' + str(row, 'export_id').replace(/[^a-zA-Z0-9-]/g, '') + '.' + suffix + '"',
        'Content-Length': String(Buffer.byteLength(row.content)), 'X-Content-SHA256': str(row, 'content_digest'), 'X-Export-Row-Count': str(row, 'row_count'),
        'X-Export-Window-Start': String(object(object(row.frozen).filter).window_start), 'X-Export-Window-End': String(object(object(row.frozen).filter).window_end),
        'X-Export-Complete': String(object(row.coverage).complete_for_declared_window), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } };
}
