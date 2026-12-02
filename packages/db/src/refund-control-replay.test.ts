import {describe, expect, it} from 'vitest';
import {refundControlFixture} from '../../domain/src/fixtures/refund-control.js';
import {refundRuntimeFixture} from '../../../apps/worker/src/fixtures/refund-control.js';
import {RefundControlRuntime} from '../../../apps/worker/src/refund-control-runtime.js';
import {requireRefundStopDrainSource, requireRefundClaimSources, replayRefundControlProposal, replayRefundSubtractReceipt} from './refund-control-replay.js';
import {financeReviewDigest, object, str, type DomainRecord} from '@anygrok/domain';
import type {TrustedNormalizedEvidence} from './normalized-source-validation.js';
function trusted(row: DomainRecord): TrustedNormalizedEvidence {return {id: str(row, 'evidence_id'), kind: str(row, 'kind'), subjectId: str(row, 'subject_id'), environment: str(row, 'environment'), instance: str(row, 'instance'), epoch: str(row, 'epoch'), issuer: str(row, 'issuer_id'), method: row.verification_method as 'native_http_verifier', sourceRef: str(row, 'source_ref'), payload: object(row.payload), payloadDigest: str(row, 'payload_digest'), targetDigest: str(row, 'target_digest'), issuedAt: str(row, 'issued_at'), expiresAt: str(row, 'expires_at'), revokedAt: null, rawDigest: str(row, 'source_raw_digest')};}
describe('refund authoritative replay sources', () => {
 it('exact stop evidence proposal replays only evidence/reference, not approval reservations or money', async () => {
  const f = refundControlFixture(), proof = f.stopProof(), lookup = async (id: string) => f.registry.has(id) ? trusted(f.registry.get(id)!) : undefined;
  const before = JSON.stringify(f.s.fundingLots);
  await replayRefundControlProposal(f.s, {kind: 'refund_control_evidence', subjectId: f.rid, evidenceId: proof.stopId, evidenceIds: [proof.stopId, proof.drainId], actorSessionId: null, operationId: null, input: null}, f.deps, lookup, f.deps.now());
  expect(f.s.refunds[f.rid]!.stop_drain_evidence_id).toBe(proof.stopId); expect(JSON.stringify(f.s.fundingLots)).toBe(before); expect(Object.values(f.s.operations).some(o => o.kind === 'native_subtract')).toBe(false);
 });
 it('aggregate verified flags without independent original drain cannot replay or authorize a fresh send', async () => {
  const f = refundControlFixture(), proof = f.stopProof();
  const lookup = async (id: string) => id === proof.stopId ? trusted(f.registry.get(id)!) : undefined;
  await expect(requireRefundStopDrainSource(f.s, f.rid, proof.stopId, financeReviewDigest(f.row), f.deps, lookup, f.deps.now())).rejects.toThrow('REFUND_INDEPENDENT_ORIGINAL_SOURCE_REQUIRED');
 });
 it('foreign namespace or forged payload and proposal drain IDs reject independent replay', async () => {
  const f = refundControlFixture(), proof = f.stopProof(), lookup = async (id: string) => {const e = f.registry.get(id); return e ? {...trusted(e), epoch: 'foreign'} : undefined;};
  await expect(requireRefundStopDrainSource(f.s, f.rid, proof.stopId, financeReviewDigest(f.row), f.deps, lookup, f.deps.now())).rejects.toThrow('REFUND_STOP_SOURCE_NAMESPACE_REQUIRED');
  const original = async (id: string) => f.registry.has(id) ? trusted(f.registry.get(id)!) : undefined;
  await expect(replayRefundControlProposal(f.s, {kind: 'refund_control_evidence', subjectId: f.rid, evidenceId: proof.stopId, evidenceIds: [proof.stopId, 'caller-chosen-drain'], actorSessionId: null, operationId: null, input: null}, f.deps, original, f.deps.now())).rejects.toThrow('REFUND_CONTROL_PROPOSAL_DRAIN_REQUIRED');
 });
 it('native original captured receipt authoritative replay is idempotent and cannot make a second cash job/journal', async () => {
  const f = refundRuntimeFixture(), runtime = new RefundControlRuntime({...f, deps: f.deps, evidenceProfile: 'credit'});
  await runtime.runOnce(); f.clock('2026-12-02T08:00:00.100Z'); await runtime.runOnce();
  const opid = f.approve(str(f.s.refunds[f.rid]!, 'stop_drain_evidence_id'));
  await runtime.runOnce(); const evidence = Object.values(f.s.evidenceRecords).find(e => e.kind === 'native_subtract_receipt')!;
  const lookup = async (id: string) => id === evidence.evidence_id ? trusted(structuredClone(evidence)) : undefined;
  const before = {cash: Object.values(f.s.operations).filter(o => o.kind === 'refund').length, journals: Object.values(f.s.journals).filter(j => j.kind === 'refund_control').length};
  await replayRefundSubtractReceipt(f.s, opid, str(evidence, 'evidence_id'), f.deps, lookup, f.deps.now());
  expect(Object.values(f.s.operations).filter(o => o.kind === 'refund')).toHaveLength(before.cash); expect(Object.values(f.s.journals).filter(j => j.kind === 'refund_control')).toHaveLength(before.journals);
 });
 it('claim replay rechecks current chargeback hold but unknown retains original recovery without refreezing', async () => {
  const f = refundControlFixture(), proof = f.stopProof(), opid = f.approve(proof.stopId), lookup = async (id: string) => f.registry.has(id) ? trusted(f.registry.get(id)!) : undefined;
  f.s.chargebacks.cb = {order_id: f.order.order_id!, status: 'awaiting_allocation_review'};
  await expect(requireRefundClaimSources(f.s, opid, f.deps, lookup, f.deps.now())).rejects.toThrow('REFUND_ORIGINAL_PAYMENT_CHARGEBACK_REVIEW');
  f.s.operations[opid]!.remote_effect = 'may_have_sent'; f.s.operations[opid]!.status = 'result_unknown'; delete f.s.refunds[f.rid]!.control_snapshot;
  expect(await requireRefundClaimSources(f.s, opid, f.deps, lookup, f.deps.now())).toEqual([]);
 });
});
