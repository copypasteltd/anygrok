import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Actor, DomainRecord, EngineDependencies, EngineInput, JsonValue, PlatformState } from './types.js';
import { PlatformError } from './types.js';
import { after, assert, canonical, digest, object, utc } from './utils.js';
import { effectivePermissions } from './access-control.js';
import { featureFlagEnabled } from './config-runtime.js';

/** A process-only fallback signs tokens but deliberately cannot survive a restart. */
const ephemeralKey = randomBytes(32);
const MAX_ROWS = 10_000;
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_OWNER_SNAPSHOTS = 64;
const TTL = 15 * 60_000;
const idFields: Record<string, string> = {
    Session: 'session_id', Agreement: 'agreement_version_id', Key: 'key_ref_id', KeyRef: 'key_ref_id', OpsQueueItem: 'target_id',
    UsageObservation: 'observation_id', SupplyUsage: 'contribution_ref', Supply: 'resource_id',
    Settlement: 'settlement_id', SettlementLine: 'settlement_line_id', Operation: 'operation_id',
    SupportTicket: 'ticket_id', SupportMessage: 'message_id', Audit: 'audit_id', AuditRecord: 'audit_id',
    PaymentOrder: 'order_id', Refund: 'refund_id', Payout: 'payout_id', PayoutAccount: 'payout_account_id',
    Quote: 'quote_id', RiskCase: 'risk_id', ReconciliationCase: 'case_id', ConfigVersion: 'config_id',
    Adjustment: 'adjustment_id', Export: 'export_id', EarningLine: 'earning_id'
};
export interface SnapshotRequest {
    state: PlatformState;
    deps: EngineDependencies;
    actor: Actor;
    input: EngineInput;
    schema: string;
    rows: DomainRecord[];
    /** The application, not a request body, selects this boundary. */
    scope?: string;
    metadata?: DomainRecord;
    ttlMs?: number;
}
export interface SnapshotPage {
    rows: DomainRecord[];
    snapshot: DomainRecord;
    page: DomainRecord;
    headers: Record<string, string>;
}
function key(deps: EngineDependencies): Buffer {
    if (deps.cursorKey === undefined) { assert(deps.demo, 'CURSOR_KEY_UNAVAILABLE', 503); return ephemeralKey; }
    assert(typeof deps.cursorKey === 'string' && Buffer.byteLength(deps.cursorKey) >= 32, 'CURSOR_KEY_UNAVAILABLE', 503);
    return Buffer.from(deps.cursorKey, 'utf8');
}
function mac(value: string, deps: EngineDependencies): string { return createHmac('sha256', key(deps)).update(value).digest('base64url'); }
function signed(value: DomainRecord, deps: EngineDependencies): string {
    const payload = Buffer.from(canonical(value), 'utf8').toString('base64url');
    return 'v2.' + payload + '.' + mac('v2.' + payload, deps);
}
function decoded(value: unknown, deps: EngineDependencies): DomainRecord {
    assert(typeof value === 'string' && value.length <= 2048, 'INVALID_CURSOR', 422);
    const match = /^v2[.]([A-Za-z0-9_-]+)[.]([A-Za-z0-9_-]{43})$/.exec(value);
    assert(match, 'INVALID_CURSOR', 422);
    const expected = Buffer.from(mac('v2.' + match[1], deps), 'base64url');
    const actual = Buffer.from(match[2]!, 'base64url');
    assert(actual.toString('base64url') === match[2], 'INVALID_CURSOR', 422);
    assert(expected.length === actual.length && timingSafeEqual(expected, actual), 'INVALID_CURSOR', 422);
    try {
        const payload = object(JSON.parse(Buffer.from(match[1]!, 'base64url').toString('utf8')));
        assert(Object.keys(payload).sort().join(',') === 'at,binding,expires_at,rows_digest,snapshot_id', 'INVALID_CURSOR', 422);
        return payload;
    } catch { throw new PlatformError('INVALID_CURSOR', 422); }
}
/** Stable across requests: never includes now, offset, state.revision, or undefined. */
export function queryBinding(state: PlatformState, actor: Actor, input: EngineInput, schema: string, scope = schema): DomainRecord {
    const user = state.users[actor.userId];
    assert(user, 'UNAUTHENTICATED', 401);
    const query: DomainRecord = {};
    for (const [name, value] of Object.entries(input.query)) {
        if (['cursor', 'limit', 'snapshot_id'].includes(name)) continue;
        // Undefined is not equivalent to an omitted filter. Reject before signing.
        canonical(value);
        query[name] = value as JsonValue;
    }
    return { owner_id: user.id, audience: actor.audience, consumer_id: user.consumerId,
        supplier_id: user.supplierId, environment: null, schema, scope, sort: 'event_time_asc_explicit_id_asc_v1', params: { ...input.params }, query,
        resource_scope: input.params.id && state.supplies[input.params.id] ? { user_id: state.supplies[input.params.id]!.user_id ?? null, supplier_id: state.supplies[input.params.id]!.supplier_id ?? null, epochs: Object.values(state.bindingEpochs).filter(e => e.resource_id === input.params.id).map(e => ({ epoch: e.binding_epoch ?? null, user_id: e.user_id ?? null, supplier_id: e.supplier_id ?? null })).sort((a, b) => String(a.epoch).localeCompare(String(b.epoch))) } : null };
}
export function snapshotAuthorization(state: PlatformState, actor: Actor, now: string): string {
    const user = state.users[actor.userId];
    assert(user, 'UNAUTHENTICATED', 401);
    return digest({ status: user.status, roles: [...user.roles].sort(), consumer_id: user.consumerId,
        supplier_id: user.supplierId, permissions: effectivePermissions(state, actor, now),
        consumer_owner: user.consumerId ? state.consumers[user.consumerId]?.user_id ?? null : null,
        consumer_namespace: user.consumerId ? { environment: state.consumers[user.consumerId]?.environment ?? null, instance: state.consumers[user.consumerId]?.native_instance ?? null, epoch: state.consumers[user.consumerId]?.native_epoch ?? null, native_user: state.consumers[user.consumerId]?.native_user_id ?? state.consumers[user.consumerId]?.native_user_ref ?? null } : null,
        supplier_owner: user.supplierId ? state.suppliers[user.supplierId]?.user_id ?? null : null,
        query_policy: state.gates.query_policy ?? null, query_policy_digest: typeof state.gates.query_policy?.policy_ref === 'string' ? state.configs[state.gates.query_policy.policy_ref]?.payload_digest ?? null : null });
}
function stableRows(schema: string, rows: DomainRecord[]): DomainRecord[] {
    const idField = idFields[schema];
    return rows.map(row => ({ row: structuredClone(row), key: String(idField ? row[idField] ?? digest(row) : digest(row)),
        time: String(row.created_at ?? row.occurred_at ?? row.observed_at ?? row.accepted_at ?? '') }))
        .sort((a, b) => a.time.localeCompare(b.time) || a.key.localeCompare(b.key) || canonical(a.row).localeCompare(canonical(b.row)))
        .map(item => item.row);
}
export function cleanupQuerySnapshots(state: PlatformState, now: string): number {
    // Managed retention runs only in its independently replayed local_maintenance transaction.
    if (state.gates['config_runtime/data_retention'] || Object.values(state.configs).some(r => r.kind === 'data_retention' && ['active', 'retired'].includes(String(r.state)))) return 0;
    let removed = 0;
    for (const [id, snapshot] of Object.entries(state.querySnapshots)) {
        if (typeof snapshot.expires_at !== 'string' || snapshot.expires_at <= now) { delete state.querySnapshots[id]; removed++; }
    }
    return removed;
}
export function readQuerySnapshot(request: Omit<SnapshotRequest, 'rows'>, id: string): DomainRecord {
    const { state, deps, actor, input, schema } = request;
    const snapshot = state.querySnapshots[id];
    // Cross-owner/audience is never distinguishable from a nonexistent snapshot.
    assert(snapshot && snapshot.user_id === actor.userId && snapshot.audience === actor.audience, 'NOT_FOUND', 404);
    assert(typeof snapshot.expires_at === 'string' && snapshot.expires_at > utc(deps.now()), 'SNAPSHOT_EXPIRED', 410);
    const binding = queryBinding(state, actor, input, schema, request.scope);
    binding.environment = deps.environment ?? null;
    assert(snapshot.binding_digest === digest(binding), 'CURSOR_SCOPE_MISMATCH', 422);
    assert(snapshot.authorization_digest === snapshotAuthorization(state, actor, utc(deps.now())), 'SNAPSHOT_SCOPE_CHANGED', 409);
    assert(Array.isArray(snapshot.rows) && snapshot.rows_digest === digest(snapshot.rows) && snapshot.metadata_digest === digest(snapshot.metadata), 'SNAPSHOT_INTEGRITY_FAILED', 409);
    return snapshot;
}
export function snapshotPage(request: SnapshotRequest): SnapshotPage {
    const { state, deps, actor, input, schema } = request;
    const now = utc(deps.now());
    assert(state.demo && deps.demo || deps.cursorKey !== undefined, 'CURSOR_KEY_UNAVAILABLE', 503);
    const rawLimit = input.query.limit === undefined ? 20 : input.query.limit;
    const limit = typeof rawLimit === 'string' && /^[1-9][0-9]*$/.test(rawLimit) ? Number(rawLimit) : rawLimit;
    assert(typeof limit === 'number' && Number.isSafeInteger(limit) && limit >= 1 && limit <= 100, 'INVALID_PAGINATION', 422);
    assert(!(input.query.cursor != null && input.query.snapshot_id != null), 'INVALID_PAGINATION', 422);
    let snapshot: DomainRecord, offset = 0;
    if (input.query.cursor != null) {
        const cursor = decoded(input.query.cursor, deps);
        assert(typeof cursor.snapshot_id === 'string' && typeof cursor.at === 'number' && Number.isSafeInteger(cursor.at) && cursor.at >= 0, 'INVALID_CURSOR', 422);
        snapshot = readQuerySnapshot(request, cursor.snapshot_id);
        assert(cursor.binding === snapshot.binding_digest && cursor.rows_digest === snapshot.rows_digest && cursor.expires_at === snapshot.expires_at, 'INVALID_CURSOR', 422);
        offset = cursor.at;
    } else if (input.query.snapshot_id != null) {
        assert(typeof input.query.snapshot_id === 'string', 'INVALID_PAGINATION', 422);
        snapshot = readQuerySnapshot(request, input.query.snapshot_id);
    } else {
        // Verify any supplied key even for a one-page result; no silent fallback on misconfiguration.
        assert(featureFlagEnabled(state, deps, 'query_snapshots', true), 'QUERY_SNAPSHOT_CREATION_DISABLED', 503);
        key(deps);
        cleanupQuerySnapshots(state, now);
        assert(request.rows.length <= MAX_ROWS, 'QUERY_TOO_LARGE', 422);
        const rows = stableRows(schema, request.rows);
        assert(Buffer.byteLength(canonical(rows)) <= MAX_BYTES, 'QUERY_TOO_LARGE', 422);
        assert(Object.values(state.querySnapshots).filter(s => s.user_id === actor.userId).length < MAX_OWNER_SNAPSHOTS, 'SNAPSHOT_LIMIT_REACHED', 429);
        const binding = queryBinding(state, actor, input, schema, request.scope);
        binding.environment = deps.environment ?? null;
        const policyTtl = request.ttlMs ?? state.gates.query_policy?.snapshot_ttl_ms;
        const ttl = typeof policyTtl === 'number' && Number.isSafeInteger(policyTtl) && policyTtl >= 1000 && policyTtl <= TTL ? policyTtl : TTL;
        const id = deps.id();
        assert(!state.querySnapshots[id], 'SNAPSHOT_ID_CONFLICT', 409);
        snapshot = { snapshot_id: id, user_id: actor.userId, audience: actor.audience, schema,
            binding, binding_digest: digest(binding), authorization_digest: snapshotAuthorization(state, actor, now),
            rows, rows_digest: digest(rows), snapshot_at: now, expires_at: after(now, ttl), metadata: request.metadata ?? {}, metadata_digest: digest(request.metadata ?? {}) };
        canonical(snapshot);
        state.querySnapshots[id] = snapshot;
    }
    const rows = snapshot.rows as DomainRecord[];
    assert(offset <= rows.length, 'INVALID_CURSOR', 422);
    const next = offset + limit;
    const hasMore = next < rows.length;
    const cursor = hasMore ? signed({ snapshot_id: snapshot.snapshot_id!, binding: snapshot.binding_digest!,
        rows_digest: snapshot.rows_digest!, expires_at: snapshot.expires_at!, at: next }, deps) : null;
    return { rows: structuredClone(rows.slice(offset, next)), snapshot,
        page: { next_cursor: cursor, has_more: hasMore, snapshot_at: snapshot.snapshot_at! },
        headers: snapshotHeaders(snapshot) };
}
/** Per-owner keyed opaque UUID; never reuse consumer request ids in supplier views. */
export function scopedReference(deps: EngineDependencies, scope: DomainRecord): string {
    const hex = createHmac('sha256', key(deps)).update(canonical(scope)).digest('hex').slice(0, 32);
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-8' + hex.slice(13, 16) + '-a' + hex.slice(17, 20) + '-' + hex.slice(20);
}
export function snapshotHeaders(snapshot: DomainRecord): Record<string, string> {
    return { 'X-Query-Snapshot': String(snapshot.snapshot_id), 'X-Query-Snapshot-Digest': String(snapshot.rows_digest),
        'X-Query-Snapshot-Expires-At': String(snapshot.expires_at), 'Cache-Control': 'no-store' };
}
