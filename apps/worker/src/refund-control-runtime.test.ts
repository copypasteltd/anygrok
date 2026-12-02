import {describe, expect, it} from 'vitest';
import {refundRuntimeFixture} from './fixtures/refund-control.js';
import {RefundControlRuntime} from './refund-control-runtime.js';
import {str} from '@anygrok/domain';
function runtime(f: ReturnType<typeof refundRuntimeFixture>) {return new RefundControlRuntime({...f, deps: f.deps, evidenceProfile: 'credit'});}
describe('refund worker actual control and subtract mechanics', () => {
 it('actual user and every key are disabled once, then waits cache without inventing drain', async () => {
  const f = refundRuntimeFixture(), r = runtime(f);
  expect(await r.runOnce()).toMatchObject({status: 'waiting_cache'}); expect(f.writes.map(w => w.kind)).toEqual(['stop', 'key', 'key']);
  expect(await r.runOnce()).toMatchObject({status: 'waiting_cache'}); expect(f.writes).toHaveLength(3); expect(f.counts().attestCalls).toBe(0);
  expect(f.getControl()?.controlsCompletedAt).not.toBeNull(); expect(f.getControl()?.cacheDeadlineAt).toBe('2026-12-02T08:00:00.100Z');
 });
 it('after cache, independent source signature and registry produce stop proof without creating a subtract', async () => {
  const f = refundRuntimeFixture(), r = runtime(f); await r.runOnce(); f.clock('2026-12-02T08:00:00.100Z');
  expect(await r.runOnce()).toMatchObject({status: 'stop_drain_proven', refundId: f.rid});
  expect(f.counts()).toEqual({attestCalls: 1, persistenceCalls: 1}); expect(Object.values(f.s.operations).filter(o => o.kind === 'native_subtract')).toHaveLength(0);
  expect(f.s.refunds[f.rid]!.stop_drain_evidence_id).toBeTruthy();
 });
 it('actual decideRefund -> original executor -> signed source -> exact reservation/control journal chain', async () => {
  const f = refundRuntimeFixture(), r = runtime(f); await r.runOnce(); f.clock('2026-12-02T08:00:00.100Z'); await r.runOnce();
  const opid = f.approve(str(f.s.refunds[f.rid]!, 'stop_drain_evidence_id'));
  expect(await r.runOnce()).toMatchObject({status: 'reclaim_applied', operationId: opid});
  expect(f.writes.filter(w => w.kind === 'subtract')).toHaveLength(1); expect(Object.values(f.s.journals).filter(j => j.kind === 'refund_control')).toHaveLength(1);
  expect(f.s.refunds[f.rid]!.stage).toBe('cash_refund_queued'); expect(f.s.operations[opid]!.status).toBe('succeeded');
  expect(await r.runOnce()).toEqual({status: 'idle'}); expect(f.writes.filter(w => w.kind === 'subtract')).toHaveLength(1);
 });
 it('lost ACK keeps native reclaim unknown and no cash stage or second subtract on restart', async () => {
  const f = refundRuntimeFixture({lostAck: true}), r = runtime(f); await r.runOnce(); f.clock('2026-12-02T08:00:00.100Z'); await r.runOnce();
  const opid = f.approve(str(f.s.refunds[f.rid]!, 'stop_drain_evidence_id'));
  expect(await r.runOnce()).toMatchObject({status: 'result_unknown'}); const restart = runtime(f); expect(await restart.runOnce()).toMatchObject({status: 'result_unknown'});
  expect(f.writes.filter(w => w.kind === 'subtract')).toHaveLength(1); expect(f.s.operations[opid]!.send_fence).toBe('1'); expect(f.s.refunds[f.rid]!.manual_hold).toBe(true);
  expect(Object.values(f.s.operations).filter(o => o.kind === 'refund')).toHaveLength(0);
 });
 it('missing drain provider blocks before even stop writes and preflight never advertises ready', async () => {
  const f = refundRuntimeFixture({missingDrain: true}), r = runtime(f); await expect(r.assertReady()).rejects.toThrow('REFUND_INFLIGHT_PROVIDER_NOT_READY');
  expect(await r.runOnce()).toMatchObject({status: 'NOT_READY', reason: 'REFUND_INFLIGHT_PROVIDER_NOT_READY'}); expect(f.writes).toHaveLength(0);
 });
});
