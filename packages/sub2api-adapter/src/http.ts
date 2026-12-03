import { z } from 'zod';
import type { NativeClientConfig, NativeCredential, NativeFetch, RemoteOutcome, WriteOperation } from './types.js';
import { assertServer, digest, evidence, failure, fixedBaseURL, parseNative, serializeNative, validate } from './safety.js';
import { envelopeSchema } from './schemas.js';
type Domain = 'admin' | 'read' | 'billing' | 'user';
const token = z.string().min(1).max(32768).refine(v => !v.includes(String.fromCharCode(10)) && !v.includes(String.fromCharCode(13)));
const operationSchema = z.object({ operationId: z.string().min(1).max(128).regex(/^[A-Za-z0-9_.:-]+$/), idempotencyKey: z.string().min(1).max(128).regex(/^[A-Za-z0-9_.:/-]+$/), actor: z.string().min(1).max(200).regex(/^[A-Za-z0-9_.:@-]+$/) }).strict();
const allowed: Record<Domain, RegExp> = {
    admin: /^(?:POST [/]api[/]v1[/]admin[/](?:users|accounts|accounts[/][1-9][0-9]*[/]schedulable|grok[/]oauth[/](?:auth-url|exchange-code))|PUT [/]api[/]v1[/]admin[/](?:users|accounts)[/][1-9][0-9]*|GET [/]api[/]v1[/]admin[/](?:accounts(?:[/][1-9][0-9]*)?|grok[/]oauth[/]capabilities))$/,
    read: /^GET [/]api[/]v1[/]admin[/](?:users(?:[/][1-9][0-9]*)?|accounts(?:[/][1-9][0-9]*)?|usage)$/,
    billing: /^POST [/]api[/]v1[/]admin[/]users[/][1-9][0-9]*[/]balance$/,
    user: /^(?:POST [/]api[/]v1[/]auth[/](?:login|refresh)|(?:GET|POST) [/]api[/]v1[/]keys|PUT [/]api[/]v1[/]keys[/][1-9][0-9]*)$/,
};
const grokUsagePath = /^[/]api[/]v1[/]admin[/]accounts[/][1-9][0-9]{0,18}[/]usage$/;
/** Private transport: never exposes arbitrary URL/path/body forwarding. */
export class NativeHttpTransport {
    #base: URL;
    #credentials: Partial<Record<'admin' | 'read' | 'billing', NativeCredential>>;
    #timeout: number;
    #maxBytes: number;
    #fetch: NativeFetch;
    #local = new Map<string, string>();
    #config: NativeClientConfig;
    #closed = false;
    #generation = 0;
    constructor(config: NativeClientConfig, fetcher: NativeFetch = globalThis.fetch) {
        assertServer();
        const domains=config.profile==='bff'||config.profile==='read'||config.profile==='source-verifier'?['read']:(config.profile==='credit'||config.profile==='bonus_issue')?['billing']:config.profile==='refund_control'?['admin','read','billing','user']:['admin','read'];
        if(config.profile&&Object.keys(config.credentials??{}).some(key=>!domains.includes(key)))throw new Error('Credential profile rejected');
        if((config.bonusIssueCapture||config.bonusIssueBeforeDispatch)&&config.profile!=='bonus_issue')throw Error('Original bonus capture belongs only to bonus_issue profile');
        this.#base = fixedBaseURL(config.baseURL, config.operatorNetwork);
        this.#timeout = validate(z.number().int().min(1).max(120000), config.timeoutMs ?? 10000);
        this.#maxBytes = validate(z.number().int().min(128).max(16777216), config.maxResponseBytes ?? 1048576);
        this.#credentials = {};
        for (const name of ['admin', 'read', 'billing'] as const) {
            const credential = config.credentials?.[name];
            if (credential)
                this.#credentials[name] = Object.freeze({ apiKey: validate(token, credential.apiKey), actor: validate(operationSchema.shape.actor, credential.actor) });
        }
        this.#config = { ...config, ...(config.grokUsageReadback ? { grokUsageReadback: Object.freeze({ ...config.grokUsageReadback }) } : {}), ...(config.capabilityScopes ? { capabilityScopes: Object.freeze([...config.capabilityScopes]) } : {}), writeSafety: config.writeSafety ? Object.freeze({ ...config.writeSafety }) : undefined } as NativeClientConfig;
        this.#fetch = fetcher;
    }
    #profileAllows(domain: Domain, method: string, path: string): boolean {
        if (grokUsagePath.test(path)) return method === 'GET' && this.#config.grokUsageReadback?.enabled === true && this.#config.capabilityScopes?.includes('native.supply.observation') === true && (this.#config.profile === 'supply' && domain === 'admin' || this.#config.profile === 'source-verifier' && domain === 'read');
        switch (this.#config.profile) {
            case 'bff': return domain === 'read' || domain === 'user' && (method==='GET'||(path==='/api/v1/auth/login'||path==='/api/v1/auth/refresh')&&this.#config.capabilityScopes?.includes('native.user.delegate')===true||this.#config.capabilityScopes?.includes('native.key.write')===true&&this.#config.capabilityScopes?.includes('native.user.delegate')===true);
            case 'read': return domain === 'read' && method === 'GET' && !path.includes('/accounts');
            case 'source-verifier':return domain==='read'&&method==='GET'||domain==='user'&&(method==='GET'||path==='/api/v1/auth/login'||path==='/api/v1/auth/refresh');
            case 'bonus_issue':return domain==='billing'&&method==='POST'&&this.#config.capabilityScopes?.includes('native.bonus.issue')===true&&typeof this.#config.bonusIssueCapture==='function'&&/^[/]api[/]v1[/]admin[/]users[/][1-9][0-9]*[/]balance$/.test(path);
            case 'credit': return domain === 'billing' && method === 'POST' && /^[/]api[/]v1[/]admin[/]users[/][1-9][0-9]*[/]balance$/.test(path);
            case 'refund_control': return domain === 'read' && method === 'GET' && /^[/]api[/]v1[/]admin[/]users(?:[/][1-9][0-9]*)?$/.test(path) || domain === 'admin' && method === 'PUT' && /^[/]api[/]v1[/]admin[/]users[/][1-9][0-9]*$/.test(path) || domain === 'user' && (method === 'GET' && path === '/api/v1/keys' || method === 'PUT' && /^[/]api[/]v1[/]keys[/][1-9][0-9]*$/.test(path) || method === 'POST' && /^[/]api[/]v1[/]auth[/](?:login|refresh)$/.test(path)) || domain === 'billing' && method === 'POST' && /^[/]api[/]v1[/]admin[/]users[/][1-9][0-9]*[/]balance$/.test(path);
            case 'provision': return domain === 'read' && method === 'GET' && /^[/]api[/]v1[/]admin[/]users(?:[/][1-9][0-9]*)?$/.test(path) || domain === 'admin' && method === 'POST' && path === '/api/v1/admin/users';
            case 'supply': return domain === 'admin' && (!/^[/]api[/]v1[/]admin[/]users(?:[/]|$)/.test(path)||method==='PUT'&&this.#config.capabilityScopes?.includes('native.supply.isolation')===true)||domain==='user'&&this.#config.capabilityScopes?.includes('native.supply.isolation')===true&&this.#config.capabilityScopes?.includes('native.user.delegate')===true&&(method==='GET'||method==='PUT'||path==='/api/v1/auth/login'||path==='/api/v1/auth/refresh') || domain === 'read' && method === 'GET' && /^[/]api[/]v1[/]admin[/]users[/][1-9][0-9]*$/.test(path);
            default: return true; // Compatibility for explicitly injected test clients only; runtime factories always select a profile.
        }
    }
    #refundBodyAllows(domain: Domain, method: string, body: unknown): boolean {
        if(this.#config.profile==='bonus_issue')return domain==='billing'&&method==='POST'&&z.object({operation:z.literal('add'),balance:z.unknown(),notes:z.string().refine(v=>v.startsWith('bonus-issue:')&&/^[a-f0-9-]{36}$/.test(v.slice(12)))}).strict().safeParse(body).success;
        if (this.#config.profile !== 'refund_control') return true;
        if (method === 'GET') return body === undefined;
        if ((domain === 'admin' || domain === 'user') && method === 'PUT') return z.object({status: z.literal('inactive')}).strict().safeParse(body).success;
        if (domain === 'billing' && method === 'POST') return z.object({operation: z.literal('subtract'), balance: z.unknown(), notes: z.string()}).strict().safeParse(body).success;
        // Authentication only obtains a private delegated session; no key creation or mutation is authorized here.
        return domain === 'user' && method === 'POST';
    }
    close(): void { this.#closed = true; this.#generation++; this.#credentials = {}; this.#config = { baseURL: this.#base.origin, profile: 'read' }; this.#local.clear(); }
    async request<T>(domain: Domain, method: 'GET' | 'POST' | 'PUT', path: string, schema: z.ZodType<T>, options: {
        body?: unknown;
        query?: URLSearchParams;
        operation?: WriteOperation;
        user?: {
            accessToken?: string;
            actor: string;
        };
    } = {}): Promise<RemoteOutcome<T>> {
        const generation = this.#generation;
        if (this.#closed || this.#config.capabilityExpiresAt && Date.parse(this.#config.capabilityExpiresAt) <= (this.#config.now?.()??Date.now())) return failure('disabled');
        if (!this.#profileAllows(domain, method, path) || !(allowed[domain].test(method + ' ' + path) || method === 'GET' && (domain === 'admin' || domain === 'read') && grokUsagePath.test(path)) || !this.#refundBodyAllows(domain, method, options.body))
            return failure('precondition');
        if (grokUsagePath.test(path) && (options.query?.toString() !== 'source=active' || options.body !== undefined || options.operation !== undefined || options.user !== undefined)) return failure('precondition');
        const credential = domain === 'user' ? undefined : this.#credentials[domain];
        if (domain !== 'user' && !credential)
            return failure('disabled');
        const body = options.body === undefined ? undefined : serializeNative(options.body);
        const actor = options.user?.actor ?? credential?.actor;
        const url = new URL(path, this.#base);
        if (options.query)
            url.search = options.query.toString();
        if (method === 'GET')
            return this.#send(url, method, schema, body, credential, options.user?.accessToken);
        const safety = this.#config.writeSafety;
        if (safety?.enabled !== true || safety.observe_only !== false || safety.verified !== 'passed' || typeof safety.evidenceRef !== 'string' || !safety.evidenceRef || !this.#config.dispatchStore)
            return failure('disabled');
        const operationResult = operationSchema.safeParse(options.operation);
        if (!operationResult.success || operationResult.data.actor !== actor)
            return failure('invalid_input');
        const operation = Object.freeze({ ...operationResult.data });
        const fingerprint = digest(serializeNative({ method, path, body: body ?? '', actor, idempotencyKey: operation.idempotencyKey, credential: digest(credential?.apiKey ?? options.user?.accessToken ?? 'login') }));
        const local = this.#local.get(operation.operationId);
        if (local)
            return local === fingerprint ? failure('dispatch_store', 'unknown') : failure('operation_conflict', 'unknown');
        const result = (async (): Promise<RemoteOutcome<T>> => {
            let reserved: 'reserved' | 'duplicate' | 'conflict';
            try {
                reserved = await this.#config.dispatchStore!.reserve(Object.freeze({ ...operation, fingerprint }));
            }
            catch {
                return failure('dispatch_store', 'unknown');
            }
            if (reserved === 'conflict')
                return failure('operation_conflict', 'unknown');
            if (reserved === 'duplicate')
                return failure('dispatch_store', 'unknown');
            // The durable reservation remains permanent even if shutdown/expiry cancels this send.
            if (this.#closed || generation !== this.#generation || this.#config.capabilityExpiresAt && Date.parse(this.#config.capabilityExpiresAt) <= (this.#config.now?.()??Date.now())) return failure('disabled');
            if(this.#config.profile==='bonus_issue'){if(!this.#config.bonusIssueBeforeDispatch)return failure('precondition','unknown');try{if(method!=='POST'||body===undefined)return failure('precondition','unknown');await this.#config.bonusIssueBeforeDispatch(Object.freeze({operation,method:'POST',path,requestBody:body}));}catch{return failure('precondition','unknown');}if(this.#closed||generation!==this.#generation||this.#config.capabilityExpiresAt&&Date.parse(this.#config.capabilityExpiresAt)<=(this.#config.now?.()??Date.now()))return failure('disabled','unknown');}
            return this.#send(url, method, schema, body, credential, options.user?.accessToken, operation);
        })();
        this.#local.set(operation.operationId, fingerprint);
        return result;
    }
    async #send<T>(url: URL, method: 'GET' | 'POST' | 'PUT', schema: z.ZodType<T>, body: string | undefined, credential: NativeCredential | undefined, accessToken?: string, operation?: WriteOperation): Promise<RemoteOutcome<T>> {
        const write = method !== 'GET';
        // The approved active Grok GET can probe billing/change stored native state.
        const uncertain = write || grokUsagePath.test(url.pathname);
        if (this.#closed || this.#config.capabilityExpiresAt && Date.parse(this.#config.capabilityExpiresAt) <= (this.#config.now?.()??Date.now())) return failure('disabled');
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let timedOut = false;
        const headers = new Headers({ 'Accept': 'application/json' });
        if (body !== undefined)
            headers.set('Content-Type', 'application/json');
        if (credential)
            headers.set('x-api-key', credential.apiKey);
        if (accessToken)
            headers.set('Authorization', 'Bearer ' + accessToken);
        if (operation)
            headers.set('Idempotency-Key', operation.idempotencyKey);
        const attempt = async (): Promise<RemoteOutcome<T>> => {
            const response = await this.#fetch(url, { method, headers, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: controller.signal, ...(body !== undefined ? { body } : {}) });
            // Remote statuses/body details may contain arbitrary tokens. None are returned or logged.
            if (response.status < 200 || response.status >= 300) {
                void response.body?.cancel().catch(() => { });
                return failure(response.status === 401 ? 'unauthorized' : 'remote_rejected', uncertain ? 'unknown' : 'none');
            }
            const length = response.headers.get('content-length');
            if (length && /^[0-9]+$/.test(length) && BigInt(length) > BigInt(this.#maxBytes)) {
                controller.abort();
                void response.body?.cancel().catch(() => { });
                return failure('response_limit', uncertain ? 'unknown' : 'none');
            }
            if (!response.body)
                return failure('invalid_response', uncertain ? 'unknown' : 'none');
            const reader = response.body.getReader();
            const chunks: Uint8Array[] = [];
            let bytes = 0;
            for (;;) {
                const { done, value } = await reader.read();
                if (done)
                    break;
                if (value) {
                    bytes += value.byteLength;
                    if (bytes > this.#maxBytes) {
                        controller.abort();
                        void reader.cancel().catch(() => { });
                        return failure('response_limit', uncertain ? 'unknown' : 'none');
                    }
                    chunks.push(value);
                }
            }
            const joined = new Uint8Array(bytes);
            let offset = 0;
            for (const chunk of chunks) {
                joined.set(chunk, offset);
                offset += chunk.byteLength;
            }
            const text = new TextDecoder('utf-8', { fatal: true }).decode(joined);
            let parsed: unknown;
            try {
                parsed = parseNative(text);
            }
            catch {
                return failure('invalid_response', uncertain ? 'unknown' : 'none');
            }
            const envelope = envelopeSchema.safeParse(parsed);
            if (!envelope.success || envelope.data.code !== '0')
                return failure('invalid_response', uncertain ? 'unknown' : 'none');
            const data = schema.safeParse(envelope.data.data);
            if (!data.success)
                return failure('invalid_response', uncertain ? 'unknown' : 'none');
            if(this.#config.profile==='bonus_issue'){if(response.status!==200||!operation||!body||method!=='POST'||!this.#config.bonusIssueCapture)return failure('invalid_response','unknown');await this.#config.bonusIssueCapture(Object.freeze({operation,method:'POST',path:url.pathname,requestBody:body,responseBodyBase64:Buffer.from(joined).toString('base64'),httpStatus:200,sourceRef:evidence(text)}));}
            return { effectState: write ? 'confirmed' : 'none', evidenceRef: evidence(text), data: data.data };
        };
        try {
            return await Promise.race([attempt(), new Promise<RemoteOutcome<T>>(resolve => { timer = setTimeout(() => { timedOut = true; controller.abort(); resolve(failure('timeout', uncertain ? 'unknown' : 'none')); }, this.#timeout); })]);
        }
        catch {
            return failure(timedOut ? 'timeout' : 'transport', uncertain ? 'unknown' : 'none');
        }
        finally {
            if (timer)
                clearTimeout(timer);
        }
    }
}

