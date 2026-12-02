import type {DomainRecord,PlatformState,EngineDependencies} from './types.js';
import {registerEvidence,type EvidenceInput,type EvidenceAuthority} from './evidence-registry.js';
import {recordPaymentReceipt,recordPayoutReceipt,recordRefundReceipt,recordNativeCreditReceipt,recordRefundReclaimReceipt,reconcileFinancialBoundary,applyFinancialOutcome,recordChargebackReceipt,recordPayoutReturn} from './financial-jobs.js';
import {recordDebitReceipt,recordAttemptReceipt,buildRevenue} from './revenue.js';
import {assert,digest,object,required,str,utc} from './utils.js';
import {PlatformError} from './types.js';
import {receiptInboxKey} from './receipt-identity.js';
import {receiptDependencyDigest} from './receipt-recovery.js';
export {receiptInboxKey} from './receipt-identity.js';
export interface TrustedReceiptTransition {evidence:EvidenceInput;authority:EvidenceAuthority;eventId:string;rawDigest:string;}
export interface TrustedReceiptResult {receipt_id:string;status:string;business_effect:string;}

function result(row:DomainRecord):TrustedReceiptResult {return{receipt_id:str(row,'receipt_id'),status:str(row,'status'),business_effect:str(row,'business_effect')};}
function immutableReceipt(r:EvidenceInput):DomainRecord {return{kind:r.kind,subject_id:r.subject_id,target_digest:r.target_digest,payload:structuredClone(r.payload),payload_digest:digest(r.payload),environment:r.environment,instance:r.instance??null,epoch:r.epoch??null,issued_at:utc(r.issued_at),expires_at:utc(r.expires_at),source_ref:r.source_ref,simulation:r.simulation===true};}
function originalMatches(state:PlatformState,row:DomainRecord,input:TrustedReceiptTransition):void {
 const r=input.evidence,original=required(state.evidenceRecords[str(row,'receipt_id')],'RECEIPT_ORIGINAL_EVIDENCE_MISSING');
 assert(row.event_id===input.eventId&&row.raw_digest===input.rawDigest&&row.authority_id===input.authority.authorityId,'RECEIPT_EVENT_CONFLICT',409);
 assert(original.issuer_id===input.authority.authorityId&&original.environment===r.environment&&(original.instance??null)===(r.instance??null)&&(original.epoch??null)===(r.epoch??null),'RECEIPT_NAMESPACE_MISMATCH',409);
 const fingerprint=digest(immutableReceipt(r)),stored:DomainRecord={};for(const field of ['kind','subject_id','target_digest','payload','payload_digest','environment','instance','epoch','issued_at','expires_at','source_ref','simulation'])stored[field]=original[field]??null;
 assert((r.evidence_id===undefined||r.evidence_id===original.evidence_id)&&original.receipt_digest===fingerprint&&digest(stored)===fingerprint,'RECEIPT_ORIGINAL_MISMATCH',409);
 assert(original.status==='verified'&&!original.revoked_at,'EVIDENCE_EXPIRED_OR_REVOKED',403);
}
function receiptCase(state:PlatformState,deps:EngineDependencies,key:string,eid:string,r:EvidenceInput,reason:string,dependency:string):void {
 const businessKey=digest({kind:'signed_receipt_recovery',inbox_key:key});
 const old=Object.values(state.reconciliationCases).find(c=>c.business_key===businessKey)||Object.values(state.reconciliationCases).find(c=>c.subject_id===r.subject_id&&Array.isArray(c.evidence_refs)&&c.evidence_refs.includes(eid));
 const id=old?str(old,'case_id'):deps.id(),row:DomainRecord=old??{case_id:id,status:'open',subject_id:r.subject_id,reason_codes:[],evidence_refs:[eid],created_at:deps.now(),revision:'1',simulation:state.demo};
 row.business_key=businessKey;row.receipt_inbox_key=key;row.status='open';
 const reasons=Array.isArray(row.reason_codes)?row.reason_codes:[];if(!reasons.includes(reason))row.reason_codes=[...reasons,reason];
 const history=Array.isArray(row.failure_history)?row.failure_history:[];if(!history.some(entry=>entry!==null&&typeof entry==='object'&&!Array.isArray(entry)&&entry.dependency_digest===dependency&&entry.reason_code===reason))row.failure_history=[...history,{dependency_digest:dependency,reason_code:reason,occurred_at:deps.now()}];
 state.reconciliationCases[id]=row;
}

