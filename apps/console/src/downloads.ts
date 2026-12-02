import { ApiError } from './api';
export async function fetchExportContent(id: string): Promise<{ blob: Blob; filename: string }> {
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new ApiError(422,'VALIDATION_ERROR','','none');
    let response: Response; try { response = await fetch('/api/v1/exports/'+encodeURIComponent(id)+'/content',{credentials:'include',cache:'no-store',headers:{Accept:'text/csv, application/x-ndjson, application/jsonl'}}); } catch { throw new ApiError(0,'NETWORK_UNKNOWN','','none'); }
    if (!response.ok) { if(response.status===401 && typeof window!=='undefined') window.dispatchEvent(new Event('anygrok-session-expired')); throw new ApiError(response.status,'EXPORT_DOWNLOAD_REJECTED',response.headers.get('X-Request-Id') ?? '', 'none'); }
    const mime = (response.headers.get('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase();
    if (!['text/csv','application/x-ndjson','application/jsonl','application/ndjson'].includes(mime ?? '')) throw new ApiError(200,'BAD_RESPONSE','','none');
    const blob = await response.blob(); if(blob.size > 25*1024*1024) throw new ApiError(413,'EXPORT_TOO_LARGE','','none');
    const disposition = response.headers.get('Content-Disposition') ?? ''; const proposed = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? ('anygrok-export.'+(mime==='text/csv'?'csv':'jsonl'));
    return { blob, filename:proposed.replace(/[^a-zA-Z0-9_.-]/g,'_').slice(0,120) };
}
