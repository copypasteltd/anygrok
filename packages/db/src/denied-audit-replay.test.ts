import {createHmac,generateKeyPairSync,randomUUID} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {appendDeniedCommandAudit,createInitialState,createDemoUser,commandDigest,type Actor,type EngineDependencies,type EngineInput,type PlatformState} from '@anygrok/domain';
import {admitSessionProposal,verifySessionProposalAdmission,type SessionAdmissionOptions} from './normalized-session-admission.js';
import {assertDeniedAuditReplayInput,replayDeniedAudit,type DeniedAuditProposal} from './denied-audit-replay.js';
import {normalizedDigest} from './normalized-validation.js';
import {replayAuthoritativeProposal,type VerifiedCommandProposal,type VerifierServiceOptions} from './normalized-verifier-service.js';
import type {NormalizedUnit} from './normalized-unit.js';
const occurredAt='2026-12-03T00:00:00.000Z',now='2026-12-03T00:00:01.000Z',environment='denied-verifier-test',origin='https://app.example.invalid',sessionKey='synthetic-verifier-session-key';
function fixture(operationId='updateProfile',reason='PROFILE_FIELD_FORBIDDEN',configure?:(state:PlatformState,actor:Actor,input:EngineInput)=>void){
 const before=createInitialState({demo:true,now:occurredAt}),user=createDemoUser(before,{subject:'verifier-denial',name:'Fixture'},occurredAt);before.demo=false;
 const proof={token:'SYNTHETIC_ONLY_NOT_VALID_B42B7DA50172',csrfToken:'synthetic-csrf-private',origin},hash=createHmac('sha256',sessionKey).update(proof.token).digest('hex'),sessionId=randomUUID();
 before.sessions[hash]={sessionId,userId:user.id,audience:'app',csrfToken:proof.csrfToken,createdAt:occurredAt,lastSeenAt:occurredAt,expiresAt:'2026-12-03T01:00:00.000Z',revokedAt:null};
 const actor:Actor={userId:user.id,roles:[...user.roles],audience:'app',sessionId},input:EngineInput={params:{},query:{},body:{decision:'approve'},headers:{'idempotency-key':randomUUID(),'if-match':'"1"','x-request-id':randomUUID()}};
 configure?.(before,actor,input);
 const ids:string[]=[],deps:EngineDependencies={environment,demo:false,now:()=>occurredAt,id:()=>{const id=randomUUID();ids.push(id);return id;}},expected=structuredClone(before);appendDeniedCommandAudit(expected,deps,actor,operationId,input,reason);
 const keys=generateKeyPairSync('ed25519'),options:SessionAdmissionOptions={environment,sessionHmacKey:sessionKey,allowedSessionOrigins:{app:origin,ops:'https://ops.example.invalid'},signer:{issuer:'denial-verifier',keyId:'test-key',privateKey:keys.privateKey,publicKey:keys.publicKey}};
 const unsigned={id:randomUUID(),kind:'audit_denied',environment,expectedRevision:'1',expectedStateDigest:normalizedDigest(expected),subjectId:input.params.id??actor.userId,actorSessionId:sessionId,operationId,input,evidenceId:null,evidenceIds:[],generatedIds:ids,occurredAt,expiresAt:'2026-12-03T00:00:20.000Z',deniedAuditMetadata:{expectedCode:reason}} as unknown as VerifiedCommandProposal;
 const admit=()=>admitSessionProposal(before,unsigned,proof,options,now) as VerifiedCommandProposal&DeniedAuditProposal;
 const run=(proposal:DeniedAuditProposal,base=before,at=now)=>{verifySessionProposalAdmission(base,proposal as VerifiedCommandProposal,options,at);const after=structuredClone(base);let cursor=0;replayDeniedAudit(base,after,{...deps,id:()=>proposal.generatedIds[cursor++]!},proposal,actor,at);return{after,cursor};};
 const authority=(proposal:VerifiedCommandProposal):VerifierServiceOptions=>({...options,serviceToken:'synthetic-service-token',trustedSourceIssuers:[],trustedCommandIssuers:[],readSnapshot:async()=>({state:structuredClone(before),revision:'1'}),lookup:async()=>undefined,loadProposal:async()=>proposal,persistProposal:async()=>{throw Error('Not HTTP in unit test');},transaction:async()=>{throw Error('Not PostgreSQL in unit test');},now:()=>now});
 return{before,actor,input,unsigned,proof,options,admit,run,expected,ids,authority};
}
describe('W54 independently admitted audit-only denied replay',()=>{
 it('uses actual signed session admission, verifier-now shadow and full deterministic ID sequence; copies audit only',async()=>{
  const f=fixture(),p=f.admit(),r=f.run(p);expect(r.after).toEqual(f.expected);expect(r.cursor).toBe(f.ids.length);expect({...r.after,audit:f.before.audit}).toEqual(f.before);expect(Object.isFrozen(r.after.audit[0])).toBe(true);expect(JSON.stringify(r.after.audit)).not.toContain(f.proof.token);
  const u={expectedRevision:'1',stateDigest:p.expectedStateDigest} as NormalizedUnit,result=await replayAuthoritativeProposal(f.authority(p),u);expect(result.after).toEqual(f.expected);expect(result.before).toEqual(f.before);
 });
 it('rejects missing or tampered real admission before audit replay and leaves before unchanged',()=>{
  const f=fixture(),p=f.admit(),before=normalizedDigest(f.before),missing={...p};delete missing.admission;
  expect(()=>f.run(missing)).toThrow('SESSION_PROPOSAL_ADMISSION_REQUIRED');const tampered={...p,deniedAuditMetadata:{expectedCode:'FORBIDDEN'}};expect(()=>f.run(tampered)).toThrow('SESSION_PROPOSAL_ADMISSION_SIGNATURE_REJECTED');expect(normalizedDigest(f.before)).toBe(before);
 });
 it('denial reason substitution signed by a real session still cannot satisfy independently reexecuted code',()=>{
  const f=fixture(),wrong={...f.unsigned,deniedAuditMetadata:{expectedCode:'FORBIDDEN'}} as VerifiedCommandProposal,p=admitSessionProposal(f.before,wrong,f.proof,f.options,now) as VerifiedCommandProposal&DeniedAuditProposal,before=normalizedDigest(f.before);expect(()=>f.run(p)).toThrow('AUDIT_DENIAL_NOT_REPRODUCED');expect(normalizedDigest(f.before)).toBe(before);
 });
 it('rejects changed now-time denial, stale time and ID sequence truncation without committing a draft',()=>{
  const f=fixture('updateKey','CAPABILITY_UNAVAILABLE',(s,a,input)=>{const id=randomUUID(),grant=randomUUID();input.params={id};input.body={};input.headers['x-step-up-id']=grant;s.keys[id]={key_ref_id:id,user_id:a.userId,consumer_id:s.users[a.userId]!.consumerId,state:'active',revision:'1'};s.stepUps[grant]={user_id:a.userId,session_id:a.sessionId!,action:'updateKey',target_id:id,intent_digest:commandDigest('updateKey',input),verified:true,consumed_at:null,expires_at:'2026-12-03T00:00:00.500Z'};});
  const p=f.admit(),before=normalizedDigest(f.before);expect(()=>f.run(p)).toThrow('AUDIT_DENIAL_NOT_REPRODUCED');expect(normalizedDigest(f.before)).toBe(before);
  const other=fixture(),signed=other.admit();expect(()=>other.run(signed,other.before,'2026-12-03T00:01:00.000Z')).toThrow('PROPOSAL_CURRENT_TIME_REQUIRED');
  const truncated={...other.unsigned,generatedIds:other.ids.slice(0,-1)} as VerifiedCommandProposal,q=admitSessionProposal(other.before,truncated,other.proof,other.options,now) as VerifiedCommandProposal&DeniedAuditProposal;expect(()=>other.run(q)).toThrow('AUDIT_DENIED_SHADOW_ID_MISSING');
 });
 it('audits an expired grant denial with real admission without consuming the grant or treating it as authorization',()=>{
  const f=fixture('updateKey','STEP_UP_REQUIRED',(s,a,input)=>{const id=randomUUID(),grant=randomUUID();input.params={id};input.body={};input.headers['x-step-up-id']=grant;s.keys[id]={key_ref_id:id,user_id:a.userId,state:'active',revision:'1'};s.stepUps[grant]={user_id:a.userId,session_id:a.sessionId!,action:'updateKey',target_id:id,intent_digest:commandDigest('updateKey',input),verified:true,consumed_at:null,expires_at:'2026-12-02T23:59:00.000Z'};});
  const p=f.admit(),r=f.run(p);expect(r.after).toEqual(f.expected);expect({...r.after,audit:f.before.audit}).toEqual(f.before);expect(Object.values(r.after.stepUps)[0]!.consumed_at).toBeNull();expect(r.after.journals).toEqual({});
 });
 it('rejects secret-bearing arbitrary proposals and pre-mutated after-state instead of trusting any supplied business change',()=>{
  const f=fixture(),unsafe={...f.input,body:{password:'SYNTHETIC_ONLY_NOT_VALID_D7EDF5AF6B41',payload:{token:'SYNTHETIC_ONLY_NOT_VALID_F06E194DE9D2'}}};expect(()=>assertDeniedAuditReplayInput(unsafe)).toThrow('AUDIT_DENIED_INPUT_UNSAFE');expect(()=>assertDeniedAuditReplayInput({...f.input,headers:{cookie:f.proof.token}})).toThrow('AUDIT_DENIED_INPUT_UNSAFE');
  const p=f.admit(),after=structuredClone(f.before);after.users[f.actor.userId]!.name='forged after';const before=normalizedDigest(after);expect(()=>replayDeniedAudit(f.before,after,{environment,demo:false,now:()=>occurredAt,id:()=>randomUUID()},p,f.actor,now)).toThrow('AUDIT_DENIED_BASELINE_CHANGED');expect(normalizedDigest(after)).toBe(before);
 });
});
