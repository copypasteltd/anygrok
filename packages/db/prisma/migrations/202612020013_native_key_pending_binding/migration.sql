BEGIN;
-- Business DB only. Reviewed artifact: NOT executed against PostgreSQL in this round.
-- Legacy rows keep unknown provenance (NULL) and revision zero; never synthesize approval.
ALTER TABLE anygrok_business.api_key_refs
 ALTER COLUMN external_key_id DROP NOT NULL,
 ALTER COLUMN prefix DROP NOT NULL,
 ALTER COLUMN native_group_ref DROP NOT NULL,
 ADD COLUMN operation_id uuid REFERENCES anygrok_business.native_operations(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 ADD COLUMN revision bigint NOT NULL DEFAULT 0 CHECK(revision>=0),
 ADD COLUMN policy_evidence_ref text,
 ADD COLUMN binding_evidence_ref text;
COMMENT ON COLUMN anygrok_business.api_key_refs.revision IS 'Legacy migration baseline 0 is not an observed native revision; new claims start at 1.';
COMMENT ON COLUMN anygrok_business.api_key_refs.policy_evidence_ref IS 'Independent native_key_policy registry evidence. NULL means legacy unknown, never approved.';
COMMENT ON COLUMN anygrok_business.api_key_refs.binding_evidence_ref IS 'Independent readback or mapping-only evidence; mapping-only is never active authority.';
-- NOT VALID preserves historical rows for explicit reconciliation; PostgreSQL still checks new writes.
ALTER TABLE anygrok_business.api_key_refs ADD CONSTRAINT native_key_binding_shape CHECK(
 (external_key_id IS NULL AND prefix IS NULL AND native_group_ref IS NULL AND state IN ('creating','result_unknown'))
 OR (external_key_id IS NOT NULL AND prefix IS NOT NULL AND native_group_ref IS NOT NULL)
) NOT VALID;
ALTER TABLE anygrok_business.api_key_refs ADD CONSTRAINT native_key_binding_values CHECK(
 (external_key_id IS NULL OR CASE WHEN external_key_id ~ '^[1-9][0-9]{0,18}$' THEN external_key_id::numeric<=9223372036854775807 ELSE false END)
 AND (native_group_ref IS NULL OR CASE WHEN native_group_ref ~ '^[1-9][0-9]{0,18}$' THEN native_group_ref::numeric<=9223372036854775807 ELSE false END)
 AND (prefix IS NULL OR length(prefix) BETWEEN 1 AND 160 AND prefix !~ '[[:cntrl:]]')
 AND (state<>'revoked' OR revoked_at IS NOT NULL)
) NOT VALID;
-- Replace the original named kind CHECK with its complete superset, retaining all original kinds.
ALTER TABLE anygrok_business.native_operations DROP CONSTRAINT native_operations_kind_check;
ALTER TABLE anygrok_business.native_operations ADD CONSTRAINT native_operations_kind_check CHECK(kind IN (
 'provision_user','create_key','create_account','disable_consumer','disable_resource','set_groups','credit_add','credit_subtract','read_evidence','update_key','revoke_key'));

CREATE FUNCTION anygrok_business.guard_native_key_policy_snapshot() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $snapshot$
DECLARE h text; expected_id uuid;
BEGIN
 IF TG_OP<>'INSERT' AND OLD.kind='native_key_policy_snapshot' THEN RAISE EXCEPTION 'NATIVE_KEY_POLICY_HISTORY_IMMUTABLE'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 IF NEW.kind='native_key_policy_snapshot' THEN
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'NATIVE_KEY_POLICY_HISTORY_IMMUTABLE'; END IF;
  IF NEW.status IS DISTINCT FROM 'draft' OR NEW.approved_by IS NOT NULL OR NEW.approved_at IS NOT NULL OR NEW.valid_to IS NOT NULL
   OR NOT (NEW.payload ?& ARRAY['key_ref_id','operation_id','key_revision','expected_policy','expected_group','policy_evidence_id','policy_digest'])
   OR NEW.payload-ARRAY['key_ref_id','operation_id','key_revision','expected_policy','expected_group','policy_evidence_id','policy_digest']<>'{}'::jsonb
   OR jsonb_typeof(NEW.payload->'expected_policy') IS DISTINCT FROM 'object'
   OR NEW.payload->>'key_revision' !~ '^[1-9][0-9]*$'
   OR NEW.scope_key IS DISTINCT FROM 'native-key/'||(NEW.payload->>'key_ref_id')
   OR NEW.version::text IS DISTINCT FROM NEW.payload->>'key_revision'
   OR NEW.payload->>'policy_digest' !~ '^sha256:[a-f0-9]{64}$'
  THEN RAISE EXCEPTION 'NATIVE_KEY_POLICY_SNAPSHOT_NOT_APPROVAL'; END IF;
  -- Same SHA-256/NUL/UUID projection as stableUuid(namespace, operationId), no extension required.
  h:=encode(sha256(convert_to('native-key-policy-snapshot/v1','UTF8')||decode('00','hex')||convert_to((NEW.payload->>'operation_id')::uuid::text,'UTF8')),'hex');
  expected_id:=(substr(h,1,8)||'-'||substr(h,9,4)||'-5'||substr(h,14,3)||'-a'||substr(h,18,3)||'-'||substr(h,21,12))::uuid;
  IF NEW.id IS DISTINCT FROM expected_id THEN RAISE EXCEPTION 'NATIVE_KEY_POLICY_SNAPSHOT_ID'; END IF;
 END IF;
 RETURN NEW;
END $snapshot$;
CREATE TRIGGER native_key_policy_snapshot_immutable BEFORE INSERT OR UPDATE OR DELETE ON anygrok_business.policy_versions
FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_native_key_policy_snapshot();

CREATE FUNCTION anygrok_business.guard_native_key_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $identity$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'NATIVE_KEY_DELETE_FORBIDDEN'; END IF;
 IF current_user::regrole::oid IS DISTINCT FROM (SELECT p.proowner FROM pg_catalog.pg_proc p
  WHERE p.oid='anygrok_business.apply_prepared_unit_root(uuid,anygrok_business.digest256,bigint,text)'::regprocedure)
 THEN RAISE EXCEPTION 'NATIVE_KEY_PREPARED_UNIT_REQUIRED'; END IF;
 IF TG_OP='UPDATE' AND NEW IS DISTINCT FROM OLD THEN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.consumer_id IS DISTINCT FROM OLD.consumer_id OR NEW.mapping_id IS DISTINCT FROM OLD.mapping_id
   OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.secret_ref_id IS DISTINCT FROM OLD.secret_ref_id
   OR OLD.external_key_id IS NOT NULL AND NEW.external_key_id IS DISTINCT FROM OLD.external_key_id
  THEN RAISE EXCEPTION 'NATIVE_KEY_IDENTITY_IMMUTABLE'; END IF;
  IF OLD.state='revoked' THEN RAISE EXCEPTION 'NATIVE_KEY_REVOKED_FINAL'; END IF;
  IF NEW.revision<=OLD.revision THEN RAISE EXCEPTION 'NATIVE_KEY_REVISION_CAS'; END IF;
 END IF;
 RETURN NEW;
END $identity$;
CREATE TRIGGER native_key_identity_guard BEFORE INSERT OR UPDATE OR DELETE ON anygrok_business.api_key_refs
FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_native_key_identity();
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON anygrok_business.api_key_refs FROM PUBLIC,anygrok_runtime;

-- Invoker-only helper: only the already-authorized SECURITY DEFINER root may invoke it.
-- It cannot issue units, register evidence, dispatch HTTP, or manufacture native operation success.
CREATE FUNCTION anygrok_business.apply_prepared_key_row(p_unit_id uuid,p_row jsonb,p_source_evidence_ids jsonb) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,anygrok_business AS $key$
DECLARE
 u anygrok_business.normalized_prepared_units%ROWTYPE;
 k anygrok_business.api_key_refs%ROWTYPE;
 old_key anygrok_business.api_key_refs%ROWTYPE;
 m anygrok_business.gateway_mappings%ROWTYPE;
 ns anygrok_business.integration_instances%ROWTYPE;
 op anygrok_business.native_operations%ROWTYPE;
 old_op anygrok_business.native_operations%ROWTYPE;
 pol anygrok_business.policy_versions%ROWTYPE;
 pe anygrok_business.normalized_evidence_registry%ROWTYPE;
 proof anygrok_business.normalized_evidence_registry%ROWTYPE;
 op_change jsonb; intent jsonb; fact jsonb; source_ids jsonb; r jsonb;
 old_exists boolean; op_exists boolean; is_hold boolean; mapping_only boolean;
 page jsonb; page_number bigint; page_count bigint; page_total bigint; expected_revision bigint;
BEGIN
 SELECT * INTO STRICT u FROM anygrok_business.normalized_prepared_units WHERE id=p_unit_id FOR UPDATE;
 IF u.expires_at<=CURRENT_TIMESTAMP OR u.issued_at>CURRENT_TIMESTAMP
  OR u.payload->>'format' IS DISTINCT FROM 'anygrok-normalized-unit' OR u.payload->>'version' IS DISTINCT FROM '2'
  OR jsonb_typeof(u.payload->'changes') IS DISTINCT FROM 'array'
  OR jsonb_typeof(u.payload->'evidenceIds') IS DISTINCT FROM 'array'
  OR jsonb_typeof(p_source_evidence_ids) IS DISTINCT FROM 'array'
  OR EXISTS(SELECT 1 FROM anygrok_business.normalized_applied_units WHERE id=p_unit_id)
  OR (SELECT count(*) FROM jsonb_array_elements(u.payload->'changes') x WHERE x->>'table'='api_key_refs' AND x->'row'->>'id'=p_row->>'id')<>1
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(u.payload->'changes') x WHERE x->>'table'='api_key_refs' AND x->'row'=p_row AND x->'sourceEvidenceIds'=p_source_evidence_ids)
  OR NOT (p_source_evidence_ids <@ (u.payload->'evidenceIds'))
 THEN RAISE EXCEPTION 'NATIVE_KEY_CURRENT_PREPARED_UNIT_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_source_evidence_ids) s(id)
  LEFT JOIN anygrok_business.normalized_evidence_registry e ON e.id=s.id::uuid
  WHERE e.id IS NULL OR e.environment<>u.environment OR e.issued_at>CURRENT_TIMESTAMP OR e.expires_at<=CURRENT_TIMESTAMP OR e.revoked_at IS NOT NULL
   OR EXISTS(SELECT 1 FROM anygrok_business.normalized_evidence_revocations v WHERE v.evidence_id=e.id))
 THEN RAISE EXCEPTION 'NATIVE_KEY_REGISTERED_SOURCE_REQUIRED'; END IF;
 k:=jsonb_populate_record(NULL::anygrok_business.api_key_refs,p_row); r:=to_jsonb(k);
 SELECT * INTO old_key FROM anygrok_business.api_key_refs WHERE id=k.id FOR UPDATE; old_exists:=FOUND;
 IF old_exists AND to_jsonb(old_key)=r THEN RETURN; END IF; -- Exact historical no-op is not a new approval.
 IF k.operation_id IS NULL OR k.revision<1 OR k.policy_evidence_ref IS NULL THEN RAISE EXCEPTION 'NATIVE_KEY_LEGACY_PROVENANCE_UNKNOWN'; END IF;
 IF old_exists THEN
  IF old_key.state='revoked' THEN RAISE EXCEPTION 'NATIVE_KEY_REVOKED_FINAL'; END IF;
  IF to_jsonb(old_key)-ARRAY['external_key_id','prefix','policy_id','state','native_group_ref','revoked_at','operation_id','revision','policy_evidence_ref','binding_evidence_ref']
   IS DISTINCT FROM r-ARRAY['external_key_id','prefix','policy_id','state','native_group_ref','revoked_at','operation_id','revision','policy_evidence_ref','binding_evidence_ref']
   OR old_key.external_key_id IS NOT NULL AND k.external_key_id IS DISTINCT FROM old_key.external_key_id
  THEN RAISE EXCEPTION 'NATIVE_KEY_IDENTITY_IMMUTABLE'; END IF;
 END IF;
 SELECT * INTO STRICT m FROM anygrok_business.gateway_mappings WHERE id=k.mapping_id FOR SHARE;
 SELECT * INTO STRICT ns FROM anygrok_business.integration_instances WHERE id=m.instance_id FOR SHARE;
 IF m.consumer_id IS DISTINCT FROM k.consumer_id OR m.object_type<>'user' OR NOT m.active OR m.retired_at IS NOT NULL
  OR ns.kind<>'native' OR ns.environment<>u.environment OR ns.status<>'verified'
 THEN RAISE EXCEPTION 'NATIVE_KEY_MAPPING_SCOPE'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(u.payload->'changes') c WHERE c->>'table'='native_operations' AND c->'row'->>'id'=k.operation_id::text)<>1
 THEN RAISE EXCEPTION 'NATIVE_KEY_CURRENT_OPERATION_REQUIRED'; END IF;
 SELECT c INTO STRICT op_change FROM jsonb_array_elements(u.payload->'changes') c WHERE c->>'table'='native_operations' AND c->'row'->>'id'=k.operation_id::text;
 op:=jsonb_populate_record(NULL::anygrok_business.native_operations,op_change->'row');
 SELECT * INTO old_op FROM anygrok_business.native_operations WHERE id=op.id FOR UPDATE; op_exists:=FOUND;
 intent:=op.payload_redacted; source_ids:=op_change->'sourceEvidenceIds';
 IF op.kind NOT IN ('create_key','update_key','revoke_key') OR op.consumer_id IS DISTINCT FROM k.consumer_id OR op.resource_id IS NOT NULL
  OR op.instance_id IS DISTINCT FROM m.instance_id OR intent->>'key_ref_id' IS DISTINCT FROM k.id::text
  OR intent->>'consumer_id' IS DISTINCT FROM k.consumer_id::text OR intent->>'native_user_ref' IS DISTINCT FROM m.external_id
  OR intent->>'environment' IS DISTINCT FROM ns.environment OR intent->>'native_instance' IS DISTINCT FROM ns.instance_key OR intent->>'native_epoch' IS DISTINCT FROM ns.generation::text
  OR intent->>'native_actor_ref' IS DISTINCT FROM op.actor_scope_ref OR op.actor_scope_ref IS DISTINCT FROM 'user:'||m.external_id
  OR intent->>'credential_version_ref' IS DISTINCT FROM op.credential_version_ref OR intent->>'native_contract_digest' IS DISTINCT FROM op.route_contract_ref
  OR intent->>'native_contract_digest' IS DISTINCT FROM 'sha256:'||ns.contract_digest
  OR intent->>'idempotency_key' IS DISTINCT FROM op.native_idempotency_key OR op.native_idempotency_key IS DISTINCT FROM 'native-control:'||op.id::text
  OR intent->>'action' IS DISTINCT FROM (CASE op.kind WHEN 'create_key' THEN 'createKey' WHEN 'update_key' THEN 'updateKey' ELSE 'revokeKey' END)
  OR intent->>'key_revision' IS NULL OR intent->>'key_revision' !~ '^[1-9][0-9]*$'
  OR intent->>'native_key_policy_digest' IS NULL OR intent->>'native_key_policy_digest' !~ '^sha256:[a-f0-9]{64}$'
  OR intent->>'fixed_plan_digest' IS NULL OR intent->>'fixed_plan_digest' !~ '^[a-f0-9]{64}$'
  OR jsonb_typeof(source_ids) IS DISTINCT FROM 'array' OR NOT (source_ids <@ (u.payload->'evidenceIds'))
  OR NOT EXISTS(SELECT 1 FROM anygrok_business.consumer_accounts a WHERE a.id=k.consumer_id AND a.user_id::text=intent->>'request_user_id')
 THEN RAISE EXCEPTION 'NATIVE_KEY_ORIGINAL_INTENT_SCOPE'; END IF;
 IF op_exists AND (to_jsonb(old_op)-ARRAY['state','processing_disposition','remote_effect','query_intent_state','first_send_at','replay_deadline','lease_token','lease_until','result_evidence_ref','revision']
  IS DISTINCT FROM to_jsonb(op)-ARRAY['state','processing_disposition','remote_effect','query_intent_state','first_send_at','replay_deadline','lease_token','lease_until','result_evidence_ref','revision']
  OR op.revision<>old_op.revision+1 OR old_op.state NOT IN ('submitting','result_unknown') OR old_op.remote_effect<>'may_have_sent'
  OR op.first_send_at IS DISTINCT FROM old_op.first_send_at)
 THEN RAISE EXCEPTION 'NATIVE_KEY_OPERATION_STAGE_CAS'; END IF;
 SELECT * INTO STRICT pe FROM anygrok_business.normalized_evidence_registry WHERE id=(intent->>'native_key_policy_evidence_id')::uuid;
 IF pe.kind<>'native_key_policy' OR pe.subject_id<>ns.instance_key OR pe.verification_method<>'native_http_verifier' OR pe.raw_digest IS NULL
  OR pe.environment<>u.environment OR pe.instance_ref IS DISTINCT FROM ns.instance_key OR pe.epoch IS DISTINCT FROM ns.generation::text
  OR pe.target_digest IS DISTINCT FROM pe.payload_digest OR 'sha256:'||pe.payload_digest IS DISTINCT FROM intent->>'native_key_policy_digest'
  OR pe.issued_at>CURRENT_TIMESTAMP OR pe.expires_at<=CURRENT_TIMESTAMP OR pe.revoked_at IS NOT NULL
  OR EXISTS(SELECT 1 FROM anygrok_business.normalized_evidence_revocations v WHERE v.evidence_id=pe.id)
  OR NOT (p_source_evidence_ids ? pe.id::text) OR NOT (source_ids ? pe.id::text)
 THEN RAISE EXCEPTION 'NATIVE_KEY_INDEPENDENT_POLICY_REQUIRED'; END IF;
 is_hold:=old_exists AND k.state='result_unknown' AND op.state='result_unknown' AND op.remote_effect='may_have_sent'
  AND (r-ARRAY['state','operation_id','revision'])=(to_jsonb(old_key)-ARRAY['state','operation_id','revision']);
 IF is_hold THEN
  IF NOT op_exists OR k.revision<>old_key.revision+1 OR old_key.state NOT IN ('creating','active','disabled') OR old_key.revision<>(intent->>'key_revision')::bigint
  THEN RAISE EXCEPTION 'NATIVE_KEY_HOLD_CAS'; END IF;
 ELSE
  SELECT * INTO STRICT pol FROM anygrok_business.policy_versions WHERE id=k.policy_id;
  IF pol.kind<>'native_key_policy_snapshot' OR pol.status<>'draft' OR pol.approved_by IS NOT NULL OR pol.approved_at IS NOT NULL
   OR pol.scope_key IS DISTINCT FROM 'native-key/'||k.id::text OR pol.version::text IS DISTINCT FROM intent->>'key_revision'
   OR pol.payload IS DISTINCT FROM jsonb_build_object('key_ref_id',k.id::text,'operation_id',op.id::text,'key_revision',intent->>'key_revision','expected_policy',intent->'expected_policy','expected_group',intent->'expected_group','policy_evidence_id',pe.id::text,'policy_digest',intent->'native_key_policy_digest')
   OR k.policy_evidence_ref IS DISTINCT FROM pe.id::text
  THEN RAISE EXCEPTION 'NATIVE_KEY_FROZEN_POLICY_REQUIRED'; END IF;
  IF NOT old_exists THEN
   IF op_exists OR op.kind<>'create_key' OR op.state<>'submitting' OR op.remote_effect<>'may_have_sent' OR op.revision<>1
    OR k.state<>'creating' OR k.revision<>1 OR intent->>'key_revision'<>'1'
    OR k.external_key_id IS NOT NULL OR k.prefix IS NOT NULL OR k.native_group_ref IS NOT NULL OR k.binding_evidence_ref IS NOT NULL OR k.revoked_at IS NOT NULL
   THEN RAISE EXCEPTION 'NATIVE_KEY_PENDING_CREATE_REQUIRED'; END IF;
  ELSE
   -- Bind only an already persisted original operation; never insert an applied operation and bind together.
   IF NOT op_exists OR k.binding_evidence_ref IS NULL OR op.result_evidence_ref IS DISTINCT FROM k.binding_evidence_ref
    OR k.external_key_id IS NULL OR k.prefix IS NULL OR k.native_group_ref IS NULL
    OR NOT (p_source_evidence_ids ? k.binding_evidence_ref) OR NOT (source_ids ? k.binding_evidence_ref)
   THEN RAISE EXCEPTION 'NATIVE_KEY_ORIGINAL_OPERATION_READBACK_REQUIRED'; END IF;
   SELECT * INTO STRICT proof FROM anygrok_business.normalized_evidence_registry WHERE id=k.binding_evidence_ref::uuid;
   fact:=proof.payload; mapping_only:=proof.kind='native_key_mapping';
   IF proof.kind NOT IN ('native_key_readback','native_key_mapping') OR proof.verification_method<>'native_http_verifier' OR proof.raw_digest IS NULL
    OR proof.subject_id IS DISTINCT FROM op.id::text OR proof.target_digest IS DISTINCT FROM old_op.payload_digest
    OR proof.environment<>u.environment OR proof.instance_ref IS DISTINCT FROM ns.instance_key OR proof.epoch IS DISTINCT FROM ns.generation::text
    OR proof.issued_at>CURRENT_TIMESTAMP OR proof.expires_at<=CURRENT_TIMESTAMP OR proof.revoked_at IS NOT NULL
    OR EXISTS(SELECT 1 FROM anygrok_business.normalized_evidence_revocations v WHERE v.evidence_id=proof.id)
    OR fact->>'coverage' IS DISTINCT FROM 'complete' OR fact->>'operation_id' IS DISTINCT FROM op.id::text OR fact->>'dispatch_id' IS DISTINCT FROM op.id::text
    OR fact->>'consumer_id' IS DISTINCT FROM k.consumer_id::text OR fact->>'native_user_id' IS DISTINCT FROM m.external_id
    OR fact->>'native_key_id' IS DISTINCT FROM k.external_key_id OR fact->>'prefix' IS DISTINCT FROM k.prefix OR fact->>'group_id' IS DISTINCT FROM k.native_group_ref
    OR fact->>'command_digest' IS DISTINCT FROM 'sha256:'||(intent->>'fixed_plan_digest')
    OR fact->>'observed_at' IS NULL OR (fact->>'observed_at')::timestamptz<old_op.first_send_at OR (fact->>'observed_at')::timestamptz>proof.issued_at
    OR jsonb_typeof(fact->'source_pages') IS DISTINCT FROM 'array' OR jsonb_array_length(fact->'source_pages') NOT BETWEEN 1 AND 1000
   THEN RAISE EXCEPTION 'NATIVE_KEY_EXACT_REGISTERED_READBACK_REQUIRED'; END IF;
   page_count:=jsonb_array_length(fact->'source_pages'); page_total:=(fact->'source_pages'->0->>'total')::bigint; page_number:=0;
   IF page_total IS NULL OR page_total<1 OR page_count<>ceil(page_total::numeric/100) THEN RAISE EXCEPTION 'NATIVE_KEY_READBACK_COVERAGE'; END IF;
   FOR page IN SELECT value FROM jsonb_array_elements(fact->'source_pages') LOOP
    page_number:=page_number+1;
    IF (page->>'page')::bigint IS DISTINCT FROM page_number OR (page->>'pages')::bigint IS DISTINCT FROM page_count OR (page->>'total')::bigint IS DISTINCT FROM page_total
     OR page->>'response_digest' IS NULL OR page->>'response_digest' !~ '^sha256:[a-f0-9]{64}$'
    THEN RAISE EXCEPTION 'NATIVE_KEY_READBACK_COVERAGE'; END IF;
   END LOOP;
   -- Serialize reverse-uniqueness checks across different consumers in the same native namespace.
   PERFORM pg_advisory_xact_lock(hashtextextended(m.instance_id::text||'/native-key/'||k.external_key_id,0));
   IF EXISTS(SELECT 1 FROM anygrok_business.api_key_refs peer JOIN anygrok_business.gateway_mappings peer_mapping ON peer_mapping.id=peer.mapping_id
    WHERE peer.id<>k.id AND peer_mapping.instance_id=m.instance_id AND peer.external_key_id=k.external_key_id)
   THEN RAISE EXCEPTION 'NATIVE_KEY_NAMESPACE_COLLISION'; END IF;
   expected_revision:=(intent->>'key_revision')::bigint;
   IF old_key.revision<>expected_revision AND NOT(old_key.state='result_unknown' AND (old_key.revision=expected_revision+1
     OR old_key.revision=expected_revision+2 AND EXISTS(SELECT 1 FROM anygrok_business.normalized_evidence_registry mp WHERE mp.id=old_key.binding_evidence_ref::uuid AND mp.kind='native_key_mapping' AND mp.subject_id=op.id::text)))
    OR k.revision<>old_key.revision+1 AND NOT(mapping_only AND old_key.state='creating' AND k.revision=old_key.revision+2)
   THEN RAISE EXCEPTION 'NATIVE_KEY_REVISION_CAS'; END IF;
   IF old_key.external_key_id IS NULL THEN
    IF old_op.kind<>'create_key' OR old_key.operation_id IS DISTINCT FROM op.id OR old_key.policy_id IS DISTINCT FROM k.policy_id OR old_key.state NOT IN ('creating','result_unknown')
     OR fact->>'name' IS DISTINCT FROM 'agk_'||replace(op.id::text,'-','')
    THEN RAISE EXCEPTION 'NATIVE_KEY_BIND_ONCE_ORIGINAL_CREATE'; END IF;
   ELSIF op.kind='create_key' AND NOT(old_key.state='result_unknown' AND old_op.state='result_unknown' AND old_key.operation_id=op.id AND old_key.policy_id=k.policy_id
    AND EXISTS(SELECT 1 FROM anygrok_business.normalized_evidence_registry previous_proof WHERE previous_proof.id=old_key.binding_evidence_ref::uuid AND previous_proof.kind='native_key_mapping' AND previous_proof.subject_id=op.id::text)) THEN
    RAISE EXCEPTION 'NATIVE_KEY_BIND_ONCE_ORIGINAL_CREATE';
   END IF;
   IF mapping_only THEN
    IF old_op.kind<>'create_key' OR old_key.external_key_id IS NOT NULL OR k.state<>'result_unknown' OR op.state<>'result_unknown' OR op.remote_effect<>'may_have_sent' OR k.revoked_at IS NOT NULL
    THEN RAISE EXCEPTION 'NATIVE_KEY_MAPPING_ONLY_NEVER_ACTIVE'; END IF;
   ELSE
    IF op.state<>'applied' OR op.remote_effect<>'verified' OR fact->>'group_id' IS DISTINCT FROM intent->>'expected_group'
     OR fact->>'status' IS DISTINCT FROM intent->>'expected_native_status'
     OR k.state IS DISTINCT FROM (CASE WHEN op.kind='revoke_key' THEN 'revoked' WHEN fact->>'status'='active' THEN 'active' ELSE 'disabled' END)
     OR fact->>'status' NOT IN ('active','inactive')
     OR op.kind='revoke_key' AND (k.revoked_at IS NULL OR k.revoked_at IS DISTINCT FROM (fact->>'observed_at')::timestamptz)
     OR op.kind<>'revoke_key' AND k.revoked_at IS NOT NULL
     OR op.kind<>'revoke_key' AND ((fact->>'expires_at')::timestamptz IS DISTINCT FROM (intent->'expected_policy'->>'expires_at')::timestamptz
      OR (SELECT coalesce(jsonb_agg(v ORDER BY v),'[]'::jsonb) FROM jsonb_array_elements_text(fact->'ip_allowlist') v)
       IS DISTINCT FROM (SELECT coalesce(jsonb_agg(v ORDER BY v),'[]'::jsonb) FROM jsonb_array_elements_text(intent->'expected_policy'->'ip_allowlist') v))
    THEN RAISE EXCEPTION 'NATIVE_KEY_VERIFIED_POLICY_RESULT_REQUIRED'; END IF;
   END IF;
  END IF;
 END IF;
 IF NOT old_exists THEN
  INSERT INTO anygrok_business.api_key_refs SELECT (k).*;
 ELSE
  UPDATE anygrok_business.api_key_refs SET external_key_id=k.external_key_id,prefix=k.prefix,policy_id=k.policy_id,state=k.state,native_group_ref=k.native_group_ref,
   revoked_at=k.revoked_at,operation_id=k.operation_id,revision=k.revision,policy_evidence_ref=k.policy_evidence_ref,binding_evidence_ref=k.binding_evidence_ref
  WHERE id=old_key.id AND revision=old_key.revision AND state=old_key.state AND operation_id IS NOT DISTINCT FROM old_key.operation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NATIVE_KEY_REVISION_CAS'; END IF;
 END IF;
