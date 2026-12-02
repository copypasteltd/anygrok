import {test,expect} from 'vitest';
import {randomUUID,generateKeyPairSync} from 'node:crypto';
import {claimApprovedNativeDispatch,claimSupplyJob,requestSupplyRefresh,applySupplyJobOutcome,supplyProofPayload,registerEvidence,type SupplyJobProof,type DomainRecord} from '@anygrok/domain';
import {buildNormalizedUnit} from '../src/normalized-unit.js';
import {replayAuthoritativeProposal,type VerifiedCommandProposal,type VerifierServiceOptions} from '../src/normalized-verifier-service.js';
import {normalizedDigest} from '../src/normalized-validation.js';
import {isDispatchOnlyChange} from '../src/normalized-dispatch.js';
import {nativeSetup} from '../../../apps/worker/src/fixtures/supply-domain.js';
import {provisioningProducerFixture} from './fixtures/provisioning-producer.js';
const now='2026-12-02T00:00:00.000Z',expires='2026-12-02T00:00:30.000Z',options={environment:'synthetic',expectedRevision:'0',issuedAt:now,expiresAt:expires};
test('native provisioning replay uses the actual producer, frozen password reference and independent exact readback',async()=>{
 const f=provisioningProducerFixture(),requested=f.request();f.advance();f.claim(requested.operationId);
 const plan=f.freezeOriginalPlan(requested.operationId),source=f.readback(requested.operationId),applied=f.apply(requested.operationId,source);
 const setup=f.replaySetup(applied,'native_provision'),replay=await replayAuthoritativeProposal(setup.options,setup.unit);
 expect(replay.after).toEqual(applied.after);
 expect(f.unit({...applied,before:replay.before,after:replay.after})).toEqual(setup.unit);
 expect(replay.after.consumers[requested.consumerId]).toMatchObject({status:'ready',native_user_id:'123',native_password_ref:plan.passwordSecretRef});
 expect(replay.after.evidenceRecords[source.evidence.id]).toMatchObject({source_raw_digest:source.evidence.rawDigest,payload:{operation_id:requested.operationId}});
 const original=setup.getProposal(),body=original.input!.body as DomainRecord;
 setup.setProposal({...original,input:{...original.input!,body:{...body,password_secret_ref:'different'}}});
 await expect(replayAuthoritativeProposal(setup.options,setup.unit)).rejects.toThrow(/ORIGINAL_PROVISION_PLAN_PROOF/);
 setup.setProposal(original);
 const lookup=setup.options.lookup;
 setup.options.lookup=async id=>{const proof=await lookup(id);if(id!==source.evidence.id||!proof)return proof;const missing=structuredClone(proof);delete missing.rawDigest;return missing;};
 await expect(replayAuthoritativeProposal(setup.options,setup.unit)).rejects.toThrow(/PROVISION_INDEPENDENT_SOURCE_REQUIRED/);
 expect(f.state).toEqual(applied.after);
});
test('supply stage replay derives facts from independently stored proof and original command, not caller outcome',async()=>{
 const fixture=nativeSetup(),resource=fixture.bind();requestSupplyRefresh(fixture.context({},String(resource.resource_id)),resource);const op=Object.values(fixture.state.operations).at(-1)!,claim=claimSupplyJob(fixture.state,fixture.deps,String(op.operation_id))!,before=structuredClone(fixture.state),after=structuredClone(before),eid=randomUUID(),proof:SupplyJobProof={evidenceIds:[eid],observedAt:fixture.deps.now(),facts:{stage:'supply_refresh',userId:claim.command.userId,nativeAccountId:claim.command.nativeAccountId!,health:'healthy',observedAt:fixture.deps.now(),sourceUpdatedAt:null,includedRemaining:null,unit:null,source:'synthetic-http'}};
 const payload=supplyProofPayload(claim.command,proof),source={id:eid,kind:'native_supply_refresh',subjectId:claim.command.operationId,environment:fixture.deps.environment!,instance:claim.command.namespace.instanceId,epoch:claim.command.namespace.instanceEpoch,issuer:'native-source',method:'native_http_verifier' as const,sourceRef:'synthetic-refresh',payload,payloadDigest:normalizedDigest(payload),targetDigest:claim.command.commandDigest,rawDigest:normalizedDigest('original-readback'),issuedAt:fixture.deps.now(),expiresAt:'2027-01-01T00:00:00.000Z',revokedAt:null};
 registerEvidence(after,{evidence_id:eid,kind:source.kind,subject_id:source.subjectId,target_digest:source.targetDigest,payload,environment:source.environment,instance:source.instance,epoch:source.epoch,issued_at:source.issuedAt,expires_at:source.expiresAt,source_ref:source.sourceRef,simulation:false},fixture.deps,{authorityId:source.issuer,method:source.method,environment:source.environment,allowedKinds:[source.kind],verify:r=>normalizedDigest(r.payload)===source.payloadDigest});after.evidenceRecords[eid]!.source_raw_digest=source.rawDigest;applySupplyJobOutcome(after,fixture.deps,claim,{kind:'confirmed',proof});
 const unit=buildNormalizedUnit(before,after,[],{...options,environment:source.environment}),proposal:VerifiedCommandProposal={id:unit.id,environment:source.environment,expectedRevision:'0',expectedStateDigest:unit.stateDigest,kind:'supply_stage',subjectId:claim.command.operationId,evidenceId:eid,evidenceIds:[eid],actorSessionId:null,operationId:null,input:{params:{},query:{},headers:{},body:{send_fence:claim.command.sendFence,mode:claim.mode}},generatedIds:[],occurredAt:fixture.deps.now(),expiresAt:expires},keys=generateKeyPairSync('ed25519'),service:VerifierServiceOptions={environment:source.environment,serviceToken:'synthetic',signer:{issuer:'v',keyId:'1',...keys},trustedSourceIssuers:[],trustedCommandIssuers:[],transaction:async fn=>fn({} as never),readSnapshot:async()=>({state:before,revision:'0'}),lookup:async id=>id===eid?source:undefined,loadProposal:async()=>proposal,persistProposal:async()=>{},now:()=>now};
 const replay=await replayAuthoritativeProposal(service,unit);expect(normalizedDigest(replay.after)).toBe(unit.stateDigest);(proposal.input!.body as Record<string,unknown>).send_fence='999';await expect(replayAuthoritativeProposal(service,unit)).rejects.toThrow(/ORIGINAL_SUPPLY_STAGE_PLAN_PROOF/);
});
test('actual native scheduling cannot claim another subject, a rewritten frozen intent or an unapproved namespace',()=>{
 for(const mode of ['subject','intent','namespace','policy'] as const){
  const f=provisioningProducerFixture(),requested=f.request(),op=f.state.operations[requested.operationId]!,intent=op.intent as DomainRecord;
  if(mode==='subject')op.subject_id=randomUUID();
  if(mode==='intent')intent.initial_balance='1';
  if(mode==='namespace')intent.native_namespace={...(intent.native_namespace as DomainRecord),contract_digest:'sha256:'+'f'.repeat(64)};
  if(mode==='policy')delete f.state.configs[f.ids.integrationPolicy];
  // Even a caller-recomputed intent digest must not replace the independently approved original.
  if(mode==='intent'||mode==='namespace')op.intent_digest=normalizedDigest(intent);
  const before=structuredClone(f.state);
  expect(()=>claimApprovedNativeDispatch(f.state,f.deps,requested.operationId)).toThrow(mode==='policy'?/POLICY_NOT_READY/:mode==='namespace'?/NATIVE_NAMESPACE_CHANGED/:mode==='intent'?/PROVISIONING_GROUP_MISMATCH/:/PROVISIONING_SCOPE_MISMATCH/);
  expect(f.state).toEqual(before);expect(op.remote_effect).toBe('not_sent');
 }
});
test('actual native claim replays the complete unit from independent capability and human approval originals',async()=>{
 const f=provisioningProducerFixture(),requested=f.request();f.advance();const claimed=f.claim(requested.operationId);
 const setup=f.replaySetup(claimed,'native_claim'),lookup=setup.options.lookup,seen:string[]=[];
 setup.options.lookup=async id=>{seen.push(id);return lookup(id);};
 const replay=await replayAuthoritativeProposal(setup.options,setup.unit);
 expect(replay.after).toEqual(claimed.after);
 expect(f.unit({...claimed,before:replay.before,after:replay.after})).toEqual(setup.unit);
 const config=claimed.before.configs[f.ids.integrationPolicy]!,capabilityIds=config.evidence_refs as string[];
 const approvalIds=(config.approval_ids as string[]).flatMap(id=>claimed.before.approvals[id]!.evidence_refs as string[]);
 for(const id of [...capabilityIds,...approvalIds]){expect(seen).toContain(id);expect(f.rows.get(id)?.rawDigest).toMatch(/^sha256:[a-f0-9]{64}$/);}
 expect(capabilityIds.map(id=>f.rows.get(id)?.kind).sort()).toEqual(['native_user_delegation','standard_groups']);
 expect(approvalIds.map(id=>f.rows.get(id)?.kind)).toEqual(['policy_approval']);
});
test('native claim never trusts aggregate-only capability or approval rows without independent raw originals',async()=>{
 for(const mode of ['capabilityMissing','rawDigestMissing','approvalMissing'] as const){
  const f=provisioningProducerFixture(),requested=f.request();f.advance();const claimed=f.claim(requested.operationId),setup=f.replaySetup(claimed,'native_claim');
  const config=claimed.before.configs[f.ids.integrationPolicy]!,capabilityId=(config.evidence_refs as string[])[0]!;
  const approvalId=(claimed.before.approvals[(config.approval_ids as string[])[0]!]!.evidence_refs as string[])[0]!,target=mode==='approvalMissing'?approvalId:capabilityId;
  const lookup=setup.options.lookup;
  setup.options.lookup=async id=>{const proof=await lookup(id);if(id!==target||!proof)return proof;if(mode!=='rawDigestMissing')return undefined;const missing=structuredClone(proof);delete missing.rawDigest;return missing;};
  await expect(replayAuthoritativeProposal(setup.options,setup.unit)).rejects.toThrow(/PROVISION_INDEPENDENT_SOURCE_REQUIRED/);
  expect(f.state).toEqual(claimed.after);expect(claimed.before.operations[requested.operationId]!.remote_effect).toBe('not_sent');
 }
});
test('dispatch lane permits scheduling fields but never intent or original connector namespace changes',()=>{
 const before={kind:'provision',status:'queued',remote_effect:'not_sent',send_fence:'0',intent:{consumer:'one'},connector_binding:{instance:'one'}};
 expect(isDispatchOnlyChange(before,{...before,status:'running',remote_effect:'may_have_sent',send_fence:'1',first_send_at:now})).toBe(true);expect(isDispatchOnlyChange(before,{...before,status:'succeeded',remote_effect:'verified',effect_state:'confirmed'})).toBe(false);expect(isDispatchOnlyChange(before,{...before,intent:{consumer:'other'}})).toBe(false);expect(isDispatchOnlyChange(before,{...before,connector_binding:{instance:'other'}})).toBe(false);
});
