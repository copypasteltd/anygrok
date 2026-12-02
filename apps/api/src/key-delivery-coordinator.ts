import { randomUUID } from 'node:crypto';
import { beginKeySecretDelivery, applyKeySecretDelivery, holdKeySecretDelivery, keySecretDeliveryDispatch, registerEvidence, PlatformError, type Actor, type DomainRecord, type EngineInput, type EngineResult, type PlatformState } from '@anygrok/domain';
import { withNormalizedProposalContext, normalizedDigest, verifyRawEvidenceReceipt, type PlatformStore, type SessionProposalProof, type RawReceiptAuthority, type TrustedNormalizedEvidence } from '@anygrok/db';

export interface SignedKeySecretReceipt { raw_body_base64: string; signature: string }
/** Independent executor: it resolves the durable delivery claim itself. No scope or plaintext authorizer is supplied by BFF. */
export interface KeySecretDeliverySourcePort {
    readonly binding: { environment: string; instance: string; epoch: string };
    preflight(): Promise<void>;
    deliver(input: { delivery_operation_id: string }): Promise<{ secret: string; receipt: SignedKeySecretReceipt } | undefined>;
    /** Registry validates the actual signed bytes independently and persists the exact consumption receipt. */
    persistReceipt(receipt: SignedKeySecretReceipt): Promise<TrustedNormalizedEvidence>;
}
export interface KeySecretDeliveryCoordinatorOptions {
    store: PlatformStore; source: KeySecretDeliverySourcePort; authorities: readonly RawReceiptAuthority[];
    environment: string; now?: () => string; id?: () => string; sessionIdleTtlMs?: number;
}
const text = (value: unknown): string => typeof value === 'string' ? value : '';
const object = (value: unknown): DomainRecord => value && typeof value === 'object' && !Array.isArray(value) ? value as DomainRecord : {};
const fields = ['operation_id', 'kind', 'status', 'effect_state', 'credit_state', 'manual_hold', 'handling_case_id', 'subject_type', 'subject_id', 'consumer_id', 'resource_id', 'binding_epoch', 'revision', 'created_at', 'updated_at', 'status_url', 'result_ref', 'error', 'processing_disposition'];
function required(value: unknown, code: string): asserts value { if (!value) throw new PlatformError(code, 503); }
function raw(value: SignedKeySecretReceipt): Buffer {
    required(value && Object.keys(value).sort().join(',') === 'raw_body_base64,signature' && typeof value.raw_body_base64 === 'string' && value.raw_body_base64.length > 0 && value.raw_body_base64.length <= 100000 && /^[A-Za-z0-9+/]+={0,2}$/.test(value.raw_body_base64) && typeof value.signature === 'string' && value.signature.length <= 200, 'KEY_DELIVERY_SIGNED_RECEIPT_REQUIRED');
    const bytes = Buffer.from(value.raw_body_base64, 'base64');
    required(bytes.toString('base64') === value.raw_body_base64 && bytes.length <= 65536, 'KEY_DELIVERY_SIGNED_RECEIPT_REQUIRED');
    return bytes;
}
/** First response only. Claim, source consume, independent signed receipt persistence, then typed apply. */
export class KeySecretDeliveryCoordinator {
    readonly allowedOperations = Object.freeze(['deliverKeySecret'] as const);
    #options: KeySecretDeliveryCoordinatorOptions; #fenced = false; #closed = false;
    constructor(options: KeySecretDeliveryCoordinatorOptions) {
        required(options.source && typeof options.source.deliver === 'function' && typeof options.source.persistReceipt === 'function' && typeof options.source.preflight === 'function' && options.authorities.length && options.source.binding.environment === options.environment, 'KEY_DELIVERY_INDEPENDENT_SOURCE_REQUIRED');
        this.#options = { ...options, authorities: [...options.authorities] };
    }
    close(): void { this.#closed = true; }
    #now(): string { return this.#options.now?.() ?? new Date().toISOString(); }
    #deps(at: string) { return { now: () => at, environment: this.#options.environment, ...(this.#options.sessionIdleTtlMs===undefined?{}:{sessionIdleTtlMs:this.#options.sessionIdleTtlMs}) }; }
    #ready(state: PlatformState, keyId: string): string {
        const key = state.keys[keyId], createId = text(key?.operation_id), create = state.operations[createId];
        if (create?.key_secret_delivery_operation_id) return text(state.operations[text(create.key_secret_delivery_operation_id)]?.ready_evidence_id);
        const matches = Object.values(state.evidenceRecords).filter(e => e.kind === 'native_key_secret_ready' && e.subject_id === createId && e.target_digest === create?.intent_digest && object(e.payload).key_ref_id === keyId);
        required(matches.length === 1, 'KEY_DELIVERY_READY_RECEIPT_REQUIRED');
        return text(matches[0]!.evidence_id);
    }
    async execute(operationId: string, actor: Actor, input: EngineInput, sessionProof?: SessionProposalProof): Promise<EngineResult | undefined> {
        if (operationId !== 'deliverKeySecret') return undefined;
        required(!this.#closed, 'KEY_DELIVERY_COORDINATOR_CLOSED');
        required(sessionProof && sessionProof.token && sessionProof.csrfToken && sessionProof.origin, 'KEY_DELIVERY_SESSION_PROOF_REQUIRED');
        const initial = await this.#options.store.read(), at = this.#now(), id = this.#options.id?.() ?? randomUUID(), readyEvidenceId = this.#ready(initial, text(input.params.id));
        const request: EngineInput = { params: { ...input.params }, query: { ...input.query }, body: structuredClone(input.body), headers: Object.fromEntries(Object.entries(input.headers).filter(([k]) => ['idempotency-key', 'if-match', 'x-step-up-id', 'x-request-id'].includes(k))) };
        const claim = await withNormalizedProposalContext({ kind: 'key_delivery_claim', subjectId: id, actorSessionId: actor.sessionId ?? null, operationId, input: request, evidenceId: readyEvidenceId, evidenceIds: [readyEvidenceId], generatedIds: [], occurredAt: at, sessionProof: { ...sessionProof }, nativeKeyMetadata: { keyRefId: text(input.params.id) } }, () => this.#options.store.transaction(state => beginKeySecretDelivery(state, this.#deps(at), actor, { input: request, operationUuid: id, readyEvidenceId })));
        if (!claim.fresh) return this.#accepted(claim.operationId);
        if (this.#fenced) { await this.#hold(claim.operationId, 'KEY_DELIVERY_COORDINATOR_FENCED'); return this.#accepted(claim.operationId); }
        // No source preflight/POST is made until the real authenticated claim has committed.
        let plaintext: string | undefined;
        try {
            keySecretDeliveryDispatch(await this.#options.store.read(), this.#deps(this.#now()), claim.operationId);
            await this.#options.source.preflight();
            keySecretDeliveryDispatch(await this.#options.store.read(), this.#deps(this.#now()), claim.operationId);
            const reply = await this.#options.source.deliver({ delivery_operation_id: claim.operationId });
            required(reply && Object.keys(reply).sort().join(',') === 'receipt,secret' && typeof reply.secret === 'string' && reply.secret.length > 0 && reply.secret.length <= 65536 && !/[\r\n\u0000]/.test(reply.secret), 'KEY_DELIVERY_SOURCE_CONSUMPTION_REQUIRED');
            plaintext = reply.secret;
            const receiptAt = this.#now(), proof = verifyRawEvidenceReceipt(raw(reply.receipt), reply.receipt.signature, this.#options.environment, this.#options.authorities, receiptAt);
            const current = await this.#options.store.read(), op = current.operations[claim.operationId], intent = keySecretDeliveryDispatch(current, this.#deps(receiptAt), claim.operationId);
            required(proof.kind === 'native_key_secret_consumption' && proof.subjectId === claim.operationId && proof.targetDigest === op?.intent_digest && proof.instance === object(intent.native_namespace).instance && proof.epoch === object(intent.native_namespace).epoch && proof.issuedAt <= receiptAt && proof.expiresAt > receiptAt, 'KEY_DELIVERY_CONSUMPTION_SCOPE_MISMATCH');
            const preview = structuredClone(current); this.#register(preview, proof, receiptAt);
            applyKeySecretDelivery(preview, this.#deps(receiptAt), claim.operationId, proof.id);
            const saved = await this.#options.source.persistReceipt(reply.receipt);
            required(normalizedDigest(saved) === normalizedDigest(proof), 'KEY_DELIVERY_REGISTRY_ACK_MISMATCH');
            const applyAt = this.#now();
            await withNormalizedProposalContext({ kind: 'key_delivery_apply', subjectId: claim.operationId, actorSessionId: null, operationId: null, input: null, evidenceId: proof.id, evidenceIds: [proof.id], generatedIds: [], occurredAt: applyAt }, () => this.#options.store.transaction(state => {
                keySecretDeliveryDispatch(state, this.#deps(applyAt), claim.operationId);
                this.#register(state, proof, applyAt);
                return applyKeySecretDelivery(state, this.#deps(applyAt), claim.operationId, proof.id);
            }));
            const final = await this.#options.store.read(), finalOp = final.operations[claim.operationId];
            required(finalOp?.status === 'succeeded' && finalOp.evidence_id === proof.id && finalOp.source_consumed_at === proof.payload.consumed_at, 'KEY_DELIVERY_APPLY_NOT_PERSISTED');
            // A session/key revocation while the verifier was applying also discards the one response.
            beginKeySecretDelivery(structuredClone(final), this.#deps(this.#now()), actor, { input: request, operationUuid: id, readyEvidenceId });
            const result: EngineResult = { status: 200, body: { key_ref_id: claim.keyRefId, secret: plaintext, delivered_at: proof.payload.consumed_at! }, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' } };
            plaintext = undefined;
            return result;
        } catch {
            plaintext = undefined;
            this.#fenced = true;
            await this.#hold(claim.operationId, 'KEY_DELIVERY_SOURCE_OR_APPLY_UNKNOWN');
            return this.#accepted(claim.operationId);
        }
    }
    #register(state: PlatformState, proof: TrustedNormalizedEvidence, at: string): void {
        registerEvidence(state, { evidence_id: proof.id, kind: proof.kind, subject_id: proof.subjectId, target_digest: proof.targetDigest!, payload: proof.payload, environment: proof.environment, instance: proof.instance!, epoch: proof.epoch!, issued_at: proof.issuedAt, expires_at: proof.expiresAt, source_ref: proof.sourceRef, simulation: false }, { now: () => at, id: randomUUID }, { authorityId: proof.issuer, method: proof.method, environment: proof.environment, instance: proof.instance!, epoch: proof.epoch!, allowedKinds: [proof.kind], verify: receipt => normalizedDigest(receipt.payload) === proof.payloadDigest });
        state.evidenceRecords[proof.id]!.source_raw_digest = proof.rawDigest!;
    }
    async #accepted(id: string): Promise<EngineResult> {
        const op = (await this.#options.store.read()).operations[id]; required(op, 'KEY_DELIVERY_OPERATION_MISSING');
        return { status: 202, body: { operation: Object.fromEntries(fields.filter(k => Object.hasOwn(op, k)).map(k => [k, op[k]!])) }, headers: { 'Cache-Control': 'no-store' } };
    }
    async #hold(id: string, reasonCode: string): Promise<void> {
        const at = this.#now();
        try { await withNormalizedProposalContext({ kind: 'key_delivery_hold', subjectId: id, actorSessionId: null, operationId: null, input: { params: {}, query: {}, headers: {}, body: { reason_code: reasonCode } }, evidenceId: null, evidenceIds: [], generatedIds: [], occurredAt: at }, () => this.#options.store.transaction(state => holdKeySecretDelivery(state, this.#deps(at), id, { reasonCode }))); }
        catch { /* The durable original claim still fences every duplicate after restart. */ }
    }
}
