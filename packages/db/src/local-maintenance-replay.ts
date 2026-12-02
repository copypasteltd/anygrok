import { approvedDataRetentionPolicy, runDataRetentionWorker, type DomainRecord, type EngineDependencies, type EngineInput, type PlatformState } from '@anygrok/domain';
import { StoreError } from './errors.js';
import { canonicalJson } from './json.js';
import { normalizedDigest } from './normalized-validation.js';
import type { TrustedEvidenceLookup } from './normalized-source-validation.js';

/** Closed one-purpose proposal: never accepts a desired after-state, arbitrary deletion list or financial maintenance. */
export interface LocalMaintenanceReplayProposal { kind: string; subjectId: string; actorSessionId: string | null; operationId: string | null; input: EngineInput | null; evidenceId: string | null; evidenceIds: string[]; occurredAt: string; }
const record = (v: unknown): DomainRecord => v && typeof v === 'object' && !Array.isArray(v) ? v as DomainRecord : {};
const strings = (v: unknown): string[] => Array.isArray(v) && v.every(x => typeof x === 'string') ? v as string[] : [];
const text = (v: unknown): string => typeof v === 'string' ? v : '';
function reject(code: string): never { throw new StoreError('INVALID_STATE', code); }

async function source(state: PlatformState, id: string, policy: DomainRecord, environment: string, now: string, lookup: TrustedEvidenceLookup): Promise<void> {
    const row = state.evidenceRecords[id], e = await lookup(id);
    if (!row || !e || e.id !== id || e.kind !== 'config_review' || e.subjectId !== policy.config_id || e.targetDigest !== policy.payload_digest || e.environment !== environment || e.revokedAt !== null || !['human_attestation', 'provider_signature', 'independent_reconciliation'].includes(e.method) || !/^sha256:[a-f0-9]{64}$/.test(e.rawDigest ?? '') || ![e.issuedAt, e.expiresAt, now].every(t => Number.isFinite(Date.parse(t))) || e.issuedAt > now || e.expiresAt <= now || e.payloadDigest !== normalizedDigest(e.payload) || !e.sourceRef || !e.issuer) reject('LOCAL_MAINTENANCE_INDEPENDENT_POLICY_SOURCE_REQUIRED:' + id);
    if (row.evidence_id !== e.id || row.status !== 'verified' || row.revoked_at !== null || row.simulation !== false || row.kind !== e.kind || row.subject_id !== e.subjectId || row.target_digest !== e.targetDigest || row.environment !== e.environment || row.instance !== e.instance || row.epoch !== e.epoch || row.issuer_id !== e.issuer || row.verification_method !== e.method || row.source_ref !== e.sourceRef || row.issued_at !== e.issuedAt || row.expires_at !== e.expiresAt || row.payload_digest !== e.payloadDigest || normalizedDigest(row.payload) !== e.payloadDigest || row.source_raw_digest !== undefined && row.source_raw_digest !== e.rawDigest) reject('LOCAL_MAINTENANCE_POLICY_SOURCE_SUBSTITUTED:' + id);
    const p = e.payload; if (Object.keys(p).sort().join(',') !== 'artifact_id,config_id,kind,payload_digest,review_manifest_ref,schema_version,source_ref' || p.config_id !== policy.config_id || p.kind !== 'data_retention' || p.artifact_id !== policy.artifact_id || p.source_ref !== policy.source_ref || p.payload_digest !== policy.payload_digest) reject('LOCAL_MAINTENANCE_ARTIFACT_SOURCE_MISMATCH');
}

/** Only independent verifier replay may call this with its authoritative before snapshot. The service compares the resulting full state/unit. */
export async function replayLocalMaintenanceProposal(before: PlatformState, after: PlatformState, deps: EngineDependencies, proposal: LocalMaintenanceReplayProposal, lookup: TrustedEvidenceLookup, currentNow: string): Promise<void> {
    if (!deps.environment || before.demo || after.demo || deps.demo || proposal.kind !== 'local_maintenance' || proposal.actorSessionId !== null || proposal.operationId !== null || proposal.evidenceId !== null || proposal.evidenceIds.length || !proposal.input || Object.keys(proposal.input.params).length || Object.keys(proposal.input.query).length || Object.keys(proposal.input.headers).length || canonicalJson(before) !== canonicalJson(after)) reject('LOCAL_MAINTENANCE_SCOPE_REQUIRED');
    const occurred = Date.parse(proposal.occurredAt), current = Date.parse(currentNow); if (!Number.isFinite(occurred) || !Number.isFinite(current) || occurred > current || current - occurred > 300000 || deps.now() !== proposal.occurredAt) reject('LOCAL_MAINTENANCE_TIME_REJECTED');
    const body = record(proposal.input.body); if (Object.keys(body).sort().join(',') !== 'limit,payload_digest,policy_id' || body.policy_id !== proposal.subjectId || typeof body.payload_digest !== 'string' || typeof body.limit !== 'number' || !Number.isSafeInteger(body.limit) || body.limit < 1 || body.limit > 1000) reject('LOCAL_MAINTENANCE_COMMAND_REQUIRED');
    const frozen = approvedDataRetentionPolicy(before, deps), fresh = approvedDataRetentionPolicy(before, { ...deps, now: () => currentNow });
    if (!frozen || !fresh || frozen.config_id !== proposal.subjectId || frozen.payload_digest !== body.payload_digest || canonicalJson(frozen) !== canonicalJson(fresh)) reject('LOCAL_MAINTENANCE_POLICY_CHANGED');
    const policy = before.configs[proposal.subjectId]!; const ids = new Set(strings(policy.evidence_refs));
    for (const aid of strings(policy.approval_ids)) { const approval = before.approvals[aid]; if (!approval || approval.action !== 'activateConfig' || approval.subject_id !== proposal.subjectId || approval.target_digest !== body.payload_digest || !strings(approval.evidence_refs).length) reject('LOCAL_MAINTENANCE_APPROVAL_SOURCE_REQUIRED'); for (const id of strings(approval.evidence_refs)) ids.add(id); }
    if (!ids.size) reject('LOCAL_MAINTENANCE_INDEPENDENT_POLICY_SOURCE_REQUIRED');
    for (const id of ids) await source(before, id, frozen, deps.environment, currentNow, lookup);
    // Revalidates the current exact artifact + approvals, then only bounded conservative duplicate expiry.
    const result = runDataRetentionWorker(after, deps, { limit: body.limit }); if (result.policy_id !== text(body.policy_id)) reject('LOCAL_MAINTENANCE_POLICY_CHANGED');
}
