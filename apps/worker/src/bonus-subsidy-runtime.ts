import {withNormalizedProposalContext,type NormalizedProposalContext,type PlatformStore,type TrustedEvidenceLookup,type TrustedNormalizedEvidence} from '@anygrok/db';
import {applyBonusEffect,holdBonusEffect,digest,registerEvidence,PlatformError,type BonusSubsidyCommand,type DomainRecord,type EngineDependencies} from '@anygrok/domain';
export interface BonusSubsidyRuntimeOptions {
 /** Resolve the exact ORIGINAL native effect; no credit/add/subtract/send/retry capability is exposed. */
 resolveOriginalEffect:(command:Readonly<DomainRecord>)=>Promise<string|undefined>;
 lookup:TrustedEvidenceLookup;
 limit?:number;
 /** Explicit original command subset; dedicated writer recovery must not touch unrelated pending commands. */
 commandIds?:readonly string[];
}
export interface BonusSubsidyRuntimeResult {selected:number;applied:number;held:number;blocked:number;skipped:number;externalDispatch:'NOT_RUN';}
const sha=/^sha256:[a-f0-9]{64}$/;
function original(source:TrustedNormalizedEvidence):DomainRecord {return{kind:source.kind,subject_id:source.subjectId,target_digest:source.targetDigest!,payload:structuredClone(source.payload),payload_digest:source.payloadDigest,environment:source.environment,instance:source.instance,epoch:source.epoch,issued_at:source.issuedAt,expires_at:source.expiresAt,source_ref:source.sourceRef,simulation:false};}
function sourceValid(source:TrustedNormalizedEvidence|undefined,command:DomainRecord,environment:string,now:string):source is TrustedNormalizedEvidence {
 if(!source||!command.intent||typeof command.intent!=='object'||Array.isArray(command.intent)||!Number.isFinite(Date.parse(now)))return false;const intent=command.intent as DomainRecord;if(!['native_bonus_issue','native_bonus_expire','native_bonus_convert'].includes(String(command.kind))||intent.command_id!==command.command_id||digest(intent)!==command.intent_digest)return false;const kind=command.kind==='native_bonus_issue'?'native_bonus_credit_receipt':command.kind==='native_bonus_expire'?(intent.expiry_mode==='measured_unused'?'bonus_measured_unused_expiry':'native_bonus_subtract_receipt'):'native_bonus_conversion_receipt';
 return source.kind===kind&&source.subjectId===command.command_id&&source.targetDigest===command.intent_digest&&source.environment===environment&&source.instance===intent.native_instance&&source.epoch===intent.native_epoch&&['provider_signature','native_http_verifier'].includes(source.method)&&source.revokedAt===null&&Number.isFinite(Date.parse(source.issuedAt))&&Number.isFinite(Date.parse(source.expiresAt))&&Date.parse(source.issuedAt)<=Date.parse(now)&&Date.parse(source.expiresAt)>Date.parse(now)&&Date.parse(source.issuedAt)<Date.parse(source.expiresAt)&&sha.test(source.rawDigest??'')&&!!source.eventId&&digest(source.payload)===source.payloadDigest&&digest(source.payload.intent)===command.intent_digest;
}
/** Bounded, original-effect-only recovery. All source I/O occurs outside the store transaction. */
export async function runBonusSubsidyOnce(store:PlatformStore,deps:EngineDependencies,options:BonusSubsidyRuntimeOptions):Promise<BonusSubsidyRuntimeResult>{
 if(!deps.environment||deps.demo||typeof options?.lookup!=='function'||typeof options?.resolveOriginalEffect!=='function'||Object.keys(options).some(k=>!['lookup','resolveOriginalEffect','limit','commandIds'].includes(k)))throw new PlatformError('BONUS_SUBSIDY_RUNTIME_CONFIG_REQUIRED',503);
 const limit=options.limit??10;if(!Number.isSafeInteger(limit)||limit<1||limit>20)throw new PlatformError('BONUS_SUBSIDY_RUNTIME_LIMIT_INVALID',422);
 if(options.commandIds&&(!Array.isArray(options.commandIds)||options.commandIds.length<1||options.commandIds.length>20||new Set(options.commandIds).size!==options.commandIds.length||options.commandIds.some(id=>typeof id!=='string'||!id||id.length>200)))throw new PlatformError('BONUS_SUBSIDY_RUNTIME_COMMAND_SCOPE_INVALID',422);
 const state=await store.read(),ids=Object.entries(state.bonusCommands).filter(([id,r])=>(!options.commandIds||options.commandIds.includes(id))&&['claimed','held'].includes(String(r.status))&&r.effect_state==='unknown').map(([id])=>id).sort().slice(0,limit),total:BonusSubsidyRuntimeResult={selected:ids.length,applied:0,held:0,blocked:0,skipped:0,externalDispatch:'NOT_RUN'};
 for(const id of ids){const current=await store.read(),command=current.bonusCommands[id];if(!command||!['claimed','held'].includes(String(command.status))){total.skipped++;continue;}
  let source:TrustedNormalizedEvidence|undefined;try{const evidenceId=await options.resolveOriginalEffect(Object.freeze(structuredClone(command)));if(evidenceId){const found=await options.lookup(evidenceId);if(found?.id===evidenceId)source=structuredClone(found);}}catch{total.blocked++;continue;}
  const at=deps.now(),validSource=sourceValid(source,command,deps.environment,at)?source:undefined,eventId=digest({runtime:'bonus-original-effect/v1',command:id,source:validSource?validSource.id:null,raw:validSource?validSource.rawDigest:null}),action:BonusSubsidyCommand=validSource?{kind:'bonus_apply',eventId,commandId:id,evidenceId:validSource.id}:{kind:'bonus_hold',eventId,commandId:id,reasonCode:'ORIGINAL_NATIVE_BONUS_EFFECT_UNCONFIRMED'};
  const context:NormalizedProposalContext={kind:'bonus_subsidy',subjectId:id,actorSessionId:null,operationId:null,input:{params:{},query:{},headers:{},body:{command:action}},evidenceId:validSource?validSource.id:null,evidenceIds:validSource?[validSource.id]:[],generatedIds:[],occurredAt:at};
  try{const result=await withNormalizedProposalContext(context,()=>store.transaction(s=>{
   const latest=s.bonusCommands[id];if(!latest||digest(latest)!==digest(command))return'skipped';
   if(validSource){const receipt=original(validSource),fingerprint=digest(receipt);const registered=registerEvidence(s,{evidence_id:validSource.id,kind:validSource.kind,subject_id:validSource.subjectId,target_digest:validSource.targetDigest!,payload:structuredClone(validSource.payload),environment:validSource.environment,...(validSource.instance?{instance:validSource.instance}:{}),...(validSource.epoch?{epoch:validSource.epoch}:{}),issued_at:validSource.issuedAt,expires_at:validSource.expiresAt,source_ref:validSource.sourceRef,simulation:false},{...deps,now:()=>at},{authorityId:validSource.issuer,method:validSource.method,environment:validSource.environment,allowedKinds:[validSource.kind],verify:row=>digest(row)===fingerprint});
    const stored=s.evidenceRecords[String(registered.evidence_id)]!;if(registered.evidence_id!==validSource.id||stored.verification_method!==validSource.method||stored.source_raw_digest!==undefined&&stored.source_raw_digest!==validSource.rawDigest)throw new PlatformError('BONUS_ORIGINAL_SOURCE_SUBSTITUTED',409);stored.source_raw_digest=validSource.rawDigest!;applyBonusEffect(s,{...deps,now:()=>at},{eventId,commandId:id,evidenceId:validSource.id});return'applied';
   }holdBonusEffect(s,{...deps,now:()=>at},{eventId,commandId:id,reasonCode:'ORIGINAL_NATIVE_BONUS_EFFECT_UNCONFIRMED'});return'held';
  }));total[result]++;}catch(error){if(!(error instanceof PlatformError))throw error;total.blocked++;}
 }
 return total;
}
