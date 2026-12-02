import { describe, expect, it } from 'vitest';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import { configRuntimeFixture, CONFIG_CLOCK, CONFIG_EXPIRY } from './fixtures/config-runtime.js';
import { Context, commandDigest } from '../../packages/domain/src/context.js';
import { digest, object, str } from '../../packages/domain/src/utils.js';
import { generateExport, getExportDownload } from '../../packages/domain/src/export-service.js';
import { snapshotPage } from '../../packages/domain/src/pagination.js';
import { approvedDataRetentionPolicy } from '../../packages/domain/src/config-runtime.js';
import { AuthService } from '../../apps/api/src/auth-service.js';
import { identityPolicyDigest, requireIdentityPolicy } from '../../apps/api/src/auth-lifecycle.js';
import { WebAuthnService } from '../../apps/api/src/webauthn-service.js';
import { hashToken } from '../../apps/api/src/security.js';
import { runDataRetentionRuntimeOnce, runLocalTaskRuntimeOnce } from '../../apps/worker/src/local-task-runtime.js';
import { currentNormalizedProposalContext, type PlatformStore } from '@anygrok/db';
import { replayLocalMaintenanceProposal } from '../../packages/db/src/local-maintenance-replay.js';
import type { TrustedNormalizedEvidence } from '../../packages/db/src/normalized-source-validation.js';
import type { DomainRecord, PlatformState } from '../../packages/domain/src/types.js';
import type { FastifyReply, FastifyRequest } from 'fastify';

const flag = (scope: string, enabled: boolean): DomainRecord => ({ scope, enabled, evidence_refs: [], expires_at: CONFIG_EXPIRY });
async function installFlag(f: Awaited<ReturnType<typeof configRuntimeFixture>>, scope: string, enabled: boolean) { const id = await f.draft('feature_flag', flag(scope, enabled)); await f.review(id); await f.activate(id); return id; }
async function queries(f: Awaited<ReturnType<typeof configRuntimeFixture>>) {
    const id = await f.draft('query_policy', { timezone: 'UTC', default_window_ms: 86400000, max_window_ms: 2678400000, snapshot_ttl_ms: 900000, max_export_rows: 10000, max_export_bytes: 8388608 }); await f.review(id); await f.activate(id);
    const user = f.state.users[f.actors.consumer.userId]!, consumer = randomUUID(); user.consumerId = consumer; f.actors.consumer.consumerId = consumer; f.state.consumers[consumer] = { consumer_id: consumer, user_id: user.id, status: 'ready' };
}
async function installIdentity(f: Awaited<ReturnType<typeof configRuntimeFixture>>, patch: DomainRecord = {}) {
    const policy: DomainRecord = { ...structuredClone(f.policy), session: { ...f.policy.session, absolute_ttl_ms: 120000, idle_ttl_ms: 60000, step_up_ttl_ms: 10000 }, ...patch }, { approval_id: _, ...payload } = policy, target = commandDigest('identityPolicy', { params: {}, body: payload });
    const evidence = f.evidence('identity_policy', str(policy, 'version'), target, { policy_version: policy.version! }); policy.approval_id = await f.approve('activateIdentityPolicy', str(policy, 'version'), target, [evidence]);
    const id = await f.draft('identity_policy', policy); await f.review(id); await f.activate(id); return { id, policy };
}
function responseStub() { const cookies: { name: string; value: string; options: Record<string, unknown> }[] = []; const reply = { setCookie(name: string, value: string, options: Record<string, unknown>) { cookies.push({ name, value, options }); return reply; }, header() { return reply; }, code() { return reply; }, clearCookie() { return reply; }, redirect() { return reply; } }; return { reply: reply as unknown as FastifyReply, cookies }; }
function lookupFor(f: Awaited<ReturnType<typeof configRuntimeFixture>>) { const proofs = new Map<string, TrustedNormalizedEvidence>(structuredClone([...f.originalReceipts])); return { proofs, lookup: async (id: string) => proofs.get(id) }; }

