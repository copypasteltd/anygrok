import {isIP} from 'node:net';
import {z} from 'zod';
import {nativeKeySessionPolicy,commandDigest as nativeRequestDigest,type DomainRecord,type EvidenceInput,type PlatformState} from '@anygrok/domain';
import {canonicalNativeJSON,nativeConfigDigest,runtimeBindingSchema,type NativeSub2ApiClient,type RuntimeBinding} from '@anygrok/sub2api-adapter';
import type {NativeEvidenceObservation} from './native-evidence.js';

const digest=(v:unknown)=>'sha256:'+nativeConfigDigest(v);
const same=(a:unknown,b:unknown)=>canonicalNativeJSON(a)===canonicalNativeJSON(b);
const obj=(v:unknown):DomainRecord=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as DomainRecord:{};
const text=(v:unknown)=>typeof v==='string'?v:'';
const sha=z.string().regex(/^sha256:[a-f0-9]{64}$/);
const id=z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v=>BigInt(v)<=9223372036854775807n);
const ref=z.string().min(1).max(200);
const time=z.string().datetime({offset:true});
const prefix=z.string().refine(v=>v==='[redacted]'||v.length===8&&v.endsWith('…')&&!/[\r\n]/.test(v));
const ip=z.string().max(80).refine(v=>isIP(v)!==0||/^([0-9]{1,3}[.]){3}[0-9]{1,3}[/](?:[0-9]|[12][0-9]|3[0-2])$/.test(v)&&isIP(v.split('/')[0]!)===4);
const ips=z.array(ip).max(32).refine(v=>new Set(v).size===v.length);
const pageFact=z.object({page:z.number().int().min(1).max(1000),pages:z.number().int().min(1).max(1000),total:z.number().int().min(0).max(100000),response_digest:sha}).strict();
const payloadSchema=z.object({operation_id:ref,consumer_id:ref,native_user_id:id,native_key_id:id,group_id:id,name:z.string().min(1).max(512),prefix,status:z.enum(['active','inactive']),expires_at:time.nullable(),ip_allowlist:ips,command_digest:sha,dispatch_id:ref,observed_at:time,coverage:z.literal('complete'),source_pages:z.array(pageFact).min(1).max(1000)}).strict();
const normalizedKeySchema=z.object({id,userId:id,name:z.string().min(1).max(512),groupId:id.nullable(),status:z.enum(['active','inactive']),prefix,quota:z.string().optional(),quotaUsed:z.string().optional(),expiresAt:time.nullable().optional(),lastUsedAt:time.nullable().optional(),createdAt:time.optional(),ipAllowlist:ips.optional()}).strict();
const unsigned=z.string().regex(/^(?:0|[1-9][0-9]*)$/);
const normalizedPageSchema=z.object({items:z.array(normalizedKeySchema).max(100),total:unsigned,page:unsigned,pageSize:unsigned,pages:unsigned,source:z.literal('native_http_observation'),debitReceipt:z.literal(false)}).strict();
const policySchema=z.object({write_identity:z.object({environment:ref,instance:ref,epoch:ref,credentialVersionRef:ref,contractDigest:sha,approvedAt:time}).strict(),groups:z.object({official:id,market:id}).strict(),access_profiles:z.record(z.string().uuid(),z.object({group:z.enum(['official','market'])}).strict()),key_fields:z.array(z.enum(['expiry','ip_allowlist'])).max(2)}).strict();
const originalPayloadSchema=z.object({operation_id:ref,consumer_id:ref,native_user_id:id,native_key_id:id,group_id:id,marker:z.string().min(1).max(512),command_digest:sha,dispatch_id:ref}).strict();

export interface NativeKeySourcePorts {
 binding:RuntimeBinding;
 client:NativeSub2ApiClient;
 /** Resolve a private client session HANDLE, never a JWT, for this registered consumer/native user. */
 resolveUserSession:(consumerId:string,nativeUserId:string)=>Promise<string|undefined>;
 now:()=>string;
 maxPages?:number;
 /** Independent registry read port. MUST authenticate original signed receipts and issuer authority; never implement as snapshot.evidenceRecords[id]. */
 lookupEvidence?:(evidenceId:string)=>Promise<DomainRecord|undefined>;
 /** Re-read server-owned state after native I/O; required once identity policy is managed. */
 readState?:()=>Promise<PlatformState>;
}

