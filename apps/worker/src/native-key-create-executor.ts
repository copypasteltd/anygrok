import {createHash, createHmac, createPublicKey, randomUUID, sign, timingSafeEqual, type KeyLike} from 'node:crypto';
import {constants} from 'node:fs';
import {link, lstat, mkdir, open, realpath, unlink} from 'node:fs/promises';
import {createServer, type Server} from 'node:http';
import path from 'node:path';
import {isLosslessNumber, parse as parseLossless} from 'lossless-json';
import {z} from 'zod';
import {keyRotationChildAuthorization, type NativeKeyRotationStage, keySecretDeliveryDispatch, nativeKeyDispatchPlan, verifiedSessionContinuation, type DomainRecord, type NativeKeyPolicy, type PlatformState} from '@anygrok/domain';
import {parseNativeKeyVerifierPolicy, verifyRawEvidenceReceipt, windowsPermissions, type RawReceiptAuthority, type SourceEvidencePersistencePort} from '@anygrok/db';
import {canonicalNativeJSON, nativeConfigDigest, NativeSub2ApiClient, runtimeBindingSchema, type FileKeySecretStore, type KeySecretScope, type KeyInput, type NativeFetch, type RuntimeBinding, type VerifiedNativeCapabilities} from '@anygrok/sub2api-adapter';

const KIND = 'native_key_create_receipt';
const READY_KIND = 'native_key_secret_ready', CONSUMPTION_KIND = 'native_key_secret_consumption';
const MAX_RESPONSE = 1048576;
const uuid = z.string().uuid().regex(/^[a-f0-9-]{36}$/);
const sha = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const id = z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v => BigInt(v) <= 9223372036854775807n);
const ref = z.string().min(1).max(200).regex(/^[^\x00-\x1f\x7f]+$/);
const time = z.iso.datetime({offset: true}).refine(v => new Date(v).toISOString() === v);
const H = (v: unknown) => 'sha256:' + nativeConfigDigest(v);
const same = (a: unknown, b: unknown) => canonicalNativeJSON(a) === canonicalNativeJSON(b);
const obj = (v: unknown): DomainRecord => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as DomainRecord : {};
const text = (v: unknown): string => typeof v === 'string' ? v : '';
function check(ok: unknown): asserts ok {if (!ok) throw new Error('NATIVE_KEY_CREATE_REJECTED');}
function instant(v: unknown): number {return Date.parse(time.parse(v));}
const policySnapshot = (p: NativeKeyPolicy) => ({write_identity: p.writeIdentity, groups: p.groups, access_profiles: p.accessProfiles, key_fields: [...(p.keyFields ?? [])]});

export interface NativeKeyCreateAttestation {raw_body_base64: string; signature: string;}
export interface NativeKeyCreateUnknown {status: 'result_unknown'; operation_id: string; hold: true; code: 'KEY_CREATE_RESULT_UNKNOWN';}
export type NativeKeyCreateResult = NativeKeyCreateAttestation | NativeKeyCreateUnknown;
export interface NativeKeyDeliveryUnknown {status: 'result_unknown'; operation_id: string; hold: true; code: 'KEY_SECRET_RESULT_UNKNOWN';}
export type NativeKeySecretReadyResult = NativeKeyCreateAttestation | NativeKeyDeliveryUnknown;
export type NativeKeySecretDeliveryResult = (NativeKeyCreateAttestation & {secret: string}) | NativeKeyDeliveryUnknown;
const savedEvidenceSchema = z.object({kind: z.enum([READY_KIND, CONSUMPTION_KIND]), subjectId: uuid, targetDigest: sha, raw_body_base64: z.string().max(65536), signature: z.string().max(100), evidenceId: uuid, payloadDigest: sha}).strict();
type SavedSecretEvidence = z.infer<typeof savedEvidenceSchema>;
const identitySchema = z.object({operationId: uuid, keyRefId: uuid, userId: uuid, consumerId: uuid, sessionId: uuid,
    namespace: z.object({environment: ref, instance: ref, epoch: ref}).strict(), nativeUserId: id,
    intentDigest: sha, commandDigest: sha, nativeName: z.string().regex(/^agk_[a-f0-9]{32}$/), groupId: id,
    requestedAt: time, credentialVersionRef: ref, contractDigest: sha}).strict();
export type NativeKeyCreateIdentity = z.infer<typeof identitySchema>;
const savedSchema = z.object({schema_version: z.literal('anygrok.native-key-create-capture.v1'), identity: identitySchema,
    raw_body_base64: z.string().max(MAX_RESPONSE * 2), signature: z.string().max(100),
    nativeKeyId: id, secretCreatedAt: time, secretExpiresAt: time, evidenceId: uuid, payloadDigest: sha}).strict();
export type NativeKeyCreateSavedReceipt = z.infer<typeof savedSchema>;
const ackSchema = z.object({evidenceId: uuid, payloadDigest: sha}).strict();

