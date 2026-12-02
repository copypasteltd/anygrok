import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, Navigate } from 'react-router-dom';
import { api, browserContext, clearContext, object, text, type BrowserContext, type JsonRecord, ApiError } from './api';
import { queryKey, type Audience } from './access';
import { sessionEvent } from './session-events';
import { actionCapability, readOperation } from './capabilities';
import { ErrorState, Loading, Notice } from '@anygrok/ui';
export const audience: Audience = import.meta.env.VITE_AUDIENCE === 'ops' || (typeof location !== 'undefined' && location.port === '5175') ? 'ops' : 'app';
export const siteOrigin = import.meta.env.VITE_SITE_ORIGIN || (import.meta.env.DEV ? 'http://127.0.0.1:5173' : '');
export const opsOrigin = import.meta.env.VITE_OPS_ORIGIN || (import.meta.env.DEV ? 'http://127.0.0.1:5175' : '');
export const appOrigin = import.meta.env.VITE_APP_ORIGIN || (import.meta.env.DEV ? 'http://127.0.0.1:5174' : '');
interface SessionValue {
    context: BrowserContext | null;
    user: JsonRecord;
    raw: JsonRecord;
    loading: boolean;
    error: Error | null;
    refresh: () => Promise<unknown>;
    demo: boolean;
    authenticated: boolean;
    can: (operationId: string) => boolean;
    reason: (operationId: string) => string;
}
const Session = createContext<SessionValue | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
    const client = useQueryClient(); const [checking, setChecking] = useState(false);
    const ctx = useQuery({ queryKey: ['browser-context', audience], queryFn: () => browserContext(true), staleTime: 30000, retry: false });
    const me = useQuery({ queryKey: ['session', audience], queryFn: ({ signal }) => api('/me', { signal }), enabled: ctx.isSuccess && ctx.data.authenticated === true && !checking, retry: false, staleTime: 15000 });
    const refreshing = useRef<Promise<void> | null>(null);
    function refresh(): Promise<void> {
        if (refreshing.current) return refreshing.current;
        const run = async () => { setChecking(true); clearContext(); await client.cancelQueries(); client.clear();
            try { const next = await ctx.refetch(); if (next.data?.authenticated) await me.refetch(); } finally { setChecking(false); refreshing.current = null; }
        }; refreshing.current = run(); return refreshing.current;
    }
    useEffect(() => {
        let alive = true; let channel: BroadcastChannel | undefined;
        const revalidate = (event?: Event) => { if (!alive) return; if (event instanceof CustomEvent && event.detail?.reason === 'step_up') { void client.cancelQueries({predicate:q=>q.queryKey[0]==='api-v1'}); client.removeQueries({predicate:q=>q.queryKey[0]==='api-v1'}); void ctx.refetch(); void me.refetch(); return; } void refresh(); };
        const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) revalidate(); };
        const onPageHide = () => { setChecking(true); clearContext(); void client.cancelQueries(); client.clear(); };
        window.addEventListener('anygrok-session-expired', revalidate); window.addEventListener(sessionEvent, revalidate); window.addEventListener('pageshow', onPageShow); window.addEventListener('pagehide', onPageHide);
        try { channel = new BroadcastChannel('anygrok-session'); channel.onmessage = () => { window.dispatchEvent(new Event(sessionEvent)); }; } catch { /* no cross-tab transport */ }
        return () => { alive = false; channel?.close(); window.removeEventListener('anygrok-session-expired', revalidate); window.removeEventListener(sessionEvent, revalidate); window.removeEventListener('pageshow', onPageShow); window.removeEventListener('pagehide', onPageHide); };
    }, [client]);
    const raw = checking || ctx.data?.authenticated !== true ? {} : object(me.data);
    const user = Object.keys(object(raw.user)).length ? { ...object(raw.user), ...raw, display_name: raw.display_name ?? object(raw.user).display_name ?? object(raw.user).name, roles: raw.roles ?? object(raw.user).roles, consumer: raw.consumer, supplier: raw.supplier } : raw;
    return <Session.Provider value={{ context: checking ? null : ctx.data ?? null, user, raw, loading: checking || ctx.isPending || (ctx.data?.authenticated === true && me.isPending), error: ctx.error ?? (me.error instanceof ApiError && me.error.status === 401 ? null : me.error), refresh, demo: ctx.data?.mode === 'demo' && ctx.data.demo_allowed === true, authenticated: !checking && !!(user.user_id ?? user.id), can: id => !checking && actionCapability(ctx.data, id).enabled, reason: id => actionCapability(ctx.data, id).reason }}>{children}</Session.Provider>;
}
export function useSession() { const value = useContext(Session); if (!value)
    throw new Error('SessionProvider required'); return value; }
export function useApi(path: string, scope = 'user', options: {
    enabled?: boolean;
    poll?: boolean;
} = {}) { const s = useSession(); return useQuery({ queryKey: queryKey(audience, text(s.user.user_id ?? s.user.id, 'anonymous'), scope, path), queryFn: ({ signal }) => api(path, { signal }), enabled: s.authenticated && (options.enabled ?? true) && (!path.startsWith('/ops/') || actionCapability(s.context, readOperation(path)).enabled), staleTime: 15000, retry: false, refetchInterval: options.poll ? 2500 : false, refetchIntervalInBackground: false }); }
export function useCatalog() { return useQuery({ queryKey: ['public-v1', 'catalog'], queryFn: ({ signal }) => api('/public/catalog', { signal }), staleTime: 30000, retry: false }); }
export function Guard({ children, expected = audience }: {
    children: ReactNode;
    expected?: Audience;
}) { const s = useSession(); const location = useLocation(); if (expected !== audience)
    return <div className="standalone"><Notice title="独立运营入口" tone="warning">运营使用独立 origin 与会话，普通应用会话不能升级为运营会话。<p><a className="link-arrow" href={opsOrigin + '/ops'}>进入独立运营控制台 →</a></p></Notice></div>; if (s.loading)
    return <Loading label="正在核验会话和访问范围…"/>; if (s.error)
    return <ErrorState message={s.error.message} retry={() => void s.refresh()}/>; if (!s.authenticated)
    return <Navigate to={'/login?return_to=' + encodeURIComponent(location.pathname)} replace/>; if (s.context?.audience !== expected)
    return <Notice tone="danger" title="会话用途不匹配">请使用此入口的独立登录。API 将继续校验每个对象与动作权限。</Notice>; return <>{children}</>; }

export function useCapability(operationId: string) { return actionCapability(useSession().context, operationId); }
export function PermissionGuard({ operationId, children }: { operationId: string; children: ReactNode }) { const c = useCapability(operationId); return c.enabled ? <>{children}</> : <Notice tone="warning" title="此职责未开放">{c.reason}</Notice>; }
