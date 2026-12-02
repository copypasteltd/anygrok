import {createHmac,generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import type {Server} from 'node:http';
import {expect,test} from 'vitest';
import {createInitialState} from '@anygrok/domain';
import {createNormalizedVerifierService,type VerifiedCommandProposal,type VerifierServiceOptions} from '../src/normalized-verifier-service.js';
import {verifyRawEvidenceReceipt,type RawReceiptAuthority} from '../src/normalized-source-port.js';
import {normalizedDigest} from '../src/normalized-validation.js';
import {receiptHttpDatabase,type ReceiptHttpRow} from './fixtures/receipt-registry-http.js';

// Actual HTTP server + actual Ed25519 verification and registry helpers; SQL only is faked.
// Every listener is ephemeral loopback and closed in finally. No real DB / external HTTP.
const at='2026-12-03T00:00:00.000Z',expires='2026-12-03T01:00:00.000Z';
function deferred(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return{promise,resolve};}
function fixture(){
 const keys=generateKeyPairSync('ed25519'),db=receiptHttpDatabase(),state=createInitialState({demo:false,now:at}),stored:VerifiedCommandProposal[]=[],responses:{status:number;commits:number;conflicts:number}[]=[];
 const profile:RawReceiptAuthority={issuer:'synthetic-http-capture',keyId:'raw-key',environment:'synthetic',publicKey:keys.publicKey,method:'native_http_verifier',allowedKinds:['native_key_create_receipt','native_key_readback'],validUntil:'2027-01-01T00:00:00.000Z'};
 let clock=at;
 const token='SYNTHETIC_ONLY_NOT_VALID_A8E31EC83937',sessionKey='synthetic-http-session-hmac',sessionToken='synthetic-http-session-token',csrf='synthetic-http-csrf',uid=randomUUID(),sid=randomUUID(),sessionHash=createHmac('sha256',sessionKey).update(sessionToken).digest('hex');
 state.users[uid]={id:uid,userId:uid,subject:'synthetic-http-user',name:'Synthetic',roles:['registered'],status:'active',consumerId:null,supplierId:null,createdAt:at,revision:'0',locale:'en',timezone:'UTC'};
 state.sessions[sessionHash]={sessionId:sid,userId:uid,audience:'app',csrfToken:csrf,createdAt:at,lastSeenAt:at,expiresAt:expires,revokedAt:null};
 const options:VerifierServiceOptions={environment:'synthetic',serviceToken:token,sessionHmacKey:sessionKey,allowedSessionOrigins:{app:'https://app.synthetic.invalid',ops:'https://ops.synthetic.invalid'},signer:{issuer:'synthetic-unit-verifier',keyId:'unit-key',...keys},trustedSourceIssuers:[],rawReceiptAuthorities:[profile],trustedCommandIssuers:[],transaction:fn=>db.transaction(fn),readSnapshot:async()=>({state:structuredClone(state),revision:'0'}),lookup:async()=>undefined,loadProposal:async()=>undefined,persistProposal:async p=>{stored.push(structuredClone(p));},now:()=>clock};
 const server=createNormalizedVerifierService(options);server.prependListener('request',(_req,res)=>{res.once('finish',()=>{responses.push({status:res.statusCode,commits:db.commits,conflicts:db.conflicts.length});db.events.push('response:'+res.statusCode);});});
 const receipt=(patch:ReceiptHttpRow={})=>{const envelope={schema_version:'anygrok.evidence-receipt.v1',key_id:profile.keyId,event_id:'native-event/http-42',kind:'native_key_create_receipt',subject_id:'operation/http-42',target_digest:normalizedDigest('synthetic-http-target'),payload:{native_key_id:'88'},environment:'synthetic',instance:'native-http-instance',epoch:'1',issued_at:at,expires_at:expires,source_ref:'native-original/http-42',...patch},raw=Buffer.from(JSON.stringify(envelope,null,2)),signature=sign(null,raw,keys.privateKey).toString('base64url');return{raw,signature,body:{raw_body_base64:raw.toString('base64'),signature},proof:verifyRawEvidenceReceipt(raw,signature,'synthetic',[profile],at)};};
 return{server,db,state,stored,responses,receipt,token,uid,sid,options,set now(value:string){clock=value;},sessionProof:{token:sessionToken,csrfToken:csrf,origin:options.allowedSessionOrigins!.app}};
}
async function close(server:Server){server.closeAllConnections();if(!server.listening)return;await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Loopback listener close deadline exceeded')),2000);server.close(error=>{clearTimeout(timer);error?reject(error):resolve();});});expect(server.listening).toBe(false);}
async function serve(run:(f:ReturnType<typeof fixture>&{url:string;get:(path:string,authorized?:boolean)=>Promise<Response>;post:(path:string,body:unknown,authorized?:boolean)=>Promise<Response>})=>Promise<void>){
 const f=fixture();try{
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Loopback listener startup deadline exceeded')),2000);const fail=(error:Error)=>{clearTimeout(timer);reject(error);};f.server.once('error',fail);f.server.listen(0,'127.0.0.1',()=>{clearTimeout(timer);f.server.off('error',fail);resolve();});});
  const address=f.server.address();if(!address||typeof address==='string'||address.address!=='127.0.0.1')throw Error('Expected ephemeral loopback address');const url='http://127.0.0.1:'+address.port;
  const headers=(authorized:boolean)=>({'content-type':'application/json',connection:'close',...(authorized?{authorization:'Bearer '+f.token}:{})});
  await run(Object.assign(f,{url,get:(path:string,authorized=true)=>fetch(url+path,{headers:headers(authorized),signal:AbortSignal.timeout(3000)}),post:(path:string,body:unknown,authorized=true)=>fetch(url+path,{method:'POST',headers:headers(authorized),body:JSON.stringify(body),signal:AbortSignal.timeout(3000)})}));
 }finally{await close(f.server);}
}

test('real receipt HTTP returns 201 original ACK for exact signed bytes, including historical retry without renewal',async()=>serve(async f=>{
 const input=f.receipt(),first=await f.post('/evidence-receipt',input.body);expect(first.status).toBe(201);const ack=await first.json();expect(ack).toEqual({evidence_id:input.proof.id,digest:input.proof.payloadDigest});const facts=structuredClone([f.db.registry,f.db.originals]);
 f.now='2026-12-03T00:10:00.000Z';const again=await f.post('/evidence-receipt',input.body);expect(again.status).toBe(201);expect(await again.json()).toEqual(ack);expect([f.db.registry,f.db.originals]).toEqual(facts);expect(f.db.commits).toBe(2);expect(f.db.conflicts).toHaveLength(0);expect(f.db.calls.filter(c=>c.write)).toHaveLength(2);
}),10000);

test('real receipt HTTP sends 409 only after its conflict quarantine transaction commits',async()=>serve(async f=>{
 const original=f.receipt(),first=await f.post('/evidence-receipt',original.body);expect(first.status).toBe(201);await first.json();const facts=structuredClone([f.db.registry,f.db.originals]),reached=deferred(),release=deferred(),changed=f.receipt({payload:{native_key_id:'89'}});
 f.db.beforeCommit=async result=>{if((result as {status?:string})?.status==='conflict'){f.db.events.push('conflict-awaiting-commit');reached.resolve();await release.promise;}};
 let responseReceived=false;const pending=f.post('/evidence-receipt',changed.body).then(r=>{responseReceived=true;return r;});
 try{await Promise.race([reached.promise,new Promise<never>((_r,reject)=>{const timer=setTimeout(()=>reject(Error('Conflict did not reach commit barrier')),2000);reached.promise.then(()=>clearTimeout(timer));})]);expect(f.db.commits).toBe(1);expect(f.db.conflicts).toHaveLength(1);expect(responseReceived).toBe(false);expect(f.responses.filter(r=>r.status===409)).toEqual([]);}finally{release.resolve();}
 const response=await pending;expect(response.status).toBe(409);expect(await response.json()).toEqual({error:{code:'RECEIPT_EVENT_CONFLICT',quarantined:true}});expect(f.db.commits).toBe(2);expect(f.db.rollbacks).toBe(0);expect(f.db.conflicts[0]).toMatchObject({original_evidence_id:original.proof.id,raw_body_base64:changed.body.raw_body_base64,signature:changed.signature});expect([f.db.registry,f.db.originals]).toEqual(facts);expect(f.responses.find(r=>r.status===409)).toEqual({status:409,commits:2,conflicts:1});expect(f.db.events.indexOf('commit:2')).toBeLessThan(f.db.events.indexOf('response:409'));
}),10000);

test('real source-evidence GET returns exact registered raw envelope and denies revoked or expired originals',async()=>serve(async f=>{
 const input=f.receipt(),post=await f.post('/evidence-receipt',input.body);expect(post.status).toBe(201);await post.json();f.now='2026-12-03T00:10:00.000Z';const path='/source-evidence/'+input.proof.id,response=await f.get(path);expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('no-store');expect(await response.json()).toEqual({...input.body,registered_at:at});
 f.db.revocations.add(input.proof.id);const revoked=await f.get(path);expect(revoked.status).toBe(404);await revoked.text();f.db.revocations.clear();f.db.registry[0]!.revoked_at=at;const inline=await f.get(path);expect(inline.status).toBe(404);await inline.text();f.db.registry[0]!.revoked_at=null;f.now=expires;const expired=await f.get(path);expect(expired.status).toBe(404);await expired.text();expect(f.db.calls.filter(c=>c.write)).toHaveLength(2);expect(f.db.originals[0]!.expires_at).toBe(expires);
}),10000);

test('real verifier HTTP rejects unauthorized requests before SQL or proposal writes and rejects invalid signatures',async()=>serve(async f=>{
 const input=f.receipt();for(const response of [await f.post('/evidence-receipt',input.body,false),await f.get('/source-evidence/'+input.proof.id,false)]){expect(response.status).toBe(401);await response.json();}expect(f.db.calls).toEqual([]);expect(f.db.transactions).toBe(0);expect(f.stored).toEqual([]);
 const wrong=sign(null,Buffer.from('different-raw-bytes'),generateKeyPairSync('ed25519').privateKey).toString('base64url'),response=await f.post('/evidence-receipt',{...input.body,signature:wrong});expect(response.status).toBe(422);await response.json();expect(f.db.calls.every(c=>!c.write)).toBe(true);expect(f.db.commits).toBe(0);expect(f.db.originals).toEqual([]);
}),10000);

test('real verifier proposal HTTP rejects audit-denied secret input with 422 before proposal persistence',async()=>serve(async f=>{
 const proposal:VerifiedCommandProposal={id:randomUUID(),environment:'synthetic',expectedRevision:'0',expectedStateDigest:normalizedDigest(f.state),kind:'audit_denied',subjectId:f.uid,evidenceId:null,evidenceIds:[],actorSessionId:f.sid,operationId:'updateProfile',input:{params:{},query:{},headers:{'idempotency-key':'synthetic-denied-input'},body:{password:'SYNTHETIC_MUST_NOT_PERSIST'}},generatedIds:[randomUUID()],deniedAuditMetadata:{expectedCode:'PERMISSION_DENIED'},occurredAt:at,expiresAt:expires};
 const response=await f.post('/proposals',{kind:'session_command',proposal,sessionProof:f.sessionProof});expect(response.status).toBe(422);const body=await response.json();expect(body).toEqual({error:{code:'AUDIT_DENIED_INPUT_UNSAFE'}});expect(JSON.stringify(body)).not.toContain('SYNTHETIC_MUST_NOT_PERSIST');expect(f.stored).toEqual([]);expect(f.db.calls).toEqual([]);expect(f.db.transactions).toBe(0);
}),10000);
