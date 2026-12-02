import {test,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
const authorized=process.env.ANYGROK_RUN_POSTGRES_TESTS==='1'&&!!process.env.ANYGROK_TEST_DATABASE_URL&&!!process.env.ANYGROK_TEST_RUNTIME_DATABASE_URL;
if(!authorized){test.skip('normalized PostgreSQL negatives skipped: requires explicitly authorized disposable migrated PG17 owner+runtime URLs',()=>{});}else{
 test('authorized PG17 checks real role, unique/FK, immutable audit, journal permissions and transaction locks',async()=>{
  const mod=await import(new URL('../generated/client/index.js',import.meta.url).href);const owner=new mod.PrismaClient({datasourceUrl:process.env.ANYGROK_TEST_DATABASE_URL,log:[]});const runtime=new mod.PrismaClient({datasourceUrl:process.env.ANYGROK_TEST_RUNTIME_DATABASE_URL,log:[]});
  const id=randomUUID(),identity=randomUUID(),audit=randomUUID(),instance=randomUUID(),subject='synthetic-'+randomUUID();
  try{
   const role=await runtime.$queryRaw`SELECT current_user AS role,has_table_privilege(current_user,'anygrok_business.audit_events','UPDATE,DELETE') AS audit_mutation,has_table_privilege(current_user,'anygrok_business.journals','INSERT,UPDATE,DELETE') AS journal_mutation`;
   expect(role[0].audit_mutation).toBe(false);expect(role[0].journal_mutation).toBe(false);
   await owner.$executeRaw`INSERT INTO anygrok_business.platform_users(id,status,created_at) VALUES(${id}::uuid,'active',CURRENT_TIMESTAMP)`;
   await owner.$executeRaw`INSERT INTO anygrok_business.external_identities(id,user_id,environment,provider,stable_subject,verified_at) VALUES(${identity}::uuid,${id}::uuid,'synthetic-integration','synthetic',${subject},CURRENT_TIMESTAMP)`;
   await expect(owner.$executeRaw`INSERT INTO anygrok_business.external_identities(id,user_id,environment,provider,stable_subject,verified_at) VALUES(${randomUUID()}::uuid,${id}::uuid,'synthetic-integration','synthetic',${subject},CURRENT_TIMESTAMP)`).rejects.toBeDefined();
   await expect(owner.$executeRaw`INSERT INTO anygrok_business.external_identities(id,user_id,environment,provider,stable_subject,verified_at) VALUES(${randomUUID()}::uuid,${randomUUID()}::uuid,'synthetic-integration','synthetic','orphan',CURRENT_TIMESTAMP)`).rejects.toBeDefined();
   await runtime.$executeRaw`INSERT INTO anygrok_business.audit_events(id,actor_service_ref,action,subject_type,correlation_id,payload_redacted,event_digest,occurred_at) VALUES(${audit}::uuid,'service:synthetic-integration','synthetic.negative','test',${randomUUID()}::uuid,'{}'::jsonb,${audit.replaceAll('-','').padEnd(64,'a')}::anygrok_business.digest256,CURRENT_TIMESTAMP)`;
   await expect(runtime.$executeRaw`UPDATE anygrok_business.audit_events SET action='tampered' WHERE id=${audit}::uuid`).rejects.toBeDefined();
   await expect(runtime.$executeRaw`DELETE FROM anygrok_business.audit_events WHERE id=${audit}::uuid`).rejects.toBeDefined();
   await expect(owner.$executeRaw`UPDATE anygrok_business.audit_events SET action='tampered' WHERE id=${audit}::uuid`).rejects.toBeDefined();
   await expect(runtime.$executeRaw`INSERT INTO anygrok_business.debit_verifications(id,consumer_id,instance_id,economic_debit_key,decision,authority,evidence_ref) VALUES(${randomUUID()}::uuid,${randomUUID()}::uuid,${randomUUID()}::uuid,'fake','verified','usage_only','synthetic')`).rejects.toBeDefined();
   await expect(runtime.$executeRaw`UPDATE anygrok_business.journals SET payload_digest=${'a'.repeat(64)}::anygrok_business.digest256 WHERE id=${randomUUID()}::uuid`).rejects.toBeDefined();
   let release!:()=>void;let locked!:()=>void;const acquired=new Promise<void>(r=>locked=r),gate=new Promise<void>(r=>release=r);
   const a=owner.$transaction(async(tx:any)=>{await tx.$queryRaw`SELECT id FROM anygrok_business.platform_users WHERE id=${id}::uuid FOR UPDATE`;locked();await gate;},{timeout:15000});
   await acquired;try{await expect(runtime.$transaction(async(tx:any)=>{await tx.$queryRaw`SELECT set_config('lock_timeout','100ms',true)`;await tx.$executeRaw`UPDATE anygrok_business.platform_users SET revision=revision+1 WHERE id=${id}::uuid`;})).rejects.toBeDefined();}finally{release();await a;}
   // Synthetic negative amount-domain input must be rejected before any silent rounding.
   await expect(owner.$queryRaw`SELECT '1.0000000000001'::anygrok_business.amount`).rejects.toBeDefined();
   // These intentionally append-only synthetic rows remain under the explicitly disposable database lifecycle.
  }finally{await owner.$disconnect();await runtime.$disconnect();}
 },45000);
}
