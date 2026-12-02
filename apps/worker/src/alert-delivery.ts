import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { assertApprovalRecords, type PlatformState } from '@anygrok/domain';
import type { PlatformStore } from '@anygrok/db';
import type { NotificationMessage, NotificationReceipt } from './telemetry-runtime.js';

const uuid = z.uuid(), timestamp = z.iso.datetime({ offset: true }), sha = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const runbook = z.string().regex(/^docs[/]remediation[/][A-Za-z0-9_/-]+[.]md$/).refine(v => !v.includes('..'));
const configSchema = z.object({ schema_version: z.literal('anygrok.alert-delivery.v1'), enabled: z.boolean(), config_id: uuid,
    environment: z.string().regex(/^[a-zA-Z0-9_.-]{1,80}$/), expires_at: timestamp,
    origin: z.string().max(500), path: z.literal('/v1/alerts'), receipt_key_id: z.string().regex(/^[A-Za-z0-9_.-]{1,80}$/),
    receipt_public_key: z.string().min(50).max(2000), receipt_valid_until: timestamp,
    max_receipt_age_ms: z.number().int().min(1000).max(300000), timeout_ms: z.number().int().min(10).max(10000),
    max_receipt_bytes: z.number().int().min(256).max(65536), routes: z.array(z.object({ owner_id: uuid, channel_ref: uuid, runbook_refs: z.array(runbook).min(1).max(30) }).strict()).min(1).max(100),
    approval_ids: z.array(uuid).min(1).max(20), approved_digest: sha }).strict();
const messageSchema = z.object({ notificationId: uuid, incidentId: uuid, ownerId: uuid, channelRef: uuid,
    kind: z.enum(['opened', 'acknowledged', 'resolved', 'reopened']), severity: z.enum(['high', 'critical']), runbookRef: runbook, observedAt: timestamp }).strict();
const receiptSchema = z.object({ schema_version: z.literal('anygrok.alert-delivery-receipt.v1'), key_id: z.string(), environment: z.string(), config_id: uuid,
    notification_id: uuid, incident_id: uuid, owner_id: uuid, channel_ref: uuid, runbook_ref: runbook,
    event_kind: z.enum(['opened', 'acknowledged', 'resolved', 'reopened']), severity: z.enum(['high', 'critical']), source_observed_at: timestamp,
    request_digest: sha, delivery_ref: z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/), status: z.literal('accepted'), issued_at: timestamp, expires_at: timestamp }).strict();
