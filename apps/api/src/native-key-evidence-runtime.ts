import { createPublicKey, randomUUID, verify } from 'node:crypto';
import { isIP } from 'node:net';
import { z } from 'zod';
import {
    createSourceEvidenceHttpPort, normalizedDigest, verifyRawEvidenceReceipt,
    type RawReceiptAuthority, type TrustedNormalizedEvidence,
} from '@anygrok/db';
import type { EvidenceInput } from '@anygrok/domain';
import {
    canonicalNativeJSON, nativeConfigDigest, readBoundedNativeJSON, runtimeBindingSchema,
    type NativeFetch, type RuntimeBinding,
} from '@anygrok/sub2api-adapter';

const KIND = 'native_key_readback' as const;
const STRATEGY = 'independent-native-http-readback-v1' as const;
const JSON_LIMIT = 2 * 1024 * 1024;
const RAW_LIMIT = 1024 * 1024;
const TIMEOUT_MS = 15000;
const time = z.string().datetime({ offset: true });
const ref = z.string().min(1).max(200);
const sha = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const id = z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v => BigInt(v) <= 9223372036854775807n);
const onlyReadback = z.tuple([z.literal(KIND)]);
const authoritySchema = z.object({
    key_id: z.string().min(1).max(100), issuer: ref,
    public_key: z.string().min(100).max(20000), allowed_kinds: onlyReadback, valid_until: time,
}).strict();
const configSchema = z.object({
    schema_version: z.literal('anygrok.native-key-evidence.v1'), binding: runtimeBindingSchema,
    attestor_endpoint: z.string().url(), registry_endpoint: z.string().url(),
    authorities: z.array(authoritySchema).min(1).max(10),
}).strict();
// Keep this wire schema identical to the isolated attestor: no inferred create-support fields.
const readinessSchema = z.object({
    schema_version: z.literal('anygrok.native-source-capabilities.v1'), challenge: ref,
    binding: runtimeBindingSchema, profile: z.literal('bff'), strategy: z.literal(STRATEGY),
    registry_endpoint: z.string().url(), registry_status: z.literal('ready'), kinds: onlyReadback,
    issued_at: time, expires_at: time, key_id: z.string().min(1).max(100),
    signature: z.string().min(1).max(200),
}).strict();
const ip = z.string().max(80).refine(v => isIP(v) !== 0 ||
    /^([0-9]{1,3}[.]){3}[0-9]{1,3}[/](?:[0-9]|[12][0-9]|3[0-2])$/.test(v) && isIP(v.split('/')[0]!) === 4);
const pageSchema = z.object({
    page: z.number().int().min(1).max(1000), pages: z.number().int().min(1).max(1000),
    total: z.number().int().min(1).max(100000), response_digest: sha,
}).strict();
const payloadSchema = z.object({
    operation_id: ref, consumer_id: ref, native_user_id: id, native_key_id: id, group_id: id,
    name: z.string().min(1).max(512),
    prefix: z.string().refine(v => v === '[redacted]' || v.length === 8 && v.endsWith('…') && !/[\r\n]/.test(v)),
    status: z.enum(['active', 'inactive']), expires_at: time.nullable(),
    ip_allowlist: z.array(ip).max(32).refine(v => new Set(v).size === v.length),
    command_digest: sha, dispatch_id: ref, observed_at: time, coverage: z.literal('complete'),
    source_pages: z.array(pageSchema).min(1).max(1000),
}).strict();
const candidateSchema = z.object({
    evidence_id: ref.optional(), kind: z.literal(KIND), subject_id: ref, target_digest: sha,
    payload: payloadSchema, environment: z.string().min(1).max(100),
    instance: z.string().min(1).max(100), epoch: z.string().min(1).max(100),
    issued_at: time, expires_at: time, source_ref: z.string().regex(/^native-response-sha256:[a-f0-9]{64}$/),
    simulation: z.literal(false).optional(),
}).strict();
const replySchema = z.object({
    raw_body_base64: z.string().min(1).max(1398104), signature: z.string().min(1).max(200),
}).strict();
const ackSchema = z.object({ evidence_id: z.string().uuid(), digest: sha }).strict();

export interface NativeKeyEvidencePort {
    readonly binding: RuntimeBinding;
    /** Complete generic readback is NOT an original-create receipt or a secret-delivery authority. */
    readonly supportsCreate: false;
    preflight(): Promise<void>;
    attest(input: EvidenceInput): Promise<TrustedNormalizedEvidence>;
}

