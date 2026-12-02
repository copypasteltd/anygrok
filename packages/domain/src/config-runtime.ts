import { createHash } from 'node:crypto';
import { Context, commandDigest } from './context.js';
import type { DomainRecord, EngineDependencies, EngineResult, JsonValue, PlatformState } from './types.js';
import { PlatformError } from './types.js';
import { assertApprovalRecords, assertEvidenceRecords } from './evidence-registry.js';
import { D, decimal, fraction } from './money.js';
import { assert, bump, canonical, digest, object, required, str, strings, text, utc } from './utils.js';

/** No native configuration write port exists. These are observation-backed projections, not a billing engine. */
export const nativeConfigKinds = ['pricing', 'sharing_rule', 'currency'] as const;
export type NativeConfigKind = typeof nativeConfigKinds[number];
export const runtimeConfigKinds = new Set<string>([...nativeConfigKinds, 'feature_flag', 'data_retention', 'identity_policy']);
export const localFeatureScopes = Object.freeze(['exports', 'query_snapshots'] as const);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const id = (v: unknown): string => { const s = text(v, 120); assert(/^[A-Za-z0-9:_-]+$/.test(s), 'CONFIG_IDENTIFIER_INVALID', 422); return s; };
const uint = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
function exact(p: DomainRecord, allowed: readonly string[], requiredFields: readonly string[] = allowed): void {
    assert(Object.keys(p).every(k => allowed.includes(k)) && requiredFields.every(k => Object.hasOwn(p, k)), 'CONFIG_FIELD_UNSUPPORTED', 422);
}
function refs(value: unknown): string[] { const list = strings(value); assert(list.length <= 30 && new Set(list).size === list.length && list.every(v => uuid.test(v)), 'CONFIG_EVIDENCE_REFS_INVALID', 422); return list; }
function namespace(value: unknown): DomainRecord { const ns = object(value); exact(ns, ['environment', 'instance', 'epoch']); for (const k of ['environment', 'instance', 'epoch']) id(ns[k]); return ns; }
function safeUrl(value: unknown, https = false): URL {
    const url = new URL(text(value, 500)); assert((https ? url.protocol === 'https:' : ['http:', 'https:'].includes(url.protocol)) && !url.username && !url.password && !url.hash && !url.search, 'CONFIG_URL_INVALID', 422); return url;
}

