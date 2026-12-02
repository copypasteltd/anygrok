import type {DomainRecord,EngineDependencies,JsonValue,PlatformState} from './types.js';
import type {EvidenceAuthority,EvidenceInput} from './evidence-registry.js';
import {applyTrustedReceiptTransition,type TrustedReceiptResult} from './trusted-receipt.js';
import {receiptInboxKey} from './receipt-identity.js';
import {assert,digest,object,str} from './utils.js';

/** Lookup scope is server-selected. Omitted namespace means legacy (null/null), not every instance. */
export interface HeldReceiptScope {authorityId:string;environment:string;instance?:string;epoch?:string;subjectId?:string;kind?:string;}
/** Original bytes/envelope must be independently resolved and authenticated by the caller, never an aggregate flag. */
export interface IndependentlyResolvedReceipt {evidence:EvidenceInput;eventId:string;rawDigest:string;}

const metadata=new Set(['revision','created_at','updated_at','verified_at','verified_by','source_raw_digest','handling_case_id','case_id','dependency_digest','last_attempt_at']);
function facts(row:DomainRecord):DomainRecord {
 // Strip only aggregate row metadata. Immutable nested receipt/policy payloads keep every signed field.
 return Object.fromEntries(Object.entries(row).filter(([key])=>!metadata.has(key)));
}
function namespaceMatches(row:DomainRecord,scope:{environment:string;instance?:string;epoch?:string}):boolean {
 return row.environment===scope.environment&&(row.instance??null)===(scope.instance??null)&&(row.epoch??null)===(scope.epoch??null);
}

