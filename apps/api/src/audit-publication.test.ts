import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { allOperationCatalog, parseOperationResponse, schemas } from '@anygrok/contracts';
import { digest, type DomainRecord } from '@anygrok/domain';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const now = '2026-12-03T00:00:00.000Z';
const audit = allOperationCatalog.find(def => def.operationId === 'listAudit')!;
async function fixture() {
    const config = loadConfig({ ANYGROK_MODE: 'demo', STORE_DRIVER: 'memory' });
    const app = await buildApp({ config, now: () => now, tickDemo: false, environment: {}, fetcher: async () => { throw Error('No external network in audit publication tests'); } });
    const jar = new Map<string, string>();
    const accept = (response: { cookies: { name: string; value: string; httpOnly?: boolean }[] }) => { for (const cookie of response.cookies) { expect(cookie.httpOnly).toBe(true); jar.set(cookie.name, cookie.value); } };
    const cookie = () => [...jar].map(([key, value]) => key + '=' + value).join('; ');
    async function login(persona: 'consumer' | 'operator') {
        const origin = persona === 'operator' ? config.opsOrigin : config.appOrigin;
        const context = await app.server.inject({ method: 'GET', url: '/api/v1/auth/browser-context', headers: { origin, cookie: cookie() } });
        expect(context.statusCode).toBe(200); accept(context);
        const response = await app.server.inject({ method: 'POST', url: '/api/v1/auth/demo-login', headers: { origin, cookie: cookie(), 'x-csrf-token': context.json().csrf_token, 'idempotency-key': randomUUID() }, payload: { persona } });
        expect(response.statusCode, response.body).toBe(200); accept(response);
        return { body: response.json(), headers: { origin, cookie: cookie(), 'x-csrf-token': response.json().csrf_token } };
    }
    const getAudit = () => app.server.inject({ method: 'GET', url: '/api/v1/ops/audit?limit=100', headers: { origin: config.opsOrigin, cookie: cookie() } });
    return { app, config, jar, cookie, login, getAudit };
}
function strictPage(body: unknown) { expect(parseOperationResponse(audit, body, 200)).toEqual(body); }

describe('actual HTTP audit publication', () => {
    it('returns a strict empty audit page for an authenticated ops session', async () => {
        const f = await fixture(); try {
            await f.login('operator');
            const response = await f.app.server.inject({ method: 'GET', url: '/api/v1/ops/audit?window_start=2026-12-01T00:00:00.000Z&window_end=2026-12-02T00:00:00.000Z', headers: { origin: f.config.opsOrigin, cookie: f.cookie() } }); expect(response.statusCode, response.body).toBe(200);
            expect(response.json().items).toEqual([]); expect(response.json().page.has_more).toBe(false); strictPage(response.json());
            expect(response.headers['cache-control']).toBe('no-store');
        } finally { await f.app.close(); }
    });
    it('publishes actual consumer then ops login plus mutating-body v2 audit without leaking private data or altering events', async () => {
        const f = await fixture(); try {
            const consumer = await f.login('consumer'), privateBody = 'Private body marker not for audit';
            const mutation = await f.app.server.inject({ method: 'PATCH', url: '/api/v1/me', headers: { ...consumer.headers, 'idempotency-key': randomUUID(), 'if-match': '"1"' }, payload: { display_name: privateBody } });
            expect(mutation.statusCode, mutation.body).toBe(200); await f.login('operator');
            const before = (await f.app.store.read()).audit;
            // The old generated response rejects the actual login source: missing nullable digests and array are NOT optional.
            const legacy = schemas.AuditRecord.safeParse(before.find(row => row.action === 'session.issued'));
            expect(legacy.success).toBe(false);
            if (!legacy.success) expect(legacy.error.issues.map(issue => issue.path.join('.'))).toEqual(expect.arrayContaining(['before_digest', 'after_digest', 'evidence_refs']));
            const response = await f.getAudit(); expect(response.statusCode, response.body).toBe(200); strictPage(response.json());
            const rows = response.json().items as DomainRecord[];
            expect(rows.filter(row => row.action === 'session.issued')).toHaveLength(2);
            expect(rows.find(row => row.action === 'session.issued')).toMatchObject({ before_digest: null, after_digest: null, evidence_refs: [], actor_roles: [], request_id: null, simulation: true });
            expect(rows.find(row => row.action === 'updateProfile')).toMatchObject({ actor_ref: consumer.body.user.user_id, actor_kind: 'user', actor_audience: 'app', actor_roles: ['consumer'], occurred_at: now, outcome: 'succeeded', simulation: true });
            for (const marker of [privateBody, consumer.body.csrf_token, f.config.sessionKey, ...f.jar.values()]) expect(response.body).not.toContain(marker);
            expect((await f.app.store.read()).audit).toEqual(before);
            for (const row of before.filter(row => row.schema_version === 'anygrok.audit.v2')) { const { event_digest, ...facts } = row; expect(event_digest).toBe(digest(facts)); }
        } finally { await f.app.close(); }
    });
    it('handles unknown legacy roles/status/time safely and retains strict DTO rejection of injected fields', async () => {
        const f = await fixture(); try {
            await f.login('operator'); const id = randomUUID(), privateMarker = 'synthetic-private-legacy-body';
            await f.app.store.transaction(state => { state.audit.push({ audit_id: id, actor_ref: 'service:demo-worker', action: 'legacy.review', target_type: 'operation', target_id: 'opaque:' + 'a'.repeat(64), actor_kind: 'unexpected', actor_audience: 'unexpected', actor_roles: ['consumer', 'unknown-role', { secret: privateMarker }], outcome: 'unreviewed_success', occurred_at: '2026-02-30T00:00:00.000Z', before_digest: 'bad', request_id: 'bad request', body: { secret: privateMarker }, simulation: 'yes' }); });
            const before = (await f.app.store.read()).audit, response = await f.getAudit();
            expect(response.statusCode, response.body).toBe(200); const body = response.json(); strictPage(body);
            const row = body.items.find((row: DomainRecord) => row.audit_id === id);
            expect(row).toMatchObject({ actor_ref: 'service:demo-worker', actor_kind: 'unknown', actor_audience: 'unknown', actor_roles: ['consumer'], outcome: 'unknown', occurred_at: null, before_digest: null, after_digest: null, evidence_refs: [], request_id: null, simulation: null });
            expect(response.body).not.toContain(privateMarker); expect(response.body).not.toContain('unknown-role');
            expect(() => parseOperationResponse(audit, { ...body, items: [{ ...row, body: { secret: privateMarker } }] }, 200)).toThrow();
            expect(() => parseOperationResponse(audit, { ...body, items: [{ ...row, outcome: 'made-up' }] }, 200)).toThrow();
            expect((await f.app.store.read()).audit).toEqual(before);
        } finally { await f.app.close(); }
    });
    it('does not turn unauthenticated or consumer-only audit reads into successful empty history', async () => {
        const f = await fixture(); try {
            const anonymous = await f.getAudit(); expect(anonymous.statusCode).toBe(401);
            await f.login('consumer'); const consumer = await f.getAudit(); expect(consumer.statusCode).toBe(401);
            expect(consumer.json()).not.toHaveProperty('items');
        } finally { await f.app.close(); }
    });
});