function parse<T>(schema: z.ZodType<T>, value: unknown, code: string): T {
    const result = schema.safeParse(value);
    if (!result.success) throw new Error(code);
    return result.data;
}
function fixedEndpoint(value: string, pathname: string): URL {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || value.includes('?') || value.includes('#') || url.pathname !== pathname)
        throw new Error('NATIVE_KEY_EVIDENCE_ENDPOINT_REJECTED');
    return url;
}
function clock(now: () => string): { text: string; ms: number } {
    const text = parse(time, now(), 'NATIVE_KEY_EVIDENCE_CLOCK_REJECTED');
    const ms = Date.parse(text);
    return { text: new Date(ms).toISOString(), ms };
}
function freeze<T>(value: T): T {
    if (value !== null && typeof value === 'object') {
        for (const child of Object.values(value)) freeze(child);
        Object.freeze(value);
    }
    return value;
}
function candidate(input: unknown, binding: RuntimeBinding, now: number) {
    // Exact JSON and size check before cloning: no accessors, classes, lossy numbers or non-JSON data.
    let detached: unknown;
    try {
        normalizedDigest(input);
        const json = JSON.stringify(input);
        if (Buffer.byteLength(json) > JSON_LIMIT) throw new Error();
        detached = JSON.parse(json);
    } catch { throw new Error('NATIVE_KEY_EVIDENCE_CANDIDATE_REJECTED'); }
    const result = parse(candidateSchema, detached, 'NATIVE_KEY_EVIDENCE_CANDIDATE_REJECTED');
    const p = result.payload, issued = Date.parse(result.issued_at), expires = Date.parse(result.expires_at);
    const pages = p.source_pages, total = pages[0]!.total, count = Math.ceil(total / 100);
    if (result.environment !== binding.environment || result.instance !== binding.instance || result.epoch !== binding.epoch ||
        issued > now || now - issued > 300000 || expires <= now || expires <= issued || expires - issued > 300000 ||
        p.operation_id !== result.subject_id || p.dispatch_id !== result.subject_id || p.observed_at !== result.issued_at ||
        pages.length !== count || !pages.every((page, index) => page.page === index + 1 && page.pages === count && page.total === total) ||
        result.source_ref !== 'native-response-sha256:' + pages.at(-1)!.response_digest.slice(7))
        throw new Error('NATIVE_KEY_EVIDENCE_CANDIDATE_SCOPE_REJECTED');
    return freeze(result);
}
async function boundedJSON(response: Response): Promise<unknown> {
    if (!response.ok || response.redirected) throw new Error('NATIVE_KEY_EVIDENCE_HTTP_REJECTED');
    const length = response.headers.get('content-length');
    if (length !== null && (!/^[0-9]{1,16}$/.test(length) || BigInt(length) > BigInt(JSON_LIMIT)))
        throw new Error('NATIVE_KEY_EVIDENCE_JSON_LIMIT');
    if (!response.body) throw new Error('NATIVE_KEY_EVIDENCE_EMPTY_RESPONSE');
    const reader = response.body.getReader(), bytes = Buffer.allocUnsafe(JSON_LIMIT);
    let size = 0;
    try {
        for (;;) {
            const part = await reader.read();
            if (part.done) break;
            if (size + part.value.byteLength > JSON_LIMIT) {
                await reader.cancel();
                throw new Error('NATIVE_KEY_EVIDENCE_JSON_LIMIT');
            }
            bytes.set(part.value, size);
            size += part.value.byteLength;
        }
        return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)));
    } catch { throw new Error('NATIVE_KEY_EVIDENCE_JSON_REJECTED'); }
    finally { reader.releaseLock(); }
}

