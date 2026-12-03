import {randomUUID} from 'node:crypto';
import {describe,expect,it,vi} from 'vitest';
import {claimSupplyJob,digest,requestSupplyRefresh,supplyProofPayload,type DomainRecord,type EvidenceInput} from '@anygrok/domain';
import {grokUsageObservation,type AccountObservation,type NativeGrokUsageSnapshot,type RuntimeBinding} from '@anygrok/sub2api-adapter';
import {nativeSetup} from './fixtures/supply-domain.js';
import type {NativeEvidenceObservation} from './native-evidence.js';
import {NativeSupplyRefreshSource,type NativeSupplyRefreshObservation} from './supply-refresh-source.js';

function setup(){
 const f=nativeSetup(),resource=f.bind(),started=requestSupplyRefresh(f.context(),resource);
 const opId=String(((started.body as DomainRecord).operation as DomainRecord).operation_id),claim=claimSupplyJob(f.state,f.deps,opId)!,command=claim.command;
 const binding:RuntimeBinding={environment:'local-synthetic',instance:'native-synthetic',epoch:'1',native_commit:'a'.repeat(40),native_artifact_sha256:'b'.repeat(64),config_sha256:'c'.repeat(64),adapter_version:'anygrok-sub2api-v0.5',schema_version:'native-http-v1',profile:'supply'};
 const account:AccountObservation={id:'101',name:'Synthetic account',platform:'grok',type:'oauth',status:'active',schedulable:false,groupIds:['303'],concurrencyLimit:1};
 const snapshot:NativeGrokUsageSnapshot={source:'active',updated_at:f.deps.now(),grok_quota_snapshot_state:'observed',grok_last_headers_seen_at:f.deps.now(),grok_last_status_code:'200',grok_request_quota:{limit:'100',remaining:'75'},grok_token_quota:{limit:'9007199254740993',remaining:'9007199254740992'}};
 let afterRead:(()=>void)|undefined;
 const registry=new Map<string,DomainRecord>(),lookupEvidence=vi.fn(async(id:string)=>structuredClone(registry.get(id)));
 const client={readAccount:vi.fn(async(id:string)=>({effectState:'confirmed' as const,data:structuredClone({...account,id}),evidenceRef:'native-response-sha256:'+'a'.repeat(64)})),readGrokUsage:vi.fn(async(id:string)=>{const data=grokUsageObservation(id,structuredClone(snapshot));afterRead?.();return {effectState:'confirmed' as const,data,evidenceRef:'native-response-sha256:'+'b'.repeat(64)};})};
 const source=new NativeSupplyRefreshSource({binding,readSnapshot:async()=>structuredClone(f.state),lookupEvidence,client,now:f.deps.now,maxSnapshotAgeMs:60000});
 function candidate(actual:NativeSupplyRefreshObservation,kind:'capacity_observation'|'native_supply_refresh'='capacity_observation',capacityId?:string){
  const at=actual.facts.observedAt,sourceRef=actual.sourceRef+':'+command.dispatchId+':'+(kind==='capacity_observation'?'capacity:'+at:at);
  const input:EvidenceInput={kind,subject_id:kind==='capacity_observation'?command.resourceId!:command.operationId,target_digest:command.commandDigest,payload:kind==='capacity_observation'?actual.capacityPayload:supplyProofPayload(command,{observedAt:at,evidenceIds:[],facts:{...actual.facts,capacityEvidenceIds:capacityId?[capacityId]:[]}}),environment:binding.environment,instance:binding.instance,epoch:binding.epoch,issued_at:at,expires_at:new Date(Date.parse(at)+60000).toISOString(),source_ref:sourceRef};
  const observation:NativeEvidenceObservation={kind:'native_http_readback',operationId:command.operationId,dispatchId:command.dispatchId,commandDigest:command.commandDigest,sourceRef,observedAt:at,rawFacts:{...structuredClone(actual.rawFacts),original_source_ref:actual.sourceRef},sourceEvidenceIds:[]};
  return {input,observation};
 }
 function originalCapacity(actual:NativeSupplyRefreshObservation){
  const c=candidate(actual),id=randomUUID();registry.set(id,{...structuredClone(c.input),evidence_id:id,payload_digest:digest(c.input.payload),status:'verified',revoked_at:null,simulation:false,verification_method:'native_http_verifier',issuer_id:'synthetic-source-attestor',verified_by:'synthetic-source-attestor',verified_at:f.deps.now(),source_raw_digest:digest({synthetic_original:'capacity receipt'})});return id;
 }
 return {f,resource,command,source,binding,client,snapshot,account,registry,lookupEvidence,candidate,originalCapacity,afterRead:(fn:()=>void)=>{afterRead=fn;}};
}

