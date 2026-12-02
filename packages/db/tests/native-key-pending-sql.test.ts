import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {describe,expect,test} from 'vitest';
import {applyPreparedUnitRoot,type NormalizedUnit} from '../src/normalized-unit.js';
import {normalizedColumns,type NormalizedRows} from '../src/normalized-schema.js';
import {validateNormalizedChange} from '../src/normalized-validation.js';
import {stableUuid,type RelationalTransaction} from '../src/relational.js';

// Source-contract and adapter tests ONLY. These never parse/execute PL/pgSQL or connect to PostgreSQL.
const migration=readFileSync(new URL('../prisma/migrations/202612020013_native_key_pending_binding/migration.sql',import.meta.url),'utf8');
const previous=readFileSync(new URL('../prisma/migrations/202612020007_prepared_normalized_units/migration.sql',import.meta.url),'utf8');
function literal(sql:string,tag:string):string {const token='$'+tag+'$',start=sql.indexOf(token);if(start<0)throw Error('missing literal '+tag);const end=sql.indexOf(token,start+token.length);if(end<0)throw Error('unterminated literal '+tag);return sql.slice(start+token.length,end);}
const oldBranch=literal(migration,'old_branch'),newBranch=literal(migration,'new_branch');
const helper=literal(migration,'key'),snapshot=literal(migration,'snapshot');
function upgrade(source:string,old=oldBranch,next=newBranch):string {
 const count=(s:string,t:string)=>s.split(t).length-1;
 if(count(source,"WHEN 'api_key_refs' THEN")!==1||count(source,"WHEN 'supply_authorization_sessions' THEN")!==1||count(source,old)!==1||count(source,'anygrok_business.apply_prepared_key_row(')!==0||!source.includes(old+"   WHEN 'supply_authorization_sessions' THEN"))throw Error('UPGRADE_MISMATCH');
 const result=source.replace(old,next);
 if(result.replace(next,old)!==source||count(result,'anygrok_business.apply_prepared_key_row(')!==1)throw Error('UPGRADE_MISMATCH');return result;
}
// Each clause is an exact guarded comparison, not just an error label or a bare column name.
const guardedClauses=[
 "x->'row'=p_row AND x->'sourceEvidenceIds'=p_source_evidence_ids",
 "NOT (p_source_evidence_ids <@ (u.payload->'evidenceIds'))",
 "old_key.state='revoked'",
 "old_key.external_key_id IS NOT NULL AND k.external_key_id IS DISTINCT FROM old_key.external_key_id",
 "m.consumer_id IS DISTINCT FROM k.consumer_id OR m.object_type<>'user' OR NOT m.active",
 "op.instance_id IS DISTINCT FROM m.instance_id",
 "intent->>'native_user_ref' IS DISTINCT FROM m.external_id",
 "intent->>'native_instance' IS DISTINCT FROM ns.instance_key OR intent->>'native_epoch' IS DISTINCT FROM ns.generation::text",
 "op.revision<>old_op.revision+1 OR old_op.state NOT IN ('submitting','result_unknown')",
 "pe.kind<>'native_key_policy' OR pe.subject_id<>ns.instance_key OR pe.verification_method<>'native_http_verifier' OR pe.raw_digest IS NULL",
 "pol.scope_key IS DISTINCT FROM 'native-key/'||k.id::text OR pol.version::text IS DISTINCT FROM intent->>'key_revision'",
 "op.result_evidence_ref IS DISTINCT FROM k.binding_evidence_ref",
 "NOT (p_source_evidence_ids ? k.binding_evidence_ref) OR NOT (source_ids ? k.binding_evidence_ref)",
 "proof.subject_id IS DISTINCT FROM op.id::text OR proof.target_digest IS DISTINCT FROM old_op.payload_digest",
 "fact->>'coverage' IS DISTINCT FROM 'complete'",
 "fact->>'native_key_id' IS DISTINCT FROM k.external_key_id OR fact->>'prefix' IS DISTINCT FROM k.prefix OR fact->>'group_id' IS DISTINCT FROM k.native_group_ref",
 "fact->>'command_digest' IS DISTINCT FROM 'sha256:'||(intent->>'fixed_plan_digest')",
 "old_op.kind<>'create_key' OR old_key.operation_id IS DISTINCT FROM op.id OR old_key.policy_id IS DISTINCT FROM k.policy_id",
 "k.state<>'result_unknown' OR op.state<>'result_unknown' OR op.remote_effect<>'may_have_sent'",
 "op.state<>'applied' OR op.remote_effect<>'verified'",
 "WHERE id=old_key.id AND revision=old_key.revision AND state=old_key.state AND operation_id IS NOT DISTINCT FROM old_key.operation_id",
] as const;
function auditSource(sql:string):void {const body=literal(sql,'key');for(const c of guardedClauses)if(!body.includes(c))throw Error('missing guarded clause: '+c);if(/SECURITY DEFINER/i.test(sql.slice(sql.indexOf('CREATE FUNCTION anygrok_business.apply_prepared_key_row'),sql.indexOf('END $key$;'))))throw Error('helper escalation');}
function pending():NormalizedRows['api_key_refs'] {return{id:randomUUID(),consumer_id:randomUUID(),mapping_id:randomUUID(),external_key_id:null,prefix:null,policy_id:randomUUID(),secret_ref_id:null,state:'creating',native_group_ref:null,created_at:'2026-12-02T12:00:00.000Z',revoked_at:null,operation_id:randomUUID(),revision:'1',policy_evidence_ref:randomUUID(),binding_evidence_ref:null};}
function fakeTx(digest:string|undefined){const calls:{sql:string;values:unknown[]}[]=[];let answer=0;const tx:RelationalTransaction={async $executeRaw(){throw Error('runtime DML is forbidden in this test');},async $queryRaw<T>(q:TemplateStringsArray,...values:unknown[]):Promise<T>{calls.push({sql:q.join('?'),values});return (answer++===0?(digest?[{unit_digest:digest}]:[]):[]) as T;}};return{tx,calls};}
function unit():NormalizedUnit {const row=pending();return{format:'anygrok-normalized-unit',version:2,id:randomUUID(),environment:'synthetic',expectedRevision:'4',stateDigest:'sha256:'+'a'.repeat(64),issuedAt:'2026-12-02T12:00:00.000Z',expiresAt:'2026-12-02T12:00:30.000Z',changes:[{table:'api_key_refs',row,sourceEvidenceIds:[row.policy_evidence_ref!]}],evidenceIds:[row.policy_evidence_ref!],rootKeys:['consumer_id/'+row.consumer_id],journalOrder:[],supplemental:[],digest:'sha256:'+'b'.repeat(64)};}

