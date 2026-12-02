import {createPublicKey, randomUUID, verify} from 'node:crypto';
import {z} from 'zod';
import {createSourceEvidenceHttpPort, normalizedDigest, verifyRawEvidenceReceipt, type RawReceiptAuthority, type TrustedNormalizedEvidence} from '@anygrok/db';
import {canonicalNativeJSON, readBoundedNativeJSON, runtimeBindingSchema, type NativeFetch, type RuntimeBinding} from '@anygrok/sub2api-adapter';
import type {KeySecretDeliverySourcePort, SignedKeySecretReceipt} from './key-delivery-coordinator.js';

const KIND = 'native_key_create_receipt' as const;
const STRATEGY = 'original-native-key-create-v1' as const;
const READY_KIND = 'native_key_secret_ready' as const, CONSUMPTION_KIND = 'native_key_secret_consumption' as const;
const SECRET_KINDS = [KIND, READY_KIND, CONSUMPTION_KIND] as const;
const JSON_LIMIT = 2 * 1024 * 1024, RAW_LIMIT = 1024 * 1024, TIMEOUT_MS = 15000;
const uuid = z.string().uuid().regex(/^[a-f0-9-]{36}$/);
const sha = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const ref = z.string().min(1).max(200).regex(/^[^\x00-\x1f\x7f]+$/);
const time = z.iso.datetime({offset: true}).refine(v => new Date(v).toISOString() === v);
const nativeId = z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v => BigInt(v) <= 9223372036854775807n);
const kinds = z.array(z.enum([KIND, 'native_key_secret_ready', 'native_key_secret_consumption'])).min(1).max(3)
    .refine(v => new Set(v).size === v.length && v.includes(KIND) &&
        v.includes('native_key_secret_ready') === v.includes('native_key_secret_consumption'));
const configSchema = z.object({
    schema_version: z.literal('anygrok.native-key-create-source.v1'), binding: runtimeBindingSchema,
    source_endpoint: z.string().url(), registry_endpoint: z.string().url(),
    authorities: z.array(z.object({key_id: ref.max(100), issuer: ref, public_key: z.string().min(100).max(20000),
        allowed_kinds: kinds, valid_until: time}).strict()).min(1).max(10),
}).strict();
const capabilitiesSchema = z.object({schema_version: z.literal('anygrok.native-key-create-capabilities.v1'),
    challenge: uuid, binding: runtimeBindingSchema, profile: z.literal('bff'), strategy: z.literal(STRATEGY),
    registry_endpoint: z.string().url(), registry_status: z.literal('ready'), kinds,
    issued_at: time, expires_at: time, key_id: ref.max(100), signature: z.string().min(1).max(200),
}).strict();
const registryReadySchema = z.object({environment: ref, capability_kinds: z.array(ref).max(200),
    database: z.literal('registry-readable'), cash_effect: z.literal('none')}).strict();
const replySchema = z.object({raw_body_base64: z.string().min(1).max(1398104), signature: z.string().min(1).max(200)}).strict();
const unknownSchema = z.object({status: z.literal('result_unknown'), operation_id: uuid,
    hold: z.literal(true), code: z.literal('KEY_CREATE_RESULT_UNKNOWN')}).strict();
const ackSchema = z.object({evidence_id: uuid, digest: sha}).strict();
const secretUnknownSchema = unknownSchema.extend({code: z.literal('KEY_SECRET_RESULT_UNKNOWN')});
const namespaceSchema = z.object({environment: ref, instance: ref, epoch: ref}).strict();
const secretScope = {create_operation_id: uuid, key_ref_id: uuid, user_id: uuid, consumer_id: uuid, session_id: uuid, native_user_id: nativeId, native_key_id: nativeId, native_namespace: namespaceSchema};
const readyPayloadSchema = z.object({...secretScope, expires_at: time}).strict();
const consumptionPayloadSchema = z.object({...secretScope, delivery_operation_id: uuid, intent_digest: sha, consumed_at: time}).strict();
const deliveryReplySchema = replySchema.extend({secret: z.string().min(16).max(65536).regex(/^[^\r\n\x00]+$/)});
const payloadSchema = z.object({operation_id: uuid, consumer_id: uuid, native_user_id: nativeId,
    native_key_id: nativeId, group_id: nativeId, marker: z.string().regex(/^agk_[a-f0-9]{32}$/),
    command_digest: sha, dispatch_id: uuid}).strict();

