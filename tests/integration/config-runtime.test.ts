import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { configRuntimeFixture, CONFIG_CLOCK, CONFIG_ENV, CONFIG_EXPIRY, CONFIG_NAMESPACE } from './fixtures/config-runtime.js';
import { approvedIdentityPolicy, approvedNativeConfigProjection, featureFlagEnabled, runDataRetentionWorker } from '../../packages/domain/src/config-runtime.js';
import { validateConfigArtifact } from '../../packages/domain/src/governance.js';
import { digest, object, str } from '../../packages/domain/src/utils.js';
import { commandDigest } from '../../packages/domain/src/context.js';
import type { DomainRecord } from '../../packages/domain/src/types.js';

const flag = (enabled: boolean, scope = 'exports'): DomainRecord => ({ scope, enabled, evidence_refs: [], expires_at: CONFIG_EXPIRY });
const nativePayload = (kind: 'pricing' | 'sharing_rule' | 'currency'): DomainRecord => kind === 'pricing' ? { source_catalog_ref: 'fixture-catalog', native_namespace: CONFIG_NAMESPACE, prices: [{ model_id: 'fixture-model', unit: 'input_tokens', price: { amount: '0.2', currency_config_id: 'fixture-currency', monetary_scale_version_id: 'fixture-scale' } }], effective_at: CONFIG_CLOCK, evidence_refs: [] } : kind === 'sharing_rule' ? { policy_version: 'fixture-sharing-v1', scope: 'included_supply', sharing_fraction: '0.7', eligible_evidence_kinds: ['attempt_receipt', 'native_debit_receipt', 'revenue_basis'], evidence_refs: [], native_namespace: CONFIG_NAMESPACE } : { currency: 'SYN', native_unit: 'NATIVE_CREDIT', native_to_money: '0.01', ledger_scale: 12, native_scale: 8, channel_scale: 2, calculation_scale: 18, simulation: false, real_value: true, native_namespace: CONFIG_NAMESPACE };
const operation = (result: { body: unknown }): DomainRecord => object(object(result.body).operation);

