import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {generateKeyPairSync, randomUUID, sign} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {normalizedDigest, verifyRawEvidenceReceipt, type RawReceiptAuthority} from '@anygrok/db';
import {canonicalNativeJSON, type NativeFetch, type RuntimeBinding} from '@anygrok/sub2api-adapter';
import {createNativeKeyCreateRuntime} from './native-key-create-runtime.js';

type Wire = Record<string, any>; // Deliberately invalid wire documents in tests only.
const dirs: string[] = [], NOW = '2026-12-02T12:00:00.000Z', KIND = 'native_key_create_receipt';
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {status});
let realFetch: {mock: {calls: unknown[][]}};
beforeEach(() => {realFetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('REAL_NETWORK_FORBIDDEN'));});
afterEach(async () => {expect(realFetch).not.toHaveBeenCalled(); vi.restoreAllMocks(); for (const dir of dirs.splice(0)) await rm(dir, {recursive: true, force: true});});
async function fixture() {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'anygrok-create-caller-port-')); dirs.push(dir);
    const keys = generateKeyPairSync('ed25519'), other = generateKeyPairSync('ed25519'), operationId = randomUUID();
    const binding: RuntimeBinding = {profile: 'bff', environment: 'synthetic', instance: 'caller-port-fixture', epoch: '1',
        native_commit: 'a'.repeat(40), native_artifact_sha256: 'b'.repeat(64), config_sha256: 'c'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1'};
    const config: Wire = {schema_version: 'anygrok.native-key-create-source.v1', binding,
        source_endpoint: 'https://source.synthetic.invalid/native-keys/create', registry_endpoint: 'https://registry.synthetic.invalid/evidence-receipt',
        authorities: [{key_id: 'create-1', issuer: 'independent-create-fixture', public_key: keys.publicKey.export({type: 'spki', format: 'pem'}).toString(),
            allowed_kinds: [KIND], valid_until: '2026-12-03T12:00:00.000Z'}]};
    const file = path.join(dir, 'source.json'), env: NodeJS.ProcessEnv = {NATIVE_KEY_CREATE_SOURCE_CONFIG: file,
        NATIVE_KEY_CREATE_SOURCE_TOKEN: 'SYNTHETIC_ONLY_NOT_VALID_2B85ABBA7B9F', NATIVE_KEY_REGISTRY_TOKEN: 'SYNTHETIC_ONLY_NOT_VALID_3523A1DD6C7A'};
    const receipt: Wire = {schema_version: 'anygrok.evidence-receipt.v1', event_id: 'original/' + operationId, key_id: 'create-1', kind: KIND,
        subject_id: operationId, target_digest: normalizedDigest('original-intent'), environment: binding.environment, instance: binding.instance, epoch: binding.epoch,
        payload: {operation_id: operationId, consumer_id: randomUUID(), native_user_id: '12', native_key_id: '88', group_id: '101', marker: 'agk_' + operationId.replaceAll('-', ''),
            command_digest: normalizedDigest('original-command'), dispatch_id: operationId}, issued_at: NOW, expires_at: '2026-12-03T12:00:00.000Z',
        source_ref: 'native-response-sha256:' + 'd'.repeat(64), simulation: false};
    let at = NOW, savedRaw = '', savedSignature = '';
    const events: string[] = [], persisted: Wire[] = [], rows = new Map<string, string>();
    const controls = {ready: (_v: Wire) => {}, receipt: (_v: Wire) => {}, wrapper: (_v: Wire) => {}, ack: (_v: Wire) => {},
        secretReceipt: (_v: Wire) => {}, readyKey: keys.privateKey, receiptKey: keys.privateKey, override: (_stage: string): Response | undefined => undefined, onRequest: (_stage: string) => {}};
    const authority = (): RawReceiptAuthority => ({keyId: 'create-1', issuer: 'independent-create-fixture', publicKey: keys.publicKey,
        environment: binding.environment, method: 'native_http_verifier', allowedKinds: config.authorities[0].allowed_kinds, validUntil: config.authorities[0].valid_until});
    const fetcher = vi.fn<NativeFetch>(async (url, init = {}) => {
        const u = new URL(String(url)), stage = u.pathname === '/source-evidence/ready' ? 'registry-ready' :
            u.pathname === '/native-keys/capabilities' ? 'capabilities' : u.pathname === '/native-keys/create' ? 'execute' :
            u.pathname === '/native-keys/original/' + operationId ? 'lookup' : u.pathname === '/native-keys/secret-ready' ? 'secret-ready' : u.pathname === '/native-keys/deliver' ? 'deliver' : u.pathname === '/evidence-receipt' ? 'registry' : (() => {throw Error('UNEXPECTED_ENDPOINT');})();
        expect(u.protocol).toBe('https:'); expect(init.redirect).toBe('error'); expect(init.credentials).toBe('omit'); expect(init.cache).toBe('no-store'); expect(init.signal).toBeInstanceOf(AbortSignal);
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + (stage.startsWith('registry') ? env.NATIVE_KEY_REGISTRY_TOKEN : env.NATIVE_KEY_CREATE_SOURCE_TOKEN));
        const body: Wire | undefined = init.body === undefined ? undefined : JSON.parse(String(init.body));
        expect(init.method).toBe(stage === 'lookup' || stage === 'registry-ready' ? 'GET' : 'POST');
        events.push(stage); controls.onRequest(stage); const override = controls.override(stage); if (override) return override;
        if (stage === 'registry-ready') return json({environment: binding.environment, capability_kinds: config.authorities[0].allowed_kinds, database: 'registry-readable', cash_effect: 'none'});
        if (stage === 'capabilities') {
            expect(Object.keys(body!)).toEqual(['challenge']);
            const value: Wire = {schema_version: 'anygrok.native-key-create-capabilities.v1', challenge: body!.challenge, binding, profile: 'bff', strategy: 'original-native-key-create-v1',
                registry_endpoint: config.registry_endpoint, registry_status: 'ready', kinds: config.authorities[0].allowed_kinds, issued_at: at, expires_at: new Date(Date.parse(at) + 60000).toISOString(), key_id: 'create-1'};
            controls.ready(value); return json({...value, signature: sign(null, Buffer.from(canonicalNativeJSON(value)), controls.readyKey).toString('base64url')});
        }
        if (stage === 'secret-ready' || stage === 'deliver') {
            expect(body).toEqual(stage === 'secret-ready' ? {create_operation_id: operationId} : {delivery_operation_id: operationId});
            const kind = stage === 'secret-ready' ? 'native_key_secret_ready' : 'native_key_secret_consumption';
            const scope = {create_operation_id: operationId, key_ref_id: randomUUID(), user_id: randomUUID(), consumer_id: receipt.payload.consumer_id, session_id: randomUUID(),
                native_user_id: '12', native_key_id: '88', native_namespace: {environment: binding.environment, instance: binding.instance, epoch: binding.epoch}};
            const value: Wire = {...receipt, event_id: kind + '/' + operationId, kind, issued_at: at,
                expires_at: new Date(Date.parse(at) + (stage === 'secret-ready' ? 120000 : 86400000)).toISOString(),
                payload: stage === 'secret-ready' ? {...scope, expires_at: new Date(Date.parse(at) + 120000).toISOString()} : {...scope, delivery_operation_id: operationId, intent_digest: receipt.target_digest, consumed_at: at},
                source_ref: (stage === 'secret-ready' ? 'native-key-secret-store-sha256:' : 'native-key-secret-consumption-sha256:') + 'e'.repeat(64)};
            controls.secretReceipt(value); savedRaw = Buffer.from(JSON.stringify(value, null, 2)).toString('base64'); savedSignature = sign(null, Buffer.from(savedRaw, 'base64'), controls.receiptKey).toString('base64url');
            const wrapped: Wire = {raw_body_base64: savedRaw, signature: savedSignature, ...(stage === 'deliver' ? {secret: 'synthetic-delivery-only-first-secret'} : {})}; controls.wrapper(wrapped); return json(wrapped);
        }
        if (stage === 'execute' || stage === 'lookup') {
            expect(body).toEqual(stage === 'execute' ? {operation_id: operationId} : undefined);
            const value: Wire = structuredClone(receipt); controls.receipt(value);
            savedRaw = Buffer.from(JSON.stringify(value, null, 2) + '\n').toString('base64');
            savedSignature = sign(null, Buffer.from(savedRaw, 'base64'), controls.receiptKey).toString('base64url');
            const wrapped: Wire = {raw_body_base64: savedRaw, signature: savedSignature}; controls.wrapper(wrapped); return json(wrapped);
        }
        expect(body).toEqual({raw_body_base64: savedRaw, signature: savedSignature}); persisted.push(body!);
        const raw = Buffer.from(body!.raw_body_base64, 'base64');
        const proof = verifyRawEvidenceReceipt(raw, body!.signature, binding.environment, [authority()], receipt.issued_at);
        if (Date.parse(at) - Date.parse(receipt.issued_at) > 300000 && rows.get(proof.id) !== body!.raw_body_base64) return json({}, 422);
        rows.set(proof.id, body!.raw_body_base64);
        const ack: Wire = {evidence_id: proof.id, digest: proof.payloadDigest}; controls.ack(ack); return json(ack, 201);
    });
    const save = async () => writeFile(file, JSON.stringify(config)); await save();
    const open = () => createNativeKeyCreateRuntime(env, binding, {fetcher, now: () => at});
    return {config, env, receipt, binding, controls, keys, other, operationId, events, persisted, rows, authority, save, open, fetcher, setTime: (value: string) => {at = value;}};
}
test('factory preflights current registry and signed source; ID-only create verifies and persists exact noncanonical bytes', async () => {
    const x = await fixture(), port = (await x.open())!;
    expect(x.events).toEqual(['registry-ready', 'capabilities']); expect(port.supportsCreate).toBe(true); expect(Object.isFrozen(port.binding)).toBe(true);
    const proof = await port.execute(x.operationId); expect(proof).toMatchObject({kind: KIND, subjectId: x.operationId, rawDigest: expect.stringMatching(/^sha256:/)});
    expect(x.events).toEqual(['registry-ready', 'capabilities', 'registry-ready', 'capabilities', 'execute', 'registry']); expect(x.persisted).toHaveLength(1);
    expect(Buffer.from(x.persisted[0]!.raw_body_base64, 'base64').toString()).toContain('\n'); expect(JSON.stringify(proof)).not.toMatch(/secret|private_key|Bearer/);
});
test('optional source is absent only when both config and source token are absent', async () => {
    const x = await fixture(); expect(await createNativeKeyCreateRuntime({}, x.binding)).toBeUndefined();
    await expect(createNativeKeyCreateRuntime({NATIVE_KEY_CREATE_SOURCE_TOKEN: 'partial'}, x.binding)).rejects.toThrow('CONFIG_REQUIRED');
});
test('config rejects private signing material, unknown fields, insecure or redirected endpoints before network', async () => {
    for (const mode of ['private-env', 'private-pem', 'unknown', 'http', 'query', 'fragment', 'path', 'same-token']) {
        const x = await fixture(); if (mode === 'private-env') x.env.NATIVE_KEY_CREATE_PRIVATE_KEY = 'forbidden';
        if (mode === 'private-pem') x.config.authorities[0].public_key = x.keys.privateKey.export({type: 'pkcs8', format: 'pem'}).toString();
        if (mode === 'unknown') x.config.secret_endpoint = 'https://forbidden.invalid'; if (mode === 'http') x.config.source_endpoint = x.config.source_endpoint.replace('https:', 'http:');
        if (mode === 'query') x.config.source_endpoint += '?override=1'; if (mode === 'fragment') x.config.source_endpoint += '#override'; if (mode === 'path') x.config.source_endpoint += '/';
        if (mode === 'same-token') x.env.NATIVE_KEY_CREATE_SOURCE_TOKEN = x.env.NATIVE_KEY_REGISTRY_TOKEN; await x.save();
        await expect(x.open(), mode).rejects.toThrow(); expect(x.fetcher, mode).not.toHaveBeenCalled();
    }
});
test('startup registry readiness must be actual current environment and create authority', async () => {
    for (const value of [{environment: 'other', capability_kinds: [KIND], database: 'registry-readable', cash_effect: 'none'},
        {environment: 'synthetic', capability_kinds: [], database: 'registry-readable', cash_effect: 'none'}, {environment: 'synthetic', capability_kinds: [KIND], database: 'registry-readable', cash_effect: 'write'}]) {
        const x = await fixture(); x.controls.override = stage => stage === 'registry-ready' ? json(value) : undefined; await expect(x.open()).rejects.toThrow(); expect(x.events).toEqual(['registry-ready']);
    }
});
test('signed readiness rejects challenge binding strategy kind and registry substitutions before create', async () => {
    for (const mode of ['challenge', 'binding', 'strategy', 'kind', 'registry', 'signer']) {
        const x = await fixture(); x.controls.ready = value => {if (mode === 'challenge') value.challenge = randomUUID(); if (mode === 'binding') value.binding = {...value.binding, epoch: 'other'};
            if (mode === 'strategy') value.strategy = 'generic-readback'; if (mode === 'kind') value.kinds = [KIND, 'guessed_future']; if (mode === 'registry') value.registry_endpoint = 'https://other.invalid/evidence-receipt';};
        if (mode === 'signer') x.controls.readyKey = x.other.privateKey; await expect(x.open(), mode).rejects.toThrow(); expect(x.events).not.toContain('execute');
    }
});
test('approved expanded kinds are accepted but this port exposes no secret endpoint', async () => {
    const x = await fixture(); x.controls.ready = value => {value.kinds = [KIND, 'native_key_secret_ready', 'native_key_secret_consumption'];}; const port = (await x.open())!;
    expect(Object.keys(port).sort()).toEqual(['authorities', 'binding', 'execute', 'lookupOriginal', 'preflight', 'prepareSecretReady', 'supportsCreate']);
    expect(port.secretDelivery).toBeUndefined(); expect(port.authorities[0]!.allowedKinds).toEqual([KIND]);
});
test('expired local authority or invalid operation yields zero further source calls', async () => {
    const x = await fixture(), port = (await x.open())!; x.events.length = 0;
    await expect(port.execute('../escape')).rejects.toThrow(); expect(x.events).toEqual([]);
    x.setTime('2026-12-03T12:00:00.000Z'); await expect(port.execute(x.operationId)).rejects.toThrow('AUTHORITY_EXPIRED'); expect(x.events).toEqual([]);
});
test('raw signature schema namespace original kind and exact8 payload are mandatory before registry persistence', async () => {
    for (const mode of ['signature', 'namespace', 'kind', 'subject', 'payload-extra', 'source-ref', 'time', 'base64', 'wrapper-secret']) {
        const x = await fixture(), port = (await x.open())!; x.controls.receipt = value => {
            if (mode === 'namespace') value.epoch = 'foreign'; if (mode === 'kind') value.kind = 'native_key_readback'; if (mode === 'subject') value.subject_id = randomUUID();
            if (mode === 'payload-extra') value.payload.secret = 'forbidden'; if (mode === 'source-ref') value.source_ref = 'bff-observed-marker'; if (mode === 'time') value.issued_at = '2026-12-02T12:00:01.000Z';};
        if (mode === 'signature') x.controls.receiptKey = x.other.privateKey;
        x.controls.wrapper = value => {if (mode === 'base64') value.raw_body_base64 += '='; if (mode === 'wrapper-secret') value.secret = 'forbidden';};
        await expect(port.execute(x.operationId), mode).rejects.toThrow(); expect(x.persisted, mode).toHaveLength(0);
    }
});
test('ACK must exactly equal stable signed evidence ID and payload digest', async () => {
    for (const mode of ['id', 'digest', 'extra']) {const x = await fixture(), port = (await x.open())!; x.controls.ack = value => {
        if (mode === 'id') value.evidence_id = randomUUID(); if (mode === 'digest') value.digest = normalizedDigest('wrong'); if (mode === 'extra') value.secret = 'forbidden';};
        await expect(port.execute(x.operationId), mode).rejects.toThrow();}
});
test('unknown is exact scoped sanitized409 and lookup never POSTs create', async () => {
    const x = await fixture(), port = (await x.open())!;
    x.controls.override = stage => ['execute', 'lookup'].includes(stage) ? json({status: 'result_unknown', operation_id: x.operationId, hold: true, code: 'KEY_CREATE_RESULT_UNKNOWN'}, 409) : undefined;
    expect(await port.execute(x.operationId)).toBeUndefined(); expect(await port.lookupOriginal(x.operationId)).toBeUndefined(); expect(x.events.filter(v => v === 'execute')).toHaveLength(1); expect(x.events.filter(v => v === 'lookup')).toHaveLength(1);
    x.controls.override = stage => stage === 'lookup' ? json({status: 'result_unknown', operation_id: randomUUID(), hold: true, code: 'KEY_CREATE_RESULT_UNKNOWN'}, 409) : undefined;
    await expect(port.lookupOriginal(x.operationId)).rejects.toThrow();
});
test('historical lookup requires current exact immutable registry ACK, never self-authorized freshness renewal', async () => {
    const x = await fixture(), port = (await x.open())!, original = await port.execute(x.operationId); x.setTime('2026-12-02T12:06:00.000Z');
    expect(await port.lookupOriginal(x.operationId)).toEqual(original); await expect(port.execute(x.operationId)).rejects.toThrow();
    x.rows.clear(); await expect(port.lookupOriginal(x.operationId)).rejects.toThrow(); expect(x.events.filter(v => v === 'execute')).toHaveLength(2);
});
test('oversized redirected and malformed service responses never reach registry', async () => {
    for (const mode of ['length', 'body', 'redirect', 'json']) {const x = await fixture(), port = (await x.open())!;
        x.controls.override = stage => {if (stage !== 'execute') return undefined; if (mode === 'length') return new Response('{}', {headers: {'content-length': String(2 * 1024 * 1024 + 1)}});
            if (mode === 'body') return new Response('x'.repeat(2 * 1024 * 1024 + 1)); if (mode === 'json') return new Response('{'); const response = json({}); Object.defineProperty(response, 'redirected', {value: true}); return response;};
        await expect(port.execute(x.operationId), mode).rejects.toThrow(); expect(x.persisted).toHaveLength(0);}
});

