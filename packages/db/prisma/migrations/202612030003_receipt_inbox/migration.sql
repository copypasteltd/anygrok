BEGIN;
-- A typed, secret-free state projection; never a second raw-original registry.
CREATE TABLE anygrok_business.signed_receipt_inbox (
 id text PRIMARY KEY CHECK(id ~ '^signed-receipt/[a-f0-9]{64}$'),
 receipt_id uuid NOT NULL REFERENCES anygrok_business.normalized_receipt_originals(evidence_id) ON DELETE RESTRICT,
 authority_id text NOT NULL,environment text NOT NULL,instance_ref text,epoch text,event_id text NOT NULL,
 raw_digest anygrok_business.digest256 NOT NULL,kind text NOT NULL,subject_id text NOT NULL,
 status text NOT NULL CHECK(status IN ('accepted','held')),created_at timestamptz NOT NULL,
 dependency_digest anygrok_business.digest256,business_effect text NOT NULL CHECK(length(business_effect) BETWEEN 1 AND 100),
 diagnostic jsonb NOT NULL CHECK(jsonb_typeof(diagnostic)='object' AND diagnostic ? 'reason_codes' AND diagnostic-ARRAY['reason_codes']='{}'::jsonb AND jsonb_typeof(diagnostic->'reason_codes')='array'),
 last_attempt_at timestamptz,
 CHECK((instance_ref IS NULL AND epoch IS NULL) OR (instance_ref IS NOT NULL AND epoch IS NOT NULL)),
 UNIQUE NULLS NOT DISTINCT(authority_id,environment,instance_ref,epoch,event_id)
);
REVOKE ALL ON anygrok_business.signed_receipt_inbox FROM PUBLIC,anygrok_runtime,anygrok_evidence_verifier;
GRANT SELECT ON anygrok_business.signed_receipt_inbox TO anygrok_backup_reader;
CREATE FUNCTION anygrok_business.guard_signed_receipt_inbox() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$
BEGIN
 IF current_user::regrole::oid IS DISTINCT FROM (SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid='anygrok_business.apply_prepared_unit_supplements(uuid,anygrok_business.digest256)'::regprocedure) THEN RAISE EXCEPTION 'SIGNED_RECEIPT_PREPARED_UNIT_REQUIRED'; END IF;
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'SIGNED_RECEIPT_ORIGINAL_IMMUTABLE'; END IF;
 IF TG_OP='UPDATE' AND ((to_jsonb(NEW)-ARRAY['status','dependency_digest','business_effect','diagnostic','last_attempt_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','dependency_digest','business_effect','diagnostic','last_attempt_at']) OR OLD.status='accepted' AND NEW IS DISTINCT FROM OLD) THEN RAISE EXCEPTION 'SIGNED_RECEIPT_ORIGINAL_IMMUTABLE'; END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER signed_receipt_inbox_guard BEFORE INSERT OR UPDATE OR DELETE ON anygrok_business.signed_receipt_inbox FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_signed_receipt_inbox();
CREATE TRIGGER signed_receipt_inbox_no_truncate BEFORE TRUNCATE ON anygrok_business.signed_receipt_inbox FOR EACH STATEMENT EXECUTE FUNCTION anygrok_business.reject_history_mutation();

