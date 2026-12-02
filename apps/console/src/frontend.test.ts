import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDate, formatDecimal, statePresentation } from '../../../packages/ui/src/format.js';
import { allowedAudience, isReady, queryKey, routes, safeReturnTo } from './access.js';
import { api, clearContext, write, ApiError } from './api.js';
const csrf = 'synthetic-csrf-token-00000000000000000000';
const context = { csrf_token: csrf, mode: 'demo', demo_allowed: true, audience: 'app', authenticated: false, capabilities: { native_model_gateway:false,live_payouts:false,auto_financial_post:false,auto_earning_release:false,live_payments: false, actions: { logout: {enabled:true}, deliverKeySecret:{enabled:true} } } };
afterEach(() => { clearContext(); vi.unstubAllGlobals(); });
describe('decimal and temporal wire formatting', () => {
    it('does not round decimal strings or large IDs through Number', () => { expect(formatDecimal('900719925474099312345678.123456789012')).toBe('900,719,925,474,099,312,345,678.123456789012'); expect(formatDecimal('-1234567.000100')).toBe('−1,234,567.000100'); });
    it('distinguishes unknown from explicit zero', () => { expect(formatDecimal(null)).toBe('待核实'); expect(formatDecimal(undefined)).toBe('待核实'); expect(formatDecimal('0')).toBe('0'); expect(formatDecimal('0.00')).toBe('0.00'); });
    it.each(['1e9', 'NaN', 'Infinity', '01', '-', '1.2.3'])('rejects malformed monetary wire %s', v => expect(formatDecimal(v)).toBe('待核实'));
    it('rejects ambiguous timestamps and accepts UTC source', () => { expect(formatDate('2026-12-02')).toBe('时间未知'); expect(formatDate(null)).toBe('时间未知'); expect(formatDate('2026-12-02T00:00:00Z')).toContain('08:00'); });
    it('fails closed for new financial states', () => { const state = statePresentation('provider_success_maybe'); expect(state.known).toBe(false); expect(state.tone).toBe('warning'); expect(state.label).toContain('待核实'); expect(statePresentation('result_unknown').label).not.toContain('失败'); });
});
describe('route and audience boundaries', () => {
    it.each(['https://evil.test/', '//evil.test', '/app?token=x', '/app/../ops', '/app/%2e%2e', 'javascript:alert(1)', '/ops'])('rejects unsafe app return %s', v => expect(safeReturnTo(v, 'app')).toBe('/app'));
    it('allows only same-audience safe deep links', () => { expect(safeReturnTo('/app/keys/abc', 'app')).toBe('/app/keys/abc'); expect(safeReturnTo('/ops/audit', 'ops')).toBe('/ops/audit'); expect(safeReturnTo('/app', 'ops')).toBe('/ops'); });
    it('requires correct audience and ready projection', () => { expect(allowedAudience('ops', 'app')).toBe(false); expect(allowedAudience('ops', 'ops')).toBe(true); expect(isReady('result_unknown')).toBe(false); expect(isReady('ready')).toBe(true); });
    it('isolates query cache by user, audience and subject scope', () => { expect(queryKey('app', 'A', 'consumer', '/balance')).not.toEqual(queryKey('app', 'A', 'supplier', '/balance')); expect(queryKey('app', 'A', 'consumer', '/balance')).not.toEqual(queryKey('ops', 'A', 'consumer', '/balance')); expect(queryKey('app', 'A', 'consumer', '/balance')).not.toEqual(queryKey('app', 'B', 'consumer', '/balance')); });
    it('registers requested consumer, supplier and ops route families', () => { for (const route of ['/app/models', '/app/keys', '/app/analytics', '/app/billing/top-up', '/app/supply/accounts/:resourceId/sharing', '/app/payouts/:payoutId', '/ops/refunds', '/ops/reconciliation', '/ops/audit'])
        expect(routes).toContain(route); });
});
describe('same-origin API transport', () => {
    it('includes credentials and CSRF and sends strong ETag with a caller-owned stable intent key', async () => {
        const calls: Array<[
            string,
            RequestInit | undefined
        ]> = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => { calls.push([url, options]); return new Response(JSON.stringify(url.endsWith('browser-context') ? context : { signed_out: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }));
        const key = 'intent_0000000000000000001';
        await write('/auth/logout', { reason_code: 'user_requested' }, { key, revision: '9007199254740993' });
        await write('/auth/logout', { reason_code: 'user_requested' }, { key, revision: '9007199254740993' });
        const headers = calls[1]?.[1]?.headers as Record<string, string>;
        expect(calls[1]?.[1]?.credentials).toBe('include');
        expect(headers['X-CSRF-Token']).toBe(csrf);
        expect(headers['If-Match']).toBe('"9007199254740993"');
        expect(headers['Idempotency-Key']).toBe(key);
        expect((calls[2]?.[1]?.headers as Record<string, string>)['Idempotency-Key']).toBe(key);
    });
    it('sends the contract reason for one-time secret delivery and never caches it', async () => {
        let last: RequestInit | undefined;
        vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => { last = options; return new Response(JSON.stringify(url.endsWith('browser-context') ? context : { key_ref_id: '00000000-0000-4000-8000-000000000001', secret: 'synthetic-key-canary-not-real', delivered_at: '2026-12-02T00:00:00Z' }), { status: 200 }); }));
        await write('/consumer/keys/00000000-0000-4000-8000-000000000001/secret-delivery', { reason_code: 'initial_delivery' }, { key: 'intent_0000000000000000001', stepUp: '00000000-0000-4000-8000-000000000002' });
        expect(JSON.parse(String(last?.body))).toEqual({ reason_code: 'initial_delivery' });
        expect(last?.cache).toBe('no-store');
        expect(last?.credentials).toBe('include');
    });
    it('does not retry unknown writes', async () => { const fetcher = vi.fn(async () => { throw new Error('disconnected'); }); vi.stubGlobal('fetch', fetcher); await expect(api('/synthetic-test', { method: 'POST' })).rejects.toMatchObject({ code: 'NETWORK_UNKNOWN', effect: 'unknown' }); expect(fetcher).toHaveBeenCalledTimes(1); });
    it('rejects foreign-origin transport paths', async () => { await expect(api('//evil.test')).rejects.toThrow('same-origin'); });
    it('does not render third-party HTML errors or mark them successful', async () => { vi.stubGlobal('fetch', vi.fn(async () => new Response('<script>secret</script>', { status: 503 }))); try {
        await api('/synthetic-test');
        throw new Error('unexpected success');
    }
    catch (e) {
        expect(e).toBeInstanceOf(ApiError);
        expect((e as Error).message).not.toContain('<script>');
    } });
});
