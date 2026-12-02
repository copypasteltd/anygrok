import {randomUUID} from 'node:crypto';
import {revenueOutcomeFixture, REVENUE_START} from './revenue-outcome.js';
import {Context} from '../context.js';
import {createDemoUser} from '../state.js';
import {requestApproval, decideApproval} from '../evidence-registry.js';
import {handleFinancialCommerce, handleFinancialOperation, financeReviewDigest, claimFinancialJob} from '../financial-jobs.js';
import {policyMoney} from '../financial-policy.js';
import {digest, object, str} from '../utils.js';
import type {Actor, DomainRecord, User} from '../types.js';
/** Synthetic-only signed receipts, actual production request/approval/reservation/claim builders; no external DB/native/cash. */
export function refundControlFixture() {
 const f = revenueOutcomeFixture(), s = f.state, con = s.consumers[f.consumer.consumerId!]!;
 Object.assign(con, {native_user_id: '12', native_user_ref: '12', environment: 'synthetic'});
 const preparer = createDemoUser({...s, demo: true}, {name: 'Refund synthetic preparer', subject: randomUUID(), role: 'operator'}, f.deps.now());
 const reviewer = createDemoUser({...s, demo: true}, {name: 'Refund synthetic independent reviewer', subject: randomUUID(), role: 'operator'}, f.deps.now()); reviewer.roles = ['security_admin', 'finance_reviewer'];
 const actor = (user: User): Actor => ({userId: user.id, roles: user.roles, audience: user === f.consumer ? 'app' : 'ops'});
 const context = (user: User, body: DomainRecord, id?: string) => new Context(s, f.deps, actor(user), {params: id ? {id} : {}, headers: {}, query: {}, body});
 f.fund(); const order = Object.values(s.payments)[0]!;
 const keyIds = [randomUUID(), randomUUID()];
 keyIds.forEach((ref, index) => {s.keys[ref] = {key_ref_id: ref, consumer_id: f.consumer.consumerId!, user_id: f.consumer.id, native_id: String(201 + index), native_instance: 'outcome_instance', native_epoch: '1', native_environment: 'synthetic', simulation: false, state: 'active', revision: '1', created_at: REVENUE_START};});
 handleFinancialCommerce(context(f.consumer, {requested_amount: policyMoney(f.policy, '2')}, str(order, 'order_id')), 'requestRefund');
 const row = Object.values(s.refunds)[0]!, rid = str(row, 'refund_id'), registry = new Map<string, DomainRecord>();
 const evidence = (kind: string, subject: string, fact: DomainRecord, target = digest(fact)) => {const id = f.evidence(kind, subject, fact, target); registry.set(id, structuredClone(s.evidenceRecords[id]!)); return id;};
 const binding = {environment: 'synthetic', instance: 'outcome_instance', epoch: '1', actor: 'outcome_writer', contractDigest: str(object(s.financialPolicies[f.policyId]!.payload), 'native_contract_digest'), cacheTTLms: 100};
 function stopProof() {
  f.clock('2026-12-02T08:00:00.100Z');
  const control = {refundId: rid, snapshotDigest: str(row, 'control_snapshot_digest'), namespace: {environment: binding.environment, instance: binding.instance, epoch: binding.epoch}, nativeUserId: '12', actor: binding.actor, contractDigest: binding.contractDigest, startedAt: REVENUE_START, controlsCompletedAt: REVENUE_START, cacheDeadlineAt: f.deps.now()};
  const keys = [{id: '201', userId: '12', status: 'inactive'}, {id: '202', userId: '12', status: 'inactive'}], inventory = digest({native_user_id: '12', keys}), controlDigest = digest(control), drain = {refund_id: rid, consumer_id: row.consumer_id!, native_user_ref: '12', native_namespace: control.namespace, control_snapshot_digest: row.control_snapshot_digest!, control_digest: controlDigest, inventory_digest: inventory, cache_deadline_at: control.cacheDeadlineAt, conclusion: 'drained', coverage: 'complete', inflight_remaining: '0', watermark: 'independent-watermark-1', drained_at: f.deps.now()};
  const drainId = evidence('native_inflight_drain', rid, drain, str(row, 'control_snapshot_digest'));
  const fact = {refund_id: rid, consumer_id: row.consumer_id!, control_snapshot_digest: row.control_snapshot_digest!, native_user_ref: '12', native_instance: binding.instance, native_epoch: binding.epoch, all_entrypoints: 'stopped', inflight: 'drained', coverage: 'complete', native_user_status: 'inactive', control_digest: controlDigest, inventory_digest: inventory, inventory_native_key_ids: keys.map(k => k.id), cache_deadline_at: control.cacheDeadlineAt, inventory_observed_at: f.deps.now(), drain_evidence_id: drainId, drain_watermark: drain.watermark, drained_at: f.deps.now()};
  const stopId = evidence('stop_drain', str(row, 'consumer_id'), fact, financeReviewDigest(row)); return {control, keys, fact, stopId, drainId};
 }
 function approve(stopId: string) {
  const target = financeReviewDigest(row), a = requestApproval(s, actor(preparer), {action: 'refund_review', subject_id: rid, target_digest: target, stage: 'review', expires_at: '2027-02-01T00:00:00.000Z', evidence_refs: [stopId]}, f.deps);
  decideApproval(s, actor(reviewer), str(a, 'approval_id'), {decision: 'approve', reason_code: 'synthetic_independent_review', expected_digest: target}, f.deps);
  handleFinancialOperation(context(reviewer, {decision: 'approve', approval_ids: [a.approval_id!], evidence_id: stopId}, rid), 'decideRefund'); return str(s.refunds[rid]!, 'operation_id');
 }
 function claim() {return claimFinancialJob(s, f.deps, str(s.refunds[rid]!, 'operation_id'));}
 return {...f, s, con: s.consumers[f.consumer.consumerId!]!, order, row, rid, registry, evidence, binding, context, preparer, reviewer, stopProof, approve, claim};
}
