import { describe, expect, it } from 'vitest';
import { accountBalance, assertLedgerInvariant } from './journal.js';
import { policyMoney } from './financial-policy.js';
import { buildRevenue } from './revenue.js';
import { digest, object, str } from './utils.js';
import type { DomainRecord } from './types.js';
import { revenueOutcomeFixture, REVENUE_START } from './fixtures/revenue-outcome.js';

function paidFixture(){const f=revenueOutcomeFixture();f.fund();return{...f,requestId:f.debit()};}
function pending(f:ReturnType<typeof paidFixture>,owner=f.supplier){return accountBalance(f.state,owner.supplierId!,'payable_pending',f.policy.currency);}
function earningJournals(f:ReturnType<typeof paidFixture>){return Object.values(f.state.journals).filter(j=>j.kind==='supply_earning');}
function expectHeld(row:DomainRecord){expect(row.status).toBe('evidence_pending');expect(row.amount).toBeNull();expect(row.raw_calculation).toBeNull();expect(row.journal_id).toBeNull();}

describe('actual successful service gate for normal revenue',()=>{
 it('posts one successful eligible attempt against actual paid allocation and retains original signed proofs',()=>{
  const f=paidFixture(),a=f.attempt(f.requestId),meterId=str(a,'metering_evidence_id'),row=f.revenue(f.requestId,[a])[0]!;
  expect(row.status).toBe('eligible');expect(row.paid_base).toBe('6');expect(row.net_paid_basis).toBe('6');expect(row.amount).toEqual(policyMoney(f.policy,'3'));
  expect(pending(f)).toBe('3');expect(row.evidence_ids).toContain(a.evidence_id);expect(row.evidence_ids).toContain(meterId);
  expect(f.state.evidenceRecords[meterId]!.source_raw_digest).toMatch(/^sha256:[a-f0-9]{64}$/);
  expect(f.revenue(f.requestId,[a])[0]!.earning_id).toBe(row.earning_id);expect(earningJournals(f)).toHaveLength(1);assertLedgerInvariant(f.state);
 });
 it('keeps failed A and successful B account, subject, metering and weights distinct without paying A or reallocating its weight',()=>{
  const f=paidFixture();f.binding(f.supplierB,'outcome_resource_B','202',digest('outcome_subject_B'));
  const a=f.attempt(f.requestId,{weight:'0.25',extra:{outcome:'failed'}}),b=f.attempt(f.requestId,{owner:f.supplierB,resourceId:'outcome_resource_B',weight:'0.75'});
  const rows=f.revenue(f.requestId,[a,b]),failed=rows.find(r=>r.attempt_id===a.attempt_id)!,success=rows.find(r=>r.attempt_id===b.attempt_id)!;
  expect(failed.status).toBe('excluded');expect(failed.amount).toEqual(policyMoney(f.policy,'0'));expect(failed.reason_codes).toContain('ATTEMPT_NOT_SUCCESSFUL');
  expect(success.amount).toEqual(policyMoney(f.policy,'2.25'));expect(success.weight).toBe('0.75');expect(pending(f)).toBe('0');expect(pending(f,f.supplierB)).toBe('2.25');
  expect(a.native_account_id).toBe('101');expect(b.native_account_id).toBe('202');expect(a.economic_subject_key).not.toBe(b.economic_subject_key);
  const ma=object(f.state.evidenceRecords[str(a,'metering_evidence_id')]!.payload),mb=object(f.state.evidenceRecords[str(b,'metering_evidence_id')]!.payload);
  expect(ma.attempt_id).toBe(a.attempt_id);expect(mb.attempt_id).toBe(b.attempt_id);expect(object(ma.measurements).output_tokens).toBe('0');expect(object(mb.measurements).output_tokens).toBe('2');
  expect(Object.values(f.state.billingMirrors)).toHaveLength(1);expect(earningJournals(f)).toHaveLength(1);assertLedgerInvariant(f.state);
 });
 it.each(['failed','cancelled','timed_out','partial'])('retains known %s attempt costs but excludes normal earnings despite complete coverage and full weight',outcome=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{extra:{outcome}}),row=f.revenue(f.requestId,[a])[0]!;
  expect(row.status).toBe('excluded');expect(row.amount).toEqual(policyMoney(f.policy,'0'));expect(pending(f)).toBe('0');expect(earningJournals(f)).toHaveLength(0);
  expect(f.state.attempts[str(a,'attempt_id')]!.outcome).toBe(outcome);expect(f.state.evidenceRecords[str(a,'metering_evidence_id')]).toBeDefined();assertLedgerInvariant(f.state);
 });
 it('keeps all unknown outcomes held with null amounts even when billing/attempt coverage and total weights are complete',()=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{weight:'0.5',extra:{outcome:'unknown'}}),b=f.attempt(f.requestId,{weight:'0.5',omitFields:['outcome']});
  const rows=f.revenue(f.requestId,[a,b]);expect(rows).toHaveLength(2);for(const row of rows){expectHeld(row);expect(row.reason_codes).toContain('ATTEMPT_OUTCOME_UNKNOWN');}
  expect(pending(f)).toBe('0');expect(earningJournals(f)).toHaveLength(0);expect(object(f.state.evidenceRecords[str(b,'evidence_id')]!.payload).outcome).toBeUndefined();
 });
 it.each(['probe','platform_response_cache','official_paid','self'])('never pays the excluded %s service even with successful outcome and full weight',service_kind=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{extra:{service_kind}}),row=f.revenue(f.requestId,[a])[0]!;
  expect(row.status).toBe('excluded');expect(row.amount).toEqual(policyMoney(f.policy,'0'));expect(row.reason_codes).toContain('EXCLUDED_NON_NORMAL_SUPPLY');expect(pending(f)).toBe('0');expect(earningJournals(f)).toHaveLength(0);
 });
 it.each(['probe','platform_response_cache'])('keeps an unknown outcome held even for excluded %s service',service_kind=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{extra:{service_kind,outcome:'unknown'}});expectHeld(f.revenue(f.requestId,[a])[0]!);expect(pending(f)).toBe('0');
 });
 it.each(['related','self'])('excludes the independent %s beneficiary reason without letting succeeded bypass eligibility',reason=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{extra:reason==='related'?{related_party:'related'}:{}});
  if(reason==='self')f.state.suppliers[f.supplier.supplierId!]!.user_id=f.consumer.id;
  const row=f.revenue(f.requestId,[a])[0]!;expect(row.status).toBe('excluded');expect(row.amount).toEqual(policyMoney(f.policy,'0'));expect(pending(f)).toBe('0');
 });
 it.each(['eligibility_evidence_id','related_party_evidence_id'])('keeps a successful attempt held when its independent %s proof is missing',key=>{
  const f=paidFixture(),fact=f.makeAttempt(f.requestId);delete fact[key];const a=f.recordAttempt(fact);expectHeld(f.revenue(f.requestId,[a])[0]!);expect(pending(f)).toBe('0');
 });
 it.each([{source_kind:'paid'},{source_kind:'unknown'},{commercial_permission:'unknown'},{related_party:'unknown'},{service_kind:'unknown'},{sharing_policy_digest:digest('other_policy')},{pricing_version_id:'other_price'}])('keeps nonqualifying per-attempt evidence held: %j',extra=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{extra}),row=f.revenue(f.requestId,[a])[0]!;expectHeld(row);expect(pending(f)).toBe('0');
 });
 it('checks every weight including failed attempts and rejects totals above one atomically',()=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{weight:'1',extra:{outcome:'failed'}}),b=f.attempt(f.requestId,{weight:'1'});
  expect(()=>f.revenue(f.requestId,[a,b])).toThrow('ATTRIBUTION_WEIGHT_EXCEEDED');expect(Object.values(f.state.earnings)).toHaveLength(0);expect(pending(f)).toBe('0');
 });
 it('pays B only its explicit full weight when A has zero weight rather than inferring a replacement attribution',()=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{weight:'0',extra:{outcome:'failed'}}),b=f.attempt(f.requestId,{weight:'1'}),rows=f.revenue(f.requestId,[a,b]);
  expect(rows.find(r=>r.attempt_id===a.attempt_id)!.amount).toEqual(policyMoney(f.policy,'0'));expect(rows.find(r=>r.attempt_id===b.attempt_id)!.amount).toEqual(policyMoney(f.policy,'3'));expect(pending(f)).toBe('3');assertLedgerInvariant(f.state);
 });
});

