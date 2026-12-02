import {createHmac,sign,verify,timingSafeEqual,type KeyLike} from 'node:crypto';
import type {PlatformState,DomainRecord} from '@anygrok/domain';
import type {VerifiedCommandProposal} from './normalized-verifier-service.js';
import {canonicalJson} from './json.js';
import {normalizedDigest} from './normalized-validation.js';
import {StoreError} from './errors.js';
import {assertDeniedAuditReplayInput} from './denied-audit-replay.js';
export interface SessionProposalProof{token:string;csrfToken:string;origin:string;}
export interface SessionProposalAdmission{issuer:string;keyId:string;admittedAt:string;sessionHash:string;userId:string;audience:'app'|'ops';origin:string;signature:string;}
export interface SessionAdmissionOptions{sessionHmacKey?:string;allowedSessionOrigins?:{app:string;ops:string};sessionIdleTimeoutMs?:number;environment:string;signer:{issuer:string;keyId:string;privateKey:KeyLike;publicKey:KeyLike};}
function fail(code:string):never{throw new StoreError('INVALID_STATE',code);}
function equal(a:string,b:string):boolean{const aa=Buffer.from(a),bb=Buffer.from(b);return aa.length===bb.length&&timingSafeEqual(aa,bb);}
export function assertProposalPublicShape(p:VerifiedCommandProposal):void{
 if(p?.kind==='audit_denied'){if(!p.input)fail('AUDIT_DENIED_INPUT_REQUIRED');assertDeniedAuditReplayInput(p.input);}
 if(p?.rotationMetadata){const m=p.rotationMetadata;const allowed=['parentId','stage','newKeyRefId','childIds'];if(Object.keys(m).some(k=>!allowed.includes(k))||m.parentId!==undefined&&!/^[a-f0-9-]{36}$/.test(m.parentId)||m.newKeyRefId!==undefined&&!/^[a-f0-9-]{36}$/.test(m.newKeyRefId)||m.stage!==undefined&&!['expire_old','create','revoke_old','revoke_new'].includes(m.stage)||m.childIds!==undefined&&(Object.keys(m.childIds).sort().join(',')!=='create,expire_old,revoke_new,revoke_old'||Object.values(m.childIds).some(id=>typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))))fail('ROTATION_METADATA_REJECTED');}
 const allowed=new Set(['id','environment','expectedRevision','expectedStateDigest','kind','subjectId','evidenceId','evidenceIds','actorSessionId','operationId','input','generatedIds','admission','nativeKeyMetadata','receiptMetadata','deniedAuditMetadata','rotationMetadata','occurredAt','expiresAt']);
 if(p?.nativeKeyMetadata&&(Object.keys(p.nativeKeyMetadata).some(key=>key!=='keyRefId')||typeof p.nativeKeyMetadata.keyRefId!=='string'||!/^[a-f0-9-]{36}$/i.test(p.nativeKeyMetadata.keyRefId)))fail('NATIVE_KEY_METADATA_REJECTED');
 if(!p||typeof p!=='object'||Object.keys(p).some(k=>!allowed.has(k))||!Array.isArray(p.generatedIds)||p.generatedIds.some(id=>typeof id!=='string')||!Array.isArray(p.evidenceIds))fail('PROPOSAL_FIELD_NOT_ALLOWED');
}
export function assertProposalCurrentTime(p:VerifiedCommandProposal,now:string):void{assertProposalPublicShape(p);const t=Date.parse(p.occurredAt),n=Date.parse(now);if(!Number.isFinite(t)||!Number.isFinite(n)||t<n-30000||t>n+1000||!Number.isFinite(Date.parse(p.expiresAt))||p.expiresAt<=now)fail('PROPOSAL_CURRENT_TIME_REQUIRED');}
function live(state:PlatformState,p:VerifiedCommandProposal,hash:string,now:string,idle:number):{userId:string;audience:'app'|'ops';session:DomainRecord}{const s=state.sessions[hash];if(!s||String(s.sessionId??s.session_id)!==p.actorSessionId||s.revokedAt||s.revoked_at||!['app','ops'].includes(String(s.audience))||(!Number.isFinite(Date.parse(String(s.expiresAt??s.expires_at)))||String(s.expiresAt??s.expires_at)<=now))fail('PROPOSAL_SESSION_REVOKED');const last=Date.parse(String(s.lastSeenAt??s.lastSeen??s.createdAt??s.created_at));if(!Number.isFinite(last)||last+idle<=Date.parse(now))fail('PROPOSAL_SESSION_IDLE_EXPIRED');const userId=String(s.userId??s.user_id);if(!state.users[userId]||state.users[userId]!.status!=='active')fail('PROPOSAL_ACTOR_REVOKED');if(s.audience==='ops'){const grant=state.roleGrants[String(s.personnelGrantId??s.personnel_grant_id)];if(s.authStrength!=='oidc_mfa'||!grant||grant.status!=='active'||grant.revoked_at||grant.subject_id!==userId||grant.audience!=='ops'||String(grant.expires_at)<=now||grant.issuer!==s.issuer||grant.provider_subject!==s.providerSubject)fail('PROPOSAL_OPS_PERSONNEL_GRANT_REQUIRED');}return{userId,audience:s.audience as 'app'|'ops',session:s};}
function unsigned(p:VerifiedCommandProposal):Record<string,unknown>{const{admission:_a,...rest}=p;return rest;}
function message(p:VerifiedCommandProposal,a:Omit<SessionProposalAdmission,'signature'>):string{return canonicalJson({format:'anygrok-session-proposal-admission.v1',proposal:unsigned(p),admission:a});}
export function admitSessionProposal(state:PlatformState,p:VerifiedCommandProposal,proof:SessionProposalProof|undefined,options:SessionAdmissionOptions,now:string):VerifiedCommandProposal{
 assertProposalCurrentTime(p,now);if(!proof||!proof.token||!proof.csrfToken||!proof.origin||!options.sessionHmacKey||!options.allowedSessionOrigins||p.environment!==options.environment||!p.actorSessionId||!['engine','auth_session_revoke','native_key_claim','audit_denied','key_delivery_claim','key_rotation_claim'].includes(p.kind))fail('SESSION_TOKEN_PROOF_REQUIRED');
 const hash=createHmac('sha256',options.sessionHmacKey).update(proof.token).digest('hex'),binding=live(state,p,hash,now,options.sessionIdleTimeoutMs??1800000);
 if(proof.origin!==options.allowedSessionOrigins[binding.audience]||typeof binding.session.csrfToken!=='string'||!equal(proof.csrfToken,binding.session.csrfToken))fail('PROPOSAL_SESSION_CSRF_OR_ORIGIN_REJECTED');
 const clean={...p,input:p.input?{...p.input,headers:Object.fromEntries(Object.entries(p.input.headers).filter(([key])=>!['cookie','authorization','x-csrf-token'].includes(key.toLowerCase())))}:null};delete clean.admission;
 const a:Omit<SessionProposalAdmission,'signature'>={issuer:options.signer.issuer,keyId:options.signer.keyId,admittedAt:now,sessionHash:hash,userId:binding.userId,audience:binding.audience,origin:proof.origin};
 if(p.kind!=='audit_denied')assertCurrentProposalReferences(state,clean,now);
 return{...clean,admission:{...a,signature:sign(null,Buffer.from(message(clean,a)),options.signer.privateKey).toString('base64')}};
}
/** Exact referenced receipts/grants must remain valid at verifier time, not the request's historical clock. */
export function assertCurrentProposalReferences(state:PlatformState,p:VerifiedCommandProposal,now:string):void{
 const body=p.input?.body&&typeof p.input.body==='object'&&!Array.isArray(p.input.body)?p.input.body as DomainRecord:{};
 const array=(v:unknown):string[]=>Array.isArray(v)&&v.every(x=>typeof x==='string')?v as string[]:[];
 for(const id of array(body.approval_ids)){const a=state.approvals[id];if(!a||a.status!=='approved'||a.revoked_at||String(a.expires_at)<=now||!Number.isFinite(Date.parse(String(a.expires_at))))fail('PROPOSAL_APPROVAL_EXPIRED_AT_VERIFIER_TIME');}
 const evidenceIds=[...p.evidenceIds,...array(body.evidence_ids),...array(body.evidence_refs),...(typeof body.evidence_id==='string'?[body.evidence_id]:[])];
 for(const id of evidenceIds){const e=state.evidenceRecords[id];if(!e||e.revoked_at||String(e.expires_at)<=now||!Number.isFinite(Date.parse(String(e.expires_at))))fail('PROPOSAL_EVIDENCE_EXPIRED_AT_VERIFIER_TIME');}
 const step=p.input?.headers['x-step-up-id']??p.input?.headers['X-Step-Up-Id'];if(step){const e=state.stepUps[step];if(!e||e.verified!==true||e.consumed_at||String(e.expires_at)<=now||!Number.isFinite(Date.parse(String(e.expires_at))))fail('PROPOSAL_STEPUP_EXPIRED_AT_VERIFIER_TIME');}
}
export function verifySessionProposalAdmission(state:PlatformState,p:VerifiedCommandProposal,options:SessionAdmissionOptions,now:string):void{
 assertProposalCurrentTime(p,now);if(p.kind!=='audit_denied')assertCurrentProposalReferences(state,p,now);const a=p.admission;if(!a||a.issuer!==options.signer.issuer||a.keyId!==options.signer.keyId||!options.allowedSessionOrigins||a.origin!==options.allowedSessionOrigins[a.audience]||!Number.isFinite(Date.parse(a.admittedAt))||a.admittedAt>now||Date.parse(a.admittedAt)<Date.parse(now)-30000)fail('SESSION_PROPOSAL_ADMISSION_REQUIRED');const{signature,...facts}=a;if(!verify(null,Buffer.from(message(p,facts)),options.signer.publicKey,Buffer.from(signature,'base64')))fail('SESSION_PROPOSAL_ADMISSION_SIGNATURE_REJECTED');const binding=live(state,p,a.sessionHash,now,options.sessionIdleTimeoutMs??1800000);if(binding.userId!==a.userId||binding.audience!==a.audience)fail('SESSION_PROPOSAL_ADMISSION_BINDING_REJECTED');
}
