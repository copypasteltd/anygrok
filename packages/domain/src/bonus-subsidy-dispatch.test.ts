import {randomUUID} from 'node:crypto';
import {describe,it,expect} from 'vitest';
import {bonusSubsidyFixture,BONUS_EXPIRES} from './fixtures/bonus-subsidy.js';
import {BONUS_ISSUE_DISPATCH_PROTOCOL,bonusIssueDispatchPlan,validateBonusIssueDispatch,type BonusSubsidyCommand} from './bonus-subsidy.js';
import {remediationBodies} from '../../contracts/src/extended.js';
import {digest,object,str} from './utils.js';
import type {DomainRecord} from './types.js';

const writer='synthetic-stable-writer';
function dispatchFixture(){
 const f=bonusSubsidyFixture(),bridge={protocol:BONUS_ISSUE_DISPATCH_PROTOCOL,classification:'platform_promotion_only',native_bucket:'shared_execution_balance',affiliate_side_effects:'reviewed',original_ack_scope:'transport_response_only'};
 f.configure({issue_dispatch_protocol:BONUS_ISSUE_DISPATCH_PROTOCOL,native_contract_digest:digest(bridge)});
 const cfg=f.state.configs[f.configId]!;
 cfg.evidence_id=f.evidence('bonus_subsidy_policy_contract',f.configId,{config_id:f.configId,version:'1',policy_digest:cfg.payload_digest!,issue_dispatch_protocol:BONUS_ISSUE_DISPATCH_PROTOCOL,native_balance_add_contract:bridge},str(cfg,'payload_digest'),'config-contract-registry','provider_signature',false);
 return f;
}
function reserve(commandId='issue-1',writerInstanceId=writer):Extract<BonusSubsidyCommand,{kind:'bonus_dispatch_reserve'}>{return{kind:'bonus_dispatch_reserve',eventId:randomUUID(),commandId,admissionId:randomUUID(),writerInstanceId};}

