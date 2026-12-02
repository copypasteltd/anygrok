import {generateKeyPairSync,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {describe,expect,test} from 'vitest';
import {signedReceiptEvidenceId} from '@anygrok/domain';
import {persistOriginalReceiptEnvelope,lookupOriginalReceiptEnvelope,type OriginalReceiptInput} from '../src/receipt-registry.js';
import {verifyRawEvidenceReceipt,type RawReceiptAuthority} from '../src/normalized-source-port.js';
import type {RelationalTransaction} from '../src/relational.js';

// Explicit SQL adapter fake ONLY: this does not execute PostgreSQL or prove DDL/concurrency.
type Row=Record<string,unknown>;
const at='2026-12-03T00:00:00.000Z',later='2026-12-03T00:10:00.000Z';
const ns=['issuer','environment','instance_ref','epoch'] as const;
const factFields=['kind','subject_id',...ns,'verification_method','source_ref','payload_digest','target_digest','raw_digest','event_id','issued_at','expires_at'];
const same=(a:Row,b:Row,keys:readonly string[])=>keys.every(k=>a[k]===b[k]);
function fakeTx(){
 const registry:Row[]=[],originals:Row[]=[],conflicts:Row[]=[],revocations=new Set<string>(),calls:{sql:string;values:unknown[];write:boolean}[]=[];
 let commits=0;let onLock:(()=>void)|undefined;
 const tx:RelationalTransaction={
  async $queryRaw<T>(q:TemplateStringsArray,...values:unknown[]):Promise<T>{
   const sql=q.join('?');calls.push({sql,values,write:false});
   if(sql.includes('pg_advisory_xact_lock')){onLock?.();return [] as T;}
   if(sql.includes('FROM anygrok_business.normalized_receipt_originals o JOIN')){
    expect(sql).toContain('e.revoked_at IS NULL');expect(sql).toContain('normalized_evidence_revocations');
    expect(sql).toContain('IS NOT DISTINCT FROM (o.kind');expect(sql).toContain('o.expires_at>?::timestamptz');
    const [id,env,now]=values;return originals.filter(o=>{const e=registry.find(e=>e.id===o.evidence_id);return o.evidence_id===id&&o.environment===env&&e&&e.revoked_at===null&&!revocations.has(String(id))&&String(o.issued_at)<=String(now)&&String(o.registered_at)<=String(now)&&String(o.expires_at)>String(now)&&same(o,e,factFields);}).map(r=>structuredClone(r)) as T;
   }
   if(sql.includes('FROM anygrok_business.normalized_receipt_originals')){
    if(sql.includes('AND raw_digest='))return originals.filter(o=>o.environment===values[0]&&o.raw_digest===values[1]&&o.raw_body_base64===values[2]&&o.signature===values[3]).map(r=>structuredClone(r)) as T;
    const match=Object.fromEntries([...ns,'event_id'].map((k,i)=>[k,values[i]]));return originals.filter(o=>same(o,match,[...ns,'event_id'])).map(r=>structuredClone(r)) as T;
   }
   if(sql.includes('FROM anygrok_business.normalized_evidence_registry')){
    if(sql.includes('WHERE id='))return registry.filter(r=>r.id===values[0]).map(r=>structuredClone(r)) as T;
    const keys=sql.includes('AND source_ref=')?[...ns,'kind','source_ref']:[...ns,'event_id'];
    const match=Object.fromEntries(keys.map((k,i)=>[k,values[i]]));return registry.filter(r=>same(r,match,keys)).map(r=>structuredClone(r)) as T;
   }
   throw Error('Unexpected SQL query: '+sql);
  },
  async $executeRaw(q:TemplateStringsArray,...values:unknown[]):Promise<number>{
   const sql=q.join('?');calls.push({sql,values,write:true});
   if(/UPDATE|DELETE|TRUNCATE|REVOKE/.test(sql))throw Error('Facts must remain immutable');
   const match=sql.match(/INSERT INTO anygrok_business[.](\w+)\s*\(([^)]+)\)/);if(!match)throw Error('Unexpected DML');
   const columns=match[2]!.split(',').map(s=>s.trim());expect(columns.length).toBe(values.length);
   const row:Row=Object.fromEntries(columns.map((c,i)=>[c,values[i]]));
   if(match[1]==='normalized_evidence_registry'){
    if(registry.some(r=>r.id===row.id))return 0;
    if(registry.some(r=>same(r,row,[...ns,'kind','source_ref'])||row.event_id!==null&&same(r,row,[...ns,'event_id'])))throw Error('Simulated unique violation: preflight failed');
    registry.push(row);
   }else if(match[1]==='normalized_receipt_originals'){
    if(originals.some(r=>r.evidence_id===row.evidence_id||same(r,row,[...ns,'event_id'])))throw Error('Simulated original uniqueness violation');
    if(!registry.some(r=>r.id===row.evidence_id))throw Error('Original needs registered evidence');originals.push(row);
   }else if(match[1]==='normalized_receipt_conflicts'){
    if(!registry.some(r=>r.id===row.original_evidence_id))throw Error('Conflict needs original registry fact');conflicts.push(row);
   }else throw Error('Unexpected INSERT table');return 1;
  },
 };
 return{tx,registry,originals,conflicts,revocations,calls,get commits(){return commits;},set onLock(fn:(()=>void)|undefined){onLock=fn;},async transaction<T>(fn:(t:RelationalTransaction)=>Promise<T>){const result=await fn(tx);commits++;return result;}};
}
function fixture(){
 const keys=generateKeyPairSync('ed25519'),authority:RawReceiptAuthority={issuer:'synthetic-source',keyId:'capture-key',environment:'synthetic',publicKey:keys.publicKey,method:'native_http_verifier',allowedKinds:['native_key_create_receipt','native_key_readback'],validUntil:'2027-01-01T00:00:00.000Z'};
 const receipt=(patch:Row={},pretty=false):OriginalReceiptInput=>{
  const envelope={schema_version:'anygrok.evidence-receipt.v1',event_id:'native-event/42',key_id:authority.keyId,kind:'native_key_create_receipt',subject_id:'operation/42',target_digest:'sha256:'+'a'.repeat(64),payload:{native_key_id:'88',command_digest:'sha256:'+'b'.repeat(64)},environment:authority.environment,instance:'native-one',epoch:'1',issued_at:at,expires_at:'2026-12-03T01:00:00.000Z',source_ref:'native-original/42',...patch};
  const rawBody=Buffer.from(JSON.stringify(envelope,null,pretty?2:undefined));return{rawBody,signature:sign(null,rawBody,keys.privateKey).toString('base64url'),environment:String(envelope.environment),authorities:[{...authority,environment:String(envelope.environment)}],now:at};
 };return{authority,receipt};
}
const persist=(db:ReturnType<typeof fakeTx>,i:OriginalReceiptInput)=>db.transaction(tx=>persistOriginalReceiptEnvelope(tx,i));
function seedRegistry(db:ReturnType<typeof fakeTx>,input:OriginalReceiptInput,patch:Row={}){
 const e=verifyRawEvidenceReceipt(input.rawBody,input.signature,input.environment,input.authorities,input.now);
 const row={id:e.id,kind:e.kind,subject_id:e.subjectId,environment:e.environment,instance_ref:e.instance,epoch:e.epoch,issuer:e.issuer,verification_method:e.method,source_ref:e.sourceRef,payload:JSON.stringify(e.payload),payload_digest:e.payloadDigest.slice(7),target_digest:e.targetDigest!.slice(7),raw_digest:e.rawDigest!.slice(7),event_id:e.eventId!,issued_at:e.issuedAt,expires_at:e.expiresAt,revoked_at:null,...patch};db.registry.push(row);return row;
}

