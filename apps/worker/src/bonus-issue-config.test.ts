import path from 'node:path';
import {EventEmitter} from 'node:events';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {assertBonusIssueEnvironment,createBonusIssueSourceHttpPort,parseBonusIssueConfig} from './bonus-issue-config.js';
import {runBonusIssueCLI} from './bonus-issue-main.js';
import type {BonusIssueRunResult} from './bonus-issue-runtime.js';
const commandId='10000000-0000-4000-8000-000000000001',writerId='10000000-0000-4000-8000-000000000002',hash='sha256:'+'a'.repeat(64),at='2026-12-03T08:00:00.000Z';
const binding={profile:'bonus_issue' as const,environment:'synthetic-bonus',instance:'synthetic-instance',epoch:'synthetic-epoch',native_commit:'a'.repeat(40),native_artifact_sha256:'b'.repeat(64),config_sha256:'c'.repeat(64),adapter_version:'anygrok-sub2api-v0.5' as const,schema_version:'native-http-v1' as const};
const config=()=>({schema_version:'anygrok.bonus-issue-runtime.v1' as const,binding,actor:'synthetic-billing',contract_digest:hash,credential_version_ref:'synthetic-credential-version',writer_instance_id:writerId,native_runtime_policy_path:path.resolve('synthetic-only-policy.json'),evidence_runtime_config:path.resolve('synthetic-only-evidence.json'),source_endpoint:'https://source.example.test/native-evidence/bonus-candidate',journal_path:path.resolve('synthetic-only-bonus.runtimestate'),tick_ms:1000});
const candidate=()=>({input:{kind:'native_bonus_credit_receipt',subject_id:commandId,target_digest:hash,payload:{},environment:binding.environment,instance:binding.instance,epoch:binding.epoch,issued_at:at,expires_at:'2026-12-03T08:01:00.000Z',source_ref:'synthetic-original-capture',simulation:false},observation:{kind:'native_http_response',operationId:commandId,dispatchId:writerId,commandDigest:hash,sourceRef:'synthetic-original-capture',observedAt:at,rawFacts:{},sourceEvidenceIds:[]}});
const token='SYNTHETIC_ONLY_NOT_A_VALID_CREDENTIAL';
const json=(v:unknown)=>new Response(JSON.stringify(v),{headers:{'content-type':'application/json'}});
afterEach(()=>{vi.useRealTimers();});
describe('isolated production bonus issue configuration and CLI',()=>{
 it('requires the exact bounded schema, bonus profile, absolute artifacts and fixed HTTPS candidate endpoint',()=>{
  expect(parseBonusIssueConfig(config())).toEqual(config());
  for(const change of [{schema_version:'anygrok.bonus-issue-runtime.v2'},{binding:{...binding,profile:'credit'}},{actor:''},{contract_digest:'a'.repeat(64)},{writer_instance_id:'not-uuid'},{tick_ms:999},{tick_ms:60001},{journal_path:path.resolve('synthetic-only.json')},{native_runtime_policy_path:'relative.json'},{source_endpoint:'http://source.example.test/native-evidence/bonus-candidate'},{source_endpoint:'https://source.example.test/other'},{source_endpoint:config().source_endpoint+'?redirect=other'},{source_endpoint:'https://user:pass@source.example.test/native-evidence/bonus-candidate'},{base_url:'https://unapproved.example.test/'},{signing_private_key:'synthetic-only'}])expect(()=>parseBonusIssueConfig({...config(),...change})).toThrow();
 });
 it('rejects mixed credential names before reading their values and checks config without opening services',async()=>{
  for(const key of ['SUB2API_ADMIN_KEY','NATIVE_READ_KEY','PAYMENTS_TOKEN','REFUND_CONTROL_BILLING_KEY','BONUS_ISSUE_SIGNING_KEY_PATH','BONUS_ISSUE_ADMIN_KEY','BONUS_ISSUE_READ_KEY','DATABASE_URL']){
   let reads=0;const env=Object.defineProperty({},key,{enumerable:true,get(){reads++;throw Error('secret accessed');}});expect(()=>assertBonusIssueEnvironment(env)).toThrow();expect(reads).toBe(0);
  }
  const env=Object.defineProperty({},'BONUS_ISSUE_BILLING_KEY',{enumerable:true,get(){throw Error('check-config read a secret');}}),readJSON=vi.fn(async()=>config()),serve=vi.fn(async()=>{throw Error('service opened');}),log=vi.fn(),original=process.env.BONUS_ISSUE_CONFIG;
  await runBonusIssueCLI(['--check-config',path.resolve('synthetic-only-config.json')],env,{readJSON,serve,log});expect(serve).not.toHaveBeenCalled();expect(readJSON).toHaveBeenCalledTimes(1);expect(log).toHaveBeenCalledWith(expect.objectContaining({status:'configuration-parsed-not-ready',database:'not-connected',journal:'not-opened',native:'not-contacted',signed_manifest:'not-verified'}));expect(process.env.BONUS_ISSUE_CONFIG).toBe(original);
  for(const args of [['--check-config','relative.json'],['--other',path.resolve('synthetic-only-config.json')],['--serve',path.resolve('synthetic-only-config.json'),'extra']])await expect(runBonusIssueCLI(args,{}, {readJSON,serve,log})).rejects.toThrow('BONUS_ISSUE_USAGE');expect(readJSON).toHaveBeenCalledTimes(1);
 });
 it('posts only an exact command and full runtime binding with hardened injected HTTP and local scope-only preflight',async()=>{
  const fetcher=vi.fn<typeof fetch>(async()=>json(candidate())),port=createBonusIssueSourceHttpPort({endpoint:config().source_endpoint,binding,token,fetcher});
  await port.preflight(['native_bonus_credit_receipt']);expect(fetcher).not.toHaveBeenCalled();await expect(port.preflight(['native_key_create_receipt'])).rejects.toThrow('BONUS_ISSUE_SOURCE_SCOPE_REJECTED');
  expect(await port.candidate(commandId)).toEqual(candidate());expect(fetcher).toHaveBeenCalledTimes(1);const [url,init]=fetcher.mock.calls[0]!;expect(String(url)).toBe(config().source_endpoint);expect(init).toMatchObject({method:'POST',redirect:'error',credentials:'omit',cache:'no-store',headers:{authorization:'Bearer '+token,'content-type':'application/json'}});expect(init!.signal).toBeInstanceOf(AbortSignal);expect(JSON.parse(String(init!.body))).toEqual({command_id:commandId,binding});await expect(port.candidate('not-command')).rejects.toThrow('BONUS_ISSUE_SOURCE_COMMAND_REJECTED');expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it('rejects foreign scope, redirects, malformed candidates and oversized declared or streamed bodies',async()=>{
  const wrong=candidate();wrong.input.epoch='foreign-epoch';const responses=[json(wrong),new Response(null,{status:302}),json({input:{}}),new Response('{}',{headers:{'content-length':'2097153'}}),new Response(new Uint8Array(2097153))];
  for(const response of responses){const port=createBonusIssueSourceHttpPort({endpoint:config().source_endpoint,binding,token,fetcher:async()=>response});await expect(port.candidate(commandId)).rejects.toThrow();}
  for(const endpoint of ['http://source.example.test/native-evidence/bonus-candidate','https://source.example.test/native-evidence/bonus-candidate#fragment'])expect(()=>createBonusIssueSourceHttpPort({endpoint,binding,token,fetcher:async()=>json(candidate())})).toThrow('BONUS_ISSUE_FIXED_HTTPS_REQUIRED');
 });
 it('serves on a single-flight timer and awaits in-flight work and close after shutdown',async()=>{
  vi.useFakeTimers();const signals=new EventEmitter(),log=vi.fn();let finishTick!:(value:BonusIssueRunResult)=>void,finishClose!:()=>void,settled=false;
  const tick=vi.fn(()=>new Promise<BonusIssueRunResult>(resolve=>{finishTick=resolve;})),close=vi.fn(()=>new Promise<void>(resolve=>{finishClose=resolve;})),serve=vi.fn(async()=>({tick,close}));
  const running=runBonusIssueCLI(['--serve',path.resolve('synthetic-only-config.json')],{},{readJSON:async()=>config(),serve,log,signals}).then(()=>{settled=true;});
  await vi.advanceTimersByTimeAsync(5000);expect(serve).toHaveBeenCalledTimes(1);expect(tick).toHaveBeenCalledTimes(1);signals.emit('SIGTERM');expect(close).not.toHaveBeenCalled();expect(settled).toBe(false);
  finishTick({status:'idle',sent:false});await vi.advanceTimersByTimeAsync(0);expect(close).toHaveBeenCalledTimes(1);expect(settled).toBe(false);expect(signals.listenerCount('SIGTERM')).toBe(0);finishClose();await running;await vi.advanceTimersByTimeAsync(5000);expect(tick).toHaveBeenCalledTimes(1);expect(settled).toBe(true);
 });
});
