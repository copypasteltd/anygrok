import { Context } from './context.js';
import {assertRefundOriginalPaymentAvailable,freezeRefundControl,assertRefundStopDrainFact,assertRefundControlFreshClaim,assertRefundOriginalSubtractFact,routeRefundCashConflictToReview} from './refund-control.js';
import type { DomainRecord, EngineDependencies, EngineResult, PlatformState } from './types.js';
import { D, add, decimal, subtract } from './money.js';
import { assertPolicyMoney, financialPolicy, moneyToNative, policyForMoney, policyMoney, quoteAmounts } from './financial-policy.js';
import { financialAtomic, financialCase, financialFact, assertCurrentFinancialRisk, assertTwoFinancialApprovers } from './financial-evidence.js';
import { assertApprovalRecords } from './evidence-registry.js';
import { postJournal, type JournalLine } from './journal.js';
import { prepareSettlement, reviewSettlement, releaseReserve } from './settlement-service.js';
import { buildLateAdjustment, consumedAllocationSnapshot, validateConsumedAllocationParts, reverseConsumedAllocationEarnings, proposeLateAllocationCorrection, applyLateAllocationCorrection } from './revenue.js';
import { after, assert, bump, digest, object, required, str, strings, text } from './utils.js';

export function financialQuoteDigest(q:DomainRecord):string{return digest({quote_id:q.quote_id,quote_version:q.quote_version,consumer_id:q.consumer_id,beneficiary_id:q.beneficiary_id,terms:q.terms,issued_at:q.issued_at,expires_at:q.expires_at});}
function operation(s:PlatformState,d:EngineDependencies,kind:string,type:string,id:string,owner:string,intent:DomainRecord):DomainRecord{
 const opid=d.id(),row:DomainRecord={operation_id:opid,kind,subject_type:type,subject_id:id,user_id:owner,consumer_id:s.users[owner]?.consumerId??null,status:'queued',effect_state:'none',remote_effect:'not_sent',intent,intent_digest:digest(intent),send_fence:'0',revision:'1',manual_hold:false,handling_case_id:null,created_at:d.now(),updated_at:d.now(),simulation:s.demo,status_url:'/api/v1/operations/'+opid};s.operations[opid]=row;const out=d.id();s.outbox[out]={outbox_id:out,operation_id:opid,business_key:'operation/'+opid,topic:kind,aggregate_id:id,state:'ready',created_at:d.now(),simulation:s.demo};return row;
}
function finish(s:PlatformState,d:EngineDependencies,op:DomainRecord,status='succeeded'):void{op.status=status;op.effect_state=status==='succeeded'?'confirmed':'none';op.remote_effect='verified';op.updated_at=d.now();op.manual_hold=false;bump(op);for(const row of Object.values(s.outbox))if(row.operation_id===op.operation_id)row.state='done';}
function checkQuote(c:Context,q:DomainRecord):DomainRecord{
 assert(q.quote_digest===financialQuoteDigest(q)&&q.quote_digest===c.body.quote_digest&&q.quote_version===c.body.quote_version,'QUOTE_VERSION_MISMATCH');assert(str(q,'expires_at')>c.now,'QUOTE_EXPIRED');assert(q.state==='accepted'&&!q.linked_order_id,'QUOTE_ALREADY_USED');return object(q.terms);
}

function payoutFundingSources(s:PlatformState,supplierId:string,currency:string,amount:string):DomainRecord[]{
 const sources=Object.values(s.journals).filter(j=>j.currency===currency&&['settlement','settlement_adjustment','reserve_release','rounding_release'].includes(str(j,'kind'))&&(j.lines as DomainRecord[]).some(l=>l.owner===supplierId&&l.account==='payable_available'&&l.side==='credit')).sort((a,b)=>str(a,'posted_at').localeCompare(str(b,'posted_at'))||str(a,'journal_id').localeCompare(str(b,'journal_id'))),result:DomainRecord[]=[];let need=new D(amount);
 for(const j of sources){const jid=str(j,'journal_id'),credit=add(...(j.lines as DomainRecord[]).filter(l=>l.owner===supplierId&&l.account==='payable_available'&&l.side==='credit').map(l=>str(l,'amount'))),used=add(...Object.values(s.payouts).filter(p=>p.funds_position!=='released'&&Array.isArray(p.funding_sources)).flatMap(p=>(p.funding_sources as DomainRecord[]).filter(f=>f.journal_id===jid).map(f=>str(f,'amount')))),available=subtract(credit,used);if(new D(available).lte(0))continue;
    const n=D.min(need,available),earningIds=j.kind==='settlement'?[str(j,'source_id')]:j.kind==='settlement_adjustment'?[str(required(s.adjustments[str(j,'source_id')]),'original_earning_id')]:j.kind==='reserve_release'?[str(required(s.reserveHolds[str(j,'source_id')]),'earning_id')]:Object.values(s.roundingAccruals).filter(a=>a.scope_digest===Object.values(s.roundingReleases).find(r=>r.journal_id===jid)?.scope_digest).map(a=>str(a,'earning_id'));
    result.push({journal_id:jid,earning_ids:earningIds,amount:n.toFixed()});need=need.minus(n);if(need.isZero())break;
 }
 assert(need.isZero(),'PAYOUT_LINKED_FUNDING_REQUIRED');return result;
}

