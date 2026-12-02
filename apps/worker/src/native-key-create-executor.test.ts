import {afterEach, describe, expect, it, vi} from 'vitest';
import {createHash, generateKeyPairSync, randomBytes, randomUUID, sign, verify} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import type {IncomingMessage, Server, ServerResponse} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {beginKeySecretDelivery, commandDigest, recordNativeKeyCreateReceipt, type DomainRecord, type EngineInput} from '@anygrok/domain';
import {verifyRawEvidenceReceipt, type RawReceiptAuthority, type SourceEvidencePersistencePort} from '@anygrok/db';
import {canonicalNativeJSON, nativeConfigDigest, type RuntimeBinding, type VerifiedNativeCapabilities} from '@anygrok/sub2api-adapter';
import {FileKeySecretStore, type KeySecretScope} from '../../../packages/sub2api-adapter/src/key-secret-store.js';
import {nativeKeyNormalizedFixture} from '../../../packages/db/tests/fixtures/native-key-normalized-fixture.js';
import {createNativeKeyCreateServer, FileNativeKeyCreateReceiptStore, NativeKeyCreateExecutor, type NativeKeyCreateAttestation, type NativeKeyCreateExecutorOptions, type NativeKeyCreateResult} from './native-key-create-executor.js';
import {parseNativeKeyCreateConfig, runNativeKeyCreateCLI} from './native-key-create-main.js';

const SECRET = 'synthetic-key-secret-not-for-any-real-system';
const JWT = 'synthetic-delegated-jwt-not-for-any-real-system';
const H = (v: unknown) => 'sha256:' + nativeConfigDigest(v);
const folders: string[] = [], resources: {close(): unknown}[] = [];
afterEach(async () => {for (const resource of resources.splice(0)) resource.close(); vi.restoreAllMocks(); for (const folder of folders.splice(0)) await rm(folder, {recursive: true, force: true});});

