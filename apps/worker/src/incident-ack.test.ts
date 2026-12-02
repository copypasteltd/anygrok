import { describe, expect, it, vi } from 'vitest';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acknowledgeApprovedIncident, approvedObservabilityPolicy, queueIncidentNotification } from '../../../packages/domain/src/incident-service.js';
import { incidentAckFixture } from '../../../packages/domain/tests/fixtures/incident-ack.js';
import { createTelemetryRuntime, type WorkerTelemetryPort, type NotificationMessage } from './telemetry-runtime.js';
import { alertDeliveryConfigDigest, createApprovedAlertDelivery, type AlertDeliveryConfig } from './alert-delivery.js';

const telemetry = (): WorkerTelemetryPort => ({ businessGauge: vi.fn(), log: vi.fn(), flush: async () => {}, close: async () => {} });
const fixtureRuntime = (f: ReturnType<typeof incidentAckFixture>, extra: Partial<Parameters<typeof createTelemetryRuntime>[0]> = {}) => createTelemetryRuntime({ ...f.deps, telemetry: telemetry(), deliveryTimeoutMs: 1000, ...extra });

describe('batch02 W53 shared incident acknowledgement worker path', () => {
    it('worker acknowledgement delegates identical pure revision, owner, policy and notification semantics', async () => {
        const f = incidentAckFixture(), domain = structuredClone(f.state), fixedId = randomUUID(), deps = { ...f.deps, id: () => fixedId };
        const pure = acknowledgeApprovedIncident(domain, deps, f.actor(), f.input()), runtime = fixtureRuntime(f, { id: () => fixedId });
        try {
            expect(runtime.acknowledge(f.state, f.actor(), f.incidentId, 'INVESTIGATING', '7')).toEqual(pure); expect(f.state).toEqual(domain);
            const snapshot = structuredClone(f.state); runtime.acknowledge(f.state, f.actor(), f.incidentId, 'INVESTIGATING', '8'); expect(f.state).toEqual(snapshot);
            expect(() => runtime.acknowledge(f.state, f.actor(), f.incidentId, 'INVESTIGATING', '7')).toThrow('PRECONDITION_FAILED');
            f.state.roleGrants[f.grantId]!.revoked_at = f.deps.now(); const actor = { ...f.actor(), roles: ['risk_reviewer', 'incident:control'] }; expect(() => runtime.acknowledge(f.state, actor, f.incidentId, 'INVESTIGATING')).toThrow('FORBIDDEN');
        } finally { await runtime.close(); }
    });
    it('domain acknowledgement outbox is consumed by existing claim/lease/complete fence with no business inference', async () => {
        const f = incidentAckFixture(), runtime = fixtureRuntime(f, { notify: async () => ({ accepted: true, deliveryRef: 'synthetic' }) });
        try {
            acknowledgeApprovedIncident(f.state, f.deps, f.actor(), f.input()); const claims = runtime.claimNotifications(f.state); expect(claims).toHaveLength(1); const claim = claims[0]!;
            expect(claim.message).toEqual({ notificationId: f.ackEvents()[0]!.notification_id, incidentId: f.incidentId, ownerId: f.owner.id, channelRef: f.channel, kind: 'acknowledged', severity: 'high', runbookRef: f.rule.runbook_ref, observedAt: f.incident.source_observed_at });
            expect(f.ackEvents()[0]).toMatchObject({ state: 'sending', attempts: 1, lease_token: claim.leaseToken });
            expect(runtime.completeNotification(f.state, { ...claim, leaseToken: randomUUID() }, { accepted: true, deliveryRef: 'stale-fence' })).toBe(false);
            expect(runtime.completeNotification(f.state, claim, { accepted: true, deliveryRef: 'synthetic-delivered' })).toBe(true);
            expect(f.ackEvents()[0]).toMatchObject({ state: 'delivered', lease_until: null, lease_token: null }); expect(f.incident.state).toBe('acknowledged'); expect(f.incident.value).toBeNull(); expect(f.incident.reason_codes).toEqual(['SOURCE_HEALTH_UNKNOWN']); expect(f.state.operations.synthetic_unknown!.status).toBe('result_unknown');
        } finally { await runtime.close(); }
    });
    it('accepted opened-alert delivery never substitutes for assigned-owner human acknowledgement', async () => {
        const f = incidentAckFixture(), sent: Readonly<NotificationMessage>[] = [];
        queueIncidentNotification(f.state, f.deps, f.incident, 'opened', approvedObservabilityPolicy(f.state, f.deps).rules[0]!);
        const runtime = fixtureRuntime(f, { notify: async message => { sent.push(message); return { accepted: true, deliveryRef: 'synthetic-opened' }; } });
        try {
            expect(await runtime.flushNotifications({ transaction: async work => work(f.state) })).toEqual({ delivered: 1, unconfirmed: 0 }); expect(sent).toHaveLength(1);
            expect(f.incident).toMatchObject({ state: 'unknown', status: 'unknown', value: null, acknowledged_at: null }); expect(f.ackEvents()).toHaveLength(0); expect(f.state.operations.synthetic_unknown!.effect_state).toBe('unknown');
        } finally { await runtime.close(); }
    });
    it('shared acknowledgement rows reach the existing Ed25519 signed delivery handler using synthetic transport only', async () => {
        const f = incidentAckFixture(new Date().toISOString()), root = await mkdtemp(join(tmpdir(), 'anygrok-incident-ack-')), file = join(root, 'delivery.json');
        const keys = generateKeyPairSync('ed25519'); let inTransaction = false, sends = 0;
        const core = { schema_version: 'anygrok.alert-delivery.v1' as const, enabled: true, config_id: randomUUID(), environment: f.deps.environment, expires_at: f.later, origin: 'https://incident-ack.fixture.invalid', path: '/v1/alerts' as const, receipt_key_id: 'incident-fixture-key', receipt_public_key: keys.publicKey.export({ format: 'pem', type: 'spki' }).toString(), receipt_valid_until: f.later, max_receipt_age_ms: 60000, timeout_ms: 1000, max_receipt_bytes: 8192, routes: [{ owner_id: f.owner.id, channel_ref: f.channel, runbook_refs: [String(f.rule.runbook_ref)] }] };
        const approved_digest = alertDeliveryConfigDigest(core), approvalId = f.approve('activateAlertDelivery', core.config_id, approved_digest), config: AlertDeliveryConfig = { ...core, approved_digest, approval_ids: [approvalId] };
        const store = { read: async () => structuredClone(f.state), transaction: async <T>(work: (state: typeof f.state) => T | Promise<T>): Promise<T> => { expect(inTransaction).toBe(false); inTransaction = true; try { return await work(f.state); } finally { inTransaction = false; } } };
        const transport: typeof fetch = async (url, init) => {
            expect(inTransaction).toBe(false); expect(String(url)).toBe(core.origin + core.path); sends++;
            const rawRequest = String(init?.body), command = JSON.parse(rawRequest); expect(command.event_kind).toBe('acknowledged'); expect(command.owner_id).toBe(f.owner.id); expect(init?.redirect).toBe('error');
            const issued = new Date().toISOString(), raw = Buffer.from(JSON.stringify({ ...command, schema_version: 'anygrok.alert-delivery-receipt.v1', key_id: core.receipt_key_id, request_digest: 'sha256:' + createHash('sha256').update(rawRequest).digest('hex'), delivery_ref: 'synthetic-incident-ack-delivery', status: 'accepted', issued_at: issued, expires_at: new Date(Date.now() + 30000).toISOString() }));
            return new Response(raw, { status: 200, headers: { 'content-type': 'application/json', 'x-alert-delivery-signature': sign(null, raw, keys.privateKey).toString('base64url') } });
        };
        let runtime: ReturnType<typeof createTelemetryRuntime> | undefined;
        try {
            await writeFile(file, JSON.stringify(config)); const notify = await createApprovedAlertDelivery({ ALERT_DELIVERY_CONFIG_FILE: file, ANYGROK_ENVIRONMENT: f.deps.environment }, store, transport); expect(sends).toBe(0);
            runtime = fixtureRuntime(f, { notify: notify! }); acknowledgeApprovedIncident(f.state, f.deps, f.actor(), f.input()); const evidence = structuredClone(f.state.operations);
            expect(await runtime.flushNotifications(store)).toEqual({ delivered: 1, unconfirmed: 0 }); expect(sends).toBe(1); expect(f.ackEvents()[0]).toMatchObject({ state: 'delivered', delivery_ref: 'synthetic-incident-ack-delivery' }); expect(f.incident.state).toBe('acknowledged'); expect(f.incident.value).toBeNull(); expect(f.state.operations).toEqual(evidence);
        } finally { await runtime?.close(); await rm(root, { recursive: true, force: true }); }
    });
    it('notification revocation and unconfirmed delivery cannot green unknown business facts or mint another human ack', async () => {
        const f = incidentAckFixture(), calls = vi.fn(async () => ({ accepted: false, deliveryRef: 'not-accepted' })), runtime = fixtureRuntime(f, { notify: calls });
        try {
            acknowledgeApprovedIncident(f.state, f.deps, f.actor(), f.input()); expect(await runtime.flushNotifications({ transaction: async work => work(f.state) })).toEqual({ delivered: 0, unconfirmed: 1 });
            expect(f.ackEvents()[0]!.state).toBe('retry'); const before = structuredClone(f.incident); f.clock(new Date(Date.parse(f.deps.now()) + 1000).toISOString()); f.state.configs[f.policyId]!.revoked_at = f.deps.now();
            expect(() => runtime.claimNotifications(f.state)).toThrow('OBSERVABILITY_POLICY_UNAVAILABLE'); expect(calls).toHaveBeenCalledTimes(1); expect(f.incident).toEqual(before); expect(f.incident.value).toBeNull(); expect(f.ackEvents()).toHaveLength(1);
        } finally { await runtime.close(); }
    });
});