/** Pure deterministic transition: the caller/verifier authenticates the ORIGINAL receipt independently on every replay. */
export function applyTrustedReceiptTransition(state:PlatformState,deps:EngineDependencies,input:TrustedReceiptTransition,originalInboxKey?:string):TrustedReceiptResult {
 const r=input.evidence;assert(/^sha256:[a-f0-9]{64}$/.test(input.rawDigest)&&input.eventId.length>0&&input.eventId.length<=200,'RECEIPT_SCOPE_INVALID',422);
 const fullKey=receiptInboxKey(input.authority.authorityId,r.environment,input.eventId,r.instance,r.epoch),legacyKey=receiptInboxKey(input.authority.authorityId,r.environment,input.eventId);
 let key=originalInboxKey??fullKey,old=state.serviceInbox[key];
 if(originalInboxKey)assert(originalInboxKey===fullKey||originalInboxKey===legacyKey,'RECEIPT_NAMESPACE_MISMATCH',409);
 if(!old&&!originalInboxKey&&legacyKey!==fullKey){const legacy=state.serviceInbox[legacyKey],e=legacy&&typeof legacy.receipt_id==='string'?state.evidenceRecords[legacy.receipt_id]:undefined;if(e&&(e.instance??null)===(r.instance??null)&&(e.epoch??null)===(r.epoch??null)){key=legacyKey;old=legacy;}}
 if(old)originalMatches(state,old,input);
 else assert(!originalInboxKey,'HELD_RECEIPT_NOT_FOUND',404);
 // Authentication happens on an isolated clone, before dependency gating; aggregate status is never proof.
 const registered=structuredClone(state),row=registerEvidence(registered,{...r,...(old?{evidence_id:str(old,'receipt_id')}: {})},deps,input.authority),eid=str(row,'evidence_id');
 if(old){
  assert(eid===old.receipt_id,'RECEIPT_ORIGINAL_MISMATCH',409);
  if(old.status==='accepted')return result(old);
  assert(old.status==='held','RECEIPT_NOT_REPLAYABLE',409);
  const dependency=receiptDependencyDigest(state,r,eid);
  if(old.dependency_digest===dependency)return result(old);
  // Historical held rows have no baseline. Establish one without claiming a change or creating effects.
  if(typeof old.dependency_digest!=='string'){old.dependency_digest=dependency;return result(old);}
 }
 const draft=structuredClone(registered);let status='accepted',business_effect='evidence_registered',reason:string|null=null;
 try{switch(r.kind){
  case 'payment_receipt':if(typeof r.payload.operation_id==='string'&&draft.operations[r.payload.operation_id])applyFinancialOutcome(draft,deps,r.payload.operation_id,{kind:'receipt',evidence_id:eid});else recordPaymentReceipt(draft,deps,r.subject_id,eid);business_effect='payment_receipt_applied';break;
  case 'checkout_session':applyFinancialOutcome(draft,deps,str(r.payload,'operation_id'),{kind:'receipt',evidence_id:eid});business_effect='checkout_applied';break;
  case 'payout_receipt':recordPayoutReceipt(draft,deps,r.subject_id,eid);business_effect='payout_receipt_applied';break;
  case 'refund_receipt':recordRefundReceipt(draft,deps,r.subject_id,eid);business_effect='refund_receipt_applied';break;
  case 'native_credit_receipt':recordNativeCreditReceipt(draft,deps,r.subject_id,eid);business_effect='credit_receipt_applied';break;
  case 'native_subtract_receipt':recordRefundReclaimReceipt(draft,deps,r.subject_id,eid);business_effect='refund_reclaim_applied';break;
  case 'native_debit_receipt':{const debit=recordDebitReceipt(draft,deps,r.subject_id,eid);if(Array.isArray(debit.items)&&debit.items.some(item=>object(item).status!=='posted'))reason='DEBIT_ALLOCATION_HELD';business_effect='debit_receipt_applied';break;}
  case 'attempt_receipt':recordAttemptReceipt(draft,deps,r.subject_id,eid);business_effect='attempt_receipt_applied';break;
  case 'revenue_basis':{const earnings=buildRevenue(draft,deps,r.subject_id,eid);if(earnings.length===0||earnings.some(earning=>earning.amount===null||earning.raw_calculation===null))reason='REVENUE_EVIDENCE_INCOMPLETE';business_effect='revenue_basis_applied';break;}
  case 'chargeback_receipt':recordChargebackReceipt(draft,deps,r.subject_id,eid);business_effect='chargeback_recorded';break;
  case 'payout_return_receipt':recordPayoutReturn(draft,deps,r.subject_id,eid);business_effect='payout_return_recorded';break;
  case 'financial_boundary':reconcileFinancialBoundary(draft,deps,r.subject_id,eid);business_effect='boundary_recorded';break;
  default:assert(!r.kind.endsWith('_receipt'),'RECEIPT_KIND_UNSUPPORTED',422);
 }Object.assign(registered,draft);}catch(error){reason=error instanceof PlatformError?error.code:'SIGNED_RECEIPT_APPLY_UNKNOWN';}
 if(reason){status='held';business_effect='evidence_registered_business_review_required';}
 const dependency=receiptDependencyDigest(registered,r,eid);
 if(reason)receiptCase(registered,deps,key,eid,r,reason,dependency);
 else if(old){for(const c of Object.values(registered.reconciliationCases))if(c.receipt_inbox_key===key){c.status='resolved';c.resolved_at=deps.now();}}
 registered.serviceInbox[key]={...old,inbox_id:key,receipt_id:eid,event_id:input.eventId,authority_id:input.authority.authorityId,raw_digest:input.rawDigest,environment:r.environment,instance:r.instance??null,epoch:r.epoch??null,subject_id:r.subject_id,kind:r.kind,target_digest:r.target_digest,receipt_digest:row.receipt_digest!,status,business_effect,dependency_digest:dependency,created_at:old?.created_at??deps.now(),simulation:state.demo};
 Object.assign(state,registered);return{receipt_id:eid,status,business_effect};
}
