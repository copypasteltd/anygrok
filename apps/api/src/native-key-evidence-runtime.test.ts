import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { normalizedDigest, verifyRawEvidenceReceipt, type RawReceiptAuthority } from '@anygrok/db';
import type { EvidenceInput } from '@anygrok/domain';
import { canonicalNativeJSON, nativeConfigDigest, type NativeFetch, type RuntimeBinding } from '@anygrok/sub2api-adapter';
import { createNativeKeyEvidenceRuntime } from './native-key-evidence-runtime.js';

type Wire = Record<string, any>; // Deliberately malformed protocol documents are test inputs only.
type Stage = 'readiness' | 'readback' | 'registry';
const NOW = '2026-12-02T12:00:00.000Z', UNTIL = '2026-12-02T12:05:00.000Z';
const KIND = 'native_key_readback', LIMIT = 2 * 1024 * 1024;
const dirs: string[] = [];
const seconds = (n: number) => new Date(Date.parse(NOW) + n * 1000).toISOString();
const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
let realFetch: { mock: { calls: unknown[][] } };
beforeEach(() => { realFetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('REAL_NETWORK_FORBIDDEN')); });
afterEach(async () => {
    expect(realFetch).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function fixture() {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'anygrok-key-http-')); dirs.push(dir);
    const keys = generateKeyPairSync('ed25519');
    const binding: RuntimeBinding = { environment: 'synthetic', instance: 'native-fixture', epoch: 'epoch-1',
        native_commit: 'a'.repeat(40), native_artifact_sha256: 'b'.repeat(64), config_sha256: 'c'.repeat(64),
        adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1', profile: 'bff' };
    const config: Wire = { schema_version: 'anygrok.native-key-evidence.v1', binding: structuredClone(binding),
        attestor_endpoint: 'https://attestor.synthetic.invalid/native-evidence/readback',
        registry_endpoint: 'https://registry.synthetic.invalid/evidence-receipt',
        authorities: [{ key_id: 'source-1', issuer: 'independent-fixture-source',
            public_key: keys.publicKey.export({ format: 'pem', type: 'spki' }).toString(),
            allowed_kinds: [KIND], valid_until: '2026-12-03T00:00:00.000Z' }] };
    const file = path.join(dir, 'key-evidence.json');
    const env: NodeJS.ProcessEnv = { NATIVE_KEY_EVIDENCE_CONFIG: file,
        NATIVE_KEY_ATTESTOR_TOKEN: 'SYNTHETIC_ONLY_NOT_VALID_2A14FBE898E2', NATIVE_KEY_REGISTRY_TOKEN: 'SYNTHETIC_ONLY_NOT_VALID_3523A1DD6C7A' };
    const operation = randomUUID(), sourceDigest = normalizedDigest('synthetic-original-page');
    const input: EvidenceInput = { evidence_id: randomUUID(), kind: KIND, subject_id: operation,
        target_digest: normalizedDigest('original-intent'), environment: binding.environment, instance: binding.instance,
        epoch: binding.epoch, issued_at: NOW, expires_at: UNTIL, source_ref: 'native-response-sha256:' + sourceDigest.slice(7),
        payload: { operation_id: operation, consumer_id: randomUUID(), native_user_id: '12', native_key_id: '88', group_id: '201',
            name: 'synthetic-key-name', prefix: '[redacted]', status: 'active', expires_at: null, ip_allowlist: [],
            command_digest: normalizedDigest('original-fixed-plan'), dispatch_id: operation, observed_at: NOW,
            coverage: 'complete', source_pages: [{ page: 1, pages: 1, total: 1, response_digest: sourceDigest }] } };
    let at = NOW, raw = Buffer.alloc(0), signature = '';
    const events: Stage[] = [], requests: { stage: Stage; body: Wire; init: RequestInit }[] = [];
    const controls: {
        ready: (p: Wire) => void; receipt: (p: Wire) => void; wrapped: (p: Wire) => void; ack: (p: Wire) => void;
        readyKey: KeyObject; receiptKey: KeyObject; onRequest: (stage: Stage) => void;
        override: (stage: Stage) => Response | undefined;
    } = { ready: () => {}, receipt: () => {}, wrapped: () => {}, ack: () => {}, readyKey: keys.privateKey,
        receiptKey: keys.privateKey, onRequest: () => {}, override: () => undefined };
    const authorities = (): RawReceiptAuthority[] => config.authorities.map((a: Wire) => ({ keyId: a.key_id,
        issuer: a.issuer, environment: binding.environment, publicKey: a.public_key, method: 'native_http_verifier',
        allowedKinds: a.allowed_kinds, validUntil: a.valid_until }));
    const fetcher = vi.fn<NativeFetch>(async (url, init = {}) => {
        const u = new URL(String(url));
        expect(u.protocol).toBe('https:'); expect(init.method).toBe('POST');
        expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store' });
        expect(init.signal).toBeInstanceOf(AbortSignal);
        expect(Buffer.byteLength(String(init.body))).toBeLessThanOrEqual(LIMIT);
        const body = JSON.parse(String(init.body)) as Wire;
        const stage: Stage = u.href === config.registry_endpoint ? 'registry' :
            u.href === config.attestor_endpoint ? 'readback' :
                u.href === 'https://attestor.synthetic.invalid/native-evidence/capabilities' ? 'readiness' :
                    (() => { throw new Error('UNEXPECTED_ENDPOINT'); })();
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' +
            (stage === 'registry' ? env.NATIVE_KEY_REGISTRY_TOKEN : env.NATIVE_KEY_ATTESTOR_TOKEN));
        events.push(stage); requests.push({ stage, body, init }); controls.onRequest(stage);
        const override = controls.override(stage); if (override) return override;
        if (stage === 'readiness') {
            expect(body).toMatchObject({ schema_version: 'anygrok.native-source-readiness.v1', required_kinds: [KIND],
                required_strategy: 'independent-native-http-readback-v1', registry_endpoint: config.registry_endpoint });
            const ready: Wire = { schema_version: 'anygrok.native-source-capabilities.v1', challenge: body.challenge,
                binding: body.binding, profile: 'bff', strategy: 'independent-native-http-readback-v1',
                registry_endpoint: config.registry_endpoint, registry_status: 'ready', kinds: [KIND],
                issued_at: at, expires_at: new Date(Date.parse(at) + 60000).toISOString(), key_id: 'source-1' };
            controls.ready(ready);
            return reply({ ...ready, signature: sign(null, Buffer.from(canonicalNativeJSON(ready)), controls.readyKey).toString('base64url') });
        }
        if (stage === 'readback') {
            expect(body.schema_version).toBe('anygrok.native-independent-readback.v1');
            expect(body.verification_strategy).toBe('independent-native-http-readback-v1');
            const expected = body.expected_receipt;
            const observation = { kind: 'native_http_readback', operationId: expected.subject_id,
                dispatchId: expected.payload.dispatch_id, commandDigest: expected.target_digest, sourceRef: expected.source_ref,
                observedAt: expected.issued_at, rawFacts: {}, sourceEvidenceIds: [] };
            expect(body.observed_source).toEqual({ ...observation, observation_digest: 'sha256:' + nativeConfigDigest(observation) });
            const receipt: Wire = { schema_version: 'anygrok.evidence-receipt.v1', event_id: 'fixed-original-event', key_id: 'source-1',
                kind: expected.kind, subject_id: expected.subject_id, target_digest: expected.target_digest, payload: expected.payload,
                environment: expected.environment, instance: expected.instance, epoch: expected.epoch,
                issued_at: expected.issued_at, expires_at: expected.expires_at, source_ref: expected.source_ref };
            controls.receipt(receipt);
            // Non-canonical whitespace is deliberate: the client must verify and persist these exact bytes.
            raw = Buffer.from(JSON.stringify(receipt, null, 2) + '\n');
            signature = sign(null, raw, controls.receiptKey).toString('base64url');
            const wrapped: Wire = { raw_body_base64: raw.toString('base64'), signature }; controls.wrapped(wrapped);
            return reply(wrapped);
        }
        expect(body.raw_body_base64).toBe(raw.toString('base64')); expect(body.signature).toBe(signature);
        const e = verifyRawEvidenceReceipt(Buffer.from(body.raw_body_base64, 'base64'), body.signature,
            binding.environment, authorities(), at);
        const ack: Wire = { evidence_id: e.id, digest: e.payloadDigest }; controls.ack(ack);
        return reply(ack, 201);
    });
    const save = () => writeFile(file, JSON.stringify(config));
    await save();
    const create = () => createNativeKeyEvidenceRuntime(env, binding, { fetcher, now: () => at });
    return { dir, file, keys, binding, config, env, input, events, requests, controls, fetcher, save, create,
        setNow: (value: string) => { at = value; }, raw: () => raw, signature: () => signature };
}

