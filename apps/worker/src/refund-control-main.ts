/** Standalone writer only: node --import tsx apps/worker/src/refund-control-main.ts --check-config|--serve <absolute-config>. No signer key is ever loaded. */
import {randomUUID, createDecipheriv, createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat, open, realpath} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {z} from 'zod';
import {createInitialState, digest, type DomainRecord} from '@anygrok/domain';
import {canonicalJson, createStore, createPreparedUnitHttpPort, openReadOnlyBusinessDatabase, databaseTrustedEvidenceLookup, parseEnvelope, windowsPermissions} from '@anygrok/db';
import {readBoundedNativeJSON, type NativeSub2ApiClient} from '@anygrok/sub2api-adapter';
import {verifyNativeSourceDatabaseRole} from './native-source-attestor.js';
import {parseRefundControlConfig, assertRefundControlEnvironment, loadRefundControlApprovedPolicy, refundControlSecret, FileRefundControlJournal, createRefundControlRuntimeFromConfig, refundControlFixedURL, type RefundControlConfig} from './refund-control-config.js';
function check(ok:unknown,code:string):asserts ok{if(!ok)throw Error(code);}
async function readDelegationPassword(directory:string,ref:string,key:string,now:string):Promise<string|undefined>{
 const root=path.resolve(directory), info=await lstat(root);check(info.isDirectory()&&!info.isSymbolicLink()&&path.resolve(await realpath(root))===root,'REFUND_DELEGATION_ROOT_REJECTED');
 const file=path.join(root,createHash('sha256').update(ref).digest('hex')+'.secret'); let st;try{st=await lstat(file);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw e;}
 check(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size<=131072,'REFUND_DELEGATION_FILE_REJECTED');if(process.platform!=='win32')check((info.mode&0o077)===0&&(st.mode&0o077)===0&&info.uid===process.getuid?.()&&st.uid===process.getuid?.(),'REFUND_DELEGATION_PERMISSIONS_REJECTED');else await windowsPermissions([root,file]);
 const h=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));let bytes:Buffer;
 try{const actual=await h.stat();check(actual.dev===st.dev&&actual.ino===st.ino&&actual.size===st.size,'REFUND_DELEGATION_FILE_CHANGED');bytes=await h.readFile();check(bytes.length<=131072,'REFUND_DELEGATION_FILE_LIMIT');}finally{await h.close();}
 const blob=z.object({v:z.literal(1),iv:z.string().regex(/^[a-f0-9]{24}$/),tag:z.string().regex(/^[a-f0-9]{32}$/),data:z.string().max(160000),expires_at:z.string().datetime({offset:true}).optional()}).strict().parse(JSON.parse(bytes.toString('utf8')));
 const d=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),Buffer.from(blob.iv,'hex'));d.setAAD(Buffer.from(ref));d.setAuthTag(Buffer.from(blob.tag,'hex'));const decrypted=Buffer.concat([d.update(Buffer.from(blob.data,'base64')),d.final()]);
 try{const text=decrypted.toString('utf8');if(!text.startsWith('{')){check(blob.expires_at===undefined,'REFUND_DELEGATION_EXPIRY_REJECTED');return text;}const p=z.object({schema:z.literal('anygrok.secret.v2'),value:z.string().min(1),expires_at:z.string().datetime({offset:true}).optional()}).strict().parse(JSON.parse(text));check(blob.expires_at===p.expires_at,'REFUND_DELEGATION_EXPIRY_REJECTED');return p.expires_at&&p.expires_at<=now?undefined:p.value;}finally{decrypted.fill(0);}
}
/** DB ownership is explicit: mutable business+verifier port, separately authenticated read-only source DB; neither uses native DB. */
export async function createRefundControlProductionRuntime(c:RefundControlConfig,env:NodeJS.ProcessEnv){
 assertRefundControlEnvironment(env);const now=()=>new Date().toISOString();await loadRefundControlApprovedPolicy(c,env,now());
 const databaseURL=refundControlSecret(env,'REFUND_CONTROL_DATABASE_URL'),sourceURL=refundControlSecret(env,'REFUND_CONTROL_SOURCE_DATABASE_URL'),nativeIdentity=refundControlSecret(env,'REFUND_CONTROL_NATIVE_DATABASE_IDENTITY');
 const writer=new URL(databaseURL),reader=new URL(sourceURL);check(writer.hostname===reader.hostname&&writer.port===reader.port&&writer.pathname===reader.pathname&&writer.username!==reader.username&&writer.password!==reader.password,'REFUND_CONTROL_SEPARATE_SOURCE_DB_ROLE_REQUIRED');
 const key=refundControlSecret(env,'REFUND_CONTROL_JOURNAL_HMAC_KEY'),delegationKey=refundControlSecret(env,'REFUND_CONTROL_DELEGATION_ENCRYPTION_KEY');check(/^[a-f0-9]{64}$/.test(key)&&/^[a-f0-9]{64}$/.test(delegationKey)&&key!==delegationKey,'REFUND_CONTROL_SEPARATE_ENCRYPTION_KEYS_REQUIRED');
 const verifier=refundControlFixedURL(refundControlSecret(env,'REFUND_CONTROL_VERIFIER_ENDPOINT'),'/prepare-unit'),verifierToken=refundControlSecret(env,'REFUND_CONTROL_VERIFIER_TOKEN');
 const db=await openReadOnlyBusinessDatabase(sourceURL,nativeIdentity);let store:Awaited<ReturnType<typeof createStore>>|undefined,journal:FileRefundControlJournal|undefined,runtime:Awaited<ReturnType<typeof createRefundControlRuntimeFromConfig>>|undefined;
 try{
  await verifyNativeSourceDatabaseRole(db);
  const readAuthoritativeState=async()=>{const rows=await db.$queryRaw<{version:number;revision:string;digest:string;payload:unknown}[]>`SELECT version,revision::text,digest,payload FROM anygrok_business.runtime_state WHERE id='platform'`;check(rows.length===1,'REFUND_CONTROL_SOURCE_STATE_MISSING');const r=rows[0]!;return parseEnvelope(canonicalJson({format:'anygrok-runtime-state',version:r.version,revision:r.revision,digest:r.digest,payload:r.payload})).payload;};
  const trusted=databaseTrustedEvidenceLookup({$queryRaw:db.$queryRaw.bind(db),$executeRaw:async()=>{throw Error('REFUND_CONTROL_SOURCE_DB_READ_ONLY');}});
  const lookupEvidence=async(id:string):Promise<DomainRecord|undefined>=>{const e=await trusted(id);if(!e||e.revokedAt)return undefined;check(e.id===id&&['native_inflight_drain','stop_drain','native_subtract_receipt'].includes(e.kind)&&['native_http_verifier','provider_signature','independent_reconciliation'].includes(e.method)&&e.environment===c.binding.environment&&e.instance===c.binding.instance&&e.epoch===c.binding.epoch&&e.payloadDigest===digest(e.payload)&&/^sha256:[a-f0-9]{64}$/.test(e.rawDigest??'')&&/^sha256:[a-f0-9]{64}$/.test(e.targetDigest??'')&&e.issuedAt<=now()&&e.expiresAt>now(),'REFUND_CONTROL_SIGNED_REGISTRY_SCOPE_REJECTED');return {evidence_id:e.id,kind:e.kind,subject_id:e.subjectId,target_digest:e.targetDigest!,payload:e.payload,payload_digest:e.payloadDigest,environment:e.environment,instance:e.instance,epoch:e.epoch,issued_at:e.issuedAt,expires_at:e.expiresAt,source_ref:e.sourceRef,simulation:false,status:'verified',revoked_at:null,verification_method:e.method,issuer_id:e.issuer,verified_by:e.issuer,verified_at:e.issuedAt,source_raw_digest:e.rawDigest!};};
  const preparedUnitPort=createPreparedUnitHttpPort({endpoint:verifier,environment:c.binding.environment,authorization:async()=>verifierToken});
  store=await createStore({driver:'postgres',seed:createInitialState({demo:false}),demo:false,databaseUrl:databaseURL,nativeDatabaseUrl:nativeIdentity,environment:c.binding.environment,preparedUnitPort});
  journal=await FileRefundControlJournal.open({filePath:c.journal_path,integrityKey:Buffer.from(key,'hex')});
  const resolveUserSession=async(consumerId:string,nativeUserId:string,client:NativeSub2ApiClient)=>{const s=await readAuthoritativeState(),con=s.consumers[consumerId];if(!con||con.native_user_id!==nativeUserId||con.environment!==c.binding.environment||con.native_instance!==c.binding.instance||con.native_epoch!==c.binding.epoch||typeof con.native_alias!=='string'||typeof con.native_password_ref!=='string')return undefined;const password=await readDelegationPassword(c.delegation_secret_directory,con.native_password_ref,delegationKey,now());if(!password)return undefined;const op='refund-login:'+randomUUID(),r=await client.loginUser({alias:con.native_alias,password,userId:nativeUserId},{operationId:op,idempotencyKey:op,actor:'user:'+nativeUserId});return r.effectState==='confirmed'&&r.data?.userId===nativeUserId?r.data.sessionRef:undefined;};
  runtime=await createRefundControlRuntimeFromConfig(store,env,{config:c,readAuthoritativeState,verifySourceDatabaseRole:()=>verifyNativeSourceDatabaseRole(db),lookupEvidence,resolveUserSession,journal,now,id:randomUUID},c.binding,{environment:c.binding.environment,demo:false,now,id:randomUUID});
  const owned=runtime;let closed=false;return {tick:()=>owned.tick(),async close(){if(closed)return;closed=true;await owned.close();await store!.close();await db.$disconnect();}};
 }catch(e){await runtime?.close().catch(()=>{});journal?.close();await store?.close().catch(()=>{});await db.$disconnect().catch(()=>{});throw e;}
}
export interface RefundControlCLIOptions {readJSON?:(file:string)=>Promise<unknown>;log?:(value:unknown)=>void;serve?:typeof createRefundControlProductionRuntime;}
export async function runRefundControlCLI(args:readonly string[],env:NodeJS.ProcessEnv=process.env,options:RefundControlCLIOptions={}):Promise<void>{
 const [mode,file,extra]=args;check(file&&path.isAbsolute(file)&&!extra&&['--check-config','--serve'].includes(mode??''),'REFUND_CONTROL_USAGE: --check-config|--serve <absolute-config>');assertRefundControlEnvironment(env);
 const c=parseRefundControlConfig(await (options.readJSON??readBoundedNativeJSON)(file)),log=options.log??(v=>console.log(JSON.stringify(v)));
 if(mode==='--check-config'){log({status:'configuration-parsed-not-ready',profile:'refund_control',database:'not-connected',native:'not-contacted',registry:'not-contacted',stores:'not-opened',signed_manifest:'not-verified',source:'independent-refund-attestor-required',original_query:'unsupported-no-resends'});return;}
 const runtime=await(options.serve??createRefundControlProductionRuntime)(c,env);let stopping=false,busy=false,inflight:Promise<unknown>|undefined;
 const tick=()=>{if(stopping||busy)return;busy=true;inflight=runtime.tick().then(result=>{log({service:'refund-control',...result});}).catch(()=>log({service:'refund-control',status:'NOT_READY',reason:'REFUND_CONTROL_DEPENDENCY_UNCONFIRMED'})).finally(()=>{busy=false;});};
 const timer=setInterval(tick,1000);const stop=async()=>{if(stopping)return;stopping=true;clearInterval(timer);await inflight?.catch(()=>{});await runtime.close();};process.once('SIGINT',()=>{void stop();});process.once('SIGTERM',()=>{void stop();});log({status:'ready',profile:'refund_control',signer:'external-only'});tick();
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){runRefundControlCLI(process.argv.slice(2)).catch(()=>{console.error(JSON.stringify({status:'NOT_READY',reason:'REFUND_CONTROL_STARTUP_REJECTED'}));process.exitCode=1;});}