describe('batch02 exact approved config execution consumers', () => {
    it('changes actual local flag values only after independent review and signed step-up, then rolls back with a new approved version', async () => {
        const f = await configRuntimeFixture(); expect(featureFlagEnabled(f.state, f.deps, 'exports', true)).toBe(true);
        const id = await f.draft('feature_flag', flag(false)); await f.review(id);
        await expect(f.activate(id, randomUUID(), { noStepUp: true })).rejects.toThrow('STEP_UP_REQUIRED');
        expect(featureFlagEnabled(f.state, f.deps, 'exports', true)).toBe(true); const result = await f.activate(id);
        expect(operation(result).status).toBe('succeeded'); expect(operation(result).effect_state).toBe('confirmed'); expect(f.state.operations[str(operation(result), 'operation_id')]!.remote_effect).toBe('not_sent');
        expect(featureFlagEnabled(f.state, f.deps, 'exports', true)).toBe(false);
        const old = digest(f.state.gates['config_snapshot/' + id]); const rollback = await f.draft('feature_flag', flag(true)); await f.review(rollback); await f.activate(rollback);
        expect(featureFlagEnabled(f.state, f.deps, 'exports', true)).toBe(true); expect(f.state.configs[id]!.state).toBe('retired'); expect(digest(f.state.gates['config_snapshot/' + id])).toBe(old);
        expect(Object.values(f.state.stepUps).some(s => s.action === 'activateConfig' && s.verified === true && s.consumed_at !== null)).toBe(true);
    });

    it.each(['pricing', 'sharing_rule', 'currency'] as const)('holds %s native-owned configuration until an exact independent activation receipt then publishes immutable projection only', async kind => {
        const f = await configRuntimeFixture(), payload = nativePayload(kind); if (kind === 'pricing') payload.source_catalog_ref = await f.catalog(); const id = await f.draft(kind, payload), maintenance = randomUUID(); await f.review(id);
        const oldQuotes = digest(f.state.quotes), oldLedger = digest(f.state.journals), pending = operation(await f.activate(id, maintenance));
        expect(pending.status).toBe('result_unknown'); expect(pending.effect_state).toBe('unknown'); expect(f.state.configs[id]!.state).toBe('backend_pending');
        expect(approvedNativeConfigProjection(f.state, f.deps, kind)).toBeUndefined();
        f.nativeReceipt(id, maintenance); const result = operation(await f.activate(id, maintenance));
        expect(result.operation_id).toBe(pending.operation_id); expect(result.status).toBe('succeeded');
        const projection = approvedNativeConfigProjection(f.state, f.deps, kind)!; expect(projection.payload).toEqual(payload); expect(projection.effect_boundary).toBe('observed_native_projection');
        expect(digest(f.state.quotes)).toBe(oldQuotes); expect(digest(f.state.journals)).toBe(oldLedger); expect(Object.keys(f.state.financialPolicies)).toHaveLength(0);
    });

    it.each(['human_attestation', 'wrong_epoch', 'wrong_config', 'wrong_payload', 'not_drained', 'browser_source', 'stale'] as const)('does not activate on %s native proof', async mode => {
        const f = await configRuntimeFixture(), id = await f.draft('sharing_rule', nativePayload('sharing_rule')), maintenance = randomUUID(); await f.review(id); await f.activate(id, maintenance);
        const overrides: DomainRecord = mode === 'wrong_config' ? { config_id: randomUUID() } : mode === 'wrong_payload' ? { observed_state: { ...nativePayload('sharing_rule'), sharing_fraction: '1' } } : mode === 'wrong_epoch' ? { epoch: 'old' } : mode === 'not_drained' ? { inflight: 'unknown' } : {};
        f.nativeReceipt(id, maintenance, overrides, mode === 'human_attestation' ? { method: 'human_attestation' } : mode === 'browser_source' ? { source: 'browser:verified-stub' } : {});
        if (mode === 'stale') f.clock('2026-12-02T08:06:00.000Z');
        const result = operation(await f.activate(id, maintenance)); expect(result.effect_state).toBe('unknown'); expect(f.state.configs[id]!.state).toBe('backend_pending'); expect(approvedNativeConfigProjection(f.state, f.deps, 'sharing_rule')).toBeUndefined();
    });

    it('requires exact source/artifact/reviewed value and rejects unimplemented feature/wildcard/YAML policy', async () => {
        const f = await configRuntimeFixture(), id = await f.draft('feature_flag', flag(true)); await f.review(id);
        f.state.configArtifacts[str(f.state.configs[id]!, 'artifact_ref')]!.source_ref = 'repository:swapped-after-review';
        await expect(f.activate(id)).rejects.toThrow('CONFIG_REVIEW_SOURCE_MISMATCH'); expect(featureFlagEnabled(f.state, f.deps, 'exports')).toBe(false);
        for (const scope of ['*', 'payments', 'native_model_gateway', 'support_attachments']) expect(() => validateConfigArtifact('feature_flag', flag(true, scope))).toThrow('FEATURE_SCOPE_UNSUPPORTED');
        expect(() => validateConfigArtifact('sharing_rule', { ...nativePayload('sharing_rule'), rules: 'allow: *' })).toThrow('CONFIG_FIELD_UNSUPPORTED');
        expect(() => validateConfigArtifact('data_retention', { log_days: 1, audit_days: 1, finance_years: 1, export_ttl_seconds: 60, policy_version: 'illegal-short' })).toThrow('RETENTION_POLICY_INVALID');
    });

    it('fails closed on expired/revoked/tampered active feature authority instead of falling back to enabled', async () => {
        const f = await configRuntimeFixture(), id = await f.draft('feature_flag', flag(true)); const reviewed = await f.review(id); await f.activate(id);
        expect(featureFlagEnabled(f.state, f.deps, 'exports', true)).toBe(true);
        f.state.approvals[reviewed.approvalId]!.revoked_at = CONFIG_CLOCK; expect(featureFlagEnabled(f.state, f.deps, 'exports', true)).toBe(false);
        f.state.approvals[reviewed.approvalId]!.revoked_at = null; f.state.configs[id]!.payload = flag(false); expect(featureFlagEnabled(f.state, f.deps, 'exports', true)).toBe(false);
        f.state.configs[id]!.payload = flag(true); f.clock('2027-02-02T00:00:00.000Z'); expect(featureFlagEnabled(f.state, f.deps, 'exports', true)).toBe(false);
    });

    it('executes bounded nonfinancial expiry only and never deletes finance, audit, unresolved claims, proof or money-bearing copies', async () => {
        const f = await configRuntimeFixture(), payload: DomainRecord = { log_days: 1, audit_days: 3650, finance_years: 10, export_ttl_seconds: 60, policy_version: 'retention-safe-v1' }, id = await f.draft('data_retention', payload); await f.review(id); await f.activate(id);
        const old = '2026-11-01T00:00:00.000Z', expired = '2026-11-02T00:00:00.000Z';
        for (const [sid, rows] of [['a-safe', [{ observation_id: 'safe', status: 'completed', latency_ms: 10 }]], ['b-money', [{ source_cost: { amount: '2' } }]], ['c-unknown', [{ state: 'unknown' }]]] as const) f.state.querySnapshots[sid] = { snapshot_id: sid, schema: 'UsageObservation', rows: structuredClone(rows), snapshot_at: old, expires_at: expired };
        f.state.querySnapshots['d-audit'] = { snapshot_id: 'd-audit', schema: 'Audit', rows: [{ action: 'immutable' }], snapshot_at: old, expires_at: expired };
        f.state.journals['immutable'] = { journal_id: 'immutable', amount: '100', created_at: old }; f.state.usage['unknown'] = { state: 'unknown', observed_at: old }; f.state.idempotency['permanent'] = { state: 'result_unknown' };
        const opid = randomUUID(); f.state.operations[opid] = { operation_id: opid, kind: 'export', status: 'succeeded', effect_state: 'confirmed', remote_effect: 'not_sent' };
        f.state.exports['e-safe'] = { export_id: 'e-safe', operation_id: opid, projection: 'consumer_usage', state: 'ready', content: 'not money', snapshot_rows: [{ state: 'completed', latency_ms: 9 }], expires_at: expired, created_at: old, revision: '1' };
        f.state.exports['f-finance'] = { export_id: 'f-finance', operation_id: opid, projection: 'supplier_statement', state: 'ready', content: 'immutable finance', snapshot_rows: [], expires_at: expired, created_at: old };
        const preserved = () => digest({ finance: f.state.journals, audit: f.state.audit, originals: f.state.usage, proofs: f.state.evidenceRecords, dedup: f.state.idempotency, oldMoney: f.state.querySnapshots['b-money'], oldUnknown: f.state.querySnapshots['c-unknown'], auditCopy: f.state.querySnapshots['d-audit'], statement: f.state.exports['f-finance'] });
        const before = preserved(); let processed = 0; for (let n = 0; n < 10; n++) { const run = runDataRetentionWorker(f.state, f.deps, { limit: 1 }); expect(run.processed).toBeLessThanOrEqual(1); processed += run.processed; if (run.complete_for_scan) break; }
        expect(processed).toBe(2); expect(f.state.querySnapshots['a-safe']).toBeUndefined(); expect(f.state.exports['e-safe']!.content).toBeNull(); expect(f.state.exports['e-safe']!.state).toBe('expired'); expect(preserved()).toBe(before);
    });

    it('uses exact approved state identity policy while preserving the separate identity approval boundary', async () => {
        const f = await configRuntimeFixture(), policy: DomainRecord = { ...structuredClone(f.policy), version: 'state-identity-v2', session: { ...f.policy.session, idle_ttl_ms: 120000 } };
        const { approval_id: _, ...identity } = policy, target = commandDigest('identityPolicy', { params: {}, body: identity });
        const ev = f.evidence('identity_policy', str(policy, 'version'), target, { policy_version: policy.version! }); policy.approval_id = await f.approve('activateIdentityPolicy', str(policy, 'version'), target, [ev]);
        const id = await f.draft('identity_policy', policy); await f.review(id); await f.activate(id);
        expect(approvedIdentityPolicy(f.state, f.deps)).toEqual(policy); expect(object(approvedIdentityPolicy(f.state, f.deps)!.session).idle_ttl_ms).toBe(120000);
        expect(f.config.identityPolicy!.session.idle_ttl_ms).toBe(1800000); // no mutation of deployment config as a fake effect
        f.state.approvals[str(policy, 'approval_id')]!.revoked_at = CONFIG_CLOCK; expect(() => approvedIdentityPolicy(f.state, f.deps)).toThrow('APPROVAL_EXPIRED_OR_REVOKED');
    });
});
