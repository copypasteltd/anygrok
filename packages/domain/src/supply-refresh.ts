import type {DomainRecord,PlatformState,EngineDependencies} from './types.js';
import {assertEvidenceRecords} from './evidence-registry.js';
import type {SupplyJobCommand,SupplyProofFacts} from './supply-jobs.js';
import {assert,digest,object,utc} from './utils.js';
export type SupplyRefreshFacts=Extract<SupplyProofFacts,{stage:'supply_refresh'}>;
const integer=(v:unknown):v is string=>typeof v==='string'&&/^(0|[1-9][0-9]{0,18})$/.test(v)&&BigInt(v)<=9223372036854775807n;
function exact(v:unknown,keys:readonly string[]):DomainRecord{assert(v!==null&&typeof v==='object'&&!Array.isArray(v),'SUPPLY_USAGE_OBJECT_REQUIRED');const r=v as DomainRecord;assert(Object.keys(r).every(k=>keys.includes(k)),'SUPPLY_USAGE_FIELDS_REJECTED');return r;}
function timestamp(v:unknown):string{assert(typeof v==='string'&&v.length<=40&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v)),'SUPPLY_USAGE_TIME_INVALID');return utc(v);}
function snapshot(value:unknown,now:number):DomainRecord{
 const r=exact(value,['source','updated_at','grok_request_quota','grok_token_quota','grok_retry_after_seconds','grok_entitlement_status','grok_quota_snapshot_state','grok_last_quota_probe_at','grok_last_headers_seen_at','grok_last_status_code','needs_reauth','is_forbidden','error_code','upstream_error_present']);
 const clean:DomainRecord={};for(const[k,v]of Object.entries(r)){
  if(k==='updated_at'){timestamp(v);continue;} // Native fallback construction time must not be signed as fresh source time.
  if(k==='source'){assert(v==='active'||v==='passive','SUPPLY_USAGE_SOURCE_INVALID');clean[k]=v;}
  else if(k==='grok_request_quota'||k==='grok_token_quota'){const q=exact(v,['limit','remaining','reset_unix','reset_at']),c:DomainRecord={};for(const[n,x]of Object.entries(q)){if(n==='reset_at')c[n]=timestamp(x);else{assert(integer(x),'SUPPLY_USAGE_QUOTA_INVALID');c[n]=x;}}if(typeof c.limit==='string'&&typeof c.remaining==='string')assert(BigInt(c.remaining)<=BigInt(c.limit),'SUPPLY_USAGE_QUOTA_INVALID');clean[k]=c;}
  else if(k==='grok_last_quota_probe_at'||k==='grok_last_headers_seen_at'){const t=timestamp(v);assert(Date.parse(t)<=now,'SUPPLY_USAGE_FUTURE_SOURCE');clean[k]=t;}
  else if(k==='grok_retry_after_seconds'||k==='grok_last_status_code'){assert(integer(v),'SUPPLY_USAGE_INTEGER_INVALID');if(k==='grok_last_status_code')assert(BigInt(v)>=100n&&BigInt(v)<=599n,'SUPPLY_USAGE_HTTP_STATUS_INVALID');clean[k]=v;}
  else if(k==='needs_reauth'||k==='is_forbidden'){assert(typeof v==='boolean','SUPPLY_USAGE_FLAG_INVALID');clean[k]=v;}
  else if(k==='upstream_error_present'){assert(v===true,'SUPPLY_USAGE_FLAG_INVALID');clean[k]=true;}
  else if(k==='error_code'){assert(typeof v==='string'&&['quota_unknown','unauthenticated','forbidden','rate_limited','spending_limit','unrecognized'].includes(v),'SUPPLY_USAGE_ERROR_INVALID');clean[k]=v;}
  else if(k==='grok_entitlement_status'){assert(v==='forbidden','SUPPLY_USAGE_ENTITLEMENT_HINT_REJECTED');clean[k]=v;}
  else if(k==='grok_quota_snapshot_state'){assert(typeof v==='string'&&['billing_observed','observed','no_headers','unknown_until_first_response'].includes(v),'SUPPLY_USAGE_SNAPSHOT_INVALID');clean[k]=v;}
 }return clean;
}
/** Common authority-neutral projection. Native quota/health never establishes included allowance or an entitlement grant. */
export function nativeSupplyRefreshObservation(input:{command:SupplyJobCommand;account:unknown;usage:unknown;observedAt:string;maxSnapshotAgeMs:number}):{facts:SupplyRefreshFacts;capacityPayload:DomainRecord}{
 const {command:c}=input;assert(c.stage==='supply_refresh'&&c.resourceId&&c.bindingEpoch&&c.nativeAccountId&&/^[1-9][0-9]{0,18}$/.test(c.nativeAccountId),'SUPPLY_REFRESH_COMMAND_REQUIRED');
 const at=timestamp(input.observedAt),now=Date.parse(at);assert(Number.isSafeInteger(input.maxSnapshotAgeMs)&&input.maxSnapshotAgeMs>=1000&&input.maxSnapshotAgeMs<=600000,'SUPPLY_REFRESH_AGE_POLICY_REQUIRED');
 const a=object(input.account);assert(a.id===c.nativeAccountId&&a.platform==='grok'&&a.type==='oauth'&&['active','inactive','error'].includes(String(a.status))&&typeof a.schedulable==='boolean'&&Array.isArray(a.groupIds)&&a.groupIds.every(v=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v))&&new Set(a.groupIds).size===a.groupIds.length,'SUPPLY_REFRESH_ACCOUNT_MISMATCH');
 const u=exact(input.usage,['requestedAccountId','source','classification','includedRemaining','entitlementVerified','snapshot','sourceUpdatedAt','sourceUpdatedAtKind']);assert(u.requestedAccountId===c.nativeAccountId&&u.source==='native_http_observation'&&u.classification==='upstream_snapshot_only'&&u.includedRemaining===null&&u.entitlementVerified===false,'SUPPLY_REFRESH_USAGE_SCOPE_REQUIRED');
 const s=snapshot(u.snapshot,now),kind=u.sourceUpdatedAtKind,stamp=u.sourceUpdatedAt;
 if(stamp!==undefined||kind!==undefined)assert(typeof stamp==='string'&&(kind==='last_headers_seen_at'||kind==='last_quota_probe_at')&&s['grok_'+kind]!==undefined&&timestamp(stamp)===s['grok_'+kind],'SUPPLY_REFRESH_SOURCE_TIME_MISMATCH');
 const sourceUpdatedAt=typeof stamp==='string'?timestamp(stamp):null,fresh=sourceUpdatedAt!==null&&now-Date.parse(sourceUpdatedAt)<=input.maxSnapshotAgeMs;
 const status=typeof s.grok_last_status_code==='string'?s.grok_last_status_code:null;
 let health:SupplyRefreshFacts['health']='unknown';
 if(fresh){if(s.needs_reauth===true||s.is_forbidden===true||['unauthenticated','forbidden'].includes(String(s.error_code))||s.grok_entitlement_status==='forbidden'||status==='401'||status==='403')health='reauth_required';
 else if(s.error_code==='rate_limited'||status==='429'||typeof s.grok_retry_after_seconds==='string'&&BigInt(s.grok_retry_after_seconds)>0n)health='rate_limited';
 else if(s.error_code==='spending_limit'||[s.grok_request_quota,s.grok_token_quota].some(q=>q&&typeof q==='object'&&!Array.isArray(q)&&q.remaining==='0'))health='exhausted';
 else if(a.status==='active'&&['billing_observed','observed'].includes(String(s.grok_quota_snapshot_state))&&status!==null&&BigInt(status)>=200n&&BigInt(status)<300n&&!s.error_code&&s.upstream_error_present!==true&&typeof s.grok_last_headers_seen_at==='string'&&now-Date.parse(s.grok_last_headers_seen_at)<=input.maxSnapshotAgeMs)health='healthy';}
 const upstreamObservation:DomainRecord={requested_account_id:c.nativeAccountId,account_status:a.status!,account_schedulable:a.schedulable,account_group_ids:[...a.groupIds].sort(),snapshot:s,source_updated_at_kind:kind??null,max_snapshot_age_ms:input.maxSnapshotAgeMs,classification:'upstream_snapshot_only',entitlement_verified:false};
 const facts:SupplyRefreshFacts={stage:'supply_refresh',userId:c.userId,nativeAccountId:c.nativeAccountId,health,observedAt:at,sourceUpdatedAt,includedRemaining:null,unit:null,source:'native_grok_usage_snapshot',upstreamObservation};
 const capacityPayload:DomainRecord={classification:'unknown',measurement_kind:'unknown',quantity:null,unit:null,observed_at:at,source_updated_at:sourceUpdatedAt,resource_id:c.resourceId,binding_epoch:c.bindingEpoch,user_id:c.userId,native_account_id:c.nativeAccountId,operation_id:c.operationId,dispatch_id:c.dispatchId,native_namespace:{environment:c.namespace.environment,instance_id:c.namespace.instanceId,instance_epoch:c.namespace.instanceEpoch},snapshot_digest:digest(upstreamObservation),coverage:{kind:'native_http_snapshot',classification:'upstream_snapshot_only',entitlement_verified:false,source_snapshot_fresh:fresh,max_snapshot_age_ms:input.maxSnapshotAgeMs}};
 return{facts,capacityPayload};
}

