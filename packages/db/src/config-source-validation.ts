import { assertApprovalRecords, commandDigest, validateRuntimeConfigPayload, type DomainRecord, type EngineInput, type PlatformState } from '@anygrok/domain';
import { StoreError } from './errors.js';
import { canonicalJson } from './json.js';
import { normalizedDigest } from './normalized-validation.js';
import type { TrustedEvidenceLookup, TrustedNormalizedEvidence } from './normalized-source-validation.js';

const kinds = new Set(['pricing', 'sharing_rule', 'currency', 'feature_flag', 'data_retention', 'identity_policy']);
const nativeKinds = new Set(['pricing', 'sharing_rule', 'currency']);
const sha = /^sha256:[a-f0-9]{64}$/;
const record = (v: unknown): DomainRecord => v && typeof v === 'object' && !Array.isArray(v) ? v as DomainRecord : {};
const text = (v: unknown): string => typeof v === 'string' ? v : '';
function required(ok: unknown, code: string): asserts ok { if (!ok) throw new StoreError('INVALID_STATE', code); }
function ids(v: unknown, code: string): string[] { required(Array.isArray(v) && v.length > 0 && v.length <= 30 && v.every(x => typeof x === 'string' && x.length > 0) && new Set(v).size === v.length, code); return v as string[]; }
function time(v: unknown): number { const at = typeof v === 'string' ? Date.parse(v) : NaN; required(Number.isFinite(at), 'CONFIG_SOURCE_TIME_INVALID'); return at; }
function exact(row: DomainRecord, fields: readonly string[], code: string): void { required(Object.keys(row).length === fields.length && fields.every(k => Object.hasOwn(row, k)), code); }

