/** Copied synthetic-only finance bootstrap for native credit caller tests; not imported by runtime. */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { createInitialState, createDemoUser } from '../../../../packages/domain/src/state.js';
import { Context } from '../../../../packages/domain/src/context.js';
import { commerce } from '../../../../packages/domain/src/commerce.js';
import { canonical, digest, object, str } from '../../../../packages/domain/src/utils.js';
import { registerEvidence, requestApproval, decideApproval, type EvidenceMethod } from '../../../../packages/domain/src/evidence-registry.js';
import type { Actor, DomainRecord, User } from '../../../../packages/domain/src/types.js';
import { D, add, subtract } from '../../../../packages/domain/src/money.js';
import { financialPolicy, policyMoney, quantize, nativeToMoney, moneyToNative, quoteAmounts } from '../../../../packages/domain/src/financial-policy.js';
import { assertLedgerInvariant, accountBalance, postJournal } from '../../../../packages/domain/src/journal.js';
import { financialFact } from '../../../../packages/domain/src/financial-evidence.js';
import { handleFinancialCommerce, recordPaymentReceipt, recordNativeCreditReceipt, claimFinancialJob, applyFinancialOutcome, recordPayoutReceipt, handleFinancialOperation, financeReviewDigest, reconcileFinancialBoundary, prepareWeeklySettlements, releaseRoundingAccrual, roundingReleaseSnapshot, prepareConsumedRefund, approveConsumedRefund, recordChargebackReceipt, applyChargebackAllocation, recordPayoutReturn } from '../../../../packages/domain/src/financial-jobs.js';
import { recordDebitReceipt, recordAttemptReceipt, buildRevenue, buildLateAdjustment, accrueEarningRemainder, proposeLateAllocationCorrection, applyLateAllocationCorrection, consumedAllocationSnapshot } from '../../../../packages/domain/src/revenue.js';
import { prepareSettlement, reviewSettlement, publishSettlement, releaseReserve } from '../../../../packages/domain/src/settlement-service.js';
import { supplierSettlement } from '../../../../packages/domain/src/settlement-view.js';
const start='2026-12-02T08:00:00.000Z', later='2027-02-01T00:00:00.000Z';
/** Synthetic-only HMAC issuer. Never credentials, real resources, or a real provider. */
export function financeSyntheticFixture(){
 let clock=start;const s=createInitialState({demo:true,now:start});
 const consumer=createDemoUser(s,{name:'Synthetic Consumer',subject:randomUUID()},start),supplier=createDemoUser(s,{name:'Synthetic Supplier',subject:randomUUID(),role:'supplier'},start),preparer=createDemoUser(s,{name:'Synthetic Preparer',subject:randomUUID(),role:'operator'},start),reviewer=createDemoUser(s,{name:'Synthetic Reviewer',subject:randomUUID(),role:'operator'},start);reviewer.roles=['security_admin','finance_reviewer'];
 s.demo=false;for(const r of [...Object.values(s.consumers),...Object.values(s.suppliers)])r.simulation=false;
 const deps={now:()=>clock,id:randomUUID,demo:false,environment:'synthetic'},actor=(u:User,audience:'ops'|'app'=u===reviewer||u===preparer?'ops':'app'):Actor=>({userId:u.id,roles:u.roles,audience});
 const approve=(action:string,id:string,target:string,user=preparer,stage='review')=>{const a=requestApproval(s,actor(user),{action,subject_id:id,target_digest:target,stage,expires_at:later,evidence_refs:[]},deps);return str(decideApproval(s,actor(reviewer),str(a,'approval_id'),{decision:'approve',reason_code:'synthetic_checked',expected_digest:target},deps),'approval_id');};
 const payload:DomainRecord={currency_config_id:'synthetic_currency',currency_code:'SYN',provider:'synthetic_provider',rounding_expense_account:'supply_rounding_expense',rounding_liability_account:'payable_rounding_accrual',rounding_release_threshold:'0.000000000001',adjustment_loss_account:'settled_adjustment_loss',consumed_refund_loss_policy_id:'synthetic_policy',monetary_scale_version_id:'synthetic_scale',native_unit:'SYNTHETIC_NATIVE_CREDIT',native_to_money:'1',ledger_scale:12,native_scale:8,channel_scale:2,calculation_scale:18,rounding_mode:'down',fee_fraction:'0',tax_fraction:'0',sharing_fraction:'0.5',reserve_fraction:'0.2',allocation_order:'fifo',channel_config_id:'synthetic_channel',merchant_id:'synthetic_merchant',legal_terms_version_id:'synthetic_terms',quote_ttl_seconds:900,native_instance:'synthetic_instance',native_epoch:'1',native_actor_ref:'synthetic_writer',native_contract_digest:digest('synthetic_contract'),minimum_payout:'0.01',maximum_payout:'1000',mixed_sources_enabled:false,weekly_timezone:'Asia/Taipei',weekly_wait_seconds:0,reserve_hold_seconds:0,checkout_origins:['https://synthetic.invalid']};
 const policyId='synthetic_policy',a=approve('financial_policy',policyId,digest(payload));s.financialPolicies[policyId]={policy_id:policyId,version:'1',state:'active',payload,payload_digest:digest(payload),environment:'synthetic',effective_at:'2026-11-01T00:00:00.000Z',expires_at:later,revoked_at:null,approval_ids:[a],simulation:false};
 const p=financialPolicy(s,deps,policyId),con=s.consumers[consumer.consumerId!]!;Object.assign(con,{currency_policy_id:policyId,native_user_id:'synthetic_native_user',native_user_ref:'synthetic_native_user',native_instance:'synthetic_instance',native_epoch:'1'});
 let seq=0;const signingKey=Buffer.from('synthetic-test-only-not-a-credential');
 const evidence=(kind:string,subject:string,payload:DomainRecord,target=digest(payload),method:EvidenceMethod='native_http_verifier')=>{
   const input={kind,subject_id:subject,target_digest:target,payload,environment:'synthetic',instance:'synthetic_instance',epoch:'1',issued_at:clock,expires_at:later,source_ref:'synthetic-fixture/'+String(++seq),simulation:false};
   const expected={kind,subject_id:subject,target_digest:target,payload,payload_digest:digest(payload),environment:'synthetic',instance:'synthetic_instance',epoch:'1',issued_at:clock,expires_at:later,source_ref:input.source_ref,simulation:false};
   const signature=createHmac('sha256',signingKey).update(canonical(expected)).digest();
   return str(registerEvidence(s,input,deps,{authorityId:'synthetic-hmac-verifier',method,environment:'synthetic',allowedKinds:[kind],instance:'synthetic_instance',epoch:'1',verify:receipt=>timingSafeEqual(createHmac('sha256',signingKey).update(canonical(receipt)).digest(),signature)}),'evidence_id');
 };
 const context=(user:User,body:DomainRecord={},id?:string)=>new Context(s,deps,actor(user),{params:id?{id}:{},query:{},headers:{},body});
 const order=(n='10')=>{handleFinancialCommerce(context(consumer,{purpose:'top_up',requested_amount:policyMoney(p,n),channel_config_id:payload.channel_config_id!}),'createQuote');const q=Object.values(s.quotes).at(-1)!;commerce(context(consumer,{quote_version:q.quote_version!,quote_digest:q.quote_digest!,legal_terms_version_id:payload.legal_terms_version_id!},str(q,'quote_id')),'acceptQuote');const ctx=context(consumer,{quote_id:q.quote_id!,quote_version:q.quote_version!,quote_digest:q.quote_digest!}),key='synthetic-api-request-'+randomUUID();ctx.input.headers['idempotency-key']=key;s.idempotency[JSON.stringify(['createPaymentOrder',consumer.id,'',key])]={idempotency_id:randomUUID(),key,operation:'createPaymentOrder',actor_id:consumer.id,subject_id:'',state:'in_progress',digest:digest(ctx.body),environment:'synthetic',created_at:clock};handleFinancialCommerce(ctx,'createPaymentOrder');return Object.values(s.payments).at(-1)!;};
 const paymentFact=(o:DomainRecord,tx='synthetic_tx',event='synthetic_event'):DomainRecord=>({order_id:o.order_id!,provider:'synthetic_provider',merchant_id:payload.merchant_id!,channel_config_id:payload.channel_config_id!,transaction_id:tx,event_id:event,conclusion:'received',amount:o.gross!,occurred_at:clock});
 return {s,deps,p,payload,policyId,consumer,supplier,preparer,reviewer,actor,context,evidence,approve,order,paymentFact,clock:(v:string)=>clock=v};
}
