import type { Actor, DomainRecord, EffectState, EngineDependencies, EngineInput, EngineResult, PlatformState } from './types.js';
import { PlatformError } from './types.js';
import { assert, digest } from './utils.js';

export interface AuditTarget { type: string; id: string; }
export interface AuditOutcome { outcome: 'accepted' | 'succeeded' | 'denied' | 'held' | 'definitively_not_applied'; code: string; effectState: EffectState; }
export interface AuditSnapshot { readonly beforeDigest: (target: AuditTarget) => string; }
export interface DeniedAuditIntent { readonly operation_id: string; readonly reason_code: string; readonly http_status: number; readonly occurred_at: string; readonly facts: Readonly<DomainRecord>; }

const targetTables: Readonly<Record<string, keyof PlatformState>> = Object.freeze({
 bonus_grant:'bonusGrants',bonus_command:'bonusCommands',subsidy_budget:'subsidyBudgets',subsidy_expense:'subsidyExpenses',
 user: 'users', consumer: 'consumers', supplier: 'suppliers', beneficiary: 'suppliers', session: 'sessions', session_collection: 'sessions', authenticator: 'authenticators',
 ceremony: 'authCeremonies', preferences: 'preferences', agreement: 'agreements', step_up: 'stepUps', key: 'keys', quote: 'quotes', payment: 'payments',
 refund: 'refunds', payout: 'payouts', payout_account: 'payoutAccounts', operation: 'operations', supply_application: 'supplyApplications',
 authorization: 'supplyAuthorizations', supply: 'supplies', resource: 'supplies', settlement: 'settlements', reserve_hold: 'reserveHolds',
 case: 'reconciliationCases', risk: 'risks', config: 'configs', control: 'gates', support: 'supportTickets', support_message: 'supportMessages',
 adjustment: 'adjustments', export: 'exports', evidence: 'evidenceRecords', approval: 'approvals', personnel_grant: 'roleGrants',
 recovery: 'recoveryCases', contact_channel: 'contactChannels', incident: 'incidents', config_artifact: 'configArtifacts',
 rounding_release: 'roundingReleases', allocation_proposal: 'allocationProposals', chargeback: 'chargebacks'
});
const objectOrEmpty = (v: unknown): Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const safeRef = (v: unknown): string | null => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/.test(v) ? v : null;
const safeCode = (v: unknown): string | null => typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_.:-]{0,119}$/.test(v) ? v : null;
const safeDigest = (v: unknown): string | null => typeof v === 'string' && /^sha256:[a-f0-9]{64}$/.test(v) ? v : null;
const key = (t: AuditTarget): string => t.type + '/' + t.id;
const refs = (v: unknown): string[] => Array.isArray(v) ? [...new Set(v.map(safeRef).filter((x): x is string => x !== null))].slice(0, 100) : [];
const ownRows = (state: PlatformState, table: keyof PlatformState): Record<string, unknown> => objectOrEmpty(state[table]);
function targetRow(state: PlatformState, target: AuditTarget): unknown {
 const table = targetTables[target.type]; if (!table) return null;
 const rows = ownRows(state, table);
 if (target.type === 'session_collection') return Object.fromEntries(Object.entries(rows).filter(([,value])=>objectOrEmpty(value).userId===target.id||objectOrEmpty(value).user_id===target.id));
 if (target.type === 'session') return (Object.hasOwn(rows,target.id)?rows[target.id]:undefined) ?? Object.values(rows).find(v => objectOrEmpty(v).sessionId === target.id) ?? null;
 return Object.hasOwn(rows,target.id)?rows[target.id]:null;
}
/** Hash a detached clone, then discard it. Neither business plaintext nor request payload enters the audit snapshot. */
function businessDigest(value: unknown): string { return digest(value === null ? null : structuredClone(value)); }

