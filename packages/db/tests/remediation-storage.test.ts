import { test,expect,afterEach } from 'vitest';
import { createHash,randomUUID } from 'node:crypto';
import { mkdtemp,rm,chmod } from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import { MemoryStore,FileStore,PostgresStore } from '../src/index.js';
import {assertStateTransition,exactAmount} from '../src/invariants.js';
import {canonicalJson,cloneState,parseEnvelope} from '../src/json.js';
import {seed} from './store-cases.js';
const roots:string[]=[];afterEach(async()=>{for(const root of roots.splice(0))await rm(root,{recursive:true,force:true});});
function audit(){return {audit_id:randomUUID(),action:'synthetic.test',target_type:'test',target_id:'none',actor_ref:'service:synthetic',occurred_at:'2026-12-02T00:00:00.000Z',outcome:'denied'};}
for(const driver of ['memory','file'] as const){
 test(driver+' rejects changed/removed/reordered audit history and rolls back unrelated mutations',async()=>{
  const state=seed();state.audit=[audit(),audit()];
  let store:MemoryStore|FileStore;
  if(driver==='memory')store=new MemoryStore({seed:state,demo:true});else{const root=await mkdtemp(path.join(tmpdir(),'anygrok-immutable-'));roots.push(root);await chmod(root,0o700);store=await FileStore.open({seed:state,demo:true,filePath:path.join(root,'state.runtimestate')});}
  try{for(const mutate of [(s:typeof state)=>{s.audit[0]!.action='rewritten';},(s:typeof state)=>{s.audit.pop();},(s:typeof state)=>{s.audit.reverse();}]){
   await expect(store.transaction(s=>{s.configs.forbidden={value:'no'};mutate(s);})).rejects.toMatchObject({code:'INVALID_STATE'});
   expect((await store.read()).audit).toEqual(state.audit);expect((await store.read()).configs.forbidden).toBeUndefined();
  }
  await store.transaction(s=>{s.audit.push(audit());});expect((await store.read()).audit).toHaveLength(3);
  }finally{await store.close();}
 });
}
test('sent financial intents connector namespace and send fences cannot be rewritten',()=>{
 const before=seed();before.operations.op={first_send_at:'2026-12-02T00:00:00.000Z',intent:{amount:'1'},intent_digest:'synthetic',connector_binding:{merchant:'one'},remote_effect:'may_have_sent',send_fence:'2'};
 for(const mutate of [(r:Record<string,unknown>)=>{r.intent={amount:'2'};},(r:Record<string,unknown>)=>{r.connector_binding={merchant:'two'};},(r:Record<string,unknown>)=>{r.send_fence='1';},(r:Record<string,unknown>)=>{r.remote_effect='not_sent';}]){const after=cloneState(before);mutate(after.operations.op!);expect(()=>assertStateTransition(before,after)).toThrow();}
});
test('evidence permits audited one-way revocation but never reactivation or payload rewrite',()=>{
 const before=seed();before.evidenceRecords.e={evidence_id:'e',payload:{fact:'original'},status:'verified',revoked_at:null,revision:'1'};const after=cloneState(before);
 after.evidenceRecords.e!.status='revoked';after.evidenceRecords.e!.revoked_at='2026-12-02T01:00:00.000Z';after.evidenceRecords.e!.revision='2';
 expect(()=>assertStateTransition(before,after)).toThrow(/audited-one-way/);after.audit.push({...audit(),target_id:'e'});expect(()=>assertStateTransition(before,after)).not.toThrow();
 const reactivated=cloneState(after);reactivated.evidenceRecords.e!.status='verified';reactivated.evidenceRecords.e!.revoked_at=null;expect(()=>assertStateTransition(after,reactivated)).toThrow(/revocation-final/);
 after.evidenceRecords.e!.payload={fact:'forged'};expect(()=>assertStateTransition(before,after)).toThrow(/immutable-facts/);
});
test('posted journals retain permanent keys and immutable lines even if caller bypasses engine',async()=>{
 const s=seed(),id=randomUUID();s.journals[id]={journal_id:id,business_key:'once',currency:'SYNTHETIC',status:'posted',lines:[{owner:'platform',account:'clearing',normal:'debit',side:'debit',amount:'1'},{owner:'platform',account:'liability',normal:'credit',side:'credit',amount:'1'}]};
 s.ledgerAccounts[JSON.stringify(['platform','clearing','SYNTHETIC'])]={balance:'1'};s.ledgerAccounts[JSON.stringify(['platform','liability','SYNTHETIC'])]={balance:'1'};
 const store=new MemoryStore({seed:s,demo:true});try{
  await expect(store.transaction(n=>{delete n.journals[id];})).rejects.toMatchObject({code:'INVALID_STATE'});
  await expect(store.transaction(n=>{n.journals[id]!.business_key='different';})).rejects.toMatchObject({code:'INVALID_STATE'});
  await expect(store.transaction(n=>{n.journals.other={...n.journals[id]!};})).rejects.toMatchObject({code:'INVALID_STATE'});
  await expect(store.transaction(n=>{n.ledgerAccounts[JSON.stringify(['platform','clearing','SYNTHETIC'])]!.balance='2';})).rejects.toMatchObject({code:'INVALID_STATE'});
 }finally{await store.close();}
});
test('quote immutable terms cannot be rewritten while legal acceptance/link transitions remain writable',()=>{
 const before=seed();before.quotes.q={quote_id:'q',terms:{gross:'1'},quote_digest:'synthetic',state:'issued',issued_at:'synthetic',expires_at:'future'};
 const after=cloneState(before);after.quotes.q!.state='linked';after.quotes.q!.accepted_at='now';after.quotes.q!.linked_order_id='payment';expect(()=>assertStateTransition(before,after)).not.toThrow();
 (after.quotes.q!.terms as Record<string,unknown>).gross='2';expect(()=>assertStateTransition(before,after)).toThrow(/immutable-history/);
});
test('permanent native namespace rejects same native object with two consumers but separates generations',()=>{
 const before=seed();before.demo=false;before.consumers.a={consumer_id:'a',native_user_id:'9007199254740993',environment:'synthetic',native_instance:'one',native_epoch:'1'};
 const after=cloneState(before);after.consumers.b={...after.consumers.a!,consumer_id:'b'};
 expect(()=>assertStateTransition(before,after)).toThrow(/reverse-unique/);after.consumers.b!.native_epoch='2';expect(()=>assertStateTransition(before,after)).not.toThrow();
 after.consumers.a!.native_epoch='2';expect(()=>assertStateTransition(before,after)).toThrow();
});
test('production native mappings missing environment and foreign owners are rejected',()=>{
 const before=seed();before.demo=false;const after=cloneState(before);after.consumers.a={consumer_id:'a',native_user_id:'1',native_instance:'one',native_epoch:'1'};
 expect(()=>assertStateTransition(before,after)).toThrow(/namespace-required/);after.consumers.a!.environment='synthetic';after.consumers.a!.user_id='absent';expect(()=>assertStateTransition(before,after)).toThrow(/foreign-key/);
});
test('economic resource key cannot be duplicated under another owner after restore',()=>{
 const before=seed(),after=cloneState(before);after.supplies.a={economic_subject_key:'same',resource_id:'a'};after.supplies.b={economic_subject_key:'same',resource_id:'b'};
 expect(()=>assertStateTransition(before,after)).toThrow(/permanent-unique/);
});
test('amount validation rejects exponent, negative zero, excess scale and silent rounding',()=>{
 for(const amount of ['1e2','-0','0.0000000000001','1.0000000000000','NaN','Infinity',' 1','+1'])expect(()=>exactAmount(amount,true)).toThrow();
 expect(exactAmount('99999999999999999999999999.123456789012')).toBe(99999999999999999999999999123456789012n);
});
test('old v1 digest verifies original bytes before new dictionaries hydrate; tampering is never fixed',()=>{
 const old=seed();delete (old as unknown as Record<string,unknown>).evidenceRecords;
 const original={format:'anygrok-runtime-state',version:1,revision:'4',payload:old};const digest='sha256:'+createHash('sha256').update(canonicalJson(original)).digest('hex');
 const read=parseEnvelope(canonicalJson({...original,digest}));expect(read.payload.evidenceRecords).toEqual({});expect(read.digest).toBe(digest);
 old.configs.tamper={value:'bad'};expect(()=>parseEnvelope(canonicalJson({...original,digest}))).toThrow(/integrity/);
});
test('production isolation is checked before importing Prisma or using a network connection',async()=>{
 const s=seed();s.demo=false;
 await expect(PostgresStore.open({seed:s,demo:false,databaseUrl:'postgresql://synthetic.invalid/anygrok_test',environment:'synthetic'})).rejects.toMatchObject({code:'INVALID_CONFIG'});
 await expect(PostgresStore.open({seed:s,demo:false,databaseUrl:'postgresql://synthetic.invalid/same',nativeDatabaseUrl:'postgresql://other@synthetic.invalid/same',environment:'synthetic'})).rejects.toMatchObject({code:'INVALID_CONFIG'});
});
