import {applySupplyJobOutcome,nativeSupplyRefreshObservation,supplyProofPayload,type DomainRecord,type EngineDependencies,type PlatformState,type SupplyJobClaim,type SupplyJobCommand,type SupplyRefreshFacts} from '@anygrok/domain';
import type {VerifiedCommandProposal} from './normalized-verifier-service.js';
import type {TrustedEvidenceLookup,TrustedNormalizedEvidence} from './normalized-source-validation.js';
import {canonicalJson} from './json.js';
import {normalizedDigest} from './normalized-validation.js';
import {StoreError} from './errors.js';

type SupplyReplayProposal=Pick<VerifiedCommandProposal,'kind'|'subjectId'|'environment'|'actorSessionId'|'operationId'|'input'|'evidenceId'|'evidenceIds'|'occurredAt'|'generatedIds'>;
const sha=/^sha256:[a-f0-9]{64}$/;
const stages=['supply_auth_url','supply_exchange','supply_create','supply_stop','supply_policy_apply','supply_enable','supply_credentials_destroy','supply_upstream_revoke','supply_refresh','supply_consumer_stop','supply_consumer_inventory','supply_consumer_groups','supply_legacy_key_migrate','supply_isolation_readback','supply_abort_resolve','supply_abort_stop','supply_abort_credentials'];
function reject(code:string):never{throw new StoreError('INVALID_STATE',code);}
function object(value:unknown):DomainRecord{if(!value||typeof value!=='object'||Array.isArray(value))reject('SUPPLY_REPLAY_OBJECT_REQUIRED');return value as DomainRecord;}
function exact(value:unknown,keys:readonly string[]):DomainRecord{const r=object(value);if(Object.keys(r).sort().join(',')!==[...keys].sort().join(','))reject('SUPPLY_REPLAY_FIELDS_REJECTED');return r;}
function same(a:unknown,b:unknown):boolean{return canonicalJson(a)===canonicalJson(b);}
function instant(value:unknown):number{if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))reject('SUPPLY_REPLAY_TIME_INVALID');return Date.parse(value);}
function internal(proposal:SupplyReplayProposal,now:string):DomainRecord{
 if(proposal.actorSessionId!==null||proposal.operationId!==null||!proposal.input)reject('SUPPLY_REPLAY_INTERNAL_SCOPE_REQUIRED');
 exact(proposal.input,['params','query','body','headers']);exact(proposal.input.params,[]);exact(proposal.input.query,[]);exact(proposal.input.headers,[]);
 const at=instant(proposal.occurredAt),current=instant(now);if(at>current||current-at>30000)reject('SUPPLY_REPLAY_TIME_INVALID');return object(proposal.input.body);
}
/** Only the authoritative original command can carry the current lease/fence. Fence and lease never change its digest. */
function originalClaim(before:PlatformState,after:PlatformState,proposal:SupplyReplayProposal,body:DomainRecord,deps:EngineDependencies):SupplyJobClaim{
 const op=before.operations[proposal.subjectId];if(before.demo||deps.demo||!op||op.simulation===true||op.operation_id!==proposal.subjectId||!['running','result_unknown'].includes(String(op.status))||!['sent','resolving','held'].includes(String(op.stage_status))||op.remote_effect!=='may_have_sent')reject('SUPPLY_REPLAY_ORIGINAL_CLAIM_REQUIRED');
 const c=exact(op.stage_command,['operationId','stage','dispatchId','leaseToken','sendFence','userId','authorizationId','resourceId','bindingEpoch','namespace','nativeAccountId','payload','commandDigest']) as unknown as SupplyJobCommand;
 const n=exact(c.namespace,['environment','instanceId','instanceEpoch']),namespace={environment:n.environment!,instance_id:n.instanceId!,instance_epoch:n.instanceEpoch!};
 if(!stages.includes(c.stage)||c.operationId!==proposal.subjectId||op.supply_stage!==c.stage||op.stage_dispatch_id!==c.dispatchId||op.stage_lease_token!==c.leaseToken||op.stage_fence!==c.sendFence||typeof c.leaseToken!=='string'||!c.leaseToken||typeof c.sendFence!=='string'||!/^([1-9][0-9]*)$/.test(c.sendFence)||!sha.test(c.commandDigest)||c.userId!==op.user_id||n.environment!==proposal.environment||deps.environment!==undefined&&deps.environment!==n.environment||typeof n.instanceId!=='string'||!n.instanceId||typeof n.instanceEpoch!=='string'||!n.instanceEpoch||!same(after.operations[proposal.subjectId],op))reject('SUPPLY_REPLAY_ORIGINAL_CLAIM_REQUIRED');
 const {commandDigest:_d,leaseToken:_l,sendFence:_f,...base}=c;
 if(normalizedDigest(base)!==c.commandDigest||!same(object(op.intent).namespace,namespace))reject('SUPPLY_REPLAY_COMMAND_DIGEST_MISMATCH');
 if(body.mode!=='dispatch'&&body.mode!=='resolve'||body.mode==='dispatch'&&op.stage_status==='resolving'||body.mode==='resolve'&&op.stage_status==='sent'||body.send_fence!==c.sendFence)reject('SUPPLY_REPLAY_FENCE_MISMATCH');
 const resourceId=op.subject_type==='supply'?op.subject_id:op.resource_id??null;
 if(c.resourceId!==resourceId||c.authorizationId!==(op.subject_type==='authorization'?op.subject_id:null))reject('SUPPLY_REPLAY_MAPPING_CHANGED');
 if(c.resourceId){const r=before.supplies[c.resourceId],b=before.bindingEpochs[c.resourceId+'/'+c.bindingEpoch];if(!r||!b||r.simulation===true||r.resource_id!==c.resourceId||r.user_id!==c.userId||r.binding_epoch!==c.bindingEpoch||op.binding_epoch!==c.bindingEpoch||r.native_account_id!==c.nativeAccountId||!same(r.native_namespace,namespace)||b.resource_id!==c.resourceId||b.binding_epoch!==c.bindingEpoch||b.user_id!==r.user_id||b.supplier_id!==r.supplier_id||b.native_account_id!==c.nativeAccountId||b.ownership_version_id!==r.ownership_version_id||b.economic_subject_key!==r.economic_subject_key||!same(b.native_namespace,namespace)||b.ended_at)reject('SUPPLY_REPLAY_MAPPING_CHANGED');}
 return{mode:body.mode,command:structuredClone(c)};
}
function currentDeps(deps:EngineDependencies,proposal:SupplyReplayProposal,now:string):EngineDependencies{let cursor=0;return{...deps,now:()=>now,id:()=>{const id=proposal.generatedIds[cursor++];if(!id)reject('SUPPLY_REPLAY_GENERATED_ID_REQUIRED');return id;}};}
/** Evidence-free typed hold: no caller-supplied status, capacity, or transition patch is accepted. */
export function replaySupplyHoldProposal(before:PlatformState,after:PlatformState,deps:EngineDependencies,proposal:SupplyReplayProposal,now:string):void{
 const body=exact(internal(proposal,now),['mode','send_fence','lease_token','command_digest','reason_code','outcome_kind']);
 if(proposal.kind!=='supply_hold'||proposal.evidenceId!==null||proposal.evidenceIds.length!==0||body.outcome_kind!=='unknown'&&body.outcome_kind!=='unsupported'||typeof body.reason_code!=='string'||!/^[A-Z][A-Z0-9_]{0,99}$/.test(body.reason_code))reject('SUPPLY_HOLD_SCOPE_REQUIRED');
 const claim=originalClaim(before,after,proposal,body,deps);
 if(body.lease_token!==claim.command.leaseToken||body.command_digest!==claim.command.commandDigest)reject('SUPPLY_REPLAY_FENCE_MISMATCH');
 const outcome={kind:body.outcome_kind,reason:body.reason_code} as const;
 applySupplyJobOutcome(structuredClone(after),currentDeps(deps,proposal,now),claim,outcome);
 applySupplyJobOutcome(after,deps,claim,outcome);
}
function sourceBase(e:TrustedNormalizedEvidence,command:SupplyJobCommand):string{
 const base=/^(native-supply-refresh-sha256:[a-f0-9]{64}):/.exec(e.sourceRef)?.[1];
 if(!base||e.sourceRef!==base+':'+command.dispatchId+':'+(e.kind==='capacity_observation'?'capacity:':'')+e.issuedAt)reject('SUPPLY_REFRESH_SOURCE_REFERENCE_MISMATCH');return base;
}
function requireRow(after:PlatformState,e:TrustedNormalizedEvidence,id:string,kind:string,subjectId:string,command:SupplyJobCommand,now:string):void{
 const r=after.evidenceRecords[id],issued=instant(e.issuedAt),current=instant(now);sourceBase(e,command);
 if(e.id!==id||e.kind!==kind||e.subjectId!==subjectId||e.targetDigest!==command.commandDigest||e.environment!==command.namespace.environment||e.instance!==command.namespace.instanceId||e.epoch!==command.namespace.instanceEpoch||e.method!=='native_http_verifier'||e.revokedAt!==null||issued>current||current-issued>30000||instant(e.expiresAt)<=current||!sha.test(e.rawDigest??'')||!e.issuer||!e.sourceRef||normalizedDigest(e.payload)!==e.payloadDigest)reject('SUPPLY_REFRESH_ORIGINAL_SOURCE_REQUIRED');
 if(!r||r.evidence_id!==e.id||r.kind!==e.kind||r.subject_id!==e.subjectId||r.target_digest!==e.targetDigest||r.environment!==e.environment||r.instance!==e.instance||r.epoch!==e.epoch||r.issuer_id!==e.issuer||r.verified_by!==e.issuer||r.verification_method!==e.method||r.issued_at!==e.issuedAt||r.expires_at!==e.expiresAt||r.source_ref!==e.sourceRef||r.simulation!==false||r.status!=='verified'||r.revoked_at!==null||r.payload_digest!==e.payloadDigest||!same(r.payload,e.payload)||r.source_raw_digest!==e.rawDigest||instant(r.verified_at)>current)reject('SUPPLY_REFRESH_AGGREGATE_SOURCE_SUBSTITUTED');
 const receipt={kind:e.kind,subject_id:e.subjectId,target_digest:e.targetDigest,payload:e.payload,payload_digest:e.payloadDigest,environment:e.environment,instance:e.instance,epoch:e.epoch,issued_at:e.issuedAt,expires_at:e.expiresAt,source_ref:e.sourceRef,simulation:false};
 if(r.receipt_digest!==normalizedDigest(receipt))reject('SUPPLY_REFRESH_AGGREGATE_SOURCE_SUBSTITUTED');
}
/** Reconstruct native-only facts and unknown capacity from two freshly looked-up immutable source receipts. */
export async function replaySupplyRefreshProposal(before:PlatformState,after:PlatformState,deps:EngineDependencies,proposal:SupplyReplayProposal,lookup:TrustedEvidenceLookup,now:string):Promise<void>{
 const body=exact(internal(proposal,now),['mode','send_fence']);
 if(proposal.kind!=='supply_stage'||typeof proposal.evidenceId!=='string')reject('SUPPLY_REFRESH_SCOPE_REQUIRED');
 const claim=originalClaim(before,after,proposal,body,deps),c=claim.command;
 if(c.stage!=='supply_refresh'||before.operations[c.operationId]!.kind!=='supply_refresh'||!c.resourceId)reject('SUPPLY_REFRESH_SCOPE_REQUIRED');
 const source=await lookup(proposal.evidenceId);if(!source)reject('SUPPLY_REFRESH_ORIGINAL_SOURCE_REQUIRED');requireRow(after,source,proposal.evidenceId,'native_supply_refresh',c.operationId,c,now);
 const facts=object(source.payload.facts) as unknown as SupplyRefreshFacts,nested=facts.capacityEvidenceIds;
 if(!Array.isArray(nested)||nested.length!==1||typeof nested[0]!=='string'||nested[0]===source.id||proposal.evidenceIds.length!==2||new Set(proposal.evidenceIds).size!==2||!proposal.evidenceIds.includes(source.id)||!proposal.evidenceIds.includes(nested[0]))reject('SUPPLY_REFRESH_CAPACITY_EVIDENCE_REQUIRED');
 const observed=instant(source.payload.observed_at),current=instant(now),sent=instant(before.operations[c.operationId]!.stage_sent_at);
 if(observed>current||current-observed>30000||observed<sent||observed>instant(proposal.occurredAt)||facts.observedAt!==source.payload.observed_at||source.issuedAt!==facts.observedAt)reject('SUPPLY_REFRESH_OBSERVATION_TIME_INVALID');
 const u=object(facts.upstreamObservation),age=u.max_snapshot_age_ms;
 if(typeof age!=='number'||!Number.isSafeInteger(age)||age<1000||age>600000||current-instant(source.issuedAt)>age)reject('SUPPLY_REFRESH_SOURCE_STALE');
 const usage:DomainRecord={requestedAccountId:c.nativeAccountId,source:'native_http_observation',classification:'upstream_snapshot_only',includedRemaining:null,entitlementVerified:false,snapshot:u.snapshot!};
 if(facts.sourceUpdatedAt!==null){usage.sourceUpdatedAt=facts.sourceUpdatedAt;usage.sourceUpdatedAtKind=u.source_updated_at_kind!;}
 const account={id:c.nativeAccountId,platform:'grok',type:'oauth',status:u.account_status,schedulable:u.account_schedulable,groupIds:u.account_group_ids};
 const expected=nativeSupplyRefreshObservation({command:c,account,usage,observedAt:facts.observedAt,maxSnapshotAgeMs:age});
 if(!same(facts,{...expected.facts,capacityEvidenceIds:nested})||!same(source.payload,supplyProofPayload(c,{observedAt:facts.observedAt,evidenceIds:[source.id],facts})))reject('SUPPLY_REFRESH_FACTS_SUBSTITUTED');
 if(facts.health==='healthy'&&(facts.sourceUpdatedAt===null||current-instant(facts.sourceUpdatedAt)>age||nativeSupplyRefreshObservation({command:c,account,usage,observedAt:now,maxSnapshotAgeMs:age}).facts.health!=='healthy'))reject('SUPPLY_REFRESH_SOURCE_STALE');
 const capacity=await lookup(nested[0]);if(!capacity)reject('SUPPLY_REFRESH_CAPACITY_EVIDENCE_REQUIRED');requireRow(after,capacity,nested[0],'capacity_observation',c.resourceId,c,now);
 if(capacity.issuer!==source.issuer||sourceBase(capacity,c)!==sourceBase(source,c)||capacity.issuedAt!==source.issuedAt||!same(capacity.payload,expected.capacityPayload))reject('SUPPLY_REFRESH_CAPACITY_SUBSTITUTED');
 const outcome={kind:'confirmed' as const,proof:{evidenceIds:[source.id],observedAt:facts.observedAt,facts}};
 applySupplyJobOutcome(structuredClone(after),currentDeps(deps,proposal,now),claim,outcome);
 applySupplyJobOutcome(after,deps,claim,outcome);
}
