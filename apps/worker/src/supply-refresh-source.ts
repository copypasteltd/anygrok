import {z} from 'zod';
import {assertApprovalRecords,assertEvidenceRecords,digest,nativeSupplyRefreshObservation,supplyProofPayload,type DomainRecord,type EvidenceInput,type PlatformState,type SupplyJobCommand} from '@anygrok/domain';
import {canonicalNativeJSON,runtimeBindingSchema,type NativeSub2ApiClient,type RuntimeBinding} from '@anygrok/sub2api-adapter';
import type {NativeEvidenceObservation} from './native-evidence.js';

const sha=/^sha256:[a-f0-9]{64}$/;
const responseRef=/^native-response-sha256:[a-f0-9]{64}$/;
const combinedRef=/^native-supply-refresh-sha256:[a-f0-9]{64}$/;
const nativeId=z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v=>BigInt(v)<=9223372036854775807n);
const accountSchema=z.object({id:nativeId,name:z.string().min(1).max(512),platform:z.literal('grok'),type:z.literal('oauth'),status:z.enum(['active','inactive','error']),schedulable:z.boolean(),groupIds:z.array(nativeId).max(1000).refine(v=>new Set(v).size===v.length),concurrencyLimit:z.number().int().min(0).max(2147483647).optional()}).strict();
const policyKinds=['commercial_supply','oauth_client','upstream_privacy','paid_isolation','quarantine_isolation','standard_groups'] as const;
const supported=['capacity_observation','native_supply_refresh'] as const;
const same=(a:unknown,b:unknown)=>canonicalNativeJSON(a)===canonicalNativeJSON(b);
const obj=(value:unknown):DomainRecord=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as DomainRecord:{};
const text=(value:unknown)=>typeof value==='string'?value:'';
const ids=(value:unknown):string[]=>Array.isArray(value)&&value.every(v=>typeof v==='string')?value:[];
const record=(value:unknown)=>structuredClone(value) as DomainRecord;

