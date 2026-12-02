import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { requireRuntimeConfigCommandSources } from '../../packages/db/src/config-source-validation.js';
import { configRuntimeFixture, CONFIG_CLOCK, CONFIG_ENV, CONFIG_EXPIRY, CONFIG_NAMESPACE } from './fixtures/config-runtime.js';
import { commandDigest } from '../../packages/domain/src/context.js';
import { digest, object, str } from '../../packages/domain/src/utils.js';
import type { DomainRecord, EngineInput } from '../../packages/domain/src/types.js';
import type { TrustedNormalizedEvidence } from '../../packages/db/src/normalized-source-validation.js';

type Fixture = Awaited<ReturnType<typeof configRuntimeFixture>>;
const flag = (): DomainRecord => ({ scope: 'exports', enabled: true, evidence_refs: [], expires_at: CONFIG_EXPIRY });
const sharing = (): DomainRecord => ({ policy_version: 'sharing-source-v1', scope: 'included_supply', sharing_fraction: '0.7', eligible_evidence_kinds: ['attempt_receipt', 'native_debit_receipt', 'revenue_basis'], evidence_refs: [], native_namespace: CONFIG_NAMESPACE });
const lookup = (f: Fixture) => async (id: string) => { const e = f.originalReceipts.get(id); return e ? structuredClone(e) : undefined; };
const activateInput = (f: Fixture, id: string, maintenance = randomUUID()): EngineInput => ({ params: { id }, query: {}, headers: {}, body: { expected_digest: f.state.configs[id]!.payload_digest!, approval_ids: f.state.configs[id]!.approval_ids!, maintenance_plan_id: maintenance } });
async function prepared(f: Fixture, kind = 'feature_flag', payload = flag(), method: 'human_attestation' | 'provider_signature' = 'provider_signature') {
    const id = await f.draft(kind, payload), row = f.state.configs[id]!, artifact = f.state.configArtifacts[str(row, 'artifact_ref')]!;
    const proof = f.evidence('config_review', id, str(row, 'payload_digest'), { config_id: id, kind, schema_version: row.schema_version!, artifact_id: artifact.artifact_id!, source_ref: artifact.source_ref!, payload_digest: row.payload_digest!, review_manifest_ref: row.review_manifest_ref! }, { method });
    const approval = await f.approve('activateConfig', id, str(row, 'payload_digest'), [proof]);
    const decision: EngineInput = { params: { id }, query: {}, headers: {}, body: { decision: 'approve', reason_code: 'independent-source-review', evidence_refs: [proof], approval_ids: [approval] } };
    return { id, proof, approval, decision, decide: () => f.call('decideConfig', 'reviewer', object(decision.body), id) };
}
const check = (f: Fixture, op: string, input: EngineInput, resolver = lookup(f), now = f.deps.now()) => requireRuntimeConfigCommandSources(f.state, op, input, CONFIG_ENV, now, resolver);

