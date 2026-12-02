import {afterEach, describe, expect, it, vi} from 'vitest';
import {createHash, generateKeyPairSync, randomBytes, randomUUID, verify} from 'node:crypto';
import {mkdtemp, readdir, readFile, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {DomainRecord} from '@anygrok/domain';
import {verifyRawEvidenceReceipt, type RawReceiptAuthority, type SourceEvidencePersistencePort} from '@anygrok/db';
import {canonicalNativeJSON, MemorySingleDispatchStore, NativeSub2ApiClient, nativeConfigDigest, type RuntimeBinding} from '@anygrok/sub2api-adapter';
import {nativeKeyNormalizedFixture, type NativeKeyNormalizedFixture} from '../../../packages/db/tests/fixtures/native-key-normalized-fixture.js';
import {FileNativeKeyCaptureJournal, type NativeKeyCapture, type NativeKeyCaptureIdentity, type NativeKeyCaptureJournal, type NativeKeyCaptureRecord} from './native-key-capture-journal.js';
import {NativeKeyOriginalExecutor, type NativeKeyOriginalExecutorOptions} from './native-key-original-executor.js';

const H = (v: unknown) => 'sha256:' + nativeConfigDigest(v);
const SECRET = 'synthetic-native-private-key-never-public';
class MemoryJournal implements NativeKeyCaptureJournal {
    records = new Map<string, NativeKeyCaptureRecord>();
    secrets = new Map<string, string>();
    beforeReserve?: () => Promise<void>;
    failReserve = false; failCommit = false; failMark = false; closed = false;
    constructor(readonly now: () => string) {}
    async reserve(identity: NativeKeyCaptureIdentity): Promise<'reserved' | 'duplicate' | 'conflict'> {
        if (this.failReserve) throw Error('SYNTHETIC_RESERVE_FAILURE');
        await this.beforeReserve?.();
        const old = this.records.get(identity.operationId);
        if (old) return canonicalNativeJSON(old.identity) === canonicalNativeJSON(identity) ? 'duplicate' : 'conflict';
        this.records.set(identity.operationId, {identity: structuredClone(identity), reservedAt: this.now()});
        return 'reserved';
    }
    async load(operationId: string) {return structuredClone(this.records.get(operationId));}
    async commit(operationId: string, input: NativeKeyCapture & {secret: string}) {
        if (this.failCommit) throw Error('SYNTHETIC_COMMIT_FAILURE');
        const row = this.records.get(operationId)!;
        const {secret, ...capture} = input;
        if (row.capture && canonicalNativeJSON(row.capture) !== canonicalNativeJSON(capture)) throw Error('SYNTHETIC_CAPTURE_CONFLICT');
        row.capture = structuredClone(capture); this.secrets.set(operationId, secret);
    }
    async markRegistered(operationId: string, registered: {evidenceId: string; payloadDigest: string}) {
        if (this.failMark) throw Error('SYNTHETIC_MARK_FAILURE');
        this.records.get(operationId)!.registered = structuredClone(registered);
    }
    async take(operationId: string, binding: {userId: string; sessionId: string; keyRefId: string}) {
        const row = this.records.get(operationId);
        if (!row?.capture || !row.registered || row.deliveredAt || Date.parse(row.capture.secretExpiresAt) <= Date.parse(this.now()) || !['userId','sessionId','keyRefId'].every(k => row.identity[k as keyof NativeKeyCaptureIdentity] === binding[k as keyof typeof binding])) return undefined;
        const secret = this.secrets.get(operationId); this.secrets.delete(operationId); row.deliveredAt = this.now(); return secret;
    }
    close() {this.closed = true;}
}
const clients: NativeSub2ApiClient[] = [], folders: string[] = [], journals: NativeKeyCaptureJournal[] = [];
afterEach(async () => {for (const c of clients.splice(0)) c.close(); for (const j of journals.splice(0)) j.close(); for (const folder of folders.splice(0)) await rm(folder, {recursive: true, force: true}); vi.restoreAllMocks();});

async function fixture(body?: DomainRecord | ((f: NativeKeyNormalizedFixture) => DomainRecord)) {
    const f = nativeKeyNormalizedFixture({contractDigest: 'sha256:' + 'b'.repeat(64)});
    const pending = f.claim(body ? f.request('createKey', typeof body === 'function' ? body(f) : body) : f.request()), operationId = pending.operationId;
    const op = f.state.operations[operationId]!, plan = op.fixed_plan as DomainRecord;
    const binding: RuntimeBinding = {profile: 'bff', environment: f.environment, instance: f.instance, epoch: f.epoch,
        native_commit: 'a'.repeat(40), native_artifact_sha256: 'b'.repeat(64), config_sha256: 'c'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1'};
    // Separate authority: this port authenticates original fixture bytes on every lookup.
    const lookup = vi.fn(async (id: string): Promise<DomainRecord | undefined> => {
        const source = f.originals.get(id), trusted = f.rows.get(id);
        if (!source || !trusted || trusted.revokedAt) return undefined;
        // Fixture source registration verifies its independent HMAC and immutable-original binding.
        const receipt = f.register(source, structuredClone(f.state));
        return {...receipt, source_raw_digest: trusted.rawDigest!};
    });
    const pair = generateKeyPairSync('ed25519');
    const authority: RawReceiptAuthority = {issuer: 'synthetic-original-key-source', keyId: 'synthetic-original-key-source-v1', publicKey: pair.publicKey,
        environment: f.environment, method: 'native_http_verifier', allowedKinds: ['native_key_create_receipt'], validUntil: '2026-12-03T14:00:00.000Z'};
    const posts: {method: string; url: string; body: string; authorization: boolean; idempotency: string | null}[] = [];
    let response: DomainRecord = {id: 88, user_id: 12, group_id: 101, name: plan.native_name!, status: 'active', key: SECRET};
    let mode: 'ok' | '401' | 'timeout' = 'ok', onPost: (() => void) | undefined;
    const fetcher = vi.fn(async (input: unknown, init?: RequestInit) => {
        const url = new URL(String(input));
        if (url.pathname === '/api/v1/auth/login') return new Response(JSON.stringify({code: 0, data: {access_token: 'SYNTHETIC_ONLY_NOT_VALID_B72CE2947ECF', user: {id: 12, role: 'user'}}}));
        const headers = new Headers(init?.headers);
        posts.push({method: init?.method ?? 'GET', url: String(url), body: String(init?.body), authorization: headers.get('authorization') === 'Bearer SYNTHETIC_ONLY_NOT_VALID_B72CE2947ECF', idempotency: headers.get('idempotency-key')});
        onPost?.();
        if (mode === '401') return new Response('', {status: 401});
        if (mode === 'timeout') return await new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(Error('SYNTHETIC_ABORT')), {once: true}));
        return new Response(JSON.stringify({code: 0, data: response}));
    });
    const client = new NativeSub2ApiClient({profile: 'bff', baseURL: 'https://native-original.invalid', now: () => Date.parse(f.now()), timeoutMs: 10,
        capabilityScopes: ['native.user.delegate','native.key.write','native.key.ip_allowlist'], writeSafety: {enabled: true, observe_only: false, verified: 'passed', evidenceRef: 'synthetic-fixed-create-capability'},
        dispatchStore: new MemorySingleDispatchStore(), groups: {official: '101', market: '201', quarantine: '301', standardGroupsVerified: true, restrictPublicGroups: true, noUngroupedKeys: true, noCrossGroupFallback: true, supplierOfficialOnly: true, evidenceRef: 'synthetic-group-policy'}}, fetcher);
    clients.push(client);
    const session = (await client.loginUser({alias: 'synthetic@accounts.anygrok.invalid', password: 'SYNTHETIC_ONLY_NOT_VALID_88DCF757EE0F', userId: '12'}, {operationId: 'synthetic-login', idempotencyKey: 'synthetic-login', actor: 'user:12'})).data!.sessionRef;
    const journal = new MemoryJournal(f.now);
    const persisted: {raw: Buffer; signature: string}[] = [];
    let ackMode: 'ok' | 'lost' | 'id' | 'digest' = 'ok';
    const persistence: SourceEvidencePersistencePort = {capabilityKinds: ['native_key_create_receipt'], environment: f.environment, persistOriginalReceipt: vi.fn(async input => {
        const proof = verifyRawEvidenceReceipt(input.rawBody, input.signature, f.environment, [authority], f.now());
        persisted.push({raw: Buffer.from(input.rawBody), signature: input.signature});
        if (ackMode === 'lost') throw Error('SYNTHETIC_ACK_LOST_AFTER_SAVE');
        return {evidenceId: ackMode === 'id' ? randomUUID() : proof.id, digest: ackMode === 'digest' ? H('wrong') : proof.payloadDigest};
    })};
    const options: NativeKeyOriginalExecutorOptions = {binding, policy: f.policy, client, readSnapshot: async () => structuredClone(f.state), lookupEvidence: lookup,
        resolveUserSession: vi.fn(async (consumerId, nativeUserId) => consumerId === f.ids.consumer && nativeUserId === '12' ? session : undefined), journal,
        signer: {issuer: authority.issuer, keyId: authority.keyId, privateKey: pair.privateKey}, persistence, now: f.now};
    const executor = new NativeKeyOriginalExecutor(options);
    return {...f, operationId, op, plan, binding, lookup, pair, authority, posts, client, journal, persisted, persistence, options, executor,
        patchResponse: (patch: DomainRecord) => {response = {...response, ...patch};}, setMode: (value: typeof mode) => {mode = value;}, onPost: (fn: () => void) => {onPost = fn;}, setAck: (value: typeof ackMode) => {ackMode = value;}};
}

