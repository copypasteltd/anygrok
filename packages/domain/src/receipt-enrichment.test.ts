import { describe, expect, it } from 'vitest';
import { buildRevenue, recordDebitReceipt } from './revenue.js';
import { accountBalance, assertLedgerInvariant } from './journal.js';
import { digest, object, str, strings } from './utils.js';
import type { DomainRecord } from './types.js';
import { receiptEnrichmentFixture } from './fixtures/receipt-enrichment.js';

function setup(){const f=receiptEnrichmentFixture(),payment=f.fund(),debit=f.debit();return{...f,payment,debit};}
function preserved(f:ReturnType<typeof setup>){return digest({journals:f.state.journals,allocations:f.state.allocations,lots:f.state.fundingLots,ledger:f.state.ledgerAccounts});}
function counted(f:ReturnType<typeof setup>,kind:string){return Object.values(f.state.journals).filter(j=>j.kind===kind);}
function pendingBalance(f:ReturnType<typeof setup>){return accountBalance(f.state,f.supplier.supplierId!,'payable_pending',f.policy.currency);}
function snapshotCore(row:DomainRecord){const clone={...row};delete clone.evidence_ids;return clone;}

describe('batch02 original receipt enrichment without repeated economic effects',()=>{
 it('appends a new valid original debit receipt to request, posted mirror and billing item without changing historical economics',()=>{
  const f=setup(),mid=str(f.debit.mirror,'mirror_id'),mirror=structuredClone(f.state.billingMirrors[mid]!),item=structuredClone(f.state.billingItems[mid]!),before=preserved(f),identity=f.state.logicalRequests[f.debit.rid]!.identity_digest;
  const enriched=f.enriched(f.debit,{metering_status:'complete',attempt_coverage:'complete'});
  for(const row of [f.state.logicalRequests[f.debit.rid]!,f.state.billingMirrors[mid]!,f.state.billingItems[mid]!])expect(row.evidence_ids).toEqual([f.debit.eid,enriched.eid]);
  expect(f.state.logicalRequests[f.debit.rid]).toMatchObject({metering_status:'complete',attempt_coverage:'complete',identity_digest:identity});
  expect(snapshotCore(f.state.billingMirrors[mid]!)).toEqual(snapshotCore(mirror));expect(snapshotCore(f.state.billingItems[mid]!)).toEqual(snapshotCore(item));expect(preserved(f)).toBe(before);expect(counted(f,'consumption_mirror')).toHaveLength(1);
  expect(f.original(f.debit.eid).payload).toEqual(f.debit.fact);expect(f.original(enriched.eid).payload).toEqual(enriched.fact);assertLedgerInvariant(f.state);
 });
 it('same enrichment proof replay is idempotent and never moves the first original evidence reference',()=>{
  const f=setup(),e=f.enriched(f.debit,{metering_status:'complete',attempt_coverage:'complete'}),before=digest(f.state);recordDebitReceipt(f.state,f.deps,e.rid,e.eid);expect(digest(f.state)).toBe(before);recordDebitReceipt(f.state,f.deps,f.debit.rid,f.debit.eid);expect(digest(f.state)).toBe(before);expect(strings(f.state.billingMirrors[str(e.mirror,'mirror_id')]!.evidence_ids)[0]).toBe(f.debit.eid);expect(counted(f,'consumption_mirror')).toHaveLength(1);
 });
 it('missing supplemental coverage fields preserve unknown while even explicit per-request complete does not fabricate window coverage',()=>{
  const f=setup();f.enriched(f.debit,{attempt_ids:['not-a-coverage-proof'],complete_for_declared_window:true},['metering_status','attempt_coverage']);
  expect(f.state.logicalRequests[f.debit.rid]).toMatchObject({metering_status:'unknown',attempt_coverage:'unknown'});
  f.enriched(f.debit,{metering_status:'complete',attempt_coverage:'complete'});expect(f.state.logicalRequests[f.debit.rid]!.complete_for_declared_window).toBeUndefined();expect(Object.values(f.state.evidenceRecords).filter(e=>e.kind==='usage_window_coverage')).toHaveLength(0);
 });
 it.each(['expired','revoked'])('rejects an %s supplemental original proof without appending references',status=>{
  const f=setup(),fact={...f.debit.fact,metering_status:'complete'},eid=f.evidence('native_debit_receipt',f.debit.rid,fact);if(status==='expired')f.state.evidenceRecords[eid]!.expires_at=f.deps.now();else f.state.evidenceRecords[eid]!.revoked_at=f.deps.now();const before=digest(f.state);
  expect(()=>recordDebitReceipt(f.state,f.deps,f.debit.rid,eid)).toThrow('EVIDENCE_EXPIRED_OR_REVOKED');expect(digest(f.state)).toBe(before);
 });
 it('changed economic amount or logical identity is an atomic conflict, not a second consumption',()=>{
  const f=setup();for(const patch of [{native_amount:'7',billing_items:[{item_ref:'service',native_amount:'7'}]},{request_ref:'another_request'}]){const fact={...f.debit.fact,...patch},eid=f.evidence('native_debit_receipt',f.debit.rid,fact),before=digest(f.state);expect(()=>recordDebitReceipt(f.state,f.deps,f.debit.rid,eid)).toThrow(patch.request_ref?'LOGICAL_REQUEST_CONFLICT':'ECONOMIC_DEBIT_CONFLICT');expect(digest(f.state)).toBe(before);}expect(counted(f,'consumption_mirror')).toHaveLength(1);
 });
 it('a later conflicting item rolls back proof append for the earlier matching item and the request',()=>{
  const f=receiptEnrichmentFixture();f.fund();const d=f.debit({billing_items:[{item_ref:'first',native_amount:'2'},{item_ref:'second',native_amount:'4'}]}),fact={...d.fact,native_amount:'7',billing_items:[{item_ref:'first',native_amount:'2'},{item_ref:'second',native_amount:'5'}]},eid=f.evidence('native_debit_receipt',d.rid,fact),before=digest(f.state);
  expect(()=>recordDebitReceipt(f.state,f.deps,d.rid,eid)).toThrow('ECONOMIC_DEBIT_CONFLICT');expect(digest(f.state)).toBe(before);
 });
 it('renamed billing item is rejected instead of evading proof-only economic identity matching',()=>{
  const f=setup(),fact={...f.debit.fact,billing_items:[{item_ref:'renamed',native_amount:'6'}]},eid=f.evidence('native_debit_receipt',f.debit.rid,fact),before=digest(f.state);expect(()=>recordDebitReceipt(f.state,f.deps,f.debit.rid,eid)).toThrow('ECONOMIC_DEBIT_CONFLICT');expect(digest(f.state)).toBe(before);
 });
 it('pending earning resolves to the same ID and next revision with all old plus new exact proof refs, one consumption and one earning journal',()=>{
  const f=setup(),a=f.attempt(f.debit.rid),first=f.basis(f.debit.rid,[a],{attempt_coverage:'unknown'}),held=buildRevenue(f.state,f.deps,f.debit.rid,first)[0]!,oldRefs=strings(held.evidence_ids),history=structuredClone(f.state.journals),enriched=f.enriched(f.debit,{metering_status:'complete',attempt_coverage:'complete'}),second=f.basis(f.debit.rid,[a]);
  const done=buildRevenue(f.state,f.deps,f.debit.rid,second)[0]!;expect(held.revenue_basis_evidence_id).toBe(first);expect(done.revenue_basis_evidence_id).toBe(second);expect(done.earning_id).toBe(held.earning_id);expect(done.revision).toBe('2');expect(object(done.amount).amount).toBe('3');expect(strings(done.evidence_ids).slice(0,oldRefs.length)).toEqual(oldRefs);
  for(const eid of [first,second,f.debit.eid,enriched.eid,str(a,'evidence_id'),str(a,'metering_evidence_id')])expect(done.evidence_ids).toContain(eid);
  for(const [id,journal]of Object.entries(history))expect(f.state.journals[id]).toEqual(journal);expect(Object.values(f.state.earnings)).toHaveLength(1);expect(counted(f,'consumption_mirror')).toHaveLength(1);expect(counted(f,'supply_earning')).toHaveLength(1);expect(pendingBalance(f)).toBe('3');assertLedgerInvariant(f.state);
 });
 it('pending replay with the same basis and no new facts leaves revision and proof order unchanged',()=>{
  const f=setup(),a=f.attempt(f.debit.rid),eid=f.basis(f.debit.rid,[a],{attempt_coverage:'unknown'}),one=buildRevenue(f.state,f.deps,f.debit.rid,eid)[0]!,before=digest(f.state),two=buildRevenue(f.state,f.deps,f.debit.rid,eid)[0]!;expect(two).toEqual(one);expect(digest(f.state)).toBe(before);expect(one.revision).toBe('1');
 });
 it('new pending proof appends to the same row and revision without prematurely paying; later complete basis alone resolves it',()=>{
  const f=setup(),a=f.attempt(f.debit.rid),first=f.basis(f.debit.rid,[a],{attempt_coverage:'unknown'}),one=buildRevenue(f.state,f.deps,f.debit.rid,first)[0]!,second=f.basis(f.debit.rid,[a],{attempt_coverage:'unknown'}),two=buildRevenue(f.state,f.deps,f.debit.rid,second)[0]!;
  expect(two.earning_id).toBe(one.earning_id);expect(two.revision).toBe('2');expect(two.amount).toBeNull();expect(two.evidence_ids).toContain(first);expect(two.evidence_ids).toContain(second);expect(counted(f,'supply_earning')).toHaveLength(0);
  const done=f.revenue(f.debit.rid,[a])[0]!;expect(done.revision).toBe('3');expect(object(done.amount).amount).toBe('3');expect(counted(f,'supply_earning')).toHaveLength(1);
 });
 it('posted eligible and excluded zero rows are immutable during later debit proof enrichment and valid basis replay',()=>{
  for(const outcome of ['succeeded','failed']){const f=setup(),a=f.attempt(f.debit.rid,{extra:{outcome}}),row=f.revenue(f.debit.rid,[a])[0]!,original=structuredClone(row),history=preserved(f);f.enriched(f.debit,{metering_status:'complete'});expect(f.revenue(f.debit.rid,[a])[0]).toEqual(original);expect(preserved(f)).toBe(history);expect(row.status).toBe(outcome==='succeeded'?'eligible':'excluded');}
 });
 it('pending immutable identity conflicts roll back the attempted completion instead of losing old proof refs',()=>{
  const f=setup(),a=f.attempt(f.debit.rid),held=f.revenue(f.debit.rid,[a],{attempt_coverage:'unknown'})[0]!;held.weight='0.5';const eid=f.basis(f.debit.rid,[a]),before=digest(f.state);expect(()=>buildRevenue(f.state,f.deps,f.debit.rid,eid)).toThrow('EARNING_CORRECTION_REQUIRES_ADJUSTMENT');expect(digest(f.state)).toBe(before);expect(pendingBalance(f)).toBe('0');
 });
 it('missing-deduction legacy pending basis can complete only before any computed earning while preserving old basis evidence',()=>{
  const f=setup(),a=f.attempt(f.debit.rid),first=f.basis(f.debit.rid,[a],{deductions:{}}),held=buildRevenue(f.state,f.deps,f.debit.rid,first)[0]!;
  expect(held.amount).toBeNull();expect(held.revenue_basis_evidence_id).toBe(first);
  // Exact persisted legacy freeze from the independently signed original basis, not a new native fact.
  const original=object(f.original(first).payload),mirror=f.state.billingMirrors[str(f.debit.mirror,'mirror_id')]!;
  f.state.logicalRequests[f.debit.rid]!.revenue_basis_digest=digest({attempt_ids:[str(a,'attempt_id')],deductions:original.deductions!,pricing_version_id:original.pricing_version_id!,policy_digest:original.policy_digest!,items:[mirror.economic_key!]});
  const second=f.basis(f.debit.rid,[a]),done=buildRevenue(f.state,f.deps,f.debit.rid,second)[0]!;
  expect(done.earning_id).toBe(held.earning_id);expect(done.revision).toBe('2');expect(done.revenue_basis_evidence_id).toBe(second);expect(done.evidence_ids).toContain(first);expect(object(done.amount).amount).toBe('3');
  const changed=f.basis(f.debit.rid,[a],{deductions:{service:'1'}}),before=digest(f.state);expect(()=>buildRevenue(f.state,f.deps,f.debit.rid,changed)).toThrow('REVENUE_CORRECTION_REQUIRES_ADJUSTMENT');expect(digest(f.state)).toBe(before);expect(counted(f,'supply_earning')).toHaveLength(1);
 });
 it('consumed refund preserves original 3 plus negative 1, late pending completion 2 and excluded zero semantics',()=>{
  for(const phase of ['posted','pending','excluded']){const f=setup(),a=f.attempt(f.debit.rid,{extra:{outcome:phase==='excluded'?'failed':'succeeded'}}),row=f.revenue(f.debit.rid,[a],phase==='pending'?{attempt_coverage:'unknown'}:{})[0]!,original=structuredClone(row);f.refund(f.payment);f.enriched(f.debit,{metering_status:'complete'});const after=f.revenue(f.debit.rid,[a])[0]!;
   if(phase==='pending'){expect(after.earning_id).toBe(row.earning_id);expect(after.revision).toBe('2');expect(object(after.amount).amount).toBe('2');expect(after.net_paid_basis).toBe('4');}
   else{expect(after).toEqual(original);const deltas=Object.values(f.state.adjustments).filter(x=>x.original_earning_id===row.earning_id);expect(deltas[0]!.signed_delta).toBe(phase==='posted'?'-1':'0');expect(object(after.amount).amount).toBe(phase==='posted'?'3':'0');}
   expect(pendingBalance(f)).toBe(phase==='excluded'?'0':'2');expect(counted(f,'consumption_mirror')).toHaveLength(1);assertLedgerInvariant(f.state);
  }
 });
});
