import {test,expect} from 'vitest';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {RelationalRepositories,RelationalUnitOfWork,syncNormalizedIdentityAndAudit,requireNormalizedJournals,NORMALIZED_CORE_TABLES,stableUuid,type RelationalTransaction} from '../src/relational.js';
import {syncNormalizedNamespaces} from '../src/namespace-repository.js';
import {seed} from './store-cases.js';
import {assertRuntimeDatabaseRole} from '../src/postgres-store.js';
import {PaymentCommandRepository,VerifiedFinancialFactRepository} from '../src/financial-repositories.js';
function fake(){const calls:{sql:string;values:unknown[]}[]=[];const answers:unknown[]=[];const tx:RelationalTransaction={async $executeRaw(q,...values){calls.push({sql:q.join('?'),values});return 1;},async $queryRaw<T>(q:TemplateStringsArray,...values:unknown[]):Promise<T>{calls.push({sql:q.join('?'),values});return (answers.shift()??[]) as T;}};return {tx,calls,answers};}
test('financial source repository rejects quote partition mismatch and usage-only debit verification before SQL',async()=>{
 const {tx,calls}=fake(),repo=new PaymentCommandRepository(tx);
 await expect(repo.insertQuote({gross:'5',fee:'1',tax:'1',net:'4'} as never)).rejects.toMatchObject({code:'INVALID_STATE'});
 await expect(new VerifiedFinancialFactRepository(tx).insertDebitVerification({authority:'usage_only'} as never)).rejects.toMatchObject({code:'INVALID_STATE'});expect(calls).toHaveLength(0);
});
test('financial receipt write persists merchant, namespace, original transaction and exact amount as separate columns',async()=>{
 const {tx,calls}=fake();await new VerifiedFinancialFactRepository(tx).insertPaymentReceipt({id:randomUUID(),attemptId:randomUUID(),instanceId:randomUUID(),merchantRef:'synthetic:merchant',providerTransactionRef:'synthetic:cash-1',currency:'SYNTHETIC',gross:'12.340000000001',confirmedAt:'2026-12-02T00:00:00.000Z',evidenceRef:'synthetic:server-receipt',classification:'expected'});
 expect(calls[0]!.sql).toContain('provider_transaction_ref,currency,gross');expect(calls[0]!.values).toContain('12.340000000001');expect(calls[0]!.sql).not.toContain('synthetic:cash-1');
});
test('production role gate fails closed for owner, missing result or effective financial privileges',async()=>{
 for(const answer of [[],[{safe:false}]]){const {tx,answers,calls}=fake();answers.push(answer);await expect(assertRuntimeDatabaseRole(tx)).rejects.toMatchObject({code:'INVALID_CONFIG'});expect(calls[0]!.sql).toContain('has_any_column_privilege');expect(calls[0]!.sql).toContain('NOT r.rolbypassrls');}
 const {tx,answers}=fake();answers.push([{safe:true}]);await expect(assertRuntimeDatabaseRole(tx)).resolves.toBeUndefined();
});
test('all 66 documented table names exist in executable migration; none is a generic record JSON table',async()=>{
 const sql=await readFile(new URL('../prisma/migrations/202612020002_normalized_core/migration.sql',import.meta.url),'utf8');
 const names=[...sql.matchAll(/CREATE TABLE ([a-z_]+)/g)].map(m=>m[1]);expect(names.sort()).toEqual([...NORMALIZED_CORE_TABLES].sort());expect(names).toHaveLength(66);
 expect(sql).toContain('ON DELETE RESTRICT');expect(sql).toContain('EXCLUDE USING gist');expect(sql).toContain('CREATE DOMAIN amount AS numeric');expect(sql).not.toMatch(/CREATE EXTENSION/);expect(sql).not.toMatch(/DO $ /);
});
test('runtime grants cannot directly write financial or verified receipt tables or execute generic post',async()=>{
 const grants=await readFile(new URL('../prisma/migrations/202612020003_storage_guards/migration.sql',import.meta.url),'utf8');
 expect(grants).toContain('anygrok_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT');
 for(const line of grants.split('\n').filter(l=>l.startsWith('GRANT')&&l.includes('TO anygrok_runtime'))){expect(line).not.toMatch(/journals|journal_lines|ledger_balances|debit_verifications|policy_versions/);}
 const builders=await readFile(new URL('../prisma/migrations/202612020004_restricted_builders/migration.sql',import.meta.url),'utf8');
 expect(builders).toContain('RECEIPT_SCOPE_OR_QUOTE_MISMATCH');expect(builders).toContain('DEBIT_PROOF_OR_SCOPE_MISMATCH');expect(builders).not.toMatch(/GRANT EXECUTE ON FUNCTION .*post_journal/);
});
test('typed native source persists exact raw lexemes and never interpolates caller values into SQL',async()=>{
 const {tx,calls}=fake(),repos=new RelationalRepositories(tx),canary="x';DROP TABLE journals;--";
 await repos.insertNativeSource({id:randomUUID(),instanceId:randomUUID(),rowKey:canary,payloadDigest:'a'.repeat(64),evidenceRef:'synthetic:evidence',requestId:null,apiKeyId:null,userId:'9223372036854775807',accountId:null,actualCost:'0.0000000001',totalCost:null,metering:{count:'9007199254740993'},occurredAt:null,fetchedAt:'2026-12-02T00:00:00.000Z',contractDigest:'b'.repeat(64),observation:'source_only'});
 expect(calls[0]!.sql).not.toContain(canary);expect(calls[0]!.values).toContain(canary);expect(calls[0]!.values).toContain('0.0000000001');expect(calls[0]!.sql).not.toContain('debit_verifications');
});
test('identity normalization writes actual typed table and rejects same identity bound to another user',async()=>{
 const {tx,calls,answers}=fake(),after=seed(),id=randomUUID();after.users[id]={id,userId:id,subject:'stable',name:'Synthetic',roles:[],status:'active',consumerId:null,supplierId:null,createdAt:'2026-12-02T00:00:00.000Z',revision:'1',locale:'en',timezone:'UTC'};after.identities.x={userId:id,provider:'x',subject:'stable'};
 answers.push([{user_id:randomUUID()}]);await expect(syncNormalizedIdentityAndAudit(tx,undefined,after,'synthetic')).rejects.toMatchObject({code:'INVALID_STATE'});
 expect(calls.some(c=>c.sql.includes('INSERT INTO anygrok_business.external_identities'))).toBe(true);expect(calls.some(c=>c.sql.includes('INSERT INTO anygrok_business.platform_users'))).toBe(true);
});
test('production journal cannot be copied into runtime JSON without actual normalized posted row',async()=>{
 const {tx}=fake(),before=seed(),after=seed();before.demo=after.demo=false;after.journals[randomUUID()]={business_key:'invented',currency:'SYNTHETIC',lines:[]};await expect(requireNormalizedJournals(tx,before,after)).rejects.toMatchObject({code:'INVALID_STATE'});
});
test('opaque deterministic journal IDs are verified against the same mapped posted row and every immutable line',async()=>{
 const before=seed(),after=seed();before.demo=after.demo=false;const journalId='synthetic-bonus-journal-original',policy=randomUUID(),owner=randomUUID(),line={owner,account:'prepaid_bonus',side:'credit',normal:'credit',amount:'10'};after.financialPolicies[policy]={payload:{currency_code:'SYNTHETIC'}};after.journals[journalId]={business_key:'synthetic-bonus/original',policy_id:policy,lines:[line]};
 const a=fake();a.answers.push([{business_key:'synthetic-bonus/original',state:'posted',currency:'SYNTHETIC'}],[line]);await expect(requireNormalizedJournals(a.tx,before,after)).resolves.toBeUndefined();const mapped=stableUuid('platform-opaque-id/v2',journalId);expect(a.calls[0]!.values).toEqual([mapped]);expect(a.calls[1]!.values).toEqual([mapped]);
 const b=fake();b.answers.push([{business_key:'synthetic-bonus/original',state:'posted',currency:'SYNTHETIC'}],[{...line,amount:'11'}]);await expect(requireNormalizedJournals(b.tx,before,after)).rejects.toMatchObject({code:'INVALID_STATE'});
});
test('normalized journal owners preserve platform and map legacy or uppercase UUID source identities exactly',async()=>{for(const owner of ['platform','synthetic-legacy-owner',randomUUID().toUpperCase()]){const before=seed(),after=seed();before.demo=after.demo=false;const id=randomUUID(),policy=randomUUID(),mapped=owner==='platform'?owner:/^[a-f0-9-]{36}$/i.test(owner)?owner.toLowerCase():stableUuid('platform-opaque-id/v2',owner);after.financialPolicies[policy]={payload:{currency_code:'SYNTHETIC'}};after.journals[id]={business_key:'synthetic-owner/'+owner,policy_id:policy,lines:[{owner,account:'prepaid_bonus',side:'credit',normal:'credit',amount:'10'}]};const {tx,answers}=fake();answers.push([{business_key:'synthetic-owner/'+owner,state:'posted',currency:'SYNTHETIC'}],[{owner:mapped,account:'prepaid_bonus',side:'credit',normal:'credit',amount:'10'}]);await expect(requireNormalizedJournals(tx,before,after)).resolves.toBeUndefined();}});
test('unit of work bounds lock wait and forwards callback once, never retries uncertain commit',async()=>{
 let transactions=0,callbacks=0;const {tx,calls}=fake();const db={...tx,async $transaction<T>(fn:(t:RelationalTransaction)=>Promise<T>){transactions++;await fn(tx);throw Error('synthetic lost ACK');}};
 await expect(new RelationalUnitOfWork(db).transaction(async()=>{callbacks++;return true;})).rejects.toMatchObject({code:'DATABASE_ERROR'});expect(transactions).toBe(1);expect(callbacks).toBe(1);expect(calls[0]!.sql).toContain('lock_timeout');
});
test('native mapping bridge refuses missing namespace instead of inventing verified fields',async()=>{
 const {tx}=fake(),s=seed();s.demo=false;s.consumers.x={consumer_id:randomUUID(),user_id:randomUUID(),native_user_id:'1'};await expect(syncNormalizedNamespaces(tx,undefined,s)).rejects.toMatchObject({code:'INVALID_STATE'});
});