function secretBinding(f: Awaited<ReturnType<typeof fixture>>) {return {userId: f.ids.user, sessionId: f.ids.session, keyRefId: f.ids.key};}

describe('original native Key executor: actual domain claim, real client, injected fetch', () => {
    it('captures one fixed native POST, signs strict eight fields and registers exact public-verifier identity', async () => {
        const f = await fixture(), before = canonicalNativeJSON(f.state);
        await expect(f.executor.preflight()).resolves.toBeUndefined();
        const result = await f.executor.execute(f.operationId);
        expect(result.status).toBe('registered'); expect(result.secretStored).toBe(true); expect(f.posts).toHaveLength(1);
        expect(f.posts[0]).toEqual({method: 'POST', url: 'https://native-original.invalid/api/v1/keys', body: JSON.stringify({name: f.plan.native_name, group_id: 101, ip_whitelist: []}), authorization: true, idempotency: 'native-control:' + f.operationId});
        const raw = f.persisted[0]!.raw, receipt = JSON.parse(raw.toString()), proof = verifyRawEvidenceReceipt(raw, f.persisted[0]!.signature, f.environment, [f.authority], f.now());
        expect(result.evidenceId).toBe(proof.id); expect(verify(null, raw, f.pair.publicKey, Buffer.from(f.persisted[0]!.signature, 'base64url'))).toBe(true);
        expect(Object.keys(receipt.payload).sort()).toEqual(['operation_id','consumer_id','native_user_id','native_key_id','group_id','marker','command_digest','dispatch_id'].sort());
        expect(receipt.target_digest).toBe(f.op.intent_digest); expect(receipt.payload.command_digest).toBe(H(f.plan)); expect(receipt.payload.dispatch_id).toBe(f.operationId);
        expect(receipt.source_ref).toBe('native-response-sha256:' + createHash('sha256').update(JSON.stringify({code: 0, data: {id: 88, user_id: 12, group_id: 101, name: f.plan.native_name, status: 'active', key: SECRET}})).digest('hex'));
        expect(Date.parse(receipt.expires_at) - Date.parse(receipt.issued_at)).toBe(86400000);
        expect(canonicalNativeJSON(f.state)).toBe(before); expect(JSON.stringify(result) + raw.toString()).not.toContain(SECRET);
        expect(await f.journal.take(f.operationId, secretBinding(f))).toBe(SECRET); expect(await f.journal.take(f.operationId, secretBinding(f))).toBeUndefined();
    });
    it('rejects non-UUID and object-shaped caller input before reads or writes', async () => {
        const f = await fixture(); for (const value of ['bad', {operationId: f.operationId, outcome: 'confirmed'}]) await expect(f.executor.execute(value as string)).rejects.toThrow('KEY_ORIGINAL_OPERATION_ID_REJECTED');
        expect(f.posts).toHaveLength(0); expect(f.journal.records.size).toBe(0);
    });
    it('rejects forged snapshot policy when independent signed registry is missing', async () => {
        const f = await fixture(); f.rows.clear(); expect((await f.executor.execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(0);
    });
    it('requires signed raw digest, exact namespace, authority method and current policy time', async () => {
        for (const patch of [{source_raw_digest: ''}, {epoch: 'other'}, {verification_method: 'manual_ops_approval'}, {expires_at: '2026-12-02T12:00:00.000Z'}, {verified_at: '2026-12-02T12:00:01.000Z'}, {revoked_at: '2026-12-02T12:00:00.000Z'}]) {
            const f = await fixture(); f.options.lookupEvidence = async id => ({...await f.lookup(id), ...patch});
            expect((await new NativeKeyOriginalExecutor(f.options).execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(0);
        }
    });
    it('binds policy contract to the configured native artifact', async () => {
        const f = await fixture(); f.options.binding = {...f.binding, native_artifact_sha256: 'd'.repeat(64)};
        expect((await new NativeKeyOriginalExecutor(f.options).execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(0);
    });
    it('rejects changed original plan and non-create operations before POST', async () => {
        for (const patch of [{kind: 'update_key'}, {fixed_plan_digest: 'e'.repeat(64)}, {send_fence: '2'}]) {
            const f = await fixture(); Object.assign(f.op, patch); expect((await f.executor.execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(0);
        }
    });
    it('declares exact nonnull expiry unsupported before durable reserve or POST', async () => {
        const f = await fixture(f => ({name: 'Expiry', policy: {...f.requestedPolicy(), expires_at: '2026-12-03T12:00:00.000Z'}}));
        expect((await f.executor.execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(0); expect(f.journal.records.size).toBe(0);
    });
    it('uses frozen access profile and supplier/IP restrictions in the fixed native POST', async () => {
        const f = await fixture(f => ({name: 'Scoped key', policy: {...f.requestedPolicy('market'), ip_allowlist: ['192.0.2.0/24']}}));
        f.patchResponse({group_id: 201}); const r = await f.executor.execute(f.operationId); expect(r.status).toBe('registered');
        expect(JSON.parse(f.posts[0]!.body)).toEqual({name: f.plan.native_name, group_id: 201, ip_whitelist: ['192.0.2.0/24']});
    });
    it('current supplier identity cannot dispatch a frozen market-group create', async () => {
        const f = await fixture(f => ({name: 'Scoped key', policy: f.requestedPolicy('market')}));
        f.state.users[f.ids.user]!.supplierId = randomUUID();
        expect((await f.executor.execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(0); expect(f.journal.records.size).toBe(0);
    });
    it('fails permanent journal reserve before native POST', async () => {
        const f = await fixture(); f.journal.failReserve = true; expect((await f.executor.execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(0);
    });
    it('rechecks original session and owner after a delayed journal reservation', async () => {
        for (const revoke of ['session','owner','barrier']) {
            const f = await fixture(); f.journal.beforeReserve = async () => {if (revoke === 'session') Object.values(f.state.sessions)[0]!.revokedAt = f.now(); if (revoke === 'owner') f.state.users[f.ids.user]!.status = 'suspended'; if (revoke === 'barrier') f.state.consumers[f.ids.consumer]!.barrier = true;};
            expect((await f.executor.execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(0); expect(f.journal.records.has(f.operationId)).toBe(true);
        }
    });
    it('close during delayed reserve permanently cancels this send without closing shared dependencies', async () => {
        const f = await fixture(); f.journal.beforeReserve = async () => {f.executor.close();};
        expect((await f.executor.execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(0); expect(f.journal.closed).toBe(false); expect((await f.client.listKeys('invalid-session')).error?.code).not.toBe('disabled');
    });
    it('rechecks domain dispatch freshness after delegation and refuses changed/held admission', async () => {
        const f = await fixture(); f.options.resolveUserSession = async () => {f.advance(31); return 'unavailable';};
        expect((await new NativeKeyOriginalExecutor(f.options).execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(0); expect(f.journal.records.has(f.operationId)).toBe(true);
    });
    it.each([{key: ''}, {user_id: 13}, {group_id: 201}, {name: 'different-marker'}, {status: 'inactive'}])('retains unknown for wrong or secretless original native response %j', async patch => {
        const f = await fixture(); f.patchResponse(patch); const r = await f.executor.execute(f.operationId);
        expect(r).toEqual({status: 'result_unknown', operationId: f.operationId, secretStored: false}); expect(f.posts).toHaveLength(1); expect(f.persisted).toHaveLength(0); expect((await f.journal.load(f.operationId))!.capture).toBeUndefined();
    });
    it('timeout and unauthorized writes stay unknown and duplicate execution never sends again', async () => {
        for (const mode of ['timeout','401'] as const) {const f = await fixture(); f.setMode(mode); expect((await f.executor.execute(f.operationId)).status).toBe('result_unknown'); expect((await f.executor.execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(1); expect(f.persisted).toHaveLength(0);}
    });
    it('capture commit failure keeps durable unknown fence and discards the client secret', async () => {
        const f = await fixture(); f.journal.failCommit = true; expect((await f.executor.execute(f.operationId)).status).toBe('result_unknown');
        const keyRef = 'key_' + createHash('sha256').update(f.operationId).digest('hex').slice(0, 32);
        expect(f.client.takeKeySecret(keyRef)).toBeUndefined(); f.journal.failCommit = false;
        expect((await f.executor.execute(f.operationId)).status).toBe('result_unknown'); expect(f.posts).toHaveLength(1); expect(f.persisted).toHaveLength(0);
    });
    it('ACK saved then lost recovers the exact original bytes/signature with one POST and no retime', async () => {
        const f = await fixture(); f.setAck('lost'); const first = await f.executor.execute(f.operationId); expect(first.status).toBe('captured'); expect(first.secretStored).toBe(true);
        const original = await f.journal.load(f.operationId); f.advance(3); f.hold(f.operationId); f.setAck('ok');
        const second = await new NativeKeyOriginalExecutor(f.options).execute(f.operationId); expect(second.status).toBe('registered'); expect(f.posts).toHaveLength(1);
        expect(f.persisted[1]!.raw.equals(f.persisted[0]!.raw)).toBe(true); expect(f.persisted[1]!.signature).toBe(f.persisted[0]!.signature); expect((await f.journal.load(f.operationId))!.capture).toEqual(original!.capture);
    });
    it('rejects fake registry ACK evidence IDs and payload digests', async () => {
        for (const mode of ['id','digest'] as const) {const f = await fixture(); f.setAck(mode); expect((await f.executor.execute(f.operationId)).status).toBe('captured'); expect((await f.journal.load(f.operationId))!.registered).toBeUndefined(); expect(await f.journal.take(f.operationId, secretBinding(f))).toBeUndefined(); expect(f.posts).toHaveLength(1);}
    });
    it('stale captured recovery cannot mint fresh proof or re-POST after five minutes', async () => {
        const f = await fixture(); f.setAck('lost'); await f.executor.execute(f.operationId); const capture = (await f.journal.load(f.operationId))!.capture;
        f.advance(301); f.setAck('ok'); const r = await new NativeKeyOriginalExecutor(f.options).execute(f.operationId);
        expect(r).toEqual({status: 'captured', operationId: f.operationId, secretStored: false}); expect(f.posts).toHaveLength(1); expect(f.persisted).toHaveLength(1); expect((await f.journal.load(f.operationId))!.capture).toEqual(capture);
    });
    it('a registry ACK delayed beyond ingress freshness cannot advertise registration or a live secret', async () => {
        const f = await fixture(), persist = f.persistence.persistOriginalReceipt;
        f.persistence.persistOriginalReceipt = async input => {const ack = await persist(input); f.advance(301); return ack;};
        expect(await f.executor.execute(f.operationId)).toEqual({status: 'captured', operationId: f.operationId, secretStored: false});
        expect((await f.journal.load(f.operationId))!.registered).toBeUndefined(); expect(f.posts).toHaveLength(1);
    });
    it('actual encrypted file journal survives reopen, recovers one POST and delivers once to exact binding', async () => {
        const f = await fixture(), directory = await mkdtemp(path.join(os.tmpdir(), 'anygrok-key-original-')); folders.push(directory);
        const encryptionKey = randomBytes(32), journal = await FileNativeKeyCaptureJournal.open({directory, encryptionKey, now: f.now}); journals.push(journal);
        f.options.journal = journal; f.setAck('lost'); f.onPost(() => f.advance(2));
        expect((await new NativeKeyOriginalExecutor(f.options).execute(f.operationId)).status).toBe('captured'); journal.close();
        const encrypted = (await Promise.all((await readdir(directory)).filter(name => name.endsWith('.json')).map(name => readFile(path.join(directory, name), 'utf8')))).join('');
        expect(encrypted.length).toBeGreaterThan(0); expect(encrypted).not.toContain(SECRET); expect(encrypted).not.toContain(f.persisted[0]!.raw.toString('base64'));
        const reopened = await FileNativeKeyCaptureJournal.open({directory, encryptionKey, now: f.now}); journals.push(reopened); f.options.journal = reopened; f.setAck('ok');
        const r = await new NativeKeyOriginalExecutor(f.options).execute(f.operationId); expect(r.status).toBe('registered'); expect(f.posts).toHaveLength(1);
        expect(await reopened.take(f.operationId, {...secretBinding(f), sessionId: randomUUID()})).toBeUndefined(); expect(await reopened.take(f.operationId, secretBinding(f))).toBe(SECRET); expect(await reopened.take(f.operationId, secretBinding(f))).toBeUndefined();
        expect(await reopened.load(f.operationId)).not.toHaveProperty('secret'); expect(f.persisted[1]!.raw.equals(f.persisted[0]!.raw)).toBe(true);
    });
});