/** Reviewed, closed schemas: opaque YAML, rules, wildcards and caller-asserted verified flags are not executable policy. */
export function validateRuntimeConfigPayload(kind: string, p: DomainRecord): void {
    if (!runtimeConfigKinds.has(kind)) return;
    assert(Buffer.byteLength(canonical(p)) <= 262144, 'CONFIG_ARTIFACT_TOO_LARGE', 422);
    if (kind === 'feature_flag') {
        exact(p, ['scope', 'enabled', 'evidence_refs', 'expires_at']);
        assert(localFeatureScopes.includes(p.scope as typeof localFeatureScopes[number]) && typeof p.enabled === 'boolean', 'FEATURE_SCOPE_UNSUPPORTED', 422);
        refs(p.evidence_refs); utc(p.expires_at);
    }
    if (kind === 'data_retention') {
        exact(p, ['log_days', 'audit_days', 'finance_years', 'export_ttl_seconds', 'policy_version']); id(p.policy_version);
        assert(uint(p.log_days, 1, 3650) && uint(p.audit_days, 3650, 365000) && uint(p.finance_years, 10, 1000) && uint(p.export_ttl_seconds, 60, 86400), 'RETENTION_POLICY_INVALID', 422);
        // These immutable floors are preservation constraints, NOT permission to delete audit/finance at their end.
    }
    if (kind === 'pricing') {
        exact(p, ['source_catalog_ref', 'native_namespace', 'prices', 'effective_at', 'evidence_refs']); id(p.source_catalog_ref); namespace(p.native_namespace); refs(p.evidence_refs); utc(p.effective_at);
        assert(Array.isArray(p.prices) && p.prices.length > 0 && p.prices.length <= 1000, 'PRICING_POLICY_INVALID', 422); const seen = new Set<string>();
        for (const value of p.prices) { const price = object(value); exact(price, ['model_id', 'unit', 'price']); id(price.model_id); id(price.unit); const money = object(price.price); exact(money, ['amount', 'currency_config_id', 'monetary_scale_version_id']); decimal(money.amount, 12); id(money.currency_config_id); id(money.monetary_scale_version_id); const key = canonical([price.model_id, price.unit]); assert(!seen.has(key), 'PRICING_POLICY_DUPLICATE', 422); seen.add(key); }
    }
    if (kind === 'sharing_rule') {
        exact(p, ['policy_version', 'scope', 'sharing_fraction', 'eligible_evidence_kinds', 'evidence_refs', 'native_namespace']); id(p.policy_version);
        assert(p.scope === 'included_supply', 'SHARING_SCOPE_UNSUPPORTED', 422); fraction(p.sharing_fraction); namespace(p.native_namespace); refs(p.evidence_refs);
        const kinds = strings(p.eligible_evidence_kinds); assert(kinds.length > 0 && new Set(kinds).size === kinds.length && kinds.every(k => ['attempt_receipt', 'native_debit_receipt', 'revenue_basis'].includes(k)), 'SHARING_EVIDENCE_KIND_UNSUPPORTED', 422);
    }
    if (kind === 'currency') {
        exact(p, ['currency', 'native_unit', 'native_to_money', 'ledger_scale', 'native_scale', 'channel_scale', 'calculation_scale', 'simulation', 'real_value', 'native_namespace']);
        assert(typeof p.currency === 'string' && /^[A-Z][A-Z0-9_]{2,11}$/.test(p.currency), 'CURRENCY_POLICY_INVALID', 422); id(p.native_unit); assert(new D(decimal(p.native_to_money, 18)).gt(0), 'CURRENCY_POLICY_INVALID', 422); namespace(p.native_namespace);
        for (const key of ['ledger_scale', 'native_scale', 'channel_scale', 'calculation_scale']) assert(uint(p[key], 0, key === 'calculation_scale' ? 18 : 12), 'CURRENCY_POLICY_INVALID', 422);
        assert(Number(p.channel_scale) <= Number(p.ledger_scale) && Number(p.ledger_scale) <= Number(p.calculation_scale) && Number(p.native_scale) <= Number(p.calculation_scale) && typeof p.simulation === 'boolean' && typeof p.real_value === 'boolean' && p.simulation !== p.real_value, 'CURRENCY_POLICY_INVALID', 422);
    }
    if (kind === 'identity_policy') validateIdentityPayload(p);
}

