import { createHmac, timingSafeEqual } from 'node:crypto';
import { appendDeniedCommandAudit, readDeniedAuditIntent, type Actor, type EngineDependencies, type EngineInput, type PlatformState } from '@anygrok/domain';
import { withNormalizedProposalContext, type NormalizedProposalContext, type PlatformStore, type SessionProposalProof } from '@anygrok/db';

export interface DeniedAuditDependencies extends EngineDependencies { sessionHmacKey?: string; allowedSessionOrigins?: {app:string;ops:string}; }
export interface DeniedAuditRequest { actor:Actor|null; operationId:string; input:EngineInput; sessionProof?:SessionProposalProof; error:unknown; }
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
const ref=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/.test(v);
const code=(v:unknown)=>typeof v==='string'&&/^[A-Za-z][A-Za-z0-9_.:-]{0,119}$/.test(v);
const equal=(a:string,b:string)=>{const aa=Buffer.from(a),bb=Buffer.from(b);return aa.length===bb.length&&timingSafeEqual(aa,bb);};
const referenceFields=new Set(['target_id','subject_id','incident_id','evidence_id','policy_id','config_id','consumer_id','supplier_id','resource_id','application_id','authorization_id','order_id','payout_id','refund_id','destination_version','quote_id','legal_terms_version_id','session_id','ceremony_id']);
const codeFields=new Set(['reason_code','decision','status','target_type','scope','action','target','locale']);
const digestFields=new Set(['expected_digest','target_digest','intent_digest','quote_digest','evidence_digest','scope_digest']);
const revisionFields=new Set(['expected_revision','revision','binding_epoch','quote_version']);
/** Only a small typed command vocabulary can be persisted for denial replay. Unknown/free-text/secret fields fail closed. */
function safeReplayInput(input:EngineInput):EngineInput|undefined {
 if (!record(input.params)||Object.values(input.params).some(v=>!ref(v))||Object.keys(input.params).some(k=>!['id','provider'].includes(k))) return undefined;
 if (!record(input.query)||Object.keys(input.query).length) return undefined;
 const body=input.body===undefined||input.body===null?{}:input.body;if(!record(body)||Object.keys(body).length>40)return undefined;
 for(const [key,value] of Object.entries(body)){
  if(referenceFields.has(key)){if(!ref(value))return undefined;}
  else if(codeFields.has(key)){if(!code(value))return undefined;}
  else if(digestFields.has(key)){if(typeof value!=='string'||!/^sha256:[a-f0-9]{64}$/.test(value))return undefined;}
  else if(revisionFields.has(key)){if(typeof value!=='string'||!/^[0-9]{1,30}$/.test(value))return undefined;}
  else if(['evidence_refs','approval_ids','evidence_ids'].includes(key)){if(!Array.isArray(value)||value.length>100||value.some(v=>!ref(v)))return undefined;}
  else if(['marketing_opt_in','product_updates'].includes(key)){if(typeof value!=='boolean')return undefined;}
  else return undefined;
 }
 const headers:EngineInput['headers']={};for(const [name,value]of Object.entries(input.headers)){const lower=name.toLowerCase();if(!['idempotency-key','if-match','x-step-up-id','x-request-id'].includes(lower))continue;if(typeof value!=='string'||value.length>200||/[\r\n]/.test(value))return undefined;headers[lower]=value;}
 return {params:structuredClone(input.params),query:{},body:structuredClone(body),headers};
}
function admittedLocally(state:PlatformState,deps:DeniedAuditDependencies,actor:Actor,proof:SessionProposalProof,now:string):boolean {
 if(!deps.sessionHmacKey||!deps.allowedSessionOrigins||!actor.sessionId||!proof.token||!proof.csrfToken||!proof.origin||proof.origin!==deps.allowedSessionOrigins[actor.audience])return false;
 const hash=createHmac('sha256',deps.sessionHmacKey).update(proof.token).digest('hex'),session=state.sessions[hash],user=state.users[actor.userId];
 if(!user||user.status!=='active'||!session||session.userId!==user.id||session.sessionId!==actor.sessionId||session.audience!==actor.audience||session.revokedAt||session.revoked_at||typeof session.expiresAt!=='string'||!Number.isFinite(Date.parse(session.expiresAt))||session.expiresAt<=now||typeof session.csrfToken!=='string'||!equal(proof.csrfToken,session.csrfToken))return false;
 const last=Date.parse(String(session.lastSeenAt??session.lastSeen??session.createdAt));if(!Number.isFinite(last)||last+(deps.sessionIdleTtlMs??1800000)<=Date.parse(now))return false;
 if(actor.consumerId&&actor.consumerId!==user.consumerId||actor.supplierId&&actor.supplierId!==user.supplierId)return false;
 if(actor.audience==='ops'){const grant=state.roleGrants[String(session.personnelGrantId??session.personnel_grant_id)];if(session.authStrength!=='oidc_mfa'||!grant||grant.status!=='active'||grant.revoked_at||grant.subject_id!==user.id||grant.audience!=='ops'||String(grant.expires_at)<=now||grant.issuer!==session.issuer||grant.provider_subject!==session.providerSubject)return false;}
 return true;
}
/** Call ONLY after the original throwing store transaction has settled/rolled back. Failure leaves the original API error untouched. */
export async function persistDeniedCommandAudit(store:PlatformStore,deps:DeniedAuditDependencies,request:DeniedAuditRequest):Promise<boolean> {
 const denied=readDeniedAuditIntent(request.error),actor=request.actor,proof=request.sessionProof;
 if(!denied||denied.operation_id!==request.operationId||!actor?.sessionId||!proof||denied.facts.actor_ref!==actor.userId||denied.facts.actor_kind!=='user')return false;
 const input=safeReplayInput(request.input);if(!input)return false;
 const occurredAt=deps.now();if(!Number.isFinite(Date.parse(occurredAt)))return false;
 const context:NormalizedProposalContext={kind:'audit_denied',subjectId:input.params.id??actor.userId,actorSessionId:actor.sessionId,operationId:request.operationId,input,evidenceId:null,evidenceIds:[],generatedIds:[] as string[],occurredAt,sessionProof:{...proof},deniedAuditMetadata:{expectedCode:denied.reason_code}};
 try {
  return await withNormalizedProposalContext(context,()=>store.transaction(state=>{
   if(!admittedLocally(state,deps,actor,proof,occurredAt))return false;
   const user=state.users[actor.userId]!,currentActor:Actor={userId:user.id,roles:[...user.roles],audience:actor.audience,sessionId:actor.sessionId!,...(user.consumerId?{consumerId:user.consumerId}:{}),...(user.supplierId?{supplierId:user.supplierId}:{})};
   appendDeniedCommandAudit(state,{...deps,now:()=>occurredAt,id:()=>{const length=context.generatedIds.length,id=deps.id();if(context.generatedIds.length===length)context.generatedIds.push(id);else if(context.generatedIds.length!==length+1||context.generatedIds.at(-1)!==id)throw Error('DENIED_AUDIT_ID_CAPTURE_MISMATCH');return id;}},currentActor,request.operationId,input,denied.reason_code);return true;
  }));
 } catch { return false; }
}
