import { Context } from './context.js';
import { D, DEMO_IDS, add, demoMoney, subtract } from './money.js';
import { assert, bump, digest, object, required, str, text, after } from './utils.js';
import { accountBalance, postJournal } from './journal.js';
import type { DomainRecord, EngineResult } from './types.js';
import { handleFinancialCommerce } from './financial-jobs.js';
export function commerce(c: Context, op: string): EngineResult | undefined {
    const financial = handleFinancialCommerce(c, op);
    if (financial) return financial;
    const s = c.state, b = c.body;
    switch (op) {
        case 'getBalance': {
            const con = c.consumer();
            return { status: 200, body: { consumer_id: con.consumer_id, execution_balance: { amount: s.demo ? demoMoney(str(con, 'execution_balance')) : null, source: 'native_observation', observed_at: c.now, stale: !s.demo, overdraft_possible: true, hard_zero_overdraft_guaranteed: false }, platform_funds: { paid_prepaid_liability: s.demo ? demoMoney(accountBalance(s, str(con, 'consumer_id'), 'prepaid_paid', DEMO_IDS.currency)) : null, reconciliation_status: 'held', as_of: c.now }, financial_posting_enabled: false, blocking_reasons: [s.demo ? 'SIMULATION_ONLY' : 'NATIVE_DEBIT_RECEIPTS_UNAVAILABLE'] } };
        }
        case 'createQuote': {
            c.demo();
            const purpose = text(b.purpose);
            assert(['top_up', 'payout'].includes(purpose), 'INVALID_QUOTE_PURPOSE', 422);
            const money = c.money(b.requested_amount, true);
            assert(b.channel_config_id === DEMO_IDS.channel, 'CHANNEL_UNAVAILABLE', 503);
            const subject = purpose === 'top_up' ? c.readyConsumer() : c.supplier();
            let dest: DomainRecord | null = null;
            if (purpose === 'payout') {
                dest = c.owned(s.payoutAccounts, text(b.destination_id));
                assert(dest.verification_status === 'verified' && dest.destination_version === b.destination_version, 'DESTINATION_VERSION_MISMATCH');
            }
            const id = c.id();
            const terms: DomainRecord = { purpose, gross: money, fee: { ...demoMoney('0') }, tax: { ...demoMoney('0') }, net: money, execution_credit: purpose === 'top_up' ? money : null, destination_id: dest?.payout_account_id ?? null, destination_version: dest?.destination_version ?? null, fee_policy_version_id: DEMO_IDS.fee, legal_terms_version_id: DEMO_IDS.legal, channel_config_id: DEMO_IDS.channel };
            const row: DomainRecord = { quote_id: id, consumer_id: purpose === 'top_up' ? subject.consumer_id ?? null : null, beneficiary_id: purpose === 'payout' ? subject.supplier_id ?? null : null, quote_version: '1', quote_digest: '', state: 'issued', terms, issued_at: c.now, expires_at: after(c.now, 900000), accepted_at: null, linked_order_id: null, user_id: c.user.id, simulation: true };
            row.quote_digest = quoteDigest(row);
            s.quotes[id] = row;
            return c.ok('Quote', row, 201);
        }
        case 'acceptQuote': {
            const row = c.owned(s.quotes);
            checkQuote(c, row, false);
            const terms = object(row.terms);
            assert(b.legal_terms_version_id === terms.legal_terms_version_id, 'QUOTE_TERMS_MISMATCH');
            assert((b.destination_version ?? null) === (terms.destination_version ?? null), 'DESTINATION_VERSION_MISMATCH');
            assert(['issued', 'accepted'].includes(str(row, 'state')), 'QUOTE_ALREADY_USED');
            if (row.state === 'issued') {
                row.state = 'accepted';
                row.accepted_at = c.now;
            }
            return c.ok('Quote', row);
        }
        case 'createPaymentOrder': {
            c.demo();
            const con = c.readyConsumer();
            assert(s.gates.payments?.stopped !== true, 'PAYMENTS_STOPPED', 503);
            const q = c.owned(s.quotes, text(b.quote_id));
            checkQuote(c, q, true);
            assert(q.consumer_id === con.consumer_id && object(q.terms).purpose === 'top_up', 'QUOTE_SUBJECT_MISMATCH');
            if (q.linked_order_id) {
                const old = required(s.payments[str(q, 'linked_order_id')]);
                return c.accepted(required(s.operations[str(old, 'operation_id')]));
            }
            const id = c.id();
            const terms = object(q.terms);
            const oper = c.operation('create_payment', 'payment', id, { order_id: id });
            const row: DomainRecord = { order_id: id, consumer_id: con.consumer_id!, quote_id: q.quote_id!, receipt_status: 'created', fulfillment_status: 'not_started', gross: terms.gross!, execution_credit: terms.execution_credit!, credit_operation_id: null, checkout_url: null, created_at: c.now, revision: '1', user_id: c.user.id, simulation: true, operation_id: oper.operation_id! };
            s.payments[id] = row;
            q.state = 'linked';
            q.linked_order_id = id;
            return c.accepted(oper);
        }
        case 'listPaymentOrders': return c.page('PaymentOrder', Object.values(s.payments).filter(row => row.user_id === c.user.id));
        case 'getPaymentOrder': return c.ok('PaymentOrder', c.owned(s.payments));
        case 'demoConfirmPayment': {
            c.demo();
            const order = c.owned(s.payments, c.input.params.id ?? c.input.params.orderId ?? '');
            confirmPayment(c, order);
            return c.ok('PaymentOrder', order);
        }
        case 'getCreditOperation': return c.ok('CreditOperation', c.owned(s.creditOperations));
        case 'createKey': {
            c.demo();
            const con = c.readyConsumer();
            const policy = keyPolicy(c, b.policy);
            const id = c.id();
            const oper = c.operation('create_key', 'key', id, { key_id: id });
            const row: DomainRecord = { key_ref_id: id, consumer_id: con.consumer_id!, name: text(b.name, 80), masked_prefix: '', state: 'requested', policy, revision: '1', created_at: c.now, observed_at: c.now, operation_id: oper.operation_id!, secret_delivery_available: false, user_id: c.user.id, simulation: true, delivery_actor: c.user.id, delivery_expires_at: null };
            s.keys[id] = row;
            return c.accepted(oper);
        }
        case 'listKeys': {
            const con = c.consumer();
            return c.page('KeyRef', Object.values(s.keys).filter(r => r.consumer_id === con.consumer_id));
        }
        case 'getKey': return c.ok('KeyRef', c.owned(s.keys));
        case 'updateKey':
        case 'revokeKey':
        case 'rotateKey': {
            c.demo();
            c.readyConsumer();
            const row = c.owned(s.keys);
            assert(['active', 'disabled'].includes(str(row, 'state')), 'KEY_STATE_CONFLICT');
            assert(!Object.values(s.operations).some(o => o.subject_id === row.key_ref_id && ['queued', 'running', 'result_unknown'].includes(str(o, 'status'))), 'OPERATION_IN_PROGRESS');
            const changes: DomainRecord = {};
            if (op === 'updateKey') {
                assert(Object.keys(b).length > 0 && Object.keys(b).every(k => ['name', 'policy', 'enabled'].includes(k)), 'INVALID_KEY_PATCH', 422);
                if (b.name !== undefined)
                    changes.name = text(b.name, 80);
                if (b.policy !== undefined)
                    changes.policy = keyPolicy(c, b.policy);
                if (b.enabled !== undefined) {
                    assert(typeof b.enabled === 'boolean', 'INVALID_REQUEST', 422);
                    changes.enabled = b.enabled;
                }
            }
            if (op === 'rotateKey')
                assert(b.overlap_policy === 'revoke_old_after_new', 'CAPABILITY_UNAVAILABLE', 503);
            const oper = c.operation(op === 'updateKey' ? 'update_key' : op === 'revokeKey' ? 'revoke_key' : 'rotate_key', 'key', str(row, 'key_ref_id'), { key_id: row.key_ref_id!, changes });
            if (op === 'revokeKey')
                row.state = 'disable_requested';
            row.operation_id = oper.operation_id!;
            bump(row);
            return c.accepted(oper);
        }
        case 'deliverKeySecret': {
            c.demo();
            const row = c.owned(s.keys);
            assert(row.delivery_actor === c.user.id && row.state === 'active' && row.secret_delivery_available === true && typeof row.demo_secret_envelope === 'string', 'SECRET_ALREADY_DELIVERED');
            assert(typeof row.delivery_expires_at === 'string' && row.delivery_expires_at > c.now, 'SECRET_DELIVERY_EXPIRED');
            const secret = str(row, 'demo_secret_envelope');
            delete row.demo_secret_envelope;
            row.secret_delivery_available = false;
            row.delivered_at = c.now;
            bump(row);
            return { status: 200, body: { key_ref_id: row.key_ref_id, secret, delivered_at: c.now }, headers: { 'Cache-Control': 'no-store' } };
        }
        case 'requestRefund': {
            c.demo();
            const order = c.owned(s.payments);
            const con = c.readyConsumer();
            assert(order.receipt_status === 'confirmed' && order.fulfillment_status === 'credited', 'PAYMENT_NOT_CREDITED');
            const amount = c.money(b.requested_amount, true);
            const lots = Object.values(s.fundingLots).filter(l => l.order_id === order.order_id && l.state === 'active');
            assert(new D(add(...lots.map(l => str(l, 'remaining')))).gte(str(amount, 'amount')), 'REFUND_EXCEEDS_UNCONSUMED', 422);
            assert(!Object.values(s.refunds).some(r => r.order_id === order.order_id && !['confirmed', 'rejected', 'cancelled', 'definitively_not_refunded'].includes(str(r, 'status'))), 'REFUND_IN_PROGRESS');
            const id = c.id();
            const row: DomainRecord = { refund_id: id, order_id: order.order_id!, consumer_id: con.consumer_id!, status: 'requested', requested_amount: amount, operation_id: null, manual_hold: true, revision: '1', user_id: c.user.id, simulation: true, stage: 'awaiting_review', created_at: c.now };
            s.refunds[id] = row;
            con.barrier = true;
            return c.ok('Refund', row, 201);
        }
        case 'getRefund': return c.ok('Refund', c.owned(s.refunds));
        case 'listPayoutAccounts': {
            c.supplier();
            return c.page('PayoutAccount', Object.values(s.payoutAccounts).filter(r => r.user_id === c.user.id));
        }
        case 'createPayoutAccount':
        case 'updatePayoutAccount': {
            c.demo();
            const supplier = c.supplier();
            assert(b.channel_config_id === DEMO_IDS.channel && b.beneficiary_verification_id === DEMO_IDS.agreement && b.hosted_setup_reference === 'simulation:hosted-setup', 'BENEFICIARY_UNVERIFIED', 422);
            const id = op === 'createPayoutAccount' ? c.id() : str(c.owned(s.payoutAccounts), 'payout_account_id');
            const row: DomainRecord = { payout_account_id: id, destination_version: c.id(), channel_config_id: DEMO_IDS.channel, masked_label: 'SIMULATION · no bank account', verification_status: 'verified', effective_after: c.now, revision: op === 'createPayoutAccount' ? '1' : (BigInt(str(s.payoutAccounts[id]!, 'revision')) + 1n).toString(), user_id: c.user.id, supplier_id: supplier.supplier_id!, simulation: true };
            s.payoutAccounts[id] = row;
            return c.ok('PayoutAccount', row, op === 'createPayoutAccount' ? 201 : 200);
        }
        case 'disablePayoutAccount': {
            const row = c.owned(s.payoutAccounts);
            row.verification_status = 'disabled';
            bump(row);
            return c.ok('PayoutAccount', row);
        }
        case 'createPayout': {
            c.demo();
            const supplier = c.supplier();
            const q = c.owned(s.quotes, text(b.quote_id));
            checkQuote(c, q, true);
            const terms = object(q.terms);
            assert(terms.purpose === 'payout' && q.beneficiary_id === supplier.supplier_id, 'QUOTE_SUBJECT_MISMATCH');
            assert(terms.destination_version === b.destination_version, 'DESTINATION_VERSION_MISMATCH');
            const destination = c.owned(s.payoutAccounts, str(terms, 'destination_id'));
            assert(destination.destination_version === terms.destination_version && destination.verification_status === 'verified', 'DESTINATION_VERSION_MISMATCH');
            assert(!q.linked_order_id, 'QUOTE_ALREADY_USED');
            assert(!Object.values(s.risks).some(r => r.target_id === supplier.supplier_id && r.status !== 'resolved'), 'RISK_HOLD');
            const id = c.id(), sid = str(supplier, 'supplier_id'), amount = str(object(terms.gross), 'amount');
            postJournal(s, { businessKey: 'payout-reserve/' + id, kind: 'payout_reserve', currency: DEMO_IDS.currency, sourceId: id, simulation: true, lines: [{ owner: sid, account: 'payable_available', normal: 'credit', side: 'debit', amount, nonnegative: true }, { owner: sid, account: 'payable_withdrawal_reserved', normal: 'credit', side: 'credit', amount, nonnegative: true }] }, c.deps);
            const oper = c.operation('payout', 'payout', id, { payout_id: id, stage: 'review' });
            const row: DomainRecord = { payout_id: id, quote_id: q.quote_id!, quote_version: q.quote_version!, quote_digest: q.quote_digest!, payout_account_id: destination.payout_account_id!, destination_version: terms.destination_version!, status: 'review_required', gross: terms.gross!, fee: terms.fee!, net: terms.net!, funds_position: 'withdrawal_reserved', effect_state: 'none', manual_hold: false, operation_id: oper.operation_id!, created_at: c.now, revision: '1', supplier_id: sid, user_id: c.user.id, simulation: true, remote_effect: 'not_sent', send_fence: '0', approved_by: null };
            s.payouts[id] = row;
            q.linked_order_id = id;
            q.state = 'consumed';
            return c.accepted(oper);
        }
        case 'listPayouts': return c.page('Payout', Object.values(s.payouts).filter(r => r.user_id === c.user.id));
        case 'getPayout': return c.ok('Payout', c.owned(s.payouts));
        case 'cancelPayout': {
            const row = c.owned(s.payouts);
            assert(!['paid', 'cancelled', 'rejected', 'definitively_failed'].includes(str(row, 'status')), 'PAYOUT_TERMINAL');
            if (row.remote_effect === 'not_sent') {
                releasePayout(c, row);
                row.status = 'cancelled';
                row.send_fence = (BigInt(str(row, 'send_fence')) + 1n).toString();
                const original = required(s.operations[str(row, 'operation_id')]);
                original.status = 'definitively_not_applied';
                c.finishOutbox(original);
            }
            else {
                row.status = 'cancel_requested';
                row.effect_state = 'unknown';
                row.manual_hold = true;
            }
            bump(row);
            const oper = c.operation('payout_cancel', 'payout', str(row, 'payout_id'));
            c.done(oper);
            return c.accepted(oper);
        }
    }
    return undefined;
}
export function quoteDigest(q: DomainRecord): string { return digest({ quote_id: q.quote_id, quote_version: q.quote_version, consumer_id: q.consumer_id, beneficiary_id: q.beneficiary_id, terms: q.terms, issued_at: q.issued_at, expires_at: q.expires_at }); }
function checkQuote(c: Context, q: DomainRecord, accepted: boolean): void { assert(q.quote_digest === quoteDigest(q), 'QUOTE_TAMPERED'); assert(str(q, 'expires_at') > c.now, 'QUOTE_EXPIRED'); assert(q.quote_version === c.body.quote_version && q.quote_digest === c.body.quote_digest, 'QUOTE_VERSION_MISMATCH'); if (accepted)
    assert(['accepted', 'linked'].includes(str(q, 'state')), 'QUOTE_NOT_ACCEPTED'); }