END $key$;
REVOKE ALL ON FUNCTION anygrok_business.apply_prepared_key_row(uuid,jsonb,jsonb) FROM PUBLIC,anygrok_runtime,anygrok_evidence_verifier;
REVOKE ALL ON FUNCTION anygrok_business.guard_native_key_policy_snapshot(),anygrok_business.guard_native_key_identity() FROM PUBLIC;

-- Upgrade the one known historical CASE branch, never execute caller/unit-provided SQL.
-- No old migration rewrite, no wrapper/rename, and no duplicate 66-table root definition.
DO $migration$
DECLARE
 root_oid regprocedure:='anygrok_business.apply_prepared_unit_root(uuid,anygrok_business.digest256,bigint,text)'::regprocedure;
 definition text; next_definition text;
 old_branch constant text:=$old_branch$   WHEN 'api_key_refs' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.api_key_refs,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.api_key_refs t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.api_key_refs,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.api_key_refs(id,consumer_id,mapping_id,external_key_id,prefix,policy_id,secret_ref_id,state,native_group_ref,created_at,revoked_at) SELECT id,consumer_id,mapping_id,external_key_id,prefix,policy_id,secret_ref_id,state,native_group_ref,created_at,revoked_at FROM jsonb_populate_record(NULL::anygrok_business.api_key_refs,r);
    ELSIF prior-ARRAY['state','revoked_at'] IS DISTINCT FROM r-ARRAY['state','revoked_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:api_key_refs';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.api_key_refs t SET state=p.state,revoked_at=p.revoked_at FROM jsonb_populate_record(NULL::anygrok_business.api_key_refs,r) p WHERE t.id=p.id;
    END IF;
$old_branch$;
 new_branch constant text:=$new_branch$   WHEN 'api_key_refs' THEN
    PERFORM anygrok_business.apply_prepared_key_row(p_id,item->'row',item->'sourceEvidenceIds');
$new_branch$;
BEGIN
 SELECT pg_get_functiondef(root_oid) INTO STRICT definition;
 IF NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang WHERE p.oid=root_oid AND p.prosecdef AND l.lanname='plpgsql')
  OR (length(definition)-length(replace(definition,'WHEN ''api_key_refs'' THEN','')))/length('WHEN ''api_key_refs'' THEN')<>1
  OR (length(definition)-length(replace(definition,'WHEN ''supply_authorization_sessions'' THEN','')))/length('WHEN ''supply_authorization_sessions'' THEN')<>1
  OR (length(definition)-length(replace(definition,old_branch,'')))/length(old_branch)<>1
  OR position('anygrok_business.apply_prepared_key_row(' IN definition)<>0
  OR position(old_branch||'   WHEN ''supply_authorization_sessions'' THEN' IN definition)=0
 THEN RAISE EXCEPTION 'NATIVE_KEY_ROOT_BRANCH_UPGRADE_MISMATCH'; END IF;
 next_definition:=replace(definition,old_branch,new_branch);
 IF replace(next_definition,new_branch,old_branch) IS DISTINCT FROM definition
  OR (length(next_definition)-length(replace(next_definition,'anygrok_business.apply_prepared_key_row(','')))/length('anygrok_business.apply_prepared_key_row(')<>1
 THEN RAISE EXCEPTION 'NATIVE_KEY_ROOT_BRANCH_UPGRADE_MISMATCH'; END IF;
 EXECUTE next_definition;
END $migration$;
COMMIT;
