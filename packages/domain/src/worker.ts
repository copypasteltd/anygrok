import type { Actor, DemoOutcome, DomainRecord, EngineDependencies, PlatformState } from './types.js';
import { Context } from './context.js';
import {PlatformError} from './types.js';
import { assert, after, bump, digest, object, required, str } from './utils.js';
import { D, DEMO_IDS, add, decimal, demoMoney, positive, subtract } from './money.js';
import { postJournal } from './journal.js';
import { releasePayout } from './commerce.js';
import { createQuarantinedSupply } from './supply.js';
import { advanceDemoSupplyOperation } from './supply-jobs.js';
import { publishSettlement } from './settlement-service.js';
import { generateExport } from './export-service.js';
export function advanceOperation(state: PlatformState, deps: EngineDependencies, opId: string, outcome: DemoOutcome): DomainRecord {
    const op = required(state.operations[opId]);
    assert(state.demo && deps.demo && op.simulation === true, 'SIMULATION_DISABLED', 503);
    if (op.status === 'succeeded' || op.status === 'definitively_not_applied')
        return op;
    assert(op.status === 'queued', 'OPERATION_REQUIRES_ORIGINAL_RESOLUTION');
    const owner = required(state.users[str(op, 'user_id')]);
    assert(owner.status === 'active', 'ACCOUNT_RESTRICTED', 403);
    const actor: Actor = { userId: owner.id, roles: owner.roles, audience: 'app' };
    const c = new Context(state, deps, actor, { params: {}, query: {}, body: {}, headers: {} });
    const intent = object(op.intent), subject = str(op, 'subject_id');
    if (op.kind === 'export') { generateExport(state, subject, deps); return required(state.operations[opId]); }
    if (op.kind === 'payout') {
        const payout = required(state.payouts[subject]);
        assert(payout.status === 'approved' && payout.remote_effect === 'not_sent', 'PAYOUT_NOT_APPROVED');
        assert(state.gates.payout_submission?.stopped !== true, 'PAYOUTS_STOPPED', 503);
    }
    if (op.kind === 'credit')
        assert(state.gates.credit_submission?.stopped !== true, 'CREDIT_STOPPED', 503);
    op.status = 'running';
    op.remote_effect = 'may_have_sent';
    op.effect_state = 'unknown';
    op.first_send_at = c.now;
    op.send_fence = (BigInt(str(op, 'send_fence')) + 1n).toString();
    if (outcome === 'result_unknown') {
        op.status = 'result_unknown';
        op.processing_disposition = 'manual_hold';
        op.manual_hold = true;
        op.effect_state = 'unknown';
        if (op.kind === 'credit') {
            op.credit_state = 'result_unknown';
            const credit = required(state.creditOperations[opId]);
            credit.status = 'result_unknown';
            credit.effect_state = 'unknown';
            credit.remote_effect = 'may_have_sent';
            credit.manual_hold = true;
            credit.processing_disposition = 'manual_hold';
            required(state.payments[subject]).fulfillment_status = 'credit_unknown';
        }
        if (op.kind === 'payout') {
            const payout = required(state.payouts[subject]);
            payout.status = 'result_unknown';
            payout.remote_effect = 'may_have_sent';
            payout.effect_state = 'unknown';
            payout.manual_hold = true;
        }
        if (op.kind === 'refund') {
            const refund = required(state.refunds[subject]);
            refund.status = 'result_unknown';
            refund.manual_hold = true;
        }
        if (op.kind === 'create_key')
            required(state.keys[subject]).state = 'result_unknown';
        const caseId = c.id();
        state.reconciliationCases[caseId] = { case_id: caseId, status: 'open', subject_type: op.subject_type!, subject_id: subject, reason_codes: ['SIMULATED_REMOTE_RESULT_UNKNOWN'], evidence_refs: [], manual_hold: true, revision: '1' };
        op.handling_case_id = caseId;
        c.finishOutbox(op);
        return op;
    }
    if (outcome === 'definitively_not_applied') {
        op.status = 'definitively_not_applied';
        op.remote_effect = 'verified';
        op.effect_state = 'none';
        if (op.kind === 'credit') {
            op.credit_state = 'definitively_not_applied';
            const credit = required(state.creditOperations[opId]);
            credit.status = 'definitively_not_applied';
            credit.effect_state = 'none';
            required(state.payments[subject]).fulfillment_status = 'blocked';
        }
        if (op.kind === 'payout') {
            const payout = required(state.payouts[subject]);
            releasePayout(c, payout);
            payout.status = 'definitively_failed';
            payout.remote_effect = 'verified';
        }
        if (op.kind === 'create_key')
            required(state.keys[subject]).state = 'failed';
        c.finishOutbox(op);
        return op;
    }
    if (advanceDemoSupplyOperation(c, op)) { c.done(op); return op; }
    switch (op.kind) {
        case 'create_payment': {
            const payment = required(state.payments[subject]);
            if (payment.receipt_status === 'created')
                payment.receipt_status = 'awaiting_confirmation';
            bump(payment);
            break;
        }
        case 'credit': {
            const credit = required(state.creditOperations[opId]), payment = required(state.payments[subject]), consumer = required(state.consumers[str(credit, 'consumer_id')]);
            assert(payment.receipt_status === 'confirmed' && consumer.status === 'ready' && consumer.barrier !== true, 'CREDIT_NOT_ALLOWED');
            const amount = str(object(credit.amount), 'amount');
            consumer.execution_balance = add(str(consumer, 'execution_balance'), amount);
            bump(consumer);
            credit.status = 'applied';
            credit.effect_state = 'confirmed';
            credit.evidence_status = 'original_receipt_verified';
            credit.remote_effect = 'verified';
            credit.observed_at = c.now;
            bump(credit);
            op.credit_state = 'applied';
            payment.fulfillment_status = 'credited';
            bump(payment);
            for (const lot of Object.values(state.fundingLots))
                if (lot.credit_operation_id === opId) {
                    lot.state = 'active';
                    lot.available_from = c.now;
                }
            break;
        }
        case 'create_key':
        case 'rotate_key':
        case 'update_key':
        case 'revoke_key': {
            const key = required(state.keys[subject]);
            const con = required(state.consumers[str(key, 'consumer_id')]);
            assert(con.status === 'ready' && con.barrier !== true, 'CONSUMER_RESTRICTED');
            if (op.kind === 'create_key' || op.kind === 'rotate_key') {
                key.demo_secret_envelope = 'DEMO_ONLY_NOT_VALID_' + c.id().replaceAll('-', '');
                key.masked_prefix = 'DEMO_ONLY_…';
                key.state = 'active';
                key.secret_delivery_available = true;
                key.delivery_expires_at = after(c.now, 300000);
                key.delivery_actor = owner.id;
                if (op.kind === 'rotate_key')
                    key.revoked_secret_generation = op.send_fence!;
            }
            if (op.kind === 'update_key') {
                const changes = object(intent.changes);
                if (changes.name !== undefined)
                    key.name = changes.name;
                if (changes.policy !== undefined)
                    key.policy = changes.policy;
                if (changes.enabled !== undefined)
                    key.state = changes.enabled ? 'active' : 'disabled';
            }
            if (op.kind === 'revoke_key') {
                key.state = 'revoked';
                key.secret_delivery_available = false;
                delete key.demo_secret_envelope;
            }
            key.observed_at = c.now;
            bump(key);
            break;
        }
        case 'supply_authorize': {
            const auth = required(state.supplyAuthorizations[subject]);
            assert(auth.state === 'exchanging', 'AUTHORIZATION_STATE_CONFLICT');
            const resource = createQuarantinedSupply(c, auth);
            auth.state = 'authorized_quarantined';
            auth.resource_id = resource.resource_id!;
            auth.binding_epoch = '1';
            bump(auth);
            op.resource_id = resource.resource_id!;
            op.binding_epoch = '1';
            op.result_ref = { type: 'supply', id: resource.resource_id! };
            break;
        }
        case 'supply_activate':
        case 'supply_pause':
        case 'supply_resume':
        case 'supply_revoke':
        case 'supply_policy': {
            const r = required(state.supplies[subject]);
            if (intent.binding_epoch !== undefined)
                assert(r.binding_epoch === intent.binding_epoch, 'BINDING_EPOCH_MISMATCH');
            if (op.kind === 'supply_activate') {
                assert(intent.reviewer !== r.user_id, 'SELF_APPROVAL_FORBIDDEN', 403);
                if (intent.decision === 'approve' || intent.decision === 'resume') {
                    assert(r.paid_isolation === 'included_only_verified', 'ISOLATION_REQUIRED');
                    r.lifecycle = 'active';
                    r.risk_eligibility = 'allowed';
                    r.sharing = 'enabled';
                    r.effective_schedulability = 'enabled';
                    const p = object(r.policy);
                    p.sharing_enabled = true;
                    r.blocking_reasons = ['SIMULATION_ONLY'];
                }
                else if (intent.decision === 'reject') {
                    r.lifecycle = 'rejected';
                    r.risk_eligibility = 'rejected';
                    r.effective_schedulability = 'blocked';
                }
                else {
                    r.sharing = 'paused';
                    r.effective_schedulability = 'blocked';
                    r.risk_eligibility = intent.decision === 'suspend' ? 'suspended' : 'pending';
                }
            }
            if (op.kind === 'supply_pause') {
                r.sharing = 'paused';
                r.effective_schedulability = 'blocked';
                r.simulated_drained_at = c.now;
            }
            if (op.kind === 'supply_resume') {
                assert(r.lifecycle === 'active' && r.risk_eligibility === 'allowed', 'SUPPLY_NOT_ELIGIBLE');
                r.sharing = 'enabled';
                r.effective_schedulability = 'enabled';
            }
            if (op.kind === 'supply_revoke') {
                r.lifecycle = 'revoked';
                r.sharing = 'paused';
                r.effective_schedulability = 'blocked';
                r.simulated_drained_at = c.now;
                r.revoked_at = c.now;
            }
            if (op.kind === 'supply_policy') {
                assert(r.sharing === 'paused' && r.effective_schedulability === 'blocked', 'STOP_DRAIN_REQUIRED');
                const previous = str(r, 'binding_epoch'), next = (BigInt(previous) + 1n).toString();
                r.binding_epoch = next;
                r.ownership_version_id = c.id();
                r.policy = intent.changes!;
                state.bindingEpochs[subject + '/' + next] = { resource_id: subject, binding_epoch: next, supplier_id: r.supplier_id!, user_id: r.user_id!, ownership_version_id: r.ownership_version_id, policy: structuredClone(r.policy), started_at: c.now, simulation: true };
                op.binding_epoch = next;
            }
            r.native_sync = 'observed';
            r.observed_at = c.now;
            bump(r);
            break;
        }
        case 'payout': {
            const row = required(state.payouts[subject]), sid = str(row, 'supplier_id');
            assert(row.funds_position === 'withdrawal_reserved' && row.approved_by !== row.user_id, 'PAYOUT_NOT_APPROVED');
            assert(!Object.values(state.risks).some(r => r.status !== 'resolved' && [sid, subject].includes(String(r.target_id))), 'RISK_HOLD');
            const destination = required(state.payoutAccounts[str(row, 'payout_account_id')]);
            assert(destination.destination_version === row.destination_version && destination.verification_status === 'verified', 'DESTINATION_VERSION_MISMATCH');
            const amount = str(object(row.gross), 'amount');
            row.remote_effect = 'may_have_sent';
            postJournal(state, { businessKey: 'payout-paid/' + subject, kind: 'payout_paid', currency: DEMO_IDS.currency, sourceId: subject, simulation: true, lines: [{ owner: sid, account: 'payable_withdrawal_reserved', normal: 'credit', side: 'debit', amount, nonnegative: true }, { owner: 'platform', account: 'payment_clearing', normal: 'debit', side: 'credit', amount }] }, deps);
            row.status = 'paid';
            row.funds_position = 'paid';
            row.effect_state = 'confirmed';
            row.remote_effect = 'verified';
            row.simulated_transaction_id = 'simulation:payout:' + subject;
            bump(row);
            break;
        }
        case 'refund': {
            completeRefund(c, required(state.refunds[subject]));
            break;
        }
        case 'settlement_publish': {
            publishSettlement(state, deps, subject);
            const current = required(state.operations[opId]);
            c.done(current); c.audit('simulation.worker.settlement_publish', 'settlement', subject);
            return current;
        }
        case 'reserve_release': {
            throw new PlatformError('RESERVE_RELEASE_REQUIRES_CURRENT_TYPED_REVIEW',503);
        }
        case 'config_activate': {
            const config = required(state.configs[subject]);
            assert(config.state === 'scheduled', 'CONFIG_STATE_CONFLICT');
            config.state = 'active';
            bump(config);
            break;
        }
        case 'export': { generateExport(state, subject, deps); return required(state.operations[opId]); }
        default: assert(false, 'CAPABILITY_UNAVAILABLE', 503);
    }
    c.done(op);
    c.audit('simulation.worker.' + str(op, 'kind'), str(op, 'subject_type'), subject);
    return op;
}
function completeRefund(c: Context, row: DomainRecord): void {
    assert(row.status === 'verifying' && row.approved_by !== row.user_id, 'REFUND_NOT_APPROVED');
    const s = c.state, con = required(s.consumers[str(row, 'consumer_id')]), amount = str(object(row.requested_amount), 'amount');
    assert(con.barrier === true, 'REFUND_BARRIER_REQUIRED');
    assert(!Object.values(s.creditOperations).some(o => o.consumer_id === con.consumer_id && ['queued', 'submitting', 'result_unknown'].includes(str(o, 'status'))), 'UNRESOLVED_CREDIT_OPERATION');
    assert(new D(str(con, 'execution_balance')).gte(amount), 'NATIVE_RECLAIM_INSUFFICIENT');
    const lots = Object.values(s.fundingLots).filter(l => l.order_id === row.order_id && l.state === 'active').sort((a, b) => str(a, 'lot_id').localeCompare(str(b, 'lot_id')));
    assert(new D(add(...lots.map(l => str(l, 'remaining')))).gte(amount), 'REFUND_EXCEEDS_UNCONSUMED');
    let remaining = new D(amount);
    const reservations: DomainRecord[] = [];
    for (const lot of lots) {
        const n = D.min(remaining, str(lot, 'remaining'));
        if (n.isZero())
            continue;
        lot.remaining = subtract(str(lot, 'remaining'), n.toFixed());
        lot.refund_reserved = add(str(lot, 'refund_reserved'), n.toFixed());
        reservations.push({ lot_id: lot.lot_id!, amount: n.toFixed() });
        remaining = remaining.minus(n);
    }
    row.simulated_stop_confirmed = true;
    row.simulated_drain_confirmed = true;
    row.reservations = reservations;
    con.execution_balance = subtract(str(con, 'execution_balance'), amount);
    row.simulated_reclaim_confirmed = true;
    postJournal(s, { businessKey: 'refund-controlled/' + str(row, 'refund_id'), kind: 'refund_control', currency: DEMO_IDS.currency, sourceId: str(row, 'refund_id'), simulation: true, lines: [{ owner: str(con, 'consumer_id'), account: 'prepaid_paid', normal: 'credit', side: 'debit', amount, nonnegative: true }, { owner: str(con, 'consumer_id'), account: 'refund_payable', normal: 'credit', side: 'credit', amount, nonnegative: true }] }, c.deps);
    postJournal(s, { businessKey: 'refund-paid/' + str(row, 'refund_id'), kind: 'refund_paid', currency: DEMO_IDS.currency, sourceId: str(row, 'refund_id'), simulation: true, lines: [{ owner: str(con, 'consumer_id'), account: 'refund_payable', normal: 'credit', side: 'debit', amount, nonnegative: true }, { owner: 'platform', account: 'payment_clearing', normal: 'debit', side: 'credit', amount }] }, c.deps);
    for (const reservation of reservations) {
        const lot = required(s.fundingLots[str(reservation, 'lot_id')]);
        lot.refund_reserved = subtract(str(lot, 'refund_reserved'), str(reservation, 'amount'));
        lot.refunded = add(str(lot, 'refunded'), str(reservation, 'amount'));
    }
    row.status = 'confirmed';
    row.stage = 'simulated_refunded';
    row.manual_hold = false;
    row.simulated_transaction_id = 'simulation:refund:' + str(row, 'refund_id');
    con.barrier = false;
    bump(con);
    bump(row);
}
/** Explicit test fixture. Never upgrades source observations; simulated eligible revenue is separate. */
export function seedSimulatedEarning(state: PlatformState, deps: EngineDependencies, input: {
    supplierId: string;
    resourceId: string;
    amount: string;
    businessKey: string;
}): DomainRecord {
    assert(state.demo && deps.demo, 'SIMULATION_DISABLED', 503);
    const resource = required(state.supplies[input.resourceId]);
    assert(resource.supplier_id === input.supplierId, 'SUPPLIER_SCOPE_MISMATCH', 403);
    const prior = Object.values(state.earnings).find(e => e.simulation_key === input.businessKey);
    const amount = decimal(input.amount);
    if (prior) {
        assert(str(object(prior.amount), 'amount') === amount && prior.supplier_id === input.supplierId && prior.resource_id === input.resourceId, 'IDEMPOTENCY_CONFLICT');
        return prior;
    }
    const id = deps.id();
    if (new D(amount).gt(0))
        postJournal(state, { businessKey: 'simulation-earning/' + input.businessKey, kind: 'simulated_earning', currency: DEMO_IDS.currency, sourceId: id, simulation: true, lines: [{ owner: 'platform', account: 'simulation_supply_cost', normal: 'debit', side: 'debit', amount }, { owner: input.supplierId, account: 'payable_pending', normal: 'credit', side: 'credit', amount, nonnegative: true }] }, deps);
    const row: DomainRecord = { earning_id: id, resource_id: input.resourceId, binding_epoch: resource.binding_epoch!, ownership_version_id: resource.ownership_version_id!, sharing_rule_version_id: DEMO_IDS.sharing, status: 'eligible', amount: { ...demoMoney(amount) }, settlement_id: null, reason_codes: ['SIMULATION_SYNTHETIC_ELIGIBLE_NO_REAL_VALUE'], occurred_at: deps.now(), supplier_id: input.supplierId, user_id: resource.user_id!, simulation: true, simulation_key: input.businessKey };
    state.earnings[id] = row;
    return row;
}
export function seedDemoUsageObservation(state: PlatformState, deps: EngineDependencies, input: {
    consumerId: string;
    resourceId?: string;
    amount: string;
    businessKey: string;
}): DomainRecord {
    assert(state.demo && deps.demo, 'SIMULATION_DISABLED', 503);
    const con = required(state.consumers[input.consumerId]);
    const previous = Object.values(state.usage).find(u => u.simulation_key === input.businessKey);
    if (previous) {
        assert(previous.consumer_id === input.consumerId && previous.resource_id === (input.resourceId ?? null) && str(object(previous.source_cost), 'amount') === positive(input.amount), 'IDEMPOTENCY_CONFLICT');
        return previous;
    }
    const resource = input.resourceId ? required(state.supplies[input.resourceId]) : null;
    const id = deps.id();
    const row: DomainRecord = { observation_id: id, consumer_id: input.consumerId, key_ref_id: null, model_id: DEMO_IDS.model, state: 'held', occurred_at: deps.now(), observed_at: deps.now(), measurement: { status: 'estimated', source: 'estimated', input_tokens: '100', output_tokens: '50', cache_read_tokens: null, cache_write_tokens: null, unknown_reason: 'SIMULATION_ONLY' }, source_cost: { ...demoMoney(positive(input.amount)) }, debit_receipt: null, pricing_version_id: DEMO_IDS.pricing, financial_posted: false, eligibility: 'held_pending_verification', reason_codes: ['SIMULATION_ONLY', 'USAGE_NOT_DEBIT_RECEIPT'], request_ref: null, attempt_coverage: 'not_complete', resource_id: resource?.resource_id ?? null, binding_epoch: resource?.binding_epoch ?? null, user_id: con.user_id!, simulation: true, simulation_key: input.businessKey };
    state.usage[id] = row;
    if (resource) {
        const eid = deps.id();
        state.earnings[eid] = { earning_id: eid, resource_id: resource.resource_id!, binding_epoch: resource.binding_epoch!, ownership_version_id: resource.ownership_version_id!, sharing_rule_version_id: null, status: 'evidence_pending', amount: null, settlement_id: null, reason_codes: ['USAGE_NOT_DEBIT_RECEIPT', 'SIMULATION_ONLY'], occurred_at: deps.now(), supplier_id: resource.supplier_id!, user_id: resource.user_id!, simulation: true };
        row.earning_ref = eid;
    }
    return row;
}