/** Matches the pinned AuthService policy vocabulary. The API ALSO parses its authoritative identityPolicySchema and deployment pins. */
function validateIdentityPayload(p: DomainRecord): void {
    exact(p, ['schema_version', 'version', 'environment', 'approval_id', 'valid_from', 'expires_at', 'session', 'x', 'agreement', 'webauthn', 'notification'], ['schema_version', 'version', 'environment', 'approval_id', 'valid_from', 'expires_at', 'session']);
    assert(p.schema_version === 1 && uuid.test(text(p.approval_id)), 'IDENTITY_POLICY_INVALID', 422); id(p.version); id(p.environment); assert(utc(p.valid_from) < utc(p.expires_at), 'IDENTITY_POLICY_INVALID', 422);
    const session = object(p.session), bounds: Record<string, [number, number]> = { absolute_ttl_ms: [60000, 86400000], idle_ttl_ms: [60000, 1800000], activity_interval_ms: [1000, 60000], oauth_ttl_ms: [30000, 600000], ceremony_ttl_ms: [30000, 300000], step_up_ttl_ms: [10000, 300000], auth_freshness_ms: [30000, 600000] };
    exact(session, ['key_version', ...Object.keys(bounds), 'rotate_on_step_up']); id(session.key_version); for (const [k, [min, max]] of Object.entries(bounds)) assert(uint(session[k], min, max), 'IDENTITY_POLICY_INVALID', 422); assert(session.rotate_on_step_up === true, 'IDENTITY_POLICY_INVALID', 422);
    if (p.x !== undefined) { const x = object(p.x); exact(x, ['config_version', 'client_id', 'redirect_uri', 'scopes']); id(x.config_version); id(x.client_id); safeUrl(x.redirect_uri); assert(canonical(x.scopes) === canonical(['tweet.read', 'users.read']), 'IDENTITY_POLICY_INVALID', 422); }
    if (p.agreement !== undefined) { const a = object(p.agreement); exact(a, ['agreement_version_id', 'digest', 'text', 'url']); assert(uuid.test(text(a.agreement_version_id)) && typeof a.text === 'string' && a.text.length > 0 && a.text.length <= 50000 && a.digest === 'sha256:' + createHash('sha256').update(a.text, 'utf8').digest('hex') && typeof a.url === 'string' && /^[/]legal[/][A-Za-z0-9/_-]*$/.test(a.url) && a.url.length <= 256, 'IDENTITY_POLICY_INVALID', 422); }
    if (p.webauthn !== undefined) { const w = object(p.webauthn); exact(w, ['bootstrap_ttl_ms', 'recovery_ttl_ms', 'recovery_cooldown_ms', 'minimum_recovery_evidence', 'allowed_step_up_actions', 'recovery_evidence_kinds']); assert(uint(w.bootstrap_ttl_ms, 30000, 3600000) && uint(w.recovery_ttl_ms, 60000, 604800000) && uint(w.recovery_cooldown_ms, 0, 604800000) && uint(w.minimum_recovery_evidence, 2, 10), 'IDENTITY_POLICY_INVALID', 422); for (const [key, max] of [['allowed_step_up_actions', 100], ['recovery_evidence_kinds', 20]] as const) { const list = strings(w[key]); assert(list.length > 0 && list.length <= max && new Set(list).size === list.length, 'IDENTITY_POLICY_INVALID', 422); list.forEach(id); } }
    if (p.notification !== undefined) { const n = object(p.notification); exact(n, ['provider_id', 'endpoint_origin', 'receipt_public_key', 'verification_ttl_ms', 'contact_ttl_ms', 'max_contact_channels', 'request_timeout_ms']); id(n.provider_id); assert(safeUrl(n.endpoint_origin, true).origin === n.endpoint_origin && uint(n.verification_ttl_ms, 60000, 3600000) && uint(n.contact_ttl_ms, 86400000, 31536000000) && uint(n.max_contact_channels, 1, 5) && uint(n.request_timeout_ms, 100, 15000), 'IDENTITY_POLICY_INVALID', 422); const key = object(n.receipt_public_key); exact(key, ['kty', 'crv', 'x']); assert(key.kty === 'OKP' && key.crv === 'Ed25519' && typeof key.x === 'string' && /^[A-Za-z0-9_-]{43}$/.test(key.x), 'IDENTITY_POLICY_INVALID', 422); }
}

