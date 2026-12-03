import {randomUUID} from 'node:crypto';
import {BONUS_ISSUE_DISPATCH_PROTOCOL,bonusIssueDispatchPlan,digest,str,type DomainRecord} from '@anygrok/domain';
import {bonusSubsidyFixture} from '../../../../packages/domain/src/fixtures/bonus-subsidy.js';
import {bonusRawHash,buildBonusIssuePlan,type BonusIssueBinding,type BonusIssueCapture,type BonusIssueJournal} from '../bonus-issue-types.js';
import {BonusIssueSource,type BonusIssueSourceOptions} from '../bonus-issue-source.js';

/** Synthetic ORIGINAL-byte journal fixture. No native transport, database or money. */
export function bonusIssueFixture(){
 const f=bonusSubsidyFixture(),commandId=randomUUID(),admissionId=randomUUID(),writerInstanceId=randomUUID();
 const bridge={protocol:BONUS_ISSUE_DISPATCH_PROTOCOL,classification:'platform_promotion_only',native_bucket:'shared_execution_balance',affiliate_side_effects:'reviewed',original_ack_scope:'transport_response_only'};
 f.configure({issue_dispatch_protocol:BONUS_ISSUE_DISPATCH_PROTOCOL,native_contract_digest:digest(bridge)});
 const config=f.state.configs[f.configId]!;
 config.evidence_id=f.evidence('bonus_subsidy_policy_contract',f.configId,{config_id:f.configId,version:'1',policy_digest:config.payload_digest!,issue_dispatch_protocol:BONUS_ISSUE_DISPATCH_PROTOCOL,native_balance_add_contract:bridge},str(config,'payload_digest'),'config-contract-registry','provider_signature',false);
 Object.assign(f.state.consumers[f.owner.consumerId!]!,{native_user_id:'12',native_user_ref:'12'});
 f.request();f.claim('grant-1',commandId);f.exec({kind:'bonus_dispatch_reserve',eventId:randomUUID(),commandId,admissionId,writerInstanceId});
 const intent=bonusIssueDispatchPlan(f.state,f.deps,commandId,{allowReserved:true,admissionId,writerInstanceId});
 const plan=buildBonusIssuePlan(intent,{admissionId,writerInstanceId,environment:f.deps.environment!,requestedAt:f.deps.now()});
 const binding:BonusIssueBinding={environment:plan.environment,instance:plan.instance,epoch:plan.epoch,actor:plan.actor,contractDigest:plan.contractDigest,credentialVersionRef:plan.credentialVersionRef,writerInstanceId};
 const response=(overrides:DomainRecord={})=>JSON.stringify({code:0,data:{id:12,email:'private-fixture@example.invalid',username:'private synthetic native consumer',role:'user',status:'active',balance:1,allowed_groups:[],restrict_public_groups:false,...overrides}});
 const holder:{plan:typeof plan|undefined;capture:BonusIssueCapture|undefined}={plan:structuredClone(plan),capture:undefined};
 function captureBytes(body:string|Uint8Array=response(),observedAt=f.deps.now()):BonusIssueCapture {
  const bytes=typeof body==='string'?Buffer.from(body):Buffer.from(body),capture:BonusIssueCapture={plan:structuredClone(plan),sourceRef:'native-response-'+bonusRawHash(bytes),httpStatus:200,responseBodyBase64:bytes.toString('base64'),observedAt};holder.capture=capture;return capture;
 }
 captureBytes();
 const journal:Pick<BonusIssueJournal,'loadPlan'|'loadCapture'>={loadPlan:async id=>id===commandId?structuredClone(holder.plan):undefined,loadCapture:async id=>id===commandId?structuredClone(holder.capture):undefined};
 const options:BonusIssueSourceOptions={binding,readSnapshot:async()=>structuredClone(f.state),lookup:f.lookup,journal,now:f.deps.now,maxCaptureAgeMs:300000};
 const source=new BonusIssueSource(options);
 return{...f,commandId,admissionId,writerInstanceId,intent,plan,binding,holder,journal,options,source,response,captureBytes};
}