/** ID-only command/query boundary. This port never accepts desired facts or returns a key secret. */
export interface NativeKeyCreatePort {
    readonly binding: RuntimeBinding;
    readonly supportsCreate: true;
    preflight(): Promise<void>;
    execute(operationId: string): Promise<TrustedNormalizedEvidence | undefined>;
    /** A read-only source capture lookup. Recovery MUST NOT call execute again. */
    lookupOriginal(operationId: string): Promise<TrustedNormalizedEvidence | undefined>;
    prepareSecretReady?(createOperationId: string): Promise<TrustedNormalizedEvidence | undefined>;
}
export interface NativeKeyCreateRuntime extends NativeKeyCreatePort {
    readonly authorities: readonly RawReceiptAuthority[];
    readonly secretDelivery?: KeySecretDeliverySourcePort;
    prepareSecretReady(createOperationId: string): Promise<TrustedNormalizedEvidence | undefined>;
}
function parse<T>(schema: z.ZodType<T>, value: unknown, code: string): T {
    const result = schema.safeParse(value); if (!result.success) throw new Error(code); return result.data;
}
function fixed(value: string, pathname: string): URL {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || value.includes('?') || value.includes('#') || url.pathname !== pathname)
        throw new Error('NATIVE_KEY_CREATE_ENDPOINT_REJECTED');
    return url;
}
function freeze<T>(value: T): T {
    if (value !== null && typeof value === 'object') {for (const item of Object.values(value)) freeze(item); Object.freeze(value);} return value;
}
async function bounded(response: Response, allowUnknown = false): Promise<unknown> {
    if (response.redirected || !response.ok && !(allowUnknown && response.status === 409)) throw new Error('NATIVE_KEY_CREATE_HTTP_REJECTED');
    const length = response.headers.get('content-length');
    if (length !== null && (!/^[0-9]{1,16}$/.test(length) || BigInt(length) > BigInt(JSON_LIMIT))) throw new Error('NATIVE_KEY_CREATE_JSON_LIMIT');
    if (!response.body) throw new Error('NATIVE_KEY_CREATE_EMPTY_RESPONSE');
    const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
    try {
        for (;;) {const part = await reader.read(); if (part.done) break; size += part.value.byteLength;
            if (size > JSON_LIMIT) {await reader.cancel(); throw new Error('NATIVE_KEY_CREATE_JSON_LIMIT');} chunks.push(part.value);}
        return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks)));
    } catch {throw new Error('NATIVE_KEY_CREATE_JSON_REJECTED');} finally {reader.releaseLock();}
}

