import { describe, expect, it } from 'vitest';
import { generateKeyPairSync, randomUUID, sign, createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInitialState, createDemoUser, requestApproval, decideApproval, type Actor } from '@anygrok/domain';
import { createApprovedAlertDelivery, alertDeliveryConfigDigest, type AlertDeliveryConfig } from './alert-delivery.js';
import type { NotificationMessage } from './telemetry-runtime.js';
async function fixture() {
    const dir = await mkdtemp(join(tmpdir(), 'anygrok-alert-delivery-')), path = join(dir, 'delivery.json'), now = new Date().toISOString();
    const state = createInitialState({ demo: true, now });
    const preparer = createDemoUser(state, { subject: randomUUID(), name: 'Preparer', role: 'operator' }, now), reviewer = createDemoUser(state, { subject: randomUUID(), name: 'Reviewer', role: 'operator' }, now), owner = createDemoUser(state, { subject: randomUUID(), name: 'Owner', role: 'operator' }, now);
    reviewer.roles = ['config_reviewer']; owner.roles = ['risk_reviewer'];
    const actor = (id: typeof preparer): Actor => ({ userId: id.id, roles: id.roles, audience: 'ops' });
    const { publicKey, privateKey } = generateKeyPairSync('ed25519'), keyId = 'synthetic-key';
    const message: NotificationMessage = { notificationId: randomUUID(), incidentId: randomUUID(), ownerId: owner.id, channelRef: randomUUID(), runbookRef: 'docs/remediation/observability/runbook.md', kind: 'opened', severity: 'high', observedAt: now };
    state.incidents[message.incidentId] = { kind: 'business_alert', incident_id: message.incidentId, owner_id: owner.id, source_observed_at: now };
    state.notificationOutbox[message.notificationId] = { notification_id: message.notificationId, kind: 'operational_alert', state: 'sending', lease_token: randomUUID(), lease_until: new Date(Date.now() + 60000).toISOString(), environment: 'synthetic', incident_id: message.incidentId, owner_id: owner.id, channel_ref: message.channelRef, runbook_ref: message.runbookRef, event_kind: message.kind, severity: message.severity };
    const core = { schema_version: 'anygrok.alert-delivery.v1' as const, enabled: true, config_id: randomUUID(), environment: 'synthetic', expires_at: new Date(Date.now() + 3600000).toISOString(), origin: 'https://alerts.example.invalid', path: '/v1/alerts' as const,
        receipt_key_id: keyId, receipt_public_key: publicKey.export({ type: 'spki', format: 'pem' }).toString(), receipt_valid_until: new Date(Date.now() + 3600000).toISOString(),
        max_receipt_age_ms: 60000, timeout_ms: 50, max_receipt_bytes: 8192, routes: [{ owner_id: owner.id, channel_ref: message.channelRef, runbook_refs: [message.runbookRef] }] };
    const expectedDigest = alertDeliveryConfigDigest(core), deps = { now: () => new Date().toISOString(), id: randomUUID };
    const approval = requestApproval(state, actor(preparer), { action: 'activateAlertDelivery', subject_id: core.config_id, target_digest: expectedDigest, expires_at: new Date(Date.now() + 3600000).toISOString(), evidence_refs: [] }, deps);
    decideApproval(state, actor(reviewer), String(approval.approval_id), { decision: 'approve', reason_code: 'SYNTHETIC_CONNECTOR_TEST_ONLY', expected_digest: expectedDigest, permission: 'config:approve' }, deps);
    const config: AlertDeliveryConfig = { ...core, approval_ids: [String(approval.approval_id)], approved_digest: expectedDigest };
    const save = () => writeFile(path, JSON.stringify(config)); await save(); state.demo = false;
    const env = { ALERT_DELIVERY_CONFIG_FILE: path, ANYGROK_ENVIRONMENT: 'synthetic' }, store = { read: async () => structuredClone(state) };
    let calls = 0; const requests: { url: string; body: Record<string, unknown>; init: RequestInit }[] = [];
    let changes: Record<string, unknown> = {}, mutateRaw = false, badSignature = false, status = 200, hang = false;
    const fetcher: typeof fetch = async (input, init) => {
        calls++; const rawRequest = String(init?.body); requests.push({ url: String(input), body: JSON.parse(rawRequest), init: init! });
        if (hang) return new Promise(() => {});
        const command = JSON.parse(rawRequest), issued = new Date().toISOString();
        const receipt = { ...command, schema_version: 'anygrok.alert-delivery-receipt.v1', key_id: keyId, request_digest: 'sha256:' + createHash('sha256').update(rawRequest).digest('hex'), delivery_ref: 'synthetic-delivery-ref', status: 'accepted', issued_at: issued, expires_at: new Date(Date.now() + 30000).toISOString(), ...changes };
        let body = JSON.stringify(receipt), signature = sign(null, Buffer.from(body), privateKey).toString('base64url');
        if (mutateRaw) body += ' '; if (badSignature) signature = 'x'.repeat(86);
        return new Response(body, { status, headers: { 'content-type': 'application/json', 'x-alert-delivery-signature': signature } });
    };
    return { state, config, message, approval, env, store, fetcher, save, calls: () => calls, requests, mutate: (value: Record<string, unknown>) => { changes = value; }, rawTamper: () => { mutateRaw = true; }, signatureTamper: () => { badSignature = true; }, setStatus: (value: number) => { status = value; }, hang: () => { hang = true; }, close: () => rm(dir, { recursive: true, force: true }) };
}
describe('approved alert delivery raw signed receipt adapter', () => {
    it('is disabled without config/provider and preflight sends zero network', async () => {
        const f = await fixture(); try {
            expect(await createApprovedAlertDelivery({}, f.store, f.fetcher)).toBeUndefined();
            const notify = await createApprovedAlertDelivery(f.env, f.store, f.fetcher); expect(typeof notify).toBe('function'); expect(f.calls()).toBe(0);
            f.config.enabled = false; await f.save(); expect(await createApprovedAlertDelivery(f.env, f.store, f.fetcher)).toBeUndefined(); expect(f.calls()).toBe(0);
        } finally { await f.close(); }
    });
    it('validates an actual Ed25519 raw receipt and exact fixed request bindings without transaction/network in preflight', async () => {
        const f = await fixture(); try {
            const notify = await createApprovedAlertDelivery(f.env, f.store, f.fetcher); expect(await notify!(f.message, new AbortController().signal)).toEqual({ accepted: true, deliveryRef: 'synthetic-delivery-ref' });
            expect(f.calls()).toBe(1); expect(f.requests[0]!.url).toBe(f.config.origin + f.config.path); expect(f.requests[0]!.init.redirect).toBe('error'); expect(f.requests[0]!.init.method).toBe('POST');
            expect(f.requests[0]!.body).toMatchObject({ notification_id: f.message.notificationId, owner_id: f.message.ownerId, channel_ref: f.message.channelRef, runbook_ref: f.message.runbookRef });
            expect(JSON.stringify(f.requests)).not.toMatch(/private_key|password|Authorization|Prompt/);
        } finally { await f.close(); }
    });
    it.each(['environment', 'config_id', 'notification_id', 'incident_id', 'owner_id', 'channel_ref', 'runbook_ref', 'event_kind', 'severity', 'source_observed_at', 'request_digest', 'key_id', 'status'])('signed receipt cannot substitute %s', async field => {
        const f = await fixture(); try { const notify = await createApprovedAlertDelivery(f.env, f.store, f.fetcher); f.mutate({ [field]: field.endsWith('_id') || field === 'channel_ref' ? randomUUID() : 'wrong' }); await expect(notify!(f.message, new AbortController().signal)).rejects.toThrow('ALERT_DELIVERY_UNCONFIRMED'); expect(f.calls()).toBe(1); } finally { await f.close(); }
    });
    it.each(['raw', 'signature', 'old', 'future', 'expired', 'oversize', 'redirect', 'http500'])('rejects %s without any automatic resend', async kind => {
        const f = await fixture(); try {
            const notify = await createApprovedAlertDelivery(f.env, f.store, f.fetcher);
            if (kind === 'raw') f.rawTamper(); if (kind === 'signature') f.signatureTamper();
            if (kind === 'old') f.mutate({ issued_at: new Date(Date.now() - 120000).toISOString() }); if (kind === 'future') f.mutate({ issued_at: new Date(Date.now() + 30000).toISOString() });
            if (kind === 'expired') f.mutate({ expires_at: new Date(Date.now() - 1).toISOString() }); if (kind === 'oversize') f.mutate({ unapproved: 'x'.repeat(9000) });
            if (kind === 'redirect') f.setStatus(307); if (kind === 'http500') f.setStatus(500);
            await expect(notify!(f.message, new AbortController().signal)).rejects.toThrow('ALERT_DELIVERY_UNCONFIRMED'); expect(f.calls()).toBe(1);
        } finally { await f.close(); }
    });
    it('requires absolute local fixed config, approved digest, exact environment and live registry approval', async () => {
        const f = await fixture(); try {
            await expect(createApprovedAlertDelivery({ ...f.env, ALERT_DELIVERY_CONFIG_FILE: 'relative.json' }, f.store, f.fetcher)).rejects.toThrow('ALERT_DELIVERY_ABSOLUTE_CONFIG_REQUIRED');
            await expect(createApprovedAlertDelivery({ ...f.env, ANYGROK_ENVIRONMENT: 'production' }, f.store, f.fetcher)).rejects.toThrow('ALERT_DELIVERY_NOT_APPROVED');
            f.config.origin = 'http://evil.invalid'; await f.save(); await expect(createApprovedAlertDelivery(f.env, f.store, f.fetcher)).rejects.toThrow();
            f.config.origin = 'https://alerts.example.invalid'; f.config.approved_digest = 'sha256:' + '0'.repeat(64); await f.save(); await expect(createApprovedAlertDelivery(f.env, f.store, f.fetcher)).rejects.toThrow('ALERT_DELIVERY_APPROVED_DIGEST_MISMATCH'); expect(f.calls()).toBe(0);
        } finally { await f.close(); }
    });
    it('revoked approval, owner/channel mismatch, invalid runbook or unknown outbox cannot send', async () => {
        const f = await fixture(); try {
            const notify = await createApprovedAlertDelivery(f.env, f.store, f.fetcher);
            await expect(notify!({ ...f.message, ownerId: randomUUID() }, new AbortController().signal)).rejects.toThrow('ALERT_DELIVERY_SCOPE_REJECTED');
            await expect(notify!({ ...f.message, channelRef: randomUUID() }, new AbortController().signal)).rejects.toThrow('ALERT_DELIVERY_SCOPE_REJECTED');
            f.state.approvals[String(f.approval.approval_id)]!.revoked_at = new Date().toISOString(); await expect(notify!(f.message, new AbortController().signal)).rejects.toThrow('APPROVAL_EXPIRED_OR_REVOKED'); expect(f.calls()).toBe(0);
        } finally { await f.close(); }
    });
    it.each(['approval', 'owner', 'fence', 'config'])('in-flight %s revocation cannot convert a signed receipt to delivered', async kind => {
        const f = await fixture(); try {
            const transport: typeof fetch = async (input, init) => {
                const response = await f.fetcher(input, init);
                if (kind === 'approval') f.state.approvals[String(f.approval.approval_id)]!.revoked_at = new Date().toISOString();
                if (kind === 'owner') f.state.users[f.message.ownerId]!.status = 'suspended';
                if (kind === 'fence') f.state.notificationOutbox[f.message.notificationId]!.lease_token = randomUUID();
                if (kind === 'config') { f.config.enabled = false; await f.save(); }
                return response;
            };
            const notify = await createApprovedAlertDelivery(f.env, f.store, transport);
            await expect(notify!(f.message, new AbortController().signal)).rejects.toThrow('ALERT_DELIVERY_UNCONFIRMED'); expect(f.calls()).toBe(1);
        } finally { await f.close(); }
    });
    it('deadlines and preaborted signals never become delivered and do not retry business work', async () => {
        const f = await fixture(); try {
            const notify = await createApprovedAlertDelivery(f.env, f.store, f.fetcher), abort = new AbortController(); abort.abort(); await expect(notify!(f.message, abort.signal)).rejects.toThrow('ALERT_DELIVERY_ABORTED'); expect(f.calls()).toBe(0);
            f.hang(); const started = Date.now(); await expect(notify!(f.message, new AbortController().signal)).rejects.toThrow('ALERT_DELIVERY_UNCONFIRMED'); expect(Date.now() - started).toBeLessThan(500); expect(f.calls()).toBe(1); expect(f.requests[0]!.init.signal!.aborted).toBe(true);
        } finally { await f.close(); }
    });
});
