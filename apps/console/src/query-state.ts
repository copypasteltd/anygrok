import { object, text, strings, type JsonRecord } from './api';
export const usageFilters = ['window_start','window_end','key_ref_id','key_alias','model_id','state','measurement_status','source_status','execution_status','billing_status'] as const;
export function queryString(params: URLSearchParams, includeCursor = true): string {
    const next = new URLSearchParams();
    for (const key of usageFilters) { const v = params.get(key)?.trim(); if (v) next.set(key, v); }
    if (includeCursor) { const cursor = params.get('cursor'); if (cursor) next.set('cursor', cursor); next.set('limit', '50'); }
    return next.toString();
}
export function frozenQueryParams(params: URLSearchParams, coverage: unknown): URLSearchParams { const c=object(coverage),next=new URLSearchParams(params); for(const key of ["window_start","window_end"]){if(typeof c[key]==="string")next.set(key,c[key] as string);} return next; }
export function nextPageParams(params: URLSearchParams, response: unknown): URLSearchParams | null {
    const data = object(response), page = object(data.page), coverage = object(data.coverage);
    if (typeof page.next_cursor !== 'string' || !page.next_cursor || page.has_more === false) return null;
    const next = new URLSearchParams(params);
    // Frozen backend window, never browser Date.now on continuation.
    for (const key of ['window_start','window_end'] as const) { if (typeof coverage[key] === 'string') next.set(key, coverage[key]); }
    next.set('cursor', page.next_cursor); return next;
}
export function replaceFilter(params: URLSearchParams, key: string, value: string): URLSearchParams {
    const next = new URLSearchParams(params); next.delete('cursor'); next.delete('snapshot_id');
    if (value.trim()) next.set(key, value.trim()); else next.delete(key);
    return next;
}
export function coverageFacts(value: unknown) {
    const c = object(value); return { asOf:c.as_of, watermark:c.source_watermark, start:c.window_start, end:c.window_end, complete:c.complete_for_declared_window === true, attempt:c.attempt_coverage, debit:c.debit_receipt_coverage, gaps:strings(c.gaps) };
}
export function exportFilter(params: URLSearchParams, coverage: unknown, format: 'csv' | 'jsonl', projection = 'consumer'): JsonRecord {
    const c = object(coverage), start = params.get('window_start') ?? c.window_start, end = params.get('window_end') ?? c.window_end;
    if (typeof start !== 'string' || typeof end !== 'string' || !Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || start >= end) throw Error('需要服务端确认的明确导出窗口');
    const model = params.get('model_id'), state = params.get('state');
    return { projection, format, window_start:start, window_end:end, ...(model ? { model_ids:[model] } : {}), ...(state ? { state_filter:[state] } : {}), ...Object.fromEntries(['key_ref_id','key_alias','measurement_status','source_status','execution_status','billing_status'].flatMap(k=>params.get(k) ? [[k,params.get(k)]] : [])) };
}
/** No frontend sum: every currency/scale/measurement bucket remains a distinct backend fact. */
export function exportReference(value:unknown):string { const row=object(value); if(typeof row.export_id==="string")return row.export_id;const ref=object(object(row.operation).result_ref);return ref.type==="export"&&typeof ref.id==="string"?ref.id:""; }
export function summaryRows(value: unknown): JsonRecord[] { return Array.isArray(object(value).totals) ? (object(value).totals as unknown[]).map(object) : []; }
export function releasedMoney(statement: unknown): unknown { const row = object(statement); return ['published','closed','released'].includes(text(row.status,'')) ? object(row.totals).available ?? null : null; }