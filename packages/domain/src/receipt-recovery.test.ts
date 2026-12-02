import {describe,expect,it} from 'vitest';
import {receiptRecoveryFixture} from './fixtures/receipt-recovery.js';
import {applyTrustedReceiptTransition,receiptInboxKey} from './trusted-receipt.js';
import {listHeldReceiptKeys,receiptDependencyDigest,replayHeldReceipt} from './receipt-recovery.js';
import {accountBalance,assertLedgerInvariant} from './journal.js';
import {createInitialState} from './state.js';
import type {EvidenceAuthority,EvidenceInput} from './evidence-registry.js';
import type {DomainRecord} from './types.js';
import {canonical,digest,object,str} from './utils.js';

function payable(f:ReturnType<typeof receiptRecoveryFixture>){return accountBalance(f.state,f.supplier.supplierId!,'payable_pending',f.policy.currency);}
function journals(f:ReturnType<typeof receiptRecoveryFixture>,kind='supply_earning'){return Object.values(f.state.journals).filter(row=>row.kind===kind);}
function scopedDigest(f:ReturnType<typeof receiptRecoveryFixture>,kind='attempt_receipt'){const r=f.proof(kind).evidence;return receiptDependencyDigest(f.state,r,r.evidence_id);}

describe('dependency-aware original receipt recovery',()=>{
 it('holds an actual signed attempt arriving before the debit without inventing a request or successful attempt',()=>{
  const f=receiptRecoveryFixture(),r=f.apply('attempt_receipt');expect(r.status).toBe('held');expect(r.receipt_id).toBe(f.proof('attempt_receipt').evidence.evidence_id);
  expect(f.state.logicalRequests[f.requestId]).toBeUndefined();expect(f.state.attempts[f.attemptId]).toBeUndefined();expect(Object.values(f.state.reconciliationCases)).toHaveLength(1);expect(journals(f)).toHaveLength(0);
 });
 it('never allocates IDs or cases for unchanged dependency, but reauthenticates every delivery',()=>{
  const f=receiptRecoveryFixture(),first=f.apply('attempt_receipt'),snapshot=canonical(f.state),counts=f.counts();
  for(let n=0;n<8;n++)expect(f.replay('attempt_receipt')).toEqual(first);
  expect(canonical(f.state)).toBe(snapshot);expect(f.counts().idCalls).toBe(counts.idCalls);expect(f.counts().verifyCalls).toBe(counts.verifyCalls+8);expect(listHeldReceiptKeys(f.state,f.scope)).toEqual([]);
 });
 it('ignores inbox/cases/audit/self metadata and unrelated logical requests, funds and evidence',()=>{
  const f=receiptRecoveryFixture();f.apply('attempt_receipt');const before=scopedDigest(f);
  f.state.revision='99';f.state.audit.push({event:'irrelevant'});f.state.serviceInbox.unrelated={status:'held',dependency_digest:digest('noise')};
  Object.values(f.state.reconciliationCases)[0]!.revision='100';Object.values(f.state.reconciliationCases)[0]!.status='reviewing';
  f.state.logicalRequests.unrelated={logical_request_id:'unrelated',consumer_id:'other'};f.state.fundingLots.unrelated={consumer_id:'other',remaining:'100'};
  f.state.evidenceRecords.unrelated={subject_id:'other',environment:'synthetic',instance:'elsewhere',epoch:'2',status:'verified'};
  expect(scopedDigest(f)).toBe(before);expect(listHeldReceiptKeys(f.state,f.scope)).toEqual([]);const ids=f.counts().idCalls;f.replay('attempt_receipt');expect(f.counts().idCalls).toBe(ids);
 });
 it('tracks relevant request/mirror/attempt/funds/evidence scopes while excluding their revision and verification timestamps',()=>{
  const f=receiptRecoveryFixture();f.support();f.apply('native_debit_receipt');f.apply('attempt_receipt');
  const base=scopedDigest(f,'revenue_basis'),state=structuredClone(f.state);
  for(const [table,id,field,value]of [['logicalRequests',f.requestId,'billing_status','changed'],['billingMirrors',Object.keys(f.state.billingMirrors)[0]!,'allocation_state','held'],['attempts',f.attemptId,'outcome','unknown'],['fundingLots',Object.keys(f.state.fundingLots)[0]!,'remaining','1'],['evidenceRecords',f.proof('attempt_metering').evidence.evidence_id!,'status','revoked']] as const){
   (f.state[table][id] as DomainRecord)[field]=value;expect(scopedDigest(f,'revenue_basis')).not.toBe(base);Object.assign(f.state,structuredClone(state));
  }
  f.state.logicalRequests[f.requestId]!.revision='1000';f.state.evidenceRecords[f.proof('attempt_metering').evidence.evidence_id!]!.verified_at='2099-01-01T00:00:00.000Z';expect(scopedDigest(f,'revenue_basis')).toBe(base);
 });
 it('replays the identical original held attempt after debit arrival using the original receipt ID',()=>{
  const f=receiptRecoveryFixture();f.support();const first=f.apply('attempt_receipt'),caseId=Object.keys(f.state.reconciliationCases)[0]!;
  f.apply('native_debit_receipt');expect(listHeldReceiptKeys(f.state,{...f.scope,subjectId:f.requestId})).toEqual([f.key('attempt_receipt')]);
  expect(f.replay('attempt_receipt')).toMatchObject({status:'accepted',receipt_id:first.receipt_id});expect(f.state.attempts[f.attemptId]!.evidence_id).toBe(first.receipt_id);expect(f.state.reconciliationCases[caseId]!.status).toBe('resolved');expect(journals(f,'consumption_mirror')).toHaveLength(1);assertLedgerInvariant(f.state);
 });
 it('replays an original attempt only after its referenced independent metering proof arrives',()=>{
  const f=receiptRecoveryFixture();f.apply('native_debit_receipt');expect(f.apply('attempt_receipt').status).toBe('held');expect(listHeldReceiptKeys(f.state,f.scope)).toEqual([]);
  f.apply('attempt_metering');expect(listHeldReceiptKeys(f.state,{...f.scope,kind:'attempt_receipt'})).toEqual([f.key('attempt_receipt')]);expect(f.replay('attempt_receipt').status).toBe('accepted');
 });
 it('recovers basis/attempt/debit/meter reverse order with one original event per transition and no duplicate journals',()=>{
  const f=receiptRecoveryFixture(),basis=f.apply('revenue_basis'),attempt=f.apply('attempt_receipt');expect(basis.status).toBe('held');expect(attempt.status).toBe('held');
  f.apply('native_debit_receipt');expect(f.replay('revenue_basis').status).toBe('held');expect(f.replay('attempt_receipt').status).toBe('held');
  f.support();expect(f.replay('attempt_receipt')).toMatchObject({status:'accepted',receipt_id:attempt.receipt_id});expect(f.replay('revenue_basis')).toMatchObject({status:'accepted',receipt_id:basis.receipt_id});
  const ids=f.counts().idCalls;expect(f.replay('revenue_basis').status).toBe('accepted');expect(f.counts().idCalls).toBe(ids);expect(payable(f)).toBe('3');expect(journals(f)).toHaveLength(1);expect(journals(f,'consumption_mirror')).toHaveLength(1);expect(Object.values(f.state.earnings)).toHaveLength(1);assertLedgerInvariant(f.state);
 });
 it('keeps revenue_basis held when real buildRevenue returns null amounts, without a self-digest retry loop',()=>{
  const f=receiptRecoveryFixture({outcome:'unknown'});expect(f.full().status).toBe('held');const earning=Object.values(f.state.earnings)[0]!;expect(earning.amount).toBeNull();expect(earning.raw_calculation).toBeNull();expect(earning.status).toBe('evidence_pending');
  const ids=f.counts().idCalls,history=canonical(f.state);expect(listHeldReceiptKeys(f.state,f.scope)).toEqual([]);f.replay('revenue_basis');expect(f.counts().idCalls).toBe(ids);expect(canonical(f.state)).toBe(history);expect(payable(f)).toBe('0');expect(journals(f)).toHaveLength(0);
 });
 it('allows later independently authenticated eligibility proof arrival to complete the original basis',()=>{
  const f=receiptRecoveryFixture();f.apply('native_debit_receipt');f.apply('attempt_metering');f.apply('related_party_clearance');f.apply('attempt_receipt');const basis=f.apply('revenue_basis');expect(basis.status).toBe('held');expect(payable(f)).toBe('0');
  f.apply('supply_eligibility');expect(listHeldReceiptKeys(f.state,{...f.scope,kind:'revenue_basis'})).toEqual([f.key('revenue_basis')]);expect(f.replay('revenue_basis')).toMatchObject({receipt_id:basis.receipt_id,status:'accepted'});expect(payable(f)).toBe('3');expect(journals(f)).toHaveLength(1);
 });
 it('rejects current verifier failure even for unchanged held or previously accepted aggregate flags',()=>{
  const f=receiptRecoveryFixture();f.apply('attempt_receipt');const state=canonical(f.state),authority={...f.authority,verify:()=>false};
  expect(()=>replayHeldReceipt(f.state,f.deps,f.key('attempt_receipt'),f.proof('attempt_receipt'),authority)).toThrow('EVIDENCE_VERIFICATION_FAILED');expect(canonical(f.state)).toBe(state);
  f.state.serviceInbox[f.key('attempt_receipt')]!.status='accepted';expect(()=>f.replay('attempt_receipt')).not.toThrow();expect(()=>replayHeldReceipt(f.state,f.deps,f.key('attempt_receipt'),f.proof('attempt_receipt'),authority)).toThrow('EVIDENCE_VERIFICATION_FAILED');
 });
 it.each(['event','raw','target','evidence','payload','source'])('rejects changed original %s with no effects, even with a permissive supplied verifier',field=>{
  const f=receiptRecoveryFixture();f.apply('attempt_receipt');const proof=f.proof('attempt_receipt'),state=canonical(f.state);
  if(field==='event')proof.eventId='different-event';if(field==='raw')proof.rawDigest=digest('different-bytes');if(field==='target')proof.evidence.target_digest=digest('different-target');if(field==='evidence')proof.evidence.evidence_id='different-evidence';if(field==='payload')proof.evidence.payload.outcome='failed';if(field==='source')proof.evidence.source_ref='different-source';
  expect(()=>replayHeldReceipt(f.state,f.deps,f.key('attempt_receipt'),proof,{...f.authority,verify:()=>true})).toThrow();expect(canonical(f.state)).toBe(state);
 });
 it('rejects expired/revoked original receipts instead of taking aggregate verified flags as authority',()=>{
  const f=receiptRecoveryFixture();f.apply('attempt_receipt');const original=f.state.evidenceRecords[f.proof('attempt_receipt').evidence.evidence_id!]!;original.revoked_at=f.deps.now();expect(()=>f.replay('attempt_receipt')).toThrow('EVIDENCE_EXPIRED_OR_REVOKED');
  original.revoked_at=null;f.clock('2028-01-01T00:00:00.000Z');expect(()=>f.replay('attempt_receipt')).toThrow('EVIDENCE_TIME_INVALID');expect(journals(f)).toHaveLength(0);
 });
 it('rejects a changed cached original payload even when its old receipt digest and verifier flags remain',()=>{
  const f=receiptRecoveryFixture();f.apply('attempt_receipt');object(f.state.evidenceRecords[f.proof('attempt_receipt').evidence.evidence_id!]!.payload).outcome='succeeded_forged';expect(()=>f.replay('attempt_receipt')).toThrow('RECEIPT_ORIGINAL_MISMATCH');
 });
 it('keeps accepted receipts deduplicated after relevant dependencies change',()=>{
  const f=receiptRecoveryFixture();expect(f.full().status).toBe('accepted');const ids=f.counts().idCalls,journalIds=Object.keys(f.state.journals);f.state.logicalRequests[f.requestId]!.billing_status='other';
  expect(f.replay('revenue_basis').status).toBe('accepted');expect(Object.keys(f.state.journals)).toEqual(journalIds);expect(f.counts().idCalls).toBe(ids);expect(listHeldReceiptKeys(f.state,f.scope)).toEqual([]);
 });
 it('uses full instance/epoch namespace identity while preserving omitted legacy identity and rejecting half namespaces',()=>{
  const state=createInitialState({demo:false,now:'2026-12-03T00:00:00.000Z'}),deps={demo:false,now:()=>state.createdAt,id:()=>{throw Error('ID not needed');}},originals=new Set<string>();
  const authority:EvidenceAuthority={authorityId:'issuer',environment:'test',allowedKinds:['attempt_metering'],method:'native_http_verifier',verify:r=>originals.has(canonical(r))};
  function input(instance?:string,epoch?:string){const evidence:EvidenceInput={evidence_id:'evidence/'+String(instance)+'/'+String(epoch),kind:'attempt_metering',subject_id:'request',target_digest:digest('target'),payload:{source:'unknown'},environment:'test',...(instance?{instance}:{}),...(epoch?{epoch}:{}),issued_at:state.createdAt,expires_at:'2027-01-01T00:00:00.000Z',source_ref:'same-source',simulation:false};originals.add(canonical({kind:evidence.kind,subject_id:evidence.subject_id,target_digest:evidence.target_digest,payload:evidence.payload,payload_digest:digest(evidence.payload),environment:'test',instance:instance??null,epoch:epoch??null,issued_at:evidence.issued_at,expires_at:evidence.expires_at,source_ref:evidence.source_ref,simulation:false}));return{evidence,eventId:'same-event',rawDigest:digest(evidence),authority};}
  for(const i of [input('A','1'),input('A','2'),input('B','1'),input()])expect(applyTrustedReceiptTransition(state,deps,i).status).toBe('accepted');
  expect(Object.values(state.serviceInbox)).toHaveLength(4);expect(receiptInboxKey('issuer','test','same-event')).toBe(receiptInboxKey('issuer','test','same-event',undefined,undefined));expect(()=>receiptInboxKey('issuer','test','same-event','A')).toThrow('RECEIPT_NAMESPACE_INVALID');
 });
 it('reads legacy inbox keys only against exact original evidence namespace and establishes a no-effect baseline',()=>{
  const f=receiptRecoveryFixture();f.support();const first=f.apply('attempt_receipt'),full=f.key('attempt_receipt'),legacy=receiptInboxKey(f.scope.authorityId,f.scope.environment,f.proof('attempt_receipt').eventId);
  f.state.serviceInbox[legacy]={...f.state.serviceInbox[full]!,inbox_id:legacy};delete f.state.serviceInbox[full];delete f.state.serviceInbox[legacy]!.dependency_digest;
  expect(listHeldReceiptKeys(f.state,f.scope)).toEqual([legacy]);const ids=f.counts().idCalls;expect(replayHeldReceipt(f.state,f.deps,legacy,f.proof('attempt_receipt'),f.authority)).toEqual(first);expect(f.counts().idCalls).toBe(ids);expect(listHeldReceiptKeys(f.state,f.scope)).toEqual([]);
  const wrong=f.proof('attempt_receipt');wrong.evidence.epoch='2';expect(()=>replayHeldReceipt(f.state,f.deps,legacy,wrong,{...f.authority,epoch:'2',verify:()=>true})).toThrow('RECEIPT_NAMESPACE_MISMATCH');
  f.apply('native_debit_receipt');expect(replayHeldReceipt(f.state,f.deps,legacy,f.proof('attempt_receipt'),f.authority).status).toBe('accepted');expect(f.state.serviceInbox[full]).toBeUndefined();
 });
 it('selects a pure bounded deterministic held queue with exact namespace and invalid limits rejected',()=>{
  const f=receiptRecoveryFixture();f.apply('attempt_receipt');f.apply('revenue_basis');f.apply('native_debit_receipt');const before=canonical(f.state),keys=listHeldReceiptKeys(f.state,f.scope);
  expect(keys).toHaveLength(2);expect(keys).toEqual([...keys].sort());expect(listHeldReceiptKeys(f.state,f.scope,1)).toEqual(keys.slice(0,1));expect(listHeldReceiptKeys(f.state,{...f.scope,epoch:'else'})).toEqual([]);expect(listHeldReceiptKeys(f.state,{authorityId:f.scope.authorityId,environment:f.scope.environment})).toEqual([]);
  for(const limit of [0,101,-1,1.5,Infinity])expect(()=>listHeldReceiptKeys(f.state,f.scope,limit)).toThrow('RECEIPT_REPLAY_LIMIT_INVALID');expect(canonical(f.state)).toBe(before);
 });
 it('reuses the event case and keeps old failure reasons readable across genuine changed dependencies',()=>{
  const f=receiptRecoveryFixture();f.apply('attempt_receipt');const caseId=Object.keys(f.state.reconciliationCases)[0]!,initial=structuredClone(f.state.reconciliationCases[caseId]!);f.apply('native_debit_receipt');f.replay('attempt_receipt');
  expect(Object.keys(f.state.reconciliationCases)).toEqual([caseId]);const c=f.state.reconciliationCases[caseId]!;expect(c.created_at).toBe(initial.created_at);expect(c.reason_codes).toEqual(expect.arrayContaining(initial.reason_codes as string[]));expect(c.failure_history).toHaveLength(2);const ids=f.counts().idCalls;f.replay('attempt_receipt');expect(f.counts().idCalls).toBe(ids);expect(f.state.reconciliationCases[caseId]!.failure_history).toHaveLength(2);
 });
 it('keeps an actual held debit recoverable after genuine funding arrival without changing economics',()=>{
  const f=receiptRecoveryFixture({funded:false});expect(f.apply('native_debit_receipt').status).toBe('held');expect(journals(f,'consumption_mirror')).toHaveLength(0);const mirror=Object.keys(f.state.billingMirrors)[0]!;
  f.fund();expect(listHeldReceiptKeys(f.state,{...f.scope,kind:'native_debit_receipt'})).toEqual([f.key('native_debit_receipt')]);expect(f.replay('native_debit_receipt').status).toBe('accepted');expect(Object.keys(f.state.billingMirrors)).toEqual([mirror]);expect(journals(f,'consumption_mirror')).toHaveLength(1);expect(Object.values(f.state.allocations)).toHaveLength(1);assertLedgerInvariant(f.state);
 });
});