/** Errors are bounded reason codes only: no upstream errors, JWTs, raw keys, payloads or session handles. */
export class NativeKeySourceError extends Error {
 constructor(readonly code:string){super(code);this.name='NativeKeySourceError';}
}
function requireFact(ok:unknown,code:string):asserts ok {if(!ok)throw new NativeKeySourceError(code);}
function parse<T>(schema:z.ZodType<T>,value:unknown,code:string):T {const r=schema.safeParse(value);requireFact(r.success,code);return r.data;}
function fresh(input:EvidenceInput,observation:NativeEvidenceObservation,now:string){
 const n=Date.parse(parse(time,now,'KEY_SOURCE_CLOCK_INVALID')),issued=Date.parse(parse(time,input.issued_at,'KEY_SOURCE_TIME_INVALID')),expires=Date.parse(parse(time,input.expires_at,'KEY_SOURCE_TIME_INVALID'));
 requireFact(input.issued_at===observation.observedAt&&issued<=n&&n-issued<=300000&&expires>n&&expires>issued&&expires-issued<=300000,'KEY_SOURCE_TIME_INVALID');
}
function sessionCheck(state:PlatformState,sessionId:string,userId:string,firstSend:string,now:string,environment:string){
 let idle:number;try{idle=nativeKeySessionPolicy(state,{environment,now,sessionId}).idleTtlMs;}catch{throw new NativeKeySourceError('KEY_SOURCE_IDENTITY_POLICY_REJECTED');}
 const matches=Object.entries(state.sessions).filter(([key,s])=>key===sessionId||s.sessionId===sessionId||s.session_id===sessionId);
 requireFact(matches.length===1,'KEY_SOURCE_ORIGINAL_SESSION_REQUIRED');
 const session=matches[0]![1];
 requireFact(['sessionId','userId','createdAt','expiresAt'].every((camel,index)=>{const snake=['session_id','user_id','created_at','expires_at'][index]!;return session[camel]===undefined||session[snake]===undefined||session[camel]===session[snake];}),'KEY_SOURCE_ORIGINAL_SESSION_REQUIRED');
 const created=text(session.createdAt??session.created_at),last=text(session.lastSeenAt??session.lastSeen??session.last_seen_at??session.createdAt??session.created_at),expires=text(session.expiresAt??session.expires_at);
 requireFact((session.sessionId===undefined||session.sessionId===sessionId)&&(session.session_id===undefined||session.session_id===sessionId)&&(session.userId??session.user_id)===userId&&session.audience==='app'&&!session.revokedAt&&!session.revoked_at&&session.simulation!==true&&(session.status===undefined||session.status==='active'||session.status==='completed'),'KEY_SOURCE_ORIGINAL_SESSION_REQUIRED');
 requireFact(time.safeParse(created).success&&time.safeParse(last).success&&time.safeParse(expires).success&&Date.parse(created)<=Date.parse(firstSend)&&Date.parse(last)>=Date.parse(created)&&Date.parse(last)<=Date.parse(now)&&Date.parse(expires)>Date.parse(now)&&Date.parse(last)+idle>Date.parse(now),'KEY_SOURCE_ORIGINAL_SESSION_REQUIRED');
}
function registryReceipt(row:DomainRecord|undefined,eid:string,kind:readonly string[],subject:string,target:string,binding:RuntimeBinding,now:string):DomainRecord {
 requireFact(row&&row.evidence_id===eid&&kind.includes(text(row.kind))&&row.subject_id===subject&&row.target_digest===target&&row.environment===binding.environment&&row.instance===binding.instance&&row.epoch===binding.epoch&&row.verification_method==='native_http_verifier'&&row.status==='verified'&&!row.revoked_at&&row.simulation!==true&&!!text(row.issuer_id)&&row.verified_by===row.issuer_id&&!!text(row.source_ref),'KEY_SOURCE_REGISTRY_PROOF_REJECTED');
 requireFact(time.safeParse(row.issued_at).success&&time.safeParse(row.expires_at).success&&time.safeParse(row.verified_at).success&&Date.parse(text(row.issued_at))<=Date.parse(now)&&Date.parse(text(row.verified_at))<=Date.parse(now)&&Date.parse(text(row.expires_at))>Date.parse(now)&&row.payload_digest===digest(row.payload),'KEY_SOURCE_REGISTRY_PROOF_REJECTED');
 const receipt={kind:row.kind,subject_id:row.subject_id,target_digest:row.target_digest,payload:row.payload,payload_digest:row.payload_digest,environment:row.environment,instance:row.instance,epoch:row.epoch,issued_at:row.issued_at,expires_at:row.expires_at,source_ref:row.source_ref,simulation:row.simulation??false};
 requireFact(row.receipt_digest===digest(receipt),'KEY_SOURCE_REGISTRY_PROOF_REJECTED');
 return row;
}

