import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { operationsById } from '../../../packages/contracts/src/index';
import { actionCapability } from './capabilities';
import { clearContext, useCommand, type JsonRecord } from './api';
import { ResourceDetail, ResourceIdentity, ResourceTable, SupplyCapacity, supplyRefreshRequest } from './supply';

const fixture = vi.hoisted(() => ({ context: {} as Record<string, unknown>, resource: {} as Record<string, unknown> }));
const assertion = vi.hoisted(() => vi.fn());
vi.mock('./passkeys', () => ({ assertPasskey: assertion }));
vi.mock('./session', () => ({
    audience: 'app',
    useSession: () => ({ context: fixture.context, demo: false, can: (id: string) => actionCapability(fixture.context, id).enabled, reason: (id: string) => actionCapability(fixture.context, id).reason }),
    useApi: () => ({ data: { resource: fixture.resource, capacity: { status: 'unknown', included_remaining: null, observed_at: null, stale: true, source: 'unavailable' } }, isSuccess: true, isPending: false, error: null, isFetching: false, refetch: vi.fn() }),
    useCatalog: () => ({ data: null })
}));
const resourceId = '00000000-0000-4000-8000-000000000021';
const operationId = '00000000-0000-4000-8000-000000000022';
const stepUpId = '00000000-0000-4000-8000-000000000023';
const csrf = 'synthetic-csrf-token-00000000000000000000';
function context(enabled = true) { return { csrf_token: csrf, mode: 'native', demo_allowed: false, audience: 'app', authenticated: true, options: { native_key_fields: [] }, capabilities: { native_model_gateway: false, live_payments: false, live_payouts: false, auto_financial_post: false, auto_earning_release: false, actions: { refreshSupplyStatus: { enabled, reason: enabled ? 'SOURCE_REFRESH_AVAILABLE' : 'SOURCE_WORKER_HELD' }, revokeKey: { enabled }, beginStepUp: { enabled }, verifyStepUp: { enabled } } } }; }
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const accepted = () => ({ operation: { operation_id: operationId, kind: 'supply_refresh', status: 'queued', effect_state: 'unknown', credit_state: null, manual_hold: false, handling_case_id: null, subject_type: 'supply', subject_id: resourceId, consumer_id: null, resource_id: resourceId, binding_epoch: '1', revision: '1', created_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-03T00:00:00Z', status_url: '/api/v1/operations/' + operationId, result_ref: null, error: null, processing_disposition: 'normal' } });
function commandHook() {
    let command!: ReturnType<typeof useCommand>;
    function Harness() { command = useCommand(); return null; }
    renderToStaticMarkup(createElement(Harness));
    return command;
}
beforeEach(() => { clearContext(); assertion.mockReset(); fixture.context = context(); fixture.resource = { resource_id: resourceId, revision: '1', binding_epoch: '1', lifecycle: 'active', sharing: 'paused', health: 'unknown', risk_eligibility: 'pending', paid_isolation: 'unverified', effective_schedulability: 'blocked', policy: {}, blocking_reasons: ['SOURCE_WORKER_HELD'] }; });
afterEach(() => { clearContext(); vi.unstubAllGlobals(); });

describe('supply refresh uses the real mutation contract', () => {
    it('builds only the POST refresh command with an empty body', () => {
        const request = supplyRefreshRequest(context(), resourceId);
        expect(request).toEqual({ path: '/supply/accounts/' + resourceId + '/refresh', body: {}, options: { method: 'POST' } });
        expect(operationsById.refreshSupplyStatus!.bodySchema.safeParse(request.body).success).toBe(true);
        expect(() => supplyRefreshRequest(context(false), resourceId)).toThrow();
        expect(() => supplyRefreshRequest(context(), 'invalid/resource')).toThrow();
    });
    it('runs the actual useCommand hook and transport; a re-read is not substituted for POST', async () => {
        const fetcher = vi.fn(async (url: string, options?: RequestInit) => url.endsWith('/browser-context') ? json(context()) : json(accepted(), 202));
        vi.stubGlobal('fetch', fetcher);
        const request = supplyRefreshRequest(context(), resourceId), command = commandHook();
        const result = await command.run(request.path, request.body, request.options);
        expect(result).toMatchObject({ operation: { operation_id: operationId, kind: 'supply_refresh', status: 'queued' } });
        const [, requestOptions] = fetcher.mock.calls.find(([url]) => url.endsWith('/refresh'))!;
        expect(requestOptions).toMatchObject({ method: 'POST', credentials: 'include', cache: 'no-store', body: '{}' });
        expect(requestOptions?.headers).toMatchObject({ 'X-CSRF-Token': csrf });
        expect((requestOptions?.headers as Record<string, string>)['Idempotency-Key']).toBeTruthy();
        expect(fetcher.mock.calls.some(([url]) => url.endsWith('/status'))).toBe(false);
    });
    it('does not post or retry a held source action', async () => {
        const fetcher = vi.fn(async () => json(context(false)));
        vi.stubGlobal('fetch', fetcher);
        expect(await commandHook().run('/supply/accounts/' + resourceId + '/refresh', {}, { method: 'POST' })).toBeNull();
        expect(fetcher).toHaveBeenCalledTimes(1);
    });
    it('preserves an uncertain command fence instead of replacing the original intent', async () => {
        const fetcher = vi.fn(async (url: string) => { if (url.endsWith('/browser-context')) return json(context()); throw new Error('synthetic disconnect'); });
        vi.stubGlobal('fetch', fetcher);
        const command = commandHook(), path = '/supply/accounts/' + resourceId + '/refresh';
        expect(await command.run(path, {})).toBeNull();
        const count = fetcher.mock.calls.length;
        expect(await command.run(path, { invented: true })).toBeNull();
        expect(fetcher).toHaveBeenCalledTimes(count);
    });
    it('uses real intent-bound native step-up for a contract requiring it, with no demo shortcut', async () => {
        const { keyRevokeBody } = await import('./consumer');
        let digest = '';
        const calls: { url: string; options?: RequestInit }[] = [];
        assertion.mockResolvedValue({ ceremony_id: stepUpId, credential_id: 'synthetic-credential', client_data_json: 'synthetic-data', authenticator_data: 'synthetic-auth', signature: 'synthetic-signature', user_handle: null });
        vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
            calls.push({ url, ...(options ? { options } : {}) });
            const body = options?.body ? JSON.parse(String(options.body)) as JsonRecord : {};
            if (url.endsWith('/browser-context')) return json(context());
            if (url.endsWith('/step-up/options')) { digest = String(body.intent_digest); return json({ ceremony_id: stepUpId, challenge: 'synthetic-challenge-12345', rp_id: 'app.test', allow_credential_ids: ['synthetic-credential'], user_verification: 'required', expires_at: '2099-01-01T00:00:00Z' }); }
            if (url.endsWith('/step-up/verify')) return json({ step_up_id: stepUpId, action: 'revokeKey', target_id: resourceId, intent_digest: digest, expires_at: '2099-01-01T00:00:00Z' });
            return json({ ...accepted(), operation: { ...accepted().operation, kind: 'revoke_key', subject_type: 'key', resource_id: null } }, 202);
        }));
        const body = keyRevokeBody('Retire synthetic fixture'), result = await commandHook().run('/consumer/keys/' + resourceId + '/revoke', body, { revision: '9007199254740993' });
        expect(result).not.toBeNull(); expect(assertion).toHaveBeenCalledTimes(1);
        const final = calls.at(-1)!;
        expect(final.options?.headers).toMatchObject({ 'X-Step-Up-Id': stepUpId, 'If-Match': '"9007199254740993"' });
        expect(JSON.parse(String(final.options?.body))).toEqual(body);
        expect(calls.some(call => call.url.includes('/demo'))).toBe(false);
    });
});