/** Re-obtain the verifier's independently stored original. Aggregate status/method/raw fields are comparison material, never authority. */
async function original(state: PlatformState, id: string, environment: string, now: string, lookup: TrustedEvidenceLookup, scope: { kind: string; subject: string; target: string; methods: readonly string[]; instance?: string; epoch?: string }): Promise<TrustedNormalizedEvidence> {
    const row = state.evidenceRecords[id], e = await lookup(id);
    required(row && e && e.id === id && e.kind === scope.kind && e.subjectId === scope.subject && e.targetDigest === scope.target && e.environment === environment && e.revokedAt === null && scope.methods.includes(e.method) && sha.test(e.rawDigest ?? '') && e.sourceRef.length > 0 && e.issuer.length > 0 && time(e.issuedAt) <= time(now) && time(e.expiresAt) > time(now) && time(e.issuedAt) < time(e.expiresAt) && e.payloadDigest === normalizedDigest(e.payload), 'CONFIG_INDEPENDENT_SOURCE_REQUIRED:' + id);
    if (scope.instance !== undefined) required(e.instance === scope.instance && e.epoch === scope.epoch, 'CONFIG_ORIGINAL_NAMESPACE_MISMATCH:' + id);
    required(row.evidence_id === id && row.status === 'verified' && row.revoked_at === null && row.simulation === false && row.kind === e.kind && row.subject_id === e.subjectId && row.target_digest === e.targetDigest && row.payload_digest === e.payloadDigest && normalizedDigest(row.payload) === e.payloadDigest && row.environment === e.environment && row.instance === e.instance && row.epoch === e.epoch && row.issuer_id === e.issuer && row.verification_method === e.method && row.source_ref === e.sourceRef && row.issued_at === e.issuedAt && row.expires_at === e.expiresAt && (row.source_raw_digest === undefined || row.source_raw_digest === e.rawDigest), 'CONFIG_AGGREGATE_SOURCE_SUBSTITUTED:' + id);
    return e;
}
function artifact(state: PlatformState, row: DomainRecord, environment: string, now: string): DomainRecord {
    const a = state.configArtifacts[text(row.artifact_ref)], payload = record(row.payload);
    required(a && row.environment === environment && row.simulation === false && row.revoked_at === null && row.schema_version === 'anygrok.policy.v1' && sha.test(text(row.payload_digest)) && normalizedDigest(payload) === row.payload_digest && time(row.expires_at) > time(now), 'CONFIG_CURRENT_ARTIFACT_REQUIRED');
    required(a.artifact_id === row.artifact_ref && a.kind === row.kind && a.schema_version === row.schema_version && a.environment === environment && a.simulation === false && a.expires_at === row.expires_at && a.payload_digest === row.payload_digest && normalizedDigest(a.payload) === row.payload_digest && canonicalJson(a.payload) === canonicalJson(payload) && typeof a.source_ref === 'string' && /^(repository|deployment|provider|native|signed-artifact):[^\s]+$/.test(a.source_ref), 'CONFIG_CURRENT_ARTIFACT_SUBSTITUTED');
    return a;
}
async function reviews(state: PlatformState, row: DomainRecord, a: DomainRecord, evidenceIds: string[], environment: string, now: string, lookup: TrustedEvidenceLookup): Promise<void> {
    const expected: DomainRecord = { config_id: row.config_id!, kind: row.kind!, schema_version: row.schema_version!, artifact_id: a.artifact_id!, source_ref: a.source_ref!, payload_digest: row.payload_digest!, review_manifest_ref: row.review_manifest_ref! };
    for (const id of [...new Set(evidenceIds)]) {
        const e = await original(state, id, environment, now, lookup, { kind: 'config_review', subject: text(row.config_id), target: text(row.payload_digest), methods: ['human_attestation', 'provider_signature', 'independent_reconciliation'] });
        exact(e.payload, Object.keys(expected), 'CONFIG_REVIEW_ARTIFACT_SCOPE_REQUIRED'); required(canonicalJson(e.payload) === canonicalJson(expected), 'CONFIG_REVIEW_ARTIFACT_SOURCE_SUBSTITUTED');
    }
}
function approvals(state: PlatformState, row: DomainRecord, approvalIds: string[], now: string, action = 'activateConfig', subject = text(row.config_id), target = text(row.payload_digest)): string[] {
    const rows = assertApprovalRecords(state, { ids: approvalIds, action, subjectId: subject, targetDigest: target, requesterId: text(row.created_by), now }), refs: string[] = [];
    for (const approval of rows) { required(approval.simulation === false, 'CONFIG_APPROVAL_SOURCE_REQUIRED'); refs.push(...ids(approval.evidence_refs, 'CONFIG_APPROVAL_SOURCE_REQUIRED')); }
    return refs;
}
async function nativeActivation(state: PlatformState, row: DomainRecord, a: DomainRecord, input: EngineInput, environment: string, now: string, lookup: TrustedEvidenceLookup): Promise<void> {
    const payload = record(row.payload), ns = record(payload.native_namespace); exact(ns, ['environment', 'instance', 'epoch'], 'CONFIG_NATIVE_NAMESPACE_REQUIRED');
    required(ns.environment === environment && text(ns.instance).length > 0 && text(ns.epoch).length > 0, 'CONFIG_NATIVE_NAMESPACE_REQUIRED');
    const body = record(input.body), maintenance = text(body.maintenance_plan_id); required(maintenance.length > 0 && (row.maintenance_plan_id === undefined || row.maintenance_plan_id === maintenance), 'CONFIG_NATIVE_MAINTENANCE_MISMATCH');
    // No receipt means the domain can only retain backend_pending. Never synthesize an issuer, native write or observed state.
    const candidates = Object.values(state.evidenceRecords).filter(e => e.kind === 'native_config_activation' && e.subject_id === row.config_id && e.target_digest === row.payload_digest && e.status === 'verified' && e.revoked_at === null && time(e.expires_at) > time(now));
    for (const candidate of candidates) {
        const e = await original(state, text(candidate.evidence_id), environment, now, lookup, { kind: 'native_config_activation', subject: text(row.config_id), target: text(row.payload_digest), methods: ['provider_signature', 'native_http_verifier'], instance: text(ns.instance), epoch: text(ns.epoch) }), p = e.payload;
        required(/^(native|provider|signed-receipt):[^\s]+$/.test(e.sourceRef) && e.issuer !== row.created_by && e.issuer !== row.approved_by, 'CONFIG_NATIVE_SERVICE_AUTHORITY_REQUIRED');
        exact(p, ['config_id', 'kind', 'artifact_id', 'source_ref', 'payload_digest', 'environment', 'instance', 'epoch', 'observed_state', 'observed_digest', 'observed_at', 'conclusion', 'native_operation_ref', 'maintenance_plan_id', 'stop_new_calls', 'inflight'], 'CONFIG_NATIVE_ACTIVATION_SCOPE_REQUIRED');
        required(p.config_id === row.config_id && p.kind === row.kind && p.artifact_id === a.artifact_id && p.source_ref === a.source_ref && p.payload_digest === row.payload_digest && p.environment === environment && p.instance === ns.instance && p.epoch === ns.epoch && p.observed_digest === row.payload_digest && normalizedDigest(p.observed_state) === row.payload_digest && canonicalJson(p.observed_state) === canonicalJson(payload) && p.conclusion === 'active' && p.maintenance_plan_id === maintenance && text(p.native_operation_ref).length > 0 && p.stop_new_calls === 'confirmed' && p.inflight === 'drained', 'CONFIG_NATIVE_ACTIVATION_SOURCE_SUBSTITUTED');
        const observed = time(p.observed_at), issued = time(e.issuedAt), current = time(now), requested = row.activation_requested_at ?? row.effective_at;
        required(observed >= time(row.effective_at) && observed >= time(requested) && observed <= issued && issued <= current && current - observed <= 300000 && current - issued <= 300000, 'CONFIG_NATIVE_ACTIVATION_SOURCE_STALE');
    }
}

