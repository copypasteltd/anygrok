import { beginKeySecretDelivery, applyKeySecretDelivery, holdKeySecretDelivery, replayKeySecretDeliveryClaim, type Actor, type DomainRecord, type EngineInput, type KeySecretDeliveryDependencies, type PlatformState } from '@anygrok/domain';
import type { TrustedEvidenceLookup, TrustedNormalizedEvidence } from './normalized-source-validation.js';
import { StoreError } from './errors.js';
import { normalizedDigest } from './normalized-validation.js';
import { requireNativeKeyCreateReceipt, requireNativeKeyReadback } from './native-key-replay.js';

export interface KeyDeliveryProposal {
    kind: 'key_delivery_claim' | 'key_delivery_apply' | 'key_delivery_hold'; subjectId: string;
    actorSessionId: string | null; operationId: string | null; input: EngineInput | null;
    evidenceId: string | null; evidenceIds: string[]; occurredAt: string; generatedIds: string[];
    nativeKeyMetadata?: { keyRefId: string };
}
const obj = (value: unknown): DomainRecord => value && typeof value === 'object' && !Array.isArray(value) ? value as DomainRecord : {};
const text = (value: unknown): string => typeof value === 'string' ? value : '';
function fail(code: string): never { throw new StoreError('INVALID_STATE', code); }
/** Original source registry evidence must exactly match its aggregate projection. */
async function independent(state: PlatformState, id: string, kind: string, subject: string, target: string, ns: DomainRecord, environment: string, now: string, lookup: TrustedEvidenceLookup): Promise<TrustedNormalizedEvidence> {
    const e = await lookup(id), row = state.evidenceRecords[id];
    if (!e || !row || e.id !== id || e.kind !== kind || e.subjectId !== subject || e.targetDigest !== target || e.environment !== environment || e.environment !== ns.environment || e.instance !== ns.instance || e.epoch !== ns.epoch || e.method !== 'native_http_verifier' || e.revokedAt !== null || kind !== 'native_key_policy' && (!e.rawDigest || !/^sha256:[a-f0-9]{64}$/.test(e.rawDigest)) || !Number.isFinite(Date.parse(e.issuedAt)) || !Number.isFinite(Date.parse(e.expiresAt)) || e.issuedAt > now || e.expiresAt <= now || e.payloadDigest !== normalizedDigest(e.payload)) fail('KEY_DELIVERY_INDEPENDENT_SOURCE_REQUIRED');
    if (row.evidence_id !== id || row.status !== 'verified' || row.simulation !== false || row.revoked_at !== null || row.kind !== e.kind || row.subject_id !== e.subjectId || row.environment !== e.environment || row.instance !== e.instance || row.epoch !== e.epoch || row.verification_method !== e.method || row.issuer_id !== e.issuer || row.source_ref !== e.sourceRef || row.target_digest !== e.targetDigest || row.payload_digest !== e.payloadDigest || normalizedDigest(row.payload) !== e.payloadDigest || row.issued_at !== e.issuedAt || row.expires_at !== e.expiresAt || row.source_raw_digest !== undefined && row.source_raw_digest !== e.rawDigest) fail('KEY_DELIVERY_SOURCE_PROJECTION_MISMATCH');
    return e;
}
/** Require original create and current readback sources as well as independent secret-store readiness. */
export async function requireKeySecretReadySource(state: PlatformState, keyId: string, evidenceId: string, environment: string, now: string, lookup: TrustedEvidenceLookup): Promise<TrustedNormalizedEvidence> {
    const key = state.keys[keyId], create = state.operations[text(key?.operation_id)], intent = obj(create?.intent);
    if (!key || !create || create.kind !== 'create_key' || create.subject_id !== keyId || create.status !== 'succeeded' || create.effect_state !== 'confirmed' || create.remote_effect !== 'verified') fail('KEY_DELIVERY_ORIGINAL_CREATE_REQUIRED');
    const ns: DomainRecord = { environment: intent.environment!, instance: intent.native_instance!, epoch: intent.native_epoch! };
    const original = await requireNativeKeyCreateReceipt(state, text(create.operation_id), text(create.native_create_receipt_evidence_id), environment, now, lookup);
    const readback = await requireNativeKeyReadback(state, text(create.operation_id), text(create.evidence_id), environment, now, lookup);
    await independent(state, original.id, 'native_key_create_receipt', text(create.operation_id), text(create.intent_digest), ns, environment, now, lookup);
    await independent(state, readback.id, 'native_key_readback', text(create.operation_id), text(create.intent_digest), ns, environment, now, lookup);
    const policyId = text(create.native_key_policy_evidence_id), policy = state.evidenceRecords[policyId];
    if (!policy) fail('KEY_DELIVERY_ORIGINAL_POLICY_REQUIRED');
    await independent(state, policyId, 'native_key_policy', text(ns.instance), text(create.native_key_policy_digest), ns, environment, now, lookup);
    return independent(state, evidenceId, 'native_key_secret_ready', text(create.operation_id), text(create.intent_digest), ns, environment, now, lookup);
}
export async function requireKeySecretConsumptionSource(state: PlatformState, deliveryId: string, evidenceId: string, environment: string, now: string, lookup: TrustedEvidenceLookup): Promise<TrustedNormalizedEvidence> {
    const op = state.operations[deliveryId], intent = obj(op?.intent);
    if (!op || op.kind !== 'key_secret_delivery' || op.intent_digest !== normalizedDigest(intent)) fail('KEY_DELIVERY_CLAIM_REQUIRED');
    return independent(state, evidenceId, 'native_key_secret_consumption', deliveryId, text(op.intent_digest), obj(intent.native_namespace), environment, now, lookup);
}
/** Called by the root verifier after signed session admission and evidence hydration. Never accepts an after-state. */
export async function replayKeyDeliveryProposal(state: PlatformState, proposal: KeyDeliveryProposal, deps: KeySecretDeliveryDependencies, actor: Actor | null, lookup: TrustedEvidenceLookup, currentTime: string): Promise<void> {
    if (proposal.generatedIds.length !== 0 || !deps.environment || !Number.isFinite(Date.parse(proposal.occurredAt)) || !Number.isFinite(Date.parse(currentTime)) || Date.parse(proposal.occurredAt) < Date.parse(currentTime) - 30000 || Date.parse(proposal.occurredAt) > Date.parse(currentTime) + 1000) fail('KEY_DELIVERY_PROPOSAL_SCOPE_INVALID');
    if (proposal.kind === 'key_delivery_claim') {
        if (!actor || proposal.actorSessionId !== actor.sessionId || proposal.operationId !== 'deliverKeySecret' || !proposal.input || !proposal.evidenceId || !proposal.nativeKeyMetadata || proposal.nativeKeyMetadata.keyRefId !== proposal.input.params.id || proposal.evidenceIds.length !== 1 || proposal.evidenceIds[0] !== proposal.evidenceId) fail('KEY_DELIVERY_CLAIM_SCOPE_REQUIRED');
        await requireKeySecretReadySource(state, proposal.nativeKeyMetadata.keyRefId, proposal.evidenceId, deps.environment, currentTime, lookup);
        const input = { input: proposal.input, operationUuid: proposal.subjectId, readyEvidenceId: proposal.evidenceId };
        beginKeySecretDelivery(structuredClone(state), { ...deps, now: () => currentTime }, actor, input);
        beginKeySecretDelivery(state, deps, actor, input);
        return;
    }
    if (proposal.actorSessionId !== null || proposal.operationId !== null || proposal.nativeKeyMetadata !== undefined) fail('KEY_DELIVERY_SOURCE_PROPOSAL_SCOPE_INVALID');
    if (proposal.kind === 'key_delivery_apply') {
        if (!proposal.evidenceId || proposal.evidenceIds.length !== 1 || proposal.evidenceIds[0] !== proposal.evidenceId || proposal.input !== null) fail('KEY_DELIVERY_APPLY_SCOPE_REQUIRED');
        const proof = await requireKeySecretConsumptionSource(state, proposal.subjectId, proposal.evidenceId, deps.environment, currentTime, lookup);
        state.evidenceRecords[proof.id]!.source_raw_digest = proof.rawDigest!;
        applyKeySecretDelivery(structuredClone(state), { ...deps, now: () => currentTime }, proposal.subjectId, proposal.evidenceId);
        applyKeySecretDelivery(state, deps, proposal.subjectId, proposal.evidenceId);
        return;
    }
    if (proposal.kind === 'key_delivery_hold') {
        const input = proposal.input, body = obj(input?.body);
        if (proposal.evidenceId !== null || proposal.evidenceIds.length || !input || Object.keys(input.params).length || Object.keys(input.query).length || Object.keys(input.headers).length || Object.keys(body).length !== 1 || typeof body.reason_code !== 'string') fail('KEY_DELIVERY_HOLD_SCOPE_REQUIRED');
        holdKeySecretDelivery(state, deps, proposal.subjectId, { reasonCode: body.reason_code });
        return;
    }
    fail('KEY_DELIVERY_PROPOSAL_KIND_INVALID');
}

