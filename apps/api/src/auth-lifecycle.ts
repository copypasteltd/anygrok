import { randomUUID, createHash } from 'node:crypto';
import { PlatformError, commandDigest, assertApprovalRecords, assertEvidenceRecords, approvedIdentityPolicy, type Actor, type DomainRecord, type PlatformState } from '@anygrok/domain';
import { identityPolicySchema, type IdentityPolicy, type OpsOidcConfig, type RuntimeConfig } from './config.js';
export const text = (value: unknown): string => typeof value === 'string' ? value : '';
export const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
export const after = (now: string, duration: number): string => new Date(Date.parse(now) + duration).toISOString();
export const identityPolicyDigest = (policy: IdentityPolicy): string => { const { approval_id: _, ...payload } = policy; return commandDigest('identityPolicy', { params: {}, body: payload }); };
export function hasManagedIdentityPolicy(state: PlatformState): boolean { return Boolean(state.gates['config_runtime/identity_policy']) || Object.values(state.configs).some(r => r.kind === 'identity_policy' && ['active', 'retired'].includes(text(r.state))); }
/** Deployment identity is bootstrap/pins only. Published state policy cannot replace provider secrets, origins, RP or action allowlists. */
export function identityPolicyForState(state: PlatformState, config: RuntimeConfig, now: string): IdentityPolicy | undefined {
    const managed = hasManagedIdentityPolicy(state), raw = managed ? approvedIdentityPolicy(state, { now: () => now, id: () => { throw new Error('IDENTITY_POLICY_READ_ONLY'); }, demo: state.demo, environment: config.environment }) : config.identityPolicy;
    if (!raw) { if (managed) throw new PlatformError('IDENTITY_POLICY_UNAPPROVED', 503); return undefined; }
    const parsed = identityPolicySchema.safeParse(raw); if (!parsed.success) throw new PlatformError('IDENTITY_POLICY_INVALID', 503); const p = parsed.data, pinned = config.identityPolicy;
    if (p.environment !== config.environment) throw new PlatformError('IDENTITY_POLICY_ENVIRONMENT_MISMATCH', 503);
    if (p.x) { const callback = new URL(p.x.redirect_uri), client = config.xClientId ?? pinned?.x?.client_id, redirect = config.xRedirectUri ?? pinned?.x?.redirect_uri; if (!client || !redirect || p.x.client_id !== client || p.x.redirect_uri !== redirect || callback.origin !== config.appOrigin || callback.pathname !== '/api/v1/auth/x/callback' || callback.search || callback.hash || callback.username || callback.password) throw new PlatformError('IDENTITY_DEPLOYMENT_PIN_MISMATCH', 503); }
    if (managed && p.webauthn) { const allow = pinned?.webauthn; if (!allow || p.webauthn.allowed_step_up_actions.some(a => !allow.allowed_step_up_actions.includes(a)) || p.webauthn.recovery_evidence_kinds.some(k => !allow.recovery_evidence_kinds.includes(k))) throw new PlatformError('IDENTITY_ALLOWLIST_PIN_MISMATCH', 503); }
    if (managed && p.notification) { const baseline = pinned?.notification, n = p.notification; if (!baseline || n.provider_id !== baseline.provider_id || n.endpoint_origin !== baseline.endpoint_origin || commandDigest('notificationKey', { params: {}, body: n.receipt_public_key }) !== commandDigest('notificationKey', { params: {}, body: baseline.receipt_public_key })) throw new PlatformError('IDENTITY_PROVIDER_PIN_MISMATCH', 503); }
    for (const origin of [config.appOrigin, config.opsOrigin]) { const url = new URL(origin); if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol) || config.cookieSecure && url.protocol !== 'https:') throw new PlatformError('IDENTITY_RP_PIN_MISMATCH', 503); }
    return p;
}
export function identityPolicyPinMatches(state: PlatformState, row: DomainRecord, p: IdentityPolicy): boolean { const value = row.policy_digest ?? row.policyDigest; return value === identityPolicyDigest(p) || value === undefined && !hasManagedIdentityPolicy(state); }
export function requireIdentityPolicy(state: PlatformState, config: RuntimeConfig, now: string): IdentityPolicy {
    const p = identityPolicyForState(state, config, now);
    if (!p || p.environment !== config.environment || p.valid_from > now || p.expires_at <= now) throw new PlatformError('IDENTITY_POLICY_UNAPPROVED', 503);
    const digest = identityPolicyDigest(p);
    const approval = assertApprovalRecords(state, { ids: [p.approval_id], action: 'activateIdentityPolicy', subjectId: p.version, targetDigest: digest, now })[0]!;
    const refs = Array.isArray(approval.evidence_refs) ? approval.evidence_refs.filter((v): v is string => typeof v === 'string') : [];
    assertEvidenceRecords(state, { ids: refs, kind: 'identity_policy', subjectId: p.version, targetDigest: digest, environment: config.environment, now, allowSimulation: config.demoAllowed, methods: ['human_attestation', 'provider_signature'] });
    return p;
}
export function opsOidcDigest(config: OpsOidcConfig): string { const { approval_id: _, ...payload } = config; return commandDigest('opsOidcConfig', { params: {}, body: payload }); }
export function requireOpsOidc(state: PlatformState, config: RuntimeConfig, now: string): OpsOidcConfig {
    requireIdentityPolicy(state, config, now); const p = config.opsOidc; if (!p || p.environment !== config.environment) throw new PlatformError('OPS_OIDC_NOT_CONFIGURED', 503);
    const approval = assertApprovalRecords(state, { ids: [p.approval_id], action: 'activateOpsOidc', subjectId: p.version, targetDigest: opsOidcDigest(p), now })[0]!;
    const ids = Array.isArray(approval.evidence_refs) ? approval.evidence_refs.filter((v): v is string => typeof v === 'string') : [];
    assertEvidenceRecords(state, { ids, kind: 'ops_oidc_config', subjectId: p.version, targetDigest: opsOidcDigest(p), environment: config.environment, now, allowSimulation: config.demoAllowed, methods: ['human_attestation', 'provider_signature'] }); return p;
}
export function personnelGrantDigest(grant: DomainRecord): string {
    const payload = { expires_at: grant.expires_at, issuer: grant.issuer, permissions: grant.permissions, provider_subject: grant.provider_subject, subject_id: grant.subject_id };
    return 'sha256:' + createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
export function assertPersonnelGrant(state: PlatformState, grant: DomainRecord | undefined, config: RuntimeConfig, now: string): DomainRecord {
    if (!grant || grant.kind !== 'personnel' || grant.audience !== 'ops' || grant.status !== 'active' || grant.revoked_at || !Number.isFinite(Date.parse(text(grant.expires_at))) || text(grant.expires_at) <= now || !Array.isArray(grant.permissions) || !grant.permissions.length || grant.target_digest !== personnelGrantDigest(grant)) throw new PlatformError('PERSONNEL_GRANT_REQUIRED', 403);
    const approvalIds = Array.isArray(grant.approval_ids) ? grant.approval_ids.filter((v): v is string => typeof v === 'string') : [];
    assertApprovalRecords(state, { ids: approvalIds, action: 'grantPersonnel', subjectId: text(grant.subject_id), targetDigest: text(grant.target_digest), requesterId: text(grant.issued_by), now });
    const evidenceIds = Array.isArray(grant.evidence_refs) ? grant.evidence_refs.filter((v): v is string => typeof v === 'string') : [];
    assertEvidenceRecords(state, { ids: evidenceIds, kind: 'personnel_identity', subjectId: text(grant.subject_id), targetDigest: text(grant.target_digest), environment: config.environment, now, allowSimulation: config.demoAllowed }); return grant;
}
export function auditSecurity(state: PlatformState, actorId: string, action: string, targetId: string, now: string, extra: DomainRecord = {}): void {
    state.audit.push({ audit_id: randomUUID(), actor_ref: actorId, action, target_type: 'identity', target_id: targetId, occurred_at: now, outcome: 'accepted', ...extra, simulation: state.demo });
}
export function notifySecurity(state: PlatformState, userId: string, event: string, reference: string, now: string): void {
    const id = randomUUID();
    const channels = Object.values(state.contactChannels).filter(c => c.user_id === userId && c.status === 'verified' && !c.revoked_at && (!c.expires_at || text(c.expires_at) > now)).map(c => text(c.channel_id));
    state.notificationOutbox[id] = { notification_id: id, user_id: userId, category: 'security', event, reference_id: reference, channel_ids: channels, state: channels.length ? 'queued' : 'awaiting_verified_channel', created_at: now, mandatory: true, simulation: state.demo };
}
export function revokeIdentitySessions(state: PlatformState, userId: string, now: string, exceptSessionId?: string): number {
    let revoked = 0;
    for (const row of Object.values(state.sessions)) if (row.userId === userId && row.sessionId !== exceptSessionId && !row.revokedAt) { row.revokedAt = now; revoked++; }
    for (const row of Object.values(state.stepUps)) if ((row.user_id ?? row.userId) === userId && row.session_id !== exceptSessionId && !row.consumed_at) row.consumed_at = now;
    for (const row of Object.values(state.authCeremonies)) if (row.user_id === userId && row.session_id !== exceptSessionId && row.status === 'pending') { row.status = 'cancelled'; row.completed_at = now; }
    return revoked;
}
/** Never treats invalid dates or legacy non-session records as authenticated sessions. */
export function liveSession(row: DomainRecord | undefined, audience: 'app' | 'ops', now: string, idleMs: number, keyVersion?: string): row is DomainRecord {
    if (!row || !row.sessionId || !row.userId || row.audience !== audience || row.revokedAt || keyVersion && row.keyVersion !== keyVersion) return false;
    const expiry = Date.parse(text(row.expiresAt)); const activity = Date.parse(text(row.lastSeenAt ?? row.lastSeen ?? row.createdAt));
    return Number.isFinite(expiry) && Number.isFinite(activity) && expiry > Date.parse(now) && activity + idleMs > Date.parse(now);
}
export function freshActorSession(state: PlatformState, actor: Actor, config: RuntimeConfig, now: string): DomainRecord {
    const policy = identityPolicyForState(state, config, now); if (policy) requireIdentityPolicy(state, config, now);
    const row = Object.values(state.sessions).find(s => s.sessionId === actor.sessionId && s.userId === actor.userId);
    const idle = policy?.session.idle_ttl_ms ?? 1800000;
    if (!liveSession(row, actor.audience, now, idle, policy?.session.key_version) || policy && (row.policyVersion !== policy.version || !identityPolicyPinMatches(state, row, policy) || Date.parse(text(row.createdAt)) + policy.session.absolute_ttl_ms <= Date.parse(now)) || !Number.isFinite(Date.parse(text(row.authTime))) || Date.parse(text(row.authTime)) > Date.parse(now) || Date.parse(text(row.authTime)) + (policy?.session.auth_freshness_ms ?? 600000) < Date.parse(now)) throw new PlatformError('RECENT_AUTH_REQUIRED', 403);
    return row;
}
