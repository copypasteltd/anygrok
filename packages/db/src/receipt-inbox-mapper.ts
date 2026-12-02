import {receiptInboxKey,type DomainRecord,type PlatformState} from '@anygrok/domain';
import {canonicalJson} from './json.js';
import {mappingRequired} from './normalized-validation.js';

export interface SignedReceiptInboxRow {
 id:string;receipt_id:string;authority_id:string;environment:string;instance_ref:string|null;epoch:string|null;
 event_id:string;raw_digest:string;kind:string;subject_id:string;status:'accepted'|'held';created_at:string;
 dependency_digest:string|null;business_effect:string;diagnostic:{reason_codes:string[]};last_attempt_at:string|null;
}
export type SignedReceiptInboxSupplement={table:'signed_receipt_inbox';row:SignedReceiptInboxRow};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const mutable=new Set(['status','dependency_digest','business_effect','diagnostic','last_attempt_at']);
function text(r:DomainRecord,k:string,scope:string,max=200):string{const value=r[k];if(typeof value!=='string'||!value.length||value.length>max||/[\u0000-\u001f\u007f]/.test(value))mappingRequired(scope,k);return value;}
function digest(r:DomainRecord,k:string,scope:string):string{const value=text(r,k,scope);if(!/^sha256:[a-f0-9]{64}$/.test(value))mappingRequired(scope,k);return value.slice(7);}
function time(r:DomainRecord,k:string,scope:string):string{const value=text(r,k,scope);if(!Number.isFinite(Date.parse(value)))mappingRequired(scope,k);return new Date(value).toISOString();}
function project(state:PlatformState,key:string,r:DomainRecord,allowLegacy:boolean):SignedReceiptInboxRow {
 const scope='serviceInbox/'+key,receiptId=text(r,'receipt_id',scope),e=state.evidenceRecords[receiptId];
 if(!uuid.test(receiptId)||!e||e.evidence_id!==receiptId||e.status!=='verified'||e.revoked_at||r.simulation===true)mappingRequired(scope,'registered-receipt');
 const original:DomainRecord=allowLegacy?{environment:e.environment!,instance:e.instance??null,epoch:e.epoch??null,kind:e.kind!,subject_id:e.subject_id!,...r}:r;
 const authority=text(original,'authority_id',scope),environment=text(original,'environment',scope,100),eventId=text(original,'event_id',scope),raw=digest(original,'raw_digest',scope),kind=text(original,'kind',scope,100),subject=text(original,'subject_id',scope);
 const instance=original.instance==null?null:text(original,'instance',scope,100),epoch=original.epoch==null?null:text(original,'epoch',scope,100);
 const full=receiptInboxKey(authority,environment,eventId,instance,epoch),legacy=receiptInboxKey(authority,environment,eventId);
 if(key!==full&&(!allowLegacy||key!==legacy)||r.inbox_id!==key||e.issuer_id!==authority||e.environment!==environment||(e.instance??null)!==instance||(e.epoch??null)!==epoch||e.kind!==kind||e.subject_id!==subject||e.source_raw_digest!==undefined&&e.source_raw_digest!=='sha256:'+raw)mappingRequired(scope,'original-identity');
 if(r.status!=='accepted'&&r.status!=='held')mappingRequired(scope,'status');
 const codes=new Set<string>();for(const c of Object.values(state.reconciliationCases))if(c.receipt_inbox_key===key&&Array.isArray(c.reason_codes))for(const code of c.reason_codes)if(typeof code==='string'&&/^[A-Z0-9_]{1,100}$/.test(code))codes.add(code);
 if(codes.size>20)mappingRequired(scope,'bounded-diagnostics');
 return{id:key,receipt_id:receiptId,authority_id:authority,environment,instance_ref:instance,epoch,event_id:eventId,raw_digest:raw,kind,subject_id:subject,status:r.status,created_at:time(r,'created_at',scope),dependency_digest:r.dependency_digest==null?null:digest(r,'dependency_digest',scope),business_effect:text(r,'business_effect',scope,100),diagnostic:{reason_codes:[...codes].sort()},last_attempt_at:r.last_attempt_at==null?null:time(r,'last_attempt_at',scope)};
}
/** Typed receipt state only. Never copies receipt payloads, signatures, source secrets or arbitrary case JSON. */
export function receiptInboxMappings(before:PlatformState,after:PlatformState):SignedReceiptInboxSupplement[]{
 const output:SignedReceiptInboxSupplement[]=[];
 for(const [key,r]of Object.entries(after.serviceInbox)){
  if(!key.startsWith('signed-receipt/'))continue;const old=before.serviceInbox[key];
  if(old&&canonicalJson(old)===canonicalJson(r))continue;
  const row=project(after,key,r,!!old);
  if(old){const prior=project(before,key,old,true),identity=(x:SignedReceiptInboxRow)=>Object.fromEntries(Object.entries(x).filter(([k])=>!mutable.has(k)));
   if(canonicalJson(identity(prior))!==canonicalJson(identity(row))||prior.status==='accepted'&&canonicalJson(prior)!==canonicalJson(row))mappingRequired('serviceInbox/'+key,'immutable-original-or-accepted');
  }
  output.push({table:'signed_receipt_inbox',row});
 }
 for(const key of Object.keys(before.serviceInbox))if(key.startsWith('signed-receipt/')&&!after.serviceInbox[key])mappingRequired('serviceInbox/'+key,'original-deletion-forbidden');
 return output.sort((a,b)=>a.row.id.localeCompare(b.row.id));
}
/** Prepared-unit evidence IDs include receipt-only mutations, never just core table evidence refs. */
export function normalizedInboxEvidenceRefs(supplements:readonly {table:string;row:unknown}[]):string[]{
 return [...new Set(supplements.filter(s=>s.table==='signed_receipt_inbox').map(s=>{const id=(s.row as SignedReceiptInboxRow).receipt_id;if(!uuid.test(id))mappingRequired('signed_receipt_inbox','receipt_id');return id;}))].sort();
}
