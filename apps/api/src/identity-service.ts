import { randomUUID } from 'node:crypto';
import { importJWK, jwtVerify } from 'jose';
import { hashToken } from './security.js';
import { z } from 'zod';
import { PlatformError, commandDigest, assertPermission, assertEvidenceRecords, registerEvidence, requestApproval, decideApproval, type Actor, type DomainRecord, type PlatformState } from '@anygrok/domain';
import type { PlatformStore } from '@anygrok/db';
import type { RuntimeConfig } from './config.js';
import { after, auditSecurity, notifySecurity, revokeIdentitySessions, requireIdentityPolicy, identityPolicyDigest, identityPolicyPinMatches, freshActorSession, text } from './auth-lifecycle.js';
const reason = z.string().min(1).max(80).regex(/^[a-z0-9_:-]+$/);
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const refs = z.array(z.uuid()).max(10).refine(v => new Set(v).size === v.length);
export const identitySchemas = {
    createContactChannel: z.object({ kind: z.enum(['email', 'sms']), destination: z.string().min(3).max(254) }).strict(),
    requestContactVerification: z.object({ reason_code: reason }).strict(),
    verifyContactChannel: z.object({ receipt: z.string().min(40).max(16384) }).strict(),
    revokeContactChannel: z.object({ reason_code: reason }).strict(),
    requestAuthenticatorBootstrap: z.object({ reason_code: reason }).strict(),
    reviewAuthenticatorBootstrap: z.object({ decision: z.enum(['approve', 'reject']), expected_digest: digest, reason_code: reason, evidence_refs: refs.min(1) }).strict(),
    revokeAuthenticatorBootstrap: z.object({ reason_code: reason }).strict(),
    revokeAuthenticator: z.object({ reason_code: reason }).strict(),
    requestRecovery: z.object({ contact_channel_ref: z.uuid().nullable().optional(), reason_code: reason }).strict(),
    requestPublicRecovery: z.object({ user_id: z.uuid(), contact_channel_ref: z.uuid().nullable().optional(), reason_code: reason }).strict(),
    reviewRecovery: z.object({ decision: z.enum(['supplement', 'reject', 'recommend_approve']), expected_digest: digest, reason_code: reason, evidence_refs: refs }).strict(),
    approveRecovery: z.object({ expected_digest: digest, reason_code: reason, evidence_refs: refs.min(2) }).strict(),
    executeRecovery: z.object({ expected_digest: digest, reason_code: reason }).strict()
} as const;
export const identityRouteManifest = [
    { operationId: 'createContactChannel', method: 'POST', path: '/me/contact-channels', permission: 'self:write' },
    { operationId: 'listContactChannels', method: 'GET', path: '/me/contact-channels', permission: 'self:read' },
    { operationId: 'requestContactVerification', method: 'POST', path: '/me/contact-channels/{id}/verification-requests', permission: 'self:write' },
    { operationId: 'verifyContactChannel', method: 'POST', path: '/me/contact-channels/{id}/verify', permission: 'self:write' },
    { operationId: 'revokeContactChannel', method: 'POST', path: '/me/contact-channels/{id}/revoke', permission: 'self:write', stepUp: true },
    { operationId: 'listOpsBootstrapRequests', method: 'GET', path: '/ops/identity/bootstrap-requests', permission: 'authenticator:bootstrap' },
    { operationId: 'listOpsRecoveryCases', method: 'GET', path: '/ops/identity/recovery-cases', permission: 'recovery:review' },
    { operationId: 'requestAuthenticatorBootstrap', method: 'POST', path: '/me/authenticator-bootstrap-requests', permission: 'authenticator:enroll' },
    { operationId: 'listAuthenticatorBootstrapRequests', method: 'GET', path: '/me/authenticator-bootstrap-requests', permission: 'self:read' },
    { operationId: 'reviewAuthenticatorBootstrap', method: 'POST', path: '/ops/identity/bootstrap-requests/{id}/review', permission: 'authenticator:bootstrap', stepUp: true },
    { operationId: 'revokeAuthenticatorBootstrap', method: 'POST', path: '/me/authenticator-bootstrap-requests/{id}/revoke', permission: 'authenticator:enroll' },
    { operationId: 'listAuthenticators', method: 'GET', path: '/me/authenticators', permission: 'self:read' },
    { operationId: 'revokeAuthenticator', method: 'POST', path: '/me/authenticators/{id}/revoke', permission: 'authenticator:enroll', stepUp: true },
    { operationId: 'requestPublicRecovery', method: 'POST', path: '/auth/recovery-requests', public: true },
    { operationId: 'requestRecovery', method: 'POST', path: '/me/recovery-requests', permission: 'recovery:request' },
    { operationId: 'listRecoveryCases', method: 'GET', path: '/me/recovery-cases', permission: 'self:read' },
    { operationId: 'reviewRecovery', method: 'POST', path: '/ops/identity/recovery-cases/{id}/review', permission: 'recovery:review', stepUp: true },
    { operationId: 'approveRecovery', method: 'POST', path: '/ops/identity/recovery-cases/{id}/approve', permission: 'recovery:review', stepUp: true },
    { operationId: 'executeRecovery', method: 'POST', path: '/ops/identity/recovery-cases/{id}/execute', permission: 'recovery:execute', stepUp: true }
] as const;
export interface ContactSecretStore { get(ref: string): Promise<string | undefined>; put(ref: string, value: string, options?: { expiresAt?: string }): Promise<void>; delete(ref: string): Promise<void>; }
export interface IdentityOptions { contactSecretStore?: ContactSecretStore; }
export class IdentityService {
    constructor(readonly store: PlatformStore, readonly config: RuntimeConfig, readonly now: () => string = () => new Date().toISOString(), readonly options: IdentityOptions = {}) {}
    private policy(state: PlatformState) { const p = requireIdentityPolicy(state, this.config, this.now()); if (!p.webauthn) throw new PlatformError('WEBAUTHN_POLICY_UNAPPROVED', 503); return { ...p, webauthn: p.webauthn }; }
    private actor(state: PlatformState, actor: Actor, permission: string, target?: string): void {
        const user = state.users[actor.userId]; if (!user) throw new PlatformError('UNAUTHENTICATED', 401);
        if (user.status !== 'active' && !['self:read', 'recovery:request'].includes(permission)) throw new PlatformError('ACCOUNT_RESTRICTED', 403);
        assertPermission(state, actor, permission, this.now(), target);
    }
    private reviewer(state: PlatformState, actor: Actor, permission: string, target: string): void { this.actor(state, actor, permission, target); if (actor.audience !== 'ops') throw new PlatformError('FORBIDDEN', 403); freshActorSession(state, actor, this.config, this.now()); }
    private evidence(state: PlatformState, ids: string[], subject: string, target: string, kinds: readonly string[]) {
        return assertEvidenceRecords(state, { ids, kind: kinds, subjectId: subject, targetDigest: target, environment: this.config.environment, now: this.now(), allowSimulation: this.config.demoAllowed, methods: ['provider_signature', 'human_attestation', 'independent_reconciliation'] });
    }
    private bootstrapView(g: DomainRecord) { return { bootstrap_request_id: g.bootstrap_request_id, bootstrap_approval_id: g.bootstrap_request_id, state: g.revoked_at ? 'revoked' : g.consumed_at ? 'consumed' : text(g.expires_at) <= this.now() ? 'expired' : g.status, target_digest: g.target_digest, policy_version: g.policy_version, expires_at: g.expires_at, created_at: g.created_at, reserved: Boolean(g.reserved_by) }; }
    private notificationPolicy(s: PlatformState) { const p = requireIdentityPolicy(s, this.config, this.now()); if (!p.notification || !this.options.contactSecretStore) throw new PlatformError('CONTACT_PROVIDER_UNAVAILABLE', 503); return { ...p, notification: p.notification }; }
    private contactVerified(s:PlatformState,c:DomainRecord):boolean{try{if(c.status!=='verified'||c.revoked_at||!Number.isFinite(Date.parse(text(c.verified_at)))||text(c.verified_at)>this.now()||text(c.expires_at)<=this.now())return false;const proof=assertEvidenceRecords(s,{ids:[text(c.verification_evidence_ref)],kind:'contact_channel_verified',subjectId:text(c.user_id),environment:this.config.environment,now:text(c.verified_at),allowSimulation:this.config.demoAllowed,methods:['provider_signature']})[0]!;const payload=proof.payload as DomainRecord;return payload.channel_id===c.channel_id&&payload.destination_digest===c.destination_digest&&payload.status==='verified';}catch{return false;}}
    private contactView(c: DomainRecord) { return { channel_id: c.channel_id, kind: c.kind, masked_destination: c.masked_destination, state: c.revoked_at ? 'revoked' : text(c.expires_at) <= this.now() ? 'expired' : c.status, created_at: c.created_at, verified_at: c.verified_at ?? null, expires_at: c.expires_at, verification_request_id: c.verification_request_id ?? null, delivery_state: c.delivery_state ?? null, revision: c.revision }; }
    async listContactChannels(actor: Actor) { const s = await this.store.read(); this.actor(s, actor, 'self:read'); return { items: Object.values(s.contactChannels).filter(c => c.user_id === actor.userId).map(c => this.contactView(c)) }; }
    async createContactChannel(actor: Actor, body: unknown) {
        const b = identitySchemas.createContactChannel.parse(body); const s = await this.store.read(); const p = this.notificationPolicy(s); this.actor(s, actor, 'self:write'); freshActorSession(s, actor, this.config, this.now());
        const destination = b.kind === 'email' ? b.destination.trim().toLowerCase() : b.destination.trim();
        if (b.kind === 'email' ? !z.email().safeParse(destination).success || /[\r\n\p{C}]/u.test(destination) : !/^\+[1-9][0-9]{7,14}$/.test(destination)) throw new PlatformError('CONTACT_DESTINATION_INVALID', 422);
        const id = randomUUID(), secretRef = 'contact:' + this.config.environment + ':' + actor.userId + ':' + id, now = this.now();
        const destinationDigest = 'sha256:' + hashToken(JSON.stringify([actor.userId,id,b.kind,destination]), this.config.sessionKey);
        const masked = b.kind === 'email' ? destination[0] + '•••@' + destination.split('@')[1]![0] + '•••' : '+••••' + destination.slice(-4);
        const expires = after(now, p.notification.contact_ttl_ms);
        await this.options.contactSecretStore!.put(secretRef, JSON.stringify({ schema_version: 1, environment: this.config.environment, user_id: actor.userId, channel_id: id, kind: b.kind, destination, destination_digest: destinationDigest }), { expiresAt: expires });
        try { return await this.store.transaction(state => { if (identityPolicyDigest(this.notificationPolicy(state)) !== identityPolicyDigest(p)) throw new PlatformError('IDENTITY_POLICY_CHANGED', 409); this.actor(state, actor, 'self:write'); freshActorSession(state, actor, this.config, this.now()); if (Object.values(state.contactChannels).filter(c => c.user_id === actor.userId && !c.revoked_at && text(c.expires_at) > this.now()).length >= p.notification.max_contact_channels) throw new PlatformError('CONTACT_CHANNEL_LIMIT', 409); const row: DomainRecord = { channel_id: id, user_id: actor.userId, audience: actor.audience, kind: b.kind, masked_destination: masked, destination_secret_ref: secretRef, destination_digest: destinationDigest, status: 'pending', created_at: now, expires_at: expires, verified_at: null, revoked_at: null, verification_request_id: null, revision: '1', policy_version: p.version, policy_digest: identityPolicyDigest(p) }; state.contactChannels[id] = row; auditSecurity(state, actor.userId, 'contact.created', id, now); return this.contactView(row); }); }
        catch (error) { if (!(error && typeof error === 'object' && 'code' in error && error.code === 'COMMIT_UNCERTAIN')) await this.options.contactSecretStore!.delete(secretRef); throw error; }
    }
    async requestContactVerification(actor: Actor, id: string, body: unknown) { identitySchemas.requestContactVerification.parse(body); return this.store.transaction(s => { const p = this.notificationPolicy(s); this.actor(s, actor, 'self:write'); freshActorSession(s, actor, this.config, this.now()); const c = s.contactChannels[id]; if (!c || c.user_id !== actor.userId || c.audience !== actor.audience) throw new PlatformError('NOT_FOUND', 404); if (c.revoked_at || text(c.expires_at) <= this.now()) throw new PlatformError('CONTACT_CHANNEL_EXPIRED', 409); if (c.status === 'verified') throw new PlatformError('CONTACT_ALREADY_VERIFIED', 409); const old = s.notificationOutbox[text(c.verification_request_id)]; if (old && (old.remote_effect === 'may_have_sent' || text(old.expires_at) > this.now() && !['failed','expired','cancelled'].includes(text(old.state)))) return { verification_request_id: old.notification_id, state: old.state, expires_at: old.expires_at };
        const requestId = randomUUID(), expires = after(this.now(), p.notification.verification_ttl_ms); c.verification_request_id = requestId; c.delivery_state = 'queued'; s.notificationOutbox[requestId] = { notification_id: requestId, business_key: 'contact-verification/' + id + '/' + requestId, user_id: actor.userId, kind: 'contact_verification', purpose: 'contact_verification', category: 'security', event: 'verify_contact', channel_id: id, channel_ids: [id], destination_digest: c.destination_digest!, policy_version: p.version, policy_digest: identityPolicyDigest(p), environment: this.config.environment, provider_id: p.notification.provider_id, state: 'queued', remote_effect: 'not_sent', mandatory: true, created_at: this.now(), expires_at: expires, revision: '1' }; auditSecurity(s, actor.userId, 'contact.verification.requested', requestId, this.now()); return { verification_request_id: requestId, state: 'queued', expires_at: expires }; }); }
    async verifyContactChannel(actor: Actor, id: string, body: unknown) {
        const b = identitySchemas.verifyContactChannel.parse(body); const state = await this.store.read(); const p = this.notificationPolicy(state); this.actor(state, actor, 'self:write'); const channel = state.contactChannels[id]; if (!channel || channel.user_id !== actor.userId) throw new PlatformError('NOT_FOUND', 404);
        let payload; try { const key = await importJWK(p.notification.receipt_public_key, 'EdDSA'); payload = (await jwtVerify(b.receipt, key, { issuer: p.notification.endpoint_origin, audience: 'anygrok:contact:' + this.config.environment, algorithms: ['EdDSA'], requiredClaims: ['sub','iat','exp','jti','user_id','channel_id','kind','verification_request_id','destination_digest','status','purpose','environment','provider_id'], currentDate: new Date(this.now()) })).payload; } catch { throw new PlatformError('CONTACT_RECEIPT_INVALID', 403); }
        const claims = z.object({ sub: z.string(), iat: z.number().int(), exp: z.number().int(), jti: z.string().min(16).max(200), user_id: z.uuid(), channel_id: z.uuid(), kind: z.enum(['email','sms']), verification_request_id: z.uuid(), destination_digest: digest, status: z.literal('verified'), purpose: z.literal('contact_verification'), environment: z.string(), provider_id: z.string() }).strip().parse(payload);
        return this.store.transaction(s => { const active = this.notificationPolicy(s); if (identityPolicyDigest(active) !== identityPolicyDigest(p)) throw new PlatformError('IDENTITY_POLICY_CHANGED', 409); this.actor(s, actor, 'self:write'); const c = s.contactChannels[id], request = s.notificationOutbox[claims.verification_request_id]; if (!c || c.user_id !== actor.userId || c.status !== 'pending' || c.revoked_at || text(c.expires_at) <= this.now() || claims.sub !== actor.userId || claims.user_id !== actor.userId || claims.channel_id !== id || claims.kind !== c.kind || claims.destination_digest !== c.destination_digest || claims.verification_request_id !== c.verification_request_id || !request || request.user_id !== actor.userId || request.kind !== 'contact_verification' || !identityPolicyPinMatches(s, request, active) || text(request.expires_at) <= this.now() || claims.iat * 1000 < Date.parse(text(request.created_at)) || claims.iat * 1000 > Date.parse(this.now()) || claims.exp * 1000 > Date.parse(text(request.expires_at)) || claims.environment !== this.config.environment || claims.provider_id !== active.notification.provider_id) throw new PlatformError('CONTACT_RECEIPT_SCOPE_MISMATCH', 403);
            const replayKey = 'contact-receipt:' + claims.jti; if (s.serviceInbox[replayKey]) throw new PlatformError('CONTACT_RECEIPT_REPLAY', 409); const expectedPayload = { ...claims } as unknown as DomainRecord; const target = commandDigest('verifyContactChannel',{params:{id},body:{verification_request_id:claims.verification_request_id,destination_digest:claims.destination_digest}}); const evidence = registerEvidence(s, { kind:'contact_channel_verified',subject_id:actor.userId,target_digest:target,payload:expectedPayload,environment:this.config.environment,issued_at:new Date(claims.iat*1000).toISOString(),expires_at:new Date(claims.exp*1000).toISOString(),source_ref:claims.jti,simulation:s.demo }, {now:this.now,id:randomUUID}, {authorityId:active.notification.provider_id,method:'provider_signature',environment:this.config.environment,allowedKinds:['contact_channel_verified'],verify:receipt=>receipt.source_ref===claims.jti&&commandDigest('contactReceipt',{params:{},body:receipt.payload})===commandDigest('contactReceipt',{params:{},body:expectedPayload})});
            s.serviceInbox[replayKey]={message_id:claims.jti,kind:'contact_channel_verified',subject_id:actor.userId,channel_id:id,created_at:this.now()}; c.status='verified';c.verified_at=this.now();c.verification_evidence_ref=evidence.evidence_id!;c.delivery_state='verified';c.revision=String(BigInt(text(c.revision))+1n);request.state='confirmed';request.remote_effect='verified';request.receipt_ref=claims.jti;notifySecurity(s,actor.userId,'contact_channel_verified',id,this.now());auditSecurity(s,actor.userId,'contact.verified',id,this.now());return this.contactView(c); });
    }
    async revokeContactChannel(actor: Actor, id: string, body: unknown, stepUpId: string) { const b = identitySchemas.revokeContactChannel.parse(body); const result = await this.store.transaction(s=>{this.notificationPolicy(s);this.actor(s,actor,'self:write');const c=s.contactChannels[id];if(!c||c.user_id!==actor.userId)throw new PlatformError('NOT_FOUND',404);this.consumeStepUp(s,actor,stepUpId,'revokeContactChannel',id,b);notifySecurity(s,actor.userId,'contact_channel_revoked',id,this.now());c.status='revoked';c.revoked_at=this.now();auditSecurity(s,actor.userId,'contact.revoked',id,this.now());return{view:this.contactView(c),secretRef:text(c.destination_secret_ref)};});await this.options.contactSecretStore!.delete(result.secretRef);return result.view; }
    async listOpsBootstrapRequests(actor: Actor) { const s=await this.store.read(); this.reviewer(s,actor,'authenticator:bootstrap','');return{items:Object.values(s.gates).filter(g=>g.kind==='webauthn_bootstrap').map(g=>({...this.bootstrapView(g),user_id:g.subject_id,audience:g.audience,requested_by:g.requested_by,reason_code:g.reason_code}))}; }
    async listOpsRecoveryCases(actor: Actor) { const s=await this.store.read();this.reviewer(s,actor,'recovery:review','');return{items:Object.values(s.recoveryCases).map(c=>({recovery_case_id:c.recovery_case_id,user_id:c.user_id,state:c.state,reason_code:c.reason_code,target_digest:c.target_digest,policy_version:c.policy_version,evidence_refs:c.evidence_refs,created_at:c.created_at,expires_at:c.expires_at,reviewed_by:c.reviewed_by,approved_by:c.approved_by,execute_after:c.execute_after??null}))}; }
    async requestAuthenticatorBootstrap(actor: Actor, body: unknown) {
        const input = identitySchemas.requestAuthenticatorBootstrap.parse(body);
        return this.store.transaction(s => { const p = this.policy(s); this.actor(s, actor, 'authenticator:enroll'); freshActorSession(s, actor, this.config, this.now());
            const open = Object.values(s.gates).find(g => g.kind === 'webauthn_bootstrap' && g.subject_id === actor.userId && g.audience === actor.audience && !g.revoked_at && !g.consumed_at && text(g.expires_at) > this.now() && ['requested', 'approved'].includes(text(g.status)));
            if (open) return this.bootstrapView(open);
            const id = randomUUID(), expires = after(this.now(), p.webauthn.bootstrap_ttl_ms);
            const target = commandDigest('requestAuthenticatorBootstrap', { params: {}, body: { subject_id: actor.userId, audience: actor.audience, policy_version: p.version, policy_digest: identityPolicyDigest(p), reason_code: input.reason_code } });
            const approval = requestApproval(s, actor, { action: 'enrollAuthenticator', subject_id: actor.userId, target_type: 'identity', target_digest: target, target_revision: p.version, purpose: 'webauthn_bootstrap', expires_at: expires, evidence_refs: [] }, { now: this.now, id: randomUUID });
            const row: DomainRecord = { bootstrap_request_id: id, kind: 'webauthn_bootstrap', subject_id: actor.userId, audience: actor.audience, requested_by: actor.userId, session_id: actor.sessionId ?? '', policy_version: p.version, policy_digest: identityPolicyDigest(p), target_digest: target, approval_id: approval.approval_id!, reason_code: input.reason_code, status: 'requested', approved: false, approved_by: null, evidence_refs: [], expires_at: expires, created_at: this.now(), reserved_by: null, revoked_at: null, consumed_at: null };
            s.gates[id] = row; auditSecurity(s, actor.userId, 'authenticator.bootstrap.requested', id, this.now()); return this.bootstrapView(row);
        });
    }
    async reviewAuthenticatorBootstrap(actor: Actor, id: string, body: unknown, stepUpId = '') {
        const b = identitySchemas.reviewAuthenticatorBootstrap.parse(body);
        return this.store.transaction(s => { const p = this.policy(s); this.reviewer(s, actor, 'authenticator:bootstrap', id); const g = s.gates[id];
            if (!g || g.kind !== 'webauthn_bootstrap') throw new PlatformError('NOT_FOUND', 404);
            if (g.subject_id === actor.userId || g.requested_by === actor.userId) throw new PlatformError('SELF_APPROVAL_FORBIDDEN', 403);
            if (g.status !== 'requested' || g.policy_version !== p.version || !identityPolicyPinMatches(s, g, p) || text(g.expires_at) <= this.now() || g.target_digest !== b.expected_digest) throw new PlatformError('APPROVAL_SCOPE_MISMATCH', 409);
            this.evidence(s, b.evidence_refs, text(g.subject_id), text(g.target_digest), ['identity_bootstrap']); this.consumeStepUp(s,actor,stepUpId,'reviewAuthenticatorBootstrap',id,b);
            const approval = s.approvals[text(g.approval_id)]!; approval.evidence_refs = [...b.evidence_refs];
            decideApproval(s, actor, text(g.approval_id), { decision: b.decision, expected_digest: b.expected_digest, reason_code: b.reason_code, permission: 'authenticator:bootstrap' }, { now: this.now });
            g.status = b.decision === 'approve' ? 'approved' : 'rejected'; g.approved = b.decision === 'approve'; g.approved_by = actor.userId; g.evidence_refs = [...b.evidence_refs]; g.decided_at = this.now();
            auditSecurity(s, actor.userId, 'authenticator.bootstrap.' + g.status, id, this.now()); notifySecurity(s, text(g.subject_id), 'authenticator_bootstrap_' + g.status, id, this.now()); return this.bootstrapView(g);
        });
    }
    async listAuthenticatorBootstrapRequests(actor: Actor) { const s = await this.store.read(); this.actor(s, actor, 'self:read'); return { items: Object.values(s.gates).filter(g => g.kind === 'webauthn_bootstrap' && g.subject_id === actor.userId && g.audience === actor.audience).map(g => this.bootstrapView(g)) }; }
    async revokeAuthenticatorBootstrap(actor: Actor, id: string, body: unknown) { identitySchemas.revokeAuthenticatorBootstrap.parse(body); return this.store.transaction(s => {
        this.actor(s, actor, 'authenticator:enroll'); const row = s.gates[id]; if (!row || row.subject_id !== actor.userId || row.audience !== actor.audience) throw new PlatformError('NOT_FOUND', 404);
        const ceremony = s.authCeremonies[text(row.reserved_by)]; if (ceremony?.status === 'verifying' || ceremony?.status === 'result_unknown') throw new PlatformError('CEREMONY_RESULT_UNKNOWN', 409);
        row.revoked_at = this.now(); row.approved = false; if (ceremony?.status === 'pending') ceremony.status = 'cancelled'; const approval = s.approvals[text(row.approval_id)]; if (approval) approval.revoked_at = this.now(); auditSecurity(s, actor.userId, 'authenticator.bootstrap.revoked', id, this.now()); return this.bootstrapView(row);
    }); }
    async listAuthenticators(actor: Actor) { const s = await this.store.read(); this.actor(s, actor, 'self:read'); return { items: Object.values(s.authenticators).filter(c => c.user_id === actor.userId).map(c => ({ credential_id: c.credential_id, device_label: c.device_label, created_at: c.created_at, last_used_at: c.last_used_at ?? null, state: c.status, audience: c.audience ?? 'app' })) }; }
    private consumeStepUp(s: PlatformState, actor: Actor, grantId: string, action: string, id: string, body: unknown) {
        const g = s.stepUps[grantId], p = this.policy(s);
        if (!g || g.user_id !== actor.userId || g.session_id !== actor.sessionId || g.audience !== actor.audience || g.action !== action || g.target_id !== id || g.intent_digest !== commandDigest(action, { params: { id }, body }) || g.verified !== true || !identityPolicyPinMatches(s, g, p) || g.simulation === true && !this.config.demoAllowed || g.consumed_at || text(g.expires_at) <= this.now()) throw new PlatformError('STEP_UP_REQUIRED', 403); g.consumed_at = this.now();
    }
    async revokeAuthenticator(actor: Actor, id: string, body: unknown, stepUpId: string) { const b = identitySchemas.revokeAuthenticator.parse(body); return this.store.transaction(s => {
        this.policy(s); this.actor(s, actor, 'authenticator:enroll'); const c = s.authenticators[id]; if (!c || c.user_id !== actor.userId) throw new PlatformError('NOT_FOUND', 404);
        if (Object.values(s.authenticators).filter(v => v.user_id === actor.userId && v.status === 'active').length < 2) throw new PlatformError('LAST_AUTHENTICATOR_RECOVERY_REQUIRED', 409);
        if (s.stepUps[stepUpId]?.credential_id === id) throw new PlatformError('INDEPENDENT_FACTOR_REQUIRED', 403);
        this.consumeStepUp(s, actor, stepUpId, 'revokeAuthenticator', id, b); c.status = 'revoked'; c.revoked_at = this.now(); auditSecurity(s, actor.userId, 'authenticator.revoked', id, this.now()); notifySecurity(s, actor.userId, 'authenticator_revoked', id, this.now()); return { credential_id: id, state: 'revoked' };
    }); }
    async requestRecovery(actor: Actor, body: unknown) { const b = identitySchemas.requestRecovery.parse(body); return this.createRecovery(actor, { ...b, user_id: actor.userId }); }
    async requestPublicRecovery(body: unknown) { return this.createRecovery(null, identitySchemas.requestPublicRecovery.parse(body)); }
    private async createRecovery(actor: Actor | null, b: z.infer<typeof identitySchemas.requestPublicRecovery>) { return this.store.transaction(s => {
        const p = this.policy(s); if (actor) this.actor(s, actor, 'recovery:request'); const id = randomUUID(); const channel = b.contact_channel_ref ? s.contactChannels[b.contact_channel_ref] : undefined;
        const eligible = Boolean(channel && channel.user_id === b.user_id && this.contactVerified(s,channel) && text(channel.verified_at) < this.now());
        const target = commandDigest('identityRecovery', { params: { id }, body: { subject_id: b.user_id, policy_version: p.version, policy_digest: identityPolicyDigest(p), contact_channel_ref: b.contact_channel_ref ?? null, reason_code: b.reason_code } });
        s.recoveryCases[id] = { recovery_case_id: id, user_id: s.users[b.user_id]?.id ?? null, requested_subject_id: b.user_id, requested_by: actor?.userId ?? null, audience: actor?.audience ?? 'app', state: 'pending', reason_code: b.reason_code, contact_channel_ref: eligible ? b.contact_channel_ref! : null, contact_eligible: eligible, target_digest: target, policy_version: p.version, policy_digest: identityPolicyDigest(p), created_at: this.now(), expires_at: after(this.now(), p.webauthn.recovery_ttl_ms), evidence_refs: [], reviewed_by: null, approved_by: null, executed_at: null };
        auditSecurity(s, actor?.userId ?? 'anonymous', 'recovery.requested', id, this.now()); return { recovery_case_id: id, state: 'pending', message_code: 'RECOVERY_REQUIRES_INDEPENDENT_REVIEW' };
    }); }
    async listRecoveryCases(actor: Actor) { const s = await this.store.read(); this.actor(s, actor, 'self:read'); return { items: Object.values(s.recoveryCases).filter(c => c.user_id === actor.userId).map(c => ({ recovery_case_id: c.recovery_case_id, state: c.state, created_at: c.created_at, expires_at: c.expires_at, target_digest: c.target_digest, reason_code: c.reason_code })) }; }
    private recovery(s: PlatformState, actor: Actor, id: string, expected: string, version: string) {
        const c = s.recoveryCases[id]; if (!c || !c.user_id) throw new PlatformError('NOT_FOUND', 404); if (c.user_id === actor.userId || c.requested_by === actor.userId) throw new PlatformError('SELF_APPROVAL_FORBIDDEN', 403);
        if (c.target_digest !== expected || c.policy_version !== version || !identityPolicyPinMatches(s, c, this.policy(s)) || text(c.expires_at) <= this.now()) throw new PlatformError('RECOVERY_SCOPE_MISMATCH', 409); return c;
    }
    private recoveryEvidence(s: PlatformState, c: DomainRecord, ids: string[], kinds: readonly string[], minimum: number) {
        if (ids.length < minimum) throw new PlatformError('RECOVERY_EVIDENCE_INSUFFICIENT', 403); const rows = this.evidence(s, ids, text(c.user_id), text(c.target_digest), kinds);
        if (new Set(rows.map(r => r.issuer_id)).size < 2) throw new PlatformError('RECOVERY_INDEPENDENT_EVIDENCE_REQUIRED', 403);
        if (rows.every(r => r.kind === 'contact_channel')) throw new PlatformError('RECOVERY_IDENTITY_EVIDENCE_REQUIRED', 403);
    }
    async reviewRecovery(actor: Actor, id: string, body: unknown, stepUpId = '') { const b = identitySchemas.reviewRecovery.parse(body); return this.store.transaction(s => {
        const p = this.policy(s); this.reviewer(s, actor, 'recovery:review', id); const c = this.recovery(s, actor, id, b.expected_digest, p.version);
        if (!['pending', 'evidence_required'].includes(text(c.state))) throw new PlatformError('RECOVERY_NOT_REVIEWABLE', 409);
        if (b.decision === 'recommend_approve') this.recoveryEvidence(s, c, b.evidence_refs, p.webauthn.recovery_evidence_kinds, p.webauthn.minimum_recovery_evidence);
        this.consumeStepUp(s,actor,stepUpId,'reviewRecovery',id,b);
        c.state = b.decision === 'supplement' ? 'evidence_required' : b.decision === 'reject' ? 'rejected' : 'independent_review'; c.reviewed_by = actor.userId; c.evidence_refs = [...b.evidence_refs]; c.reviewed_at = this.now(); c.review_reason_code = b.reason_code;
        auditSecurity(s, actor.userId, 'recovery.' + text(c.state), id, this.now()); return { recovery_case_id: id, state: c.state };
    }); }
    async approveRecovery(actor: Actor, id: string, body: unknown, stepUpId = '') { const b = identitySchemas.approveRecovery.parse(body); return this.store.transaction(s => {
        const p = this.policy(s); this.reviewer(s, actor, 'recovery:review', id); const c = this.recovery(s, actor, id, b.expected_digest, p.version);
        if (c.state !== 'independent_review' || c.reviewed_by === actor.userId) throw new PlatformError('INDEPENDENT_APPROVAL_REQUIRED', 403);
        this.recoveryEvidence(s, c, b.evidence_refs, p.webauthn.recovery_evidence_kinds, p.webauthn.minimum_recovery_evidence);
        if (!Array.isArray(c.evidence_refs) || b.evidence_refs.length !== c.evidence_refs.length || b.evidence_refs.some(ref => !(c.evidence_refs as string[]).includes(ref))) throw new PlatformError('RECOVERY_EVIDENCE_CHANGED', 409);
        this.consumeStepUp(s,actor,stepUpId,'approveRecovery',id,b);
        c.approved_by = actor.userId; c.state = 'approved_waiting'; c.execute_after = after(this.now(), p.webauthn.recovery_cooldown_ms); c.approved_at = this.now(); auditSecurity(s, actor.userId, 'recovery.approved', id, this.now()); return { recovery_case_id: id, state: c.state, execute_after: c.execute_after };
    }); }
    async executeRecovery(actor: Actor, id: string, body: unknown, stepUpId: string) { const b = identitySchemas.executeRecovery.parse(body); return this.store.transaction(s => {
        const p = this.policy(s); this.reviewer(s, actor, 'recovery:execute', id); const c = this.recovery(s, actor, id, b.expected_digest, p.version);
        if (c.state !== 'approved_waiting' || text(c.execute_after) > this.now() || !c.approved_by || c.reviewed_by === c.approved_by) throw new PlatformError('RECOVERY_NOT_EXECUTABLE', 409);
        if (s.users[text(c.reviewed_by)]?.status !== 'active' || s.users[text(c.approved_by)]?.status !== 'active') throw new PlatformError('APPROVER_REVOKED', 403);
        for (const reviewerId of [text(c.reviewed_by), text(c.approved_by)]) assertPermission(s, { userId: reviewerId, roles: s.users[reviewerId]!.roles, audience: 'ops' }, 'recovery:review', this.now(), id);
        this.recoveryEvidence(s, c, c.evidence_refs as string[], p.webauthn.recovery_evidence_kinds, p.webauthn.minimum_recovery_evidence); this.consumeStepUp(s, actor, stepUpId, 'executeRecovery', id, b);
        const userId = text(c.user_id); const revoked = revokeIdentitySessions(s, userId, this.now());
        for (const factor of Object.values(s.authenticators)) if (factor.user_id === userId && factor.status === 'active') { factor.status = 'revoked'; factor.revoked_at = this.now(); }
        for (const gate of Object.values(s.gates)) if (gate.kind === 'webauthn_bootstrap' && gate.subject_id === userId) gate.revoked_at = this.now();
        c.state = 'completed'; c.executed_at = this.now(); c.executed_by = actor.userId; notifySecurity(s, userId, 'account_recovery_completed', id, this.now()); auditSecurity(s, actor.userId, 'recovery.executed', id, this.now(), { revoked_session_count: String(revoked) });
        return { recovery_case_id: id, state: 'completed', revoked_session_count: revoked, next_action: 'login_and_request_new_bootstrap' };
    }); }
    async execute(op: string, actor: Actor | null, body: unknown, params: Record<string, string> = {}, headers: Record<string, string | undefined> = {}): Promise<unknown> {
        if (op === 'requestPublicRecovery') return this.requestPublicRecovery(body); if (!actor) throw new PlatformError('UNAUTHENTICATED', 401);
        switch (op) {
            case 'createContactChannel': return this.createContactChannel(actor,body);
            case 'listContactChannels': return this.listContactChannels(actor);
            case 'requestContactVerification': return this.requestContactVerification(actor,params.id!,body);
            case 'verifyContactChannel': return this.verifyContactChannel(actor,params.id!,body);
            case 'revokeContactChannel': return this.revokeContactChannel(actor,params.id!,body,headers['x-step-up-id']??'');
            case 'listOpsBootstrapRequests': return this.listOpsBootstrapRequests(actor);
            case 'listOpsRecoveryCases': return this.listOpsRecoveryCases(actor);
            case 'requestAuthenticatorBootstrap': return this.requestAuthenticatorBootstrap(actor, body);
            case 'listAuthenticatorBootstrapRequests': return this.listAuthenticatorBootstrapRequests(actor);
            case 'reviewAuthenticatorBootstrap': return this.reviewAuthenticatorBootstrap(actor, params.id!, body, headers['x-step-up-id'] ?? '');
            case 'revokeAuthenticatorBootstrap': return this.revokeAuthenticatorBootstrap(actor, params.id!, body);
            case 'listAuthenticators': return this.listAuthenticators(actor);
            case 'revokeAuthenticator': return this.revokeAuthenticator(actor, params.id!, body, headers['x-step-up-id'] ?? '');
            case 'requestRecovery': return this.requestRecovery(actor, body);
            case 'listRecoveryCases': return this.listRecoveryCases(actor);
            case 'reviewRecovery': return this.reviewRecovery(actor, params.id!, body, headers['x-step-up-id'] ?? '');
            case 'approveRecovery': return this.approveRecovery(actor, params.id!, body, headers['x-step-up-id'] ?? '');
            case 'executeRecovery': return this.executeRecovery(actor, params.id!, body, headers['x-step-up-id'] ?? '');
            default: throw new PlatformError('CAPABILITY_UNAVAILABLE', 503);
        }
    }
}