/** Capture only the command's known target IDs and queued worker subjects at mutation begin, never the whole aggregate. */
export function captureAuditSnapshot(state: PlatformState, actor: Actor | null, input: EngineInput, operationId?: string): AuditSnapshot {
 const ids = new Set<string>();
 for (const id of Object.values(input.params)) if (typeof id === 'string') ids.add(id);
 const user = actor && state.users[actor.userId];
 if (user) { ids.add(user.id); if (user.consumerId) ids.add(user.consumerId); if (user.supplierId) ids.add(user.supplierId); }
 if (actor?.sessionId) ids.add(actor.sessionId);
 const b = objectOrEmpty(input.body);
 for (const field of ['target_id', 'subject_id', 'session_id', 'ceremony_id', 'application_id', 'authorization_id', 'quote_id', 'order_id', 'payout_id', 'refund_id', 'resource_id', 'consumer_id', 'supplier_id', 'incident_id', 'scope','grant_id','budget_id','expense_id','command_id']) {
  const id = safeRef(b[field]); if (id) ids.add(id);
 }
 // Reused create targets are resolved by the same narrow business scope as their builder, not by all rows or a fabricated absent-before value.
 if (user && operationId==='createSupportTicket' && typeof b.category==='string' && typeof b.subject==='string' && typeof b.message==='string') {
  const references=Array.isArray(b.references)?b.references:[],normalized: {type:string;id:string}[]=[];
  let exact=true;
  for(const value of references){const ref=objectOrEmpty(value),id=ref.id??ref.reference_id??ref.reference,type=ref.type??ref.reference_type;if(typeof id!=='string'||typeof type!=='string'){exact=false;break;}normalized.push({type,id});}
  if(exact){const fingerprint=JSON.stringify([user.id,b.category,b.subject,b.message,normalized]);
   const prior=Object.values(state.supportTickets).find(row=>row.user_id===user.id&&row.business_fingerprint===fingerprint&&['open','awaiting_customer','escalated'].includes(String(row.status)));
   if(typeof prior?.ticket_id==='string')ids.add(prior.ticket_id);
  }
 }
 if(user && operationId==='createSupplyApplication' && typeof b.product_scope_id==='string' && typeof b.region_config_id==='string') {
  const policy=Object.values(state.configs).find(row=>row.kind==='supply_policy'&&row.state==='active'&&row.simulation!==true);
  const period=state.demo?'simulation':objectOrEmpty(policy?.payload).application_period;
  if(typeof period==='string'){const businessKey=digest({user:user.id,product:b.product_scope_id,region:b.region_config_id,period});
   const prior=Object.values(state.supplyApplications).find(row=>row.user_id===user.id&&row.business_key===businessKey);
   if(typeof prior?.application_id==='string')ids.add(prior.application_id);
  }
 }
 if(user && operationId==='beginSupplyAuthorization' && typeof b.application_id==='string' && state.supplyApplications[b.application_id]?.user_id===user.id) {
  for(const auth of Object.values(state.supplyAuthorizations))if(auth.user_id===user.id&&auth.application_id===b.application_id&&typeof auth.authorization_id==='string')ids.add(auth.authorization_id);
 }
 // Some create/update ports resolve a stable business target from an already registered receipt. Capture those IDs before the builder can mutate it.
 for (const evidenceId of [...refs(b.evidence_refs),...refs(b.evidence_id===undefined?[]:[b.evidence_id]),...refs(b.verification_evidence_id===undefined?[]:[b.verification_evidence_id]),...refs(b.source_evidence_id===undefined?[]:[b.source_evidence_id])]) {
  const evidence = state.evidenceRecords[evidenceId]; if (!evidence) continue;
  const payload = objectOrEmpty(evidence.payload);if(operationId==='executeBonusSubsidyCommand'&&typeof evidence.subject_id==='string')ids.add(evidence.subject_id);
  for (const field of ['subject_id','target_id','payout_account_id','consumer_id','supplier_id','resource_id','authorization_id','application_id','order_id','refund_id','payout_id','config_id','quote_id','proposal_id']) {
   const id = safeRef(payload[field]); if (id) ids.add(id);
  }
 }
 // Legacy worker Context has no command ID or path params. Restrict its snapshot to this owner's queued subjects.
 if (!operationId && !input.params.id && user && Object.keys(b).length === 0) for (const op of Object.values(state.operations)) {
  if (op.user_id === user.id && op.status === 'queued') { if (typeof op.subject_id === 'string') ids.add(op.subject_id); if (typeof op.operation_id === 'string') ids.add(op.operation_id); }
 }
 const digests = new Map<string, string>(), existing = new Map<string, ReadonlySet<string>>();
 for (const [type, table] of Object.entries(targetTables)) {
  const rows = ownRows(state, table), present = new Set(Object.keys(rows));
  if (type === 'session') for (const row of Object.values(rows)) if (typeof objectOrEmpty(row).sessionId === 'string') present.add(objectOrEmpty(row).sessionId as string);
  existing.set(type, present);
  for (const id of ids) { const target = { type, id }, row = targetRow(state, target); if (row !== null) digests.set(key(target), businessDigest(row)); }
 }
 return Object.freeze({ beforeDigest(target: AuditTarget): string {
  const known = digests.get(key(target)); if (known) return known;
  assert(!existing.get(target.type)?.has(target.id), 'AUDIT_TARGET_NOT_CAPTURED', 500);
  return digest(null);
 } });
}
export function auditBeforeDigest(snapshot: AuditSnapshot, target: AuditTarget): string { return snapshot.beforeDigest(target); }

