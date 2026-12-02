import type {RelationalTransaction} from '../../src/relational.js';

/** Test-only SQL adapter. Real HTTP/signatures/helper execute; NO PostgreSQL or DDL executes. */
export type ReceiptHttpRow=Record<string,unknown>;
type Call={sql:string;values:unknown[];write:boolean};
const ns=['issuer','environment','instance_ref','epoch'];
const factFields=['kind','subject_id',...ns,'verification_method','source_ref','payload_digest','target_digest','raw_digest','event_id','issued_at','expires_at'];
const same=(a:ReceiptHttpRow,b:ReceiptHttpRow,keys:string[])=>keys.every(k=>a[k]===b[k]);
export function receiptHttpDatabase(){
 const registry:ReceiptHttpRow[]=[],originals:ReceiptHttpRow[]=[],conflicts:ReceiptHttpRow[]=[],revocations=new Set<string>(),calls:Call[]=[],events:string[]=[];
 let commits=0,transactions=0,rollbacks=0;
 let beforeCommit:((result:unknown)=>Promise<void>)|undefined;
 const tx:RelationalTransaction={
  async $queryRaw<T>(q:TemplateStringsArray,...values:unknown[]):Promise<T>{
   const sql=q.join('?');calls.push({sql,values,write:false});
   if(sql.includes('pg_advisory_xact_lock'))return [] as T;
   if(sql.includes('FROM anygrok_business.normalized_receipt_originals o JOIN')){
    if(!sql.includes('e.revoked_at IS NULL')||!sql.includes('normalized_evidence_revocations')||!sql.includes('IS NOT DISTINCT FROM (o.kind')||!sql.includes('o.expires_at>?::timestamptz'))throw Error('Current source lookup guards missing');
    const [id,env,now]=values;return originals.filter(o=>{const e=registry.find(e=>e.id===o.evidence_id);return o.evidence_id===id&&o.environment===env&&e&&e.revoked_at===null&&!revocations.has(String(id))&&String(o.issued_at)<=String(now)&&String(o.registered_at)<=String(now)&&String(o.expires_at)>String(now)&&same(o,e,factFields);}).map(r=>structuredClone(r)) as T;
   }
   if(sql.includes('FROM anygrok_business.normalized_receipt_originals')){
    if(sql.includes('AND raw_digest='))return originals.filter(o=>o.environment===values[0]&&o.raw_digest===values[1]&&o.raw_body_base64===values[2]&&o.signature===values[3]).map(r=>structuredClone(r)) as T;
    const keys=[...ns,'event_id'],row=Object.fromEntries(keys.map((k,i)=>[k,values[i]]));return originals.filter(o=>same(o,row,keys)).map(r=>structuredClone(r)) as T;
   }
   if(sql.includes('FROM anygrok_business.normalized_evidence_registry')){
    if(sql.includes('WHERE id='))return registry.filter(r=>r.id===values[0]).map(r=>structuredClone(r)) as T;
    const keys=sql.includes('AND source_ref=')?[...ns,'kind','source_ref']:[...ns,'event_id'],row=Object.fromEntries(keys.map((k,i)=>[k,values[i]]));return registry.filter(r=>same(r,row,keys)).map(r=>structuredClone(r)) as T;
   }
   throw Error('Unexpected receipt HTTP fixture query: '+sql);
  },
  async $executeRaw(q:TemplateStringsArray,...values:unknown[]):Promise<number>{
   const sql=q.join('?');calls.push({sql,values,write:true});if(/UPDATE|DELETE|TRUNCATE|REVOKE/.test(sql))throw Error('Immutable receipt facts cannot mutate');
   const m=sql.match(/INSERT INTO anygrok_business[.](\w+)\s*\(([^)]+)\)/);if(!m)throw Error('Unexpected DML');
   const columns=m[2]!.split(',').map(c=>c.trim());if(columns.length!==values.length)throw Error('SQL column/value arity mismatch');const row=Object.fromEntries(columns.map((c,i)=>[c,values[i]]));
   if(m[1]==='normalized_evidence_registry'){
    if(registry.some(r=>r.id===row.id))return 0;
    if(registry.some(r=>same(r,row,[...ns,'kind','source_ref'])||row.event_id!==null&&same(r,row,[...ns,'event_id'])))throw Error('Simulated unique violation');registry.push(row);
   }else if(m[1]==='normalized_receipt_originals'){
    if(originals.some(r=>r.evidence_id===row.evidence_id||same(r,row,[...ns,'event_id']))||!registry.some(r=>r.id===row.evidence_id))throw Error('Original requires unique registered evidence');originals.push(row);
   }else if(m[1]==='normalized_receipt_conflicts'){
    if(!registry.some(r=>r.id===row.original_evidence_id))throw Error('Conflict requires registered original');conflicts.push(row);
   }else throw Error('Unexpected receipt HTTP fixture write table');return 1;
  },
 };
 return{registry,originals,conflicts,revocations,calls,events,get commits(){return commits;},get transactions(){return transactions;},get rollbacks(){return rollbacks;},set beforeCommit(fn:((result:unknown)=>Promise<void>)|undefined){beforeCommit=fn;},async transaction<T>(fn:(tx:RelationalTransaction)=>Promise<T>):Promise<T>{
  const snapshot=structuredClone({registry,originals,conflicts});transactions++;events.push('begin');try{const result=await fn(tx);await beforeCommit?.(result);commits++;events.push('commit:'+commits);return result;}catch(error){registry.splice(0,registry.length,...snapshot.registry);originals.splice(0,originals.length,...snapshot.originals);conflicts.splice(0,conflicts.length,...snapshot.conflicts);rollbacks++;events.push('rollback');throw error;}
 }};
}