describe('original receipt registry (fake SQL transaction + real Ed25519)',()=>{
 test('persists exact signed raw bytes and exact source metadata through actual normalized helper',async()=>{
  const f=fixture(),db=fakeTx(),input=f.receipt({},true),e=verifyRawEvidenceReceipt(input.rawBody,input.signature,input.environment,input.authorities,at);
  expect(await persist(db,input)).toEqual({status:'accepted',evidenceId:e.id,digest:e.payloadDigest,originalAck:false});
  expect(db.originals[0]).toMatchObject({evidence_id:e.id,raw_body_base64:Buffer.from(input.rawBody).toString('base64'),signature:input.signature,raw_digest:e.rawDigest!.slice(7),issuer:e.issuer,instance_ref:'native-one',epoch:'1',event_id:e.eventId,kind:e.kind,subject_id:e.subjectId,source_ref:e.sourceRef,key_id:'capture-key',registered_at:at});
  expect(db.registry).toHaveLength(1);expect(db.commits).toBe(1);expect(db.calls.find(c=>c.write)?.sql).toContain('normalized_evidence_registry');
 });
 test('same raw returns the original ACK without rewriting originals or normalized registry',async()=>{
  const f=fixture(),db=fakeTx(),input=f.receipt(),first=await persist(db,input),before=structuredClone([db.registry,db.originals]);db.calls.length=0;
  expect(await persist(db,input)).toEqual({...first,originalAck:true});expect([db.registry,db.originals]).toEqual(before);expect(db.calls.every(c=>!c.write)).toBe(true);
 });
 test.each([{instance:'native-two'},{epoch:'2'},{environment:'synthetic-other'}])('full v3 namespace admits independent original %j',async patch=>{
  const f=fixture(),db=fakeTx(),one=await persist(db,f.receipt()),two=await persist(db,f.receipt(patch));
  expect(two.status).toBe('accepted');expect(two.evidenceId).not.toBe(one.evidenceId);expect(db.originals).toHaveLength(2);expect(db.conflicts).toHaveLength(0);
 });
 test.each([{kind:'native_key_readback'},{payload:{native_key_id:'89'}},{source_ref:'other-source'},{subject_id:'other-operation'},{target_digest:'sha256:'+'c'.repeat(64)}])('same full event with changed fact quarantines and commits %j',async patch=>{
  const f=fixture(),db=fakeTx(),input=f.receipt(),first=await persist(db,input),before=structuredClone([db.registry,db.originals]);
  const changed=f.receipt(patch),result=await persist(db,changed);expect(result).toEqual({status:'conflict',evidenceId:first.evidenceId,digest:first.digest,reason:'original_event_conflict'});
  expect(db.conflicts[0]).toMatchObject({original_evidence_id:first.evidenceId,raw_body_base64:Buffer.from(changed.rawBody).toString('base64'),signature:changed.signature});expect([db.registry,db.originals]).toEqual(before);expect(db.commits).toBe(2);
 });
 test('semantically identical JSON with changed signed raw encoding is a conflict, not a new original',async()=>{
  const f=fixture(),db=fakeTx(),first=await persist(db,f.receipt());expect(await persist(db,f.receipt({},true))).toMatchObject({status:'conflict',digest:first.digest});expect(db.originals).toHaveLength(1);
 });
 test('repeated conflicts append distinct quarantine rows and never revoke original facts',async()=>{
  const f=fixture(),db=fakeTx();await persist(db,f.receipt());const changed=f.receipt({payload:{native_key_id:'89'}});await persist(db,changed);await persist(db,changed);
  expect(new Set(db.conflicts.map(r=>r.id)).size).toBe(2);expect(db.revocations.size).toBe(0);expect(db.registry[0]!.revoked_at).toBeNull();expect(db.calls.some(c=>c.write&&/UPDATE|DELETE|REVOKE/.test(c.sql))).toBe(false);
 });
 test('preexisting registry source tuple with another payload quarantines before unique violation',async()=>{
  const f=fixture(),db=fakeTx(),prior=seedRegistry(db,f.receipt({event_id:'older-event',payload:{native_key_id:'89'}}));
  expect(await persist(db,f.receipt())).toEqual({status:'conflict',evidenceId:prior.id,digest:'sha256:'+prior.payload_digest,reason:'registry_source_conflict'});expect(db.originals).toHaveLength(0);expect(db.calls.filter(c=>c.write)).toHaveLength(1);
 });
 test('preexisting full-event changed kind is quarantined even though its evidence ID differs',async()=>{
  const f=fixture(),db=fakeTx(),prior=seedRegistry(db,f.receipt({kind:'native_key_readback'}));expect(await persist(db,f.receipt())).toMatchObject({status:'conflict',reason:'registry_event_conflict',evidenceId:prior.id});expect(db.originals).toHaveLength(0);
 });
 test('preexisting incompatible evidence primary key is quarantined before normalized insertion',async()=>{
  const f=fixture(),db=fakeTx(),input=f.receipt(),prior=seedRegistry(db,input,{event_id:null,source_ref:'older-source',payload_digest:'d'.repeat(64)});
  expect(await persist(db,input)).toMatchObject({status:'conflict',reason:'registry_identity_conflict',evidenceId:prior.id});expect(db.conflicts).toHaveLength(1);
 });
 test('matching registry without originals can record only the authenticated exact existing fact',async()=>{
  const f=fixture(),db=fakeTx(),input=f.receipt(),prior=seedRegistry(db,input);expect(await persist(db,input)).toMatchObject({status:'accepted',evidenceId:prior.id,originalAck:true});expect(db.registry).toHaveLength(1);expect(db.originals).toHaveLength(1);
 });
 test('legacy null namespace is distinct from a scoped event, but duplicate null event still conflicts',async()=>{
  const f=fixture(),db=fakeTx(),legacy=f.receipt({instance:undefined,epoch:undefined}),one=await persist(db,legacy),two=await persist(db,f.receipt());
  expect(one.evidenceId).toBe(signedReceiptEvidenceId(f.authority.issuer,'synthetic','native-event/42','native_key_create_receipt'));expect(two.evidenceId).not.toBe(one.evidenceId);
  expect(await persist(db,f.receipt({instance:undefined,epoch:undefined,kind:'native_key_readback'}))).toMatchObject({status:'conflict',evidenceId:one.evidenceId});
 });
 test('real signature, authority, namespace and stale-new checks reject without any database writes',async()=>{
  const f=fixture();for(const input of [(()=>{const i=f.receipt();i.rawBody=Buffer.from(Buffer.from(i.rawBody).toString().replace('88','89'));return i;})(),{...f.receipt(),signature:sign(null,Buffer.from('wrong-bytes'),generateKeyPairSync('ed25519').privateKey).toString('base64url')},{...f.receipt(),authorities:[]},{...f.receipt(),environment:'wrong-environment'},f.receipt({instance:'',epoch:''}),{...f.receipt(),now:later}]){const db=fakeTx();await expect(persist(db,input)).rejects.toThrow();expect(db.calls.every(c=>!c.write)).toBe(true);expect(db.commits).toBe(0);}
 });
 test('historical same-raw POST returns only registered original ACK, never renews signed expiry',async()=>{
  const f=fixture(),db=fakeTx(),input=f.receipt(),first=await persist(db,input),before=structuredClone([db.registry,db.originals]);db.calls.length=0;
  expect(await persist(db,{...input,now:later})).toEqual({...first,originalAck:true});expect([db.registry,db.originals]).toEqual(before);expect(db.calls.every(c=>!c.write)).toBe(true);
  expect(await lookupOriginalReceiptEnvelope(db.tx,{evidenceId:first.evidenceId,environment:'synthetic',now:later})).toMatchObject({rawBody:input.rawBody,signature:input.signature,registeredAt:at,issuedAt:at,expiresAt:'2026-12-03T01:00:00.000Z'});
 });
 test('historical recovery and duplicate ACK reject revoked, expired, changed-authority or forged metadata',async()=>{
  const f=fixture();for(const mode of ['revoked','separate-revocation','expired','authority','metadata','new-old-bytes']){const db=fakeTx(),input=f.receipt(),r=await persist(db,input);let now=later,authorities=input.authorities;
   if(mode==='revoked')db.registry[0]!.revoked_at=at;if(mode==='separate-revocation')db.revocations.add(r.evidenceId);if(mode==='expired')now='2026-12-03T01:00:00.000Z';if(mode==='authority')authorities=[{...f.authority,validUntil:later}];if(mode==='metadata')db.registry[0]!.subject_id='forged-subject';
   const attempted=mode==='new-old-bytes'?f.receipt({event_id:'new-but-stale'}):input;db.calls.length=0;await expect(persist(db,{...attempted,now,authorities})).rejects.toThrow();expect(db.calls.every(c=>!c.write)).toBe(true);
  }
 });
 test('exact event locks and source preflight queries are bounded parameterized and namespace-complete',async()=>{
  const f=fixture(),db=fakeTx(),input=f.receipt({event_id:"event'); DROP TABLE receipt; --",source_ref:"source'); DELETE FROM receipts; --"});await persist(db,input);
  const locks=db.calls.filter(c=>c.sql.includes('pg_advisory_xact_lock'));expect(locks).toHaveLength(2);expect(JSON.parse(String(locks[0]!.values[0]))).toEqual(['original-receipt-event/v3','synthetic-source','synthetic','native-one','1',"event'); DROP TABLE receipt; --"]);
  for(const c of db.calls){expect(c.sql).not.toContain('DROP TABLE receipt');expect(c.sql).not.toContain('DELETE FROM receipts');if(!c.write&&!c.sql.includes('pg_advisory_xact_lock'))expect(c.sql.includes('LIMIT 1')||c.sql.includes('WHERE id=?::uuid')).toBe(true);}
  const scoped=db.calls.filter(c=>c.sql.includes('AND instance_ref IS NOT DISTINCT FROM'));expect(scoped.length).toBeGreaterThanOrEqual(3);for(const c of scoped)expect(c.sql).toContain('epoch IS NOT DISTINCT FROM');
 });
 test('fresh same-raw ACK also rejects current revocation without changing original facts',async()=>{
  const f=fixture(),db=fakeTx(),input=f.receipt(),first=await persist(db,input);db.revocations.add(first.evidenceId);const before=structuredClone([db.registry,db.originals]);db.calls.length=0;await expect(persist(db,input)).rejects.toThrow('ORIGINAL_RECEIPT_NOT_CURRENT');expect([db.registry,db.originals]).toEqual(before);expect(db.calls.every(c=>!c.write)).toBe(true);
 });
 test('legacy no-event registry source conflict is quarantined before its null-safe unique constraint',async()=>{
  const f=fixture(),db=fakeTx(),input=f.receipt({instance:undefined,epoch:undefined}),prior=seedRegistry(db,input,{id:'99d68c6c-b488-58bc-a641-eaf627c956e2',event_id:null,raw_digest:null,payload_digest:'e'.repeat(64)});expect(await persist(db,input)).toMatchObject({status:'conflict',reason:'registry_source_conflict',evidenceId:prior.id});expect(db.originals).toHaveLength(0);expect(db.conflicts).toHaveLength(1);expect(db.commits).toBe(1);
 });
 test('caller mutable byte buffer is snapshotted before lock awaits',async()=>{
  const f=fixture(),db=fakeTx(),input=f.receipt(),before=Buffer.from(input.rawBody);db.onLock=()=>{input.rawBody.fill(0);};await persist(db,input);expect(db.originals[0]!.raw_body_base64).toBe(before.toString('base64'));
 });
});

