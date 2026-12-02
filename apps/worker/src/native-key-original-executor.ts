import {createPublicKey, sign, type KeyLike} from 'node:crypto';
import {z} from 'zod';
import {keyRotationChildAuthorization, type NativeKeyRotationStage, nativeKeyDispatchPlan, type DomainRecord, type NativeKeyPolicy, type PlatformState} from '@anygrok/domain';
import {verifyRawEvidenceReceipt, type RawReceiptAuthority, type SourceEvidencePersistencePort} from '@anygrok/db';
import {canonicalNativeJSON, nativeConfigDigest, NativeSub2ApiClient, runtimeBindingSchema, type KeyInput, type RuntimeBinding} from '@anygrok/sub2api-adapter';
import type {NativeKeyCapture, NativeKeyCaptureIdentity, NativeKeyCaptureJournal, NativeKeyCaptureRecord} from './native-key-capture-journal.js';

export interface NativeKeyOriginalExecutorOptions {
    binding: RuntimeBinding;
    policy: NativeKeyPolicy;
    client: NativeSub2ApiClient;
    readSnapshot(): Promise<PlatformState>;
    /** Independent signed registry authority; never implement from the business snapshot. */
    lookupEvidence(id: string): Promise<DomainRecord | undefined>;
    resolveUserSession(consumerId: string, nativeUserId: string): Promise<string | undefined>;
    journal: NativeKeyCaptureJournal;
    signer: {issuer: string; keyId: string; privateKey: KeyLike};
    persistence: SourceEvidencePersistencePort;
    now(): string;
}
export interface NativeKeyOriginalExecutionResult {
    status: 'captured' | 'registered' | 'result_unknown';
    operationId: string;
    evidenceId?: string;
    secretStored: boolean;
}
export class NativeKeyOriginalExecutorError extends Error {
    constructor(readonly code: string) {super(code); this.name = 'NativeKeyOriginalExecutorError';}
}
const KIND = 'native_key_create_receipt';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sha = /^sha256:[a-f0-9]{64}$/;
const nativeId = (v: unknown): v is string => typeof v === 'string' && /^[1-9][0-9]{0,18}$/.test(v) && BigInt(v) <= 9223372036854775807n;
const obj = (v: unknown): DomainRecord => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as DomainRecord : {};
const text = (v: unknown) => typeof v === 'string' ? v : '';
const hash = (v: unknown) => 'sha256:' + nativeConfigDigest(v);
const same = (a: unknown, b: unknown) => canonicalNativeJSON(a) === canonicalNativeJSON(b);
function check(ok: unknown, code: string): asserts ok {if (!ok) throw new NativeKeyOriginalExecutorError(code);}
function instant(v: unknown): number {
    check(typeof v === 'string' && z.iso.datetime({offset: true}).safeParse(v).success && new Date(v).toISOString() === v, 'KEY_ORIGINAL_TIME_REJECTED');
    return Date.parse(v);
}
function snapshotPolicy(p: NativeKeyPolicy) {
    return {write_identity: p.writeIdentity, groups: p.groups, access_profiles: p.accessProfiles, key_fields: [...(p.keyFields ?? [])]};
}

