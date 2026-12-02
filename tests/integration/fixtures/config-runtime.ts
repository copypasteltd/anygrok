import { createHash, createHmac, generateKeyPairSync, randomUUID, sign, timingSafeEqual } from 'node:crypto';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import { createInitialState } from '../../../packages/domain/src/state.js';
import { PlatformEngine } from '../../../packages/domain/src/engine.js';
import { Context, commandDigest } from '../../../packages/domain/src/context.js';
import { concurrencyRevision } from '../../../packages/domain/src/concurrency.js';
import { registerEvidence, requestApproval, decideApproval, type EvidenceInput, type EvidenceMethod } from '../../../packages/domain/src/evidence-registry.js';
import { canonical, digest, object, str } from '../../../packages/domain/src/utils.js';
import type { Actor, DomainRecord, EngineDependencies, EngineInput, PlatformState } from '../../../packages/domain/src/types.js';
import { identityPolicySchema, type RuntimeConfig } from '../../../apps/api/src/config.js';
import { WebAuthnService } from '../../../apps/api/src/webauthn-service.js';
import { identityPolicyDigest } from '../../../apps/api/src/auth-lifecycle.js';
import type { PlatformStore, TrustedNormalizedEvidence } from '@anygrok/db';

export const CONFIG_CLOCK = '2026-12-02T08:00:00.000Z';
export const CONFIG_EXPIRY = '2027-02-01T00:00:00.000Z';
export const CONFIG_ENV = 'config-fixture';
export const CONFIG_NAMESPACE = { environment: CONFIG_ENV, instance: 'config-fixture-native', epoch: 'e1' };
/** New isolated fixture: real engine commands, independent approvals, signed verifier receipts and real WebAuthn assertions. No DB/network/native. */
export async function configRuntimeFixture() {
    let now = CONFIG_CLOCK, sequence = 0; const state = createInitialState({ demo: false, now });
    const deps: EngineDependencies = { now: () => now, id: randomUUID, demo: false, environment: CONFIG_ENV, cursorKey: 'config-runtime-fixture-cursor-key-not-production' };
    const actors: Record<'preparer' | 'reviewer' | 'executor' | 'independent' | 'consumer', Actor> = {} as Record<'preparer' | 'reviewer' | 'executor' | 'independent' | 'consumer', Actor>;
    for (const name of ['preparer', 'reviewer', 'executor', 'independent', 'consumer'] as const) {
        const id = randomUUID(), roles = name === 'preparer' ? ['config_preparer'] : name === 'consumer' ? ['consumer'] : ['config_reviewer', 'security_admin'];
        state.users[id] = { id, userId: id, subject: 'config-fixture-' + name, name, roles, status: 'active', consumerId: null, supplierId: null, createdAt: now, revision: '1', locale: 'en', timezone: 'UTC' };
        actors[name] = { userId: id, roles, audience: name === 'consumer' ? 'app' : 'ops', sessionId: randomUUID() };
    }
    const engine = new PlatformEngine(state, deps);
    // In-process store copies transactional state exactly like the domain unit boundary; deliberately no persistence or network.
    const store = { read: async () => structuredClone(state), transaction: async <T>(fn: (s: PlatformState) => T | Promise<T>): Promise<T> => { const draft = structuredClone(state), result = await fn(draft); Object.assign(state, draft); return structuredClone(result); } } as unknown as PlatformStore;
    const key = Buffer.from('config-fixture-signed-evidence-not-production'), originalReceipts = new Map<string, TrustedNormalizedEvidence>();
    function evidence(kind: string, subject: string, target: string, payload: DomainRecord, options: { method?: EvidenceMethod; namespace?: DomainRecord; source?: string; issuedAt?: string; expiresAt?: string } = {}) {
        const ns = options.namespace ?? CONFIG_NAMESPACE, method = options.method ?? 'provider_signature';
        const input: EvidenceInput = { kind, subject_id: subject, target_digest: target, payload, environment: str(ns, 'environment'), instance: str(ns, 'instance'), epoch: str(ns, 'epoch'), issued_at: options.issuedAt ?? now, expires_at: options.expiresAt ?? CONFIG_EXPIRY, source_ref: options.source ?? (kind === 'native_config_activation' ? 'native:activation/' : 'signed-artifact:review/') + String(++sequence), simulation: false };
        const original = { ...input, payload_digest: digest(payload) }, signature = createHmac('sha256', key).update(canonical(original)).digest();
        const row = registerEvidence(state, input, deps, { authorityId: 'independent-config-fixture-verifier', method, environment: str(ns, 'environment'), instance: str(ns, 'instance'), epoch: str(ns, 'epoch'), allowedKinds: [kind], verify: r => timingSafeEqual(createHmac('sha256', key).update(canonical(r)).digest(), signature) }), eid = str(row, 'evidence_id');
        originalReceipts.set(eid, { id: eid, kind, subjectId: subject, environment: input.environment, instance: input.instance!, epoch: input.epoch!, issuer: 'independent-config-fixture-verifier', method, sourceRef: input.source_ref, payload: structuredClone(payload), payloadDigest: digest(payload), issuedAt: input.issued_at, expiresAt: input.expires_at, revokedAt: null, targetDigest: target, rawDigest: 'sha256:' + createHash('sha256').update(canonical(original)).digest('hex') }); return eid;
    }
    const policy = identityPolicySchema.parse({ schema_version: 1, version: 'fixture-identity-v1', environment: CONFIG_ENV, approval_id: randomUUID(), valid_from: '2026-01-01T00:00:00.000Z', expires_at: CONFIG_EXPIRY, session: { key_version: 'fixture-k1', absolute_ttl_ms: 86400000, idle_ttl_ms: 1800000, activity_interval_ms: 60000, oauth_ttl_ms: 600000, ceremony_ttl_ms: 300000, step_up_ttl_ms: 300000, auth_freshness_ms: 600000, rotate_on_step_up: true }, webauthn: { bootstrap_ttl_ms: 3600000, recovery_ttl_ms: 604800000, recovery_cooldown_ms: 0, minimum_recovery_evidence: 2, allowed_step_up_actions: ['decideConfig', 'activateConfig', 'requestApproval', 'decideApproval'], recovery_evidence_kinds: ['recovery_identity', 'recovery_historical_factor'] } });
    const config = { mode: 'native', nodeEnv: 'test', environment: CONFIG_ENV, host: '127.0.0.1', port: 4100, appOrigin: 'https://app.config-fixture.invalid', opsOrigin: 'https://ops.config-fixture.invalid', cookieSecure: true, sessionKey: 'config-fixture-session-hmac-not-production', webhookSecret: '', demoAllowed: false, storeDriver: 'memory', stateFile: '', databaseUrl: undefined, nativeDatabaseUrl: undefined, nativeBaseUrl: undefined, xClientId: undefined, xClientSecret: undefined, xRedirectUri: undefined, xApproved: false, identityPolicy: policy } as RuntimeConfig;
    // Bootstrap identity uses the actual domain approval port (independent requester/reviewer), never fabricated approved rows; subsequent approvals use the engine and WebAuthn.
    const identityEvidence = evidence('identity_policy', policy.version, identityPolicyDigest(policy), { policy_version: policy.version });
    const pendingPolicyApproval = requestApproval(state, actors.preparer, { action: 'activateIdentityPolicy', subject_id: policy.version, target_digest: identityPolicyDigest(policy), expires_at: CONFIG_EXPIRY, evidence_refs: [identityEvidence] }, deps);
    policy.approval_id = str(pendingPolicyApproval, 'approval_id');
    decideApproval(state, actors.independent, policy.approval_id, { decision: 'approve', reason_code: 'independent-fixture-identity', expected_digest: identityPolicyDigest(policy) }, deps);
    for (const actor of Object.values(actors)) state.sessions['fixture/' + actor.sessionId] = { sessionId: actor.sessionId!, userId: actor.userId, audience: actor.audience, createdAt: now, lastSeenAt: now, authTime: now, expiresAt: CONFIG_EXPIRY, keyVersion: policy.session.key_version, policyVersion: policy.version, revokedAt: null };
    async function stepUp(actor: Actor, op: string, input: EngineInput): Promise<string> {
        const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }), jwk = keys.publicKey.export({ format: 'jwk' }), credential = Buffer.from('config-factor-' + randomUUID()).toString('base64url');
        const cose = isoCBOR.encode(new Map<number, number | Uint8Array>([[1, 2], [3, -7], [-1, 1], [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))], [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))]]));
        const origin = actor.audience === 'ops' ? config.opsOrigin : config.appOrigin, rp = new URL(origin).hostname;
        state.authenticators[credential] = { credential_id: credential, user_id: actor.userId, audience: actor.audience, status: 'active', rp_id: rp, origin, public_key: Buffer.from(cose).toString('base64url'), counter: '0', created_at: now };
        const service = new WebAuthnService(store, config, () => now), options = await service.beginStepUp(actor, { action: op, target_id: input.params.id ?? null, intent_digest: commandDigest(op, input) });
        const client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin })), counter = Buffer.alloc(4); counter.writeUInt32BE(1);
        const authData = Buffer.concat([createHash('sha256').update(rp).digest(), Buffer.from([0x05]), counter]), signature = sign('sha256', Buffer.concat([authData, createHash('sha256').update(client).digest()]), keys.privateKey);
        const result = await service.verifyStepUp(actor, { ceremony_id: options.ceremony_id, credential_id: credential, client_data_json: client.toString('base64url'), authenticator_data: authData.toString('base64url'), signature: signature.toString('base64url'), user_handle: null });
        return result.step_up_id;
    }
    async function call(op: string, who: keyof typeof actors, body: DomainRecord = {}, id?: string, options: { key?: string; noStepUp?: boolean; headers?: Record<string, string> } = {}) {
        const input: EngineInput = { params: id ? { id } : {}, query: {}, body, headers: { 'idempotency-key': options.key ?? randomUUID(), ...options.headers } };
        const revision = concurrencyRevision(new Context(state, deps, actors[who], input), op); if (revision) input.headers['if-match'] = '"' + revision + '"';
        if (['decideConfig', 'activateConfig', 'requestApproval', 'decideApproval'].includes(op) && !options.noStepUp) input.headers['x-step-up-id'] = await stepUp(actors[who], op, input);
        return engine.execute(op, actors[who], input);
    }
    async function approve(action: string, subject: string, target: string, evidenceRefs: string[] = [], approvalId?: string) {
        const requested = await call('requestApproval', 'preparer', { action, subject_id: subject, target_digest: target, expires_at: CONFIG_EXPIRY, evidence_refs: evidenceRefs }), id = str(object(requested.body), 'approval_id');
        if (approvalId && approvalId !== id) throw new Error('Do not preassign approval IDs in fixtures');
        await call('decideApproval', 'independent', { decision: 'approve', reason_code: 'independent-fixture-review', expected_digest: target }, id); return id;
    }
    async function draft(kind: string, payload: DomainRecord, source = 'repository:config-fixture/' + randomUUID()) {
        const artifact = object((await call('registerConfigArtifact', 'preparer', { kind, schema_version: 'anygrok.policy.v1', payload, environment: CONFIG_ENV, source_ref: source, expires_at: CONFIG_EXPIRY })).body);
        const row = object((await call('createConfigDraft', 'preparer', { kind, schema_version: 'anygrok.policy.v1', payload: { source_config_ref: artifact.artifact_id!, source_digest: artifact.payload_digest!, review_manifest_ref: 'repository:config-fixture/review-' + randomUUID() }, effective_at: now, reason_code: 'fixture-approved-draft' })).body);
        return str(row, 'config_id');
    }
    async function review(configId: string) {
        const row = state.configs[configId]!, artifact = state.configArtifacts[str(row, 'artifact_ref')]!;
        const ev = evidence('config_review', configId, str(row, 'payload_digest'), { config_id: configId, kind: row.kind!, schema_version: row.schema_version!, artifact_id: artifact.artifact_id!, source_ref: artifact.source_ref!, payload_digest: row.payload_digest!, review_manifest_ref: row.review_manifest_ref! });
        const approvalId = await approve('activateConfig', configId, str(row, 'payload_digest'), [ev]);
        await call('decideConfig', 'reviewer', { decision: 'approve', reason_code: 'fixture-independent-config-review', evidence_refs: [ev], approval_ids: [approvalId] }, configId); return { approvalId, evidenceId: ev };
    }
    async function catalog(prices: DomainRecord[] = [{ model_id: 'fixture-model', unit: 'input_tokens', price: { amount: '0.2', currency_config_id: 'fixture-currency', monetary_scale_version_id: 'fixture-scale' } }]) {
        const payload: DomainRecord = { catalog_version_id: 'fixture-catalog-v1', native_namespace: CONFIG_NAMESPACE, items: [...new Set(prices.map(p => str(p, 'model_id')))].map(model => ({ model_id: model, display_name: model, protocols: ['openai'], pricing_version_id: randomUUID(), currency_config_id: 'fixture-currency', prices: prices.filter(p => p.model_id === model).map(p => ({ unit: p.unit!, price: p.price! })), capability_status: 'approved', effective_at: now, limitations: [] })), api_routes: [], options: {}, evidence_refs: [], valid_until: CONFIG_EXPIRY };
        const id = await draft('model_catalog', payload); await review(id); await activate(id); return id;
    }
    async function activate(configId: string, maintenancePlanId = randomUUID(), options: { key?: string; noStepUp?: boolean } = {}) { const row = state.configs[configId]!; return call('activateConfig', 'executor', { expected_digest: row.payload_digest!, approval_ids: row.approval_ids!, maintenance_plan_id: maintenancePlanId }, configId, options); }
    function nativeReceipt(configId: string, maintenance: string, overrides: DomainRecord = {}, options: Parameters<typeof evidence>[4] = {}) {
        const row = state.configs[configId]!, artifact = state.configArtifacts[str(row, 'artifact_ref')]!;
        return evidence('native_config_activation', configId, str(row, 'payload_digest'), { config_id: configId, kind: row.kind!, artifact_id: artifact.artifact_id!, source_ref: artifact.source_ref!, payload_digest: row.payload_digest!, ...CONFIG_NAMESPACE, observed_state: row.payload!, observed_digest: row.payload_digest!, observed_at: now, conclusion: 'active', native_operation_ref: 'native-config-fixture/' + randomUUID(), maintenance_plan_id: maintenance, stop_new_calls: 'confirmed', inflight: 'drained', ...overrides }, options);
    }
    return { state, store, originalReceipts, deps, actors, engine, config, policy, call, approve, draft, review, activate, catalog, evidence, nativeReceipt, stepUp, clock: (value: string) => { now = value; for (const s of Object.values(state.sessions)) { s.lastSeenAt = value; s.authTime = value; } } };
}