-- Invoker helper: only the existing signed-unit definer's owner may write. No
-- new runtime DML grant, role switch, dynamic row/table SQL or private key.
CREATE FUNCTION anygrok_business.apply_prepared_signed_receipt_inbox(p_id uuid,p_digest anygrok_business.digest256,p_row jsonb) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,anygrok_business AS $receipt$
DECLARE u anygrok_business.normalized_prepared_units%ROWTYPE; x anygrok_business.signed_receipt_inbox%ROWTYPE; prior anygrok_business.signed_receipt_inbox%ROWTYPE; proof anygrok_business.normalized_evidence_registry%ROWTYPE; original anygrok_business.normalized_receipt_originals%ROWTYPE; has_prior boolean;
BEGIN
 SELECT * INTO STRICT u FROM anygrok_business.normalized_prepared_units WHERE id=p_id AND unit_digest=p_digest FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM anygrok_business.normalized_applied_units WHERE id=p_id AND unit_digest=p_digest) THEN RAISE EXCEPTION 'CORE_UNIT_NOT_APPLIED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(u.payload->'supplemental') s WHERE s->>'table'='signed_receipt_inbox' AND s->'row'=p_row) OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_row) k WHERE k<>ALL(ARRAY['id','receipt_id','authority_id','environment','instance_ref','epoch','event_id','raw_digest','kind','subject_id','status','created_at','dependency_digest','business_effect','diagnostic','last_attempt_at'])) THEN RAISE EXCEPTION 'SIGNED_RECEIPT_EXACT_PREPARED_ROW_REQUIRED'; END IF;
 x:=jsonb_populate_record(NULL::anygrok_business.signed_receipt_inbox,p_row);
 IF u.environment IS DISTINCT FROM x.environment OR u.payload->>'environment' IS DISTINCT FROM x.environment OR u.expires_at<=CURRENT_TIMESTAMP OR NOT (u.payload->'evidenceIds' ? x.receipt_id::text) THEN RAISE EXCEPTION 'SIGNED_RECEIPT_UNIT_EVIDENCE_REQUIRED'; END IF;
 SELECT * INTO STRICT proof FROM anygrok_business.normalized_evidence_registry WHERE id=x.receipt_id;
 SELECT * INTO STRICT original FROM anygrok_business.normalized_receipt_originals WHERE evidence_id=x.receipt_id;
 IF proof.issuer IS DISTINCT FROM x.authority_id OR proof.environment IS DISTINCT FROM x.environment OR proof.instance_ref IS DISTINCT FROM x.instance_ref OR proof.epoch IS DISTINCT FROM x.epoch OR proof.event_id IS DISTINCT FROM x.event_id OR proof.raw_digest IS DISTINCT FROM x.raw_digest OR proof.kind IS DISTINCT FROM x.kind OR proof.subject_id IS DISTINCT FROM x.subject_id OR proof.revoked_at IS NOT NULL OR proof.issued_at>CURRENT_TIMESTAMP OR proof.expires_at<=CURRENT_TIMESTAMP OR EXISTS(SELECT 1 FROM anygrok_business.normalized_evidence_revocations v WHERE v.evidence_id=x.receipt_id) THEN RAISE EXCEPTION 'SIGNED_RECEIPT_CURRENT_ORIGINAL_REQUIRED'; END IF;
 IF (original.issuer,original.environment,original.instance_ref,original.epoch,original.event_id,original.raw_digest,original.kind,original.subject_id,original.payload_digest,original.target_digest,original.source_ref,original.issued_at,original.expires_at) IS DISTINCT FROM (proof.issuer,proof.environment,proof.instance_ref,proof.epoch,proof.event_id,proof.raw_digest,proof.kind,proof.subject_id,proof.payload_digest,proof.target_digest,proof.source_ref,proof.issued_at,proof.expires_at) THEN RAISE EXCEPTION 'SIGNED_RECEIPT_REGISTERED_ENVELOPE_REQUIRED'; END IF;
 IF x.created_at<proof.issued_at OR x.created_at>CURRENT_TIMESTAMP OR x.last_attempt_at>CURRENT_TIMESTAMP OR x.last_attempt_at<x.created_at OR jsonb_array_length(x.diagnostic->'reason_codes')>20 OR EXISTS(SELECT 1 FROM jsonb_array_elements(x.diagnostic->'reason_codes') c WHERE jsonb_typeof(c)<>'string' OR c#>>'{}' !~ '^[A-Z0-9_]{1,100}$') THEN RAISE EXCEPTION 'SIGNED_RECEIPT_DIAGNOSTIC_SHAPE_REQUIRED'; END IF;
 SELECT * INTO prior FROM anygrok_business.signed_receipt_inbox WHERE id=x.id FOR UPDATE;has_prior:=FOUND;
 IF NOT has_prior THEN
  INSERT INTO anygrok_business.signed_receipt_inbox(id,receipt_id,authority_id,environment,instance_ref,epoch,event_id,raw_digest,kind,subject_id,status,created_at,dependency_digest,business_effect,diagnostic,last_attempt_at) VALUES(x.id,x.receipt_id,x.authority_id,x.environment,x.instance_ref,x.epoch,x.event_id,x.raw_digest,x.kind,x.subject_id,x.status,x.created_at,x.dependency_digest,x.business_effect,x.diagnostic,x.last_attempt_at);
 ELSIF prior IS NOT DISTINCT FROM x THEN RETURN;
 ELSIF prior.status='accepted' OR (to_jsonb(prior)-ARRAY['status','dependency_digest','business_effect','diagnostic','last_attempt_at']) IS DISTINCT FROM (to_jsonb(x)-ARRAY['status','dependency_digest','business_effect','diagnostic','last_attempt_at']) THEN RAISE EXCEPTION 'SIGNED_RECEIPT_ORIGINAL_IMMUTABLE';
 ELSE
  -- Authoritative replay may establish a missing held dependency baseline, or
  -- update held dependencies / advance held to accepted; never downgrade accepted.
  UPDATE anygrok_business.signed_receipt_inbox SET status=x.status,dependency_digest=x.dependency_digest,business_effect=x.business_effect,diagnostic=x.diagnostic,last_attempt_at=x.last_attempt_at WHERE id=x.id AND status='held';
 END IF;
END $receipt$;
REVOKE ALL ON FUNCTION anygrok_business.guard_signed_receipt_inbox(),anygrok_business.apply_prepared_signed_receipt_inbox(uuid,anygrok_business.digest256,jsonb) FROM PUBLIC,anygrok_runtime,anygrok_evidence_verifier;

-- Extend precisely one typed CASE in the existing function. pg_get_functiondef
-- supplies CREATE OR REPLACE; every original financial branch stays byte-for-byte.
DO $upgrade$
DECLARE target regprocedure:='anygrok_business.apply_prepared_unit_supplements(uuid,anygrok_business.digest256)'::regprocedure; definition text; next_definition text;
 needle text:=$old$ ELSE RAISE EXCEPTION 'SUPPLEMENTAL_TABLE_NOT_ALLOWED';END CASE;$old$;
 branch text:=$new$ WHEN 'signed_receipt_inbox' THEN PERFORM anygrok_business.apply_prepared_signed_receipt_inbox(p_id,p_digest,r);
 ELSE RAISE EXCEPTION 'SUPPLEMENTAL_TABLE_NOT_ALLOWED';END CASE;$new$;
BEGIN
 SELECT pg_get_functiondef(target) INTO STRICT definition;
 IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 OR definition NOT LIKE '%WHEN ''rounding_accruals'' THEN%' OR definition NOT LIKE '%WHEN ''rounding_releases'' THEN%' OR definition NOT LIKE '%WHEN ''allocation_proposals'' THEN%' OR definition NOT LIKE '%WHEN ''cash_returns'' THEN%' OR definition LIKE '%WHEN ''signed_receipt_inbox'' THEN%' THEN RAISE EXCEPTION 'SIGNED_RECEIPT_SUPPLEMENTS_UPGRADE_MISMATCH'; END IF;
 next_definition:=replace(definition,needle,branch);
 IF replace(next_definition,branch,needle) IS DISTINCT FROM definition THEN RAISE EXCEPTION 'SIGNED_RECEIPT_SUPPLEMENTS_UPGRADE_MISMATCH'; END IF;
 EXECUTE next_definition;
END $upgrade$;
COMMIT;
