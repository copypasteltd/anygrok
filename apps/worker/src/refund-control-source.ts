import type {DomainRecord, EvidenceInput, PlatformState} from '@anygrok/domain';
import {assertRefundControlFrozen, refundSubtractDispatchPlan, financeReviewDigest, digest, object, str} from '@anygrok/domain';
import type {Consumer, NativeKey, NativePage, RemoteOutcome, WriteOperation} from '@anygrok/sub2api-adapter';
import type {NativeEvidenceObservation} from './native-evidence.js';

export interface RefundNativeNamespace {environment: string; instance: string; epoch: string;}
export interface RefundControlBinding extends RefundNativeNamespace {actor: string; contractDigest: string; cacheTTLms: number;}
export interface RefundStopRecord {refundId: string; snapshotDigest: string; namespace: RefundNativeNamespace; nativeUserId: string; actor: string; contractDigest: string; startedAt: string; controlsCompletedAt: string | null; cacheDeadlineAt: string | null;}
export interface RefundStopJournal {
 /** Atomically publish once; the record and its fence never expire, including unknown writes. */
 reserve(record: Readonly<RefundStopRecord>): Promise<'reserved' | 'duplicate' | 'conflict'>;
 load(refundId: string): Promise<RefundStopRecord | undefined>;
 /** Publish after the LAST user/key write completes; null completion remains permanently unknown. */
 complete(record: Readonly<RefundStopRecord>): Promise<void>;
}
export interface RefundSubtractCapture {plan: DomainRecord; response: Consumer; sourceRef: string; observedAt: string;}
export interface RefundOriginalSubtractJournal {
 /** Reserve BOTH operation_id and original actor/idempotency key atomically; never expire an unknown reservation. */
 reserve(plan: Readonly<DomainRecord>): Promise<'reserved' | 'duplicate' | 'conflict'>;
 load(operationId: string): Promise<RefundSubtractCapture | undefined>;
 save(capture: Readonly<RefundSubtractCapture>): Promise<void>;
}
export interface RefundNativeReadPort {
 getConsumer(id: string): Promise<RemoteOutcome<Consumer>>;
 listKeys(sessionRef: string, page: {page: number; pageSize: number}): Promise<RemoteOutcome<NativePage<NativeKey>>>;
}
export interface RefundDrainProvider {
 preflight(namespace: Readonly<RefundNativeNamespace>): Promise<void>;
 /** Returns an ORIGINAL signed registry ID; not a caller stopped/drained boolean or locally generated watermark. */
 originalEvidenceId(scope: Readonly<{refundId: string; controlDigest: string; inventoryDigest: string; cacheDeadlineAt: string}>): Promise<string | undefined>;
}
export interface RefundControlSourceOptions {
 binding: RefundControlBinding;
 /** Read source-owned authoritative business DB. Do not pass a worker-supplied snapshot. */
 readAuthoritativeState(): Promise<PlatformState>;
 client: RefundNativeReadPort;
 resolveUserSession(consumerId: string, nativeUserId: string): Promise<string | undefined>;
 controls: RefundStopJournal;
 /** Authenticated signed registry independent of the aggregate. MUST authenticate issuer, original signature and revocation. */
 lookupEvidence(id: string): Promise<DomainRecord | undefined>;
 drain?: RefundDrainProvider;
 originalSubtract?: RefundOriginalSubtractJournal;
 now(): string;
 maxPages?: number;
}
export interface RefundSourceCandidate {input: EvidenceInput; observation: NativeEvidenceObservation; drainEvidenceId?: string;}
export class RefundControlSourceError extends Error {constructor(readonly code: string) {super(code); this.name = 'RefundControlSourceError';}}
function check(ok: unknown, code: string): asserts ok {if (!ok) throw new RefundControlSourceError(code);}
const sha = /^sha256:[a-f0-9]{64}$/;
const responseHash = /^native-response-sha256:[a-f0-9]{64}$/;
const nativeId = (v: unknown): v is string => typeof v === 'string' && /^[1-9][0-9]{0,18}$/.test(v) && BigInt(v) <= 9223372036854775807n;
const amount = (v: unknown): v is string => typeof v === 'string' && /^(?:0|[1-9][0-9]*)(?:[.][0-9]+)?$/.test(v);
const instant = (v: unknown): number => {check(typeof v === 'string' && /T.*(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(v) && Number.isFinite(Date.parse(v)), 'REFUND_SOURCE_TIME_REJECTED'); return Date.parse(v);};
const deps = (o: RefundControlSourceOptions) => ({environment: o.binding.environment, demo: false, now: o.now, id: () => {throw new RefundControlSourceError('REFUND_SOURCE_CANNOT_CREATE_BUSINESS_IDS');}});
function binding(o: RefundControlSourceOptions, snapshot: DomainRecord): void {
 const b = o.binding, ns = object(snapshot.native_namespace);
 check(ns.environment === b.environment && ns.instance === b.instance && ns.epoch === b.epoch && snapshot.native_contract_digest === b.contractDigest && sha.test(b.contractDigest) && !!b.actor && Number.isSafeInteger(b.cacheTTLms) && b.cacheTTLms >= 0 && b.cacheTTLms <= 86400000, 'REFUND_SOURCE_BINDING_REJECTED');
}
function registry(row: DomainRecord | undefined, id: string, kind: string, subject: string, target: string, o: RefundControlSourceOptions): DomainRecord {
 const b = o.binding, now = instant(o.now());
 check(row && row.evidence_id === id && row.kind === kind && row.subject_id === subject && row.target_digest === target && row.status === 'verified' && row.revoked_at === null && row.simulation === false && row.environment === b.environment && row.instance === b.instance && row.epoch === b.epoch && ['native_http_verifier', 'provider_signature', 'independent_reconciliation'].includes(String(row.verification_method)) && typeof row.issuer_id === 'string' && row.issuer_id === row.verified_by && typeof row.source_ref === 'string' && row.source_ref.length > 0 && sha.test(String(row.source_raw_digest)) && row.payload_digest === digest(row.payload) && instant(row.issued_at) <= now && instant(row.verified_at) <= now && instant(row.expires_at) > now, 'REFUND_SOURCE_INDEPENDENT_PROOF_REQUIRED');
 return row;
}
export async function readRefundNativeInventory(client: RefundNativeReadPort, session: string, nativeUserId: string, maxPages = 100): Promise<{keys: {id: string; userId: string; status: string}[]; pageDigests: string[]}> {
 check(Number.isSafeInteger(maxPages) && maxPages > 0 && maxPages <= 1000, 'REFUND_INVENTORY_LIMIT_REJECTED');
 const keys: {id: string; userId: string; status: string}[] = [], pageDigests: string[] = [];
 let pages: string | undefined, total: string | undefined;
 for (let page = 1; page <= maxPages; page++) {
  const result = await client.listKeys(session, {page, pageSize: 100}), data = result.data;
  check(!result.error && responseHash.test(String(result.evidenceRef)) && data && data.source === 'native_http_observation' && data.debitReceipt === false && data.page === String(page) && /^[1-9][0-9]*$/.test(data.pages) && /^(?:0|[1-9][0-9]*)$/.test(data.total) && data.pageSize === '100' && BigInt(data.pages) <= BigInt(maxPages) && data.items.length <= 100, 'REFUND_INVENTORY_PARTIAL');
  if (pages !== undefined) check(pages === data.pages && total === data.total, 'REFUND_INVENTORY_CHANGED');
  pages = data.pages; total = data.total; pageDigests.push(result.evidenceRef!);
  for (const key of data.items) {check(nativeId(key.id) && key.userId === nativeUserId && ['active', 'inactive'].includes(key.status) && !keys.some(k => k.id === key.id), 'REFUND_INVENTORY_OWNER_OR_DUPLICATE'); keys.push({id: key.id, userId: key.userId, status: key.status});}
  if (String(page) === pages) {check(BigInt(keys.length) === BigInt(total!), 'REFUND_INVENTORY_PARTIAL'); return {keys: keys.sort((a, b) => a.id.localeCompare(b.id)), pageDigests};}
 }
 throw new RefundControlSourceError('REFUND_INVENTORY_PARTIAL');
}
/** Independent source produces facts from its own authoritative DB + public native GET + signed original drain/capture. It never signs or registers. */
export class RefundControlSource {
 readonly #o: RefundControlSourceOptions;
 constructor(o: RefundControlSourceOptions) {this.#o = {...o, binding: structuredClone(o.binding)};}
 async preflight(kinds: readonly string[]): Promise<void> {
  const o = this.#o;
  check(typeof o.readAuthoritativeState === 'function' && typeof o.lookupEvidence === 'function' && typeof o.resolveUserSession === 'function' && kinds.every(k => k === 'stop_drain' || k === 'native_subtract_receipt'), 'REFUND_SOURCE_NOT_READY');
  if (kinds.includes('stop_drain')) {check(o.drain && typeof o.drain.originalEvidenceId === 'function' && typeof o.controls.load === 'function', 'REFUND_INFLIGHT_PROVIDER_NOT_READY'); await o.drain.preflight(o.binding);}
  if (kinds.includes('native_subtract_receipt')) check(o.originalSubtract && typeof o.originalSubtract.load === 'function', 'REFUND_ORIGINAL_SUBTRACT_NOT_READY');
  check((await o.readAuthoritativeState()).demo === false, 'REFUND_SOURCE_NOT_READY');
 }
 async stopDrain(refundId: string, targetDigest: string): Promise<RefundSourceCandidate> {
  const o = this.#o; await this.preflight(['stop_drain']);
  const state = await o.readAuthoritativeState(), snapshot = assertRefundControlFrozen(state, deps(o), refundId), row = state.refunds[refundId]!; binding(o, snapshot);
  check(targetDigest === (row.status === 'requested' ? financeReviewDigest(row) : row.approval_snapshot_digest), 'REFUND_SOURCE_REVIEW_CHANGED');
  const control = await o.controls.load(refundId); check(control && control.refundId === refundId && control.snapshotDigest === row.control_snapshot_digest && digest(control.namespace) === digest(snapshot.native_namespace) && control.nativeUserId === snapshot.native_user_ref && control.actor === o.binding.actor && control.contractDigest === snapshot.native_contract_digest && instant(control.startedAt) >= instant(snapshot.requested_at) && control.controlsCompletedAt !== null && control.cacheDeadlineAt !== null && instant(control.controlsCompletedAt) >= instant(control.startedAt) && instant(control.cacheDeadlineAt) === instant(control.controlsCompletedAt) + o.binding.cacheTTLms && instant(o.now()) >= instant(control.cacheDeadlineAt), 'REFUND_CACHE_DEADLINE_NOT_REACHED');
  const session = await o.resolveUserSession(str(snapshot, 'consumer_id'), control.nativeUserId); check(session, 'REFUND_SOURCE_SESSION_UNAVAILABLE');
  const user = await o.client.getConsumer(control.nativeUserId); check(!user.error && responseHash.test(String(user.evidenceRef)) && user.data?.id === control.nativeUserId && user.data.role === 'user' && user.data.status === 'inactive', 'REFUND_NATIVE_USER_NOT_STOPPED');
  const inventory = await readRefundNativeInventory(o.client, session, control.nativeUserId, o.maxPages);
  check(inventory.keys.every(k => k.status === 'inactive') && (snapshot.key_bindings as DomainRecord[]).every(k => inventory.keys.some(item => item.id === k.native_key_id)), 'REFUND_NATIVE_ENTRYPOINT_NOT_STOPPED');
  const controlDigest = digest(control), inventoryDigest = digest({native_user_id: control.nativeUserId, keys: inventory.keys}), drainId = await o.drain!.originalEvidenceId({refundId, controlDigest, inventoryDigest, cacheDeadlineAt: control.cacheDeadlineAt});
  check(drainId, 'REFUND_INDEPENDENT_DRAIN_MISSING');
  const proof = registry(await o.lookupEvidence(drainId), drainId, 'native_inflight_drain', refundId, str(row, 'control_snapshot_digest'), o), drain = object(proof.payload);
  check(drain.refund_id === refundId && drain.consumer_id === row.consumer_id && drain.native_user_ref === control.nativeUserId && digest(drain.native_namespace) === digest(snapshot.native_namespace) && drain.control_snapshot_digest === row.control_snapshot_digest && drain.control_digest === controlDigest && drain.inventory_digest === inventoryDigest && drain.cache_deadline_at === control.cacheDeadlineAt && drain.conclusion === 'drained' && drain.coverage === 'complete' && drain.inflight_remaining === '0' && typeof drain.watermark === 'string' && drain.watermark.length > 0 && instant(drain.drained_at) >= instant(control.cacheDeadlineAt) && instant(drain.drained_at) <= instant(o.now()), 'REFUND_INDEPENDENT_DRAIN_SCOPE_REJECTED');
  const observedAt = o.now(), payload: DomainRecord = {refund_id: refundId, consumer_id: row.consumer_id!, control_snapshot_digest: row.control_snapshot_digest!, native_user_ref: control.nativeUserId, native_instance: o.binding.instance, native_epoch: o.binding.epoch, all_entrypoints: 'stopped', inflight: 'drained', coverage: 'complete', native_user_status: 'inactive', control_digest: controlDigest, inventory_digest: inventoryDigest, inventory_native_key_ids: inventory.keys.map(k => k.id), cache_deadline_at: control.cacheDeadlineAt, inventory_observed_at: observedAt, drain_evidence_id: drainId, drain_watermark: drain.watermark, drained_at: drain.drained_at!};
  return this.#candidate('stop_drain', str(row, 'consumer_id'), refundId, targetDigest, payload, observedAt, 'refund-stop-source:' + digest({controlDigest, inventoryDigest, drainId}).slice(7), [drainId], drainId);
 }
 async originalSubtract(operationId: string): Promise<RefundSourceCandidate> {
  const o = this.#o; await this.preflight(['native_subtract_receipt']);
  const state = await o.readAuthoritativeState(), plan = refundSubtractDispatchPlan(state, deps(o), operationId); binding(o, object(state.refunds[str(plan, 'refund_id')]!.control_snapshot));
  const capture = await o.originalSubtract!.load(operationId);
  check(capture && digest(capture.plan) === digest(plan) && capture.response.id === plan.native_user_ref && capture.response.role === 'user' && capture.response.status === 'inactive' && amount(capture.response.balance) && responseHash.test(capture.sourceRef) && instant(capture.observedAt) >= instant(plan.first_send_at) && instant(capture.observedAt) <= instant(o.now()), 'REFUND_ORIGINAL_SUBTRACT_CAPTURE_REQUIRED');
  const intent = object(state.operations[operationId]!.intent), payload: DomainRecord = {...structuredClone(intent), operation_id: operationId, intent_digest: plan.intent_digest!, send_fence: plan.send_fence!, conclusion: 'applied', proof_scope: 'original_operation', native_operation_ref: capture.sourceRef, response_kind: 'original_public_native_balance_response', response_native_user_id: capture.response.id, response_role: capture.response.role, response_balance: capture.response.balance};
  return this.#candidate('native_subtract_receipt', operationId, operationId, str(plan, 'intent_digest'), payload, o.now(), capture.sourceRef, []);
 }
 #candidate(kind: string, subject: string, operationId: string, target: string, payload: DomainRecord, observedAt: string, sourceRef: string, ids: string[], drainEvidenceId?: string): RefundSourceCandidate {
  const b = this.#o.binding;
  return {input: {kind, subject_id: subject, target_digest: target, payload, environment: b.environment, instance: b.instance, epoch: b.epoch, issued_at: observedAt, expires_at: new Date(instant(observedAt) + 300000).toISOString(), source_ref: sourceRef, simulation: false}, observation: {kind: kind === 'stop_drain' ? 'independent_registry_reference' : 'native_http_response', operationId, dispatchId: kind === 'stop_drain' ? null : operationId, commandDigest: target, sourceRef, observedAt, rawFacts: {}, sourceEvidenceIds: ids}, ...(drainEvidenceId ? {drainEvidenceId} : {})};
 }
 /** Attestor hook. Candidate/rawFacts never supplies stopped=true, inflight, native response, or a DB snapshot authority. */
 async verifyCandidate(input: EvidenceInput, observation: NativeEvidenceObservation): Promise<void> {
  const expected = input.kind === 'stop_drain' ? await this.stopDrain(str(object(input.payload), 'refund_id'), input.target_digest) : input.kind === 'native_subtract_receipt' ? await this.originalSubtract(input.subject_id) : undefined;
  check(expected && input.environment === expected.input.environment && input.instance === expected.input.instance && input.epoch === expected.input.epoch && input.subject_id === expected.input.subject_id && input.target_digest === expected.input.target_digest && input.source_ref === expected.input.source_ref && input.simulation !== true && instant(input.issued_at) <= instant(this.#o.now()) && instant(this.#o.now()) - instant(input.issued_at) <= 300000 && instant(input.expires_at) > instant(this.#o.now()) && observation.operationId === expected.observation.operationId && observation.dispatchId === expected.observation.dispatchId && observation.commandDigest === input.target_digest && observation.sourceRef === input.source_ref && observation.observedAt === input.issued_at, 'REFUND_SOURCE_CANDIDATE_REJECTED');
  const proposed = structuredClone(input.payload), actual = structuredClone(expected.input.payload);
  if (input.kind === 'stop_drain') {check(instant(proposed.inventory_observed_at) === instant(input.issued_at), 'REFUND_SOURCE_CANDIDATE_REJECTED'); delete proposed.inventory_observed_at; delete actual.inventory_observed_at;}
  check(digest(proposed) === digest(actual), 'REFUND_SOURCE_CANDIDATE_REJECTED');
 }
}
export interface RefundOriginalSubtractExecutorOptions {
 binding: RefundControlBinding;
 readAuthoritativeState(): Promise<PlatformState>;
 client: {subtractBalance(input: {userId: string; amount: string; notes: string}, operation: WriteOperation): Promise<RemoteOutcome<Consumer>>};
 journal: RefundOriginalSubtractJournal;
 now(): string;
 /** Only an independently verified, fixed ORIGINAL query endpoint may be configured; native balance GET is not one. */
 queryOriginal?: {contractDigest: string; endpointEvidenceId: string; preflight(): Promise<void>; query(plan: Readonly<DomainRecord>): Promise<RefundSubtractCapture | undefined>};
}
/** Independent executor, not signer/registry. A lost ACK has no capture and never causes a second subtract. */
export class RefundOriginalSubtractExecutor {
 readonly #o: RefundOriginalSubtractExecutorOptions;
 constructor(o: RefundOriginalSubtractExecutorOptions) {this.#o = {...o, binding: structuredClone(o.binding)};}
 async preflight(): Promise<void> {check(typeof this.#o.journal.reserve === 'function' && typeof this.#o.journal.load === 'function' && typeof this.#o.journal.save === 'function' && typeof this.#o.client.subtractBalance === 'function', 'REFUND_ORIGINAL_SUBTRACT_NOT_READY');}
 async execute(operationId: string, mode: 'send_once' | 'query_original'): Promise<'captured' | 'unknown'> {
  const o = this.#o; await this.preflight(); const state = await o.readAuthoritativeState();
  const plan = refundSubtractDispatchPlan(state, {environment: o.binding.environment, demo: false, now: o.now, id: () => {throw Error('NO_IDS');}}, operationId);
  const ns = object(plan.native_namespace); check(ns.environment === o.binding.environment && ns.instance === o.binding.instance && ns.epoch === o.binding.epoch && plan.native_actor_ref === o.binding.actor && plan.native_contract_digest === o.binding.contractDigest, 'REFUND_ORIGINAL_EXECUTOR_BINDING_REJECTED');
  const prior = await o.journal.load(operationId); if (prior) {check(digest(prior.plan) === digest(plan), 'REFUND_ORIGINAL_CAPTURE_CONFLICT'); return 'captured';}
  if (mode === 'query_original') {
   if (!o.queryOriginal) return 'unknown';
   check(o.queryOriginal.contractDigest === plan.native_contract_digest && !!o.queryOriginal.endpointEvidenceId, 'REFUND_ORIGINAL_QUERY_NOT_VERIFIED'); await o.queryOriginal.preflight();
   const captured = await o.queryOriginal.query(Object.freeze(structuredClone(plan)));
   if (!captured) return 'unknown'; check(digest(captured.plan) === digest(plan) && responseHash.test(captured.sourceRef) && captured.response.id === plan.native_user_ref && captured.response.role === 'user' && captured.response.status === 'inactive' && amount(captured.response.balance), 'REFUND_ORIGINAL_QUERY_RECEIPT_REJECTED'); await o.journal.save(captured); return 'captured';
  }
  const reserved = await o.journal.reserve(Object.freeze(structuredClone(plan))); check(reserved !== 'conflict', 'REFUND_ORIGINAL_DISPATCH_CONFLICT'); if (reserved !== 'reserved') return 'unknown';
  let result: RemoteOutcome<Consumer>; try {result = await o.client.subtractBalance({userId: str(plan, 'native_user_ref'), amount: str(plan, 'native_amount'), notes: 'refund-reclaim/' + operationId}, {operationId, idempotencyKey: str(plan, 'idempotency_key'), actor: str(plan, 'native_actor_ref')});} catch {return 'unknown';}
  if (result.effectState !== 'confirmed' || result.error || !result.data || result.data.id !== plan.native_user_ref || result.data.role !== 'user' || result.data.status !== 'inactive' || !amount(result.data.balance) || !responseHash.test(String(result.evidenceRef))) return 'unknown';
  // response_balance is retained only as the original response field, NEVER compared to a prior/current balance to infer this debit.
  await o.journal.save({plan: structuredClone(plan), response: structuredClone(result.data), sourceRef: result.evidenceRef!, observedAt: o.now()}); return 'captured';
 }
}
