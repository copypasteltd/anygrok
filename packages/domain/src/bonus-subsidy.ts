import type {Actor, DomainRecord, EngineDependencies, JsonValue, PlatformState} from './types.js';
import {assertPermission} from './access-control.js';
import {assertApprovalRecords, assertEvidenceRecords} from './evidence-registry.js';
import {financialAtomic, assertCurrentFinancialRisk} from './financial-evidence.js';
import {financialPolicy, moneyToNative, type FinancialPolicy} from './financial-policy.js';
import {postJournal} from './journal.js';
import {D, add, decimal, positive, subtract} from './money.js';
import {assertNormalRevenueAttempt} from './revenue.js';
import {assert, bump, digest, json, object, required, str, strings, text, utc} from './utils.js';

/** Dedicated collections; these never act as execution-balance authority. */
export const BONUS_SUBSIDY_COLLECTIONS = ['bonusGrants','bonusCommands','subsidyBudgets','subsidyExpenses','bonusSubsidyEvents'] as const;
type Base = {eventId:string};
export type BonusSubsidyCommand =
 | Base & {kind:'bonus_request';grantId:string;consumerId:string;requesterId:string;configId:string;amount:string;expiresAt:string;sourceEvidenceId:string;budgetEvidenceId:string}
 | Base & {kind:'bonus_issue_claim';grantId:string;commandId:string;approvalIds:string[]}
 | Base & {kind:'bonus_expiry_claim';grantId:string;commandId:string;approvalIds:string[];drainEvidenceId:string;unusedAmount:string}
 | Base & {kind:'bonus_conversion_claim';grantId:string;commandId:string;approvalIds:string[];drainEvidenceId:string;destinationPolicyId:string}
 | Base & {kind:'bonus_dispatch_reserve';commandId:string;writerInstanceId:string;admissionId:string}
 | Base & {kind:'bonus_apply';commandId:string;evidenceId:string}
 | Base & {kind:'bonus_hold';commandId:string;reasonCode:string}
 | Base & {kind:'subsidy_budget_request';budgetId:string;requesterId:string;configId:string;amount:string;sourceEvidenceId:string}
 | Base & {kind:'subsidy_budget_approve';budgetId:string;approvalIds:string[]}
 | Base & {kind:'subsidy_expense_request';expenseId:string;budgetId:string;requesterId:string;attemptId:string;amount:string;sourceEvidenceId:string}
 | Base & {kind:'subsidy_expense_claim';expenseId:string;approvalIds:string[]}
 | Base & {kind:'subsidy_expense_apply';expenseId:string}
 | Base & {kind:'subsidy_expense_hold';expenseId:string;reasonCode:string};