export interface NativeSupplyRefreshSourceOptions {
 binding:RuntimeBinding;
 /** Source-owned authoritative read port. Never accept a worker-supplied snapshot. */
 readSnapshot():Promise<PlatformState>;
 /** Authenticated original signed registry, including issuer authority and current revocation; not snapshot.evidenceRecords. */
 lookupEvidence(evidenceId:string):Promise<DomainRecord|undefined>;
 /** Fixed-account public GETs only; root factory supplies source-verifier credentials to the independent process. */
 client:Pick<NativeSub2ApiClient,'readAccount'|'readGrokUsage'>;
 now():string;
 maxSnapshotAgeMs:number;
}
export type NativeSupplyRefreshObservation=ReturnType<typeof nativeSupplyRefreshObservation>&{sourceRef:string;rawFacts:DomainRecord};
export class NativeSupplyRefreshSourceError extends Error {
 constructor(readonly code:string){super(code);this.name='NativeSupplyRefreshSourceError';}
}
function check(ok:unknown,code:string):asserts ok {if(!ok)throw new NativeSupplyRefreshSourceError(code);}
function instant(value:unknown):number {
 check(typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)&&value.length<=40&&Number.isFinite(Date.parse(value)),'SUPPLY_REFRESH_SOURCE_TIME_INVALID');
 return Date.parse(value);
}
function recent(at:string,now:string):void {const a=instant(at),n=instant(now);check(a<=n&&n-a<=30000,'SUPPLY_REFRESH_SOURCE_TIME_INVALID');}
function account(value:unknown):DomainRecord {
 const parsed=accountSchema.safeParse(value);check(parsed.success,'SUPPLY_REFRESH_SOURCE_ACCOUNT_INVALID');
 return record(parsed.data);
}
function project(command:SupplyJobCommand,rawFacts:DomainRecord,at:string,age:number){
 check(Object.keys(rawFacts).every(k=>['account','usage','original_source_ref'].includes(k))&&Object.hasOwn(rawFacts,'account')&&Object.hasOwn(rawFacts,'usage'),'SUPPLY_REFRESH_SOURCE_RAW_FIELDS_REJECTED');
 const a=account(rawFacts.account);check(same(a,rawFacts.account),'SUPPLY_REFRESH_SOURCE_RAW_FIELDS_REJECTED');
 return nativeSupplyRefreshObservation({command,account:a,usage:rawFacts.usage,observedAt:at,maxSnapshotAgeMs:age});
}
function sourceReference(ref:string,base:string,command:SupplyJobCommand,kind:string,at:string):boolean {
 if(!combinedRef.test(base))return false;if(ref===base)return true;
 const prefix=base+':'+command.dispatchId+':';if(!ref.startsWith(prefix))return false;
 return ref===prefix+(kind==='native_supply_refresh'?'':'capacity:')+at;
}
function capacityReference(ref:string,outer:string,command:SupplyJobCommand,at:string):boolean {
 const base=outer.slice(0,'native-supply-refresh-sha256:'.length+64);return sourceReference(ref,base,command,'capacity_observation',at);
}
/** Read-only producer/verifier. No business writes, private signing keys, entitlement receipt fabrication, or caller-selected plan. */
export class NativeSupplyRefreshSource {
 readonly #o:NativeSupplyRefreshSourceOptions;
 constructor(options:NativeSupplyRefreshSourceOptions){this.#o={...options,binding:structuredClone(options.binding)};}
 async preflight(kinds:readonly string[]=supported):Promise<void>{
  const o=this.#o,b=runtimeBindingSchema.safeParse(o.binding);
  check(b.success&&o.binding.profile==='supply'&&typeof o.readSnapshot==='function'&&typeof o.lookupEvidence==='function'&&typeof o.client.readAccount==='function'&&typeof o.client.readGrokUsage==='function'&&kinds.length>0&&kinds.every(k=>supported.includes(k as typeof supported[number]))&&Number.isSafeInteger(o.maxSnapshotAgeMs)&&o.maxSnapshotAgeMs>=1000&&o.maxSnapshotAgeMs<=600000,'SUPPLY_REFRESH_SOURCE_NOT_READY');
  instant(o.now());check((await o.readSnapshot()).demo===false,'SUPPLY_REFRESH_SOURCE_NATIVE_ONLY');
 }
 /** The caller command is an identifier/fence candidate; every field is compared with authoritative stage_command. */
 async observe(command:SupplyJobCommand,at:string):Promise<NativeSupplyRefreshObservation>{
  await this.preflight();return this.#observe(command,at);
 }
 async #observe(command:SupplyJobCommand,at:string):Promise<NativeSupplyRefreshObservation>{
  const o=this.#o;recent(at,o.now());
  const before=await o.readSnapshot(),scope=this.#authority(before,command,o.now());
  let a:Awaited<ReturnType<NativeSub2ApiClient['readAccount']>>,u:Awaited<ReturnType<NativeSub2ApiClient['readGrokUsage']>>;
  try {a=await o.client.readAccount(command.nativeAccountId!);u=await o.client.readGrokUsage(command.nativeAccountId!);}catch {throw new NativeSupplyRefreshSourceError('SUPPLY_REFRESH_SOURCE_READ_UNCONFIRMED');}
  check(!a.error&&!u.error&&a.data&&u.data&&responseRef.test(text(a.evidenceRef))&&responseRef.test(text(u.evidenceRef)),'SUPPLY_REFRESH_SOURCE_READ_UNCONFIRMED');
  // Account and usage are the only raw facts. Upstream errors, billing metadata, credentials and response bodies never escape.
  const rawFacts:DomainRecord={account:account(a.data),usage:record(u.data)};
  const result=project(command,rawFacts,at,o.maxSnapshotAgeMs);
  const after=await o.readSnapshot();check(same(scope,this.#authority(after,command,o.now())),'SUPPLY_REFRESH_SOURCE_AUTHORITY_CHANGED');recent(at,o.now());
  return {...result,sourceRef:'native-supply-refresh-sha256:'+digest({account_response_ref:a.evidenceRef!,usage_response_ref:u.evidenceRef!}).slice(7),rawFacts};
 }
 /** Independently reconstruct both candidate and live source. Candidate JSON alone never authorizes a receipt. */
 async verifyCandidate(input:EvidenceInput,observation:NativeEvidenceObservation):Promise<void>{
  await this.preflight([input.kind]);const o=this.#o,b=o.binding,now=o.now();recent(input.issued_at,now);
  const issued=instant(input.issued_at),expiry=instant(input.expires_at);
  check(input.simulation!==true&&input.environment===b.environment&&input.instance===b.instance&&input.epoch===b.epoch&&expiry>instant(now)&&expiry>issued&&expiry-issued<=300000&&input.issued_at===observation.observedAt&&input.target_digest===observation.commandDigest&&input.source_ref===observation.sourceRef&&observation.kind==='native_http_readback','SUPPLY_REFRESH_SOURCE_CANDIDATE_SCOPE_REJECTED');
  const state=await o.readSnapshot(),op=state.operations[observation.operationId];
  check(op,'SUPPLY_REFRESH_SOURCE_COMMAND_REJECTED');const command=obj(op.stage_command) as unknown as SupplyJobCommand;this.#authority(state,command,now);
  check(command.operationId===observation.operationId&&command.dispatchId===observation.dispatchId&&command.commandDigest===input.target_digest,'SUPPLY_REFRESH_SOURCE_CANDIDATE_SCOPE_REJECTED');
  const original=text(observation.rawFacts.original_source_ref)||input.source_ref;check(sourceReference(input.source_ref,original,command,input.kind,input.issued_at),'SUPPLY_REFRESH_SOURCE_CANDIDATE_SCOPE_REJECTED');
  const candidate=project(command,observation.rawFacts,input.issued_at,o.maxSnapshotAgeMs);
  let capacityId:string|undefined;
  if(input.kind==='capacity_observation'){
   check(input.subject_id===command.resourceId&&same(input.payload,candidate.capacityPayload),'SUPPLY_REFRESH_SOURCE_CAPACITY_MISMATCH');
  }else{
   check(input.kind==='native_supply_refresh'&&input.subject_id===command.operationId,'SUPPLY_REFRESH_SOURCE_CANDIDATE_SCOPE_REJECTED');
   const submitted=obj(input.payload.facts),nested=ids(submitted.capacityEvidenceIds);
   check(nested.length===1&&new Set(nested).size===1,'SUPPLY_REFRESH_SOURCE_CAPACITY_PROOF_REQUIRED');capacityId=nested[0]!;
   const expected=supplyProofPayload(command,{observedAt:input.issued_at,evidenceIds:[],facts:{...candidate.facts,capacityEvidenceIds:[capacityId]}});
   check(same(input.payload,expected),'SUPPLY_REFRESH_SOURCE_FACTS_MISMATCH');
   await this.#capacityProof(capacityId,command,candidate.capacityPayload,input,now);
  }
  check(observation.sourceEvidenceIds.length===0||capacityId!==undefined&&same(observation.sourceEvidenceIds,[capacityId]),'SUPPLY_REFRESH_SOURCE_CANDIDATE_SCOPE_REJECTED');
  const actual=await this.#observe(command,input.issued_at);
  check(same(actual.facts,candidate.facts)&&same(actual.capacityPayload,candidate.capacityPayload)&&same(actual.rawFacts.account,observation.rawFacts.account),'SUPPLY_REFRESH_SOURCE_NATIVE_CONTENT_CHANGED');
  if(capacityId)await this.#capacityProof(capacityId,command,actual.capacityPayload,input,o.now());
  this.#authority(await o.readSnapshot(),command,o.now());recent(input.issued_at,o.now());
 }
 async #capacityProof(id:string,command:SupplyJobCommand,payload:DomainRecord,input:EvidenceInput,now:string):Promise<void>{
  const row=await this.#o.lookupEvidence(id),b=this.#o.binding;
  check(row&&row.evidence_id===id&&row.kind==='capacity_observation'&&row.subject_id===command.resourceId&&row.target_digest===command.commandDigest&&row.environment===b.environment&&row.instance===b.instance&&row.epoch===b.epoch&&row.status==='verified'&&row.revoked_at===null&&row.simulation===false&&row.verification_method==='native_http_verifier'&&text(row.issuer_id).length>0&&row.issuer_id===row.verified_by&&sha.test(text(row.source_raw_digest))&&row.payload_digest===digest(payload)&&same(row.payload,payload)&&capacityReference(text(row.source_ref),input.source_ref,command,input.issued_at)&&row.issued_at===input.issued_at&&instant(row.verified_at)<=instant(now)&&instant(row.expires_at)>instant(now),'SUPPLY_REFRESH_SOURCE_CAPACITY_PROOF_REQUIRED');
  recent(text(row.issued_at),now);
 }
 #authority(state:PlatformState,command:SupplyJobCommand,now:string):DomainRecord{
  const b=this.#o.binding,op=state.operations[command.operationId],r=command.resourceId?state.supplies[command.resourceId]:undefined,n={environment:b.environment,instance_id:b.instance,instance_epoch:b.epoch};
  check(state.demo===false&&op&&r&&command.stage==='supply_refresh'&&op.kind==='supply_refresh'&&op.operation_id===command.operationId&&op.subject_type==='supply'&&op.subject_id===command.resourceId&&op.supply_stage==='supply_refresh'&&['running','result_unknown'].includes(text(op.status))&&['sent','resolving','held'].includes(text(op.stage_status))&&op.stage_dispatch_id===command.dispatchId&&op.stage_lease_token === command.leaseToken&&op.stage_fence===command.sendFence&&/^[1-9][0-9]*$/.test(command.sendFence)&&command.leaseToken.length>0&&op.simulation!==true&&same(op.stage_command,command),'SUPPLY_REFRESH_SOURCE_COMMAND_REJECTED');
  const base={...command};delete (base as Partial<SupplyJobCommand>).commandDigest;delete (base as Partial<SupplyJobCommand>).leaseToken;delete (base as Partial<SupplyJobCommand>).sendFence;
  check(sha.test(command.commandDigest)&&digest(base)===command.commandDigest,'SUPPLY_REFRESH_SOURCE_COMMAND_REJECTED');
  const intent=obj(op.intent),binding=state.bindingEpochs[command.resourceId+'/'+command.bindingEpoch],owner=state.users[command.userId],supplier=state.suppliers[text(r.supplier_id)];
  check(owner?.status==='active'&&owner.id===r.user_id&&op.user_id===command.userId&&supplier?.user_id===command.userId&&supplier.supplier_id===r.supplier_id&&owner.supplierId===r.supplier_id&&supplier.status==='active'&&r.simulation!==true&&r.resource_id===command.resourceId&&r.binding_epoch===command.bindingEpoch&&op.binding_epoch===command.bindingEpoch&&r.native_account_id===command.nativeAccountId&&nativeId.safeParse(command.nativeAccountId).success&&same(r.native_namespace,n)&&same(command.namespace,{environment:b.environment,instanceId:b.instance,instanceEpoch:b.epoch})&&command.authorizationId===null,'SUPPLY_REFRESH_SOURCE_MAPPING_REJECTED');
  check(binding&&binding.resource_id===r.resource_id&&binding.binding_epoch===r.binding_epoch&&binding.user_id===r.user_id&&binding.supplier_id===r.supplier_id&&binding.native_account_id===r.native_account_id&&binding.ownership_version_id===r.ownership_version_id&&binding.economic_subject_key===r.economic_subject_key&&same(binding.native_namespace,n)&&same(binding.policy,r.policy)&&!binding.ended_at,'SUPPLY_REFRESH_SOURCE_BINDING_REJECTED');
  check(intent.resource_id===r.resource_id&&intent.binding_epoch===r.binding_epoch&&intent.native_account_id===r.native_account_id&&intent.policy_config_id===r.policy_config_id&&same(intent.namespace,n)&&same(command.payload,{resource_id:r.resource_id,binding_epoch:r.binding_epoch,native_account_id:r.native_account_id}),'SUPPLY_REFRESH_SOURCE_MAPPING_REJECTED');
  check(!Object.values(state.supplies).some(other=>other.resource_id!==r.resource_id&&other.native_account_id===r.native_account_id&&same(other.native_namespace,n)),'SUPPLY_REFRESH_SOURCE_MAPPING_REJECTED');
  const policy=state.configs[text(r.policy_config_id)],p=obj(policy?.payload);
  check(state.gates.new_supply?.stopped!==true&&policy?.kind==='supply_policy'&&policy.state==='active'&&policy.simulation===false&&policy.config_id===r.policy_config_id&&policy.payload_digest===digest(p)&&instant(policy.effective_at)<=instant(now)&&(!policy.expires_at||instant(policy.expires_at)>instant(now))&&same(p.native_namespace,n),'SUPPLY_REFRESH_SOURCE_POLICY_REJECTED');
  try {
   assertApprovalRecords(state,{ids:ids(policy.approval_ids),action:'activateConfig',subjectId:text(policy.config_id),targetDigest:text(policy.payload_digest),requesterId:text(policy.created_by),now});
   for(const kind of policyKinds)assertEvidenceRecords(state,{ids:ids(obj(p.evidence_refs)[kind]),kind,subjectId:text(policy.config_id),targetDigest:text(policy.payload_digest),environment:b.environment,instance:b.instance,epoch:b.epoch,now});
  }catch {throw new NativeSupplyRefreshSourceError('SUPPLY_REFRESH_SOURCE_POLICY_REJECTED');}
  return {resource_id:r.resource_id!,binding_epoch:r.binding_epoch!,user_id:r.user_id!,supplier_id:r.supplier_id!,ownership_version_id:r.ownership_version_id!,native_account_id:r.native_account_id!,native_namespace:n,policy_digest:policy.payload_digest!,resource_policy_digest:digest(r.policy),binding_digest:digest(binding),stage_command_digest:digest(command)};
 }
}
