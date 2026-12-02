import {createHmac,randomUUID} from 'node:crypto';
import {describe,expect,it,vi} from 'vitest';
import {PlatformEngine,createInitialState,createDemoUser,readDeniedAuditIntent,commandDigest,type Actor,type EngineDependencies,type EngineInput,type PlatformState} from '@anygrok/domain';
import {captureNormalizedId,currentNormalizedProposalContext,type NormalizedProposalContext,type PlatformStore} from '@anygrok/db';
import {persistDeniedCommandAudit,type DeniedAuditDependencies} from './denied-audit.js';
const at='2026-12-03T00:00:00.000Z',sessionKey='local-synthetic-session-proof-key',origin='https://app.example.invalid';
function fixture(){
 const state=createInitialState({demo:true,now:at}),user=createDemoUser(state,{subject:'denied-audit',name:'User'},at);state.demo=false;
 const proof={token:'SYNTHETIC_ONLY_NOT_VALID_5E556AD12461',csrfToken:'synthetic-csrf-never-record',origin},hash=createHmac('sha256',sessionKey).update(proof.token).digest('hex'),sid=randomUUID();
 state.sessions[hash]={sessionId:sid,userId:user.id,audience:'app',csrfToken:proof.csrfToken,createdAt:at,lastSeenAt:at,expiresAt:'2026-12-03T01:00:00.000Z',revokedAt:null};
 const actor:Actor={userId:user.id,sessionId:sid,audience:'app',roles:[...user.roles]},deps:DeniedAuditDependencies={now:()=>at,id:()=>captureNormalizedId(randomUUID()),demo:false,environment:'denied-test',sessionHmacKey:sessionKey,allowedSessionOrigins:{app:origin,ops:'https://ops.example.invalid'}};
 let committed=state,count=0;const contexts:NormalizedProposalContext[]=[],store:PlatformStore={async read(){return structuredClone(committed);},async transaction<T>(run:(s:PlatformState)=>T|Promise<T>):Promise<T>{count++;const draft=structuredClone(committed),value=await run(draft);const context=currentNormalizedProposalContext();if(context)contexts.push(context);committed=draft;return value;},async close(){}};
 const input:EngineInput={params:{},query:{},body:{decision:'approve'},headers:{'idempotency-key':randomUUID(),'if-match':'"1"','x-request-id':randomUUID(),cookie:proof.token,'x-csrf-token':proof.csrfToken}};
 const deny=async(operationId='updateProfile',request=input)=>{try{await store.transaction(s=>new PlatformEngine(s,deps).execute(operationId,actor,request));throw Error('Expected denied command');}catch(error){expect(readDeniedAuditIntent(error)).toBeDefined();return error;}};
 return{store,state,user,actor,proof,deps,input,hash,contexts,deny,count:()=>count};
}
describe('W54 authenticated denied-command separate API transaction',()=>{
 it('rolls back original business transaction then commits only reproduced audit with safe proposal and real proof',async()=>{
  const f=fixture(),before=await f.store.read(),error=await f.deny();expect(await f.store.read()).toEqual(before);expect(f.count()).toBe(1);
  expect(await persistDeniedCommandAudit(f.store,f.deps,{actor:f.actor,operationId:'updateProfile',input:f.input,sessionProof:f.proof,error})).toBe(true);
  const after=await f.store.read();expect({...after,audit:before.audit}).toEqual(before);expect(after.audit).toHaveLength(1);expect(after.audit[0]).toMatchObject({outcome:'denied',reason_code:'PROFILE_FIELD_FORBIDDEN',request_id:f.input.headers['x-request-id']});
  const proposal=f.contexts[0]! as NormalizedProposalContext&{deniedAuditMetadata:{expectedCode:string}};expect(proposal.kind).toBe('audit_denied');expect(proposal.deniedAuditMetadata.expectedCode).toBe('PROFILE_FIELD_FORBIDDEN');expect(proposal.generatedIds).toHaveLength(2);expect(proposal.sessionProof).toEqual(f.proof);expect(JSON.stringify(proposal.input)).not.toContain(f.proof.token);expect(JSON.stringify(proposal.input)).not.toContain(f.proof.csrfToken);expect(JSON.stringify(after.audit)).not.toContain(f.proof.token);
 });
 it('refuses missing session proof, anonymous actor and non-domain errors without opening a denial transaction',async()=>{
  const f=fixture(),error=await f.deny(),count=f.count();expect(await persistDeniedCommandAudit(f.store,f.deps,{actor:f.actor,operationId:'updateProfile',input:f.input,error})).toBe(false);expect(await persistDeniedCommandAudit(f.store,f.deps,{actor:null,operationId:'updateProfile',input:f.input,sessionProof:f.proof,error})).toBe(false);expect(await persistDeniedCommandAudit(f.store,f.deps,{actor:f.actor,operationId:'updateProfile',input:f.input,sessionProof:f.proof,error:Error('synthetic')})).toBe(false);expect(f.count()).toBe(count);expect((await f.store.read()).audit).toHaveLength(0);
 });
 it('checks HMAC cookie binding, exact CSRF and allowed origin instead of accepting asserted session identity',async()=>{
  const f=fixture(),error=await f.deny();for(const proof of [{...f.proof,token:'wrong-token'},{...f.proof,csrfToken:'wrong-csrf'},{...f.proof,origin:'https://spoof.invalid'}])expect(await persistDeniedCommandAudit(f.store,f.deps,{actor:f.actor,operationId:'updateProfile',input:f.input,sessionProof:proof,error})).toBe(false);expect((await f.store.read()).audit).toHaveLength(0);
 });
 it('refuses revoked sessions and unconfigured proof verification policies',async()=>{
  const f=fixture(),error=await f.deny();await f.store.transaction(s=>{s.sessions[f.hash]!.revokedAt=at;});expect(await persistDeniedCommandAudit(f.store,f.deps,{actor:f.actor,operationId:'updateProfile',input:f.input,sessionProof:f.proof,error})).toBe(false);const{sessionHmacKey:_key,...unconfigured}=f.deps;expect(await persistDeniedCommandAudit(f.store,unconfigured,{actor:f.actor,operationId:'updateProfile',input:f.input,sessionProof:f.proof,error})).toBe(false);expect((await f.store.read()).audit).toHaveLength(0);
 });
 it('does not persist unknown client fields or any raw token/password/cookie/code payload to proposal storage',async()=>{
  const f=fixture(),request={...f.input,body:{decision:'approve',password:'SYNTHETIC_ONLY_NOT_VALID_DFE7ED3DCA6C',authorization_code:'SYNTHETIC_ONLY_NOT_VALID_63F5210E7B51',payload:{token:'SYNTHETIC_ONLY_NOT_VALID_F06E194DE9D2'}}},error=await f.deny('updateProfile',request),count=f.count();expect(await persistDeniedCommandAudit(f.store,f.deps,{actor:f.actor,operationId:'updateProfile',input:request,sessionProof:f.proof,error})).toBe(false);expect(f.count()).toBe(count);expect(f.contexts).toHaveLength(0);expect((await f.store.read()).audit).toHaveLength(0);
 });
 it('preserves the original API error if the independent denial transaction cannot commit',async()=>{
  const f=fixture(),error=await f.deny(),before=await f.store.read(),broken:PlatformStore={...f.store,transaction:vi.fn(async()=>{throw Error('Synthetic persistence failure');})};expect(await persistDeniedCommandAudit(broken,f.deps,{actor:f.actor,operationId:'updateProfile',input:f.input,sessionProof:f.proof,error})).toBe(false);expect(await f.store.read()).toEqual(before);expect(readDeniedAuditIntent(error)?.reason_code).toBe('PROFILE_FIELD_FORBIDDEN');
 });
 it('never commits supplied grants or failed business drafts while replaying a denial that consumed a grant in its replica',async()=>{
  const f=fixture(),id=randomUUID(),grant=randomUUID(),request:EngineInput={params:{id},query:{},body:{},headers:{'idempotency-key':randomUUID(),'if-match':'"1"','x-step-up-id':grant,'x-request-id':randomUUID()}};
  await f.store.transaction(s=>{s.keys[id]={key_ref_id:id,user_id:f.user.id,consumer_id:f.user.consumerId,state:'active',revision:'1',simulation:false};s.stepUps[grant]={user_id:f.user.id,session_id:f.actor.sessionId!,action:'updateKey',target_id:id,intent_digest:commandDigest('updateKey',request),verified:true,consumed_at:null,expires_at:'2026-12-03T01:00:00.000Z'};});
  const before=await f.store.read(),error=await f.deny('updateKey',request);expect(readDeniedAuditIntent(error)?.reason_code).toBe('CAPABILITY_UNAVAILABLE');expect(await persistDeniedCommandAudit(f.store,f.deps,{actor:f.actor,operationId:'updateKey',input:request,sessionProof:f.proof,error})).toBe(true);const after=await f.store.read();expect({...after,audit:before.audit}).toEqual(before);expect(after.stepUps[grant]!.consumed_at).toBeNull();expect(after.keys[id]!.state).toBe('active');expect(after.journals).toEqual({});
 });
});