/** Owns original POST capture only. It never binds a key, completes an operation, or delivers a secret. */
export class NativeKeyOriginalExecutor {
    readonly #o: NativeKeyOriginalExecutorOptions;
    readonly #binding: RuntimeBinding;
    readonly #policy: NativeKeyPolicy;
    readonly #authority: RawReceiptAuthority;
    #closed = false;
    constructor(options: NativeKeyOriginalExecutorOptions) {
        this.#o = {...options, signer: {...options.signer}};
        this.#binding = structuredClone(options.binding);
        this.#policy = structuredClone(options.policy);
        try {
            const publicKey = createPublicKey(options.signer.privateKey);
            check(publicKey.asymmetricKeyType === 'ed25519', 'KEY_ORIGINAL_SIGNER_REJECTED');
            this.#authority = {keyId: options.signer.keyId, issuer: options.signer.issuer, environment: this.#binding.environment,
                publicKey, method: 'native_http_verifier', allowedKinds: [KIND], validUntil: '9999-12-31T23:59:59.999Z'};
        } catch {throw new NativeKeyOriginalExecutorError('KEY_ORIGINAL_SIGNER_REJECTED');}
    }
    #open() {check(!this.#closed, 'KEY_ORIGINAL_CLOSED');}
    /** Shutdown only this executor; shared client, journal, and persistence belong to their owner. */
    close(): void {this.#closed = true;}
    async preflight(): Promise<void> {
        this.#open();
        check(runtimeBindingSchema.safeParse(this.#binding).success && this.#binding.profile === 'bff', 'KEY_ORIGINAL_BINDING_REJECTED');
        check(this.#o.client instanceof NativeSub2ApiClient && this.#o.signer.issuer.length > 0 && this.#o.signer.issuer.length <= 200 && this.#o.signer.keyId.length > 0 && this.#o.signer.keyId.length <= 100, 'KEY_ORIGINAL_CONFIGURATION_REJECTED');
        check(this.#o.persistence.environment === this.#binding.environment && this.#o.persistence.capabilityKinds.includes(KIND), 'KEY_ORIGINAL_PERSISTENCE_UNSUPPORTED');
        await this.#policyProof();
        this.#open();
    }
    async #policyProof(): Promise<DomainRecord> {
        const p = this.#policy, b = this.#binding, snapshot = snapshotPolicy(p), target = hash(snapshot);
        const row = await this.#o.lookupEvidence(p.evidenceRef);
        this.#open();
        const now = this.#o.now(), n = instant(now);
        check(row && row.evidence_id === p.evidenceRef && row.kind === 'native_key_policy' && row.subject_id === b.instance && row.target_digest === target && row.payload_digest === target && same(row.payload, snapshot), 'KEY_ORIGINAL_POLICY_REJECTED');
        check(row.environment === b.environment && row.instance === b.instance && row.epoch === b.epoch && row.verification_method === 'native_http_verifier' && row.status === 'verified' && row.simulation === false && row.revoked_at === null && !!text(row.issuer_id) && row.issuer_id === row.verified_by && !!text(row.source_ref) && sha.test(text(row.source_raw_digest)), 'KEY_ORIGINAL_POLICY_AUTHORITY_REJECTED');
        check(instant(row.issued_at) <= instant(row.verified_at) && instant(row.verified_at) <= n && instant(row.expires_at) > n, 'KEY_ORIGINAL_POLICY_TIME_REJECTED');
        const receipt = {kind: row.kind, subject_id: row.subject_id, target_digest: row.target_digest, payload: row.payload, payload_digest: row.payload_digest, environment: row.environment, instance: row.instance, epoch: row.epoch, issued_at: row.issued_at, expires_at: row.expires_at, source_ref: row.source_ref, simulation: row.simulation};
        check(row.receipt_digest === hash(receipt), 'KEY_ORIGINAL_POLICY_RECEIPT_REJECTED');
        const i = p.writeIdentity;
        check(i.environment === b.environment && i.instance === b.instance && i.epoch === b.epoch && i.contractDigest === 'sha256:' + b.native_artifact_sha256 && instant(i.approvedAt) <= instant(row.issued_at), 'KEY_ORIGINAL_POLICY_BINDING_REJECTED');
        check(nativeId(p.groups.official) && nativeId(p.groups.market) && p.groups.official !== p.groups.market, 'KEY_ORIGINAL_POLICY_GROUP_REJECTED');
        return structuredClone(row);
    }
    #context(state: PlatformState, operationId: string): {identity: NativeKeyCaptureIdentity; plan: DomainRecord; input: KeyInput} {
        const op = state.operations[operationId], b = this.#binding;
        check(!state.demo && op && op.kind === 'create_key' && op.subject_type === 'key' && op.operation_id === operationId && op.simulation === false && op.remote_effect === 'may_have_sent' && ['running', 'result_unknown'].includes(text(op.status)), 'KEY_ORIGINAL_OPERATION_REJECTED');
        const intent = obj(op.intent), plan = obj(op.fixed_plan), ns = obj(intent.native_namespace), body = obj(plan.body), restrictions = obj(intent.expected_policy);
        if (op.rotation_parent_operation_id !== undefined || intent.rotation_parent_operation_id !== undefined || op.rotation_stage !== undefined || intent.rotation_stage !== undefined) {
            const authorization = keyRotationChildAuthorization(state, { environment: b.environment, now: this.#o.now }, text(op.rotation_parent_operation_id), text(op.rotation_stage) as NativeKeyRotationStage);
            check(op.rotation_parent_operation_id === intent.rotation_parent_operation_id && op.rotation_stage === 'create' && intent.rotation_stage === 'create' && authorization.request.operationUuid === operationId && authorization.request.keyRefUuid === op.subject_id && authorization.actor.userId === op.user_id && authorization.actor.consumerId === op.consumer_id && authorization.request.writeIdentity.environment === b.environment && authorization.request.writeIdentity.instance === b.instance && authorization.request.writeIdentity.epoch === b.epoch && same(authorization.request.input.body, body), 'KEY_ORIGINAL_ROTATION_PARENT_REJECTED');
        }
        check(op.intent_digest === hash(intent) && op.fixed_plan_digest === nativeConfigDigest(plan) && intent.fixed_plan_digest === op.fixed_plan_digest && intent.action === 'createKey' && same(body, intent.payload) && same(body.policy, restrictions), 'KEY_ORIGINAL_PLAN_REJECTED');
        check(op.native_key_policy_evidence_id === this.#policy.evidenceRef && intent.native_key_policy_evidence_id === this.#policy.evidenceRef && op.native_key_policy_digest === hash(snapshotPolicy(this.#policy)) && intent.native_key_policy_digest === op.native_key_policy_digest && same(op.native_key_policy, snapshotPolicy(this.#policy)), 'KEY_ORIGINAL_POLICY_CHANGED');
        const identity: NativeKeyCaptureIdentity = {operationId, keyRefId: text(op.subject_id), userId: text(op.user_id), consumerId: text(op.consumer_id), sessionId: text(op.request_session_id), environment: b.environment, instance: b.instance, epoch: b.epoch, credentialVersionRef: this.#policy.writeIdentity.credentialVersionRef, contractDigest: this.#policy.writeIdentity.contractDigest, intentDigest: text(op.intent_digest), commandDigest: 'sha256:' + text(op.fixed_plan_digest), nativeUserId: text(plan.native_user_id), nativeName: text(plan.native_name), groupId: text(plan.expected_group), requestedAt: text(op.first_send_at)};
        check([identity.keyRefId, identity.userId, identity.consumerId, identity.sessionId].every(v => uuid.test(v)) && nativeId(identity.nativeUserId) && nativeId(identity.groupId) && identity.nativeName === 'agk_' + operationId.replaceAll('-', '') && instant(identity.requestedAt) <= instant(this.#o.now()), 'KEY_ORIGINAL_IDENTITY_REJECTED');
        check(plan.operation_id === operationId && plan.native_key_id === null && plan.actor === 'user:' + identity.nativeUserId && plan.idempotency_key === 'native-control:' + operationId && op.native_actor === plan.actor && op.native_key === plan.idempotency_key && op.send_fence === '1' && intent.send_fence === '1', 'KEY_ORIGINAL_DISPATCH_REJECTED');
        check(intent.key_ref_id === identity.keyRefId && intent.consumer_id === identity.consumerId && intent.request_user_id === identity.userId && intent.request_session_id === identity.sessionId && intent.native_user_ref === identity.nativeUserId && intent.first_send_at === identity.requestedAt && intent.expected_group === identity.groupId && intent.expected_native_status === 'active', 'KEY_ORIGINAL_INTENT_REJECTED');
        check(intent.environment === b.environment && intent.native_instance === b.instance && intent.native_epoch === b.epoch && plan.native_environment === b.environment && plan.native_instance === b.instance && plan.native_epoch === b.epoch && ns.environment === b.environment && ns.instance === b.instance && ns.epoch === b.epoch && ns.actor_scope_ref === plan.actor && intent.native_actor_ref === plan.actor && ns.credential_version_ref === identity.credentialVersionRef && intent.credential_version_ref === identity.credentialVersionRef && ns.contract_digest === identity.contractDigest && intent.native_contract_digest === identity.contractDigest && ns.created_at === this.#policy.writeIdentity.approvedAt, 'KEY_ORIGINAL_NAMESPACE_REJECTED');
        const consumer = state.consumers[identity.consumerId], user = state.users[identity.userId], key = state.keys[identity.keyRefId];
        check(user && user.status === 'active' && user.consumerId === identity.consumerId && consumer && consumer.consumer_id === identity.consumerId && consumer.user_id === identity.userId && consumer.status === 'ready' && consumer.barrier !== true && consumer.simulation === false && consumer.native_user_id === identity.nativeUserId && consumer.environment === b.environment && consumer.native_instance === b.instance && consumer.native_epoch === b.epoch, 'KEY_ORIGINAL_OWNER_REJECTED');
        check(key && key.key_ref_id === identity.keyRefId && key.user_id === identity.userId && key.consumer_id === identity.consumerId && key.native_environment === b.environment && key.native_instance === b.instance && key.native_epoch === b.epoch && key.simulation === false && key.state !== 'revoked', 'KEY_ORIGINAL_KEY_REJECTED');
        const roles = intent.requested_roles;
        check(Array.isArray(roles) && roles.every(r => typeof r === 'string') && user.roles.some(r => (r === 'consumer' || r === 'supplier') && roles.includes(r)), 'KEY_ORIGINAL_ROLE_REJECTED');
        const sessions = Object.values(state.sessions).filter(s => (s.sessionId ?? s.session_id) === identity.sessionId);
        check(sessions.length === 1, 'KEY_ORIGINAL_SESSION_REJECTED');
        const session = sessions[0]!;
        for (const [camel, snake] of [['sessionId','session_id'],['userId','user_id'],['createdAt','created_at'],['expiresAt','expires_at']]) check(session[camel!] === undefined || session[snake!] === undefined || session[camel!] === session[snake!], 'KEY_ORIGINAL_SESSION_REJECTED');
        const now = instant(this.#o.now()), created = instant(session.createdAt ?? session.created_at), last = instant(session.lastSeenAt ?? session.lastSeen ?? session.last_seen_at ?? session.createdAt ?? session.created_at);
        check((session.userId ?? session.user_id) === identity.userId && session.audience === 'app' && !session.revokedAt && !session.revoked_at && session.simulation !== true && (session.status === undefined || session.status === 'active' || session.status === 'completed') && created <= instant(identity.requestedAt) && created <= last && last <= now && last + 1800000 > now && instant(session.expiresAt ?? session.expires_at) > now, 'KEY_ORIGINAL_SESSION_REJECTED');
        const profile = this.#policy.accessProfiles[text(restrictions.access_profile_id)];
        check(profile && this.#policy.groups[profile.group] === identity.groupId && restrictions.budget === null && (consumer.official_only !== true || profile.group === 'official'), 'KEY_ORIGINAL_RESTRICTIONS_REJECTED');
        check(restrictions.expires_at === null, 'KEY_ORIGINAL_EXACT_EXPIRY_UNSUPPORTED');
        check(Array.isArray(restrictions.ip_allowlist) && restrictions.ip_allowlist.every(v => typeof v === 'string') && (restrictions.ip_allowlist.length === 0 || this.#policy.keyFields?.includes('ip_allowlist')), 'KEY_ORIGINAL_RESTRICTIONS_REJECTED');
        const supplier = roles.includes('supplier') || !!user.supplierId || consumer.official_only === true;
        check(!supplier || profile.group === 'official', 'KEY_ORIGINAL_SUPPLIER_RESTRICTED');
        return {identity, plan, input: {name: identity.nativeName, group: profile.group, supplier, ...(this.#policy.keyFields?.includes('ip_allowlist') ? {ipAllowlist: [...restrictions.ip_allowlist] as string[]} : {})}};
    }
    async execute(operationId: string): Promise<NativeKeyOriginalExecutionResult> {
        check(typeof operationId === 'string' && uuid.test(operationId), 'KEY_ORIGINAL_OPERATION_ID_REJECTED');
        const unknown: NativeKeyOriginalExecutionResult = {status: 'result_unknown', operationId, secretStored: false};
        let transientKeyRef: string | undefined;
        try {
            await this.preflight();
            const first = this.#context(structuredClone(await this.#o.readSnapshot()), operationId);
            this.#open();
            const reservation = await this.#o.journal.reserve(first.identity);
            this.#open();
            if (reservation === 'conflict') return unknown;
            if (reservation === 'duplicate') {
                const record = await this.#o.journal.load(operationId);
                this.#open();
                check(record && same(record.identity, first.identity), 'KEY_ORIGINAL_JOURNAL_CONFLICT');
                return record.capture ? await this.#register(record) : unknown;
            }
            check(reservation === 'reserved', 'KEY_ORIGINAL_RESERVATION_REJECTED');
            const session = await this.#o.resolveUserSession(first.identity.consumerId, first.identity.nativeUserId);
            this.#open();
            check(typeof session === 'string' && session.length > 0, 'KEY_ORIGINAL_DELEGATION_REQUIRED');
            await this.#policyProof();
            const latestState = structuredClone(await this.#o.readSnapshot());
            this.#open();
            const current = this.#context(latestState, operationId);
            check(same(current.identity, first.identity), 'KEY_ORIGINAL_PLAN_CHANGED');
            const plan = nativeKeyDispatchPlan(latestState, {now: () => this.#o.now(), environment: this.#binding.environment}, operationId);
            check(same(plan, current.plan), 'KEY_ORIGINAL_PLAN_CHANGED');
            this.#open();
            const result = await this.#o.client.createKey(session, current.input, {operationId, idempotencyKey: text(plan.idempotency_key), actor: text(plan.actor)});
            transientKeyRef = result.data?.keyRef;
            this.#open();
            const data = result.data;
            check(result.effectState === 'confirmed' && data && data.demoKey === false && nativeId(data.id) && data.userId === current.identity.nativeUserId && data.groupId === current.identity.groupId && data.name === current.identity.nativeName && data.status === 'active' && /^native-response-sha256:[a-f0-9]{64}$/.test(result.evidenceRef ?? ''), 'KEY_ORIGINAL_RESPONSE_UNCONFIRMED');
            const secret = this.#o.client.takeKeySecret(data.keyRef);
            check(typeof secret === 'string' && secret.length >= 16 && data.prefix === secret.slice(0, 7) + '…', 'KEY_ORIGINAL_SECRET_UNAVAILABLE');
            const issued = this.#o.now(), issuedMs = instant(issued);
            check(issuedMs >= instant(current.identity.requestedAt), 'KEY_ORIGINAL_RESPONSE_TIME_REJECTED');
            const rawResponseDigest = 'sha256:' + result.evidenceRef!.slice('native-response-sha256:'.length);
            const payload = {operation_id: operationId, consumer_id: current.identity.consumerId, native_user_id: current.identity.nativeUserId, native_key_id: data.id, group_id: current.identity.groupId, marker: current.identity.nativeName, command_digest: current.identity.commandDigest, dispatch_id: operationId};
            const receipt = {schema_version: 'anygrok.evidence-receipt.v1', event_id: hash([operationId, rawResponseDigest]), key_id: this.#o.signer.keyId, kind: KIND, subject_id: operationId, target_digest: current.identity.intentDigest, payload, environment: this.#binding.environment, instance: this.#binding.instance, epoch: this.#binding.epoch, issued_at: issued, expires_at: new Date(issuedMs + 86400000).toISOString(), source_ref: result.evidenceRef!, simulation: false};
            const raw = Buffer.from(canonicalNativeJSON(receipt));
            const capture: NativeKeyCapture = {nativeKeyId: data.id, prefix: data.prefix, rawResponseDigest, secretExpiresAt: new Date(issuedMs + 300000).toISOString(), rawReceiptBase64: raw.toString('base64'), signature: sign(null, raw, this.#o.signer.privateKey).toString('base64url')};
            // The encrypted atomic commit is the only durable owner of the secret and original signed bytes.
            await this.#o.journal.commit(operationId, {...capture, secret});
            this.#open();
            return await this.#register({identity: current.identity, reservedAt: current.identity.requestedAt, capture});
        } catch {return unknown;}
        finally {if (transientKeyRef) this.#o.client.discardKeySecret(transientKeyRef);}
    }
    async #report(record: NativeKeyCaptureRecord, status: 'captured' | 'registered', evidenceId?: string): Promise<NativeKeyOriginalExecutionResult> {
        let secretStored = false;
        try {
            const latest = await this.#o.journal.load(record.identity.operationId);
            secretStored = !!latest?.capture && same(latest.identity, record.identity) && same(latest.capture, record.capture) && !latest.deliveredAt && !latest.expiredAt && instant(latest.capture.secretExpiresAt) > instant(this.#o.now());
        } catch { /* A failed store read cannot advertise an available secret. */ }
        return {status, operationId: record.identity.operationId, ...(evidenceId ? {evidenceId} : {}), secretStored};
    }
    async #register(record: NativeKeyCaptureRecord): Promise<NativeKeyOriginalExecutionResult> {
        const operationId = record.identity.operationId, capture = record.capture!;
        try {
            this.#open();
            const rawBody = Buffer.from(capture.rawReceiptBase64, 'base64');
            check(rawBody.toString('base64') === capture.rawReceiptBase64, 'KEY_ORIGINAL_JOURNAL_RECEIPT_REJECTED');
            // Public verification derives the real stable evidence ID and payload digest; never synthesize IDs.
            const proof = verifyRawEvidenceReceipt(rawBody, capture.signature, this.#binding.environment, [this.#authority], this.#o.now());
            const i = record.identity;
            check(proof.kind === KIND && proof.subjectId === operationId && proof.targetDigest === i.intentDigest && proof.instance === i.instance && proof.epoch === i.epoch && proof.sourceRef === 'native-response-sha256:' + capture.rawResponseDigest.slice(7) && instant(proof.issuedAt) >= instant(i.requestedAt) && instant(proof.expiresAt) - instant(proof.issuedAt) === 86400000 && instant(capture.secretExpiresAt) - instant(proof.issuedAt) === 300000 && same(proof.payload, {operation_id: operationId, consumer_id: i.consumerId, native_user_id: i.nativeUserId, native_key_id: capture.nativeKeyId, group_id: i.groupId, marker: i.nativeName, command_digest: i.commandDigest, dispatch_id: operationId}), 'KEY_ORIGINAL_JOURNAL_RECEIPT_REJECTED');
            if (record.registered) {
                check(record.registered.evidenceId === proof.id && record.registered.payloadDigest === proof.payloadDigest, 'KEY_ORIGINAL_REGISTRATION_CONFLICT');
                return await this.#report(record, 'registered', proof.id);
            }
            const ack = await this.#o.persistence.persistOriginalReceipt({rawBody, signature: capture.signature});
            this.#open();
            check(ack.evidenceId === proof.id && ack.digest === proof.payloadDigest, 'KEY_ORIGINAL_ACK_REJECTED');
            verifyRawEvidenceReceipt(rawBody, capture.signature, this.#binding.environment, [this.#authority], this.#o.now());
            await this.#o.journal.markRegistered(operationId, {evidenceId: proof.id, payloadDigest: proof.payloadDigest});
            this.#open();
            return await this.#report(record, 'registered', proof.id);
        } catch {return await this.#report(record, 'captured');}
    }
}