function approvalAndArtifact(state: PlatformState, deps: EngineDependencies, row: DomainRecord, at = deps.now()): DomainRecord {
    const now = utc(deps.now()), payload = object(row.payload), artifact = required(state.configArtifacts[str(row, 'artifact_ref')], 'CONFIG_ARTIFACT_NOT_FOUND');
    assert(state.demo === deps.demo && row.environment === deps.environment && row.simulation === state.demo && row.revoked_at === null && utc(row.effective_at) <= utc(at) && utc(row.expires_at) > utc(at), 'CONFIG_RUNTIME_UNAVAILABLE', 503);
    assert(artifact.artifact_id === row.artifact_ref && artifact.kind === row.kind && artifact.schema_version === row.schema_version && artifact.environment === row.environment && artifact.payload_digest === row.payload_digest && digest(artifact.payload) === row.payload_digest && digest(payload) === row.payload_digest && artifact.expires_at === row.expires_at, 'CONFIG_ARTIFACT_MISMATCH', 409);
    assert(typeof artifact.source_ref === 'string' && /^(repository|deployment|provider|native|signed-artifact):[^\s]+$/.test(artifact.source_ref), 'CONFIG_SOURCE_UNTRUSTED', 403);
    validateRuntimeConfigPayload(str(row, 'kind'), payload);
    assertApprovalRecords(state, { ids: strings(row.approval_ids), action: 'activateConfig', subjectId: str(row, 'config_id'), targetDigest: str(row, 'payload_digest'), requesterId: str(row, 'created_by'), now });
    const reviews = assertEvidenceRecords(state, { ids: strings(row.evidence_refs), kind: 'config_review', subjectId: str(row, 'config_id'), targetDigest: str(row, 'payload_digest'), environment: deps.environment!, now, allowSimulation: state.demo, methods: ['human_attestation', 'provider_signature', 'independent_reconciliation'] });
    for (const review of reviews) { const fact = object(review.payload); exact(fact, ['config_id', 'kind', 'schema_version', 'artifact_id', 'source_ref', 'payload_digest', 'review_manifest_ref']); assert(fact.config_id === row.config_id && fact.kind === row.kind && fact.schema_version === row.schema_version && fact.artifact_id === artifact.artifact_id && fact.source_ref === artifact.source_ref && fact.payload_digest === row.payload_digest && fact.review_manifest_ref === row.review_manifest_ref, 'CONFIG_REVIEW_SOURCE_MISMATCH', 403); }
    return artifact;
}
function assertPricingCatalogSource(state: PlatformState, deps: EngineDependencies, payload: DomainRecord): void {
    const catalog = required(state.configs[str(payload, 'source_catalog_ref')], 'PRICING_SOURCE_CATALOG_REQUIRED'), source = object(catalog.payload), artifact = required(state.configArtifacts[str(catalog, 'artifact_ref')], 'CONFIG_ARTIFACT_NOT_FOUND');
    assert(catalog.kind === 'model_catalog' && ['active', 'retired'].includes(String(catalog.state)) && catalog.environment === deps.environment && catalog.revoked_at === null && utc(catalog.effective_at) <= utc(deps.now()) && utc(catalog.expires_at) > utc(deps.now()) && catalog.payload_digest === digest(source) && artifact.artifact_id === catalog.artifact_ref && artifact.kind === 'model_catalog' && artifact.environment === deps.environment && artifact.payload_digest === catalog.payload_digest && digest(artifact.payload) === catalog.payload_digest && typeof artifact.source_ref === 'string' && /^(repository|deployment|provider|native|signed-artifact):[^\s]+$/.test(artifact.source_ref) && canonical(namespace(source.native_namespace)) === canonical(namespace(payload.native_namespace)), 'PRICING_SOURCE_CATALOG_MISMATCH', 409);
    assertApprovalRecords(state, { ids: strings(catalog.approval_ids), action: 'activateConfig', subjectId: str(catalog, 'config_id'), targetDigest: str(catalog, 'payload_digest'), requesterId: str(catalog, 'created_by'), now: utc(deps.now()) });
    assertEvidenceRecords(state, { ids: strings(catalog.evidence_refs), kind: 'config_review', subjectId: str(catalog, 'config_id'), targetDigest: str(catalog, 'payload_digest'), environment: deps.environment!, now: utc(deps.now()), allowSimulation: state.demo });
    assert(Array.isArray(source.items), 'PRICING_SOURCE_CATALOG_MISMATCH', 409);
    for (const entry of payload.prices as DomainRecord[]) { const model = (source.items as DomainRecord[]).find(m => m.model_id === entry.model_id); assert(model && model.capability_status === 'approved' && Array.isArray(model.prices) && model.prices.some(v => canonical(v) === canonical({ unit: entry.unit!, price: entry.price! })), 'PRICING_SOURCE_VALUE_MISMATCH', 409); }
}

function assertIdentityApproval(state: PlatformState, deps: EngineDependencies, payload: DomainRecord): void {
    const { approval_id, ...policy } = payload, target = commandDigest('identityPolicy', { params: {}, body: policy }), now = utc(deps.now());
    assert(payload.environment === deps.environment && utc(payload.valid_from) <= now && utc(payload.expires_at) > now, 'IDENTITY_POLICY_UNAPPROVED', 503);
    const approval = assertApprovalRecords(state, { ids: [text(approval_id)], action: 'activateIdentityPolicy', subjectId: str(payload, 'version'), targetDigest: target, now })[0]!;
    assertEvidenceRecords(state, { ids: strings(approval.evidence_refs), kind: 'identity_policy', subjectId: str(payload, 'version'), targetDigest: target, environment: deps.environment!, now, allowSimulation: state.demo, methods: ['human_attestation', 'provider_signature'] });
}
function activeRows(state: PlatformState, kind: string): DomainRecord[] { return Object.values(state.configs).filter(r => r.kind === kind && r.state === 'active'); }
const snapshotKey = (configId: string): string => 'config_snapshot/' + configId;
function snapshot(state: PlatformState, deps: EngineDependencies, row: DomainRecord, at = deps.now()): DomainRecord {
    const artifact = approvalAndArtifact(state, deps, row, at), saved = required(state.gates[snapshotKey(str(row, 'config_id'))], 'CONFIG_CONSUMER_NOT_CONFIRMED');
    const { snapshot_digest, ...facts } = saved; assert(snapshot_digest === digest(facts) && saved.config_id === row.config_id && saved.payload_digest === row.payload_digest && saved.artifact_id === artifact.artifact_id && saved.source_ref === artifact.source_ref && canonical(saved.payload) === canonical(row.payload), 'CONFIG_SNAPSHOT_CHANGED', 409);
    return saved;
}

