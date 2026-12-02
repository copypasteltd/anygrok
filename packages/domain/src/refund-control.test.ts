import {describe, expect, it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {refundControlFixture} from './fixtures/refund-control.js';
import {assertRefundControlFrozen, assertRefundOriginalPaymentAvailable} from './refund-control.js';
import {applyFinancialOutcome, claimFinancialJob, handleFinancialOperation, recordChargebackReceipt, financeReviewDigest} from './financial-jobs.js';
import {policyMoney} from './financial-policy.js';
import {object, str} from './utils.js';

describe('refund control actual pure transitions', () => {
 it('freezes original native/payment/key binding and existing decideRefund creates exact reservations', () => {
  const f = refundControlFixture(), original = assertRefundControlFrozen(f.s, f.deps, f.rid), p = f.stopProof(), opid = f.approve(p.stopId), claim = f.claim();
  expect(original.native_user_ref).toBe('12'); expect(original.key_bindings).toHaveLength(2);
  expect(f.s.operations[opid]!.kind).toBe('native_subtract'); expect(object(claim.intent).idempotency_key).toBe('refund-reclaim/' + opid);
  expect(f.row.reservations).toEqual([{lot_id: Object.keys(f.s.fundingLots)[0], amount: '2'}]); expect(Object.values(f.s.fundingLots)[0]!.refund_reserved).toBe('2');
  expect(claim.kind).toBe('send_once'); expect(f.s.operations[opid]!.send_fence).toBe('1');
 });
 it('rejects foreign namespace and changed original native key rather than rebinding', () => {
  const f = refundControlFixture(); f.con.native_epoch = 'foreign';
  expect(() => assertRefundControlFrozen(f.s, f.deps, f.rid)).toThrow('REFUND_CONTROL_ORIGINAL_NAMESPACE_CHANGED');
  f.con.native_epoch = '1'; Object.values(f.s.keys)[0]!.native_id = '999';
  expect(() => assertRefundControlFrozen(f.s, f.deps, f.rid)).toThrow('REFUND_CONTROL_ORIGINAL_KEYS_CHANGED');
 });
 it('stopped flags without independent original drain cannot reserve or subtract', () => {
  const f = refundControlFixture(), proof = f.stopProof(); delete f.s.evidenceRecords[proof.drainId];
  expect(() => f.approve(proof.stopId)).toThrow(); expect(Object.values(f.s.operations).filter(o => o.kind === 'native_subtract')).toHaveLength(0);
  expect(Object.values(f.s.fundingLots)[0]!.refund_reserved).toBe('0');
 });
 it('rechecks cross-order original-payment unknown refunds and chargebacks before a fresh send', () => {
  const f = refundControlFixture(), proof = f.stopProof(), opid = f.approve(proof.stopId), other = randomUUID(), receipt = Object.values(f.s.paymentReceipts)[0]!;
  f.s.payments[other] = {...f.order, order_id: other}; f.s.paymentReceipts[randomUUID()] = {...receipt, order_id: other};
  f.s.refunds.other = {refund_id: 'other', order_id: other, status: 'result_unknown'};
  expect(() => claimFinancialJob(f.s, f.deps, opid)).toThrow('REFUND_ORIGINAL_PAYMENT_NONFINAL'); expect(f.s.operations[opid]!.send_fence).toBe('0');
  delete f.s.refunds.other; f.s.chargebacks.cb = {chargeback_id: 'cb', order_id: other, status: 'linked_recovery_review'};
  expect(() => assertRefundOriginalPaymentAvailable(f.s, str(f.order, 'order_id'), f.rid)).toThrow('REFUND_ORIGINAL_PAYMENT_CHARGEBACK_REVIEW');
 });
 it('forced provider chargeback cash is preserved beyond pending refund with review, not an invented shared cap', () => {
  const f = refundControlFixture(), original = Object.values(f.s.paymentReceipts)[0]!, ns = object(original.namespace);
  const id = f.evidence('chargeback_receipt', str(f.order, 'order_id'), {provider: ns.provider!, merchant_id: ns.merchant_id!, original_transaction_id: original.transaction_id!, chargeback_ref: 'forced-12', cash_transaction_id: 'cash-debited-12', amount: policyMoney(f.policy, '12'), conclusion: 'debited'});
  const cb = recordChargebackReceipt(f.s, f.deps, str(f.order, 'order_id'), id);
  expect(cb.amount).toBe('12'); expect(Object.values(f.s.journals).filter(j => j.kind === 'chargeback_cash')).toHaveLength(1);
  expect(f.s.refunds[f.rid]!.cash_review_required).toBe(true); expect(f.s.refunds[f.rid]!.manual_hold).toBe(true);
 });
 it('balance-only subtract proof cannot release cash and unknown stays original-query after later holds', () => {
  const f = refundControlFixture(), p = f.stopProof(), opid = f.approve(p.stopId), claim = f.claim(), intent = object(claim.intent);
  const eid = f.evidence('native_subtract_receipt', opid, {...intent, conclusion: 'applied', proof_scope: 'balance_delta', native_operation_ref: 'balance-before-after'}, str(claim, 'intent_digest'));
  expect(() => applyFinancialOutcome(f.s, f.deps, opid, {kind: 'receipt', evidence_id: eid})).toThrow('REFUND_ORIGINAL_SUBTRACT_PROOF_REQUIRED');
  applyFinancialOutcome(f.s, f.deps, opid, {kind: 'unknown'}); delete f.row.control_snapshot; f.con.native_epoch = 'rotated';
  expect(claimFinancialJob(f.s, f.deps, opid).kind).toBe('query_original'); expect(Object.values(f.s.operations).filter(o => o.kind === 'refund')).toHaveLength(0);
 });
});