/** Exact protected-row replay for normalized persistence. Original creates changed only by delivery are identified by replay output. */
export async function validateKeyDeliverySources(before: PlatformState, after: PlatformState, environment: string, at: string, lookup: TrustedEvidenceLookup): Promise<{ evidence: TrustedNormalizedEvidence[]; createIds: Set<string>; keyIds: Set<string> }> {
    const evidence = new Map<string, TrustedNormalizedEvidence>(), createIds = new Set<string>(), keyIds = new Set<string>();
    const changed = Object.entries(after.operations).filter(([id, row]) => row.kind === 'key_secret_delivery' && normalizedDigest(before.operations[id] ?? null) !== normalizedDigest(row));
    for (const [id, row] of changed) {
        const old = before.operations[id], intent = obj(row.intent), keyId = text(row.subject_id), createId = text(row.original_create_operation_id), when = text(row.updated_at);
        if (keyIds.has(keyId) || !Number.isFinite(Date.parse(when)) || when > at || Date.parse(when) < Date.parse(at) - 30000) fail('KEY_DELIVERY_EXACT_TRANSITION_CLOCK_REQUIRED');
        const draft = structuredClone(before), deps = { environment, now: () => when };
        // Source IDs are independently resolved; the caller cannot provide trusted projection contents.
        const hydrate = async (eid: string, kind: 'ready' | 'consumption') => {
            const projection = after.evidenceRecords[eid]; if (!projection) fail('KEY_DELIVERY_SOURCE_PROJECTION_REQUIRED');
            draft.evidenceRecords[eid] = structuredClone(projection);
            const proof = kind === 'ready' ? await requireKeySecretReadySource(draft, keyId, eid, environment, at, lookup) : await requireKeySecretConsumptionSource(draft, id, eid, environment, at, lookup);
            evidence.set(proof.id, proof);
        };
        if (!old) {
            await hydrate(text(row.ready_evidence_id), 'ready');
            const user = before.users[text(row.user_id)]; if (!user) fail('KEY_DELIVERY_ORIGINAL_ACTOR_REQUIRED');
            const actor: Actor = { userId: user.id, consumerId: text(row.consumer_id), sessionId: text(row.request_session_id), audience: 'app', roles: user.roles };
            const request = { operationUuid: id, keyRefId: keyId, readyEvidenceId: text(row.ready_evidence_id), requestDigest: text(intent.request_digest), stepUpId: text(intent.step_up_id), idempotencyIndex: text(intent.idempotency_index), keyRevision: text(intent.key_revision) };
            replayKeySecretDeliveryClaim(structuredClone(draft), { ...deps, now: () => at }, actor, request);
            replayKeySecretDeliveryClaim(draft, deps, actor, request);
            for (const eid of [text(draft.operations[createId]!.native_key_policy_evidence_id), text(draft.operations[createId]!.native_create_receipt_evidence_id), text(draft.operations[createId]!.evidence_id)]) { const proof = await lookup(eid); if (!proof) fail('KEY_DELIVERY_ORIGINAL_SOURCE_REQUIRED'); evidence.set(eid, proof); }
            const step = request.stepUpId, index = request.idempotencyIndex;
            if (normalizedDigest(draft.stepUps[step]) !== normalizedDigest(after.stepUps[step]) || normalizedDigest(draft.idempotency[index]) !== normalizedDigest(after.idempotency[index])) fail('KEY_DELIVERY_GRANT_OR_IDEMPOTENCY_REPLAY_MISMATCH');
        } else if (row.status === 'succeeded') {
            await hydrate(text(row.evidence_id), 'consumption');
            applyKeySecretDelivery(structuredClone(draft), { ...deps, now: () => at }, id, text(row.evidence_id));
            applyKeySecretDelivery(draft, deps, id, text(row.evidence_id));
        } else if (row.status === 'result_unknown') {
            holdKeySecretDelivery(draft, deps, id, { reasonCode: text(obj(row.error).code) });
        } else fail('KEY_DELIVERY_UNSUPPORTED_LOCAL_TRANSITION');
        if (normalizedDigest(draft.operations[id]) !== normalizedDigest(row) || normalizedDigest(draft.operations[createId]) !== normalizedDigest(after.operations[createId]) || normalizedDigest(draft.keys[keyId]) !== normalizedDigest(after.keys[keyId])) fail('KEY_DELIVERY_EXACT_PURE_TRANSITION_REQUIRED');
        createIds.add(createId); keyIds.add(keyId);
    }
    for (const [id, row] of Object.entries(before.operations)) if (row.kind === 'key_secret_delivery') {
        const next = after.operations[id], intent = obj(row.intent), createId = text(row.original_create_operation_id), keyId = text(row.subject_id), index = text(intent.idempotency_index);
        if (!next || after.operations[createId]?.key_secret_delivery_operation_id !== id || after.keys[keyId]?.secret_delivery_operation_id !== id || normalizedDigest(before.idempotency[index] ?? null) !== normalizedDigest(after.idempotency[index] ?? null)) fail('KEY_DELIVERY_PERMANENT_CLAIM_REMOVED');
    }
    return { evidence: [...evidence.values()], createIds, keyIds };
}

