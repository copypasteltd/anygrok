import type {OperationDefinition} from '@anygrok/contracts';
import {effectivePermissions,restrictedOperationAllowed,type Actor,type PlatformState} from '@anygrok/domain';
export interface ActionAvailability {enabled:boolean;blocking_reasons:string[];requires_step_up:boolean;reason?:string;}
export function actionCapabilities(state:PlatformState,actor:Actor|null,operations:readonly OperationDefinition[],now:string,options:{demo:boolean;nativeRead:boolean;nativeKeyWrite:boolean;nativeKeyMutate?:boolean;nativeKeyCreate?:boolean;nativeKeyDelivery?:boolean;nativeKeyRotation?:boolean;contactReady?:boolean;nativeSupply:boolean;paymentProvider:boolean;payoutProvider:boolean;realStepUp:boolean}):Record<string,ActionAvailability>{
 const permissions=actor?effectivePermissions(state,actor,now):[];const actions:Record<string,ActionAvailability>={};
 for(const op of operations){const reasons:string[]=[];
  if(!op.isPublic&&!actor)reasons.push('LOGIN_REQUIRED');
  if(actor){if(op.security==='ops-cookie'&&actor.audience!=='ops')reasons.push('OPS_AUDIENCE_REQUIRED');if(op.path.startsWith('/consumer/')&&actor.audience!=='app')reasons.push('APP_AUDIENCE_REQUIRED');if(state.users[actor.userId]?.status!=='active'&&!restrictedOperationAllowed(op.operationId))reasons.push('ACCOUNT_RESTRICTED');for(const p of op.permissions)if(!permissions.includes(p))reasons.push('PERMISSION_REQUIRED:'+p);}
  if(op.operationId==='demoLogin'||op.operationId==='demoStepUp'||op.operationId==='demoConfirmPayment'){if(!options.demo)reasons.push('SIMULATION_DISABLED');}
  if(['createContactChannel','requestContactVerification','verifyContactChannel','revokeContactChannel'].includes(op.operationId)&&!options.contactReady)reasons.push('CONTACT_VERIFICATION_PROVIDER_UNAVAILABLE');
  if(!options.demo){
   if(op.operationId==='createKey'&&!(options.nativeKeyCreate??options.nativeKeyWrite)||op.operationId==='deliverKeySecret'&&!(options.nativeKeyDelivery??options.nativeKeyWrite))reasons.push('NATIVE_KEY_CAPABILITY_UNAVAILABLE');
   if(['updateKey','revokeKey'].includes(op.operationId)&&!(options.nativeKeyMutate??options.nativeKeyWrite))reasons.push('NATIVE_KEY_CAPABILITY_UNAVAILABLE');
   if(['getBalance','listKeys','getKey'].includes(op.operationId)&&!options.nativeRead)reasons.push('NATIVE_READ_CAPABILITY_UNAVAILABLE');
   if(op.operationId==='rotateKey'&&!options.nativeKeyRotation)reasons.push('NATIVE_ROTATION_NOT_VERIFIED');
   if(op.path.startsWith('/supply/')&&!['listSupplyAccounts','getSupplyApplication','getSupplyAuthorization','getSupplyStatus','listSupplyUsage'].includes(op.operationId)&&!options.nativeSupply)reasons.push('NATIVE_SUPPLY_WORKER_UNAVAILABLE');
   if(['createQuote','acceptQuote','createPaymentOrder','requestRefund'].includes(op.operationId)&&!options.paymentProvider)reasons.push('PAYMENT_PROVIDER_UNAVAILABLE');
   if(['createPayout','createPayoutAccount','updatePayoutAccount'].includes(op.operationId)&&!options.payoutProvider)reasons.push('PAYOUT_PROVIDER_UNAVAILABLE');
   if(op.requiresStepUp&&!options.realStepUp)reasons.push('AUTHENTICATOR_OR_POLICY_REQUIRED');
  }
  if(actor&&['createKey','createPaymentOrder','createQuote'].includes(op.operationId)){const con=state.consumers[actor.consumerId??''];if(!con||con.status!=='ready'||con.barrier===true)reasons.push('CONSUMER_NOT_READY');}
  if(['createPaymentOrder','createQuote'].includes(op.operationId)&&state.gates.payments?.stopped===true)reasons.push('PAYMENTS_STOPPED');
  if(op.operationId==='createPayout'&&state.gates.payout_submission?.stopped===true)reasons.push('PAYOUTS_STOPPED');
  if(['createSupplyApplication','beginSupplyAuthorization'].includes(op.operationId)&&state.gates.new_supply?.stopped===true)reasons.push('NEW_SUPPLY_STOPPED');
  actions[op.operationId]={enabled:reasons.length===0,blocking_reasons:[...new Set(reasons)],requires_step_up:op.requiresStepUp,...(reasons[0]?{reason:reasons[0]}:{})};
 }
 return actions;
}
