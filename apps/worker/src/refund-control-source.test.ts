import {describe, expect, it} from 'vitest';
import {refundRuntimeFixture} from './fixtures/refund-control.js';
import {RefundControlSource, RefundOriginalSubtractExecutor} from './refund-control-source.js';
import {financeReviewDigest, object, str} from '@anygrok/domain';

async function stopped() {const f = refundRuntimeFixture(), p = f.stopProof(); await f.controls.reserve(p.control); f.setStopped(); return f;}
describe('refund independent authoritative sources', () => {
 it('source reads own authoritative DB and public native full inventory with signed original drain', async () => {
  const f = await stopped(), candidate = await f.source.stopDrain(f.rid, financeReviewDigest(f.row));
  expect(candidate.input.payload).toMatchObject({all_entrypoints: 'stopped', inflight: 'drained', coverage: 'complete', native_user_ref: '12'});
  expect(f.reads).toContain('user/12'); expect(f.reads).toContain('keys/1'); expect(candidate.observation.rawFacts).toEqual({});
  await f.source.verifyCandidate(candidate.input, {...candidate.observation, rawFacts: {stopped: true, balance: '0'}});
 });
 it('no inflight provider is NOT_READY even when native user and keys are disabled', async () => {
  const f = await stopped(), source = new RefundControlSource({binding: f.binding, readAuthoritativeState: f.readAuthoritativeState, client: f.client, controls: f.controls, resolveUserSession: f.resolveUserSession, lookupEvidence: f.lookupEvidence, now: f.deps.now});
  await expect(source.preflight(['stop_drain'])).rejects.toThrow('REFUND_INFLIGHT_PROVIDER_NOT_READY');
 });
 it('cache deadline cannot start at request time or be bypassed by disabled flags', async () => {
  const f = await stopped(); f.clock('2026-12-02T08:00:00.099Z');
  await expect(f.source.stopDrain(f.rid, financeReviewDigest(f.row))).rejects.toThrow('REFUND_CACHE_DEADLINE_NOT_REACHED');
 });
 it('foreign or incomplete key inventory rejects source proof before signing', async () => {
  const f = await stopped(); f.setKeys([{id: '201', userId: 'foreign', status: 'inactive', groupId: '101', name: 'synthetic', prefix: '[redacted]'}]);
  await expect(f.source.stopDrain(f.rid, financeReviewDigest(f.row))).rejects.toThrow('REFUND_INVENTORY_OWNER_OR_DUPLICATE');
  f.setKeys([{id: '201', userId: '12', status: 'inactive', groupId: '101', name: 'synthetic', prefix: '[redacted]'}]);
  await expect(f.source.stopDrain(f.rid, financeReviewDigest(f.row))).rejects.toThrow('REFUND_NATIVE_ENTRYPOINT_NOT_STOPPED');
 });
 it('original executor captures exact response once and source binds identity amount contract, not delta', async () => {
  const f = await stopped(), p = f.stopProof(), opid = f.approve(p.stopId); f.claim();
  expect(await f.executor.execute(opid, 'send_once')).toBe('captured'); expect(await f.executor.execute(opid, 'send_once')).toBe('captured');
  const candidate = await f.source.originalSubtract(opid);
  expect(candidate.input.payload).toMatchObject({operation_id: opid, native_amount: '2', proof_scope: 'original_operation', response_balance: '8', response_role: 'user', response_native_user_id: '12'});
  expect(f.writes.filter(w => w.kind === 'subtract')).toHaveLength(1);
  const saved = f.captures.get(opid)!; saved.plan.native_amount = '3';
  await expect(f.source.originalSubtract(opid)).rejects.toThrow('REFUND_ORIGINAL_SUBTRACT_CAPTURE_REQUIRED');
 });
 it('lost ACK has no original capture; unknown only queries a verified original endpoint and never resubtracts', async () => {
  const f = refundRuntimeFixture({lostAck: true}), p = f.stopProof(); f.setStopped(); const opid = f.approve(p.stopId); f.claim();
  expect(await f.executor.execute(opid, 'send_once')).toBe('unknown'); expect(await f.executor.execute(opid, 'send_once')).toBe('unknown'); expect(await f.executor.execute(opid, 'query_original')).toBe('unknown');
  await expect(f.source.originalSubtract(opid)).rejects.toThrow('REFUND_ORIGINAL_SUBTRACT_CAPTURE_REQUIRED');
  expect((await f.client.getConsumer('12')).data?.balance).toBe('8'); expect(f.writes.filter(w => w.kind === 'subtract')).toHaveLength(1);
 });
});
