/** Standalone writer: --check-config|--serve <absolute-config>. No HTTP listener or source signing key. */
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createInitialState} from '@anygrok/domain';
import {canonicalJson,createStore,createPreparedUnitHttpPort,openReadOnlyBusinessDatabase,databaseTrustedEvidenceLookup,parseEnvelope} from '@anygrok/db';
import {NativeSub2ApiClient,readBoundedNativeJSON,type NativeFetch} from '@anygrok/sub2api-adapter';
import {verifyNativeSourceDatabaseRole} from './native-source-attestor.js';
import {createNativeEvidenceRuntime} from './native-evidence-runtime.js';
import {FileBonusIssueJournal} from './bonus-issue-journal.js';
import {BonusIssueRuntime,bonusIssueCaptureWriter,bonusIssueBeforeDispatch,type BonusIssueRunResult} from './bonus-issue-runtime.js';
import {assertBonusIssueEnvironment,bonusIssueBinding,bonusIssueFixedURL,bonusIssueSecret,createBonusIssueSourceHttpPort,loadBonusIssueApprovedPolicy,parseBonusIssueConfig,type BonusIssueConfig} from './bonus-issue-config.js';
function check(ok:unknown,code:string):asserts ok{if(!ok)throw Error(code);}
export interface BonusIssueProductionOptions {fetcher?:NativeFetch;now?:()=>string;}
export interface BonusIssueProductionRuntime {tick():Promise<BonusIssueRunResult>;close():Promise<void>;}
/** Mutable business writer + independently authenticated read-only business source; neither opens native DB. */
export async function createBonusIssueProductionRuntime(input:BonusIssueConfig,env:NodeJS.ProcessEnv,options:BonusIssueProductionOptions={}):Promise<BonusIssueProductionRuntime>{
 assertBonusIssueEnvironment(env);const c=parseBonusIssueConfig(input),now=options.now??(()=>new Date().toISOString()),fetcher=options.fetcher??globalThis.fetch;
 const loaded=await loadBonusIssueApprovedPolicy(c,env,now());
 const databaseURL=bonusIssueSecret(env,'BONUS_ISSUE_DATABASE_URL'),sourceURL=bonusIssueSecret(env,'BONUS_ISSUE_SOURCE_DATABASE_URL'),nativeIdentity=bonusIssueSecret(env,'BONUS_ISSUE_NATIVE_DATABASE_IDENTITY');
 const writer=new URL(databaseURL),reader=new URL(sourceURL),protocol=(u:URL)=>['postgres:','postgresql:'].includes(u.protocol);
 check(protocol(writer)&&protocol(reader)&&writer.hostname===reader.hostname&&(writer.port||'5432')===(reader.port||'5432')&&writer.pathname===reader.pathname&&writer.username&&writer.password&&reader.username&&reader.password&&writer.username!==reader.username&&writer.password!==reader.password,'BONUS_ISSUE_SEPARATE_SOURCE_DB_ROLE_REQUIRED');
 const key=bonusIssueSecret(env,'BONUS_ISSUE_JOURNAL_HMAC_KEY');check(/^[a-f0-9]{64}$/.test(key),'BONUS_ISSUE_JOURNAL_KEY_REJECTED');
 const billing=bonusIssueSecret(env,'BONUS_ISSUE_BILLING_KEY'),sourceToken=bonusIssueSecret(env,'BONUS_ISSUE_SOURCE_TOKEN'),attestorToken=bonusIssueSecret(env,'BONUS_ISSUE_ATTESTOR_TOKEN'),registryToken=bonusIssueSecret(env,'BONUS_ISSUE_REGISTRY_TOKEN'),verifierToken=bonusIssueSecret(env,'BONUS_ISSUE_VERIFIER_TOKEN');
 check([sourceToken,attestorToken,registryToken,verifierToken,key].every(value=>value!==billing),'BONUS_ISSUE_SEPARATE_CREDENTIALS_REQUIRED');
 const verifier=bonusIssueFixedURL(bonusIssueSecret(env,'BONUS_ISSUE_VERIFIER_ENDPOINT'),'/prepare-unit');
 const evidence=await createNativeEvidenceRuntime({NATIVE_EVIDENCE_RUNTIME_CONFIG:c.evidence_runtime_config,NATIVE_EVIDENCE_ATTESTOR_TOKEN:attestorToken,NATIVE_EVIDENCE_REGISTRY_TOKEN:registryToken},c.binding,{fetcher,now});check(evidence,'BONUS_ISSUE_INDEPENDENT_EVIDENCE_REQUIRED');
 const db=await openReadOnlyBusinessDatabase(sourceURL,nativeIdentity);let store:Awaited<ReturnType<typeof createStore>>|undefined,journal:FileBonusIssueJournal|undefined,client:NativeSub2ApiClient|undefined,runtime:BonusIssueRuntime|undefined;
 try{
  await verifyNativeSourceDatabaseRole(db);
  const readSnapshot=async()=>{const rows=await db.$queryRaw<{version:number;revision:string;digest:string;payload:unknown}[]>`SELECT version,revision::text,digest,payload FROM anygrok_business.runtime_state WHERE id='platform'`;check(rows.length===1,'BONUS_ISSUE_SOURCE_STATE_MISSING');const r=rows[0]!;const state=parseEnvelope(canonicalJson({format:'anygrok-runtime-state',version:r.version,revision:r.revision,digest:r.digest,payload:r.payload})).payload;check(state.demo===false,'BONUS_ISSUE_PRODUCTION_STATE_REQUIRED');return state;};
  const lookup=databaseTrustedEvidenceLookup({$queryRaw:db.$queryRaw.bind(db),$executeRaw:async()=>{throw Error('BONUS_ISSUE_SOURCE_DB_READ_ONLY');}});
  const assertCurrentCapability=async()=>{const current=await loadBonusIssueApprovedPolicy(c,env,now());check(current.capabilities.manifestDigest===loaded.capabilities.manifestDigest&&current.capabilities.expiresAt===loaded.capabilities.expiresAt&&current.capabilities.expiresAt>now()&&current.policy.base_url===loaded.policy.base_url,'BONUS_ISSUE_CURRENT_CAPABILITY_REJECTED');await verifyNativeSourceDatabaseRole(db);await readSnapshot();};
  await assertCurrentCapability();
  const preparedUnitPort=createPreparedUnitHttpPort({endpoint:verifier,environment:c.binding.environment,authorization:async()=>verifierToken,fetch:fetcher as typeof fetch});
  store=await createStore({driver:'postgres',seed:createInitialState({demo:false}),demo:false,databaseUrl:databaseURL,nativeDatabaseUrl:nativeIdentity,environment:c.binding.environment,preparedUnitPort});
  journal=await FileBonusIssueJournal.open({filePath:c.journal_path,integrityKey:Buffer.from(key,'hex')});
  client=new NativeSub2ApiClient({baseURL:loaded.policy.base_url,profile:'bonus_issue',credentials:{billing:{apiKey:billing,actor:c.actor}},capabilityScopes:loaded.capabilities.scopes,capabilityExpiresAt:loaded.capabilities.expiresAt,now:()=>Date.parse(now()),operatorNetwork:{allowPrivateNetwork:true,allowInsecureHttp:false},dispatchStore:journal.dispatchStore,bonusIssueBeforeDispatch:bonusIssueBeforeDispatch({store,binding:bonusIssueBinding(c),journal,deps:{environment:c.binding.environment,demo:false,now,id:randomUUID},lookup,assertCurrentCapability}),bonusIssueCapture:bonusIssueCaptureWriter(journal,now),writeSafety:{enabled:true,observe_only:false,verified:'passed',evidenceRef:loaded.capabilities.manifestDigest}},fetcher);
  const source=createBonusIssueSourceHttpPort({endpoint:c.source_endpoint,binding:c.binding,token:sourceToken,fetcher});
  runtime=new BonusIssueRuntime({store,deps:{environment:c.binding.environment,demo:false,now,id:randomUUID},binding:bonusIssueBinding(c),runtimeBinding:c.binding,journal,client,source,evidence,lookup,assertCurrentCapability});await runtime.assertReady();
  const owned={runtime,client,journal,store};let closed=false;
  return{async tick(){check(!closed,'BONUS_ISSUE_CLOSED');return owned.runtime.runOnce();},async close(){if(closed)return;closed=true;owned.runtime.close();owned.client.close();owned.journal.close();const results=await Promise.allSettled([owned.store.close(),db.$disconnect()]);const rejected=results.find(r=>r.status==='rejected');if(rejected?.status==='rejected')throw rejected.reason;}};
 }catch(error){runtime?.close();client?.close();journal?.close();await Promise.allSettled([store?.close(),db.$disconnect()]);throw error;}
}
export interface BonusIssueCLIOptions {readJSON?:(file:string)=>Promise<unknown>;log?:(value:unknown)=>void;serve?:(config:BonusIssueConfig,env:NodeJS.ProcessEnv)=>Promise<BonusIssueProductionRuntime>;signals?:{once(signal:'SIGINT'|'SIGTERM',listener:()=>void):unknown;off(signal:'SIGINT'|'SIGTERM',listener:()=>void):unknown};}
export async function runBonusIssueCLI(args:readonly string[],env:NodeJS.ProcessEnv=process.env,options:BonusIssueCLIOptions={}):Promise<void>{
 const [mode,file,extra]=args;check(file&&path.isAbsolute(file)&&!extra&&['--check-config','--serve'].includes(mode??''),'BONUS_ISSUE_USAGE: --check-config|--serve <absolute-config>');assertBonusIssueEnvironment(env);
 const c=parseBonusIssueConfig(await(options.readJSON??readBoundedNativeJSON)(file)),log=options.log??(v=>console.log(JSON.stringify(v)));
 if(mode==='--check-config'){log({status:'configuration-parsed-not-ready',profile:'bonus_issue',database:'not-connected',native:'not-contacted',registry:'not-contacted',journal:'not-opened',signed_manifest:'not-verified',source:'independent-signed-readiness-required'});return;}
 const runtime=await(options.serve??createBonusIssueProductionRuntime)(c,env),signals=options.signals??process;
 let stopping=false,busy=false,inflight:Promise<void>|undefined;
 const tick=()=>{if(stopping||busy)return;busy=true;inflight=Promise.resolve().then(()=>runtime.tick()).then(result=>{log({service:'bonus-issue',...result});}).catch(()=>{log({service:'bonus-issue',status:'NOT_READY',reason:'BONUS_ISSUE_DEPENDENCY_UNCONFIRMED'});}).finally(()=>{busy=false;});};
 await new Promise<void>((resolve,reject)=>{
  const timer=setInterval(tick,c.tick_ms);
  const stop=()=>{if(stopping)return;stopping=true;clearInterval(timer);signals.off('SIGINT',stop);signals.off('SIGTERM',stop);void(async()=>{await inflight;await runtime.close();})().then(resolve,reject);};
  signals.once('SIGINT',stop);signals.once('SIGTERM',stop);log({status:'ready',profile:'bonus_issue',signer:'external-only'});tick();
 });
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){runBonusIssueCLI(process.argv.slice(2)).catch(()=>{console.error(JSON.stringify({status:'NOT_READY',reason:'BONUS_ISSUE_STARTUP_REJECTED'}));process.exitCode=1;});}
