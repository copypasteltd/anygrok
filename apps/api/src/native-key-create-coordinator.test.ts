import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {createHmac, generateKeyPairSync, randomUUID, sign} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {registerEvidence, type DomainRecord, type EvidenceInput, type PlatformState} from '@anygrok/domain';
import {admitSessionProposal, currentNormalizedProposalContext, createNormalizedStoreUnit, replayAuthoritativeProposal, VerifierPersistencePort,
    signNormalizedUnit, verifyRawEvidenceReceipt, normalizedDigest, type PlatformStore, type RelationalTransaction, type TrustedNormalizedEvidence,
    type VerifiedCommandProposal, type VerifierServiceOptions, type RawReceiptAuthority} from '@anygrok/db';
import {NativeSub2ApiClient, MemorySingleDispatchStore, canonicalNativeJSON, type NativeFetch, type RuntimeBinding} from '@anygrok/sub2api-adapter';
import {nativeKeyNormalizedFixture} from '../../../packages/db/tests/fixtures/native-key-normalized-fixture.js';
import {NativeSourceAttestor} from '../../worker/src/native-source-attestor.js';
import type {NativeEvidenceObservation} from '../../worker/src/native-evidence.js';
import {createNativeKeyEvidenceRuntime} from './native-key-evidence-runtime.js';
import {createNativeKeyCreateRuntime} from './native-key-create-runtime.js';
import {NativeKeyCoordinator} from './native-key-coordinator.js';