test('migration source contract ONLY (NOT real PostgreSQL): exact column discovery, null-safe namespaces, immutable verifier-only tables',()=>{
 const ddl=readFileSync(new URL('../prisma/migrations/202612030002_receipt_namespace/migration.sql',import.meta.url),'utf8');
 expect(ddl).toContain('FROM pg_catalog.pg_constraint c');expect(ddl).toContain('unnest(c.conkey)');expect(ddl).toContain('JOIN pg_catalog.pg_attribute');expect(ddl).toContain("ARRAY['environment','issuer','kind','source_ref']");expect(ddl).toContain('IF matches<>1');expect(ddl).toContain('DROP CONSTRAINT %I');
 expect(ddl).toContain('UNIQUE NULLS NOT DISTINCT(issuer,environment,instance_ref,epoch,kind,source_ref)');expect(ddl).toContain('normalized_evidence_registry(issuer,environment,instance_ref,epoch,event_id) NULLS NOT DISTINCT');expect(ddl).toContain('WHERE event_id IS NOT NULL');
 for(const table of ['normalized_receipt_originals','normalized_receipt_conflicts']){expect(ddl).toContain('BEFORE UPDATE OR DELETE ON anygrok_business.'+table);expect(ddl).toContain('BEFORE TRUNCATE ON anygrok_business.'+table);}
 expect(ddl).toContain('FROM PUBLIC,anygrok_runtime,anygrok_backup_reader');expect(ddl).toContain('GRANT SELECT,INSERT ON');expect(ddl).toContain('TO anygrok_evidence_verifier');expect(ddl).not.toMatch(/GRANT .* TO anygrok_runtime|UPDATE anygrok_business|DELETE FROM|SECURITY DEFINER/);
});
