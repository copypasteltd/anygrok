import {approvedWeeklyContext,assertApprovalRecords,cleanupExpiredExports,generateExport,prepareApprovedWeekly,publishApprovedWeeklySettlement,weeklyEvent,weeklyPeriod,type DomainRecord,type EngineDependencies,type PlatformState,type WeeklyPrepareResult} from '@anygrok/domain';
import {nativeConfigDigest} from '@anygrok/sub2api-adapter';
const str=(v:unknown):string=>typeof v==='string'?v:'';
export type LocalTaskCommand=
 |{kind:'weekly_prepare';scheduleId:string}
 |{kind:'settlement_publish';settlementId:string;operationId:string;manifestDigest:string;evidenceWatermark:string}
 |{kind:'generate_export';exportId:string}
 |{kind:'cleanup_exports'}
 |{kind:'expire_callback_secret';inboxId:string}
 |{kind:'expire_query_snapshot';snapshotId:string}
 |{kind:'settlement_wakeup';scheduleId:string;scheduledAt:string};
export interface LocalTaskResult {exports:number;wakeups:number;published:number;held:number;weekly?:WeeklyPrepareResult;}
/** Bounded discovery only. Re-check every selected identifier in its own transaction. */
export function planLocalTaskCommands(state:PlatformState,now:string):LocalTaskCommand[]{
 const commands:LocalTaskCommand[]=[];
 if(Object.values(state.exports).some(r=>r.state!=='expired'&&typeof r.expires_at==='string'&&r.expires_at<=now))commands.push({kind:'cleanup_exports'});
 for(const row of Object.values(state.exports).filter(r=>['queued','building'].includes(str(r.state))&&(!r.expires_at||str(r.expires_at)>now)).sort((a,b)=>str(a.export_id).localeCompare(str(b.export_id))).slice(0,20))commands.push({kind:'generate_export',exportId:str(row.export_id)});
 for(const op of Object.values(state.operations).filter(o=>o.kind==='settlement_publish'&&o.status==='queued'&&o.manual_hold!==true&&o.simulation!==true).sort((a,b)=>str(a.operation_id).localeCompare(str(b.operation_id))).slice(0,10)){
  const batch=state.settlements[str(op.subject_id)];if(!batch||batch.status!=='validating'||batch.published_at!==null)continue;
  commands.push({kind:'settlement_publish',settlementId:str(op.subject_id),operationId:str(op.operation_id),manifestDigest:str(batch.evidence_digest),evidenceWatermark:str(batch.evidence_watermark)});
 }
 for(const [inboxId,row]of Object.entries(state.serviceInbox).filter(([,r])=>r.kind==='supply_callback_secret'&&r.status!=='expired'&&typeof r.expires_at==='string'&&r.expires_at<=now).sort(([a],[b])=>a.localeCompare(b)).slice(0,20))commands.push({kind:'expire_callback_secret',inboxId});
 for(const [snapshotId,row]of Object.entries(state.querySnapshots).filter(([,r])=>typeof r.expires_at==='string'&&r.expires_at<=now).sort(([a],[b])=>a.localeCompare(b)).slice(0,20))commands.push({kind:'expire_query_snapshot',snapshotId});
 for(const config of Object.values(state.configs).filter(c=>c.kind==='settlement_schedule'&&c.state==='active'&&str(c.effective_at)<=now&&(!c.expires_at||str(c.expires_at)>now)).sort((a,b)=>str(a.config_id).localeCompare(str(b.config_id))).slice(0,10)){
  const payload=config.payload as DomainRecord|undefined;if(!payload)continue;
  if(payload.automatic_prepare===true){const policy=state.financialPolicies[str(payload.policy_id)],raw=policy?.payload as DomainRecord|undefined,wait=typeof raw?.weekly_wait_seconds==='number'&&Number.isSafeInteger(raw.weekly_wait_seconds)&&raw.weekly_wait_seconds>=0?raw.weekly_wait_seconds:0,period=weeklyPeriod(now,wait),key='settlement-prepare/'+str(payload.policy_id)+'/'+period.start+'/'+period.end;
   if(weeklyEvent(state,key)?.state!=='done'&&!Object.values(state.settlements).some(b=>b.period_start===period.start&&b.period_end===period.end&&b.policy_id===payload.policy_id)){
    const held=weeklyEvent(state,'settlement-prepare-held/'+str(payload.policy_id)+'/'+period.start+'/'+period.end);
    if(held){try{approvedWeeklyContext(state,{now:()=>now,id:()=>{throw new Error('PLANNER_MUST_NOT_CREATE_IDS');},demo:state.demo,environment:str(policy?.environment)},str(config.config_id));}catch{continue;}}
    commands.push({kind:'weekly_prepare',scheduleId:str(config.config_id)});
   }continue;
  }
  if(payload.timezone!=='Asia/Taipei'||!Array.isArray(payload.wake_at)||!payload.wake_at.every(at=>typeof at==='string'&&Number.isFinite(Date.parse(at))))continue;
  const at=(payload.wake_at as string[]).filter(at=>at<=now).sort().at(-1);if(at&&!weeklyEvent(state,'settlement-approval-wakeup/'+str(config.config_id)+'/'+at))commands.push({kind:'settlement_wakeup',scheduleId:str(config.config_id),scheduledAt:at});
 }
 return commands;
}
/** Exactly one local purpose. The runtime supplies the clock and captured domain ID sequence. */
export function applyLocalTaskCommand(state:PlatformState,deps:EngineDependencies,command:LocalTaskCommand):LocalTaskResult{
 const result:LocalTaskResult={exports:0,wakeups:0,published:0,held:0},now=deps.now();
 switch(command.kind){
 case 'weekly_prepare':{const weekly=prepareApprovedWeekly(state,deps,{scheduleId:command.scheduleId});return{...result,weekly,wakeups:weekly.status==='prepared'?1:0,held:weekly.status==='held'?1:0};}
 case 'settlement_publish':publishApprovedWeeklySettlement(state,deps,command.settlementId,{operationId:command.operationId,manifestDigest:command.manifestDigest,evidenceWatermark:command.evidenceWatermark});return{...result,published:1};
 case 'cleanup_exports':cleanupExpiredExports(state,deps);break;
 case 'generate_export':{const row=state.exports[command.exportId];if(!row||!['queued','building'].includes(str(row.state)))break;try{generateExport(state,command.exportId,deps);}catch{row.state='failed';row.failure_reason='EXPORT_GENERATION_UNCONFIRMED';}result.exports=1;break;}
 case 'expire_callback_secret':{const row=state.serviceInbox[command.inboxId];if(row?.kind==='supply_callback_secret'&&row.status!=='expired'&&typeof row.expires_at==='string'&&row.expires_at<=now){delete row.ciphertext;row.status='expired';row.expired_at=now;}break;}
 case 'expire_query_snapshot':{const row=state.querySnapshots[command.snapshotId];if(row&&typeof row.expires_at==='string'&&row.expires_at<=now)delete state.querySnapshots[command.snapshotId];break;}
 case 'settlement_wakeup':{const config=state.configs[command.scheduleId],payload=config?.payload as DomainRecord|undefined;if(!config||config.state!=='active'||!payload||payload.automatic_prepare===true||payload.timezone!=='Asia/Taipei'||!Array.isArray(payload.wake_at)||!payload.wake_at.includes(command.scheduledAt)||command.scheduledAt>now)break;
  const target='sha256:'+nativeConfigDigest(payload);if(config.payload_digest!==target)break;
  try{assertApprovalRecords(state,{ids:Array.isArray(config.approval_ids)?config.approval_ids as string[]:[],action:'activateConfig',subjectId:command.scheduleId,targetDigest:target,now});}catch{break;}
  const key='settlement-approval-wakeup/'+command.scheduleId+'/'+command.scheduledAt;if(weeklyEvent(state,key))break;
  const id=deps.id();state.outbox[id]={outbox_id:id,topic:'settlement.approval_required',aggregate_type:'settlement_schedule',aggregate_id:command.scheduleId,state:'ready',created_at:now,business_key:key,payload:{policy_id:payload.policy_id??null,scheduled_at:command.scheduledAt,coverage_required:true,approval_required:true,automatic_payment:false},simulation:false};result.wakeups=1;break;
 }
 }
 return result;
}
/** Compatibility for pure domain callers. Store runtimes must use runLocalTaskRuntimeOnce. */
export function runLocalWorkerTasks(state:PlatformState,deps:EngineDependencies):{exports:number;wakeups:number}{
 const now=deps.now(),frozen={...deps,now:()=>now};let exports=0,wakeups=0;
 for(const command of planLocalTaskCommands(state,now)){try{const result=applyLocalTaskCommand(state,frozen,command);exports+=result.exports;wakeups+=result.wakeups;}catch{/* Publication stays queued for explicit proof review; no invented failure facts. */}}
 return{exports,wakeups};
}