/** Existing functionality may pass a legacy default. Once a scope is configured, expiry/revocation/tampering NEVER restores that default. */
export function featureFlagEnabled(state: PlatformState, deps: EngineDependencies, scope: string, defaultEnabled = false): boolean {
    assert(localFeatureScopes.includes(scope as typeof localFeatureScopes[number]), 'FEATURE_SCOPE_UNSUPPORTED', 422);
    const configured = Object.values(state.configs).filter(r => r.kind === 'feature_flag' && object(r.payload).scope === scope && ['active', 'retired'].includes(String(r.state)));
    if (!configured.length) return state.gates['feature_flag/' + scope] ? false : defaultEnabled;
    const rows = configured.filter(r => r.state === 'active'); if (rows.length !== 1) return false;
    try { const p = object(snapshot(state, deps, rows[0]!).payload); return utc(p.expires_at) > utc(deps.now()) && p.enabled === true; } catch { return false; }
}

/** Permanent idempotency is not a grant to replay expired or swapped config authority. Root engine calls this before cached results. */
export function assertConfigActivationReplay(c: Context, operationId: string): void {
    if (operationId !== 'activateConfig' && operationId !== 'decideConfig') return;
    const row = required(c.state.configs[c.input.params.id ?? '']); if (!runtimeConfigKinds.has(str(row, 'kind'))) return;
    approvalAndArtifact(c.state, c.deps, row);
    if (operationId === 'activateConfig' && row.state === 'active') {
        if (nativeConfigKinds.includes(str(row, 'kind') as NativeConfigKind)) approvedNativeConfigProjection(c.state, c.deps, str(row, 'kind') as NativeConfigKind);
        else { snapshot(c.state, c.deps, row); if (row.kind === 'identity_policy') assertIdentityApproval(c.state, c.deps, object(row.payload)); }
    }
}

export function approvedIdentityPolicy(state: PlatformState, deps: EngineDependencies): DomainRecord | undefined {
    const rows = activeRows(state, 'identity_policy'); if (!rows.length) return undefined; assert(rows.length === 1, 'IDENTITY_POLICY_AMBIGUOUS', 503);
    const p = object(snapshot(state, deps, rows[0]!).payload); assertIdentityApproval(state, deps, p); return structuredClone(p);
}

