import { beginKeyRotation, advanceKeyRotation, holdKeyRotation, requestKeyRotationCompensation, claimNativeKeyRotationChild, keyRotationNativePolicy, type Actor, type DomainRecord, type EngineInput, type KeyRotationChildIds, type KeyRotationDependencies, type NativeKeyRotationPolicy, type NativeKeyRotationStage, type PlatformState } from '@anygrok/domain';
import { StoreError } from './errors.js';
import { normalizedDigest } from './normalized-validation.js';
import { requireNativeKeyCreateReceipt, requireNativeKeyPolicy, requireNativeKeyReadback } from './native-key-replay.js';
import { requireKeySecretConsumptionSource } from './key-delivery-replay.js';
import type { TrustedEvidenceLookup, TrustedNormalizedEvidence } from './normalized-source-validation.js';

export interface KeyRotationProposal {
    kind: 'key_rotation_claim' | 'key_rotation_child' | 'key_rotation_advance' | 'key_rotation_hold' | 'key_rotation_compensate';
    subjectId: string; actorSessionId: string | null; operationId: string | null; input: EngineInput | null;
    evidenceId: string | null; evidenceIds: string[]; occurredAt: string; generatedIds: string[];
    rotationMetadata?: { parentId?: string; stage?: NativeKeyRotationStage; newKeyRefId?: string; childIds?: KeyRotationChildIds };
}
const text = (v: unknown): string => typeof v === 'string' ? v : '';
const obj = (v: unknown): DomainRecord => v && typeof v === 'object' && !Array.isArray(v) ? v as DomainRecord : {};
function fail(code: string): never { throw new StoreError('INVALID_STATE', code); }
function exactKeys(value: object, keys: string[]): boolean { return Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)); }
async function source(state: PlatformState, id: string, environment: string, now: string, lookup: TrustedEvidenceLookup): Promise<TrustedNormalizedEvidence> {
    const e = await lookup(id), row = state.evidenceRecords[id];
    if (!e || !row || e.id !== id || e.method !== 'native_http_verifier' || e.revokedAt !== null || e.environment !== environment || !e.instance || !e.epoch || !Number.isFinite(Date.parse(e.issuedAt)) || !Number.isFinite(Date.parse(e.expiresAt)) || e.issuedAt > now || e.expiresAt <= now || e.payloadDigest !== normalizedDigest(e.payload) || e.kind !== 'native_key_policy' && (!e.rawDigest || !/^sha256:[a-f0-9]{64}$/.test(e.rawDigest))) fail('KEY_ROTATION_INDEPENDENT_SOURCE_REQUIRED');
    if (row.evidence_id !== e.id || row.status !== 'verified' || row.simulation !== false || row.revoked_at !== null || row.kind !== e.kind || row.subject_id !== e.subjectId || row.target_digest !== e.targetDigest || row.environment !== e.environment || row.instance !== e.instance || row.epoch !== e.epoch || row.verification_method !== e.method || row.issuer_id !== e.issuer || row.source_ref !== e.sourceRef || row.issued_at !== e.issuedAt || row.expires_at !== e.expiresAt || row.payload_digest !== e.payloadDigest || normalizedDigest(row.payload) !== e.payloadDigest || row.source_raw_digest !== undefined && row.source_raw_digest !== e.rawDigest) fail('KEY_ROTATION_SOURCE_PROJECTION_MISMATCH');
    return e;
}
/** Resolves ORIGINAL receipts by their saved IDs. Never accepts a desired-after aggregate. */
export async function requireKeyRotationSources(state: PlatformState, id: string, environment: string, now: string, lookup: TrustedEvidenceLookup): Promise<TrustedNormalizedEvidence[]> {
    const op = state.operations[id], i = obj(op?.intent), ns = obj(i.native_namespace), proofs = new Map<string, TrustedNormalizedEvidence>();
    if (!op || op.kind !== 'rotate_key' || op.intent_digest !== normalizedDigest(i) || ns.environment !== environment) fail('KEY_ROTATION_PARENT_REQUIRED');
    const policy = keyRotationNativePolicy(obj(i.native_key_policy), text(i.native_key_policy_evidence_id));
    const add = async (eid: string) => { const e = await source(state, eid, environment, now, lookup); if (e.instance !== ns.instance || e.epoch !== ns.epoch) fail('KEY_ROTATION_SOURCE_NAMESPACE_CHANGED'); proofs.set(eid, e); return e; };
    await requireNativeKeyPolicy(state, policy, environment, now, lookup); await add(policy.evidenceRef);
    const oldId = text(i.old_operation_id), oldProofId = text(i.old_evidence_id);
    await requireNativeKeyReadback(state, oldId, oldProofId, environment, now, lookup); await add(oldProofId);
    const overlap = obj(i.overlap);
    if (overlap.policy === 'approved_overlap') {
        const e = await add(text(overlap.evidence_id)), config = state.configs[text(overlap.config_version_id)];
        if (e.kind !== 'native_key_rotation_overlap_policy' || e.subjectId !== overlap.config_version_id || !config || e.targetDigest !== config.payload_digest || e.payloadDigest !== config.payload_digest || normalizedDigest(config.payload) !== e.payloadDigest) fail('KEY_ROTATION_APPROVED_OVERLAP_SOURCE_REQUIRED');
        if (overlap.expiry_capability_evidence_id) { const cap = await add(text(overlap.expiry_capability_evidence_id)); if (cap.kind !== 'native_key_expiry_capability' || cap.subjectId !== ns.instance || cap.targetDigest !== cap.payloadDigest) fail('KEY_ROTATION_NATIVE_EXPIRY_SOURCE_REQUIRED'); }
    }
    const children = obj(i.child_operation_ids);
    for (const stage of ['expire_old', 'create', 'revoke_old', 'revoke_new'] as const) {
        const childId = text(children[stage]), child = state.operations[childId];
        if (!child) continue;
        if (child.rotation_parent_operation_id !== id || child.rotation_stage !== stage || obj(child.intent).rotation_parent_operation_id !== id || obj(child.intent).rotation_stage !== stage) fail('KEY_ROTATION_CHILD_SOURCE_PARENT_MISMATCH');
        if (child.native_create_receipt_evidence_id) { const eid = text(child.native_create_receipt_evidence_id); await requireNativeKeyCreateReceipt(state, childId, eid, environment, now, lookup); await add(eid); }
        if (child.status === 'succeeded') { const eid = text(child.evidence_id); await requireNativeKeyReadback(state, childId, eid, environment, now, lookup); await add(eid); }
        if (stage === 'create' && child.key_secret_delivery_operation_id) {
            const deliveryId = text(child.key_secret_delivery_operation_id), delivery = state.operations[deliveryId];
            if (delivery?.status === 'succeeded') { const eid = text(delivery.evidence_id); await requireKeySecretConsumptionSource(state, deliveryId, eid, environment, now, lookup); await add(eid); }
        }
    }
    return [...proofs.values()];
}
/** Root verifier supplies signed current-session admission and server-owned policy. Replay starts from authoritative before. */
export async function replayKeyRotationProposal(state: PlatformState, proposal: KeyRotationProposal, deps: KeyRotationDependencies, actor: Actor | null, policy: NativeKeyRotationPolicy, lookup: TrustedEvidenceLookup, currentTime: string): Promise<void> {
    if (!deps.environment || proposal.generatedIds.length || proposal.evidenceId !== null || proposal.evidenceIds.length || !Number.isFinite(Date.parse(currentTime)) || !Number.isFinite(Date.parse(proposal.occurredAt)) || Date.parse(proposal.occurredAt) < Date.parse(currentTime) - 30000 || Date.parse(proposal.occurredAt) > Date.parse(currentTime) + 1000) fail('KEY_ROTATION_PROPOSAL_SCOPE_INVALID');
    const m = proposal.rotationMetadata;
    if (proposal.kind === 'key_rotation_claim') {
        if (!actor || proposal.actorSessionId !== actor.sessionId || proposal.operationId !== 'rotateKey' || !proposal.input || !m || !exactKeys(m, ['newKeyRefId', 'childIds']) || !m.childIds || !m.newKeyRefId) fail('KEY_ROTATION_CLAIM_SCOPE_REQUIRED');
        const key = state.keys[proposal.input.params.id ?? ''], old = state.operations[text(key?.operation_id)];
        if (!key || !old) fail('KEY_ROTATION_OLD_SOURCE_REQUIRED');
        await requireNativeKeyPolicy(state, policy.native, deps.environment, currentTime, lookup); await source(state, policy.native.evidenceRef, deps.environment, currentTime, lookup);
        await requireNativeKeyReadback(state, text(old.operation_id), text(key.evidence_id), deps.environment, currentTime, lookup); await source(state, text(key.evidence_id), deps.environment, currentTime, lookup);
        if (obj(proposal.input.body).overlap_policy === 'approved_overlap' && policy.overlap) await source(state, policy.overlap.evidenceRef, deps.environment, currentTime, lookup);
        const request = { input: proposal.input, operationUuid: proposal.subjectId, newKeyRefUuid: m.newKeyRefId, childOperationIds: m.childIds, policy };
        beginKeyRotation(structuredClone(state), { ...deps, now: () => currentTime }, actor, request); beginKeyRotation(state, deps, actor, request); return;
    }
    if (proposal.actorSessionId !== null || proposal.operationId !== null) fail('KEY_ROTATION_INTERNAL_SCOPE_REQUIRED');
    if (proposal.kind === 'key_rotation_hold') {
        const body = obj(proposal.input?.body);
        if (m !== undefined || !proposal.input || Object.keys(proposal.input.params).length || Object.keys(proposal.input.query).length || Object.keys(proposal.input.headers).length || !exactKeys(body, ['reason_code']) || typeof body.reason_code !== 'string') fail('KEY_ROTATION_HOLD_SCOPE_REQUIRED');
        holdKeyRotation(state, deps, proposal.subjectId, { reasonCode: body.reason_code }); return;
    }
    if (proposal.kind === 'key_rotation_child') {
        if (!m || !exactKeys(m, ['parentId', 'stage']) || !m.parentId || !m.stage || proposal.input !== null || text(obj(state.operations[m.parentId]?.intent).child_operation_ids && obj(obj(state.operations[m.parentId]?.intent).child_operation_ids)[m.stage]) !== proposal.subjectId) fail('KEY_ROTATION_CHILD_SCOPE_REQUIRED');
        await requireKeyRotationSources(state, m.parentId, deps.environment, currentTime, lookup);
        claimNativeKeyRotationChild(structuredClone(state), { ...deps, now: () => currentTime }, m.parentId, m.stage); claimNativeKeyRotationChild(state, deps, m.parentId, m.stage); return;
    }
    if (m !== undefined || proposal.input !== null) fail('KEY_ROTATION_PROGRESS_SCOPE_REQUIRED');
    await requireKeyRotationSources(state, proposal.subjectId, deps.environment, currentTime, lookup);
    if (proposal.kind === 'key_rotation_advance') { advanceKeyRotation(structuredClone(state), { ...deps, now: () => currentTime }, proposal.subjectId); advanceKeyRotation(state, deps, proposal.subjectId); return; }
    if (proposal.kind === 'key_rotation_compensate') { requestKeyRotationCompensation(structuredClone(state), { ...deps, now: () => currentTime }, proposal.subjectId); requestKeyRotationCompensation(state, deps, proposal.subjectId); return; }
    fail('KEY_ROTATION_PROPOSAL_KIND_INVALID');
}

