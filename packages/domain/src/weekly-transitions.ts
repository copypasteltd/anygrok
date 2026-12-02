import { assertApprovalRecords, assertEvidenceRecords } from './evidence-registry.js';
import { assertPermission } from './access-control.js';
import { financialPolicy } from './financial-policy.js';
import { prepareWeeklySettlements } from './financial-jobs.js';
import { publishSettlement, settlementManifest } from './settlement-service.js';
import { PlatformError, type Actor, type DomainRecord, type EngineDependencies, type PlatformState } from './types.js';
import { assert, bump, digest, object, strings, utc } from './utils.js';
const str=(v:unknown):string=>typeof v==='string'?v:'';

export interface WeeklyPrepareInput { scheduleId:string; }
export interface WeeklyPrepareResult { status:'prepared'|'held'|'existing'; scheduleId:string; policyId:string; periodStart:string; periodEnd:string; settlementId:string|null; coverageEvidenceId:string|null; reason:string|null; }
export interface WeeklyPublishInput { operationId:string; manifestDigest:string; evidenceWatermark:string; }
/** Monday midnight in Taipei; waiting time is subtracted before choosing the last complete period. */
export function weeklyPeriod(now:string,wait:number):{start:string;end:string}{
    utc(now);assert(Number.isSafeInteger(wait)&&wait>=0&&Number.isSafeInteger(wait*1000),'WEEKLY_PERIOD_POLICY_REQUIRED',503);
    const local=new Date(Date.parse(now)+8*3600000-wait*1000),days=(local.getUTCDay()+6)%7;
    local.setUTCDate(local.getUTCDate()-days);local.setUTCHours(0,0,0,0);
    const end=new Date(local.getTime()-8*3600000).toISOString();return{start:new Date(Date.parse(end)-7*86400000).toISOString(),end};
}
export function weeklyEvent(state:PlatformState,businessKey:string):DomainRecord|undefined{return Object.values(state.outbox).find(row=>row.business_key===businessKey)||state.outbox[businessKey];}
function weeklyAlert(state:PlatformState,deps:EngineDependencies,configId:string,policyId:string,period:{start:string;end:string},reason:string):void{
    const key='settlement-prepare-held/'+policyId+'/'+period.start+'/'+period.end;if(weeklyEvent(state,key))return;
    const id=deps.id();state.outbox[id]={outbox_id:id,topic:'settlement.prepare_held',aggregate_type:'settlement_schedule',aggregate_id:configId,state:'ready',created_at:deps.now(),business_key:key,payload:{policy_id:policyId,period_start:period.start,period_end:period.end,reason,coverage_required:true,approval_required:true,automatic_payment:false},simulation:false};
}
/** All authority comes from current approved state; the caller supplies only the schedule identifier. */
export function approvedWeeklySchedule(state:PlatformState,deps:EngineDependencies,scheduleId:string){
    const now=utc(deps.now()),config=state.configs[scheduleId];
    assert(config&&config.config_id===scheduleId&&config.kind==='settlement_schedule'&&config.state==='active'&&config.simulation!==true&&typeof config.effective_at==='string'&&utc(config.effective_at)<=now&&(!config.expires_at||utc(config.expires_at)>now)&&!config.revoked_at,'WEEKLY_SCHEDULE_INACTIVE',409);
    const payload=object(config.payload),policyId=str(payload.policy_id),raw=state.financialPolicies[policyId]?.payload as DomainRecord|undefined,wait=raw?.weekly_wait_seconds;
    const period=weeklyPeriod(now,typeof wait==='number'&&Number.isSafeInteger(wait)&&wait>=0?wait:0);
        if(state.demo||deps.demo||!policyId||payload.timezone!=='Asia/Taipei'||payload.automatic_prepare!==true)throw new PlatformError('WEEKLY_PREPARE_POLICY_REQUIRED',503);
        const policy=financialPolicy(state,deps,policyId);if(policy.payload.weekly_timezone!=='Asia/Taipei'||typeof wait!=='number'||!Number.isSafeInteger(wait)||wait<0)throw new PlatformError('WEEKLY_PERIOD_POLICY_REQUIRED',503);
        const target=digest(payload);if(config.payload_digest!==target)throw new PlatformError('WEEKLY_SCHEDULE_DIGEST_MISMATCH',409);
        assertApprovalRecords(state,{ids:Array.isArray(config.approval_ids)?config.approval_ids as string[]:[],action:'activateConfig',subjectId:str(config.config_id),targetDigest:target,now});
        const user=state.users[str(payload.worker_user_id)],grant=state.roleGrants[str(payload.worker_role_grant_id)];
        if(!user||user.status!=='active'||!user.subject.startsWith('service:')||user.consumerId!==null||user.supplierId!==null||!grant||(grant.grant_id!==undefined&&grant.grant_id!==payload.worker_role_grant_id)||grant.subject_id!==user.id||grant.status!=='active'||grant.audience!=='ops'||grant.target_id!==policyId||grant.revoked_at||!Number.isFinite(Date.parse(str(grant.expires_at)))||str(grant.expires_at)<=now||grant.effective_at!==undefined&&str(grant.effective_at)>now||grant.issued_at!==undefined&&str(grant.issued_at)>now||grant.environment!==undefined&&grant.environment!==deps.environment||!Array.isArray(grant.permissions)||!grant.permissions.includes('settlement:prepare')||grant.simulation===true)throw new PlatformError('WEEKLY_SERVICE_ACTOR_UNAPPROVED',403);
        const actor:Actor={userId:user.id,roles:[...user.roles],audience:'ops'};assertPermission(state,actor,'settlement:prepare',now,policyId);
    return {config,payload,policyId,policy,period,user,grant,actor};
}
export function approvedWeeklyContext(state:PlatformState,deps:EngineDependencies,scheduleId:string){
    const base=approvedWeeklySchedule(state,deps,scheduleId),{config,payload,policyId,policy,period,user,grant,actor}=base,now=utc(deps.now());
        const configured=payload.coverage_evidence_ids;let candidates:DomainRecord[];
        if(configured!==undefined){if(!Array.isArray(configured)||!configured.every(id=>typeof id==='string'))throw new PlatformError('WEEKLY_COVERAGE_POLICY_INVALID',422);candidates=(configured as string[]).flatMap(id=>state.evidenceRecords[id]?[state.evidenceRecords[id]!]:[]);}else candidates=Object.values(state.evidenceRecords);
        let coverage:DomainRecord|undefined;
        for(const e of candidates.filter(e=>e.kind==='settlement_coverage'&&e.subject_id===policyId).sort((a,b)=>str(b.issued_at).localeCompare(str(a.issued_at)))){
            try{assertEvidenceRecords(state,{ids:[str(e.evidence_id)],kind:'settlement_coverage',subjectId:policyId,environment:deps.environment!,now,allowSimulation:false,methods:['provider_signature','native_http_verifier','independent_reconciliation']});const proof=e.payload as DomainRecord;
                if(!proof||proof.period_start!==period.start||proof.period_end!==period.end||proof.policy_digest!==policy.digest||proof.continuation!==null||!Array.isArray(proof.gaps)||proof.gaps.length!==0||proof.debit_coverage!=='individual_receipts'||proof.cash_reconciliation!=='matched')continue;
                coverage=e;break;
            }catch{continue;}
        }
        if(!coverage)throw new PlatformError('WEEKLY_INDEPENDENT_COVERAGE_REQUIRED',503);
        const proof=coverage.payload as DomainRecord,declared=proof.consumer_ids,mappingRefs=proof.source_mapping_evidence_ids;if(!Array.isArray(mappingRefs)||!mappingRefs.length||!mappingRefs.every(id=>typeof id==='string')||new Set(mappingRefs).size!==mappingRefs.length)throw new PlatformError('WEEKLY_SOURCE_MAPPING_REQUIRED',503);if(!Array.isArray(declared)||!declared.length||!declared.every(id=>typeof id==='string')||new Set(declared).size!==declared.length)throw new PlatformError('WEEKLY_SOURCE_MAPPING_REQUIRED',503);
        const instance=str(policy.payload.native_instance),epoch=str(policy.payload.native_epoch);if(!instance||!epoch)throw new PlatformError('WEEKLY_SOURCE_MAPPING_REQUIRED',503);
        assertEvidenceRecords(state,{ids:[str(coverage.evidence_id)],kind:'settlement_coverage',subjectId:policyId,environment:deps.environment!,instance,epoch,now,allowSimulation:false,methods:['provider_signature','native_http_verifier','independent_reconciliation']});
        const mapped=new Set<string>();for(const eid of mappingRefs as string[]){const evidence=state.evidenceRecords[eid];if(!evidence||!['native_user_provision','native_debit_receipt'].includes(str(evidence.kind)))throw new PlatformError('WEEKLY_SOURCE_MAPPING_REQUIRED',503);const facts=evidence.payload as DomainRecord,consumerId=str(facts?.consumer_id),con=state.consumers[consumerId];if(!con||!declared.includes(consumerId)||con.native_instance!==instance||con.native_epoch!==epoch)throw new PlatformError('WEEKLY_SOURCE_MAPPING_REQUIRED',503);assertEvidenceRecords(state,{ids:[eid],kind:str(evidence.kind),subjectId:evidence.kind==='native_user_provision'?consumerId:str(facts.logical_request_id),environment:deps.environment!,instance,epoch,now,allowSimulation:false,methods:['native_http_verifier','independent_reconciliation']});if(evidence.kind==='native_user_provision'){if(facts.native_user_id!==(con.native_user_id??con.native_user_ref)||facts.user_id!==con.user_id||facts.role!=='user')throw new PlatformError('WEEKLY_SOURCE_MAPPING_REQUIRED',503);}else if(facts.native_instance!==instance||facts.native_epoch!==epoch||facts.native_user_ref!==(con.native_user_id??con.native_user_ref)||facts.conclusion!=='committed'||facts.authority!=='individual_commit')throw new PlatformError('WEEKLY_SOURCE_MAPPING_REQUIRED',503);mapped.add(consumerId);}
        for(const consumerId of declared as string[]){if(!mapped.has(consumerId))throw new PlatformError('WEEKLY_SOURCE_MAPPING_REQUIRED',503);const con=state.consumers[consumerId];if(!con||con.status!=='ready'||!str(con.observed_at)||str(con.observed_at)>now||con.native_instance!==instance||con.native_epoch!==epoch||con.currency_policy_id!==policyId||typeof con.proof_evidence_id!=='string')throw new PlatformError('WEEKLY_SOURCE_MAPPING_REQUIRED',503);
            const mapping=assertEvidenceRecords(state,{ids:[con.proof_evidence_id],kind:'native_user_provision',subjectId:consumerId,environment:deps.environment!,instance,epoch,now,allowSimulation:false,methods:['native_http_verifier','independent_reconciliation']})[0]!.payload as DomainRecord;if(mapping.consumer_id!==consumerId||mapping.native_user_id!==(con.native_user_id??con.native_user_ref)||mapping.user_id!==con.user_id||mapping.role!=='user')throw new PlatformError('WEEKLY_SOURCE_MAPPING_REQUIRED',503);}
        for(const mirror of Object.values(state.billingMirrors).filter(m=>str(m.occurred_at)>=period.start&&str(m.occurred_at)<period.end&&m.policy_id===policyId))if(!declared.includes(str(mirror.consumer_id)))throw new PlatformError('WEEKLY_COVERAGE_CONSUMER_GAP',503);
        const candidateEarnings=Object.values(state.earnings).filter(e=>str(e.occurred_at)<period.end&&e.settlement_id===null&&(str(e.occurred_at)>=period.start||Object.values(state.settlements).some(b=>b.status==='closed'&&str(b.period_start)<=str(e.occurred_at)&&str(b.period_end)>str(e.occurred_at))));
        const adjustedEarnings=Object.values(state.adjustments).filter(a=>typeof a.signed_delta==='string'&&a.policy_id===policyId&&str(a.created_at)<period.end&&!Object.values(state.settlementLines).some(l=>l.adjustment_id===a.adjustment_id)).flatMap(a=>state.earnings[str(a.original_earning_id)]?[state.earnings[str(a.original_earning_id)]!]:[]);
        for(const earning of [...candidateEarnings,...adjustedEarnings]){const mirror=state.billingMirrors[str(earning.mirror_id)];if(!mirror||!declared.includes(str(mirror.consumer_id)))throw new PlatformError('WEEKLY_COVERAGE_CONSUMER_GAP',503);}

    return {config,payload,policyId,policy,period,coverage,user,grant,actor};
}
/** Freeze a review candidate or an explicit hold. Never publishes, pays, or synthesizes coverage. */
export function prepareApprovedWeekly(state:PlatformState,deps:EngineDependencies,input:WeeklyPrepareInput):WeeklyPrepareResult{
    const now=utc(deps.now()),config=state.configs[input.scheduleId],payload=config?object(config.payload):{},policyId=str(payload.policy_id),raw=state.financialPolicies[policyId]?.payload as DomainRecord|undefined,wait=raw?.weekly_wait_seconds;
    const period=weeklyPeriod(now,typeof wait==='number'&&Number.isSafeInteger(wait)&&wait>=0?wait:0),key='settlement-prepare/'+policyId+'/'+period.start+'/'+period.end;
    const result=(status:WeeklyPrepareResult['status'],settlementId:string|null=null,coverageEvidenceId:string|null=null,reason:string|null=null):WeeklyPrepareResult=>({status,scheduleId:input.scheduleId,policyId,periodStart:period.start,periodEnd:period.end,settlementId,coverageEvidenceId,reason});
    try{
        const context=approvedWeeklyContext(state,deps,input.scheduleId),prior=weeklyEvent(state,key),previous=Object.values(state.settlements).find(batch=>batch.period_start===period.start&&batch.period_end===period.end&&batch.currency_config_id===context.policy.currency);
        if(prior?.state==='done'||previous)return result('existing',previous?str(previous.settlement_id):null,previous?str(previous.coverage_evidence_id):null);
        const draft=structuredClone(state);prepareWeeklySettlements(draft,deps,policyId,context.actor,str(context.coverage.evidence_id));
        const batch=Object.values(draft.settlements).find(b=>b.period_start===period.start&&b.period_end===period.end&&b.currency_config_id===context.policy.currency);
        assert(batch&&['ready_for_review','blocked'].includes(str(batch.status))&&batch.published_at===null,'WEEKLY_PREPARE_UNCONFIRMED',409);
        const id=deps.id();draft.outbox[id]={outbox_id:id,topic:'settlement.review_candidate_prepared',aggregate_type:'settlement',aggregate_id:batch.settlement_id!,state:'done',completed_at:now,created_at:now,business_key:key,evidence_ids:[str(context.coverage.evidence_id)],payload:{policy_id:policyId,period_start:period.start,period_end:period.end,settlement_id:batch.settlement_id!,coverage_evidence_id:context.coverage.evidence_id!,manifest_digest:batch.evidence_digest!,worker_user_id:context.user.id,worker_role_grant_id:context.grant.grant_id??context.payload.worker_role_grant_id!,approval_required:true,automatic_publish:false,automatic_payment:false},simulation:false};
        Object.assign(state,draft);return result('prepared',str(batch.settlement_id),str(context.coverage.evidence_id));
    }catch(error){const reason=error instanceof PlatformError?error.code:'WEEKLY_PREPARE_PROOF_REQUIRED';weeklyAlert(state,deps,input.scheduleId,policyId,period,reason);return result('held',null,null,reason);}
}
/** Bind publication to the original queued human review operation, never to worker-supplied authority. */
export function approvedWeeklyPublication(state:PlatformState,deps:EngineDependencies,settlementId:string,input:WeeklyPublishInput){
    const now=utc(deps.now()),row=state.settlements[settlementId],op=state.operations[input.operationId];
    assert(!state.demo&&!deps.demo&&row&&row.simulation!==true&&row.status==='validating'&&row.published_at===null,'SETTLEMENT_STATE_CONFLICT',409);
    assert(op&&op.operation_id===input.operationId&&op.kind==='settlement_publish'&&op.subject_type==='settlement'&&op.subject_id===settlementId&&op.status==='queued'&&op.effect_state==='none'&&op.remote_effect==='not_sent'&&op.manual_hold!==true&&op.simulation!==true&&row.publish_operation_id===input.operationId,'WEEKLY_PUBLISH_ORIGINAL_OPERATION_REQUIRED',409);
    const intent=object(op.intent),ids=strings(row.approval_ids),reviewer=state.users[str(intent.reviewer)];
    assert(intent.settlement_id===settlementId&&intent.snapshot_digest===row.evidence_digest&&digest(strings(intent.approval_ids))===digest(ids)&&input.manifestDigest===row.evidence_digest&&input.evidenceWatermark===row.evidence_watermark&&row.evidence_watermark==='coverage/'+str(row.coverage_evidence_id)&&digest(settlementManifest(state,row))===row.evidence_digest,'SETTLEMENT_MANIFEST_CHANGED',409);
    assert(reviewer&&reviewer.status==='active'&&reviewer.id===row.approved_by&&reviewer.id!==row.created_by&&op.user_id===row.user_id,'WEEKLY_PUBLISH_REVIEWER_REVOKED',403);
    assertPermission(state,{userId:reviewer.id,roles:[...reviewer.roles],audience:'ops'},'settlement:publish',now,settlementId);
    assertApprovalRecords(state,{ids,action:'settlement_publish',subjectId:settlementId,targetDigest:input.manifestDigest,requesterId:str(row.created_by),now,stage:'review',requiredPermission:'settlement:publish'});
    const policy=financialPolicy(state,deps,str(row.policy_id)),wait=policy.payload.weekly_wait_seconds;
    assert(policy.digest===row.policy_digest&&typeof wait==='number'&&Number.isSafeInteger(wait)&&wait>=0&&Date.parse(str(row.period_end))+wait*1000<=Date.parse(now),'SETTLEMENT_PERIOD_NOT_MATURE',409);
    assertEvidenceRecords(state,{ids:[str(row.coverage_evidence_id)],kind:'settlement_coverage',subjectId:str(row.policy_id),environment:deps.environment!,instance:str(policy.payload.native_instance),epoch:str(policy.payload.native_epoch),now,allowSimulation:false,methods:['provider_signature','native_http_verifier','independent_reconciliation']});
    const proof=object(state.evidenceRecords[str(row.coverage_evidence_id)]!.payload);
    assert(proof.period_start===row.period_start&&proof.period_end===row.period_end&&proof.policy_digest===policy.digest&&proof.debit_coverage==='individual_receipts'&&proof.cash_reconciliation==='matched'&&proof.continuation===null&&Array.isArray(proof.gaps)&&proof.gaps.length===0,'SETTLEMENT_COVERAGE_INCOMPLETE',409);
    return {row,op,policy,coverage:state.evidenceRecords[str(row.coverage_evidence_id)]!,approvalIds:ids};
}
export function publishApprovedWeeklySettlement(state:PlatformState,deps:EngineDependencies,settlementId:string,input:WeeklyPublishInput):DomainRecord{
    approvedWeeklyPublication(state,deps,settlementId,input);
    const draft=structuredClone(state);publishSettlement(draft,deps,settlementId);
    const op=draft.operations[input.operationId]!;op.status='succeeded';op.effect_state='confirmed';op.remote_effect='verified';op.updated_at=deps.now();op.manual_hold=false;op.processing_disposition='normal';op.error=null;bump(op);
    for(const event of Object.values(draft.outbox))if(event.operation_id===input.operationId){event.state='done';event.completed_at=deps.now();}
    Object.assign(state,draft);return state.settlements[settlementId]!;
}