function nativeProof(state: PlatformState, deps: EngineDependencies, row: DomainRecord, artifact: DomainRecord, maintenancePlanId: string, fresh: boolean): DomainRecord | undefined {
    const ns = namespace(object(row.payload).native_namespace), now = utc(deps.now()); assert(ns.environment === deps.environment, 'CONFIG_NAMESPACE_MISMATCH', 403);
    const candidates = Object.values(state.evidenceRecords).filter(e => e.kind === 'native_config_activation' && e.subject_id === row.config_id && e.target_digest === row.payload_digest);
    for (const candidate of candidates.sort((a, b) => String(b.issued_at).localeCompare(String(a.issued_at)))) {
        try {
            const e = assertEvidenceRecords(state, { ids: [str(candidate, 'evidence_id')], kind: 'native_config_activation', subjectId: str(row, 'config_id'), targetDigest: str(row, 'payload_digest'), environment: str(ns, 'environment'), instance: str(ns, 'instance'), epoch: str(ns, 'epoch'), now, allowSimulation: state.demo, methods: ['provider_signature', 'native_http_verifier'] })[0]!;
            assert(typeof e.source_ref === 'string' && /^(native|provider|signed-receipt):[^\s]+$/.test(e.source_ref) && e.issuer_id !== row.created_by && e.issuer_id !== row.approved_by, 'CONFIG_ACTIVATION_SOURCE_UNTRUSTED', 403);
            const p = object(e.payload); exact(p, ['config_id', 'kind', 'artifact_id', 'source_ref', 'payload_digest', 'environment', 'instance', 'epoch', 'observed_state', 'observed_digest', 'observed_at', 'conclusion', 'native_operation_ref', 'maintenance_plan_id', 'stop_new_calls', 'inflight']);
            assert(p.config_id === row.config_id && p.kind === row.kind && p.artifact_id === artifact.artifact_id && p.source_ref === artifact.source_ref && p.payload_digest === row.payload_digest && p.environment === ns.environment && p.instance === ns.instance && p.epoch === ns.epoch && p.observed_digest === row.payload_digest && digest(p.observed_state) === row.payload_digest && canonical(p.observed_state) === canonical(row.payload) && p.conclusion === 'active' && p.maintenance_plan_id === maintenancePlanId && p.stop_new_calls === 'confirmed' && p.inflight === 'drained', 'CONFIG_ACTIVATION_PROOF_MISMATCH', 409);
            text(p.native_operation_ref, 200); const observed = utc(p.observed_at); assert(observed <= now && observed >= utc(row.effective_at) && observed <= utc(e.issued_at), 'CONFIG_ACTIVATION_PROOF_STALE', 409);
            if (fresh) assert(Date.parse(now) - Date.parse(observed) <= 300000 && Date.parse(now) - Date.parse(utc(e.issued_at)) <= 300000 && observed >= utc(row.activation_requested_at), 'CONFIG_ACTIVATION_PROOF_STALE', 409);
            return e;
        } catch (error) { if (!(error instanceof PlatformError)) throw error; }
    }
    return undefined;
}

/** Current native projection requires a current, independently authenticated observation; historical reads never rewrite an order/quote. */
export function approvedNativeConfigProjection(state: PlatformState, deps: EngineDependencies, kind: NativeConfigKind, configId?: string, at = deps.now()): DomainRecord | undefined {
    assert(nativeConfigKinds.includes(kind), 'CONFIG_KIND_UNSUPPORTED', 422); const rows = configId ? [required(state.configs[configId])] : activeRows(state, kind);
    if (!rows.length) return undefined; assert(rows.length === 1, 'CONFIG_PROJECTION_AMBIGUOUS', 503); const row = rows[0]!;
    assert(row.kind === kind && (row.state === 'active' || configId && row.state === 'retired'), 'CONFIG_RUNTIME_UNAVAILABLE', 503); const saved = snapshot(state, deps, row, at);
    if (!configId || row.state === 'active') { const artifact = required(state.configArtifacts[str(row, 'artifact_ref')]), proof = nativeProof(state, deps, { ...row, activation_requested_at: row.confirmed_at! }, artifact, str(saved, 'maintenance_plan_id'), false); assert(proof && Date.parse(deps.now()) - Date.parse(utc(object(proof.payload).observed_at)) <= 300000, 'CONFIG_ACTIVATION_PROOF_STALE', 503); }
    if (kind === 'pricing' && row.state === 'active') assertPricingCatalogSource(state, deps, object(saved.payload));
    return structuredClone(saved);
}