const dirs: string[] = [], resources: {close(): unknown}[] = [];
const rec = (value: unknown): DomainRecord => value as DomainRecord;
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {status});
let realFetch: {mock: {calls: unknown[][]}};
beforeEach(() => {realFetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('REAL_NETWORK_FORBIDDEN'));});
afterEach(async () => {expect(realFetch).not.toHaveBeenCalled(); for (const item of resources.splice(0)) item.close(); vi.restoreAllMocks(); for (const dir of dirs.splice(0)) await rm(dir, {recursive: true, force: true});});
async function fixture(options: {secretReady?: boolean} = {}) {
    const f = nativeKeyNormalizedFixture({contractDigest: 'sha256:' + 'b'.repeat(64)}), keys = generateKeyPairSync('ed25519'), unitKeys = generateKeyPairSync('ed25519');
    const dir = await mkdtemp(path.join(os.tmpdir(), 'anygrok-create-coordinator-')); dirs.push(dir);
    const binding: RuntimeBinding = {profile: 'bff', environment: f.environment, instance: f.instance, epoch: f.epoch, native_commit: 'a'.repeat(40),
        native_artifact_sha256: 'b'.repeat(64), config_sha256: 'c'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1'};
    const sessionKey = 'synthetic-fixture-session-index', csrf = 'synthetic-caller-csrf', proof = {token: f.ids.session, csrfToken: csrf, origin: 'https://app.example.invalid'};
    const session = f.state.sessions[createHmac('sha256', sessionKey).update(f.ids.session).digest('hex')]!; session.csrfToken = csrf;
    const contexts: string[] = [], prepared: string[] = [], sourceCalls: string[] = [], nativeCalls: string[] = [], persisted: string[] = [];
    let revision = 0, inside = false, tail: Promise<unknown> = Promise.resolve(), rejectCommit = false, revokeAfterClaim = false, denyRegistryOriginal = false;
    let sourceMode: 'ok' | 'unknown' | 'lost-ack' | 'wrong-consumer' | 'bad-signature' = 'ok', lookupMissing = false, readUnavailable = false, readyUnavailable = false;
    const registryRows = new Map<string, DomainRecord>(Object.entries(f.state.evidenceRecords).map(([id, row]) => [id, structuredClone(row)]));
    const store: PlatformStore = {
        async read() {await tail; return structuredClone(f.state);},
        transaction<T>(run: (state: PlatformState) => T | Promise<T>): Promise<T> {
            const context = currentNormalizedProposalContext();
            const work = tail.then(async () => {
                const before = structuredClone(f.state), after = structuredClone(before); inside = true;
                let value: T; try {value = await run(after);} finally {inside = false;}
                const at = f.now(), unit = createNormalizedStoreUnit(before, after, {environment: f.environment, expectedRevision: String(revision), issuedAt: at, expiresAt: new Date(Date.parse(at) + 30000).toISOString()});
                if (unit.changes.length || unit.supplemental.length) {
                    if (rejectCommit) throw Error('SYNTHETIC_PREPARED_COMMIT_UNAVAILABLE'); expect(context).toBeDefined(); contexts.push(context!.kind);
                    let proposal: VerifiedCommandProposal = {id: unit.id, environment: f.environment, expectedRevision: String(revision), expectedStateDigest: unit.stateDigest,
                        kind: context!.kind, subjectId: context!.subjectId, actorSessionId: context!.actorSessionId, operationId: context!.operationId, input: context!.input,
                        evidenceId: context!.evidenceId, evidenceIds: context!.evidenceIds, generatedIds: context!.generatedIds, occurredAt: context!.occurredAt, expiresAt: unit.expiresAt,
                        ...(context!.nativeKeyMetadata ? {nativeKeyMetadata: context!.nativeKeyMetadata} : {}), ...(context!.receiptMetadata ? {receiptMetadata: context!.receiptMetadata} : {})};
                    const lookup = async (id: string) => denyRegistryOriginal && f.rows.get(id)?.kind === 'native_key_create_receipt' ? undefined : f.rows.get(id);
                    const options: VerifierServiceOptions = {environment: f.environment, serviceToken: 'synthetic-verifier', sessionHmacKey: sessionKey,
                        allowedSessionOrigins: {app: proof.origin, ops: 'https://ops.example.invalid'}, nativeKeyPolicy: f.policy,
                        signer: {issuer: 'synthetic-unit', keyId: 'unit-1', privateKey: unitKeys.privateKey, publicKey: unitKeys.publicKey}, trustedSourceIssuers: [], trustedCommandIssuers: [],
                        readSnapshot: async () => ({state: structuredClone(before), revision: String(revision)}), lookup, loadProposal: async () => proposal,
                        persistProposal: async () => {throw Error('NOT_HTTP');}, transaction: async () => {throw Error('NOT_REAL_PG');}, now: f.now};
                    if (proposal.kind === 'native_key_claim') proposal = admitSessionProposal(before, proposal, context!.sessionProof, options, at);
                    const tx: RelationalTransaction = {async $executeRaw(q: TemplateStringsArray, ..._v: unknown[]) {expect(q.join('?')).toContain('normalized_prepared_units'); prepared.push(unit.id); return 1;},
                        async $queryRaw<T>(_q: TemplateStringsArray, ..._v: unknown[]): Promise<T> {return [{unit_digest: unit.digest.slice(7), state_digest: unit.stateDigest.slice(7)}] as T;}};
                    await new VerifierPersistencePort(tx, [{issuer: 'synthetic-unit', keyId: 'unit-1', environment: f.environment, publicKey: unitKeys.publicKey}], f.environment, lookup,
                        u => replayAuthoritativeProposal(options, u)).persist(signNormalizedUnit(unit, {issuer: 'synthetic-unit', keyId: 'unit-1', privateKey: unitKeys.privateKey}));
                }
                Object.assign(f.state, structuredClone(after)); revision++;
                if (revokeAfterClaim && context?.kind === 'native_key_claim') Object.values(f.state.sessions)[0]!.revokedAt = at;
                return structuredClone(value);
            }); tail = work.catch(() => {}); return work;
        }, async close() {await tail;},
    };
    let native: DomainRecord | undefined;
    const nativeFetch = (profile: string): NativeFetch => async (input, init) => {
        expect(inside).toBe(false); const u = new URL(String(input)); nativeCalls.push(profile + ':' + (init?.method ?? 'GET') + ':' + u.pathname);
        if (u.pathname === '/api/v1/auth/login') return json({code: 0, data: {access_token: 'synthetic-' + profile + '-jwt', user: {id: 12, role: 'user'}}});
        if (u.pathname === '/api/v1/keys' && (!init?.method || init.method === 'GET')) {
            if (readUnavailable) return json({}, 503); return json({code: 0, data: {items: native ? [native] : [], total: native ? 1 : 0, page: 1, pages: 1, page_size: 100}});
        }
        throw Error('BFF_DIRECT_CREATE_FORBIDDEN');
    };
    const config = {baseURL: 'https://native.synthetic.invalid', dispatchStore: new MemorySingleDispatchStore(), capabilityScopes: ['native.read', 'native.user.delegate', 'native.key.write', 'native.key.ip_allowlist'],
        writeSafety: {enabled: true, observe_only: false, verified: 'passed' as const, evidenceRef: 'synthetic-manifest'},
        groups: {official: '101', market: '201', quarantine: '301', standardGroupsVerified: true, restrictPublicGroups: true, noUngroupedKeys: true, noCrossGroupFallback: true, supplierOfficialOnly: true, evidenceRef: f.policy.evidenceRef}};
    const client = new NativeSub2ApiClient({...config, profile: 'bff'}, nativeFetch('bff'));
    const independent = new NativeSub2ApiClient({...config, profile: 'source-verifier', dispatchStore: new MemorySingleDispatchStore()}, nativeFetch('readback-source')); resources.push(client, independent);
    const login = async (c: NativeSub2ApiClient) => (await c.loginUser({alias: 'synthetic@accounts.anygrok.invalid', password: 'SYNTHETIC_ONLY_NOT_VALID_E1F55FE67147', userId: '12'}, {operationId: randomUUID(), idempotencyKey: randomUUID(), actor: 'user:12'})).data!.sessionRef;
    const bffSession = await login(client), sourceSession = await login(independent); nativeCalls.length = 0;
    const authority: RawReceiptAuthority = {keyId: 'source-1', issuer: 'independent-caller-fixture', publicKey: keys.publicKey, environment: f.environment,
        method: 'native_http_verifier', allowedKinds: ['native_key_create_receipt', 'native_key_readback', ...(options.secretReady ? ['native_key_secret_ready', 'native_key_secret_consumption'] : [])], validUntil: '2026-12-03T12:00:00.000Z'};
    function row(e: TrustedNormalizedEvidence): DomainRecord {
        const value = registerEvidence(structuredClone(f.state), {evidence_id: e.id, kind: e.kind, subject_id: e.subjectId, target_digest: e.targetDigest!, payload: e.payload,
            environment: e.environment, instance: e.instance!, epoch: e.epoch!, issued_at: e.issuedAt, expires_at: e.expiresAt, source_ref: e.sourceRef, simulation: false},
            {now: f.now, id: randomUUID}, {authorityId: e.issuer, method: e.method, environment: e.environment, allowedKinds: [e.kind], verify: () => true});
        value.source_raw_digest = e.rawDigest!; return value;
    }
    const attestor = new NativeSourceAttestor({binding, allowedKinds: ['native_key_readback'], keyId: authority.keyId, issuer: authority.issuer, privateKey: keys.privateKey,
        serviceToken: 'SYNTHETIC_ONLY_NOT_VALID_248D8AB90671', registryEndpoint: 'https://registry.synthetic.invalid/evidence-receipt', now: f.now, readSnapshot: store.read, client: independent,
        resolveUserSession: async () => sourceSession, lookupEvidence: async id => registryRows.get(id), keySource: {supported: true}, probeRegistry: async () => {}});
    const originalCaptures = new Map<string, {raw_body_base64: string; signature: string}>();
    const serviceFetch: NativeFetch = async (input, init = {}) => {
        expect(inside).toBe(false); const u = new URL(String(input)), body = init.body === undefined ? {} : JSON.parse(String(init.body)) as DomainRecord;
        if (u.pathname === '/source-evidence/ready') return json({environment: f.environment, capability_kinds: [...authority.allowedKinds], database: 'registry-readable', cash_effect: 'none'});
        if (u.pathname === '/native-keys/capabilities') {
            sourceCalls.push('capabilities'); const payload = {schema_version: 'anygrok.native-key-create-capabilities.v1', challenge: body.challenge, binding, profile: 'bff', strategy: 'original-native-key-create-v1',
                registry_endpoint: 'https://registry.synthetic.invalid/evidence-receipt', registry_status: 'ready', kinds: ['native_key_create_receipt', ...(options.secretReady ? ['native_key_secret_ready', 'native_key_secret_consumption'] : [])], issued_at: f.now(), expires_at: new Date(Date.parse(f.now()) + 60000).toISOString(), key_id: authority.keyId};
            return json({...payload, signature: sign(null, Buffer.from(canonicalNativeJSON(payload)), keys.privateKey).toString('base64url')});
        }
        if (u.pathname === '/native-keys/create') {
            sourceCalls.push('execute'); expect(Object.keys(body)).toEqual(['operation_id']); const id = String(body.operation_id), op = f.state.operations[id]!;
            expect(op).toBeDefined(); expect(contexts[0]).toBe('native_key_claim'); expect(prepared.length).toBeGreaterThan(0); // committed typed original claim
            if (sourceMode === 'unknown') return json({status: 'result_unknown', operation_id: id, hold: true, code: 'KEY_CREATE_RESULT_UNKNOWN'}, 409);
            const plan = rec(op.fixed_plan);
            native = {id: 88, user_id: 12, group_id: 101, name: plan.native_name!, status: 'active', key: 'synthetic-secret-never-in-caller-state', expires_at: null, ip_whitelist: [], quota: 0};
            const payload = {operation_id: id, consumer_id: sourceMode === 'wrong-consumer' ? randomUUID() : f.ids.consumer, native_user_id: '12', native_key_id: '88',
                group_id: '101', marker: plan.native_name, command_digest: 'sha256:' + op.fixed_plan_digest, dispatch_id: id};
            const envelope = {schema_version: 'anygrok.evidence-receipt.v1', event_id: 'original/' + id, key_id: authority.keyId, kind: 'native_key_create_receipt', subject_id: id,
                target_digest: op.intent_digest, payload, environment: f.environment, instance: f.instance, epoch: f.epoch, issued_at: f.now(), expires_at: new Date(Date.parse(f.now()) + 86400000).toISOString(),
                source_ref: 'native-response-sha256:' + 'd'.repeat(64), simulation: false};
            const raw = Buffer.from(JSON.stringify(envelope, null, 2)), capture = {raw_body_base64: raw.toString('base64'), signature: sign(null, raw, keys.privateKey).toString('base64url')};
            originalCaptures.set(id, capture); if (sourceMode === 'lost-ack') {const e = verifyRawEvidenceReceipt(raw, capture.signature, f.environment, [authority], f.now()); f.rows.set(e.id, e); registryRows.set(e.id, row(e)); throw Error('SYNTHETIC_SOURCE_REPLY_LOST_AFTER_NATIVE');}
            if (sourceMode === 'bad-signature') capture.signature = sign(null, Buffer.from('other'), keys.privateKey).toString('base64url'); return json(capture);
        }
        if (u.pathname.startsWith('/native-keys/original/')) {
            sourceCalls.push('lookup'); expect(init.method).toBe('GET'); const id = u.pathname.split('/').at(-1)!;
            if (lookupMissing || !originalCaptures.has(id)) return json({status: 'result_unknown', operation_id: id, hold: true, code: 'KEY_CREATE_RESULT_UNKNOWN'}, 409);
            return json(originalCaptures.get(id));
        }
        if (u.pathname === '/native-keys/secret-ready') {
            sourceCalls.push('secret-ready'); expect(options.secretReady).toBe(true); expect(Object.keys(body)).toEqual(['create_operation_id']);
            const id = String(body.create_operation_id); if (readyUnavailable) return json({status: 'result_unknown', operation_id: id, hold: true, code: 'KEY_SECRET_RESULT_UNKNOWN'}, 409);
            const op = f.state.operations[id]!, key = f.state.keys[String(op.subject_id)]!, at = f.now(), expires = new Date(Date.parse(at) + 120000).toISOString();
            expect(op.status).toBe('succeeded'); expect(op.native_create_receipt_evidence_id).toBeDefined();
            const envelope = {schema_version: 'anygrok.evidence-receipt.v1', event_id: 'ready/' + id, key_id: authority.keyId, kind: 'native_key_secret_ready', subject_id: id, target_digest: op.intent_digest,
                environment: f.environment, instance: f.instance, epoch: f.epoch, issued_at: at, expires_at: expires, source_ref: 'native-key-secret-store-sha256:' + 'e'.repeat(64), simulation: false,
                payload: {create_operation_id: id, key_ref_id: op.subject_id, user_id: op.user_id, consumer_id: op.consumer_id, session_id: op.request_session_id, native_user_id: '12', native_key_id: key.native_id,
                    native_namespace: {environment: f.environment, instance: f.instance, epoch: f.epoch}, expires_at: expires}};
            const raw = Buffer.from(canonicalNativeJSON(envelope)); return json({raw_body_base64: raw.toString('base64'), signature: sign(null, raw, keys.privateKey).toString('base64url')});
        }
        if (u.pathname === '/native-evidence/capabilities') return json(await attestor.readiness(String(body.challenge), body.required_kinds as string[]));
        if (u.pathname === '/native-evidence/readback') {try {return json(await attestor.attest(body.expected_receipt as unknown as EvidenceInput, body.observed_source as unknown as NativeEvidenceObservation));} catch {return json({}, 422);}}
        if (u.pathname === '/evidence-receipt') {
            const raw = Buffer.from(String(body.raw_body_base64), 'base64'), e = verifyRawEvidenceReceipt(raw, String(body.signature), f.environment, [authority], f.now());
            f.rows.set(e.id, structuredClone(e)); registryRows.set(e.id, row(e)); persisted.push(e.kind); return json({evidence_id: e.id, digest: e.payloadDigest}, 201);
        }
        throw Error('UNEXPECTED_SOURCE_ROUTE');
    };
    const publicKey = keys.publicKey.export({type: 'spki', format: 'pem'}).toString(), createFile = path.join(dir, 'create.json'), evidenceFile = path.join(dir, 'readback.json');
    await writeFile(createFile, JSON.stringify({schema_version: 'anygrok.native-key-create-source.v1', binding, source_endpoint: 'https://source.synthetic.invalid/native-keys/create', registry_endpoint: 'https://registry.synthetic.invalid/evidence-receipt',
        authorities: [{key_id: authority.keyId, issuer: authority.issuer, public_key: publicKey, allowed_kinds: ['native_key_create_receipt', ...(options.secretReady ? ['native_key_secret_ready', 'native_key_secret_consumption'] : [])], valid_until: authority.validUntil}]}));
    await writeFile(evidenceFile, JSON.stringify({schema_version: 'anygrok.native-key-evidence.v1', binding, attestor_endpoint: 'https://source.synthetic.invalid/native-evidence/readback', registry_endpoint: 'https://registry.synthetic.invalid/evidence-receipt',
        authorities: [{key_id: authority.keyId, issuer: authority.issuer, public_key: publicKey, allowed_kinds: ['native_key_readback'], valid_until: authority.validUntil}]}));
    const createSource = (await createNativeKeyCreateRuntime({NATIVE_KEY_CREATE_SOURCE_CONFIG: createFile, NATIVE_KEY_CREATE_SOURCE_TOKEN: 'SYNTHETIC_ONLY_NOT_VALID_7530F40C80D1', NATIVE_KEY_REGISTRY_TOKEN: 'SYNTHETIC_ONLY_NOT_VALID_48BACEAB6CEF'}, binding, {fetcher: serviceFetch, now: f.now}))!;
    const evidence = (await createNativeKeyEvidenceRuntime({NATIVE_KEY_EVIDENCE_CONFIG: evidenceFile, NATIVE_KEY_ATTESTOR_TOKEN: 'SYNTHETIC_ONLY_NOT_VALID_248D8AB90671', NATIVE_KEY_REGISTRY_TOKEN: 'SYNTHETIC_ONLY_NOT_VALID_48BACEAB6CEF'}, binding, {fetcher: serviceFetch, now: f.now}))!;
    sourceCalls.length = 0;
    const coordinator = (withSource = true) => {const value = new NativeKeyCoordinator({store, client, policy: f.policy, evidence, ...(withSource ? {createSource} : {}), resolveUserSession: async () => bffSession, now: f.now}); resources.push(value); return value;};
    return {f, proof, session, contexts, prepared, sourceCalls, nativeCalls, persisted, originalCaptures, registryRows, createSource, evidence, binding, coordinator,
        setMode: (value: typeof sourceMode) => {sourceMode = value;}, setReadyUnavailable: (value: boolean) => {readyUnavailable = value;}, setReadUnavailable: (value: boolean) => {readUnavailable = value;}, setLookupMissing: (value: boolean) => {lookupMissing = value;},
        setDenyRegistryOriginal: (value: boolean) => {denyRegistryOriginal = value;}, setRejectCommit: (value: boolean) => {rejectCommit = value;}, setRevokeAfterClaim: (value: boolean) => {revokeAfterClaim = value;},
        getNative: () => native, setNative: (value: DomainRecord) => {native = value;}};
}
const operation = (result: unknown) => rec(rec(rec(result).body).operation);
test('create crosses real session admission typed claim original receipt full independent readback and prepared replay', async () => {
    const x = await fixture(), request = x.f.request(), c = x.coordinator(); expect(c.supportsCreate).toBe(true); expect(c.allowedOperations).toContain('createKey');
    const result = await c.execute('createKey', x.f.actor, request.input, x.proof), op = operation(result), key = x.f.state.keys[String(op.subject_id)]!;
    expect(op.status).toBe('succeeded'); expect(op.subject_id).not.toBe(request.keyRefUuid); expect(key.native_id).toBe('88'); expect(key.name).toBe('Synthetic normalized key');
    expect(x.contexts).toEqual(['native_key_claim', 'native_key_original_receipt', 'native_key_apply']); expect(x.prepared).toHaveLength(3);
    expect(x.persisted).toEqual(['native_key_create_receipt', 'native_key_readback']); expect(x.sourceCalls.filter(v => v === 'execute')).toHaveLength(1);
    expect(x.nativeCalls).toContain('readback-source:GET:/api/v1/keys'); expect(x.nativeCalls.some(v => v.includes(':POST:/api/v1/keys'))).toBe(false);
    expect(key.secret_delivery_available).toBe(false); expect(JSON.stringify(result) + JSON.stringify(x.f.state)).not.toContain('synthetic-secret-never-in-caller-state');
});
test('without configured create port only existing mutation capabilities remain open', async () => {
    const x = await fixture(), c = x.coordinator(false); expect(c.supportsCreate).toBe(false); expect(c.allowedOperations).toEqual(['updateKey', 'revokeKey']);
    await expect(c.execute('createKey', x.f.actor, x.f.request().input, x.proof)).rejects.toThrow('NATIVE_KEY_CREATION_DELIVERY_UNAVAILABLE'); expect(x.sourceCalls).toEqual([]);
});
test('invalid real proof and rejected prepared claim prevent every create source call', async () => {
    for (const mode of ['proof', 'prepare']) {const x = await fixture(), request = x.f.request(); if (mode === 'prepare') x.setRejectCommit(true);
        await expect(x.coordinator().execute('createKey', x.f.actor, request.input, mode === 'proof' ? {...x.proof, token: 'forged'} : x.proof)).rejects.toThrow();
        expect(x.sourceCalls).toEqual([]); expect(Object.keys(x.f.state.operations)).toHaveLength(0);}
});
test('stale current session or policy before dispatch yields zero create source calls', async () => {
    for (const mode of ['revoked-session', 'expired-policy', 'postclaim-revocation']) {const x = await fixture(), request = x.f.request();
        if (mode === 'revoked-session') x.session.revokedAt = x.f.now(); if (mode === 'expired-policy') x.f.state.evidenceRecords[x.f.policy.evidenceRef]!.expires_at = x.f.now();
        if (mode === 'postclaim-revocation') x.setRevokeAfterClaim(true); await x.coordinator().execute('createKey', x.f.actor, request.input, x.proof).catch(() => undefined);
        expect(x.sourceCalls, mode).toEqual([]);}
});
test('unknown source duplicate and restart only query original capture and never reissue native execution', async () => {
    const x = await fixture(), request = x.f.request(), c = x.coordinator(); x.setMode('unknown');
    const first = await c.execute('createKey', x.f.actor, request.input, x.proof), id = String(operation(first).operation_id);
    expect(x.f.state.operations[id]!.status).toBe('result_unknown'); expect(x.f.state.keys[String(operation(first).subject_id)]!.native_id).toBeUndefined();
    await c.execute('createKey', x.f.actor, request.input, x.proof); c.close(); x.f.advance(); await x.coordinator().reconcilePending();
    expect(x.sourceCalls.filter(v => v === 'execute')).toHaveLength(1); expect(x.sourceCalls.filter(v => v === 'lookup')).toHaveLength(2); expect(x.nativeCalls).toHaveLength(0);
});
test('lost source acknowledgement recovers on restart from immutable original capture then independent readback', async () => {
    const x = await fixture(), request = x.f.request(), c = x.coordinator(); x.setMode('lost-ack');
    const first = await c.execute('createKey', x.f.actor, request.input, x.proof), id = String(operation(first).operation_id); expect(x.f.state.operations[id]!.status).toBe('result_unknown');
    c.close(); x.f.advance(); await x.coordinator().reconcilePending(); expect(x.f.state.operations[id]!.status).toBe('succeeded'); expect(x.sourceCalls.filter(v => v === 'execute')).toHaveLength(1); expect(x.sourceCalls).toContain('lookup');
});
test('bad original signature foreign payload and missing independent registry proof stay held without owner-marker adoption', async () => {
    for (const mode of ['bad-signature', 'wrong-consumer', 'registry-proof'] as const) {const x = await fixture(), request = x.f.request(); if (mode === 'registry-proof') x.setDenyRegistryOriginal(true); else x.setMode(mode);
        const result = await x.coordinator().execute('createKey', x.f.actor, request.input, x.proof), op = operation(result), stored = x.f.state.operations[String(op.operation_id)]!, key = x.f.state.keys[String(op.subject_id)]!;
        expect(op.status, mode).toBe('result_unknown'); expect(stored.native_create_receipt_evidence_id, mode).toBeUndefined(); expect(key.native_id, mode).toBeUndefined(); expect(key.secret_delivery_available).toBe(false);
        expect(x.nativeCalls, mode).toHaveLength(0);}
});
test('original capture alone cannot succeed or map marker-matching ID89; recovery demands capture ID88', async () => {
    const x = await fixture(), request = x.f.request(), c = x.coordinator(); x.setReadUnavailable(true);
    const first = await c.execute('createKey', x.f.actor, request.input, x.proof), op = operation(first), id = String(op.operation_id); expect(op.status).toBe('result_unknown');
    expect(x.f.state.operations[id]!.native_create_receipt_evidence_id).toBeDefined(); const original = {...x.getNative()!}; x.setNative({...original, id: 89}); x.setReadUnavailable(false); x.f.advance();
    await x.coordinator().reconcilePending(); expect(x.f.state.operations[id]!.status).toBe('result_unknown'); expect(x.f.state.keys[String(op.subject_id)]!.native_id).toBeUndefined();
    x.setNative(original); x.f.advance(); await x.coordinator().reconcilePending(); expect(x.f.state.operations[id]!.status).toBe('succeeded'); expect(x.sourceCalls.filter(v => v === 'execute')).toHaveLength(1);
});

test('confirmed original create publishes independent signed readiness through actual receipt ingress replay without mutating key availability', async () => {
    const x = await fixture({secretReady: true}), request = x.f.request(), result = await x.coordinator().execute('createKey', x.f.actor, request.input, x.proof), op = operation(result);
    expect(op.status).toBe('succeeded'); expect(x.contexts).toEqual(['native_key_claim', 'native_key_original_receipt', 'native_key_apply', 'receipt_ingress']); expect(x.prepared).toHaveLength(4);
    const ready = Object.values(x.f.state.evidenceRecords).find(e => e.kind === 'native_key_secret_ready'); expect(ready?.subject_id).toBe(op.operation_id);
    expect(Object.values(x.f.state.serviceInbox).some(e => e.kind === 'native_key_secret_ready' && e.status === 'accepted')).toBe(true);
    expect(x.f.state.keys[String(op.subject_id)]!.secret_delivery_available).toBe(false); expect(x.sourceCalls.filter(v => v === 'secret-ready')).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain('synthetic-secret-never-in-caller-state');
});
test('recovered original publishes readiness only after terminal independent readback; unavailable readiness never reopens create', async () => {
    const x = await fixture({secretReady: true}), request = x.f.request(), first = x.coordinator(); x.setReadUnavailable(true);
    const result = await first.execute('createKey', x.f.actor, request.input, x.proof), op = operation(result); expect(op.status).toBe('result_unknown'); expect(x.sourceCalls).not.toContain('secret-ready');
    first.close(); x.setReadUnavailable(false); x.f.advance(); await x.coordinator().reconcilePending(); expect(x.f.state.operations[String(op.operation_id)]!.status).toBe('succeeded');
    expect(x.sourceCalls.filter(v => v === 'execute')).toHaveLength(1); expect(x.sourceCalls.filter(v => v === 'secret-ready')).toHaveLength(1);
    expect(Object.values(x.f.state.evidenceRecords).some(e => e.kind === 'native_key_secret_ready')).toBe(true);
    const unavailable = await fixture({secretReady: true}); unavailable.setReadyUnavailable(true); const noReady = await unavailable.coordinator().execute('createKey', unavailable.f.actor, unavailable.f.request().input, unavailable.proof), confirmed = operation(noReady);
    expect(confirmed.status).toBe('succeeded'); expect(unavailable.f.state.keys[String(confirmed.subject_id)]!.secret_delivery_available).toBe(false);
    expect(Object.values(unavailable.f.state.evidenceRecords).some(e => e.kind === 'native_key_secret_ready')).toBe(false);
});
