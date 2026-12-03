import {describe,expect,it} from 'vitest';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {applySupplyJobOutcome,claimSupplyJob,digest,nativeSupplyRefreshObservation,registerEvidence,requestSupplyRefresh,type DomainRecord,type EngineDependencies,type PlatformState} from '@anygrok/domain';
import {Context} from '../../domain/src/context.js';
import {nativeSetup} from '../../../apps/worker/src/fixtures/supply-domain.js';
import {replaySupplyHoldProposal,replaySupplyRefreshProposal} from '../src/supply-refresh-replay.js';
import {replayAuthoritativeProposal,type VerifiedCommandProposal,type VerifierServiceOptions} from '../src/normalized-verifier-service.js';
import {createNormalizedStoreUnit} from '../src/normalized-plan.js';
import {createPreparedUnitHttpPort} from '../src/prepared-unit-port.js';
import {signNormalizedUnit,VerifierPersistencePort} from '../src/normalized-unit.js';
import type {RelationalTransaction} from '../src/relational.js';
import type {TrustedNormalizedEvidence} from '../src/normalized-source-validation.js';
const NOW='2026-12-02T00:00:00.000Z',EXPIRY='2026-12-02T00:00:30.000Z';
function setup(){
 const f=nativeSetup(),original=f.bind(),rid=String(original.resource_id),replacements=new Map([['alice',randomUUID()],['bob',randomUUID()],['reviewer',randomUUID()],['supplier-alice',randomUUID()],['supplier-bob',randomUUID()],['supplier-reviewer',randomUUID()]]);
 const replace=(value:unknown):unknown=>typeof value==='string'?(replacements.get(value)??value):Array.isArray(value)?value.map(replace):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[replacements.get(k)??k,replace(v)])):value;
 const state=replace(f.state) as PlatformState,owner=state.users[replacements.get('alice')!]!,resource=state.supplies[rid]!;
 const deps:EngineDependencies={now:()=>NOW,id:randomUUID,demo:false,environment:'local-synthetic'};
 const context=new Context(state,deps,{userId:owner.id,roles:owner.roles,supplierId:owner.supplierId!,audience:'app'},{body:{},params:{},query:{},headers:{}});
 requestSupplyRefresh(context,resource);const op=state.operations[String(resource.last_operation_id)]??Object.values(state.operations).find(o=>o.kind==='supply_refresh')!;
 const claim=claimSupplyJob(state,deps,String(op.operation_id))!,c=claim.command;
 const upstream={requestedAccountId:c.nativeAccountId,source:'native_http_observation',classification:'upstream_snapshot_only',includedRemaining:null,entitlementVerified:false,snapshot:{source:'passive',grok_last_headers_seen_at:NOW,grok_last_status_code:'200',grok_quota_snapshot_state:'observed',grok_request_quota:{remaining:'999',limit:'1000'}},sourceUpdatedAt:NOW,sourceUpdatedAtKind:'last_headers_seen_at'};
 const projected=nativeSupplyRefreshObservation({command:c,account:{id:c.nativeAccountId,platform:'grok',type:'oauth',status:'active',schedulable:false,groupIds:['303']},usage:upstream,observedAt:NOW,maxSnapshotAgeMs:10000});
 const capId=randomUUID(),outerId=randomUUID(),facts={...projected.facts,capacityEvidenceIds:[capId]},records=new Map<string,TrustedNormalizedEvidence>();
 const make=(id:string,kind:string,subjectId:string,payload:DomainRecord):TrustedNormalizedEvidence=>({id,kind,subjectId,targetDigest:c.commandDigest,environment:c.namespace.environment,instance:c.namespace.instanceId,epoch:c.namespace.instanceEpoch,issuer:'synthetic-refresh-verifier',method:'native_http_verifier',sourceRef:'native-supply-refresh-sha256:'+digest('response').slice(7)+':'+c.dispatchId+':'+(kind==='capacity_observation'?'capacity:':'')+NOW,payload,payloadDigest:digest(payload),rawDigest:digest({id,payload}),issuedAt:NOW,expiresAt:EXPIRY,revokedAt:null});
 records.set(capId,make(capId,'capacity_observation',rid,projected.capacityPayload));
 records.set(outerId,make(outerId,'native_supply_refresh',c.operationId,{operation_id:c.operationId,dispatch_id:c.dispatchId,user_id:c.userId,authorization_id:c.authorizationId,resource_id:c.resourceId,binding_epoch:c.bindingEpoch,native_account_id:c.nativeAccountId,observed_at:NOW,facts:facts as unknown as DomainRecord}));
 const hydrate=(before=state)=>{const after=structuredClone(before);for(const e of records.values()){registerEvidence(after,{evidence_id:e.id,kind:e.kind,subject_id:e.subjectId,target_digest:e.targetDigest!,payload:e.payload,environment:e.environment,instance:e.instance!,epoch:e.epoch!,issued_at:e.issuedAt,expires_at:e.expiresAt,source_ref:e.sourceRef,simulation:false},deps,{authorityId:e.issuer,method:e.method,environment:e.environment,allowedKinds:[e.kind],verify:()=>true});after.evidenceRecords[e.id]!.source_raw_digest=e.rawDigest!;}return after;};
 const proposal:VerifiedCommandProposal={id:randomUUID(),environment:deps.environment!,expectedRevision:'0',expectedStateDigest:'',kind:'supply_stage',subjectId:c.operationId,evidenceId:outerId,evidenceIds:[capId,outerId],actorSessionId:null,operationId:null,input:{body:{mode:claim.mode,send_fence:c.sendFence},params:{},query:{},headers:{}},generatedIds:[],occurredAt:NOW,expiresAt:EXPIRY};
 const lookup=async(id:string)=>records.get(id);
 const replay=async(after=hydrate(),before=state,p=proposal,now=NOW)=>{await replaySupplyRefreshProposal(before,after,deps,p,lookup,now);return after;};
 const hold=():VerifiedCommandProposal=>({...proposal,kind:'supply_hold',evidenceId:null,evidenceIds:[],generatedIds:[randomUUID()],input:{body:{mode:claim.mode,send_fence:c.sendFence,lease_token:c.leaseToken,command_digest:c.commandDigest,reason_code:'SUPPLY_REFRESH_SOURCE_UNAVAILABLE',outcome_kind:'unknown'},params:{},query:{},headers:{}}});
 return{state,deps,resource,claim,records,capId,outerId,facts,hydrate,proposal,lookup,replay,hold};
}
describe('authoritative supply refresh replay',()=>{
 it('replays exactly, preserving unknown capacity and financial, policy, pause and isolation state',async()=>{
  const f=setup(),after=await f.replay(),r=after.supplies[String(f.resource.resource_id)]!;
  expect(after.operations[f.claim.command.operationId]!.status).toBe('succeeded');expect(r.health).toBe('healthy');expect((r.capacity_observation as DomainRecord).included_remaining).toBeNull();
  for(const key of ['journals','fundingLots','allocations','payments','creditOperations','configs'] as const)expect(after[key]).toEqual(f.state[key]);
  for(const key of ['control_barrier','effective_schedulability','sharing','policy','paid_isolation'])expect(r[key]).toEqual(f.resource[key]);
  const original=f.hydrate();applySupplyJobOutcome(original,f.deps,f.claim,{kind:'confirmed',proof:{evidenceIds:[f.outerId],observedAt:NOW,facts:f.facts}});expect(after).toEqual(original);
 });
 it('rejects altered hydrated rows even when the independent lookup is correct',async()=>{
  const f=setup();for(const mutate of [(r:DomainRecord)=>{r.source_ref='forged';},(r:DomainRecord)=>{r.source_raw_digest=digest('forged');},(r:DomainRecord)=>{r.issuer_id='forged';}]){const after=f.hydrate();mutate(after.evidenceRecords[f.capId]!);await expect(f.replay(after)).rejects.toThrow();}
 });
 it('looks up preexisting evidence again and rejects revocation, absence, wrong authority and fence',async()=>{
  for(const change of ['revoked','absent','method','fence','source_ref'] as const){const f=setup(),before=f.hydrate(),after=structuredClone(before);if(change==='revoked')f.records.get(f.capId)!.revokedAt=NOW;else if(change==='absent')f.records.delete(f.outerId);else if(change==='method')f.records.get(f.outerId)!.method='independent_reconciliation';else if(change==='source_ref')f.records.get(f.capId)!.sourceRef=f.records.get(f.outerId)!.sourceRef;else f.proposal.input!.body={mode:'dispatch',send_fence:'99'};await expect(f.replay(after,before)).rejects.toThrow();}
 });
 it('rejects invented quantity, health and unchecked nested receipts even if re-signed by the fixture',async()=>{
  for(const change of ['quantity','health','nested','extra'] as const){const f=setup(),outer=f.records.get(f.outerId)!,facts=outer.payload.facts as DomainRecord;if(change==='quantity'){facts.includedRemaining='9';facts.unit='request';}else if(change==='health')facts.health='exhausted';else if(change==='nested')facts.capacityEvidenceIds=[];else f.proposal.evidenceIds.push(randomUUID());outer.payloadDigest=digest(outer.payload);outer.rawDigest=digest(outer.payload);await expect(f.replay()).rejects.toThrow();}
 });
 it('rejects expired snapshot health at actual verifier time and future observation',async()=>{
  const f=setup();await expect(f.replay(f.hydrate(),f.state,f.proposal,'2026-12-02T00:00:10.001Z')).rejects.toThrow();f.proposal.occurredAt='2026-12-01T23:59:59.999Z';await expect(f.replay()).rejects.toThrow();
 });
 it('replays typed unknown/unsupported holds with exact generated reconciliation IDs',()=>{
  for(const kind of ['unknown','unsupported'] as const){const f=setup(),p=f.hold(),after=structuredClone(f.state);(p.input!.body as DomainRecord).outcome_kind=kind;let cursor=0;const d={...f.deps,id:()=>p.generatedIds[cursor++]!};replaySupplyHoldProposal(f.state,after,d,p,NOW);expect(cursor).toBe(1);expect(after.operations[p.subjectId]!.status).toBe('result_unknown');expect(after.operations[p.subjectId]!.handling_case_id).toBe(p.generatedIds[0]);expect(after.supplies[String(f.resource.resource_id)]!.capacity_refresh_failed).toBe(true);}
 });
 it('rejects hold shape extensions, forged terminal state, stale lease and replaced fence',()=>{
  for(const change of ['extra','terminal','lease','fence','confirmed'] as const){const f=setup(),p=f.hold();if(change==='extra')(p.input!.body as DomainRecord).status='succeeded';else if(change==='terminal')f.state.operations[p.subjectId]!.status='succeeded';else if(change==='lease')(p.input!.body as DomainRecord).lease_token=randomUUID();else if(change==='fence'){f.state.operations[p.subjectId]!.stage_fence='2';}else(p.input!.body as DomainRecord).outcome_kind='confirmed';expect(()=>replaySupplyHoldProposal(f.state,structuredClone(f.state),f.deps,p,NOW)).toThrow();}
 });
 it('passes the real PreparedUnitPort and authoritative VerifierPersistencePort using fake SQL only',async()=>{
  const f=setup(),after=await f.replay(),unit=createNormalizedStoreUnit(f.state,after,{environment:f.deps.environment!,expectedRevision:'0',issuedAt:NOW,expiresAt:EXPIRY}),keys=generateKeyPairSync('ed25519'),signer={issuer:'synthetic-unit-verifier',keyId:'fixture-key',...keys};let proposal=f.proposal,writes=0;
  const tx:RelationalTransaction={async $executeRaw(q){expect(q.join('?')).toContain('normalized_prepared_units');writes++;return 1;},async $queryRaw<T>():Promise<T>{return[{unit_digest:unit.digest.slice(7),state_digest:unit.stateDigest.slice(7)}] as T;}};
  const options:VerifierServiceOptions={environment:f.deps.environment!,serviceToken:'synthetic',signer,trustedSourceIssuers:[],trustedCommandIssuers:[],readSnapshot:async()=>({state:f.state,revision:'0'}),lookup:f.lookup,loadProposal:async()=>proposal,persistProposal:async()=>{},transaction:async fn=>fn(tx),now:()=>NOW};
  const port=createPreparedUnitHttpPort({endpoint:'https://verifier.invalid/prepare-unit',environment:f.deps.environment!,authorization:async()=>'synthetic-fixture',fetch:async(input,init)=>{if(new URL(String(input)).pathname==='/proposals'){proposal=(JSON.parse(String(init?.body)) as {proposal:VerifiedCommandProposal}).proposal;return Response.json({});}await new VerifierPersistencePort(tx,[{issuer:signer.issuer,keyId:signer.keyId,environment:f.deps.environment!,publicKey:keys.publicKey}],f.deps.environment!,f.lookup,u=>replayAuthoritativeProposal(options,u)).persist(signNormalizedUnit(unit,signer));return Response.json({unit_id:unit.id,digest:unit.digest});}});
  await port.prepare({before:f.state,after,unit,proposal:{kind:f.proposal.kind,subjectId:f.proposal.subjectId,evidenceId:f.proposal.evidenceId,evidenceIds:f.proposal.evidenceIds,actorSessionId:null,operationId:null,input:f.proposal.input,generatedIds:[],occurredAt:NOW}});expect(writes).toBe(1);
 });
});