describe('independent native supply refresh source',()=>{
 it('reads the fixed account and fresh usage, keeps allowance unknown and ignores only helper-normalized updated_at',async()=>{
  const x=setup(),before=digest(x.f.state),actual=await x.source.observe(x.command,x.f.deps.now());
  expect(actual.facts).toMatchObject({health:'healthy',includedRemaining:null,unit:null,source:'native_grok_usage_snapshot'});
  expect(actual.capacityPayload).toMatchObject({classification:'unknown',measurement_kind:'unknown',quantity:null,coverage:{source_snapshot_fresh:true,entitlement_verified:false}});
  expect(Object.keys(actual.rawFacts).sort()).toEqual(['account','usage']);
  expect(actual.sourceRef).toBe('native-supply-refresh-sha256:'+digest({account_response_ref:'native-response-sha256:'+'a'.repeat(64),usage_response_ref:'native-response-sha256:'+'b'.repeat(64)}).slice(7));
  const c=x.candidate(actual);x.snapshot.updated_at='2026-12-01T23:59:59.000Z';
  await expect(x.source.verifyCandidate(c.input,c.observation)).resolves.toBeUndefined();
  expect(x.client.readAccount).toHaveBeenCalledTimes(2);expect(x.client.readGrokUsage).toHaveBeenNthCalledWith(2,'101');expect(digest(x.f.state)).toBe(before);
 });
 it('does not renew stale healthy source or an old candidate using new GET time',async()=>{
  const x=setup(),fresh=await x.source.observe(x.command,x.f.deps.now()),c=x.candidate(fresh);
  x.f.clock('2026-12-02T00:01:00.001Z');x.snapshot.updated_at=x.f.deps.now();
  const stale=await x.source.observe(x.command,x.f.deps.now());expect(stale.facts.health).toBe('unknown');expect(stale.capacityPayload.coverage).toMatchObject({source_snapshot_fresh:false});expect(stale.facts.sourceUpdatedAt).toBe('2026-12-02T00:00:00.000Z');
  await expect(x.source.verifyCandidate(c.input,c.observation)).rejects.toThrow('SUPPLY_REFRESH_SOURCE_TIME_INVALID');
 });
 it('rejects a future upstream source and future candidate issued time',async()=>{
  const x=setup();x.snapshot.grok_last_headers_seen_at='2026-12-02T00:00:01.000Z';
  await expect(x.source.observe(x.command,x.f.deps.now())).rejects.toThrow('SUPPLY_USAGE_FUTURE_SOURCE');
  x.snapshot.grok_last_headers_seen_at=x.f.deps.now();const actual=await x.source.observe(x.command,x.f.deps.now()),c=x.candidate(actual);c.input.issued_at='2026-12-02T00:00:01.000Z';c.observation.observedAt=c.input.issued_at;
  await expect(x.source.verifyCandidate(c.input,c.observation)).rejects.toThrow('SUPPLY_REFRESH_SOURCE_TIME_INVALID');
 });
 it('rejects before/after mapping and owner races without any writes',async()=>{
  for(const change of [(x:ReturnType<typeof setup>)=>{x.resource.native_account_id='102';},(x:ReturnType<typeof setup>)=>{x.resource.user_id='bob';},(x:ReturnType<typeof setup>)=>{x.f.state.bindingEpochs[String(x.resource.resource_id)+'/1']!.ownership_version_id='changed';}]){
   const x=setup();x.afterRead(()=>change(x));await expect(x.source.observe(x.command,x.f.deps.now())).rejects.toThrow(/SUPPLY_REFRESH_SOURCE_(MAPPING|BINDING)_REJECTED/);expect(x.client.readAccount).toHaveBeenCalledExactlyOnceWith('101');
  }
 });
 it('requires registered command/fence, exact candidate scope and independent current content',async()=>{
  const x=setup();await expect(x.source.observe({...x.command,sendFence:'999'},x.f.deps.now())).rejects.toThrow('SUPPLY_REFRESH_SOURCE_COMMAND_REJECTED');expect(x.client.readAccount).not.toHaveBeenCalled();
  const actual=await x.source.observe(x.command,x.f.deps.now()),wrong=x.candidate(actual);wrong.input.subject_id=randomUUID();await expect(x.source.verifyCandidate(wrong.input,wrong.observation)).rejects.toThrow('SUPPLY_REFRESH_SOURCE_CAPACITY_MISMATCH');
  const valid=x.candidate(actual);x.snapshot.grok_request_quota!.remaining='74';await expect(x.source.verifyCandidate(valid.input,valid.observation)).rejects.toThrow('SUPPLY_REFRESH_SOURCE_NATIVE_CONTENT_CHANGED');
 });
 it('verifies exactly one independent registry capacity receipt even before aggregate import; rejects revoked or unbound receipts',async()=>{
  const x=setup(),actual=await x.source.observe(x.command,x.f.deps.now()),id=x.originalCapacity(actual),outer=x.candidate(actual,'native_supply_refresh',id);
  expect(x.f.state.evidenceRecords[id]).toBeUndefined();await expect(x.source.verifyCandidate(outer.input,outer.observation)).resolves.toBeUndefined();expect(x.lookupEvidence).toHaveBeenCalledTimes(2);
  const row=x.registry.get(id)!;for(const patch of [{revoked_at:x.f.deps.now()},{source_raw_digest:null},{target_digest:digest('wrong command')},{instance:'wrong-instance'},{verified_at:'2026-12-02T00:00:01.000Z'}]){
   const saved=structuredClone(row);Object.assign(row,patch);await expect(x.source.verifyCandidate(outer.input,outer.observation)).rejects.toThrow('SUPPLY_REFRESH_SOURCE_CAPACITY_PROOF_REQUIRED');x.registry.set(id,saved);Object.assign(row,saved);x.registry.set(id,row);
  }
  (outer.input.payload.facts as DomainRecord).capacityEvidenceIds=[id,id];await expect(x.source.verifyCandidate(outer.input,outer.observation)).rejects.toThrow('SUPPLY_REFRESH_SOURCE_CAPACITY_PROOF_REQUIRED');
 });
 it('rejects current supply policy approval or authority revocation before and after native reads',async()=>{
  const before=setup();before.f.state.approvals['policy-approval']!.revoked_at=before.f.deps.now();await expect(before.source.observe(before.command,before.f.deps.now())).rejects.toThrow('SUPPLY_REFRESH_SOURCE_POLICY_REJECTED');expect(before.client.readAccount).not.toHaveBeenCalled();
  const after=setup();after.afterRead(()=>{after.f.state.evidenceRecords['evidence-commercial_supply']!.revoked_at=after.f.deps.now();});await expect(after.source.observe(after.command,after.f.deps.now())).rejects.toThrow('SUPPLY_REFRESH_SOURCE_POLICY_REJECTED');
 });
 it('rejects allowance escalation, raw extras and fabricated healthy facts with stale source',async()=>{
  const x=setup(),actual=await x.source.observe(x.command,x.f.deps.now()),c=x.candidate(actual);c.input.payload={...c.input.payload,classification:'included',measurement_kind:'included_remaining',quantity:'75',unit:'requests'};await expect(x.source.verifyCandidate(c.input,c.observation)).rejects.toThrow('SUPPLY_REFRESH_SOURCE_CAPACITY_MISMATCH');
  const extra=x.candidate(actual);extra.observation.rawFacts.headers={authorization:'synthetic rejected metadata'};await expect(x.source.verifyCandidate(extra.input,extra.observation)).rejects.toThrow('SUPPLY_REFRESH_SOURCE_RAW_FIELDS_REJECTED');
  x.f.clock('2026-12-02T00:02:00.000Z');const stale=await x.source.observe(x.command,x.f.deps.now()),id=x.originalCapacity(stale),outer=x.candidate(stale,'native_supply_refresh',id);(outer.input.payload.facts as DomainRecord).health='healthy';await expect(x.source.verifyCandidate(outer.input,outer.observation)).rejects.toThrow('SUPPLY_REFRESH_SOURCE_FACTS_MISMATCH');
 });
});
