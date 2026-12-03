import {createHash} from 'node:crypto';
import {z} from 'zod';
import {canonicalNativeJSON,nativeConfigDigest,decodeBonusIssueAcknowledgement,type SingleDispatchStore} from '@anygrok/sub2api-adapter';
import type {DomainRecord} from '@anygrok/domain';
const uuid=z.uuid(),sha=z.string().regex(/^sha256:[a-f0-9]{64}$/),ref=z.string().min(1).max(200).regex(/^[A-Za-z0-9_.:/@-]+$/),native=z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v=>BigInt(v)<=9223372036854775807n),time=z.iso.datetime({offset:true}).refine(t=>new Date(t).toISOString()===t);
const planSchema=z.object({commandId:uuid,intentDigest:sha,intent:z.record(z.string(),z.unknown()),admissionId:uuid,writerInstanceId:uuid,environment:ref,instance:ref,epoch:ref,actor:ref,contractDigest:sha,credentialVersionRef:ref,nativeUserId:native,idempotencyKey:ref,requestedAt:time,method:z.literal('POST'),path:z.string(),body:z.string().min(1).max(8192),requestDigest:sha}).strict();
export interface BonusIssueBinding {environment:string;instance:string;epoch:string;actor:string;contractDigest:string;credentialVersionRef:string;writerInstanceId:string;}
export interface BonusIssuePlan {commandId:string;intentDigest:string;intent:DomainRecord;admissionId:string;writerInstanceId:string;environment:string;instance:string;epoch:string;actor:string;contractDigest:string;credentialVersionRef:string;nativeUserId:string;idempotencyKey:string;requestedAt:string;method:'POST';path:string;body:string;requestDigest:string;}
export interface BonusIssueCapture {plan:BonusIssuePlan;sourceRef:string;httpStatus:200;responseBodyBase64:string;observedAt:string;}
export interface BonusIssueJournal {
 reservePlan(plan:Readonly<BonusIssuePlan>):Promise<'reserved'|'duplicate'|'conflict'>;
 loadPlan(commandId:string):Promise<BonusIssuePlan|undefined>;
 loadCapture(commandId:string):Promise<BonusIssueCapture|undefined>;
 saveCapture(capture:Readonly<BonusIssueCapture>):Promise<void>;
 readonly dispatchStore:SingleDispatchStore;
 close():void;
}
export const bonusHash=(v:unknown)=>'sha256:'+nativeConfigDigest(v);
export const bonusRawHash=(v:Uint8Array)=>'sha256:'+createHash('sha256').update(v).digest('hex');
export function validateBonusIssuePlan(value:unknown):BonusIssuePlan {
 const p=planSchema.parse(value) as BonusIssuePlan,i=p.intent;
 if(p.intentDigest!==bonusHash(i)||i.kind!=='native_bonus_issue'||i.dispatch_protocol!=='original_http_single_dispatch_v1'||i.command_id!==p.commandId||i.native_user_ref!==p.nativeUserId||i.native_actor_ref!==p.actor||i.credential_version_ref!==p.credentialVersionRef||i.native_contract_digest!==p.contractDigest||i.native_instance!==p.instance||i.native_epoch!==p.epoch||i.idempotency_key!==p.idempotencyKey||p.idempotencyKey!=='bonus/'+p.commandId||p.path!=='/api/v1/admin/users/'+p.nativeUserId+'/balance')throw Error('BONUS_ISSUE_PLAN_SCOPE_REJECTED');
 if(typeof i.native_amount!=='string'||! /^(?:0|[1-9][0-9]{0,15})(?:[.][0-9]{1,8})?$/.test(i.native_amount)||!/[1-9]/.test(i.native_amount))throw Error('BONUS_ISSUE_PLAN_AMOUNT_REJECTED');
 const expected='{"balance":'+i.native_amount+',"operation":"add","notes":"bonus-issue:'+p.commandId+'"}';
 if(p.body!==expected||p.requestDigest!==bonusHash({method:p.method,path:p.path,body:p.body,actor:p.actor,idempotency_key:p.idempotencyKey,credential_version_ref:p.credentialVersionRef,environment:p.environment,instance:p.instance,epoch:p.epoch,admission_id:p.admissionId,writer_instance_id:p.writerInstanceId}))throw Error('BONUS_ISSUE_EXACT_REQUEST_REQUIRED');
 return structuredClone(p);
}
export function validateBonusIssueCapture(value:unknown):BonusIssueCapture {
 const r=z.object({plan:z.unknown(),sourceRef:z.string().regex(/^native-response-sha256:[a-f0-9]{64}$/),httpStatus:z.literal(200),responseBodyBase64:z.string().min(1).max(1398104),observedAt:time}).strict().parse(value),plan=validateBonusIssuePlan(r.plan),bytes=Buffer.from(r.responseBodyBase64,'base64');
 if(!bytes.length||bytes.length>1048576||bytes.toString('base64')!==r.responseBodyBase64||r.sourceRef!=='native-response-'+bonusRawHash(bytes)||r.observedAt<plan.requestedAt)throw Error('BONUS_ISSUE_ORIGINAL_CAPTURE_REJECTED');
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);if(canonicalNativeJSON(JSON.parse(JSON.stringify(plan)))!==canonicalNativeJSON(plan)||!text)throw Error('BONUS_ISSUE_CAPTURE_REJECTED');
 return{plan,sourceRef:r.sourceRef,httpStatus:200,responseBodyBase64:r.responseBodyBase64,observedAt:r.observedAt};
}
export function bonusIssueAcknowledgement(capture:BonusIssueCapture){const c=validateBonusIssueCapture(capture),bytes=Buffer.from(c.responseBodyBase64,'base64');return{...decodeBonusIssueAcknowledgement(bytes,c.plan.nativeUserId),responseDigest:bonusRawHash(bytes)};}
export function buildBonusIssuePlan(intent:DomainRecord,scope:{admissionId:string;writerInstanceId:string;environment:string;requestedAt:string}):BonusIssuePlan {
 const base={commandId:String(intent.command_id),intentDigest:bonusHash(intent),intent:structuredClone(intent),admissionId:scope.admissionId,writerInstanceId:scope.writerInstanceId,environment:scope.environment,instance:String(intent.native_instance),epoch:String(intent.native_epoch),actor:String(intent.native_actor_ref),contractDigest:String(intent.native_contract_digest),credentialVersionRef:String(intent.credential_version_ref),nativeUserId:String(intent.native_user_ref),idempotencyKey:String(intent.idempotency_key),requestedAt:scope.requestedAt,method:'POST' as const,path:'/api/v1/admin/users/'+intent.native_user_ref+'/balance',body:'{"balance":'+intent.native_amount+',"operation":"add","notes":"bonus-issue:'+intent.command_id+'"}'};
 return validateBonusIssuePlan({...base,requestDigest:bonusHash({method:base.method,path:base.path,body:base.body,actor:base.actor,idempotency_key:base.idempotencyKey,credential_version_ref:base.credentialVersionRef,environment:base.environment,instance:base.instance,epoch:base.epoch,admission_id:base.admissionId,writer_instance_id:base.writerInstanceId})});
}
