import {describe,it,expect,vi} from 'vitest';
import {generateKeyPairSync,verify} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {NativeSub2ApiClient,nativeConfigDigest,canonicalNativeJSON,type RuntimeBinding} from '@anygrok/sub2api-adapter';
import {NativeSourceAttestor,createNativeSourceAttestorServer} from './native-source-attestor.js';
import {signedPolicy,provisionSeed,FIXTURE_TIME} from './fixtures/runtime.js';
import {claimApprovedNativeDispatch} from '@anygrok/domain';
const hash=(v:unknown)=>'sha256:'+nativeConfigDigest(v);
function setup(){
 const seed=provisionSeed(),state=seed.s,alias='ag_'+seed.cid.replaceAll('-','')+'@accounts.anygrok.invalid';
 claimApprovedNativeDispatch(state,seed.deps,seed.opid);
 const op=state.operations[seed.opid]!,intent=op.intent as any;
 state.idempotency['native-plan/'+seed.opid]={namespace:'native-plan',operation_id:seed.opid,permanent:true,command:{kind:'provision',
  operation:{operationId:seed.opid,idempotencyKey:String(intent.idempotency_key),actor:String(intent.native_actor_ref)},
  input:{alias,marker:'consumer:'+seed.cid,groups:['official'],supplier:true},passwordSecretRef:'native-password:'+seed.cid}};
 const binding:RuntimeBinding={environment:'synthetic',instance:'fixture',epoch:'1',native_commit:'a'.repeat(40),native_artifact_sha256:'b'.repeat(64),
  config_sha256:'c'.repeat(64),adapter_version:'anygrok-sub2api-v0.5',schema_version:'native-http-v1',profile:'provision'},pair=generateKeyPairSync('ed25519');
 let sourceStatus='active';
 const sourceFetch=vi.fn(async(_input:any,init?:RequestInit)=>{expect(init?.method).toBe('GET');return new Response(JSON.stringify({code:0,data:{id:12,
  email:alias,username:'consumer:'+seed.cid,role:'user',status:sourceStatus,balance:0,allowed_groups:[101],restrict_public_groups:true}}));});
 const client=new NativeSub2ApiClient({baseURL:'https://independent-native.invalid',profile:'source-verifier',credentials:{read:{apiKey:'synthetic-native-read-only',actor:'source-read'}}},sourceFetch),
  probeRegistry=vi.fn(async()=>{}),options={binding,allowedKinds:['native_user_provision'],keyId:'isolated-source-key',issuer:'isolated-source',privateKey:pair.privateKey,
   serviceToken:'SYNTHETIC_ONLY_NOT_VALID_692E0A1DB377',registryEndpoint:'https://registry.invalid/evidence-receipt',now:()=>FIXTURE_TIME,readSnapshot:async()=>structuredClone(state),client,probeRegistry};
 const payload={operation_id:seed.opid,native_user_id:'12',consumer_id:seed.cid,user_id:seed.uid,alias,role:'user',balance:'0',restrict_public_groups:true,allowed_group_ids:['101']};
 const input={evidence_id:'123',kind:'native_user_provision',subject_id:seed.cid,target_digest:hash(intent),payload,environment:'synthetic',instance:'fixture',epoch:'1',
  issued_at:FIXTURE_TIME,expires_at:'2026-12-02T01:00:00.000Z',source_ref:'native-response-sha256:'+'a'.repeat(64)},
  observation={kind:'native_http_readback' as const,operationId:seed.opid,dispatchId:seed.opid,commandDigest:hash(intent),sourceRef:input.source_ref,
   observedAt:FIXTURE_TIME,rawFacts:{id:'FAKE_CALLER_ID_NOT_AUTHORITY'},sourceEvidenceIds:[]};
 return {seed,state,binding,pair,sourceFetch,client,options,input,observation,setInactive:()=>sourceStatus='inactive'};
}
describe('isolated native source attestor actual server',()=>{
 it('independently GETs native source and binds registered original plan before signing; caller observations are not proof',async()=>{const f=setup();try{const attestor=new NativeSourceAttestor(f.options),result=await attestor.attest(f.input,f.observation),raw=Buffer.from(result.raw_body_base64,'base64');expect(verify(null,raw,f.pair.publicKey,Buffer.from(result.signature,'base64url'))).toBe(true);expect(f.sourceFetch).toHaveBeenCalledTimes(1);expect(JSON.parse(raw.toString()).payload).toEqual(f.input.payload);f.setInactive();await expect(attestor.attest(f.input,f.observation)).rejects.toThrow('readback mismatch');expect(f.sourceFetch).toHaveBeenCalledTimes(2);}finally{f.client.close();}});
 it('does not advertise unqueryable auth/exchange/create without independent original transport capture',()=>{const f=setup();try{expect(()=>new NativeSourceAttestor({...f.options,allowedKinds:['native_supply_exchange']})).toThrow('No independent source verifier');expect(()=>new NativeSourceAttestor({...f.options,allowedKinds:['native_supply_auth_url']})).toThrow();}finally{f.client.close();}});
 it('rejects invented original operations and namespace before any native source read',async()=>{const f=setup();try{const attestor=new NativeSourceAttestor(f.options);await expect(attestor.attest({...f.input,environment:'other'},f.observation)).rejects.toThrow();await expect(attestor.attest(f.input,{...f.observation,operationId:'made-up'})).rejects.toThrow('Registered original');await expect(attestor.attest({...f.input,payload:{...f.input.payload,operation_id:'other-operation'}},f.observation)).rejects.toThrow('Original provision intent binding');expect(f.sourceFetch).not.toHaveBeenCalled();}finally{f.client.close();}});
 it('serves authenticated loopback fixed endpoints and signs namespace-bound readiness after registry probe',async()=>{const f=setup(),server=createNativeSourceAttestorServer(f.options);await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));try{const address=server.address() as {port:number},origin='http://127.0.0.1:'+address.port;const rejected=await fetch(origin+'/native-evidence/readback',{method:'POST',body:'{}'});expect(rejected.status).toBe(422);const response=await fetch(origin+'/native-evidence/capabilities',{method:'POST',headers:{authorization:'Bearer SYNTHETIC_ONLY_NOT_VALID_692E0A1DB377','content-type':'application/json'},body:JSON.stringify({binding:f.binding,challenge:'test-challenge',required_strategy:'independent-native-http-readback-v1',registry_endpoint:f.options.registryEndpoint,required_kinds:['native_user_provision']})});const receipt:any=await response.json(),{signature,...payload}=receipt;expect(response.status).toBe(200);expect(f.options.probeRegistry).toHaveBeenCalledWith(['native_user_provision']);expect(verify(null,Buffer.from(canonicalNativeJSON(payload)),f.pair.publicKey,Buffer.from(signature,'base64url'))).toBe(true);}finally{await new Promise<void>(r=>server.close(()=>r()));f.client.close();}});
 it('executable CLI checks isolated config without DB or native contact and refuses unsupported capture kinds',async()=>{const fixture=await signedPolicy(),f=setup();try{const key=path.join(fixture.dir,'source-private.pem'),file=path.join(fixture.dir,'source-config.json');await writeFile(key,f.pair.privateKey.export({format:'pem',type:'pkcs8'}));const config={schema_version:'anygrok.native-source-attestor.v1',host:'127.0.0.1',port:19201,binding:f.binding,allowed_kinds:['native_user_provision'],key_id:'source-key',issuer:'independent-source',private_key_path:key,native_base_url:'https://native.synthetic.invalid',registry_endpoint:'https://registry.synthetic.invalid/evidence-receipt'};await writeFile(file,JSON.stringify(config));const result=await promisify(execFile)(process.execPath,['--import','tsx','apps/worker/src/native-source-attestor-main.ts','--check-config',file],{cwd:process.cwd(),timeout:60000,windowsHide:true,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}});expect(result.stdout).toContain('"database":"not-connected"');expect(result.stdout).toContain('"native":"not-contacted"');await writeFile(file,JSON.stringify({...config,allowed_kinds:['native_supply_exchange']}));await expect(promisify(execFile)(process.execPath,['--import','tsx','apps/worker/src/native-source-attestor-main.ts','--check-config',file],{cwd:process.cwd(),timeout:60000,windowsHide:true,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}})).rejects.toThrow();}finally{f.client.close();await fixture.cleanup();}},150000);
});