describe('attempt native, completion and independent metering fact scope',()=>{
 it.each(['native_account_id','economic_subject_key','completed_at','metering_evidence_id'])('holds missing legacy %s as null without borrowing final account or coverage',field=>{
  const f=paidFixture();Object.assign(f.state.logicalRequests[f.requestId]!,{native_account_id:'101',economic_subject_key:digest('outcome_subject_A'),outcome:'succeeded',execution_status:'succeeded'});
  const a=f.attempt(f.requestId,{omitFields:[field]}),row=f.revenue(f.requestId,[a])[0]!;
  expectHeld(row);expect(row.reason_codes).toContain('ATTEMPT_FACTS_INCOMPLETE');expect(pending(f)).toBe('0');
  if(field!=='metering_evidence_id')expect(a[field]).toBeNull();
 });
 it('keeps a persisted legacy row without native, completion or outcome fields held against its unchanged original receipt',()=>{
  const f=paidFixture(),missing=['native_account_id','economic_subject_key','completed_at','metering_evidence_id','outcome'],a=f.attempt(f.requestId,{omitMetering:true,omitFields:missing});
  for(const key of missing)delete a[key];
  const row=f.revenue(f.requestId,[a])[0]!;expectHeld(row);expect(row.reason_codes).toContain('ATTEMPT_OUTCOME_UNKNOWN');expect(pending(f)).toBe('0');
 });
 it('holds absent start/end and all native facts explicitly unknown instead of inventing a completed attempt',()=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{omitMetering:true,extra:{native_account_id:null,economic_subject_key:null,started_at:null,completed_at:null,outcome:'unknown'}});
  expectHeld(f.revenue(f.requestId,[a])[0]!);expect(pending(f)).toBe('0');
 });
 it.each(['native_account_id','economic_subject_key','native_namespace'])('cannot repair a missing historical %s from a current or final mapping',field=>{
  const f=paidFixture(),fact=f.makeAttempt(f.requestId),epoch=f.binding();delete epoch[field];
  const a=f.recordAttempt(fact);expectHeld(f.revenue(f.requestId,[a])[0]!);expect(pending(f)).toBe('0');
 });
 it.each([{source:'estimated'},{source:'unknown',measurements:null},{source:'upstream_reported',measurements:null}])('holds unverified or absent quantities: %j',metering=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{metering});expectHeld(f.revenue(f.requestId,[a])[0]!);expect(pending(f)).toBe('0');
 });
 it('holds an explicit unknown metering quantity instead of replacing it with zero',()=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{metering:{measurements:{input_tokens:'4',output_tokens:null}}});expectHeld(f.revenue(f.requestId,[a])[0]!);expect(pending(f)).toBe('0');
 });
 it.each([{input_tokens:'-1'},{input_tokens:'NaN'},{input_tokens:4}])('rejects malformed signed metering quantities: %j',measurements=>{
  const f=paidFixture(),fact=f.makeAttempt(f.requestId,{metering:{measurements}});expect(()=>f.recordAttempt(fact)).toThrow();expect(Object.values(f.state.attempts)).toHaveLength(0);
 });
 it('accepts independently verified platform measurements without promoting an estimate',()=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{metering:{source:'platform_measured'}});expect(f.revenue(f.requestId,[a])[0]!.amount).toEqual(policyMoney(f.policy,'3'));expect(pending(f)).toBe('3');
 });
 it('keeps successful response without complete coverage held and completes the same earning once after coverage is supplied',()=>{
  const f=paidFixture(),a=f.attempt(f.requestId),held=f.revenue(f.requestId,[a],{attempt_coverage:'unknown'})[0]!;expectHeld(held);
  const done=f.revenue(f.requestId,[a])[0]!;expect(done.earning_id).toBe(held.earning_id);expect(done.amount).toEqual(policyMoney(f.policy,'3'));expect(earningJournals(f)).toHaveLength(1);
 });
 it.each([['native_account_id','202','ATTEMPT_NATIVE_ACCOUNT_MISMATCH'],['economic_subject_key',digest('wrong_subject'),'ATTEMPT_UPSTREAM_SUBJECT_MISMATCH'],['native_instance','other_instance','ATTEMPT_REQUEST_MISMATCH'],['native_epoch','2','ATTEMPT_REQUEST_MISMATCH'],['outcome','success','ATTEMPT_OUTCOME_INVALID'],['completed_at','2026-12-02T07:59:59.000Z','ATTEMPT_TIME_INVALID']])('rejects conflicting actual receipt %s', (field,value,code)=>{
  const f=paidFixture(),fact=f.makeAttempt(f.requestId,{extra:{[field!]:value!}});
  expect(()=>f.recordAttempt(fact)).toThrow(code!);expect(Object.values(f.state.attempts)).toHaveLength(0);expect(pending(f)).toBe('0');
 });
 it.each(['logical_request_id','attempt_id','native_instance','native_epoch','native_account_id','economic_subject_key','started_at','completed_at'])('requires metering evidence to match the original attempt %s',field=>{
  const f=paidFixture(),fact=f.makeAttempt(f.requestId,{metering:{[field]:'mismatched-'+field}});
  expect(()=>f.recordAttempt(fact)).toThrow('ATTEMPT_METERING_SCOPE_MISMATCH');expect(Object.values(f.state.attempts)).toHaveLength(0);
 });
 it.each(['evidence_id','metering_evidence_id'])('rejects an original %s receipt whose envelope namespace differs from the real native attempt',key=>{
  const f=paidFixture(),a=f.attempt(f.requestId);f.state.evidenceRecords[str(a,key)]!.instance='other_instance';
  expect(()=>f.revenue(f.requestId,[a])).toThrow('EVIDENCE_NAMESPACE_MISMATCH');expect(pending(f)).toBe('0');
 });
 it('does not accept a usage observation or arbitrary evidence kind as original attempt metering',()=>{
  const f=paidFixture(),fact=f.makeAttempt(f.requestId),metering=object(f.state.evidenceRecords[str(fact,'metering_evidence_id')]!.payload);
  fact.metering_evidence_id=f.evidence('usage_observation',f.requestId,metering);
  expect(()=>f.recordAttempt(fact)).toThrow('EVIDENCE_SCOPE_MISMATCH');expect(pending(f)).toBe('0');
 });
 it('historical binding remains authoritative after current account ownership changes',()=>{
  const f=paidFixture(),a=f.attempt(f.requestId);f.state.bindingEpochs['outcome_resource_A/2']={...f.binding(),binding_epoch:'2',supplier_id:f.supplierB.supplierId!,user_id:f.supplierB.id,ownership_version_id:'new_owner',native_account_id:'909',economic_subject_key:digest('new_subject'),started_at:'2026-12-03T00:00:00.000Z'};
  f.state.supplies.outcome_resource_A={resource_id:'outcome_resource_A',binding_epoch:'2',supplier_id:f.supplierB.supplierId!,native_account_id:'909'};
  const row=f.revenue(f.requestId,[a])[0]!;expect(row.supplier_id).toBe(f.supplier.supplierId);expect(row.amount).toEqual(policyMoney(f.policy,'3'));expect(pending(f,f.supplierB)).toBe('0');
 });
});