/** Nonsecret immutable envelopes, NOT the business DB. Atomic link publication never replaces an original. */
export class FileNativeKeyCreateReceiptStore {
    readonly #root: string; readonly #key: Buffer; #closed = false;
    private constructor(root: string, key: Uint8Array) {this.#root = root; this.#key = Buffer.from(key);}
    static async open(directory: string, integrityKey: Uint8Array): Promise<FileNativeKeyCreateReceiptStore> {
        check(path.isAbsolute(directory) && integrityKey.byteLength === 32);
        const root = path.resolve(directory);
        let created = false;
        try {await mkdir(root, {mode: 0o700}); created = true;} catch (error) {if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;}
        const info = await lstat(root); check(info.isDirectory() && !info.isSymbolicLink());
        if (process.platform !== 'win32') check((info.mode & 0o077) === 0 && (!process.getuid || info.uid === process.getuid()));
        await windowsPermissions([root], created);
        check(path.resolve(await realpath(root)).toLowerCase() === root.toLowerCase());
        return new FileNativeKeyCreateReceiptStore(root, integrityKey);
    }
    #file(operationId: string, suffix: string) {uuid.parse(operationId); check(!this.#closed); return path.join(this.#root, operationId + suffix);}
    async #read(file: string): Promise<unknown | undefined> {
        let handle;
        try {
            const root = await lstat(this.#root); check(root.isDirectory() && !root.isSymbolicLink() && path.resolve(await realpath(this.#root)).toLowerCase() === this.#root.toLowerCase());
            const info = await lstat(file); check(info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && info.size <= MAX_RESPONSE * 3);
            if (process.platform !== 'win32') check((info.mode & 0o077) === 0 && (!process.getuid || info.uid === process.getuid()));
            await windowsPermissions([this.#root, file]);
            handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
            const actual = await handle.stat(); check(actual.ino === info.ino && actual.dev === info.dev && actual.size <= MAX_RESPONSE * 3);
            const raw = JSON.parse(await handle.readFile('utf8')) as {payload?: unknown; mac?: unknown};
            check(Object.keys(raw).length === 2 && typeof raw.mac === 'string' && /^[a-f0-9]{64}$/.test(raw.mac));
            const expected = createHmac('sha256', this.#key).update(canonicalNativeJSON(raw.payload)).digest();
            check(timingSafeEqual(expected, Buffer.from(raw.mac, 'hex'))); return raw.payload;
        } catch (error) {if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw new Error('KEY_CREATE_CAPTURE_READ_REJECTED');}
        finally {await handle?.close();}
    }
    async #publish(file: string, payload: unknown): Promise<void> {
        const root = await lstat(this.#root); check(root.isDirectory() && !root.isSymbolicLink() && await realpath(this.#root) === this.#root);
        const prior = await this.#read(file); if (prior !== undefined) {check(same(prior, payload)); return;}
        const temporary = path.join(this.#root, '.capture-' + randomUUID());
        let handle;
        try {
            handle = await open(temporary, 'wx', 0o600);
            const mac = createHmac('sha256', this.#key).update(canonicalNativeJSON(payload)).digest('hex');
            await handle.writeFile(canonicalNativeJSON({payload, mac})); await handle.sync(); await handle.close(); handle = undefined;
            try {await link(temporary, file); await unlink(temporary); await windowsPermissions([this.#root, file]);} catch (error) {if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !same(await this.#read(file), payload)) throw error;}
            // POSIX directory sync; Windows NTFS rejects directory handles. File fsync + atomic hardlink is retained there.
            if (process.platform !== 'win32') {const directory = await open(this.#root, 'r'); try {await directory.sync();} finally {await directory.close();}}
        } finally {await handle?.close(); await unlink(temporary).catch(() => {});}
    }
    async load(operationId: string): Promise<NativeKeyCreateSavedReceipt | undefined> {
        const raw = await this.#read(this.#file(operationId, '.receipt')); if (raw === undefined) return undefined;
        const saved = savedSchema.parse(raw); check(saved.identity.operationId === operationId); return saved;
    }
    async save(saved: NativeKeyCreateSavedReceipt): Promise<void> {
        const record = savedSchema.parse(saved); await this.#publish(this.#file(record.identity.operationId, '.receipt'), record);
    }
    async acknowledgement(operationId: string): Promise<z.infer<typeof ackSchema> | undefined> {
        const raw = await this.#read(this.#file(operationId, '.ack')); return raw === undefined ? undefined : ackSchema.parse(raw);
    }
    async acknowledge(operationId: string, value: z.infer<typeof ackSchema>): Promise<void> {await this.#publish(this.#file(operationId, '.ack'), ackSchema.parse(value));}
    async loadSecretEvidence(subjectId: string, kind: typeof READY_KIND | typeof CONSUMPTION_KIND): Promise<SavedSecretEvidence | undefined> {
        const value = await this.#read(this.#file(subjectId, kind === READY_KIND ? '.ready' : '.consumption'));
        if (value === undefined) return undefined; const saved = savedEvidenceSchema.parse(value); check(saved.subjectId === subjectId && saved.kind === kind); return saved;
    }
    async saveSecretEvidence(value: SavedSecretEvidence): Promise<void> {
        const saved = savedEvidenceSchema.parse(value); await this.#publish(this.#file(saved.subjectId, saved.kind === READY_KIND ? '.ready' : '.consumption'), saved);
    }
    async secretEvidenceACK(subjectId: string, kind: typeof READY_KIND | typeof CONSUMPTION_KIND): Promise<z.infer<typeof ackSchema> | undefined> {
        const value = await this.#read(this.#file(subjectId, kind === READY_KIND ? '.ready-ack' : '.consumption-ack')); return value === undefined ? undefined : ackSchema.parse(value);
    }
    async acknowledgeSecretEvidence(subjectId: string, kind: typeof READY_KIND | typeof CONSUMPTION_KIND, value: z.infer<typeof ackSchema>): Promise<void> {
        await this.#publish(this.#file(subjectId, kind === READY_KIND ? '.ready-ack' : '.consumption-ack'), ackSchema.parse(value));
    }
    async ready(): Promise<boolean> {
        try {check(!this.#closed); const info = await lstat(this.#root); check(info.isDirectory() && !info.isSymbolicLink() && await realpath(this.#root) === this.#root);
            const test = path.join(this.#root, '.ready-' + randomUUID()); const handle = await open(test, 'wx', 0o600);
            try {await handle.writeFile('ready'); await handle.sync();} finally {await handle.close(); await unlink(test);} return true;
        } catch {return false;}
    }
    close(): void {this.#closed = true; this.#key.fill(0);}
}

export interface NativeKeyCreateDelegation {
    /** Probe the separately provisioned private encrypted delegation credential reader, without a create. */
    ready(): Promise<boolean>;
    readCredential(consumerId: string, nativeUserId: string): Promise<{alias: string; password: string} | undefined>;
}
export interface NativeKeyCreateExecutorOptions {
    binding: RuntimeBinding; policy: NativeKeyPolicy; capabilities: VerifiedNativeCapabilities;
    nativeBaseURL: string; quarantineGroupId: string;
    secretStore: Pick<FileKeySecretStore, 'reserve' | 'putOnce' | 'ready'> & Partial<Pick<FileKeySecretStore, 'metadata' | 'consume'>>;
    /** Opt-in only with independent ready/consumption registry authority and real store ports. */
    secretDelivery?: {enabled: true};
    receipts: FileNativeKeyCreateReceiptStore;
    readSnapshot(): Promise<PlatformState>;
    /** Current independent signed-registry lookup, NEVER snapshot.evidenceRecords. */
    lookupEvidence(evidenceId: string): Promise<DomainRecord | undefined>;
    delegation: NativeKeyCreateDelegation;
    signer: {issuer: string; keyId: string; privateKey: KeyLike};
    persistence: SourceEvidencePersistencePort; registryEndpoint: string; probeRegistry(): Promise<void>;
    now(): string; fetcher?: NativeFetch; timeoutMs?: number;
}
interface RawCreateFacts {sourceRef: string; id: string; userId: string; groupId: string; name: string; status: string; expiresAt: string | null; ips: string[]; quota: string;}
interface Context {identity: NativeKeyCreateIdentity; plan: DomainRecord; input: KeyInput; restrictions: DomainRecord;}

/** Owns its real NativeClient and original-response observation. No admin/billing credentials or BFF-desired facts enter. */
export class NativeKeyCreateExecutor {
    readonly #o: NativeKeyCreateExecutorOptions; readonly #binding: RuntimeBinding; readonly #policy: NativeKeyPolicy;
    readonly #client: NativeSub2ApiClient; readonly #authority: RawReceiptAuthority;
    readonly #dispatch = new Map<string, {fingerprint: string; actor: string; idempotencyKey: string; used: boolean}>();
    readonly #facts = new Map<string, RawCreateFacts>();
    readonly #flights = new Map<string, Promise<NativeKeyCreateResult>>();
    #closed = false;
    constructor(options: NativeKeyCreateExecutorOptions) {
        this.#binding = runtimeBindingSchema.parse(options.binding); check(this.#binding.profile === 'bff');
        this.#policy = parseNativeKeyVerifierPolicy(options.policy, this.#binding.environment)!; check(this.#policy);
        this.#o = {...options, binding: this.#binding, policy: this.#policy, capabilities: structuredClone(options.capabilities), signer: {...options.signer}};
        const publicKey = createPublicKey(options.signer.privateKey); check(publicKey.asymmetricKeyType === 'ed25519');
        ref.parse(options.signer.issuer); ref.max(100).parse(options.signer.keyId);
        this.#authority = {keyId: options.signer.keyId, issuer: options.signer.issuer, environment: this.#binding.environment,
            publicKey, method: 'native_http_verifier', allowedKinds: [KIND, READY_KIND, CONSUMPTION_KIND], validUntil: '9999-12-31T23:59:59.999Z'};
        const q = id.parse(options.quarantineGroupId); check(!Object.values(this.#policy.groups).includes(q));
        const url = new URL(options.nativeBaseURL), registry = new URL(options.registryEndpoint);
        check(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/');
        check(registry.protocol === 'https:' && !registry.username && !registry.password && !registry.search && !registry.hash && registry.pathname === '/evidence-receipt');
        this.#scopes();
        this.#client = new NativeSub2ApiClient({profile: 'bff', baseURL: url.href, credentials: {},
            now: () => instant(this.#o.now()), capabilityScopes: [...this.#o.capabilities.scopes], capabilityExpiresAt: this.#o.capabilities.expiresAt,
            timeoutMs: options.timeoutMs ?? 10000, maxResponseBytes: MAX_RESPONSE, secretTTLms: 300000,
            operatorNetwork: {allowPrivateNetwork: true, allowInsecureHttp: false},
            writeSafety: {enabled: true, observe_only: false, verified: 'passed', evidenceRef: this.#o.capabilities.manifestDigest},
            groups: {...this.#policy.groups, quarantine: q, standardGroupsVerified: true, restrictPublicGroups: true,
                noUngroupedKeys: true, noCrossGroupFallback: true, supplierOfficialOnly: true, evidenceRef: this.#policy.evidenceRef},
            dispatchStore: {reserve: async operation => {
                const pending = this.#dispatch.get(operation.operationId);
                if (pending) {if (pending.used || pending.actor !== operation.actor || pending.idempotencyKey !== operation.idempotencyKey) return 'conflict'; pending.used = true; return 'reserved';}
                // Only the executor's fixed login endpoint can create these separate auth reservations.
                if (!operation.idempotencyKey.startsWith('key-create-login:')) return 'conflict';
                return this.#o.secretStore.reserve(operation.operationId, nativeConfigDigest(operation));
            }}}, async (input, init) => {
                const target = new URL(String(input)); check(target.origin === url.origin && !target.search && !target.hash && init?.method === 'POST');
                if (target.pathname === '/api/v1/auth/login') return (this.#o.fetcher ?? fetch)(input, init);
                check(target.pathname === '/api/v1/keys');
                const operationId = (new Headers(init.headers)).get('idempotency-key')?.replace(/^native-control:/, '') ?? '';
                check(uuid.safeParse(operationId).success && this.#dispatch.get(operationId)?.used);
                const response = await (this.#o.fetcher ?? fetch)(input, init);
                if (!response.ok) return response;
                // Consume a single bounded original body, not a later list/marker readback; never retain its plaintext key.
                const reader = response.body?.getReader(); check(reader); const chunks: Uint8Array[] = []; let size = 0;
                for (;;) {const part = await reader.read(); if (part.done) break; if (part.value) {size += part.value.length; if (size > MAX_RESPONSE) {await reader.cancel(); throw new Error('KEY_CREATE_RESPONSE_LIMIT');} chunks.push(part.value);}}
                if (this.#closed || !this.#dispatch.get(operationId)?.used) throw new Error('KEY_CREATE_LATE_RESPONSE_REJECTED');
                const raw = Buffer.concat(chunks); const originalText = new TextDecoder('utf8', {fatal: true}).decode(raw);
                check(Buffer.from(originalText).equals(raw));
                try {
                    const envelope = obj(parseLossless(originalText)), data = obj(envelope.data);
                    const numeric = (v: unknown) => isLosslessNumber(v) ? v.value : '';
                    check(numeric(envelope.code) === '0');
                    check(Object.hasOwn(data, 'expires_at') && (data.expires_at === null || time.safeParse(data.expires_at).success));
                    check(Array.isArray(data.ip_whitelist) && data.ip_whitelist.length <= 32 && data.ip_whitelist.every(v => typeof v === 'string'));
                    const quota = numeric(data.quota); check(/^(?:0)(?:[.]0+)?$/.test(quota));
                    this.#facts.set(operationId, {sourceRef: 'native-response-sha256:' + createHash('sha256').update(raw).digest('hex'),
                        id: id.parse(numeric(data.id)), userId: id.parse(numeric(data.user_id)), groupId: id.parse(numeric(data.group_id)),
                        name: z.string().max(512).parse(data.name), status: z.string().max(40).parse(data.status),
                        expiresAt: data.expires_at as string | null, ips: [...data.ip_whitelist] as string[], quota});
                } catch {this.#facts.delete(operationId);}
                return new Response(raw, {status: response.status, headers: {'content-type': 'application/json'}});
            });
    }
    #open() {check(!this.#closed);}
    #scopes() {
        const c = this.#o.capabilities, allowed = ['native.user.delegate', 'native.key.write', 'native.key.ip_allowlist', 'native.key.expiry'];
        check(same(c.binding, this.#binding) && c.scopes.includes('native.user.delegate') && c.scopes.includes('native.key.write') && c.scopes.every(s => allowed.includes(s))
            && /^[a-f0-9]{64}$/.test(c.manifestDigest) && instant(c.expiresAt) > instant(this.#o.now()));
    }
    async #policyProof() {
        this.#open(); this.#scopes(); const p = this.#policy, b = this.#binding, expected = policySnapshot(p), digest = H(expected);
        const row = await this.#o.lookupEvidence(p.evidenceRef); this.#open(); const now = instant(this.#o.now());
        check(row && row.evidence_id === p.evidenceRef && row.kind === 'native_key_policy' && row.subject_id === b.instance && row.target_digest === digest
            && row.payload_digest === digest && same(row.payload, expected) && row.environment === b.environment && row.instance === b.instance && row.epoch === b.epoch
            && row.verification_method === 'native_http_verifier' && row.status === 'verified' && row.simulation === false && row.revoked_at === null
            && text(row.issuer_id) && row.issuer_id === row.verified_by && text(row.source_ref) && sha.safeParse(row.source_raw_digest).success);
        check(instant(row.issued_at) <= instant(row.verified_at) && instant(row.verified_at) <= now && instant(row.expires_at) > now);
        const receipt = {kind: row.kind, subject_id: row.subject_id, target_digest: row.target_digest, payload: row.payload, payload_digest: row.payload_digest,
            environment: row.environment, instance: row.instance, epoch: row.epoch, issued_at: row.issued_at, expires_at: row.expires_at, source_ref: row.source_ref, simulation: row.simulation};
        check(row.receipt_digest === H(receipt)); const i = p.writeIdentity;
        check(i.environment === b.environment && i.instance === b.instance && i.epoch === b.epoch && i.contractDigest === 'sha256:' + b.native_artifact_sha256 && instant(i.approvedAt) <= instant(row.issued_at));
    }
    async preflight(): Promise<void> {
        this.#open(); await this.#policyProof();
        check(this.#o.persistence.environment === this.#binding.environment && this.#o.persistence.capabilityKinds.includes(KIND));
        const state = await this.#o.readSnapshot(); check(!state.demo);
        check(await this.#o.secretStore.ready() && await this.#o.receipts.ready() && await this.#o.delegation.ready());
        if (this.#o.secretDelivery?.enabled) this.#secretEnabled();
        await this.#o.probeRegistry(); this.#open();
    }
    #context(state: PlatformState, operationId: string, replay = false): Context {
        const op = state.operations[operationId], b = this.#binding, p = this.#policy;
        check(!state.demo && op && op.operation_id === operationId && op.kind === 'create_key' && op.subject_type === 'key' && op.simulation === false);
        check(replay ? ['running', 'result_unknown', 'succeeded'].includes(text(op.status)) : op.status === 'running');
        const intent = obj(op.intent), plan = obj(op.fixed_plan), ns = obj(intent.native_namespace), body = obj(plan.body), r = obj(intent.expected_policy);
        if (op.rotation_parent_operation_id !== undefined || intent.rotation_parent_operation_id !== undefined || op.rotation_stage !== undefined || intent.rotation_stage !== undefined) {
            const authorization = keyRotationChildAuthorization(state, { environment: b.environment, now: this.#o.now }, text(op.rotation_parent_operation_id), text(op.rotation_stage) as NativeKeyRotationStage);
            check(op.rotation_parent_operation_id === intent.rotation_parent_operation_id && op.rotation_stage === 'create' && intent.rotation_stage === 'create' && authorization.request.operationUuid === operationId && authorization.request.keyRefUuid === op.subject_id && authorization.actor.userId === op.user_id && authorization.actor.consumerId === op.consumer_id && authorization.request.writeIdentity.environment === b.environment && authorization.request.writeIdentity.instance === b.instance && authorization.request.writeIdentity.epoch === b.epoch && same(authorization.request.input.body, body));
        }
        check(op.intent_digest === H(intent) && op.fixed_plan_digest === nativeConfigDigest(plan) && intent.fixed_plan_digest === op.fixed_plan_digest
            && intent.action === 'createKey' && same(body, intent.payload) && same(body.policy, r));
        check(op.native_key_policy_evidence_id === p.evidenceRef && intent.native_key_policy_evidence_id === p.evidenceRef && op.native_key_policy_digest === H(policySnapshot(p))
            && intent.native_key_policy_digest === op.native_key_policy_digest && same(op.native_key_policy, policySnapshot(p)));
        const identity = identitySchema.parse({operationId, keyRefId: op.subject_id, userId: op.user_id, consumerId: op.consumer_id, sessionId: op.request_session_id,
            namespace: {environment: b.environment, instance: b.instance, epoch: b.epoch}, nativeUserId: plan.native_user_id, intentDigest: op.intent_digest,
            commandDigest: 'sha256:' + text(op.fixed_plan_digest), nativeName: plan.native_name, groupId: plan.expected_group, requestedAt: op.first_send_at,
            credentialVersionRef: p.writeIdentity.credentialVersionRef, contractDigest: p.writeIdentity.contractDigest});
        check(identity.nativeName === 'agk_' + operationId.replaceAll('-', '') && instant(identity.requestedAt) <= instant(this.#o.now()));
        check(plan.operation_id === operationId && plan.native_key_id === null && plan.actor === 'user:' + identity.nativeUserId && plan.idempotency_key === 'native-control:' + operationId
            && op.native_actor === plan.actor && op.native_key === plan.idempotency_key && op.send_fence === '1' && intent.send_fence === '1');
        check(intent.key_ref_id === identity.keyRefId && intent.consumer_id === identity.consumerId && intent.request_user_id === identity.userId && intent.request_session_id === identity.sessionId
            && intent.native_user_ref === identity.nativeUserId && intent.first_send_at === identity.requestedAt && intent.expected_group === identity.groupId && intent.expected_native_status === 'active');
        check(intent.environment === b.environment && intent.native_instance === b.instance && intent.native_epoch === b.epoch && plan.native_environment === b.environment && plan.native_instance === b.instance
            && plan.native_epoch === b.epoch && ns.environment === b.environment && ns.instance === b.instance && ns.epoch === b.epoch && ns.actor_scope_ref === plan.actor
            && intent.native_actor_ref === plan.actor && ns.credential_version_ref === identity.credentialVersionRef && intent.credential_version_ref === identity.credentialVersionRef
            && ns.contract_digest === identity.contractDigest && intent.native_contract_digest === identity.contractDigest && ns.created_at === p.writeIdentity.approvedAt);
        const consumer = state.consumers[identity.consumerId], user = state.users[identity.userId], key = state.keys[identity.keyRefId];
        check(consumer && consumer.consumer_id === identity.consumerId && consumer.user_id === identity.userId && user && user.consumerId === identity.consumerId
            && consumer.native_user_id === identity.nativeUserId && consumer.environment === b.environment && consumer.native_instance === b.instance && consumer.native_epoch === b.epoch
            && consumer.simulation === false && key && key.key_ref_id === identity.keyRefId && key.user_id === identity.userId && key.consumer_id === identity.consumerId
            && key.native_environment === b.environment && key.native_instance === b.instance && key.native_epoch === b.epoch && key.simulation === false);
        const profile = p.accessProfiles[text(r.access_profile_id)]; check(profile && p.groups[profile.group] === identity.groupId && r.budget === null && r.expires_at === null);
        check(Array.isArray(r.ip_allowlist) && r.ip_allowlist.every(v => typeof v === 'string') && (r.ip_allowlist.length === 0 || p.keyFields?.includes('ip_allowlist') && this.#o.capabilities.scopes.includes('native.key.ip_allowlist')));
        const supplier = !!user.supplierId || consumer.official_only === true || Array.isArray(intent.requested_roles) && intent.requested_roles.includes('supplier');
        if (!replay) {
            check(op.remote_effect === 'may_have_sent' && user.status === 'active' && consumer.status === 'ready' && consumer.barrier !== true && consumer.risk_restricted !== true
                && key.state !== 'revoked' && consumer.consumption_gate !== 'closed' && consumer.consumption_gate !== 'blocked');
            check(!Object.values(state.risks).some(risk => risk.target_type === 'consumer' && risk.target_id === identity.consumerId && risk.status !== 'resolved'));
            check(!supplier || profile.group === 'official');
            // This pure authoritative gate validates current session/roles, original policy, key revision, successor, firstsend and fence.
            check(same(nativeKeyDispatchPlan(state, {now: this.#o.now, environment: b.environment, sessionIdleTtlMs: 1800000}, operationId), plan));
        }
        return {identity, plan, restrictions: r, input: {name: identity.nativeName, group: profile.group, supplier,
            ...(p.keyFields?.includes('ip_allowlist') && this.#o.capabilities.scopes.includes('native.key.ip_allowlist') ? {ipAllowlist: [...r.ip_allowlist] as string[]} : {})}};
    }
    #proof(saved: NativeKeyCreateSavedReceipt) {
        const raw = Buffer.from(saved.raw_body_base64, 'base64'); check(raw.toString('base64') === saved.raw_body_base64);
        const receipt = obj(JSON.parse(raw.toString('utf8'))), i = saved.identity;
        const proof = verifyRawEvidenceReceipt(raw, saved.signature, this.#binding.environment, [this.#authority], text(receipt.issued_at));
        check(proof.id === saved.evidenceId && proof.payloadDigest === saved.payloadDigest && proof.kind === KIND && proof.subjectId === i.operationId && proof.targetDigest === i.intentDigest
            && proof.instance === i.namespace.instance && proof.epoch === i.namespace.epoch && /^native-response-sha256:[a-f0-9]{64}$/.test(proof.sourceRef)
            && instant(proof.issuedAt) >= instant(i.requestedAt) && instant(proof.expiresAt) - instant(proof.issuedAt) === 86400000
            && saved.secretCreatedAt === proof.issuedAt && instant(saved.secretExpiresAt) - instant(saved.secretCreatedAt) === 120000
            && same(proof.payload, {operation_id: i.operationId, consumer_id: i.consumerId, native_user_id: i.nativeUserId, native_key_id: saved.nativeKeyId,
                group_id: i.groupId, marker: i.nativeName, command_digest: i.commandDigest, dispatch_id: i.operationId}));
        return {raw, proof};
    }
    async #registered(saved: NativeKeyCreateSavedReceipt): Promise<NativeKeyCreateAttestation> {
        const {raw, proof} = this.#proof(saved); check(instant(proof.expiresAt) > instant(this.#o.now()));
        const ack = await this.#o.receipts.acknowledgement(saved.identity.operationId);
        if (ack) check(ack.evidenceId === proof.id && ack.payloadDigest === proof.payloadDigest);
        else {
            await this.#o.probeRegistry();
            const got = await this.#o.persistence.persistOriginalReceipt({rawBody: raw, signature: saved.signature}); this.#open();
            check(got.evidenceId === proof.id && got.digest === proof.payloadDigest);
            await this.#o.receipts.acknowledge(saved.identity.operationId, {evidenceId: proof.id, payloadDigest: proof.payloadDigest});
        }
        return {raw_body_base64: saved.raw_body_base64, signature: saved.signature};
    }
    execute(operationId: string): Promise<NativeKeyCreateResult> {
        uuid.parse(operationId); this.#open();
        const prior = this.#flights.get(operationId); if (prior) return prior;
        const flight = this.#execute(operationId).finally(() => {this.#flights.delete(operationId);});
        this.#flights.set(operationId, flight); return flight;
    }
    async #execute(operationId: string): Promise<NativeKeyCreateResult> {
        uuid.parse(operationId);
        const unknown: NativeKeyCreateUnknown = {status: 'result_unknown', operation_id: operationId, hold: true, code: 'KEY_CREATE_RESULT_UNKNOWN'};
        let keyRef: string | undefined;
        try {
            this.#open();
            const saved = await this.#o.receipts.load(operationId);
            if (saved) {const replay = this.#context(structuredClone(await this.#o.readSnapshot()), operationId, true); check(same(saved.identity, replay.identity)); return await this.#registered(saved);}
            await this.preflight();
            const first = this.#context(structuredClone(await this.#o.readSnapshot()), operationId);
            const credential = await this.#o.delegation.readCredential(first.identity.consumerId, first.identity.nativeUserId); check(credential);
            const login = randomUUID();
            const session = await this.#client.loginUser({...credential, userId: first.identity.nativeUserId}, {operationId: login, idempotencyKey: 'key-create-login:' + login, actor: 'user:' + first.identity.nativeUserId});
            credential.password = ''; check(session.effectState === 'confirmed' && session.data?.userId === first.identity.nativeUserId);
            await this.#policyProof();
            const current = this.#context(structuredClone(await this.#o.readSnapshot()), operationId); check(same(first.identity, current.identity));
            // Both full admission and user delegation precede the irreversible permanent original-op reservation.
            const fingerprint = nativeConfigDigest({identity: current.identity, plan: current.plan});
            const reserved = await this.#o.secretStore.reserve(operationId, fingerprint); this.#open();
            if (reserved !== 'reserved') {const prior = await this.#o.receipts.load(operationId); return prior && same(prior.identity, current.identity) ? await this.#registered(prior) : unknown;}
            await this.#policyProof();
            const final = this.#context(structuredClone(await this.#o.readSnapshot()), operationId); check(same(final.identity, current.identity));
            this.#dispatch.set(operationId, {fingerprint, actor: text(final.plan.actor), idempotencyKey: text(final.plan.idempotency_key), used: false});
            const result = await this.#client.createKey(session.data.sessionRef, final.input, {operationId, idempotencyKey: text(final.plan.idempotency_key), actor: text(final.plan.actor)});
            keyRef = result.data?.keyRef; this.#open();
            const data = result.data, facts = this.#facts.get(operationId);
            check(result.effectState === 'confirmed' && !result.error && data && data.demoKey === false && facts && result.evidenceRef === facts.sourceRef
                && data.id === facts.id && data.userId === facts.userId && data.groupId === facts.groupId && data.name === facts.name && data.status === facts.status
                && data.userId === final.identity.nativeUserId && data.groupId === final.identity.groupId && data.name === final.identity.nativeName && data.status === 'active'
                && facts.expiresAt === final.restrictions.expires_at && same(facts.ips, final.restrictions.ip_allowlist) && /^0(?:[.]0+)?$/.test(facts.quota));
            let secret = this.#client.takeKeySecret(data.keyRef);
            check(typeof secret === 'string' && secret.length >= 16 && data.prefix === secret.slice(0, 7) + '…');
            const issued = this.#o.now(), issuedMs = instant(issued); check(issuedMs >= instant(final.identity.requestedAt));
            const payload = {operation_id: operationId, consumer_id: final.identity.consumerId, native_user_id: data.userId, native_key_id: data.id,
                group_id: data.groupId, marker: data.name, command_digest: final.identity.commandDigest, dispatch_id: operationId};
            const receipt = {schema_version: 'anygrok.evidence-receipt.v1', event_id: H([operationId, facts.sourceRef]), key_id: this.#o.signer.keyId, kind: KIND,
                subject_id: operationId, target_digest: final.identity.intentDigest, payload, environment: this.#binding.environment, instance: this.#binding.instance,
                epoch: this.#binding.epoch, issued_at: issued, expires_at: new Date(issuedMs + 86400000).toISOString(), source_ref: facts.sourceRef, simulation: false};
            const raw = Buffer.from(canonicalNativeJSON(receipt)), signature = sign(null, raw, this.#o.signer.privateKey).toString('base64url');
            const proof = verifyRawEvidenceReceipt(raw, signature, this.#binding.environment, [this.#authority], issued);
            const scope: KeySecretScope = {operationId, keyRefId: final.identity.keyRefId, userId: final.identity.userId, consumerId: final.identity.consumerId,
                sessionId: final.identity.sessionId, namespace: final.identity.namespace, nativeKeyId: data.id};
            const expires = new Date(issuedMs + 120000).toISOString();
            try {const stored = await this.#o.secretStore.putOnce({...scope, secret, createdAt: issued, expiresAt: expires}); check(stored.createdAt === issued && stored.expiresAt === expires && stored.state === 'available');}
            finally {secret = undefined;}
            const captured: NativeKeyCreateSavedReceipt = {schema_version: 'anygrok.native-key-create-capture.v1', identity: final.identity,
                raw_body_base64: raw.toString('base64'), signature, nativeKeyId: data.id, secretCreatedAt: issued, secretExpiresAt: expires, evidenceId: proof.id, payloadDigest: proof.payloadDigest};
            await this.#o.receipts.save(captured); this.#open();
            return await this.#registered(captured);
        } catch {return unknown;}
        finally {if (keyRef) this.#client.discardKeySecret(keyRef); this.#facts.delete(operationId); this.#dispatch.delete(operationId);}
    }
    #secretEnabled(): void {
        check(this.#o.secretDelivery?.enabled === true && typeof this.#o.secretStore.metadata === 'function' && typeof this.#o.secretStore.consume === 'function');
        check([READY_KIND, CONSUMPTION_KIND].every(kind => this.#o.persistence.capabilityKinds.includes(kind)));
    }
    #scope(saved: NativeKeyCreateSavedReceipt): KeySecretScope {
        const i = saved.identity; return {operationId: i.operationId, keyRefId: i.keyRefId, userId: i.userId, consumerId: i.consumerId,
            sessionId: i.sessionId, namespace: {...i.namespace}, nativeKeyId: saved.nativeKeyId};
    }
    async #registryRow(evidenceId: string, kind: string | readonly string[], subjectId: string, targetDigest: string): Promise<DomainRecord> {
        const row = await this.#o.lookupEvidence(evidenceId), b = this.#binding; this.#open(); const n = instant(this.#o.now());
        check(row && row.evidence_id === evidenceId && (typeof kind === 'string' ? row.kind === kind : kind.includes(text(row.kind)))
            && row.subject_id === subjectId && row.target_digest === targetDigest && row.payload_digest === H(row.payload)
            && row.environment === b.environment && row.instance === b.instance && row.epoch === b.epoch && row.status === 'verified'
            && row.verification_method === 'native_http_verifier' && row.simulation === false && row.revoked_at === null
            && text(row.issuer_id) && row.verified_by === row.issuer_id && text(row.source_ref) && sha.safeParse(row.source_raw_digest).success
            && instant(row.issued_at) <= instant(row.verified_at) && instant(row.verified_at) <= n && instant(row.expires_at) > n);
        const receipt = {kind: row.kind, subject_id: row.subject_id, target_digest: row.target_digest, payload: row.payload, payload_digest: row.payload_digest,
            environment: row.environment, instance: row.instance, epoch: row.epoch, issued_at: row.issued_at, expires_at: row.expires_at, source_ref: row.source_ref, simulation: false};
        check(row.receipt_digest === H(receipt)); return row;
    }
    async #originalCurrent(saved: NativeKeyCreateSavedReceipt, state: PlatformState, deliveryId?: string): Promise<KeySecretScope> {
        await this.#policyProof(); const replay = this.#context(state, saved.identity.operationId, true); check(same(replay.identity, saved.identity));
        const i = saved.identity, op = state.operations[i.operationId]!, key = state.keys[i.keyRefId]!, user = state.users[i.userId]!, consumer = state.consumers[i.consumerId]!;
        check(op.status === 'succeeded' && op.remote_effect === 'verified' && op.effect_state === 'confirmed' && op.native_create_receipt_evidence_id === saved.evidenceId
            && key.operation_id === i.operationId && key.native_id === saved.nativeKeyId && key.native_status === 'active' && key.state === 'active'
            && key.native_name === i.nativeName && key.native_group_id === i.groupId && key.native_expires_at === null
            && same(key.native_ip_allowlist, replay.restrictions.ip_allowlist) && !key.revoked_at && key.secret_delivered_at == null
            && user.status === 'active' && user.roles.some(role => role === 'consumer' || role === 'supplier') && consumer.status === 'ready'
            && consumer.barrier !== true && consumer.risk_restricted !== true && consumer.consumption_gate !== 'closed' && consumer.consumption_gate !== 'blocked'
            && !Object.values(state.risks).some(r => r.target_type === 'consumer' && r.target_id === i.consumerId && r.status !== 'resolved'));
        if (deliveryId) check(op.key_secret_delivery_operation_id === deliveryId); else check(op.key_secret_delivery_operation_id == null);
        const currentSessionId = deliveryId ? text(state.operations[deliveryId]?.request_session_id) : i.sessionId;
        check(verifiedSessionContinuation(state, i.userId, 'app', currentSessionId, i.sessionId, this.#o.now()));
        const originalSessions = Object.values(state.sessions).filter(s => (s.sessionId ?? s.session_id) === i.sessionId); check(originalSessions.length === 1 && instant(originalSessions[0]!.createdAt ?? originalSessions[0]!.created_at) <= instant(i.requestedAt));
        const sessions = Object.values(state.sessions).filter(s => (s.sessionId ?? s.session_id) === currentSessionId); check(sessions.length === 1);
        const session = sessions[0]!;
        for (const [camel, snake] of [['sessionId', 'session_id'], ['userId', 'user_id'], ['createdAt', 'created_at'], ['expiresAt', 'expires_at']]) check(session[camel!] === undefined || session[snake!] === undefined || session[camel!] === session[snake!]);
        const n = instant(this.#o.now()), created = instant(session.createdAt ?? session.created_at), last = instant(session.lastSeenAt ?? session.lastSeen ?? session.last_seen_at ?? session.createdAt ?? session.created_at);
        check((session.userId ?? session.user_id) === i.userId && session.audience === 'app' && !session.revokedAt && !session.revoked_at && session.simulation !== true
            && (session.status === undefined || session.status === 'active' || session.status === 'completed') && created <= n
            && created <= last && last <= n && last + 1800000 > n && instant(session.expiresAt ?? session.expires_at) > n);
        const {proof} = this.#proof(saved), ack = await this.#o.receipts.acknowledgement(i.operationId);
        check(ack?.evidenceId === proof.id && ack.payloadDigest === proof.payloadDigest);
        const original = await this.#registryRow(saved.evidenceId, KIND, i.operationId, i.intentDigest);
        check(original.payload_digest === proof.payloadDigest && original.source_raw_digest === proof.rawDigest && original.source_ref === proof.sourceRef
            && original.issued_at === proof.issuedAt && original.expires_at === proof.expiresAt && same(original.payload, proof.payload));
        const currentId = text(key.evidence_id); check(currentId && (op.evidence_id === currentId || op.native_evidence_ref === currentId));
        const current = await this.#registryRow(currentId, ['native_key_readback', 'native_key_mapping'], i.operationId, i.intentDigest), payload = obj(current.payload);
        check(payload.operation_id === i.operationId && payload.consumer_id === i.consumerId && payload.native_user_id === i.nativeUserId && payload.native_key_id === saved.nativeKeyId
            && payload.group_id === i.groupId && payload.name === i.nativeName && payload.status === 'active' && payload.expires_at === null
            && same(payload.ip_allowlist, key.native_ip_allowlist) && payload.command_digest === i.commandDigest && payload.dispatch_id === i.operationId && payload.coverage === 'complete'
            && key.native_observed_at === payload.observed_at && instant(payload.observed_at) >= instant(i.requestedAt) && instant(payload.observed_at) <= instant(current.issued_at));
        return this.#scope(saved);
    }
    #signedSecretEvidence(kind: typeof READY_KIND | typeof CONSUMPTION_KIND, subjectId: string, targetDigest: string, payload: DomainRecord, issuedAt: string, expiresAt: string, sourceRef: string): SavedSecretEvidence {
        const receipt = {schema_version: 'anygrok.evidence-receipt.v1', event_id: H([kind, subjectId, targetDigest, sourceRef, payload]), key_id: this.#o.signer.keyId,
            kind, subject_id: subjectId, target_digest: targetDigest, payload, environment: this.#binding.environment, instance: this.#binding.instance,
            epoch: this.#binding.epoch, issued_at: issuedAt, expires_at: expiresAt, source_ref: sourceRef, simulation: false};
        const raw = Buffer.from(canonicalNativeJSON(receipt)), signature = sign(null, raw, this.#o.signer.privateKey).toString('base64url');
        const proof = verifyRawEvidenceReceipt(raw, signature, this.#binding.environment, [this.#authority], issuedAt);
        return {kind, subjectId, targetDigest, raw_body_base64: raw.toString('base64'), signature, evidenceId: proof.id, payloadDigest: proof.payloadDigest};
    }
    #secretEvidenceProof(saved: SavedSecretEvidence) {
        const raw = Buffer.from(saved.raw_body_base64, 'base64'); check(raw.toString('base64') === saved.raw_body_base64);
        const receipt = obj(JSON.parse(raw.toString('utf8'))), proof = verifyRawEvidenceReceipt(raw, saved.signature, this.#binding.environment, [this.#authority], text(receipt.issued_at));
        check(proof.id === saved.evidenceId && proof.kind === saved.kind && proof.subjectId === saved.subjectId && proof.targetDigest === saved.targetDigest
            && proof.payloadDigest === saved.payloadDigest && proof.instance === this.#binding.instance && proof.epoch === this.#binding.epoch && instant(proof.expiresAt) > instant(this.#o.now()));
        return {raw, proof};
    }
    async #registerSecretEvidence(saved: SavedSecretEvidence): Promise<NativeKeyCreateAttestation> {
        const {raw, proof} = this.#secretEvidenceProof(saved), old = await this.#o.receipts.secretEvidenceACK(saved.subjectId, saved.kind);
        if (old) check(old.evidenceId === proof.id && old.payloadDigest === proof.payloadDigest);
        else {
            await this.#o.probeRegistry(); const ack = await this.#o.persistence.persistOriginalReceipt({rawBody: raw, signature: saved.signature}); this.#open();
            check(ack.evidenceId === proof.id && ack.digest === proof.payloadDigest);
            await this.#o.receipts.acknowledgeSecretEvidence(saved.subjectId, saved.kind, {evidenceId: proof.id, payloadDigest: proof.payloadDigest});
        }
        return {raw_body_base64: saved.raw_body_base64, signature: saved.signature};
    }
    async lookupOriginal(operationId: string): Promise<NativeKeyCreateResult> {
        uuid.parse(operationId); const unknown: NativeKeyCreateUnknown = {status: 'result_unknown', operation_id: operationId, hold: true, code: 'KEY_CREATE_RESULT_UNKNOWN'};
        try {
            this.#open(); const saved = await this.#o.receipts.load(operationId); check(saved);
            const context = this.#context(structuredClone(await this.#o.readSnapshot()), operationId, true); check(same(context.identity, saved.identity));
            const {proof} = this.#proof(saved), ack = await this.#o.receipts.acknowledgement(operationId); check(ack?.evidenceId === proof.id && ack.payloadDigest === proof.payloadDigest);
            const row = await this.#registryRow(proof.id, KIND, operationId, saved.identity.intentDigest);
            check(row.source_raw_digest === proof.rawDigest && row.payload_digest === proof.payloadDigest && row.source_ref === proof.sourceRef && same(row.payload, proof.payload));
            return {raw_body_base64: saved.raw_body_base64, signature: saved.signature};
        } catch {return unknown;}
    }
    async secretsReady(createOperationId: string): Promise<NativeKeySecretReadyResult> {
        uuid.parse(createOperationId); const unknown: NativeKeyDeliveryUnknown = {status: 'result_unknown', operation_id: createOperationId, hold: true, code: 'KEY_SECRET_RESULT_UNKNOWN'};
        try {
            this.#secretEnabled(); await this.preflight(); const saved = await this.#o.receipts.load(createOperationId); check(saved);
            const scope = await this.#originalCurrent(saved, structuredClone(await this.#o.readSnapshot()));
            const metadata = await this.#o.secretStore.metadata!(scope); check(metadata?.state === 'available' && metadata.createdAt === saved.secretCreatedAt && metadata.expiresAt === saved.secretExpiresAt && instant(metadata.expiresAt) > instant(this.#o.now()));
            const payload = {create_operation_id: createOperationId, key_ref_id: scope.keyRefId, user_id: scope.userId, consumer_id: scope.consumerId, session_id: scope.sessionId,
                native_user_id: saved.identity.nativeUserId, native_key_id: scope.nativeKeyId, native_namespace: {...scope.namespace}, expires_at: metadata.expiresAt};
            let captured = await this.#o.receipts.loadSecretEvidence(createOperationId, READY_KIND);
            if (!captured) {
                const issued = this.#o.now(); captured = this.#signedSecretEvidence(READY_KIND, createOperationId, saved.identity.intentDigest, payload, issued, metadata.expiresAt,
                    'native-key-secret-store-sha256:' + nativeConfigDigest(metadata));
                await this.#o.receipts.saveSecretEvidence(captured);
            }
            const {proof} = this.#secretEvidenceProof(captured); check(same(proof.payload, payload) && proof.expiresAt === metadata.expiresAt);
            await this.#originalCurrent(saved, structuredClone(await this.#o.readSnapshot()));
            const final = await this.#o.secretStore.metadata!(scope); check(final?.state === 'available' && same(final, metadata) && instant(final.expiresAt) > instant(this.#o.now()));
            const result = await this.#registerSecretEvidence(captured);
            const acknowledged = await this.#o.secretStore.metadata!(scope);
            check(acknowledged?.state === 'available' && same(acknowledged, metadata) && instant(acknowledged.expiresAt) > instant(this.#o.now()));
            return result;
        } catch {return unknown;}
    }
    async #deliveryAuthority(deliveryId: string) {
        this.#secretEnabled(); await this.#policyProof();
        const state = structuredClone(await this.#o.readSnapshot()), intent = keySecretDeliveryDispatch(state, {now: this.#o.now, environment: this.#binding.environment, sessionIdleTtlMs: 1800000}, deliveryId);
        const delivery = state.operations[deliveryId]!, createId = text(intent.create_operation_id), saved = await this.#o.receipts.load(createId); check(saved);
        const scope = await this.#originalCurrent(saved, state, deliveryId), ready = await this.#o.receipts.loadSecretEvidence(createId, READY_KIND); check(ready);
        const {proof} = this.#secretEvidenceProof(ready), expected = {create_operation_id: createId, key_ref_id: scope.keyRefId, user_id: scope.userId, consumer_id: scope.consumerId,
            session_id: scope.sessionId, native_user_id: saved.identity.nativeUserId, native_key_id: scope.nativeKeyId, native_namespace: {...scope.namespace}, expires_at: saved.secretExpiresAt};
        check(proof.kind === READY_KIND && proof.subjectId === createId && proof.targetDigest === saved.identity.intentDigest && same(proof.payload, expected)
            && proof.expiresAt === saved.secretExpiresAt && delivery.ready_evidence_id === proof.id && intent.ready_evidence_id === proof.id
            && intent.current_session_id === delivery.request_session_id && intent.expires_at === saved.secretExpiresAt && intent.key_ref_id === scope.keyRefId && intent.user_id === scope.userId && intent.consumer_id === scope.consumerId
            && intent.session_id === scope.sessionId && intent.native_user_id === saved.identity.nativeUserId && intent.native_key_id === scope.nativeKeyId && same(intent.native_namespace, scope.namespace));
        const readyAck = await this.#o.receipts.secretEvidenceACK(createId, READY_KIND); check(readyAck?.evidenceId === proof.id && readyAck.payloadDigest === proof.payloadDigest);
        const row = await this.#registryRow(proof.id, READY_KIND, createId, saved.identity.intentDigest);
        check(row.source_raw_digest === proof.rawDigest && row.source_ref === proof.sourceRef && row.payload_digest === proof.payloadDigest && same(row.payload, expected));
        return {scope, intent, delivery, saved};
    }
    async deliver(deliveryOperationId: string): Promise<NativeKeySecretDeliveryResult> {
        uuid.parse(deliveryOperationId); const unknown: NativeKeyDeliveryUnknown = {status: 'result_unknown', operation_id: deliveryOperationId, hold: true, code: 'KEY_SECRET_RESULT_UNKNOWN'};
        let secret: string | undefined;
        try {
            this.#secretEnabled(); await this.preflight();
            // A durably captured consumption never allows a second plaintext return, even after ACK loss/restart.
            if (await this.#o.receipts.loadSecretEvidence(deliveryOperationId, CONSUMPTION_KIND)) return unknown;
            const authority = await this.#deliveryAuthority(deliveryOperationId);
            const metadata = await this.#o.secretStore.metadata!(authority.scope);
            check(metadata?.state === 'available' && metadata.createdAt === authority.saved.secretCreatedAt && metadata.expiresAt === authority.saved.secretExpiresAt && instant(metadata.expiresAt) > instant(this.#o.now()));
            const reserved = await this.#o.secretStore.reserve(deliveryOperationId, nativeConfigDigest({kind: 'key_secret_delivery', intent: authority.intent, scope: authority.scope}));
            if (reserved !== 'reserved') return unknown;
            secret = await this.#o.secretStore.consume!(authority.scope, async current => {
                // Runs under durable store lock immediately before tombstone, with a fresh DB+registry read; no metadata/consume reentry.
                const fresh = await this.#deliveryAuthority(deliveryOperationId);
                const finalState = structuredClone(await this.#o.readSnapshot()), finalIntent = keySecretDeliveryDispatch(finalState, {now: this.#o.now, environment: this.#binding.environment, sessionIdleTtlMs: 1800000}, deliveryOperationId);
                check(finalState.consumers[authority.scope.consumerId]?.barrier !== true && finalState.consumers[authority.scope.consumerId]?.risk_restricted !== true
                    && !Object.values(finalState.risks).some(r => r.target_type === 'consumer' && r.target_id === authority.scope.consumerId && r.status !== 'resolved'));
                return same(finalIntent, authority.intent) && same(fresh.intent, authority.intent) && same(fresh.scope, authority.scope) && fresh.delivery.intent_digest === authority.delivery.intent_digest
                    && current.state === 'available' && current.createdAt === authority.saved.secretCreatedAt && current.expiresAt === authority.saved.secretExpiresAt && instant(current.expiresAt) > instant(this.#o.now());
            });
            check(typeof secret === 'string' && secret.length >= 16); this.#open(); const consumedAt = this.#o.now();
            check(instant(consumedAt) >= instant(authority.delivery.claimed_at) && instant(consumedAt) < instant(authority.saved.secretExpiresAt));
            const payload = {create_operation_id: authority.scope.operationId, delivery_operation_id: deliveryOperationId, key_ref_id: authority.scope.keyRefId,
                user_id: authority.scope.userId, consumer_id: authority.scope.consumerId, session_id: authority.scope.sessionId, native_user_id: authority.saved.identity.nativeUserId,
                native_key_id: authority.scope.nativeKeyId, native_namespace: {...authority.scope.namespace}, intent_digest: text(authority.delivery.intent_digest), consumed_at: consumedAt};
            const capture = this.#signedSecretEvidence(CONSUMPTION_KIND, deliveryOperationId, text(authority.delivery.intent_digest), payload, consumedAt,
                new Date(instant(consumedAt) + 86400000).toISOString(), 'native-key-secret-consumption-sha256:' + nativeConfigDigest({scope: authority.scope, consumed_at: consumedAt, delivery_operation_id: deliveryOperationId}));
            await this.#o.receipts.saveSecretEvidence(capture); const receipt = await this.#registerSecretEvidence(capture); this.#open();
            return {...receipt, secret};
        } catch {return unknown;}
        finally {secret = undefined;}
    }
    get supportsSecretDelivery(): boolean {return this.#o.secretDelivery?.enabled === true;}
    async capabilities(challenge: string) {
        uuid.parse(challenge); await this.preflight(); const issued = this.#o.now();
        const payload = {schema_version: 'anygrok.native-key-create-capabilities.v1', challenge, binding: this.#binding, profile: 'bff', strategy: 'original-native-key-create-v1',
            registry_endpoint: this.#o.registryEndpoint, registry_status: 'ready', kinds: this.#o.secretDelivery?.enabled ? [KIND, READY_KIND, CONSUMPTION_KIND] : [KIND], issued_at: issued, expires_at: new Date(instant(issued) + 60000).toISOString(), key_id: this.#o.signer.keyId};
        return {...payload, signature: sign(null, Buffer.from(canonicalNativeJSON(payload)), this.#o.signer.privateKey).toString('base64url')};
    }
    close(): void {this.#closed = true; this.#client.close(); this.#facts.clear(); this.#dispatch.clear();}
}

/** Service bearer only; fixed UUIDs, never desired scope, namespace, key IDs or browser tokens. */
export function createNativeKeyCreateServer(options: {executor: NativeKeyCreateExecutor; serviceToken: string}): Server {
    check(options.serviceToken.length >= 24 && options.serviceToken.length <= 4096 && !/[\r\n]/.test(options.serviceToken));
    const server = createServer(async (req, res) => {
        const reply = (status: number, value: unknown) => res.writeHead(status, {'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff'}).end(JSON.stringify(value));
        try {
            const expected = Buffer.from('Bearer ' + options.serviceToken), actual = Buffer.from(req.headers.authorization ?? '');
            if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {reply(401, {error: {code: 'KEY_CREATE_AUTH_REQUIRED'}}); return;}
            const original = req.method === 'GET' ? /^[/]native-keys[/]original[/]([a-f0-9-]{36})$/.exec(req.url ?? '') : null;
            if (original) {const result = await options.executor.lookupOriginal(uuid.parse(original[1])); reply('status' in result ? 409 : 200, result); return;}
            const endpoints = ['/native-keys/create', '/native-keys/capabilities', ...(options.executor.supportsSecretDelivery ? ['/native-keys/secret-ready', '/native-keys/deliver'] : [])];
            if (req.method !== 'POST' || !endpoints.includes(req.url ?? '')) {reply(404, {error: {code: 'NOT_FOUND'}}); return;}
            check(req.headers['content-type']?.split(';')[0] === 'application/json');
            const chunks: Buffer[] = []; let size = 0;
            for await (const bytes of req) {size += bytes.length; check(size <= 4096); chunks.push(Buffer.from(bytes));}
            const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (req.url === '/native-keys/create') {
                const input = z.object({operation_id: uuid}).strict().parse(body); const result = await options.executor.execute(input.operation_id);
                reply('status' in result ? 409 : 200, result);
            } else if (req.url === '/native-keys/secret-ready') {
                const input = z.object({create_operation_id: uuid}).strict().parse(body); const result = await options.executor.secretsReady(input.create_operation_id); reply('status' in result ? 409 : 200, result);
            } else if (req.url === '/native-keys/deliver') {
                const input = z.object({delivery_operation_id: uuid}).strict().parse(body); const result = await options.executor.deliver(input.delivery_operation_id); reply('status' in result ? 409 : 200, result);
            } else {
                const input = z.object({challenge: uuid}).strict().parse(body); reply(200, await options.executor.capabilities(input.challenge));
            }
        } catch {reply(422, {error: {code: 'KEY_CREATE_SOURCE_UNCONFIRMED'}});}
    });
    server.requestTimeout = 15000; server.headersTimeout = 10000; server.maxHeadersCount = 32;
    return server;
}