/** Production commerce does not use Context.demo money or demo provider switches. */
export function handleFinancialCommerce(c:Context,op:string):EngineResult|undefined{
 if(c.state.demo)return undefined;
 const s=c.state,b=c.body;
 switch(op){
 case 'createQuote':{
    const purpose=text(b.purpose);assert(['top_up','payout'].includes(purpose),'INVALID_QUOTE_PURPOSE',422);
    const p=policyForMoney(s,c.deps,b.requested_amount,b.policy_id?text(b.policy_id):undefined);assert(s.financialPolicies[p.id]?.state==='active','FINANCIAL_POLICY_INACTIVE',503);assertPolicyMoney(p,b.requested_amount,true);
    assert(b.channel_config_id===p.payload.channel_config_id,'CHANNEL_UNAVAILABLE',503);
    const subject=purpose==='top_up'?c.readyConsumer():c.supplier();let dest:DomainRecord|null=null;
    if(purpose==='top_up')assert(subject.currency_policy_id===p.id,'CONSUMER_POLICY_MISMATCH');
    else{assertCurrentFinancialRisk(s,str(subject,'supplier_id'));dest=c.owned(s.payoutAccounts,text(b.destination_id));assert(dest.destination_version===b.destination_version&&dest.verification_status==='verified'&&str(dest,'effective_after')<=c.now,'DESTINATION_VERSION_MISMATCH');financialFact(s,c.deps,str(dest,'verification_evidence_id'),'beneficiary_verification',str(dest,'payout_account_id'),str(dest,'verification_digest'));}
    const amounts=quoteAmounts(p,object(b.requested_amount).amount),native=moneyToNative(p,str(object(amounts.net),'amount'));
    assert(new D(str(native,'money_remainder')).isZero(),'NATIVE_CREDIT_QUANTIZATION_REQUIRES_REQUOTE');
    assert(new D(str(object(amounts.net),'amount')).gt(0)&&new D(str(native,'native_amount')).gt(0),'NET_AMOUNT_MUST_BE_POSITIVE');
    const id=c.id(),terms:DomainRecord={purpose,...amounts,execution_credit:purpose==='top_up'?amounts.net!:null,native_credit:purpose==='top_up'?native:null,destination_id:dest?.payout_account_id??null,destination_version:dest?.destination_version??null,policy_id:p.id,policy_digest:p.digest,fee_policy_version_id:p.id,legal_terms_version_id:p.payload.legal_terms_version_id!,channel_config_id:p.payload.channel_config_id!,merchant_id:p.payload.merchant_id!,environment:c.deps.environment!,native_instance:subject.native_instance??p.payload.native_instance??null,native_epoch:subject.native_epoch??p.payload.native_epoch??null};
    const ttl=p.payload.quote_ttl_seconds;assert(typeof ttl==='number'&&Number.isSafeInteger(ttl)&&ttl>0&&ttl<=86400,'QUOTE_TTL_UNAPPROVED',503);
    const row:DomainRecord={quote_id:id,quote_version:'1',consumer_id:purpose==='top_up'?subject.consumer_id!:null,beneficiary_id:purpose==='payout'?subject.supplier_id!:null,state:'issued',terms,issued_at:c.now,expires_at:after(c.now,ttl*1000),accepted_at:null,linked_order_id:null,user_id:c.user.id,simulation:false};row.quote_digest=financialQuoteDigest(row);s.quotes[id]=row;return c.ok('Quote',row,201);
 }
 case 'createPaymentOrder':{
    const con=c.readyConsumer(),q=c.owned(s.quotes,text(b.quote_id)),terms=checkQuote(c,q),p=financialPolicy(s,c.deps,str(terms,'policy_id'));
    assert(terms.purpose==='top_up'&&q.consumer_id===con.consumer_id&&terms.policy_digest===p.digest&&s.gates.payments?.stopped!==true,'PAYMENT_NOT_ALLOWED');
    const requestKey=c.input.headers['idempotency-key']??c.input.headers['Idempotency-Key'];const apiIdem=requestKey?s.idempotency[JSON.stringify(['createPaymentOrder',c.user.id,c.input.params.id??'',requestKey])]:null;
    assert(apiIdem&&typeof apiIdem.idempotency_id==='string','PAYMENT_API_IDEMPOTENCY_REQUIRED');
    const id=c.id(),intent:DomainRecord={order_id:id,quote_id:q.quote_id!,quote_digest:q.quote_digest!,policy_id:p.id,policy_digest:p.digest,merchant_order_ref:'payment/'+id,provider:p.payload.provider!,merchant_id:terms.merchant_id!,channel_config_id:terms.channel_config_id!,amount:terms.gross!,environment:c.deps.environment!},o=operation(s,c.deps,'create_payment','payment',id,c.user.id,intent);
    const row:DomainRecord={order_id:id,consumer_id:con.consumer_id!,quote_id:q.quote_id!,receipt_status:'created',fulfillment_status:'not_started',gross:terms.gross!,execution_credit:terms.execution_credit!,credit_operation_id:null,checkout_url:null,created_at:c.now,revision:'1',user_id:c.user.id,simulation:false,policy_id:p.id,operation_id:o.operation_id!,intent_digest:o.intent_digest!,idempotency_id:apiIdem.idempotency_id!,merchant_order_ref:'payment/'+id};s.payments[id]=row;
    const aid=c.id();s.paymentAttempts[aid]={attempt_id:aid,order_id:id,operation_id:o.operation_id!,merchant_ref:'payment/'+id,namespace:{environment:c.deps.environment!,provider:p.payload.provider!,merchant_id:terms.merchant_id!},ordinal:1,provider_order_ref:null,intent_digest:o.intent_digest!,state:'prepared',remote_effect:'not_sent',created_at:c.now,simulation:false};row.payment_attempt_id=aid;q.state='linked';q.linked_order_id=id;return c.accepted(o);
 }
 case 'createPayout':{
    const supplier=c.supplier(),sid=str(supplier,'supplier_id'),q=c.owned(s.quotes,text(b.quote_id)),terms=checkQuote(c,q),p=financialPolicy(s,c.deps,str(terms,'policy_id'));
    assert(terms.purpose==='payout'&&q.beneficiary_id===sid&&terms.destination_version===b.destination_version&&terms.policy_digest===p.digest,'QUOTE_SUBJECT_MISMATCH');
    assertCurrentFinancialRisk(s,sid);const dest=c.owned(s.payoutAccounts,str(terms,'destination_id'));
    assert(dest.destination_version===terms.destination_version&&dest.verification_status==='verified'&&str(dest,'effective_after')<=c.now,'DESTINATION_VERSION_MISMATCH');
    const evidenceId=str(dest,'verification_evidence_id');financialFact(s,c.deps,evidenceId,'beneficiary_verification',str(dest,'payout_account_id'),str(dest,'verification_digest'));
    const amount=str(object(terms.gross),'amount');assert(new D(amount).gte(decimal(p.payload.minimum_payout,p.channelScale))&&new D(amount).lte(decimal(p.payload.maximum_payout,p.channelScale)),'PAYOUT_LIMIT');
    const apiKey=c.input.headers['idempotency-key']??c.input.headers['Idempotency-Key'],api=apiKey?s.idempotency[JSON.stringify(['createPayout',c.user.id,c.input.params.id??'',apiKey])]:null,stepId=c.input.headers['x-step-up-id']??c.input.headers['X-Step-Up-Id'],step=stepId?s.stepUps[stepId]:null;assert(api&&typeof api.idempotency_id==='string'&&step&&step.user_id===c.user.id&&step.action==='createPayout'&&step.consumed_at===c.now,'PAYOUT_API_EVIDENCE_REQUIRED');
    const fundingSources=payoutFundingSources(s,sid,p.currency,amount);const id=c.id();const reservation=postJournal(s,{businessKey:'payout-reserve/'+id,kind:'payout_reserve',currency:p.currency,sourceId:id,simulation:false,policyId:p.id,evidenceIds:[evidenceId],lines:[{owner:sid,account:'payable_available',normal:'credit',side:'debit',amount,nonnegative:true},{owner:sid,account:'payable_withdrawal_reserved',normal:'credit',side:'credit',amount,nonnegative:true}]},c.deps);
    const intent:DomainRecord={payout_id:id,merchant_payout_ref:'payout/'+id,quote_digest:q.quote_digest!,destination_id:dest.payout_account_id!,destination_version:dest.destination_version!,gross:terms.gross!,fee:terms.fee!,tax:terms.tax!,net:terms.net!,merchant_id:terms.merchant_id!,channel_config_id:terms.channel_config_id!,policy_id:p.id,policy_digest:p.digest,environment:c.deps.environment!};const o=operation(s,c.deps,'payout','payout',id,c.user.id,intent);
    const row:DomainRecord={payout_id:id,quote_id:q.quote_id!,quote_version:q.quote_version!,quote_digest:q.quote_digest!,payout_account_id:dest.payout_account_id!,destination_version:dest.destination_version!,status:'review_required',gross:terms.gross!,fee:terms.fee!,tax:terms.tax!,net:terms.net!,funds_position:'withdrawal_reserved',effect_state:'none',remote_effect:'not_sent',operation_id:o.operation_id!,intent_digest:o.intent_digest!,created_at:c.now,revision:'1',supplier_id:sid,user_id:c.user.id,simulation:false,policy_id:p.id,send_fence:'0',funding_sources:fundingSources,idempotency_id:api.idempotency_id!,step_up_id:stepId!,reserve_journal_id:reservation.journal_id!,approved_by:null};s.payouts[id]=row;
    const aid=c.id();s.payoutAttempts[aid]={attempt_id:aid,payout_id:id,operation_id:o.operation_id!,merchant_ref:intent.merchant_payout_ref!,ordinal:1,namespace:{environment:c.deps.environment!,provider:p.payload.provider!,merchant_id:terms.merchant_id!},created_at:c.now,intent_digest:o.intent_digest!,state:'prepared',remote_effect:'not_sent',simulation:false};q.linked_order_id=id;q.state='consumed';return c.accepted(o);
 }
 case 'cancelPayout':{
    const row=c.owned(s.payouts),o=required(s.operations[str(row,'operation_id')]);assert(!['paid','cancelled','definitively_failed','rejected'].includes(str(row,'status')),'PAYOUT_TERMINAL');
    if(o.remote_effect==='not_sent'){releaseFinancialPayout(s,c.deps,row,str(s.payoutAccounts[str(row,'payout_account_id')]!,'verification_evidence_id'));row.status='cancelled';o.send_fence=(BigInt(str(o,'send_fence'))+1n).toString();finish(s,c.deps,o,'definitively_not_applied');}
    else{row.status='cancel_requested';row.manual_hold=true;o.manual_hold=true;}
    bump(row);return c.accepted(o);
 }
 case 'requestRefund':{
    const order=c.owned(s.payments),con=c.readyConsumer(),p=financialPolicy(s,c.deps,str(order,'policy_id')),money=assertPolicyMoney(p,b.requested_amount,true),amount=str(money,'amount');
    assert(order.consumer_id===con.consumer_id&&order.receipt_status==='confirmed'&&order.fulfillment_status==='credited','PAYMENT_NOT_CREDITED');
    assertRefundOriginalPaymentAvailable(s,str(order,'order_id'));
    const lots=Object.values(s.fundingLots).filter(l=>l.order_id===order.order_id&&l.state==='active'&&l.source_kind==='paid');assert(new D(add(...lots.map(l=>str(l,'remaining')))).gte(amount),'REFUND_EXCEEDS_UNCONSUMED');
    const id=c.id(),row:DomainRecord={refund_id:id,order_id:order.order_id!,consumer_id:con.consumer_id!,requested_amount:money,status:'requested',stage:'awaiting_stop_drain_evidence',manual_hold:true,operation_id:null,policy_id:p.id,revision:'1',user_id:c.user.id,created_at:c.now,simulation:false};s.refunds[id]=row;con.barrier=true;freezeRefundControl(s,c.deps,id);return c.ok('Refund',row,201);
 }
 }
 return undefined;
}
export function recordPaymentReceipt(state:PlatformState,deps:EngineDependencies,orderId:string,evidenceId:string):DomainRecord{
 return financialAtomic(state,s=>{
    const order=required(s.payments[orderId]),q=required(s.quotes[str(order,'quote_id')]),terms=object(q.terms),p=financialPolicy(s,deps,str(terms,'policy_id')),fact=financialFact(s,deps,evidenceId,'payment_receipt',orderId),namespace={environment:deps.environment!,provider:fact.provider!,merchant_id:fact.merchant_id!};
    const eventKey=digest({...namespace,event_id:fact.event_id!}),event=s.serviceInbox[eventKey];if(event){if(event.payload_digest!==digest(fact)){financialCase(s,deps,'payment',orderId,'PAYMENT_EVENT_CONFLICT',[evidenceId]);return {status:'conflict',case_required:true};}return required(s.paymentReceipts[str(event,'receipt_id')]);}
    const txKey=digest({...namespace,transaction_id:fact.transaction_id!}),existing=Object.values(s.paymentReceipts).find(r=>r.transaction_key===txKey);
    if(existing){if(existing.fact_digest!==digest({...fact,event_id:null})){financialCase(s,deps,'payment',orderId,'PAYMENT_TRANSACTION_CONFLICT',[evidenceId]);return existing;}s.serviceInbox[eventKey]={event_key:eventKey,payload_digest:digest(fact),receipt_id:existing.receipt_id!,simulation:s.demo};return existing;}
    const amount=decimal(object(fact.amount).amount,p.ledgerScale),id=deps.id();assert(fact.conclusion==='received'&&new D(amount).gt(0),'PAYMENT_RECEIPT_NOT_FINAL');
    const authorizedScope=fact.provider===p.payload.provider&&fact.merchant_id===terms.merchant_id&&fact.channel_config_id===terms.channel_config_id;
    const matches=authorizedScope&&fact.order_id===orderId&&object(fact.amount).currency_config_id===p.currency&&object(fact.amount).monetary_scale_version_id===p.scaleVersion&&new D(amount).eq(str(object(terms.gross),'amount'));
    const applied=matches&&order.receipt_status!=='confirmed'&&str(q,'expires_at')>str(fact,'occurred_at')&&!['cancelled','expired'].includes(str(q,'state'));
    const row:DomainRecord={receipt_id:id,order_id:orderId,transaction_id:fact.transaction_id!,transaction_key:txKey,namespace,amount:fact.amount!,fact_digest:digest({...fact,event_id:null}),evidence_id:evidenceId,payment_attempt_id:order.payment_attempt_id??null,merchant_order_ref:order.merchant_order_ref??null,currency_code:p.payload.currency_code!,cash_disposition:applied?'allocated':'unapplied',confirmed_at:deps.now(),policy_id:p.id,simulation:s.demo,journal_id:null};
    const lines:JournalLine[]=[{owner:'platform',account:'payment_clearing',normal:'debit',side:'debit',amount}];
    if(applied){for(const [key,owner,account,nonnegative] of [['net',str(order,'consumer_id'),'prepaid_paid',true],['fee','platform','fee_revenue',false],['tax','platform','tax_payable',false]] as const){const n=str(object(terms[key]),'amount');if(new D(n).gt(0))lines.push({owner,account,normal:'credit',side:'credit',amount:n,nonnegative});}}
    else lines.push({owner:'platform',account:'unapplied_receipts',normal:'credit',side:'credit',amount});
    if(authorizedScope&&object(fact.amount).currency_config_id===p.currency){const j=postJournal(s,{businessKey:'payment/'+txKey,kind:'payment_receipt',currency:p.currency,sourceId:id,simulation:s.demo,policyId:p.id,evidenceIds:[evidenceId],lines},deps);row.journal_id=j.journal_id!;}
    else row.cash_disposition=authorizedScope?'foreign_currency_unapplied':'untrusted_merchant_scope';
    s.paymentReceipts[id]=row;s.serviceInbox[eventKey]={event_key:eventKey,payload_digest:digest(fact),receipt_id:id,simulation:s.demo};
    if(!applied){financialCase(s,deps,'payment',orderId,matches?'DUPLICATE_OR_LATE_CASH_RECEIPT':'PAYMENT_BINDING_MISMATCH',[evidenceId]);return row;}
    const native=object(terms.native_credit),con=required(s.consumers[str(order,'consumer_id')]),creditId=deps.id(),intent:DomainRecord={credit_id:creditId,order_id:orderId,receipt_id:id,consumer_id:order.consumer_id!,amount:terms.execution_credit!,native_unit:native.native_unit!,native_amount:native.native_amount!,policy_id:p.id,policy_digest:p.digest,native_user_ref:con.native_user_id??con.native_user_ref!,native_instance:con.native_instance!,native_epoch:con.native_epoch!,native_actor_ref:p.payload.native_actor_ref!,native_contract_digest:p.payload.native_contract_digest!,idempotency_key:'credit/'+creditId};
    const o=operation(s,deps,'credit','payment',orderId,str(order,'user_id'),intent); // operation ID is fixed after creation; credit_id references it below.
    intent.credit_id=o.operation_id!;intent.idempotency_key='credit/'+str(o,'operation_id');o.intent=intent;o.intent_digest=digest(intent);const cid=str(o,'operation_id');
    s.creditOperations[cid]={credit_operation_id:cid,operation_id:cid,order_id:orderId,consumer_id:order.consumer_id!,amount:terms.execution_credit!,native_amount:native.native_amount!,status:'queued',effect_state:'none',remote_effect:'not_sent',manual_hold:false,intent_digest:o.intent_digest!,policy_id:p.id,revision:'1',user_id:order.user_id!,simulation:s.demo};
    const lid=deps.id(),initial=str(object(terms.execution_credit),'amount');s.fundingLots[lid]={lot_id:lid,consumer_id:order.consumer_id!,order_id:orderId,source_kind:'paid',source_ref:id,credit_operation_id:cid,credit_evidence_id:null,policy_id:p.id,initial,consumed:'0',refund_reserved:'0',refunded:'0',expired:'0',remaining:initial,state:'pending_credit',created_at:deps.now(),available_from:deps.now(),expires_at:null,simulation:s.demo};
    order.receipt_status='confirmed';order.fulfillment_status='credit_queued';order.credit_operation_id=cid;bump(order);return row;
 });
}
export function recordNativeCreditReceipt(state:PlatformState,deps:EngineDependencies,operationId:string,evidenceId:string):DomainRecord{
 return financialAtomic(state,s=>{
    const o=required(s.operations[operationId]),credit=required(s.creditOperations[operationId]),intent=object(o.intent),fact=financialFact(s,deps,evidenceId,'native_credit_receipt',operationId,str(o,'intent_digest'));
    for(const key of ['consumer_id','native_user_ref','native_instance','native_epoch','native_actor_ref','native_contract_digest','native_unit','native_amount','idempotency_key'])assert(fact[key]===intent[key],'CREDIT_ORIGINAL_RECEIPT_MISMATCH');
    assert(fact.conclusion==='applied'&&fact.operation_id===operationId&&fact.native_operation_ref&&fact.proof_scope==='original_operation','ORIGINAL_CREDIT_PROOF_REQUIRED');
    if(credit.status==='applied')return credit;
    assert(['submitting','result_unknown'].includes(str(credit,'status'))||o.remote_effect==='may_have_sent','CREDIT_NOT_DISPATCHED');
    credit.status='applied';credit.effect_state='confirmed';credit.remote_effect='verified';credit.evidence_id=evidenceId;credit.manual_hold=false;
    for(const l of Object.values(s.fundingLots).filter(l=>l.credit_operation_id===operationId)){assert(l.state==='pending_credit','CREDIT_LOT_STATE_CONFLICT');l.state='active';l.credit_evidence_id=evidenceId;}
    const order=required(s.payments[str(credit,'order_id')]);order.fulfillment_status='credited';bump(order);finish(s,deps,o);return credit;
 });
}

