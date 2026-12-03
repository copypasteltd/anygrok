import {z} from 'zod';
import {bonusIssueDispatchPlan,digest,type DomainRecord,type EvidenceInput,type PlatformState} from '@anygrok/domain';
import {bonusSubsidyEvidenceClosure,type TrustedEvidenceLookup,type TrustedNormalizedEvidence} from '@anygrok/db';
import {bonusHash,bonusIssueAcknowledgement,validateBonusIssueCapture,validateBonusIssuePlan,type BonusIssueBinding,type BonusIssueJournal,type BonusIssuePlan} from './bonus-issue-types.js';
import type {NativeEvidenceObservation} from './native-evidence.js';

const reference=z.string().min(1).max(200).regex(/^[A-Za-z0-9_.:/@-]+$/);
const sha=/^sha256:[a-f0-9]{64}$/;
const bindingSchema=z.object({environment:reference,instance:reference,epoch:reference,actor:reference,contractDigest:z.string().regex(sha),credentialVersionRef:reference,writerInstanceId:z.uuid()}).strict();
const receiptFields=['kind','subject_id','target_digest','payload','payload_digest','environment','instance','epoch','issued_at','expires_at','source_ref','simulation'] as const;
export interface BonusIssueSourceOptions {
 binding:BonusIssueBinding;
 /** Source-owned authoritative business DB; never a worker-supplied aggregate. */
 readSnapshot():Promise<PlatformState>;
 /** Authenticated original receipt registry, including CURRENT revocation state. */
 lookup:TrustedEvidenceLookup;
 /** Authenticated private ORIGINAL journal. Raw captures are never accepted from callers. */
 journal:Pick<BonusIssueJournal,'loadPlan'|'loadCapture'>;
 now():string;
 maxCaptureAgeMs:number;
}
export interface BonusIssueSourceCandidate {input:EvidenceInput;observation:NativeEvidenceObservation;}
export class BonusIssueSourceError extends Error {constructor(readonly code:string){super(code);this.name='BonusIssueSourceError';}}
function check(value:unknown,code:string):asserts value {if(!value)throw new BonusIssueSourceError(code);}
function instant(value:unknown):number {
 check(typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value,'BONUS_ISSUE_SOURCE_CLOCK_REJECTED');
 return Date.parse(value);
}
function exactProof(row:DomainRecord|undefined,source:TrustedNormalizedEvidence|undefined,id:string,environment:string,now:string):TrustedNormalizedEvidence {
 check(row&&source,'BONUS_ISSUE_SOURCE_ORIGINAL_PROOF_REQUIRED');
 const immutable:DomainRecord={kind:source.kind,subject_id:source.subjectId,target_digest:source.targetDigest??null,payload:structuredClone(source.payload),payload_digest:source.payloadDigest,environment:source.environment,instance:source.instance,epoch:source.epoch,issued_at:source.issuedAt,expires_at:source.expiresAt,source_ref:source.sourceRef,simulation:false};
 const stored=Object.fromEntries(receiptFields.map(key=>[key,row[key]??null]));
 check(source.id===id&&source.environment===environment&&source.revokedAt===null&&['provider_signature','native_http_verifier','independent_reconciliation'].includes(source.method)&&sha.test(source.rawDigest??'')&&sha.test(source.targetDigest??'')&&!!source.eventId&&!!source.issuer&&!!source.sourceRef&&digest(source.payload)===source.payloadDigest&&row.evidence_id===id&&row.issuer_id===source.issuer&&row.verified_by===source.issuer&&row.verification_method===source.method&&row.status==='verified'&&row.revoked_at===null&&row.source_raw_digest===source.rawDigest&&digest(stored)===digest(immutable)&&row.receipt_digest===digest(immutable),'BONUS_ISSUE_SOURCE_PROOF_MISMATCH');
 check(instant(source.issuedAt)<=instant(now)&&instant(source.expiresAt)>instant(now)&&instant(source.issuedAt)<instant(source.expiresAt)&&instant(row.verified_at)>=instant(source.issuedAt)&&instant(row.verified_at)<=instant(now),'BONUS_ISSUE_SOURCE_PROOF_TIME_REJECTED');
 return source;
}
function currentPlan(state:PlatformState,plan:BonusIssuePlan,binding:BonusIssueBinding,now:string):DomainRecord {
 const command=state.bonusCommands[plan.commandId];
 check(state.demo===false&&command?.dispatch_admission==='reserved'&&command.dispatch_admission_id===plan.admissionId&&command.writer_instance_id===binding.writerInstanceId&&instant(command.reserved_at)<=instant(plan.requestedAt),'BONUS_ISSUE_SOURCE_RESERVATION_REQUIRED');
 check(['environment','instance','epoch','actor','contractDigest','credentialVersionRef','writerInstanceId'].every(key=>plan[key as keyof BonusIssueBinding]===binding[key as keyof BonusIssueBinding]),'BONUS_ISSUE_SOURCE_BINDING_REJECTED');
 const intent=bonusIssueDispatchPlan(state,{environment:binding.environment,demo:false,now:()=>now,id:()=>{throw new BonusIssueSourceError('BONUS_ISSUE_SOURCE_READ_ONLY');}},plan.commandId,{allowReserved:true,admissionId:plan.admissionId,writerInstanceId:binding.writerInstanceId});
 check(digest(intent)===plan.intentDigest&&digest(plan.intent)===digest(intent),'BONUS_ISSUE_SOURCE_CURRENT_INTENT_CHANGED');
 return structuredClone(intent);
}
function prerequisiteDigest(state:PlatformState):string {
 return digest(Object.fromEntries(['bonusCommands','bonusGrants','configs','financialPolicies','approvals','evidenceRecords','users','roleGrants','consumers','risks','reconciliationCases','chargebacks'].map(key=>[key,state[key as keyof PlatformState]])));
}
/** Read-only, original HTTP acknowledgement verifier. No native GET, resend, signing or registry writes. */
export class BonusIssueSource {
 readonly #o:BonusIssueSourceOptions;
 constructor(options:BonusIssueSourceOptions){this.#o={...options,binding:structuredClone(options.binding)};}
 async #safe<T>(action:()=>Promise<T>):Promise<T>{try{return await action();}catch(error){if(error instanceof BonusIssueSourceError)throw error;throw new BonusIssueSourceError('BONUS_ISSUE_SOURCE_UNCONFIRMED');}}
 #configuration(kinds:readonly string[]):void {
  const o=this.#o;
  check(bindingSchema.safeParse(o.binding).success&&Number.isSafeInteger(o.maxCaptureAgeMs)&&o.maxCaptureAgeMs>=1000&&o.maxCaptureAgeMs<=300000&&Array.isArray(kinds)&&kinds.length>0&&kinds.every(kind=>kind==='native_bonus_credit_receipt')&&typeof o.readSnapshot==='function'&&typeof o.lookup==='function'&&typeof o.now==='function'&&typeof o.journal?.loadPlan==='function'&&typeof o.journal?.loadCapture==='function','BONUS_ISSUE_SOURCE_NOT_READY');
  instant(o.now());
 }
 async preflight(kinds:readonly string[]):Promise<void>{return this.#safe(async()=>{this.#configuration(kinds);const state=await this.#o.readSnapshot();check(state.demo===false,'BONUS_ISSUE_SOURCE_NOT_READY');});}
 async #proofs(state:PlatformState,now:string):Promise<{ids:string[];digest:string}> {
  const closure=bonusSubsidyEvidenceClosure(state),sources=new Map<string,TrustedNormalizedEvidence>();
  check(closure.evidenceIds.length>0,'BONUS_ISSUE_SOURCE_ORIGINAL_PROOF_REQUIRED');
  for(const id of closure.evidenceIds)sources.set(id,exactProof(state.evidenceRecords[id],await this.#o.lookup(id),id,this.#o.binding.environment,now));
  for(const id of closure.approvalIds){
   const row=state.approvals[id];
   check(row&&row.status==='approved'&&row.revoked_at===null&&instant(row.expires_at)>instant(now)&&Array.isArray(row.evidence_refs)&&row.evidence_refs.length>0,'BONUS_ISSUE_SOURCE_APPROVAL_REQUIRED');
   for(const proofId of row.evidence_refs){const proof=sources.get(String(proofId));check(proof&&['policy_approval','financial_approval','config_review'].includes(proof.kind)&&proof.subjectId===row.subject_id&&proof.targetDigest===row.target_digest&&proof.payload.approval_id===id&&proof.payload.action===row.action&&digest(proof.payload.approved_by)===digest(row.approved_by)&&proof.payload.requested_by===row.requested_by,'BONUS_ISSUE_SOURCE_APPROVAL_SCOPE_REJECTED');}
  }
  return{ids:closure.evidenceIds,digest:digest([...sources.values()])};
 }
 async candidate(commandId:string):Promise<BonusIssueSourceCandidate>{return this.#safe(async()=>{
  this.#configuration(['native_bonus_credit_receipt']);check(z.uuid().safeParse(commandId).success,'BONUS_ISSUE_SOURCE_COMMAND_REJECTED');
  const o=this.#o,started=o.now(),before=structuredClone(await o.readSnapshot());
  const plan=validateBonusIssuePlan(await o.journal.loadPlan(commandId));check(plan.commandId===commandId,'BONUS_ISSUE_SOURCE_COMMAND_REJECTED');
  const intent=currentPlan(before,plan,o.binding,started),capture=validateBonusIssueCapture(await o.journal.loadCapture(commandId));
  check(digest(capture.plan)===digest(plan),'BONUS_ISSUE_SOURCE_CAPTURE_PLAN_CHANGED');
  const acknowledgement=bonusIssueAcknowledgement(capture);
  check(acknowledgement.userId===plan.nativeUserId&&acknowledgement.role==='user'&&acknowledgement.status==='active'&&sha.test(acknowledgement.responseDigest),'BONUS_ISSUE_SOURCE_ORIGINAL_ACK_REQUIRED');
  const originalProofs=await this.#proofs(before,started),after=structuredClone(await o.readSnapshot()),now=o.now();
  check(instant(now)>=instant(started)&&instant(plan.requestedAt)<=instant(capture.observedAt)&&instant(capture.observedAt)<=instant(now)&&instant(now)-instant(capture.observedAt)<o.maxCaptureAgeMs,'BONUS_ISSUE_SOURCE_CAPTURE_EXPIRED');
  currentPlan(after,plan,o.binding,now);
  check(prerequisiteDigest(before)===prerequisiteDigest(after),'BONUS_ISSUE_SOURCE_CURRENT_STATE_CHANGED');
  const finalProofs=await this.#proofs(after,now);
  check(originalProofs.digest===finalProofs.digest&&digest(originalProofs.ids)===digest(finalProofs.ids),'BONUS_ISSUE_SOURCE_CURRENT_PROOF_CHANGED');
  check(digest(validateBonusIssuePlan(await o.journal.loadPlan(commandId)))===digest(plan)&&digest(validateBonusIssueCapture(await o.journal.loadCapture(commandId)))===digest(capture),'BONUS_ISSUE_SOURCE_ORIGINAL_JOURNAL_CHANGED');
  const issued=o.now();check(instant(issued)>=instant(now)&&instant(issued)-instant(now)<=30000,'BONUS_ISSUE_SOURCE_CLOCK_REJECTED');
  const expires=Math.min(instant(issued)+300000,instant(capture.observedAt)+o.maxCaptureAgeMs);check(expires>instant(issued),'BONUS_ISSUE_SOURCE_CAPTURE_EXPIRED');
  const requestDigest=plan.requestDigest,responseDigest=acknowledgement.responseDigest,sourceRef='bonus-http-capture:'+requestDigest.slice(7)+':'+responseDigest.slice(7);
  const payload:DomainRecord={command_id:commandId,intent,conclusion:'applied',proof_scope:'original_operation',native_operation_ref:'native-http-operation:'+digest({native_actor_ref:intent.native_actor_ref,idempotency_key:intent.idempotency_key,request_digest:requestDigest,response_digest:responseDigest}).slice(7),effect_scope:'balance_add_http_ack',native_bonus_bucket:false,request_digest:requestDigest,response_digest:responseDigest,admission_id:plan.admissionId,writer_instance_id:plan.writerInstanceId,original_http_status:200,original_capture_at:capture.observedAt,original_request_at:plan.requestedAt};
  const input:EvidenceInput={kind:'native_bonus_credit_receipt',subject_id:commandId,target_digest:plan.intentDigest,payload,environment:o.binding.environment,instance:o.binding.instance,epoch:o.binding.epoch,issued_at:issued,expires_at:new Date(expires).toISOString(),source_ref:sourceRef,simulation:false};
  const observation:NativeEvidenceObservation={kind:'native_http_response',operationId:commandId,dispatchId:plan.admissionId,commandDigest:plan.intentDigest,sourceRef,observedAt:issued,rawFacts:{capture_digest:bonusHash(capture),request_digest:requestDigest,response_digest:responseDigest},sourceEvidenceIds:finalProofs.ids};
  return{input,observation};
 });}
 async verifyCandidate(input:Readonly<EvidenceInput>,observation:Readonly<NativeEvidenceObservation>):Promise<void>{return this.#safe(async()=>{
  const candidate=structuredClone({input,observation}),expected=await this.candidate(candidate.input.subject_id),now=this.#o.now(),issued=instant(candidate.input.issued_at),expires=instant(candidate.input.expires_at),current=instant(now);
  check(issued<=current&&current-issued<=30000&&expires>current&&expires>issued&&expires-issued<=300000&&expires<=instant(expected.input.expires_at)&&candidate.observation.observedAt===candidate.input.issued_at,'BONUS_ISSUE_SOURCE_CANDIDATE_TIME_REJECTED');
  check(candidate.input.evidence_id===undefined||z.uuid().safeParse(candidate.input.evidence_id).success,'BONUS_ISSUE_SOURCE_CANDIDATE_REJECTED');
  const actualInput={...candidate.input},expectedInput={...expected.input};delete actualInput.evidence_id;actualInput.issued_at=expectedInput.issued_at;actualInput.expires_at=expectedInput.expires_at;
  const actualObservation={...candidate.observation,observedAt:expected.observation.observedAt};
  check(digest(actualInput)===digest(expectedInput)&&digest(actualObservation)===digest(expected.observation),'BONUS_ISSUE_SOURCE_CANDIDATE_REJECTED');
 });}
}
