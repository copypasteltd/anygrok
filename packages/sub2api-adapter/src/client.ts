import { z } from 'zod';
import {isIP} from 'node:net';
import type * as T from './types.js';
import { NativeHttpTransport } from './http.js';
import { grokUsageObservation, grokUsageSnapshotSchema } from './grok-usage.js';
import type { NativeGrokUsageObservation } from './grok-usage.js';
import { NativeBoundaryError, amountSchema, digest, failure, idSchema, nativeNumber, unixSecondsToRFC3339, validate } from './safety.js';
import { accountSchema, authSchema, capabilitiesSchema, consumerSchema, createdKeySchema, grokAuthSchema, grokTokenSchema, keySchema, pageSchema, usageSchema } from './schemas.js';
const name = z.string().min(1).max(100).regex(/^[^<>]+$/);
const marker = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_.:-]+$/);
const alias = z.string().email().max(254).transform(v => v.toLowerCase());
const group = z.enum(['official', 'market']);
const pageInput = z.object({ page: z.number().int().min(1).max(1000000).default(1), pageSize: z.number().int().min(1).max(1000).default(100) }).strict();
const ref = z.string().min(1).max(256);
const date = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/).refine(v => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v);
const ipPattern=z.string().max(80).refine(value=>isIP(value)!==0||/^([0-9]{1,3}[.]){3}[0-9]{1,3}[/](?:[0-9]|[12][0-9]|3[0-2])$/.test(value)&&isIP(value.split('/')[0]!)===4);
const ipAllowlist=z.array(ipPattern).max(32).refine(v=>new Set(v).size===v.length);
const keyInput = z.object({ name, group, supplier: z.boolean().optional(), quota: amountSchema.optional(), expiresInDays: z.number().int().min(1).max(3650).optional(),ipAllowlist:ipAllowlist.optional() }).strict();
const keyUpdate = z.object({ name: name.optional(), group: group.optional(), supplier: z.boolean().optional(), status: z.enum(['active', 'inactive']).optional(), quota: amountSchema.optional(),expiresAt:z.string().datetime({offset:true}).nullable().optional(),ipAllowlist:ipAllowlist.optional() }).strict().refine(v => v.name !== undefined || v.group !== undefined || v.status !== undefined || v.quota !== undefined||v.expiresAt!==undefined||v.ipAllowlist!==undefined);
type Session = {
    userId: string;
    accessToken: string;
    refreshToken?: string;
    version: number;
    invalid?: boolean;
    expiresAt?: string;
};
function withoutData<U>(value: T.RemoteOutcome<unknown>): T.RemoteOutcome<U> { return { effectState: value.effectState, ...(value.error ? { error: value.error } : {}), ...(value.evidenceRef ? { evidenceRef: value.evidenceRef } : {}) }; }
/** Server-only; no token/password fields appear in public results, exceptions or logs. */
export class NativeSub2ApiClient implements T.NativeSub2Api {
    #http: NativeHttpTransport;
    #config: T.NativeClientConfig;
    #sessions = new Map<string, Session>();
    #refreshFlights = new Map<string, Promise<T.RemoteOutcome<T.UserSession>>>();
    #grokSecrets = new Map<string, {
        credentials: Record<string, string>;
        expiresAt: string;
    }>();
    #grokClaims = new Map<string, {
        operationId: string;
        idempotencyKey: string;
        actor: string;
        fingerprint: string;
    }>();
    #keySecrets = new Map<string, {value:string;expiresAt:number}>();
    #timer: ReturnType<typeof setInterval>;
    #closed=false;
    #delivered = new Set<string>();
    constructor(config: T.NativeClientConfig, fetcher?: T.NativeFetch) {
        this.#config = { ...config, ...(config.grokUsageReadback ? { grokUsageReadback: Object.freeze({ ...config.grokUsageReadback }) } : {}), ...(config.capabilityScopes ? { capabilityScopes: Object.freeze([...config.capabilityScopes]) } : {}), ...(config.groups ? { groups: Object.freeze({ ...config.groups }) } : {}), ...(config.quarantine ? { quarantine: Object.freeze({ ...config.quarantine }) } : {}), ...(config.grok ? { grok: Object.freeze({ ...config.grok, authorizationOrigins: [...config.grok.authorizationOrigins] }) } : {}) };
        this.#http = new NativeHttpTransport(config, fetcher);
        const ttl=config.secretTTLms??300000;
        if(!Number.isSafeInteger(ttl)||ttl<1||ttl>3600000) throw new Error('Native secret TTL rejected');
        this.#timer=setInterval(()=>this.cleanupExpiredSecrets(),Math.min(ttl,1000));this.#timer.unref();
    }
    async #guard<U>(work: () => Promise<T.RemoteOutcome<U>>): Promise<T.RemoteOutcome<U>> { try {
        if(this.#closed) return failure('disabled');
        this.cleanupExpiredSecrets();
        return await work();
    }
    catch (e) {
        return failure(e instanceof NativeBoundaryError ? e.code : 'invalid_input');
    } }
    #groups(names: Array<'official' | 'market'>, supplier = false): string[] {
        const cfg = this.#config.groups;
        if (cfg?.standardGroupsVerified !== true || cfg.restrictPublicGroups !== true || cfg.noUngroupedKeys !== true || cfg.noCrossGroupFallback !== true || cfg.supplierOfficialOnly !== true || typeof cfg.evidenceRef !== 'string' || !cfg.evidenceRef)
            throw new NativeBoundaryError('precondition');
        const ids = [cfg.official, cfg.market, cfg.quarantine].map(v => validate(idSchema, v));
        if (new Set(ids).size !== 3 || !names.length || new Set(names).size !== names.length || supplier && names.some(v => v !== 'official'))
            throw new NativeBoundaryError('precondition');
        return names.map(n => validate(idSchema, cfg[n]));
    }
    #quarantine(): string {
        this.#groups(['official']);
        const q = this.#config.quarantine;
        if (q?.verified !== 'passed' || typeof q.evidenceRef !== 'string' || !q.evidenceRef || q.saasMode !== true || q.ungroupedIsolation !== true || q.allEntrypointsGroupBound !== true || q.noSubscriptionOrComposite !== true || q.quarantineExclusive !== true || q.noConsumerQuarantineAccess !== true)
            throw new NativeBoundaryError('precondition');
        return this.#config.groups!.quarantine;
    }
    #session(sessionRef: string): Session { validate(ref, sessionRef); const s = this.#sessions.get(sessionRef); if (!s || s.invalid)
        throw new NativeBoundaryError('precondition'); return s; }
    #user(s: Session): {
        accessToken: string;
        actor: string;
    } { return { accessToken: s.accessToken, actor: 'user:' + s.userId }; }
    #page(input: T.PageInput = {}): URLSearchParams { const p = validate(pageInput, input); return new URLSearchParams({ page: String(p.page), page_size: String(p.pageSize), sort_by: 'created_at', sort_order: 'asc' }); }
    createConsumer(input: T.CreateConsumerInput, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.Consumer>> {
        return this.#guard(async () => {
            const p = validate(z.object({ alias, password: z.string().min(20).max(256), marker, groups: z.array(group).min(1).max(2), supplier: z.boolean().optional(), concurrency: z.number().int().min(1).max(1000).optional(), rpmLimit: z.number().int().min(1).max(100000).optional() }).strict(), input);
            const groups = this.#groups(p.groups, p.supplier);
            const result = await this.#http.request('admin', 'POST', '/api/v1/admin/users', consumerSchema, { operation, body: { email: p.alias, password: p.password, username: p.marker, notes: 'anygrok:' + p.marker, role: 'user', balance: nativeNumber('0'), allowed_groups: groups.map(nativeNumber), restrict_public_groups: true, concurrency: p.concurrency ?? 1, rpm_limit: p.rpmLimit ?? 5 } });
            if (result.data && (result.data.email.toLowerCase() !== p.alias || result.data.balance !== '0' || !result.data.restrictPublicGroups || !sameSet(result.data.allowedGroups, groups)))
                return failure('invalid_response', 'unknown');
            return result;
        });
    }
    getConsumer(id: string): Promise<T.RemoteOutcome<T.Consumer>> {
        return this.#guard(async () => {
            validate(idSchema, id);
            const r = await this.#http.request('read', 'GET', '/api/v1/admin/users/' + id, consumerSchema);
            return r.data?.id !== undefined && r.data.id !== id ? failure('invalid_response') : r;
        });
    }
    findConsumerByAlias(value: string): Promise<T.RemoteOutcome<T.AliasLookup>> {
        return this.#guard(async () => {
            const email = validate(alias, value);
            const max = validate(z.number().int().min(1).max(1000), this.#config.maxAliasPages ?? 20);
            const matches: T.Consumer[] = [];
            let last: string | undefined;
            for (let page = 1; page <= max; page++) {
                const query = this.#page({ page });
                query.set('search', email);
                const r = await this.#http.request('read', 'GET', '/api/v1/admin/users', pageSchema(consumerSchema), { query });
                if (!r.data)
                    return { ...r, data: { coverage: 'partial', ambiguous: matches.length > 1 } };
                if (r.data.page !== String(page))
                    return failure('invalid_response');
                last = r.evidenceRef;
                matches.push(...r.data.items.filter(v => v.email.toLowerCase() === email));
                if (BigInt(r.data.page) >= BigInt(r.data.pages))
                    return { effectState: 'none', ...(last ? { evidenceRef: last } : {}), data: { coverage: 'complete', ambiguous: matches.length > 1, ...(matches.length === 1 ? { consumer: matches[0]! } : {}) } };
            }
            return { effectState: 'none', ...(last ? { evidenceRef: last } : {}), data: { coverage: 'partial', ambiguous: matches.length > 1 } };
        });
    }
    loginUser(input: T.LoginUserInput, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.UserSession>> {
        return this.#guard(async () => {
            const p = validate(z.object({ alias, password: z.string().min(1).max(256), userId: idSchema }).strict(), input);
            const r = await this.#http.request('user', 'POST', '/api/v1/auth/login', authSchema, { operation, body: { email: p.alias, password: p.password }, user: { actor: 'user:' + p.userId } });
            return this.#saveSession(r, p.userId, 'session_' + digest(operation.operationId).slice(0, 32));
        });
    }
    #saveSession(r: T.RemoteOutcome<z.output<typeof authSchema>>, userId: string, sessionRef: string): T.RemoteOutcome<T.UserSession> {
        if (!r.data)
            return withoutData<T.UserSession>(r);
        if (r.data.user.id !== userId)
            return failure('invalid_response', 'unknown');
        let expiresAt: string | undefined;
        if (r.data.expires_in) {
            try {
                expiresAt = unixSecondsToRFC3339((BigInt(Math.floor(Date.now() / 1000)) + BigInt(r.data.expires_in)).toString());
            }
            catch {
                return failure('invalid_response', 'unknown');
            }
        }
        const prior = this.#sessions.get(sessionRef);
        if (!prior)
            this.#sessions.set(sessionRef, { userId, accessToken: r.data.access_token, version: 0, ...(r.data.refresh_token ? { refreshToken: r.data.refresh_token } : {}), ...(expiresAt ? { expiresAt } : {}) });
        return { effectState: r.effectState, ...(r.evidenceRef ? { evidenceRef: r.evidenceRef } : {}), data: { sessionRef, userId, ...(expiresAt ? { expiresAt } : {}) } };
    }
    refreshUser(sessionRef: string, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.UserSession>> {
        const flight = this.#refreshFlights.get(sessionRef);
        if (flight)
            return flight;
        const work = this.#guard(async () => {
            const s = this.#session(sessionRef);
            if (!s.refreshToken)
                return failure<T.UserSession>('precondition');
            const r = await this.#http.request('user', 'POST', '/api/v1/auth/refresh', authSchema, { operation, body: { refresh_token: s.refreshToken }, user: { actor: 'user:' + s.userId } });
            if (!r.data) {
                if (r.effectState === 'unknown')
                    s.invalid = true;
                return withoutData<T.UserSession>(r);
            }
            if (r.data.user.id !== s.userId) {
                s.invalid = true;
                return failure<T.UserSession>('invalid_response', 'unknown');
            }
            this.#sessions.delete(sessionRef);
            const result = this.#saveSession(r, s.userId, sessionRef);
            const updated = this.#sessions.get(sessionRef);
            if (updated)
                updated.version = s.version + 1;
            return result;
        });
        this.#refreshFlights.set(sessionRef, work);
        void work.finally(() => this.#refreshFlights.delete(sessionRef));
        return work;
    }
    listKeys(sessionRef: string, page: T.PageInput = {}): Promise<T.RemoteOutcome<T.NativePage<T.NativeKey>>> {
        return this.#guard(async () => {
            const query = this.#page(page);
            let s = this.#session(sessionRef);
            let r = await this.#http.request('user', 'GET', '/api/v1/keys', pageSchema(keySchema), { query, user: this.#user(s) });
            if (r.error?.code === 'unauthorized' && s.refreshToken) {
                const operation = { operationId: 'read-refresh:' + sessionRef + ':' + s.version, idempotencyKey: 'read-refresh:' + sessionRef + ':' + s.version, actor: 'user:' + s.userId };
                const refresh = await this.refreshUser(sessionRef, operation);
                if (!refresh.data)
                    return failure('unauthorized');
                s = this.#session(sessionRef);
                r = await this.#http.request('user', 'GET', '/api/v1/keys', pageSchema(keySchema), { query, user: this.#user(s) });
            }
            if (r.data?.items.some(k => k.userId !== s.userId))
                return failure('invalid_response');
            return r;
        });
    }
    createKey(sessionRef: string, input: T.KeyInput, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.CreatedNativeKey>> {
        return this.#guard(async () => {
            const p = validate(keyInput, input);
            if(this.#config.profile&&((p.expiresInDays!==undefined&&!this.#config.capabilityScopes?.includes('native.key.expiry'))||(p.ipAllowlist!==undefined&&!this.#config.capabilityScopes?.includes('native.key.ip_allowlist'))))return failure('precondition');
            const s = this.#session(sessionRef);
            const gid = this.#groups([p.group], p.supplier)[0]!;
            const r = await this.#http.request('user', 'POST', '/api/v1/keys', createdKeySchema, { operation, user: this.#user(s), body: { name: p.name, group_id: nativeNumber(gid), ...(p.quota ? { quota: nativeNumber(p.quota) } : {}), ...(p.expiresInDays ? { expires_in_days: p.expiresInDays } : {}),...(p.ipAllowlist!==undefined?{ip_whitelist:p.ipAllowlist}:{}) } });
            if (!r.data)
                return withoutData<T.CreatedNativeKey>(r);
            if (r.data.user_id !== s.userId || r.data.group_id !== gid)
                return failure('invalid_response', 'unknown');
            const keyRef = 'key_' + digest(operation.operationId).slice(0, 32);
            if (!this.#delivered.has(keyRef))
                this.#keySecrets.set(keyRef, {value:r.data.key,expiresAt:(this.#config.now?.()??Date.now())+(this.#config.secretTTLms??300000)});
            return { effectState: r.effectState, ...(r.evidenceRef ? { evidenceRef: r.evidenceRef } : {}), data: { id: r.data.id, userId: r.data.user_id, name: r.data.name, status: r.data.status, groupId: r.data.group_id, prefix: r.data.key.slice(0, 7) + '…', keyRef, demoKey: false } };
        });
    }
    /** Call only inside the server's separately authorized one-time delivery flow. */
    takeKeySecret(keyRef: string): string | undefined { this.cleanupExpiredSecrets(); const secret = this.#keySecrets.get(keyRef); this.#keySecrets.delete(keyRef); if (secret) this.#delivered.add(keyRef); return secret?.value; }
    discardKeySecret(keyRef:string):void { this.#keySecrets.delete(keyRef); this.#delivered.add(keyRef); }
    cleanupExpiredSecrets():void { const now=this.#config.now?.()??Date.now(); for(const [ref,value] of this.#keySecrets) if(value.expiresAt<=now) this.#keySecrets.delete(ref); for(const [ref,value] of this.#grokSecrets) if(Date.parse(value.expiresAt)<=now) this.#grokSecrets.delete(ref); for(const [ref,value] of this.#sessions) if(value.expiresAt&&Date.parse(value.expiresAt)<=now) this.#sessions.delete(ref); }
    /** These handles never cross into the domain aggregate. Used only with encrypted worker secret storage. */
    takeGrokCredential(ref:string):string|undefined { this.cleanupExpiredSecrets();const secret=this.#grokSecrets.get(ref);this.#grokSecrets.delete(ref);return secret?JSON.stringify(secret):undefined; }
    restoreGrokCredential(ref:string,encryptedStoreValue:string):void { const value=z.object({credentials:z.record(z.string(),z.string()),expiresAt:z.string().datetime({offset:true})}).strict().parse(JSON.parse(encryptedStoreValue));if(this.#closed||Date.parse(value.expiresAt)<=(this.#config.now?.()??Date.now()))throw new Error('Expired native credential');this.#grokSecrets.set(ref,value); }
    updateKey(sessionRef: string, id: string, input: T.KeyUpdateInput, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.NativeKey>> {
        return this.#guard(async () => {
            validate(idSchema, id);
            const p = validate(keyUpdate, input);
            if(this.#config.profile&&((p.expiresAt!==undefined&&!this.#config.capabilityScopes?.includes('native.key.expiry'))||(p.ipAllowlist!==undefined&&!this.#config.capabilityScopes?.includes('native.key.ip_allowlist'))))return failure('precondition');
            const s = this.#session(sessionRef);
            this.#groups(['official']);
            const gid = p.group ? this.#groups([p.group], p.supplier)[0] : undefined;
            const r = await this.#http.request('user', 'PUT', '/api/v1/keys/' + id, keySchema, { operation, user: this.#user(s), body: { ...(p.name ? { name: p.name } : {}), ...(gid ? { group_id: nativeNumber(gid) } : {}), ...(p.status ? { status: p.status } : {}), ...(p.quota ? { quota: nativeNumber(p.quota) } : {}),...(p.expiresAt!==undefined?{expires_at:p.expiresAt??''}:{}),...(p.ipAllowlist!==undefined?{ip_whitelist:p.ipAllowlist}:{}) } });
            if (r.data && (r.data.id !== id || r.data.userId !== s.userId || (gid && r.data.groupId !== gid)))
                return failure('invalid_response', 'unknown');
            return r;
        });
    }
    revokeKey(sessionRef: string, id: string, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.NativeKey>> { return this.updateKey(sessionRef, id, { status: 'inactive' }, operation); }
    addBalance(input: T.BalanceInput, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.Consumer>> { return this.#balance(input, 'add', operation); }
    subtractBalance(input: T.BalanceInput, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.Consumer>> { return this.#balance(input, 'subtract', operation); }
    #balance(input: T.BalanceInput, kind: 'add' | 'subtract', operation: T.WriteOperation): Promise<T.RemoteOutcome<T.Consumer>> {
        return this.#guard(async () => {
            const p = validate(z.object({ userId: idSchema, amount: amountSchema, notes: marker }).strict(), input);
            const r = await this.#http.request('billing', 'POST', '/api/v1/admin/users/' + p.userId + '/balance', consumerSchema, { operation, body: { balance: nativeNumber(p.amount), operation: kind, notes: p.notes } });
            if (r.data?.id !== undefined && r.data.id !== p.userId)
                return failure('invalid_response', 'unknown');
            return r;
        });
    }
    async queryCreditOperation(_operationId: string): Promise<T.RemoteOutcome<{
        supported: false;
    }>> { return { ...failure('unsupported'), data: { supported: false } }; }
    listUsagePage(input: T.UsageQuery): Promise<T.RemoteOutcome<T.NativePage<T.UsageObservation>>> {
        return this.#guard(async () => {
            const p = validate(z.object({ page: pageInput.shape.page.optional(), pageSize: pageInput.shape.pageSize.optional(), userId: idSchema.optional(), apiKeyId: idSchema.optional(), accountId: idSchema.optional(), requestId: z.string().max(256).optional(), startDate: date, endDate: date, timezone: z.string().min(1).max(100), sortOrder: z.enum(['asc', 'desc']).optional() }).strict(), input);
            new Intl.DateTimeFormat('en-US', { timeZone: p.timezone });
            if (p.startDate > p.endDate)
                throw new NativeBoundaryError('invalid_input');
            const query = this.#page({ ...(p.page ? { page: p.page } : {}), ...(p.pageSize ? { pageSize: p.pageSize } : {}) });
            query.set('sort_order', p.sortOrder ?? 'asc');
            for (const [key, value] of Object.entries({ user_id: p.userId, api_key_id: p.apiKeyId, account_id: p.accountId, request_id: p.requestId, start_date: p.startDate, end_date: p.endDate, timezone: p.timezone }))
                if (value !== undefined)
                    query.set(key, value);
            return this.#http.request('read', 'GET', '/api/v1/admin/usage', pageSchema(usageSchema), { query });
        });
    }
    #grokConfig(): NonNullable<T.NativeClientConfig['grok']> { const g = this.#config.grok; if (!g)
        throw new NativeBoundaryError('precondition'); const u = new URL(g.redirectURI); if (u.protocol !== 'https:' || u.username || u.password || u.hash)
        throw new NativeBoundaryError('precondition'); if (g.proxyId)
        validate(idSchema, g.proxyId); return g; }
    generateGrokAuthUrl(operation: T.WriteOperation): Promise<T.RemoteOutcome<T.GrokAuthorization>> {
        return this.#guard(async () => {
            const g = this.#grokConfig();
            const r = await this.#http.request('admin', 'POST', '/api/v1/admin/grok/oauth/auth-url', grokAuthSchema, { operation, body: { redirect_uri: g.redirectURI, ...(g.proxyId ? { proxy_id: nativeNumber(g.proxyId) } : {}) } });
            if (!r.data)
                return withoutData<T.GrokAuthorization>(r);
            const u = new URL(r.data.auth_url);
            if (u.protocol !== 'https:' || u.username || u.password || !g.authorizationOrigins.includes(u.origin))
                return failure('invalid_response', 'unknown');
            return { effectState: r.effectState, ...(r.evidenceRef ? { evidenceRef: r.evidenceRef } : {}), data: { authUrl: r.data.auth_url, sessionId: r.data.session_id, state: r.data.state } };
        });
    }
    exchangeGrokCode(input: T.GrokExchangeInput, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.GrokCredentialHandle>> {
        return this.#guard(async () => {
            const p = validate(z.object({ sessionId: ref, code: z.string().min(1).max(8192).refine(v => !v.includes('://')), state: z.string().min(1).max(4096) }).strict(), input);
            const g = this.#grokConfig();
            const r = await this.#http.request('admin', 'POST', '/api/v1/admin/grok/oauth/exchange-code', grokTokenSchema, { operation, body: { session_id: p.sessionId, code: p.code, state: p.state, redirect_uri: g.redirectURI, ...(g.proxyId ? { proxy_id: nativeNumber(g.proxyId) } : {}) } });
            if (!r.data)
                return withoutData<T.GrokCredentialHandle>(r);
            let expiresAt: string;
            try {
                expiresAt = unixSecondsToRFC3339(r.data.expires_at);
            }
            catch {
                return failure('invalid_response', 'unknown');
            }
            const credentials: Record<string, string> = { access_token: r.data.access_token, expires_at: expiresAt };
            for (const key of ['refresh_token', 'id_token', 'token_type', 'client_id', 'scope', 'email', 'sub', 'team_id', 'subscription_tier', 'entitlement_status'] as const)
                if (r.data[key])
                    credentials[key] = r.data[key]!;
            // Pinned native BuildAccountCredentials constant; never supplied by end users.
            credentials.base_url = 'https://cli-chat-proxy.grok.com/v1';
            const credentialRef = 'grok_' + digest(operation.operationId).slice(0, 32);
            this.#grokSecrets.set(credentialRef, { credentials, expiresAt });
            return { effectState: r.effectState, ...(r.evidenceRef ? { evidenceRef: r.evidenceRef } : {}), data: { credentialRef, expiresAt, ...(r.data.sub ? { subject: r.data.sub } : {}), ...(r.data.team_id ? { teamId: r.data.team_id } : {}) } };
        });
    }
    createQuarantinedAccount(input: T.QuarantinedAccountInput, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.AccountObservation>> {
        return this.#guard(async () => {
            const p = validate(z.object({ name, credentialRef: ref, concurrency: z.number().int().min(1).max(1000).optional(), priority: z.number().int().min(1).max(1000).optional() }).strict(), input);
            const q = this.#quarantine();
            const g = this.#grokConfig();
            const frozenOperation = validate(z.object({ operationId: marker, idempotencyKey: marker, actor: z.string().min(1).max(200).regex(/^[A-Za-z0-9_.:@-]+$/) }).strict(), operation);
            const fingerprint = digest(JSON.stringify({ operation: frozenOperation, input: p, quarantine: q, proxyId: g.proxyId ?? null }));
            const prior = this.#grokClaims.get(p.credentialRef);
            if (prior)
                return failure(prior.fingerprint === fingerprint ? 'dispatch_store' : 'operation_conflict', 'unknown');
            const secret = this.#grokSecrets.get(p.credentialRef);
            if (!secret || Date.parse(secret.expiresAt) <= Date.now())
                throw new NativeBoundaryError('precondition');
            // Reserve the credential resource synchronously BEFORE the first await. Unknown consumes it too.
            this.#grokClaims.set(p.credentialRef, Object.freeze({ ...frozenOperation, fingerprint }));
            const store = this.#config.dispatchStore;
            if (!store)
                return failure('precondition');
            try {
                const resourceKey = 'grok-credential:' + digest(p.credentialRef);
                const reserved = await store.reserve(Object.freeze({ operationId: resourceKey, idempotencyKey: resourceKey, actor: frozenOperation.actor, fingerprint }));
                if (reserved !== 'reserved')
                    return failure(reserved === 'conflict' ? 'operation_conflict' : 'dispatch_store', 'unknown');
            }
            catch {
                return failure('dispatch_store', 'unknown');
            }
            const r = await this.#http.request('admin', 'POST', '/api/v1/admin/accounts', accountSchema, { operation: frozenOperation, body: { name: p.name, platform: 'grok', type: 'oauth', credentials: secret.credentials, group_ids: [nativeNumber(q)], concurrency: p.concurrency ?? 1, priority: p.priority ?? 1, ...(g.proxyId ? { proxy_id: nativeNumber(g.proxyId) } : {}) } });
            if (r.data && (r.data.platform !== 'grok' || r.data.type !== 'oauth' || !sameSet(r.data.groupIds, [q])))
                return failure('invalid_response', 'unknown');
            if (r.data)
                this.#grokSecrets.delete(p.credentialRef);
            // Native creation is active/schedulable=true. Caller MUST separately dispatch false + readback;
            // isolation from the first ungrouped instant is the explicit precondition above, not this DTO.
            return r;
        });
    }
    setSchedulable(id: string, value: boolean, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.AccountObservation>> {
        return this.#guard(async () => {
            validate(idSchema, id);
            validate(z.boolean(), value);
            if (value)
                this.#quarantine();
            const r = await this.#http.request('admin', 'POST', '/api/v1/admin/accounts/' + id + '/schedulable', accountSchema, { operation, body: { schedulable: value } });
            return r.data && (r.data.id !== id || r.data.schedulable !== value) ? failure('invalid_response', 'unknown') : r;
        });
    }
    configureAccount(id:string,input:{groupIds:string[];concurrencyLimit:number},operation:T.WriteOperation):Promise<T.RemoteOutcome<T.AccountObservation>> {
        return this.#guard(async()=>{validate(idSchema,id);const value=validate(z.object({groupIds:z.array(idSchema).length(1),concurrencyLimit:z.number().int().min(1).max(1000)}).strict(),input);this.#quarantine();
            if(value.groupIds[0]!==this.#config.groups?.market&&value.groupIds[0]!==this.#config.groups?.quarantine)throw new NativeBoundaryError('precondition');
            const result=await this.#http.request('admin','PUT','/api/v1/admin/accounts/'+id,accountSchema,{operation,body:{group_ids:value.groupIds.map(nativeNumber),concurrency:value.concurrencyLimit}});
            if(result.data&&(result.data.id!==id||!sameSet(result.data.groupIds,value.groupIds)))return failure('invalid_response','unknown');return result;});
    }
    readGrokUsage(id: string): Promise<T.RemoteOutcome<NativeGrokUsageObservation>> {
        return this.#guard(async () => {
            if (this.#config.grokUsageReadback?.enabled !== true) return failure('disabled');
            if (!this.#config.capabilityScopes?.includes('native.supply.observation') || (this.#config.profile !== 'supply' && this.#config.profile !== 'source-verifier')) return failure('precondition');
            validate(idSchema, id);
            const result = await this.#http.request(this.#config.profile === 'source-verifier' ? 'read' : 'admin', 'GET', '/api/v1/admin/accounts/' + id + '/usage', grokUsageSnapshotSchema, { query: new URLSearchParams({ source: 'active' }) });
            return result.data ? { ...result, data: grokUsageObservation(id, result.data) } : withoutData<NativeGrokUsageObservation>(result);
        });
    }
    readAccount(id: string): Promise<T.RemoteOutcome<T.AccountObservation>> { return this.#guard(async () => { validate(idSchema, id); const r = await this.#http.request(this.#config.profile==='source-verifier'?'read':'admin', 'GET', '/api/v1/admin/accounts/' + id, accountSchema); return r.data && r.data.id !== id ? failure('invalid_response') : r; }); }
    listAccounts(page: T.PageInput = {}): Promise<T.RemoteOutcome<T.NativePage<T.AccountObservation>>> { return this.#guard(async () => this.#http.request('admin', 'GET', '/api/v1/admin/accounts', pageSchema(accountSchema), { query: this.#page(page) })); }
    stopConsumer(id:string,operation:T.WriteOperation):Promise<T.RemoteOutcome<T.Consumer>>{return this.#guard(async()=>{validate(idSchema,id);const result=await this.#http.request('admin','PUT','/api/v1/admin/users/'+id,consumerSchema,{operation,body:{status:'inactive'}});return result.data&&(result.data.id!==id||result.data.status!=='inactive')?failure('invalid_response','unknown'):result;});}
    configureUserGroups(input: T.UserGroupsInput, operation: T.WriteOperation): Promise<T.RemoteOutcome<T.Consumer>> {
        return this.#guard(async () => {
            const p = validate(z.object({ userId: idSchema, groups: z.array(group).min(1).max(2), supplier: z.boolean().optional() }).strict(), input);
            const groups = this.#groups(p.groups, p.supplier);
            const r = await this.#http.request('admin', 'PUT', '/api/v1/admin/users/' + p.userId, consumerSchema, { operation, body: { allowed_groups: groups.map(nativeNumber), restrict_public_groups: true } });
            return r.data && (r.data.id !== p.userId || !r.data.restrictPublicGroups || !sameSet(r.data.allowedGroups, groups)) ? failure('invalid_response', 'unknown') : r;
        });
    }
    getCapabilities(): Promise<T.RemoteOutcome<T.NativeCapabilities>> {
        return this.#guard(async () => {
            const r = await this.#http.request('admin', 'GET', '/api/v1/admin/grok/oauth/capabilities', capabilitiesSchema);
            return !r.data ? withoutData<T.NativeCapabilities>(r) : { effectState: 'none', ...(r.evidenceRef ? { evidenceRef: r.evidenceRef } : {}), data: { passwordAuthEnabled: r.data.password_auth_enabled, creditOperationQuery: 'unsupported', usageDebitReceipts: false, liveVerified: false } };
        });
    }
    /** Explicit lifecycle cleanup; no filesystem persistence. */
    clearSecrets(): void { this.#sessions.clear(); this.#grokSecrets.clear(); this.#keySecrets.clear(); }
    close():void { this.#closed=true;clearInterval(this.#timer);this.clearSecrets();this.#refreshFlights.clear();this.#http.close();this.#config={baseURL:this.#config.baseURL,profile:'read'}; }
}
function sameSet(a: string[], b: string[]): boolean { return a.length === b.length && new Set(a).size === a.length && a.every(v => b.includes(v)); }