export function financeReviewDigest(row:DomainRecord):string{return digest({id:row.payout_id??row.refund_id??null,revision:row.revision,quote_digest:row.quote_digest??null,destination_version:row.destination_version??null,gross:row.gross??row.requested_amount,funding_sources:row.funding_sources??null,intent_digest:row.intent_digest??null,control_snapshot_digest:row.control_snapshot_digest??null});}
export function handleFinancialOperation(c:Context,op:string):EngineResult|undefined{
 switch(op){
 case 'releaseRounding':return {status:200,body:releaseRoundingAccrual(c.state,c.deps,text(c.body.scope_digest),text(c.body.amount),text(c.body.release_business_key),strings(c.body.approval_ids),text(c.body.evidence_id))};
 case 'proposeLateCorrection':return {status:201,body:proposeLateAllocationCorrection(c.state,c.deps,text(c.body.consumer_id),text(c.body.evidence_id),c.user.id)};
 case 'applyLateCorrection':return {status:200,body:applyLateAllocationCorrection(c.state,c.deps,c.input.params.id??'',strings(c.body.approval_ids))};
 case 'prepareConsumedRefund':return {status:201,body:prepareConsumedRefund(c.state,c.deps,text(c.body.order_id),text(c.body.evidence_id),c.user.id)};
 case 'approveConsumedRefund':return {status:200,body:approveConsumedRefund(c.state,c.deps,c.input.params.id??'',strings(c.body.approval_ids))};
 case 'chargebackAllocate':return {status:200,body:applyChargebackAllocation(c.state,c.deps,c.input.params.id??'',text(c.body.evidence_id),strings(c.body.approval_ids))};
 case 'previewSettlement':return prepareSettlement(c);
 case 'publishSettlement':return reviewSettlement(c);
 case 'releaseReserve':return releaseReserve(c);
 case 'decidePayout':{
    const row=required(c.state.payouts[c.input.params.id??'']),o=required(c.state.operations[str(row,'operation_id')]),scope=financeReviewDigest(row);
    assert(row.user_id!==c.user.id&&row.status==='review_required'&&o.remote_effect==='not_sent','PAYOUT_NOT_REVIEWABLE');
    assertApprovalRecords(c.state,{ids:strings(c.body.approval_ids),action:'payout_review',subjectId:str(row,'payout_id'),targetDigest:scope,requesterId:str(row,'user_id'),now:c.now,stage:'review'});
    assertCurrentFinancialRisk(c.state,str(row,'supplier_id'));
    if(c.state.demo)return undefined; // demo simulator remains explicitly labeled, after real approval lookup.
    if(c.body.decision==='approve'){
       const p=financialPolicy(c.state,c.deps,str(row,'policy_id')),dest=required(c.state.payoutAccounts[str(row,'payout_account_id')]);assert(dest.destination_version===row.destination_version&&dest.verification_status==='verified','DESTINATION_VERSION_MISMATCH');
       const proof=financialFact(c.state,c.deps,text(c.body.evidence_id),'risk_clearance',str(row,'supplier_id'),scope);assert(proof.risk_status==='clear'&&proof.cash_available===object(row.gross).amount,'PAYOUT_CASH_PROOF_REQUIRED');
       row.approval_ids=strings(c.body.approval_ids);row.approval_snapshot_digest=scope;row.approval_revision=row.revision!;row.approval_evidence_id=text(c.body.evidence_id);row.approved_by=c.user.id;row.status='approved';row.policy_digest=p.digest;
    }else{assert(c.body.decision==='reject','INVALID_DECISION',422);releaseFinancialPayout(c.state,c.deps,row,str(required(c.state.payoutAccounts[str(row,'payout_account_id')]),'verification_evidence_id'));row.status='rejected';finish(c.state,c.deps,o,'definitively_not_applied');}
    bump(row);return c.accepted(o);
 }
 case 'decideRefund':{
    const row=required(c.state.refunds[c.input.params.id??'']),scope=financeReviewDigest(row);assert(row.user_id!==c.user.id&&row.status==='requested','REFUND_NOT_REVIEWABLE');
    assertApprovalRecords(c.state,{ids:strings(c.body.approval_ids),action:'refund_review',subjectId:str(row,'refund_id'),targetDigest:scope,requesterId:str(row,'user_id'),now:c.now,stage:'review'});
    if(c.state.demo)return undefined;
    if(c.body.decision!=='approve'){assert(c.body.decision==='reject','INVALID_DECISION',422);row.status='rejected';return c.ok('Refund',row);}
    const fact=financialFact(c.state,c.deps,text(c.body.evidence_id),'stop_drain',str(row,'consumer_id'),scope),con=required(c.state.consumers[str(row,'consumer_id')]),p=financialPolicy(c.state,c.deps,str(row,'policy_id'));
    assertRefundOriginalPaymentAvailable(c.state,str(row,'order_id'),str(row,'refund_id'));
    assertRefundStopDrainFact(c.state,c.deps,str(row,'refund_id'),fact);
    assert(fact.consumer_id===row.consumer_id&&fact.all_entrypoints==='stopped'&&fact.inflight==='drained'&&fact.native_instance===con.native_instance&&fact.native_epoch===con.native_epoch&&con.barrier===true,'REFUND_STOP_DRAIN_REQUIRED');
    assert(!Object.values(c.state.creditOperations).some(x=>x.consumer_id===row.consumer_id&&['queued','submitting','result_unknown'].includes(str(x,'status'))),'UNRESOLVED_CREDIT_OPERATION');
    const amount=str(object(row.requested_amount),'amount'),lots=Object.values(c.state.fundingLots).filter(l=>l.order_id===row.order_id&&l.state==='active'&&l.source_kind==='paid').sort((a,b)=>str(a,'lot_id').localeCompare(str(b,'lot_id')));assert(new D(add(...lots.map(l=>str(l,'remaining')))).gte(amount),'REFUND_EXCEEDS_UNCONSUMED');
    let need=new D(amount);const reservations:DomainRecord[]=[];for(const l of lots){const n=D.min(need,str(l,'remaining'));if(n.isZero())continue;reservations.push({lot_id:l.lot_id!,amount:n.toFixed()});need=need.minus(n);}assert(need.isZero(),'REFUND_CONSERVATION');
    for(const part of reservations){const l=required(c.state.fundingLots[str(part,'lot_id')]);l.remaining=subtract(str(l,'remaining'),str(part,'amount'));l.refund_reserved=add(str(l,'refund_reserved'),str(part,'amount'));}
    const native=moneyToNative(p,amount);assert(new D(str(native,'money_remainder')).isZero(),'REFUND_NATIVE_QUANTIZATION_MISMATCH');
    const intent:DomainRecord={refund_id:row.refund_id!,consumer_id:row.consumer_id!,order_id:row.order_id!,amount:row.requested_amount!,native_unit:p.nativeUnit,native_amount:native.native_amount!,native_user_ref:con.native_user_id??con.native_user_ref!,native_instance:con.native_instance!,native_epoch:con.native_epoch!,native_actor_ref:p.payload.native_actor_ref!,native_contract_digest:p.payload.native_contract_digest!,policy_id:p.id,policy_digest:p.digest,barrier_evidence_id:text(c.body.evidence_id)};
    const o=operation(c.state,c.deps,'native_subtract','refund',str(row,'refund_id'),str(row,'user_id'),intent);intent.idempotency_key='refund-reclaim/'+str(o,'operation_id');o.intent=intent;o.intent_digest=digest(intent);row.operation_id=o.operation_id!;row.drain_evidence_id=text(c.body.evidence_id);row.reservations=reservations;row.status='verifying';row.stage='reclaim_queued';row.approval_ids=strings(c.body.approval_ids);row.approval_snapshot_digest=scope;row.approval_revision=row.revision!;row.approved_by=c.user.id;row.manual_hold=false;bump(row);return c.accepted(o);
 }
 case 'buildFinancialAdjustment':{
    const a=buildLateAdjustment(c.state,c.deps,text(c.body.earning_id),text(c.body.evidence_id),strings(c.body.approval_ids));return {status:201,body:a};
 }
 }
 return undefined;
}
export type FinancialOutcome={kind:'unknown'|'not_found'|'receipt';evidence_id?:string;send_fence?:string};
export function claimFinancialJob(state:PlatformState,deps:EngineDependencies,operationId:string):DomainRecord{
 const o=required(state.operations[operationId]);assert(['credit','payout','refund','native_subtract','create_payment'].includes(str(o,'kind')),'NOT_FINANCIAL_JOB');
 assert(o.simulation===state.demo&&deps.demo===state.demo,'SIMULATION_SCOPE_MISMATCH');
 const intent=object(o.intent);assert(o.intent_digest===digest(intent),'FINANCIAL_INTENT_CHANGED');
 if(o.remote_effect!=='not_sent'||o.first_send_at||o.status!=='queued')return {kind:'query_original',operation_id:operationId,intent:structuredClone(intent),intent_digest:o.intent_digest!,send_fence:o.send_fence!};
 if(o.kind==='native_subtract'||o.kind==='refund')assertRefundControlFreshClaim(state,deps,operationId);
 const p=financialPolicy(state,deps,str(intent,'policy_id'));assert(p.digest===intent.policy_digest||o.kind==='create_payment','FINANCIAL_POLICY_CHANGED');
 const owner=required(state.users[str(o,'user_id')]);assert(owner.status==='active','ACCOUNT_RESTRICTED');
 if(o.kind==='payout'){
    const row=required(state.payouts[str(o,'subject_id')]),dest=required(state.payoutAccounts[str(row,'payout_account_id')]);assert(row.risk_hold!==true&&row.manual_hold!==true&&o.manual_hold!==true&&!Object.values(state.risks).some(r=>r.target_type==='payout'&&r.target_id===row.payout_id&&r.status!=='resolved'),'RISK_HOLD');assert(row.status==='approved'&&row.funds_position==='withdrawal_reserved'&&state.gates.payout_submission?.stopped!==true,'PAYOUT_NOT_APPROVED');assertCurrentFinancialRisk(state,str(row,'supplier_id'));
    assert(financeReviewDigest({...row,revision:row.approval_revision!})===row.approval_snapshot_digest&&row.intent_digest===o.intent_digest,'PAYOUT_REVIEW_SNAPSHOT_CHANGED');
    assert(dest.destination_version===intent.destination_version&&dest.verification_status==='verified','DESTINATION_VERSION_MISMATCH');assertApprovalRecords(state,{ids:strings(row.approval_ids),action:'payout_review',subjectId:str(row,'payout_id'),targetDigest:str(row,'approval_snapshot_digest'),requesterId:owner.id,now:deps.now(),stage:'review',requiredPermission:'payout:review'});
    const proof=financialFact(state,deps,str(row,'approval_evidence_id'),'risk_clearance',str(row,'supplier_id'),str(row,'approval_snapshot_digest'));assert(proof.risk_status==='clear','RISK_HOLD');
 }
 if(o.kind==='credit'){assert(state.gates.credit_submission?.stopped!==true,'CREDIT_STOPPED');const credit=required(state.creditOperations[operationId]),con=required(state.consumers[str(credit,'consumer_id')]);assert(con.status==='ready'&&con.barrier!==true&&(con.native_user_id??con.native_user_ref)===intent.native_user_ref&&con.native_instance===intent.native_instance&&con.native_epoch===intent.native_epoch,'CREDIT_SUBJECT_CHANGED');credit.status='submitting';credit.remote_effect='may_have_sent';}
 if(o.kind==='native_subtract'||o.kind==='refund'){const row=required(state.refunds[str(o,'subject_id')]);if(row.consumed_parts){assertConsumedRefundClaim(state,deps,o,row,intent);}else{assert(financeReviewDigest({...row,revision:row.approval_revision!})===row.approval_snapshot_digest,'REFUND_REVIEW_SNAPSHOT_CHANGED');assertApprovalRecords(state,{ids:strings(row.approval_ids),action:'refund_review',subjectId:str(row,'refund_id'),targetDigest:str(row,'approval_snapshot_digest'),requesterId:owner.id,now:deps.now(),stage:'review'});}}
 if(o.kind==='native_subtract'){const row=required(state.refunds[str(o,'subject_id')]);financialFact(state,deps,str(intent,'barrier_evidence_id'),'stop_drain',str(row,'consumer_id'),str(row,'approval_snapshot_digest'));assert(row.stage==='reclaim_queued'&&required(state.consumers[str(row,'consumer_id')]).barrier===true,'REFUND_BARRIER_REQUIRED');}
 if(o.kind==='refund')assert(required(state.refunds[str(o,'subject_id')]).stage==='cash_refund_queued','REFUND_RECLAIM_REQUIRED');
 if(['credit','native_subtract'].includes(str(o,'kind')))assert(new D(str(intent,'native_amount')).gt(0),'ZERO_NATIVE_WRITE_FORBIDDEN');
 o.status='submitting';o.effect_state='unknown';o.remote_effect='may_have_sent';o.first_send_at=deps.now();o.send_fence=(BigInt(str(o,'send_fence'))+1n).toString();bump(o);
 return {kind:'send_once',operation_id:operationId,intent:structuredClone(intent),intent_digest:o.intent_digest!,send_fence:o.send_fence!};
}
export function applyFinancialOutcome(state:PlatformState,deps:EngineDependencies,operationId:string,outcome:FinancialOutcome):DomainRecord{
 const o=required(state.operations[operationId]);if(outcome.send_fence!==undefined)assert(o.send_fence===outcome.send_fence,'STALE_FINANCIAL_WORKER');
 if(outcome.kind==='unknown'||outcome.kind==='not_found'){
    if(['succeeded','definitively_not_applied'].includes(str(o,'status')))return o;
    assert(o.remote_effect==='may_have_sent','FINANCIAL_JOB_NOT_SENT');o.status='result_unknown';o.effect_state='unknown';o.manual_hold=true;
    const row=o.kind==='credit'?state.creditOperations[operationId]:o.kind==='payout'?state.payouts[str(o,'subject_id')]:state.refunds[str(o,'subject_id')];if(row){row.status='result_unknown';row.effect_state='unknown';row.manual_hold=true;}
    const c=financialCase(state,deps,str(o,'subject_type'),str(o,'subject_id'),outcome.kind==='not_found'?'ORIGINAL_NOT_FOUND_NOT_FINAL':'REMOTE_RESULT_UNKNOWN');o.handling_case_id=c.case_id!;return o;
 }
 const id=required(outcome.evidence_id,'FINANCIAL_RECEIPT_REQUIRED');
 if(o.kind==='credit')return recordNativeCreditReceipt(state,deps,operationId,id);
 if(o.kind==='payout')return recordPayoutReceipt(state,deps,operationId,id);
 if(o.kind==='native_subtract')return recordRefundReclaimReceipt(state,deps,operationId,id);
 if(o.kind==='refund')return recordRefundReceipt(state,deps,operationId,id);
 if(o.kind==='create_payment'){
    if(state.evidenceRecords[id]?.kind==='payment_receipt'){financialFact(state,deps,id,'payment_receipt',str(o,'subject_id'),str(o,'intent_digest'));const receipt=recordPaymentReceipt(state,deps,str(o,'subject_id'),id),current=required(state.operations[operationId]);if(receipt.cash_disposition==='allocated')finish(state,deps,current);else{current.status='result_unknown';current.manual_hold=true;current.handling_case_id=financialCase(state,deps,'payment',str(current,'subject_id'),'CASH_RECEIPT_REQUIRES_REVIEW',[id]).case_id!;}return receipt;}
    const fact=financialFact(state,deps,id,'checkout_session',str(o,'subject_id'),str(o,'intent_digest')),intent=object(o.intent),order=required(state.payments[str(o,'subject_id')]);assert(fact.merchant_id===intent.merchant_id&&fact.order_id===intent.order_id,'CHECKOUT_BINDING_MISMATCH');
    const url=new URL(str(fact,'checkout_url')),p=financialPolicy(state,deps,str(intent,'policy_id'));assert(url.protocol==='https:'&&!url.username&&!url.password&&Array.isArray(p.payload.checkout_origins)&&p.payload.checkout_origins.includes(url.origin),'CHECKOUT_URL_NOT_APPROVED');order.checkout_url=url.toString();order.receipt_status='awaiting_confirmation';finish(state,deps,o);return order;
 }
 assert(false,'FINANCIAL_RECEIPT_KIND_UNSUPPORTED');
}
export function recordPayoutReceipt(state:PlatformState,deps:EngineDependencies,operationId:string,evidenceId:string):DomainRecord{
 return financialAtomic(state,s=>{
    const o=required(s.operations[operationId]),row=required(s.payouts[str(o,'subject_id')]),intent=object(o.intent),p=financialPolicy(s,deps,str(row,'policy_id')),fact=financialFact(s,deps,evidenceId,'payout_receipt',operationId,str(o,'intent_digest'));
    const same=fact.provider===p.payload.provider&&['merchant_payout_ref','merchant_id','destination_version','environment'].every(k=>fact[k]===intent[k])&&digest(fact.net)===digest(intent.net)&&digest(fact.fee)===digest(intent.fee)&&digest(fact.tax)===digest(intent.tax);
    if(!same){financialCase(s,deps,'payout',str(row,'payout_id'),'PAYOUT_RECEIPT_CONFLICT',[evidenceId]);row.manual_hold=true;return row;}
    const event=digest({provider:fact.provider,merchant_id:fact.merchant_id,event:fact.event_id});if(s.serviceInbox[event]){assert(s.serviceInbox[event]!.payload_digest===digest(fact),'PAYOUT_EVENT_CONFLICT');return row;}
    s.serviceInbox[event]={event_key:event,payload_digest:digest(fact),subject_id:row.payout_id!,evidence_id:evidenceId,simulation:s.demo};
    if(fact.conclusion==='paid'){
        const tx=digest({provider:fact.provider,merchant_id:fact.merchant_id,transaction:fact.transaction_id}),prior=Object.values(s.payoutAttempts).find(a=>a.transaction_key===tx);if(prior)return row;
        const aid=deps.id();s.payoutAttempts[aid]={attempt_id:aid,kind:'cash_result',operation_id:operationId,payout_id:row.payout_id!,transaction_key:tx,transaction_id:fact.transaction_id!,evidence_id:evidenceId,amount:fact.net!,created_at:deps.now(),simulation:s.demo};
        const gross=str(object(row.gross),'amount'),sid=str(row,'supplier_id');
        if(row.status==='paid'||row.funds_position!=='withdrawal_reserved'){
            const net=str(object(fact.net),'amount');if(new D(net).gt(0))postJournal(s,{businessKey:'payout-abnormal/'+tx,kind:'abnormal_outbound_payment',currency:p.currency,sourceId:aid,simulation:s.demo,policyId:p.id,evidenceIds:[evidenceId],lines:[{owner:'platform',account:'abnormal_payment_loss',normal:'debit',side:'debit',amount:net},{owner:'platform',account:'payment_clearing',normal:'debit',side:'credit',amount:net}]},deps);financialCase(s,deps,'payout',str(row,'payout_id'),'ADDITIONAL_CASH_PAYOUT',[evidenceId]);return row;
        }
        const lines:JournalLine[]=[{owner:sid,account:'payable_withdrawal_reserved',normal:'credit',side:'debit',amount:gross,nonnegative:true}];
        for(const [key,account,normal] of [['net','payment_clearing','debit'],['fee','payout_fee_revenue','credit'],['tax','tax_payable','credit']] as const){const n=str(object(row[key]),'amount');if(new D(n).gt(0))lines.push({owner:'platform',account,normal,side:'credit',amount:n});}
        const j=postJournal(s,{businessKey:'payout-paid/'+str(row,'payout_id'),kind:'payout_paid',currency:p.currency,sourceId:aid,simulation:s.demo,policyId:p.id,evidenceIds:[evidenceId],lines},deps);row.resolution_journal_id=j.journal_id!;row.status='paid';row.funds_position='paid';row.effect_state='confirmed';row.remote_effect='verified';row.paid_at=deps.now();row.manual_hold=false;finish(s,deps,o);
    }else if(fact.conclusion==='definitively_not_paid'&&row.status!=='paid'){
        assert(fact.finality==='cannot_pay_later'&&fact.original_submission_closed===true,'PAYOUT_FINALITY_REQUIRED');releaseFinancialPayout(s,deps,row,evidenceId);row.status='definitively_failed';finish(s,deps,o,'definitively_not_applied');
    }else if(row.status!=='paid'){o.status='result_unknown';o.manual_hold=true;row.status='result_unknown';row.manual_hold=true;}
    return row;
 });
}
export function recordRefundReclaimReceipt(state:PlatformState,deps:EngineDependencies,operationId:string,evidenceId:string):DomainRecord{
 return financialAtomic(state,s=>{
    const o=required(s.operations[operationId]),row=required(s.refunds[str(o,'subject_id')]),intent=object(o.intent),fact=financialFact(s,deps,evidenceId,'native_subtract_receipt',operationId,str(o,'intent_digest'));
    assertRefundOriginalSubtractFact(s,deps,operationId,fact);
    for(const k of ['consumer_id','native_user_ref','native_instance','native_epoch','native_actor_ref','native_contract_digest','native_amount','native_unit','idempotency_key'])assert(fact[k]===intent[k],'REFUND_RECLAIM_ORIGINAL_MISMATCH');
    assert(fact.conclusion==='applied'&&fact.proof_scope==='original_operation'&&fact.native_operation_ref,'REFUND_RECLAIM_PROOF_REQUIRED');if(row.stage==='cash_refund_queued'||row.status==='confirmed')return row;
    const p=financialPolicy(s,deps,str(row,'policy_id')),amount=str(object(row.requested_amount),'amount');postJournal(s,{businessKey:'refund-control/'+str(row,'refund_id'),kind:'refund_control',currency:p.currency,sourceId:str(row,'refund_id'),simulation:s.demo,policyId:p.id,evidenceIds:[evidenceId],lines:[{owner:str(row,'consumer_id'),account:'prepaid_paid',normal:'credit',side:'debit',amount,nonnegative:true},{owner:str(row,'consumer_id'),account:'refund_payable',normal:'credit',side:'credit',amount,nonnegative:true}]},deps);
    const payment=required(s.payments[str(row,'order_id')]),receipt=Object.values(s.paymentReceipts).find(r=>r.order_id===row.order_id&&r.cash_disposition==='allocated');assert(receipt,'REFUND_ORIGINAL_RECEIPT_REQUIRED');
    const nextIntent:DomainRecord={refund_id:row.refund_id!,order_id:row.order_id!,consumer_id:row.consumer_id!,original_transaction_id:receipt.transaction_id!,merchant_ref:'refund/'+str(row,'refund_id'),merchant_id:object(receipt.namespace).merchant_id!,amount:row.requested_amount!,policy_id:p.id,policy_digest:p.digest,environment:deps.environment!,provider:object(receipt.namespace).provider!,reclaim_evidence_id:evidenceId};const next=operation(s,deps,'refund','refund',str(row,'refund_id'),str(payment,'user_id'),nextIntent);row.operation_id=next.operation_id!;row.reclaim_operation_id=operationId;row.reclaim_evidence_id=evidenceId;row.stage='cash_refund_queued';row.status='verifying';finish(s,deps,o);return row;
 });
}
export function recordRefundReceipt(state:PlatformState,deps:EngineDependencies,operationId:string,evidenceId:string):DomainRecord{
 return financialAtomic(state,s=>{
    const o=required(s.operations[operationId]),row=required(s.refunds[str(o,'subject_id')]),intent=object(o.intent),fact=financialFact(s,deps,evidenceId,'refund_receipt',operationId,str(o,'intent_digest')),p=financialPolicy(s,deps,str(row,'policy_id'));
    assert(fact.original_transaction_id===intent.original_transaction_id&&fact.merchant_ref===intent.merchant_ref&&fact.merchant_id===intent.merchant_id&&fact.provider===intent.provider&&digest(fact.amount)===digest(intent.amount),'REFUND_RECEIPT_BINDING_MISMATCH');
    if(row.status==='confirmed')return row;
    if(fact.conclusion!=='refunded'){o.status='result_unknown';row.status='result_unknown';row.manual_hold=true;return row;}
    const amount=str(object(row.requested_amount),'amount');postJournal(s,{businessKey:'refund-paid/'+str(row,'refund_id'),kind:'refund_paid',currency:p.currency,sourceId:str(row,'refund_id'),simulation:s.demo,policyId:p.id,evidenceIds:[evidenceId],lines:[{owner:str(row,'consumer_id'),account:'refund_payable',normal:'credit',side:'debit',amount,nonnegative:true},{owner:'platform',account:'payment_clearing',normal:'debit',side:'credit',amount}]},deps);
    for(const part of row.reservations as DomainRecord[]){const l=required(s.fundingLots[str(part,'lot_id')]);l.refund_reserved=subtract(str(l,'refund_reserved'),str(part,'amount'));l.refunded=add(str(l,'refunded'),str(part,'amount'));}row.status='confirmed';row.stage='refunded';row.manual_hold=false;row.transaction_id=fact.transaction_id!;finish(s,deps,o);routeRefundCashConflictToReview(s,deps,str(row,'order_id'),evidenceId);return row;
 });
}
export function reconcileFinancialBoundary(state:PlatformState,deps:EngineDependencies,consumerId:string,evidenceId:string):DomainRecord{
 const f=financialFact(state,deps,evidenceId,'financial_boundary',consumerId),p=financialPolicy(state,deps,str(f,'policy_id')),expected=new D(decimal(f.opening,p.nativeScale)).plus(decimal(f.verified_add,p.nativeScale)).minus(decimal(f.verified_subtract,p.nativeScale)).minus(decimal(f.verified_consumption,p.nativeScale)).plus(decimal(f.approved_other,p.nativeScale,true)),difference=new D(decimal(f.closing,p.nativeScale,true)).minus(expected).toFixed(),complete=f.continuation===null&&Array.isArray(f.gaps)&&f.gaps.length===0&&f.counter_coverage==='complete'&&f.boundary==='stopped_drained';
 const key=digest({consumerId,window_start:f.window_start,window_end:f.window_end,native_instance:f.native_instance,native_epoch:f.native_epoch}),prior=Object.values(state.reconciliationRuns).find(r=>r.business_key===key&&r.evidence_id===evidenceId);if(prior)return prior;
 const id=deps.id(),row:DomainRecord={reconciliation_id:id,business_key:key,consumer_id:consumerId,window_start:f.window_start!,window_end:f.window_end!,status:!complete?'partial':new D(difference).isZero()?'matched':'difference',difference,individual_debit_proof: false,evidence_id:evidenceId,created_at:deps.now(),simulation:state.demo};state.reconciliationRuns[id]=row;
 if(!complete||!new D(difference).isZero()){required(state.consumers[consumerId]).allocation_state='held';financialCase(state,deps,'consumer',consumerId,'FINANCIAL_BOUNDARY_'+str(row,'status'),[evidenceId]);}
 return row; // Aggregate equality never creates a committed debit or releases a hold.
}
export function prepareWeeklySettlements(state:PlatformState,deps:EngineDependencies,policyId:string,actor:Context['actor'],coverageEvidenceId:string):EngineResult{
 const p=financialPolicy(state,deps,policyId);assert(p.payload.weekly_timezone==='Asia/Taipei','WEEKLY_TIMEZONE_UNSUPPORTED');const wait=p.payload.weekly_wait_seconds;assert(typeof wait==='number'&&Number.isSafeInteger(wait)&&wait>=0,'WEEKLY_WAIT_UNAPPROVED');
 const local=new Date(Date.parse(deps.now())+8*3600000-wait*1000);const day=local.getUTCDay(),days=(day+6)%7;local.setUTCDate(local.getUTCDate()-days);local.setUTCHours(0,0,0,0);const end=new Date(local.getTime()-8*3600000).toISOString(),start=new Date(Date.parse(end)-7*86400000).toISOString();
 const c=new Context(state,deps,actor,{params:{},query:{},headers:{},body:{period_start:start,period_end:end,policy_id:policyId,coverage_evidence_id:coverageEvidenceId,currency_config_id:p.currency,timezone_config_id:p.payload.timezone_config_id??null,sharing_rule_version_id:p.id,evidence_watermark:'coverage/'+coverageEvidenceId}});return prepareSettlement(c);
}



