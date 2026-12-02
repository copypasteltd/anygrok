import {approvedWeeklyContext,approvedWeeklySchedule,approvedWeeklyPublication,prepareApprovedWeekly,publishApprovedWeeklySettlement,type DomainRecord,type EngineDependencies,type EngineInput,type PlatformState,type WeeklyPublishInput} from '@anygrok/domain';
import {StoreError} from './errors.js';
import {canonicalJson} from './json.js';
import {normalizedDigest} from './normalized-validation.js';
import type {TrustedEvidenceLookup,TrustedNormalizedEvidence} from './normalized-source-validation.js';
export interface WeeklyReplayProposal {kind:string;subjectId:string;actorSessionId:string|null;operationId:string|null;input:EngineInput|null;evidenceId:string|null;evidenceIds:string[];occurredAt:string;}
const text=(value:unknown):string=>typeof value==='string'?value:'';
const record=(value:unknown):DomainRecord=>value&&typeof value==='object'&&!Array.isArray(value)?value as DomainRecord:{};
const strings=(value:unknown):string[]=>Array.isArray(value)&&value.every(v=>typeof v==='string')?value as string[]:[];
function fail(reason:string):never{throw new StoreError('INVALID_STATE',reason);}
/** Lookup is the independent verified receipt registry. Aggregate verified flags never satisfy this comparison. */
export async function requireWeeklySource(state:PlatformState,evidenceId:string,environment:string,at:string,lookup:TrustedEvidenceLookup,scope?:{kind?:readonly string[];subjectId?:string;targetDigest?:string;instance?:string;epoch?:string;allowHuman?:boolean}):Promise<TrustedNormalizedEvidence>{
 const row=state.evidenceRecords[evidenceId],e=await lookup(evidenceId);
 const humanApprovalKinds=['config_review','policy_approval','settlement_review','settlement_approval','manual_approval'];
 const allowedMethods=scope?.allowHuman===true&&scope.kind&&scope.kind.length>0&&scope.kind.every(kind=>humanApprovalKinds.includes(kind))?['provider_signature','native_http_verifier','independent_reconciliation','human_attestation']:['provider_signature','native_http_verifier','independent_reconciliation'];
 if(!row||!e||e.id!==evidenceId||e.environment!==environment||e.revokedAt!==null||!allowedMethods.includes(e.method)||!/^sha256:[a-f0-9]{64}$/.test(e.rawDigest??'')||!e.sourceRef||!e.issuer||!e.targetDigest||![e.issuedAt,e.expiresAt,at].every(t=>Number.isFinite(Date.parse(t)))||e.issuedAt>at||e.expiresAt<=at||e.payloadDigest!==normalizedDigest(e.payload)||row.evidence_id!==e.id||row.status!=='verified'||row.revoked_at!==null||row.simulation!==false||row.kind!==e.kind||row.subject_id!==e.subjectId||row.environment!==e.environment||row.instance!==e.instance||row.epoch!==e.epoch||row.issuer_id!==e.issuer||row.verification_method!==e.method||row.source_ref!==e.sourceRef||row.target_digest!==e.targetDigest||row.payload_digest!==e.payloadDigest||row.issued_at!==e.issuedAt||row.expires_at!==e.expiresAt||normalizedDigest(row.payload)!==e.payloadDigest||row.source_raw_digest!==undefined&&row.source_raw_digest!==e.rawDigest||scope?.kind&&!scope.kind.includes(e.kind)||scope?.subjectId!==undefined&&e.subjectId!==scope.subjectId||scope?.targetDigest!==undefined&&e.targetDigest!==scope.targetDigest||scope?.instance!==undefined&&e.instance!==scope.instance||scope?.epoch!==undefined&&e.epoch!==scope.epoch)fail('WEEKLY_INDEPENDENT_SOURCE_REQUIRED:'+evidenceId);
 return e;
}
async function policySources(state:PlatformState,row:DomainRecord,subjectId:string,environment:string,at:string,lookup:TrustedEvidenceLookup):Promise<void>{
 const approvalIds=strings(row.approval_ids);if(!approvalIds.length)fail('WEEKLY_POLICY_APPROVAL_SOURCE_REQUIRED');
 for(const id of approvalIds){const approval=state.approvals[id];if(!approval||approval.status!=='approved'||approval.revoked_at||text(approval.expires_at)<=at||approval.subject_id!==subjectId||approval.target_digest!==row.payload_digest||approval.simulation===true)fail('WEEKLY_POLICY_APPROVAL_SOURCE_REQUIRED');
  const refs=strings(approval.evidence_refs);if(!refs.length)fail('WEEKLY_POLICY_APPROVAL_SOURCE_REQUIRED');
  for(const eid of refs)await requireWeeklySource(state,eid,environment,at,lookup,{kind:['config_review','policy_approval'],subjectId,targetDigest:text(row.payload_digest),allowHuman:true});
 }
}
async function coverageSources(state:PlatformState,coverage:DomainRecord,policy:DomainRecord,policyId:string,environment:string,at:string,lookup:TrustedEvidenceLookup):Promise<void>{
 const namespace={instance:text(policy.native_instance),epoch:text(policy.native_epoch)},e=await requireWeeklySource(state,text(coverage.evidence_id),environment,at,lookup,{...namespace,kind:['settlement_coverage'],subjectId:policyId});
 const refs=strings(e.payload.source_mapping_evidence_ids),consumers=strings(e.payload.consumer_ids);if(!refs.length||!consumers.length||new Set(refs).size!==refs.length||new Set(consumers).size!==consumers.length)fail('WEEKLY_SOURCE_MAPPING_REQUIRED');
 for(const eid of [...new Set([...refs,...consumers.map(id=>text(state.consumers[id]?.proof_evidence_id))])]){
  const proof=await requireWeeklySource(state,eid,environment,at,lookup,{...namespace,kind:['native_user_provision','native_debit_receipt']}),facts=proof.payload,consumerId=text(facts.consumer_id),consumer=state.consumers[consumerId];
  if(!consumer||!consumers.includes(consumerId)||consumer.status!=='ready'||consumer.currency_policy_id!==policyId||consumer.native_instance!==namespace.instance||consumer.native_epoch!==namespace.epoch||!Number.isFinite(Date.parse(text(consumer.observed_at)))||text(consumer.observed_at)>at||proof.kind==='native_user_provision'&&(proof.subjectId!==consumerId||facts.user_id!==consumer.user_id||facts.native_user_id!==(consumer.native_user_id??consumer.native_user_ref)||facts.role!=='user')||proof.kind==='native_debit_receipt'&&(proof.subjectId!==facts.logical_request_id||facts.native_instance!==namespace.instance||facts.native_epoch!==namespace.epoch||facts.native_user_ref!==(consumer.native_user_id??consumer.native_user_ref)||facts.conclusion!=='committed'||facts.authority!=='individual_commit'))fail('WEEKLY_SOURCE_MAPPING_REQUIRED');
 }
}
async function publicationSources(state:PlatformState,scope:ReturnType<typeof approvedWeeklyPublication>,environment:string,at:string,lookup:TrustedEvidenceLookup):Promise<void>{
 const policyId=text(scope.row.policy_id);await policySources(state,state.financialPolicies[policyId]!,policyId,environment,at,lookup);
 await coverageSources(state,scope.coverage,scope.policy.payload,policyId,environment,at,lookup);
 for(const id of scope.approvalIds){const approval=state.approvals[id]!,refs=strings(approval.evidence_refs);if(!refs.length)fail('WEEKLY_PUBLISH_APPROVAL_SOURCE_REQUIRED');
  for(const eid of refs)await requireWeeklySource(state,eid,environment,at,lookup,{kind:['settlement_review','settlement_approval','manual_approval'],subjectId:text(scope.row.settlement_id),targetDigest:text(scope.row.evidence_digest),allowHuman:true});
 }
}
/** Call only in verifier replay, with an authoritative before snapshot and its fresh current time. */
export async function replayWeeklyProposal(before:PlatformState,after:PlatformState,deps:EngineDependencies,proposal:WeeklyReplayProposal,lookup:TrustedEvidenceLookup,currentNow:string):Promise<void>{
 if(!deps.environment||before.demo||after.demo||deps.demo||!['weekly_prepare','settlement_publish'].includes(proposal.kind)||proposal.actorSessionId!==null||proposal.operationId!==null||proposal.evidenceId!==null||proposal.evidenceIds.length||!proposal.input||Object.keys(proposal.input.params).length||Object.keys(proposal.input.query).length||Object.keys(proposal.input.headers).length||canonicalJson(before)!==canonicalJson(after))fail('WEEKLY_PROPOSAL_SCOPE_REQUIRED');
 const occurred=Date.parse(proposal.occurredAt),current=Date.parse(currentNow);if(!Number.isFinite(occurred)||!Number.isFinite(current)||occurred>current||current-occurred>300000||deps.now()!==proposal.occurredAt)fail('WEEKLY_PROPOSAL_TIME_REJECTED');
 const body=record(proposal.input.body),live={...deps,now:()=>currentNow};
 if(proposal.kind==='weekly_prepare'){
  if(Object.keys(body).length!==1||body.schedule_id!==proposal.subjectId)fail('WEEKLY_PROPOSAL_SCOPE_REQUIRED');
  const frozen=approvedWeeklySchedule(before,deps,proposal.subjectId),fresh=approvedWeeklySchedule(before,live,proposal.subjectId);
  if(canonicalJson(frozen.period)!==canonicalJson(fresh.period))fail('WEEKLY_PERIOD_CHANGED');
  await policySources(before,frozen.config,proposal.subjectId,deps.environment,currentNow,lookup);await policySources(before,before.financialPolicies[frozen.policyId]!,frozen.policyId,deps.environment,currentNow,lookup);
  // Holds are replayable without claiming coverage; successful prepare requires the exact original registry proofs.
  let complete:ReturnType<typeof approvedWeeklyContext>|undefined;try{complete=approvedWeeklyContext(before,deps,proposal.subjectId);}catch{/* The same pure transition below must produce only a held alert. */}
  if(complete){approvedWeeklyContext(before,live,proposal.subjectId);await coverageSources(before,complete.coverage,complete.policy.payload,complete.policyId,deps.environment,currentNow,lookup);}
  const result=prepareApprovedWeekly(after,deps,{scheduleId:proposal.subjectId});if(result.status==='prepared'&&!complete)fail('WEEKLY_INDEPENDENT_COVERAGE_REQUIRED');return;
 }
 if(Object.keys(body).length!==3||typeof body.operation_id!=='string'||typeof body.manifest_digest!=='string'||typeof body.evidence_watermark!=='string')fail('WEEKLY_PUBLISH_ORIGINAL_OPERATION_REQUIRED');
 const input:WeeklyPublishInput={operationId:body.operation_id,manifestDigest:body.manifest_digest,evidenceWatermark:body.evidence_watermark};
 const frozen=approvedWeeklyPublication(before,deps,proposal.subjectId,input);approvedWeeklyPublication(before,live,proposal.subjectId,input);await publicationSources(before,frozen,deps.environment,currentNow,lookup);
 publishApprovedWeeklySettlement(after,deps,proposal.subjectId,input);
}
