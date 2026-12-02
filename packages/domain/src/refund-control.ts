import type {DomainRecord, EngineDependencies, PlatformState} from './types.js';
import {assert, digest, object, required, str, strings} from './utils.js';
import {financialFact, financialCase} from './financial-evidence.js';
import {moneyToNative, financialPolicy} from './financial-policy.js';

const SHA = /^sha256:[a-f0-9]{64}$/;
const id = (value: unknown): value is string => typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n;
const time = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)) && /T.*(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(value);
const finalRefund = new Set(['rejected', 'confirmed', 'definitively_not_refunded']);
function payment(state: PlatformState, orderId: string) {
 const order = required(state.payments[orderId], 'REFUND_ORIGINAL_PAYMENT_REQUIRED');
 const rows = Object.values(state.paymentReceipts).filter(r => r.order_id === orderId && r.cash_disposition === 'allocated');
 assert(rows.length === 1 && order.receipt_status === 'confirmed' && order.fulfillment_status === 'credited', 'REFUND_ORIGINAL_PAYMENT_REQUIRED');
 const receipt = rows[0]!, namespace = object(receipt.namespace);
 assert(namespace.environment && namespace.provider && namespace.merchant_id && receipt.transaction_id && receipt.evidence_id, 'REFUND_ORIGINAL_PAYMENT_REQUIRED');
 return {order, receipt, identity: {namespace: structuredClone(namespace), transaction_id: receipt.transaction_id!}};
}
function samePayment(state: PlatformState, orderId: string, otherOrderId: unknown): boolean {
 if (orderId === otherOrderId) return true;
 if (typeof otherOrderId !== 'string' || !state.payments[otherOrderId]) return false;
 const originals = Object.values(state.paymentReceipts).filter(r => r.order_id === orderId && r.cash_disposition === 'allocated');
 return Object.values(state.paymentReceipts).some(r => r.order_id === otherOrderId && originals.some(p => p.transaction_id === r.transaction_id && digest(p.namespace) === digest(r.namespace)));
}
/** Concurrency exclusion only. Deliberately no invented aggregate gross/refund cap or chargeback-loss policy. */
export function refundOriginalPaymentConflicts(state: PlatformState, orderId: string, excludingRefundId?: string): string[] {
 const reasons: string[] = [];
 if (Object.values(state.refunds).some(r => r.refund_id !== excludingRefundId && samePayment(state, orderId, r.order_id) && !finalRefund.has(String(r.status)))) reasons.push('REFUND_ORIGINAL_PAYMENT_NONFINAL');
 if (Object.values(state.chargebacks).some(r => samePayment(state, orderId, r.order_id))) reasons.push('REFUND_ORIGINAL_PAYMENT_CHARGEBACK_REVIEW');
 return reasons;
}
export function assertRefundOriginalPaymentAvailable(state: PlatformState, orderId: string, excludingRefundId?: string): void {
 payment(state, orderId);
 const reasons = refundOriginalPaymentConflicts(state, orderId, excludingRefundId);
 assert(reasons.length === 0, reasons[0] ?? 'REFUND_ORIGINAL_PAYMENT_HELD');
}
function keyBindings(state: PlatformState, consumerId: string, namespace: DomainRecord): DomainRecord[] {
 return Object.values(state.keys).filter(k => k.consumer_id === consumerId).map(k => {
  assert(k.simulation === false && (k.native_environment ?? namespace.environment) === namespace.environment && k.native_instance === namespace.instance && k.native_epoch === namespace.epoch && id(k.native_id), 'REFUND_NATIVE_KEY_BINDING_UNRESOLVED');
  return {key_ref_id: str(k, 'key_ref_id'), native_key_id: str(k, 'native_id')};
 }).sort((a, b) => str(a, 'key_ref_id').localeCompare(str(b, 'key_ref_id')));
}
/** Call immediately after requestRefund creates its row, before any approval. Never accepts a caller namespace/actor/key. */
export function freezeRefundControl(state: PlatformState, deps: EngineDependencies, refundId: string): DomainRecord {
 const row = required(state.refunds[refundId]);
 if (row.control_snapshot !== undefined) return assertRefundControlFrozen(state, deps, refundId);
 assert(!state.demo && !deps.demo && row.status === 'requested' && row.simulation === false, 'REFUND_CONTROL_SCOPE_REJECTED');
 assertRefundOriginalPaymentAvailable(state, str(row, 'order_id'), refundId);
 const {order, receipt, identity} = payment(state, str(row, 'order_id')), con = required(state.consumers[str(row, 'consumer_id')]);
 const credit = required(state.operations[str(order, 'credit_operation_id')], 'REFUND_ORIGINAL_CREDIT_REQUIRED'), intent = object(credit.intent), p = financialPolicy(state, deps, str(row, 'policy_id'));
 const native = moneyToNative(p, str(object(row.requested_amount), 'amount'));
 const ns = {environment: deps.environment!, instance: intent.native_instance!, epoch: intent.native_epoch!};
 assert(deps.environment && object(identity.namespace).environment === deps.environment && order.consumer_id === row.consumer_id && order.user_id === row.user_id && con.consumer_id === row.consumer_id && con.user_id === row.user_id && con.simulation === false && con.barrier === true, 'REFUND_CONTROL_OWNER_REJECTED');
 assert(credit.kind === 'credit' && credit.status === 'succeeded' && credit.intent_digest === digest(intent) && intent.consumer_id === row.consumer_id && intent.order_id === row.order_id && id(intent.native_user_ref) && intent.native_user_ref === (con.native_user_id ?? con.native_user_ref) && con.native_instance === ns.instance && con.native_epoch === ns.epoch && (con.environment ?? deps.environment) === ns.environment, 'REFUND_ORIGINAL_CREDIT_REQUIRED');
 assert(p.id === order.policy_id && p.payload.native_actor_ref === intent.native_actor_ref && p.payload.native_contract_digest === intent.native_contract_digest && SHA.test(str(intent, 'native_contract_digest')) && native.money_remainder === '0', 'REFUND_ORIGINAL_NATIVE_CONTRACT_CHANGED');
 const snapshot: DomainRecord = {schema_version: 'anygrok.refund-control.v1', refund_id: refundId, order_id: row.order_id!, consumer_id: row.consumer_id!, user_id: row.user_id!, amount: structuredClone(row.requested_amount!), policy_id: p.id, policy_digest: p.digest, native_namespace: ns, native_user_ref: intent.native_user_ref!, native_actor_ref: intent.native_actor_ref!, native_contract_digest: intent.native_contract_digest!, native_unit: p.nativeUnit, native_amount: native.native_amount!, credit_operation_id: credit.operation_id!, credit_intent_digest: credit.intent_digest!, original_payment: identity, payment_evidence_id: receipt.evidence_id!, key_bindings: keyBindings(state, str(row, 'consumer_id'), ns), requested_at: row.created_at!};
 row.control_snapshot = snapshot; row.control_snapshot_digest = digest(snapshot);
 return structuredClone(snapshot);
}
/** Verifies the original frozen binding; never rebind to a current native user, writer, key or policy. */
export function assertRefundControlFrozen(state: PlatformState, deps: EngineDependencies, refundId: string): DomainRecord {
 const row = required(state.refunds[refundId]), snapshot = object(row.control_snapshot), ns = object(snapshot.native_namespace), con = required(state.consumers[str(row, 'consumer_id')]);
 const {order, receipt, identity} = payment(state, str(row, 'order_id')), credit = required(state.operations[str(snapshot, 'credit_operation_id')]), intent = object(credit.intent);
 assert(!state.demo && !deps.demo && snapshot.schema_version === 'anygrok.refund-control.v1' && row.control_snapshot_digest === digest(snapshot) && snapshot.refund_id === refundId && snapshot.order_id === row.order_id && snapshot.consumer_id === row.consumer_id && snapshot.user_id === row.user_id && snapshot.policy_id === row.policy_id && digest(snapshot.amount) === digest(row.requested_amount) && snapshot.requested_at === row.created_at, 'REFUND_CONTROL_SNAPSHOT_CHANGED');
 assert(ns.environment === deps.environment && ns.instance === con.native_instance && ns.epoch === con.native_epoch && (con.environment ?? deps.environment) === ns.environment && con.consumer_id === row.consumer_id && con.user_id === row.user_id && con.barrier === true && con.simulation === false && snapshot.native_user_ref === (con.native_user_id ?? con.native_user_ref) && id(snapshot.native_user_ref), 'REFUND_CONTROL_ORIGINAL_NAMESPACE_CHANGED');
 assert(order.credit_operation_id === snapshot.credit_operation_id && credit.intent_digest === snapshot.credit_intent_digest && credit.intent_digest === digest(intent) && credit.status === 'succeeded' && ['native_user_ref', 'native_actor_ref', 'native_contract_digest'].every(k => intent[k] === snapshot[k]) && intent.native_instance === ns.instance && intent.native_epoch === ns.epoch && receipt.evidence_id === snapshot.payment_evidence_id && digest(identity) === digest(snapshot.original_payment), 'REFUND_CONTROL_ORIGINAL_BINDING_CHANGED');
 assert(digest(snapshot.key_bindings) === digest(keyBindings(state, str(row, 'consumer_id'), ns)), 'REFUND_CONTROL_ORIGINAL_KEYS_CHANGED');
 return structuredClone(snapshot);
}
/** Checks independently registered drain fact, not stopped flags, a balance delta, a watermark chosen by the caller, or an approval. */
export function assertRefundStopDrainFact(state: PlatformState, deps: EngineDependencies, refundId: string, fact: DomainRecord): void {
 const snapshot = assertRefundControlFrozen(state, deps, refundId), row = state.refunds[refundId]!, ns = object(snapshot.native_namespace);
 assert(fact.refund_id === refundId && fact.consumer_id === row.consumer_id && fact.control_snapshot_digest === row.control_snapshot_digest && fact.native_user_ref === snapshot.native_user_ref && fact.native_instance === ns.instance && fact.native_epoch === ns.epoch && fact.all_entrypoints === 'stopped' && fact.inflight === 'drained' && fact.coverage === 'complete' && fact.native_user_status === 'inactive' && SHA.test(String(fact.control_digest)) && SHA.test(String(fact.inventory_digest)), 'REFUND_STOP_DRAIN_ORIGINAL_SCOPE_REQUIRED');
 assert(time(fact.inventory_observed_at) && time(fact.cache_deadline_at) && time(fact.drained_at) && Date.parse(fact.cache_deadline_at) <= Date.parse(deps.now()) && Date.parse(fact.inventory_observed_at) >= Date.parse(fact.cache_deadline_at) && Date.parse(fact.drained_at) >= Date.parse(fact.cache_deadline_at), 'REFUND_STOP_DRAIN_CACHE_DEADLINE_REQUIRED');
 const keyIds = strings(fact.inventory_native_key_ids);
 assert(new Set(keyIds).size === keyIds.length && keyIds.every(id) && (snapshot.key_bindings as DomainRecord[]).every(k => keyIds.includes(str(k, 'native_key_id'))), 'REFUND_STOP_DRAIN_INVENTORY_REQUIRED');
 const drainId = str(fact, 'drain_evidence_id'), drain = financialFact(state, deps, drainId, 'native_inflight_drain', refundId, str(row, 'control_snapshot_digest'));
 assert(drain.refund_id === refundId && drain.consumer_id === row.consumer_id && drain.native_user_ref === snapshot.native_user_ref && digest(drain.native_namespace) === digest(ns) && drain.control_snapshot_digest === row.control_snapshot_digest && drain.control_digest === fact.control_digest && drain.inventory_digest === fact.inventory_digest && drain.cache_deadline_at === fact.cache_deadline_at && drain.watermark === fact.drain_watermark && drain.drained_at === fact.drained_at && drain.conclusion === 'drained' && drain.coverage === 'complete' && drain.inflight_remaining === '0' && typeof drain.watermark === 'string' && drain.watermark.length > 0, 'REFUND_INDEPENDENT_ORIGINAL_DRAIN_REQUIRED');
}
/** Call only on a fresh native_subtract/refund send; recovery must remain original-query even after later holds. */
export function assertRefundControlFreshClaim(state: PlatformState, deps: EngineDependencies, operationId: string): void {
 const op = required(state.operations[operationId]);
 if (op.remote_effect !== 'not_sent' || op.first_send_at || op.status !== 'queued') return;
 assert(op.kind === 'native_subtract' || op.kind === 'refund', 'REFUND_CONTROL_KIND_REJECTED');
 const row = required(state.refunds[str(op, 'subject_id')]), intent = object(op.intent);
 assertRefundOriginalPaymentAvailable(state, str(row, 'order_id'), str(row, 'refund_id'));
 assert(row.risk_hold !== true && op.manual_hold !== true && row.manual_hold !== true && !Object.values(state.risks).some(r => [row.refund_id, row.order_id, row.consumer_id, row.user_id].includes(r.target_id!) && r.status !== 'resolved'), 'REFUND_CURRENT_HOLD');
 if (row.consumed_parts) return; // Consumed-service policy/approval remains owned by the existing builder.
 const snapshot = assertRefundControlFrozen(state, deps, str(row, 'refund_id'));
 if (op.kind === 'native_subtract') {
  assert(digest(row.requested_amount) === digest(intent.amount) && ['native_user_ref', 'native_actor_ref', 'native_contract_digest', 'native_unit', 'native_amount'].every(k => intent[k] === snapshot[k]) && intent.native_instance === object(snapshot.native_namespace).instance && intent.native_epoch === object(snapshot.native_namespace).epoch && intent.idempotency_key === 'refund-reclaim/' + operationId, 'REFUND_RECLAIM_FROZEN_INTENT_REQUIRED');
  const fact = financialFact(state, deps, str(intent, 'barrier_evidence_id'), 'stop_drain', str(row, 'consumer_id'), str(row, 'approval_snapshot_digest'));
  assertRefundStopDrainFact(state, deps, str(row, 'refund_id'), fact);
 } else {
  const reclaimId = str(row, 'reclaim_operation_id'), reclaim = required(state.operations[reclaimId]);
  assert(reclaim.status === 'succeeded' && reclaim.remote_effect === 'verified' && row.reclaim_evidence_id === intent.reclaim_evidence_id && intent.original_transaction_id === object(snapshot.original_payment).transaction_id && intent.order_id === row.order_id && intent.consumer_id === row.consumer_id && digest(intent.amount) === digest(snapshot.amount), 'REFUND_ORIGINAL_RECLAIM_REQUIRED');
  assertRefundOriginalSubtractFact(state, deps, reclaimId, financialFact(state, deps, str(row, 'reclaim_evidence_id'), 'native_subtract_receipt', reclaimId, str(reclaim, 'intent_digest')));
 }
}
export function refundSubtractDispatchPlan(state: PlatformState, deps: EngineDependencies, operationId: string): DomainRecord {
 const op = required(state.operations[operationId]), row = required(state.refunds[str(op, 'subject_id')]), snapshot = assertRefundControlFrozen(state, deps, str(row, 'refund_id')), intent = object(op.intent), ns = object(snapshot.native_namespace);
 assert(op.kind === 'native_subtract' && op.intent_digest === digest(intent) && op.send_fence === '1' && (op.remote_effect === 'may_have_sent' && ['submitting', 'result_unknown'].includes(String(op.status)) || op.remote_effect === 'verified' && op.status === 'succeeded') && time(op.first_send_at) && op.first_send_at <= deps.now(), 'REFUND_RECLAIM_ORIGINAL_DISPATCH_REQUIRED');
 assert(intent.refund_id === row.refund_id && intent.order_id === row.order_id && intent.consumer_id === row.consumer_id && ['native_user_ref', 'native_actor_ref', 'native_contract_digest', 'native_unit', 'native_amount'].every(k => intent[k] === snapshot[k]) && intent.native_instance === ns.instance && intent.native_epoch === ns.epoch && intent.idempotency_key === 'refund-reclaim/' + operationId && digest(intent.amount) === digest(snapshot.amount), 'REFUND_RECLAIM_FROZEN_INTENT_REQUIRED');
 return {operation_id: operationId, refund_id: row.refund_id!, consumer_id: row.consumer_id!, intent_digest: op.intent_digest!, send_fence: '1', first_send_at: op.first_send_at!, native_namespace: ns, native_user_ref: intent.native_user_ref!, native_actor_ref: intent.native_actor_ref!, idempotency_key: intent.idempotency_key!, native_contract_digest: intent.native_contract_digest!, native_unit: intent.native_unit!, native_amount: intent.native_amount!, control_snapshot_digest: row.control_snapshot_digest!};
}
export function assertRefundOriginalSubtractFact(state: PlatformState, deps: EngineDependencies, operationId: string, fact: DomainRecord): void {
 const plan = refundSubtractDispatchPlan(state, deps, operationId), intent = object(state.operations[operationId]!.intent);
 assert(fact.operation_id === operationId && fact.intent_digest === plan.intent_digest && fact.send_fence === plan.send_fence && fact.conclusion === 'applied' && fact.proof_scope === 'original_operation' && typeof fact.native_operation_ref === 'string' && fact.native_operation_ref.length > 0 && ['consumer_id', 'native_user_ref', 'native_instance', 'native_epoch', 'native_actor_ref', 'native_contract_digest', 'native_amount', 'native_unit', 'idempotency_key'].every(k => fact[k] === intent[k]), 'REFUND_ORIGINAL_SUBTRACT_PROOF_REQUIRED');
}
/** Forced provider cash is retained by the existing receipt builder first; conflicts only add review/holds. */
export function routeRefundCashConflictToReview(state: PlatformState, deps: EngineDependencies, orderId: string, evidenceId: string): boolean {
 const reasons = refundOriginalPaymentConflicts(state, orderId);
 if (!reasons.length) return false;
 financialCase(state, deps, 'payment', orderId, 'REFUND_CHARGEBACK_CASH_REVIEW', [evidenceId]);
 for (const row of Object.values(state.refunds).filter(r => samePayment(state, orderId, r.order_id))) {row.manual_hold = true; row.cash_review_required = true; row.cash_review_reasons = reasons; const op = state.operations[String(row.operation_id)]; if (op && !['succeeded', 'definitively_not_applied'].includes(String(op.status))) op.manual_hold = true;}
 return true;
}
