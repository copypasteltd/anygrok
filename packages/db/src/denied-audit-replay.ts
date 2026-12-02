import { appendDeniedCommandAudit, type Actor, type EngineDependencies, type EngineInput, type PlatformState } from '@anygrok/domain';
import type { SessionProposalAdmission } from './normalized-session-admission.js';
import { normalizedDigest } from './normalized-validation.js';
import { StoreError } from './errors.js';

export interface DeniedAuditProposal {kind:string;operationId:string|null;input:EngineInput|null;actorSessionId:string|null;occurredAt:string;generatedIds:string[];evidenceId:string|null;evidenceIds:string[];admission?:SessionProposalAdmission;deniedAuditMetadata?:{expectedCode:string};}
function fail(code:string):never{throw new StoreError('INVALID_STATE',code);}
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&(Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
/** Reject unsafe proposer input before proposal persistence as well as replay; session admission is not permission to store credentials. */
export function assertDeniedAuditReplayInput(input:EngineInput|null):void {
 if(!input||!record(input.params)||Object.keys(input.params).some(k=>!['id','provider'].includes(k))||Object.values(input.params).some(v=>typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/.test(v))||!record(input.query)||Object.keys(input.query).length)fail('AUDIT_DENIED_INPUT_UNSAFE');
 const b=input.body===null||input.body===undefined?{}:input.body;if(!record(b)||Object.keys(b).length>40)fail('AUDIT_DENIED_INPUT_UNSAFE');
 const references=new Set(['target_id','subject_id','incident_id','evidence_id','policy_id','config_id','consumer_id','supplier_id','resource_id','application_id','authorization_id','order_id','payout_id','refund_id','destination_version','quote_id','legal_terms_version_id','session_id','ceremony_id']);
 const codes=new Set(['reason_code','decision','status','target_type','scope','action','target','locale']),digests=new Set(['expected_digest','target_digest','intent_digest','quote_digest','evidence_digest','scope_digest']),revisions=new Set(['expected_revision','revision','binding_epoch','quote_version']);
 for(const [key,value]of Object.entries(b)){
  if(references.has(key)){if(typeof value!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/.test(value))fail('AUDIT_DENIED_INPUT_UNSAFE');}
  else if(codes.has(key)){if(typeof value!=='string'||!/^[A-Za-z][A-Za-z0-9_.:-]{0,119}$/.test(value))fail('AUDIT_DENIED_INPUT_UNSAFE');}
  else if(digests.has(key)){if(typeof value!=='string'||!/^sha256:[a-f0-9]{64}$/.test(value))fail('AUDIT_DENIED_INPUT_UNSAFE');}
  else if(revisions.has(key)){if(typeof value!=='string'||!/^[0-9]{1,30}$/.test(value))fail('AUDIT_DENIED_INPUT_UNSAFE');}
  else if(['evidence_refs','approval_ids','evidence_ids'].includes(key)){if(!Array.isArray(value)||value.length>100||value.some(v=>typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/.test(v)))fail('AUDIT_DENIED_INPUT_UNSAFE');}
  else if(['marketing_opt_in','product_updates'].includes(key)){if(typeof value!=='boolean')fail('AUDIT_DENIED_INPUT_UNSAFE');}
  else fail('AUDIT_DENIED_INPUT_UNSAFE');
 }
 if(!record(input.headers)||Object.entries(input.headers).some(([name,value])=>!['idempotency-key','if-match','x-step-up-id','x-request-id'].includes(name)||typeof value!=='string'||value.length>200||/[\r\n]/.test(value)))fail('AUDIT_DENIED_INPUT_UNSAFE');
}
/** Root must verify the real SessionProposalAdmission signature before calling this transition. No event or after-state is accepted from the proposer. */
export function replayDeniedAudit(before:PlatformState,after:PlatformState,deps:EngineDependencies,proposal:DeniedAuditProposal,actor:Actor|null,verifierNow:string):void {
 const m=proposal.deniedAuditMetadata,a=proposal.admission;
 if(proposal.kind!=='audit_denied'||!m||Object.keys(m).length!==1||typeof m.expectedCode!=='string'||!/^[A-Z][A-Z0-9_]{0,119}$/.test(m.expectedCode)||!proposal.operationId||!proposal.input||!actor?.sessionId||proposal.actorSessionId!==actor.sessionId||!a||a.userId!==actor.userId||a.audience!==actor.audience||!a.signature||proposal.evidenceId!==null||proposal.evidenceIds.length)fail('AUDIT_DENIED_ADMITTED_SCOPE_REQUIRED');
 assertDeniedAuditReplayInput(proposal.input);
 const session=before.sessions[a.sessionHash],user=before.users[actor.userId];
 if(!session||session.userId!==actor.userId||session.sessionId!==actor.sessionId||session.audience!==actor.audience||session.revokedAt||session.revoked_at||typeof session.expiresAt!=='string'||session.expiresAt<=verifierNow||!user||user.status!=='active')fail('AUDIT_DENIED_SESSION_BINDING_CHANGED');
 if(normalizedDigest(before)!==normalizedDigest(after))fail('AUDIT_DENIED_BASELINE_CHANGED');
 const t=Date.parse(proposal.occurredAt),now=Date.parse(verifierNow);if(!Number.isFinite(t)||!Number.isFinite(now)||t<now-30000||t>now+1000||deps.now()!==proposal.occurredAt)fail('AUDIT_DENIED_CURRENT_TIME_REQUIRED');
 const currentActor:Actor={userId:user.id,roles:[...user.roles],audience:actor.audience,sessionId:actor.sessionId,...(user.consumerId?{consumerId:user.consumerId}:{}),...(user.supplierId?{supplierId:user.supplierId}:{})};
 let shadowCursor=0;const shadow=structuredClone(before);
 appendDeniedCommandAudit(shadow,{...deps,now:()=>verifierNow,id:()=>{const id=proposal.generatedIds[shadowCursor++];if(!id)fail('AUDIT_DENIED_SHADOW_ID_MISSING');return id;}},currentActor,proposal.operationId,proposal.input,m.expectedCode);
 if(shadowCursor!==proposal.generatedIds.length)fail('AUDIT_DENIED_SHADOW_SEQUENCE_CHANGED');
 const deterministic=structuredClone(before);
 appendDeniedCommandAudit(deterministic,deps,currentActor,proposal.operationId,proposal.input,m.expectedCode);
 if(normalizedDigest({...deterministic,audit:before.audit})!==normalizedDigest(before))fail('AUDIT_DENIED_BUSINESS_MUTATION');
 after.audit=deterministic.audit;
}
