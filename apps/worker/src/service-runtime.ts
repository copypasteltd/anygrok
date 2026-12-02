import {readFile,lstat} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createWorkerTelemetryExporter,loadWorkerTelemetryExporterOptions,type WorkerTelemetryExporterOptions} from './worker-telemetry-exporter.js';
import {createDependencyProbes,applyDependencyObservations,type DependencyProbeOptions} from './dependency-probes.js';
import {createSourceEvidenceHttpPort,createOriginalReceiptHttpLookup,parseOriginalReceiptRecoveryConfig,type PlatformStore,type SourceEvidencePersistencePort} from '@anygrok/db';
import {createPaymentConnector,connectorPolicySchema,connectorPolicyDigest} from '@anygrok/payment-adapters';
import type {EngineDependencies,DomainRecord} from '@anygrok/domain';
import {createApprovedAlertDelivery} from './alert-delivery.js';
import {runOnce} from './payment-runtime.js';
import {NotificationRuntime} from './notification-runtime.js';
import {createNotificationSecretReader} from './notification-secret-store.js';
import {createTelemetryRuntime,type WorkerTelemetryPort} from './telemetry-runtime.js';
import {runLocalTaskRuntimeOnce} from './local-task-runtime.js';
import {runReceiptRecoveryOnce} from './receipt-recovery-runtime.js';
import {createBonusSubsidyRecoveryRuntime} from './bonus-subsidy-recovery-config.js';
import {createReconciliationReadPort,reconciliationScanConfigSchema,runReconciliationOnce} from './reconciliation-runtime.js';
export type AuxiliaryProfile='payment'|'notification'|'observability'|'local'|'reconciliation';
export interface ServiceRuntimeOptions {now?:()=>string;fetcher?:typeof fetch;evidencePersistence?:SourceEvidencePersistencePort;telemetry?:WorkerTelemetryPort;dependencyProbes?:DependencyProbeOptions;}
const nativeCredentials=/^NATIVE_(BFF|READ|PROVISION|SUPPLY|CREDIT)_(KEY|CONFIG|SECRET_ENCRYPTION_KEY)$/;
async function publicArtifact(file:string|undefined):Promise<unknown>{if(!file||!path.isAbsolute(file))throw new Error('Absolute approved runtime artifact required');const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>1048576)throw new Error('Runtime artifact unsafe');return JSON.parse(await readFile(file,'utf8'));}
export function createWorkerTelemetryPort(options:WorkerTelemetryExporterOptions={}){
 return createWorkerTelemetryExporter(options);
}
/** Recovery is explicitly disabled without BOTH scoped settings; a configured source must pass independent startup readiness.
 * Readiness is returned/logged, not written to unmapped aggregate gate rows. No synthetic lookup fallback exists. */
