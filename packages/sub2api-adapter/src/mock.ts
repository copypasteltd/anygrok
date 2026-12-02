import type * as T from './types.js';
import { NativeSub2ApiClient } from './client.js';
import { MemorySingleDispatchStore, nativeNumber, parseNative, serializeNative } from './safety.js';
export const MOCK_NATIVE_ACTORS = Object.freeze({ admin: 'mock-admin', read: 'mock-read', billing: 'mock-billing' });
export function mockNativeConfig(): T.NativeClientConfig {
    return {
        baseURL: 'http://native.mock.invalid', operatorNetwork: { allowPrivateNetwork: true, allowInsecureHttp: true },
        credentials: { admin: { apiKey: 'FAKE_MOCK_ADMIN_NOT_A_SECRET', actor: MOCK_NATIVE_ACTORS.admin }, read: { apiKey: 'FAKE_MOCK_READ_NOT_A_SECRET', actor: MOCK_NATIVE_ACTORS.read }, billing: { apiKey: 'FAKE_MOCK_BILLING_NOT_A_SECRET', actor: MOCK_NATIVE_ACTORS.billing } },
        writeSafety: { enabled: true, observe_only: false, verified: 'passed', evidenceRef: 'mock-contract-only' }, dispatchStore: new MemorySingleDispatchStore(),
        groups: { official: '101', market: '201', quarantine: '301', standardGroupsVerified: true, restrictPublicGroups: true, noUngroupedKeys: true, noCrossGroupFallback: true, supplierOfficialOnly: true, evidenceRef: 'mock-groups-only' },
        quarantine: { verified: 'passed', evidenceRef: 'mock-isolation-only', saasMode: true, ungroupedIsolation: true, allEntrypointsGroupBound: true, noSubscriptionOrComposite: true, quarantineExclusive: true, noConsumerQuarantineAccess: true },
        grok: { redirectURI: 'https://anygrok.example.invalid/callback', authorizationOrigins: ['https://auth.example.invalid'] },
    };
}
export type MockNativeFailure = 'unauthorized' | 'unknown_before_apply' | 'unknown_after_apply';
type Row = Record<string, any>;
/** In-memory synthetic backend; it NEVER calls a network implementation. */
class MockBackend {
    users = new Map<string, Row>();
    keys = new Map<string, Row>();
    accounts = new Map<string, Row>();
    usage: Row[] = [];
    nextFailure: MockNativeFailure | undefined;
    calls: Array<{
        method: string;
        path: string;
    }> = [];
    counter = 1n;
    response(data: unknown, status = 200): Response { return new Response(serializeNative({ code: nativeNumber(status === 200 ? '0' : String(status)), data }), { status, headers: { 'content-type': 'application/json' } }); }
    id(): string { return (this.counter++).toString(); }
    page(items: Row[], url: URL): unknown { const p = Number(url.searchParams.get('page') ?? '1'), size = Number(url.searchParams.get('page_size') ?? '100'); return { items: items.slice((p - 1) * size, p * size), total: nativeNumber(String(items.length)), page: nativeNumber(String(p)), page_size: nativeNumber(String(size)), pages: nativeNumber(String(Math.max(1, Math.ceil(items.length / size)))) }; }
    value(v: any): string { return v?.value ?? String(v); }
    fetch: T.NativeFetch = async (input, init = {}) => {
        const url = new URL(String(input)), path = url.pathname, method = init.method ?? 'GET';
        this.calls.push({ method, path });
        const mode = this.nextFailure;
        this.nextFailure = undefined;
        if (mode === 'unauthorized')
            return this.response({}, 401);
        if (mode === 'unknown_before_apply')
            throw new Error('Synthetic transport failure.');
        const p = init.body ? parseNative(String(init.body)) as Row : {};
        let data: any;
        const id = path.split('/').at(-1)!;
        if (path === '/api/v1/admin/users' && method === 'POST') {
            const uid = this.id();
            data = { id: nativeNumber(uid), email: p.email, username: p.username, role: 'user', balance: nativeNumber('0'), status: 'active', allowed_groups: p.allowed_groups, restrict_public_groups: true };
            this.users.set(uid, data);
        }
        else if (path === '/api/v1/admin/users' && method === 'GET') {
            const search = url.searchParams.get('search') ?? '';
            data = this.page([...this.users.values()].filter(v => v.email.includes(search)), url);
        }
        else if (path.startsWith('/api/v1/admin/users/') && path.endsWith('/balance')) {
            const uid = path.split('/').at(-2)!;
            const user = this.users.get(uid);
            if (!user)
                return this.response({}, 404);
            const units = (value: string) => { const [a, b = ''] = value.split('.'); return BigInt(a!) * 100000000n + BigInt(b.padEnd(8, '0')); };
            let n = units(this.value(user.balance));
            const delta = units(this.value(p.balance));
            n = p.operation === 'add' ? n + delta : n - delta;
            if (n < 0n)
                return this.response({}, 400);
            user.balance = nativeNumber((n / 100000000n).toString() + '.' + (n % 100000000n).toString().padStart(8, '0'));
            data = user;
        }
        else if (path.startsWith('/api/v1/admin/users/')) {
            data = this.users.get(id);
            if (method === 'PUT' && data) {
                data.allowed_groups = p.allowed_groups;
                data.restrict_public_groups = p.restrict_public_groups;
            }
        }
        else if (path === '/api/v1/auth/login' || path === '/api/v1/auth/refresh') {
            let user = path.endsWith('/login') ? [...this.users.values()].find(v => v.email === p.email) : this.users.get(String(p.refresh_token).split(':').at(-1)!);
            if (!user)
                return this.response({}, 401);
            const uid = this.value(user.id);
            data = { access_token: 'FAKE_ACCESS:' + uid, refresh_token: 'FAKE_REFRESH:' + uid, token_type: 'Bearer', expires_in: nativeNumber('3600'), user: { id: user.id, role: 'user' } };
        }
        else if (path === '/api/v1/keys' || path.startsWith('/api/v1/keys/')) {
            const uid = new Headers(init.headers).get('Authorization')?.split(':').at(-1);
            if (!uid || !this.users.has(uid))
                return this.response({}, 401);
            if (method === 'GET')
                data = this.page([...this.keys.values()].filter(v => this.value(v.user_id) === uid), url);
            else if (method === 'POST') {
                const kid = this.id();
                data = { id: nativeNumber(kid), user_id: nativeNumber(uid), name: p.name, group_id: p.group_id, status: 'active', key: 'FAKE_DEMO_KEY_NOT_FOR_NETWORK_' + kid, quota: p.quota ?? nativeNumber('0'), quota_used: nativeNumber('0') };
                this.keys.set(kid, data);
            }
            else {
                data = this.keys.get(id);
                if (data && this.value(data.user_id) === uid)
                    Object.assign(data, p);
                else
                    return this.response({}, 404);
            }
        }
        else if (path === '/api/v1/admin/usage')
            data = this.page(this.usage, url);
        else if (path === '/api/v1/admin/grok/oauth/capabilities')
            data = { password_auth_enabled: false };
        else if (path === '/api/v1/admin/grok/oauth/auth-url')
            data = { auth_url: 'https://auth.example.invalid/authorize?mock=true', session_id: 'MOCK_SESSION', state: 'MOCK_STATE' };
        else if (path === '/api/v1/admin/grok/oauth/exchange-code')
            data = { access_token: 'FAKE_GROK_ACCESS_NOT_FOR_NETWORK', refresh_token: 'FAKE_GROK_REFRESH_NOT_FOR_NETWORK', expires_at: nativeNumber('4102444800'), expires_in: nativeNumber('3600'), sub: 'mock-subject' };
        else if (path === '/api/v1/admin/accounts' && method === 'POST') {
            const aid = this.id();
            data = { id: nativeNumber(aid), name: p.name, platform: 'grok', type: 'oauth', status: 'active', schedulable: true, group_ids: p.group_ids };
            this.accounts.set(aid, data);
        }
        else if (path === '/api/v1/admin/accounts')
            data = this.page([...this.accounts.values()], url);
        else if (path.endsWith('/schedulable')) {
            data = this.accounts.get(path.split('/').at(-2)!);
            if (data)
                data.schedulable = p.schedulable;
        }
        else if (path.startsWith('/api/v1/admin/accounts/'))
            data = this.accounts.get(id);
        if (mode === 'unknown_after_apply')
            throw new Error('Synthetic reply loss.');
        return data === undefined ? this.response({}, 404) : this.response(data);
    };
}
export class MockNativeSub2ApiClient extends NativeSub2ApiClient {
    #backend: MockBackend;
    constructor(config: Partial<T.NativeClientConfig> = {}) { const backend = new MockBackend(); super({ ...mockNativeConfig(), ...config }, backend.fetch); this.#backend = backend; }
    simulateNext(failure: MockNativeFailure): void { this.#backend.nextFailure = failure; }
    get requests(): ReadonlyArray<{
        method: string;
        path: string;
    }> { return this.#backend.calls.map(v => ({ ...v })); }
    override async createKey(sessionRef: string, input: T.KeyInput, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.CreatedNativeKey>> { const r = await super.createKey(sessionRef, input, operation); if (r.data)
        r.data.demoKey = true; return r; }
    seedUsage(rows: T.UsageObservation[]): void { this.#backend.usage = rows.map(v => ({ id: nativeNumber(v.id), user_id: nativeNumber(v.userId), api_key_id: nativeNumber(v.apiKeyId), account_id: v.accountId ? nativeNumber(v.accountId) : null, request_id: v.requestId, model: v.model, input_tokens: nativeNumber(v.inputTokens), output_tokens: nativeNumber(v.outputTokens), total_cost: nativeNumber(v.totalCost), actual_cost: nativeNumber(v.actualCost), created_at: v.createdAt, billing_type: nativeNumber(v.billingType) })); }
}

