import type {Context} from './context.js';
import type {DomainRecord,EngineResult} from './types.js';
import {assertPermission} from './access-control.js';
import {assert,str,text,strings} from './utils.js';
import {executeBonusSubsidyCommand,type BonusSubsidyCommand} from './bonus-subsidy.js';
/** Authenticated ops producer. IDs for new requests/claims come from independently registered
 * original source facts / reviewed approvals, never a freely chosen grant/command/event ID.
 * Event IDs are server-generated and captured by the existing permanent command idempotency. */
export function executeBonusSubsidyOps(c:Context):EngineResult {
 assert(c.actor&&c.actor.audience==='ops'&&c.user.status==='active','BONUS_SUBSIDY_OPS_REQUIRED',403);
 const b=c.body,kind=text(b.kind,80),eventId=c.id(),prepare=['bonus_request','subsidy_budget_request','subsidy_expense_request'].includes(kind);
 assertPermission(c.state,c.actor,prepare?'adjustment:prepare':'adjustment:post',c.now);
 const allowed:Record<string,string[]>={bonus_request:['kind','consumer_id','config_id','amount','expires_at','source_evidence_id','budget_evidence_id'],bonus_issue_claim:['kind','grant_id','approval_ids'],bonus_expiry_claim:['kind','grant_id','approval_ids','drain_evidence_id','unused_amount'],bonus_conversion_claim:['kind','grant_id','approval_ids','drain_evidence_id','destination_policy_id'],subsidy_budget_request:['kind','config_id','amount','source_evidence_id'],subsidy_budget_approve:['kind','budget_id','approval_ids'],subsidy_expense_request:['kind','budget_id','attempt_id','amount','source_evidence_id'],subsidy_expense_claim:['kind','expense_id','approval_ids'],subsidy_expense_apply:['kind','expense_id']};
 assert(allowed[kind]&&Object.keys(b).every(k=>allowed[kind]!.includes(k)),'BONUS_SUBSIDY_OPS_COMMAND_INVALID',422);
 const sourceId=()=>{const e=c.state.evidenceRecords[text(b.source_evidence_id,200)];assert(e,'EVIDENCE_NOT_FOUND',404);return str(e,'subject_id');};
 const approvalCommandId=()=>{const ids=strings(b.approval_ids),rows=ids.map(id=>c.state.approvals[id]);assert(rows.length>=2&&rows.every(r=>r&&r.subject_id===rows[0]!.subject_id),'BONUS_SUBSIDY_APPROVAL_COMMAND_REQUIRED',403);return str(rows[0]!,'subject_id');};
 let command:BonusSubsidyCommand;
 switch(kind){
 case 'bonus_request':command={kind,eventId,grantId:sourceId(),consumerId:text(b.consumer_id),requesterId:c.user.id,configId:text(b.config_id),amount:text(b.amount),expiresAt:text(b.expires_at),sourceEvidenceId:text(b.source_evidence_id),budgetEvidenceId:text(b.budget_evidence_id)};break;
 case 'bonus_issue_claim':command={kind,eventId,grantId:text(b.grant_id),commandId:approvalCommandId(),approvalIds:strings(b.approval_ids)};break;
 case 'bonus_expiry_claim':command={kind,eventId,grantId:text(b.grant_id),commandId:approvalCommandId(),approvalIds:strings(b.approval_ids),drainEvidenceId:text(b.drain_evidence_id),unusedAmount:text(b.unused_amount)};break;
 case 'bonus_conversion_claim':command={kind,eventId,grantId:text(b.grant_id),commandId:approvalCommandId(),approvalIds:strings(b.approval_ids),drainEvidenceId:text(b.drain_evidence_id),destinationPolicyId:text(b.destination_policy_id)};break;
 case 'subsidy_budget_request':command={kind,eventId,budgetId:sourceId(),requesterId:c.user.id,configId:text(b.config_id),amount:text(b.amount),sourceEvidenceId:text(b.source_evidence_id)};break;
 case 'subsidy_budget_approve':command={kind,eventId,budgetId:text(b.budget_id),approvalIds:strings(b.approval_ids)};break;
 case 'subsidy_expense_request':command={kind,eventId,expenseId:sourceId(),budgetId:text(b.budget_id),requesterId:c.user.id,attemptId:text(b.attempt_id),amount:text(b.amount),sourceEvidenceId:text(b.source_evidence_id)};break;
 case 'subsidy_expense_claim':command={kind,eventId,expenseId:text(b.expense_id),approvalIds:strings(b.approval_ids)};break;
 case 'subsidy_expense_apply':command={kind,eventId,expenseId:text(b.expense_id)};break;
 default:throw new Error('BONUS_SUBSIDY_OPS_UNREACHABLE');
 }
 const row=executeBonusSubsidyCommand(c.state,c.deps,command),type='command_id'in row?'bonus_command':'grant_id'in row?'bonus_grant':'budget_id'in row&&'total'in row?'subsidy_budget':'subsidy_expense',id=String(row.command_id??row.grant_id??row.expense_id??row.budget_id);
 // Safe result only: native credential refs / write identity / full policy do not leave ops.
 const result:DomainRecord={event_id:eventId,kind,status:row.status!,subject_id:id,subject_type:type,effect_state:row.effect_state??'none',...(row.grant_id?{grant_id:row.grant_id}:{}),...(row.budget_id?{budget_id:row.budget_id}:{}),...(row.expense_id?{expense_id:row.expense_id}:{})};
 return{status:200,body:result};
}