async function fixture() {
    const f = nativeKeyNormalizedFixture({contractDigest: 'sha256:' + 'b'.repeat(64)}), pending = f.claim(), operationId = pending.operationId;
    const op = f.state.operations[operationId]!, plan = op.fixed_plan as DomainRecord;
    const folder = await mkdtemp(path.join(os.tmpdir(), 'anygrok-key-create-')); folders.push(folder);
    const key = randomBytes(32), receiptKey = randomBytes(32), secretDir = path.join(folder, 'secret'), receiptDir = path.join(folder, 'receipt');
    const openSecrets = async () => {const store = await FileKeySecretStore.open(secretDir, key, {now: () => Date.parse(f.now()), ttlMs: 120000}); resources.push(store); return store;};
    const openReceipts = async () => {const store = await FileNativeKeyCreateReceiptStore.open(receiptDir, receiptKey); resources.push(store); return store;};
    const secretStore = await openSecrets(), receipts = await openReceipts();
    const binding: RuntimeBinding = {profile: 'bff', environment: f.environment, instance: f.instance, epoch: f.epoch, native_commit: 'a'.repeat(40),
        native_artifact_sha256: 'b'.repeat(64), config_sha256: 'c'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1'};
    const capabilities: VerifiedNativeCapabilities = {binding, scopes: ['native.user.delegate', 'native.key.write', 'native.key.ip_allowlist'], manifestDigest: 'd'.repeat(64), expiresAt: '2026-12-03T14:00:00.000Z'};
    const pair = generateKeyPairSync('ed25519');
    const authority: RawReceiptAuthority = {issuer: 'synthetic-isolated-key-create', keyId: 'synthetic-create-key-1', environment: f.environment,
        publicKey: pair.publicKey, method: 'native_http_verifier', allowedKinds: ['native_key_create_receipt'], validUntil: '2026-12-03T14:00:00.000Z'};
    const lookup = vi.fn(async (evidenceId: string) => {
        const source = f.originals.get(evidenceId), trusted = f.rows.get(evidenceId);
        if (!source || !trusted || trusted.revokedAt) return undefined;
        // The separate authority authenticates immutable original bytes/HMAC on each read, never the business-row boolean.
        return {...f.register(source, structuredClone(f.state)), source_raw_digest: trusted.rawDigest!};
    });
    let response: DomainRecord = {id: 88, user_id: 12, group_id: 101, name: plan.native_name!, status: 'active', key: SECRET, expires_at: null, ip_whitelist: [], quota: 0};
    let mode: 'ok' | 'throw' | '401' | 'badjson' | 'oversize' = 'ok', ackMode: 'ok' | 'lost' | 'id' | 'digest' = 'ok';
    const posts: {method: string; path: string; body: string; userBearer: boolean; apiKey: string | null; idempotency: string | null}[] = [];
    const fetcher = vi.fn(async (input: unknown, init?: RequestInit) => {
        const url = new URL(String(input)), headers = new Headers(init?.headers);
        if (url.pathname === '/api/v1/auth/login') return new Response(JSON.stringify({code: 0, data: {access_token: JWT, user: {id: 12, role: 'user'}}}));
        posts.push({method: init?.method ?? '', path: url.pathname, body: String(init?.body), userBearer: headers.get('authorization') === 'Bearer ' + JWT,
            apiKey: headers.get('x-api-key'), idempotency: headers.get('idempotency-key')});
        if (mode === 'throw') throw new Error(SECRET + JWT);
        if (mode === '401') return new Response(SECRET, {status: 401});
        if (mode === 'badjson') return new Response('{broken:' + SECRET);
        if (mode === 'oversize') return new Response('x'.repeat(1048577));
        return new Response(JSON.stringify({code: 0, data: response}));
    });
    const saved: {raw: Buffer; signature: string}[] = [];
    const persistence: SourceEvidencePersistencePort = {environment: f.environment, capabilityKinds: ['native_key_create_receipt'], persistOriginalReceipt: vi.fn(async input => {
        const proof = verifyRawEvidenceReceipt(input.rawBody, input.signature, f.environment, [authority], f.now());
        saved.push({raw: Buffer.from(input.rawBody), signature: input.signature});
        if (ackMode === 'lost') throw new Error('SYNTHETIC_LOST_AFTER_REGISTRY_COMMIT');
        return {evidenceId: ackMode === 'id' ? randomUUID() : proof.id, digest: ackMode === 'digest' ? H('wrong') : proof.payloadDigest};
    })};
    const options: NativeKeyCreateExecutorOptions = {binding, policy: f.policy, capabilities, nativeBaseURL: 'https://key-create-native.invalid', quarantineGroupId: '301', secretStore, receipts,
        readSnapshot: vi.fn(async () => structuredClone(f.state)), lookupEvidence: lookup,
        delegation: {ready: vi.fn(async () => true), readCredential: vi.fn(async (consumer, user) => consumer === f.ids.consumer && user === '12' ? {alias: 'synthetic@accounts.anygrok.invalid', password: 'SYNTHETIC_ONLY_NOT_VALID_E29CAA9B5215'} : undefined)},
        signer: {issuer: authority.issuer, keyId: authority.keyId, privateKey: pair.privateKey}, persistence, registryEndpoint: 'https://key-create-registry.invalid/evidence-receipt',
        probeRegistry: vi.fn(async () => {}), now: f.now, fetcher, timeoutMs: 2000};
    const make = (patch: Partial<NativeKeyCreateExecutorOptions> = {}) => {const executor = new NativeKeyCreateExecutor({...options, ...patch}); resources.push(executor); return executor;};
    const executor = make();
    const scope: KeySecretScope = {operationId, keyRefId: f.ids.key, userId: f.ids.user, consumerId: f.ids.consumer, sessionId: f.ids.session,
        namespace: {environment: f.environment, instance: f.instance, epoch: f.epoch}, nativeKeyId: '88'};
    return {...f, folder, key, receiptKey, secretDir, receiptDir, openSecrets, openReceipts, operationId, op, plan, binding, capabilities, pair, authority, lookup, posts, fetcher, saved, secretStore, receipts, options, make, executor, scope,
        patchResponse: (patch: DomainRecord) => {response = {...response, ...patch};}, omitResponse: (field: string) => {delete response[field];},
        rawResponse: () => JSON.stringify({code: 0, data: response}), setMode: (value: typeof mode) => {mode = value;}, setAck: (value: typeof ackMode) => {ackMode = value;}};
}
function attestation(value: NativeKeyCreateResult): NativeKeyCreateAttestation {expect(value).toHaveProperty('raw_body_base64'); return value as NativeKeyCreateAttestation;}
async function request(server: Server, url: string, body: unknown, bearer = 'synthetic-private-service-token-long-enough', method = 'POST') {
    const req = Readable.from([Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]) as IncomingMessage;
    req.url = url; req.method = method; req.headers = {authorization: 'Bearer ' + bearer, 'content-type': 'application/json'};
    return await new Promise<{status: number; value: Record<string, unknown>; raw: string}>((resolve, reject) => {
        let status = 0;
        const res = {writeHead(code: number) {status = code; return this;}, end(raw: string) {resolve({status, value: JSON.parse(raw), raw});}} as unknown as ServerResponse;
        const listener = server.listeners('request')[0]! as (req: IncomingMessage, res: ServerResponse) => Promise<void>;
        listener(req, res).catch(reject);
    });
}

async function deliveryFixture() {
    const f = await fixture(), original = attestation(await f.executor.execute(f.operationId));
    const authority: RawReceiptAuthority = {...f.authority, allowedKinds: ['native_key_create_receipt', 'native_key_secret_ready', 'native_key_secret_consumption']};
    const registry = new Map<string, DomainRecord>(), rawReceipts = new Map<string, NativeKeyCreateAttestation>();
    const putRegistry = (reply: NativeKeyCreateAttestation, apply = false) => {
        const raw = Buffer.from(reply.raw_body_base64, 'base64'), proof = verifyRawEvidenceReceipt(raw, reply.signature, f.environment, [authority], f.now());
        const receipt: DomainRecord = {kind: proof.kind, subject_id: proof.subjectId, target_digest: proof.targetDigest!, payload: proof.payload,
            payload_digest: proof.payloadDigest, environment: proof.environment, instance: proof.instance, epoch: proof.epoch,
            issued_at: proof.issuedAt, expires_at: proof.expiresAt, source_ref: proof.sourceRef, simulation: false};
        const row: DomainRecord = {...receipt, evidence_id: proof.id, status: 'verified', verification_method: 'native_http_verifier', issuer_id: authority.issuer,
            verified_by: authority.issuer, verified_at: proof.issuedAt, revoked_at: null, receipt_digest: H(receipt), source_raw_digest: proof.rawDigest!, revision: '1'};
        registry.set(proof.id, row); rawReceipts.set(proof.id, reply); if (apply) f.state.evidenceRecords[proof.id] = structuredClone(row); return proof;
    };
    const originalProof = putRegistry(original, true);
    recordNativeKeyCreateReceipt(f.state, f.deps, f.operationId, originalProof.id); f.apply(f.operationId);
    const baseLookup = f.lookup.getMockImplementation()!;
    const lookup = vi.fn(async (id: string) => {const signed = rawReceipts.get(id), row = registry.get(id); if (!signed || !row) return await baseLookup(id); if (row.revoked_at) return undefined;
        const proof = verifyRawEvidenceReceipt(Buffer.from(signed.raw_body_base64, 'base64'), signed.signature, f.environment, [authority], f.now());
        if (proof.payloadDigest !== row.payload_digest || proof.rawDigest !== row.source_raw_digest) return undefined; return structuredClone(row);
    });
    let ackMode: 'ok' | 'lost' | 'id' | 'digest' = 'ok';
    const persisted: {kind: string; raw: string; signature: string}[] = [];
    // Keep the raw adapter callable separate: Vitest 4 spyOn(existing vi.fn) reuses that mock.
    const persistOriginalReceipt: SourceEvidencePersistencePort['persistOriginalReceipt'] = async input => {
        const reply = {raw_body_base64: Buffer.from(input.rawBody).toString('base64'), signature: input.signature}, proof = putRegistry(reply);
        persisted.push({kind: proof.kind, raw: reply.raw_body_base64, signature: reply.signature});
        if (ackMode === 'lost') throw Error('SYNTHETIC_ACK_LOST'); return {evidenceId: ackMode === 'id' ? randomUUID() : proof.id, digest: ackMode === 'digest' ? H('wrong') : proof.payloadDigest};
    };
    const persistence: SourceEvidencePersistencePort = {environment: f.environment, capabilityKinds: [...authority.allowedKinds], persistOriginalReceipt: vi.fn(persistOriginalReceipt)};
    const executor = f.make({secretDelivery: {enabled: true}, persistence, lookupEvidence: lookup});
    const prepare = async () => {
        const ready = await executor.secretsReady(f.operationId); expect(ready).toHaveProperty('raw_body_base64'); const proof = putRegistry(ready as NativeKeyCreateAttestation, true);
        const grant = randomUUID(), deliveryId = randomUUID(), key = f.state.keys[f.ids.key]!;
        const input: EngineInput = {params: {id: f.ids.key}, query: {}, body: {reason_code: 'customer_request'},
            headers: {'if-match': String(key.revision), 'idempotency-key': randomUUID(), 'x-step-up-id': grant}};
        f.state.stepUps[grant] = {ceremony_id: grant, user_id: f.ids.user, session_id: f.ids.session, audience: 'app', credential_id: f.ids.authenticator,
            action: 'deliverKeySecret', target_id: f.ids.key, intent_digest: commandDigest('deliverKeySecret', input), challenge_hash: H('synthetic-delivery-grant'),
            verified_at: f.now(), expires_at: new Date(Date.parse(f.now()) + 300000).toISOString(), verified: true, simulation: false, consumed_at: null, revoked_at: null, policy_version: f.ids.integrationPolicy};
        beginKeySecretDelivery(f.state, f.deps, f.actor, {input, operationUuid: deliveryId, readyEvidenceId: proof.id}); return {deliveryId, ready: ready as NativeKeyCreateAttestation, readyProof: proof};
    };
    const prepareRotated = async () => {
        const ready = await executor.secretsReady(f.operationId); expect(ready).toHaveProperty('raw_body_base64'); const proof = putRegistry(ready as NativeKeyCreateAttestation, true);
        f.advance(1); const currentSessionId = randomUUID(), parent = Object.values(f.state.sessions).find(row => row.sessionId === f.ids.session)!;
        parent.revokedAt = f.now(); parent.rotatedTo = currentSessionId; parent.revocationReason = 'session_rotation';
        f.state.sessions['synthetic-rotated-' + currentSessionId] = {...parent, sessionId: currentSessionId, createdAt: f.now(), authTime: f.now(),
            lastSeenAt: f.now(), lastSeen: f.now(), revokedAt: null, rotatedFrom: f.ids.session};
        const actor = {...f.actor, sessionId: currentSessionId}, grant = randomUUID(), deliveryId = randomUUID(), key = f.state.keys[f.ids.key]!;
        const input: EngineInput = {params: {id: f.ids.key}, query: {}, body: {reason_code: 'customer_request'}, headers: {'if-match': String(key.revision), 'idempotency-key': randomUUID(), 'x-step-up-id': grant}};
        f.state.stepUps[grant] = {ceremony_id: grant, user_id: f.ids.user, session_id: currentSessionId, audience: 'app', credential_id: f.ids.authenticator,
            action: 'deliverKeySecret', target_id: f.ids.key, intent_digest: commandDigest('deliverKeySecret', input), challenge_hash: H('synthetic-rotated-delivery-grant'),
            verified_at: f.now(), expires_at: new Date(Date.parse(f.now()) + 300000).toISOString(), verified: true, simulation: false, consumed_at: null, revoked_at: null, policy_version: f.ids.integrationPolicy};
        beginKeySecretDelivery(f.state, f.deps, actor, {input, operationUuid: deliveryId, readyEvidenceId: proof.id}); return {deliveryId, currentSessionId};
    };
    return {...f, source: executor, authority, original, originalProof, registry, rawReceipts, putRegistry, lookup, persistence, persistOriginalReceipt, persisted, prepare, prepareRotated,
        setDeliveryAck: (mode: typeof ackMode) => {ackMode = mode;}, remake: async () => f.make({secretDelivery: {enabled: true}, persistence, lookupEvidence: lookup, secretStore: await f.openSecrets(), receipts: await f.openReceipts()})};
}

describe('isolated original Key create executor', () => {
    it('captures real injected NativeClient POST, exact8 Ed255 receipt, stable public ID and encrypted secret', async () => {
        const f = await fixture(), before = canonicalNativeJSON(f.state), reply = attestation(await f.executor.execute(f.operationId));
        const raw = Buffer.from(reply.raw_body_base64, 'base64'), proof = verifyRawEvidenceReceipt(raw, reply.signature, f.environment, [f.authority], f.now());
        expect(verify(null, raw, f.pair.publicKey, Buffer.from(reply.signature, 'base64url'))).toBe(true);
        expect(proof.payload).toEqual({operation_id: f.operationId, consumer_id: f.ids.consumer, native_user_id: '12', native_key_id: '88', group_id: '101', marker: f.plan.native_name,
            command_digest: 'sha256:' + f.op.fixed_plan_digest, dispatch_id: f.operationId});
        expect(proof.sourceRef).toBe('native-response-sha256:' + createHash('sha256').update(f.rawResponse()).digest('hex'));
        expect(proof.subjectId).toBe(f.operationId); expect(proof.targetDigest).toBe(f.op.intent_digest); expect(proof.instance).toBe(f.instance); expect(proof.epoch).toBe(f.epoch);
        expect(f.posts).toHaveLength(1); expect(f.posts[0]).toMatchObject({method: 'POST', path: '/api/v1/keys', userBearer: true, apiKey: null, idempotency: 'native-control:' + f.operationId});
        expect(JSON.parse(f.posts[0]!.body)).toEqual({name: f.plan.native_name, group_id: 101, ip_whitelist: []});
        expect(canonicalNativeJSON(f.state)).toBe(before); expect(JSON.stringify(reply) + raw.toString()).not.toContain(SECRET);
        expect(await f.secretStore.consume(f.scope, async () => true)).toBe(SECRET); expect(await f.secretStore.consume(f.scope, async () => true)).toBeUndefined();
    });
    it('duplicates return byte-identical saved original without a second native POST or TTL renewal', async () => {
        const f = await fixture(), a = await f.executor.execute(f.operationId), saved = await f.receipts.load(f.operationId); f.advance(10);
        expect(await f.executor.execute(f.operationId)).toEqual(a); expect(await f.receipts.load(f.operationId)).toEqual(saved); expect(f.posts).toHaveLength(1);
    });
    it('new process objects reopen both actual durable stores and replay the original', async () => {
        const f = await fixture(), a = await f.executor.execute(f.operationId); f.executor.close(); f.secretStore.close(); f.receipts.close();
        const restarted = f.make({secretStore: await f.openSecrets(), receipts: await f.openReceipts()});
        expect(await restarted.execute(f.operationId)).toEqual(a); expect(f.posts).toHaveLength(1);
    });
    it('concurrent requests coalesce before exactly one NativeClient create', async () => {
        const f = await fixture(), replies = await Promise.all(Array.from({length: 8}, () => f.executor.execute(f.operationId)));
        expect(replies.every(v => canonicalNativeJSON(v) === canonicalNativeJSON(replies[0]))).toBe(true); expect(f.posts).toHaveLength(1);
    });
    it('two isolated executors sharing actual stores cannot dispatch the same original twice', async () => {
        const f = await fixture(), second = f.make({secretStore: await f.openSecrets(), receipts: await f.openReceipts()});
        const replies = await Promise.all([f.executor.execute(f.operationId), second.execute(f.operationId)]);
        expect(replies.some(r => 'raw_body_base64' in r)).toBe(true); expect(f.posts).toHaveLength(1);
    });
    it('unknown transport result is permanently fenced across restart and never marker-readback-attested', async () => {
        const f = await fixture(); f.setMode('throw'); expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown', hold: true});
        f.setMode('ok'); const restarted = f.make({secretStore: await f.openSecrets(), receipts: await f.openReceipts()});
        expect(await restarted.execute(f.operationId)).toMatchObject({status: 'result_unknown', hold: true}); expect(f.posts).toHaveLength(1); expect(f.saved).toHaveLength(0);
    });
    it('missing current delegated key write scope rejects before any operation reservation', async () => {
        const f = await fixture(), reserve = vi.spyOn(f.secretStore, 'reserve');
        expect(() => f.make({capabilities: {...f.capabilities, scopes: ['native.user.delegate']}})).toThrow(); expect(reserve).not.toHaveBeenCalled(); expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('admin or billing capability scopes cannot enter this isolated client', async () => {
        const f = await fixture(); expect(() => f.make({capabilities: {...f.capabilities, scopes: ['native.user.delegate', 'native.key.write', 'native.credit']}})).toThrow(); expect(f.posts).toHaveLength(0);
    });
    it('expired original session rejects before reservation and before any native fetch', async () => {
        const f = await fixture(), reserve = vi.spyOn(f.secretStore, 'reserve'); Object.values(f.state.sessions)[0]!.expiresAt = f.now();
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(reserve).not.toHaveBeenCalled(); expect(f.fetcher).not.toHaveBeenCalled();
    });
    it('conflicting session aliases reject before reservation', async () => {
        const f = await fixture(), reserve = vi.spyOn(f.secretStore, 'reserve'); Object.values(f.state.sessions)[0]!.user_id = randomUUID();
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(reserve).not.toHaveBeenCalled();
    });
    it('current consumer risk block rejects before durable original dispatch reservation', async () => {
        const f = await fixture(), reserve = vi.spyOn(f.secretStore, 'reserve'); f.state.consumers[f.ids.consumer]!.risk_restricted = true;
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(reserve).not.toHaveBeenCalled();
    });
    it('independent held risk case blocks even if a business aggregate barrier was cleared', async () => {
        const f = await fixture(), reserve = vi.spyOn(f.secretStore, 'reserve'); f.state.risks[randomUUID()] = {target_type: 'consumer', target_id: f.ids.consumer, status: 'held'};
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(reserve).not.toHaveBeenCalled();
    });
    it('revoked current registry policy rejects despite untouched aggregate verified policy row', async () => {
        const f = await fixture(), reserve = vi.spyOn(f.secretStore, 'reserve'); f.lookup.mockResolvedValue(undefined);
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(reserve).not.toHaveBeenCalled();
    });
    it('wrong fixedplan/namespace/fence/owner fail authoritative admission without native dispatch', async () => {
        const f = await fixture(), reserve = vi.spyOn(f.secretStore, 'reserve'), original = structuredClone(f.op);
        for (const patch of [{send_fence: '2'}, {consumer_id: randomUUID()}, {native_actor: 'user:99'}, {fixed_plan_digest: 'a'.repeat(64)}]) {
            Object.assign(f.op, original, patch); expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'});
        }
        expect(reserve).not.toHaveBeenCalled(); expect(f.posts).toHaveLength(0);
    });
    it('expired firstsend cannot claim an unused fence', async () => {
        const f = await fixture(), reserve = vi.spyOn(f.secretStore, 'reserve'); f.advance(31);
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(reserve).not.toHaveBeenCalled();
    });
    it('actual native owner mismatch cannot capture or return a secret', async () => {
        const f = await fixture(); f.patchResponse({user_id: 13});
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(f.saved).toHaveLength(0); expect(await f.receipts.load(f.operationId)).toBeUndefined();
    });
    it('actual native marker, group, status and restrictions must each match original intent', async () => {
        const f = await fixture(); f.patchResponse({name: 'wrong-native-marker', group_id: 201, status: 'inactive', ip_whitelist: ['203.0.113.0/24']});
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(f.saved).toHaveLength(0);
    });
    it('missing actual restriction fields or positive native quota cannot be silently assumed', async () => {
        const f = await fixture(); f.omitResponse('expires_at'); f.patchResponse({quota: 100});
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(f.saved).toHaveLength(0);
    });
    it('bad raw JSON yields unknown and saved fence blocks every retry', async () => {
        const f = await fixture(); f.setMode('badjson');
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); f.setMode('ok');
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(f.posts).toHaveLength(1);
    });
    it('oversize raw response is bounded and cannot produce an attestation', async () => {
        const f = await fixture(); f.setMode('oversize'); expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(f.saved).toHaveLength(0);
    });
    it('secret storage failure discards client secret and leaves permanent dispatch fence', async () => {
        const f = await fixture(), take = vi.spyOn(f.secretStore, 'putOnce').mockRejectedValue(new Error(SECRET));
        expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); take.mockRestore();
        expect(await f.make().execute(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(f.posts).toHaveLength(1); expect(await f.secretStore.consume(f.scope, async () => true)).toBeUndefined();
    });
    it('wrong stable ID ACK holds capture and exact unchanged re-registration recovers without create', async () => {
        const f = await fixture(); f.setAck('id'); expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'});
        const original = await f.receipts.load(f.operationId); f.setAck('ok'); attestation(await f.executor.execute(f.operationId));
        expect(await f.receipts.load(f.operationId)).toEqual(original); expect(f.saved[0]!.raw.equals(f.saved[1]!.raw)).toBe(true); expect(f.saved[0]!.signature).toBe(f.saved[1]!.signature); expect(f.posts).toHaveLength(1);
    });
    it('wrong payloadDigest or lost ACK never returns success until exact ACK is durable', async () => {
        const f = await fixture(); f.setAck('digest'); expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'});
        f.setAck('lost'); expect(await f.executor.execute(f.operationId)).toMatchObject({status: 'result_unknown'}); f.setAck('ok'); attestation(await f.executor.execute(f.operationId)); expect(f.posts).toHaveLength(1);
    });
    it('saved receipt survives expired delivery window unchanged but never renews secret TTL', async () => {
        const f = await fixture(), a = await f.executor.execute(f.operationId), captured = await f.receipts.load(f.operationId); f.advance(121);
        expect(await f.executor.execute(f.operationId)).toEqual(a); expect(await f.receipts.load(f.operationId)).toEqual(captured); expect(await f.secretStore.consume(f.scope, async () => true)).toBeUndefined();
    });
    it('state, public replies, captured envelopes, disk files and logs never hold plaintext key or JWT', async () => {
        const f = await fixture(), log = vi.spyOn(console, 'log'), error = vi.spyOn(console, 'error'), result = await f.executor.execute(f.operationId);
        const disk: string[] = []; for (const root of [f.receiptDir, f.secretDir]) for (const file of await readdir(root)) disk.push(await readFile(path.join(root, file), 'utf8'));
        const all = JSON.stringify([result, f.state, disk, log.mock.calls, error.mock.calls]); expect(all).not.toContain(SECRET); expect(all).not.toContain(JWT); expect(all).not.toContain('SYNTHETIC_ONLY_NOT_VALID_E29CAA9B5215');
    });
    it('readiness is signed only after DB snapshot, independent current policy, delegation and both stores', async () => {
        const f = await fixture(), challenge = randomUUID(), ready = await f.executor.capabilities(challenge), {signature, ...payload} = ready;
        expect(ready).toMatchObject({challenge, strategy: 'original-native-key-create-v1', kinds: ['native_key_create_receipt']});
        expect(verify(null, Buffer.from(canonicalNativeJSON(payload)), f.pair.publicKey, Buffer.from(signature, 'base64url'))).toBe(true); expect(f.posts).toHaveLength(0);
        vi.spyOn(f.secretStore, 'ready').mockResolvedValue(false); await expect(f.executor.capabilities(randomUUID())).rejects.toThrow();
    });
    it('private server rejects desired facts, bad auth, non-UUID, paths and all delivery endpoints', async () => {
        const f = await fixture(), server = createNativeKeyCreateServer({executor: f.executor, serviceToken: 'synthetic-private-service-token-long-enough'}); resources.push(server);
        expect((await request(server, '/native-keys/create', {operation_id: f.operationId}, 'wrong')).status).toBe(401);
        expect((await request(server, '/native-keys/create', {operation_id: f.operationId, payload: {key: SECRET}})).status).toBe(422);
        expect((await request(server, '/native-keys/create', {operation_id: '../escape'})).status).toBe(422);
        expect((await request(server, '/native-keys/deliver', {})).status).toBe(404); expect((await request(server, '/native-keys/create?target=x', {})).status).toBe(404);
        const good = await request(server, '/native-keys/create', {operation_id: f.operationId}); expect(good.status).toBe(200); expect(Object.keys(good.value).sort()).toEqual(['raw_body_base64', 'signature']); expect(good.raw).not.toContain(SECRET);
    });
    it('CLI strict parsing and check-config perform zero network/database/store startup', async () => {
        const f = await fixture(), capabilityPair = generateKeyPairSync('ed25519'), runtimeFile = path.join(f.folder, 'runtime.json'), manifestFile = path.join(f.folder, 'manifest.json'), privateFile = path.join(f.folder, 'source.pem'), configFile = path.join(f.folder, 'config.json');
        const runtime = {schema_version: 'anygrok.native-runtime.v2', profile: 'bff', base_url: 'https://key-create-native.invalid', environment: f.environment, instance: f.instance, epoch: f.epoch,
            native_commit: 'a'.repeat(40), native_artifact_sha256: 'b'.repeat(64), groups: {official: '101', market: '201', quarantine: '301'}, access_profiles: f.policy.accessProfiles,
            allow_private_http: false, manifest_path: manifestFile};
        const {manifest_path: _, ...runtimeConfig} = runtime, binding = {...f.binding, config_sha256: nativeConfigDigest(runtimeConfig)}, now = new Date().toISOString();
        const manifest = {schema_version: 'anygrok.capabilities.v1', binding, issued_at: now, expires_at: new Date(Date.now() + 60000).toISOString(), approval_id: 'synthetic-approval', signer_id: 'synthetic-capability-signer',
            executions: ['native.user.delegate', 'native.key.write', 'native.key.ip_allowlist'].map(scope => ({scope, environment: 'authorized_native', result: 'passed', evidence_sha256: 'e'.repeat(64), executed_at: now}))};
        await writeFile(runtimeFile, JSON.stringify(runtime)); await writeFile(manifestFile, JSON.stringify({...manifest, signature: sign(null, Buffer.from(canonicalNativeJSON(manifest)), capabilityPair.privateKey).toString('base64')}));
        await writeFile(privateFile, f.pair.privateKey.export({type: 'pkcs8', format: 'pem'}));
        const config = {schema_version: 'anygrok.native-key-create.v1', host: '127.0.0.1', port: 24567, native_runtime_policy_path: runtimeFile, key_policy: f.policy,
            key_id: f.authority.keyId, issuer: f.authority.issuer, private_key_path: privateFile, registry_endpoint: f.options.registryEndpoint,
            secret_store_directory: path.join(f.folder, 'not-opened-secret'), receipt_store_directory: path.join(f.folder, 'not-opened-receipt'), delegation_secret_directory: path.join(f.folder, 'not-opened-delegation'), delegation_probe: {consumer_id: f.ids.consumer, native_user_id: '12'}};
        await writeFile(configFile, JSON.stringify(config)); const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('TEST_FORBIDS_NETWORK')), output = vi.spyOn(console, 'log').mockImplementation(() => {});
        await runNativeKeyCreateCLI(['--check-config', configFile], {NATIVE_KEY_CREATE_CAPABILITY_PUBLIC_KEYS: JSON.stringify({'synthetic-capability-signer': capabilityPair.publicKey.export({type: 'spki', format: 'pem'})})});
        expect(network).not.toHaveBeenCalled(); expect(output).toHaveBeenCalledWith(expect.stringContaining('configuration-parsed-not-ready'));
        expect(() => parseNativeKeyCreateConfig({...config, native_runtime_policy_path: 'relative.json'})).toThrow();
        expect(() => parseNativeKeyCreateConfig({...config, admin_key: 'not-allowed'})).toThrow();
        await expect(runNativeKeyCreateCLI(['--check-config', configFile], {NATIVE_ADMIN_KEY: 'forbidden'})).rejects.toThrow('KEY_CREATE_CREDENTIAL_DOMAIN_REJECTED');
    });
});


// Real encrypted files, repeated Windows ACL probes and fsync/reopen paths exceed 20s.
// Scope this integration budget here; logical recursion must be fixed, not waited out.
describe('independent one-time Key secret source', {timeout: 60_000}, () => {
    it('verified server rotation delivers through current S2 but preserves original S1 secret scope', async () => {
        const f = await deliveryFixture(), {deliveryId, currentSessionId} = await f.prepareRotated(), op = f.state.operations[deliveryId]!;
        expect(op.request_session_id).toBe(currentSessionId); expect((op.intent as DomainRecord).current_session_id).toBe(currentSessionId);
        expect((op.intent as DomainRecord).session_id).toBe(f.ids.session);
        const result = await f.source.deliver(deliveryId); expect(result).toHaveProperty('secret', SECRET);
        const signed = result as NativeKeyCreateAttestation, proof = verifyRawEvidenceReceipt(Buffer.from(signed.raw_body_base64, 'base64'), signed.signature, f.environment, [f.authority], f.now());
        expect(proof.payload.session_id).toBe(f.ids.session); expect((await f.secretStore.metadata(f.scope))!.state).toBe('consumed'); expect(f.posts).toHaveLength(1);
    });
    it('same-user independent login without verified rotation ancestry cannot consume original S1 secret', async () => {
        const f = await deliveryFixture(), {deliveryId, currentSessionId} = await f.prepareRotated(), current = Object.values(f.state.sessions).find(row => row.sessionId === currentSessionId)!;
        delete current.rotatedFrom; const consume = vi.spyOn(f.secretStore, 'consume');
        expect(await f.source.deliver(deliveryId)).toMatchObject({status: 'result_unknown'}); expect(consume).not.toHaveBeenCalled();
        expect((await f.secretStore.metadata(f.scope))!.state).toBe('available'); expect(f.posts).toHaveLength(1);
    });
    it('metadata reads exact original scope only, never cipher/plaintext or renewal, and rejects closed', async () => {
        const f = await fixture(); attestation(await f.executor.execute(f.operationId)); const before = await f.secretStore.metadata(f.scope);
        expect(before).toMatchObject({...f.scope, state: 'available'}); expect(Object.keys(before!).sort()).toEqual(['operationId', 'keyRefId', 'userId', 'consumerId', 'sessionId', 'namespace', 'nativeKeyId', 'createdAt', 'expiresAt', 'state'].sort());
        for (const patch of [{sessionId: randomUUID()}, {nativeKeyId: '99'}, {namespace: {...f.scope.namespace, epoch: '2'}}]) expect(await f.secretStore.metadata({...f.scope, ...patch})).toBeUndefined();
        f.advance(1); expect(await f.secretStore.metadata(f.scope)).toEqual(before); expect(JSON.stringify(before)).not.toContain(SECRET); f.secretStore.close(); await expect(f.secretStore.metadata(f.scope)).rejects.toThrow();
    });
    it('GET original is readonly, exact saved/ACK/current registry only, and rejects revoked evidence', async () => {
        const f = await deliveryFixture(), fetches = f.fetcher.mock.calls.length;
        const server = createNativeKeyCreateServer({executor: f.source, serviceToken: 'synthetic-private-service-token-long-enough'}); resources.push(server);
        const reply = await request(server, '/native-keys/original/' + f.operationId, {}, undefined, 'GET'); expect(reply.status).toBe(200); expect(reply.value).toEqual(f.original);
        expect(f.fetcher.mock.calls.length).toBe(fetches); f.registry.get(f.originalProof.id)!.revoked_at = f.now();
        expect(await f.source.lookupOriginal(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(await f.source.lookupOriginal(randomUUID())).toMatchObject({status: 'result_unknown'});
    });
    it('secret-ready exact9 independently signs actual available metadata and never renews original window', async () => {
        const f = await deliveryFixture(), ready = await f.source.secretsReady(f.operationId); expect(ready).toHaveProperty('raw_body_base64');
        const signed = ready as NativeKeyCreateAttestation, proof = verifyRawEvidenceReceipt(Buffer.from(signed.raw_body_base64, 'base64'), signed.signature, f.environment, [f.authority], f.now());
        const metadata = await f.secretStore.metadata(f.scope);
        expect(proof.kind).toBe('native_key_secret_ready'); expect(proof.subjectId).toBe(f.operationId); expect(proof.targetDigest).toBe(f.state.operations[f.operationId]!.intent_digest);
        expect(proof.payload).toEqual({create_operation_id: f.operationId, key_ref_id: f.ids.key, user_id: f.ids.user, consumer_id: f.ids.consumer, session_id: f.ids.session,
            native_user_id: '12', native_key_id: '88', native_namespace: f.scope.namespace, expires_at: metadata!.expiresAt});
        expect(proof.expiresAt).toBe(metadata!.expiresAt); expect(proof.sourceRef).toBe('native-key-secret-store-sha256:' + nativeConfigDigest(metadata));
        f.advance(1); expect(await f.source.secretsReady(f.operationId)).toEqual(ready); expect(await f.secretStore.metadata(f.scope)).toEqual(metadata);
        expect(JSON.stringify(ready) + Buffer.from(signed.raw_body_base64, 'base64').toString()).not.toContain(SECRET);
    });
    it('ready checks independent original and current native readback, never aggregate desired facts', async () => {
        const f = await deliveryFixture(), original = f.registry.get(f.originalProof.id)!; original.revoked_at = f.now();
        expect(await f.source.secretsReady(f.operationId)).toMatchObject({status: 'result_unknown'}); original.revoked_at = null;
        const key = f.state.keys[f.ids.key]!; key.native_id = '99'; expect(await f.source.secretsReady(f.operationId)).toMatchObject({status: 'result_unknown'});
        expect(await f.receipts.loadSecretEvidence(f.operationId, 'native_key_secret_ready')).toBeUndefined();
    });
    it('expired metadata never signs renewed ready proof or opens another native create', async () => {
        const f = await deliveryFixture(); f.advance(121); const original = await f.secretStore.metadata(f.scope);
        expect(await f.source.secretsReady(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(await f.secretStore.metadata(f.scope)).toEqual(original); expect(f.posts).toHaveLength(1);
    });
    it('ready refuses wrong original session, active risk or barriers before secret authorization', async () => {
        const f = await deliveryFixture(), consumer = f.state.consumers[f.ids.consumer]!, metadata = vi.spyOn(f.secretStore, 'metadata');
        consumer.risk_restricted = true; expect(await f.source.secretsReady(f.operationId)).toMatchObject({status: 'result_unknown'}); consumer.risk_restricted = false;
        Object.values(f.state.sessions)[0]!.revokedAt = f.now(); expect(await f.source.secretsReady(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(metadata).not.toHaveBeenCalled();
    });
    it('delivery validates committed typed claim and returns first-only secret plus exact11 consumption receipt', async () => {
        const f = await deliveryFixture(), {deliveryId} = await f.prepare(), before = canonicalNativeJSON(f.state), result = await f.source.deliver(deliveryId);
        expect(result).toHaveProperty('secret', SECRET); const receipt = result as NativeKeyCreateAttestation & {secret: string};
        const proof = verifyRawEvidenceReceipt(Buffer.from(receipt.raw_body_base64, 'base64'), receipt.signature, f.environment, [f.authority], f.now());
        expect(proof.kind).toBe('native_key_secret_consumption'); expect(proof.subjectId).toBe(deliveryId); expect(proof.targetDigest).toBe(f.state.operations[deliveryId]!.intent_digest);
        expect(proof.payload).toEqual({create_operation_id: f.operationId, delivery_operation_id: deliveryId, key_ref_id: f.ids.key, user_id: f.ids.user, consumer_id: f.ids.consumer,
            session_id: f.ids.session, native_user_id: '12', native_key_id: '88', native_namespace: f.scope.namespace, intent_digest: f.state.operations[deliveryId]!.intent_digest, consumed_at: f.now()});
        expect((await f.secretStore.metadata(f.scope))!.state).toBe('consumed'); expect(canonicalNativeJSON(f.state)).toBe(before); expect(Buffer.from(receipt.raw_body_base64, 'base64').toString()).not.toContain(SECRET);
        expect(await f.source.deliver(deliveryId)).toMatchObject({status: 'result_unknown'}); expect(f.posts).toHaveLength(1);
    });
    it('concurrent sources and restart cannot return the same secret twice', async () => {
        const f = await deliveryFixture(), {deliveryId} = await f.prepare(), second = await f.remake();
        const results = await Promise.all([f.source.deliver(deliveryId), second.deliver(deliveryId)]);
        expect(results.filter(value => 'secret' in value)).toHaveLength(1); expect(await (await f.remake()).deliver(deliveryId)).toMatchObject({status: 'result_unknown'});
    });
    it('unclaimed UUID or wrong typed claim fence/session/key/revision cannot consume', async () => {
        const f = await deliveryFixture(), {deliveryId} = await f.prepare(), op = f.state.operations[deliveryId]!, original = structuredClone(op), consume = vi.spyOn(f.secretStore, 'consume');
        expect(await f.source.deliver(randomUUID())).toMatchObject({status: 'result_unknown'});
        for (const patch of [{claim_fence: '2'}, {revision: '2'}, {request_session_id: randomUUID()}, {subject_id: randomUUID()}, {status: 'result_unknown'}]) {
            Object.assign(op, original, patch); expect(await f.source.deliver(deliveryId)).toMatchObject({status: 'result_unknown'});
        }
        expect(consume).not.toHaveBeenCalled(); expect((await f.secretStore.metadata(f.scope))!.state).toBe('available');
    });
    it('revoked independent ready proof rejects despite unchanged aggregate ready receipt', async () => {
        const f = await deliveryFixture(), {deliveryId, readyProof} = await f.prepare(), consume = vi.spyOn(f.secretStore, 'consume'); f.registry.get(readyProof.id)!.revoked_at = f.now();
        expect(await f.source.deliver(deliveryId)).toMatchObject({status: 'result_unknown'}); expect(consume).not.toHaveBeenCalled(); expect((await f.secretStore.metadata(f.scope))!.state).toBe('available');
    });
    it('fresh authorization inside consume catches a new risk/barrier after initial checks', async () => {
        const f = await deliveryFixture(), {deliveryId} = await f.prepare(), consume = f.secretStore.consume.bind(f.secretStore);
        vi.spyOn(f.secretStore, 'consume').mockImplementation(async (scope, authorize) => {
            f.state.consumers[f.ids.consumer]!.barrier = true; return consume(scope, authorize);
        });
        expect(await f.source.deliver(deliveryId)).toMatchObject({status: 'result_unknown'}); expect((await f.secretStore.metadata(f.scope))!.state).toBe('available');
    });
    it('lost consumption registry ACK burns plaintext forever with preserved nonsecret receipt', async () => {
        const f = await deliveryFixture(), {deliveryId} = await f.prepare(); f.setDeliveryAck('lost');
        const result = await f.source.deliver(deliveryId); expect(result).toMatchObject({status: 'result_unknown'}); expect(JSON.stringify(result)).not.toContain(SECRET);
        expect((await f.secretStore.metadata(f.scope))!.state).toBe('consumed'); expect(await f.receipts.loadSecretEvidence(deliveryId, 'native_key_secret_consumption')).toBeDefined();
        f.setDeliveryAck('ok'); expect(await (await f.remake()).deliver(deliveryId)).toMatchObject({status: 'result_unknown'}); expect(await f.secretStore.consume(f.scope, async () => true)).toBeUndefined();
    });
    it('wrong consumption stable ID or digest ACK never releases secret', async () => {
        const f = await deliveryFixture(), {deliveryId} = await f.prepare(); f.setDeliveryAck('digest');
        expect(await f.source.deliver(deliveryId)).toMatchObject({status: 'result_unknown'}); expect((await f.secretStore.metadata(f.scope))!.state).toBe('consumed');
        f.setDeliveryAck('ok'); expect(await f.source.deliver(deliveryId)).toMatchObject({status: 'result_unknown'});
    });
    it('capture-save failure after tombstone holds without restoring consumed secret', async () => {
        const f = await deliveryFixture(), {deliveryId} = await f.prepare(), save = f.receipts.saveSecretEvidence.bind(f.receipts);
        vi.spyOn(f.receipts, 'saveSecretEvidence').mockImplementation(async value => {if (value.kind === 'native_key_secret_consumption') throw Error(SECRET); return save(value);});
        expect(await f.source.deliver(deliveryId)).toMatchObject({status: 'result_unknown'}); expect((await f.secretStore.metadata(f.scope))!.state).toBe('consumed');
        expect(await (await f.remake()).deliver(deliveryId)).toMatchObject({status: 'result_unknown'}); expect(await f.secretStore.consume(f.scope, async () => true)).toBeUndefined();
    });
    it('ready ACK failure reuses identical signed metadata receipt and cannot renew expiry', async () => {
        const f = await deliveryFixture(); f.setDeliveryAck('id'); expect(await f.source.secretsReady(f.operationId)).toMatchObject({status: 'result_unknown'});
        const before = await f.receipts.loadSecretEvidence(f.operationId, 'native_key_secret_ready'); f.advance(1); f.setDeliveryAck('ok'); expect(await f.source.secretsReady(f.operationId)).toHaveProperty('raw_body_base64');
        expect(await f.receipts.loadSecretEvidence(f.operationId, 'native_key_secret_ready')).toEqual(before); const receipts = f.persisted.filter(value => value.kind === 'native_key_secret_ready'); expect(receipts[0]).toEqual(receipts[1]);
    });
    it('opt-in capability kinds require all actual store and registry ports', async () => {
        const f = await deliveryFixture(); expect((await f.source.capabilities(randomUUID())).kinds).toEqual(['native_key_create_receipt', 'native_key_secret_ready', 'native_key_secret_consumption']);
        const disabled = f.make({secretDelivery: {enabled: true}, persistence: f.persistence, lookupEvidence: f.lookup, secretStore: {reserve: f.secretStore.reserve.bind(f.secretStore), putOnce: f.secretStore.putOnce.bind(f.secretStore), ready: f.secretStore.ready.bind(f.secretStore)}});
        await expect(disabled.capabilities(randomUUID())).rejects.toThrow(); expect((await f.executor.capabilities(randomUUID())).kinds).toEqual(['native_key_create_receipt']);
    });
    it('private ready/deliver routes accept only exact operation IDs and never caller scope', async () => {
        const f = await deliveryFixture(), server = createNativeKeyCreateServer({executor: f.source, serviceToken: 'synthetic-private-service-token-long-enough'}); resources.push(server);
        expect((await request(server, '/native-keys/secret-ready', {original_create_operation_id: f.operationId})).status).toBe(422);
        expect((await request(server, '/native-keys/secret-ready', {create_operation_id: f.operationId, native_key_id: '88'})).status).toBe(422);
        expect((await request(server, '/native-keys/deliver', {delivery_operation_id: randomUUID(), scope: f.scope})).status).toBe(422);
        expect((await request(server, '/native-keys/secret-ready', {create_operation_id: f.operationId}, 'wrong')).status).toBe(401);
        const {deliveryId} = await f.prepare(), result = await request(server, '/native-keys/deliver', {delivery_operation_id: deliveryId});
        expect(result.status).toBe(200); expect(Object.keys(result.value).sort()).toEqual(['raw_body_base64', 'secret', 'signature']);
        const duplicate = await request(server, '/native-keys/deliver', {delivery_operation_id: deliveryId}); expect(duplicate.status).toBe(409); expect(duplicate.raw).not.toContain(SECRET);
    });
    it('ready registry ACK arriving after original expiry returns hold without renewed metadata', async () => {
        const f = await deliveryFixture(), persist = f.persistOriginalReceipt, original = await f.secretStore.metadata(f.scope);
        expect(vi.isMockFunction(persist)).toBe(false);
        const persistence = vi.spyOn(f.persistence, 'persistOriginalReceipt').mockImplementation(async input => {const result = await persist(input); f.advance(121); return result;});
        expect(await f.source.secretsReady(f.operationId)).toMatchObject({status: 'result_unknown'}); expect(await f.secretStore.metadata(f.scope)).toEqual(original);
        expect(persistence).toHaveBeenCalledTimes(1); expect(f.persisted.filter(value => value.kind === 'native_key_secret_ready')).toHaveLength(1);
        const capture = await f.receipts.loadSecretEvidence(f.operationId, 'native_key_secret_ready'); expect(capture).toBeDefined();
        expect(JSON.parse(Buffer.from(capture!.raw_body_base64, 'base64').toString()).expires_at).toBe(original!.expiresAt);
    });
    it('a denied fresh authorization permanently fences this delivery claim even after barrier removal', async () => {
        const f = await deliveryFixture(), {deliveryId} = await f.prepare(), consume = f.secretStore.consume.bind(f.secretStore);
        const spy = vi.spyOn(f.secretStore, 'consume').mockImplementation(async (scope, authorize) => {f.state.consumers[f.ids.consumer]!.barrier = true; return consume(scope, authorize);});
        expect(await f.source.deliver(deliveryId)).toMatchObject({status: 'result_unknown'}); spy.mockRestore(); f.state.consumers[f.ids.consumer]!.barrier = false;
        expect(await (await f.remake()).deliver(deliveryId)).toMatchObject({status: 'result_unknown'}); expect((await f.secretStore.metadata(f.scope))!.state).toBe('available');
    });
    it('no secret reaches logs state registry receipts or disk, only authorized first response', async () => {
        const f = await deliveryFixture(), {deliveryId} = await f.prepare(), log = vi.spyOn(console, 'log'), error = vi.spyOn(console, 'error');
        const result = await f.source.deliver(deliveryId); expect(result).toHaveProperty('secret', SECRET);
        const disk: string[] = []; for (const root of [f.receiptDir, f.secretDir]) for (const file of await readdir(root)) disk.push(await readFile(path.join(root, file), 'utf8'));
        const nonsecret = JSON.stringify([f.state, disk, f.persisted, log.mock.calls, error.mock.calls]); expect(nonsecret).not.toContain(SECRET); expect(nonsecret).not.toContain(JWT);
    });
});