async function secrets() {const x = await fixture(); x.config.authorities[0].allowed_kinds = [KIND, 'native_key_secret_ready', 'native_key_secret_consumption']; await x.save(); return x;}
test('explicit public authority kinds enable secret-ready and delivery with exact ID-only fixed endpoints', async () => {
    const x = await secrets(), port = (await x.open())!; expect(port.secretDelivery).toBeDefined(); expect(port.authorities[0]!.allowedKinds).toEqual(x.config.authorities[0].allowed_kinds);
    const ready = await port.prepareSecretReady(x.operationId); expect(ready).toMatchObject({kind: 'native_key_secret_ready', subjectId: x.operationId});
    expect(x.persisted).toHaveLength(1); const delivered = await port.secretDelivery!.deliver({delivery_operation_id: x.operationId});
    expect(delivered).toEqual({secret: 'synthetic-delivery-only-first-secret', receipt: {raw_body_base64: expect.any(String), signature: expect.any(String)}});
    const saved = await port.secretDelivery!.persistReceipt(delivered!.receipt); expect(saved).toMatchObject({kind: 'native_key_secret_consumption', subjectId: x.operationId}); expect(x.persisted).toHaveLength(2);
    expect(x.events).toContain('secret-ready'); expect(x.events).toContain('deliver'); expect(x.events).not.toContain('execute'); expect(JSON.stringify(x.persisted)).not.toContain('synthetic-delivery-only-first-secret');
});
test('secret source preflight requires all3 local authority source capabilities and independent registry kinds', async () => {
    for (const mode of ['capabilities', 'registry']) {const x = await secrets(); if (mode === 'capabilities') x.controls.ready = value => {value.kinds = [KIND];};
        else x.controls.override = stage => stage === 'registry-ready' ? json({environment: 'synthetic', capability_kinds: [KIND], database: 'registry-readable', cash_effect: 'none'}) : undefined;
        await expect(x.open(), mode).rejects.toThrow(); expect(x.events).not.toContain('secret-ready'); expect(x.events).not.toContain('deliver');}
});
test('secret-ready and consumption reject signed namespace wrongkind target time and extra payload facts', async () => {
    for (const mode of ['namespace', 'kind', 'target', 'expired', 'payload-extra', 'source']) {const x = await secrets(), port = (await x.open())!;
        x.controls.secretReceipt = value => {if (mode === 'namespace') value.payload.native_namespace.epoch = 'other'; if (mode === 'kind') value.kind = KIND;
            if (mode === 'target') value.target_digest = normalizedDigest('wrong-intent'); if (mode === 'expired') value.expires_at = NOW;
            if (mode === 'payload-extra') value.payload.secret = 'forbidden'; if (mode === 'source') value.source_ref = 'bff-asserted-consumed';};
        await expect(port.secretDelivery!.deliver({delivery_operation_id: x.operationId}), mode).rejects.toThrow(); expect(x.persisted).toHaveLength(0);}
});
test('secret-ready exact TTL scope and registry ACK are mandatory before publication', async () => {
    for (const mode of ['ttl', 'subject', 'ack-id', 'ack-digest']) {const x = await secrets(), port = (await x.open())!;
        x.controls.secretReceipt = value => {if (mode === 'ttl') {value.expires_at = '2026-12-02T12:03:00.000Z'; value.payload.expires_at = value.expires_at;} if (mode === 'subject') value.subject_id = randomUUID();};
        x.controls.ack = value => {if (mode === 'ack-id') value.evidence_id = randomUUID(); if (mode === 'ack-digest') value.digest = normalizedDigest('wrong');};
        await expect(port.prepareSecretReady(x.operationId), mode).rejects.toThrow();}
});
test('sanitized secret unknown409 drops plaintext and is scoped without retrying consumption', async () => {
    const x = await secrets(), port = (await x.open())!; x.controls.override = stage => ['secret-ready', 'deliver'].includes(stage) ? json({status: 'result_unknown', operation_id: x.operationId, hold: true, code: 'KEY_SECRET_RESULT_UNKNOWN'}, 409) : undefined;
    expect(await port.prepareSecretReady(x.operationId)).toBeUndefined(); expect(await port.secretDelivery!.deliver({delivery_operation_id: x.operationId})).toBeUndefined(); expect(x.events.filter(v => v === 'deliver')).toHaveLength(1);
    x.controls.override = stage => stage === 'deliver' ? json({status: 'result_unknown', operation_id: x.operationId, hold: true, code: 'KEY_SECRET_RESULT_UNKNOWN', secret: 'must-not-return'}, 409) : undefined;
    await expect(port.secretDelivery!.deliver({delivery_operation_id: x.operationId})).rejects.toThrow(); expect(x.persisted).toHaveLength(0);
});
test('secret persistReceipt verifies exact bytes and live authority again before and after independent ACK', async () => {
    const x = await secrets(), port = (await x.open())!, delivery = await port.secretDelivery!.deliver({delivery_operation_id: x.operationId});
    await expect(port.secretDelivery!.persistReceipt({...delivery!.receipt, signature: sign(null, Buffer.from('other'), x.keys.privateKey).toString('base64url')})).rejects.toThrow(); expect(x.persisted).toHaveLength(0);
    x.controls.ack = () => {x.setTime('2026-12-03T12:00:00.000Z');};
    await expect(port.secretDelivery!.persistReceipt(delivery!.receipt)).rejects.toThrow('AUTHORITY_EXPIRED'); expect(x.persisted).toHaveLength(1);
});