/** Fresh consumed-refund send rechecks original cash and the exact reviewed plan; sent jobs only query. */
function assertConsumedRefundClaim(state:PlatformState,deps:EngineDependencies,op:DomainRecord,row:DomainRecord,intent:DomainRecord):void {
 const refundId=str(row,'refund_id'),orderId=str(row,'order_id'),order=required(state.payments[orderId]),consumer=required(state.consumers[str(row,'consumer_id')]),p=financialPolicy(state,deps,str(row,'policy_id'));
 assert(op.kind==='refund'&&op.subject_id===refundId&&row.operation_id===op.operation_id&&op.user_id===row.user_id&&op.consumer_id===row.consumer_id&&order.consumer_id===row.consumer_id&&order.user_id===row.user_id&&consumer.user_id===row.user_id&&consumer.status==='ready'&&order.receipt_status==='confirmed'&&order.fulfillment_status==='credited','CONSUMED_REFUND_SUBJECT_CHANGED');
 const targets=[refundId,orderId,str(row,'consumer_id'),str(row,'user_id')];
 assert(row.status==='verifying'&&row.stage==='cash_refund_queued'&&row.manual_hold!==true&&row.risk_hold!==true&&op.manual_hold!==true&&consumer.barrier!==true&&consumer.risk_restricted!==true&&state.gates.refund_submission?.stopped!==true&&!Object.values(state.risks).some(r=>r.status!=='resolved'&&targets.includes(String(r.target_id)))&&!Object.values(state.reconciliationCases).some(r=>r.status!=='resolved'&&targets.includes(String(r.subject_id))),'CONSUMED_REFUND_CURRENT_HOLD');
 const receipts=Object.values(state.paymentReceipts).filter(r=>r.order_id===orderId&&r.cash_disposition==='allocated');assert(receipts.length===1,'CONSUMED_REFUND_ORIGINAL_RECEIPT_REQUIRED');
 const receipt=receipts[0]!,ns=object(receipt.namespace),paid=financialFact(state,deps,str(receipt,'evidence_id'),'payment_receipt',orderId),terms=object(required(state.quotes[str(order,'quote_id')]).terms);
 assert(paid.conclusion==='received'&&paid.order_id===orderId&&paid.transaction_id===receipt.transaction_id&&paid.merchant_id===ns.merchant_id&&paid.provider===ns.provider&&paid.provider===p.payload.provider&&paid.merchant_id===terms.merchant_id&&paid.channel_config_id===terms.channel_config_id&&ns.environment===deps.environment&&receipt.policy_id===p.id&&digest(paid.amount)===digest(receipt.amount)&&digest(paid.amount)===digest(terms.gross)&&digest(paid.amount)===digest(order.gross),'CONSUMED_REFUND_ORIGINAL_PAYMENT_CHANGED');
 const plan=financialFact(state,deps,str(row,'plan_evidence_id'),'consumed_refund_plan',orderId),amount=decimal(object(plan.amount).amount,p.channelScale),money=assertPolicyMoney(p,row.requested_amount,true);
 assert(order.policy_id===p.id&&row.policy_digest===p.digest&&p.payload.consumed_refund_loss_policy_id===p.id&&p.payload.adjustment_loss_account==='settled_adjustment_loss'&&plan.order_id===orderId&&plan.policy_digest===p.digest&&(plan.policy_id===undefined||plan.policy_id===p.id)&&plan.original_transaction_id===receipt.transaction_id&&plan.reason_key===row.consumed_reason_key&&digest(plan)===row.plan_digest&&digest(assertPolicyMoney(p,plan.amount,true))===digest(money)&&Array.isArray(plan.allocation_parts),'CONSUMED_REFUND_PLAN_CHANGED');
 const priorSources={...state,refunds:Object.fromEntries(Object.entries(state.refunds).filter(([id])=>id!==refundId)),adjustments:Object.fromEntries(Object.entries(state.adjustments).filter(([,a])=>a.reason_key!=='consumed-refund/'+refundId))},parts=validateConsumedAllocationParts(priorSources,deps,orderId,plan.allocation_parts as DomainRecord[],amount),snapshot=consumedAllocationSnapshot(priorSources,orderId,parts),approvalDigest=digest({order_id:orderId,amount,reason_key:plan.reason_key,parts,source_snapshot_digest:snapshot,policy_digest:p.digest});
 assert(digest(parts)===digest(row.consumed_parts)&&row.source_snapshot_digest===snapshot&&row.approval_snapshot_digest===approvalDigest,'CONSUMED_REFUND_REVIEW_SNAPSHOT_CHANGED');
 const expectedIntent={refund_id:refundId,order_id:orderId,consumer_id:row.consumer_id!,original_transaction_id:receipt.transaction_id!,merchant_ref:'refund/'+refundId,merchant_id:ns.merchant_id!,amount:row.requested_amount!,policy_id:p.id,policy_digest:p.digest,environment:deps.environment!,consumed_plan_evidence_id:row.plan_evidence_id!,provider:ns.provider!};
 assert(digest(expectedIntent)===digest(intent),'CONSUMED_REFUND_INTENT_CHANGED');
 assertTwoFinancialApprovers(state,deps,strings(row.approval_ids),'consumed_refund',refundId,approvalDigest,str(row,'requested_by'),[str(row,'user_id')]);
}
export function prepareConsumedRefund(state:PlatformState,deps:EngineDependencies,orderId:string,evidenceId:string,requestedBy:string):DomainRecord {
 return financialAtomic(state,s=>{
    const order=required(s.payments[orderId]),p=financialPolicy(s,deps,str(order,'policy_id')),fact=financialFact(s,deps,evidenceId,'consumed_refund_plan',orderId),amount=decimal(object(fact.amount).amount,p.channelScale);
    assert(fact.order_id===orderId&&fact.policy_digest===p.digest&&object(fact.amount).currency_config_id===p.currency&&fact.reason_key&&Array.isArray(fact.allocation_parts),'CONSUMED_REFUND_PLAN_INVALID');
    const prior=Object.values(s.refunds).find(r=>r.consumed_reason_key===fact.reason_key);if(prior){assert(prior.plan_digest===digest(fact),'CONSUMED_REFUND_PLAN_CONFLICT');return prior;}
    assert(p.payload.consumed_refund_loss_policy_id===p.id&&p.payload.adjustment_loss_account==='settled_adjustment_loss','CONSUMED_REFUND_POLICY_UNAPPROVED');
    const receipt=Object.values(s.paymentReceipts).find(r=>r.order_id===orderId&&r.cash_disposition==='allocated');assert(receipt&&fact.original_transaction_id===receipt.transaction_id,'CONSUMED_REFUND_RECEIPT_MISMATCH');
    const parts=validateConsumedAllocationParts(s,deps,orderId,fact.allocation_parts as DomainRecord[],amount),snapshot=consumedAllocationSnapshot(s,orderId,parts),id=deps.id(),row:DomainRecord={refund_id:id,order_id:orderId,consumer_id:order.consumer_id!,requested_amount:policyMoney(p,amount),status:'requested',stage:'consumed_review_required',kind:'service_refund',policy_id:p.id,policy_digest:p.digest,revision:'1',user_id:order.user_id!,requested_by:requestedBy,consumed_reason_key:fact.reason_key!,plan_digest:digest(fact),plan_evidence_id:evidenceId,consumed_parts:parts,source_snapshot_digest:snapshot,approval_snapshot_digest:digest({order_id:orderId,amount,reason_key:fact.reason_key,parts,source_snapshot_digest:snapshot,policy_digest:p.digest}),operation_id:null,reservations:[],created_at:deps.now(),manual_hold:true,simulation:s.demo};s.refunds[id]=row;return row;
 });
}
export function approveConsumedRefund(state:PlatformState,deps:EngineDependencies,refundId:string,approvalIds:string[]):DomainRecord {
 return financialAtomic(state,s=>{
    const row=required(s.refunds[refundId]);if(row.stage==='cash_refund_queued'||row.status==='confirmed')return row;
    assert(row.stage==='consumed_review_required','CONSUMED_REFUND_NOT_REVIEWABLE');assertRefundOriginalPaymentAvailable(s,str(row,'order_id'),refundId);const p=financialPolicy(s,deps,str(row,'policy_id')),parts=row.consumed_parts as DomainRecord[],amount=str(object(row.requested_amount),'amount');
    assert(p.digest===row.policy_digest&&row.source_snapshot_digest===consumedAllocationSnapshot({...s,refunds:Object.fromEntries(Object.entries(s.refunds).filter(([id])=>id!==refundId))},str(row,'order_id'),parts),'CONSUMED_REFUND_SNAPSHOT_CHANGED');
    financialFact(s,deps,str(row,'plan_evidence_id'),'consumed_refund_plan',str(row,'order_id'));validateConsumedAllocationParts(s,deps,str(row,'order_id'),parts,amount,refundId);
    assertTwoFinancialApprovers(s,deps,approvalIds,'consumed_refund',refundId,str(row,'approval_snapshot_digest'),str(row,'requested_by'),[str(row,'user_id')]);
    const receipt=Object.values(s.paymentReceipts).find(r=>r.order_id===row.order_id&&r.cash_disposition==='allocated');assert(receipt,'CONSUMED_REFUND_ORIGINAL_RECEIPT_REQUIRED');
    const evidenceIds=[str(row,'plan_evidence_id'),str(receipt,'evidence_id')],j=postJournal(s,{businessKey:'consumed-refund-control/'+refundId,kind:'consumed_refund_control',currency:p.currency,sourceId:refundId,policyId:p.id,evidenceIds,simulation:s.demo,lines:[{owner:'platform',account:'consumed_refund_loss',normal:'debit',side:'debit',amount},{owner:str(row,'consumer_id'),account:'refund_payable',normal:'credit',side:'credit',amount,nonnegative:true}]},deps);
    row.control_journal_id=j.journal_id!;row.adjustment_ids=reverseConsumedAllocationEarnings(s,deps,parts,'consumed-refund/'+refundId,evidenceIds,approvalIds,p.id);
    const intent:DomainRecord={refund_id:refundId,order_id:row.order_id!,consumer_id:row.consumer_id!,original_transaction_id:receipt.transaction_id!,merchant_ref:'refund/'+refundId,merchant_id:object(receipt.namespace).merchant_id!,amount:row.requested_amount!,policy_id:p.id,policy_digest:p.digest,environment:deps.environment!,consumed_plan_evidence_id:row.plan_evidence_id!,provider:object(receipt.namespace).provider!},o=operation(s,deps,'refund','refund',refundId,str(row,'user_id'),intent);
    row.operation_id=o.operation_id!;row.approval_ids=approvalIds;row.stage='cash_refund_queued';row.status='verifying';row.manual_hold=false;return row;
 });
}
export function recordChargebackReceipt(state:PlatformState,deps:EngineDependencies,orderId:string,evidenceId:string):DomainRecord {
 return financialAtomic(state,s=>{
    const order=required(s.payments[orderId]),p=financialPolicy(s,deps,str(order,'policy_id')),fact=financialFact(s,deps,evidenceId,'chargeback_receipt',orderId),receipt=Object.values(s.paymentReceipts).find(r=>r.order_id===orderId&&r.cash_disposition==='allocated');assert(receipt,'CHARGEBACK_ORIGINAL_RECEIPT_REQUIRED');
    const ns=object(receipt.namespace),amount=decimal(object(fact.amount).amount,p.channelScale);assert(fact.original_transaction_id===receipt.transaction_id&&fact.merchant_id===ns.merchant_id&&fact.provider===ns.provider&&object(fact.amount).currency_config_id===p.currency&&fact.conclusion==='debited'&&new D(amount).gt(0),'CHARGEBACK_RECEIPT_MISMATCH');
    const key=digest({namespace:ns,chargeback_ref:fact.chargeback_ref}),cashKey=digest({namespace:ns,transaction_id:fact.cash_transaction_id}),prior=Object.values(s.chargebacks).find(c=>c.business_key===key||c.cash_key===cashKey);
    if(prior){assert(prior.amount===amount&&prior.order_id===orderId&&prior.chargeback_ref===fact.chargeback_ref,'CHARGEBACK_CASH_CONFLICT');return prior;}
    // Original provider cash is an observed fact, not a fresh-send authorization. No unapproved shared gross cap may discard it.
    const id=deps.id(),j=postJournal(s,{businessKey:'chargeback-cash/'+cashKey,kind:'chargeback_cash',currency:p.currency,sourceId:id,policyId:p.id,evidenceIds:[evidenceId],simulation:s.demo,lines:[{owner:'platform',account:'chargeback_loss',normal:'debit',side:'debit',amount},{owner:'platform',account:'payment_clearing',normal:'debit',side:'credit',amount}]},deps),row:DomainRecord={chargeback_id:id,business_key:key,cash_key:cashKey,chargeback_ref:fact.chargeback_ref!,provider_dispute_ref:fact.chargeback_ref!,namespace:{environment:deps.environment!,provider:ns.provider!,merchant_id:ns.merchant_id!},cash_transaction_id:fact.cash_transaction_id!,order_id:orderId,consumer_id:order.consumer_id!,amount,policy_id:p.id,policy_digest:p.digest,evidence_id:evidenceId,journal_id:j.journal_id!,status:'awaiting_allocation_review',allocation_parts:[],created_at:deps.now(),simulation:s.demo};s.chargebacks[id]=row;required(s.consumers[str(order,'consumer_id')]).allocation_state='held';financialCase(s,deps,'payment',orderId,'CHARGEBACK_LINKED_CASH_REVIEW',[evidenceId]);routeRefundCashConflictToReview(s,deps,orderId,evidenceId);return row;
 });
}
export function applyChargebackAllocation(state:PlatformState,deps:EngineDependencies,chargebackId:string,planEvidenceId:string,approvalIds:string[]):DomainRecord {
 return financialAtomic(state,s=>{
    const row=required(s.chargebacks[chargebackId]);if(row.status==='linked_recovery_review')return row;assert(row.status==='awaiting_allocation_review','CHARGEBACK_STATE_CONFLICT');
    const p=financialPolicy(s,deps,str(row,'policy_id')),fact=financialFact(s,deps,planEvidenceId,'chargeback_plan',chargebackId);assert(fact.chargeback_id===chargebackId&&fact.policy_digest===p.digest&&Array.isArray(fact.allocation_parts),'CHARGEBACK_PLAN_MISMATCH');
    const parts=validateConsumedAllocationParts(s,deps,str(row,'order_id'),fact.allocation_parts as DomainRecord[],str(row,'amount'),chargebackId),snapshot=digest({chargeback_id:chargebackId,parts,source_snapshot_digest:consumedAllocationSnapshot(s,str(row,'order_id'),parts),policy_digest:p.digest});
    assert(fact.source_snapshot_digest===consumedAllocationSnapshot(s,str(row,'order_id'),parts),'CHARGEBACK_PLAN_STALE');
    assertTwoFinancialApprovers(s,deps,approvalIds,'chargeback_allocation',chargebackId,snapshot,str(required(s.payments[str(row,'order_id')]),'user_id'));
    row.allocation_parts=parts;row.adjustment_ids=reverseConsumedAllocationEarnings(s,deps,parts,'chargeback/'+chargebackId,[str(row,'evidence_id'),planEvidenceId],approvalIds,p.id);row.approval_ids=approvalIds;row.plan_evidence_id=planEvidenceId;row.status='linked_recovery_review';return row;
 });
}
export function recordPayoutReturn(state:PlatformState,deps:EngineDependencies,payoutId:string,evidenceId:string):DomainRecord {
 return financialAtomic(state,s=>{
    const payout=required(s.payouts[payoutId]),p=financialPolicy(s,deps,str(payout,'policy_id')),o=required(s.operations[str(payout,'operation_id')]),intent=object(o.intent),fact=financialFact(s,deps,evidenceId,'payout_return_receipt',payoutId,str(o,'intent_digest'));
    assert(payout.status==='paid'&&payout.funds_position==='paid'&&fact.conclusion==='returned'&&fact.original_merchant_payout_ref===intent.merchant_payout_ref&&fact.merchant_id===intent.merchant_id&&fact.provider===p.payload.provider&&object(fact.amount).currency_config_id===p.currency&&object(fact.amount).monetary_scale_version_id===p.scaleVersion,'PAYOUT_RETURN_BINDING_MISMATCH');
    const original=Object.values(s.payoutAttempts).find(a=>a.payout_id===payoutId&&a.kind==='cash_result'&&a.transaction_id===fact.original_transaction_id);assert(original,'PAYOUT_RETURN_ORIGINAL_TRANSACTION_REQUIRED');
    const amount=decimal(object(fact.amount).amount,p.channelScale),key=digest({environment:deps.environment!,provider:fact.provider!,merchant_id:fact.merchant_id!,transaction_id:fact.return_transaction_id!}),prior=Object.values(s.cashReturns).find(r=>r.transaction_key===key);if(prior){assert(prior.payout_id===payoutId&&prior.amount===amount,'PAYOUT_RETURN_CONFLICT');return prior;}
    const returned=add(...Object.values(s.cashReturns).filter(r=>r.payout_id===payoutId).map(r=>str(r,'amount')));assert(new D(amount).gt(0)&&new D(returned).plus(amount).lte(str(object(payout.net),'amount')),'PAYOUT_RETURN_EXCEEDS_PAID');
    const id=deps.id(),j=postJournal(s,{businessKey:'payout-return/'+key,kind:'payout_return',currency:p.currency,sourceId:id,policyId:p.id,evidenceIds:[evidenceId],simulation:s.demo,lines:[{owner:'platform',account:'payment_clearing',normal:'debit',side:'debit',amount},{owner:str(payout,'supplier_id'),account:'payable_return_hold',normal:'credit',side:'credit',amount,nonnegative:true}]},deps),row:DomainRecord={return_id:id,payout_id:payoutId,original_operation_id:o.operation_id!,original_transaction_id:fact.original_transaction_id!,transaction_key:key,return_transaction_id:fact.return_transaction_id!,amount,policy_id:p.id,evidence_id:evidenceId,journal_id:j.journal_id!,supplier_id:payout.supplier_id!,status:'held_for_review',created_at:deps.now(),simulation:s.demo};s.cashReturns[id]=row;financialCase(s,deps,'payout',payoutId,'PAYOUT_RETURN_REVIEW_REQUIRED',[evidenceId]);return row;
 });
}

