import {afterEach,describe,it,expect} from 'vitest';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {canonicalNativeJSON,nativeConfigDigest,loadNativeRuntimePolicy} from './index.js';
import type {RuntimeBinding} from './capability-manifest.js';
const cleanup:(()=>Promise<void>)[]=[];afterEach(async()=>{for(const f of cleanup.splice(0))await f();});
async function policy(profile:RuntimeBinding['profile']='supply',age=60000,scope=true){
 const dir=await mkdtemp(path.join(tmpdir(),'anygrok-observation-policy-'));cleanup.push(()=>rm(dir,{recursive:true,force:true}));const file=path.join(dir,'policy.json'),manifest=path.join(dir,'manifest.json'),{privateKey,publicKey}=generateKeyPairSync('ed25519');
 const p={schema_version:'anygrok.native-runtime.v2',profile,base_url:'https://synthetic.invalid',environment:'synthetic',instance:'fixture',epoch:'1',native_commit:'a'.repeat(40),native_artifact_sha256:'b'.repeat(64),manifest_path:manifest,groups:{official:'1',market:'2',quarantine:'3'},access_profiles:{},allow_private_http:false,supply_observation:{enabled:true,max_snapshot_age_ms:age}};
 const {manifest_path:_ignored,...config}=p,binding:RuntimeBinding={profile,environment:p.environment,instance:p.instance,epoch:p.epoch,native_commit:p.native_commit,native_artifact_sha256:p.native_artifact_sha256,config_sha256:nativeConfigDigest(config),adapter_version:'anygrok-sub2api-v0.5',schema_version:'native-http-v1'};
 const signed={schema_version:'anygrok.capabilities.v1',binding,issued_at:'2026-12-01T00:00:00.000Z',expires_at:'2026-12-03T00:00:00.000Z',approval_id:'SYNTHETIC_ONLY_NOT_VALID_APPROVAL',signer_id:'synthetic',executions:[{scope:scope?'native.supply.observation':'native.supply',environment:'synthetic',result:'passed',evidence_sha256:'c'.repeat(64),executed_at:'2026-12-01T00:00:00.000Z'}]};await writeFile(file,JSON.stringify(p));await writeFile(manifest,JSON.stringify({...signed,signature:sign(null,Buffer.from(canonicalNativeJSON(signed)),privateKey).toString('base64')}));return{file,p,keys:{synthetic:publicKey.export({type:'spki',format:'pem'}).toString()},options:{allowSynthetic:true,now:'2026-12-02T00:00:00.000Z'}};
}
describe('explicit native supply observation policy',()=>{
 it('accepts only exact signed opt-in configuration and explicit freshness policy',async()=>{const f=await policy();const r=await loadNativeRuntimePolicy(f.file,'supply',f.keys,f.options);expect(r.policy.supply_observation).toEqual({enabled:true,max_snapshot_age_ms:60000});expect(r.capabilities.scopes).toContain('native.supply.observation');await writeFile(f.file,JSON.stringify({...f.p,supply_observation:{enabled:true,max_snapshot_age_ms:1000}}));await expect(loadNativeRuntimePolicy(f.file,'supply',f.keys,f.options)).rejects.toThrow();});
 it('rejects a valid signed configuration that has no observation capability',async()=>{const f=await policy('supply',60000,false);await expect(loadNativeRuntimePolicy(f.file,'supply',f.keys,f.options)).rejects.toThrow('Explicit native supply observation capability required');});
 it('rejects invalid ages and non-supply profiles before claiming readiness',async()=>{for(const age of [0,999,600001]){const f=await policy('supply',age);await expect(loadNativeRuntimePolicy(f.file,'supply',f.keys,f.options)).rejects.toThrow();}for(const profile of ['bff','read','provision','credit','refund_control'] as const){const f=await policy(profile);await expect(loadNativeRuntimePolicy(f.file,profile,f.keys,f.options)).rejects.toThrow('Supply observation configuration belongs only');}});
});