export interface BonusSubsidyEvent extends DomainRecord {event_id:string;sequence:string;occurred_at:string;command:JsonValue;command_digest:string;result:JsonValue;}
export interface BonusNativeIntent extends DomainRecord {
 kind:'native_bonus_issue'|'native_bonus_expire'|'native_bonus_convert';command_id:string;grant_id:string;consumer_id:string;
 dispatch_protocol?:'original_http_single_dispatch_v1';
 native_instance:string;native_epoch:string;native_user_ref:string;native_actor_ref:string;native_contract_digest:string;credential_version_ref:string;
 policy_id:string;policy_version:string;policy_digest:string;currency_config_id:string;monetary_scale_version_id:string;amount:string;native_amount:string;native_unit:string;idempotency_key:string;
}
export const BONUS_ISSUE_DISPATCH_PROTOCOL='original_http_single_dispatch_v1' as const;
const sha=/^sha256:[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const nativeKinds = {native_bonus_issue:'native_bonus_credit_receipt',native_bonus_expire:'native_bonus_subtract_receipt',native_bonus_convert:'native_bonus_conversion_receipt'} as const;
const clone=<T>(value:T):T=>structuredClone(value);
function dep(state:PlatformState,deps:EngineDependencies):void {assert(deps.environment&&state.demo===deps.demo,'BONUS_SUBSIDY_ENVIRONMENT_REQUIRED',503);utc(deps.now());for(const name of BONUS_SUBSIDY_COLLECTIONS)assert(state[name]&&typeof state[name]==='object','BONUS_SUBSIDY_COLLECTION_REQUIRED',503);}
function currentUser(state:PlatformState,id:string):void {assert(state.users[id]?.status==='active','BONUS_SUBSIDY_ACTOR_RESTRICTED',403);}
function currentApprovals(state:PlatformState,deps:EngineDependencies,ids:string[],action:string,subject:string,target:string,requester:string,excluded:string[]):void {
 assert(new Set(ids).size===ids.length,'BONUS_SUBSIDY_DUPLICATE_APPROVAL',403);
 const rows=assertApprovalRecords(state,{ids,action,subjectId:subject,targetDigest:target,requesterId:requester,now:deps.now(),stage:'review',requiredPermission:'adjustment:approve'});
 const reviewers=new Set(rows.flatMap(r=>strings(r.approved_by)));assert(reviewers.size>=2,'TWO_INDEPENDENT_APPROVERS_REQUIRED',403);
 assert([...reviewers].every(id=>id!==requester&&!excluded.includes(id)),'BENEFICIARY_SELF_APPROVAL_FORBIDDEN',403);
}
function proof(state:PlatformState,deps:EngineDependencies,id:string,kind:string,subject:string,target?:string,ns?:{instance:string;epoch:string}):DomainRecord {
 const row=required(assertEvidenceRecords(state,{ids:[id],kind,subjectId:subject,...(target?{targetDigest:target}:{}),environment:deps.environment!,...(ns?{instance:ns.instance,epoch:ns.epoch}:{}),now:deps.now(),allowSimulation:state.demo,methods:['provider_signature','native_http_verifier','independent_reconciliation']})[0]);
 assert(row.simulation===state.demo&&sha.test(str(row,'receipt_digest'))&&str(row,'issuer_id').length>0,'BONUS_SUBSIDY_ORIGINAL_PROOF_REQUIRED',403);
 return object(row.payload);
}
/** Static artifact validation is necessary but never sufficient for activation. */
export function validateBonusSubsidyPolicyPayload(p:DomainRecord):void {
 const allowed=['schema','version','financial_policy_id','issue_enabled','conversion_enabled','subsidy_enabled','expiry_mode','max_grant_amount','native_instance','native_epoch','native_actor_ref','native_contract_digest','credential_version_ref','subsidy_qualification','conversion_pairs','measured_unused_contract_digest','contract_evidence_id','issue_dispatch_protocol'];
 assert(Object.keys(p).every(k=>allowed.includes(k))&&p.schema==='bonus-subsidy/v1'&&typeof p.version==='string'&&/^[1-9][0-9]*$/.test(p.version)&&typeof p.issue_enabled==='boolean'&&typeof p.conversion_enabled==='boolean'&&typeof p.subsidy_enabled==='boolean'&&['native_subtract','measured_unused','disabled'].includes(String(p.expiry_mode)),'BONUS_SUBSIDY_POLICY_INCOMPLETE',422);
 for(const k of ['financial_policy_id','native_instance','native_epoch','native_actor_ref','credential_version_ref'])text(p[k],200);positive(p.max_grant_amount);assert(sha.test(str(p,'native_contract_digest')),'BONUS_SUBSIDY_POLICY_INCOMPLETE',422);
 if(p.issue_dispatch_protocol!==undefined)assert(p.issue_enabled===true&&p.issue_dispatch_protocol===BONUS_ISSUE_DISPATCH_PROTOCOL,'BONUS_ISSUE_DISPATCH_POLICY_REQUIRED',422);
 if(p.expiry_mode==='measured_unused')assert(sha.test(str(p,'measured_unused_contract_digest')),'BONUS_MEASURED_EXPIRY_CONTRACT_REQUIRED',422);
 if(p.subsidy_enabled===true)assert(p.subsidy_qualification==='normal_successful_attempt','SUBSIDY_POLICY_REQUIRED',422);
 assert(Array.isArray(p.conversion_pairs),'BONUS_CONVERSION_POLICY_REQUIRED',422);
 for(const value of p.conversion_pairs){const pair=object(value);assert(Object.keys(pair).sort().join(',')==='contract_digest,destination_policy_id,destination_policy_version,ratio,source_policy_id,source_policy_version'&&pair.ratio==='1'&&sha.test(str(pair,'contract_digest')),'BONUS_EXACT_CONVERSION_PAIR_REQUIRED',422);for(const k of ['source_policy_id','source_policy_version','destination_policy_id','destination_policy_version'])text(pair[k],200);}
}
/** Explicit approved config is mandatory, including feature switches and every TBD contract. */
export function bonusSubsidyPolicy(state:PlatformState,deps:EngineDependencies,id:string):{row:DomainRecord;payload:DomainRecord;money:FinancialPolicy} {
 const row=required(state.configs[id],'BONUS_SUBSIDY_POLICY_REQUIRED'),p=object(row.payload);validateBonusSubsidyPolicyPayload(p);
 assert(row.kind==='bonus_subsidy_policy'&&row.state==='active'&&row.environment===deps.environment&&row.simulation===state.demo&&row.revoked_at===null&&str(row,'effective_at')<=deps.now()&&str(row,'expires_at')>deps.now()&&digest(p)===row.payload_digest,'BONUS_SUBSIDY_POLICY_UNAPPROVED',503);
 assert(p.schema==='bonus-subsidy/v1'&&p.version===row.version&&typeof p.issue_enabled==='boolean'&&typeof p.conversion_enabled==='boolean'&&typeof p.subsidy_enabled==='boolean'&&['native_subtract','measured_unused','disabled'].includes(String(p.expiry_mode)),'BONUS_SUBSIDY_POLICY_INCOMPLETE',503);
 for(const key of ['native_instance','native_epoch','native_actor_ref','credential_version_ref'])text(p[key],200);
 assert(sha.test(str(p,'native_contract_digest')),'BONUS_SUBSIDY_POLICY_INCOMPLETE',503);
 currentApprovals(state,deps,strings(row.approval_ids),'bonus_subsidy_policy',id,str(row,'payload_digest'),str(row,'created_by'),[]);
 const contract=proof(state,deps,str(row,'evidence_id'),'bonus_subsidy_policy_contract',id,str(row,'payload_digest'));
 assert(contract.config_id===id&&contract.version===row.version&&contract.policy_digest===row.payload_digest,'BONUS_SUBSIDY_POLICY_SOURCE_MISMATCH',403);
 if(p.issue_dispatch_protocol!==undefined){const bridge=object(contract.native_balance_add_contract);assert(contract.issue_dispatch_protocol===BONUS_ISSUE_DISPATCH_PROTOCOL&&bridge.protocol===BONUS_ISSUE_DISPATCH_PROTOCOL&&bridge.classification==='platform_promotion_only'&&bridge.native_bucket==='shared_execution_balance'&&bridge.affiliate_side_effects==='reviewed'&&bridge.original_ack_scope==='transport_response_only'&&digest(bridge)===p.native_contract_digest,'BONUS_ISSUE_DISPATCH_CONTRACT_REQUIRED',403);}
 return {row,payload:p,money:financialPolicy(state,deps,str(p,'financial_policy_id'))};
}
function configFor(state:PlatformState,deps:EngineDependencies,row:DomainRecord){const policy=bonusSubsidyPolicy(state,deps,str(row,'config_id'));assert(policy.row.payload_digest===row.config_digest&&policy.row.version===row.config_version,'BONUS_SUBSIDY_POLICY_CHANGED',409);return policy;}
function consumer(state:PlatformState,id:string,p:DomainRecord):DomainRecord {
 const con=required(state.consumers[id]);currentUser(state,str(con,'user_id'));
 assert(con.status==='ready'&&con.barrier!==true&&con.native_instance===p.native_instance&&con.native_epoch===p.native_epoch&&typeof(con.native_user_id??con.native_user_ref)==='string','BONUS_CONSUMER_NATIVE_MAPPING_REQUIRED',503);return con;
}
function exactNative(p:FinancialPolicy,amount:string):DomainRecord {const native=moneyToNative(p,amount);assert(native.money_remainder==='0'&&native.native_remainder==='0'&&new D(str(native,'native_amount')).gt(0),'BONUS_EXACT_NATIVE_CONVERSION_REQUIRED',422);return native;}
function noEvidenceReuse(state:PlatformState,id:string,field:string,except?:string):void {
 assert(!Object.entries(state.bonusGrants).some(([key,r])=>key!==except&&r[field]===id)&&!Object.entries(state.subsidyBudgets).some(([key,r])=>key!==except&&r[field]===id)&&!Object.entries(state.subsidyExpenses).some(([key,r])=>key!==except&&r[field]===id),'BONUS_SUBSIDY_SOURCE_ALREADY_USED');
}
function nativeIntent(state:PlatformState,deps:EngineDependencies,grant:DomainRecord,id:string,kind:BonusNativeIntent['kind'],amount:string):BonusNativeIntent {
 const {payload,money}=configFor(state,deps,grant),con=consumer(state,str(grant,'consumer_id'),payload),p=financialPolicy(state,deps,str(grant,'current_policy_id')),n=exactNative(p,amount);
 if(grant.converted!==true)assert(p.id===grant.policy_id&&p.version===grant.policy_version&&p.digest===grant.policy_digest,'BONUS_POLICY_VERSION_CHANGED');
 assert(p.currency===money.currency,'BONUS_CURRENCY_MISMATCH');
 return {kind,...(kind==='native_bonus_issue'&&payload.issue_dispatch_protocol===BONUS_ISSUE_DISPATCH_PROTOCOL?{dispatch_protocol:BONUS_ISSUE_DISPATCH_PROTOCOL}:{}),command_id:id,grant_id:str(grant,'grant_id'),consumer_id:str(grant,'consumer_id'),native_instance:str(payload,'native_instance'),native_epoch:str(payload,'native_epoch'),native_user_ref:String(con.native_user_id??con.native_user_ref),native_actor_ref:str(payload,'native_actor_ref'),native_contract_digest:str(payload,'native_contract_digest'),credential_version_ref:str(payload,'credential_version_ref'),policy_id:p.id,policy_version:p.version,policy_digest:p.digest,currency_config_id:p.currency,monetary_scale_version_id:p.scaleVersion,amount,native_amount:str(n,'native_amount'),native_unit:p.nativeUnit,idempotency_key:'bonus/'+id,config_id:str(grant,'config_id'),config_digest:str(grant,'config_digest'),config_version:str(grant,'config_version')};
}
function grantProofs(state:PlatformState,deps:EngineDependencies,grant:DomainRecord):void {
 const {payload}=configFor(state,deps,grant),ns={instance:str(payload,'native_instance'),epoch:str(payload,'native_epoch')};consumer(state,str(grant,'consumer_id'),payload);
 const source=proof(state,deps,str(grant,'source_evidence_id'),'bonus_grant_source',str(grant,'grant_id'),str(grant,'request_digest'),ns),budget=proof(state,deps,str(grant,'budget_evidence_id'),'promotion_budget',str(grant,'grant_id'),str(grant,'request_digest'));
 for(const fact of [source,budget])assert(fact.grant_id===grant.grant_id&&fact.consumer_id===grant.consumer_id&&fact.amount===grant.amount&&fact.config_id===grant.config_id&&fact.config_version===grant.config_version&&fact.policy_id===grant.policy_id&&fact.policy_digest===grant.policy_digest&&fact.expires_at===grant.expires_at,'BONUS_GRANT_SOURCE_MISMATCH');
 assert(source.source_kind==='promotion'&&source.nonrefundable===true&&source.earning_eligible===false&&budget.funding_kind==='platform_promotion_budget'&&budget.customer_paid_base===false&&budget.reservation_ref&&budget.independent_treasury_ref,'BONUS_PROMOTION_BUDGET_REQUIRED',403);
 const s=state.evidenceRecords[str(grant,'source_evidence_id')]!,b=state.evidenceRecords[str(grant,'budget_evidence_id')]!;assert(s.issuer_id!==b.issuer_id&&s.source_ref!==b.source_ref,'BONUS_INDEPENDENT_BUDGET_PROOF_REQUIRED',403);
 assert(!Object.values(state.bonusGrants).some(g=>g.grant_id!==grant.grant_id&&g.budget_reservation_ref===budget.reservation_ref),'BONUS_BUDGET_RESERVATION_ALREADY_USED');
}
export function bonusRequestDigest(state:PlatformState,deps:EngineDependencies,c:Extract<BonusSubsidyCommand,{kind:'bonus_request'}>):string {
 const p=bonusSubsidyPolicy(state,deps,c.configId),amount=positive(c.amount,p.money.ledgerScale);
 return digest({grant_id:c.grantId,consumer_id:c.consumerId,requester_id:c.requesterId,config_id:c.configId,config_digest:p.row.payload_digest,config_version:p.row.version,policy_id:p.money.id,policy_version:p.money.version,policy_digest:p.money.digest,amount,expires_at:utc(c.expiresAt)});
}
function emitCommand(state:PlatformState,deps:EngineDependencies,grant:DomainRecord,c:BonusSubsidyCommand,intent:BonusNativeIntent,approvals:string[],facts:string[]):DomainRecord {
 assert(!state.bonusCommands[intent.command_id]&&!state.operations[intent.command_id],'BONUS_COMMAND_ID_CONFLICT');
 const kind=intent.kind==='native_bonus_issue'?'bonus_issue':intent.kind==='native_bonus_expire'?'bonus_expiry':'bonus_conversion';
 currentApprovals(state,deps,approvals,kind,intent.command_id,digest(intent),str(grant,'requested_by'),[str(grant,'user_id')]);
 const row:DomainRecord={command_id:intent.command_id,grant_id:grant.grant_id!,kind:intent.kind,intent:json(intent),intent_digest:digest(intent),approval_ids:clone(approvals),evidence_ids:facts,status:'claimed',effect_state:'unknown',remote_effect:'may_have_sent',send_fence:'1',claim_event_id:c.eventId,created_at:deps.now(),updated_at:deps.now(),revision:'1',simulation:state.demo};
 if(intent.kind==='native_bonus_issue'&&intent.dispatch_protocol===BONUS_ISSUE_DISPATCH_PROTOCOL)row.dispatch_admission='available';
 if(intent.kind!=='native_bonus_issue'){const lot=required(state.fundingLots[str(grant,'lot_id')]);lot.state='held';bump(lot);assert(digest(lot)===intent.lot_snapshot_digest,'BONUS_UNUSED_SNAPSHOT_CHANGED');}
 state.bonusCommands[intent.command_id]=row;grant.status=kind==='bonus_issue'?'issuing':kind==='bonus_expiry'?'expiring':'converting';grant.pending_command_id=intent.command_id;bump(grant);return clone(row);
}
function currentCommandApprovals(state:PlatformState,deps:EngineDependencies,row:DomainRecord):void {
 const grant=required(state.bonusGrants[str(row,'grant_id')]),kind=row.kind==='native_bonus_issue'?'bonus_issue':row.kind==='native_bonus_expire'?'bonus_expiry':'bonus_conversion';
 currentApprovals(state,deps,strings(row.approval_ids),kind,str(row,'command_id'),str(row,'intent_digest'),str(grant,'requested_by'),[str(grant,'user_id')]);
}
/** Rebuild current ISSUE authority without changing statuses, lots, approvals or financial state. */
export function bonusIssueDispatchPlan(state:PlatformState,deps:EngineDependencies,commandId:string,options:{allowReserved?:boolean;admissionId?:string;writerInstanceId?:string}={}):Readonly<BonusNativeIntent> {
 dep(state,deps);text(commandId,200);
 const row=required(state.bonusCommands[commandId],'BONUS_ORIGINAL_COMMAND_REQUIRED'),intent=object(row.intent),grant=required(state.bonusGrants[str(row,'grant_id')]);
 assert(row.command_id===commandId&&row.kind==='native_bonus_issue'&&intent.kind==='native_bonus_issue'&&intent.dispatch_protocol===BONUS_ISSUE_DISPATCH_PROTOCOL&&row.status==='claimed'&&row.effect_state==='unknown'&&row.remote_effect==='may_have_sent'&&row.send_fence==='1'&&digest(intent)===row.intent_digest,'BONUS_ISSUE_DISPATCH_NOT_AVAILABLE');
 if(row.dispatch_admission==='reserved'){
  assert(options.allowReserved===true&&typeof options.admissionId==='string'&&uuid.test(options.admissionId)&&typeof options.writerInstanceId==='string'&&options.writerInstanceId.length>0&&row.dispatch_admission_id===options.admissionId&&row.writer_instance_id===options.writerInstanceId&&utc(row.reserved_at)<=deps.now(),'BONUS_ISSUE_DISPATCH_RESERVATION_MISMATCH');
 }else assert(row.dispatch_admission==='available'&&row.dispatch_admission_id===undefined&&row.writer_instance_id===undefined&&row.reserved_at===undefined,'BONUS_ISSUE_DISPATCH_NOT_AVAILABLE');
 assert(grant.grant_id===row.grant_id&&grant.status==='issuing'&&grant.pending_command_id===commandId&&!grant.lot_id&&grant.converted===false&&grant.current_policy_id===grant.policy_id&&utc(grant.expires_at)>deps.now(),'BONUS_GRANT_NOT_ISSUABLE');
 currentUser(state,str(grant,'requested_by'));
 const {payload,money}=configFor(state,deps,grant),con=consumer(state,str(grant,'consumer_id'),payload),owner=required(state.users[str(grant,'user_id')]);
 assert(payload.issue_enabled===true&&payload.issue_dispatch_protocol===BONUS_ISSUE_DISPATCH_PROTOCOL&&new D(positive(grant.amount,money.ledgerScale)).lte(positive(payload.max_grant_amount,money.ledgerScale)),'BONUS_ISSUE_DISPATCH_POLICY_REQUIRED',503);
 assert(con.environment===deps.environment&&con.user_id===grant.user_id&&con.currency_policy_id===grant.current_policy_id,'BONUS_CONSUMER_OWNER_CHANGED',403);
 assert(state.financialPolicies[str(grant,'current_policy_id')]?.state==='active','FINANCIAL_POLICY_UNAPPROVED',503);
 const requester=required(state.users[str(grant,'requested_by')]),targets=[commandId,str(grant,'grant_id'),str(grant,'consumer_id'),str(grant,'user_id'),str(grant,'requested_by')];
 assert([row,grant,con,owner,requester].map(object).every(r=>r.risk_hold!==true&&r.manual_hold!==true&&r.payout_hold!==true&&r.barrier!==true)&&!Object.values(state.risks).some(r=>targets.includes(String(r.target_id))&&r.status!=='resolved'),'RISK_HOLD',403);
 assert(!Object.values(state.reconciliationCases).some(r=>targets.includes(String(r.subject_id))&&r.status!=='resolved'),'RECONCILIATION_HOLD',403);
 grantProofs(state,deps,grant);currentCommandApprovals(state,deps,row);
 const rebuilt=nativeIntent(state,deps,grant,commandId,'native_bonus_issue',str(grant,'amount'));
 for(const key of ['native_instance','native_epoch','native_user_ref','native_actor_ref','credential_version_ref','native_unit'])text(rebuilt[key],200);
 assert(rebuilt.dispatch_protocol===BONUS_ISSUE_DISPATCH_PROTOCOL&&digest(rebuilt)===row.intent_digest&&intent.idempotency_key==='bonus/'+commandId&&!state.operations[commandId]&&!Object.entries(state.bonusCommands).some(([id,r])=>id!==commandId&&object(r.intent).idempotency_key===intent.idempotency_key),'BONUS_ISSUE_DISPATCH_INTENT_CHANGED');
 return Object.freeze(clone(rebuilt));
}
/** Only fresh explicit ISSUE commands can acquire the permanent single-send reservation. */
export function validateBonusIssueDispatch(state:PlatformState,deps:EngineDependencies,commandId:string):Readonly<BonusNativeIntent> {return bonusIssueDispatchPlan(state,deps,commandId);}
function drainProof(state:PlatformState,deps:EngineDependencies,grant:DomainRecord,id:string):DomainRecord {
 const {payload}=configFor(state,deps,grant),p=proof(state,deps,id,'bonus_stop_drain',str(grant,'grant_id'),undefined,{instance:str(payload,'native_instance'),epoch:str(payload,'native_epoch')});
 const lot=required(state.fundingLots[str(grant,'lot_id')]);
 assert(p.grant_id===grant.grant_id&&p.consumer_id===grant.consumer_id&&p.lot_id===lot.lot_id&&p.stop_confirmed===true&&p.inflight_count==='0'&&p.coverage==='complete'&&utc(p.drained_at)<=deps.now()&&p.unused_amount===lot.remaining&&p.policy_id===lot.policy_id&&p.consumed_amount===lot.consumed,'BONUS_VERIFIED_STOP_DRAIN_REQUIRED');
 return p;
}
function lotsafe(lot:DomainRecord):void {assert(lot.source_kind==='bonus'&&lot.refundable===false&&lot.earning_eligible===false&&lot.refund_reserved==='0'&&lot.refunded==='0'&&new D(str(lot,'initial')).eq(add(str(lot,'consumed'),str(lot,'expired'),str(lot,'remaining'))),'BONUS_LOT_PROVENANCE_INVALID');}
function journalDeps(deps:EngineDependencies,eventId:string):EngineDependencies {let n=0;return {...deps,id:()=>digest({event:eventId,ordinal:n++}).slice(7,39)};}
function applyBonus(state:PlatformState,deps:EngineDependencies,c:Extract<BonusSubsidyCommand,{kind:'bonus_apply'}>):DomainRecord {
 const row=required(state.bonusCommands[c.commandId]),grant=required(state.bonusGrants[str(row,'grant_id')]),intent=object(row.intent);
 assert(['claimed','held'].includes(str(row,'status'))&&row.effect_state==='unknown'&&row.send_fence==='1'&&digest(intent)===row.intent_digest&&grant.pending_command_id===c.commandId,'BONUS_ORIGINAL_COMMAND_REQUIRED');
 configFor(state,deps,grant);currentCommandApprovals(state,deps,row);grantProofs(state,deps,grant);
 const kind=str(row,'kind') as BonusNativeIntent['kind'],measured=kind==='native_bonus_expire'&&intent.expiry_mode==='measured_unused',fact=proof(state,deps,c.evidenceId,measured?'bonus_measured_unused_expiry':nativeKinds[kind],c.commandId,str(row,'intent_digest'),{instance:str(intent,'native_instance'),epoch:str(intent,'native_epoch')});
 assert(fact.conclusion==='applied'&&fact.proof_scope==='original_operation'&&text(fact.native_operation_ref,300)&&fact.command_id===c.commandId&&digest(object(fact.intent))===row.intent_digest,'BONUS_ORIGINAL_NATIVE_EFFECT_REQUIRED');
 const e=state.evidenceRecords[c.evidenceId]!;assert(e.verification_method==='provider_signature'||e.verification_method==='native_http_verifier','BONUS_ORIGINAL_NATIVE_EFFECT_REQUIRED',403);
 if(intent.dispatch_protocol===BONUS_ISSUE_DISPATCH_PROTOCOL)assert(kind==='native_bonus_issue'&&row.dispatch_admission==='reserved'&&fact.effect_scope==='balance_add_http_ack'&&fact.native_bonus_bucket===false&&sha.test(str(fact,'request_digest'))&&sha.test(str(fact,'response_digest'))&&fact.admission_id===row.dispatch_admission_id&&fact.writer_instance_id===row.writer_instance_id&&fact.native_operation_ref==='native-http-operation:'+digest({native_actor_ref:intent.native_actor_ref,idempotency_key:intent.idempotency_key,request_digest:fact.request_digest,response_digest:fact.response_digest}).slice(7),'BONUS_ORIGINAL_HTTP_ACK_REQUIRED',403);
 assert(!Object.values(state.bonusCommands).some(x=>x.command_id!==c.commandId&&(x.effect_evidence_id===c.evidenceId||x.native_effect_key===digest({instance:intent.native_instance,epoch:intent.native_epoch,ref:fact.native_operation_ref}))),'BONUS_NATIVE_EFFECT_ALREADY_USED');
 const p=financialPolicy(state,deps,str(intent,'policy_id')),amount=str(intent,'amount'),jd=journalDeps(deps,c.eventId);
 assert(p.digest===intent.policy_digest&&p.version===intent.policy_version,'BONUS_POLICY_VERSION_CHANGED');
 if(kind==='native_bonus_issue'){
  assert(!grant.lot_id&&grant.status==='issuing'&&utc(grant.expires_at)>deps.now(),'BONUS_GRANT_ALREADY_ISSUED_OR_EXPIRED');
  const lotId='bonus-lot/'+str(grant,'grant_id');assert(!state.fundingLots[lotId],'BONUS_LOT_ID_CONFLICT');
  const j=postJournal(state,{businessKey:'bonus/issue/'+grant.grant_id,kind:'bonus_issue',currency:p.currency,sourceId:c.commandId,policyId:p.id,evidenceIds:[c.evidenceId,str(grant,'source_evidence_id'),str(grant,'budget_evidence_id')],approvalIds:strings(row.approval_ids),simulation:state.demo,lines:[{owner:'platform',account:'promotion_expense',normal:'debit',side:'debit',amount},{owner:str(grant,'consumer_id'),account:'prepaid_bonus',normal:'credit',side:'credit',amount,nonnegative:true}]},jd);
  state.fundingLots[lotId]={lot_id:lotId,consumer_id:grant.consumer_id!,source_kind:'bonus',source_ref:grant.grant_id!,grant_id:grant.grant_id!,policy_id:p.id,policy_version:p.version,initial:amount,consumed:'0',refund_reserved:'0',refunded:'0',expired:'0',remaining:amount,state:'active',refundable:false,earning_eligible:false,credit_evidence_id:c.evidenceId,available_from:deps.now(),expires_at:grant.expires_at!,revision:'1',simulation:state.demo};
  grant.lot_id=lotId;grant.status='active';grant.issue_journal_id=j.journal_id!;grant.issue_evidence_id=c.evidenceId;
 }else{
  const lot=required(state.fundingLots[str(grant,'lot_id')]);lotsafe(lot);const drain=drainProof(state,deps,grant,str(intent,'drain_evidence_id'));
  assert(lot.remaining===amount&&digest(lot)===intent.lot_snapshot_digest&&drain.unused_amount===amount,'BONUS_UNUSED_SNAPSHOT_CHANGED');
  if(kind==='native_bonus_expire'){
   assert(utc(grant.expires_at)<=deps.now(),'BONUS_NOT_EXPIRED');
   if(measured)assert(fact.contract_digest===intent.measured_unused_contract_digest&&fact.liability_released===true&&fact.reissue_forbidden===true&&fact.unused_amount===amount&&fact.drain_evidence_id===intent.drain_evidence_id,'BONUS_MEASURED_EXPIRY_CONTRACT_REQUIRED');
   const j=postJournal(state,{businessKey:'bonus/expiry/'+c.commandId,kind:'bonus_expiry',currency:p.currency,sourceId:c.commandId,policyId:p.id,evidenceIds:[c.evidenceId,str(intent,'drain_evidence_id')],approvalIds:strings(row.approval_ids),simulation:state.demo,lines:[{owner:str(grant,'consumer_id'),account:'prepaid_bonus',normal:'credit',side:'debit',amount,nonnegative:true},{owner:'platform',account:'promotion_expiry_recovery',normal:'credit',side:'credit',amount}]},jd);
   lot.remaining='0';lot.expired=add(str(lot,'expired'),amount);lot.state='closed';grant.status='expired';grant.expiry_journal_id=j.journal_id!;
  }else{
   const destination=financialPolicy(state,deps,str(intent,'destination_policy_id'));assert(destination.version===intent.destination_policy_version&&destination.digest===intent.destination_policy_digest&&lot.policy_id===intent.policy_id,'BONUS_CONVERSION_VERSION_MISMATCH');
   // A conversion moves the SAME provenance lot; no second issue, no amount/base increase, no cash/refund path.
   assert(intent.destination_amount===amount&&destination.currency===p.currency&&grant.converted!==true&&utc(grant.expires_at)>deps.now(),'BONUS_CONVERSION_CANNOT_REISSUE');
   lot.state='active';lot.policy_id=destination.id;lot.policy_version=destination.version;lot.conversion_evidence_id=c.evidenceId;grant.current_policy_id=destination.id;grant.converted=true;grant.status='active';
  }
  bump(lot);lotsafe(lot);
 }
 row.status='succeeded';row.effect_state='confirmed';row.remote_effect='confirmed_applied';row.effect_evidence_id=c.evidenceId;row.native_effect_key=digest({instance:intent.native_instance,epoch:intent.native_epoch,ref:fact.native_operation_ref});row.updated_at=deps.now();bump(row);grant.pending_command_id=null;bump(grant);return clone(row);
}
function budgetSource(state:PlatformState,deps:EngineDependencies,row:DomainRecord):void {
 const p=proof(state,deps,str(row,'source_evidence_id'),'platform_subsidy_treasury',str(row,'budget_id'),str(row,'request_digest'));
 assert(p.budget_id===row.budget_id&&p.amount===row.total&&p.policy_id===row.policy_id&&p.policy_digest===row.policy_digest&&p.config_id===row.config_id&&p.config_version===row.config_version&&p.funding_kind==='platform_treasury_budget'&&p.customer_paid_base===false&&p.treasury_reservation_ref===row.treasury_reservation_ref&&text(p.independent_treasury_ref,300),'SUBSIDY_INDEPENDENT_TREASURY_REQUIRED');
 assert(!Object.values(state.subsidyBudgets).some(b=>b.budget_id!==row.budget_id&&b.treasury_reservation_ref===row.treasury_reservation_ref),'SUBSIDY_TREASURY_RESERVATION_ALREADY_USED');
}
function budgetApprovals(state:PlatformState,deps:EngineDependencies,b:DomainRecord):void {currentApprovals(state,deps,strings(b.approval_ids),'subsidy_budget',str(b,'budget_id'),str(b,'request_digest'),str(b,'requested_by'),[]);}
export function assertSubsidyBudgetConservation(state:PlatformState,budgetId:string):void {
 const b=required(state.subsidyBudgets[budgetId]),expenses=Object.values(state.subsidyExpenses).filter(e=>e.budget_id===budgetId),reserved=add(...expenses.filter(e=>['reserved','held'].includes(String(e.status))).map(e=>str(e,'amount'))),spent=add(...expenses.filter(e=>e.status==='spent').map(e=>str(e,'amount')));
 assert(new D(str(b,'total')).eq(add(str(b,'available'),str(b,'reserved'),str(b,'spent')))&&b.reserved===reserved&&b.spent===spent&&[b.available,b.reserved,b.spent].every(v=>new D(decimal(v)).gte(0)),'SUBSIDY_BUDGET_CONSERVATION');
}
function qualifiedExpense(state:PlatformState,deps:EngineDependencies,e:DomainRecord):void {
 const b=required(state.subsidyBudgets[str(e,'budget_id')]);const {payload}=configFor(state,deps,b);assert(payload.subsidy_enabled===true&&payload.subsidy_qualification==='normal_successful_attempt','SUBSIDY_POLICY_REQUIRED',503);budgetSource(state,deps,b);budgetApprovals(state,deps,b);
 const attempt=required(state.attempts[str(e,'attempt_id')]),request=required(state.logicalRequests[str(attempt,'logical_request_id')]),epoch=required(state.bindingEpochs[str(attempt,'resource_id')+'/'+str(attempt,'binding_epoch')]),supplier=required(state.suppliers[str(attempt,'supplier_id')]);
 assertNormalRevenueAttempt(state,deps,str(e,'attempt_id'));assertCurrentFinancialRisk(state,str(attempt,'supplier_id'));
 const con=required(state.consumers[str(request,'consumer_id')]);
 assert(supplier.user_id!==con.user_id&&attempt.supplier_id===epoch.supplier_id&&attempt.ownership_version_id===epoch.ownership_version_id&&e.supplier_id===attempt.supplier_id,'SUBSIDY_SELF_SUPPLY_FORBIDDEN',403);
 const permit=proof(state,deps,str(attempt,'eligibility_evidence_id'),'supply_eligibility',str(attempt,'resource_id')),relation=proof(state,deps,str(attempt,'related_party_evidence_id'),'related_party_clearance',str(request,'consumer_id'));
 assert(permit.binding_epoch===attempt.binding_epoch&&permit.ownership_version_id===epoch.ownership_version_id&&permit.supplier_id===attempt.supplier_id&&permit.authorization==='commercial_included'&&str(permit,'valid_from')<=str(attempt,'started_at')&&str(permit,'valid_until')>str(attempt,'completed_at')&&relation.request_id===attempt.logical_request_id&&relation.supplier_id===attempt.supplier_id&&relation.classification==='clear','SUBSIDY_HISTORICAL_QUALIFICATION_REQUIRED',403);
 const p=proof(state,deps,str(e,'source_evidence_id'),'platform_subsidy_expense',str(e,'expense_id'),str(e,'request_digest'));
 assert(p.expense_id===e.expense_id&&p.budget_id===e.budget_id&&p.attempt_id===e.attempt_id&&p.supplier_id===e.supplier_id&&p.amount===e.amount&&p.policy_id===b.policy_id&&p.policy_digest===b.policy_digest&&p.customer_paid_base==='0'&&p.normal_earning_base==='0'&&p.payout_eligibility_bypass===false&&p.eligibility_evidence_id===attempt.eligibility_evidence_id&&p.related_party_evidence_id===attempt.related_party_evidence_id,'SUBSIDY_SEPARATE_EXPENSE_SOURCE_REQUIRED',403);
 assert(state.evidenceRecords[str(e,'source_evidence_id')]!.issuer_id!==state.evidenceRecords[str(b,'source_evidence_id')]!.issuer_id,'SUBSIDY_INDEPENDENT_SOURCE_REQUIRED',403);
}
export function subsidyBudgetRequestDigest(state:PlatformState,deps:EngineDependencies,c:Extract<BonusSubsidyCommand,{kind:'subsidy_budget_request'}>):string {const p=bonusSubsidyPolicy(state,deps,c.configId);return digest({budget_id:c.budgetId,requester_id:c.requesterId,config_id:c.configId,config_digest:p.row.payload_digest,config_version:p.row.version,policy_id:p.money.id,policy_digest:p.money.digest,amount:positive(c.amount,p.money.ledgerScale)});}
export function subsidyExpenseRequestDigest(state:PlatformState,c:Extract<BonusSubsidyCommand,{kind:'subsidy_expense_request'}>):string {const b=required(state.subsidyBudgets[c.budgetId]),a=required(state.attempts[c.attemptId]);return digest({expense_id:c.expenseId,budget_id:c.budgetId,attempt_id:c.attemptId,supplier_id:a.supplier_id,requester_id:c.requesterId,amount:positive(c.amount),policy_id:b.policy_id,policy_digest:b.policy_digest,config_digest:b.config_digest});}
/** Read-only exact typed original intent for independent review; NOT a claim or execution authorization. */
export function previewBonusNativeIntent(state:PlatformState,deps:EngineDependencies,c:Extract<BonusSubsidyCommand,{kind:'bonus_issue_claim'|'bonus_expiry_claim'|'bonus_conversion_claim'}>):BonusNativeIntent {
 if(c.kind==='bonus_issue_claim'){const g=required(state.bonusGrants[c.grantId]);assert(g.status==='requested'&&!g.lot_id&&!g.pending_command_id&&utc(g.expires_at)>deps.now(),'BONUS_GRANT_NOT_ISSUABLE');grantProofs(state,deps,g);return nativeIntent(state,deps,g,c.commandId,'native_bonus_issue',str(g,'amount'));}
  const g=required(state.bonusGrants[c.grantId]),{payload}=configFor(state,deps,g),lot=required(state.fundingLots[str(g,'lot_id')]);assert(g.status==='active'&&!g.pending_command_id,'BONUS_GRANT_NOT_ACTIVE');lotsafe(lot);const d=drainProof(state,deps,g,c.drainEvidenceId),amount=positive(lot.remaining);const expiry=c.kind==='bonus_expiry_claim',intent=nativeIntent(state,deps,g,c.commandId,expiry?'native_bonus_expire':'native_bonus_convert',amount);
  intent.drain_evidence_id=c.drainEvidenceId;const heldLot=clone(lot);heldLot.state='held';bump(heldLot);intent.lot_snapshot_digest=digest(heldLot);
  if(expiry){assert(utc(g.expires_at)<=deps.now()&&c.unusedAmount===amount&&payload.expiry_mode!=='disabled','BONUS_EXPIRY_POLICY_REQUIRED');intent.expiry_mode=payload.expiry_mode!;if(payload.expiry_mode==='measured_unused'){assert(sha.test(str(payload,'measured_unused_contract_digest')),'BONUS_MEASURED_EXPIRY_CONTRACT_REQUIRED',503);intent.measured_unused_contract_digest=payload.measured_unused_contract_digest!;}}
  else {assert(payload.conversion_enabled===true&&g.converted!==true&&utc(g.expires_at)>deps.now(),'BONUS_CONVERSION_CANNOT_REISSUE');const p=financialPolicy(state,deps,str(g,'current_policy_id')),destination=financialPolicy(state,deps,c.destinationPolicyId),pairs=payload.conversion_pairs;assert(Array.isArray(pairs),'BONUS_CONVERSION_POLICY_REQUIRED',503);const pair=pairs.map(object).find(r=>r.source_policy_id===p.id&&r.source_policy_version===p.version&&r.destination_policy_id===destination.id&&r.destination_policy_version===destination.version);assert(pair&&pair.ratio==='1'&&destination.id!==p.id&&destination.currency===p.currency&&pair.contract_digest===intent.native_contract_digest,'BONUS_EXACT_CONVERSION_PAIR_REQUIRED',503);const native=exactNative(destination,amount);Object.assign(intent,{destination_policy_id:destination.id,destination_policy_version:destination.version,destination_policy_digest:destination.digest,destination_currency_config_id:destination.currency,destination_monetary_scale_version_id:destination.scaleVersion,destination_amount:amount,destination_native_amount:native.native_amount!,destination_native_unit:native.native_unit!});}
  assert(d.unused_amount===amount,'BONUS_UNUSED_SNAPSHOT_CHANGED');return intent;
}
/** Pure one-purpose transition dispatcher: no I/O, no arbitrary journal/after-state, no retry/send loop. */
function transition(state:PlatformState,deps:EngineDependencies,c:BonusSubsidyCommand):DomainRecord {
 switch(c.kind){
 case 'bonus_request':{
  assert(!state.bonusGrants[c.grantId],'BONUS_GRANT_ID_CONFLICT');currentUser(state,c.requesterId);const {row:cfg,payload,money}=bonusSubsidyPolicy(state,deps,c.configId),con=consumer(state,c.consumerId,payload),amount=positive(c.amount,money.ledgerScale),expires=utc(c.expiresAt);assert(payload.issue_enabled===true&&expires>deps.now()&&new D(amount).lte(positive(payload.max_grant_amount,money.ledgerScale)),'BONUS_ISSUE_POLICY_REQUIRED',503);exactNative(money,amount);
  noEvidenceReuse(state,c.sourceEvidenceId,'source_evidence_id');noEvidenceReuse(state,c.budgetEvidenceId,'budget_evidence_id');
  const r:DomainRecord={grant_id:c.grantId,consumer_id:c.consumerId,user_id:con.user_id!,requested_by:c.requesterId,config_id:c.configId,config_digest:cfg.payload_digest!,config_version:cfg.version!,policy_id:money.id,policy_version:money.version,policy_digest:money.digest,current_policy_id:money.id,amount,expires_at:expires,source_evidence_id:c.sourceEvidenceId,budget_evidence_id:c.budgetEvidenceId,request_digest:bonusRequestDigest(state,deps,c),status:'requested',converted:false,created_at:deps.now(),revision:'1',simulation:state.demo};
  grantProofs(state,deps,r);r.budget_reservation_ref=object(state.evidenceRecords[c.budgetEvidenceId]!.payload).reservation_ref!;state.bonusGrants[c.grantId]=r;return clone(r);
 }
 case 'bonus_issue_claim':{
  const g=required(state.bonusGrants[c.grantId]);assert(g.status==='requested'&&!g.lot_id&&!g.pending_command_id&&utc(g.expires_at)>deps.now(),'BONUS_GRANT_NOT_ISSUABLE');grantProofs(state,deps,g);
  return emitCommand(state,deps,g,c,nativeIntent(state,deps,g,c.commandId,'native_bonus_issue',str(g,'amount')),c.approvalIds,[str(g,'source_evidence_id'),str(g,'budget_evidence_id')]);
 }
 case 'bonus_expiry_claim':case 'bonus_conversion_claim':{const g=required(state.bonusGrants[c.grantId]),intent=previewBonusNativeIntent(state,deps,c);return emitCommand(state,deps,g,c,intent,c.approvalIds,[c.drainEvidenceId]);}
 case 'bonus_dispatch_reserve':{
  assert(Object.keys(c).sort().join(',')==='admissionId,commandId,eventId,kind,writerInstanceId','BONUS_DISPATCH_INTERNAL_COMMAND_REQUIRED',422);text(c.writerInstanceId,200);assert(uuid.test(c.admissionId),'BONUS_DISPATCH_ADMISSION_ID_REQUIRED',422);
  validateBonusIssueDispatch(state,deps,c.commandId);assert(!Object.values(state.bonusCommands).some(r=>r.dispatch_admission_id===c.admissionId),'BONUS_DISPATCH_ADMISSION_ID_CONFLICT');
  const r=required(state.bonusCommands[c.commandId]);r.dispatch_admission='reserved';r.dispatch_admission_id=c.admissionId;r.writer_instance_id=c.writerInstanceId;r.reserved_at=utc(deps.now());r.updated_at=deps.now();bump(r);return clone(r);
 }
 case 'bonus_apply':return applyBonus(state,deps,c);
 case 'bonus_hold':{const r=required(state.bonusCommands[c.commandId]);assert(['claimed','held'].includes(str(r,'status'))&&r.effect_state==='unknown','BONUS_COMMAND_NOT_HOLDABLE');r.status='held';r.reason_code=text(c.reasonCode,100);r.manual_hold=true;r.updated_at=deps.now();bump(r);return clone(r);}
 case 'subsidy_budget_request':{
  assert(!state.subsidyBudgets[c.budgetId],'SUBSIDY_BUDGET_ID_CONFLICT');currentUser(state,c.requesterId);const {row:cfg,payload,money}=bonusSubsidyPolicy(state,deps,c.configId);assert(payload.subsidy_enabled===true&&payload.subsidy_qualification==='normal_successful_attempt','SUBSIDY_POLICY_REQUIRED',503);const amount=positive(c.amount,money.ledgerScale);noEvidenceReuse(state,c.sourceEvidenceId,'source_evidence_id');
  const request= subsidyBudgetRequestDigest(state,deps,c),p=proof(state,deps,c.sourceEvidenceId,'platform_subsidy_treasury',c.budgetId,request),r:DomainRecord={budget_id:c.budgetId,requested_by:c.requesterId,config_id:c.configId,config_digest:cfg.payload_digest!,config_version:cfg.version!,policy_id:money.id,policy_digest:money.digest,total:amount,available:amount,reserved:'0',spent:'0',source_evidence_id:c.sourceEvidenceId,treasury_reservation_ref:p.treasury_reservation_ref!,request_digest:request,status:'requested',approval_ids:[],created_at:deps.now(),revision:'1',simulation:state.demo};budgetSource(state,deps,r);state.subsidyBudgets[c.budgetId]=r;return clone(r);
 }
 case 'subsidy_budget_approve':{const b=required(state.subsidyBudgets[c.budgetId]);assert(b.status==='requested','SUBSIDY_BUDGET_NOT_APPROVABLE');configFor(state,deps,b);budgetSource(state,deps,b);b.approval_ids=clone(c.approvalIds);budgetApprovals(state,deps,b);b.status='active';bump(b);return clone(b);}
 case 'subsidy_expense_request':{
  assert(!state.subsidyExpenses[c.expenseId],'SUBSIDY_EXPENSE_ID_CONFLICT');currentUser(state,c.requesterId);const b=required(state.subsidyBudgets[c.budgetId]),a=required(state.attempts[c.attemptId]);assert(b.status==='active','SUBSIDY_BUDGET_INACTIVE');const {money}=configFor(state,deps,b),amount=positive(c.amount,money.ledgerScale);noEvidenceReuse(state,c.sourceEvidenceId,'source_evidence_id');
  assert(!Object.values(state.subsidyExpenses).some(e=>e.attempt_id===c.attemptId),'SUBSIDY_ATTEMPT_ALREADY_RESERVED');
  const r:DomainRecord={expense_id:c.expenseId,budget_id:c.budgetId,attempt_id:c.attemptId,supplier_id:a.supplier_id!,requested_by:c.requesterId,amount,source_evidence_id:c.sourceEvidenceId,request_digest:subsidyExpenseRequestDigest(state,c),status:'requested',approval_ids:[],reservation_key:'subsidy/'+c.expenseId,normal_earning_base:'0',customer_paid_base:'0',created_at:deps.now(),revision:'1',simulation:state.demo};qualifiedExpense(state,deps,r);state.subsidyExpenses[c.expenseId]=r;return clone(r);
 }
 case 'subsidy_expense_claim':{
  const e=required(state.subsidyExpenses[c.expenseId]),b=required(state.subsidyBudgets[str(e,'budget_id')]);assert(e.status==='requested'&&b.status==='active','SUBSIDY_EXPENSE_NOT_CLAIMABLE');qualifiedExpense(state,deps,e);const supplier=required(state.suppliers[str(e,'supplier_id')]);currentApprovals(state,deps,c.approvalIds,'subsidy_expense',c.expenseId,str(e,'request_digest'),str(e,'requested_by'),[str(supplier,'user_id')]);assert(new D(str(b,'available')).gte(str(e,'amount')),'SUBSIDY_BUDGET_EXCEEDED');e.approval_ids=clone(c.approvalIds);e.status='reserved';e.reserved_at=deps.now();e.claim_event_id=c.eventId;b.available=subtract(str(b,'available'),str(e,'amount'));b.reserved=add(str(b,'reserved'),str(e,'amount'));bump(e);bump(b);assertSubsidyBudgetConservation(state,str(b,'budget_id'));return clone(e);
 }
 case 'subsidy_expense_apply':{
  const e=required(state.subsidyExpenses[c.expenseId]),b=required(state.subsidyBudgets[str(e,'budget_id')]);assert(['reserved','held'].includes(str(e,'status'))&&b.status==='active','SUBSIDY_EXPENSE_NOT_RESERVED');qualifiedExpense(state,deps,e);const supplier=required(state.suppliers[str(e,'supplier_id')]);currentApprovals(state,deps,strings(e.approval_ids),'subsidy_expense',c.expenseId,str(e,'request_digest'),str(e,'requested_by'),[str(supplier,'user_id')]);assertSubsidyBudgetConservation(state,str(b,'budget_id'));const p=financialPolicy(state,deps,str(b,'policy_id')),amount=str(e,'amount');
  const j=postJournal(state,{businessKey:'subsidy/expense/'+c.expenseId,kind:'platform_subsidy_expense',currency:p.currency,sourceId:c.expenseId,policyId:p.id,evidenceIds:[str(e,'source_evidence_id'),str(b,'source_evidence_id'),str(state.attempts[str(e,'attempt_id')]!,'evidence_id'),str(state.attempts[str(e,'attempt_id')]!,'eligibility_evidence_id'),str(state.attempts[str(e,'attempt_id')]!,'related_party_evidence_id')],approvalIds:strings(e.approval_ids),simulation:state.demo,lines:[{owner:'platform',account:'platform_subsidy_expense',normal:'debit',side:'debit',amount},{owner:str(e,'supplier_id'),account:'subsidy_payable',normal:'credit',side:'credit',amount,nonnegative:true}]},journalDeps(deps,c.eventId));
  b.reserved=subtract(str(b,'reserved'),amount);b.spent=add(str(b,'spent'),amount);e.status='spent';e.journal_id=j.journal_id!;e.spent_at=deps.now();bump(e);bump(b);assertSubsidyBudgetConservation(state,str(b,'budget_id'));return clone(e);
 }
 case 'subsidy_expense_hold':{const e=required(state.subsidyExpenses[c.expenseId]);assert(['reserved','held'].includes(str(e,'status')),'SUBSIDY_EXPENSE_NOT_RESERVED');e.status='held';e.reason_code=text(c.reasonCode,100);e.manual_hold=true;bump(e);assertSubsidyBudgetConservation(state,str(e,'budget_id'));return clone(e);}
 }
}
export function executeBonusSubsidyCommand(state:PlatformState,deps:EngineDependencies,command:BonusSubsidyCommand):DomainRecord {
 return financialAtomic(state,s=>{dep(s,deps);text(command.eventId,200);const old=s.bonusSubsidyEvents[command.eventId];if(old){assert(old.command_digest===digest(command),'BONUS_SUBSIDY_EVENT_CONFLICT');return clone(object(old.result));}const result=transition(s,deps,clone(command)),event:BonusSubsidyEvent={event_id:command.eventId,sequence:(BigInt(Object.keys(s.bonusSubsidyEvents).length)+1n).toString(),occurred_at:utc(deps.now()),command:json(command),command_digest:digest(command),result:json(result)};s.bonusSubsidyEvents[command.eventId]=event;return result;});
}
/** Server admission wrapper: requester is authenticated and cannot be taken from public JSON. */
export function requestBonusGrant(state:PlatformState,deps:EngineDependencies,actor:Actor,c:Omit<Extract<BonusSubsidyCommand,{kind:'bonus_request'}>,'requesterId'|'kind'>):DomainRecord {assert(actor.audience==='ops','AUDIENCE_MISMATCH',403);assertPermission(state,actor,'adjustment:prepare',deps.now());return executeBonusSubsidyCommand(state,deps,{...c,kind:'bonus_request',requesterId:actor.userId});}
export const claimBonusIssue=(s:PlatformState,d:EngineDependencies,c:Omit<Extract<BonusSubsidyCommand,{kind:'bonus_issue_claim'}>,'kind'>)=>executeBonusSubsidyCommand(s,d,{...c,kind:'bonus_issue_claim'});
export const claimBonusExpiry=(s:PlatformState,d:EngineDependencies,c:Omit<Extract<BonusSubsidyCommand,{kind:'bonus_expiry_claim'}>,'kind'>)=>executeBonusSubsidyCommand(s,d,{...c,kind:'bonus_expiry_claim'});
export const claimBonusConversion=(s:PlatformState,d:EngineDependencies,c:Omit<Extract<BonusSubsidyCommand,{kind:'bonus_conversion_claim'}>,'kind'>)=>executeBonusSubsidyCommand(s,d,{...c,kind:'bonus_conversion_claim'});
export const applyBonusEffect=(s:PlatformState,d:EngineDependencies,c:Omit<Extract<BonusSubsidyCommand,{kind:'bonus_apply'}>,'kind'>)=>executeBonusSubsidyCommand(s,d,{...c,kind:'bonus_apply'});
export const holdBonusEffect=(s:PlatformState,d:EngineDependencies,c:Omit<Extract<BonusSubsidyCommand,{kind:'bonus_hold'}>,'kind'>)=>executeBonusSubsidyCommand(s,d,{...c,kind:'bonus_hold'});
export const requestSubsidyBudget=(s:PlatformState,d:EngineDependencies,c:Omit<Extract<BonusSubsidyCommand,{kind:'subsidy_budget_request'}>,'kind'>)=>executeBonusSubsidyCommand(s,d,{...c,kind:'subsidy_budget_request'});
export const approveSubsidyBudget=(s:PlatformState,d:EngineDependencies,c:Omit<Extract<BonusSubsidyCommand,{kind:'subsidy_budget_approve'}>,'kind'>)=>executeBonusSubsidyCommand(s,d,{...c,kind:'subsidy_budget_approve'});
export const requestSubsidyExpense=(s:PlatformState,d:EngineDependencies,c:Omit<Extract<BonusSubsidyCommand,{kind:'subsidy_expense_request'}>,'kind'>)=>executeBonusSubsidyCommand(s,d,{...c,kind:'subsidy_expense_request'});
export const claimSubsidyExpense=(s:PlatformState,d:EngineDependencies,c:Omit<Extract<BonusSubsidyCommand,{kind:'subsidy_expense_claim'}>,'kind'>)=>executeBonusSubsidyCommand(s,d,{...c,kind:'subsidy_expense_claim'});
export const applySubsidyExpense=(s:PlatformState,d:EngineDependencies,c:Omit<Extract<BonusSubsidyCommand,{kind:'subsidy_expense_apply'}>,'kind'>)=>executeBonusSubsidyCommand(s,d,{...c,kind:'subsidy_expense_apply'});
export const holdSubsidyExpense=(s:PlatformState,d:EngineDependencies,c:Omit<Extract<BonusSubsidyCommand,{kind:'subsidy_expense_hold'}>,'kind'>)=>executeBonusSubsidyCommand(s,d,{...c,kind:'subsidy_expense_hold'});