/** Exact protected parent replay: the real consumed grant, immutable IDs and permanent index. */
export async function validateKeyRotationSources(before: PlatformState, after: PlatformState, environment: string, at: string, lookup: TrustedEvidenceLookup): Promise<TrustedNormalizedEvidence[]> {
    const proofs = new Map<string, TrustedNormalizedEvidence>();
    for (const [id, row] of Object.entries(after.operations)) {
        if (row.kind !== 'rotate_key' || normalizedDigest(before.operations[id] ?? null) === normalizedDigest(row)) continue;
        const old = before.operations[id], i = obj(row.intent), when = text(row.updated_at);
        if (!Number.isFinite(Date.parse(when)) || when > at || Date.parse(when) < Date.parse(at) - 30000) fail('KEY_ROTATION_EXACT_CLOCK_REQUIRED');
        const draft = structuredClone(before), deps = { environment, now: () => when };
        if (!old) {
            const actor: Actor = { userId: text(row.user_id), consumerId: text(row.consumer_id), sessionId: text(row.request_session_id), audience: 'app', roles: before.users[text(row.user_id)]?.roles ?? [] };
            const overlap = obj(i.overlap), policy: NativeKeyRotationPolicy = { native: keyRotationNativePolicy(obj(i.native_key_policy), text(i.native_key_policy_evidence_id)), ...(overlap.policy === 'approved_overlap' ? { overlap: { configVersionId: text(overlap.config_version_id), evidenceRef: text(overlap.evidence_id), seconds: Number(overlap.seconds), ...(overlap.expiry_capability_evidence_id ? { expiryCapabilityEvidenceRef: text(overlap.expiry_capability_evidence_id) } : {}) } } : {}) };
            const input: EngineInput = { params: { id: text(i.old_key_ref_id) }, query: {}, body: i.request_body, headers: { 'idempotency-key': text(i.idempotency_key), 'if-match': text(i.initial_if_match), 'x-step-up-id': text(i.step_up_id) } };
            const request = { input, operationUuid: id, newKeyRefUuid: text(i.new_key_ref_id), childOperationIds: obj(i.child_operation_ids) as unknown as KeyRotationChildIds, policy };
            await requireNativeKeyPolicy(before, policy.native, environment, at, lookup);
            await requireNativeKeyReadback(before, text(i.old_operation_id), text(i.old_evidence_id), environment, at, lookup);
            for (const eid of [policy.native.evidenceRef, text(i.old_evidence_id), ...(policy.overlap ? [policy.overlap.evidenceRef] : [])]) { const e = await source(before, eid, environment, at, lookup); proofs.set(e.id, e); }
            beginKeyRotation(structuredClone(before), { ...deps, now: () => at }, actor, request); beginKeyRotation(draft, deps, actor, request);
            if (normalizedDigest(draft.stepUps[text(i.step_up_id)]) !== normalizedDigest(after.stepUps[text(i.step_up_id)]) || normalizedDigest(draft.idempotency[text(i.idempotency_index)]) !== normalizedDigest(after.idempotency[text(i.idempotency_index)])) fail('KEY_ROTATION_EXACT_GRANT_OR_INDEX_REQUIRED');
        } else {
            if (row.intent_digest !== old.intent_digest || normalizedDigest(row.intent) !== normalizedDigest(old.intent) || row.claimed_at !== old.claimed_at || row.claim_fence !== old.claim_fence) fail('KEY_ROTATION_FIXED_AUTHORIZATION_CHANGED');
            if (row.status === 'result_unknown' && row.stage === old.stage) holdKeyRotation(draft, deps, id, { reasonCode: text(obj(row.error).code) });
            else {
                for (const e of await requireKeyRotationSources(before, id, environment, at, lookup)) proofs.set(e.id, e);
                if (row.stage === 'compensation_required') { requestKeyRotationCompensation(structuredClone(before), { ...deps, now: () => at }, id); requestKeyRotationCompensation(draft, deps, id); }
                else { advanceKeyRotation(structuredClone(before), { ...deps, now: () => at }, id); advanceKeyRotation(draft, deps, id); }
            }
        }
        if (normalizedDigest(draft.operations[id]) !== normalizedDigest(row)) fail('KEY_ROTATION_EXACT_PURE_PARENT_REQUIRED');
        for (const [key, value] of Object.entries(before.keys)) if (normalizedDigest(value) !== normalizedDigest(after.keys[key] ?? null)) fail('KEY_ROTATION_PARENT_CANNOT_WRITE_NATIVE_KEY');
    }
    for (const [id, old] of Object.entries(before.operations)) if (old.kind === 'rotate_key') {
        const row = after.operations[id], i = obj(old.intent);
        if (!row || normalizedDigest(old.intent) !== normalizedDigest(row.intent) || old.intent_digest !== row.intent_digest || old.claim_fence !== row.claim_fence || normalizedDigest(before.idempotency[text(i.idempotency_index)]) !== normalizedDigest(after.idempotency[text(i.idempotency_index)])) fail('KEY_ROTATION_PERMANENT_PARENT_REMOVED');
    }
    return [...proofs.values()];
}
