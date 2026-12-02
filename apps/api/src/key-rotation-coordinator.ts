import { randomUUID } from 'node:crypto';
import { beginKeyRotation, advanceKeyRotation, holdKeyRotation, requestKeyRotationCompensation, keyRotationChildAuthorization, PlatformError, type Actor, type DomainRecord, type EngineInput, type EngineResult, type KeyRotationChildIds, type NativeKeyRotationPolicy, type NativeKeyRotationStage } from '@anygrok/domain';
import { withNormalizedProposalContext, type PlatformStore, type SessionProposalProof } from '@anygrok/db';

/** The actual captured NativeKeyCoordinator implements this port. No ad-hoc create/secret transport is accepted. */
export interface NativeKeyRotationChildPort {
    readonly supportsCreate: boolean;
    preflight(): Promise<void>;
    executeRotationChild(parentId: string, stage: NativeKeyRotationStage): Promise<unknown>;
    /** Existing native coordinator recovery queries original capture/readback only, never sends another create. */
    reconcilePending(): Promise<void>;
}
export interface KeyRotationCoordinatorOptions {
    store: PlatformStore; native: NativeKeyRotationChildPort; policy: NativeKeyRotationPolicy; environment: string;
    now?: () => string; id?: () => string; sessionIdleTtlMs?: number;
}
const text = (v: unknown): string => typeof v === 'string' ? v : '';
const obj = (v: unknown): DomainRecord => v && typeof v === 'object' && !Array.isArray(v) ? v as DomainRecord : {};
const publicFields = ['operation_id', 'kind', 'status', 'effect_state', 'credit_state', 'manual_hold', 'handling_case_id', 'subject_type', 'subject_id', 'consumer_id', 'resource_id', 'binding_epoch', 'revision', 'created_at', 'updated_at', 'status_url', 'result_ref', 'error', 'processing_disposition'];
function required(value: unknown, code: string): asserts value { if (!value) throw new PlatformError(code, 503); }
/** Parent authorization and independent-consumption gate around existing isolated capture + one-time delivery. */
export class KeyRotationCoordinator {
    readonly allowedOperations = Object.freeze(['rotateKey'] as const);
    #o: KeyRotationCoordinatorOptions; #closed = false; #busy = false;
    constructor(options: KeyRotationCoordinatorOptions) {
        required(options.native && options.native.supportsCreate === true && typeof options.native.preflight === 'function' && typeof options.native.executeRotationChild === 'function' && typeof options.native.reconcilePending === 'function' && options.environment === options.policy?.native.writeIdentity.environment, 'KEY_ROTATION_CAPTURED_NATIVE_PORT_REQUIRED');
        this.#o = { ...options, policy: structuredClone(options.policy) };
    }
    close(): void { this.#closed = true; }
    #now(): string { return this.#o.now?.() ?? new Date().toISOString(); }
    #id(): string { return this.#o.id?.() ?? randomUUID(); }
    #deps(at: string) { return { now: () => at, environment: this.#o.environment, ...(this.#o.sessionIdleTtlMs===undefined?{}:{sessionIdleTtlMs:this.#o.sessionIdleTtlMs}) }; }
    async preflight(): Promise<void> { required(!this.#closed, 'KEY_ROTATION_COORDINATOR_CLOSED'); await this.#o.native.preflight(); }
    async execute(operationId: string, actor: Actor, input: EngineInput, sessionProof?: SessionProposalProof): Promise<EngineResult | undefined> {
        if (operationId !== 'rotateKey') return undefined;
        required(!this.#closed, 'KEY_ROTATION_COORDINATOR_CLOSED');
        required(sessionProof?.token && sessionProof.csrfToken && sessionProof.origin, 'KEY_ROTATION_SESSION_PROOF_REQUIRED');
        const at = this.#now(), id = this.#id(), newKeyRefId = this.#id();
        const childIds: KeyRotationChildIds = { expire_old: this.#id(), create: this.#id(), revoke_old: this.#id(), revoke_new: this.#id() };
        const request: EngineInput = { params: { ...input.params }, query: { ...input.query }, body: structuredClone(input.body), headers: Object.fromEntries(Object.entries(input.headers).filter(([k]) => ['idempotency-key', 'if-match', 'x-step-up-id', 'x-request-id'].includes(k))) };
        const claim = await withNormalizedProposalContext({ kind: 'key_rotation_claim', subjectId: id, actorSessionId: actor.sessionId ?? null, operationId, input: request, evidenceId: null, evidenceIds: [], generatedIds: [], occurredAt: at, sessionProof: { ...sessionProof }, rotationMetadata: { newKeyRefId, childIds } }, () => this.#o.store.transaction(state => beginKeyRotation(state, this.#deps(at), actor, { input: request, operationUuid: id, newKeyRefUuid: newKeyRefId, childOperationIds: childIds, policy: this.#o.policy })));
        // Source preflight/dispatch happens only after the genuine parent authorization has committed.
        await this.#drive(claim.operationId, claim.fresh);
        return this.#accepted(claim.operationId);
    }
    async #accepted(id: string): Promise<EngineResult> {
        const op = (await this.#o.store.read()).operations[id]; required(op?.kind === 'rotate_key', 'KEY_ROTATION_OPERATION_MISSING');
        return { status: 202, body: { operation: Object.fromEntries(publicFields.filter(k => Object.hasOwn(op, k)).map(k => [k, op[k]!])) }, headers: { 'Cache-Control': 'no-store' } };
    }
    async #advance(id: string): Promise<void> {
        const at = this.#now();
        await withNormalizedProposalContext({ kind: 'key_rotation_advance', subjectId: id, actorSessionId: null, operationId: null, input: null, evidenceId: null, evidenceIds: [], generatedIds: [], occurredAt: at }, () => this.#o.store.transaction(state => advanceKeyRotation(state, this.#deps(at), id)));
    }
    async #hold(id: string, reasonCode: string): Promise<void> {
        const at = this.#now();
        await withNormalizedProposalContext({ kind: 'key_rotation_hold', subjectId: id, actorSessionId: null, operationId: null, input: { params: {}, query: {}, headers: {}, body: { reason_code: reasonCode } }, evidenceId: null, evidenceIds: [], generatedIds: [], occurredAt: at }, () => this.#o.store.transaction(state => holdKeyRotation(state, this.#deps(at), id, { reasonCode })));
    }
    async #drive(id: string, freshParent: boolean): Promise<void> {
        try {
            await this.preflight();
            for (let step = 0; step < 6; step++) {
                required(!this.#closed, 'KEY_ROTATION_COORDINATOR_CLOSED');
                const state = await this.#o.store.read(), op = state.operations[id], intent = obj(op?.intent), ids = obj(intent.child_operation_ids);
                if (!op || ['complete', 'compensated'].includes(text(op.stage))) return;
                if (op.stage === 'consumption_required') {
                    const create = state.operations[text(ids.create)], delivery = state.operations[text(create?.key_secret_delivery_operation_id)];
                    if (delivery?.status !== 'succeeded') {
                        if (delivery?.status === 'result_unknown') await this.#hold(id, 'KEY_ROTATION_CONSUMPTION_UNKNOWN');
                        return;
                    }
                    await this.#advance(id); continue;
                }
                const stage: NativeKeyRotationStage | undefined = op.stage === 'expiry_required' ? 'expire_old' : op.stage === 'create_required' ? 'create' : op.stage === 'revoke_required' ? 'revoke_old' : op.stage === 'compensation_required' ? 'revoke_new' : undefined;
                required(stage, 'KEY_ROTATION_STAGE_INVALID');
                const child = state.operations[text(ids[stage])];
                if (!child) {
                    // An ambiguous interrupted parent is never a permit to invent/retry a create.
                    required((freshParent || stage === 'revoke_old' || stage === 'revoke_new') && op.status === 'running' && op.manual_hold === false, 'KEY_ROTATION_RECOVERY_QUERY_ONLY');
                    keyRotationChildAuthorization(state, this.#deps(this.#now()), id, stage);
                    await this.#o.native.executeRotationChild(id, stage);
                } else if (child.status !== 'succeeded') {
                    // Original capture/readback lookup only: even lost ACK cannot issue another native POST.
                    await this.#o.native.reconcilePending();
                }
                const latest = (await this.#o.store.read()).operations[text(ids[stage])];
                if (latest?.status !== 'succeeded' || latest.effect_state !== 'confirmed' || latest.remote_effect !== 'verified') { await this.#hold(id, 'KEY_ROTATION_CHILD_SOURCE_UNKNOWN'); return; }
                await this.#advance(id);
            }
            await this.#hold(id, 'KEY_ROTATION_PROGRESS_BOUND_EXCEEDED');
        } catch (error) {
            const reason = error instanceof PlatformError && /^[A-Z][A-Z0-9_]{1,79}$/.test(error.code) ? error.code : 'KEY_ROTATION_SOURCE_OR_APPLY_UNKNOWN';
            await this.#hold(id, reason);
        }
    }
    /** Bounded restart path. Native recovery is exclusively original capture/readback lookup. */
    async reconcilePending(): Promise<void> {
        if (this.#closed || this.#busy) return; this.#busy = true;
        try {
            await this.#o.native.reconcilePending();
            const pending = Object.values((await this.#o.store.read()).operations).filter(o => o.kind === 'rotate_key' && ['running', 'result_unknown'].includes(text(o.status))).slice(0, 20);
            for (const op of pending) await this.#drive(text(op.operation_id), false);
        } finally { this.#busy = false; }
    }
    /** Never automatic after unknown create/consumption: only pure, independently proved safe compensation. */
    async compensateExpiredUndelivered(id: string): Promise<void> {
        required(!this.#closed, 'KEY_ROTATION_COORDINATOR_CLOSED'); const at = this.#now();
        await withNormalizedProposalContext({ kind: 'key_rotation_compensate', subjectId: id, actorSessionId: null, operationId: null, input: null, evidenceId: null, evidenceIds: [], generatedIds: [], occurredAt: at }, () => this.#o.store.transaction(state => requestKeyRotationCompensation(state, this.#deps(at), id)));
        await this.#drive(id, false);
    }
}