/** Public-key-only client for a separately deployed source attestor and original-receipt registry. */
export async function createNativeKeyEvidenceRuntime(
    env: NodeJS.ProcessEnv,
    binding: RuntimeBinding,
    options: { fetcher?: NativeFetch; now?: () => string } = {},
): Promise<NativeKeyEvidencePort | undefined> {
    if (Object.keys(env).some(name => /^NATIVE_KEY_.*(?:PRIVATE_KEY|SIGNING_KEY)/i.test(name)))
        throw new Error('NATIVE_KEY_EVIDENCE_SIGNING_KEY_FORBIDDEN');
    const file = env['NATIVE_KEY_EVIDENCE_CONFIG'];
    if (file === undefined) return undefined;
    let loaded: unknown;
    try { loaded = await readBoundedNativeJSON(file); }
    catch { throw new Error('NATIVE_KEY_EVIDENCE_CONFIG_FILE_REJECTED'); }
    const config = parse(configSchema, loaded, 'NATIVE_KEY_EVIDENCE_CONFIG_REJECTED');
    const bound = parse(runtimeBindingSchema, binding, 'NATIVE_KEY_EVIDENCE_BINDING_REJECTED');
    if (bound.profile !== 'bff' || canonicalNativeJSON(config.binding) !== canonicalNativeJSON(bound))
        throw new Error('NATIVE_KEY_EVIDENCE_BINDING_REJECTED');
    const detachedBinding = freeze(structuredClone(bound));
    const attestor = fixedEndpoint(config.attestor_endpoint, '/native-evidence/readback');
    const registry = fixedEndpoint(config.registry_endpoint, '/evidence-receipt');
    const capabilities = new URL('/native-evidence/capabilities', attestor);
    const attestorToken = env['NATIVE_KEY_ATTESTOR_TOKEN'], registryToken = env['NATIVE_KEY_REGISTRY_TOKEN'];
    if (!attestorToken || !registryToken || [attestorToken, registryToken].some(v => v.length > 8192 || !/^[!-~]+$/.test(v)))
        throw new Error('NATIVE_KEY_EVIDENCE_CREDENTIALS_REQUIRED');
    const now = options.now ?? (() => new Date().toISOString()), fetcher = options.fetcher ?? globalThis.fetch;
    const keyIds = new Set<string>(), keyDigests = new Set<string>();
    const authorities: RawReceiptAuthority[] = config.authorities.map(a => {
        // createPublicKey can accept private PEM; require a public-only input at this boundary.
        if (!/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\s*$/.test(a.public_key))
            throw new Error('NATIVE_KEY_EVIDENCE_PUBLIC_KEY_REJECTED');
        let key: ReturnType<typeof createPublicKey>;
        try { key = createPublicKey(a.public_key); }
        catch { throw new Error('NATIVE_KEY_EVIDENCE_PUBLIC_KEY_REJECTED'); }
        const fingerprint = key.export({ format: 'der', type: 'spki' }).toString('base64');
        if (key.asymmetricKeyType !== 'ed25519' || keyIds.has(a.key_id) || keyDigests.has(fingerprint))
            throw new Error('NATIVE_KEY_EVIDENCE_AUTHORITY_REJECTED');
        keyIds.add(a.key_id); keyDigests.add(fingerprint);
        if (Date.parse(a.valid_until) <= clock(now).ms) throw new Error('NATIVE_KEY_EVIDENCE_AUTHORITY_EXPIRED');
        return { keyId: a.key_id, issuer: a.issuer, environment: detachedBinding.environment,
            publicKey: key, method: 'native_http_verifier', allowedKinds: [KIND], validUntil: new Date(Date.parse(a.valid_until)).toISOString() };
    });
    const post = async (url: URL, token: string, value: unknown): Promise<unknown> => {
        const body = JSON.stringify(value);
        if (Buffer.byteLength(body) > JSON_LIMIT) throw new Error('NATIVE_KEY_EVIDENCE_REQUEST_LIMIT');
        const response = await fetcher(new URL(url), {
            method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body,
            redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        return boundedJSON(response);
    };
    // The shared persistence port owns the original-byte wire contract; this adapter bounds its ACK and disables ambient cookies.
    const registryFetch: typeof fetch = async (url, init) => {
        if (String(url) !== registry.href || init?.method !== 'POST' || typeof init.body !== 'string' ||
            Buffer.byteLength(init.body) > JSON_LIMIT) throw new Error('NATIVE_KEY_EVIDENCE_REGISTRY_REQUEST_REJECTED');
        const response = await fetcher(new URL(registry), {
            ...init, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const ack = parse(ackSchema, await boundedJSON(response), 'NATIVE_KEY_EVIDENCE_ACK_REJECTED');
        return new Response(JSON.stringify(ack), { status: response.status });
    };
    const persistence = createSourceEvidenceHttpPort({ endpoint: registry.href, environment: detachedBinding.environment,
        capabilityKinds: [KIND], authorization: async () => registryToken, fetch: registryFetch });
    const preflight = async (): Promise<void> => {
        const challenge = randomUUID();
        const receipt = parse(readinessSchema, await post(capabilities, attestorToken, {
            schema_version: 'anygrok.native-source-readiness.v1', challenge, binding: detachedBinding,
            required_kinds: [KIND], required_strategy: STRATEGY, registry_endpoint: registry.href,
        }), 'NATIVE_KEY_EVIDENCE_READINESS_REJECTED');
        const { signature, ...payload } = receipt, at = clock(now).ms;
        const issued = Date.parse(receipt.issued_at), expires = Date.parse(receipt.expires_at);
        const authority = authorities.find(a => a.keyId === receipt.key_id);
        if (!authority || Date.parse(authority.validUntil) <= at || receipt.challenge !== challenge ||
            canonicalNativeJSON(receipt.binding) !== canonicalNativeJSON(detachedBinding) || receipt.registry_endpoint !== registry.href ||
            issued > at || at - issued > 60000 || expires <= at || expires <= issued || expires - issued > 60000 ||
            expires > Date.parse(authority.validUntil)) throw new Error('NATIVE_KEY_EVIDENCE_READINESS_SCOPE_REJECTED');
        const sig = Buffer.from(signature, 'base64url');
        if (sig.byteLength !== 64 || sig.toString('base64url') !== signature ||
            !verify(null, Buffer.from(canonicalNativeJSON(payload)), authority.publicKey, sig))
            throw new Error('NATIVE_KEY_EVIDENCE_READINESS_SIGNATURE_REJECTED');
    };
    return Object.freeze({ binding: detachedBinding, supportsCreate: false as const, preflight,
        async attest(input: EvidenceInput): Promise<TrustedNormalizedEvidence> {
            // Reject kind/scope before any HTTP, but never accept a receipt without a new readiness challenge.
            const expected = candidate(input, detachedBinding, clock(now).ms);
            await preflight();
            candidate(expected, detachedBinding, clock(now).ms);
            const observation = { kind: 'native_http_readback', operationId: expected.subject_id,
                dispatchId: expected.payload.dispatch_id, commandDigest: expected.target_digest,
                sourceRef: expected.source_ref, observedAt: expected.issued_at, rawFacts: {}, sourceEvidenceIds: [] };
            const result = parse(replySchema, await post(attestor, attestorToken, {
                schema_version: 'anygrok.native-independent-readback.v1', binding: detachedBinding, verification_strategy: STRATEGY,
                expected_receipt: expected, observed_source: { ...observation, observation_digest: 'sha256:' + nativeConfigDigest(observation) },
            }), 'NATIVE_KEY_EVIDENCE_RECEIPT_REJECTED');
            const raw = Buffer.from(result.raw_body_base64, 'base64');
            if (!raw.byteLength || raw.byteLength > RAW_LIMIT || raw.toString('base64') !== result.raw_body_base64)
                throw new Error('NATIVE_KEY_EVIDENCE_RAW_REJECTED');
            const verified = verifyRawEvidenceReceipt(raw, result.signature, detachedBinding.environment, authorities, clock(now).text);
            const at = clock(now).ms;
            candidate(expected, detachedBinding, at);
            if (verified.kind !== expected.kind || verified.subjectId !== expected.subject_id || verified.environment !== expected.environment ||
                verified.instance !== expected.instance || verified.epoch !== expected.epoch || verified.targetDigest !== expected.target_digest ||
                verified.sourceRef !== expected.source_ref || verified.issuedAt !== expected.issued_at || verified.expiresAt !== expected.expires_at ||
                verified.payloadDigest !== normalizedDigest(expected.payload) || canonicalNativeJSON(verified.payload) !== canonicalNativeJSON(expected.payload))
                throw new Error('NATIVE_KEY_EVIDENCE_RECEIPT_SCOPE_REJECTED');
            const ack = await persistence.persistOriginalReceipt({ rawBody: raw, signature: result.signature });
            if (ack.evidenceId !== verified.id || ack.digest !== verified.payloadDigest)
                throw new Error('NATIVE_KEY_EVIDENCE_ACK_MISMATCH');
            candidate(expected, detachedBinding, clock(now).ms);
            verifyRawEvidenceReceipt(raw, result.signature, detachedBinding.environment, authorities, clock(now).text);
            return freeze(structuredClone(verified));
        },
    });
}