export async function createReceiptRecoveryRuntime(store:PlatformStore,env:NodeJS.ProcessEnv,options:{now?:()=>string;fetcher?:typeof fetch}={}){
 const configFile=env.RECOVERY_RECEIPT_CONFIG,token=env.RECOVERY_RECEIPT_TOKEN;let closed=false;
 if(!configFile&&!token)return{status:'disabled' as const,async tick(){},close(){closed=true;}};
 if(!configFile||!token)throw new Error('Recovery receipt config and scoped token required together');
 const environment=env.ANYGROK_ENVIRONMENT;if(!environment)throw new Error('Recovery receipt environment required');
 const config=parseOriginalReceiptRecoveryConfig(await publicArtifact(configFile),environment),now=options.now??(()=>new Date().toISOString());
 const source=createOriginalReceiptHttpLookup({endpoint:config.endpoint,environment,token,authorities:config.authorities,now,...(options.fetcher?{fetch:options.fetcher}:{})});
 await source.ready();
 const deps:EngineDependencies={now,id:randomUUID,demo:false,environment};
 return{status:'configured' as const,async tick(){if(!closed)return runReceiptRecoveryOnce(store,deps,{lookup:source.lookup});},close(){closed=true;}};
}
/** One credential domain per process. Construction never dispatches a payment or notification. */
export async function createServiceRuntime(store:PlatformStore,env:NodeJS.ProcessEnv,options:ServiceRuntimeOptions={}){
 const profile=env.WORKER_SERVICE_PROFILE;if(!profile||profile==='native')return;
 if(!['payment','notification','observability','local','reconciliation'].includes(profile))throw new Error('Unknown worker service profile');
 if(env.NATIVE_WORKER_PROFILE||Object.keys(env).some(k=>nativeCredentials.test(k)))throw new Error('Auxiliary worker cannot carry native credentials');
 if(profile!=='local'&&(env.BONUS_RECOVERY_CONFIG||env.BONUS_RECOVERY_TOKEN))throw new Error('Bonus recovery credentials require local profile');
 if(profile!=='local'&&(env.RECOVERY_RECEIPT_CONFIG||env.RECOVERY_RECEIPT_TOKEN))throw new Error('Recovery credentials require local or native-read profile');
 if(profile!=='payment'&&(env.SOURCE_EVIDENCE_SERVICE_TOKEN||env.SOURCE_EVIDENCE_ENDPOINT))throw new Error('Source evidence credentials crossed worker profile');
 if(profile!=='payment'&&(env.PAYMENT_REQUEST_PRIVATE_KEY||env.PAYMENT_CONNECTOR_POLICY))throw new Error('Payment credentials crossed worker profile');
 if(profile!=='notification'&&(env.CONTACT_SECRET_KEY_BASE64||env.NOTIFICATION_REQUEST_SIGNING_KEY_BASE64))throw new Error('Contact credentials crossed worker profile');
 const environment=env.ANYGROK_ENVIRONMENT;if(!environment||!/^[a-z][a-z0-9_-]{1,63}$/.test(environment))throw new Error('Worker service requires explicit environment');
 const now=options.now??(()=>new Date().toISOString()),deps:EngineDependencies={now,id:randomUUID,demo:false,environment,...(env.CURSOR_SIGNING_KEY?{cursorKey:env.CURSOR_SIGNING_KEY}:{})};let closed=false;
 if(profile!=='reconciliation'&&(env.RECONCILIATION_CHANNEL_TOKEN||env.RECONCILIATION_NATIVE_TOKEN))throw new Error('Reconciliation credentials crossed worker profile');
 if(profile==='reconciliation'){const input=reconciliationScanConfigSchema.parse(await publicArtifact(env.RECONCILIATION_SCAN_CONFIG));if(input.environment!==environment)throw new Error('Reconciliation environment mismatch');const channelToken=env.RECONCILIATION_CHANNEL_TOKEN,nativeToken=env.RECONCILIATION_NATIVE_TOKEN;const channel=createReconciliationReadPort({endpoint:input.channel_endpoint,allowed_origins:input.allowed_origins,...(channelToken?{authorization:async()=>channelToken}:{}),...(options.fetcher?{fetcher:options.fetcher}:{})}),native=createReconciliationReadPort({endpoint:input.native_endpoint,allowed_origins:input.allowed_origins,...(nativeToken?{authorization:async()=>nativeToken}:{}),...(options.fetcher?{fetcher:options.fetcher}:{})});return{profile:profile as AuxiliaryProfile,async tick(){if(!closed)return runReconciliationOnce(store,deps,input,{channel,native});},async close(){closed=true;}};}
 if(profile==='payment'){
  const policy=connectorPolicySchema.parse(await publicArtifact(env.PAYMENT_CONNECTOR_POLICY));if(policy.environment!==environment||!policy.enabled)throw new Error('Payment connector is disabled or has another environment');
  const key=env.PAYMENT_REQUEST_PRIVATE_KEY;if(!key)throw new Error('Independent payment signing key required');
  const adapter=createPaymentConnector(policy,{request_private_key:key,now,...(options.fetcher?{fetch:options.fetcher}:{})});if(!adapter)throw new Error('Payment connector unavailable');
  const token=env.SOURCE_EVIDENCE_SERVICE_TOKEN,endpoint=env.SOURCE_EVIDENCE_ENDPOINT;
  const evidencePersistence=options.evidencePersistence??(token&&endpoint?createSourceEvidenceHttpPort({endpoint,environment,authorization:async()=>token,capabilityKinds:['checkout_session','payment_receipt','payout_receipt','refund_receipt'],...(options.fetcher?{fetch:options.fetcher}:{})}):undefined);
  if(!evidencePersistence||evidencePersistence.environment!==environment)throw new Error('Payment original evidence persistence required before dispatch');
  return{profile:profile as AuxiliaryProfile,async tick(){if(closed)return;const result=await runOnce(store,deps,adapter,policy,{evidencePersistence});await store.transaction(s=>{s.gates['worker-readiness:payment']={kind:'worker_readiness',profile:'payment',status:result.status==='blocked'?'unavailable':'configured',environment,config_id:policy.config_id,config_digest:connectorPolicyDigest(policy),instance:policy.instance,epoch:policy.epoch,observed_at:now()};});return result;},async close(){closed=true;}};
 }
 if(profile==='notification'){
  const policy=env.IDENTITY_POLICY_JSON?JSON.parse(env.IDENTITY_POLICY_JSON):undefined;const reader=await createNotificationSecretReader(env);const encoded=env.NOTIFICATION_REQUEST_SIGNING_KEY_BASE64;if(!reader||!encoded||!/^[A-Za-z0-9+/]{43}=$/.test(encoded))throw new Error('Independent notification policy and contact reader/signing key required');
  const key=Buffer.from(encoded,'base64'),runtime=new NotificationRuntime({store,policy,environment,secrets:reader,requestSigningKey:key,now,...(options.fetcher?{fetch:options.fetcher}:{})});key.fill(0);
  return{profile:profile as AuxiliaryProfile,async tick(){if(!closed)await runtime.tick();},async close(){closed=true;runtime.close();reader.close();}};
 }
 if(profile==='observability'){
  const telemetry=options.telemetry??createWorkerTelemetryPort(await loadWorkerTelemetryExporterOptions(env,store,{now,...(options.fetcher?{fetcher:options.fetcher}:{})})),notify=await createApprovedAlertDelivery(env,store,options.fetcher),runtime=createTelemetryRuntime({now,environment,demo:false,telemetry,...(notify?{notify}:{})});
  const probes=await createDependencyProbes(env,store,telemetry,{...options.dependencyProbes,now,...(options.fetcher?{fetcher:options.fetcher}:{})});
  return{profile:profile as AuxiliaryProfile,async tick(){
   if(closed)return;
   // Real fetch/Redis/SQL/OTLP I/O completes before entering the store callback.
   await runtime.flush();const observations=await probes.observe();if(closed)return;
   const health=await store.transaction(s=>{applyDependencyObservations(s,observations,environment);runtime.recoverNotificationLeases(s);const health=runtime.sample(s);s.gates.business_health_snapshot={kind:'business_health_snapshot',state:health.state,source_observed_at:health.source_observed_at,evaluated_at:health.evaluated_at,policy_status:health.policy_status,metrics:Object.fromEntries(Object.entries(health.metrics).map(([k,v])=>[k,{value:v.value,status:v.status,observed_at:v.observed_at}])),sources:Object.fromEntries(Object.entries(health.sources).map(([k,v])=>[k,{state:v.state,observed_at:v.observed_at}])),active_incident_ids:health.active_incident_ids};return health;});
   await runtime.flushNotifications(store,20);await runtime.flush();return health;
  },async close(){closed=true;probes.close();await runtime.close();}};
 }
 const bonusRecovery=await createBonusSubsidyRecoveryRuntime(store,env,{now,...(options.fetcher?{fetcher:options.fetcher}:{})});
 const recovery=await createReceiptRecoveryRuntime(store,env,{now,...(options.fetcher?{fetcher:options.fetcher}:{})});
 return{profile:profile as AuxiliaryProfile,recovery_status:recovery.status,bonus_recovery_status:bonusRecovery.status,async tick(){if(closed)return;await bonusRecovery.tick();await recovery.tick();return runLocalTaskRuntimeOnce(store,deps);},async close(){closed=true;bonusRecovery.close();recovery.close();}};
}