describe('actual supply rendering stays honest about optional facts and capacity', () => {
    it('shows only public optional identity fields; never raw account or credential data', () => {
        const value = { ...fixture.resource, alias: 'Pool A', masked_identity: 'x***@example.invalid', allowed_capabilities: ['chat'], last_used_at: '2026-12-02T12:00:00Z', authorization_updated_at: '2026-12-02T11:00:00Z', native_account_id: 'PRIVATE_NATIVE_ACCOUNT', token: 'PRIVATE_CREDENTIAL' };
        const html = renderToStaticMarkup(createElement(ResourceIdentity, { value }));
        expect(html).toContain('Pool A'); expect(html).toContain('x***@example.invalid'); expect(html).toContain('chat');
        expect(html).toContain('2026-12-02T12:00:00Z'); expect(html).toContain('2026-12-02T11:00:00Z');
        expect(html).not.toContain('PRIVATE_NATIVE_ACCOUNT'); expect(html).not.toContain('PRIVATE_CREDENTIAL');
        const missing = renderToStaticMarkup(createElement(ResourceIdentity, { value: fixture.resource }));
        expect(missing).toContain('未发布 / 待核实'); expect(missing).toContain('时间未知');
        const list = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ResourceTable, { rows: [value] })));
        expect(list).toContain('Pool A'); expect(list).toContain('授权更新时间'); expect(list).not.toContain('PRIVATE_NATIVE_ACCOUNT');
    });
    it('does not synthesize capacity or observation timestamps from query time', () => {
        const html = renderToStaticMarkup(createElement(SupplyCapacity, { value: { status: 'unknown', source: 'unavailable', included_remaining: null, observed_at: null, as_of: '2026-12-03T00:00:00Z', stale: true, unknown_reason: 'SOURCE_WORKER_HELD' } }));
        expect(html).toContain('待核实'); expect(html).toContain('SOURCE_WORKER_HELD'); expect(html).toContain('来源实际观测'); expect(html).toContain('时间未知'); expect(html).toContain('查询截至（非新探测）');
        expect(html).not.toContain('width:100%'); expect(html).not.toContain('aria-valuenow');
    });
    it('renders separate POST-source and GET-snapshot controls, with held source gate disabled', () => {
        fixture.context = context(false);
        const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ResourceDetail, { id: resourceId })));
        expect(html).toMatch(/<button[^>]*disabled=""[^>]*>请求来源新观测<\/button>/);
        expect(html).toContain('重读已存状态（不发新观测）'); expect(html).toContain('SOURCE_WORKER_HELD');
    });
});
