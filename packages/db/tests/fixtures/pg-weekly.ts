import {createHmac,randomUUID} from 'node:crypto';
import {commandDigest} from '../../../domain/src/context.js';
import {prepareApprovedWeekly} from '../../../domain/src/weekly-transitions.js';
import {createInitialState} from '../../../domain/src/state.js';
import {requestApproval,decideApproval} from '../../../domain/src/evidence-registry.js';
import {weeklyPeriod} from '../../../domain/src/weekly-transitions.js';
import {digest,str} from '../../../domain/src/utils.js';
import type {Actor,DomainRecord,EngineDependencies,EngineInput,PlatformState,User} from '../../../domain/src/types.js';
import {createPgOriginalSource} from './native-pg-support.js';

/** Explicit synthetic owner seed. No upstream request, native write, payment, or real approval. */
export function nativePgWeeklyFixture(now:()=>string){
 const at=now(),environment='synthetic-native-pg-weekly-'+randomUUID(),instance='synthetic-weekly-'+randomUUID(),epoch='1';
 const state=createInitialState({demo:false,now:new Date(Date.parse(at)-60*86400000).toISOString()});
 const source=createPgOriginalSource({environment,now,instance,epoch});
 const deps:EngineDependencies={environment,demo:false,now,id:randomUUID};
 const expiresAt=new Date(Date.parse(at)+86400000).toISOString();
 function user(subject:string,roles:string[],consumerId:string|null=null):User{const id=randomUUID();const row:User={id,userId:id,subject,name:subject,roles,status:'active',consumerId,supplierId:null,createdAt:state.createdAt,revision:'1',locale:'en',timezone:'Asia/Taipei'};state.users[id]=row;return row;}
 const preparer=user('staff:synthetic-weekly-preparer',['finance_preparer']);
 const reviewer=user('staff:synthetic-weekly-reviewer',['security_admin','finance_reviewer']);
 const service=user('service:synthetic-weekly-preparer',['registered']);
 const consumerId=randomUUID(),consumer=user('consumer:synthetic-weekly',['consumer'],consumerId);
 const policyId=randomUUID(),scheduleId=randomUUID(),grantId=randomUUID(),currencyId=randomUUID(),scaleId=randomUUID();
 const actor=(u:User):Actor=>({userId:u.id,roles:[...u.roles],audience:'ops'});
 function evidence(kind:string,subjectId:string,payload:DomainRecord,targetDigest=digest(payload)){const original=source.issue({kind,subjectId,payload,targetDigest});source.register(state,original);return original.evidence.id;}
 function approve(targetState:PlatformState,action:string,subjectId:string,targetDigest:string,proofId?:string){
  const proof=proofId??evidence(action==='settlement_publish'?'settlement_review':'config_review',subjectId,{approved_target:targetDigest,reviewer_id:reviewer.id,synthetic_fixture:true},targetDigest);
  if(targetState!==state&&state.evidenceRecords[proof])targetState.evidenceRecords[proof]=structuredClone(state.evidenceRecords[proof]!);
  const request=requestApproval(targetState,actor(preparer),{action,subject_id:subjectId,target_digest:targetDigest,stage:'review',expires_at:expiresAt,evidence_refs:[proof]},deps);
  return str(decideApproval(targetState,actor(reviewer),str(request,'approval_id'),{decision:'approve',reason_code:'synthetic-native-pg-weekly-review',expected_digest:targetDigest},deps),'approval_id');
 }
 const policyPayload:DomainRecord={currency_config_id:currencyId,currency_code:'SYN',monetary_scale_version_id:scaleId,native_unit:'TEST_CREDIT',native_to_money:'1',ledger_scale:12,native_scale:8,channel_scale:2,calculation_scale:18,rounding_mode:'down',fee_fraction:'0',tax_fraction:'0',sharing_fraction:'0.5',reserve_fraction:'0',allocation_order:'fifo',native_instance:instance,native_epoch:epoch,native_contract_digest:digest({synthetic_fixture:'weekly-local-no-native-effects',instance,epoch}),weekly_timezone:'Asia/Taipei',weekly_wait_seconds:3600,reserve_hold_seconds:0};
 const policyDigest=digest(policyPayload),policyApproval=approve(state,'financial_policy',policyId,policyDigest);
 state.financialPolicies[policyId]={policy_id:policyId,version:'1',state:'active',payload:policyPayload,payload_digest:policyDigest,environment,effective_at:state.createdAt,expires_at:expiresAt,revoked_at:null,approval_ids:[policyApproval],simulation:false};
 state.roleGrants[grantId]={grant_id:grantId,subject_id:service.id,audience:'ops',target_id:policyId,permissions:['settlement:prepare'],status:'active',revoked_at:null,expires_at:expiresAt,simulation:false,environment};
 const schedulePayload:DomainRecord={timezone:'Asia/Taipei',policy_id:policyId,automatic_prepare:true,worker_user_id:service.id,worker_role_grant_id:grantId},scheduleDigest=digest(schedulePayload),scheduleApproval=approve(state,'activateConfig',scheduleId,scheduleDigest);
 state.configs[scheduleId]={config_id:scheduleId,kind:'settlement_schedule',state:'active',payload:schedulePayload,payload_digest:scheduleDigest,version:'1',revision:'1',effective_at:state.createdAt,expires_at:expiresAt,created_at:at,created_by:preparer.id,approval_ids:[scheduleApproval],simulation:false};
 const mappingId=evidence('native_user_provision',consumerId,{consumer_id:consumerId,native_user_id:'101',user_id:consumer.id,role:'user'});
 state.consumers[consumerId]={consumer_id:consumerId,user_id:consumer.id,status:'ready',currency_policy_id:policyId,environment,native_user_id:'101',native_instance:instance,native_epoch:epoch,proof_evidence_id:mappingId,observed_at:at,created_at:state.createdAt,revision:'1',simulation:false};
 const period=weeklyPeriod(at,3600),coverageId=evidence('settlement_coverage',policyId,{period_start:period.start,period_end:period.end,policy_digest:policyDigest,continuation:null,gaps:[],debit_coverage:'individual_receipts',cash_reconciliation:'matched',consumer_ids:[consumerId],source_mapping_evidence_ids:[mappingId]},digest({policy:policyDigest,start:period.start,end:period.end}));
 // Predeclare only synthetic identity/step-up prerequisites before the owner seed.
 const prepareIds=Array.from({length:4},()=>randomUUID());
 const prepareDeps=():EngineDependencies=>{let cursor=0;return{...deps,id:()=>{const id=prepareIds[cursor++];if(!id)throw Error('WEEKLY_PREPARE_ID_SEQUENCE_EXHAUSTED');return id;}};};
 const preview=structuredClone(state);prepareApprovedWeekly(preview,prepareDeps(),{scheduleId});const batch=Object.values(preview.settlements)[0]!;
 const settlementId=str(batch,'settlement_id'),manifestDigest=str(batch,'evidence_digest'),approvalId=randomUUID();
 const reviewOriginal=source.issue({kind:'settlement_review',subjectId:settlementId,targetDigest:manifestDigest,payload:{approved_target:manifestDigest,reviewer_id:reviewer.id,synthetic_fixture:true}});source.register(state,reviewOriginal);
 const sessionHmacKey='synthetic-weekly-session-'+randomUUID(),origins={app:'https://synthetic-weekly-app.invalid',ops:'https://synthetic-weekly-ops.invalid'};
 function session(u:User){const sessionId=randomUUID(),token=randomUUID(),csrfToken=randomUUID(),personnelGrantId=randomUUID(),issuer='https://synthetic-weekly-identity.invalid',providerSubject=u.subject;
  state.roleGrants[personnelGrantId]={grant_id:personnelGrantId,kind:'personnel',subject_id:u.id,issuer,provider_subject:providerSubject,audience:'ops',permissions:[],status:'active',expires_at:expiresAt,revoked_at:null,issued_at:at,revision:'1',simulation:false};
  state.sessions[createHmac('sha256',sessionHmacKey).update(token).digest('hex')]={sessionId,userId:u.id,audience:'ops',authStrength:'oidc_mfa',personnelGrantId,issuer,providerSubject,csrfToken,createdAt:at,lastSeenAt:at,expiresAt,revokedAt:null,simulation:false};
  return{sessionId,actor:{...actor(u),sessionId},proof:{token,csrfToken,origin:origins.ops}};
 }
 const requesterSession=session(preparer),reviewerSession=session(reviewer);
 function command(operationId:string,who:ReturnType<typeof session>,params:Record<string,string>,body:DomainRecord,revision?:string){const stepId=randomUUID(),input:EngineInput={params,query:{},body,headers:{'idempotency-key':'synthetic-weekly-'+randomUUID(),'x-step-up-id':stepId,...(revision?{'if-match':'\"'+revision+'\"'}:{})}};
  state.stepUps[stepId]={step_up_id:stepId,user_id:who.actor.userId,session_id:who.sessionId,action:operationId,target_id:params.id??null,intent_digest:commandDigest(operationId,input),challenge_hash:digest({synthetic_step:stepId}),verified:true,verified_at:at,expires_at:expiresAt,consumed_at:null,simulation:false};
  return{operationId,session:who,input};
 }
 const approvalRequest=command('requestApproval',requesterSession,{}, {action:'settlement_publish',subject_id:settlementId,target_digest:manifestDigest,stage:'review',expires_at:expiresAt,evidence_refs:[reviewOriginal.evidence.id]});
 const approvalDecision=command('decideApproval',reviewerSession,{id:approvalId},{decision:'approve',reason_code:'synthetic-weekly-independent-review',expected_digest:manifestDigest},'1');
 const publicationReview=command('publishSettlement',reviewerSession,{id:settlementId},{revision:'1',evidence_digest:manifestDigest,evidence_watermark:batch.evidence_watermark!,approval_ids:[approvalId]},'1');
 return{state,source,deps,environment,instance,epoch,expiresAt,preparer,reviewer,service,actor,policyId,scheduleId,grantId,consumerId,currencyId,scaleId,mappingId,coverageId,period,approve,evidence,prepareDeps,settlementId,approvalId,manifestDigest,sessionHmacKey,origins,requesterSession,reviewerSession,approvalRequest,approvalDecision,publicationReview,reviewEvidenceId:reviewOriginal.evidence.id};
}
