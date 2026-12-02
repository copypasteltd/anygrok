import { useRef, useState } from 'react';
import { z } from 'zod';
import { actionCapability } from './capabilities';
import { notifySessionChanged } from './session-events';
const contracts = () => import('@anygrok/contracts');
export function assertApiPath(path: string): void {
    if (!path.startsWith('/') || path.startsWith('//') || /[\\#\x00-\x20]/.test(path)) throw new Error('Only same-origin API paths allowed');
    const pathname = path.split('?')[0]!;
    try { for (const segment of pathname.slice(1).split('/')) { const decoded=decodeURIComponent(segment); if (!decoded || decoded==='.' || decoded==='..' || /[/%\\?#]/.test(decoded)) throw Error(); } } catch { throw new Error('Only same-origin API paths allowed'); }
}
export type JsonRecord = Record<string, unknown>;
export const object = (value: unknown): JsonRecord => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {};
export const text = (value: unknown, fallback = '—'): string => typeof value === 'string' ? value : fallback;
export const list = (value: unknown): JsonRecord[] => Array.isArray(value) ? value.map(object) : [];
export const items = (value: unknown): JsonRecord[] => Array.isArray(value) ? list(value) : list(object(value).items);
export const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
export const idOf = (v: JsonRecord): string => text(v.key_ref_id ?? v.resource_id ?? v.order_id ?? v.payout_id ?? v.settlement_id ?? v.settlement_line_id ?? v.ticket_id ?? v.application_id ?? v.case_id ?? v.risk_case_id ?? v.config_id ?? v.config_version_id ?? v.audit_id ?? v.audit_ref ?? v.operation_id ?? v.payout_account_id ?? v.id, '');
export interface BrowserContext extends JsonRecord {
    csrf_token: string;
    mode: 'demo' | 'native';
    demo_allowed: boolean;
    audience: 'app' | 'ops';
    authenticated: boolean;
    capabilities: unknown;
}
const contextSchema = z.object({ csrf_token: z.string().min(32).max(256), mode: z.enum(['demo', 'native']), demo_allowed: z.boolean(), audience: z.enum(['app', 'ops']), authenticated: z.boolean(), capabilities: z.record(z.string(), z.unknown()) }).passthrough();
export class ApiError extends Error {
    constructor(public status: number, public code: string, public requestId: string, public effect: 'none' | 'unknown' | 'confirmed' = 'unknown') { super(errorMessage(code, status, effect)); }
}
export function errorMessage(code: string, status = 0, effect = 'unknown'): string {
    const labels: Record<string, string> = { CAPABILITY_UNAVAILABLE: '此能力尚未开放，真实业务保持关闭。', EVIDENCE_GAP: '证据不完整，操作保持受阻，请先补齐核验。', STEP_UP_REQUIRED: '此操作需要绑定当前意图的二次验证。', VERSION_CONFLICT: '对象版本已变化，请重新读取并核对后再确认。', QUOTE_EXPIRED: '报价已过期，请重新获取并确认新报价。', FORBIDDEN: '当前会话没有此操作权限。', UNAUTHORIZED: '会话已失效，请重新登录。', UNAUTHENTICATED: '会话已失效，请重新登录。', FOUR_EYES_REQUIRED: '需要另一位获权复核人处理，不能自行复核。', RESULT_STILL_UNKNOWN: '原操作结果仍未知，请查询原引用，不要重复提交。', VALIDATION_ERROR: '提交内容不符合当前规则，请检查表单。', NETWORK_UNKNOWN: '网络未返回明确回执。请求可能已受理，请保留原意图并查询原操作。', BAD_RESPONSE: '服务端响应格式不受支持，页面未将其当作成功。' };
    return labels[code] ?? (status === 403 ? '当前会话无权访问该模块。' : status === 404 ? '对象不存在或不可见。' : status === 429 ? '请求过于频繁，请稍后重新查询。' : status >= 500 ? '本地 API 或数据源暂不可用。' : effect === 'none' ? '请求被服务端拒绝，未确认执行。' : '请求结果待核实，请查询原引用。');
}
const responseMetadata = new WeakMap<object, { snapshotId: string | null; snapshotDigest: string | null; snapshotExpiresAt: string | null }>();
export function metadataOf(value: unknown) { return value !== null && typeof value === 'object' ? responseMetadata.get(value) : undefined; }
let context: BrowserContext | null = null;
let contextEpoch = 0;
export function clearContext() { context = null; contextEpoch++; }
function responseProjection(path: string, raw: unknown, openapi: { components: { schemas: { UserView: { properties: object }; OpsQueueItem: { properties: object } } } }): unknown {
    if (path === '/ops/supply') {
        // Queue extension exposes the binding epoch required for versioned review only.
        const source = object(raw);
        const keys = Object.keys(openapi.components.schemas.OpsQueueItem.properties);
        return { ...source, items: items(source).map(item => Object.fromEntries(keys.map(k => [k, item[k]]))) };
    }
    return raw;
}
export async function api<T = JsonRecord>(path: string, options: RequestInit = {}): Promise<T> {
    assertApiPath(path);
    let response: Response;
    try {
        response = await fetch('/api/v1' + path, { ...options, credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json', ...options.headers } });
    }
    catch {
        if (options.signal?.aborted)
            throw new DOMException('Aborted', 'AbortError');
        throw new ApiError(0, 'NETWORK_UNKNOWN', '', 'unknown');
    }
    const raw: unknown = response.status === 204 ? {} : await response.json().catch(() => null);
    if (!response.ok) {
        const root = object(raw), nested = object(root.error), body = Object.keys(nested).length ? nested : root;
        if (response.status === 401 && typeof window !== 'undefined')
            window.dispatchEvent(new Event('anygrok-session-expired'));
        const effect = ['none', 'unknown', 'confirmed'].includes(text(body.effect_state)) ? text(body.effect_state) as 'none' | 'unknown' | 'confirmed' : 'unknown';
        throw new ApiError(response.status, text(body.code, 'HTTP_' + response.status), text(body.request_id, text(root.request_id, response.headers.get('X-Request-Id') ?? '')), effect);
    }
    if (raw === null)
        throw new ApiError(response.status, 'BAD_RESPONSE', '');
    const { matchOperation, parseOperationResponse, demoCatalogSchema, openapi } = await contracts();
    const match = matchOperation(options.method ?? 'GET', path.split('?')[0]!);
    try {
        if (path === '/auth/browser-context') { contextSchema.parse(raw); if(match) parseOperationResponse(match.definition,raw,response.status); }
        else if (path === '/auth/logout')
            z.object({ signed_out: z.literal(true) }).parse(raw);
        else if (match?.definition.responseSchemas[String(response.status)]) {
            if (path.endsWith('/catalog') && object(raw).simulation === true)
                demoCatalogSchema.parse(raw);
            else
                parseOperationResponse(match.definition, responseProjection(path, raw, openapi), response.status);
        }
    }
    catch {
        throw new ApiError(response.status, 'BAD_RESPONSE', response.headers.get('X-Request-Id') ?? '', 'unknown');
    }
    if (raw !== null && typeof raw === 'object') responseMetadata.set(raw, { snapshotId: response.headers.get('X-Query-Snapshot'), snapshotDigest: response.headers.get('X-Query-Snapshot-Digest'), snapshotExpiresAt: response.headers.get('X-Query-Snapshot-Expires-At') });
    return raw as T;
}
export async function browserContext(force = false): Promise<BrowserContext> {
    if (context && !force) return context;
    const epoch = contextEpoch; const next = await api<BrowserContext>('/auth/browser-context');
    if (epoch !== contextEpoch) throw new ApiError(401, 'SESSION_CHANGED', '', 'none');
    context = next; return next;
}
export interface WriteOptions {
    key: string;
    revision?: string | undefined;
    stepUp?: string | undefined;
    method?: 'POST' | 'PATCH' | 'DELETE' | undefined;
}
export async function write<T = JsonRecord>(path: string, body: unknown, { key, revision, stepUp, method = 'POST' }: WriteOptions): Promise<T> {
    const c = await browserContext();
    const { matchOperation } = await contracts();
    const match = matchOperation(method, path);
    if (!match || !actionCapability(c, match.definition.operationId).enabled) throw new ApiError(503, 'CAPABILITY_UNAVAILABLE', '', 'none');
    const hasBody = match?.definition.bodyMode !== 'none';
    return api<T>(path, { method, headers: { ...(hasBody ? { 'Content-Type': 'application/json' } : {}), 'X-CSRF-Token': c.csrf_token, 'Idempotency-Key': key, ...(revision ? { 'If-Match': revision.startsWith('"') ? revision : '"' + revision + '"' } : {}), ...(stepUp ? { 'X-Step-Up-Id': stepUp } : {}) }, ...(hasBody ? { body: JSON.stringify(body ?? null) } : {}) });
}
function canonical(value: unknown): string { if (value === null || typeof value !== 'object')
    return JSON.stringify(value) ?? 'null'; if (Array.isArray(value))
    return '[' + value.map(canonical).join(',') + ']'; return '{' + Object.entries(value as JsonRecord).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => JSON.stringify(k) + ':' + canonical(v)).join(',') + '}'; }
export async function intentDigest(body: unknown): Promise<string> { const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(body))); return 'sha256:' + Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join(''); }
export async function demoStepUp(action: string, targetId: string | null, body: unknown): Promise<string> {
    const c = await browserContext();
    if (c.mode !== 'demo' || !c.demo_allowed)
        throw new ApiError(503, 'CAPABILITY_UNAVAILABLE', '', 'none');
    const { operationsById } = await contracts();
    const finalBody = operationsById[action]?.bodyMode === 'none' ? null : body;
    const result = await write('/me/step-up/demo', { action, target_id: targetId, params: targetId ? { id: targetId } : {}, body: finalBody }, { key: crypto.randomUUID() });
    const id = text(result.step_up_id, '');
    if (!id)
        throw new ApiError(200, 'BAD_RESPONSE', '');
    return id;
}
export async function commandIntentDigest(action: string, params: JsonRecord, body: unknown): Promise<string> { return intentDigest({ operationId: action, params, body: body ?? null }); }
export async function stepUpForIntent(action: string, targetId: string | null, body: unknown, params: JsonRecord = targetId ? { id: targetId } : {}): Promise<string> {
    const c = await browserContext();
    if (!actionCapability(c, action).enabled) throw new ApiError(503, 'CAPABILITY_UNAVAILABLE', '', 'none');
    if (c.mode === 'demo' && c.demo_allowed) return demoStepUp(action, targetId, body);
    const { operationsById } = await contracts();
    const finalBody = operationsById[action]?.bodyMode === 'none' ? null : body;
    const digest = await commandIntentDigest(action, params, finalBody);
    const begin = await write('/me/step-up/options', { action, target_type: 'entity', target_id: targetId, intent_digest: digest }, { key: crypto.randomUUID() });
    const { assertPasskey } = await import('./passkeys');
    const assertion = await assertPasskey(begin);
    const verified = await write('/me/step-up/verify', assertion, { key: crypto.randomUUID() });
    if (verified.action !== action || verified.target_id !== targetId || verified.intent_digest !== digest || !text(verified.step_up_id, '') || typeof verified.expires_at !== 'string' || !Number.isFinite(Date.parse(verified.expires_at)) || Date.parse(verified.expires_at) <= Date.now()) throw new ApiError(200, 'BAD_RESPONSE', '', 'none');
    if (typeof verified.csrf_token === 'string' || typeof verified.session_id === 'string') { clearContext(); await browserContext(true); notifySessionChanged('step_up'); }
    return text(verified.step_up_id);
}
/** Stable in-memory intent. Uncertain errors never allow a different command under a new key. */
export function useCommand() {
    const locked = useRef(false), pending = useRef<{
        signature: string;
        key: string;
    } | null>(null);
    const [busy, setBusy] = useState(false), [error, setError] = useState<ApiError | null>(null), [result, setResult] = useState<JsonRecord | null>(null);
    async function run(path: string, body: unknown, opts: {
        revision?: string | undefined;
        action?: string;
        targetId?: string | null;
        method?: 'POST' | 'PATCH' | 'DELETE';
    } = {}): Promise<JsonRecord | null> {
        if (locked.current)
            return null;
        locked.current = true;
        setBusy(true); setError(null);
        try {
            const signature = await intentDigest({ path, body, revision: opts.revision ?? null, method: opts.method ?? 'POST' });
            if (pending.current && pending.current.signature !== signature) { setError(new ApiError(409,'RESULT_STILL_UNKNOWN','','unknown')); return null; }
            pending.current ??= {signature,key:crypto.randomUUID()};
            const { matchOperation } = await contracts();
            const match = matchOperation(opts.method ?? 'POST', path), action = match?.definition.requiresStepUp ? match.definition.operationId : opts.action, targetId = match?.params.id ?? opts.targetId ?? null;
            const stepUp = action ? await stepUpForIntent(action, targetId, body, match?.params) : undefined;
            const data = await write(path, body, { key: pending.current.key, revision: opts.revision, method: opts.method, stepUp });
            pending.current = null;
            setResult(data);
            return data;
        }
        catch (e) {
            const err = e instanceof ApiError ? e : new ApiError(0, 'NETWORK_UNKNOWN', '');
            if (err.effect === 'none')
                pending.current = null;
            setError(err);
            return null;
        }
        finally {
            locked.current = false;
            setBusy(false);
        }
    }
    return { run, busy, error, result, reset: () => { if (!pending.current) {
            setResult(null);
            setError(null);
        } }, uncertain: pending.current !== null && !busy };
}
export const operationOf = (r: unknown): JsonRecord => { const o = object(r); return object(o.operation ?? (o.operation_id ? o : null)); };
export const operationId = (r: unknown): string => text(operationOf(r).operation_id, '');