describe('direct receipt lookup at normal revenue calculation',()=>{
 it.each(['attempt_receipt','attempt_metering','supply_eligibility','related_party_clearance'])('rejects expired %s proof after the attempt was recorded',kind=>{
  const f=paidFixture(),a=f.attempt(f.requestId),basis=f.basis(f.requestId,[a]);
  const key=kind==='attempt_receipt'?'evidence_id':kind==='attempt_metering'?'metering_evidence_id':kind==='supply_eligibility'?'eligibility_evidence_id':'related_party_evidence_id';
  f.state.evidenceRecords[str(a,key)]!.expires_at=REVENUE_START;
  expect(()=>buildRevenue(f.state,f.deps,f.requestId,basis)).toThrow('EVIDENCE_EXPIRED_OR_REVOKED');expect(earningJournals(f)).toHaveLength(0);
 });
 it.each(['evidence_id','metering_evidence_id','eligibility_evidence_id','related_party_evidence_id'])('rejects revoked %s proof rather than trusting cached verified flags',key=>{
  const f=paidFixture(),a=f.attempt(f.requestId),basis=f.basis(f.requestId,[a]);f.state.evidenceRecords[str(a,key)]!.revoked_at=REVENUE_START;
  expect(()=>buildRevenue(f.state,f.deps,f.requestId,basis)).toThrow('EVIDENCE_EXPIRED_OR_REVOKED');expect(pending(f)).toBe('0');
 });
 it('fails direct lookup when the original attempt receipt is absent even with a copied verified row',()=>{
  const f=paidFixture(),a=f.attempt(f.requestId);delete f.state.evidenceRecords[str(a,'evidence_id')];Object.assign(a,{verified:true,success:true});
  expect(()=>f.revenue(f.requestId,[a])).toThrow('EVIDENCE_NOT_FOUND');expect(earningJournals(f)).toHaveLength(0);
 });
 it.each([{outcome:'succeeded'},{contribution_weight:'0.1'},{native_account_id:'202'}])('rejects a cached attempt changed independently from its failed original receipt: %j',patch=>{
  const f=paidFixture(),a=f.attempt(f.requestId,{extra:{outcome:'failed'}});Object.assign(a,patch);
  expect(()=>f.revenue(f.requestId,[a])).toThrow('ATTEMPT_RECEIPT_CHANGED');expect(pending(f)).toBe('0');
 });
});
