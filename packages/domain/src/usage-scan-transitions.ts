import type { DomainRecord, PlatformState } from './types.js';
import { assert, bump, digest, object } from './utils.js';

export const USAGE_SCAN_PARTITION = 'all_mapped_consumers';
export const USAGE_SCAN_KINDS = ['usage_scan_start', 'usage_scan_claim', 'usage_scan_apply', 'usage_scan_fail'] as const;
export type UsageScanKind = typeof USAGE_SCAN_KINDS[number];
export interface UsageScanNamespace {
    environment: string; instance: string; epoch: string; native_commit: string;
    native_artifact_sha256: string; adapter_version: string; schema_version: string; contract_digest: string;
}
export interface UsageScanPolicy {
    namespace: UsageScanNamespace; pageSize: number; overlapMs: number; matureDays: number;
    leaseMs: number; minIntervalMs: number;
}
export interface UsageScanDependencies { now: () => string; id: () => string }
export interface UsageScanRequest {
    method: 'GET'; operation: 'native.usage.list';
    query: { page: string; page_size: string; start_date: string; end_date: string; timezone: 'UTC'; sort_order: 'asc' };
}
export interface UsageScanItem {
    id: string; userId: string; apiKeyId: string; accountId: string | null; requestId: string; model: string;
    inputTokens: string; outputTokens: string; totalCost: string; actualCost: string; createdAt: string;
    billingType: string; source: 'native_http_observation'; debitReceipt: false;
}
export interface UsageScanPageOutcome {
    request: UsageScanRequest; sourceRef: string; rawDigest: string; observedAt: string;
    data: { items: UsageScanItem[]; page: string; pageSize: string; total: string; pages: string; source: 'native_http_observation'; debitReceipt: false };
}
export interface UsageScanPageIntent { lease_token: string; page: number; source_ref: string; raw_digest: string }
export type UsageScanFailureCode = 'USAGE_PAGE_UNCONFIRMED' | 'ORIGINAL_USAGE_PAGE_UNAVAILABLE' | 'ORIGINAL_USAGE_PAGE_REJECTED';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const sha = /^sha256:[a-f0-9]{64}$/;
const string = (v: unknown): string => typeof v === 'string' ? v : '';
const json = (v: unknown): DomainRecord => structuredClone(v) as DomainRecord;
function instant(v: unknown): number {
    const value = string(v), n = Date.parse(value);
    assert(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && Number.isFinite(n) && new Date(n).toISOString() === value, 'USAGE_SCAN_TIMESTAMP_INVALID', 422);
    return n;
}
function bounded(v: number, min: number, max: number): void { assert(Number.isSafeInteger(v) && v >= min && v <= max, 'USAGE_SCAN_BOUNDS_REJECTED', 422); }
/** Root supplies the fixed native binding; requests cannot select another instance or contract. */
export function usageScanNamespace(binding: Omit<UsageScanNamespace, 'contract_digest'>): UsageScanNamespace {
    const ns = { ...binding, contract_digest: digest({ native_commit: binding.native_commit, native_artifact_sha256: binding.native_artifact_sha256 }) };
    for (const value of Object.values(ns)) assert(typeof value === 'string' && value.length > 0 && value.length <= 512, 'USAGE_SCAN_NAMESPACE_REQUIRED', 422);
    assert(/^[1-9][0-9]{0,18}$/.test(ns.epoch) && BigInt(ns.epoch) <= 9223372036854775807n, 'USAGE_SCAN_NUMERIC_GENERATION_REQUIRED', 422);
    return ns;
}
export function assertUsageScanPolicy(policy: UsageScanPolicy): void {
    assert(digest(usageScanNamespace(policy.namespace)) === digest(policy.namespace), 'USAGE_SCAN_NAMESPACE_SUBSTITUTED');
    bounded(policy.pageSize, 1, 1000); bounded(policy.matureDays, 1, 90); bounded(policy.overlapMs, 0, 90 * 86400000);
    bounded(policy.leaseMs, 1000, 300000); bounded(policy.minIntervalMs, 0, 86400000);
}
function matching(state: PlatformState, policy: UsageScanPolicy): DomainRecord[] {
    return Object.values(state.scanRuns).filter(r => r.kind === 'usage_scan' && digest(r.namespace) === digest(policy.namespace) && r.partition_key === USAGE_SCAN_PARTITION);
}
function runFor(state: PlatformState, policy: UsageScanPolicy, runId: string): DomainRecord {
    assert(!state.demo, 'USAGE_SCAN_NATIVE_STATE_REQUIRED'); assertUsageScanPolicy(policy);
    const run = state.scanRuns[runId];
    assert(run && run.kind === 'usage_scan' && run.scan_run_id === runId && run.partition_key === USAGE_SCAN_PARTITION && digest(run.namespace) === digest(policy.namespace) && run.policy_digest === digest(policy), 'USAGE_SCAN_POLICY_OR_RUN_CHANGED');
    return run;
}
function inventory(state: PlatformState, ns: UsageScanNamespace): DomainRecord[] {
    return Object.values(state.consumers).filter(c => c.environment === ns.environment && c.native_instance === ns.instance && c.native_epoch === ns.epoch && c.simulation === false && typeof c.native_user_id === 'string')
        .map(c => ({ consumer_id: c.consumer_id!, user_id: c.user_id!, native_user_id: c.native_user_id!, currency_policy_id: c.currency_policy_id ?? null }))
        .sort((a, b) => string(a.consumer_id).localeCompare(string(b.consumer_id)));
}
/** Creates one operational scan, even for an empty mapped-consumer inventory. No source proof is manufactured. */
export function usageScanStart(state: PlatformState, deps: UsageScanDependencies, policy: UsageScanPolicy, runId: string): DomainRecord | undefined {
    assert(!state.demo, 'USAGE_SCAN_NATIVE_STATE_REQUIRED'); assertUsageScanPolicy(policy); assert(uuid.test(runId), 'USAGE_SCAN_UUID_REQUIRED', 422);
    const now = deps.now(), at = instant(now), runs = matching(state, policy);
    const legacyActive = Object.values(state.scanRuns).some(r => { if (r.kind !== 'usage_scan' || r.status !== 'running') return false; const ns = object(r.namespace); return ns.environment === policy.namespace.environment && ns.instance === policy.namespace.instance && ns.epoch === policy.namespace.epoch && !runs.includes(r); });
    assert(!legacyActive, 'USAGE_SCAN_LEGACY_CHECKPOINT_REQUIRES_RECONCILIATION');
    const active = runs.filter(r => r.status === 'running').sort((a, b) => string(a.started_at).localeCompare(string(b.started_at)));
    assert(active.length <= 1, 'USAGE_SCAN_CONCURRENT_RUNS');
    if (active[0]) { runFor(state, policy, string(active[0].scan_run_id)); return structuredClone(active[0]); }
    const previous = runs.filter(r => r.status === 'complete').sort((a, b) => string(b.finished_at).localeCompare(string(a.finished_at)))[0];
    if (previous && at - instant(previous.finished_at) < policy.minIntervalMs) return undefined;
    assert(!state.scanRuns[runId], 'USAGE_SCAN_RUN_COLLISION');
    const mature = previous?.scan_mode === 'overlap', day = Math.floor(at / 86400000) * 86400000;
    const index = previous ? Number(previous.mature_day_index ?? 0) % policy.matureDays : 0;
    bounded(index, 0, policy.matureDays - 1);
    const start = mature ? day - (index + 1) * 86400000 : previous ? instant(previous.window_end) - policy.overlapMs : day - 86400000;
    const end = mature ? start + 86400000 : at;
    assert(start < end, 'USAGE_SCAN_WINDOW_INVALID');
    const from = new Date(start).toISOString(), to = new Date(end).toISOString();
    const run: DomainRecord = { scan_run_id: runId, kind: 'usage_scan', namespace: json(policy.namespace), environment: policy.namespace.environment, native_instance: policy.namespace.instance, native_epoch: policy.namespace.epoch,
        contract_digest: policy.namespace.contract_digest, source_contract_digest: policy.namespace.contract_digest, policy_digest: digest(policy), partition_key: USAGE_SCAN_PARTITION, stream: 'usage',
        mapped_consumers: inventory(state, policy.namespace), scope: { all_mapped_consumers: true }, scan_mode: mature ? 'mature_day' : 'overlap', mature_day_index: mature ? index + 1 : index,
        window_start: from, window_end: to, requested_range: { from, to }, page_size: policy.pageSize, next_page: 1, page_count: 0, row_count: '0', observed_row_count: '0',
        overlap_seconds: Math.ceil(policy.overlapMs / 1000), continuation: { page: 1 }, last_observed_position: {}, safe_position: null, scan_upper_bound: { to }, source_retention_from: null,
        status: 'running', coverage_state: 'partial', started_at: now, created_at: now, as_of: null, finished_at: null, completed_at: null, source_watermark: null, source_snapshot_ref: null,
        gaps: ['NATIVE_LOG_COVERAGE_UNKNOWN', 'OFFSET_PAGINATION_CAN_DRIFT', 'NATIVE_USAGE_IS_NOT_DEBIT_RECEIPT'], complete_for_declared_window: false, attempt_coverage: 'not_complete', debit_receipt_coverage: 'none',
        lease_token: null, lease_until: null, claimed_at: null, failures: 0, retry_after: null, revision: '1', cursor_revision: (runs.reduce((max, r) => BigInt(string(r.cursor_revision) || string(r.revision) || '0') > max ? BigInt(string(r.cursor_revision) || string(r.revision) || '0') : max, 0n) + 1n).toString(), last_success_at: previous?.finished_at ?? null, simulation: false };
    state.scanRuns[runId] = run; return structuredClone(run);
}
export function usageScanClaim(state: PlatformState, deps: UsageScanDependencies, policy: UsageScanPolicy, runId: string, leaseToken: string): DomainRecord | undefined {
    const run = runFor(state, policy, runId), now = deps.now(), at = instant(now);
    assert(uuid.test(leaseToken), 'USAGE_SCAN_UUID_REQUIRED', 422);
    if (run.status !== 'running' || run.retry_after && instant(run.retry_after) > at || run.lease_until && instant(run.lease_until) > at) return undefined;
    assert(leaseToken !== run.lease_token, 'USAGE_SCAN_LEASE_REUSED');
    run.lease_token = leaseToken; run.claimed_at = now; run.lease_until = new Date(at + policy.leaseMs).toISOString(); advance(run);
    return structuredClone(run);
}
export function usageScanRequest(run: DomainRecord): UsageScanRequest {
    const page = Number(run.next_page), size = Number(run.page_size); bounded(page, 1, 2147483646); bounded(size, 1, 1000);
    return { method: 'GET', operation: 'native.usage.list', query: { page: String(page), page_size: String(size), start_date: string(run.window_start).slice(0, 10), end_date: new Date(instant(run.window_end) - 1).toISOString().slice(0, 10), timezone: 'UTC', sort_order: 'asc' } };
}
function leased(run: DomainRecord, intent: Pick<UsageScanPageIntent, 'lease_token' | 'page'>): boolean { return run.status === 'running' && run.lease_token === intent.lease_token && run.next_page === intent.page; }
function advance(run: DomainRecord): void { bump(run); run.cursor_revision = (BigInt(string(run.cursor_revision)) + 1n).toString(); }
function gap(run: DomainRecord, code: string): void { run.gaps = [...new Set([...(run.gaps as string[]), code])]; }
function observation(state: PlatformState, deps: UsageScanDependencies, run: DomainRecord, value: UsageScanItem, page: UsageScanPageOutcome): void {
    const ns = object(run.namespace), sourceKey = digest([ns.environment, ns.instance, ns.epoch, value.id]).slice(7), fingerprint = digest(value).slice(7);
    const prior = Object.values(state.usage).find(r => r.native_source_key === sourceKey);
    if (prior) {
        if (prior.native_fingerprint !== fingerprint) {
            prior.state = 'held'; prior.reason_codes = ['SOURCE_ROW_CONFLICT', 'USAGE_NOT_DEBIT_RECEIPT'];
            const conflict = 'usage-conflict/' + sourceKey + '/' + fingerprint;
            if (!state.reconciliationCases[conflict]) state.reconciliationCases[conflict] = { case_id: conflict, kind: 'usage_scan_conflict', status: 'open', reason_code: 'SOURCE_ROW_CONFLICT', native_source_key: sourceKey, previous_fingerprint: prior.native_fingerprint ?? null,
                observed_fingerprint: fingerprint, observed_payload: json(value), namespace: ns, scan_run_id: run.scan_run_id!, source_ref: page.sourceRef, raw_digest: page.rawDigest, created_at: page.observedAt, simulation: false };
        }
        return;
    }
    const frozen = (run.mapped_consumers as DomainRecord[]).filter(c => c.native_user_id === value.userId);
    const candidate = frozen.length === 1 ? frozen[0] : undefined, current = candidate ? state.consumers[string(candidate.consumer_id)] : undefined;
    const con = current && current.user_id === candidate!.user_id && current.native_user_id === value.userId && current.environment === ns.environment && current.native_instance === ns.instance && current.native_epoch === ns.epoch && current.simulation === false ? current : undefined;
    const keys = con ? Object.values(state.keys).filter(k => k.consumer_id === con.consumer_id && k.native_id === value.apiKeyId && k.native_instance === ns.instance && k.native_epoch === ns.epoch && k.simulation !== true) : [];
    const key = keys.length === 1 ? keys[0] : undefined, id = deps.id(); assert(uuid.test(id) && !state.usage[id], 'USAGE_SCAN_OBSERVATION_ID_COLLISION');
    state.usage[id] = { observation_id: id, consumer_id: con?.consumer_id ?? null, user_id: con?.user_id ?? null, key_ref_id: key?.key_ref_id ?? null, model_id: null, state: 'held', occurred_at: value.createdAt, observed_at: page.observedAt,
        measurement: { status: 'partial', source: 'native_usage_log', input_tokens: value.inputTokens, output_tokens: value.outputTokens, cache_read_tokens: null, cache_write_tokens: null, unknown_reason: 'ATTEMPT_COVERAGE_UNAVAILABLE' },
        source_cost: null, debit_receipt: null, pricing_version_id: null, financial_posted: false, eligibility: 'held_pending_verification', reason_codes: ['USAGE_NOT_DEBIT_RECEIPT', 'ATTEMPT_COVERAGE_UNAVAILABLE', ...(con ? [] : ['CONSUMER_MAPPING_UNRESOLVED'])],
        request_ref: null, attempt_coverage: 'not_complete', simulation: false, native_source_key: sourceKey, native_fingerprint: fingerprint, native_namespace: ns, native_row_id: value.id, native_user_id: value.userId, native_api_key_id: value.apiKeyId, native_account_id: value.accountId,
        native_actual_cost_raw: value.actualCost, native_total_cost_raw: value.totalCost, native_model_raw: value.model, native_request_digest: digest(value.requestId).slice(7), source_contract_digest: run.source_contract_digest!, source_ref: page.sourceRef, raw_digest: page.rawDigest,
        source_identity: { ...ns, object_type: 'usage_log', native_id: value.id }, scan_run_id: run.scan_run_id! };
}
/** The caller MUST obtain page from the independent original-receipt parser; logs remain financially held. */
export function usageScanApply(state: PlatformState, deps: UsageScanDependencies, policy: UsageScanPolicy, runId: string, intent: UsageScanPageIntent, page: UsageScanPageOutcome): { stop: boolean; count: number } {
    const draft = structuredClone(state), result = applyPage(draft, deps, policy, runId, intent, page); Object.assign(state, draft); return result;
}
function applyPage(state: PlatformState, deps: UsageScanDependencies, policy: UsageScanPolicy, runId: string, intent: UsageScanPageIntent, page: UsageScanPageOutcome): { stop: boolean; count: number } {
    const run = runFor(state, policy, runId), now = deps.now(), at = instant(now); bounded(intent.page, 1, 2147483646);
    if (!leased(run, intent)) return { stop: true, count: 0 };
    assert(instant(run.lease_until) > at, 'USAGE_SCAN_LEASE_EXPIRED');
    assert(page.sourceRef === intent.source_ref && page.rawDigest === intent.raw_digest && sha.test(page.rawDigest) && page.sourceRef === 'native-response-sha256:' + page.rawDigest.slice(7), 'USAGE_SCAN_SOURCE_SUBSTITUTED');
    assert(digest(page.request) === digest(usageScanRequest(run)) && instant(page.observedAt) >= instant(run.claimed_at) && instant(page.observedAt) <= at, 'USAGE_SCAN_PAGE_SCOPE_MISMATCH');
    const data = page.data;
    assert(data.page === String(intent.page) && data.pageSize === String(run.page_size) && data.items.length <= Number(run.page_size) && /^(?:0|[1-9][0-9]{0,29})$/.test(data.total) && /^[1-9][0-9]{0,9}$/.test(data.pages) && BigInt(data.pages) <= 2147483646n && BigInt(data.page) <= BigInt(data.pages) && data.source === 'native_http_observation' && data.debitReceipt === false, 'USAGE_SCAN_PAGE_INVALID');
    const key = runId + '/' + intent.page; assert(!state.scanPages[key], 'USAGE_SCAN_PAGE_REPLACEMENT_REJECTED');
    const fingerprint = digest(data);
    state.scanPages[key] = { scan_page_id: key, scan_run_id: runId, page: intent.page, observed_at: page.observedAt, source_row_ids: data.items.map(v => v.id), fingerprint, total: data.total, pages: data.pages,
        source_ref: page.sourceRef, raw_digest: page.rawDigest, request: json(page.request), namespace: run.namespace!, partition_key: USAGE_SCAN_PARTITION, coverage: 'fetched_page_only', simulation: false };
    if (run.initial_total === undefined) run.initial_total = data.total; else if (run.initial_total !== data.total) gap(run, 'SOURCE_OFFSET_DRIFT_OBSERVED');
    let count = 0;
    for (const value of data.items) if (Date.parse(value.createdAt) >= instant(run.window_start) && Date.parse(value.createdAt) < instant(run.window_end)) { observation(state, deps, run, value, page); count++; }
    run.lease_token = null; run.lease_until = null; run.as_of = page.observedAt; run.next_page = intent.page + 1; run.page_count = Number(run.page_count) + 1;
    run.row_count = (BigInt(string(run.row_count)) + BigInt(data.items.length)).toString(); run.observed_row_count = (BigInt(string(run.observed_row_count)) + BigInt(count)).toString();
    run.last_observed_position = { page: intent.page, source_ref: page.sourceRef, raw_digest: page.rawDigest }; run.continuation = { page: intent.page + 1 }; run.last_page_digest = fingerprint; run.source_snapshot_ref = page.sourceRef; run.retry_after = null;
    if (BigInt(data.page) >= BigInt(data.pages)) { run.status = 'complete'; run.coverage_state = 'scan_complete'; run.finished_at = now; run.completed_at = now; run.last_success_at = now; run.continuation = null; if (data.total === '0') gap(run, 'SOURCE_EMPTY_OR_CLEANED'); }
    advance(run); return { stop: run.status !== 'running', count };
}
export function usageScanFail(state: PlatformState, deps: UsageScanDependencies, policy: UsageScanPolicy, runId: string, intent: Pick<UsageScanPageIntent, 'lease_token' | 'page'>, code: UsageScanFailureCode): boolean {
    const run = runFor(state, policy, runId), now = deps.now(), at = instant(now);
    assert(['USAGE_PAGE_UNCONFIRMED', 'ORIGINAL_USAGE_PAGE_UNAVAILABLE', 'ORIGINAL_USAGE_PAGE_REJECTED'].includes(code), 'USAGE_SCAN_FAILURE_CODE_REJECTED');
    if (!leased(run, intent)) return false;
    const failures = Number(run.failures) + 1; bounded(failures, 1, 5);
    run.lease_token = null; run.lease_until = null; run.error = code; run.failures = failures; run.retry_after = new Date(at + Math.min(60000, 1000 * 2 ** failures)).toISOString();
    if (failures >= 5) { run.status = 'held'; run.coverage_state = 'unavailable'; run.finished_at = now; gap(run, 'SOURCE_PAGE_UNAVAILABLE'); }
    advance(run); return true;
}
