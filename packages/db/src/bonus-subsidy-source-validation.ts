import {BONUS_SUBSIDY_COLLECTIONS,bonusIssueDispatchPlan,digest,object,str,type DomainRecord,type PlatformState} from '@anygrok/domain';
import {StoreError} from './errors.js';
import {canonicalJson} from './json.js';
import type {TrustedEvidenceLookup,TrustedNormalizedEvidence} from './normalized-source-validation.js';
import {assertBonusSubsidyReplay,newBonusSubsidyEvents,replayBonusSubsidyEvents} from './bonus-subsidy-replay.js';
const sha=/^sha256:[a-f0-9]{64}$/;
const fields=['kind','subject_id','target_digest','payload','payload_digest','environment','instance','epoch','issued_at','expires_at','source_ref','simulation'] as const;
const fail=(why:string):never=>{throw new StoreError('INVALID_STATE',why);};
/** Bounded closure gathers proof references but never treats their aggregate values as authority. */
export function bonusSubsidyEvidenceClosure(state:PlatformState):{evidenceIds:string[];approvalIds:string[]} {
 const evidence=new Set<string>(),approvals=new Set<string>(),policies=new Set<string>(),configs=new Set<string>(),attempts=new Set<string>();
 function refs(value:unknown):void {if(!value||typeof value!=='object')return;if(Array.isArray(value)){for(const v of value)refs(v);return;}for(const [key,v]of Object.entries(value)){if(typeof v==='string'){if(key==='evidence_id'||key.endsWith('_evidence_id'))evidence.add(v);if(['policy_id','current_policy_id','destination_policy_id','financial_policy_id'].includes(key))policies.add(v);if(key==='config_id')configs.add(v);if(key==='attempt_id')attempts.add(v);}if(key==='approval_ids'&&Array.isArray(v))for(const id of v)if(typeof id==='string')approvals.add(id);if(['evidence_ids','evidence_refs'].includes(key)&&Array.isArray(v))for(const id of v)if(typeof id==='string')evidence.add(id);refs(v);}}
 for(const name of ['bonusGrants','bonusCommands','subsidyBudgets','subsidyExpenses'] as const)for(const row of Object.values(state[name]))refs(row);
 let previous='';for(let round=0;round<12;round++){for(const id of configs)refs(state.configs[id]);for(const id of policies)refs(state.financialPolicies[id]);for(const id of attempts){const a=state.attempts[id];refs(a);if(a){const request=state.logicalRequests[String(a.logical_request_id)],epoch=state.bindingEpochs[String(a.resource_id)+'/'+String(a.binding_epoch)];refs(request);refs(epoch);}}for(const id of approvals)refs(state.approvals[id]);for(const id of evidence)refs(state.evidenceRecords[id]?.payload);const size=[evidence.size,approvals.size,policies.size,configs.size,attempts.size].join('/');if(size===previous)return{evidenceIds:[...evidence].sort(),approvalIds:[...approvals].sort()};previous=size;}
 return fail('BONUS_SUBSIDY_PROOF_CLOSURE_LIMIT');
}
function exactProof(row:DomainRecord,source:TrustedNormalizedEvidence,environment:string,at:string):void {
 const immutable:DomainRecord={kind:source.kind,subject_id:source.subjectId,target_digest:source.targetDigest??null,payload:structuredClone(source.payload),payload_digest:source.payloadDigest,environment:source.environment,instance:source.instance,epoch:source.epoch,issued_at:source.issuedAt,expires_at:source.expiresAt,source_ref:source.sourceRef,simulation:false};
 const stored=Object.fromEntries(fields.map(k=>[k,row[k]??null]));
 if(source.environment!==environment||source.revokedAt!==null||!['provider_signature','native_http_verifier','independent_reconciliation'].includes(source.method)||!sha.test(source.rawDigest??'')||!sha.test(source.targetDigest??'')||!source.eventId||!Number.isFinite(Date.parse(source.issuedAt))||!Number.isFinite(Date.parse(source.expiresAt))||source.issuedAt>at||source.expiresAt<=at||source.issuedAt>=source.expiresAt||digest(source.payload)!==source.payloadDigest||row.evidence_id!==source.id||row.issuer_id!==source.issuer||row.verification_method!==source.method||row.status!=='verified'||row.revoked_at!==null||row.source_raw_digest!==undefined&&row.source_raw_digest!==source.rawDigest||digest(stored)!==digest(immutable)||row.receipt_digest!==digest(immutable))fail('BONUS_SUBSIDY_INDEPENDENT_ORIGINAL_SOURCE_MISMATCH:'+source.id);
}

