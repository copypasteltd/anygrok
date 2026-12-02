import {expect, test, vi} from 'vitest';
import {createHash, createHmac, generateKeyPairSync, randomBytes, randomUUID} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import type {IncomingMessage, Server, ServerResponse} from 'node:http';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {commandDigest, decideApproval, registerEvidence, requestApproval, verifiedSessionContinuation,
    type Actor, type DomainRecord, type EngineInput, type PlatformState} from '@anygrok/domain';
import {admitSessionProposal, createNormalizedStoreUnit, currentNormalizedProposalContext, normalizedDigest, replayAuthoritativeProposal,
    signNormalizedUnit, VerifierPersistencePort, verifyRawEvidenceReceipt, type PlatformStore, type RawReceiptAuthority,
    type RelationalTransaction, type SessionProposalProof, type SourceEvidencePersistencePort, type TrustedNormalizedEvidence,
    type VerifiedCommandProposal, type VerifierServiceOptions} from '@anygrok/db';
import {canonicalNativeJSON, FileKeySecretStore, MemorySingleDispatchStore, NativeSub2ApiClient, type KeySecretScope,
    type NativeFetch, type RuntimeBinding, type VerifiedNativeCapabilities} from '@anygrok/sub2api-adapter';
import {nativeKeyNormalizedFixture} from '../../packages/db/tests/fixtures/native-key-normalized-fixture.js';
import {createNativeKeyCreateServer, FileNativeKeyCreateReceiptStore, NativeKeyCreateExecutor} from '../../apps/worker/src/native-key-create-executor.js';
import {createNativeSourceAttestorServer} from '../../apps/worker/src/native-source-attestor.js';
import {createNativeKeyCreateRuntime} from '../../apps/api/src/native-key-create-runtime.js';
import {createNativeKeyEvidenceRuntime} from '../../apps/api/src/native-key-evidence-runtime.js';
import {NativeKeyCoordinator} from '../../apps/api/src/native-key-coordinator.js';
import {KeySecretDeliveryCoordinator} from '../../apps/api/src/key-delivery-coordinator.js';
import {NativeControlFacade} from '../../apps/api/src/native-control.js';
import {AuthService} from '../../apps/api/src/auth-service.js';
import {identityPolicyDigest} from '../../apps/api/src/auth-lifecycle.js';
import {identityPolicySchema, loadConfig} from '../../apps/api/src/config.js';

const SECRET = 'SYNTHETIC_ONLY_NOT_VALID_4C561CF82B99secret-not-for-a-real-system';
const SOURCE_TOKEN = 'SYNTHETIC_ONLY_NOT_VALID_6AF9E6E28390', REGISTRY_TOKEN = 'SYNTHETIC_ONLY_NOT_VALID_954898E311D0';
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {status});
const object = (value: unknown): DomainRecord => value as DomainRecord;

/** Client abort rejects only its reply. The actual source handler remains live until its captured flight settles. */
function injectSource(server: Server, url: URL, init: RequestInit, track: (flight: Promise<void>) => void): Promise<Response> {
    const req = Readable.from(init.body === undefined ? [] : [Buffer.from(String(init.body))]) as IncomingMessage;
    req.method = init.method ?? 'GET'; req.url = url.pathname + url.search; req.headers = {}; new Headers(init.headers).forEach((value, key) => {req.headers[key] = value;});
    return new Promise<Response>((resolve, reject) => {
        let status = 500, headers: Record<string, string> = {}, settled = false;
        const cleanup = () => init.signal?.removeEventListener('abort', abort);
        const fail = (error: unknown) => {if (!settled) {settled = true; cleanup(); reject(error);}};
        const abort = () => fail(new DOMException('SYNTHETIC_CLIENT_ABORTED', 'AbortError'));
        if (init.signal?.aborted) {abort(); return;}
        init.signal?.addEventListener('abort', abort, {once: true});
        const res = {writeHead(code: number, next: Record<string, string>) {status = code; headers = next; return this;},
            end(body = '') {if (!settled) {settled = true; cleanup(); resolve(new Response(body, {status, headers}));}}} as unknown as ServerResponse;
        const handler = server.listeners('request')[0] as (req: IncomingMessage, res: ServerResponse) => Promise<void>;
        const flight = Promise.resolve(handler(req, res)); track(flight);
        void flight.catch(fail); // Observe the source to completion without ever aborting its native dispatch/capture.
    });
}