describe('independent runtime config command source boundary', () => {
    it('accepts exact independently signed review and human approved review for decide/activate, without executing or mutating any state', async () => {
        for (const method of ['provider_signature', 'human_attestation'] as const) { const f = await configRuntimeFixture(), p = await prepared(f, 'feature_flag', flag(), method), before = digest(f.state); await check(f, 'decideConfig', p.decision); expect(digest(f.state)).toBe(before); await p.decide(); const approved = digest(f.state); await check(f, 'activateConfig', activateInput(f, p.id)); expect(digest(f.state)).toBe(approved); }
        const f = await configRuntimeFixture(); await check(f, 'createQuote', { params: {}, query: {}, headers: {}, body: {} }, async () => { throw new Error('UNRELATED_LOOKUP'); });
    });

    it('rejects missing revoked or expired independent review originals even when aggregate remains verified', async () => {
        const f = await configRuntimeFixture(), p = await prepared(f); await p.decide(); const input = activateInput(f, p.id), original = structuredClone(f.originalReceipts.get(p.proof)!);
        for (const mode of ['missing', 'revoked', 'expired'] as const) { const resolver = async (id: string) => id !== p.proof ? lookup(f)(id) : mode === 'missing' ? undefined : { ...original, ...(mode === 'revoked' ? { revokedAt: CONFIG_CLOCK } : { expiresAt: CONFIG_CLOCK }) }; await expect(check(f, 'activateConfig', input, resolver)).rejects.toThrow('CONFIG_INDEPENDENT_SOURCE_REQUIRED'); expect(f.state.evidenceRecords[p.proof]!.status).toBe('verified'); }
    });

    it('rejects aggregate issuer method namespace payload source and raw substitutions against original signed receipt', async () => {
        const f = await configRuntimeFixture(), p = await prepared(f); await p.decide(); const saved = structuredClone(f.state.evidenceRecords[p.proof]!), input = activateInput(f, p.id);
        const mutations: DomainRecord[] = [{ issuer_id: 'browser-issuer' }, { verification_method: 'native_http_verifier' }, { epoch: 'old' }, { source_ref: 'browser:artifact' }, { source_raw_digest: digest('replaced-raw') }, { payload: { ...object(saved.payload), source_ref: 'repository:substituted' } }];
        for (const change of mutations) { f.state.evidenceRecords[p.proof] = { ...saved, ...change }; await expect(check(f, 'activateConfig', input)).rejects.toThrow('CONFIG_AGGREGATE_SOURCE_SUBSTITUTED'); } f.state.evidenceRecords[p.proof] = saved;
    });

    it('requires actual unchanged artifact schema environment payload and exact independently reviewed source', async () => {
        const f = await configRuntimeFixture(), p = await prepared(f); await p.decide(); const id = str(f.state.configs[p.id]!, 'artifact_ref'), saved = structuredClone(f.state.configArtifacts[id]!), input = activateInput(f, p.id);
        for (const patch of [{ kind: 'currency' }, { schema_version: 'unapproved.v2' }, { environment: 'other' }, { payload: flag(), payload_digest: digest('not-payload') }, { source_ref: 'repository:swapped' }]) { f.state.configArtifacts[id] = { ...saved, ...patch }; await expect(check(f, 'activateConfig', input)).rejects.toThrow(); } f.state.configArtifacts[id] = saved;
        f.state.approvals[p.approval]!.evidence_refs = []; await expect(check(f, 'activateConfig', input)).rejects.toThrow('CONFIG_APPROVAL_SOURCE_REQUIRED');
    });

    it('does not invent missing native authority and only accepts exact fresh independent service activation receipt', async () => {
        const f = await configRuntimeFixture(), p = await prepared(f, 'sharing_rule', sharing()); await p.decide(); const maintenance = randomUUID(), input = activateInput(f, p.id, maintenance);
        await check(f, 'activateConfig', input); const pending = await f.activate(p.id, maintenance); expect(object(object(pending.body).operation).effect_state).toBe('unknown');
        f.nativeReceipt(p.id, maintenance); const before = digest(f.state); await check(f, 'activateConfig', input); expect(digest(f.state)).toBe(before);
        const live = f.state.evidenceRecords[p.proof]!; const resolver = async (id: string) => { const e = await lookup(f)(id); if (e?.kind === 'native_config_activation') return undefined; return e; }; await expect(check(f, 'activateConfig', input, resolver)).rejects.toThrow('CONFIG_INDEPENDENT_SOURCE_REQUIRED'); expect(live.status).toBe('verified');
    });

    it('rejects human native facts wrong original namespace stale observation or nonexact observed payload', async () => {
        for (const mode of ['human', 'namespace', 'stale', 'payload'] as const) {
            const f = await configRuntimeFixture(), p = await prepared(f, 'sharing_rule', sharing()); await p.decide(); const maintenance = randomUUID(), input = activateInput(f, p.id, maintenance); await f.activate(p.id, maintenance);
            f.nativeReceipt(p.id, maintenance, mode === 'payload' ? { observed_state: { ...sharing(), sharing_fraction: '1' } } : mode === 'namespace' ? { epoch: 'old' } : {}, mode === 'human' ? { method: 'human_attestation' } : mode === 'namespace' ? { namespace: { ...CONFIG_NAMESPACE, epoch: 'old' } } : {});
            await expect(check(f, 'activateConfig', input, lookup(f), mode === 'stale' ? '2026-12-02T08:06:00.000Z' : CONFIG_CLOCK)).rejects.toThrow();
        }
    });

    it('revalidates separate exact-version identity policy original approval document, not stale aggregate issuer status', async () => {
        const f = await configRuntimeFixture(), policy: DomainRecord = { ...structuredClone(f.policy), version: 'source-policy-v2' }, { approval_id: _, ...payload } = policy, target = commandDigest('identityPolicy', { params: {}, body: payload });
        const identity = f.evidence('identity_policy', str(policy, 'version'), target, { policy_version: policy.version! }); policy.approval_id = await f.approve('activateIdentityPolicy', str(policy, 'version'), target, [identity]);
        const p = await prepared(f, 'identity_policy', policy); await p.decide(); const input = activateInput(f, p.id); await check(f, 'activateConfig', input);
        const resolver = async (id: string): Promise<TrustedNormalizedEvidence | undefined> => { const e = await lookup(f)(id); return e && id === identity ? { ...e, expiresAt: CONFIG_CLOCK } : e; }; await expect(check(f, 'activateConfig', input, resolver)).rejects.toThrow('CONFIG_INDEPENDENT_SOURCE_REQUIRED');
        f.originalReceipts.get(identity)!.targetDigest = digest('different-policy'); await expect(check(f, 'activateConfig', input)).rejects.toThrow('CONFIG_INDEPENDENT_SOURCE_REQUIRED');
    });

    it('revalidates pricing catalogue review sources independently instead of trusting local published catalogue status', async () => {
        const f = await configRuntimeFixture(), catalog = await f.catalog(), prices: DomainRecord = { source_catalog_ref: catalog, native_namespace: CONFIG_NAMESPACE, prices: [{ model_id: 'fixture-model', unit: 'input_tokens', price: { amount: '0.2', currency_config_id: 'fixture-currency', monetary_scale_version_id: 'fixture-scale' } }], effective_at: CONFIG_CLOCK, evidence_refs: [] }, p = await prepared(f, 'pricing', prices); await p.decide(); const input = activateInput(f, p.id); await check(f, 'activateConfig', input);
        const catalogueReview = (f.state.configs[catalog]!.evidence_refs as string[])[0]!; await expect(check(f, 'activateConfig', input, async (id: string) => id === catalogueReview ? undefined : lookup(f)(id))).rejects.toThrow('CONFIG_INDEPENDENT_SOURCE_REQUIRED'); expect(f.state.configs[catalog]!.state).toBe('active');
    });
});