/** Deterministic logical dependency closure, NOT authority. No inbox/case/audit/outbox or clock metadata participates. */
export function receiptDependencyDigest(state:PlatformState,receipt:EvidenceInput,ownEvidenceId?:string):string {
 const request=new Set<string>(),consumer=new Set<string>(),supplier=new Set<string>(),resource=new Set<string>(),operation=new Set<string>(),order=new Set<string>(),payout=new Set<string>(),refund=new Set<string>(),policy=new Set<string>(),mirror=new Set<string>(),attempt=new Set<string>(),lot=new Set<string>(),evidence=new Set<string>(),approval=new Set<string>(),user=new Set<string>(),quote=new Set<string>(),config=new Set<string>();
 const add=(set:Set<string>,value:JsonValue|undefined)=>{if(typeof value==='string'&&value.length)set.add(value);};
 const refs=(row:DomainRecord)=>{
  for(const [key,set]of [['consumer_id',consumer],['supplier_id',supplier],['resource_id',resource],['operation_id',operation],['credit_operation_id',operation],['order_id',order],['payout_id',payout],['refund_id',refund],['policy_id',policy],['currency_policy_id',policy],['sharing_policy_id',policy],['mirror_id',mirror],['attempt_id',attempt],['lot_id',lot],['user_id',user],['quote_id',quote],['channel_config_id',config],['currency_config_id',config],['monetary_scale_version_id',config]] as const)add(set,row[key]);
  for(const [key,value]of Object.entries(row)){
   if((key==='evidence_id'||key.endsWith('_evidence_id'))&&typeof value==='string')evidence.add(value);
   if((key==='evidence_ids'||key==='evidence_refs')&&Array.isArray(value))for(const id of value)add(evidence,id);
   if((key==='approval_ids'||key==='approver_ids')&&Array.isArray(value))for(const id of value)add(approval,id);
   if(key==='attempt_ids'&&Array.isArray(value))for(const id of value)add(attempt,id);
  }
 };
 const p=receipt.payload;refs(p);
 if(['native_debit_receipt','attempt_receipt','attempt_metering','revenue_basis'].includes(receipt.kind))request.add(receipt.subject_id);
 add(request,p.logical_request_id);
 if(['native_credit_receipt','native_subtract_receipt','checkout_session','payout_receipt','refund_receipt'].includes(receipt.kind))operation.add(receipt.subject_id);
 if(['payment_receipt','chargeback_receipt'].includes(receipt.kind))order.add(receipt.subject_id);
 if(receipt.kind==='payout_return_receipt')payout.add(receipt.subject_id);
 if(receipt.kind==='financial_boundary')consumer.add(receipt.subject_id);
 const subjects=()=>new Set([receipt.subject_id,...request,...consumer,...supplier,...resource,...operation,...order,...payout,...refund,...policy,...user,...quote]);
 const selected=new Map<string,DomainRecord>();
 const tables:[string,Record<string,DomainRecord>,(id:string,row:DomainRecord)=>boolean][]=[
  ['logicalRequests',state.logicalRequests,(id)=>request.has(id)],
  ['billingMirrors',state.billingMirrors,(id,r)=>request.has(String(r.logical_request_id))||mirror.has(id)],
  ['billingItems',state.billingItems,(id,r)=>request.has(String(r.logical_request_id))||mirror.has(id)||mirror.has(String(r.mirror_id))],
  ['attempts',state.attempts,(id,r)=>request.has(String(r.logical_request_id))||attempt.has(id)],
  ['consumers',state.consumers,(id)=>consumer.has(id)],
  ['suppliers',state.suppliers,(id)=>supplier.has(id)],
  ['bindingEpochs',state.bindingEpochs,(_id,r)=>resource.has(String(r.resource_id))],
  ['fundingLots',state.fundingLots,(id,r)=>lot.has(id)||consumer.has(String(r.consumer_id))],
  ['allocations',state.allocations,(_id,r)=>mirror.has(String(r.mirror_id))||consumer.has(String(r.consumer_id))],
  ['earnings',state.earnings,(_id,r)=>request.has(String(r.logical_request_id))||mirror.has(String(r.mirror_id))],
  ['adjustments',state.adjustments,(_id,r)=>request.has(String(r.logical_request_id))||mirror.has(String(r.mirror_id))],
  ['payments',state.payments,(id)=>order.has(id)],
  ['quotes',state.quotes,(id)=>quote.has(id)],
  ['operations',state.operations,(id)=>operation.has(id)],
  ['creditOperations',state.creditOperations,(id,r)=>operation.has(id)||consumer.has(String(r.consumer_id))],
  ['paymentAttempts',state.paymentAttempts,(_id,r)=>order.has(String(r.order_id))||operation.has(String(r.operation_id))],
  ['payouts',state.payouts,(id)=>payout.has(id)],
  ['payoutAttempts',state.payoutAttempts,(_id,r)=>payout.has(String(r.payout_id))||operation.has(String(r.operation_id))],
  ['refunds',state.refunds,(id,r)=>refund.has(id)||operation.has(String(r.operation_id))],
  ['paymentReceipts',state.paymentReceipts,(_id,r)=>order.has(String(r.order_id))],
  ['chargebacks',state.chargebacks,(_id,r)=>order.has(String(r.order_id))],
  ['cashReturns',state.cashReturns,(_id,r)=>payout.has(String(r.payout_id))||order.has(String(r.order_id))],
  ['financialPolicies',state.financialPolicies,(id)=>policy.has(id)],
  ['configs',state.configs,(id)=>config.has(id)],
  ['configArtifacts',state.configArtifacts,(id,r)=>config.has(id)||config.has(String(r.config_id))],
  ['approvals',state.approvals,(id,r)=>approval.has(id)||subjects().has(String(r.subject_id))],
  ['ledgerAccounts',state.ledgerAccounts,(_id,r)=>consumer.has(String(r.owner))||supplier.has(String(r.owner))],
  ['risks',state.risks,(_id,r)=>subjects().has(String(r.target_id))],
  ['evidenceRecords',state.evidenceRecords,(id,r)=>id!==ownEvidenceId&&(evidence.has(id)||namespaceMatches(r,receipt)&&subjects().has(String(r.subject_id)))],
 ];
 let changed=true;
 while(changed){changed=false;for(const [name,rows,relevant]of tables)for(const [id,row]of Object.entries(rows)){const key=name+'/'+id;if(!selected.has(key)&&relevant(id,row)){selected.set(key,row);refs(row);if(name==='operations')refs(object(row.intent??{}));if(name==='financialPolicies')refs(object(row.payload??{}));if(name==='evidenceRecords')refs(object(row.payload??{}));changed=true;}}}
 // Missing referenced proof is a dependency too; arrival changes this digest even for a different subject scope.
 const missing=[...evidence].filter(id=>id!==ownEvidenceId&&!state.evidenceRecords[id]).sort();
 const users=[...user].sort().map(id=>{const u=state.users[id];return[id,u?{id:u.id,status:u.status,roles:u.roles}:null];});
 return digest({version:'receipt-dependencies/v1',original:{kind:receipt.kind,subject:receipt.subject_id,target:receipt.target_digest,environment:receipt.environment,instance:receipt.instance??null,epoch:receipt.epoch??null},rows:[...selected].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,row])=>[key,facts(row)]),missing,users});
}

