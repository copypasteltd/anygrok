import {createHash} from 'node:crypto';
import type {PlatformStore} from '@anygrok/db';
import {PlatformError,commandDigest,type Actor,type DomainRecord} from '@anygrok/domain';
/** External identities/ceremonies own their transaction; this durable fence keeps local mutation replay safe. */
export async function executeLocalIdempotent<T>(store:PlatformStore,actor:Actor|null,operationId:string,body:unknown,params:Record<string,string>,key:string,work:()=>Promise<T>):Promise<T>{
 if(!/^[A-Za-z0-9_-]{16,128}$/.test(key))throw new PlatformError('IDEMPOTENCY_KEY_REQUIRED',422);
 const fingerprint=commandDigest(operationId,{params,body}),id='local-command/'+createHash('sha256').update(JSON.stringify([actor?.userId??'anonymous',actor?.audience??'public',operationId,params.id??'',key])).digest('hex');
 const prior=await store.transaction(s=>{const row=s.idempotency[id];if(row){if(row.fingerprint!==fingerprint)throw new PlatformError('IDEMPOTENCY_CONFLICT',409);if(row.state==='applied')return row;if(row.state==='submitting'||row.state==='unknown')throw new PlatformError('RESULT_STILL_UNKNOWN',409,'Query the original operation; the request is not resent.','unknown');if(row.state==='rejected')throw new PlatformError(String(row.error_code??'REQUEST_REJECTED'),Number(row.error_status??409));}s.idempotency[id]={kind:'local-command',operation:operationId,actor_id:actor?.userId??null,fingerprint,state:'submitting',created_at:new Date().toISOString(),permanent:true};return null;});
 if(prior)return structuredClone(prior.result) as unknown as T;
 try{const result=await work();await store.transaction(s=>{const row=s.idempotency[id]!;row.state='applied';row.applied_at=new Date().toISOString();row.result=structuredClone(result) as unknown as DomainRecord;});return result;}
 catch(error){await store.transaction(s=>{const row=s.idempotency[id];if(row?.state!=='submitting')return;row.state=error instanceof PlatformError&&error.effectState==='none'?'rejected':'unknown';if(error instanceof PlatformError){row.error_code=error.code;row.error_status=error.httpStatus;}});throw error;}
}