/**
 * Independent, read-only source verifier for native_key_readback only.
 * It neither signs nor registers evidence nor mutates state. Worker rawFacts are deliberately NEVER read.
 * The existing isolated attestor may sign only after this promise resolves. Missing source/registry/auth stays unknown.
 */
export async function verifyNativeKeySource(input:EvidenceInput,observation:NativeEvidenceObservation,state:PlatformState,ports:NativeKeySourcePorts):Promise<void> {
 try {await verify(input,observation,state,ports);}catch(error){if(error instanceof NativeKeySourceError)throw error;throw new NativeKeySourceError('KEY_SOURCE_UNCONFIRMED');}
}
async function verify(originalInput:EvidenceInput,originalObservation:NativeEvidenceObservation,originalState:PlatformState,ports:NativeKeySourcePorts):Promise<void>{
 // Detach all untrusted expectations before the first await. Nothing is copied back to the aggregate.
 const input=structuredClone(originalInput),state=structuredClone(originalState);
 const {kind,operationId,dispatchId,commandDigest,sourceRef,observedAt}=originalObservation;
 const observation:NativeEvidenceObservation={kind,operationId,dispatchId,commandDigest,sourceRef,observedAt,rawFacts:{},sourceEvidenceIds:[]};
 const binding=parse(runtimeBindingSchema,ports.binding,'KEY_SOURCE_BINDING_REJECTED');
 requireFact(binding.profile==='bff'&&state.demo===false&&input.simulation!==true&&input.kind==='native_key_readback'&&observation.kind==='native_http_readback','KEY_SOURCE_KIND_UNSUPPORTED');
 const p=parse(payloadSchema,input.payload,'KEY_SOURCE_PAYLOAD_REJECTED'),now=ports.now();fresh(input,observation,now);
 requireFact(input.environment===binding.environment&&input.instance===binding.instance&&input.epoch===binding.epoch&&input.subject_id===observation.operationId&&p.operation_id===input.subject_id&&p.dispatch_id===input.subject_id&&observation.dispatchId===input.subject_id&&input.target_digest===observation.commandDigest&&sha.safeParse(input.target_digest).success&&input.source_ref===observation.sourceRef&&p.observed_at===input.issued_at,'KEY_SOURCE_SCOPE_REJECTED');
 const op=state.operations[p.operation_id];
 requireFact(op&&op.operation_id===p.operation_id&&op.subject_type==='key'&&['create_key','update_key','revoke_key'].includes(text(op.kind))&&['running','submitting','result_unknown'].includes(text(op.status))&&op.remote_effect==='may_have_sent'&&op.simulation===false&&op.send_fence==='1'&&time.safeParse(op.first_send_at).success&&Date.parse(text(op.first_send_at))<=Date.parse(p.observed_at),'KEY_SOURCE_ORIGINAL_OPERATION_REQUIRED');
 const intent=obj(op.intent),ns=obj(intent.native_namespace),plan=obj(op.fixed_plan),body=obj(plan.body);
 requireFact(op.intent_digest===digest(intent)&&input.target_digest===op.intent_digest&&op.fixed_plan_digest===nativeConfigDigest(plan)&&p.command_digest==='sha256:'+op.fixed_plan_digest&&intent.fixed_plan_digest===op.fixed_plan_digest&&intent.key_ref_id===op.subject_id&&intent.send_fence===op.send_fence&&intent.request_session_id===op.request_session_id&&intent.request_user_id===op.user_id&&intent.first_send_at===op.first_send_at&&intent.expected_native_status===p.status&&intent.expected_group===p.group_id,'KEY_SOURCE_PLAN_DIGEST_REJECTED');
 requireFact(intent.environment===binding.environment&&intent.native_instance===binding.instance&&intent.native_epoch===binding.epoch&&ns.environment===binding.environment&&ns.instance===binding.instance&&ns.epoch===binding.epoch&&plan.native_environment===binding.environment&&plan.native_instance===binding.instance&&plan.native_epoch===binding.epoch,'KEY_SOURCE_NAMESPACE_REJECTED');
 requireFact(intent.consumer_id===p.consumer_id&&op.consumer_id===p.consumer_id&&intent.native_user_ref===p.native_user_id&&plan.native_user_id===p.native_user_id&&plan.operation_id===p.operation_id&&plan.actor==='user:'+p.native_user_id&&intent.native_actor_ref===plan.actor&&ns.actor_scope_ref===plan.actor&&op.native_actor===plan.actor&&plan.idempotency_key===intent.idempotency_key&&op.native_key===plan.idempotency_key&&plan.idempotency_key==='native-control:'+p.operation_id&&ns.credential_version_ref===intent.credential_version_ref&&!!text(ns.credential_version_ref)&&ns.contract_digest===intent.native_contract_digest&&sha.safeParse(ns.contract_digest).success&&time.safeParse(ns.created_at).success&&Date.parse(text(ns.created_at))<=Date.parse(text(op.first_send_at))&&same(intent.payload,body)&&intent.action==={create_key:'createKey',update_key:'updateKey',revoke_key:'revokeKey'}[text(op.kind)],'KEY_SOURCE_ORIGINAL_INTENT_REJECTED');
 requireFact(intent.request_digest===nativeRequestDigest(text(intent.action),{params:op.kind==='create_key'?{}:{id:text(op.subject_id)},body}),'KEY_SOURCE_ORIGINAL_INTENT_REJECTED');
 const consumer=state.consumers[p.consumer_id],owner=state.users[text(op.user_id)],key=state.keys[text(op.subject_id)];
 requireFact(consumer&&owner&&owner.id===op.user_id&&owner.status==='active'&&owner.roles.some(role=>role==='consumer'||role==='supplier')&&owner.consumerId===p.consumer_id&&consumer.consumer_id===p.consumer_id&&consumer.user_id===op.user_id&&consumer.status==='ready'&&consumer.barrier!==true&&consumer.simulation===false&&consumer.native_user_id===p.native_user_id&&consumer.environment===binding.environment&&consumer.native_instance===binding.instance&&consumer.native_epoch===binding.epoch,'KEY_SOURCE_OWNER_REJECTED');
 requireFact(key&&key.key_ref_id===op.subject_id&&key.consumer_id===p.consumer_id&&key.user_id===op.user_id&&key.native_instance===binding.instance&&key.native_epoch===binding.epoch&&key.simulation===false&&(key.native_environment===undefined||key.native_environment===binding.environment)&&id.safeParse(plan.expected_group).success&&plan.expected_group===p.group_id,'KEY_SOURCE_KEY_BINDING_REJECTED');
 requireFact(!!text(op.request_session_id),'KEY_SOURCE_ORIGINAL_SESSION_REQUIRED');
 sessionCheck(state,text(op.request_session_id),text(op.user_id),text(op.first_send_at),now,binding.environment);
 requireFact(typeof ports.lookupEvidence==='function','KEY_SOURCE_INDEPENDENT_REGISTRY_UNSUPPORTED');
 const policyId=text(op.native_key_policy_evidence_id),policyDigest=text(op.native_key_policy_digest);
 requireFact(policyId===intent.native_key_policy_evidence_id&&policyDigest===intent.native_key_policy_digest,'KEY_SOURCE_POLICY_PROOF_REJECTED');
 requireFact(!!policyId&&sha.safeParse(policyDigest).success,'KEY_SOURCE_POLICY_PROOF_REQUIRED');
 const policyRow=registryReceipt(await ports.lookupEvidence(policyId),policyId,['native_key_policy'],binding.instance,policyDigest,binding,now),policy=parse(policySchema,policyRow.payload,'KEY_SOURCE_POLICY_PROOF_REJECTED');
 requireFact(policyDigest===digest(policy)&&same(policy,op.native_key_policy),'KEY_SOURCE_POLICY_PROOF_REJECTED');
 const identity=obj(policy.write_identity),groups=obj(policy.groups),profiles=obj(policy.access_profiles),fields=policy.key_fields;
 requireFact(identity.environment===binding.environment&&identity.instance===binding.instance&&identity.epoch===binding.epoch&&identity.credentialVersionRef===ns.credential_version_ref&&identity.contractDigest===ns.contract_digest&&identity.approvedAt===ns.created_at&&identity.contractDigest==='sha256:'+binding.native_artifact_sha256&&Date.parse(text(identity.approvedAt))<=Date.parse(text(policyRow.issued_at))&&Array.isArray(fields)&&fields.every(v=>v==='expiry'||v==='ip_allowlist')&&new Set(fields).size===fields.length&&id.safeParse(groups.official).success&&id.safeParse(groups.market).success&&groups.official!==groups.market&&[groups.official,groups.market].includes(p.group_id),'KEY_SOURCE_POLICY_PROOF_REJECTED');
 const effective=obj(intent.expected_policy),profile=obj(profiles[text(effective.access_profile_id)]),group=text(profile.group);
 requireFact(same(body.policy??key.policy,effective)&&effective.budget===null&&(!(consumer.official_only===true||owner.supplierId)||group==='official'||op.kind==='revoke_key'),'KEY_SOURCE_RESTRICTIONS_REJECTED');
 requireFact(['official','market'].includes(group)&&groups[group]===p.group_id,'KEY_SOURCE_EXPLICIT_GROUP_REQUIRED');
 requireFact(!Object.hasOwn(effective,'expires_at')||effective.expires_at===null||time.safeParse(effective.expires_at).success,'KEY_SOURCE_RESTRICTIONS_REJECTED');
 requireFact(effective.expires_at===p.expires_at&&(effective.expires_at===null||fields.includes('expiry')),'KEY_SOURCE_RESTRICTIONS_REJECTED');
 if(fields.includes('expiry'))requireFact(Object.hasOwn(effective,'expires_at')&&effective.expires_at===p.expires_at,'KEY_SOURCE_RESTRICTIONS_REJECTED');
 if(fields.includes('ip_allowlist'))requireFact(ips.safeParse(effective.ip_allowlist).success&&same(effective.ip_allowlist,p.ip_allowlist),'KEY_SOURCE_RESTRICTIONS_REJECTED');
 else requireFact(p.ip_allowlist.length===0&&(!Array.isArray(effective.ip_allowlist)||effective.ip_allowlist.length===0),'KEY_SOURCE_RESTRICTIONS_REJECTED');
 if(op.kind==='create_key'){
  requireFact(plan.native_key_id===null&&plan.native_name==='agk_'+p.operation_id.replaceAll('-','')&&p.name===plan.native_name&&p.status==='active','KEY_SOURCE_CREATE_BINDING_REJECTED');
  const receiptId=text(op.native_create_receipt_evidence_id)||text(op.native_key_mapping_evidence_id);requireFact(!!receiptId,'KEY_SOURCE_CREATE_ORIGINAL_PROOF_REQUIRED');
  const row=registryReceipt(await ports.lookupEvidence(receiptId),receiptId,['native_key_create_receipt','native_key_mapping'],p.operation_id,input.target_digest,binding,now);
  requireFact(Date.parse(text(row.issued_at))>=Date.parse(text(op.first_send_at))&&Date.parse(text(row.issued_at))<=Date.parse(p.observed_at),'KEY_SOURCE_CREATE_ORIGINAL_PROOF_REJECTED');
  if(row.kind==='native_key_create_receipt'){
   const fact=parse(originalPayloadSchema,row.payload,'KEY_SOURCE_CREATE_ORIGINAL_PROOF_REJECTED');
   requireFact(same(fact,{operation_id:p.operation_id,consumer_id:p.consumer_id,native_user_id:p.native_user_id,native_key_id:p.native_key_id,group_id:p.group_id,marker:plan.native_name,command_digest:p.command_digest,dispatch_id:p.operation_id}),'KEY_SOURCE_CREATE_ORIGINAL_PROOF_REJECTED');
  }else{
   // Existing mapping is an independently registered, complete readback, NOT an eight-field worker assertion.
   const fact=parse(payloadSchema,row.payload,'KEY_SOURCE_CREATE_ORIGINAL_PROOF_REJECTED');
   requireFact(fact.operation_id===p.operation_id&&fact.consumer_id===p.consumer_id&&fact.native_user_id===p.native_user_id&&fact.native_key_id===p.native_key_id&&fact.group_id===p.group_id&&fact.name===plan.native_name&&fact.command_digest===p.command_digest&&fact.dispatch_id===p.operation_id&&fact.observed_at===row.issued_at,'KEY_SOURCE_CREATE_ORIGINAL_PROOF_REJECTED');
   const n=Date.parse(fact.observed_at);requireFact(n>=Date.parse(text(op.first_send_at))&&n<=Date.parse(p.observed_at)&&Date.parse(now)-n<=300000,'KEY_SOURCE_CREATE_ORIGINAL_PROOF_REJECTED');
   const pages=fact.source_pages,total=pages[0]!.total,count=Math.max(1,Math.ceil(total/100));
   requireFact(total>0&&pages.length===count&&count<=(ports.maxPages??100)&&pages.every((page,index)=>page.page===index+1&&page.pages===count&&page.total===total)&&row.source_ref==='native-response-sha256:'+pages.at(-1)!.response_digest.slice(7),'KEY_SOURCE_CREATE_ORIGINAL_PROOF_REJECTED');
  }
 }else{
  requireFact(plan.native_key_id===p.native_key_id&&key.native_id===plan.native_key_id&&[groups.official,groups.market].includes(key.native_group_ref??key.native_group_id)&&(key.native_group_ref===undefined||key.native_group_id===undefined||key.native_group_ref===key.native_group_id),'KEY_SOURCE_KEY_BINDING_REJECTED');
  requireFact((typeof body.name!=='string'||p.name===body.name)&&(typeof body.enabled!=='boolean'||p.status===(body.enabled?'active':'inactive'))&&(op.kind!=='revoke_key'||p.status==='inactive'),'KEY_SOURCE_COMMAND_RESULT_REJECTED');
 }
 const maxPages=ports.maxPages??100;requireFact(Number.isSafeInteger(maxPages)&&maxPages>=1&&maxPages<=1000&&p.source_pages.length<=maxPages,'KEY_SOURCE_PAGE_LIMIT');
 const session=await ports.resolveUserSession(p.consumer_id,p.native_user_id);requireFact(typeof session==='string'&&/^session_[a-f0-9]{32}$/.test(session),'KEY_SOURCE_NATIVE_AUTH_REQUIRED');
 const seen=new Set<string>(),keys:z.infer<typeof normalizedKeySchema>[]=[],pages:z.infer<typeof pageFact>[]=[];let expectedTotal:string|undefined,expectedPages:string|undefined,lastSource='';
 for(let n=1;n<=maxPages;n++){
  const result=await ports.client.listKeys(session,{page:n,pageSize:100});
  requireFact(result.effectState==='none'&&!result.error&&!!result.data,'KEY_SOURCE_NATIVE_READ_UNCONFIRMED');
  const match=/^native-response-sha256:([a-f0-9]{64})$/.exec(result.evidenceRef??'');requireFact(match,'KEY_SOURCE_RAW_RESPONSE_DIGEST_REQUIRED');
  const page=parse(normalizedPageSchema,result.data,'KEY_SOURCE_NATIVE_PROJECTION_REJECTED');
  requireFact(page.page===String(n)&&page.pageSize==='100'&&BigInt(page.total)<=100000n&&BigInt(page.pages)>=1n&&BigInt(page.pages)<=BigInt(maxPages)&&BigInt(page.page)<=BigInt(page.pages),'KEY_SOURCE_PAGE_SCOPE_REJECTED');
  requireFact(expectedTotal===undefined||expectedTotal===page.total,'KEY_SOURCE_PAGINATION_DRIFT');
  requireFact(expectedPages===undefined||expectedPages===page.pages,'KEY_SOURCE_PAGINATION_DRIFT');expectedTotal=page.total;expectedPages=page.pages;
  const total=Number(page.total),count=Number(page.pages);requireFact(count===Math.max(1,Math.ceil(total/100))&&page.items.length===(n<count?100:total-(count-1)*100),'KEY_SOURCE_PAGE_GAP');
  for(const row of page.items){requireFact(row.userId===p.native_user_id&&!seen.has(row.id),'KEY_SOURCE_OWNER_OR_DUPLICATE_KEY');seen.add(row.id);keys.push(row);}
  pages.push({page:n,pages:count,total,response_digest:'sha256:'+match[1]!});lastSource=result.evidenceRef!;
  if(n===count)break;
 }
 requireFact(expectedTotal!==undefined&&expectedPages!==undefined&&pages.length===Number(expectedPages)&&keys.length===Number(expectedTotal)&&same(pages,p.source_pages)&&input.source_ref===lastSource,'KEY_SOURCE_COVERAGE_REJECTED');
 const found=keys.filter(row=>row.id===p.native_key_id);requireFact(found.length===1,'KEY_SOURCE_NATIVE_KEY_NOT_OBSERVED');
 const native=found[0]!;requireFact(native.userId===p.native_user_id&&native.groupId===p.group_id&&native.name===p.name&&native.prefix===p.prefix&&native.status===p.status&&native.expiresAt!==undefined&&native.expiresAt===p.expires_at&&native.ipAllowlist!==undefined&&same(native.ipAllowlist,p.ip_allowlist),'KEY_SOURCE_NATIVE_KEY_MISMATCH');
 if(op.kind==='create_key')requireFact(keys.filter(row=>row.name===plan.native_name).length===1,'KEY_SOURCE_CREATE_MARKER_COLLISION');
 // Native I/O is not authority to sign against a stale original session/policy.
 const current=ports.readState?await ports.readState():originalState,finalNow=ports.now();fresh(input,observation,finalNow);
 const initialPolicy=nativeKeySessionPolicy(state,{environment:binding.environment,now,sessionId:text(op.request_session_id)});
 requireFact(!initialPolicy.managed||typeof ports.readState==='function','KEY_SOURCE_CURRENT_STATE_REQUIRED');
 sessionCheck(current,text(op.request_session_id),text(op.user_id),text(op.first_send_at),finalNow,binding.environment);
 const identityState=(s:PlatformState)=>{const configs=Object.entries(s.configs).filter(([,row])=>row.kind==='identity_policy');return{configs,artifacts:configs.map(([,row])=>s.configArtifacts[text(row.artifact_ref)]??null),snapshots:configs.map(([,row])=>s.gates['config_snapshot/'+text(row.config_id)]??null),marker:s.gates['config_runtime/identity_policy']??null,sessions:Object.entries(s.sessions).filter(([key,row])=>key===op.request_session_id||row.sessionId===op.request_session_id||row.session_id===op.request_session_id)};};
 requireFact(same(identityState(current),identityState(state))&&same(current.operations[p.operation_id],op)&&same(current.users[text(op.user_id)],owner)&&same(current.consumers[p.consumer_id],consumer)&&same(current.keys[text(op.subject_id)],key),'KEY_SOURCE_CURRENT_AUTHORITY_CHANGED');
}
