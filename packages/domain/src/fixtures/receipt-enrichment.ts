import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { registerEvidence, requestApproval, decideApproval, type EvidenceInput } from '../evidence-registry.js';
import { financialPolicy, policyMoney } from '../financial-policy.js';
import { approveConsumedRefund, prepareConsumedRefund } from '../financial-jobs.js';
import { buildRevenue, recordAttemptReceipt, recordDebitReceipt } from '../revenue.js';
import type { Actor, DomainRecord, User } from '../types.js';
import { canonical, digest, object, str } from '../utils.js';
import { revenueOutcomeFixture, REVENUE_EXPIRY } from './revenue-outcome.js';

/** Independent original receipt store, never a copied aggregate verification flag. */
export function receiptEnrichmentFixture(){
 const f=revenueOutcomeFixture(),state=f.state,key=randomBytes(32),originals=new Map<string,{raw:string;signature:Buffer;receipt:DomainRecord}>(),debits=new Map<string,string>();
 const preparer=Object.values(state.users).find(u=>u.name==='Outcome synthetic preparer')!,reviewer=Object.values(state.users).find(u=>u.name==='Outcome synthetic reviewer')!,second=f.supplierB;
 second.roles=['security_admin','finance_reviewer'];
 const actor=(u:User):Actor=>({userId:u.id,roles:u.roles,audience:'ops'});
 function approve(action:string,id:string,target:string,by=reviewer){const request=requestApproval(state,actor(preparer),{action,subject_id:id,target_digest:target,stage:'review',expires_at:REVENUE_EXPIRY,evidence_refs:[]},f.deps);return str(decideApproval(state,actor(by),str(request,'approval_id'),{decision:'approve',reason_code:'independent_synthetic_enrichment',expected_digest:target},f.deps),'approval_id');}
 // Approved loss policy is present before any funding, debit or frozen earning evidence.
 const policyRow=state.financialPolicies[f.policyId]!,payload=object(policyRow.payload);
 Object.assign(payload,{adjustment_loss_account:'settled_adjustment_loss',consumed_refund_loss_policy_id:f.policyId});policyRow.payload_digest=digest(payload);policyRow.approval_ids=[approve('financial_policy',f.policyId,str(policyRow,'payload_digest'))];Object.assign(f.policy,financialPolicy(state,f.deps,f.policyId));
 function evidence(kind:string,subject:string,payload:DomainRecord,target=digest(payload)){
  const id=randomUUID(),input:EvidenceInput={evidence_id:id,kind,subject_id:subject,target_digest:target,payload:structuredClone(payload),environment:'synthetic',instance:'outcome_instance',epoch:'1',issued_at:f.deps.now(),expires_at:REVENUE_EXPIRY,source_ref:'receipt-enrichment-original/'+id,simulation:false};
  const receipt:DomainRecord={kind,subject_id:subject,target_digest:target,payload:structuredClone(payload),payload_digest:digest(payload),environment:input.environment,instance:input.instance!,epoch:input.epoch!,issued_at:input.issued_at,expires_at:input.expires_at,source_ref:input.source_ref,simulation:false},raw=canonical(receipt),signature=createHmac('sha256',key).update(raw).digest();
  originals.set(id,{raw,signature,receipt:structuredClone(receipt)});
  registerEvidence(state,input,f.deps,{authorityId:'enrichment-independent-issuer',method:'native_http_verifier',environment:'synthetic',allowedKinds:[kind],instance:'outcome_instance',epoch:'1',verify:r=>canonical(r)===raw&&timingSafeEqual(createHmac('sha256',key).update(canonical(r)).digest(),signature)});
  state.evidenceRecords[id]!.source_raw_digest=digest({raw,signature:signature.toString('hex')});return id;
 }
 function original(id:string){const source=originals.get(id)!;if(!source||!timingSafeEqual(createHmac('sha256',key).update(source.raw).digest(),source.signature))throw new Error('ORIGINAL_SOURCE_INVALID');return structuredClone(source.receipt);}
 function fund(){f.fund();return Object.values(state.payments).at(-1)!;}
 function makeDebit(extra:DomainRecord={},omit:string[]=[]){const rid=randomUUID(),mapping=evidence('native_debit_mapping',rid,{conclusion:'exact'}),counter=evidence('native_debit_counter',rid,{conclusion:'exact'}),coverage=evidence('native_debit_coverage',rid,{continuation:null,gaps:[]}),fact:DomainRecord={logical_request_id:rid,consumer_id:f.consumer.consumerId!,native_instance:'outcome_instance',native_epoch:'1',native_user_ref:'outcome_native_user',native_unit:f.policy.nativeUnit,native_debit_ref:'enrichment_debit/'+rid,key_ref:'outcome_key',request_ref:'enrichment_request/'+rid,pricing_version_id:'outcome_price',policy_id:f.policyId,occurred_at:f.deps.now(),conclusion:'committed',authority:'individual_commit',native_amount:'6',billing_items:[{item_ref:'service',native_amount:'6'}],metering_status:'unknown',attempt_coverage:'unknown',mapping_evidence_id:mapping,counter_evidence_id:counter,coverage_evidence_id:coverage,...extra};for(const field of omit)delete fact[field];return fact;}
 function recordDebit(fact:DomainRecord){const rid=str(fact,'logical_request_id'),eid=evidence('native_debit_receipt',rid,fact);recordDebitReceipt(state,f.deps,rid,eid);debits.set(rid,debits.get(rid)??eid);return{rid,eid,fact:structuredClone(fact),mirror:Object.values(state.billingMirrors).find(m=>m.logical_request_id===rid)!};}
 function debit(extra:DomainRecord={},omit:string[]=[]){return recordDebit(makeDebit(extra,omit));}
 function enriched(debit:ReturnType<typeof recordDebit>,patch:DomainRecord={},omit:string[]=[]){const fact={...debit.fact,...patch};for(const field of omit)delete fact[field];return recordDebit(fact);}
 function attempt(rid:string,options:Parameters<typeof f.makeAttempt>[1]={}){const fact=f.makeAttempt(rid,options);if(fact.metering_evidence_id)fact.metering_evidence_id=evidence('attempt_metering',rid,object(state.evidenceRecords[str(fact,'metering_evidence_id')]!.payload));return recordAttemptReceipt(state,f.deps,rid,evidence('attempt_receipt',rid,fact));}
 function basis(rid:string,attempts:DomainRecord[],extra:DomainRecord={}){return evidence('revenue_basis',rid,{pricing_version_id:'outcome_price',policy_digest:f.policy.digest,attempt_ids:attempts.map(a=>a.attempt_id!),attempt_coverage:'complete',billing_item_coverage:'complete',deductions:{service:'0'},...extra});}
 function revenue(rid:string,attempts:DomainRecord[],extra:DomainRecord={}){return buildRevenue(state,f.deps,rid,basis(rid,attempts,extra));}
 function refund(payment:DomainRecord,amount='2'){
  const orderId=str(payment,'order_id'),receipt=Object.values(state.paymentReceipts).find(r=>r.order_id===orderId)!,allocation=Object.values(state.allocations)[0]!,plan={order_id:orderId,policy_id:f.policyId,policy_digest:f.policy.digest,amount:policyMoney(f.policy,amount),original_transaction_id:receipt.transaction_id!,reason_key:'enrichment-consumed-refund/'+orderId,allocation_parts:[{allocation_id:allocation.allocation_id!,amount}]};
  const row=prepareConsumedRefund(state,f.deps,orderId,evidence('consumed_refund_plan',orderId,plan),preparer.id),id=str(row,'refund_id'),target=str(row,'approval_snapshot_digest');approveConsumedRefund(state,f.deps,id,[approve('consumed_refund',id,target),approve('consumed_refund',id,target,second)]);return state.refunds[id]!;
 }
 return{...f,state,evidence,original,fund,makeDebit,recordDebit,debit,enriched,attempt,basis,revenue,refund};
}