export function roundingReleaseSnapshot(state:PlatformState,scopeDigest:string,amount:string,businessKey:string):string {
 const accruals=Object.values(state.roundingAccruals).filter(a=>a.scope_digest===scopeDigest).sort((a,b)=>str(a,'accrual_id').localeCompare(str(b,'accrual_id')));
 return digest({scope_digest:scopeDigest,amount,business_key:businessKey,accruals:accruals.map(a=>({id:a.accrual_id,raw_remainder:a.raw_remainder,posted_amount:a.posted_amount,journal_id:a.journal_id})),releases:Object.values(state.roundingReleases).filter(r=>r.scope_digest===scopeDigest).map(r=>({id:r.release_id,amount:r.amount})).sort((a,b)=>String(a.id).localeCompare(String(b.id)))});
}
export function releaseRoundingAccrual(state:PlatformState,deps:EngineDependencies,scopeDigest:string,amount:string,businessKey:string,approvalIds:string[],evidenceId:string):DomainRecord {
 return financialAtomic(state,s=>{
    const prior=Object.values(s.roundingReleases).find(r=>r.business_key===businessKey);if(prior){assert(prior.scope_digest===scopeDigest&&prior.amount===amount,'ROUNDING_RELEASE_CONFLICT');return prior;}
    const accruals=Object.values(s.roundingAccruals).filter(a=>a.scope_digest===scopeDigest),first=required(accruals[0],'ROUNDING_SCOPE_NOT_FOUND'),p=financialPolicy(s,deps,str(first,'policy_id')),n=decimal(amount,p.ledgerScale),raw=add(...accruals.map(a=>str(a,'raw_remainder'))),posted=add(...accruals.map(a=>str(a,'posted_amount'))),released=add(...Object.values(s.roundingReleases).filter(r=>r.scope_digest===scopeDigest).map(r=>str(r,'amount')));
    assert(p.digest===first.policy_digest&&new D(n).gt(0)&&new D(n).lte(subtract(posted,released))&&new D(n).gte(decimal(p.payload.rounding_release_threshold,p.ledgerScale))&&new D(posted).lte(raw),'ROUNDING_RELEASE_AMOUNT_INVALID');
    assertCurrentFinancialRisk(s,str(first,'supplier_id'));assert(!Object.values(s.adjustments).some(a=>accruals.some(r=>r.earning_id===a.original_earning_id)),'ROUNDING_SOURCE_ADJUSTED');
    const snapshot=roundingReleaseSnapshot(s,scopeDigest,n,businessKey);assertApprovalRecords(s,{ids:approvalIds,action:'rounding_release',subjectId:scopeDigest,targetDigest:snapshot,requesterId:str(required(s.suppliers[str(first,'supplier_id')]),'user_id'),now:deps.now(),stage:'review'});
    const proof=financialFact(s,deps,evidenceId,'risk_clearance',str(first,'supplier_id'),snapshot);assert(proof.risk_status==='clear'&&proof.cash_available===n,'ROUNDING_RELEASE_CASH_REQUIRED');
    const id=deps.id(),j=postJournal(s,{businessKey:'rounding-release/'+businessKey,kind:'rounding_release',currency:p.currency,sourceId:id,policyId:p.id,evidenceIds:[evidenceId,...accruals.flatMap(a=>strings(a.evidence_ids))],approvalIds,simulation:s.demo,lines:[{owner:str(first,'supplier_id'),account:'payable_rounding_accrual',normal:'credit',side:'debit',amount:n,nonnegative:true},{owner:str(first,'supplier_id'),account:'payable_available',normal:'credit',side:'credit',amount:n,nonnegative:true}]},deps),row:DomainRecord={release_id:id,business_key:businessKey,scope_digest:scopeDigest,policy_id:p.id,policy_digest:p.digest,currency_config_id:p.currency,supplier_id:first.supplier_id!,amount:n,raw_cumulative:raw,posted_cumulative:posted,released_before:released,approval_ids:approvalIds,evidence_id:evidenceId,journal_id:j.journal_id!,created_at:deps.now(),simulation:s.demo};s.roundingReleases[id]=row;return row;
 });
}

function releaseFinancialPayout(s:PlatformState,d:EngineDependencies,row:DomainRecord,evidenceId:string):void{
 assert(row.funds_position==='withdrawal_reserved','PAYOUT_ALREADY_RESOLVED');const p=financialPolicy(s,d,str(row,'policy_id')),amount=str(object(row.gross),'amount'),sid=str(row,'supplier_id');postJournal(s,{businessKey:'payout-release/'+str(row,'payout_id'),kind:'payout_release',currency:p.currency,sourceId:str(row,'payout_id'),simulation:s.demo,policyId:p.id,evidenceIds:[evidenceId],lines:[{owner:sid,account:'payable_withdrawal_reserved',normal:'credit',side:'debit',amount,nonnegative:true},{owner:sid,account:'payable_available',normal:'credit',side:'credit',amount,nonnegative:true}]},d);row.funds_position='released';row.effect_state='none';
}