describe('single dispatch admission for explicitly approved new bonus ISSUE only',()=>{
 it('freezes a pure current plan and reserves once without a financial effect or second-writer admission',()=>{
  const f=dispatchFixture();f.request();f.claim();const before=digest(f.state),intent=validateBonusIssueDispatch(f.state,f.deps,'issue-1');
  expect(Object.isFrozen(intent)).toBe(true);expect(intent.dispatch_protocol).toBe(BONUS_ISSUE_DISPATCH_PROTOCOL);expect(digest(f.state)).toBe(before);expect(f.state.bonusCommands['issue-1']!.dispatch_admission).toBe('available');
  const c=reserve();f.exec(c);expect(f.state.bonusCommands['issue-1']).toMatchObject({status:'claimed',effect_state:'unknown',remote_effect:'may_have_sent',send_fence:'1',dispatch_admission:'reserved',dispatch_admission_id:c.admissionId,writer_instance_id:writer,reserved_at:f.deps.now()});
  expect(bonusIssueDispatchPlan(f.state,f.deps,c.commandId,{allowReserved:true,admissionId:c.admissionId,writerInstanceId:writer})).toEqual(intent);
  const after=digest(f.state);expect(()=>validateBonusIssueDispatch(f.state,f.deps,c.commandId)).toThrow('BONUS_ISSUE_DISPATCH_RESERVATION_MISMATCH');expect(()=>f.exec(reserve(c.commandId,'other-writer'))).toThrow('BONUS_ISSUE_DISPATCH_RESERVATION_MISMATCH');f.exec(c);expect(digest(f.state)).toBe(after);
  expect(f.state.fundingLots).toEqual({});expect(f.state.journals).toEqual({});expect(f.state.consumers[f.owner.consumerId!]!.execution_balance).toBe('0');expect(Object.values(f.state.bonusSubsidyEvents).at(-1)!.command).toEqual(c);
 });
 it('rechecks current policy, reviewer revocation and source revocation before reservation',()=>{
  const f=dispatchFixture();f.request();const claim=f.claim(),snapshot=structuredClone(f.state),mutations=[(s:typeof f.state)=>{s.configs[f.configId]!.revoked_at=f.deps.now();},(s:typeof f.state)=>{s.financialPolicies[f.policyId]!.state='retired';},(s:typeof f.state)=>{s.users[f.reviewerB.id]!.status='suspended';},(s:typeof f.state)=>{s.approvals[claim.approvalIds[0]!]!.revoked_at=f.deps.now();},(s:typeof f.state)=>{s.evidenceRecords[str(s.bonusGrants['grant-1']!,'source_evidence_id')]!.revoked_at=f.deps.now();}];
  for(const mutate of mutations){const s=structuredClone(snapshot);mutate(s);const before=digest(s);expect(()=>validateBonusIssueDispatch(s,f.deps,'issue-1')).toThrow();expect(digest(s)).toBe(before);}
 });
 it('rejects changed native mapping, owner, flags, risk and frozen amount or idempotency',()=>{
  const f=dispatchFixture();f.request();f.claim();const mutations=[(s:typeof f.state)=>{s.consumers[f.owner.consumerId!]!.native_user_id='different-user';},(s:typeof f.state)=>{s.consumers[f.owner.consumerId!]!.user_id=f.requester.id;},(s:typeof f.state)=>{s.consumers[f.owner.consumerId!]!.risk_hold=true;},(s:typeof f.state)=>{s.risks['new-risk']={target_id:f.owner.id,status:'open'};},(s:typeof f.state)=>{object(s.bonusCommands['issue-1']!.intent).amount='11';},(s:typeof f.state)=>{const r=s.bonusCommands['issue-1']!,i=object(r.intent);i.idempotency_key='other';r.intent_digest=digest(i);}];
  for(const mutate of mutations){const s=structuredClone(f.state);mutate(s);expect(()=>validateBonusIssueDispatch(s,f.deps,'issue-1')).toThrow();}
 });
 it('never reserves historical claims, held commands or expired claims; hold remains allowed after expiry',()=>{
  const old=bonusSubsidyFixture();old.request();old.claim();expect(object(old.state.bonusCommands['issue-1']!.intent).dispatch_protocol).toBeUndefined();expect(old.state.bonusCommands['issue-1']!.dispatch_admission).toBeUndefined();expect(()=>old.exec(reserve())).toThrow('BONUS_ISSUE_DISPATCH_NOT_AVAILABLE');
  const f=dispatchFixture();f.request();f.claim();const c=reserve();f.exec(c);f.clock(BONUS_EXPIRES);expect(()=>bonusIssueDispatchPlan(f.state,f.deps,c.commandId,{allowReserved:true,admissionId:c.admissionId,writerInstanceId:writer})).toThrow('BONUS_GRANT_NOT_ISSUABLE');f.exec({kind:'bonus_hold',eventId:randomUUID(),commandId:c.commandId,reasonCode:'ORIGINAL_HTTP_RESULT_UNKNOWN'});expect(f.state.bonusCommands[c.commandId]!.status).toBe('held');expect(()=>f.exec(reserve())).toThrow('BONUS_ISSUE_DISPATCH_NOT_AVAILABLE');
  expect(remediationBodies.executeBonusSubsidyCommand.safeParse(c).success).toBe(false);
 });
 it('binds the new HTTP acknowledgement to the exact reserved admission and keeps reserve input closed',()=>{
  const f=dispatchFixture();f.request();f.claim();const c=reserve(),before=digest(f.state);expect(()=>f.exec({...c,unexpected:true} as BonusSubsidyCommand)).toThrow('BONUS_DISPATCH_INTERNAL_COMMAND_REQUIRED');expect(digest(f.state)).toBe(before);f.exec(c);
  const i=object(f.state.bonusCommands[c.commandId]!.intent),request_digest=digest('synthetic-request-bytes'),response_digest=digest('synthetic-response-bytes'),ack:DomainRecord={effect_scope:'balance_add_http_ack',native_bonus_bucket:false,request_digest,response_digest,admission_id:c.admissionId,writer_instance_id:writer,native_operation_ref:'native-http-operation:'+digest({native_actor_ref:i.native_actor_ref,idempotency_key:i.idempotency_key,request_digest,response_digest}).slice(7)};
  const wrong=f.effect(c.commandId,{...ack,admission_id:randomUUID()});expect(()=>f.apply(c.commandId,wrong)).toThrow('BONUS_ORIGINAL_HTTP_ACK_REQUIRED');const eid=f.effect(c.commandId,ack);f.apply(c.commandId,eid);expect(f.state.bonusCommands[c.commandId]!.status).toBe('succeeded');expect(Object.values(f.state.fundingLots)[0]!.remaining).toBe('10');
 });
});