async function runActualChain(abortCreateReply: boolean): Promise<void> {
    const forbidNetwork = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('REAL_NETWORK_FORBIDDEN'));
    const log = vi.spyOn(console, 'log'), errorLog = vi.spyOn(console, 'error');
    const root = await mkdtemp(path.join(os.tmpdir(), 'anygrok-key-full-chain-'));
    const resources: {close(): unknown}[] = [], server = Fastify({logger: false});
    let store: PlatformStore | undefined;
    const sourceFlights: Promise<void>[] = [], createReplyAbort = new AbortController();
    try {
        const f = nativeKeyNormalizedFixture({contractDigest: 'sha256:' + 'b'.repeat(64)}), signer = generateKeyPairSync('ed25519'), units = generateKeyPairSync('ed25519');
        const sessionKey = 'synthetic-fixture-session-index', appOrigin = 'https://app.example.invalid', opsOrigin = 'https://ops.example.invalid';
        const identity = identityPolicySchema.parse({schema_version: 1, version: 'full-key-chain-identity', environment: f.environment, approval_id: randomUUID(),
            valid_from: '2026-12-02T11:59:00.000Z', expires_at: '2026-12-02T12:20:00.000Z', session: {key_version: 'full-chain-session-1', absolute_ttl_ms: 1200000,
                idle_ttl_ms: 1800000, activity_interval_ms: 60000, oauth_ttl_ms: 300000, ceremony_ttl_ms: 300000, step_up_ttl_ms: 300000, auth_freshness_ms: 300000, rotate_on_step_up: true}});
        const identityTarget = identityPolicyDigest(identity), identityProof = f.signSource('identity_policy', identity.version, identityTarget, {policy_version: identity.version}, 'provider_signature');
        f.register(identityProof); requestApproval(f.state, f.preparer, {action: 'activateIdentityPolicy', subject_id: identity.version, target_digest: identityTarget,
            expires_at: identity.expires_at, evidence_refs: [identityProof.evidence.id]}, {now: f.now, id: () => identity.approval_id});
        decideApproval(f.state, f.reviewer, identity.approval_id, {decision: 'approve', expected_digest: identityTarget, reason_code: 'synthetic_identity_policy', permission: 'config:approve'}, {now: f.now});
        const originalSession = f.state.sessions[createHmac('sha256', sessionKey).update(f.ids.session).digest('hex')]!;
        originalSession.csrfToken = 'SYNTHETIC_ONLY_NOT_VALID_4C561CF82B99csrf'; originalSession.keyVersion = identity.session.key_version; originalSession.policyVersion = identity.version;
        originalSession.policyDigest = identityTarget; originalSession.authTime = f.now();
        const binding: RuntimeBinding = {profile: 'bff', environment: f.environment, instance: f.instance, epoch: f.epoch,
            native_commit: 'a'.repeat(40), native_artifact_sha256: 'b'.repeat(64), config_sha256: 'c'.repeat(64), adapter_version: 'anygrok-sub2api-v0.5', schema_version: 'native-http-v1'};
        const kinds = ['native_key_create_receipt', 'native_key_secret_ready', 'native_key_secret_consumption'] as const;
        const authority: RawReceiptAuthority = {issuer: 'SYNTHETIC_ONLY_NOT_VALID_4C561CF82B99isolated-source', keyId: 'full-chain-source-1', environment: f.environment,
            publicKey: signer.publicKey, method: 'native_http_verifier', allowedKinds: [...kinds, 'native_key_readback'], validUntil: '2026-12-03T14:00:00.000Z'};
        const rawRegistry = new Map<string, {raw: Buffer; signature: string}>(), registryKinds: string[] = [], contexts: string[] = [], prepared: string[] = [];
        const diagnostics: {stage: string; status?: number | boolean; codes?: string[]}[] = [];
        const recordFailure = (stage: string, error: unknown) => {const value = error instanceof Error ? error.message : ''; const code = (error as {code?: unknown})?.code; diagnostics.push({stage, codes: [...new Set([...(typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,79}$/.test(code) ? [code] : []), ...(value.match(/\b[A-Z][A-Z0-9_]{2,79}\b/g) ?? [])])].slice(0, 8)});};
        const registryProof = async (id: string): Promise<TrustedNormalizedEvidence | undefined> => {
            const raw = rawRegistry.get(id);
            if (raw) {const e = verifyRawEvidenceReceipt(raw.raw, raw.signature, f.environment, [authority], f.now()); expect(e.id).toBe(id); return e;}
            const source = f.originals.get(id); if (!source) return undefined;
            f.register(source, structuredClone(f.state)); return f.rows.get(id); // Authenticates actual fixture original HMAC, not aggregate verified booleans.
        };
        const domainProof = async (id: string): Promise<DomainRecord | undefined> => {
            const e = await registryProof(id); if (!e) return undefined;
            const r = registerEvidence(structuredClone(f.state), {evidence_id: e.id, kind: e.kind, subject_id: e.subjectId, target_digest: e.targetDigest!, payload: e.payload,
                environment: e.environment, instance: e.instance!, epoch: e.epoch!, issued_at: e.issuedAt, expires_at: e.expiresAt, source_ref: e.sourceRef, simulation: false},
                {now: f.now, id: randomUUID}, {authorityId: e.issuer, method: e.method, environment: e.environment, allowedKinds: [e.kind], verify: receipt => receipt.payload_digest === e.payloadDigest});
            r.source_raw_digest = e.rawDigest!; return r;
        };
        const persistence: SourceEvidencePersistencePort = {environment: f.environment, capabilityKinds: [...kinds, 'native_key_readback'], async persistOriginalReceipt(input) {
            const e = verifyRawEvidenceReceipt(input.rawBody, input.signature, f.environment, [authority], f.now()), old = rawRegistry.get(e.id);
            if (old) {expect(Buffer.from(input.rawBody).equals(old.raw)).toBe(true); expect(input.signature).toBe(old.signature);}
            rawRegistry.set(e.id, {raw: Buffer.from(input.rawBody), signature: input.signature}); registryKinds.push(e.kind); return {evidenceId: e.id, digest: e.payloadDigest};
        }};
        let revision = 0, inside = false, tail: Promise<unknown> = Promise.resolve();
        store = {async read() {await tail; return structuredClone(f.state);}, transaction<T>(run: (state: PlatformState) => T | Promise<T>): Promise<T> {
            const context = currentNormalizedProposalContext(); const work = tail.then(async () => {
                const before = structuredClone(f.state), after = structuredClone(before); inside = true;
                let value: T; try {value = await run(after);} finally {inside = false;}
                if (context) {
                    const unit = createNormalizedStoreUnit(before, after, {environment: f.environment, expectedRevision: String(revision), issuedAt: f.now(), expiresAt: new Date(Date.parse(f.now()) + 30000).toISOString()});
                    if (unit.changes.length || unit.supplemental.length) {
                        contexts.push(context.kind); let proposal: VerifiedCommandProposal = {id: unit.id, environment: f.environment, expectedRevision: String(revision), expectedStateDigest: unit.stateDigest,
                            kind: context.kind, subjectId: context.subjectId, actorSessionId: context.actorSessionId, operationId: context.operationId, input: context.input,
                            evidenceId: context.evidenceId, evidenceIds: context.evidenceIds, generatedIds: context.generatedIds, occurredAt: context.occurredAt, expiresAt: unit.expiresAt,
                            ...(context.nativeKeyMetadata ? {nativeKeyMetadata: context.nativeKeyMetadata} : {}), ...(context.receiptMetadata ? {receiptMetadata: context.receiptMetadata} : {})};
                        const options: VerifierServiceOptions = {environment: f.environment, serviceToken: 'synthetic-full-unit', sessionHmacKey: sessionKey, allowedSessionOrigins: {app: appOrigin, ops: opsOrigin},
                            nativeKeyPolicy: f.policy, signer: {issuer: 'synthetic-full-unit', keyId: 'unit-1', privateKey: units.privateKey, publicKey: units.publicKey}, trustedSourceIssuers: [], trustedCommandIssuers: [],
                            readSnapshot: async () => ({state: before, revision: String(revision)}), lookup: registryProof, loadProposal: async () => proposal,
                            persistProposal: async () => {throw Error('NOT_HTTP');}, transaction: async () => {throw Error('NOT_POSTGRES');}, now: f.now};
                        if (['native_key_claim', 'key_delivery_claim'].includes(proposal.kind)) proposal = admitSessionProposal(before, proposal, context.sessionProof, options, f.now());
                        const tx: RelationalTransaction = {async $executeRaw(q: TemplateStringsArray, ..._v: unknown[]) {expect(q.join('?')).toContain('normalized_prepared_units'); prepared.push(unit.id); return 1;},
                            async $queryRaw<T>(_q: TemplateStringsArray, ..._v: unknown[]): Promise<T> {return [{unit_digest: unit.digest.slice(7), state_digest: unit.stateDigest.slice(7)}] as T;}};
                        await new VerifierPersistencePort(tx, [{issuer: 'synthetic-full-unit', keyId: 'unit-1', environment: f.environment, publicKey: units.publicKey}], f.environment, registryProof,
                            u => replayAuthoritativeProposal(options, u)).persist(signNormalizedUnit(unit, {issuer: 'synthetic-full-unit', keyId: 'unit-1', privateKey: units.privateKey}));
                    }
                } else {
                    // AuthService writes the real rotation and audit; only test ceremony setup and read-only facade calls bypass Key replay.
                    for (const collection of ['keys', 'operations', 'evidenceRecords', 'consumers', 'ledgerAccounts', 'journals', 'fundingLots', 'allocations'] as const) expect(after[collection]).toEqual(before[collection]);
                }
                Object.assign(f.state, structuredClone(after)); revision++; return structuredClone(value);
            }); tail = work.catch(error => {recordFailure('transaction:' + (context?.kind ?? 'identity-or-read'), error);}); return work;
        }, async close() {await tail;}};
        const activeStore = store;
        let native: DomainRecord | undefined, originalNativeBody = '';
        const nativeCalls: {profile: string; method: string; path: string}[] = [], serviceCalls: string[] = [];
        const nativeFetch = (profile: string): NativeFetch => async (input, init = {}) => {
            expect(inside).toBe(false); const u = new URL(String(input)); expect(u.origin).toBe('https://native.full-chain.invalid');
            nativeCalls.push({profile, method: init.method ?? 'GET', path: u.pathname});
            if (u.pathname === '/api/v1/auth/login') return json({code: 0, data: {access_token: 'SYNTHETIC_ONLY_NOT_VALID_4C561CF82B99' + profile + '-jwt', user: {id: 12, role: 'user'}}});
            if (u.pathname === '/api/v1/keys' && init.method === 'POST') {
                expect(profile).toBe('executor'); expect(contexts).toEqual(['native_key_claim']); expect(prepared).toHaveLength(1);
                const body = JSON.parse(String(init.body)) as DomainRecord; expect(new Headers(init.headers).get('x-api-key')).toBeNull();
                native = {id: 88, user_id: 12, group_id: body.group_id!, name: body.name!, status: 'active', key: SECRET, expires_at: null, ip_whitelist: body.ip_whitelist ?? [], quota: 0};
                originalNativeBody = JSON.stringify({code: 0, data: native});
                if (abortCreateReply) createReplyAbort.abort(); // Native accepted create; the caller loses only its source response.
                return new Response(originalNativeBody);
            }
            if (u.pathname === '/api/v1/keys' && (init.method ?? 'GET') === 'GET') return json({code: 0, data: {items: native ? [native] : [], total: native ? 1 : 0, page: 1, page_size: 100, pages: 1}});
            throw Error('UNEXPECTED_NATIVE_PATH');
        };
        const clientConfig = {baseURL: 'https://native.full-chain.invalid', dispatchStore: new MemorySingleDispatchStore(), capabilityScopes: ['native.read', 'native.user.delegate', 'native.key.write', 'native.key.expiry', 'native.key.ip_allowlist'],
            writeSafety: {enabled: true, observe_only: false, verified: 'passed' as const, evidenceRef: 'synthetic-full-manifest'},
            groups: {official: '101', market: '201', quarantine: '301', standardGroupsVerified: true, restrictPublicGroups: true, noUngroupedKeys: true, noCrossGroupFallback: true, supplierOfficialOnly: true, evidenceRef: f.policy.evidenceRef}};
        const bff = new NativeSub2ApiClient({...clientConfig, profile: 'bff'}, nativeFetch('bff')), source = new NativeSub2ApiClient({...clientConfig, profile: 'source-verifier', dispatchStore: new MemorySingleDispatchStore()}, nativeFetch('readback-source'));
        resources.push(bff, source);
        const login = async (client: NativeSub2ApiClient) => (await client.loginUser({alias: 'synthetic@accounts.anygrok.invalid', password: 'SYNTHETIC_ONLY_NOT_VALID_80FF25A8A8FA', userId: '12'},
            {operationId: randomUUID(), idempotencyKey: randomUUID(), actor: 'user:12'})).data!.sessionRef;
        const bffSession = await login(bff), sourceSession = await login(source);
        const secretDir = path.join(root, 'encrypted-secrets'), receiptDir = path.join(root, 'signed-receipts');
        const secretStore = await FileKeySecretStore.open(secretDir, randomBytes(32), {now: () => Date.parse(f.now()), ttlMs: 120000}); resources.push(secretStore);
        const receipts = await FileNativeKeyCreateReceiptStore.open(receiptDir, randomBytes(32)); resources.push(receipts);
        const reserve = secretStore.reserve.bind(secretStore), putOnce = secretStore.putOnce.bind(secretStore), secretReady = secretStore.ready.bind(secretStore), saveReceipt = receipts.save.bind(receipts), receiptReady = receipts.ready.bind(receipts);
        vi.spyOn(secretStore, 'reserve').mockImplementation(async (...args) => {try {const value = await reserve(...args); diagnostics.push({stage: 'secret.reserve:' + value}); return value;} catch (error) {recordFailure('secret.reserve', error); throw error;}});
        vi.spyOn(secretStore, 'putOnce').mockImplementation(async (...args) => {try {return await putOnce(...args);} catch (error) {recordFailure('secret.putOnce', error); throw error;}});
        vi.spyOn(secretStore, 'ready').mockImplementation(async () => {const value = await secretReady(); diagnostics.push({stage: 'secret.ready', status: value}); return value;});
        vi.spyOn(receipts, 'ready').mockImplementation(async () => {const value = await receiptReady(); diagnostics.push({stage: 'receipts.ready', status: value}); return value;});
        vi.spyOn(receipts, 'save').mockImplementation(async (...args) => {try {return await saveReceipt(...args);} catch (error) {recordFailure('receipts.save', error); throw error;}});
        const capabilities: VerifiedNativeCapabilities = {binding, scopes: ['native.user.delegate', 'native.key.write', 'native.key.expiry', 'native.key.ip_allowlist'], manifestDigest: 'd'.repeat(64), expiresAt: authority.validUntil};
        const executor = new NativeKeyCreateExecutor({binding, policy: f.policy, capabilities, nativeBaseURL: clientConfig.baseURL, quarantineGroupId: '301', secretStore, receipts,
            readSnapshot: activeStore.read, lookupEvidence: domainProof, signer: {issuer: authority.issuer, keyId: authority.keyId, privateKey: signer.privateKey}, persistence,
            registryEndpoint: 'https://registry.full-chain.invalid/evidence-receipt', now: f.now, fetcher: nativeFetch('executor'), timeoutMs: 2000, secretDelivery: {enabled: true},
            delegation: {ready: async () => true, readCredential: async (consumer, id) => consumer === f.ids.consumer && id === '12' ? {alias: 'synthetic@accounts.anygrok.invalid', password: 'SYNTHETIC_ONLY_NOT_VALID_80FF25A8A8FA'} : undefined},
            probeRegistry: async () => {expect(persistence.capabilityKinds).toEqual(expect.arrayContaining([...kinds]));}}); resources.push(executor);
        const createServer = createNativeKeyCreateServer({executor, serviceToken: SOURCE_TOKEN}); resources.push(createServer);
        const attestorServer = createNativeSourceAttestorServer({binding, allowedKinds: ['native_key_readback'], keyId: authority.keyId, issuer: authority.issuer, privateKey: signer.privateKey,
            serviceToken: 'SYNTHETIC_ONLY_NOT_VALID_3A5BE34FCD77', registryEndpoint: 'https://registry.full-chain.invalid/evidence-receipt', now: f.now, readSnapshot: activeStore.read, client: source,
            resolveUserSession: async () => sourceSession, lookupEvidence: domainProof, keySource: {supported: true}, probeRegistry: async () => {}}); resources.push(attestorServer);
        const serviceFetch: NativeFetch = async (input, init = {}) => {
            expect(inside).toBe(false); const u = new URL(String(input)); serviceCalls.push(u.pathname);
            if (u.origin === 'https://source.full-chain.invalid') {
                const isLostCreate = abortCreateReply && u.pathname === '/native-keys/create';
                const signal = isLostCreate ? AbortSignal.any([init.signal!, createReplyAbort.signal]) : init.signal;
                try {const response = await injectSource(u.pathname.startsWith('/native-keys/') ? createServer : attestorServer, u,
                    {...init, ...(signal ? {signal} : {})}, flight => {sourceFlights.push(flight);});
                    diagnostics.push({stage: u.pathname, status: response.status}); return response;
                } catch (error) {recordFailure('source.reply:' + u.pathname, error); throw error;}
            }
            expect(u.origin).toBe('https://registry.full-chain.invalid'); expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + REGISTRY_TOKEN);
            if (u.pathname === '/source-evidence/ready') return json({environment: f.environment, capability_kinds: persistence.capabilityKinds, database: 'registry-readable', cash_effect: 'none'});
            if (u.pathname === '/evidence-receipt') {const body = JSON.parse(String(init.body)) as {raw_body_base64: string; signature: string}; const ack = await persistence.persistOriginalReceipt({rawBody: Buffer.from(body.raw_body_base64, 'base64'), signature: body.signature}); return json({evidence_id: ack.evidenceId, digest: ack.digest}, 201);}
            throw Error('UNEXPECTED_REGISTRY_PATH');
        };
        const publicKey = signer.publicKey.export({type: 'spki', format: 'pem'}).toString(), createFile = path.join(root, 'create-public.json'), readbackFile = path.join(root, 'readback-public.json');
        await writeFile(createFile, JSON.stringify({schema_version: 'anygrok.native-key-create-source.v1', binding, source_endpoint: 'https://source.full-chain.invalid/native-keys/create', registry_endpoint: 'https://registry.full-chain.invalid/evidence-receipt',
            authorities: [{key_id: authority.keyId, issuer: authority.issuer, public_key: publicKey, allowed_kinds: kinds, valid_until: authority.validUntil}]}));
        await writeFile(readbackFile, JSON.stringify({schema_version: 'anygrok.native-key-evidence.v1', binding, attestor_endpoint: 'https://source.full-chain.invalid/native-evidence/readback', registry_endpoint: 'https://registry.full-chain.invalid/evidence-receipt',
            authorities: [{key_id: authority.keyId, issuer: authority.issuer, public_key: publicKey, allowed_kinds: ['native_key_readback'], valid_until: authority.validUntil}]}));
        const runtime = (await createNativeKeyCreateRuntime({NATIVE_KEY_CREATE_SOURCE_CONFIG: createFile, NATIVE_KEY_CREATE_SOURCE_TOKEN: SOURCE_TOKEN, NATIVE_KEY_REGISTRY_TOKEN: REGISTRY_TOKEN}, binding, {fetcher: serviceFetch, now: f.now}))!;
        const evidence = (await createNativeKeyEvidenceRuntime({NATIVE_KEY_EVIDENCE_CONFIG: readbackFile, NATIVE_KEY_ATTESTOR_TOKEN: 'SYNTHETIC_ONLY_NOT_VALID_3A5BE34FCD77', NATIVE_KEY_REGISTRY_TOKEN: REGISTRY_TOKEN}, binding, {fetcher: serviceFetch, now: f.now}))!;
        const tracedSource = {...runtime, async preflight() {try {return await runtime.preflight();} catch (error) {recordFailure('create.runtime.preflight', error); throw error;}}, async execute(id: string) {try {return await runtime.execute(id);} catch (error) {recordFailure('create.runtime.execute', error); throw error;}}};
        const tracedEvidence = {...evidence, async attest(input: Parameters<typeof evidence.attest>[0]) {try {return await evidence.attest(input);} catch (error) {recordFailure('readback.runtime.attest', error); throw error;}}};
        const create = new NativeKeyCoordinator({store: activeStore, client: bff, policy: f.policy, evidence: tracedEvidence, createSource: tracedSource, resolveUserSession: async () => bffSession, now: f.now}); resources.push(create);
        const delivery = new KeySecretDeliveryCoordinator({store: activeStore, source: runtime.secretDelivery!, authorities: runtime.authorities, environment: f.environment, now: f.now}); resources.push(delivery);
        const facade = new NativeControlFacade({store: activeStore, client: bff, resolveUserSession: async () => bffSession, now: f.now, requireAuthoritativeKeyReplay: true,
            authoritativeKeyCoordinator: create, authoritativeKeyDelivery: delivery, enabledPolicy: {reads: true, keyWrites: false, verified: true, evidenceRef: f.policy.evidenceRef, groups: f.policy.groups, accessProfiles: f.policy.accessProfiles}}); resources.push(facade);
        const authConfig = {...loadConfig({STORE_DRIVER: 'memory', APP_ORIGIN: appOrigin, OPS_ORIGIN: opsOrigin}), mode: 'native' as const, environment: f.environment,
            demoAllowed: false, sessionKey, identityPolicy: identity, cookieSecure: true};
        const auth = new AuthService(activeStore, authConfig, {now: f.now}); await server.register(cookie);
        server.setErrorHandler((error, _req, reply) => reply.code((error as {httpStatus?: number}).httpStatus ?? 422).send({code: error instanceof Error ? error.message : 'UNKNOWN'}));
        server.post('/integration/rotate', async (req, reply) => {await auth.verifyCsrf(req); return auth.rotateSession(req, reply, String(object(req.body).step_up_id));});
        server.get('/integration/me', req => auth.actor(req)); await server.ready();
        const originalProof: SessionProposalProof = {token: f.ids.session, csrfToken: String(originalSession.csrfToken), origin: appOrigin};
        const request = f.request(), created = await facade.execute('createKey', f.actor, request.input, originalProof), createOp = object(object(created!.body).operation), createId = String(createOp.operation_id), keyId = String(createOp.subject_id);
        expect(created?.status).toBe(202);
        const diagnostic = () => JSON.stringify({operation: f.state.operations[createId], contexts, prepared: prepared.length, registryKinds, nativeCalls, diagnostics});
        if (abortCreateReply) {
            expect(createReplyAbort.signal.aborted).toBe(true);
            expect(createOp.status, diagnostic()).toBe('result_unknown');
            expect(f.state.operations[createId]!.remote_effect).toBe('may_have_sent');
            expect(f.state.operations[createId]!.native_create_receipt_evidence_id).toBeUndefined();
            expect(f.state.keys[keyId]!.native_id).toBeUndefined(); expect(JSON.stringify(created)).not.toContain(SECRET);
            // Wait for the existing external dispatch/capture, never sleep, retry execute, or synthesize success.
            await Promise.all(sourceFlights);
            const captured = await receipts.load(createId); expect(captured).toBeDefined();
            expect(await receipts.acknowledgement(createId)).toEqual({evidenceId: captured!.evidenceId, payloadDigest: captured!.payloadDigest});
            expect(f.state.operations[createId]!.status).toBe('result_unknown');
            const beforeRecovery = serviceCalls.length;
            await create.reconcilePending();
            expect(serviceCalls.slice(beforeRecovery).filter(p => p.startsWith('/native-keys/original/'))).toEqual(['/native-keys/original/' + createId]);
            expect(serviceCalls.slice(beforeRecovery)).not.toContain('/native-keys/create');
            expect(f.state.operations[createId]!.status, diagnostic()).toBe('succeeded');
        } else expect(createOp.status, diagnostic()).toBe('succeeded');
        const createContexts = ['native_key_claim', ...(abortCreateReply ? ['native_key_hold'] : []), 'native_key_original_receipt', 'native_key_apply', 'receipt_ingress'];
        expect(contexts).toEqual(createContexts);
        const ready = Object.values(f.state.evidenceRecords).find(e => e.kind === 'native_key_secret_ready')!; expect(ready).toBeDefined();
        const originalId = String(f.state.operations[createId]!.native_create_receipt_evidence_id), original = await registryProof(originalId);
        expect(original?.sourceRef).toBe('native-response-sha256:' + createHash('sha256').update(originalNativeBody).digest('hex'));
        expect(original?.payload.native_key_id).toBe('88'); expect(JSON.stringify(created)).not.toContain(SECRET);
        const scope: KeySecretScope = {operationId: createId, keyRefId: keyId, userId: f.ids.user, consumerId: f.ids.consumer, sessionId: f.ids.session,
            namespace: {environment: f.environment, instance: f.instance, epoch: f.epoch}, nativeKeyId: '88'};
        expect((await secretStore.metadata(scope))?.state).toBe('available');
        f.advance(); const stepUpId = randomUUID(), deliverInput: EngineInput = {params: {id: keyId}, query: {}, body: {reason_code: 'reveal_created_key'},
            headers: {'idempotency-key': randomUUID(), 'if-match': String(f.state.keys[keyId]!.revision), 'x-step-up-id': stepUpId}};
        await activeStore.transaction(state => {state.stepUps[stepUpId] = {ceremony_id: stepUpId, user_id: f.ids.user, session_id: f.ids.session, audience: 'app', credential_id: f.ids.authenticator,
            action: 'deliverKeySecret', target_id: keyId, intent_digest: commandDigest('deliverKeySecret', deliverInput), challenge_hash: normalizedDigest('synthetic-verified-delivery-ceremony'),
            verified_at: f.now(), expires_at: identity.expires_at, verified: true, simulation: false, consumed_at: null, revoked_at: null, policy_version: identity.version};});
        const rotated = await server.inject({method: 'POST', url: '/integration/rotate', headers: {origin: appOrigin, cookie: auth.cookieName('app') + '=' + originalProof.token, 'x-csrf-token': originalProof.csrfToken}, payload: {step_up_id: stepUpId}});
        expect(rotated.statusCode, rotated.body).toBe(200); const rotation = rotated.json() as {csrf_token: string; session_id: string};
        const cookieToken = rotated.cookies.find(c => c.name === auth.cookieName('app'))!.value, currentProof: SessionProposalProof = {token: cookieToken, csrfToken: rotation.csrf_token, origin: appOrigin};
        const me = await server.inject({url: '/integration/me', headers: {origin: appOrigin, cookie: auth.cookieName('app') + '=' + cookieToken}}), currentActor = me.json() as Actor;
        expect(currentActor.sessionId).toBe(rotation.session_id); expect(currentActor.sessionId).not.toBe(f.ids.session);
        expect(verifiedSessionContinuation(f.state, f.ids.user, 'app', currentActor.sessionId!, f.ids.session, f.now())).toBe(true);
        expect(f.state.stepUps[stepUpId]!.session_id).toBe(currentActor.sessionId); expect(f.state.operations[createId]!.request_session_id).toBe(f.ids.session);
        const projected = await facade.execute('getKey', currentActor, {params: {id: keyId}, query: {}, headers: {}, body: undefined});
        expect(object(projected!.body).secret_delivery_available).toBe(true); expect(JSON.stringify(projected)).not.toContain(SECRET);
        const first = await facade.execute('deliverKeySecret', currentActor, deliverInput, currentProof);
        expect(first?.status, JSON.stringify(first)).toBe(200); expect(object(first!.body).secret).toBe(SECRET);
        const deliveryId = String(f.state.operations[createId]!.key_secret_delivery_operation_id), delivered = f.state.operations[deliveryId]!;
        expect(delivered.status).toBe('succeeded'); expect(delivered.request_session_id).toBe(currentActor.sessionId); expect(object(delivered.intent).session_id).toBe(f.ids.session);
        const consumed = await registryProof(String(delivered.evidence_id)); expect(consumed?.kind).toBe('native_key_secret_consumption'); expect(consumed?.payload.session_id).toBe(f.ids.session);
        expect(consumed?.payload.delivery_operation_id).toBe(deliveryId); expect((await secretStore.metadata(scope))?.state).toBe('consumed');
        const duplicate = await facade.execute('deliverKeySecret', currentActor, deliverInput, currentProof); expect(duplicate?.status).toBe(202); expect(JSON.stringify(duplicate)).not.toContain(SECRET);
        const postProjection = await facade.execute('getKey', currentActor, {params: {id: keyId}, query: {}, headers: {}, body: undefined}); expect(object(postProjection!.body).secret_delivery_available).toBe(false);
        expect(nativeCalls.filter(c => c.method === 'POST' && c.path === '/api/v1/keys')).toEqual([{profile: 'executor', method: 'POST', path: '/api/v1/keys'}]);
        expect(serviceCalls.filter(p => p === '/native-keys/create')).toHaveLength(1); expect(serviceCalls.filter(p => p === '/native-keys/deliver')).toHaveLength(1);
        expect(contexts).toEqual([...createContexts, 'key_delivery_claim', 'key_delivery_apply']); expect(prepared).toHaveLength(abortCreateReply ? 7 : 6);
        expect(registryKinds).toEqual(expect.arrayContaining([...kinds, 'native_key_readback']));
        const nonSecret = JSON.stringify(f.state) + JSON.stringify(nativeCalls) + JSON.stringify(serviceCalls) + JSON.stringify([...rawRegistry.values()].map(v => v.raw.toString())) + JSON.stringify(log.mock.calls) + JSON.stringify(errorLog.mock.calls);
        expect(nonSecret).not.toContain(SECRET);
        for (const directory of [secretDir, receiptDir]) for (const file of await readdir(directory)) expect((await readFile(path.join(directory, file))).includes(Buffer.from(SECRET))).toBe(false);
        expect(forbidNetwork).not.toHaveBeenCalled();
    } finally {
        await Promise.allSettled(sourceFlights);
        await server.close(); for (const item of resources.reverse()) item.close(); await store?.close();
        await rm(root, {recursive: true, force: true}); expect(forbidNetwork).not.toHaveBeenCalled(); vi.restoreAllMocks();
    }
}

test('actual executor create -> signed ready -> real AuthService S2 rotation -> facade delivery once -> durable duplicate',
    () => runActualChain(false), 60000);
test('aborted create source reply stays unknown until captured original-only recovery, then S2 delivery is once',
    () => runActualChain(true), 60000);