/** Live original-source admission for a newly approved ISSUE; snapshot verified flags are not authority. */
export async function validateBonusIssueDispatchSources(state:PlatformState,environment:string,at:string,lookup:TrustedEvidenceLookup,commandId:string,options:{allowReserved?:boolean;admissionId?:string;writerInstanceId?:string}={}):Promise<void>{
 const snapshot=structuredClone(state);bonusIssueDispatchPlan(snapshot,{environment,demo:false,now:()=>at,id:()=>fail('BONUS_DISPATCH_NO_IDS')},commandId,options);
 const closure=bonusSubsidyEvidenceClosure(snapshot),used=new Map<string,TrustedNormalizedEvidence>();
 for(const id of closure.evidenceIds){const source=await lookup(id),row=snapshot.evidenceRecords[id];if(!source||!row)fail('BONUS_SUBSIDY_INDEPENDENT_SOURCE_REQUIRED:'+id);exactProof(row!,source!,environment,at);used.set(id,source!);}
 for(const id of closure.approvalIds){const row=snapshot.approvals[id];if(!row||row.status!=='approved'||row.revoked_at||String(row.expires_at)<=at||!Array.isArray(row.evidence_refs)||!row.evidence_refs.length)fail('BONUS_SUBSIDY_INDEPENDENT_APPROVAL_REQUIRED:'+id);for(const eid of row!.evidence_refs as string[]){const p=used.get(String(eid));if(!p||!['policy_approval','financial_approval','config_review'].includes(p.kind)||p.subjectId!==row!.subject_id||p.targetDigest!==row!.target_digest||p.payload.approval_id!==id||p.payload.action!==row!.action||canonicalJson(p.payload.approved_by)!==canonicalJson(row!.approved_by)||p.payload.requested_by!==row!.requested_by)fail('BONUS_SUBSIDY_APPROVAL_SOURCE_SCOPE_MISMATCH:'+id);}}
}

/** Independent verifier rebuild: hydrate only externally resolved original facts, then replay from before. */
export async function validateBonusSubsidySources(before:PlatformState,after:PlatformState,environment:string,at:string,lookup:TrustedEvidenceLookup):Promise<TrustedNormalizedEvidence[]> {
 const events=newBonusSubsidyEvents(before,after),changed=BONUS_SUBSIDY_COLLECTIONS.some(n=>canonicalJson(before[n])!==canonicalJson(after[n]));
 if(!changed)return[];
 if(!events.length)fail('BONUS_SUBSIDY_COMMAND_EVENT_REQUIRED');
 const base=structuredClone(before),closure=bonusSubsidyEvidenceClosure(after),used=new Map<string,TrustedNormalizedEvidence>();
 for(const id of closure.evidenceIds){const source=await lookup(id),row=after.evidenceRecords[id];if(!source||!row)fail('BONUS_SUBSIDY_INDEPENDENT_SOURCE_REQUIRED:'+id);exactProof(row!,source!,environment,at);used.set(id,source!);base.evidenceRecords[id]=structuredClone(row!);}
 // New aggregate approval rows cannot certify themselves. Each must carry independently resolved, exact review evidence.
 for(const id of closure.approvalIds){const row=after.approvals[id];if(!row||row.status!=='approved'||row.revoked_at||String(row.expires_at)<=at||!Array.isArray(row.evidence_refs)||row.evidence_refs.length===0)fail('BONUS_SUBSIDY_INDEPENDENT_APPROVAL_REQUIRED:'+id);
  const bound=row!.evidence_refs as string[],proofs=bound.map(e=>used.get(e));
  if(!proofs.length||proofs.some(p=>!p||!['policy_approval','financial_approval','config_review'].includes(p.kind)||p.subjectId!==row!.subject_id||p.targetDigest!==row!.target_digest||p.payload.approval_id!==id||p.payload.action!==row!.action||canonicalJson(p.payload.approved_by)!==canonicalJson(row!.approved_by)||p.payload.requested_by!==row!.requested_by))fail('BONUS_SUBSIDY_APPROVAL_SOURCE_SCOPE_MISMATCH:'+id);
  if(!before.approvals[id]||canonicalJson(before.approvals[id])!==canonicalJson(row))fail('BONUS_SUBSIDY_APPROVAL_MUST_PREEXIST_COMMAND:'+id);
 }
 for(const name of ['configs','financialPolicies','users','roleGrants','consumers','suppliers','attempts','logicalRequests','bindingEpochs','risks','reconciliationCases','chargebacks'] as const)if(canonicalJson(before[name])!==canonicalJson(after[name]))fail('BONUS_SUBSIDY_PREREQUISITE_MUST_PREEXIST:'+name);
 for(const e of events)if(String(e.occurred_at)>at||String(e.occurred_at)<String(before.createdAt))fail('BONUS_SUBSIDY_EVENT_CLOCK_INVALID');
 const replayed=replayBonusSubsidyEvents(base,events,environment);assertBonusSubsidyReplay(before,after,replayed);
 // Replay establishes the immutable event; current-clock admission independently
 // rechecks expiry, current ownership, risk, policy, approvals and every source.
 for(const event of events){const command=object(event.command);if(command.kind==='bonus_dispatch_reserve')bonusIssueDispatchPlan(replayed,{environment,demo:replayed.demo,now:()=>at,id:()=>fail('BONUS_DISPATCH_UNDECLARED_ID')},str(command,'commandId'),{allowReserved:true,admissionId:str(command,'admissionId'),writerInstanceId:str(command,'writerInstanceId')});}
 return [...used.values()];
}
