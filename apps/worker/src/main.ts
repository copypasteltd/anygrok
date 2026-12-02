import {randomUUID} from 'node:crypto';
import {createInitialState,workerTick} from '@anygrok/domain';
import {createStore,createPreparedUnitHttpPort} from '@anygrok/db';
import {createWakeupQueue} from './queue.js';
import {createNativeWorkerRuntime,workerMode} from './native-runtime.js';
import {runLocalTaskRuntimeOnce} from './local-task-runtime.js';
import {createServiceRuntime,createReceiptRecoveryRuntime} from './service-runtime.js';
const env=process.env,mode=workerMode(env),driver=env.STORE_DRIVER??(mode==='demo'?'file':'postgres'),environment=env.ANYGROK_ENVIRONMENT??(mode==='demo'?'simulation':'');
if(env.NODE_ENV==='production'&&(mode!=='native'||driver!=='postgres'||!environment))throw new Error('Production worker requires native PostgreSQL and explicit environment');
if(driver==='postgres'&&!env.DATABASE_URL)throw new Error('DATABASE_URL required');
if(env.NODE_ENV==='production'&&!env.REDIS_URL)throw new Error('Production worker requires a queue wakeup URL');
if(Boolean(env.NORMALIZED_VERIFIER_ENDPOINT)!==Boolean(env.NORMALIZED_VERIFIER_SERVICE_TOKEN))throw new Error('Normalized verifier endpoint and scoped token required together');
const preparedUnitPort=env.NORMALIZED_VERIFIER_ENDPOINT&&env.NORMALIZED_VERIFIER_SERVICE_TOKEN?createPreparedUnitHttpPort({endpoint:env.NORMALIZED_VERIFIER_ENDPOINT,environment,authorization:async()=>env.NORMALIZED_VERIFIER_SERVICE_TOKEN!}):undefined;
const seed=createInitialState({demo:mode==='demo'});
const store=await(driver==='postgres'?createStore({driver:'postgres',seed,demo:mode==='demo',databaseUrl:env.DATABASE_URL!,environment,...(preparedUnitPort?{preparedUnitPort}:{}),...(env.NATIVE_DATABASE_URL?{nativeDatabaseUrl:env.NATIVE_DATABASE_URL}:{})}):driver==='file'?createStore({driver:'file',seed,demo:mode==='demo',filePath:env.STATE_FILE??'.runtime/state/platform.runtimestate'}):driver==='memory'?createStore({driver:'memory',seed,demo:mode==='demo'}):Promise.reject(new Error('Unknown store driver')));
const serviceRuntime=mode==='native'?await createServiceRuntime(store,env):undefined;
const nativeRuntime=mode==='native'&&!serviceRuntime?await createNativeWorkerRuntime(store,env):undefined;
if(mode==='native'&&!serviceRuntime&&!nativeRuntime){await store.close();throw new Error('Native worker requires an explicit configured service or native profile');}
if((env.RECOVERY_RECEIPT_CONFIG||env.RECOVERY_RECEIPT_TOKEN)&&serviceRuntime?.profile!=='local'&&nativeRuntime?.profile!=='read'){await store.close();throw new Error('Recovery credentials require local or native-read profile');}
const recoveryRuntime=nativeRuntime?.profile==='read'?await createReceiptRecoveryRuntime(store,env):undefined;
let stopping=false,busy=false,inflight:Promise<void>|undefined;
async function tick(){if(stopping||busy)return;busy=true;inflight=(async()=>{try{
 if(serviceRuntime){await serviceRuntime.tick();return;}
 if(nativeRuntime){await nativeRuntime.tick();if(nativeRuntime.profile==='read'){await recoveryRuntime?.tick();await runLocalTaskRuntimeOnce(store,{now:()=>new Date().toISOString(),id:randomUUID,demo:false,environment,...(env.CURSOR_SIGNING_KEY?{cursorKey:env.CURSOR_SIGNING_KEY}:{})});}return;}
 const s=await store.read();if(Object.values(s.operations).some(o=>o.status==='queued'&&o.manual_hold!==true&&(o.kind!=='payout'||s.payouts[String(o.subject_id)]?.status==='approved')))await store.transaction(state=>workerTick(state,{now:()=>new Date().toISOString(),id:randomUUID,mode:'demo'}));
 }finally{busy=false;}})();return inflight;}
const queue=env.REDIS_URL&&serviceRuntime?.profile!=='observability'?await createWakeupQueue(env.REDIS_URL,tick).catch(()=>{console.error(JSON.stringify({service:'worker',code:'QUEUE_HINT_UNAVAILABLE_DB_POLLING_CONTINUES'}));return undefined;}):undefined;
const timer=setInterval(()=>{void tick().catch(error=>console.error(JSON.stringify({service:'worker',code:'WORKER_TICK_FAILED',error_type:error instanceof Error?error.name:'Unknown'})));},1000);
console.log(JSON.stringify({service:'anygrok-worker',mode,profile:serviceRuntime?.profile??nativeRuntime?.profile??'demo',real_payment_provider:serviceRuntime?.profile==='payment',native_writes_enabled:!!nativeRuntime&&nativeRuntime.profile!=='read',receipt_recovery:recoveryRuntime?.status??(serviceRuntime&&'recovery_status' in serviceRuntime?serviceRuntime.recovery_status:'disabled')}));
async function stop(){if(stopping)return;stopping=true;clearInterval(timer);await queue?.close();await inflight?.catch(()=>{});await serviceRuntime?.close();recoveryRuntime?.close();await nativeRuntime?.close();await store.close();}
process.once('SIGINT',()=>{void stop();});process.once('SIGTERM',()=>{void stop();});
await tick();