/** Recheck independently registered exact capacity evidence before any aggregate observation changes. */
export function assertSupplyRefreshFacts(state:PlatformState,deps:Pick<EngineDependencies,'now'>,command:SupplyJobCommand,facts:SupplyRefreshFacts):void {
 const now=utc(deps.now()),at=utc(facts.observedAt);assert(Date.parse(now)>=Date.parse(at)&&Date.parse(now)-Date.parse(at)<=30000,'SUPPLY_REFRESH_CURRENT_TIME_REQUIRED');
 assert(command.resourceId&&facts.userId===command.userId&&facts.nativeAccountId===command.nativeAccountId,'SUPPLY_REFRESH_FACT_SCOPE_REQUIRED');
 const ids=facts.capacityEvidenceIds;assert(Array.isArray(ids)&&ids.length===1&&typeof ids[0]==='string','SUPPLY_REFRESH_CAPACITY_PROOF_REQUIRED');
 const rows=assertEvidenceRecords(state,{ids,kind:'capacity_observation',subjectId:command.resourceId,targetDigest:command.commandDigest,environment:command.namespace.environment,instance:command.namespace.instanceId,epoch:command.namespace.instanceEpoch,now,methods:['native_http_verifier','independent_reconciliation','provider_signature']});
 const row=rows[0]!,payload=object(row.payload);assert(/^sha256:[a-f0-9]{64}$/.test(String(row.source_raw_digest))&&row.simulation===false,'SUPPLY_REFRESH_ORIGINAL_CAPACITY_REQUIRED');
 if(facts.upstreamObservation){
  const u=exact(facts.upstreamObservation,['requested_account_id','account_status','account_schedulable','account_group_ids','snapshot','source_updated_at_kind','max_snapshot_age_ms','classification','entitlement_verified']);
  assert(u.classification==='upstream_snapshot_only'&&u.entitlement_verified===false&&u.requested_account_id===command.nativeAccountId,'SUPPLY_REFRESH_ENTITLEMENT_NOT_PROVEN');
  const account={id:command.nativeAccountId,platform:'grok',type:'oauth',status:u.account_status,schedulable:u.account_schedulable,groupIds:u.account_group_ids};
  const usage={requestedAccountId:command.nativeAccountId,source:'native_http_observation',classification:'upstream_snapshot_only',includedRemaining:null,entitlementVerified:false,snapshot:u.snapshot,...(facts.sourceUpdatedAt===null?{}:{sourceUpdatedAt:facts.sourceUpdatedAt,sourceUpdatedAtKind:u.source_updated_at_kind})};
  const projected=nativeSupplyRefreshObservation({command,account,usage,observedAt:at,maxSnapshotAgeMs:Number(u.max_snapshot_age_ms)}),withoutId={...facts};delete withoutId.capacityEvidenceIds;
  assert(digest(withoutId)===digest(projected.facts)&&digest(payload)===digest(projected.capacityPayload),'SUPPLY_REFRESH_NATIVE_FACTS_MISMATCH');
  if(facts.health==='healthy')assert(facts.sourceUpdatedAt!==null&&Date.parse(now)-Date.parse(facts.sourceUpdatedAt)<=Number(u.max_snapshot_age_ms),'SUPPLY_REFRESH_SOURCE_BECAME_STALE');
 }else{
  assert(payload.classification==='included'&&payload.measurement_kind==='authoritative'&&payload.quantity===facts.includedRemaining&&payload.unit===facts.unit&&payload.resource_id===command.resourceId&&payload.binding_epoch===command.bindingEpoch&&payload.native_account_id===command.nativeAccountId&&payload.user_id===command.userId&&payload.operation_id===command.operationId&&payload.dispatch_id===command.dispatchId&&utc(payload.observed_at)===at&&payload.entitlement_verified===true,'SUPPLY_REFRESH_INCLUDED_CAPACITY_NOT_PROVEN');
 }
}
