import { afterEach, describe, expect, it, vi } from 'vitest';
import { NativeSub2ApiClient } from './client.js';
import type { NativeClientConfig, NativeFetch } from './types.js';

// All credentials/PII below are explicit SYNTHETIC_TEST_ONLY markers. No real native calls.
const credential = (kind: string) => ({ apiKey: 'SYNTHETIC_TEST_ONLY_' + kind + '_NOT_A_SECRET', actor: 'synthetic-' + kind });
const config = (over: Partial<NativeClientConfig> = {}): NativeClientConfig => ({
    baseURL: 'https://native.example.invalid', profile: 'supply', grokUsageReadback: { enabled: true },
    capabilityScopes: ['native.supply.observation'], credentials: { admin: credential('ADMIN'), read: credential('READ') }, ...over,
});
const ok = (data: string) => new Response('{"code":0,"data":' + data + '}', { headers: { 'content-type': 'application/json' } });
const clients: NativeSub2ApiClient[] = [];
const client = (fetcher: NativeFetch, over: Partial<NativeClientConfig> = {}) => { const value = new NativeSub2ApiClient(config(over), fetcher); clients.push(value); return value; };
afterEach(() => { for (const value of clients.splice(0)) value.close(); });

describe('bounded Grok usage readback (injected HTTP only)', () => {
    it('uses the exact active GET with admin credentials and binds the requested ID', async () => {
        const fetcher = vi.fn<NativeFetch>(async () => ok('{"account_id":999,"source":"passive","grok_request_quota":{"remaining":1}}'));
        const result = await client(fetcher).readGrokUsage('9007199254740993');
        expect(result.data).toMatchObject({ requestedAccountId: '9007199254740993', source: 'native_http_observation', classification: 'upstream_snapshot_only', includedRemaining: null, entitlementVerified: false });
        expect(fetcher).toHaveBeenCalledTimes(1);
        const [url, init] = fetcher.mock.calls[0]!;
        expect(String(url)).toBe('https://native.example.invalid/api/v1/admin/accounts/9007199254740993/usage?source=active');
        expect(init).toMatchObject({ method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store' });
        expect(init?.body).toBeUndefined();
        expect(new Headers(init?.headers).get('x-api-key')).toBe(credential('ADMIN').apiKey);
        expect(JSON.stringify(result)).not.toContain('account_id');
    });

    it('uses only read credentials for the source-verifier profile', async () => {
        const fetcher = vi.fn<NativeFetch>(async () => ok('{}'));
        await client(fetcher, { profile: 'source-verifier', credentials: { read: credential('READ') } }).readGrokUsage('7');
        expect(fetcher).toHaveBeenCalledTimes(1);
        expect(String(fetcher.mock.calls[0]![0])).toBe('https://native.example.invalid/api/v1/admin/accounts/7/usage?source=active');
        expect(new Headers(fetcher.mock.calls[0]![1]?.headers).get('x-api-key')).toBe(credential('READ').apiKey);
    });

    it('preserves large native int64 and zero lexemes as strings without allowance inference', async () => {
        const result = await client(async () => ok('{"grok_request_quota":{"limit":9223372036854775807,"remaining":0,"reset_unix":9007199254740993},"grok_token_quota":{"limit":0,"remaining":9007199254740993},"grok_retry_after_seconds":0,"grok_last_status_code":429}')).readGrokUsage('7');
        expect(result.data?.snapshot).toEqual({ grok_request_quota: { limit: '9223372036854775807', remaining: '0', reset_unix: '9007199254740993' }, grok_token_quota: { limit: '0', remaining: '9007199254740993' }, grok_retry_after_seconds: '0', grok_last_status_code: '429' });
        expect(result.data?.includedRemaining).toBeNull(); expect(result.data?.entitlementVerified).toBe(false);
    });

    it('strips all nested extras, money, error text, PII and arbitrary entitlement hints', async () => {
        const result = await client(async () => ok(JSON.stringify({
            grok_request_quota: { remaining: 3, credentials: 'SYNTHETIC_TEST_ONLY_NESTED', price: 123.45 },
            grok_billing: { balance: 800, credentials: 'SYNTHETIC_TEST_ONLY_BILLING' }, credentials: { access_token: 'SYNTHETIC_TEST_ONLY_TOKEN' },
            error: 'SYNTHETIC_TEST_ONLY_ERROR', error_code: 'SYNTHETIC_TEST_ONLY_ERROR_CODE', email: 'synthetic@example.invalid', grok_local_usage: { cost: 999 },
            grok_free_token_limit: 500000, grok_entitlement_status: 'SYNTHETIC_TEST_ONLY_ARBITRARY_TEXT', includedRemaining: 123, entitlementVerified: true,
        }))).readGrokUsage('7');
        expect(result.data?.snapshot).toEqual({ grok_request_quota: { remaining: '3' },error_code:'unrecognized',upstream_error_present:true });
        expect(JSON.stringify(result)).not.toContain('SYNTHETIC_TEST_ONLY');
        const hint = await client(async () => ok('{"grok_entitlement_status":"forbidden","needs_reauth":true,"is_forbidden":false,"error_code":"unauthenticated"}')).readGrokUsage('7');
        expect(hint.data?.snapshot).toMatchObject({ needs_reauth: true, is_forbidden: false, error_code: 'unauthenticated' });
        expect(hint.data?.snapshot.grok_entitlement_status).toBe('forbidden'); expect(hint.data?.entitlementVerified).toBe(false);
    });

    it('makes zero fetches without opt-in or the exact capability', async () => {
        const fetcher = vi.fn<NativeFetch>(async () => ok('{}'));
        const { grokUsageReadback: _ignored, ...missing } = config();
        const without = new NativeSub2ApiClient(missing, fetcher); clients.push(without);
        expect((await without.readGrokUsage('7')).error?.code).toBe('disabled');
        expect((await client(fetcher, { grokUsageReadback: { enabled: false } }).readGrokUsage('7')).error?.code).toBe('disabled');
        for (const scopes of [[], ['native.supply.write'], ['native.supply.observation.extra']]) {
            expect((await client(fetcher, { capabilityScopes: scopes }).readGrokUsage('7')).error?.code).toBe('precondition');
        }
        expect(fetcher).not.toHaveBeenCalled();
    });

    it('makes zero fetches for every other profile including unspecified compatibility clients', async () => {
        const fetcher = vi.fn<NativeFetch>(async () => ok('{}'));
        for (const profile of ['bff', 'read', 'provision', 'credit', 'refund_control'] as const) {
            expect((await client(fetcher, { profile, credentials: {} }).readGrokUsage('7')).error?.code).toBe('precondition');
        }
        const { profile: _ignored, ...unprofiled } = config();
        const value = new NativeSub2ApiClient(unprofiled, fetcher); clients.push(value);
        expect((await value.readGrokUsage('7')).error?.code).toBe('precondition'); expect(fetcher).not.toHaveBeenCalled();
    });

    it('rejects malformed IDs and path/query injection before fetch', async () => {
        const fetcher = vi.fn<NativeFetch>(async () => ok('{}')), value = client(fetcher);
        for (const id of ['0', '-1', '1.5', '9223372036854775808', '../usage', '7?force=true', '7/usage', 'https://elsewhere.invalid']) {
            expect((await value.readGrokUsage(id)).error?.code).toBe('invalid_input');
        }
        expect(fetcher).not.toHaveBeenCalled();
    });

    it('returns redacted unknown outcomes for 401 and 429 without retry or token refresh', async () => {
        for (const status of [401, 429]) {
            const fetcher = vi.fn<NativeFetch>(async () => new Response('SYNTHETIC_TEST_ONLY_REMOTE_SECRET', { status }));
            const result = await client(fetcher).readGrokUsage('7');
            expect(result).toMatchObject({ effectState: 'unknown', error: { code: status === 401 ? 'unauthorized' : 'remote_rejected' } });
            expect(result.data).toBeUndefined(); expect(JSON.stringify(result)).not.toContain('SYNTHETIC_TEST_ONLY'); expect(fetcher).toHaveBeenCalledTimes(1);
        }
    });

    it('keeps transport and timeout failures unknown without automatic redispatch', async () => {
        const fetcher = vi.fn<NativeFetch>(async () => { throw Error('SYNTHETIC_TEST_ONLY_TRANSPORT'); });
        expect(await client(fetcher).readGrokUsage('7')).toMatchObject({ effectState: 'unknown', error: { code: 'transport' } });
        expect(fetcher).toHaveBeenCalledTimes(1);
        const stalled = vi.fn<NativeFetch>(() => new Promise(() => {}));
        expect(await client(stalled, { timeoutMs: 5 }).readGrokUsage('7')).toMatchObject({ effectState: 'unknown', error: { code: 'timeout' } });
        expect(stalled).toHaveBeenCalledTimes(1);
    });

    it('rejects fractional, negative, quoted and out-of-int64 numeric values', async () => {
        for (const lexeme of ['1.5', '-1', '9223372036854775808', '1e3', '"42"']) {
            const result = await client(async () => ok('{"grok_request_quota":{"remaining":' + lexeme + '}}')).readGrokUsage('7');
            expect(result).toMatchObject({ effectState: 'unknown', error: { code: 'invalid_response' } }); expect(result.data).toBeUndefined();
        }
        for (const key of ['grok_retry_after_seconds', 'grok_last_status_code']) {
            expect((await client(async () => ok('{"' + key + '":-1}')).readGrokUsage('7')).error?.code).toBe('invalid_response');
        }
    });

    it('rejects bad timestamps, unknown states and unbounded source text', async () => {
        for (const data of [{ updated_at: '2026-02-30T12:00:00Z' }, { grok_last_quota_probe_at: 'yesterday' }, { grok_token_quota: { reset_at: '2026-12-03' } }, { grok_quota_snapshot_state: 'fresh_verified' }, { source: 'SYNTHETIC_TEST_ONLY_SOURCE' }]) {
            const result = await client(async () => ok(JSON.stringify(data))).readGrokUsage('7');
            expect(result).toMatchObject({ effectState: 'unknown', error: { code: 'invalid_response' } }); expect(result.data).toBeUndefined();
        }
    });

    it('uses only known header/probe times, never updated_at or query time as freshness', async () => {
        const updated = '2026-12-03T01:00:00Z', headers = '2026-11-01T00:00:00Z', probe = '2026-11-02T00:00:00Z';
        for (const state of ['billing_observed', 'observed', 'no_headers', 'unknown_until_first_response']) {
            const plain = await client(async () => ok(JSON.stringify({ grok_quota_snapshot_state: state, updated_at: updated, grok_token_quota: { remaining: 9000 } }))).readGrokUsage('7');
            expect(plain.data?.sourceUpdatedAt).toBeUndefined(); expect(plain.data?.includedRemaining).toBeNull(); expect(plain.data?.entitlementVerified).toBe(false);
        }
        for (const data of [
            { grok_quota_snapshot_state: 'observed', grok_last_headers_seen_at: headers },
            { grok_quota_snapshot_state: 'billing_observed', grok_last_headers_seen_at: headers, grok_last_quota_probe_at: probe },
        ]) {
            const result = await client(async () => ok(JSON.stringify(data))).readGrokUsage('7');
            expect(result.data?.sourceUpdatedAt).toBe('grok_last_quota_probe_at' in data ? probe : headers);
            expect(result.data?.sourceUpdatedAtKind).toBe('grok_last_quota_probe_at' in data ? 'last_quota_probe_at' : 'last_headers_seen_at');
        }
    });
});