export type AlertDeliveryConfig = z.infer<typeof configSchema>;
export type AlertDeliveryNotify = (message: Readonly<NotificationMessage>, signal: AbortSignal) => Promise<NotificationReceipt>;
function check(condition: unknown, code: string): asserts condition { if (!condition) throw new Error(code); }
function canonical(value: unknown): string {
    if (value === null || typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' && Number.isSafeInteger(value)) return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical((value as Record<string, unknown>)[k])).join(',') + '}';
    throw new Error('ALERT_DELIVERY_NON_JSON');
}
const hash = (value: string | Uint8Array) => 'sha256:' + createHash('sha256').update(value).digest('hex');
/** Approval IDs and the asserted digest cannot approve themselves. All operational fields are covered. */
export function alertDeliveryConfigDigest(config: Omit<AlertDeliveryConfig, 'approval_ids' | 'approved_digest'> | AlertDeliveryConfig): string {
    const { approval_ids: _approvalIds, approved_digest: _digest, ...payload } = config as AlertDeliveryConfig;
    return hash(canonical(payload));
}
async function loadConfig(path: string): Promise<AlertDeliveryConfig> {
    check(isAbsolute(path) && !path.startsWith('\\') && !path.includes('://'), 'ALERT_DELIVERY_ABSOLUTE_CONFIG_REQUIRED');
    const before = await lstat(path); check(before.isFile() && !before.isSymbolicLink() && before.size <= 65536, 'ALERT_DELIVERY_CONFIG_INVALID');
    const raw = await readFile(path); const after = await lstat(path);
    check(raw.byteLength <= 65536 && before.size === after.size && before.mtimeMs === after.mtimeMs && before.ino === after.ino, 'ALERT_DELIVERY_CONFIG_CHANGED');
    try { return configSchema.parse(JSON.parse(raw.toString('utf8'))); } catch { throw new Error('ALERT_DELIVERY_CONFIG_INVALID'); }
}
function preflight(config: AlertDeliveryConfig, state: PlatformState, environment: string, now: string): KeyObject {
    check(config.enabled && config.environment === environment && Date.parse(config.expires_at) > Date.parse(now) && Date.parse(config.receipt_valid_until) > Date.parse(now), 'ALERT_DELIVERY_NOT_APPROVED');
    const origin = new URL(config.origin);
    check(origin.protocol === 'https:' && origin.origin === config.origin && !origin.username && !origin.password && !origin.search && !origin.hash && origin.pathname === '/' && !['localhost', '[::1]', '[::]', '169.254.169.254'].includes(origin.hostname) && !origin.hostname.startsWith('127.') && !origin.hostname.startsWith('0.'), 'ALERT_DELIVERY_ENDPOINT_INVALID');
    check(config.approved_digest === alertDeliveryConfigDigest(config), 'ALERT_DELIVERY_APPROVED_DIGEST_MISMATCH');
    assertApprovalRecords(state, { ids: config.approval_ids, action: 'activateAlertDelivery', subjectId: config.config_id, targetDigest: config.approved_digest, now });
    const key = createPublicKey(config.receipt_public_key); check(key.asymmetricKeyType === 'ed25519', 'ALERT_DELIVERY_KEY_INVALID');
    return key;
}
function scope(config: AlertDeliveryConfig, state: PlatformState, message: NotificationMessage): string {
    const route = config.routes.find(r => r.owner_id === message.ownerId && r.channel_ref === message.channelRef && r.runbook_refs.includes(message.runbookRef));
    const notification = state.notificationOutbox[message.notificationId], incident = state.incidents[message.incidentId];
    check(route && state.users[message.ownerId]?.status === 'active' && notification?.kind === 'operational_alert' && notification.state === 'sending' && typeof notification.lease_token === 'string' && notification.lease_token.length > 0 && typeof notification.lease_until === 'string' && Date.parse(notification.lease_until) > Date.now() && notification.environment === config.environment && incident?.kind === 'business_alert', 'ALERT_DELIVERY_SCOPE_REJECTED');
    check(notification.incident_id === message.incidentId && notification.owner_id === message.ownerId && notification.channel_ref === message.channelRef && notification.runbook_ref === message.runbookRef && notification.event_kind === message.kind && notification.severity === message.severity && incident.owner_id === message.ownerId && incident.source_observed_at === message.observedAt, 'ALERT_DELIVERY_SCOPE_REJECTED');
    return notification.lease_token as string;
}
async function rawResponse(response: Response, maximum: number, signal: AbortSignal): Promise<Buffer> {
    const declared = response.headers.get('content-length'); if (declared !== null) check(/^[0-9]+$/.test(declared) && Number(declared) <= maximum, 'ALERT_DELIVERY_RECEIPT_TOO_LARGE');
    check(response.body, 'ALERT_DELIVERY_RECEIPT_INVALID'); const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
    try { while (true) { if (signal.aborted) throw new Error('ALERT_DELIVERY_TIMEOUT'); const next = await reader.read(); if (next.done) break; size += next.value.byteLength; check(size <= maximum, 'ALERT_DELIVERY_RECEIPT_TOO_LARGE'); chunks.push(next.value); } }
    finally { await reader.cancel().catch(() => undefined); }
    check(size > 0, 'ALERT_DELIVERY_RECEIPT_INVALID'); return Buffer.concat(chunks);
}
/** Disabled unless an explicit absolute config and live independent approval are both present. Factory never sends network. */
export async function createApprovedAlertDelivery(env: NodeJS.ProcessEnv, store: Pick<PlatformStore, 'read'>, fetcher: typeof fetch = fetch): Promise<AlertDeliveryNotify | undefined> {
    const path = env['ALERT_DELIVERY_CONFIG_FILE']; if (!path) return undefined;
    const environment = env['ANYGROK_ENVIRONMENT']; check(environment && /^[a-zA-Z0-9_.-]{1,80}$/.test(environment), 'ALERT_DELIVERY_ENVIRONMENT_REQUIRED');
    const first = await loadConfig(path); if (!first.enabled) return undefined;
    const approvedDigest = first.approved_digest;
    preflight(first, await store.read(), environment, new Date().toISOString());
    return async (input, outerSignal) => {
        check(!outerSignal.aborted, 'ALERT_DELIVERY_ABORTED');
        const config = await loadConfig(path), now = new Date().toISOString(), state = await store.read();
        check(config.approved_digest === approvedDigest, 'ALERT_DELIVERY_CONFIG_CHANGED');
        const key = preflight(config, state, environment, now);
        const message = messageSchema.parse(input); const leaseToken = scope(config, state, message);
        check(Date.parse(message.observedAt) <= Date.parse(now), 'ALERT_DELIVERY_TIME_INVALID');
        const command = { schema_version: 'anygrok.alert-delivery-request.v1', environment, config_id: config.config_id,
            notification_id: message.notificationId, incident_id: message.incidentId, owner_id: message.ownerId, channel_ref: message.channelRef,
            runbook_ref: message.runbookRef, event_kind: message.kind, severity: message.severity, source_observed_at: message.observedAt };
        const body = canonical(command), requestDigest = hash(body), controller = new AbortController();
        const signal = AbortSignal.any([outerSignal, controller.signal]); let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const work = (async () => {
                const response = await fetcher(config.origin + config.path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': message.notificationId, 'X-Alert-Request-Digest': requestDigest }, body, redirect: 'error', signal });
                check(response.status === 200 && !response.redirected && (response.url === '' || response.url === config.origin + config.path), 'ALERT_DELIVERY_RESPONSE_REJECTED');
                check((response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase() === 'application/json', 'ALERT_DELIVERY_RECEIPT_INVALID');
                const raw = await rawResponse(response, config.max_receipt_bytes, signal), signature = response.headers.get('x-alert-delivery-signature') ?? '';
                check(signature.length === 86, 'ALERT_DELIVERY_SIGNATURE_INVALID');
                const sig = Buffer.from(signature, 'base64url'); check(sig.byteLength === 64 && sig.toString('base64url') === signature && verify(null, raw, key, sig), 'ALERT_DELIVERY_SIGNATURE_INVALID');
                const receipt = receiptSchema.parse(JSON.parse(raw.toString('utf8')));
                check(receipt.key_id === config.receipt_key_id && receipt.environment === environment && receipt.config_id === config.config_id && receipt.request_digest === requestDigest, 'ALERT_DELIVERY_RECEIPT_SCOPE_MISMATCH');
                for (const field of ['notification_id', 'incident_id', 'owner_id', 'channel_ref', 'runbook_ref', 'event_kind', 'severity', 'source_observed_at'] as const) check(receipt[field] === command[field], 'ALERT_DELIVERY_RECEIPT_SCOPE_MISMATCH');
                const observed = Date.now(), issued = Date.parse(receipt.issued_at), expires = Date.parse(receipt.expires_at);
                check(issued <= observed && observed - issued <= config.max_receipt_age_ms && expires > observed && expires > issued && expires - issued <= config.max_receipt_age_ms && expires <= Date.parse(config.receipt_valid_until), 'ALERT_DELIVERY_RECEIPT_TIME_INVALID');
                const currentConfig = await loadConfig(path); check(currentConfig.approved_digest === approvedDigest, 'ALERT_DELIVERY_CONFIG_CHANGED');
                const latest = await store.read(); preflight(currentConfig, latest, environment, new Date().toISOString());
                check(scope(currentConfig, latest, message) === leaseToken, 'ALERT_DELIVERY_FENCE_CHANGED');
                check(!signal.aborted, 'ALERT_DELIVERY_ABORTED');
                return { accepted: true, deliveryRef: receipt.delivery_ref };
            })();
            const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('ALERT_DELIVERY_TIMEOUT')); }, config.timeout_ms); });
            return await Promise.race([work, deadline]);
        } catch { throw new Error('ALERT_DELIVERY_UNCONFIRMED'); }
        finally { if (timer) clearTimeout(timer); controller.abort(); }
    };
}
