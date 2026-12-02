import { useEffect, useRef, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button, DataTime, ErrorState, Loading, Notice, State, shortRef } from '@anygrok/ui';
import { object, text, ApiError, operationId, type JsonRecord } from './api';
import { useBoundedReadPoll } from './read-polling';
import { audience, useApi } from './session';
export function QueryView({ query, children }: {
    query: {
        isPending: boolean;
        error: Error | null;
        data: unknown;
        refetch: () => unknown;
        isFetching?: boolean;
        fetchStatus?: string;
    };
    children: (data: JsonRecord) => ReactNode;
}) { if (query.isPending && query.fetchStatus === 'idle') return <Notice tone="warning">查询未启动：当前动作能力或必要引用尚未开放，未将此状态当作空数据。</Notice>; if (query.isPending)
    return <Loading />; if (query.error)
    return <ErrorState message={query.error.message} requestId={query.error instanceof ApiError ? query.error.requestId : undefined} retry={() => void query.refetch()}/>; const d = object(query.data); return <>{d.stale === true && <Notice tone="warning">此数据已过时。展示的仍是来源最后一次已确认值。</Notice>}{children(d)}</>; }
export function CommandError({ error }: {
    error: ApiError | null;
}) { return error ? <Notice tone={error.effect === 'unknown' ? 'warning' : 'danger'} title={error.effect === 'unknown' ? '结果待核实' : '请求未完成'}>{error.message}{error.requestId && <p className="mono">请求引用 {error.requestId}</p>}<p>错误码 {error.code} · <Link to="/app/support">联系支持</Link></p></Notice> : null; }
export function OperationPanel({ id, onSettled }: {
    id: string;
    onSettled?: (() => void) | undefined;
}) { const q = useApi((audience === 'ops' ? '/ops' : '') + '/operations/' + encodeURIComponent(id), 'operation', { enabled: !!id }); const seen = useRef(''); const client = useQueryClient(); const status = text(object(q.data).status, ''); useBoundedReadPoll(id,q.isSuccess,!['queued','running','requested'].includes(status),()=>q.refetch(),30,2500); useEffect(() => { if (!id || !['succeeded', 'definitively_not_applied', 'result_unknown', 'conflict_quarantined'].includes(status) || seen.current === status)
    return; seen.current = status; void client.invalidateQueries({ predicate: q => q.queryKey[0] === 'api-v1' && q.queryKey[4] !== ((audience === 'ops' ? '/ops' : '') + '/operations/' + id) }); onSettled?.(); }, [id, status, client]); if (!id)
    return null; return <div className="operation-box"><h3>已受理 · 查询原操作</h3><p className="mono">{id}</p><QueryView query={q}>{d => <><div className="row"><State value={d.status}/><State value={d.effect_state}/></div><p>202 仅表示意图已持久化；业务状态和执行效果需分别核验。结果未知时不要换键重复提交。</p><DataTime value={d.updated_at}/><Button variant="ghost" onClick={() => void q.refetch()} busy={q.isFetching}>重新查询原操作</Button></>}</QueryView></div>; }
export function CommandResult({ result, onSettled }: {
    result: JsonRecord | null;
    onSettled?: (() => void) | undefined;
}) { const id = operationId(result); return id ? <OperationPanel key={id} id={id} onSettled={onSettled}/> : null; }
export function Ref({ value }: {
    value: unknown;
}) { return <span className="mono" title={typeof value === 'string' ? value : undefined}>{shortRef(value)}</span>; }
export function DetailRows({ rows }: {
    rows: Array<[
        string,
        ReactNode
    ]>;
}) { return <dl className="detail-list">{rows.map(([label, value]) => <div className="detail-row" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>; }
export function ClosedNative() { return <Notice tone="warning" title="真实能力尚未开放">当前环境没有获准的生产连接器、商业许可与隔离证据。真实授权、支付和出款保持关闭；演示只使用合成资产，不代表生产验收通过。</Notice>; }
