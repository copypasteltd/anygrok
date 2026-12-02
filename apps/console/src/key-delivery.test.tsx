import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { actionCapability } from './capabilities';
import { ApiError, clearContext, type JsonRecord } from './api';
import { KeyDeliveryContent, Keys, claimKeyDeliveryOnce, keyDeliveryRequest, keyDeliverySelection } from './consumer';

const fixture = vi.hoisted(() => ({ context: {} as JsonRecord, key: {} as JsonRecord, operation: {} as JsonRecord, reads: [] as string[] }));
const assertion = vi.hoisted(() => vi.fn());
vi.mock('./passkeys', () => ({ assertPasskey: assertion }));
vi.mock('./session', () => ({
    audience: 'app', siteOrigin: '',
    useSession: () => ({ context: fixture.context, demo: false, can: (id: string) => actionCapability(fixture.context, id).enabled, reason: (id: string) => actionCapability(fixture.context, id).reason }),
    useCatalog: () => ({ data: { options: {} } }),
    useApi: (path: string) => { fixture.reads.push(path); return { data: path === '/me/provisioning' ? { status: 'ready' } : path.startsWith('/operations/') ? fixture.operation : { items: [fixture.key], page: { next_cursor: null, has_more: false, snapshot_at: '2026-12-03T00:00:00Z' } }, isSuccess: true, isPending: false, error: null, isFetching: false, refetch: vi.fn() }; }
}));
const keyId = '00000000-0000-4000-8000-000000000031', operationId = '00000000-0000-4000-8000-000000000032', stepUpId = '00000000-0000-4000-8000-000000000033';
const revision = '9007199254740993', csrf = 'synthetic-csrf-token-before-0000000000000000', rotatedCsrf = 'synthetic-csrf-token-rotated-000000000000000';
const selection = () => ({ id: keyId, revision });
const reason = { reason_code: 'initial_delivery' };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const delivered = () => ({ key_ref_id: keyId, secret: 'synthetic-key-canary-not-real', delivered_at: '2026-12-03T00:00:00Z' });
const accepted = () => ({ operation: { operation_id: operationId, kind: 'key_secret_delivery', status: 'result_unknown', effect_state: 'unknown', credit_state: null, manual_hold: true, handling_case_id: null, subject_type: 'key', subject_id: keyId, consumer_id: null, resource_id: null, binding_epoch: null, revision: '1', created_at: '2026-12-03T00:00:00Z', updated_at: '2026-12-03T00:00:00Z', status_url: '/api/v1/operations/' + operationId, result_ref: null, error: null, processing_disposition: 'normal' } });
function context(enabled = true, token = csrf) { return { csrf_token: token, mode: 'native', demo_allowed: false, audience: 'app', authenticated: true, capabilities: { native_model_gateway: false, live_payments: false, live_payouts: false, auto_financial_post: false, auto_earning_release: false, actions: { deliverKeySecret: { enabled }, beginStepUp: { enabled }, verifyStepUp: { enabled } } } }; }
function lifecycle() { return { active: () => true, verifying: vi.fn() }; }
/** Mock only the boundary: requests still use the real stepUpForIntent, write and api helpers. */
function transport(reply: unknown = delivered(), status = 200, rotate = false, loseReply = false) {
    let digest = '', rotated = false;
    const calls: { url: string; options?: RequestInit }[] = [];
    const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
        calls.push({ url, ...(options ? { options } : {}) });
        const body = options?.body ? JSON.parse(String(options.body)) as JsonRecord : {};
        if (url.endsWith('/browser-context')) return json(context(true, rotated ? rotatedCsrf : csrf));
        if (url.endsWith('/step-up/options')) { digest = String(body.intent_digest); return json({ ceremony_id: stepUpId, challenge: 'synthetic-challenge-12345', rp_id: 'app.test', allow_credential_ids: ['synthetic-credential'], user_verification: 'required', expires_at: '2099-01-01T00:00:00Z' }); }
        if (url.endsWith('/step-up/verify')) { rotated = rotate; return json({ step_up_id: stepUpId, action: 'deliverKeySecret', target_id: keyId, intent_digest: digest, expires_at: '2099-01-01T00:00:00Z', ...(rotate ? { csrf_token: rotatedCsrf } : {}) }); }
        if (url.endsWith('/secret-delivery')) { if (loseReply) throw new Error('synthetic disconnected reply'); return json(reply, status); }
        throw new Error('Unexpected synthetic fetch path');
    });
    vi.stubGlobal('fetch', fetcher);
    return { calls, fetcher };
}
function renderContent(props: Partial<Parameters<typeof KeyDeliveryContent>[0]> = {}) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    try { return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, {}, createElement(KeyDeliveryContent, { secret: '', operation: null, busy: false, claimed: true, error: null, claim: () => {}, close: () => {}, ...props })))); }
    finally { client.clear(); }
}
beforeEach(() => {
    clearContext(); fixture.context = context(); fixture.key = { key_ref_id: keyId, name: 'Synthetic fixture', state: 'active', revision, secret_delivery_available: true }; fixture.operation = accepted().operation; fixture.reads = [];
    assertion.mockReset(); assertion.mockResolvedValue({ ceremony_id: stepUpId, credential_id: 'synthetic-credential', client_data_json: 'synthetic-client', authenticator_data: 'synthetic-auth', signature: 'synthetic-signature', user_handle: null });
});
afterEach(() => { clearContext(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('one-time key delivery uses the current row and real transport', () => {
    it('copies only id and the exact string revision; malformed or numeric revisions stay disabled', () => {
        const selected = keyDeliverySelection(fixture.key)!;
        expect(selected).toEqual(selection()); fixture.key.revision = '9007199254740994'; expect(selected.revision).toBe(revision);
        expect(keyDeliveryRequest(selected)).toEqual({ path: '/consumer/keys/' + keyId + '/secret-delivery', body: reason, options: { revision, method: 'POST' } });
        expect(keyDeliverySelection({ key_ref_id: keyId, revision: '0' })).toEqual({ id: keyId, revision: '0' });
        for (const invalid of [undefined, null, 9007199254740992, '', '01', '-1', '1e3', ' 3 ']) expect(keyDeliverySelection({ key_ref_id: keyId, revision: invalid })).toBeNull();
        expect(keyDeliverySelection({ key_ref_id: '../other-key', revision })).toBeNull();
        fixture.key.revision = 3;
        const html = renderToStaticMarkup(createElement(MemoryRouter, {}, createElement(Keys)));
        expect(html).toMatch(/<button[^>]*disabled=""[^>]*>领取一次性 Key<[/]button>/);
    });
    it('sends exact If-Match and the identical reason body in native intent and the only delivery POST, using rotated CSRF', async () => {
        const { calls } = transport(delivered(), 200, true), fence = { current: false }, state = lifecycle();
        const result = await claimKeyDeliveryOnce(selection(), fence, state);
        expect(result).toEqual({ kind: 'secret', secret: delivered().secret }); expect(fence.current).toBe(true);
        const delivery = calls.filter(call => call.url.endsWith('/secret-delivery')); expect(delivery).toHaveLength(1);
        expect(delivery[0]?.options).toMatchObject({ method: 'POST', credentials: 'include', cache: 'no-store', body: JSON.stringify(reason), headers: { 'If-Match': '"' + revision + '"', 'X-Step-Up-Id': stepUpId, 'X-CSRF-Token': rotatedCsrf } });
        expect((delivery[0]?.options?.headers as Record<string, string>)['Idempotency-Key']).toBeTruthy();
        const expected = 'sha256:' + createHash('sha256').update(JSON.stringify({ body: reason, operationId: 'deliverKeySecret', params: { id: keyId } })).digest('hex');
        const optionsBody = JSON.parse(String(calls.find(call => call.url.endsWith('/step-up/options'))?.options?.body));
        expect(optionsBody).toMatchObject({ action: 'deliverKeySecret', target_id: keyId, intent_digest: expected });
        expect(calls.filter(call => call.url.endsWith('/browser-context'))).toHaveLength(2); expect(calls.some(call => call.url.includes('/demo'))).toBe(false); expect(assertion).toHaveBeenCalledTimes(1);
        expect(state.verifying).toHaveBeenNthCalledWith(1, true); expect(state.verifying).toHaveBeenLastCalledWith(false);
        const html = renderContent({ secret: result?.kind === 'secret' ? result.secret : '' }); expect(html).toContain(delivered().secret); expect(html).toContain('主动复制 Key');
    });
    it('fences concurrent clicks before verification and never sends a second POST after success', async () => {
        let release!: (value: JsonRecord) => void;
        assertion.mockImplementationOnce(() => new Promise<JsonRecord>(resolve => { release = resolve; }));
        const { calls } = transport(), fence = { current: false }, state = lifecycle();
        const first = claimKeyDeliveryOnce(selection(), fence, state);
        expect(await claimKeyDeliveryOnce(selection(), fence, state)).toBeNull();
        await vi.waitFor(() => expect(assertion).toHaveBeenCalledTimes(1));
        release({ ceremony_id: stepUpId, credential_id: 'synthetic-credential', client_data_json: 'synthetic-client', authenticator_data: 'synthetic-auth', signature: 'synthetic-signature', user_handle: null });
        expect((await first)?.kind).toBe('secret'); expect(await claimKeyDeliveryOnce(selection(), fence, state)).toBeNull();
        expect(calls.filter(call => call.url.endsWith('/secret-delivery'))).toHaveLength(1); expect(assertion).toHaveBeenCalledTimes(1);
    });
    it('treats 202 {operation} as no-secret uncertainty and renders the original operation progress without enabling re-claim', async () => {
        const { calls } = transport(accepted(), 202), fence = { current: false }, state = lifecycle();
        const result = await claimKeyDeliveryOnce(selection(), fence, state); expect(result).toEqual({ kind: 'pending', operation: accepted().operation }); expect(result).not.toHaveProperty('secret');
        const html = renderContent({ operation: result?.kind === 'pending' ? result.operation : null });
        expect(html).toContain(operationId); expect(html).toContain('重新查询原操作'); expect(html).toContain('本次回执不含明文'); expect(html).toContain('不是你已收到 Key 的凭证'); expect(html).toMatch(/<button[^>]*disabled=""[^>]*>领取本次明文<[/]button>/);
        expect(html).not.toContain('secret-value'); expect(html).not.toContain('主动复制 Key'); expect(html).not.toContain('BAD_RESPONSE'); expect(html).not.toContain('已妥善保存'); expect(fixture.reads).toContain('/operations/' + operationId);
        expect(await claimKeyDeliveryOnce(selection(), fence, state)).toBeNull(); expect(calls.filter(call => call.url.endsWith('/secret-delivery'))).toHaveLength(1);
    });
    it('keeps a lost reply permanently fenced and never schedules a resend or stores plaintext', async () => {
        const { calls } = transport(delivered(), 200, false, true), fence = { current: false }, state = lifecycle();
        const storage = { setItem: vi.fn(), getItem: vi.fn() }; vi.stubGlobal('localStorage', storage); vi.stubGlobal('sessionStorage', storage);
        await expect(claimKeyDeliveryOnce(selection(), fence, state)).rejects.toMatchObject({ code: 'NETWORK_UNKNOWN', effect: 'unknown' });
        vi.useFakeTimers(); await vi.runAllTimersAsync();
        expect(await claimKeyDeliveryOnce(selection(), fence, state)).toBeNull(); expect(calls.filter(call => call.url.endsWith('/secret-delivery'))).toHaveLength(1); expect(storage.setItem).not.toHaveBeenCalled();
        const html = renderContent({ error: new ApiError(0, 'NETWORK_UNKNOWN', '') }); expect(html).toContain('回执可能已丢失'); expect(html).toMatch(/<button[^>]*disabled=""[^>]*>领取本次明文<[/]button>/); expect(html).not.toContain('secret-value');
    });
    it('does not submit after close during step-up or expose a secret reply arriving after close', async () => {
        const first = transport(), cancelled = lifecycle(); cancelled.active = () => false;
        expect(await claimKeyDeliveryOnce(selection(), { current: false }, cancelled)).toBeNull(); expect(first.calls.some(call => call.url.endsWith('/secret-delivery'))).toBe(false);
        clearContext(); const second = transport(), state = lifecycle(); let active = true; state.active = () => active;
        const fetcher = second.fetcher.getMockImplementation()!; second.fetcher.mockImplementation(async (url, options) => { const response = await fetcher(url, options); if (url.endsWith('/secret-delivery')) active = false; return response; });
        expect(await claimKeyDeliveryOnce(selection(), { current: false }, state)).toBeNull(); expect(second.calls.filter(call => call.url.endsWith('/secret-delivery'))).toHaveLength(1);
    });

});
