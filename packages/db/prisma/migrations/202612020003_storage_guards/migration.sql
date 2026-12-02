BEGIN;
-- Business DB only. Roles are separate NOLOGIN groups; deployment binds distinct LOGINs.
-- No passwords, no grants on other schemas or databases, no runtime DDL.
CREATE ROLE anygrok_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE anygrok_ledger_builder NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE anygrok_evidence_verifier NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE anygrok_audit_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE anygrok_backup_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
REVOKE CREATE ON SCHEMA anygrok_business FROM PUBLIC;
GRANT USAGE ON SCHEMA anygrok_business TO anygrok_runtime,anygrok_ledger_builder,anygrok_evidence_verifier,anygrok_audit_reader,anygrok_backup_reader;
GRANT SELECT,INSERT ON anygrok_business.runtime_state TO anygrok_runtime;
GRANT UPDATE (version,revision,digest,payload,updated_at) ON anygrok_business.runtime_state TO anygrok_runtime;
GRANT SELECT,INSERT ON anygrok_business.platform_users,anygrok_business.external_identities,anygrok_business.audit_events TO anygrok_runtime;
GRANT UPDATE(status,display_name,revision,closed_at) ON anygrok_business.platform_users TO anygrok_runtime;
GRANT SELECT ON anygrok_business.audit_events TO anygrok_audit_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA anygrok_business TO anygrok_backup_reader;
-- No INSERT/UPDATE/DELETE to journal/lines/balances/verifications for runtime.
GRANT SELECT,INSERT ON anygrok_business.integration_instances,anygrok_business.native_usage_sources,anygrok_business.debit_verifications TO anygrok_evidence_verifier;
GRANT SELECT ON ALL TABLES IN SCHEMA anygrok_business TO anygrok_ledger_builder;
-- Builder has narrow functions only (added in following migration), not arbitrary table DML.
ALTER DEFAULT PRIVILEGES IN SCHEMA anygrok_business REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Defense in depth for compatibility aggregate: direct SQL cannot rewrite economic histories.
CREATE FUNCTION anygrok_business.guard_runtime_history() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,anygrok_business AS $$
DECLARE name text; item record; old_array jsonb; new_array jsonb;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'RUNTIME_DELETE_FORBIDDEN'; END IF;
 IF TG_OP='INSERT' THEN RETURN NEW; END IF;
 IF NEW.revision<>OLD.revision+1 OR NEW.version<>OLD.version OR NEW.payload->'demo' IS DISTINCT FROM OLD.payload->'demo' THEN RAISE EXCEPTION 'RUNTIME_REVISION_OR_IDENTITY'; END IF;
 old_array:=coalesce(OLD.payload->'audit','[]'::jsonb); new_array:=NEW.payload->'audit';
 IF jsonb_typeof(new_array) IS DISTINCT FROM 'array' OR jsonb_array_length(new_array)<jsonb_array_length(old_array) THEN RAISE EXCEPTION 'AUDIT_APPEND_ONLY'; END IF;
 FOR item IN SELECT value,ordinality FROM jsonb_array_elements(old_array) WITH ORDINALITY LOOP
  IF new_array->((item.ordinality-1)::int) IS DISTINCT FROM item.value THEN RAISE EXCEPTION 'AUDIT_IMMUTABLE_PREFIX'; END IF;
 END LOOP;
 FOREACH name IN ARRAY ARRAY['journals','paymentReceipts','allocations','settlementLines','identities'] LOOP
  FOR item IN SELECT key,value FROM jsonb_each(coalesce(OLD.payload->name,'{}'::jsonb)) LOOP
   IF NEW.payload->name->item.key IS DISTINCT FROM item.value THEN RAISE EXCEPTION 'IMMUTABLE_ECONOMIC_HISTORY'; END IF;
  END LOOP;
 END LOOP;
 FOR item IN SELECT key,value FROM jsonb_each(coalesce(OLD.payload->'evidenceRecords','{}'::jsonb)) LOOP
  IF (NEW.payload->'evidenceRecords'->item.key)-ARRAY['status','revoked_at','revision'] IS DISTINCT FROM item.value-ARRAY['status','revoked_at','revision'] THEN RAISE EXCEPTION 'EVIDENCE_IMMUTABLE_FACTS'; END IF;
  IF item.value->>'revoked_at' IS NOT NULL AND NEW.payload->'evidenceRecords'->item.key IS DISTINCT FROM item.value THEN RAISE EXCEPTION 'EVIDENCE_REVOCATION_FINAL'; END IF;
  IF item.value->>'revoked_at' IS NULL AND NEW.payload->'evidenceRecords'->item.key IS DISTINCT FROM item.value THEN
   IF item.value->>'status'<>'verified' OR NEW.payload->'evidenceRecords'->item.key->>'status'<>'revoked' OR NEW.payload->'evidenceRecords'->item.key->>'revoked_at' IS NULL
   OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(new_array) WITH ORDINALITY t(event,n) WHERE n>jsonb_array_length(old_array) AND event->>'target_id'=item.key) THEN RAISE EXCEPTION 'EVIDENCE_AUDITED_ONE_WAY_REVOCATION'; END IF;
  END IF;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER runtime_history_guard BEFORE INSERT OR UPDATE OR DELETE ON anygrok_business.runtime_state
FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_runtime_history();
REVOKE ALL ON FUNCTION anygrok_business.guard_runtime_history() FROM PUBLIC;

-- Independently immutable tables, including owner sessions accidentally granted broader DML.
CREATE FUNCTION anygrok_business.reject_history_mutation() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog AS $$ BEGIN RAISE EXCEPTION 'APPEND_ONLY_HISTORY'; END $$;
DO $$ DECLARE name text; BEGIN
 FOREACH name IN ARRAY ARRAY['external_identities','integration_instances','binding_epochs','financial_quotes','native_usage_sources','debit_verifications','funding_allocations','funding_allocation_adjustments','journal_lines','settlement_lines','withdrawal_approvals','payout_results','audit_events'] LOOP
  EXECUTE format('CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON anygrok_business.%I FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation()',name);
 END LOOP;
END $$;
-- Journal draft may transition once through the restricted builder, never rewrite a posted journal.
CREATE FUNCTION anygrok_business.guard_posted_journal() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog AS $$ BEGIN
 IF OLD.state='posted' OR TG_OP='DELETE' THEN RAISE EXCEPTION 'POSTED_JOURNAL_IMMUTABLE'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER posted_journal_guard BEFORE UPDATE OR DELETE ON anygrok_business.journals FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_posted_journal();
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA anygrok_business FROM PUBLIC;
COMMIT;
