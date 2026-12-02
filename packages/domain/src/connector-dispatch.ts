import type {DomainRecord,EngineDependencies,PlatformState} from './types.js';
import {assert,required,object,str,digest,strings,bump} from './utils.js';
import {assertApprovalRecords} from './evidence-registry.js';
import {financialPolicy} from './financial-policy.js';
import {claimFinancialJob} from './financial-jobs.js';
import {approvedProvisioningPolicy} from './consumer-provisioning.js';
/** Pure approved connector scheduling transition. No HTTP and no cash receipt is invented. */
export function claimApprovedConnectorDispatch(state:PlatformState,deps:EngineDependencies,operationId:string,policy:DomainRecord):DomainRecord{
 assert(!state.demo&&!deps.demo&&policy.enabled===true&&policy.environment===deps.environment&&str(policy,'expires_at')>deps.now(),'PAYMENT_CONNECTOR_NOT_ENABLED',503);
 const {approval_ids:_ids,...unsigned}=policy;const pd=digest(unsigned);
 assertApprovalRecords(state,{ids:strings(policy.approval_ids),action:'payment_connector',subjectId:str(policy,'config_id'),targetDigest:pd,now:deps.now()});
 const op=required(state.operations[operationId]),intent=object(op.intent),kind=str(op,'kind');assert(['create_payment','payout','refund'].includes(kind),'PAYMENT_RUNTIME_UNSUPPORTED_JOB');
 const p=financialPolicy(state,deps,str(intent,'policy_id'));assert(p.payload.provider===policy.provider_id&&p.payload.currency_code===policy.currency_code&&p.currency===policy.currency_config_id&&p.scaleVersion===policy.monetary_scale_version_id&&p.payload.merchant_id===policy.merchant_id&&p.payload.channel_config_id===policy.channel_config_id&&intent.merchant_id===policy.merchant_id&&intent.environment===policy.environment,'PAYMENT_CONNECTOR_FINANCIAL_POLICY_MISMATCH');
 if(kind==='create_payment')assert(Array.isArray(p.payload.checkout_origins)&&strings(policy.checkout_origins).every(origin=>(p.payload.checkout_origins as unknown[]).includes(origin)),'PAYMENT_CHECKOUT_ORIGINS_MISMATCH');
 const binding:DomainRecord={config_id:policy.config_id!,version:policy.version!,digest:pd,environment:policy.environment!,instance:policy.instance!,epoch:policy.epoch!,provider_id:policy.provider_id!,merchant_id:policy.merchant_id!,channel_config_id:policy.channel_config_id!,currency_code:policy.currency_code!,currency_config_id:policy.currency_config_id!,monetary_scale_version_id:policy.monetary_scale_version_id!,request_key_id:policy.request_key_id!};
 if(op.connector_binding)assert(digest(op.connector_binding)===digest(binding),'PAYMENT_CONNECTOR_ORIGINAL_NAMESPACE_CHANGED');
 const claim=claimFinancialJob(state,deps,operationId);if(!op.connector_binding)op.connector_binding=binding;op.connector_last_action=claim.kind==='send_once'?'send_once':'query_original';op.connector_last_started_at=deps.now();
 const merchant=kind==='create_payment'?'payment/'+str(op,'subject_id'):kind==='payout'?str(intent,'merchant_payout_ref'):str(intent,'merchant_ref');
 return{command:{operation_id:operationId,operation_kind:kind,subject_id:op.subject_id!,intent_digest:claim.intent_digest!,intent:claim.intent!,send_fence:claim.send_fence!,merchant_ref:merchant},mode:op.connector_last_action};
}
/** Pure single-operation native claim; the original approved policy and process identity are immutable. */
export function claimApprovedNativeDispatch(state:PlatformState,deps:EngineDependencies,operationId:string):DomainRecord{
 const op=required(state.operations[operationId]);assert(!state.demo&&!deps.demo&&op.simulation!==true&&op.kind==='provision','NATIVE_PROVISION_ONLY',503);
 assert(op.status==='queued'&&op.remote_effect==='not_sent'&&!op.first_send_at,'NATIVE_OPERATION_ALREADY_SENT');const intent=object(op.intent),con=required(state.consumers[str(intent,'consumer_id')]),user=required(state.users[str(op,'user_id')]);assert(user.status==='active'&&con.user_id===user.id&&op.subject_id===con.consumer_id&&op.consumer_id===con.consumer_id&&con.status==='provisioning'&&con.barrier!==true&&op.intent_digest===digest(intent),'PROVISIONING_SCOPE_MISMATCH');
 const policy=approvedProvisioningPolicy(state,deps.now(),str(intent,'integration_policy_id'),strings(intent.evidence_ids));assert(policy.environment===deps.environment&&policy.config.payload_digest===intent.integration_policy_digest&&digest(intent.native_namespace)===digest(policy.namespace)&&intent.native_actor_ref===policy.identity.actor_scope_ref&&intent.credential_version_ref===policy.identity.credential_version_ref&&intent.native_contract_digest===policy.identity.contract_digest&&intent.idempotency_key==='provision:'+operationId,'NATIVE_NAMESPACE_CHANGED');
 assert(con.environment===policy.environment&&con.native_instance===policy.instance&&con.native_epoch===policy.epoch&&digest(con.native_namespace)===digest(intent.native_namespace)&&intent.initial_balance==='0'&&Array.isArray(intent.allowed_group_ids)&&intent.allowed_group_ids.length===1&&object(policy.payload.groups)[str(intent,'group_profile')]===intent.allowed_group_ids[0]&&(!con.official_only||intent.group_profile==='official'),'PROVISIONING_GROUP_MISMATCH');
 op.status='running';op.remote_effect='may_have_sent';op.effect_state='unknown';op.send_fence=(BigInt(str(op,'send_fence'))+1n).toString();op.first_send_at=deps.now();op.updated_at=deps.now();bump(op);return{operation_id:op.operation_id!,kind:op.kind!,subject_id:op.subject_id!,user_id:op.user_id!,intent:structuredClone(intent),send_fence:op.send_fence};
}
