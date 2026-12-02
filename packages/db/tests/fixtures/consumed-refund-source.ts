import {createHmac, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {
  applyFinancialOutcome, approveConsumedRefund, buildRevenue, claimFinancialJob, createDemoUser, createInitialState,
  decideApproval, digest, financialPolicy, financeReviewDigest, handleFinancialCommerce,
  handleFinancialOperation, object, policyMoney, prepareConsumedRefund, recordDebitReceipt,
  prepareSettlement, publishSettlement, recordAttemptReceipt, recordNativeCreditReceipt, recordPaymentReceipt,
  recordPayoutReceipt, registerEvidence, requestApproval, reviewSettlement, str,
  type Actor, type DomainRecord, type PlatformState, type User,
} from '@anygrok/domain';
import {Context} from '../../../domain/src/context.js';
import {commerce} from '../../../domain/src/commerce.js';
import {canonicalJson} from '../../src/json.js';
import {createNormalizedStoreUnit} from '../../src/normalized-plan.js';
import type {TrustedNormalizedEvidence} from '../../src/normalized-source-validation.js';

export const refundStart='2026-12-02T08:00:00.000Z';
export const refundExpires='2027-02-01T00:00:00.000Z';
/** Extracted from financial-remediation's synthetic financial setup; imports register no tests.
 * Every journal is created by its actual domain producer. The original-source map is separate
 * from the aggregate and holds HMAC-verified copies, so mutating state never changes authority. */
export function consumedRefundFixture(){
  let clock=refundStart;
  const state=createInitialState({demo:true,now:clock});
  const consumer=createDemoUser(state,{name:'Synthetic Consumer',subject:randomUUID()},clock);
  const supplier=createDemoUser(state,{name:'Synthetic Supplier',subject:randomUUID(),role:'supplier'},clock);
  const preparer=createDemoUser(state,{name:'Synthetic Preparer',subject:randomUUID(),role:'operator'},clock);
  const reviewer=createDemoUser(state,{name:'Synthetic Reviewer',subject:randomUUID(),role:'operator'},clock);
  const second=createDemoUser(state,{name:'Synthetic Second Reviewer',subject:randomUUID(),role:'operator'},clock);
  reviewer.roles=['security_admin','finance_reviewer'];second.roles=['security_admin','finance_reviewer'];
  state.demo=false;for(const con of Object.values(state.consumers))con.simulation=false;
  Object.assign(state.suppliers[supplier.supplierId!]!,{simulation:false,created_at:clock});
  const deps={now:()=>clock,id:randomUUID,demo:false,environment:'synthetic'};
  const actor=(user:User):Actor=>({userId:user.id,roles:user.roles,audience:user===preparer||user===reviewer||user===second?'ops':'app'});
  const context=(user:User,body:DomainRecord={},id?:string)=>new Context(state,deps,actor(user),{params:id?{id}:{},query:{},headers:{},body});
  const rows=new Map<string,TrustedNormalizedEvidence>(),originals=new Map<string,DomainRecord>(),key=randomBytes(32);
  function evidence(kind:string,subjectId:string,payload:DomainRecord,target=digest(payload),method:TrustedNormalizedEvidence['method']='native_http_verifier'):string{
    const id=randomUUID(),input={evidence_id:id,kind,subject_id:subjectId,target_digest:target,payload:structuredClone(payload),environment:'synthetic',instance:'synthetic_instance',epoch:'1',issued_at:clock,expires_at:refundExpires,source_ref:'synthetic-refund-original/'+id,simulation:false};
    const original:DomainRecord={kind,subject_id:subjectId,target_digest:target,payload:structuredClone(payload),payload_digest:digest(payload),environment:input.environment,instance:input.instance,epoch:input.epoch,issued_at:clock,expires_at:refundExpires,source_ref:input.source_ref,simulation:false};
    const signature=createHmac('sha256',key).update(canonicalJson(original)).digest();
    registerEvidence(state,input,deps,{authorityId:'synthetic-original-finance',method,environment:'synthetic',allowedKinds:[kind],instance:input.instance,epoch:input.epoch,verify:receipt=>canonicalJson(receipt)===canonicalJson(original)&&timingSafeEqual(createHmac('sha256',key).update(canonicalJson(receipt)).digest(),signature)});
    const rawDigest=digest({original,signature:signature.toString('hex')});
    state.evidenceRecords[id]!.source_raw_digest=rawDigest;
    rows.set(id,{id,kind,subjectId,environment:'synthetic',instance:input.instance,epoch:input.epoch,issuer:'synthetic-original-finance',method,sourceRef:input.source_ref,payload:structuredClone(payload),payloadDigest:digest(payload),targetDigest:target,rawDigest,issuedAt:clock,expiresAt:refundExpires,revokedAt:null});
    originals.set(id,structuredClone(original));return id;
  }
  function approve(action:string,subjectId:string,target:string,by=reviewer,requestedBy=preparer,evidenceRefs:string[]=[]):string{
    const request=requestApproval(state,actor(requestedBy),{action,subject_id:subjectId,target_digest:target,stage:'review',expires_at:refundExpires,evidence_refs:evidenceRefs},deps);
    return str(decideApproval(state,actor(by),str(request,'approval_id'),{decision:'approve',reason_code:'synthetic-original-reviewed',expected_digest:target},deps),'approval_id');
  }
  const policyId=randomUUID(),currencyId=randomUUID(),scaleId=randomUUID(),channelId=randomUUID();
  const payload:DomainRecord={currency_config_id:currencyId,currency_code:'SYN',provider:'synthetic_provider',rounding_expense_account:'supply_rounding_expense',rounding_liability_account:'payable_rounding_accrual',rounding_release_threshold:'0.000000000001',adjustment_loss_account:'settled_adjustment_loss',consumed_refund_loss_policy_id:policyId,monetary_scale_version_id:scaleId,native_unit:'SYNTHETIC_NATIVE_CREDIT',native_to_money:'1',ledger_scale:12,native_scale:8,channel_scale:2,calculation_scale:18,rounding_mode:'down',fee_fraction:'0',tax_fraction:'0',sharing_fraction:'0.5',reserve_fraction:'0.2',allocation_order:'fifo',channel_config_id:channelId,merchant_id:'synthetic_merchant',legal_terms_version_id:randomUUID(),quote_ttl_seconds:900,native_instance:'synthetic_instance',native_epoch:'1',native_actor_ref:'synthetic_writer',native_contract_digest:digest('synthetic_contract'),mixed_sources_enabled:false,minimum_payout:'0.01',maximum_payout:'1000',weekly_timezone:'Asia/Taipei',weekly_wait_seconds:0,reserve_hold_seconds:0};
  const policyProof=evidence('policy_approval',policyId,{policy_id:policyId,payload_digest:digest(payload)},digest(payload));
  const approval=approve('financial_policy',policyId,digest(payload),reviewer,preparer,[policyProof]);
  state.financialPolicies[policyId]={policy_id:policyId,version:'1',state:'active',payload,payload_digest:digest(payload),environment:'synthetic',effective_at:'2026-11-01T00:00:00.000Z',expires_at:refundExpires,revoked_at:null,approval_ids:[approval],simulation:false};
  const policy=financialPolicy(state,deps,policyId),con=state.consumers[consumer.consumerId!]!;
  Object.assign(con,{currency_policy_id:policyId,environment:'synthetic',native_user_id:'12',native_user_ref:'12',native_instance:'synthetic_instance',native_epoch:'1'});
  state.configs[channelId]={config_id:channelId,kind:'payment_connector',version:'1',state:'active',payload:{provider:payload.provider!,merchant_id:payload.merchant_id!,generation:'1',contract_digest:digest('synthetic-payment-contract')},created_at:clock,effective_at:clock};
  function order(amount='10'):DomainRecord{
    handleFinancialCommerce(context(consumer,{purpose:'top_up',requested_amount:policyMoney(policy,amount),channel_config_id:channelId}),'createQuote');
    const quote=Object.values(state.quotes).at(-1)!;
    commerce(context(consumer,{quote_version:quote.quote_version!,quote_digest:quote.quote_digest!,legal_terms_version_id:payload.legal_terms_version_id!},str(quote,'quote_id')),'acceptQuote');
    const ctx=context(consumer,{quote_id:quote.quote_id!,quote_version:quote.quote_version!,quote_digest:quote.quote_digest!}),requestKey='synthetic-api/'+randomUUID();
    ctx.input.headers['idempotency-key']=requestKey;state.idempotency[JSON.stringify(['createPaymentOrder',consumer.id,'',requestKey])]={idempotency_id:randomUUID(),key:requestKey,operation:'createPaymentOrder',actor_id:consumer.id,subject_id:'',state:'in_progress',digest:digest(ctx.body),environment:'synthetic',created_at:clock};
    handleFinancialCommerce(ctx,'createPaymentOrder');return Object.values(state.payments).at(-1)!;
  }
  function fund():DomainRecord{
    const payment=order(),orderId=str(payment,'order_id'),paymentProof=evidence('payment_receipt',orderId,{order_id:orderId,provider:payload.provider!,merchant_id:payload.merchant_id!,channel_config_id:channelId,transaction_id:'synthetic_tx/'+orderId,event_id:'synthetic_event/'+orderId,conclusion:'received',amount:payment.gross!,occurred_at:clock},digest(payment),'provider_signature');
    recordPaymentReceipt(state,deps,orderId,paymentProof);
    const creditId=str(state.payments[orderId]!,'credit_operation_id'),claim=claimFinancialJob(state,deps,creditId);
    recordNativeCreditReceipt(state,deps,creditId,evidence('native_credit_receipt',creditId,{...object(claim.intent),operation_id:creditId,conclusion:'applied',native_operation_ref:'synthetic_credit/'+creditId,proof_scope:'original_operation'},str(claim,'intent_digest')));
    return state.payments[orderId]!;
  }
  function debit(amount='6'):DomainRecord{
    const requestId=randomUUID(),mapping=evidence('native_debit_mapping',requestId,{conclusion:'exact'}),counter=evidence('native_debit_counter',requestId,{conclusion:'exact'}),coverage=evidence('native_debit_coverage',requestId,{continuation:null,gaps:[]});
    const fact:DomainRecord={logical_request_id:requestId,consumer_id:consumer.consumerId!,native_instance:'synthetic_instance',native_epoch:'1',native_user_ref:'12',native_unit:policy.nativeUnit,native_debit_ref:'synthetic_request/'+requestId,key_ref:'synthetic_key',request_ref:'synthetic_request/'+requestId,pricing_version_id:'synthetic_price',policy_id:policyId,occurred_at:clock,conclusion:'committed',authority:'individual_commit',native_amount:amount,billing_items:[{item_ref:'service',native_amount:amount}],metering_status:'unknown',attempt_coverage:'unknown',mapping_evidence_id:mapping,counter_evidence_id:counter,coverage_evidence_id:coverage};
    recordDebitReceipt(state,deps,requestId,evidence('native_debit_receipt',requestId,fact));
    return Object.values(state.billingMirrors).find(row=>row.logical_request_id===requestId)!;
  }
  let preparedResource:DomainRecord|undefined;
  function prepareResource():DomainRecord{
    if(preparedResource)return structuredClone(preparedResource);const resource=randomUUID(),ownership=randomUUID(),nativeAccount='101',economicKey=digest(resource),nativeNamespace={environment:'synthetic',instance_id:'synthetic_instance',instance_epoch:'1'};
    state.supplies[resource]={resource_id:resource,user_id:supplier.id,supplier_id:supplier.supplierId!,binding_epoch:'1',native_account_id:nativeAccount,economic_subject_key:economicKey,economic_subject:{issuer:'synthetic_provider',subject:economicKey,team:'synthetic_team',product:'included'},native_namespace:nativeNamespace,lifecycle:'active',sharing:'enabled',health:'healthy',risk_eligibility:'clear',paid_isolation:'isolated',effective_schedulability:'eligible',revision:'1',created_at:clock};
    state.bindingEpochs[resource+'/1']={resource_id:resource,binding_epoch:'1',supplier_id:supplier.supplierId!,user_id:supplier.id,ownership_version_id:ownership,native_account_id:nativeAccount,economic_subject_key:economicKey,native_namespace:nativeNamespace,started_at:'2026-11-01T00:00:00.000Z',ended_at:null,simulation:false};
    preparedResource={resource_id:resource,ownership_version_id:ownership,native_account_id:nativeAccount,economic_subject_key:economicKey};return structuredClone(preparedResource);
  }
  function earn(mirror:DomainRecord,patch:DomainRecord={},basisPatch:DomainRecord={}):DomainRecord{
    const prepared=prepareResource(),resource=str(prepared,'resource_id'),ownership=str(prepared,'ownership_version_id'),nativeAccount=str(prepared,'native_account_id'),economicKey=str(prepared,'economic_subject_key'),attemptId=randomUUID(),requestId=str(mirror,'logical_request_id');
    const attempt:DomainRecord={attempt_id:attemptId,logical_request_id:requestId,native_instance:'synthetic_instance',native_epoch:'1',resource_id:resource,binding_epoch:'1',ownership_version_id:ownership,supplier_id:supplier.supplierId!,started_at:clock,completed_at:clock,outcome:'succeeded',native_account_id:nativeAccount,economic_subject_key:economicKey,contribution_weight:'1',source_kind:'included',commercial_permission:'authorized',related_party:'clear',service_kind:'normal',sharing_policy_id:policyId,sharing_policy_digest:policy.digest,pricing_version_id:'synthetic_price',...patch};
    attempt.metering_evidence_id=evidence('attempt_metering',requestId,{logical_request_id:requestId,attempt_id:attemptId,native_instance:'synthetic_instance',native_epoch:'1',native_account_id:nativeAccount,economic_subject_key:economicKey,started_at:clock,completed_at:clock,source:'upstream_reported',measurements:{tokens:'1'}});
    attempt.eligibility_evidence_id=evidence('supply_eligibility',resource,{binding_epoch:'1',ownership_version_id:ownership,supplier_id:supplier.supplierId!,authorization:'commercial_included',valid_from:'2026-11-01T00:00:00.000Z',valid_until:refundExpires});
    attempt.related_party_evidence_id=evidence('related_party_clearance',consumer.consumerId!,{supplier_id:supplier.supplierId!,classification:'clear',request_id:requestId,policy_id:policyId});
    recordAttemptReceipt(state,deps,requestId,evidence('attempt_receipt',requestId,attempt));
    return buildRevenue(state,deps,requestId,evidence('revenue_basis',requestId,{pricing_version_id:'synthetic_price',policy_digest:policy.digest,attempt_ids:[attemptId],attempt_coverage:'complete',billing_item_coverage:'complete',deductions:{service:'0'},...basisPatch}))[0]!;
  }
  function settle():DomainRecord{
    clock='2026-12-07T00:00:00.000Z';const from='2026-11-30T00:00:00.000Z',to=clock,coverage=evidence('settlement_coverage',policyId,{period_start:from,period_end:to,policy_digest:policy.digest,continuation:null,gaps:[],debit_coverage:'individual_receipts',cash_reconciliation:'matched'});
    prepareSettlement(context(preparer,{period_start:from,period_end:to,policy_id:policyId,currency_config_id:policy.currency,coverage_evidence_id:coverage,evidence_watermark:'synthetic-watermark'}));
    const batch=Object.values(state.settlements).at(-1)!,approvalId=approve('settlement_publish',str(batch,'settlement_id'),str(batch,'evidence_digest'));
    reviewSettlement(context(reviewer,{revision:batch.revision!,evidence_digest:batch.evidence_digest!,evidence_watermark:batch.evidence_watermark!,approval_ids:[approvalId]},str(batch,'settlement_id')));
    return publishSettlement(state,deps,str(batch,'settlement_id'));
  }
  function pay():DomainRecord{
    const destination=randomUUID(),verification=digest({destination,version:'v1'}),eid=evidence('beneficiary_verification',destination,{destination_id:destination,destination_version:'v1',status:'verified'},verification);
    state.payoutAccounts[destination]={payout_account_id:destination,supplier_id:supplier.supplierId!,user_id:supplier.id,destination_version:'v1',verification_status:'verified',effective_after:clock,verification_evidence_id:eid,verification_digest:verification};
    handleFinancialCommerce(context(supplier,{purpose:'payout',requested_amount:policyMoney(policy,'1'),channel_config_id:channelId,destination_id:destination,destination_version:'v1'}),'createQuote');
    const quote=Object.values(state.quotes).at(-1)!;commerce(context(supplier,{quote_version:quote.quote_version!,quote_digest:quote.quote_digest!,legal_terms_version_id:payload.legal_terms_version_id!,destination_version:'v1'},str(quote,'quote_id')),'acceptQuote');
    const ctx=context(supplier,{quote_id:quote.quote_id!,quote_version:quote.quote_version!,quote_digest:quote.quote_digest!,destination_version:'v1'}),apiKey='synthetic-payout/'+randomUUID(),stepId=randomUUID();ctx.input.headers['idempotency-key']=apiKey;ctx.input.headers['x-step-up-id']=stepId;
    state.idempotency[JSON.stringify(['createPayout',supplier.id,'',apiKey])]={idempotency_id:randomUUID(),operation:'createPayout',actor_id:supplier.id,key:apiKey,digest:digest(ctx.body),state:'in_progress'};state.stepUps[stepId]={step_up_id:stepId,user_id:supplier.id,action:'createPayout',consumed_at:clock};
    handleFinancialCommerce(ctx,'createPayout');const payout=Object.values(state.payouts).at(-1)!,scope=financeReviewDigest(payout),aid=approve('payout_review',str(payout,'payout_id'),scope,reviewer,supplier),risk=evidence('risk_clearance',supplier.supplierId!,{risk_status:'clear',cash_available:'1'},scope);
    handleFinancialOperation(context(reviewer,{decision:'approve',approval_ids:[aid],evidence_id:risk},str(payout,'payout_id')),'decidePayout');const opid=str(payout,'operation_id'),claim=claimFinancialJob(state,deps,opid);
    recordPayoutReceipt(state,deps,opid,evidence('payout_receipt',opid,{...object(claim.intent),provider:payload.provider!,event_id:'synthetic-paid',transaction_id:'synthetic-paid-tx',conclusion:'paid'},str(claim,'intent_digest')));return state.payouts[str(payout,'payout_id')]!;
  }
  function plan(payment:DomainRecord,amount='2',patch:DomainRecord={}):string{
    const allocation=Object.values(state.allocations).find(a=>state.fundingLots[str(a,'lot_id')]?.order_id===payment.order_id)!;
    const receipt=Object.values(state.paymentReceipts).find(r=>r.order_id===payment.order_id&&r.cash_disposition==='allocated')!;
    const fact:DomainRecord={order_id:payment.order_id!,policy_id:policyId,policy_digest:policy.digest,amount:policyMoney(policy,amount),original_transaction_id:receipt.transaction_id!,reason_key:'synthetic-consumed-refund/'+randomUUID(),allocation_parts:[{allocation_id:allocation.allocation_id!,amount}],...patch};
    return evidence('consumed_refund_plan',str(payment,'order_id'),fact);
  }
  function prepare(payment:DomainRecord,amount='2',planId=plan(payment,amount)):DomainRecord{return prepareConsumedRefund(state,deps,str(payment,'order_id'),planId,preparer.id);}
  function dualReview(refund:DomainRecord):string[]{return [reviewer,second].map(by=>approve('consumed_refund',str(refund,'refund_id'),str(refund,'approval_snapshot_digest'),by));}
  function consume(){const payment=fund(),mirror=debit();return{payment,mirror};}
  function consumed(amount='2',earningStage:'none'|'eligible'|'settled'|'paid'='none'){
    const {payment,mirror}=consume();if(earningStage!=='none')earn(mirror);if(['settled','paid'].includes(earningStage))settle();if(earningStage==='paid')pay();
    const refund=prepare(payment,amount),refundId=str(refund,'refund_id'),approvalIds=dualReview(refund),before=structuredClone(state);
    const generatedIds:string[]=[];approveConsumedRefund(state,{...deps,id:()=>{const id=randomUUID();generatedIds.push(id);return id;}},refundId,approvalIds);
    const after=structuredClone(state),row=after.refunds[refundId]!,journalId=str(row,'control_journal_id');
    return{before,after,payment,mirror,refundId,journalId,planId:str(row,'plan_evidence_id'),paymentId:str(Object.values(after.paymentReceipts).find(r=>r.order_id===row.order_id&&r.cash_disposition==='allocated')!,'evidence_id'),approvalIds,generatedIds,at:clock};
  }
  /** Mirrors the original stopped inventory/cache deadline and separate drain authority. */
  function stopProof(refund:DomainRecord):string{
    const snapshot=object(refund.control_snapshot),namespace=object(snapshot.native_namespace),keys=(snapshot.key_bindings as DomainRecord[]).map(k=>({id:k.native_key_id!,userId:snapshot.native_user_ref!,status:'inactive'}));
    const control={refundId:refund.refund_id!,snapshotDigest:refund.control_snapshot_digest!,namespace,nativeUserId:snapshot.native_user_ref!,actor:snapshot.native_actor_ref!,contractDigest:snapshot.native_contract_digest!,startedAt:clock,controlsCompletedAt:clock,cacheDeadlineAt:clock},controlDigest=digest(control),inventory=digest({native_user_id:snapshot.native_user_ref!,keys}),watermark='synthetic-independent-drain';
    const drain=evidence('native_inflight_drain',str(refund,'refund_id'),{refund_id:refund.refund_id!,consumer_id:refund.consumer_id!,native_user_ref:snapshot.native_user_ref!,native_namespace:namespace,control_snapshot_digest:refund.control_snapshot_digest!,control_digest:controlDigest,inventory_digest:inventory,cache_deadline_at:clock,conclusion:'drained',coverage:'complete',inflight_remaining:'0',watermark,drained_at:clock},str(refund,'control_snapshot_digest'));
    return evidence('stop_drain',str(refund,'consumer_id'),{refund_id:refund.refund_id!,consumer_id:refund.consumer_id!,control_snapshot_digest:refund.control_snapshot_digest!,native_user_ref:snapshot.native_user_ref!,native_instance:namespace.instance!,native_epoch:namespace.epoch!,all_entrypoints:'stopped',inflight:'drained',coverage:'complete',native_user_status:'inactive',control_digest:controlDigest,inventory_digest:inventory,inventory_native_key_ids:keys.map(k=>k.id),cache_deadline_at:clock,inventory_observed_at:clock,drain_evidence_id:drain,drain_watermark:watermark,drained_at:clock},financeReviewDigest(refund));
  }
  function unconsumed(){
    const payment=fund();handleFinancialCommerce(context(consumer,{requested_amount:policyMoney(policy,'2')},str(payment,'order_id')),'requestRefund');
    const refund=Object.values(state.refunds)[0]!,refundId=str(refund,'refund_id'),scope=financeReviewDigest(refund),approvalId=approve('refund_review',refundId,scope,reviewer,consumer),drain=stopProof(refund);
    handleFinancialOperation(context(reviewer,{decision:'approve',approval_ids:[approvalId],evidence_id:drain},refundId),'decideRefund');
    const reclaimId=str(state.refunds[refundId]!,'operation_id'),claim=claimFinancialJob(state,deps,reclaimId),proof=evidence('native_subtract_receipt',reclaimId,{...object(claim.intent),operation_id:reclaimId,intent_digest:claim.intent_digest!,send_fence:claim.send_fence!,conclusion:'applied',proof_scope:'original_operation',native_operation_ref:'synthetic_reclaim/'+reclaimId},str(claim,'intent_digest')),before=structuredClone(state);
    applyFinancialOutcome(state,deps,reclaimId,{kind:'receipt',evidence_id:proof,send_fence:str(claim,'send_fence')});
    const after=structuredClone(state),journalId=str(Object.values(after.journals).find(j=>j.kind==='refund_control'&&j.source_id===refundId)!,'journal_id');
    return{before,after,refundId,journalId,reclaimId,proof,at:clock};
  }
  const lookup=async(id:string)=>{const row=rows.get(id);return row?structuredClone(row):undefined;};
  const unit=(before:PlatformState,after:PlatformState)=>createNormalizedStoreUnit(before,after,{environment:'synthetic',expectedRevision:'0',issuedAt:clock,expiresAt:new Date(Date.parse(clock)+30000).toISOString()});
  return{state,deps,consumer,supplier,preparer,reviewer,second,actor,context,policy,policyId,policyProof,rows,originals,evidence,approve,order,fund,debit,prepareResource,earn,settle,pay,plan,prepare,dualReview,consume,consumed,unconsumed,lookup,unit,clock:(value:string)=>{clock=value;}};
}
