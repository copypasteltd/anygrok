import { Context, commandDigest } from './context.js';
import {effectivePermissions} from './access-control.js';
import {publishedCatalog} from './catalog-service.js';
import { after, assert, bump, digest, object, required, str, text } from './utils.js';
import { DEMO_IDS } from './money.js';
import type { DomainRecord, EngineResult } from './types.js';
export function personal(c: Context, op: string): EngineResult | undefined {
    const s = c.state, b = c.body;
    if(op==='getPublicCatalog'||op==='getConsumerCatalog'){const result=publishedCatalog(c);if(result)return result;}
    switch (op) {
        case 'getPublicCatalog':
        case 'getConsumerCatalog': return { status: 200, body: { catalog_version_id: DEMO_IDS.pricing, digest: digest({ simulation: s.demo, items: [] }), items: s.demo ? [{ model_id: DEMO_IDS.model, display_name: 'SIMULATION · Grok-compatible demonstration (not a real model)', protocols: ['openai'], pricing_version_id: DEMO_IDS.pricing, currency_config_id: DEMO_IDS.currency, prices: [], capability_status: 'unavailable', effective_at: s.createdAt, limitations: ['SIMULATION_ONLY', 'NO_REAL_MODEL_REQUESTS', 'NO_REAL_CURRENCY'] }] : [], observed_at: c.now, stale: !s.demo, ...(s.demo ? { simulation: true, options: { currency_label: 'DEMO_CREDIT', currency_config_id: DEMO_IDS.currency, monetary_scale_version_id: DEMO_IDS.scale, channel_config_id: DEMO_IDS.channel, access_profile_id: DEMO_IDS.access, region_config_id: DEMO_IDS.region, product_scope_id: DEMO_IDS.product, agreement_version_ids: [DEMO_IDS.agreement], callback_config_id: DEMO_IDS.callback, legal_terms_version_id: DEMO_IDS.legal, sharing_rule_version_id: DEMO_IDS.sharing, timezone_config_id: DEMO_IDS.timezone, consent_digest: digest({ simulation: true, agreement: DEMO_IDS.agreement }), payout_channel_config_id: DEMO_IDS.channel, beneficiary_verification_id: DEMO_IDS.agreement, hosted_setup_reference: 'simulation:hosted-setup' } } : {}) } };
        case 'getPublicStatus': return { status: 200, body: { status: 'unknown', observed_at: c.now, public_incident_refs: [] } };
        case 'getMe': return { status: 200, body: { user_id: c.user.id, consumer_id: c.user.consumerId, display_name: c.user.name, locale: c.user.locale, roles: c.user.roles, permissions: effectivePermissions(s,c.actor!,c.now), account_state: c.user.status === 'active' ? 'active' : 'closed_for_new_business', revision: c.user.revision } };
        case 'updateProfile':
            if (b.display_name !== undefined)
                c.user.name = text(b.display_name, 80);
            if (b.locale !== undefined)
                c.user.locale = text(b.locale, 20);
            assert(Object.keys(b).every(k => ['display_name', 'locale'].includes(k)), 'PROFILE_FIELD_FORBIDDEN', 422);
            c.user.revision = (BigInt(c.user.revision) + 1n).toString();
            return personal(c, 'getMe');
        case 'getProvisioning': {
            const consumer = c.user.consumerId ? s.consumers[c.user.consumerId] : null;
            return { status: 200, body: { consumer_id: c.user.consumerId, status: consumer?.status ?? 'absent', operation_id: consumer?.operation_id ?? null, observed_at: c.now, blocking_reasons: consumer ? [] : ['CURRENCY_POLICY_UNAPPROVED'] } };
        }
        case 'listSessions': return c.page('Session', Object.entries(s.sessions).filter(([, r]) => r.userId === c.user.id && (r.audience ?? c.actor!.audience) === c.actor!.audience && !r.revokedAt && typeof r.sessionId==='string' && typeof r.expiresAt==='string' && r.expiresAt>c.now && Date.parse(String(r.lastSeenAt??r.lastSeen??r.createdAt))+(c.deps.sessionIdleTtlMs??1800000)>Date.parse(c.now)).map(([id, r]) => ({ session_id: r.sessionId ?? id, is_current: (r.sessionId ?? id) === c.actor?.sessionId, created_at: r.createdAt ?? c.now, last_active_at: r.lastSeenAt ?? r.lastSeen ?? r.createdAt ?? c.now, expires_at: r.expiresAt ?? c.now, device_label: r.deviceLabel ?? 'Browser session', revision: '1' })));
        case 'revokeSessions': {
            for (const [id, r] of Object.entries(s.sessions)) {
                if (r.userId !== c.user.id || r.audience !== c.actor?.audience)
                    continue;
                if (b.target === 'all' || b.target === 'others' && (r.sessionId ?? id) !== c.actor?.sessionId || b.target === 'one' && (r.sessionId ?? id) === b.session_id)
                    r.revokedAt = c.now;
            }
            return { status: 200, body: { ok: true } };
        }
        case 'logout': {
            for (const [id, row] of Object.entries(s.sessions))
                if (row.userId === c.user.id && (row.sessionId ?? id) === c.actor?.sessionId)
                    row.revokedAt = c.now;
            return { status: 200, body: { ok: true } };
        }
        case 'getPreferences': return c.ok('NotificationPreferences', s.preferences[c.user.id] ?? { marketing_opt_in: false, product_updates: false, security_required: true, financial_required: true, revision: '1' });
        case 'updatePreferences': {
            const row = s.preferences[c.user.id] ?? { marketing_opt_in: false, product_updates: false, security_required: true, financial_required: true, revision: '1' };
            assert(Object.keys(b).every(k => ['marketing_opt_in', 'product_updates'].includes(k)), 'PREFERENCE_FIELD_FORBIDDEN', 422);
            for (const [k, v] of Object.entries(b)) {
                assert(typeof v === 'boolean', 'INVALID_REQUEST', 422);
                row[k] = v;
            }
            bump(row);
            s.preferences[c.user.id] = row;
            return c.ok('NotificationPreferences', row);
        }
        case 'listAgreements': return c.page('Agreement', Object.values(s.agreements).filter(r => r.user_id === c.user.id));
        case 'beginStepUp': {
            c.demo();
            assert(typeof b.intent_digest === 'string' && /^sha256:[a-f0-9]{64}$/.test(b.intent_digest), 'INVALID_DIGEST', 422);
            const id = c.id();
            const row: DomainRecord = { ceremony_id: id, user_id: c.user.id, session_id: c.actor?.sessionId ?? null, action: text(b.action), target_id: b.target_id ?? null, intent_digest: b.intent_digest, expires_at: after(c.now, 300000), verified: false, consumed_at: null, simulation: true };
            s.stepUps[id] = row;
            return { status: 200, body: { ceremony_id: id, challenge: 'SIMULATION_ONLY_' + id, rp_id: 'simulation.invalid', allow_credential_ids: ['demo-credential'], user_verification: 'required', expires_at: row.expires_at } };
        }
        case 'verifyStepUp': {
            c.demo();
            const row = c.owned(s.stepUps, text(b.ceremony_id));
            assert(str(row, 'expires_at') > c.now && row.verified === false, 'STEP_UP_EXPIRED', 403);
            assert(b.signature === 'demo-signature' && b.credential_id === 'demo-credential', 'STEP_UP_INVALID', 403);
            row.verified = true;
            return { status: 200, body: { step_up_id: row.ceremony_id, action: row.action, target_id: row.target_id, intent_digest: row.intent_digest, expires_at: row.expires_at } };
        }
        case 'beginAuthenticatorEnrollment':
        case 'completeAuthenticatorEnrollment': return undefined;
        case 'requestRecovery': return createTicket(c, { category: 'identity', subject: 'Account recovery request', message: 'Recovery requested through verified contact reference', references: [] });
        case 'createSupportTicket': return createTicket(c, b);
        case 'listSupportTickets': return c.page('SupportTicket', Object.values(s.supportTickets).filter(r => r.user_id === c.user.id));
        case 'getSupportTicket': return c.ok('SupportTicket', c.owned(s.supportTickets));
        case 'appendSupportMessage': {
            const ticket = c.owned(s.supportTickets);
            assert(!['closed', 'resolved'].includes(str(ticket, 'status')), 'TICKET_CLOSED');
            const id = c.id();
            const row = { message_id: id, ticket_id: ticket.ticket_id!, user_id: c.user.id, author_role: 'requester', message: text(b.message, 5000), created_at: c.now };
            s.supportMessages[id] = row;
            bump(ticket);
            return c.ok('SupportMessage', row, 201);
        }
        case 'getOperation':
        case 'getOpsOperation': return c.ok('Operation', c.owned(s.operations, undefined, op === 'getOpsOperation'));
        case 'getExport': {
            const row = c.owned(s.exports);
            assert(row.audience === c.actor!.audience, 'NOT_FOUND', 404);
            return c.ok('Export', row);
        }
        case 'downloadExport': {
            const row = c.owned(s.exports);
            assert(row.audience === c.actor!.audience, 'NOT_FOUND', 404);
            assert(row.state === 'ready' && str(row, 'expires_at') > c.now, 'EXPORT_NOT_READY');
            return { status: 200, body: row.content ?? '', headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store' } };
        }
    }
    return undefined;
}
function createTicket(c: Context, b: DomainRecord): EngineResult { const id = c.id(); const row = { ticket_id: id, user_id: c.user.id, category: text(b.category), subject: text(b.subject, 200), status: 'open', revision: '1', created_at: c.now }; c.state.supportTickets[id] = row; const messageId = c.id(); c.state.supportMessages[messageId] = { message_id: messageId, ticket_id: id, user_id: c.user.id, author_role: 'requester', message: text(b.message, 5000), created_at: c.now }; return c.ok('SupportTicket', row, 201); }