/** Public-key-only caller for the isolated original-create executor and independent receipt registry. */
export async function createNativeKeyCreateRuntime(env: NodeJS.ProcessEnv, binding: RuntimeBinding,
    options: {fetcher?: NativeFetch; now?: () => string} = {}): Promise<NativeKeyCreateRuntime | undefined> {
    if (Object.keys(env).some(name => /^NATIVE_KEY_.*(?:PRIVATE_KEY|SIGNING_KEY)/i.test(name))) throw new Error('NATIVE_KEY_CREATE_SIGNING_KEY_FORBIDDEN');
    const file = env['NATIVE_KEY_CREATE_SOURCE_CONFIG'];
    if (file === undefined) {
        if (env['NATIVE_KEY_CREATE_SOURCE_TOKEN'] !== undefined) throw new Error('NATIVE_KEY_CREATE_CONFIG_REQUIRED');
        return undefined;
    }
    let loaded: unknown; try {loaded = await readBoundedNativeJSON(file);} catch {throw new Error('NATIVE_KEY_CREATE_CONFIG_FILE_REJECTED');}
    const config = parse(configSchema, loaded, 'NATIVE_KEY_CREATE_CONFIG_REJECTED');
    const bound = parse(runtimeBindingSchema, binding, 'NATIVE_KEY_CREATE_BINDING_REJECTED');
    if (bound.profile !== 'bff' || canonicalNativeJSON(config.binding) !== canonicalNativeJSON(bound)) throw new Error('NATIVE_KEY_CREATE_BINDING_REJECTED');
    const detachedBinding = freeze(structuredClone(bound)), source = fixed(config.source_endpoint, '/native-keys/create');
    const registry = fixed(config.registry_endpoint, '/evidence-receipt');
    const capabilities = new URL('/native-keys/capabilities', source), ready = new URL('/source-evidence/ready', registry);
    const token = env['NATIVE_KEY_CREATE_SOURCE_TOKEN'], registryToken = env['NATIVE_KEY_REGISTRY_TOKEN'];
    if (!token || !registryToken || token === registryToken || [token, registryToken].some(v => v.length > 8192 || !/^[!-~]+$/.test(v)))
        throw new Error('NATIVE_KEY_CREATE_CREDENTIALS_REQUIRED');
    const fetcher = options.fetcher ?? globalThis.fetch, now = options.now ?? (() => new Date().toISOString());
    const clock = () => parse(time, now(), 'NATIVE_KEY_CREATE_CLOCK_REJECTED');
    const keyIds = new Set<string>(), fingerprints = new Set<string>();
    const authorities: RawReceiptAuthority[] = config.authorities.map(a => {
        if (!/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\s*$/.test(a.public_key)) throw new Error('NATIVE_KEY_CREATE_PUBLIC_KEY_REJECTED');
        let key: ReturnType<typeof createPublicKey>; try {key = createPublicKey(a.public_key);} catch {throw new Error('NATIVE_KEY_CREATE_PUBLIC_KEY_REJECTED');}
        const fingerprint = key.export({type: 'spki', format: 'der'}).toString('base64');
        if (key.asymmetricKeyType !== 'ed25519' || keyIds.has(a.key_id) || fingerprints.has(fingerprint)) throw new Error('NATIVE_KEY_CREATE_AUTHORITY_REJECTED');
        keyIds.add(a.key_id); fingerprints.add(fingerprint);
        return {keyId: a.key_id, issuer: a.issuer, publicKey: key, environment: bound.environment,
            method: 'native_http_verifier', allowedKinds: [...a.allowed_kinds], validUntil: a.valid_until};
    });
    const currentAuthorities = () => {
        const at = clock();
        if (!authorities.some(a => a.validUntil > at)) throw new Error('NATIVE_KEY_CREATE_AUTHORITY_EXPIRED');
        return at;
    };
    const request = async (url: URL, authorization: string, body?: unknown, allowUnknown = false) => {
        const encoded = body === undefined ? undefined : JSON.stringify(body);
        if (encoded !== undefined && Buffer.byteLength(encoded) > JSON_LIMIT) throw new Error('NATIVE_KEY_CREATE_REQUEST_LIMIT');
        const response = await fetcher(new URL(url), {method: body === undefined ? 'GET' : 'POST',
            headers: {authorization: 'Bearer ' + authorization, ...(body === undefined ? {} : {'content-type': 'application/json'})},
            ...(encoded === undefined ? {} : {body: encoded}), redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS)});
        return {status: response.status, value: await bounded(response, allowUnknown)};
    };
    const registryFetch: typeof fetch = async (url, init) => {
        if (String(url) !== registry.href || init?.method !== 'POST' || typeof init.body !== 'string' || Buffer.byteLength(init.body) > JSON_LIMIT)
            throw new Error('NATIVE_KEY_CREATE_REGISTRY_REQUEST_REJECTED');
        const response = await fetcher(new URL(registry), {...init, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS)});
        const ack = parse(ackSchema, await bounded(response), 'NATIVE_KEY_CREATE_ACK_REJECTED');
        return new Response(JSON.stringify(ack), {status: response.status});
    };
    const persistence = createSourceEvidenceHttpPort({endpoint: registry.href, environment: bound.environment,
        capabilityKinds: [...new Set(authorities.flatMap(a => a.allowedKinds))], authorization: async () => registryToken, fetch: registryFetch});
    const preflight = async (requiredKinds: readonly string[] = [KIND]): Promise<void> => {
        currentAuthorities();
        const registryReady = parse(registryReadySchema, (await request(ready, registryToken)).value, 'NATIVE_KEY_CREATE_REGISTRY_NOT_READY');
        if (registryReady.environment !== bound.environment || !requiredKinds.every(kind => registryReady.capability_kinds.includes(kind))) throw new Error('NATIVE_KEY_CREATE_REGISTRY_SCOPE_REJECTED');
        const challenge = randomUUID();
        const receipt = parse(capabilitiesSchema, (await request(capabilities, token, {challenge})).value, 'NATIVE_KEY_CREATE_READINESS_REJECTED');
        const {signature, ...payload} = receipt, at = Date.parse(currentAuthorities()), issued = Date.parse(receipt.issued_at), expires = Date.parse(receipt.expires_at);
        const authority = authorities.find(a => a.keyId === receipt.key_id);
        if (!authority || !requiredKinds.every(kind => authority.allowedKinds.includes(kind) && receipt.kinds.includes(kind as typeof KIND)) || Date.parse(authority.validUntil) <= at || receipt.challenge !== challenge || canonicalNativeJSON(receipt.binding) !== canonicalNativeJSON(bound) ||
            receipt.registry_endpoint !== registry.href || issued > at || at - issued > 60000 || expires <= at || expires <= issued || expires - issued > 60000 || expires > Date.parse(authority.validUntil))
            throw new Error('NATIVE_KEY_CREATE_READINESS_SCOPE_REJECTED');
        const sig = Buffer.from(signature, 'base64url');
        if (sig.byteLength !== 64 || sig.toString('base64url') !== signature || !verify(null, Buffer.from(canonicalNativeJSON(payload)), authority.publicKey, sig))
            throw new Error('NATIVE_KEY_CREATE_READINESS_SIGNATURE_REJECTED');
    };
    const receipt = async (operationId: string, lookup: boolean): Promise<TrustedNormalizedEvidence | undefined> => {
        parse(uuid, operationId, 'NATIVE_KEY_CREATE_OPERATION_REJECTED'); await preflight();
        const url = lookup ? new URL('/native-keys/original/' + operationId, source) : source;
        const result = await request(url, token, lookup ? undefined : {operation_id: operationId}, true);
        if (result.status === 409) {
            const held = parse(unknownSchema, result.value, 'NATIVE_KEY_CREATE_UNKNOWN_REJECTED');
            if (held.operation_id !== operationId) throw new Error('NATIVE_KEY_CREATE_UNKNOWN_SCOPE_REJECTED');
            return undefined;
        }
        const reply = parse(replySchema, result.value, 'NATIVE_KEY_CREATE_RECEIPT_REJECTED');
        const raw = Buffer.from(reply.raw_body_base64, 'base64');
        if (!raw.byteLength || raw.byteLength > RAW_LIMIT || raw.toString('base64') !== reply.raw_body_base64) throw new Error('NATIVE_KEY_CREATE_RAW_REJECTED');
        // New receipts require current freshness. A historical query may only regain its immutable registry ACK,
        // never renew authority/TTL: exact-byte persistence below must independently recognize that original.
        let wire: unknown; try {wire = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(raw));} catch {throw new Error('NATIVE_KEY_CREATE_RAW_REJECTED');}
        const times = parse(z.object({issued_at: time, expires_at: time}).passthrough(), wire, 'NATIVE_KEY_CREATE_RAW_REJECTED');
        let verifyAt = currentAuthorities();
        if (lookup) {
            if (times.issued_at > verifyAt) throw new Error('NATIVE_KEY_CREATE_RECEIPT_TIME_REJECTED');
            verifyAt = times.issued_at;
        }
        const proof = verifyRawEvidenceReceipt(raw, reply.signature, bound.environment, authorities, verifyAt);
        const validate = () => {
            const at = currentAuthorities(), fact = parse(payloadSchema, proof.payload, 'NATIVE_KEY_CREATE_PAYLOAD_REJECTED');
            if (!authorities.some(a => a.keyId === JSON.parse(raw.toString('utf8')).key_id && a.issuer === proof.issuer && a.validUntil > at) ||
                proof.kind !== KIND || proof.subjectId !== operationId || proof.environment !== bound.environment || proof.instance !== bound.instance || proof.epoch !== bound.epoch ||
                proof.method !== 'native_http_verifier' || proof.revokedAt !== null || !proof.targetDigest || !sha.safeParse(proof.targetDigest).success ||
                !/^native-response-sha256:[a-f0-9]{64}$/.test(proof.sourceRef) || proof.payloadDigest !== normalizedDigest(fact) ||
                fact.operation_id !== operationId || fact.dispatch_id !== operationId || fact.marker !== 'agk_' + operationId.replaceAll('-', '') ||
                proof.issuedAt > at || proof.expiresAt <= at || Date.parse(proof.expiresAt) - Date.parse(proof.issuedAt) !== 86400000)
                throw new Error('NATIVE_KEY_CREATE_RECEIPT_SCOPE_REJECTED');
        };
        validate();
        const ack = await persistence.persistOriginalReceipt({rawBody: raw, signature: reply.signature});
        if (ack.evidenceId !== proof.id || ack.digest !== proof.payloadDigest) throw new Error('NATIVE_KEY_CREATE_ACK_MISMATCH');
        validate(); return freeze(structuredClone(proof));
    };
    const secretEnabled = authorities.some(a => SECRET_KINDS.every(kind => a.allowedKinds.includes(kind)));
    const secretPreflight = async () => {if (!secretEnabled) throw new Error('NATIVE_KEY_SECRET_NOT_CONFIGURED'); await preflight(SECRET_KINDS);};
    const secretProof = (signed: SignedKeySecretReceipt): TrustedNormalizedEvidence => {
        if (!secretEnabled) throw new Error('NATIVE_KEY_SECRET_NOT_CONFIGURED');
        const envelope = parse(replySchema, signed, 'NATIVE_KEY_SECRET_RECEIPT_REJECTED'), raw = Buffer.from(envelope.raw_body_base64, 'base64');
        if (!raw.byteLength || raw.byteLength > 65536 || raw.toString('base64') !== envelope.raw_body_base64) throw new Error('NATIVE_KEY_SECRET_RAW_REJECTED');
        let wire: unknown; try {wire = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(raw));} catch {throw new Error('NATIVE_KEY_SECRET_RAW_REJECTED');}
        parse(z.object({issued_at: time, expires_at: time}).passthrough(), wire, 'NATIVE_KEY_SECRET_RAW_REJECTED');
        const at = currentAuthorities(), proof = verifyRawEvidenceReceipt(raw, envelope.signature, bound.environment, authorities, at);
        if (![READY_KIND, CONSUMPTION_KIND].includes(proof.kind as typeof READY_KIND) || proof.environment !== bound.environment || proof.instance !== bound.instance || proof.epoch !== bound.epoch ||
            proof.method !== 'native_http_verifier' || proof.revokedAt !== null || proof.payloadDigest !== normalizedDigest(proof.payload) || !sha.safeParse(proof.targetDigest).success)
            throw new Error('NATIVE_KEY_SECRET_SCOPE_REJECTED');
        const fact = proof.kind === READY_KIND ? parse(readyPayloadSchema, proof.payload, 'NATIVE_KEY_SECRET_PAYLOAD_REJECTED') : parse(consumptionPayloadSchema, proof.payload, 'NATIVE_KEY_SECRET_PAYLOAD_REJECTED');
        if (canonicalNativeJSON(fact.native_namespace) !== canonicalNativeJSON({environment: bound.environment, instance: bound.instance, epoch: bound.epoch})) throw new Error('NATIVE_KEY_SECRET_SCOPE_REJECTED');
        if (proof.kind === READY_KIND) {
            const ready = parse(readyPayloadSchema, fact, 'NATIVE_KEY_SECRET_PAYLOAD_REJECTED');
            if (proof.subjectId !== ready.create_operation_id || proof.expiresAt !== ready.expires_at || Date.parse(proof.expiresAt) - Date.parse(proof.issuedAt) > 120000 ||
                Date.parse(proof.expiresAt) <= Date.parse(proof.issuedAt) || !/^native-key-secret-store-sha256:[a-f0-9]{64}$/.test(proof.sourceRef)) throw new Error('NATIVE_KEY_SECRET_SCOPE_REJECTED');
        } else {
            const consumed = parse(consumptionPayloadSchema, fact, 'NATIVE_KEY_SECRET_PAYLOAD_REJECTED');
            if (proof.subjectId !== consumed.delivery_operation_id || proof.targetDigest !== consumed.intent_digest || consumed.consumed_at !== proof.issuedAt ||
                Date.parse(proof.expiresAt) - Date.parse(proof.issuedAt) !== 86400000 || !/^native-key-secret-consumption-sha256:[a-f0-9]{64}$/.test(proof.sourceRef)) throw new Error('NATIVE_KEY_SECRET_SCOPE_REJECTED');
        }
        return proof;
    };
    const persistSecret = async (signed: SignedKeySecretReceipt): Promise<TrustedNormalizedEvidence> => {
        const detached = parse(replySchema, signed, 'NATIVE_KEY_SECRET_RECEIPT_REJECTED');
        await secretPreflight(); const proof = secretProof(detached);
        const ack = await persistence.persistOriginalReceipt({rawBody: Buffer.from(detached.raw_body_base64, 'base64'), signature: detached.signature});
        if (ack.evidenceId !== proof.id || ack.digest !== proof.payloadDigest) throw new Error('NATIVE_KEY_SECRET_ACK_MISMATCH');
        if (normalizedDigest(secretProof(detached)) !== normalizedDigest(proof)) throw new Error('NATIVE_KEY_SECRET_SCOPE_REJECTED');
        return freeze(structuredClone(proof));
    };
    const secretUnknown = (value: unknown, operationId: string) => {
        const unknown = parse(secretUnknownSchema, value, 'NATIVE_KEY_SECRET_UNKNOWN_REJECTED');
        if (unknown.operation_id !== operationId) throw new Error('NATIVE_KEY_SECRET_UNKNOWN_SCOPE_REJECTED');
    };
    const prepareSecretReady = async (createOperationId: string): Promise<TrustedNormalizedEvidence | undefined> => {
        parse(uuid, createOperationId, 'NATIVE_KEY_SECRET_OPERATION_REJECTED'); if (!secretEnabled) return undefined;
        await secretPreflight(); const result = await request(new URL('/native-keys/secret-ready', source), token, {create_operation_id: createOperationId}, true);
        if (result.status === 409) {secretUnknown(result.value, createOperationId); return undefined;}
        const signed = parse(replySchema, result.value, 'NATIVE_KEY_SECRET_RECEIPT_REJECTED'), proof = secretProof(signed);
        if (proof.kind !== READY_KIND || proof.subjectId !== createOperationId) throw new Error('NATIVE_KEY_SECRET_SCOPE_REJECTED');
        return persistSecret(signed);
    };
    const secretDelivery: KeySecretDeliverySourcePort | undefined = !secretEnabled ? undefined : Object.freeze({binding: detachedBinding, preflight: secretPreflight,
        async deliver(input: {delivery_operation_id: string}) {
            const command = parse(z.object({delivery_operation_id: uuid}).strict(), input, 'NATIVE_KEY_SECRET_OPERATION_REJECTED'); await secretPreflight();
            const result = await request(new URL('/native-keys/deliver', source), token, command, true);
            if (result.status === 409) {secretUnknown(result.value, command.delivery_operation_id); return undefined;}
            const reply = parse(deliveryReplySchema, result.value, 'NATIVE_KEY_SECRET_DELIVERY_REJECTED');
            const signed = {raw_body_base64: reply.raw_body_base64, signature: reply.signature}, proof = secretProof(signed);
            if (proof.kind !== CONSUMPTION_KIND || proof.subjectId !== command.delivery_operation_id) throw new Error('NATIVE_KEY_SECRET_SCOPE_REJECTED');
            return {secret: reply.secret, receipt: signed};
        }, persistReceipt: persistSecret});
    await (secretEnabled ? secretPreflight() : preflight());
    return Object.freeze({binding: detachedBinding, supportsCreate: true as const, preflight,
        authorities: Object.freeze(authorities.map(a => Object.freeze({...a, allowedKinds: Object.freeze([...a.allowedKinds])}))),
        ...(secretDelivery ? {secretDelivery} : {}), prepareSecretReady,
        execute: (operationId: string) => receipt(operationId, false), lookupOriginal: (operationId: string) => receipt(operationId, true)});
}
