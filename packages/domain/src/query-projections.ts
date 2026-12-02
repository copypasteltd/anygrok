import type { DomainRecord, EngineDependencies, EngineResult, JsonValue, PlatformState } from './types.js';
import { Context } from './context.js';
import { assertPermission } from './access-control.js';
import { assertApprovalRecords, assertEvidenceRecords } from './evidence-registry.js';
import { financialPolicy, nativeToMoney, policyMoney } from './financial-policy.js';
import { assertNormalRevenueAttempt } from './revenue.js';
import { add, validateMoney } from './money.js';
import { after, assert, canonical, digest, object, str, utc } from './utils.js';
import { snapshotPage, scopedReference } from './pagination.js';

const DAY = 86_400_000;
const states = ['source_only', 'provisional', 'reconciled', 'held'];
const measurementStates = ['complete', 'partial', 'estimated', 'unknown', 'conflicting'];
const executionStates = ['succeeded', 'failed', 'cancelled', 'unknown'];
const billingStates = ['source_only', 'pending_verification', 'proven', 'posted', 'unknown'];
export interface QueryPolicy { defaultWindowMs: number; maxWindowMs: number; snapshotTtlMs: number; maxRows: number; maxBytes: number; }
/** Native reads require a referenced active policy; a boolean verified flag is not policy authority. */
export function approvedQueryPolicy(state: PlatformState, deps: EngineDependencies): QueryPolicy {
    const defaults = { defaultWindowMs: 7 * DAY, maxWindowMs: 31 * DAY, snapshotTtlMs: 900_000, maxRows: 10_000, maxBytes: 8 * 1024 * 1024 };
    const gate = state.gates.query_policy;
    if (state.demo && deps.demo && !gate) return defaults;
    assert(gate && typeof gate.policy_ref === 'string' && typeof gate.expires_at === 'string' && utc(gate.expires_at) > utc(deps.now()), 'QUERY_POLICY_UNAVAILABLE', 503);
    const config = state.configs[gate.policy_ref];
    assert(config?.kind === 'query_policy' && config.state === 'active', 'QUERY_POLICY_UNAVAILABLE', 503);
    const p = object(config.payload);
    assert(config.payload_digest === digest(p) && p.timezone === 'UTC', 'QUERY_POLICY_UNAVAILABLE', 503);
    if (!state.demo) assertApprovalRecords(state, { ids: Array.isArray(config.approval_ids) ? config.approval_ids.filter((v): v is string => typeof v === 'string') : [], action: 'activateConfig', subjectId: gate.policy_ref, targetDigest: digest(p), now: utc(deps.now()) });
    const bounded = (value: JsonValue | undefined, minimum: number, maximum: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
    assert(bounded(p.max_window_ms, 1, 31 * DAY) && bounded(p.default_window_ms, 1, p.max_window_ms) && bounded(p.snapshot_ttl_ms, 1000, 900_000), 'QUERY_POLICY_UNAVAILABLE', 503);
    const maxRows = p.max_export_rows ?? defaults.maxRows, maxBytes = p.max_export_bytes ?? defaults.maxBytes;
    assert(bounded(maxRows, 1, defaults.maxRows) && bounded(maxBytes, 1, defaults.maxBytes), 'QUERY_POLICY_UNAVAILABLE', 503);
    return { defaultWindowMs: p.default_window_ms, maxWindowMs: p.max_window_ms, snapshotTtlMs: p.snapshot_ttl_ms, maxRows, maxBytes };
}
export interface UsageFilter { window_start: string; window_end: string; key_ref_id: string | null; key_alias: string | null;
    model_ids: string[]; states: string[]; measurement_status: string | null; source_status: string | null;
    execution_status: string | null; billing_status: string | null; }
const queryFields = ['window_start', 'window_end', 'key_ref_id', 'key_alias', 'model_id', 'state', 'measurement_status', 'source_status', 'execution_status', 'billing_status', 'cursor', 'limit', 'snapshot_id'];
export function usageFilter(c: Context, query: Record<string, unknown> = c.input.query, requiredWindow = false): UsageFilter {
    assert(Object.keys(query).every(k => queryFields.includes(k)), 'INVALID_QUERY_FILTER', 422);
    const policy = approvedQueryPolicy(c.state, c.deps);
    const hasStart = query.window_start !== undefined, hasEnd = query.window_end !== undefined;
    assert(hasStart === hasEnd && (!requiredWindow || hasStart), 'WINDOW_REQUIRED', 422);
    const end = hasEnd ? utc(query.window_end) : utc(c.now);
    const start = hasStart ? utc(query.window_start) : after(end, -policy.defaultWindowMs);
    assert(start < end && Date.parse(end) - Date.parse(start) <= policy.maxWindowMs, 'INVALID_QUERY_WINDOW', 422);
    const optional = (name: string, allowed?: string[]): string | null => {
        const value = query[name];
        if (value === undefined) return null;
        assert(typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\x00-\x1f]/.test(value) && (!allowed || allowed.includes(value)), 'INVALID_QUERY_FILTER', 422);
        return value;
    };
    return { window_start: start, window_end: end, key_ref_id: optional('key_ref_id'), key_alias: optional('key_alias'),
        model_ids: query.model_id === undefined ? [] : [optional('model_id')!], states: query.state === undefined ? [] : [optional('state', states)!],
        measurement_status: optional('measurement_status', measurementStates), source_status: optional('source_status', states),
        execution_status: optional('execution_status', executionStates), billing_status: optional('billing_status', billingStates) };
}
export function matchesUsageFilter(state: PlatformState, row: DomainRecord, filter: UsageFilter): boolean {
    if (typeof row.occurred_at !== 'string') return false;
    const occurred = utc(row.occurred_at);
    if (occurred < filter.window_start || occurred >= filter.window_end) return false;
    const measurement = object(row.measurement);
    if (filter.key_ref_id !== null && row.key_ref_id !== filter.key_ref_id) return false;
    if (filter.key_alias !== null && (typeof row.key_ref_id !== 'string' || (state.keys[row.key_ref_id]?.alias ?? state.keys[row.key_ref_id]?.name) !== filter.key_alias)) return false;
    if (filter.model_ids.length && !filter.model_ids.includes(String(row.model_id))) return false;
    if (filter.states.length && !filter.states.includes(String(row.state))) return false;
    if (filter.source_status !== null && row.state !== filter.source_status) return false;
    if (filter.measurement_status !== null && measurement.status !== filter.measurement_status) return false;
    // Unknown execution/billing facts remain unknown: presence of a usage row is not success or a debit receipt.
    if (filter.execution_status !== null && (row.execution_status ?? 'unknown') !== filter.execution_status) return false;
    if (filter.billing_status !== null && (row.billing_status ?? 'unknown') !== filter.billing_status) return false;
    return true;
}
function safeStrings(value: JsonValue | undefined): string[] { return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').map(v => v.slice(0, 200)) : []; }
function nullableString(value: JsonValue | undefined): string | null { return typeof value === 'string' ? value : null; }
export function projectMeasurement(value: JsonValue | undefined): DomainRecord {
    const source = value == null ? {} : object(value);
    const knownStatus = measurementStates.includes(String(source.status));
    const count = (name: string): string | null => typeof source[name] === 'string' && /^(0|[1-9][0-9]*)$/.test(source[name]) ? source[name] : null;
    return { status: knownStatus ? source.status! : 'unknown', source: ['native_usage_log', 'upstream_reported', 'estimated', 'unknown'].includes(String(source.source)) ? source.source! : 'unknown',
        input_tokens: count('input_tokens'), output_tokens: count('output_tokens'), cache_read_tokens: count('cache_read_tokens'), cache_write_tokens: count('cache_write_tokens'),
        unknown_reason: nullableString(source.unknown_reason) ?? (knownStatus && source.status === 'complete' ? null : 'SOURCE_MEASUREMENT_INCOMPLETE') };
}
function money(value: JsonValue | undefined): DomainRecord | null { return value == null ? null : { ...validateMoney(value) }; }
function record(value: JsonValue | undefined): DomainRecord { return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function ref(c: Context, projection: string, identity: JsonValue): string {
    return scopedReference(c.deps, { projection, owner: c.user.id, consumer: c.user.consumerId, environment: c.deps.environment ?? null, identity });
}
function refs(c: Context, projection: string, ids: string[]): string[] { return [...new Set(ids)].map(id => ref(c, projection, id)).sort(); }
function proof(c: Context, id: string, kind: string, subject: string): DomainRecord | null {
    try {
        const rows = assertEvidenceRecords(c.state, { ids: [id], kind, subjectId: subject, now: c.now,
            ...(c.deps.environment ? { environment: c.deps.environment } : {}), allowSimulation: c.state.demo,
            methods: kind === 'usage_window_coverage' || kind === 'related_party_clearance' ? ['provider_signature', 'native_http_verifier', 'independent_reconciliation'] : ['provider_signature', 'native_http_verifier'] });
        const e = rows[0]!;
        const receipt = { kind: e.kind!, subject_id: e.subject_id!, target_digest: e.target_digest!, payload: e.payload!, payload_digest: e.payload_digest!,
            environment: e.environment!, instance: e.instance ?? null, epoch: e.epoch ?? null, issued_at: e.issued_at!, expires_at: e.expires_at!, source_ref: e.source_ref!, simulation: e.simulation! };
        if (e.simulation !== c.state.demo || e.receipt_digest !== digest(receipt)) return null;
        return record(e.payload);
    } catch { return null; }
}
/** A cached request is an index, not authority for identity or attempt completeness. */
function requestProof(c: Context, req: DomainRecord): { fact: DomainRecord; id: string } | null {
    const id = nullableString(req.logical_request_id), consumer = c.state.consumers[String(req.consumer_id)];
    if (!id || !consumer || consumer.user_id !== req.user_id || !['key_ref', 'request_ref', 'pricing_version_id', 'occurred_at', 'policy_id', 'native_debit_ref', 'native_instance', 'native_epoch'].every(key => typeof req[key] === 'string')) return null;
    const identity = { consumer_id: req.consumer_id!, key_ref: req.key_ref!, request_ref: req.request_ref!, pricing_version_id: req.pricing_version_id!, occurred_at: req.occurred_at!, policy_id: req.policy_id!, native_debit_ref: req.native_debit_ref!, native_instance: req.native_instance!, native_epoch: req.native_epoch! };
    if (req.identity_digest !== digest(identity)) return null;
    for (const eid of safeStrings(req.evidence_ids)) {
        const fact = proof(c, eid, 'native_debit_receipt', id), e = c.state.evidenceRecords[eid];
        if (!fact || fact.conclusion !== 'committed' || fact.authority !== 'individual_commit' || fact.logical_request_id !== id ||
            typeof fact.native_user_ref !== 'string' || fact.consumer_id !== consumer.consumer_id ||
            e?.instance !== req.native_instance || e?.epoch !== req.native_epoch) continue;
        if (Object.entries(identity).every(([key, value]) => digest(fact[key] ?? null) === digest(value))) return { fact, id: eid };
    }
    return null;
}
function verifiedAttempt(c: Context, req: DomainRecord, row: DomainRecord): DomainRecord | null {
    const fact = typeof row.evidence_id === 'string' ? proof(c, row.evidence_id, 'attempt_receipt', String(req.logical_request_id)) : null;
    const e = c.state.evidenceRecords[String(row.evidence_id)];
    if (!fact || row.fact_digest !== digest(fact) || fact.attempt_id !== row.attempt_id || fact.logical_request_id !== req.logical_request_id ||
        fact.native_instance !== req.native_instance || fact.native_epoch !== req.native_epoch || e?.instance !== req.native_instance || e?.epoch !== req.native_epoch) return null;
    for (const [key, value] of Object.entries(fact)) if (digest(row[key] ?? null) !== digest(value)) return null;
    return fact;
}
function attemptMeasurement(c: Context, req: DomainRecord, a: DomainRecord): DomainRecord {
    const m = typeof a.metering_evidence_id === 'string' ? proof(c, a.metering_evidence_id, 'attempt_metering', String(req.logical_request_id)) : null;
    const keys = ['logical_request_id', 'attempt_id', 'native_instance', 'native_epoch', 'native_account_id', 'economic_subject_key', 'started_at', 'completed_at'];
    if (!m || !keys.every(key => digest(m[key] ?? null) === digest(a[key] ?? null))) return projectMeasurement(undefined);
    const counts = record(m.measurements), known = ['upstream_reported', 'platform_measured'].includes(String(m.source)) && Object.keys(counts).length > 0 && Object.values(counts).every(n => typeof n === 'string' && /^(0|[1-9][0-9]*)$/.test(n));
    return projectMeasurement({ ...counts, status: known ? 'complete' : 'partial', source: m.source === 'platform_measured' ? 'upstream_reported' : m.source ?? 'unknown', unknown_reason: known ? null : 'ATTEMPT_MEASUREMENT_INCOMPLETE' });
}
const attemptOutcomes = ['succeeded', 'failed', 'cancelled', 'timed_out', 'partial', 'unknown'];
function requestAttempts(c: Context, req: DomainRecord): { rows: DomainRecord[]; complete: boolean; execution: string } {
    const raw = Object.values(c.state.attempts).filter(a => a.logical_request_id === req.logical_request_id), verified = raw.map(row => ({ row, fact: verifiedAttempt(c, req, row) }));
    const rows = verified.map(({ row, fact }) => ({ attempt_ref: ref(c, 'consumer_attempt', row.attempt_id ?? digest(row)),
        outcome: fact && attemptOutcomes.includes(String(fact.outcome)) ? fact.outcome! : 'unknown', started_at: fact?.started_at ?? null, completed_at: fact?.completed_at ?? null,
        measurement: fact ? attemptMeasurement(c, req, fact) : projectMeasurement(undefined), proof_refs: fact ? refs(c, 'consumer_proof', [String(row.evidence_id), ...safeStrings([fact.metering_evidence_id ?? null])]) : [] }));
    const request = requestProof(c, req), facts = request ? [request.fact] : [];
    // A separately verified request-scoped basis can declare the exact set. Cached request flags never do.
    for (const e of Object.values(c.state.evidenceRecords)) if (e.kind === 'revenue_basis' && e.subject_id === req.logical_request_id) {
        const fact = proof(c, String(e.evidence_id), 'revenue_basis', String(req.logical_request_id));
        if (fact && fact.pricing_version_id === req.pricing_version_id && fact.policy_digest === c.state.financialPolicies[String(req.policy_id)]?.payload_digest && e.instance === req.native_instance && e.epoch === req.native_epoch) facts.push(fact);
    }
    const ids = raw.map(a => String(a.attempt_id)).sort(), complete = !!request && raw.length > 0 && verified.every(a => a.fact !== null) && facts.some(f => {
        if (f.attempt_coverage !== 'complete' || !Array.isArray(f.attempt_ids) || f.attempt_ids.some(id => typeof id !== 'string')) return false;
        const declared = f.attempt_ids as string[]; return declared.length === new Set(declared).size && canonical([...declared].sort()) === canonical(ids);
    });
    const outcomes = rows.map(a => String(a.outcome));
    const execution = !complete || outcomes.some(o => o === 'unknown' || o === 'partial') ? 'unknown' : outcomes.includes('succeeded') ? 'succeeded' : outcomes.every(o => o === 'cancelled') ? 'cancelled' : 'failed';
    return { rows, complete, execution };
}
/** Validate the actual posted entry, source, owner, amount, policy and original evidence, not a status flag. */
function postedJournal(c: Context, row: DomainRecord, amount: DomainRecord, kind: 'consumption_mirror' | 'supply_earning'): boolean {
    const journal = c.state.journals[String(row.journal_id)], policy = c.state.financialPolicies[String(row.policy_id)], payload = record(policy?.payload);
    if (!journal || journal.status !== 'posted' || journal.kind !== kind || journal.source_id !== (kind === 'consumption_mirror' ? row.mirror_id : row.earning_id) || journal.policy_id !== row.policy_id ||
        journal.currency !== amount.currency_config_id || payload.currency_config_id !== amount.currency_config_id || payload.monetary_scale_version_id !== amount.monetary_scale_version_id || policy?.payload_digest !== digest(payload) || journal.simulation !== c.state.demo) return false;
    const ids = safeStrings(journal.evidence_ids);
    if (!ids.length || !safeStrings(row.evidence_ids).every(id => ids.includes(id)) || !ids.every(id => { const e = c.state.evidenceRecords[id]; return e && proof(c, id, String(e.kind), String(e.subject_id)) !== null; })) return false;
    if (!Array.isArray(journal.lines)) return false;
    const lines = journal.lines.map(v => record(v));
    if (!lines.every(l => typeof l.amount === 'string' && /^(0|[1-9][0-9]*)([.][0-9]+)?$/.test(l.amount))) return false;
    const command = { businessKey: journal.business_key!, kind: journal.kind!, currency: journal.currency!, sourceId: journal.source_id!, simulation: journal.simulation!, policyId: journal.policy_id!, evidenceIds: journal.evidence_ids!, lines: journal.lines! };
    if (journal.digest !== digest(command)) return false;
    const sum = (selected: DomainRecord[]) => add(...selected.map(l => String(l.amount)));
    const debits = sum(lines.filter(l => l.side === 'debit')), credits = sum(lines.filter(l => l.side === 'credit'));
    if (debits !== credits || debits !== amount.amount) return false;
    if (kind === 'consumption_mirror') return sum(lines.filter(l => l.owner === row.consumer_id && l.side === 'debit' && ['prepaid_paid', 'prepaid_bonus'].includes(String(l.account)))) === amount.amount && sum(lines.filter(l => l.owner === 'platform' && l.account === 'earned_revenue' && l.side === 'credit')) === amount.amount;
    return sum(lines.filter(l => l.owner === row.supplier_id && l.account === 'payable_pending' && l.side === 'credit')) === amount.amount && sum(lines.filter(l => l.owner === 'platform' && l.account === 'supply_cost' && l.side === 'debit')) === amount.amount;
}
function mirrorProof(c: Context, req: DomainRecord, mirror: DomainRecord): { amount: DomainRecord; receipt: DomainRecord; posted: boolean } | null {
    const p = requestProof(c, req), item = c.state.billingItems[String(mirror.mirror_id)];
    if (!p || !item || mirror.logical_request_id !== req.logical_request_id || mirror.consumer_id !== req.consumer_id || mirror.user_id !== req.user_id || !safeStrings(mirror.evidence_ids).includes(p.id)) return null;
    const core = { logical_request_id: mirror.logical_request_id!, consumer_id: mirror.consumer_id!, economic_key: mirror.economic_key!, item_ref: mirror.item_ref!, native_amount: mirror.native_amount!, amount: mirror.amount!, policy_id: mirror.policy_id!, occurred_at: mirror.occurred_at! };
    if (mirror.fact_digest !== digest(core) || item.mirror_id !== mirror.mirror_id || item.billing_item_id !== mirror.mirror_id || !Object.entries(core).every(([key, value]) => digest(item[key] ?? null) === digest(value))) return null;
    const native = Array.isArray(p.fact.billing_items) ? p.fact.billing_items.map(v => record(v)).find(i => i.item_ref === mirror.item_ref && i.native_amount === mirror.native_amount) : null;
    if (!native || mirror.economic_key !== digest({ instance: req.native_instance, epoch: req.native_epoch, debit: req.native_debit_ref, item: mirror.item_ref })) return null;
    const amount = money(mirror.amount); if (!amount) return null;
    const policy = c.state.financialPolicies[String(req.policy_id)], payload = record(policy?.payload);
    if (policy?.payload_digest !== digest(payload) || amount.currency_config_id !== payload.currency_config_id || amount.monetary_scale_version_id !== payload.monetary_scale_version_id) return null;
    try { const approved = financialPolicy(c.state, c.deps, String(req.policy_id), String(req.occurred_at)); if (p.fact.native_unit !== approved.nativeUnit || canonical(policyMoney(approved, nativeToMoney(approved, String(mirror.native_amount)).amount)) !== canonical(amount)) return null; } catch { return null; }
    const posted = mirror.status === 'posted' && postedJournal(c, mirror, amount, 'consumption_mirror');
    return { amount, posted, receipt: { receipt_id: ref(c, 'consumer_proof', p.id), debit_operation_id: ref(c, 'consumer_debit', [req.native_instance!, req.native_epoch!, req.native_debit_ref!]),
        billing_item_id: ref(c, 'consumer_item', mirror.economic_key!), amount, authority: 'independently_verified_original_receipt', evidence_refs: refs(c, 'consumer_proof', safeStrings(mirror.evidence_ids)) } };
}
function projectReceipt(value: JsonValue | undefined): DomainRecord | null {
    if (value == null) return null; const receipt = object(value);
    assert(['atomic_debit_receipt', 'independently_verified_original_receipt'].includes(String(receipt.authority)), 'INVALID_DEBIT_RECEIPT_AUTHORITY', 409);
    return { receipt_id: str(receipt, 'receipt_id'), debit_operation_id: str(receipt, 'debit_operation_id'), billing_item_id: str(receipt, 'billing_item_id'), amount: money(receipt.amount), authority: receipt.authority!, evidence_refs: safeStrings(receipt.evidence_refs) };
}
/** Only the assembled owner projection can carry proven billing; a source log cannot assert it. */
export function projectUsageObservation(row: DomainRecord): DomainRecord {
    assert(states.includes(String(row.state)), 'INVALID_SOURCE_STATE', 409);
    const assembled = ['native_usage', 'verified_billing', 'joined'].includes(String(row.source)) && Array.isArray(row.source_refs) && Array.isArray(row.proof_refs);
    const attempts = assembled && Array.isArray(row.attempts) ? row.attempts.map(a => { const v = record(a); return { attempt_ref: v.attempt_ref!, outcome: attemptOutcomes.includes(String(v.outcome)) ? v.outcome! : 'unknown', started_at: v.started_at ?? null, completed_at: v.completed_at ?? null, measurement: projectMeasurement(v.measurement), proof_refs: safeStrings(v.proof_refs) }; }) : [];
    return { observation_id: str(row, 'observation_id'), consumer_id: str(row, 'consumer_id'), key_ref_id: nullableString(row.key_ref_id), model_id: nullableString(row.model_id), state: row.state!,
        occurred_at: row.occurred_at == null ? null : utc(row.occurred_at), observed_at: utc(row.observed_at), measurement: projectMeasurement(row.measurement), source_cost: money(row.source_cost),
        debit_receipt: assembled ? projectReceipt(row.debit_receipt) : null, pricing_version_id: nullableString(row.pricing_version_id), financial_posted: assembled && row.financial_posted === true,
        eligibility: assembled && ['held_pending_verification', 'excluded', 'verified'].includes(String(row.eligibility)) ? row.eligibility! : 'held_pending_verification',
        reason_codes: safeStrings(row.reason_codes), request_ref: nullableString(row.request_ref), attempt_coverage: assembled && row.attempt_coverage === 'complete' ? 'complete' : 'not_complete',
        execution_status: assembled && executionStates.includes(String(row.execution_status)) ? row.execution_status! : 'unknown', billing_status: assembled && billingStates.includes(String(row.billing_status)) ? row.billing_status! : 'unknown', source_status: row.state!,
        latency_ms: typeof row.latency_ms === 'number' && Number.isSafeInteger(row.latency_ms) && row.latency_ms >= 0 ? row.latency_ms : null, error_class: nullableString(row.error_class),
        source: assembled ? row.source! : 'native_usage', source_refs: assembled ? safeStrings(row.source_refs) : [], proof_refs: assembled ? safeStrings(row.proof_refs) : [],
        economic_item_ref: assembled ? nullableString(row.economic_item_ref) : null, billed_amount: assembled ? money(row.billed_amount) : null, attempts };
}
function consumerScope(c: Context, filter: UsageFilter): DomainRecord {
    assert(c.actor?.audience === 'app', 'AUDIENCE_MISMATCH', 403); assertPermission(c.state, c.actor, 'usage:read', c.now);
    const consumer = c.consumer(); assert(consumer.user_id === c.user.id, 'NOT_FOUND', 404);
    if (filter.key_ref_id !== null) { const key = c.state.keys[filter.key_ref_id]; assert(key?.user_id === c.user.id && key.consumer_id === consumer.consumer_id, 'NOT_FOUND', 404); }
    return consumer;
}
function ownerKey(c: Context, consumer: DomainRecord, row: DomainRecord): DomainRecord | null {
    const key = c.state.keys[String(row.key_ref_id)]; return key?.user_id === c.user.id && key.consumer_id === consumer.consumer_id ? key : null;
}
function sourceRow(c: Context, row: DomainRecord): DomainRecord {
    const native = typeof row.native_source_key === 'string' ? [row.native_namespace ?? null, row.native_source_key] : null;
    // Same native row with changed content is not safe to collapse into one source subtotal.
    const sourceIdentity = native ? [native, row.native_request_digest ?? null, row.native_api_key_id ?? null, row.occurred_at ?? null, row.source_cost ?? null, row.measurement ?? null] : [row.observation_id!];
    return { ...projectUsageObservation({ ...row, source: undefined } as unknown as DomainRecord),
        observation_id: native ? ref(c, 'consumer_native_observation', native) : str(row, 'observation_id'), source: 'native_usage', source_refs: [ref(c, 'consumer_source', sourceIdentity)], proof_refs: [],
        request_ref: row.request_ref == null ? null : ref(c, 'consumer_request', [row.native_namespace ?? null, row.request_ref]), financial_posted: false, debit_receipt: null, billed_amount: null, economic_item_ref: null,
        billing_status: 'source_only', eligibility: row.eligibility === 'excluded' ? 'excluded' : 'held_pending_verification' };
}
function exactSourceJoin(c: Context, consumer: DomainRecord, usage: DomainRecord, req: DomainRecord): boolean {
    const key = ownerKey(c, consumer, usage), ns = record(usage.native_namespace);
    if (!key || typeof usage.native_request_digest !== 'string' || typeof usage.native_api_key_id !== 'string' || typeof req.request_ref !== 'string' || usage.occurred_at !== req.occurred_at ||
        usage.native_user_id !== requestProof(c, req)?.fact.native_user_ref || usage.native_api_key_id !== key.native_id || key.native_instance !== req.native_instance || key.native_epoch !== req.native_epoch ||
        ns.environment !== c.deps.environment || ns.instance !== req.native_instance || ns.epoch !== req.native_epoch) return false;
    return usage.native_request_digest === digest(req.request_ref).slice(7) && [key.native_id, key.native_key_ref, key.key_ref_id].includes(req.key_ref);
}
/** One economic item row per mirror, plus conservatively retained unmatched source observations. */
export function consumerUsageRows(c: Context, filter: UsageFilter): DomainRecord[] {
    const consumer = consumerScope(c, filter), usage = Object.values(c.state.usage).filter(row => row.consumer_id === consumer.consumer_id && (row.user_id == null || row.user_id === c.user.id));
    const rows: DomainRecord[] = [], joined = new Set<DomainRecord>(), requests = Object.values(c.state.logicalRequests).filter(req => req.consumer_id === consumer.consumer_id && req.user_id === c.user.id && requestProof(c, req));
    for (const req of requests) {
        const mirrors = Object.values(c.state.billingMirrors).filter(m => m.logical_request_id === req.logical_request_id && m.consumer_id === consumer.consumer_id && m.user_id === c.user.id);
        const matched = usage.filter(u => exactSourceJoin(c, consumer, u, req)), attempts = requestAttempts(c, req);
        // One source observation and one item is unambiguous. Multiple source rows/items stay distinct; never clone costs per item.
        const source = matched.length === 1 && mirrors.length === 1 ? matched[0] : undefined;
        for (const mirror of mirrors) {
            const verified = mirrorProof(c, req, mirror); if (!verified) continue;
            if (source) joined.add(source);
            const key = source ? ownerKey(c, consumer, source) : Object.values(c.state.keys).find(k => k.user_id === c.user.id && k.consumer_id === consumer.consumer_id && k.native_instance === req.native_instance && k.native_epoch === req.native_epoch && [k.key_ref_id, k.native_id, k.native_key_ref].includes(req.key_ref));
            const sourceProjection = source ? sourceRow(c, source) : null;
            rows.push({ observation_id: ref(c, 'consumer_economic_observation', [req.native_instance!, req.native_epoch!, mirror.economic_key!]), consumer_id: consumer.consumer_id!, key_ref_id: key?.key_ref_id ?? null, model_id: sourceProjection?.model_id ?? req.model_id ?? null,
                occurred_at: req.occurred_at!, observed_at: sourceProjection?.observed_at ?? c.state.evidenceRecords[requestProof(c, req)!.id]?.verified_at ?? req.occurred_at!,
                state: sourceProjection?.state ?? 'reconciled', measurement: sourceProjection?.measurement ?? projectMeasurement(undefined), source_cost: sourceProjection?.source_cost ?? null,
                debit_receipt: verified.receipt, billed_amount: verified.amount, economic_item_ref: ref(c, 'consumer_item', mirror.economic_key!), pricing_version_id: req.pricing_version_id ?? null, financial_posted: verified.posted,
                eligibility: verified.posted ? 'verified' : 'held_pending_verification', reason_codes: [...safeStrings(sourceProjection?.reason_codes), ...safeStrings(mirror.reason_codes), ...(source ? [] : ['SOURCE_USAGE_UNAVAILABLE']), ...(verified.posted || mirror.status !== 'posted' ? [] : ['POSTED_JOURNAL_UNVERIFIED'])],
                request_ref: ref(c, 'consumer_request', [req.native_instance!, req.native_epoch!, req.request_ref!]), attempt_coverage: attempts.complete ? 'complete' : 'not_complete', execution_status: attempts.execution,
                billing_status: verified.posted ? 'posted' : 'proven', source_status: sourceProjection?.state ?? 'reconciled', latency_ms: sourceProjection?.latency_ms ?? null, error_class: sourceProjection?.error_class ?? null,
                source: source ? 'joined' : 'verified_billing', source_refs: sourceProjection?.source_refs ?? [], proof_refs: refs(c, 'consumer_proof', safeStrings(mirror.evidence_ids)), attempts: attempts.rows });
        }
    }
    for (const row of usage) if (!joined.has(row)) { const projected = sourceRow(c, row); if (row.key_ref_id != null && !ownerKey(c, consumer, row)) { projected.key_ref_id = null; projected.reason_codes = [...safeStrings(projected.reason_codes), 'KEY_OWNER_UNRESOLVED']; } rows.push(projected); }
    return rows.filter(row => (filter.key_alias === null || ownerKey(c, consumer, row)) && matchesUsageFilter(c.state, row, filter));
}

function supplierEpoch(c: Context, resource: DomainRecord, row: DomainRecord, supplier: DomainRecord): DomainRecord | null {
    if (row.resource_id !== resource.resource_id || typeof row.binding_epoch !== 'string') return null;
    const e = c.state.bindingEpochs[String(row.resource_id) + '/' + row.binding_epoch] ?? Object.values(c.state.bindingEpochs).find(e => e.resource_id === row.resource_id && e.binding_epoch === row.binding_epoch);
    return e?.user_id === c.user.id && e.supplier_id === supplier.supplier_id ? e : null;
}
function supplierRows(c: Context, filter: UsageFilter): DomainRecord[] {
    assert(c.actor?.audience === 'app', 'AUDIENCE_MISMATCH', 403); assertPermission(c.state, c.actor, 'supply:read', c.now);
    const resource = c.owned(c.state.supplies), supplier = c.supplier(); assert(resource.supplier_id === supplier.supplier_id, 'NOT_FOUND', 404);
    assert(filter.key_ref_id === null && filter.key_alias === null && filter.execution_status === null && filter.billing_status === null, 'FILTER_NOT_AVAILABLE_FOR_PROJECTION', 422);
    const rows: DomainRecord[] = [], used = new Set<DomainRecord>();
    for (const a of Object.values(c.state.attempts)) {
        const epoch = supplierEpoch(c, resource, a, supplier), req = c.state.logicalRequests[String(a.logical_request_id)];
        if (!epoch || !req || a.supplier_id !== supplier.supplier_id || a.ownership_version_id !== epoch.ownership_version_id || !requestProof(c, req)) continue;
        const fact = verifiedAttempt(c, req, a); if (!fact) continue;
        const ns = record(epoch.native_namespace);
        // Historical native identity must be this owned resource epoch, never a final/current account guess.
        if (fact.native_account_id != null && epoch.native_account_id !== fact.native_account_id || fact.economic_subject_key != null && epoch.economic_subject_key !== fact.economic_subject_key ||
            ns.environment !== c.deps.environment || ns.instance_id !== fact.native_instance || ns.instance_epoch !== fact.native_epoch) continue;
        const usage = Object.values(c.state.usage).filter(u => supplierEpoch(c, resource, u, supplier) && u.attempt_id === a.attempt_id && u.occurred_at === a.started_at);
        const source = usage.length === 1 ? usage[0] : undefined; if (source) used.add(source);
        const earnings = Object.values(c.state.earnings).filter(e => e.attempt_id === a.attempt_id && e.logical_request_id === req.logical_request_id && e.supplier_id === supplier.supplier_id && e.user_id === c.user.id && e.resource_id === resource.resource_id && e.binding_epoch === epoch.binding_epoch && e.ownership_version_id === epoch.ownership_version_id);
        for (const earning of earnings.length ? earnings : [null]) {
            const reasons = earning ? safeStrings(earning.reason_codes) : ['CONTRIBUTION_EVIDENCE_REQUIRES_SEPARATE_VERIFICATION'];
            const amount = earning ? money(earning.amount) : null, mirror = earning ? c.state.billingMirrors[String(earning.mirror_id)] : null;
            const mirrorVerified = mirror ? mirrorProof(c, req, mirror) : null;
            const basisId = earning ? typeof earning.revenue_basis_evidence_id==='string'&&safeStrings(earning.evidence_ids).includes(earning.revenue_basis_evidence_id)?earning.revenue_basis_evidence_id:safeStrings(earning.evidence_ids).find(id => c.state.evidenceRecords[id]?.kind === 'revenue_basis') : undefined;
            const basis = basisId ? proof(c, basisId, 'revenue_basis', String(req.logical_request_id)) : null;
            const ownProof = !!earning && !!basis && basis.pricing_version_id === req.pricing_version_id && basis.policy_digest === c.state.financialPolicies[String(req.policy_id)]?.payload_digest && safeStrings(basis.attempt_ids).includes(String(a.attempt_id)) && safeStrings(earning.evidence_ids).includes(String(a.evidence_id)) && mirrorVerified?.posted === true &&
                earning.billing_item_id === mirror?.mirror_id && earning.policy_id === req.policy_id && earning.business_key === digest({ mirror: mirror?.economic_key, attempt: a.attempt_id, supplier: epoch.supplier_id }) &&
                safeStrings(earning.evidence_ids).every(id => { const e = c.state.evidenceRecords[id]; return e && proof(c, id, String(e.kind), String(e.subject_id)) !== null; });
            let normal = false; try { assertNormalRevenueAttempt(c.state, c.deps, String(a.attempt_id)); normal = true; } catch { /* Partial original facts remain pending. */ }
            const permit = typeof a.eligibility_evidence_id === 'string' ? proof(c, a.eligibility_evidence_id, 'supply_eligibility', String(a.resource_id)) : null;
            const relation = typeof a.related_party_evidence_id === 'string' ? proof(c, a.related_party_evidence_id, 'related_party_clearance', String(req.consumer_id)) : null;
            const eligible = permit?.binding_epoch === a.binding_epoch && permit?.ownership_version_id === epoch.ownership_version_id && permit?.supplier_id === epoch.supplier_id && permit?.authorization === 'commercial_included' &&
                typeof a.started_at === 'string' && typeof permit.valid_from === 'string' && permit.valid_from <= a.started_at && typeof permit.valid_until === 'string' && permit.valid_until > a.started_at && relation?.supplier_id === epoch.supplier_id && relation?.classification === 'clear' && relation?.request_id === req.logical_request_id;
            const posted = ownProof && amount !== null && postedJournal(c, earning!, amount, 'supply_earning');
            const qualified = ownProof && normal && eligible && earning?.status === 'eligible' && amount !== null && (posted || amount.amount === '0');
            const excluded = ownProof && earning?.status === 'excluded' && amount?.amount === '0' && fact.outcome !== 'unknown' && requestAttempts(c, req).complete;
            const earningPosted = qualified && posted;
            rows.push({ contribution_ref: ref(c, 'supplier_contribution', [resource.resource_id!, epoch.binding_epoch!, a.attempt_id!, earning?.earning_id ?? null]),
                resource_id: resource.resource_id!, binding_epoch: epoch.binding_epoch!, occurred_at: fact.started_at ?? req.occurred_at ?? null,
                measurement: attemptMeasurement(c, req, fact), state: source && states.includes(String(source.state)) ? source.state! : qualified || excluded ? 'reconciled' : 'held',
                earning_ref: earning ? ref(c, 'supplier_earning', earning.earning_id!) : null, eligibility: excluded ? 'excluded' : qualified ? 'verified' : 'held_pending_verification',
                reason_codes: [...new Set([...reasons, ...(ownProof || !earning ? [] : ['EARNING_PROOF_UNAVAILABLE']), ...(source ? [] : ['SOURCE_USAGE_UNAVAILABLE'])])],
                source: source ? 'joined' : 'verified_billing', source_refs: source ? refs(c, 'supplier_source', [String(source.native_source_key ?? source.observation_id)]) : [],
                proof_refs: refs(c, 'supplier_proof', [String(a.evidence_id), ...safeStrings(earning?.evidence_ids)]), attempt_ref: ref(c, 'supplier_attempt', [resource.resource_id!, epoch.binding_epoch!, a.attempt_id!]),
                attempt_outcome: attemptOutcomes.includes(String(fact.outcome)) ? fact.outcome! : 'unknown', started_at: fact.started_at ?? null, completed_at: fact.completed_at ?? null,
                earning_status: excluded ? 'excluded' : qualified ? 'qualified' : 'pending', earned_amount: qualified || excluded ? amount : null, earning_posted: earningPosted,
                model_id: source?.model_id ?? null });
        }
    }
    for (const row of Object.values(c.state.usage)) {
        const epoch = supplierEpoch(c, resource, row, supplier); if (!epoch || used.has(row)) continue;
        rows.push({ contribution_ref: ref(c, 'supplier_contribution_source', [resource.resource_id!, epoch.binding_epoch!, row.native_source_key ?? row.observation_id!]),
            resource_id: resource.resource_id!, binding_epoch: epoch.binding_epoch!, occurred_at: row.occurred_at ?? null, measurement: projectMeasurement(row.measurement),
            state: states.includes(String(row.state)) ? row.state! : 'held', earning_ref: null, eligibility: row.eligibility === 'excluded' ? 'excluded' : 'held_pending_verification',
            reason_codes: ['CONTRIBUTION_EVIDENCE_REQUIRES_SEPARATE_VERIFICATION', 'ATTEMPT_COVERAGE_UNAVAILABLE', ...(c.state.demo ? ['SIMULATION_ONLY'] : [])],
            source: 'native_usage', source_refs: refs(c, 'supplier_source', [String(row.native_source_key ?? row.observation_id)]), proof_refs: [], attempt_ref: null,
            attempt_outcome: 'unknown', started_at: null, completed_at: null, earning_status: 'pending', earned_amount: null, earning_posted: false, model_id: row.model_id ?? null });
    }
    return rows.filter(row => matchesUsageFilter(c.state, row, filter)).map(row => { const { model_id, ...dto } = row; return dto; });
}
/** Window completeness requires an independent signed declaration of exactly this owner, namespace and range. */
export function usageCoverage(c: Context, filter: UsageFilter, rows: DomainRecord[]): DomainRecord {
    const supplierView = !!c.input.params.id && !!c.state.supplies[c.input.params.id], consumerId = !supplierView && c.actor?.audience === 'app' ? c.user.consumerId : null;
    const consumer = consumerId ? c.state.consumers[consumerId] : null;
    const scans = Object.values(c.state.scanRuns).filter(run => !supplierView && run.kind === 'usage_scan' && record(run.scope).consumer_id === consumerId &&
        (!run.namespace || record(run.namespace).environment === (consumer?.environment ?? c.deps.environment) && record(run.namespace).instance === consumer?.native_instance && record(run.namespace).epoch === consumer?.native_epoch) &&
        typeof run.window_start === 'string' && run.window_start <= filter.window_start && typeof run.window_end === 'string' && run.window_end >= filter.window_end);
    const scan = scans.sort((a, b) => String(b.as_of ?? '').localeCompare(String(a.as_of ?? '')))[0];
    const latest = rows.map(row => row.observed_at ?? row.completed_at ?? row.occurred_at).filter((v): v is string => typeof v === 'string').sort().at(-1);
    const signed = !supplierView && consumerId ? Object.values(c.state.evidenceRecords).map(e => e.kind === 'usage_window_coverage' && e.subject_id === consumerId ? proof(c, String(e.evidence_id), 'usage_window_coverage', consumerId) : null).find(p =>
        p && p.consumer_id === consumerId && p.native_instance === consumer?.native_instance && p.native_epoch === consumer?.native_epoch && p.window_start === filter.window_start && p.window_end === filter.window_end && p.continuation === null && Array.isArray(p.gaps) && p.gaps.length === 0 && p.complete_for_declared_window === true) : null;
    const attemptsComplete = signed?.attempt_coverage === 'complete', receiptsComplete = signed?.debit_receipt_coverage === 'complete';
    const receipts = rows.filter(row => row.debit_receipt != null), sourceOnly = rows.some(row => row.debit_receipt == null);
    const gaps = [...(scan ? safeStrings(scan.gaps) : ['SOURCE_SCAN_COVERAGE_UNAVAILABLE']), ...(!attemptsComplete ? ['ATTEMPT_COVERAGE_UNAVAILABLE'] : []), ...(!receiptsComplete ? ['NATIVE_USAGE_IS_NOT_DEBIT_RECEIPT', 'DEBIT_RECEIPT_WINDOW_COVERAGE_UNAVAILABLE'] : [])];
    if (scan && !['completed', 'complete'].includes(String(scan.status))) gaps.push('SOURCE_SCAN_INCOMPLETE');
    return { as_of: typeof signed?.as_of === 'string' ? signed.as_of : typeof scan?.as_of === 'string' ? scan.as_of : latest ?? c.state.createdAt,
        source_watermark: typeof signed?.source_watermark === 'string' ? signed.source_watermark : typeof scan?.source_watermark === 'string' ? scan.source_watermark : null,
        window_start: filter.window_start, window_end: filter.window_end, complete_for_declared_window: !!signed,
        attempt_coverage: attemptsComplete ? 'complete' : 'not_complete', debit_receipt_coverage: receiptsComplete ? 'complete' : receipts.length ? sourceOnly ? 'partial' : 'known_items' : 'none', gaps: [...new Set(gaps)] };
}
function summarize(rows: DomainRecord[], coverage: DomainRecord): DomainRecord {
    const buckets = new Map<string, { status: string; count: number; source: string | null; posted: string | null; currency: string; scale: string }>();
    const unknown = rows.filter(row => row.source_cost == null).length, sourceRefs = new Set<string>(), economic = new Set<string>();
    const bucketFor = (amount: DomainRecord, status: string) => { const key = canonical([amount.currency_config_id, amount.monetary_scale_version_id, status]);
        const bucket = buckets.get(key) ?? { status, count: 0, source: null, posted: null, currency: String(amount.currency_config_id), scale: String(amount.monetary_scale_version_id) }; buckets.set(key, bucket); return bucket; };
    for (const row of rows) {
        if (row.source_cost != null) {
            const ids = safeStrings(row.source_refs), key = ids.length ? canonical(ids) : String(row.observation_id);
            if (!sourceRefs.has(key)) { sourceRefs.add(key); const cost = validateMoney(row.source_cost), measurement = record(row.measurement), status = measurementStates.includes(String(measurement.status)) ? String(measurement.status) : 'unknown';
                const bucket = bucketFor({ ...cost }, status); bucket.count++; bucket.source = add(bucket.source ?? '0', cost.amount); }
        }
        if (row.financial_posted === true && row.billing_status === 'posted' && row.debit_receipt != null && typeof row.economic_item_ref === 'string' && !economic.has(row.economic_item_ref)) {
            economic.add(row.economic_item_ref); const amount = validateMoney(record(row.debit_receipt).amount), measurement = record(row.measurement), status = measurementStates.includes(String(measurement.status)) ? String(measurement.status) : 'unknown', bucket = bucketFor({ ...amount }, status);
            bucket.posted = add(bucket.posted ?? '0', amount.amount); const cost = row.source_cost == null ? null : validateMoney(row.source_cost); if (!cost || cost.currency_config_id !== amount.currency_config_id || cost.monetary_scale_version_id !== amount.monetary_scale_version_id) bucket.count++;
        }
    }
    const totals: DomainRecord[] = [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, b]) => ({ measurement_status: unknown && b.status === 'complete' ? 'partial' : b.status, count: String(b.count),
        source_cost: b.source === null ? null : { amount: b.source, currency_config_id: b.currency, monetary_scale_version_id: b.scale }, proven_posted_amount: b.posted === null ? null : { amount: b.posted, currency_config_id: b.currency, monetary_scale_version_id: b.scale } }));
    const unbucketed = rows.filter(row => row.source_cost == null && !(row.financial_posted === true && row.billing_status === 'posted')).length;
    if (unbucketed) totals.push({ measurement_status: 'unknown', count: String(unbucketed), source_cost: null, proven_posted_amount: null });
    const gaps = safeStrings(coverage.gaps); if (unknown) gaps.push('UNKNOWN_SOURCE_COST_ITEMS:' + unknown, 'KNOWN_SOURCE_COST_SUBTOTAL_ONLY');
    return { totals, coverage: { ...coverage, gaps: [...new Set(gaps)] } };
}
/** Public audit DTOs are detached allowlists, never edits to the retained/hash-chained facts. */
function projectAudit(row: DomainRecord): DomainRecord {
    const code = (value: JsonValue | undefined): string | null => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_.:-]{0,119}$/.test(value) ? value : null;
    const reference = (value: JsonValue | undefined): string | null => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/.test(value) ? value : null;
    const hash = (value: JsonValue | undefined): string | null => typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value) ? value : null;
    const known = (value: JsonValue | undefined, values: readonly string[]): string => typeof value === 'string' && values.includes(value) ? value : 'unknown';
    const roles = ['registered', 'consumer', 'supplier', 'operator', 'support_agent', 'supply_reviewer', 'finance_preparer', 'finance_reviewer', 'risk_reviewer', 'config_preparer', 'config_reviewer', 'auditor', 'security_admin', 'admin', 'service_worker'];
    const timestamp = typeof row.occurred_at === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:[.]\d+)?Z$/.test(row.occurred_at) && Number.isFinite(Date.parse(row.occurred_at)) && new Date(row.occurred_at).toISOString().slice(0, 19) === row.occurred_at.slice(0, 19) ? row.occurred_at : null;
    return { audit_id: row.audit_id!, actor_ref: reference(row.actor_ref),
        actor_kind: known(row.actor_kind, ['user', 'service', 'anonymous']),
        actor_roles: Array.isArray(row.actor_roles) ? [...new Set(row.actor_roles.filter((role): role is string => typeof role === 'string' && roles.includes(role)))].sort() : [],
        actor_audience: known(row.actor_audience, ['app', 'ops', 'internal', 'public']), request_id: reference(row.request_id),
        action: code(row.action) ?? 'unknown', target_type: code(row.target_type) ?? 'unknown', target_id: reference(row.target_id), occurred_at: timestamp,
        outcome: known(row.outcome, ['accepted', 'succeeded', 'denied', 'held', 'definitively_not_applied']),
        before_digest: hash(row.before_digest), after_digest: hash(row.after_digest),
        evidence_refs: Array.isArray(row.evidence_refs) ? [...new Set(row.evidence_refs.filter((id): id is string => typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)))] : [],
        simulation: typeof row.simulation === 'boolean' ? row.simulation : null };
}
export function queryProjections(c: Context, operationId: string): EngineResult | undefined {
    if (operationId === 'listAudit') {
        assert(c.actor?.audience === 'ops', 'AUDIENCE_MISMATCH', 403);
        const start = c.input.query.window_start === undefined ? null : utc(c.input.query.window_start), end = c.input.query.window_end === undefined ? null : utc(c.input.query.window_end);
        assert(start === null || end === null || start < end, 'INVALID_QUERY_WINDOW', 422);
        const rows = c.state.audit.map(projectAudit).filter(row => start === null && end === null || typeof row.occurred_at === 'string' && (start === null || row.occurred_at >= start) && (end === null || row.occurred_at < end));
        const result = snapshotPage({ state: c.state, deps: c.deps, actor: c.actor, input: c.input, schema: 'AuditRecord', rows });
        return { status: 200, body: { items: result.rows, page: result.page }, headers: result.headers };
    }
    if (!['listUsage', 'getUsageSummary', 'listSupplyUsage', 'getUsageDetail'].includes(operationId)) return undefined;
    const filter = usageFilter(c);
    if (operationId === 'getUsageDetail') {
        const consumer = consumerScope(c, filter);
        const unfiltered: UsageFilter = { ...filter, window_start: '0000-01-01T00:00:00.000Z', window_end: '9999-12-31T23:59:59.999Z', key_ref_id: null, key_alias: null, model_ids: [], states: [], measurement_status: null, source_status: null, execution_status: null, billing_status: null };
        const id = c.input.params.id ?? '', rows = consumerUsageRows(c, unfiltered), row = rows.find(row => row.observation_id === id);
        if (row) return { status: 200, body: projectUsageObservation(row), headers: { 'Cache-Control': 'no-store' } };
        const legacy = c.state.usage[id]; assert(legacy && legacy.consumer_id === consumer.consumer_id && (legacy.user_id == null || legacy.user_id === c.user.id) && legacy.occurred_at == null && legacy.native_source_key == null, 'NOT_FOUND', 404);
        return { status: 200, body: sourceRow(c, legacy), headers: { 'Cache-Control': 'no-store' } };
    }
    const supplier = operationId === 'listSupplyUsage', resumed = c.input.query.cursor != null || c.input.query.snapshot_id != null;
    let rows: DomainRecord[] = [];
    if (resumed) {
        assert(c.actor?.audience === 'app', 'AUDIENCE_MISMATCH', 403); assertPermission(c.state, c.actor, supplier ? 'supply:read' : 'usage:read', c.now);
        if (supplier) { const resource = c.owned(c.state.supplies); assert(resource.supplier_id === c.supplier().supplier_id, 'NOT_FOUND', 404); }
        else consumerScope(c, filter);
    } else rows = supplier ? supplierRows(c, filter) : consumerUsageRows(c, filter).map(projectUsageObservation);
    const coverage = usageCoverage(c, filter, rows), result = snapshotPage({ state: c.state, deps: c.deps, actor: c.actor!, input: c.input,
        schema: supplier ? 'SupplyUsage' : 'UsageObservation', scope: supplier ? 'supplier_usage' : 'consumer_usage', rows,
        metadata: { coverage, filter: { ...filter } }, ttlMs: approvedQueryPolicy(c.state, c.deps).snapshotTtlMs });
    const snapshotCoverage = object(object(result.snapshot.metadata).coverage);
    if (operationId === 'getUsageSummary') { assert(c.input.query.cursor == null, 'SUMMARY_CURSOR_NOT_SUPPORTED', 422); return { status: 200, body: summarize(result.snapshot.rows as DomainRecord[], snapshotCoverage), headers: result.headers }; }
    return { status: 200, body: { items: result.rows, page: result.page, coverage: snapshotCoverage }, headers: result.headers };
}