describe('BFF independent native Key evidence HTTP transport (synthetic, no real network)', () => {
    it('verifies original bytes and persists them before returning a stable, deeply frozen receipt', async () => {
        const f = await fixture(), before = structuredClone(f.input), port = (await f.create())!;
        expect(f.events).toEqual([]); expect(port.supportsCreate).toBe(false);
        const e = await port.attest(f.input);
        expect(f.events).toEqual(['readiness', 'readback', 'registry']);
        expect(e).toMatchObject({ kind: KIND, subjectId: f.input.subject_id, payloadDigest: normalizedDigest(f.input.payload),
            rawDigest: 'sha256:' + createHash('sha256').update(f.raw()).digest('hex'), issuer: 'independent-fixture-source',
            method: 'native_http_verifier', revokedAt: null, eventId: 'fixed-original-event' });
        expect(e.id).not.toBe(f.input.evidence_id); expect(f.input).toEqual(before);
        expect(Object.isFrozen(port)).toBe(true); expect(Object.isFrozen(port.binding)).toBe(true);
        expect(Object.isFrozen(e)).toBe(true); expect(Object.isFrozen(e.payload)).toBe(true);
        expect(Object.isFrozen(e.payload.source_pages)).toBe(true);
        expect(() => { (e.payload.source_pages as Wire[])[0]!.total = 5; }).toThrow();
        const again = await port.attest({ ...f.input, evidence_id: randomUUID() });
        expect(again.id).toBe(e.id); expect(again.rawDigest).toBe(e.rawDigest);
    });
    it('uses a new unpredictable exact readiness challenge every time, including attest', async () => {
        const f = await fixture(), port = (await f.create())!;
        await port.preflight(); await port.preflight(); await port.attest(f.input);
        const ready = f.requests.filter(r => r.stage === 'readiness');
        expect(ready).toHaveLength(3); expect(new Set(ready.map(r => r.body.challenge)).size).toBe(3);
        expect(ready.every(r => /^[a-f0-9-]{36}$/.test(r.body.challenge))).toBe(true);
    });
    it('is optional only when config is absent, never when empty or missing on disk', async () => {
        const f = await fixture();
        await expect(createNativeKeyEvidenceRuntime({}, f.binding, { fetcher: f.fetcher })).resolves.toBeUndefined();
        for (const file of ['', path.join(f.dir, 'absent.json')]) {
            f.env.NATIVE_KEY_EVIDENCE_CONFIG = file; await expect(f.create()).rejects.toThrow('CONFIG_FILE');
        }
        expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('rejects relative, directory, oversized and malformed configuration files before HTTP', async () => {
        const f = await fixture();
        for (const file of ['relative.json', f.dir]) {
            f.env.NATIVE_KEY_EVIDENCE_CONFIG = file; await expect(f.create()).rejects.toThrow('CONFIG_FILE');
        }
        f.env.NATIVE_KEY_EVIDENCE_CONFIG = f.file;
        for (const content of ['x'.repeat(262145), '{invalid']) {
            await writeFile(f.file, content); await expect(f.create()).rejects.toThrow('CONFIG_FILE');
        }
        expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('enforces strict config and nested schemas with only the readback capability', async () => {
        const f = await fixture(), original = structuredClone(f.config);
        const patches: ((c: Wire) => void)[] = [c => { c.extra = true; }, c => { c.binding.extra = true; },
            c => { c.authorities[0].extra = true; }, c => { c.allowed_kinds = [KIND]; },
            c => { c.authorities[0].allowed_kinds = [KIND, KIND]; }, c => { c.authorities[0].allowed_kinds = ['native_key_create_receipt']; },
            c => { c.schema_version = 'wrong'; }, c => { c.authorities = []; }];
        for (const patch of patches) {
            Object.assign(f.config, structuredClone(original)); patch(f.config); await f.save();
            await expect(f.create()).rejects.toThrow('CONFIG_REJECTED');
            for (const k of Object.keys(f.config)) if (!(k in original)) delete f.config[k];
        }
        expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('requires exact full runtime binding and the BFF profile', async () => {
        const f = await fixture(), original = structuredClone(f.config.binding);
        for (const field of ['environment', 'instance', 'epoch', 'native_commit', 'native_artifact_sha256', 'config_sha256', 'profile']) {
            f.config.binding = { ...original, [field]: field.endsWith('sha256') ? 'd'.repeat(64) :
                field === 'native_commit' ? 'd'.repeat(40) : field === 'profile' ? 'read' : 'changed' };
            await f.save(); await expect(f.create()).rejects.toThrow('BINDING');
        }
        f.binding.profile = 'read'; f.config.binding = structuredClone(f.binding); await f.save();
        await expect(f.create()).rejects.toThrow('BINDING'); expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('allows only the two configured fixed HTTPS paths without credentials, query or fragment', async () => {
        const f = await fixture();
        for (const field of ['attestor_endpoint', 'registry_endpoint']) {
            const original = f.config[field] as string;
            const bad = [original.replace('https:', 'http:'), original.replace('https://', 'https://u:p@'),
                original + '?token=x', original + '#fragment', original + '?', original + '#', original + '/',
                original.replace(/\/[^/]+$/, '/different'), original.replace('/native-evidence/', '/native-evidence%2f')];
            for (const url of new Set(bad.filter(v => v !== original))) {
                f.config[field] = url; await f.save(); await expect(f.create()).rejects.toThrow('ENDPOINT');
            }
            f.config[field] = original;
        }
        expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('requires separate bounded nonempty token values without control characters', async () => {
        const f = await fixture();
        for (const field of ['NATIVE_KEY_ATTESTOR_TOKEN', 'NATIVE_KEY_REGISTRY_TOKEN']) {
            const original = f.env[field]!;
            for (const value of [undefined, '', 'bad\r\ntoken', 'space token', 'é', 'x'.repeat(8193)]) {
                if (value === undefined) delete f.env[field]; else f.env[field] = value;
                await expect(f.create()).rejects.toThrow('CREDENTIALS');
            }
            f.env[field] = original;
        }
        expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('rejects all matching private/signing env names even when config is absent', async () => {
        const f = await fixture();
        for (const key of ['NATIVE_KEY_PRIVATE_KEY', 'NATIVE_KEY_SOURCE_SIGNING_KEY', 'NATIVE_KEY_EVIDENCE_PRIVATE_KEY_PATH', 'native_key_source_signing_key']) {
            await expect(createNativeKeyEvidenceRuntime({ ...f.env, [key]: 'forbidden' }, f.binding)).rejects.toThrow('SIGNING_KEY_FORBIDDEN');
            await expect(createNativeKeyEvidenceRuntime({ [key]: '' }, f.binding)).rejects.toThrow('SIGNING_KEY_FORBIDDEN');
        }
        expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('rejects duplicate authority IDs/public keys, expired authorities, private PEM and non-Ed25519 keys', async () => {
        const f = await fixture(), original = structuredClone(f.config.authorities[0]);
        const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
        const cases = [[original, { ...original }], [original, { ...original, key_id: 'alias' }],
            [{ ...original, valid_until: NOW }], [{ ...original, valid_until: 'invalid' }],
            [{ ...original, public_key: f.keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }],
            [{ ...original, public_key: ec.publicKey.export({ type: 'spki', format: 'pem' }).toString() }]];
        for (const authorities of cases) {
            f.config.authorities = authorities; await f.save(); await expect(f.create()).rejects.toThrow();
        }
        expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('rejects unknown readiness properties, duplicate/widened kinds and missing signed fields', async () => {
        const f = await fixture(), port = (await f.create())!;
        const patches: ((p: Wire) => void)[] = [p => { p.key_source = { original_create_capture: 'supported' }; },
            p => { p.extra = true; }, p => { p.kinds = [KIND, KIND]; }, p => { p.kinds = ['native_key_mapping']; },
            p => { p.kinds = [KIND, 'native_key_create_receipt']; }, p => { delete p.registry_status; }];
        for (const patch of patches) { f.controls.ready = patch; await expect(port.attest(f.input)).rejects.toThrow('READINESS'); }
        expect(f.events.every(e => e === 'readiness')).toBe(true);
    });
    it('checks every readiness namespace, endpoint, strategy, profile and challenge scope', async () => {
        const f = await fixture(), port = (await f.create())!;
        const patches: ((p: Wire) => void)[] = [p => { p.challenge = randomUUID(); },
            p => { p.binding.epoch = 'changed'; }, p => { p.binding.native_commit = 'd'.repeat(40); },
            p => { p.profile = 'read'; }, p => { p.registry_endpoint += '?redirect=x'; },
            p => { p.registry_status = 'unknown'; }, p => { p.strategy = 'self-signed-facts'; }, p => { p.key_id = 'unknown'; }];
        for (const patch of patches) { f.controls.ready = patch; await expect(port.attest(f.input)).rejects.toThrow('READINESS'); }
        expect(f.events.every(e => e === 'readiness')).toBe(true);
    });
    it('enforces readiness freshness, positive lifetime and the exact 60-second TTL ceiling', async () => {
        const f = await fixture(), port = (await f.create())!;
        const patches: ((p: Wire) => void)[] = [p => { p.issued_at = seconds(1); }, p => { p.expires_at = NOW; },
            p => { p.issued_at = seconds(-61); p.expires_at = seconds(-1); }, p => { p.expires_at = seconds(60.001); },
            p => { p.issued_at = NOW; p.expires_at = NOW; }, p => { p.issued_at = 'invalid'; }];
        for (const patch of patches) { f.controls.ready = patch; await expect(port.attest(f.input)).rejects.toThrow('READINESS'); }
        f.controls.ready = () => {}; await expect(port.preflight()).resolves.toBeUndefined();
        expect(f.events.every(e => e === 'readiness')).toBe(true);
    });
    it('verifies readiness only under the independently configured public signer and exact canonical payload', async () => {
        const f = await fixture(), port = (await f.create())!;
        f.controls.readyKey = generateKeyPairSync('ed25519').privateKey;
        await expect(port.preflight()).rejects.toThrow('READINESS_SIGNATURE');
        f.controls.readyKey = f.keys.privateKey;
        f.controls.override = stage => stage === 'readiness' ? reply({ schema_version: 'anygrok.native-source-capabilities.v1',
            challenge: f.requests.at(-1)!.body.challenge, binding: f.binding, profile: 'bff', strategy: 'independent-native-http-readback-v1',
            registry_endpoint: f.config.registry_endpoint, registry_status: 'ready', kinds: [KIND], issued_at: NOW,
            expires_at: seconds(60), key_id: 'source-1', signature: 'a'.repeat(86) }) : undefined;
        await expect(port.preflight()).rejects.toThrow('READINESS_SIGNATURE');
        expect(f.events).toEqual(['readiness', 'readiness']);
    });
    it('rejects unsupported create/mapping/financial kinds and malformed candidate scope before HTTP', async () => {
        const f = await fixture(), port = (await f.create())!;
        const patches: ((p: EvidenceInput) => void)[] = [p => { p.kind = 'native_key_create_receipt'; }, p => { p.kind = 'native_key_mapping'; },
            p => { p.kind = 'payment_receipt'; }, p => { p.environment = 'other'; }, p => { p.instance = 'other'; },
            p => { p.epoch = 'other'; }, p => { p.target_digest = 'invalid'; }, p => { p.simulation = true; },
            p => { p.payload.operation_id = randomUUID(); }, p => { p.payload.dispatch_id = randomUUID(); },
            p => { p.payload.observed_at = seconds(-1); }, p => { p.source_ref = 'unproven-source'; }];
        for (const patch of patches) { const input = structuredClone(f.input); patch(input); await expect(port.attest(input)).rejects.toThrow('CANDIDATE'); }
        expect(port.supportsCreate).toBe(false); expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('rejects invalid candidate timestamps and invalid clocks before HTTP', async () => {
        const f = await fixture(), port = (await f.create())!;
        for (const [issued, expires] of [['invalid', UNTIL], [NOW, 'invalid'], [seconds(1), UNTIL],
            [seconds(-301), seconds(1)], [NOW, NOW], [NOW, seconds(301)]]) {
            const input = structuredClone(f.input); input.issued_at = issued!; input.expires_at = expires!;
            input.payload.observed_at = issued!; await expect(port.attest(input)).rejects.toThrow('CANDIDATE');
        }
        f.setNow('invalid'); await expect(port.attest(f.input)).rejects.toThrow('CLOCK'); expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('requires complete contiguous source coverage, exact last source, and strict nonsecret payloads', async () => {
        const f = await fixture(), port = (await f.create())!;
        const patches: ((p: Wire) => void)[] = [p => { delete p.source_pages; }, p => { p.coverage = 'partial'; },
            p => { p.source_pages = []; }, p => { p.source_pages[0].page = 2; }, p => { p.source_pages[0].pages = 2; },
            p => { p.source_pages[0].total = 101; }, p => { p.source_pages.push({ ...p.source_pages[0] }); },
            p => { p.source_pages[0].response_digest = normalizedDigest('different-source'); }, p => { p.secret = 'must-not-forward'; },
            p => { p.command_digest = 'invalid'; }, p => { p.ip_allowlist = ['999.999.0.1']; }, p => { p.prefix = 'raw-key-not-masked'; },
            p => { p.source_pages[0].total = 1.5; }];
        for (const patch of patches) { const input = structuredClone(f.input); patch(input.payload); await expect(port.attest(input)).rejects.toThrow('CANDIDATE'); }
        expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('compares ALL original receipt facts and canonical payload against the candidate before registry', async () => {
        const f = await fixture(), port = (await f.create())!;
        const patches: ((p: Wire) => void)[] = [p => { p.kind = 'native_key_mapping'; }, p => { p.subject_id = randomUUID(); },
            p => { p.target_digest = normalizedDigest('changed'); }, p => { p.environment = 'other'; }, p => { p.instance = 'other'; },
            p => { p.epoch = 'other'; }, p => { delete p.instance; }, p => { delete p.epoch; },
            p => { p.source_ref = 'other'; }, p => { p.issued_at = seconds(-1); }, p => { p.expires_at = seconds(299); },
            p => { p.payload.native_key_id = '99'; }, p => { p.payload.source_pages[0].total = 2; }, p => { p.simulation = true; },
            p => { p.schema_version = 'wrong'; }, p => { p.extra = true; }];
        for (const patch of patches) { f.controls.receipt = patch; await expect(port.attest(f.input)).rejects.toThrow(); }
        expect(f.events.filter(e => e === 'registry')).toHaveLength(0);
        expect(f.events.filter(e => e === 'readback')).toHaveLength(patches.length);
    });
    it('rejects tampered bytes, unknown signer, noncanonical encodings and >1MiB raw receipts', async () => {
        const f = await fixture(), port = (await f.create())!;
        const patches: ((p: Wire) => void)[] = [p => { p.raw_body_base64 = Buffer.concat([f.raw(), Buffer.from(' ')]).toString('base64'); },
            p => { p.signature += '='; }, p => { p.signature = 'invalid'; }, p => { p.raw_body_base64 += '\n'; },
            p => { p.raw_body_base64 = Buffer.alloc(1048577, 32).toString('base64'); }, p => { p.extra = true; }];
        for (const patch of patches) { f.controls.wrapped = patch; await expect(port.attest(f.input)).rejects.toThrow(); }
        f.controls.wrapped = () => {}; f.controls.receiptKey = generateKeyPairSync('ed25519').privateKey;
        await expect(port.attest(f.input)).rejects.toThrow('SIGNATURE');
        f.controls.receiptKey = f.keys.privateKey; f.controls.receipt = p => { p.key_id = 'unknown'; };
        await expect(port.attest(f.input)).rejects.toThrow(); expect(f.events).not.toContain('registry');
    });
    it('bounds response JSON for readiness, raw receipt envelope and registry acknowledgement', async () => {
        const f = await fixture(), port = (await f.create())!;
        for (const stage of ['readiness', 'readback', 'registry'] as const) {
            const cases = [() => new Response('{}', { headers: { 'content-length': String(LIMIT + 1) } }),
                () => new Response('x'.repeat(LIMIT + 1)), () => new Response('{malformed'),
                () => new Response(Uint8Array.from([0xc0, 0x80])), () => new Response(null),
                () => new Response('{}', { status: 302 }), () => { const r = reply({}); Object.defineProperty(r, 'redirected', { value: true }); return r; }];
            for (const response of cases) {
                f.events.length = 0; f.controls.override = current => current === stage ? response() : undefined;
                await expect(port.attest(f.input)).rejects.toThrow();
                expect(f.events.filter(e => e === stage)).toHaveLength(1);
                expect(f.events.filter(e => e === 'registry')).toHaveLength(stage === 'registry' ? 1 : 0);
            }
        }
    });
    it('never retries HTTP failures, timeouts or transport exceptions at any boundary', async () => {
        const f = await fixture(), port = (await f.create())!;
        for (const stage of ['readiness', 'readback', 'registry'] as const) for (const mode of ['http', 'timeout', 'transport']) {
            f.events.length = 0;
            f.controls.override = current => {
                if (current !== stage) return undefined;
                if (mode === 'http') return new Response('', { status: 503 });
                throw mode === 'timeout' ? new DOMException('synthetic timeout', 'TimeoutError') : new Error('synthetic unavailable');
            };
            await expect(port.attest(f.input)).rejects.toThrow(); expect(f.events.filter(e => e === stage)).toHaveLength(1);
        }
    });
    it('requires the actual stable signed ID and payload digest in a strict registry ACK', async () => {
        const f = await fixture(), port = (await f.create())!;
        const patches: ((p: Wire) => void)[] = [p => { p.evidence_id = f.input.evidence_id; }, p => { p.evidence_id = randomUUID(); },
            p => { p.digest = normalizedDigest('different'); }, p => { delete p.digest; }, p => { p.evidence_id = 'not-uuid'; },
            p => { p.verified = true; }];
        for (const patch of patches) { f.controls.ack = patch; await expect(port.attest(f.input)).rejects.toThrow('ACK'); }
        expect(f.events.filter(e => e === 'registry')).toHaveLength(patches.length);
    });
    it('detaches caller inputs before awaits and rechecks time across every service boundary', async () => {
        const f = await fixture(), port = (await f.create())!, original = structuredClone(f.input);
        f.controls.onRequest = stage => { if (stage === 'readiness') f.input.payload.native_key_id = '999'; };
        const e = await port.attest(f.input); expect(e.payload.native_key_id).toBe(original.payload.native_key_id);
        Object.assign(f.input, original);
        for (const stage of ['readiness', 'readback', 'registry'] as const) {
            f.events.length = 0; f.setNow(NOW);
            f.controls.onRequest = current => { if (current === stage) f.setNow(seconds(301)); };
            await expect(port.attest(f.input)).rejects.toThrow();
            expect(f.events.filter(e => e === 'registry')).toHaveLength(stage === 'registry' ? 1 : 0);
        }
    });
    it('rechecks authority expiration after startup and after a superficially valid registry ACK', async () => {
        const f = await fixture(); f.config.authorities[0].valid_until = seconds(61); await f.save();
        const port = (await f.create())!;
        f.controls.onRequest = stage => { if (stage === 'registry') f.setNow(seconds(62)); };
        f.controls.override = stage => {
            if (stage !== 'registry') return undefined;
            const e = verifyRawEvidenceReceipt(f.raw(), f.signature(), 'synthetic', [{ keyId: 'source-1',
                issuer: 'independent-fixture-source', environment: 'synthetic', publicKey: f.keys.publicKey,
                method: 'native_http_verifier', allowedKinds: [KIND], validUntil: seconds(61) }], NOW);
            return reply({ evidence_id: e.id, digest: e.payloadDigest }, 201);
        };
        await expect(port.attest(f.input)).rejects.toThrow('AUTHORITY');
        f.events.length = 0; f.controls.onRequest = () => {}; f.controls.override = () => undefined;
        await expect(port.preflight()).rejects.toThrow('READINESS'); expect(f.events).toEqual(['readiness']);
    });
    it('supports explicit public-key rotation without exposing config or binding mutation', async () => {
        const f = await fixture(), next = generateKeyPairSync('ed25519');
        f.config.authorities.push({ ...f.config.authorities[0], key_id: 'source-2',
            public_key: next.publicKey.export({ type: 'spki', format: 'pem' }).toString() });
        await f.save(); const port = (await f.create())!;
        f.binding.epoch = 'mutated-by-caller';
        f.controls.receipt = p => { p.key_id = 'source-2'; }; f.controls.receiptKey = next.privateKey;
        const e = await port.attest(f.input); expect(port.binding.epoch).toBe('epoch-1'); expect(e.epoch).toBe('epoch-1');
        expect(port.supportsCreate).toBe(false); expect(f.events).toEqual(['readiness', 'readback', 'registry']);
    });
});