/** Pure bounded queue candidate selection. It neither refreshes verification nor authorizes a financial effect. */
export function listHeldReceiptKeys(state:PlatformState,scope:HeldReceiptScope,limit=25):string[] {
 assert(Number.isSafeInteger(limit)&&limit>=1&&limit<=100,'RECEIPT_REPLAY_LIMIT_INVALID',422);
 // Validate the paired namespace through the shared identity contract even when the inbox is empty.
 receiptInboxKey(scope.authorityId,scope.environment,'scope-check',scope.instance,scope.epoch);
 assert(scope.authorityId.length>0&&scope.environment.length>0,'RECEIPT_SCOPE_INVALID',422);
 const keys:string[]=[];
 for(const [key,row]of Object.entries(state.serviceInbox).sort(([a],[b])=>a<b?-1:a>b?1:0)){
  if(!key.startsWith('signed-receipt/')||row.status!=='held'||row.authority_id!==scope.authorityId)continue;
  const original=typeof row.receipt_id==='string'?state.evidenceRecords[row.receipt_id]:undefined;
  if(!original||original.issuer_id!==scope.authorityId||!namespaceMatches(original,scope)||scope.subjectId!==undefined&&original.subject_id!==scope.subjectId||scope.kind!==undefined&&original.kind!==scope.kind)continue;
  const input:EvidenceInput={kind:str(original,'kind'),subject_id:str(original,'subject_id'),target_digest:str(original,'target_digest'),payload:object(original.payload),environment:str(original,'environment'),...(typeof original.instance==='string'?{instance:original.instance}:{}),...(typeof original.epoch==='string'?{epoch:original.epoch}:{}),issued_at:str(original,'issued_at'),expires_at:str(original,'expires_at'),source_ref:str(original,'source_ref'),simulation:original.simulation===true};
  if(row.dependency_digest!==receiptDependencyDigest(state,input,str(row,'receipt_id')))keys.push(key);
  if(keys.length===limit)break;
 }
 return keys;
}

/** Replay exactly one independently re-resolved ORIGINAL event. No force flag, new receipt, or arbitrary after-state. */
export function replayHeldReceipt(state:PlatformState,deps:EngineDependencies,inboxKey:string,independentlyResolvedEvidence:IndependentlyResolvedReceipt,authority:EvidenceAuthority):TrustedReceiptResult {
 const row=state.serviceInbox[inboxKey];assert(row&&inboxKey.startsWith('signed-receipt/'),'HELD_RECEIPT_NOT_FOUND',404);
 assert(row.status==='held'||row.status==='accepted','RECEIPT_NOT_REPLAYABLE',409);
 return applyTrustedReceiptTransition(state,deps,{...independentlyResolvedEvidence,authority},inboxKey);
}