/** Before-shadow verifier hook for the six newly managed kinds only. This authenticates sources, never performs a command or trusts a desired after-state. */
export async function requireRuntimeConfigCommandSources(state: PlatformState, operationId: string, input: EngineInput, environment: string, now: string, lookup: TrustedEvidenceLookup): Promise<void> {
    if (operationId !== 'decideConfig' && operationId !== 'activateConfig') return;
    const row = state.configs[input.params.id ?? '']; if (!row || !kinds.has(text(row.kind))) return;
    required(!state.demo && environment.length > 0, 'CONFIG_NATIVE_SOURCE_SCOPE_REQUIRED'); time(now);
    const a = artifact(state, row, environment, now), payload = record(row.payload), body = record(input.body); validateRuntimeConfigPayload(text(row.kind), payload);
    const reviewIds = operationId === 'decideConfig' ? ids(body.evidence_refs, 'CONFIG_REVIEW_SOURCE_REQUIRED') : ids(row.evidence_refs, 'CONFIG_REVIEW_SOURCE_REQUIRED');
    const approvalIds = operationId === 'decideConfig' ? ids(body.approval_ids, 'CONFIG_APPROVAL_SOURCE_REQUIRED') : ids(row.approval_ids, 'CONFIG_APPROVAL_SOURCE_REQUIRED');
    const approvalRefs = approvals(state, row, approvalIds, now);
    if (operationId === 'activateConfig') { const supplied = ids(body.approval_ids, 'CONFIG_APPROVAL_SOURCE_REQUIRED'); approvalRefs.push(...approvals(state, row, supplied, now)); required(body.expected_digest === row.payload_digest && time(row.effective_at) <= time(now), 'CONFIG_COMMAND_SNAPSHOT_CHANGED'); }
    await reviews(state, row, a, [...reviewIds, ...approvalRefs], environment, now, lookup);
    if (row.kind === 'identity_policy') {
        const { approval_id, ...policy } = payload, target = commandDigest('identityPolicy', { params: {}, body: policy });
        required(payload.environment === environment && time(payload.valid_from) <= time(now) && time(payload.expires_at) > time(now), 'CONFIG_IDENTITY_POLICY_NOT_CURRENT');
        const policyRefs = approvals(state, row, [text(approval_id)], now, 'activateIdentityPolicy', text(payload.version), target);
        for (const id of policyRefs) { const e = await original(state, id, environment, now, lookup, { kind: 'identity_policy', subject: text(payload.version), target, methods: ['human_attestation', 'provider_signature'] }); required(e.payload.policy_version === payload.version && (e.payload.config_id === undefined || e.payload.config_id === row.config_id) && (e.payload.payload_digest === undefined || e.payload.payload_digest === target), 'CONFIG_IDENTITY_POLICY_SOURCE_SUBSTITUTED'); }
    }
    if (row.kind === 'pricing') {
        const source = state.configs[text(payload.source_catalog_ref)]; required(source && source.kind === 'model_catalog' && ['active', 'retired'].includes(text(source.state)), 'CONFIG_PRICING_CATALOG_SOURCE_REQUIRED'); const sourceArtifact = artifact(state, source, environment, now);
        required(canonicalJson(record(source.payload).native_namespace) === canonicalJson(payload.native_namespace), 'CONFIG_PRICING_CATALOG_NAMESPACE_MISMATCH');
        await reviews(state, source, sourceArtifact, [...ids(source.evidence_refs, 'CONFIG_PRICING_REVIEW_SOURCE_REQUIRED'), ...approvals(state, source, ids(source.approval_ids, 'CONFIG_PRICING_APPROVAL_SOURCE_REQUIRED'), now)], environment, now, lookup);
    }
    if (operationId === 'activateConfig' && nativeKinds.has(text(row.kind))) await nativeActivation(state, row, a, input, environment, now, lookup);
}
