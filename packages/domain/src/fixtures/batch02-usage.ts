import { randomUUID } from 'node:crypto';
import { Context } from '../context.js';
import { requestApproval, decideApproval } from '../evidence-registry.js';
import { exportService, generateExport } from '../export-service.js';
import { policyMoney } from '../financial-policy.js';
import { queryProjections } from '../query-projections.js';
import type { Actor, DomainRecord, EngineDependencies, User } from '../types.js';
import { digest, object, str } from '../utils.js';
import { revenueOutcomeFixture, REVENUE_START, REVENUE_EXPIRY } from './revenue-outcome.js';

export const USAGE_FROM = '2026-12-02T00:00:00.000Z', USAGE_TO = '2026-12-03T00:00:00.000Z';
/** Real finance builders and separately approved query policy, with an isolated signed synthetic issuer. */
export function batch02UsageFixture() {
    const f = revenueOutcomeFixture(), state = f.state;
    const deps: EngineDependencies = { ...f.deps, cursorKey: 'batch02-synthetic-query-signing-key-not-a-credential' };
    const preparer = Object.values(state.users).find(u => u.name === 'Outcome synthetic preparer')!, reviewer = Object.values(state.users).find(u => u.name === 'Outcome synthetic reviewer')!;
    reviewer.roles.push('config_reviewer');
    const actor = (u: User, audience: 'app' | 'ops' = 'app'): Actor => ({ userId: u.id, roles: [...u.roles], audience });
    const context = (u = f.consumer, query: Record<string, unknown> = {}, params: Record<string, string> = {}, body: DomainRecord = {}, audience: 'app' | 'ops' = 'app') => new Context(state, deps, actor(u, audience), { query, params, body, headers: {} });
    const id = randomUUID(), payload: DomainRecord = { timezone: 'UTC', default_window_ms: 7 * 86400000, max_window_ms: 31 * 86400000, snapshot_ttl_ms: 900000, max_export_rows: 10000, max_export_bytes: 8388608 };
    const approval = requestApproval(state, actor(preparer, 'ops'), { action: 'activateConfig', subject_id: id, target_digest: digest(payload), expires_at: REVENUE_EXPIRY, evidence_refs: [] }, deps);
    decideApproval(state, actor(reviewer, 'ops'), str(approval, 'approval_id'), { decision: 'approve', reason_code: 'BATCH02_SYNTHETIC_POLICY_REVIEW', expected_digest: digest(payload), permission: 'config:approve' }, deps);
    state.configs[id] = { config_id: id, kind: 'query_policy', state: 'active', payload, payload_digest: digest(payload), approval_ids: [approval.approval_id!], created_by: preparer.id };
    state.gates.query_policy = { policy_ref: id, expires_at: REVENUE_EXPIRY };
    const foreign = f.supplierB; // Existing separately owned consumer from the finance fixture; no demo bootstrap on a native state.
    const keyId = randomUUID();
    state.keys[keyId] = { key_ref_id: keyId, user_id: f.consumer.id, consumer_id: f.consumer.consumerId!, native_id: 'outcome_key', native_instance: 'outcome_instance', native_epoch: '1', alias: 'batch02 key' };
    function supply(owner = f.supplier, resource = 'outcome_resource_A') { const epoch = f.binding(owner, resource); state.supplies[resource] = { resource_id: resource, supplier_id: owner.supplierId!, user_id: owner.id, binding_epoch: epoch.binding_epoch! }; return resource; }
    function usage(requestId?: string, changes: DomainRecord = {}) {
        const req = requestId ? state.logicalRequests[requestId] : null, oid = randomUUID();
        const row: DomainRecord = { observation_id: oid, consumer_id: f.consumer.consumerId!, user_id: f.consumer.id, key_ref_id: keyId, model_id: null, state: 'held', occurred_at: req?.occurred_at ?? REVENUE_START, observed_at: REVENUE_START,
            measurement: { status: 'partial', source: 'native_usage_log', input_tokens: '4', output_tokens: '2', cache_read_tokens: null, cache_write_tokens: null, unknown_reason: 'SOURCE_ATTEMPTS_UNKNOWN' }, source_cost: null, debit_receipt: null, financial_posted: false, eligibility: 'held_pending_verification', reason_codes: ['USAGE_NOT_DEBIT_RECEIPT'],
            request_ref: null, native_source_key: randomUUID(), native_namespace: { environment: 'synthetic', instance: 'outcome_instance', epoch: '1' }, native_user_id: 'outcome_native_user', native_api_key_id: 'outcome_key', native_request_digest: req ? digest(req.request_ref).slice(7) : digest(oid).slice(7), native_actual_cost_raw: '6', ...changes };
        state.usage[oid] = row; return row;
    }
    function list(query: Record<string, unknown> = {}, user = f.consumer) { return queryProjections(context(user, { window_start: USAGE_FROM, window_end: USAGE_TO, ...query }), 'listUsage')!; }
    function summary(query: Record<string, unknown> = {}) { return queryProjections(context(f.consumer, { window_start: USAGE_FROM, window_end: USAGE_TO, ...query }), 'getUsageSummary')!; }
    function detail(id: string, user = f.consumer) { return queryProjections(context(user, {}, { id }), 'getUsageDetail')!; }
    function supplierRows(resource = supply(), user = f.supplier) { return queryProjections(context(user, { window_start: USAGE_FROM, window_end: USAGE_TO }, { id: resource }), 'listSupplyUsage')!; }
    function exportRows(format = 'jsonl') {
        exportService(context(f.consumer, {}, {}, { format, projection: 'consumer', window_start: USAGE_FROM, window_end: USAGE_TO }), 'createUsageExport');
        const row = Object.values(state.exports).at(-1)!; generateExport(state, str(row, 'export_id'), deps); return row;
    }
    function signedWindow(extra: DomainRecord = {}) { return f.evidence('usage_window_coverage', f.consumer.consumerId!, { consumer_id: f.consumer.consumerId!, native_instance: 'outcome_instance', native_epoch: '1', window_start: USAGE_FROM, window_end: USAGE_TO,
        continuation: null, gaps: [], complete_for_declared_window: true, attempt_coverage: 'complete', debit_receipt_coverage: 'complete', as_of: REVENUE_START, source_watermark: 'synthetic-exact-window', ...extra }); }
    return { ...f, state, deps, context, actor, foreign, keyId, supply, usage, list, summary, detail, supplierRows, exportRows, signedWindow, money: (amount: string) => policyMoney(f.policy, amount) };
}
export function usageItems(result: { body: unknown }): DomainRecord[] { return object(result.body).items as DomainRecord[]; }
export function usageTotals(result: { body: unknown }): DomainRecord[] { return object(result.body).totals as DomainRecord[]; }
