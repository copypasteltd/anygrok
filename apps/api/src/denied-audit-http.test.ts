import {createHmac,generateKeyPairSync,randomUUID,sign,verify} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {commandDigest,decideApproval,digest,registerEvidence,requestApproval,type DomainRecord} from '@anygrok/domain';
import {MemoryStore,canonicalJson} from '@anygrok/db';
import {buildApp} from './app.js';
import {identityFixtureState,clock} from './auth-lifecycle.test-fixtures.js';
import {identityPolicyDigest} from './auth-lifecycle.js';
async function fixture(){
 const f=identityFixtureState(),keys=generateKeyPairSync('ed25519'),policy={...f.policy,approval_id:randomUUID()},target=identityPolicyDigest(policy),payload={policy_version:policy.version},source='synthetic-http-identity/'+randomUUID();
 const receipt={kind:'identity_policy',subject_id:policy.version,target_digest:target,payload,payload_digest:digest(payload),environment:f.config.environment,instance:null,epoch:null,issued_at:clock,expires_at:policy.expires_at,source_ref:source,simulation:false},signature=sign(null,Buffer.from(canonicalJson(receipt)),keys.privateKey);
 const e=registerEvidence(f.state,{kind:'identity_policy',subject_id:policy.version,target_digest:target,payload,environment:f.config.environment,issued_at:clock,expires_at:policy.expires_at,source_ref:source,simulation:false},{now:()=>clock,id:randomUUID},{authorityId:'synthetic-http-policy-signer',method:'provider_signature',environment:f.config.environment,allowedKinds:['identity_policy'],verify:row=>verify(null,Buffer.from(canonicalJson(row)),keys.publicKey,signature)});
 const approval=requestApproval(f.state,f.ops,{action:'activateIdentityPolicy',subject_id:policy.version,target_digest:target,expires_at:policy.expires_at,evidence_refs:[String(e.evidence_id)]},{now:()=>clock,id:()=>policy.approval_id});decideApproval(f.state,f.ops2,String(approval.approval_id),{decision:'approve',expected_digest:target,reason_code:'synthetic_http_test'},{now:()=>clock});
 const config={...f.config,demoAllowed:false,identityPolicy:policy},token='SYNTHETIC_ONLY_NOT_VALID_F51F6053E2B9',csrf='synthetic-http-csrf-never-audit',hash=createHmac('sha256',config.sessionKey).update(token).digest('hex'),sessionId=randomUUID();
 f.state.sessions[hash]={sessionId,userId:f.user.id,audience:'app',csrfToken:csrf,createdAt:clock,lastSeenAt:clock,authTime:clock,expiresAt:'2026-12-03T08:00:00.000Z',revokedAt:null,keyVersion:policy.session.key_version,policyVersion:policy.version,policyDigest:target};
 const store=new MemoryStore({seed:f.state,demo:true}),app=await buildApp({store,config,now:()=>clock,tickDemo:false,environment:{},fetcher:async()=>{throw Error('HTTP audit test forbids network');}});
 const headers=()=>({origin:config.appOrigin,cookie:'__Host-anygrok_session='+token,'x-csrf-token':csrf,'idempotency-key':randomUUID(),'if-match':'"1"','x-request-id':randomUUID()});
 return{...f,store,app,config,headers,token,csrf,sessionId};
}
function eventDigest(row:DomainRecord){const{event_digest,...facts}=row;expect(event_digest).toBe(digest(facts));}
describe('W54 actual HTTP audited business transaction boundary',()=>{
 it('keeps schema-valid domain FORBIDDEN status and persists exactly one safe audit outside failed transaction',async()=>{
  const f=await fixture();try{await f.store.transaction(s=>{s.users[f.user.id]!.roles=['registered'];});const before=await f.store.read(),supplied=f.headers();
   const response=await f.app.server.inject({method:'POST',url:'/api/v1/payout-accounts/'+randomUUID()+'/disable',headers:{...supplied,'x-step-up-id':randomUUID()},payload:{reason_code:'security_review'}});
   expect(response.statusCode).toBe(403);expect(response.json().error.code).toBe('FORBIDDEN');const after=await f.store.read();expect(after.audit).toHaveLength(before.audit.length+1);expect({...after,audit:before.audit}).toEqual(before);const event=after.audit.at(-1)!;expect(event).toMatchObject({action:'disablePayoutAccount',outcome:'denied',outcome_code:'FORBIDDEN',actor_ref:f.user.id,actor_roles:['registered'],effect_state:'none'});expect(event.request_id).not.toBe(supplied['x-request-id']);expect(typeof event.request_id).toBe('string');expect(String(event.request_id).length).toBeGreaterThan(0);expect(canonicalJson(after.audit)).not.toContain(f.token);expect(canonicalJson(after.audit)).not.toContain(f.csrf);eventDigest(event);
  }finally{await f.app.close();}
 });
 it('expired step-up reaches Engine and stays unconsumed while HTTP denial commits audit only',async()=>{
  const f=await fixture();try{const id=randomUUID(),grant=randomUUID(),body={reason_code:'security_review'};await f.store.transaction(s=>{s.users[f.user.id]!.roles=['supplier'];s.payoutAccounts[id]={payout_account_id:id,user_id:f.user.id,revision:'1',verification_status:'verified'};s.stepUps[grant]={user_id:f.user.id,session_id:f.sessionId,action:'disablePayoutAccount',target_id:id,intent_digest:commandDigest('disablePayoutAccount',{params:{id},body}),verified:true,consumed_at:null,expires_at:'2026-12-02T07:59:59.000Z'};});const before=await f.store.read();
   const response=await f.app.server.inject({method:'POST',url:'/api/v1/payout-accounts/'+id+'/disable',headers:{...f.headers(),'x-step-up-id':grant},payload:body});expect(response.statusCode).toBe(403);expect(response.json().error.code).toBe('STEP_UP_REQUIRED');const after=await f.store.read();expect({...after,audit:before.audit}).toEqual(before);expect(after.audit).toHaveLength(before.audit.length+1);expect(after.stepUps[grant]!.consumed_at).toBeNull();expect(after.audit.at(-1)).toMatchObject({before_digest:digest(before.payoutAccounts[id]),after_digest:digest(before.payoutAccounts[id]),outcome_code:'STEP_UP_REQUIRED'});eventDigest(after.audit.at(-1)!);
  }finally{await f.app.close();}
 });
 it('successful profile HTTP mutations have actual differing business digests and an intact separate linked chain',async()=>{
  const f=await fixture();try{const before=await f.store.read(),original=digest(before.users[f.user.id]),privateName='Synthetic private profile value';const a=await f.app.server.inject({method:'PATCH',url:'/api/v1/me',headers:f.headers(),payload:{display_name:privateName}});expect(a.statusCode).toBe(200);const middle=await f.store.read(),first=middle.audit.at(-1)!;expect(first).toMatchObject({before_digest:original,after_digest:digest(middle.users[f.user.id]),outcome:'succeeded'});expect(first.before_digest).not.toBe(first.after_digest);const b=await f.app.server.inject({method:'PATCH',url:'/api/v1/me',headers:{...f.headers(),'if-match':'"2"'},payload:{locale:'fr'}});expect(b.statusCode).toBe(200);const after=await f.store.read(),second=after.audit.at(-1)!;expect(second).toMatchObject({before_digest:digest(middle.users[f.user.id]),after_digest:digest(after.users[f.user.id]),previous_event_digest:first.event_digest});expect(after.audit).toHaveLength(before.audit.length+2);expect(canonicalJson(after.audit)).not.toContain(privateName);for(const secret of [f.token,f.csrf,f.config.sessionKey])expect(canonicalJson(after.audit)).not.toContain(secret);eventDigest(first);eventDigest(second);
  }finally{await f.app.close();}
 });
});