/** Registry-backed business targets, not the previous audit entry and not the HTTP/client payload. */
export function commandAuditTarget(operationId: string, actor: Actor | null, input: EngineInput, result?: EngineResult): AuditTarget {
 const b = objectOrEmpty(result?.body), op = objectOrEmpty(b.operation);
 if (typeof op.subject_type === 'string' && typeof op.subject_id === 'string') return { type: op.subject_type, id: op.subject_id };
 const responseIds: [string, string][] = [['key_ref_id','key'],['quote_id','quote'],['order_id','payment'],['refund_id','refund'],['payout_id','payout'],['payout_account_id','payout_account'],['application_id','supply_application'],['authorization_id','authorization'],['resource_id','supply'],['settlement_id','settlement'],['risk_case_id','risk'],['config_id','config'],['artifact_id','config_artifact'],['ticket_id','support'],['approval_id','approval'],['grant_id','personnel_grant'],['incident_id','incident'],['export_id','export'],['ceremony_id','ceremony'],['step_up_id','step_up'],['consumer_id','consumer'],['release_id','rounding_release'],['proposal_id','allocation_proposal'],['adjustment_id','adjustment'],['case_id','case']];
 if (operationId==='beginStepUp'&&typeof b.ceremony_id==='string') return {type:'step_up',id:b.ceremony_id};
 if (operationId==='verifyStepUp') return {type:'step_up',id:typeof b.step_up_id==='string'?b.step_up_id:String(objectOrEmpty(input.body).ceremony_id??'absent')};
 if (operationId==='logout') return {type:'session',id:actor?.sessionId??'absent'};
 if (operationId==='revokeSessions'&&objectOrEmpty(input.body).target==='one') return {type:'session',id:String(objectOrEmpty(input.body).session_id??'absent')};
 if (operationId==='revokeSessions') return {type:'session_collection',id:actor?.userId??'public'};
 if(operationId==='executeBonusSubsidyCommand'){const inputBody=objectOrEmpty(input.body);if(typeof b.subject_type==='string'&&typeof b.subject_id==='string')return{type:b.subject_type,id:b.subject_id};if(typeof inputBody.grant_id==='string')return{type:'bonus_grant',id:inputBody.grant_id};if(typeof inputBody.expense_id==='string')return{type:'subsidy_expense',id:inputBody.expense_id};if(typeof inputBody.budget_id==='string')return{type:'subsidy_budget',id:inputBody.budget_id};return{type:'user',id:actor?.userId??'public'};}
 const self = ['updateProfile','getMe'].includes(operationId);
 const id = input.params.id ?? actor?.userId ?? 'public';
 if (/Preferences$/.test(operationId)) return { type:'preferences', id: actor?.userId ?? 'public' };
 if (self) return {type:'user',id:actor?.userId??'public'};
 if (operationId==='requestRefund'&&!result) return {type:'payment',id};
 const groups: [RegExp, string][] = [[/Key/,'key'],[/Quote/,'quote'],[/^demoConfirmPayment$|PaymentOrder/,'payment'],[/Refund/,'refund'],[/PayoutAccount/,'payout_account'],[/Payout/,'payout'],[/SupplyApplication/,'supply_application'],[/SupplyAuthorization/,'authorization'],[/Supply|SupplierConsumer/,'supply'],[/Settlement/,'settlement'],[/Reserve/,'reserve_hold'],[/Reconciliation/,'case'],[/Risk/,'risk'],[/ConfigArtifact/,'config_artifact'],[/Config/,'config'],[/Support|^requestRecovery$/,'support'],[/Adjustment/,'adjustment'],[/Export|exportAudit/,'export'],[/Approval/,'approval'],[/Personnel/,'personnel_grant'],[/Incident/,'incident'],[/LateCorrection/,'allocation_proposal'],[/Chargeback/,'chargeback'],[/EmergencyControl/,'control'],[/Provisioning/,'consumer']];
 const type = groups.find(([pattern])=>pattern.test(operationId))?.[1];
 if (type) { const primary = responseIds.find(([field,t])=>t===type&&typeof b[field]==='string'); return {type,id:primary?b[primary[0]] as string:type==='control'?String(objectOrEmpty(input.body).scope??id):id}; }
 for (const [field, targetType] of responseIds) if (typeof b[field]==='string') return {type:targetType,id:b[field] as string};
 return {type:'user',id:actor?.userId??'public'};
}