/** Only this per-kind boundary can turn a newly managed config into active. The caller has already checked generic decision approvals. */
export function activateRuntimeConfig(c: Context, row: DomainRecord, artifact: DomainRecord): EngineResult | undefined {
    const kind = str(row, 'kind'); if (!runtimeConfigKinds.has(kind)) return undefined;
    assert(['approved', 'backend_pending'].includes(str(row, 'state')), 'CONFIG_SNAPSHOT_CONFLICT', 409); approvalAndArtifact(c.state, c.deps, row);
    const p = object(row.payload); if (kind === 'pricing') { assertPricingCatalogSource(c.state, c.deps, p); assert(utc(p.effective_at) <= utc(row.effective_at), 'PRICING_EFFECTIVE_AT_MISMATCH', 409); } if (kind === 'feature_flag') assert(utc(p.expires_at) > c.now && utc(p.expires_at) <= utc(row.expires_at), 'FEATURE_POLICY_EXPIRED', 409);
    if (kind === 'currency') assert(p.simulation === c.state.demo && p.real_value === !c.state.demo, 'CURRENCY_ENVIRONMENT_MISMATCH', 403);
    if (kind === 'identity_policy') assertIdentityApproval(c.state, c.deps, p);
    const pending = typeof row.activation_operation_id === 'string' ? c.state.operations[row.activation_operation_id] : undefined;
    const operation = pending ?? c.operation('config_activate', 'config', str(row, 'config_id'), { config_id: row.config_id!, payload_digest: row.payload_digest! });
    assert(operation.kind === 'config_activate' && operation.subject_id === row.config_id && object(operation.intent).payload_digest === row.payload_digest, 'CONFIG_OPERATION_CONFLICT', 409);
    row.activation_operation_id = operation.operation_id!; row.activation_requested_at ??= c.now;
    const native = nativeConfigKinds.includes(kind as NativeConfigKind); let proof: DomainRecord | undefined;
    const maintenance = native ? text(c.body.maintenance_plan_id) : null; if (native) { assert(uuid.test(maintenance!), 'CONFIG_MAINTENANCE_PLAN_REQUIRED', 422); if (row.maintenance_plan_id !== undefined) assert(row.maintenance_plan_id === maintenance, 'CONFIG_MAINTENANCE_PLAN_MISMATCH', 409); row.maintenance_plan_id = maintenance; proof = nativeProof(c.state, c.deps, row, artifact, maintenance!, true); }
    if (native && !proof) {
        row.state = 'backend_pending'; row.blocking_reasons = ['NATIVE_CONFIG_ACTIVATION_PROOF_REQUIRED']; bump(row);
        operation.status = 'result_unknown'; operation.effect_state = 'unknown'; operation.remote_effect = 'not_sent'; operation.manual_hold = true; operation.processing_disposition = 'awaiting_activation_proof'; operation.updated_at = c.now; bump(operation); c.finishOutbox(operation); return c.accepted(operation);
    }
    const facts: DomainRecord = { config_id: row.config_id!, kind, artifact_id: artifact.artifact_id!, source_ref: artifact.source_ref!, payload_digest: row.payload_digest!, payload: structuredClone(p), environment: row.environment!, effective_at: row.effective_at!, expires_at: row.expires_at!, confirmed_at: c.now, effect_boundary: native ? 'observed_native_projection' : 'local_configuration_consumer', evidence_ids: proof ? [proof.evidence_id!] : [], maintenance_plan_id: maintenance };
    const key = snapshotKey(str(row, 'config_id')); assert(!c.state.gates[key], 'CONFIG_SNAPSHOT_ALREADY_PUBLISHED', 409); c.state.gates[key] = { ...facts, snapshot_digest: digest(facts) };
    for (const previous of Object.values(c.state.configs)) if (previous.config_id !== row.config_id && previous.kind === kind && previous.state === 'active' && (kind !== 'feature_flag' || object(previous.payload).scope === p.scope)) { previous.state = 'retired'; previous.retired_at = c.now; bump(previous); }
    row.state = 'active'; row.confirmed_at = c.now; row.blocking_reasons = []; bump(row);
    c.state.gates[kind === 'feature_flag' ? 'feature_flag/' + str(p, 'scope') : 'config_runtime/' + kind] = { config_id: row.config_id!, payload_digest: row.payload_digest!, snapshot_digest: digest(facts) };
    operation.status = 'succeeded'; operation.effect_state = 'confirmed'; operation.remote_effect = native ? 'verified' : 'not_sent'; operation.manual_hold = false; operation.processing_disposition = 'normal'; operation.updated_at = c.now; operation.confirmation_boundary = facts.effect_boundary!; operation.confirmation_evidence_ids = facts.evidence_ids!; bump(operation); c.finishOutbox(operation);
    return c.accepted(operation);
}

