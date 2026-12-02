BEGIN;
-- PostgreSQL 15+ NULLS NOT DISTINCT is intentional: unscoped legacy sources are
-- one explicit (NULL,NULL) namespace, never aliases for another instance/epoch.
-- Locate the old unique constraint by its exact columns, NOT a truncated name.
DO $receipt_namespace$
DECLARE old_name text; matches integer;
BEGIN
 SELECT count(*),min(c.conname::text) INTO matches,old_name
 FROM pg_catalog.pg_constraint c
 WHERE c.conrelid='anygrok_business.normalized_evidence_registry'::regclass AND c.contype='u'
  AND ARRAY(SELECT a.attname::text FROM unnest(c.conkey) k(attnum)
   JOIN pg_catalog.pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum ORDER BY a.attname)
   = ARRAY['environment','issuer','kind','source_ref']::text[];
 IF matches<>1 THEN RAISE EXCEPTION 'RECEIPT_SOURCE_CONSTRAINT_UPGRADE_MISMATCH'; END IF;
 EXECUTE format('ALTER TABLE anygrok_business.normalized_evidence_registry DROP CONSTRAINT %I',old_name);
END $receipt_namespace$;
ALTER TABLE anygrok_business.normalized_evidence_registry
 ADD CONSTRAINT normalized_evidence_namespace_source
 UNIQUE NULLS NOT DISTINCT(issuer,environment,instance_ref,epoch,kind,source_ref);
-- Event uniqueness deliberately excludes kind. Existing conflicting history is
-- not silently rewritten: migration fails closed and requires operator review.
CREATE UNIQUE INDEX normalized_evidence_event_namespace
 ON anygrok_business.normalized_evidence_registry(issuer,environment,instance_ref,epoch,event_id) NULLS NOT DISTINCT
 WHERE event_id IS NOT NULL;

CREATE TABLE anygrok_business.normalized_receipt_originals (
 evidence_id uuid PRIMARY KEY REFERENCES anygrok_business.normalized_evidence_registry(id) ON DELETE RESTRICT,
 raw_body_base64 text NOT NULL CHECK(length(raw_body_base64) BETWEEN 4 AND 1398104),
 signature text NOT NULL CHECK(length(signature)=86 AND signature ~ '^[A-Za-z0-9_-]+$'),
 raw_digest anygrok_business.digest256 NOT NULL,payload_digest anygrok_business.digest256 NOT NULL,target_digest anygrok_business.digest256 NOT NULL,
 issuer text NOT NULL CHECK(length(issuer)>0),environment text NOT NULL CHECK(length(environment) BETWEEN 1 AND 100),
 instance_ref text,epoch text,event_id text NOT NULL CHECK(length(event_id) BETWEEN 1 AND 200),
 kind text NOT NULL CHECK(length(kind) BETWEEN 1 AND 100),subject_id text NOT NULL CHECK(length(subject_id) BETWEEN 1 AND 200),
 source_ref text NOT NULL CHECK(length(source_ref) BETWEEN 1 AND 500),
 verification_method text NOT NULL CHECK(verification_method IN ('provider_signature','native_http_verifier','independent_reconciliation','human_attestation')),
 key_id text NOT NULL CHECK(length(key_id) BETWEEN 1 AND 100),
 issued_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,registered_at timestamptz NOT NULL,
 CHECK((instance_ref IS NULL AND epoch IS NULL) OR (length(instance_ref) BETWEEN 1 AND 100 AND length(epoch) BETWEEN 1 AND 100 AND instance_ref IS NOT NULL AND epoch IS NOT NULL)),
 CHECK(expires_at>issued_at AND registered_at>=issued_at AND registered_at<expires_at),
 CONSTRAINT receipt_original_event_namespace UNIQUE NULLS NOT DISTINCT(issuer,environment,instance_ref,epoch,event_id)
);
CREATE INDEX receipt_original_raw_identity ON anygrok_business.normalized_receipt_originals(environment,raw_digest);
-- A conflict is an append-only observation, not a revocation or a replacement.
-- Random per-attempt ID preserves repeated conflict observations independently.
CREATE TABLE anygrok_business.normalized_receipt_conflicts (
 id uuid PRIMARY KEY,
 original_evidence_id uuid NOT NULL REFERENCES anygrok_business.normalized_evidence_registry(id) ON DELETE RESTRICT,
 original_payload_digest anygrok_business.digest256 NOT NULL,
 reason text NOT NULL CHECK(reason IN ('original_event_conflict','registry_event_conflict','registry_identity_conflict','registry_source_conflict')),
 attempted_evidence_id uuid NOT NULL,raw_body_base64 text NOT NULL CHECK(length(raw_body_base64) BETWEEN 4 AND 1398104),
 signature text NOT NULL CHECK(length(signature)=86 AND signature ~ '^[A-Za-z0-9_-]+$'),
 raw_digest anygrok_business.digest256 NOT NULL,payload_digest anygrok_business.digest256 NOT NULL,target_digest anygrok_business.digest256 NOT NULL,
 issuer text NOT NULL,environment text NOT NULL,instance_ref text,epoch text,event_id text NOT NULL,kind text NOT NULL,subject_id text NOT NULL,source_ref text NOT NULL,
 verification_method text NOT NULL,key_id text NOT NULL,issued_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,quarantined_at timestamptz NOT NULL,
 CHECK((instance_ref IS NULL AND epoch IS NULL) OR (instance_ref IS NOT NULL AND epoch IS NOT NULL)),
 CHECK(expires_at>issued_at AND quarantined_at>=issued_at AND quarantined_at<expires_at)
);
CREATE INDEX receipt_conflicts_original ON anygrok_business.normalized_receipt_conflicts(original_evidence_id,quarantined_at);
CREATE TRIGGER receipt_original_immutable BEFORE UPDATE OR DELETE ON anygrok_business.normalized_receipt_originals
 FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation();
CREATE TRIGGER receipt_conflict_immutable BEFORE UPDATE OR DELETE ON anygrok_business.normalized_receipt_conflicts
 FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation();
CREATE TRIGGER receipt_original_no_truncate BEFORE TRUNCATE ON anygrok_business.normalized_receipt_originals
 FOR EACH STATEMENT EXECUTE FUNCTION anygrok_business.reject_history_mutation();
CREATE TRIGGER receipt_conflict_no_truncate BEFORE TRUNCATE ON anygrok_business.normalized_receipt_conflicts
 FOR EACH STATEMENT EXECUTE FUNCTION anygrok_business.reject_history_mutation();
REVOKE ALL ON anygrok_business.normalized_receipt_originals,anygrok_business.normalized_receipt_conflicts FROM PUBLIC,anygrok_runtime,anygrok_backup_reader;
REVOKE ALL ON anygrok_business.normalized_receipt_originals,anygrok_business.normalized_receipt_conflicts FROM anygrok_evidence_verifier;
GRANT SELECT,INSERT ON anygrok_business.normalized_receipt_originals,anygrok_business.normalized_receipt_conflicts TO anygrok_evidence_verifier;
COMMIT;
