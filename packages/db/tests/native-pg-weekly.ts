import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PlatformEngine} from '../../domain/src/engine.js';
import {object} from '../../domain/src/utils.js';
import {admitSessionProposal} from '../src/normalized-session-admission.js';
import {withNormalizedProposalContext,captureNormalizedId,type NormalizedProposalContext} from '../src/normalized-proposal-context.js';
import {runLocalTaskRuntimeOnce} from '../../../apps/worker/src/local-task-runtime.js';
import {PostgresStore} from '../src/postgres-store.js';
import {canonicalJson} from '../src/json.js';
import {replayAuthoritativeProposal} from '../src/normalized-verifier-service.js';
import {nativePgWeeklyFixture} from './fixtures/pg-weekly.js';
import {createNativePgHarness,type NativePgPorts} from './fixtures/native-pg-support.js';

/** Owner-run real PostgreSQL acceptance; all business data and original signers are synthetic. */
export async function runNativePgWeeklyAcceptance(ports:NativePgPorts){
 const steps:Array<{step:string;status:'PASS';[key:string]:unknown}>=[];let stage='fixture';
 const f=nativePgWeeklyFixture(ports.now);let harness:Awaited<ReturnType<typeof createNativePgHarness>>|undefined,reopened:PostgresStore|undefined;
 try{
  assert.ok(Date.parse(f.period.end)+3600000<=Date.parse(ports.now()));
  stage='owner_seed_and_originals';
  harness=await createNativePgHarness({ports,environment:f.environment,seed:f.state,originals:f.source.originals.values(),verifierOptions:{sessionHmacKey:f.sessionHmacKey,allowedSessionOrigins:f.origins},admitProposal:(proposal,before,options)=>{if(proposal.kind!=='engine')return proposal;const session=[f.requesterSession,f.reviewerSession].find(s=>s.sessionId===proposal.actorSessionId);assert.ok(session);return admitSessionProposal(before,proposal,session.proof,options,ports.now());}});
  const h=harness,originalLookup=h.verifierOptions.lookup;
  const original=await h.lookup(f.coverageId);assert.ok(original?.rawDigest?.startsWith('sha256:'));assert.equal(original?.revokedAt,null);
  // Only the persisted database registry is trusted. Clearing the capture map proves it is not the verifier lookup.
  f.source.originals.clear();
  steps.push({step:stage,status:'PASS',originalSource:'persistOriginalReceiptEnvelope/Ed25519',coverageEvidenceId:f.coverageId});
  for(const mode of ['absent','revoked'] as const){
   stage='independent_coverage_'+mode+'_rejects_positive_commit';const before=await h.readSnapshot();
   h.verifierOptions.lookup=async id=>{const found=await originalLookup(id);return id!==f.coverageId?found:mode==='absent'?undefined:found?{...found,revokedAt:ports.now()}:undefined;};
   try{await assert.rejects(()=>runLocalTaskRuntimeOnce(h.store,f.prepareDeps()),/WEEKLY_INDEPENDENT_SOURCE_REQUIRED/);}finally{h.verifierOptions.lookup=originalLookup;}
   const after=await h.readSnapshot();assert.equal(canonicalJson(after),canonicalJson(before));assert.equal(Object.keys(after.state.settlements).length,0);
   steps.push({step:stage,status:'PASS',aggregateRevision:after.revision,settlements:0});
  }
  stage='actual_weekly_worker_prepare';
  const result=await runLocalTaskRuntimeOnce(h.store,f.prepareDeps()),prepared=await h.store.read();
  assert.equal(result.wakeups,1);assert.equal(Object.keys(prepared.settlements).length,1);
  const batch=Object.values(prepared.settlements)[0]!;assert.equal(batch.status,'ready_for_review');
  assert.equal(batch.period_start,f.period.start);assert.equal(batch.period_end,f.period.end);assert.equal(batch.published_at,null);
  assert.equal(Object.keys(prepared.operations).length,1);assert.equal(Object.keys(prepared.outbox).length,2);
  assert.equal(Object.keys(prepared.journals).length,0);assert.equal(Object.keys(prepared.payouts).length,0);
  const proposal=[...h.proposals.values()].at(-1)!;assert.equal(proposal.kind,'weekly_prepare');assert.equal(proposal.generatedIds.length,4);assert.equal(proposal.actorSessionId,null);
  const normalized=await ports.source.$queryRaw`SELECT id::text,state,coverage_digest::text FROM anygrok_business.settlement_batches WHERE id=${String(batch.settlement_id)}::uuid`;
  assert.equal(normalized.length,1);assert.equal(normalized[0].state,'ready_for_review');
  const events=await ports.source.$queryRaw`SELECT id::text,business_key FROM anygrok_business.outbox_events WHERE aggregate_id=${String(batch.settlement_id)}::uuid`;assert.equal(events.length,2);
  steps.push({step:stage,status:'PASS',settlementId:batch.settlement_id,period:f.period,operations:1,outbox:2,generatedIds:proposal.generatedIds.length,normalizedRows:normalized.length});
  stage='formal_reopen_same_period_dedup';
  const beforeRestart=await h.readSnapshot();await h.store.close();
  reopened=await PostgresStore.open({demo:false,environment:f.environment,seed:f.state,databaseUrl:ports.runtimeUrl,nativeDatabaseUrl:ports.nativeIdentity,preparedUnitPort:h.preparedUnitPort,transactionTimeoutMs:20000,lockTimeoutMs:5000});
  assert.equal(canonicalJson(await reopened.read()),canonicalJson(prepared));
  const count=h.proposals.size,restart=await runLocalTaskRuntimeOnce(reopened,f.deps);
  assert.equal(restart.wakeups,0);assert.equal(restart.published,0);assert.equal(h.proposals.size,count);
  assert.equal(canonicalJson(await h.readSnapshot()),canonicalJson(beforeRestart));
  steps.push({step:stage,status:'PASS',aggregateRevision:beforeRestart.revision,newProposals:0,newSettlements:0,newOutbox:0});
  assert.equal(batch.settlement_id,f.settlementId);assert.equal(batch.evidence_digest,f.manifestDigest);
  stage='authenticated_independent_publication_review';
  const runEngine=async(command:typeof f.approvalRequest,approvalRequest=false)=>{
   const occurredAt=ports.now(),context:NormalizedProposalContext={kind:'engine',subjectId:command.input.params.id??command.operationId,actorSessionId:command.session.sessionId,operationId:command.operationId,input:command.input,evidenceId:null,evidenceIds:[],generatedIds:[],occurredAt};
   const planned=approvalRequest?[randomUUID(),f.approvalId]:[];
   const result=await withNormalizedProposalContext(context,()=>reopened!.transaction(state=>new PlatformEngine(state,{...f.deps,now:()=>occurredAt,id:()=>captureNormalizedId(planned.shift()??randomUUID())}).execute(command.operationId,command.session.actor,command.input)));
   assert.ok(result.status<300);const admitted=[...h.proposals.values()].at(-1)!;assert.equal(admitted.kind,'engine');assert.ok(admitted.admission?.signature);return result;
  };
  const requested=await runEngine(f.approvalRequest,true);assert.equal(object(requested.body).approval_id,f.approvalId);
  await runEngine(f.approvalDecision);await runEngine(f.publicationReview);
  const reviewed=await reopened.read(),reviewedBatch=reviewed.settlements[f.settlementId]!,publishOperation=String(reviewedBatch.publish_operation_id);
  assert.equal(reviewedBatch.status,'validating');assert.equal(reviewedBatch.approved_by,f.reviewer.id);assert.equal(reviewedBatch.published_at,null);
  assert.equal(reviewed.operations[publishOperation]?.kind,'settlement_publish');assert.equal(reviewed.operations[publishOperation]?.status,'queued');assert.equal(Object.keys(reviewed.operations).length,2);
  const reviewOriginal=await h.lookup(f.reviewEvidenceId);assert.ok(reviewOriginal?.rawDigest);assert.equal(reviewOriginal?.subjectId,f.settlementId);assert.equal(reviewOriginal?.targetDigest,f.manifestDigest);
  steps.push({step:stage,status:'PASS',approvalId:f.approvalId,operationId:publishOperation,engineCommands:3,independentReviewEvidenceId:f.reviewEvidenceId});
  stage='independent_publication_review_source_required';const beforePublish=await h.readSnapshot();
  h.verifierOptions.lookup=async id=>id===f.reviewEvidenceId?undefined:originalLookup(id);
  try{await assert.rejects(()=>runLocalTaskRuntimeOnce(reopened!,f.deps),/WEEKLY_INDEPENDENT_SOURCE_REQUIRED/);}finally{h.verifierOptions.lookup=originalLookup;}
  assert.equal(canonicalJson(await h.readSnapshot()),canonicalJson(beforePublish));steps.push({step:stage,status:'PASS',operationId:publishOperation,aggregateRevision:beforePublish.revision});
  stage='actual_weekly_worker_publish_atomic';
  const published=await runLocalTaskRuntimeOnce(reopened,f.deps),closed=await reopened.read(),closedBatch=closed.settlements[f.settlementId]!;
  assert.equal(published.published,1);assert.equal(closedBatch.status,'closed');assert.ok(closedBatch.published_at);assert.equal(closed.operations[publishOperation]?.status,'succeeded');
  assert.equal(closed.operations[publishOperation]?.effect_state,'confirmed');assert.equal(closed.operations[publishOperation]?.remote_effect,'verified');
  assert.equal(Object.keys(closed.operations).length,2);assert.equal(Object.keys(closed.journals).length,0);assert.equal(Object.keys(closed.payouts).length,0);
  assert.ok(Object.values(closed.outbox).filter(e=>e.operation_id===publishOperation).every(e=>e.state==='done'));
  const closedRows=await ports.source.$queryRaw`SELECT state,approved_by::text FROM anygrok_business.settlement_batches WHERE id=${f.settlementId}::uuid`;assert.equal(closedRows.length,1);assert.equal(closedRows[0].state,'closed');assert.equal(closedRows[0].approved_by,f.reviewer.id);
  steps.push({step:stage,status:'PASS',settlementId:f.settlementId,operationId:publishOperation,normalizedState:closedRows[0].state,payouts:0,journals:0});
  stage='formal_reopen_published_same_period_dedup';
  const afterPublish=await h.readSnapshot();await reopened.close();
  reopened=await PostgresStore.open({demo:false,environment:f.environment,seed:f.state,databaseUrl:ports.runtimeUrl,nativeDatabaseUrl:ports.nativeIdentity,preparedUnitPort:h.preparedUnitPort,transactionTimeoutMs:20000,lockTimeoutMs:5000});
  const proposalCount=h.proposals.size,again=await runLocalTaskRuntimeOnce(reopened,f.deps);assert.equal(again.published,0);assert.equal(again.wakeups,0);assert.equal(h.proposals.size,proposalCount);assert.equal(canonicalJson(await h.readSnapshot()),canonicalJson(afterPublish));
  steps.push({step:stage,status:'PASS',aggregateRevision:afterPublish.revision,newOperations:0,newSettlements:0,newOutbox:0});
  stage='persisted-review-revocation-rejects-original-publish-replay';const publishProposal=[...h.proposals.values()].find(p=>p.kind==='settlement_publish');assert.ok(publishProposal);const publishUnit=h.preparedUnits.get(publishProposal.id);assert.ok(publishUnit);await ports.verifier.$executeRaw`INSERT INTO anygrok_business.normalized_evidence_revocations(evidence_id,revoked_at,reason_ref,issuer) VALUES(${f.reviewEvidenceId}::uuid,${ports.now()}::timestamptz,'synthetic-core-pg-negative-review-revocation','synthetic-core-pg-fixture-authority')`;const revokedOriginal=await h.lookup(f.reviewEvidenceId);assert.equal(revokedOriginal,undefined);const unchanged=await h.readSnapshot();await assert.rejects(()=>replayAuthoritativeProposal({...h.verifierOptions,readSnapshot:async()=>beforePublish},publishUnit),/WEEKLY_INDEPENDENT_SOURCE_REQUIRED/);assert.equal(canonicalJson(await h.readSnapshot()),canonicalJson(unchanged));steps.push({step:stage,status:'PASS',actualRevocationTable:true,readOnlyDatabaseLookup:true,scope:'Original captured before-state replay after current persistent revocation; no historical facts renewed'});
  stage='sql-guarded-settlement-revision-and-frozen-content';const batchRows=await ports.source.$queryRaw`SELECT to_jsonb(t) AS row FROM anygrok_business.settlement_batches t WHERE id=${f.settlementId}::uuid`;assert.equal(batchRows.length,1);const stored=batchRows[0].row,baseSnapshot=await h.readSnapshot();for(const attack of ['revision-rewind','closed-reopen','coverage-substitution','watermark-substitution']){const row={...stored};if(attack==='revision-rewind')row.revision=stored.revision-1;else if(attack==='closed-reopen'){row.revision=stored.revision+1;row.state='validating';}else if(attack==='coverage-substitution'){row.revision=stored.revision+1;row.coverage_digest='0'.repeat(64);}else{row.revision=stored.revision+1;row.watermark_snapshot={unapproved:true};}const id=randomUUID(),hash=randomUUID().replaceAll('-','').repeat(2),payload={format:'anygrok-normalized-unit',version:2,changes:[{table:'settlement_batches',row,sourceEvidenceIds:[]}],evidenceIds:[],rootKeys:[],journalOrder:[]};await ports.verifier.$executeRaw`INSERT INTO anygrok_business.normalized_prepared_units(id,environment,expected_revision,state_digest,unit_digest,payload,issuer,key_id,signature,issued_at,expires_at) VALUES(${id}::uuid,${f.environment},${baseSnapshot.revision}::bigint,${hash}::anygrok_business.digest256,${hash}::anygrok_business.digest256,${canonicalJson(payload)}::jsonb,'synthetic-invalid-prepared-fixture','test-negative','invalid-fixture-only',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP+interval '1 minute')`;let rejected:unknown;try{await ports.runtime.$queryRaw`SELECT anygrok_business.apply_prepared_unit_root(${id}::uuid,${hash}::anygrok_business.digest256,${baseSnapshot.revision}::bigint,${f.environment})`;}catch(error){rejected=error;}assert.ok(rejected,'invalid prepared batch transition applied');assert.equal((rejected as any).meta?.code,'P0001');assert.match(String((rejected as any).meta?.message),/SETTLEMENT_BATCH_ORIGINAL_REVIEW_TRANSITION_REQUIRED|IMMUTABLE_COLUMN_CONFLICT:settlement_batches/);const afterRows=await ports.source.$queryRaw`SELECT to_jsonb(t) AS row FROM anygrok_business.settlement_batches t WHERE id=${f.settlementId}::uuid`;assert.equal(canonicalJson(afterRows),canonicalJson(batchRows));assert.equal(canonicalJson(await h.readSnapshot()),canonicalJson(baseSnapshot));const appliedUnit=await ports.source.$queryRaw`SELECT id FROM anygrok_business.normalized_applied_units WHERE id=${id}::uuid`;assert.equal(appliedUnit.length,0);}steps.push({step:stage,status:'PASS',attacks:['revision-rewind','closed-reopen','coverage-substitution','watermark-substitution'],scope:'Invalid prepared fixtures inserted with verifier test identity to exercise SQL guard directly; not authorization proof'});
  return{steps};
 }catch(error){if(error&&typeof error==='object')Object.assign(error,{stage,completedSteps:steps,nativePgCoreStage:stage,nativePgCoreSteps:steps,verifierError:harness?.lastSqlError});throw error;}
 finally{await reopened?.close();await harness?.close();}
}