const preservationKeys = /(?:amount|money|price|cost|currency|journal|ledger|financial|receipt|evidence|billing|payment|earning|settlement|refund|payout|claim|proof|hold|dispute|reconcil|idempotency)/i;
function protectedCopy(value: JsonValue, depth = 0): boolean {
    if (depth > 20) return true; if (typeof value === 'string') return ['unknown', 'result_unknown', 'held', 'pending_verification', 'conflicting', 'manual_hold'].includes(value);
    if (!value || typeof value !== 'object') return false;
    if (Array.isArray(value)) return value.some(v => protectedCopy(v, depth + 1));
    return Object.entries(value).some(([key, v]) => (preservationKeys.test(key) && v !== null && v !== false && !(Array.isArray(v) && v.length === 0)) || protectedCopy(v, depth + 1));
}
export function approvedDataRetentionPolicy(state: PlatformState, deps: EngineDependencies): DomainRecord | undefined {
    const rows = activeRows(state, 'data_retention'); if (!rows.length) return undefined; assert(rows.length === 1, 'RETENTION_POLICY_AMBIGUOUS', 503); return structuredClone(snapshot(state, deps, rows[0]!));
}
export interface RetentionWorkerResult { processed: number; skipped: number; policy_id: string | null; complete_for_scan: boolean; }
/** Bounded local expiry only. NEVER visits or deletes canonical usage, finance, audit, evidence, approvals, operations or dedup records. */
export function runDataRetentionWorker(state: PlatformState, deps: EngineDependencies, options: { limit?: number } = {}): RetentionWorkerResult {
    const limit = options.limit ?? 100; assert(uint(limit, 1, 1000), 'RETENTION_BATCH_INVALID', 422);
    const rows = activeRows(state, 'data_retention'); if (!rows.length) return { processed: 0, skipped: 0, policy_id: null, complete_for_scan: false }; assert(rows.length === 1, 'RETENTION_POLICY_AMBIGUOUS', 503);
    const row = rows[0]!, p = object(snapshot(state, deps, row).payload), now = utc(deps.now()); let processed = 0, skipped = 0, scanned = 0;
    const retentionGate = state.gates['config_retention_cursor'], cursor = retentionGate && retentionGate.config_id === row.config_id && typeof retentionGate.cursor === 'string' ? retentionGate.cursor : '';
    const candidates = [...Object.keys(state.querySnapshots).map(key => ({ key: 'snapshot/' + key, table: 'snapshot' as const, id: key })), ...Object.keys(state.exports).map(key => ({ key: 'export/' + key, table: 'export' as const, id: key }))].sort((a, b) => a.key.localeCompare(b.key));
    const afterCursor = candidates.filter(item => item.key > cursor), page = afterCursor.slice(0, limit);
    for (const item of page) {
        scanned++; const target = (item.table === 'snapshot' ? state.querySnapshots : state.exports)[item.id]!;
        const expires = typeof target.expires_at === 'string' && Number.isFinite(Date.parse(target.expires_at)) ? utc(target.expires_at) : null;
        const created = target.snapshot_at ?? target.created_at, policyExpiry = typeof created === 'string' && Number.isFinite(Date.parse(created)) ? Date.parse(created) + (item.table === 'snapshot' ? Number(p.log_days) * 86400000 : Number(p.export_ttl_seconds) * 1000) : NaN;
        if (!expires || expires > now || !Number.isFinite(policyExpiry) || policyExpiry > Date.parse(now) || protectedCopy(target)) { skipped++; continue; }
        if (item.table === 'snapshot') {
            if (!['UsageObservation', 'SupplyUsage'].includes(String(target.schema)) || Object.values(state.exports).some(e => e.snapshot_id === item.id && e.state !== 'expired')) { skipped++; continue; }
            delete state.querySnapshots[item.id]; processed++;
        } else {
            const op = typeof target.operation_id === 'string' ? state.operations[target.operation_id] : undefined;
            if (target.projection !== 'consumer_usage' || target.state !== 'ready' || !op || op.kind !== 'export' || op.status !== 'succeeded' || op.effect_state !== 'confirmed' || op.remote_effect !== 'not_sent') { skipped++; continue; }
            // Keep manifest, digests, operation, audit and all proof. Expire only generated duplicate content.
            target.state = 'expired'; target.content = null; target.snapshot_rows = []; target.download_path = null; target.expired_at = now; target.retention_policy_id = row.config_id!; bump(target); processed++;
        }
    }
    const complete = afterCursor.length <= scanned; state.gates['config_retention_cursor'] = { config_id: row.config_id!, cursor: complete ? '' : page.at(-1)?.key ?? '', scanned_at: now, processed, skipped, complete_for_scan: complete };
    return { processed, skipped, policy_id: str(row, 'config_id'), complete_for_scan: complete };
}
