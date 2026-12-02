import {assertRefundControlFrozen, assertRefundStopDrainFact, applyFinancialOutcome, claimFinancialJob, financeReviewDigest, registerEvidence, financialFact, digest, object, str, type DomainRecord, type EngineDependencies, type PlatformState} from '@anygrok/domain';
import {withNormalizedProposalContext, captureNormalizedId, type PlatformStore} from '@anygrok/db';
import type {Consumer, NativeKey, RemoteOutcome, WriteOperation} from '@anygrok/sub2api-adapter';
import type {EvidenceInput} from '@anygrok/domain';
import {assertNativeEvidencePersistence, prepareNativeEvidence, type NativeEvidencePersistence, type NativeEvidenceScope} from './native-evidence.js';
import {withNativeNormalizedProposal} from './native-normalized-context.js';
import {readRefundNativeInventory, RefundControlSourceError, type RefundControlBinding, type RefundControlSource, type RefundOriginalSubtractExecutor, type RefundNativeReadPort, type RefundStopJournal, type RefundStopRecord, type RefundSourceCandidate} from './refund-control-source.js';

export interface RefundControlRuntimeOptions {
 store: PlatformStore; deps: EngineDependencies; binding: RefundControlBinding;
 client: RefundNativeReadPort & {stopConsumer(id: string, operation: WriteOperation): Promise<RemoteOutcome<Consumer>>; revokeKey(session: string, id: string, operation: WriteOperation): Promise<RemoteOutcome<NativeKey>>;};
 resolveUserSession(consumerId: string, nativeUserId: string): Promise<string | undefined>;
 controls: RefundStopJournal;
 /** Must be source-owned authoritative reads, not source construction from this worker snapshot. */
 source: Pick<RefundControlSource, 'preflight' | 'stopDrain' | 'originalSubtract'>;
 executor: Pick<RefundOriginalSubtractExecutor, 'preflight' | 'execute'>;
 /** Independent signing service AND independent signature-verified persistence; neither is optional in production. */
 evidence: NativeEvidencePersistence;
 evidenceProfile: NativeEvidenceScope['profile'];
 lookupEvidence(id: string): Promise<DomainRecord | undefined>;
}
export interface RefundControlRunResult {status: 'idle' | 'NOT_READY' | 'waiting_cache' | 'stop_drain_proven' | 'reclaim_applied' | 'result_unknown'; refundId?: string; operationId?: string; evidenceId?: string; reason?: string;}
function check(ok: unknown, code: string): asserts ok {if (!ok) throw new RefundControlSourceError(code);}
function evidenceId(input: EvidenceInput): string { const value = input.evidence_id; check(typeof value === 'string' && value.length > 0, 'REFUND_RUNTIME_EVIDENCE_ID_REQUIRED'); return value; }
function registerIndependent(state: PlatformState, row: DomainRecord, deps: EngineDependencies): void {
 check(row.evidence_id && row.status === 'verified' && row.revoked_at === null && row.simulation === false && row.environment === deps.environment && row.payload_digest === digest(row.payload) && /^sha256:[a-f0-9]{64}$/.test(String(row.source_raw_digest)), 'REFUND_RUNTIME_INDEPENDENT_SOURCE_REQUIRED');
 registerEvidence(state, {evidence_id: str(row, 'evidence_id'), kind: str(row, 'kind'), subject_id: str(row, 'subject_id'), target_digest: str(row, 'target_digest'), payload: object(row.payload), environment: str(row, 'environment'), instance: str(row, 'instance'), epoch: str(row, 'epoch'), issued_at: str(row, 'issued_at'), expires_at: str(row, 'expires_at'), source_ref: str(row, 'source_ref'), simulation: false}, deps, {authorityId: str(row, 'issuer_id'), method: row.verification_method as 'native_http_verifier', environment: deps.environment!, instance: str(row, 'instance'), epoch: str(row, 'epoch'), allowedKinds: [str(row, 'kind')], verify: r => digest(r.payload) === row.payload_digest});
 state.evidenceRecords[str(row, 'evidence_id')]!.source_raw_digest = row.source_raw_digest!;
}
export class RefundControlRuntime {
 readonly #o: RefundControlRuntimeOptions; #closed = false;
 constructor(o: RefundControlRuntimeOptions) {this.#o = {...o, binding: structuredClone(o.binding)};}
 async assertReady(): Promise<void> {
  const o = this.#o; check(!this.#closed && o.deps.environment === o.binding.environment && !o.deps.demo && Number.isSafeInteger(o.binding.cacheTTLms) && o.binding.cacheTTLms >= 0 && o.binding.cacheTTLms <= 86400000 && !!o.binding.actor && /^sha256:[a-f0-9]{64}$/.test(o.binding.contractDigest) && typeof o.client.stopConsumer === 'function' && typeof o.client.revokeKey === 'function' && typeof o.controls.complete === 'function' && typeof o.lookupEvidence === 'function', 'REFUND_CONTROL_NOT_READY');
  await o.source.preflight(['stop_drain', 'native_subtract_receipt']); await o.executor.preflight();
  await assertNativeEvidencePersistence(o.evidence, {profile: o.evidenceProfile, environment: o.binding.environment, instance: o.binding.instance, epoch: o.binding.epoch, kinds: ['stop_drain', 'native_subtract_receipt']}, true, o.deps.now());
 }
 close(): void {this.#closed = true;}
 async runOnce(): Promise<RefundControlRunResult> {
  const o = this.#o;
  try {
   await this.assertReady(); const state = await o.store.read();
   const requested = Object.values(state.refunds).find(r => r.status === 'requested' && !r.consumed_parts && !r.stop_drain_evidence_id);
   if (requested) return await this.#stop(state, str(requested, 'refund_id'));
   const op = Object.values(state.operations).find(row => row.kind === 'native_subtract' && !['succeeded', 'definitively_not_applied'].includes(String(row.status)));
   if (!op) return {status: 'idle'};
   return await this.#subtract(str(op, 'operation_id'));
  } catch (error) {return {status: 'NOT_READY', reason: error instanceof RefundControlSourceError ? error.code : 'REFUND_CONTROL_DEPENDENCY_UNCONFIRMED'};}
 }
 async #stop(state: PlatformState, refundId: string): Promise<RefundControlRunResult> {
  const o = this.#o, snapshot = assertRefundControlFrozen(state, o.deps, refundId), ns = object(snapshot.native_namespace), nativeUser = str(snapshot, 'native_user_ref');
  check(ns.environment === o.binding.environment && ns.instance === o.binding.instance && ns.epoch === o.binding.epoch && snapshot.native_contract_digest === o.binding.contractDigest, 'REFUND_CONTROL_BINDING_REJECTED');
  let record = await o.controls.load(refundId);
  if (!record) {
   const session = await o.resolveUserSession(str(snapshot, 'consumer_id'), nativeUser); check(session, 'REFUND_CONTROL_USER_SESSION_NOT_READY');
   const inventory = await readRefundNativeInventory(o.client, session, nativeUser);
   check((snapshot.key_bindings as DomainRecord[]).every(k => inventory.keys.some(key => key.id === k.native_key_id)), 'REFUND_CONTROL_ORIGINAL_KEY_MISSING');
   const startedAt = o.deps.now(); record = {refundId, snapshotDigest: str(state.refunds[refundId]!, 'control_snapshot_digest'), namespace: {environment: o.binding.environment, instance: o.binding.instance, epoch: o.binding.epoch}, nativeUserId: nativeUser, actor: o.binding.actor, contractDigest: o.binding.contractDigest, startedAt, controlsCompletedAt: null, cacheDeadlineAt: null};
   const reserved = await o.controls.reserve(Object.freeze(structuredClone(record))); check(reserved !== 'conflict', 'REFUND_CONTROL_PERMANENT_FENCE_CONFLICT');
   if (reserved === 'reserved') {
    const stop = 'refund-stop/' + refundId, stopped = await o.client.stopConsumer(nativeUser, {operationId: stop, idempotencyKey: stop, actor: record.actor});
    check(stopped.effectState === 'confirmed' && !stopped.error && stopped.data?.id === nativeUser && stopped.data.role === 'user' && stopped.data.status === 'inactive', 'REFUND_NATIVE_STOP_UNKNOWN');
    for (const key of inventory.keys.filter(k => k.status !== 'inactive')) {
     const id = 'refund-stop/' + refundId + '/key/' + key.id, result = await o.client.revokeKey(session, key.id, {operationId: id, idempotencyKey: id, actor: 'user:' + nativeUser});
     check(result.effectState === 'confirmed' && !result.error && result.data?.id === key.id && result.data.userId === nativeUser && result.data.status === 'inactive', 'REFUND_NATIVE_KEY_STOP_UNKNOWN');
    }
    const completedAt = o.deps.now(); record = {...record, controlsCompletedAt: completedAt, cacheDeadlineAt: new Date(Date.parse(completedAt) + o.binding.cacheTTLms).toISOString()}; await o.controls.complete(record);
   } else record = await o.controls.load(refundId);
  }
  check(record && record.snapshotDigest === state.refunds[refundId]!.control_snapshot_digest && record.nativeUserId === nativeUser && record.actor === o.binding.actor && record.contractDigest === o.binding.contractDigest && digest(record.namespace) === digest(ns), 'REFUND_CONTROL_FROZEN_RECORD_CHANGED');
  check(record.controlsCompletedAt && record.cacheDeadlineAt, 'REFUND_NATIVE_STOP_UNKNOWN');
  if (Date.parse(o.deps.now()) < Date.parse(record.cacheDeadlineAt)) return {status: 'waiting_cache', refundId};
  const candidate = await o.source.stopDrain(refundId, financeReviewDigest(state.refunds[refundId]!)), prepared = await this.#prepare(candidate);
  const drain = candidate.drainEvidenceId ? await o.lookupEvidence(candidate.drainEvidenceId) : undefined; check(drain && drain.evidence_id === candidate.drainEvidenceId, 'REFUND_RUNTIME_DRAIN_SOURCE_MISSING');
  const occurredAt = o.deps.now();
  return withNormalizedProposalContext({kind: 'refund_control_evidence', subjectId: refundId, actorSessionId: null, operationId: null, input: null, evidenceId: evidenceId(prepared.input), evidenceIds: [evidenceId(prepared.input), candidate.drainEvidenceId!], generatedIds: [], occurredAt}, () => o.store.transaction(draft => {
   const row = draft.refunds[refundId]; check(row && row.status === 'requested' && financeReviewDigest(row) === candidate.input.target_digest, 'REFUND_RUNTIME_STALE_REVIEW');
   const deps = {...o.deps, now: () => occurredAt, id: () => captureNormalizedId(o.deps.id())}; registerIndependent(draft, drain, deps);
   const registered = registerEvidence(draft, prepared.input, deps, prepared.authority); draft.evidenceRecords[str(registered, 'evidence_id')]!.source_raw_digest = prepared.rawDigest!;
   assertRefundStopDrainFact(draft, deps, refundId, financialFact(draft, deps, str(registered, 'evidence_id'), 'stop_drain', str(row, 'consumer_id'), candidate.input.target_digest));
   row.stop_drain_evidence_id = registered.evidence_id!; return {status: 'stop_drain_proven', refundId, evidenceId: str(registered, 'evidence_id')};
  }));
 }
 async #prepare(candidate: RefundSourceCandidate) {
  const o = this.#o;
  return prepareNativeEvidence({port: o.evidence, required: true, input: {...candidate.input, evidence_id: o.deps.id()}, observation: candidate.observation, authorityId: o.binding.actor, now: o.deps.now(), verifyObservation: observation => digest(observation) === digest(candidate.observation)});
 }
 async #subtract(operationId: string): Promise<RefundControlRunResult> {
  const o = this.#o;
  const claim = await withNativeNormalizedProposal({kind: 'financial_claim', operationId, now: o.deps.now, id: o.deps.id}, captured => o.store.transaction(state => claimFinancialJob(state, {...o.deps, ...captured}, operationId)));
  const mode = claim.kind === 'send_once' ? 'send_once' : 'query_original';
  try {
   if (await o.executor.execute(operationId, mode) !== 'captured') return this.#unknown(operationId, str(claim, 'send_fence'));
   const candidate = await o.source.originalSubtract(operationId), prepared = await this.#prepare(candidate);
   return await withNativeNormalizedProposal({kind: 'native_subtract_receipt', operationId, evidenceId: evidenceId(prepared.input), now: o.deps.now, id: o.deps.id}, captured => o.store.transaction(state => {
    const op = state.operations[operationId]; check(op && op.send_fence === claim.send_fence && op.intent_digest === candidate.input.target_digest, 'REFUND_RUNTIME_STALE_RECLAIM');
    const evidence = registerEvidence(state, prepared.input, {...o.deps, ...captured}, prepared.authority); state.evidenceRecords[str(evidence, 'evidence_id')]!.source_raw_digest = prepared.rawDigest!;
    applyFinancialOutcome(state, {...o.deps, ...captured}, operationId, {kind: 'receipt', evidence_id: str(evidence, 'evidence_id'), send_fence: str(claim, 'send_fence')});
    return {status: 'reclaim_applied', operationId, evidenceId: str(evidence, 'evidence_id')};
   }));
  } catch {return this.#unknown(operationId, str(claim, 'send_fence'));}
 }
 async #unknown(operationId: string, sendFence: string): Promise<RefundControlRunResult> {
  const o = this.#o; await withNativeNormalizedProposal({kind: 'financial_unknown', operationId, body: {send_fence: sendFence}, now: o.deps.now, id: o.deps.id}, captured => o.store.transaction(state => applyFinancialOutcome(state, {...o.deps, ...captured}, operationId, {kind: 'unknown', send_fence: sendFence})));
  return {status: 'result_unknown', operationId};
 }
}
export function createRefundControlRuntime(options: RefundControlRuntimeOptions): RefundControlRuntime {return new RefundControlRuntime(options);}