describe('native Key migration source contract (not PostgreSQL execution)',()=>{
 test('only four lifecycle columns, nullable unobserved native fields, explicit legacy provenance',()=>{
  const columns=normalizedColumns.api_key_refs.cols;
  expect(columns.map(c=>c.name)).toEqual(['id','consumer_id','mapping_id','external_key_id','prefix','policy_id','secret_ref_id','state','native_group_ref','created_at','revoked_at','operation_id','revision','policy_evidence_ref','binding_evidence_ref']);
  for(const name of ['external_key_id','prefix','native_group_ref','operation_id','policy_evidence_ref','binding_evidence_ref'])expect(columns.find(c=>c.name===name)?.required).toBe(false);
  expect(columns.find(c=>c.name==='revision')).toMatchObject({type:'bigint',required:true});
  expect(()=>validateNormalizedChange({table:'api_key_refs',row:pending(),sourceEvidenceIds:[]})).not.toThrow();
  const bad=pending();(bad as unknown as Record<string,unknown>).revision=1;expect(()=>validateNormalizedChange({table:'api_key_refs',row:bad,sourceEvidenceIds:[]})).toThrow();
  expect(migration).toContain('ADD COLUMN revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0)');
  expect(migration).toContain('DEFERRABLE INITIALLY DEFERRED');expect(migration).not.toMatch(/DEFAULT\s+'(?:approved|legacy|pending|unknown)'/i);
  expect(migration).not.toContain('native_key_policy_snapshots');
 });
 test('bound shape and numeric identity constraints reject markers, partial bindings and revived revoked rows',()=>{
  expect(migration).toContain("external_key_id IS NULL AND prefix IS NULL AND native_group_ref IS NULL AND state IN ('creating','result_unknown')");
  expect(migration).toContain('external_key_id IS NOT NULL AND prefix IS NOT NULL AND native_group_ref IS NOT NULL');
  expect(migration).toContain("external_key_id ~ '^[1-9][0-9]{0,18}$'");expect(migration).toContain('external_key_id::numeric<=9223372036854775807');
  expect(migration).toContain("length(prefix) BETWEEN 1 AND 160");expect(migration).toContain("IF OLD.state='revoked' THEN RAISE EXCEPTION 'NATIVE_KEY_REVOKED_FINAL'");
  expect(migration).toContain("'update_key','revoke_key'");
 });
 test('literal catalog upgrade changes exactly the known Key CASE and leaves the other 65 cases intact',()=>{
  const patched=upgrade(previous);expect(patched.split('WHEN ').length).toBe(previous.split('WHEN ').length);
  expect(patched.replace(newBranch,oldBranch)).toBe(previous);expect(newBranch).toBe(["   WHEN 'api_key_refs' THEN","    PERFORM anygrok_business.apply_prepared_key_row(p_id,item->'row',item->'sourceEvidenceIds');",''].join('\n'));
  expect(migration).toContain("root_oid regprocedure:='anygrok_business.apply_prepared_unit_root(uuid,anygrok_business.digest256,bigint,text)'::regprocedure");
  expect(migration).toContain('SELECT pg_get_functiondef(root_oid)');expect(migration).toContain('EXECUTE next_definition;');
  expect(migration).not.toMatch(/RENAME TO|EXECUTE (?:p_row|r|u[.])/);
  for(const s of [previous.replace('t SET state=p.state,revoked_at=p.revoked_at FROM jsonb_populate_record(NULL::anygrok_business.api_key_refs,r)','t SET state=p.state FROM jsonb_populate_record(NULL::anygrok_business.api_key_refs,r)'),previous+oldBranch,patched,previous.replace("WHEN 'supply_authorization_sessions' THEN","WHEN 'wrong_table' THEN")])expect(()=>upgrade(s)).toThrow('UPGRADE_MISMATCH');
 });
 test('root fixed table order resolves claim dependencies before Key and deliberately reads later native operation from the current unit',()=>{
  const order=previous.match(/FOR name IN SELECT unnest\(ARRAY\[([^\]]+)\]/)?.[1]?.split(',').map(s=>s.trim().replaceAll("'",''));
  expect(order).toBeDefined();for(const dependency of ['integration_instances','policy_versions','platform_users','consumer_accounts','gateway_mappings'])expect(order!.indexOf(dependency)).toBeLessThan(order!.indexOf('api_key_refs'));expect(order!.indexOf('native_operations')).toBeGreaterThan(order!.indexOf('api_key_refs'));
  expect(helper).toContain('SELECT * INTO STRICT m FROM anygrok_business.gateway_mappings');expect(helper).toContain('SELECT * INTO STRICT ns FROM anygrok_business.integration_instances');expect(helper).toContain('SELECT * INTO STRICT pol FROM anygrok_business.policy_versions');
 });
 test('immutable snapshot remains draft, carries exact source fields, and stable ID matches application projection',()=>{
  expect(snapshot).toContain("TG_OP<>'INSERT' AND OLD.kind='native_key_policy_snapshot'");expect(snapshot).toContain("NEW.status IS DISTINCT FROM 'draft' OR NEW.approved_by IS NOT NULL OR NEW.approved_at IS NOT NULL");
  expect(snapshot).toContain("'key_ref_id','operation_id','key_revision','expected_policy','expected_group','policy_evidence_id','policy_digest'");
  const op=randomUUID(),h=createHash('sha256').update('native-key-policy-snapshot/v1').update(Buffer.from([0])).update(op).digest('hex');
  const sqlProjection=h.slice(0,8)+'-'+h.slice(8,12)+'-5'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);expect(sqlProjection).toBe(stableUuid('native-key-policy-snapshot/v1',op));
  expect(helper).toContain("pol.payload IS DISTINCT FROM jsonb_build_object('key_ref_id',k.id::text,'operation_id',op.id::text");
 });
 test('current unit, original persisted operation, exact independent registry proof and phase CAS are all guarded',()=>{expect(()=>auditSource(migration)).not.toThrow();for(const c of guardedClauses)expect(()=>auditSource(migration.replace(c,'true /* guard removed */'))).toThrow('missing guarded clause');});
 test('mapping-only, conservative holds and verified binding have distinct authority and revision branches',()=>{
  expect(helper).toContain("mapping_only:=proof.kind='native_key_mapping'");expect(helper).toContain("THEN RAISE EXCEPTION 'NATIVE_KEY_MAPPING_ONLY_NEVER_ACTIVE'");
  expect(helper).toContain("is_hold:=old_exists AND k.state='result_unknown' AND op.state='result_unknown'");expect(helper).toContain("(r-ARRAY['state','operation_id','revision'])=(to_jsonb(old_key)-ARRAY['state','operation_id','revision'])");
  expect(helper).toContain("old_key.state='creating' AND k.revision=old_key.revision+2");expect(helper).toContain("previous_proof.kind='native_key_mapping' AND previous_proof.subject_id=op.id::text");
  expect(helper).toContain("IF NOT op_exists OR k.binding_evidence_ref IS NULL");expect(helper).not.toMatch(/UPDATE anygrok_business.native_operations/);
 });
 test('Key trigger authorizes only exact prepared-root owner, not runtime role membership',()=>{
  const identity=literal(migration,'identity');expect(identity).toContain('current_user::regrole::oid IS DISTINCT FROM (SELECT p.proowner FROM pg_catalog.pg_proc p');
  expect(identity).toContain("p.oid='anygrok_business.apply_prepared_unit_root(uuid,anygrok_business.digest256,bigint,text)'::regprocedure");expect(identity).not.toContain('pg_has_role');
  expect(identity).toContain("THEN RAISE EXCEPTION 'NATIVE_KEY_PREPARED_UNIT_REQUIRED'");
  const allowed=(currentOwner:string,functionOwner:string)=>currentOwner===functionOwner;expect(allowed('migration-owner','migration-owner')).toBe(true);expect(allowed('runtime-login','migration-owner')).toBe(false);
 });
 test('runtime receives neither Key DML nor direct helper execute; source rows remain independently registered',()=>{
  expect(migration).toContain('REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON anygrok_business.api_key_refs FROM PUBLIC,anygrok_runtime;');
  expect(migration).toContain('REVOKE ALL ON FUNCTION anygrok_business.apply_prepared_key_row(uuid,jsonb,jsonb) FROM PUBLIC,anygrok_runtime,anygrok_evidence_verifier;');
  expect(migration).not.toMatch(/GRANT[\s\S]*TO anygrok_runtime/);expect(helper).not.toMatch(/INSERT INTO anygrok_business.normalized_(?:prepared_units|evidence_registry)/);
 });
});
describe('prepared Key adapter with injected fake transaction (no SQL engine)',()=>{
 test('persisted exact digest applies existing root, never performs runtime Key DML or direct helper invocation',async()=>{const u=unit(),f=fakeTx(u.digest.slice(7));await applyPreparedUnitRoot(f.tx,u);expect(f.calls).toHaveLength(3);expect(f.calls[1]!.sql).toContain('apply_prepared_unit_root');expect(f.calls[1]!.values).toEqual([u.id,u.digest.slice(7),u.expectedRevision,u.environment]);expect(f.calls.map(c=>c.sql).join('\n')).not.toMatch(/INSERT|UPDATE|DELETE|apply_prepared_key_row/);});
 test('missing or substituted unit never reaches any root/helper mutation',async()=>{for(const digest of [undefined,'c'.repeat(64)]){const u=unit(),f=fakeTx(digest);await expect(applyPreparedUnitRoot(f.tx,u)).rejects.toThrow('SOURCE_UNIT_NOT_PERSISTED');expect(f.calls).toHaveLength(1);}});
});