function keyPolicy(c: Context, value: unknown): DomainRecord { const p = object(value); assert(p.access_profile_id === DEMO_IDS.access, 'ACCESS_PROFILE_UNAPPROVED', 503); assert(p.expires_at === null || typeof p.expires_at === 'string' && p.expires_at > c.now, 'KEY_EXPIRY_INVALID', 422); if (p.budget !== null)
    c.money(p.budget); assert(Array.isArray(p.ip_allowlist) && p.ip_allowlist.length === 0, 'IP_POLICY_CAPABILITY_UNAVAILABLE', 503); return { access_profile_id: p.access_profile_id, expires_at: p.expires_at ?? null, budget: p.budget ?? null, ip_allowlist: [] }; }
export function confirmPayment(c: Context, order: DomainRecord): void {
    c.demo();
    if (order.receipt_status === 'confirmed')
        return;
    assert(['created', 'awaiting_confirmation'].includes(str(order, 'receipt_status')), 'PAYMENT_CONFIRMATION_UNKNOWN');
    const amount = str(object(order.gross), 'amount');
    const receiptId = c.id();
    const tx = 'simulation:payment:' + str(order, 'order_id');
    assert(!Object.values(c.state.paymentReceipts).some(r => r.transaction_id === tx), 'DUPLICATE_TRANSACTION');
    postJournal(c.state, { businessKey: 'payment/' + tx, kind: 'payment_receipt', currency: DEMO_IDS.currency, sourceId: receiptId, simulation: true, lines: [{ owner: 'platform', account: 'payment_clearing', normal: 'debit', side: 'debit', amount }, { owner: str(order, 'consumer_id'), account: 'prepaid_paid', normal: 'credit', side: 'credit', amount, nonnegative: true }] }, c.deps);
    c.state.paymentReceipts[receiptId] = { receipt_id: receiptId, transaction_id: tx, order_id: order.order_id!, amount, confirmed_at: c.now, simulation: true };
    const oper = c.operation('credit', 'payment', str(order, 'order_id'), { order_id: order.order_id!, receipt_id: receiptId }, str(order, 'user_id'));
    const cid = str(oper, 'operation_id');
    c.state.creditOperations[cid] = { credit_operation_id: cid, operation_id: cid, consumer_id: order.consumer_id!, order_id: order.order_id!, status: 'queued', amount: order.execution_credit!, effect_state: 'none', manual_hold: false, handling_case_id: null, evidence_status: 'unavailable', observed_at: c.now, revision: '1', processing_disposition: 'normal', user_id: order.user_id!, simulation: true, remote_effect: 'not_sent' };
    const lid = c.id();
    c.state.fundingLots[lid] = { lot_id: lid, consumer_id: order.consumer_id!, order_id: order.order_id!, source_kind: 'paid', source_ref: receiptId, credit_operation_id: cid, initial: amount, consumed: '0', refund_reserved: '0', refunded: '0', expired: '0', remaining: amount, state: 'pending_credit', created_at: c.now, simulation: true };
    order.receipt_status = 'confirmed';
    order.fulfillment_status = 'credit_queued';
    order.credit_operation_id = cid;
    bump(order);
    const original = required(c.state.operations[str(order, 'operation_id')]);
    c.done(original);
    c.audit('simulation.payment.confirm', 'payment', str(order, 'order_id'));
}
export function releasePayout(c: Context, row: DomainRecord): void { assert(row.funds_position === 'withdrawal_reserved', 'PAYOUT_ALREADY_RESOLVED'); const amount = str(object(row.gross), 'amount'), sid = str(row, 'supplier_id'); postJournal(c.state, { businessKey: 'payout-release/' + str(row, 'payout_id'), kind: 'payout_release', currency: DEMO_IDS.currency, sourceId: str(row, 'payout_id'), simulation: true, lines: [{ owner: sid, account: 'payable_withdrawal_reserved', normal: 'credit', side: 'debit', amount, nonnegative: true }, { owner: sid, account: 'payable_available', normal: 'credit', side: 'credit', amount, nonnegative: true }] }, c.deps); row.funds_position = 'released'; row.effect_state = 'none'; }

