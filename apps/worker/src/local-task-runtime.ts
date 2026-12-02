import {captureNormalizedId,withNormalizedProposalContext,type NormalizedProposalContext,type PlatformStore} from '@anygrok/db';
import {PlatformError,approvedDataRetentionPolicy,runDataRetentionWorker,type EngineDependencies,type RetentionWorkerResult} from '@anygrok/domain';
import {applyLocalTaskCommand,planLocalTaskCommands,type LocalTaskCommand,type LocalTaskResult} from './local-tasks.js';
function weeklyContext(command:Extract<LocalTaskCommand,{kind:'weekly_prepare'|'settlement_publish'}>,occurredAt:string):NormalizedProposalContext{
 const body=command.kind==='weekly_prepare'?{schedule_id:command.scheduleId}:{operation_id:command.operationId,manifest_digest:command.manifestDigest,evidence_watermark:command.evidenceWatermark};
 return{kind:command.kind,subjectId:command.kind==='weekly_prepare'?command.scheduleId:command.settlementId,actorSessionId:null,operationId:null,input:{params:{},query:{},headers:{},body},evidenceId:null,evidenceIds:[],generatedIds:[],occurredAt};
}
/** Exactly one typed retention purpose and transaction, never mixed with weekly finance or caller-selected deletes. */
export async function runDataRetentionRuntimeOnce(store:PlatformStore,deps:EngineDependencies,limit=100):Promise<RetentionWorkerResult|undefined>{
 const occurredAt=deps.now(),fixed={...deps,now:()=>occurredAt},before=await store.read(),policy=approvedDataRetentionPolicy(before,fixed);if(!policy)return undefined;
 const policyId=String(policy.config_id),payloadDigest=String(policy.payload_digest),context:NormalizedProposalContext={kind:'local_maintenance',subjectId:policyId,actorSessionId:null,operationId:null,input:{params:{},query:{},headers:{},body:{policy_id:policyId,payload_digest:payloadDigest,limit}},evidenceId:null,evidenceIds:[],generatedIds:[],occurredAt};
 return withNormalizedProposalContext(context,()=>store.transaction(state=>{const current=approvedDataRetentionPolicy(state,fixed);if(!current||current.config_id!==policyId||current.payload_digest!==payloadDigest)throw new PlatformError('RETENTION_POLICY_CHANGED',409);return runDataRetentionWorker(state,{...fixed,id:()=>captureNormalizedId(deps.id())},{limit});}));
}
/** One bounded tick. Every command has its own serial transaction; no I/O in store callbacks. */
export async function runLocalTaskRuntimeOnce(store:PlatformStore,deps:EngineDependencies):Promise<LocalTaskResult>{
 const total:LocalTaskResult={exports:0,wakeups:0,published:0,held:0},snapshot=await store.read(),plannedAt=deps.now();
 const managedRetention=Boolean(snapshot.gates['config_runtime/data_retention'])||Object.values(snapshot.configs).some(r=>r.kind==='data_retention'&&['active','retired'].includes(String(r.state)));
 if(managedRetention){try{await runDataRetentionRuntimeOnce(store,deps);}catch(error){if(!(error instanceof PlatformError))throw error;total.held++;}}
 const commands=planLocalTaskCommands(snapshot,plannedAt).filter(c=>!managedRetention||!['cleanup_exports','expire_query_snapshot'].includes(c.kind));
 for(const command of commands){
  const occurredAt=deps.now(),fixed={...deps,now:()=>occurredAt};
  if(command.kind==='weekly_prepare'||command.kind==='settlement_publish'){
   const context=weeklyContext(command,occurredAt);
   try{const result=await withNormalizedProposalContext(context,()=>store.transaction(state=>applyLocalTaskCommand(state,{...fixed,id:()=>captureNormalizedId(deps.id())},command)));total.exports+=result.exports;total.wakeups+=result.wakeups;total.published+=result.published;total.held+=result.held;}catch(error){if(command.kind!=='settlement_publish'||!(error instanceof PlatformError))throw error;total.held++;}
  }else{
   const result=await store.transaction(state=>applyLocalTaskCommand(state,fixed,command));total.exports+=result.exports;total.wakeups+=result.wakeups;
  }
 }
 return total;
}
