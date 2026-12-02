import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Context } from '../context.js';
import { commerce } from '../commerce.js';
import { registerEvidence, requestApproval, decideApproval, type EvidenceInput } from '../evidence-registry.js';
import { financialPolicy, policyMoney } from '../financial-policy.js';
import { claimFinancialJob, handleFinancialCommerce, recordNativeCreditReceipt, recordPaymentReceipt } from '../financial-jobs.js';
import { buildRevenue, recordAttemptReceipt, recordDebitReceipt, type AttemptReceiptFacts, type AttemptMeteringFacts } from '../revenue.js';
import { createDemoUser, createInitialState } from '../state.js';
import type { Actor, DomainRecord, User } from '../types.js';
import { canonical, digest, object, str } from '../utils.js';

export const REVENUE_START='2026-12-02T08:00:00.000Z';
export const REVENUE_EXPIRY='2027-02-01T00:00:00.000Z';
const bindingStart='2026-11-01T00:00:00.000Z';
/** Isolated, signed synthetic fixtures. No existing test module or real upstream is imported. */
export function revenueOutcomeFixture(){
 let now=REVENUE_START,seq=0;
 const state=createInitialState({demo:true,now});
 const consumer=createDemoUser(state,{name:'Outcome synthetic consumer',subject:randomUUID()},now);
 const supplier=createDemoUser(state,{name:'Outcome synthetic supplier A',subject:randomUUID(),role:'supplier'},now);
 const supplierB=createDemoUser(state,{name:'Outcome synthetic supplier B',subject:randomUUID(),role:'supplier'},now);
 const preparer=createDemoUser(state,{name:'Outcome synthetic preparer',subject:randomUUID(),role:'operator'},now);
 const reviewer=createDemoUser(state,{name:'Outcome synthetic reviewer',subject:randomUUID(),role:'operator'},now);
 reviewer.roles=['security_admin','finance_reviewer'];
 state.demo=false;for(const row of [...Object.values(state.consumers),...Object.values(state.suppliers)])row.simulation=false;
 const deps={now:()=>now,id:randomUUID,demo:false,environment:'synthetic'};
 const actor=(user:User):Actor=>({userId:user.id,roles:user.roles,audience:user===preparer||user===reviewer?'ops':'app'});
 const context=(user:User,body:DomainRecord={},id?:string)=>new Context(state,deps,actor(user),{params:id?{id}:{},query:{},headers:{},body});
 function approve(action:string,id:string,target:string){
  const request=requestApproval(state,actor(preparer),{action,subject_id:id,target_digest:target,stage:'review',expires_at:REVENUE_EXPIRY,evidence_refs:[]},deps);
  return str(decideApproval(state,actor(reviewer),str(request,'approval_id'),{decision:'approve',reason_code:'synthetic_independent_review',expected_digest:target},deps),'approval_id');
 }
 const payload:DomainRecord={currency_config_id:'outcome_currency',currency_code:'SYN',provider:'outcome_provider',monetary_scale_version_id:'outcome_scale',native_unit:'SYNTHETIC_NATIVE_CREDIT',native_to_money:'1',ledger_scale:12,native_scale:8,channel_scale:2,calculation_scale:18,rounding_mode:'down',fee_fraction:'0',tax_fraction:'0',sharing_fraction:'0.5',reserve_fraction:'0.2',allocation_order:'fifo',channel_config_id:'outcome_channel',merchant_id:'outcome_merchant',legal_terms_version_id:'outcome_terms',quote_ttl_seconds:900,native_instance:'outcome_instance',native_epoch:'1',native_actor_ref:'outcome_writer',native_contract_digest:digest('outcome_contract'),minimum_payout:'0.01',maximum_payout:'1000',mixed_sources_enabled:false,weekly_timezone:'Asia/Taipei',weekly_wait_seconds:0,reserve_hold_seconds:0,checkout_origins:['https://synthetic.invalid']};
 const policyId='outcome_policy';
 state.financialPolicies[policyId]={policy_id:policyId,version:'1',state:'active',payload,payload_digest:digest(payload),environment:'synthetic',effective_at:bindingStart,expires_at:REVENUE_EXPIRY,revoked_at:null,approval_ids:[approve('financial_policy',policyId,digest(payload))],simulation:false};
 const policy=financialPolicy(state,deps,policyId);
 Object.assign(state.consumers[consumer.consumerId!]!,{currency_policy_id:policyId,native_user_id:'outcome_native_user',native_user_ref:'outcome_native_user',native_instance:'outcome_instance',native_epoch:'1'});
 // The fixture issuer signs raw immutable receipt bytes; domain registration independently checks them.
 const signingKey=Buffer.from('outcome-fixture-only-not-a-production-secret');
 const issuer={issue(input:EvidenceInput){const raw=Buffer.from(canonical({...input,payload_digest:digest(input.payload),instance:input.instance??null,epoch:input.epoch??null}));return{raw,signature:createHmac('sha256',signingKey).update(raw).digest()};}};
 function evidence(kind:string,subject:string,fact:DomainRecord,target=digest(fact)){
  const input:EvidenceInput={kind,subject_id:subject,target_digest:target,payload:fact,environment:'synthetic',instance:'outcome_instance',epoch:'1',issued_at:now,expires_at:REVENUE_EXPIRY,source_ref:'outcome-synthetic/'+String(++seq),simulation:false};
  const raw=issuer.issue(input);
  const id=str(registerEvidence(state,input,deps,{authorityId:'outcome-independent-hmac-verifier',method:'native_http_verifier',environment:'synthetic',allowedKinds:[kind],instance:'outcome_instance',epoch:'1',verify:receipt=>timingSafeEqual(createHmac('sha256',signingKey).update(Buffer.from(canonical(receipt))).digest(),raw.signature)}),'evidence_id');
  state.evidenceRecords[id]!.source_raw_digest='sha256:'+createHash('sha256').update(raw.raw).digest('hex');
  return id;
 }
 function fund(){
  handleFinancialCommerce(context(consumer,{purpose:'top_up',requested_amount:policyMoney(policy,'10'),channel_config_id:payload.channel_config_id!}),'createQuote');
  const quote=Object.values(state.quotes).at(-1)!;
  commerce(context(consumer,{quote_version:quote.quote_version!,quote_digest:quote.quote_digest!,legal_terms_version_id:payload.legal_terms_version_id!},str(quote,'quote_id')),'acceptQuote');
  const ctx=context(consumer,{quote_id:quote.quote_id!,quote_version:quote.quote_version!,quote_digest:quote.quote_digest!}),key='outcome-order-'+randomUUID();
  ctx.input.headers['idempotency-key']=key;
  state.idempotency[JSON.stringify(['createPaymentOrder',consumer.id,'',key])]={idempotency_id:randomUUID(),key,operation:'createPaymentOrder',actor_id:consumer.id,subject_id:'',state:'in_progress',digest:digest(ctx.body),environment:'synthetic',created_at:now};
  handleFinancialCommerce(ctx,'createPaymentOrder');
  const order=Object.values(state.payments).at(-1)!,oid=str(order,'order_id');
  recordPaymentReceipt(state,deps,oid,evidence('payment_receipt',oid,{order_id:oid,provider:payload.provider!,merchant_id:payload.merchant_id!,channel_config_id:payload.channel_config_id!,transaction_id:randomUUID(),event_id:randomUUID(),conclusion:'received',amount:order.gross!,occurred_at:now}));
  const op=str(state.payments[oid]!,'credit_operation_id'),claim=claimFinancialJob(state,deps,op);
  recordNativeCreditReceipt(state,deps,op,evidence('native_credit_receipt',op,{...object(claim.intent),operation_id:op,conclusion:'applied',native_operation_ref:randomUUID(),proof_scope:'original_operation'},str(claim,'intent_digest')));
 }
 function debit(amount='6'){
  const id=randomUUID(),fact:DomainRecord={logical_request_id:id,consumer_id:consumer.consumerId!,native_instance:'outcome_instance',native_epoch:'1',native_user_ref:'outcome_native_user',native_unit:policy.nativeUnit,native_debit_ref:randomUUID(),key_ref:'outcome_key',request_ref:randomUUID(),pricing_version_id:'outcome_price',policy_id:policyId,occurred_at:now,conclusion:'committed',authority:'individual_commit',native_amount:amount,billing_items:[{item_ref:'service',native_amount:amount}],metering_status:'complete',attempt_coverage:'complete'};
  recordDebitReceipt(state,deps,id,evidence('native_debit_receipt',id,fact));return id;
 }
 function binding(owner=supplier,resourceId='outcome_resource_A',account='101',subject=digest('outcome_subject_A')){
  const key=resourceId+'/1';state.bindingEpochs[key]??={resource_id:resourceId,binding_epoch:'1',supplier_id:owner.supplierId!,user_id:owner.id,ownership_version_id:randomUUID(),native_account_id:account,economic_subject_key:subject,native_namespace:{environment:'synthetic',instance_id:'outcome_instance',instance_epoch:'1'},started_at:bindingStart,simulation:false};return state.bindingEpochs[key]!;
 }
 function makeAttempt(requestId:string,options:{owner?:User;resourceId?:string;weight?:string;extra?:DomainRecord;metering?:DomainRecord;omitMetering?:boolean;omitFields?:string[]}={}){
  const epoch=binding(options.owner,options.resourceId),resourceId=str(epoch,'resource_id');
  const fact:AttemptReceiptFacts={attempt_id:randomUUID(),logical_request_id:requestId,native_instance:'outcome_instance',native_epoch:'1',native_account_id:str(epoch,'native_account_id'),economic_subject_key:str(epoch,'economic_subject_key'),resource_id:resourceId,binding_epoch:'1',ownership_version_id:str(epoch,'ownership_version_id'),supplier_id:str(epoch,'supplier_id'),started_at:now,completed_at:now,outcome:'succeeded',metering_evidence_id:null,contribution_weight:options.weight??'1',source_kind:'included',commercial_permission:'authorized',related_party:'clear',service_kind:'normal',sharing_policy_id:policyId,sharing_policy_digest:policy.digest,pricing_version_id:'outcome_price',...options.extra};
  fact.eligibility_evidence_id=evidence('supply_eligibility',resourceId,{binding_epoch:'1',ownership_version_id:epoch.ownership_version_id!,supplier_id:epoch.supplier_id!,authorization:'commercial_included',valid_from:bindingStart,valid_until:REVENUE_EXPIRY});
  fact.related_party_evidence_id=evidence('related_party_clearance',consumer.consumerId!,{supplier_id:epoch.supplier_id!,classification:'clear',request_id:requestId});
  if(!options.omitMetering){const metering:AttemptMeteringFacts={logical_request_id:requestId,attempt_id:fact.attempt_id,native_instance:fact.native_instance,native_epoch:fact.native_epoch,native_account_id:options.omitFields?.includes('native_account_id')?null:fact.native_account_id,economic_subject_key:options.omitFields?.includes('economic_subject_key')?null:fact.economic_subject_key,started_at:options.omitFields?.includes('started_at')?null:fact.started_at,completed_at:options.omitFields?.includes('completed_at')?null:fact.completed_at,source:'upstream_reported',measurements:{input_tokens:'4',output_tokens:fact.outcome==='succeeded'?'2':'0'},...options.metering};fact.metering_evidence_id=evidence('attempt_metering',requestId,metering);}
  for(const key of options.omitFields??[])delete fact[key];
  return fact;
 }
 function recordAttempt(fact:DomainRecord){const eid=evidence('attempt_receipt',str(fact,'logical_request_id'),fact);return recordAttemptReceipt(state,deps,str(fact,'logical_request_id'),eid);}
 function attempt(requestId:string,options:Parameters<typeof makeAttempt>[1]={}){return recordAttempt(makeAttempt(requestId,options));}
 function basis(requestId:string,attempts:DomainRecord[],extra:DomainRecord={}){return evidence('revenue_basis',requestId,{pricing_version_id:'outcome_price',policy_digest:policy.digest,attempt_ids:attempts.map(a=>a.attempt_id!),attempt_coverage:'complete',billing_item_coverage:'complete',deductions:{service:'0'},...extra});}
 function revenue(requestId:string,attempts:DomainRecord[],extra:DomainRecord={}){return buildRevenue(state,deps,requestId,basis(requestId,attempts,extra));}
 return{state,deps,consumer,supplier,supplierB,policy,policyId,fund,debit,binding,makeAttempt,recordAttempt,attempt,basis,revenue,evidence,clock:(value:string)=>{now=value;}};
}