export function successfulAuditOutcome(result: EngineResult): AuditOutcome {
 const op = objectOrEmpty(objectOrEmpty(result.body).operation);
 if (op.status === 'definitively_not_applied') return {outcome:'definitively_not_applied',code:'DEFINITIVELY_NOT_APPLIED',effectState:'none'};
 if (op.manual_hold === true || op.status === 'result_unknown') return {outcome:'held',code:'BUSINESS_RESULT_HELD',effectState:op.effect_state==='none'?'none':'unknown'};
 return {outcome:result.status===202&&op.status!=='succeeded'?'accepted':'succeeded',code:result.status===202&&op.status!=='succeeded'?'COMMAND_ACCEPTED':'COMMAND_SUCCEEDED',effectState:op.effect_state==='confirmed'?'confirmed':op.effect_state==='unknown'?'unknown':'none'};
}
function actorFacts(state: PlatformState, actor: Actor | null): DomainRecord {
 const user = actor && state.users[actor.userId];
 // Never trust caller roles or turn an unknown asserted ID into a registered actor. Null is anonymous, not a worker.
 return user ? {actor_ref:user.id,actor_kind:'user',actor_roles:[...user.roles].sort(),actor_audience:actor!.audience} : {actor_ref:'anonymous',actor_kind:'anonymous',actor_roles:[],actor_audience:'public'};
}
function safeFacts(state: PlatformState, input: EngineInput, extra: DomainRecord): DomainRecord {
 const b = objectOrEmpty(input.body), ev = [...new Set([...refs(b.evidence_refs),...refs(extra.evidence_refs)])].filter(id=>Object.hasOwn(state.evidenceRecords,id)), approvals = [...new Set([...refs(b.approval_ids),...refs(extra.approval_ids)])].filter(id=>Object.hasOwn(state.approvals,id));
 const reason = safeCode(extra.reason_code) ?? safeCode(b.reason_code);
 return {request_id:safeRef(input.headers['x-request-id']??input.headers['X-Request-Id']),reason_code:reason,
  // Free-form comments are never retained, even when they look innocuous: an arbitrary field can contain a secret.
  comment_redacted:['comment','message','reason','human_comment'].some(f=>typeof b[f]==='string'||typeof extra[f]==='string'),
  evidence_refs:ev,approval_ids:approvals,policy_id:typeof extra.policy_id==='string'&&Object.hasOwn(state.configs,extra.policy_id)?safeRef(extra.policy_id):null,target_digest:safeDigest(extra.target_digest)??safeDigest(extra.release_digest),
  content_digest:safeDigest(extra.content_digest),...(typeof extra.secret_content_count==='number'&&Number.isSafeInteger(extra.secret_content_count)&&extra.secret_content_count>=0&&['SECRET_CONTENT_DETECTED','SECRET_CONTENT_LIMIT'].includes(String(extra.secret_content_code))?{secret_content_count:extra.secret_content_count,secret_content_code:extra.secret_content_code!}:{}),projection:safeCode(extra.projection),row_count:typeof extra.row_count==='string'&&/^[0-9]{1,12}$/.test(extra.row_count)?extra.row_count:null};
}
export function auditEventFacts(state: PlatformState, snapshot: AuditSnapshot, actor: Actor | null, input: EngineInput, now: string, action: string, target: AuditTarget, extra: DomainRecord = {}, outcome: AuditOutcome = {outcome:'accepted',code:'ACTION_ACCEPTED',effectState:'none'}, serviceActor?: string): DomainRecord {
 const identity = serviceActor ? {actor_ref:serviceActor,actor_kind:'service',actor_roles:['service_worker'],actor_audience:'internal'} : actorFacts(state,actor);
 const row = targetRow(state,target), targetId = row !== null && safeRef(target.id) ? target.id : 'opaque:' + digest(target.id).slice(7);
 return {schema_version:'anygrok.audit.v2',...identity,action,target_type:target.type,target_id:targetId,occurred_at:now,...safeFacts(state,input,extra),
  outcome:outcome.outcome,outcome_code:outcome.code,effect_state:outcome.effectState,before_digest:auditBeforeDigest(snapshot,target),after_digest:businessDigest(targetRow(state,target)),simulation:state.demo};
}
function deepFreeze<T>(value: T): T { if (value!==null&&typeof value==='object') {for(const child of Object.values(value))deepFreeze(child);Object.freeze(value);}return value; }
/** Append a detached immutable fact; legacy events are digest-anchored without treating their after_digest as business state. */
export function appendAuditEvent(state: PlatformState, deps: Pick<EngineDependencies,'id'>, facts: DomainRecord): DomainRecord {
 let previousDigest: string | null = null;
 for (const retained of state.audit) {
  if (retained.schema_version==='anygrok.audit.v2') { const {event_digest,...committed}=retained; assert(event_digest===digest(committed)&&retained.previous_event_digest===previousDigest,'AUDIT_CHAIN_CORRUPT',409); }
  previousDigest=typeof retained.event_digest==='string'?retained.event_digest:digest(retained);
 }
 for (const retained of state.audit) if (retained.schema_version==='anygrok.audit.v2'&&!Object.isFrozen(retained)) deepFreeze(retained);
 const event: DomainRecord = {...structuredClone(facts),audit_id:deps.id(),previous_event_digest:previousDigest};
 event.event_digest=digest(event);deepFreeze(event);state.audit.push(event);return event;
}
const deniedAuditIntent = Symbol('anygrok.denied-audit-intent');
/** This metadata is not persistence authority. The outer transaction must roll back before an independently replayed audit-only command. */
export function attachDeniedAuditIntent(error: PlatformError, intent: DeniedAuditIntent): void { Object.defineProperty(error,deniedAuditIntent,{value:deepFreeze(structuredClone(intent)),enumerable:false,writable:false,configurable:false}); }
export function readDeniedAuditIntent(error: unknown): Readonly<DeniedAuditIntent> | undefined { return error instanceof PlatformError ? (error as PlatformError & {[deniedAuditIntent]?:Readonly<DeniedAuditIntent>})[deniedAuditIntent] : undefined; }