describe('actual approved configuration consumers', () => {
    it('gates actual export creation and queued generation but preserves an already authorized ready download', async () => {
        const f = await configRuntimeFixture(); await queries(f); const body = { format: 'csv', projection: 'consumer', window_start: '2026-12-01T08:00:00.000Z', window_end: CONFIG_CLOCK };
        const first = await f.call('createUsageExport', 'consumer', body), firstId = str(object(object(first.body).operation).result_ref ? object(object(object(first.body).operation).result_ref) : object(first.body), 'id');
        generateExport(f.state, firstId, f.deps); expect(f.state.exports[firstId]!.state).toBe('ready');
        const pending = await f.call('createUsageExport', 'consumer', body), queued = str(object(object(object(pending.body).operation).result_ref), 'id');
        await installFlag(f, 'exports', false); await expect(f.call('createUsageExport', 'consumer', body)).rejects.toThrow('EXPORT_CREATION_DISABLED');
        expect(generateExport(f.state, queued, f.deps).state).toBe('failed'); expect(f.state.exports[queued]!.error_code).toBe('EXPORT_CREATION_DISABLED');
        const context = new Context(f.state, f.deps, f.actors.consumer, { params: { id: firstId }, query: {}, headers: {}, body: {} });
        const downloaded = getExportDownload(context); expect(downloaded.status).toBe(200); expect(typeof downloaded.body).toBe('string');
    });

    it('gates only new query snapshots and keeps existing immutable cursor pages readable', async () => {
        const f = await configRuntimeFixture(), request = { state: f.state, deps: f.deps, actor: f.actors.consumer, schema: 'UsageObservation', input: { params: {}, query: { limit: 1 }, headers: {}, body: {} }, rows: [{ observation_id: randomUUID(), occurred_at: CONFIG_CLOCK }, { observation_id: randomUUID(), occurred_at: CONFIG_CLOCK }] };
        const first = snapshotPage(request); expect(first.rows).toHaveLength(1); await installFlag(f, 'query_snapshots', false);
        expect(() => snapshotPage(request)).toThrow('QUERY_SNAPSHOT_CREATION_DISABLED');
        const next = snapshotPage({ ...request, input: { ...request.input, query: { limit: 1, cursor: first.page.next_cursor as string } } }); expect(next.rows).toHaveLength(1);
    });

    it('issues a session from approved state policy, does not mutate deployment settings and never extends rotation absolute expiry', async () => {
        const f = await configRuntimeFixture(), { policy } = await installIdentity(f), auth = new AuthService(f.store, f.config, { now: f.deps.now }), issued = responseStub(), user = f.state.users[f.actors.consumer.userId]!;
        await auth.issueSession(user, 'app', issued.reply); const cookie = issued.cookies[0]!, session = f.state.sessions[hashToken(cookie.value, f.config.sessionKey)]!;
        expect(session.expiresAt).toBe('2026-12-02T08:02:00.000Z'); expect(session.policyDigest).toBe(identityPolicyDigest(policy as never)); expect(cookie.options.maxAge).toBe(120); expect(f.config.identityPolicy!.session.absolute_ttl_ms).toBe(86400000);
        f.clock('2026-12-02T08:00:30.000Z'); const req = { url: '/api/v1/me', headers: { origin: f.config.appOrigin }, cookies: { [cookie.name]: cookie.value } } as unknown as FastifyRequest; const rotated = responseStub(); await auth.rotateSession(req, rotated.reply);
        const replacement = f.state.sessions[hashToken(rotated.cookies[0]!.value, f.config.sessionKey)]!; expect(replacement.expiresAt).toBe(session.expiresAt); expect(rotated.cookies[0]!.options.maxAge).toBe(90);
    });

    it('rejects deployment client/origin and WebAuthn allowlist widening even with approved state payload', async () => {
        const f = await configRuntimeFixture(); const { policy } = await installIdentity(f, { x: { config_version: 'evil-v1', client_id: 'new-client', redirect_uri: 'https://evil.invalid/api/v1/auth/x/callback', scopes: ['tweet.read', 'users.read'] } });
        expect(() => requireIdentityPolicy(f.state, f.config, f.deps.now())).toThrow('IDENTITY_DEPLOYMENT_PIN_MISMATCH'); expect(f.config.xClientSecret).toBeUndefined(); expect(policy.x).toBeDefined();
        const g = await configRuntimeFixture(); await installIdentity(g, { webauthn: { ...g.policy.webauthn!, allowed_step_up_actions: [...g.policy.webauthn!.allowed_step_up_actions, 'unapproved-action'] } });
        expect(() => requireIdentityPolicy(g.state, g.config, g.deps.now())).toThrow('IDENTITY_ALLOWLIST_PIN_MISMATCH');
    });

    it('rejects genuine WebAuthn completion when same-version policy digest changes mid-ceremony', async () => {
        const f = await configRuntimeFixture(), actor = f.actors.consumer, keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }), jwk = keys.publicKey.export({ format: 'jwk' }), credential = Buffer.from(randomUUID()).toString('base64url'), origin = f.config.appOrigin, rp = new URL(origin).hostname;
        const cose = isoCBOR.encode(new Map<number, number | Uint8Array>([[1, 2], [3, -7], [-1, 1], [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))], [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))]]));
        f.state.authenticators[credential] = { credential_id: credential, user_id: actor.userId, audience: 'app', status: 'active', rp_id: rp, origin, public_key: Buffer.from(cose).toString('base64url'), counter: '0' };
        const service = new WebAuthnService(f.store, f.config, f.deps.now), challenge = await service.beginStepUp(actor, { action: 'activateConfig', target_id: randomUUID(), intent_digest: digest('genuine') });
        const client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: challenge.challenge, origin })), count = Buffer.alloc(4); count.writeUInt32BE(1); const authData = Buffer.concat([createHash('sha256').update(rp).digest(), Buffer.from([0x05]), count]), signature = sign('sha256', Buffer.concat([authData, createHash('sha256').update(client).digest()]), keys.privateKey);
        await installIdentity(f); await expect(service.verifyStepUp(actor, { ceremony_id: challenge.ceremony_id, credential_id: credential, client_data_json: client.toString('base64url'), authenticator_data: authData.toString('base64url'), signature: signature.toString('base64url'), user_handle: null })).rejects.toThrow();
        expect(f.state.authenticators[credential]!.counter).toBe('0');
    });

    it('expires actual nonfinancial snapshot copies but conservatively preserves actual export coverage and operation history', async () => {
        const f = await configRuntimeFixture(); await queries(f); const retention = await f.draft('data_retention', { log_days: 1, audit_days: 3650, finance_years: 10, export_ttl_seconds: 60, policy_version: 'actual-generated-copy-v1' }); await f.review(retention); await f.activate(retention);
        const made = await f.call('createUsageExport', 'consumer', { format: 'csv', projection: 'consumer', window_start: '2026-12-01T08:00:00.000Z', window_end: CONFIG_CLOCK }), eid = str(object(object(object(made.body).operation).result_ref), 'id'); generateExport(f.state, eid, f.deps); expect(f.state.exports[eid]!.state).toBe('ready');
        const snapshot = snapshotPage({ state: f.state, deps: f.deps, actor: f.actors.consumer, schema: 'UsageObservation', input: { params: {}, query: {}, headers: {}, body: {} }, rows: [{ observation_id: randomUUID(), event: 'nonfinancial metadata', latency_ms: 3 }] }).snapshot;
        const operations = digest(f.state.operations), audit = digest(f.state.audit), proofs = digest(f.state.evidenceRecords), immutableExportDigest = f.state.exports[eid]!.content_digest;
        f.clock('2026-12-04T08:00:00.000Z'); const result = await runDataRetentionRuntimeOnce(f.store, f.deps); expect(result?.processed).toBe(1); expect(result?.skipped).toBe(1);
        expect(f.state.querySnapshots[str(snapshot, 'snapshot_id')]).toBeUndefined(); expect(f.state.exports[eid]!.state).toBe('ready'); expect(typeof f.state.exports[eid]!.content).toBe('string'); expect(f.state.exports[eid]!.content_digest).toBe(immutableExportDigest);
        expect(digest(f.state.operations)).toBe(operations); expect(digest(f.state.audit)).toBe(audit); expect(digest(f.state.evidenceRecords)).toBe(proofs);
    });

    it('runs retention in exactly one typed transaction and independent replay reproduces only permitted expiry', async () => {
        const f = await configRuntimeFixture(), id = await f.draft('data_retention', { log_days: 1, audit_days: 3650, finance_years: 10, export_ttl_seconds: 60, policy_version: 'actual-retention-v1' }); await f.review(id); await f.activate(id);
        f.state.querySnapshots['safe'] = { snapshot_id: 'safe', schema: 'UsageObservation', snapshot_at: '2026-11-01T00:00:00.000Z', expires_at: '2026-11-02T00:00:00.000Z', rows: [{ event: 'nonfinancial', latency_ms: 1 }] };
        f.state.querySnapshots['money'] = { snapshot_id: 'money', schema: 'UsageObservation', snapshot_at: '2026-11-01T00:00:00.000Z', expires_at: '2026-11-02T00:00:00.000Z', rows: [{ amount: '5', state: 'unknown' }] };
        const before = structuredClone(f.state), source = lookupFor(f); let captured: ReturnType<typeof currentNormalizedProposalContext>, count = 0;
        const wrapped = { read: f.store.read, transaction: async <T>(fn: (s: PlatformState) => T | Promise<T>) => { count++; captured = currentNormalizedProposalContext(); return f.store.transaction(fn); } } as unknown as PlatformStore;
        const result = await runDataRetentionRuntimeOnce(wrapped, f.deps, 100); expect(result?.processed).toBe(1); expect(count).toBe(1); expect(captured!.kind).toBe('local_maintenance');
        const replayed = structuredClone(before); await replayLocalMaintenanceProposal(before, replayed, f.deps, captured!, source.lookup, f.deps.now()); expect(replayed).toEqual(f.state); expect(f.state.querySnapshots['money']).toEqual(before.querySnapshots['money']);
        await expect(replayLocalMaintenanceProposal(before, structuredClone(before), f.deps, captured!, async () => undefined, f.deps.now())).rejects.toThrow('LOCAL_MAINTENANCE_INDEPENDENT_POLICY_SOURCE_REQUIRED');
        const changed = structuredClone(before), ev = str(changed.configs[id]!, 'artifact_ref'); changed.configArtifacts[ev]!.source_ref = 'repository:tampered'; await expect(replayLocalMaintenanceProposal(changed, structuredClone(changed), f.deps, captured!, source.lookup, f.deps.now())).rejects.toThrow();
    });

    it('does not run legacy destructive cleanup when managed retention proof is revoked', async () => {
        const f = await configRuntimeFixture(), id = await f.draft('data_retention', { log_days: 1, audit_days: 3650, finance_years: 10, export_ttl_seconds: 60, policy_version: 'actual-retention-v1' }); const reviewed = await f.review(id); await f.activate(id);
        f.state.querySnapshots['unknown'] = { schema: 'UsageObservation', expires_at: '2026-11-02T00:00:00.000Z', rows: [{ state: 'unknown', amount: '2' }] }; const old = digest(f.state.querySnapshots); f.state.approvals[reviewed.approvalId]!.revoked_at = CONFIG_CLOCK;
        expect(() => approvedDataRetentionPolicy(f.state, f.deps)).toThrow(); const result = await runLocalTaskRuntimeOnce(f.store, f.deps); expect(result.held).toBe(1); expect(digest(f.state.querySnapshots)).toBe(old);
    });
});
