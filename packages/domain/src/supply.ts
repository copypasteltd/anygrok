import { Context, coverage } from './context.js';
import { D, DEMO_IDS, add, demoMoney } from './money.js';
import { accountBalance } from './journal.js';
import { supplierSettlement } from './settlement-view.js';
import { assert, digest, object, str, text } from './utils.js';
import { bindingEpochAt, createPolicyVersion, supplyLifecycle } from './supply-lifecycle.js';
import type { DomainRecord, EngineResult } from './types.js';
export function supply(c: Context, op: string): EngineResult | undefined {
    const s = c.state, b = c.body;
    const lifecycle = supplyLifecycle(c, op);
    if (lifecycle) return lifecycle;
    switch (op) {
        case 'getSupplyApplication': return c.ok('SupplyApplication', c.owned(s.supplyApplications));
        case 'getSupplyAuthorization': return c.ok('SupplyAuthorization', c.owned(s.supplyAuthorizations));
        case 'listSupplyAccounts': {
            c.supplier();
            return c.page('Supply', Object.values(s.supplies).filter(r => r.user_id === c.user.id));
        }
        case 'listUsage': {
            const con = c.consumer();
            return c.page('UsageObservation', Object.values(s.usage).filter(r => r.consumer_id === con.consumer_id));
        }
        case 'getUsageSummary': {
            const con = c.consumer();
            const rows = Object.values(s.usage).filter(r => r.consumer_id === con.consumer_id);
            return { status: 200, body: { totals: [{ measurement_status: 'partial', count: String(rows.length), source_cost: rows.length ? demoMoney(add(...rows.map(r => r.source_cost ? str(object(r.source_cost), 'amount') : '0'))) : null, proven_posted_amount: null }], coverage: coverage(c.now) } };
        }
        case 'listSupplyUsage': {
            const resource = c.owned(s.supplies);
            return c.page('SupplyUsage', Object.values(s.usage).filter(u => u.resource_id === resource.resource_id).map(u => ({ contribution_ref: digest({ observation: u.observation_id }), resource_id: resource.resource_id!, binding_epoch: u.binding_epoch ?? resource.binding_epoch!, occurred_at: u.occurred_at ?? null, measurement: u.measurement!, state: 'held', earning_ref: u.earning_ref ?? null, eligibility: 'held_pending_verification', reason_codes: ['USAGE_NOT_DEBIT_RECEIPT', 'SIMULATION_ONLY'] })));
        }
        case 'getEarnings': {
            const supplier = c.supplier();
            const sid = str(supplier, 'supplier_id');
            const records = Object.values(s.earnings).filter(e => e.supplier_id === sid);
            return { status: 200, body: { as_of: c.now, buckets: [{ currency_config_id: DEMO_IDS.currency, estimated: records.some(r => r.amount === null) ? null : demoMoney(add(...records.filter(r => r.status === 'estimated').map(r => str(object(r.amount), 'amount')))), pending: demoMoney(accountBalance(s, sid, 'payable_pending', DEMO_IDS.currency)), held: demoMoney(accountBalance(s, sid, 'payable_hold', DEMO_IDS.currency)), available: demoMoney(accountBalance(s, sid, 'payable_available', DEMO_IDS.currency)), withdrawal_reserved: demoMoney(accountBalance(s, sid, 'payable_withdrawal_reserved', DEMO_IDS.currency)), paid: demoMoney(add(...Object.values(s.payouts).filter(p => p.supplier_id === sid && p.status === 'paid').map(p => str(object(p.gross), 'amount')))) }], automatic_release_enabled: false, blocking_reasons: ['AUTOMATIC_EARNINGS_RELEASE_DISABLED', ...(s.demo ? ['SIMULATION_ONLY_NO_REAL_VALUE'] : [])] } };
        }
        case 'listSettlements': {
            const supplier = c.supplier();
            return c.page('Settlement', Object.values(s.settlements).filter(r => Array.isArray(r.supplier_ids) && r.supplier_ids.includes(supplier.supplier_id!)).map(r => supplierSettlement(c, r)));
        }
        case 'getSettlement': {
            const r = s.settlements[c.input.params.id ?? ''];
            assert(r && Array.isArray(r.supplier_ids) && r.supplier_ids.includes(c.supplier().supplier_id!), 'NOT_FOUND', 404);
            return c.ok('Settlement', supplierSettlement(c, r));
        }
        case 'listSettlementLines': {
            const r = s.settlements[c.input.params.id ?? ''];
            const sid = c.supplier().supplier_id;
            assert(r && Array.isArray(r.supplier_ids) && r.supplier_ids.includes(sid!), 'NOT_FOUND', 404);
            return c.page('SettlementLine', Object.values(s.settlementLines).filter(l => l.settlement_id === r.settlement_id && l.supplier_id === sid));
        }
        case 'ingestGatewayObservation': {
            const id = text(b.event_id);
            const old = s.usage[id];
            if (old) {
                assert(old.payload_digest === b.payload_digest, 'SOURCE_DIGEST_CONFLICT');
                return { status: 200, body: { event_id: id, status: 'duplicate', financial_posted: false } };
            }
            assert(typeof b.consumer_id === 'string' && s.consumers[b.consumer_id], 'UNKNOWN_CONSUMER', 422);
            const obs = object(b.observation);
            assert(obs.consumer_id === b.consumer_id, 'OBSERVATION_SCOPE_MISMATCH', 422);
            if (b.resource_id !== null) {
                const binding = bindingEpochAt(s, text(b.resource_id), text(b.binding_epoch), text(b.ownership_version_id), typeof obs.occurred_at === 'string' ? obs.occurred_at : undefined);
                assert(obs.resource_id === undefined || obs.resource_id === b.resource_id, 'OBSERVATION_SCOPE_MISMATCH', 422);
                assert(obs.binding_epoch === undefined || obs.binding_epoch === b.binding_epoch, 'OBSERVATION_SCOPE_MISMATCH', 422);
                obs.supplier_id = binding.supplier_id!;
                obs.ownership_version_id = binding.ownership_version_id!;
            }
            const row: DomainRecord = { ...c.project('UsageObservation', obs), observation_id: id, consumer_id: b.consumer_id, state: 'held', financial_posted: false, debit_receipt: null, eligibility: 'held_pending_verification', reason_codes: ['USAGE_NOT_DEBIT_RECEIPT'], attempt_coverage: 'not_complete', payload_digest: b.payload_digest!, resource_id: b.resource_id ?? null, binding_epoch: b.binding_epoch ?? null, ownership_version_id: obs.ownership_version_id ?? null, supplier_id: obs.supplier_id ?? null, transport_source: b.transport_source!, economic_candidate: b.economic_candidate ?? null, user_id: s.consumers[b.consumer_id]!.user_id!, simulation: s.demo };
            s.usage[id] = row;
            return { status: 200, body: { event_id: id, status: 'accepted_source_observation', financial_posted: false } };
        }
    }
    return undefined;
}
export function createQuarantinedSupply(c: Context, auth: DomainRecord): DomainRecord { c.demo(); const id = c.id(), ownership = c.id(); const row: DomainRecord = { resource_id: id, binding_epoch: '1', ownership_version_id: ownership, lifecycle: 'pending_review', sharing: 'paused', health: 'healthy', risk_eligibility: 'pending', paid_isolation: 'included_only_verified', effective_schedulability: 'blocked', native_sync: 'observed', policy: { policy_version_id: c.id(), sharing_enabled: false, access_profile_id: DEMO_IDS.access, commercial_permission_version_id: DEMO_IDS.agreement, paid_boundary: 'included_only', concurrency_limit: 1, window_policy_version_id: null }, observed_at: c.now, revision: '1', blocking_reasons: ['OPS_REVIEW_REQUIRED', 'SIMULATION_ONLY'], user_id: auth.user_id!, supplier_id: auth.supplier_id!, last_operation_id: auth.operation_id!, simulation: true }; row.policy = createPolicyVersion(c, row, object(row.policy)); c.state.supplies[id] = row; c.state.bindingEpochs[id + '/1'] = { resource_id: id, binding_epoch: '1', supplier_id: auth.supplier_id!, user_id: auth.user_id!, ownership_version_id: ownership, policy: structuredClone(row.policy!), started_at: c.now, simulation: true }; return row; }
