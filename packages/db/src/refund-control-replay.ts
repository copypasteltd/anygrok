import {assertRefundControlFrozen, assertRefundStopDrainFact, assertRefundOriginalSubtractFact, assertRefundControlFreshClaim, registerEvidence, recordRefundReclaimReceipt, digest, object, str, type DomainRecord, type EngineDependencies, type PlatformState} from '@anygrok/domain';
import type {TrustedEvidenceLookup, TrustedNormalizedEvidence} from './normalized-source-validation.js';
import {StoreError} from './errors.js';

function check(ok: unknown, reason: string): asserts ok {if (!ok) throw new StoreError('INVALID_STATE', reason);}
const sha = /^sha256:[a-f0-9]{64}$/;
function fresh(e: TrustedNormalizedEvidence | undefined, id: string, kind: string, subject: string, target: string, environment: string, now: string): asserts e is TrustedNormalizedEvidence {
 check(e && e.id === id && e.kind === kind && e.subjectId === subject && e.targetDigest === target && e.environment === environment && e.revokedAt === null && ['native_http_verifier', 'provider_signature', 'independent_reconciliation'].includes(e.method) && !!e.issuer && !!e.sourceRef && sha.test(String(e.rawDigest)) && e.payloadDigest === digest(e.payload) && Number.isFinite(Date.parse(e.issuedAt)) && Number.isFinite(Date.parse(e.expiresAt)) && Date.parse(e.issuedAt) <= Date.parse(now) && Date.parse(e.expiresAt) > Date.parse(now), 'REFUND_INDEPENDENT_ORIGINAL_SOURCE_REQUIRED');
}
function register(state: PlatformState, deps: EngineDependencies, e: TrustedNormalizedEvidence): void {
 const row = state.evidenceRecords[e.id];
 if (row) {check(row.status === 'verified' && row.simulation === false && row.revoked_at === null && row.evidence_id === e.id && row.kind === e.kind && row.subject_id === e.subjectId && row.target_digest === e.targetDigest && row.environment === e.environment && row.instance === e.instance && row.epoch === e.epoch && row.issuer_id === e.issuer && row.verification_method === e.method && row.source_ref === e.sourceRef && row.issued_at === e.issuedAt && row.expires_at === e.expiresAt && row.payload_digest === e.payloadDigest && digest(row.payload) === e.payloadDigest && (row.source_raw_digest === undefined || row.source_raw_digest === e.rawDigest), 'REFUND_AGGREGATE_SOURCE_SUBSTITUTED'); return;}
 registerEvidence(state, {evidence_id: e.id, kind: e.kind, subject_id: e.subjectId, target_digest: e.targetDigest!, payload: structuredClone(e.payload), environment: e.environment, ...(e.instance ? {instance: e.instance} : {}), ...(e.epoch ? {epoch: e.epoch} : {}), issued_at: e.issuedAt, expires_at: e.expiresAt, source_ref: e.sourceRef, simulation: false}, deps, {authorityId: e.issuer, method: e.method, environment: e.environment, ...(e.instance ? {instance: e.instance} : {}), ...(e.epoch ? {epoch: e.epoch} : {}), allowedKinds: [e.kind], verify: r => digest(r.payload) === e.payloadDigest});
 state.evidenceRecords[e.id]!.source_raw_digest = e.rawDigest!;
}
/** Independent registry reads are repeated at approval AND first send; aggregate verified flags never suffice. */
export async function requireRefundStopDrainSource(state: PlatformState, refundId: string, evidenceId: string, target: string, deps: EngineDependencies, lookup: TrustedEvidenceLookup, now: string): Promise<TrustedNormalizedEvidence[]> {
 const view = structuredClone(state), snapshot = assertRefundControlFrozen(view, {...deps, now: () => now}, refundId), row = view.refunds[refundId]!, ns = object(snapshot.native_namespace);
 const stop = await lookup(evidenceId); fresh(stop, evidenceId, 'stop_drain', str(row, 'consumer_id'), target, deps.environment!, now);
 check(stop.instance === ns.instance && stop.epoch === ns.epoch && stop.method === 'native_http_verifier', 'REFUND_STOP_SOURCE_NAMESPACE_REQUIRED');
 const drainId = str(stop.payload, 'drain_evidence_id'), drain = await lookup(drainId); fresh(drain, drainId, 'native_inflight_drain', refundId, str(row, 'control_snapshot_digest'), deps.environment!, now);
 check(drain.instance === ns.instance && drain.epoch === ns.epoch, 'REFUND_DRAIN_SOURCE_NAMESPACE_REQUIRED');
 register(view, {...deps, now: () => now}, drain); register(view, {...deps, now: () => now}, stop);
 assertRefundStopDrainFact(view, {...deps, now: () => now}, refundId, stop.payload);
 return [stop, drain];
}
export async function requireRefundClaimSources(state: PlatformState, operationId: string, deps: EngineDependencies, lookup: TrustedEvidenceLookup, now: string): Promise<TrustedNormalizedEvidence[]> {
 const op = state.operations[operationId]; if (!op || !['native_subtract', 'refund'].includes(String(op.kind)) || op.remote_effect !== 'not_sent' || op.first_send_at || op.status !== 'queued') return [];
 const row = state.refunds[String(op.subject_id)]; check(row, 'REFUND_CLAIM_ROW_REQUIRED');
 assertRefundControlFreshClaim(state, {...deps, now: () => now}, operationId);
 if (row.consumed_parts) return []; // Existing consumed-plan source validator remains required.
 if (op.kind === 'native_subtract') return requireRefundStopDrainSource(state, str(row, 'refund_id'), str(object(op.intent), 'barrier_evidence_id'), str(row, 'approval_snapshot_digest'), deps, lookup, now);
 const reclaimId = str(row, 'reclaim_operation_id'), evidenceId = str(row, 'reclaim_evidence_id');
 return [await requireRefundOriginalSubtractSource(state, reclaimId, evidenceId, deps, lookup, now)];
}
export async function requireRefundOriginalSubtractSource(state: PlatformState, operationId: string, evidenceId: string, deps: EngineDependencies, lookup: TrustedEvidenceLookup, now: string): Promise<TrustedNormalizedEvidence> {
 const op = state.operations[operationId]; check(op && op.kind === 'native_subtract', 'REFUND_ORIGINAL_SUBTRACT_OPERATION_REQUIRED');
 const e = await lookup(evidenceId); fresh(e, evidenceId, 'native_subtract_receipt', operationId, str(op, 'intent_digest'), deps.environment!, now);
 check(e.method === 'native_http_verifier' && e.instance === object(op.intent).native_instance && e.epoch === object(op.intent).native_epoch && /^native-response-sha256:[a-f0-9]{64}$/.test(e.sourceRef), 'REFUND_ORIGINAL_SUBTRACT_SOURCE_SCOPE_REQUIRED');
 assertRefundOriginalSubtractFact(state, {...deps, now: () => now}, operationId, e.payload);
 register(structuredClone(state), {...deps, now: () => now}, e); return e;
}
export interface RefundControlProposal {kind: string; subjectId: string; evidenceId: string | null; evidenceIds: string[]; actorSessionId: string | null; operationId: string | null; input: unknown;}
/** Exact new normalized kind: refund_control_evidence; stores the independently proven stop reference only, not approval or money. */
export async function replayRefundControlProposal(state: PlatformState, proposal: RefundControlProposal, deps: EngineDependencies, lookup: TrustedEvidenceLookup, now: string): Promise<void> {
 check(proposal.kind === 'refund_control_evidence' && proposal.actorSessionId === null && proposal.operationId === null && proposal.input === null && proposal.evidenceId && proposal.evidenceIds.length === 2 && proposal.evidenceIds[0] === proposal.evidenceId, 'REFUND_CONTROL_PROPOSAL_SCOPE_REQUIRED');
 const row = state.refunds[proposal.subjectId]; check(row && row.status === 'requested', 'REFUND_CONTROL_REQUEST_REQUIRED');
 // Review scope deliberately uses the existing builder's exact digest, not a new approval policy.
 const {financeReviewDigest} = await import('@anygrok/domain');
 const proofs = await requireRefundStopDrainSource(state, proposal.subjectId, proposal.evidenceId, financeReviewDigest(row), deps, lookup, now);
 check(proofs[1]!.id === proposal.evidenceIds[1], 'REFUND_CONTROL_PROPOSAL_DRAIN_REQUIRED');
 for (const e of [...proofs].reverse()) register(state, deps, e);
 row.stop_drain_evidence_id = proposal.evidenceId;
}
/** Existing native_subtract_receipt kind can delegate here before the original financial receipt builder. */
export async function replayRefundSubtractReceipt(state: PlatformState, operationId: string, evidenceId: string, deps: EngineDependencies, lookup: TrustedEvidenceLookup, now: string): Promise<void> {
 const e = await requireRefundOriginalSubtractSource(state, operationId, evidenceId, deps, lookup, now); register(state, deps, e); recordRefundReclaimReceipt(state, deps, operationId, evidenceId);
}
