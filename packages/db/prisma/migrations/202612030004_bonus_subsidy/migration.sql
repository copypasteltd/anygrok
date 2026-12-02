BEGIN;
-- Dedicated source-derived lifecycles. Payloads are exact signed prepared-unit
-- capsules, NOT raw original evidence, execution balances, cash, or earnings.
CREATE TABLE anygrok_business.bonus_grants (
 id text PRIMARY KEY, payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND payload->>'grant_id'=id),
 revision bigint NOT NULL CHECK(revision>0), source_evidence_refs jsonb NOT NULL CHECK(jsonb_typeof(source_evidence_refs)='array' AND jsonb_array_length(source_evidence_refs)>0),
 consumer_id text GENERATED ALWAYS AS(payload->>'consumer_id') STORED NOT NULL,
 state text GENERATED ALWAYS AS(payload->>'status') STORED NOT NULL CHECK(state IN ('requested','issuing','active','expiring','converting','expired')),
 treasury_reservation_ref text GENERATED ALWAYS AS(payload->>'budget_reservation_ref') STORED NOT NULL UNIQUE,
 amount anygrok_business.nonnegative_amount GENERATED ALWAYS AS((payload->>'amount')::numeric) STORED CHECK(amount>0)
);
CREATE TABLE anygrok_business.bonus_commands (
 id text PRIMARY KEY, payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND payload->>'command_id'=id),
 revision bigint NOT NULL CHECK(revision>0), source_evidence_refs jsonb NOT NULL CHECK(jsonb_typeof(source_evidence_refs)='array' AND jsonb_array_length(source_evidence_refs)>0),
 grant_id text GENERATED ALWAYS AS(payload->>'grant_id') STORED NOT NULL REFERENCES anygrok_business.bonus_grants(id) DEFERRABLE INITIALLY DEFERRED,
 kind text GENERATED ALWAYS AS(payload->>'kind') STORED NOT NULL CHECK(kind IN ('native_bonus_issue','native_bonus_expire','native_bonus_convert')),
 state text GENERATED ALWAYS AS(payload->>'status') STORED NOT NULL CHECK(state IN ('claimed','held','succeeded')),
 native_effect_key text GENERATED ALWAYS AS(payload->>'native_effect_key') STORED UNIQUE,
 CHECK(payload->>'send_fence'='1'),
 CHECK((state IN ('claimed','held') AND payload->>'effect_state'='unknown' AND payload->>'remote_effect'='may_have_sent') OR (state='succeeded' AND payload->>'effect_state'='confirmed' AND payload->>'remote_effect'='confirmed_applied' AND payload ? 'effect_evidence_id' AND payload ? 'native_effect_key'))
);
CREATE TABLE anygrok_business.subsidy_budgets (
 id text PRIMARY KEY, payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND payload->>'budget_id'=id),
 revision bigint NOT NULL CHECK(revision>0), source_evidence_refs jsonb NOT NULL CHECK(jsonb_typeof(source_evidence_refs)='array' AND jsonb_array_length(source_evidence_refs)>0),
 state text GENERATED ALWAYS AS(payload->>'status') STORED NOT NULL CHECK(state IN ('requested','active')),
 treasury_reservation_ref text GENERATED ALWAYS AS(payload->>'treasury_reservation_ref') STORED NOT NULL UNIQUE,
 total anygrok_business.nonnegative_amount GENERATED ALWAYS AS((payload->>'total')::numeric) STORED NOT NULL CHECK(total>0),
 available anygrok_business.nonnegative_amount GENERATED ALWAYS AS((payload->>'available')::numeric) STORED NOT NULL,
 reserved anygrok_business.nonnegative_amount GENERATED ALWAYS AS((payload->>'reserved')::numeric) STORED NOT NULL,
 spent anygrok_business.nonnegative_amount GENERATED ALWAYS AS((payload->>'spent')::numeric) STORED NOT NULL,
 CHECK(total=available+reserved+spent)
);
CREATE TABLE anygrok_business.subsidy_expenses (
 id text PRIMARY KEY, payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND payload->>'expense_id'=id),
 revision bigint NOT NULL CHECK(revision>0), source_evidence_refs jsonb NOT NULL CHECK(jsonb_typeof(source_evidence_refs)='array' AND jsonb_array_length(source_evidence_refs)>0),
 budget_id text GENERATED ALWAYS AS(payload->>'budget_id') STORED NOT NULL REFERENCES anygrok_business.subsidy_budgets(id) DEFERRABLE INITIALLY DEFERRED,
 attempt_id text GENERATED ALWAYS AS(payload->>'attempt_id') STORED NOT NULL UNIQUE,
 reservation_key text GENERATED ALWAYS AS(payload->>'reservation_key') STORED NOT NULL UNIQUE,
 state text GENERATED ALWAYS AS(payload->>'status') STORED NOT NULL CHECK(state IN ('requested','reserved','held','spent')),
 amount anygrok_business.nonnegative_amount GENERATED ALWAYS AS((payload->>'amount')::numeric) STORED NOT NULL CHECK(amount>0),
 CHECK(payload->>'normal_earning_base'='0' AND payload->>'customer_paid_base'='0')
);
CREATE TABLE anygrok_business.bonus_subsidy_events (
 id text PRIMARY KEY, payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object' AND payload->>'event_id'=id),
 revision bigint NOT NULL CHECK(revision>0), source_evidence_refs jsonb NOT NULL CHECK(jsonb_typeof(source_evidence_refs)='array' AND jsonb_array_length(source_evidence_refs)>0),
 sequence bigint GENERATED ALWAYS AS((payload->>'sequence')::bigint) STORED NOT NULL UNIQUE CHECK(sequence>0),
 command_kind text GENERATED ALWAYS AS(payload->'command'->>'kind') STORED NOT NULL CHECK(command_kind IN ('bonus_request','bonus_issue_claim','bonus_expiry_claim','bonus_conversion_claim','bonus_apply','bonus_hold','subsidy_budget_request','subsidy_budget_approve','subsidy_expense_request','subsidy_expense_claim','subsidy_expense_apply','subsidy_expense_hold')),
 CHECK(payload->'command'->>'eventId'=id AND payload ? 'command_digest' AND payload ? 'occurred_at' AND payload ? 'result')
);
REVOKE ALL ON anygrok_business.bonus_grants,anygrok_business.bonus_commands,anygrok_business.subsidy_budgets,anygrok_business.subsidy_expenses,anygrok_business.bonus_subsidy_events FROM PUBLIC,anygrok_runtime,anygrok_evidence_verifier;
GRANT SELECT ON anygrok_business.bonus_grants,anygrok_business.bonus_commands,anygrok_business.subsidy_budgets,anygrok_business.subsidy_expenses,anygrok_business.bonus_subsidy_events TO anygrok_backup_reader;

CREATE FUNCTION anygrok_business.guard_bonus_subsidy_record() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$
BEGIN
 IF current_user::regrole::oid IS DISTINCT FROM (SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid='anygrok_business.apply_prepared_unit_supplements(uuid,anygrok_business.digest256)'::regprocedure) THEN RAISE EXCEPTION 'BONUS_SUBSIDY_PREPARED_UNIT_REQUIRED'; END IF;
 IF TG_OP='DELETE' OR TG_TABLE_NAME='bonus_subsidy_events' AND TG_OP='UPDATE' THEN RAISE EXCEPTION 'BONUS_SUBSIDY_PERMANENT_HISTORY'; END IF;
 IF TG_OP='UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id OR NEW.revision<=OLD.revision) THEN RAISE EXCEPTION 'BONUS_SUBSIDY_REVISION_REQUIRED'; END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER bonus_grants_guard BEFORE INSERT OR UPDATE OR DELETE ON anygrok_business.bonus_grants FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_bonus_subsidy_record();
CREATE TRIGGER bonus_commands_guard BEFORE INSERT OR UPDATE OR DELETE ON anygrok_business.bonus_commands FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_bonus_subsidy_record();
CREATE TRIGGER subsidy_budgets_guard BEFORE INSERT OR UPDATE OR DELETE ON anygrok_business.subsidy_budgets FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_bonus_subsidy_record();
CREATE TRIGGER subsidy_expenses_guard BEFORE INSERT OR UPDATE OR DELETE ON anygrok_business.subsidy_expenses FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_bonus_subsidy_record();
CREATE TRIGGER bonus_subsidy_events_guard BEFORE INSERT OR UPDATE OR DELETE ON anygrok_business.bonus_subsidy_events FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_bonus_subsidy_record();
CREATE TRIGGER bonus_grants_no_truncate BEFORE TRUNCATE ON anygrok_business.bonus_grants FOR EACH STATEMENT EXECUTE FUNCTION anygrok_business.reject_history_mutation();
CREATE TRIGGER bonus_commands_no_truncate BEFORE TRUNCATE ON anygrok_business.bonus_commands FOR EACH STATEMENT EXECUTE FUNCTION anygrok_business.reject_history_mutation();
CREATE TRIGGER subsidy_budgets_no_truncate BEFORE TRUNCATE ON anygrok_business.subsidy_budgets FOR EACH STATEMENT EXECUTE FUNCTION anygrok_business.reject_history_mutation();
CREATE TRIGGER subsidy_expenses_no_truncate BEFORE TRUNCATE ON anygrok_business.subsidy_expenses FOR EACH STATEMENT EXECUTE FUNCTION anygrok_business.reject_history_mutation();
CREATE TRIGGER bonus_subsidy_events_no_truncate BEFORE TRUNCATE ON anygrok_business.bonus_subsidy_events FOR EACH STATEMENT EXECUTE FUNCTION anygrok_business.reject_history_mutation();

-- Invoker-only helper. The pre-existing SECURITY DEFINER unit function owns
-- dispatch. Exact row membership + current registered originals are mandatory.
CREATE FUNCTION anygrok_business.apply_prepared_bonus_subsidy(p_id uuid,p_digest anygrok_business.digest256,p_table text,p_row jsonb) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,anygrok_business AS $bonus$
DECLARE u anygrok_business.normalized_prepared_units%ROWTYPE; old jsonb; old_revision bigint; ref text;
BEGIN
 IF current_user::regrole::oid IS DISTINCT FROM (SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid='anygrok_business.apply_prepared_unit_supplements(uuid,anygrok_business.digest256)'::regprocedure) THEN RAISE EXCEPTION 'BONUS_SUBSIDY_PREPARED_UNIT_REQUIRED'; END IF;
 SELECT * INTO STRICT u FROM anygrok_business.normalized_prepared_units WHERE id=p_id AND unit_digest=p_digest FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM anygrok_business.normalized_applied_units WHERE id=p_id AND unit_digest=p_digest) THEN RAISE EXCEPTION 'CORE_UNIT_NOT_APPLIED'; END IF;
 IF u.expires_at<=CURRENT_TIMESTAMP OR p_table<>ALL(ARRAY['bonus_grants','bonus_commands','subsidy_budgets','subsidy_expenses','bonus_subsidy_events']) OR jsonb_typeof(p_row)<>'object' OR NOT (p_row ?& ARRAY['id','payload','revision','source_evidence_refs']) OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_row) k WHERE k<>ALL(ARRAY['id','payload','revision','source_evidence_refs'])) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(u.payload->'supplemental') s WHERE s->>'table'=p_table AND s->'row'=p_row) THEN RAISE EXCEPTION 'BONUS_SUBSIDY_EXACT_PREPARED_ROW_REQUIRED'; END IF;
 IF jsonb_typeof(p_row->'source_evidence_refs')<>'array' OR jsonb_array_length(p_row->'source_evidence_refs')=0 THEN RAISE EXCEPTION 'BONUS_SUBSIDY_ORIGINAL_PROOFS_REQUIRED'; END IF;
 FOR ref IN SELECT jsonb_array_elements_text(p_row->'source_evidence_refs') LOOP
  IF NOT (u.payload->'evidenceIds' ? ref) OR NOT EXISTS(SELECT 1 FROM anygrok_business.normalized_evidence_registry e JOIN anygrok_business.normalized_receipt_originals o ON o.evidence_id=e.id WHERE e.id=ref::uuid AND e.environment=u.environment AND e.revoked_at IS NULL AND e.issued_at<=CURRENT_TIMESTAMP AND e.expires_at>CURRENT_TIMESTAMP AND e.verification_method IN ('provider_signature','native_http_verifier','independent_reconciliation') AND e.raw_digest IS NOT NULL AND e.event_id IS NOT NULL AND (o.issuer,o.environment,o.instance_ref,o.epoch,o.event_id,o.raw_digest,o.kind,o.subject_id,o.payload_digest,o.target_digest,o.source_ref,o.issued_at,o.expires_at) IS NOT DISTINCT FROM (e.issuer,e.environment,e.instance_ref,e.epoch,e.event_id,e.raw_digest,e.kind,e.subject_id,e.payload_digest,e.target_digest,e.source_ref,e.issued_at,e.expires_at) AND NOT EXISTS(SELECT 1 FROM anygrok_business.normalized_evidence_revocations v WHERE v.evidence_id=e.id)) THEN RAISE EXCEPTION 'BONUS_SUBSIDY_CURRENT_ORIGINAL_REQUIRED'; END IF;
 END LOOP;
 CASE p_table
 WHEN 'bonus_grants' THEN
  SELECT a.payload,a.revision INTO old,old_revision FROM anygrok_business.bonus_grants a WHERE id=p_row->>'id' FOR UPDATE;
  IF old IS NULL THEN INSERT INTO anygrok_business.bonus_grants(id,payload,revision,source_evidence_refs) VALUES(p_row->>'id',p_row->'payload',(p_row->>'revision')::bigint,p_row->'source_evidence_refs');
  ELSIF old IS DISTINCT FROM p_row->'payload' THEN
   IF (old-ARRAY['status','revision','lot_id','pending_command_id','issue_journal_id','issue_evidence_id','expiry_journal_id','current_policy_id','converted']) IS DISTINCT FROM (p_row->'payload'-ARRAY['status','revision','lot_id','pending_command_id','issue_journal_id','issue_evidence_id','expiry_journal_id','current_policy_id','converted']) OR old->>'status'='expired' THEN RAISE EXCEPTION 'BONUS_GRANT_ORIGIN_IMMUTABLE'; END IF;
   UPDATE anygrok_business.bonus_grants SET payload=p_row->'payload',revision=(p_row->>'revision')::bigint,source_evidence_refs=p_row->'source_evidence_refs' WHERE id=p_row->>'id';
  END IF;
 WHEN 'bonus_commands' THEN
  SELECT a.payload,a.revision INTO old,old_revision FROM anygrok_business.bonus_commands a WHERE id=p_row->>'id' FOR UPDATE;
  IF old IS NULL THEN INSERT INTO anygrok_business.bonus_commands(id,payload,revision,source_evidence_refs) VALUES(p_row->>'id',p_row->'payload',(p_row->>'revision')::bigint,p_row->'source_evidence_refs');
  ELSIF old IS DISTINCT FROM p_row->'payload' THEN
   IF (old-ARRAY['status','effect_state','remote_effect','effect_evidence_id','native_effect_key','reason_code','manual_hold','updated_at','revision']) IS DISTINCT FROM (p_row->'payload'-ARRAY['status','effect_state','remote_effect','effect_evidence_id','native_effect_key','reason_code','manual_hold','updated_at','revision']) OR old->>'status'='succeeded' THEN RAISE EXCEPTION 'BONUS_ORIGINAL_COMMAND_IMMUTABLE'; END IF;
   UPDATE anygrok_business.bonus_commands SET payload=p_row->'payload',revision=(p_row->>'revision')::bigint,source_evidence_refs=p_row->'source_evidence_refs' WHERE id=p_row->>'id';
  END IF;
 WHEN 'subsidy_budgets' THEN
  SELECT a.payload,a.revision INTO old,old_revision FROM anygrok_business.subsidy_budgets a WHERE id=p_row->>'id' FOR UPDATE;
  IF old IS NULL THEN INSERT INTO anygrok_business.subsidy_budgets(id,payload,revision,source_evidence_refs) VALUES(p_row->>'id',p_row->'payload',(p_row->>'revision')::bigint,p_row->'source_evidence_refs');
  ELSIF old IS DISTINCT FROM p_row->'payload' THEN
   IF (old-ARRAY['status','revision','approval_ids','available','reserved','spent']) IS DISTINCT FROM (p_row->'payload'-ARRAY['status','revision','approval_ids','available','reserved','spent']) OR old->>'status'='active' AND p_row->'payload'->>'status'<>'active' OR (p_row->'payload'->>'spent')::numeric<(old->>'spent')::numeric THEN RAISE EXCEPTION 'SUBSIDY_TREASURY_ORIGIN_IMMUTABLE'; END IF;
   UPDATE anygrok_business.subsidy_budgets SET payload=p_row->'payload',revision=(p_row->>'revision')::bigint,source_evidence_refs=p_row->'source_evidence_refs' WHERE id=p_row->>'id';
  END IF;
 WHEN 'subsidy_expenses' THEN
  SELECT a.payload,a.revision INTO old,old_revision FROM anygrok_business.subsidy_expenses a WHERE id=p_row->>'id' FOR UPDATE;
  IF old IS NULL THEN INSERT INTO anygrok_business.subsidy_expenses(id,payload,revision,source_evidence_refs) VALUES(p_row->>'id',p_row->'payload',(p_row->>'revision')::bigint,p_row->'source_evidence_refs');
  ELSIF old IS DISTINCT FROM p_row->'payload' THEN
   IF (old-ARRAY['status','revision','approval_ids','reserved_at','claim_event_id','reason_code','manual_hold','journal_id','spent_at']) IS DISTINCT FROM (p_row->'payload'-ARRAY['status','revision','approval_ids','reserved_at','claim_event_id','reason_code','manual_hold','journal_id','spent_at']) OR old->>'status'='spent' OR old->>'status' IN ('reserved','held') AND p_row->'payload'->>'status'='requested' THEN RAISE EXCEPTION 'SUBSIDY_PERMANENT_RESERVATION_REQUIRED'; END IF;
   UPDATE anygrok_business.subsidy_expenses SET payload=p_row->'payload',revision=(p_row->>'revision')::bigint,source_evidence_refs=p_row->'source_evidence_refs' WHERE id=p_row->>'id';
  END IF;
 WHEN 'bonus_subsidy_events' THEN
  SELECT a.payload INTO old FROM anygrok_business.bonus_subsidy_events a WHERE id=p_row->>'id';
  IF old IS NULL THEN INSERT INTO anygrok_business.bonus_subsidy_events(id,payload,revision,source_evidence_refs) VALUES(p_row->>'id',p_row->'payload',(p_row->>'revision')::bigint,p_row->'source_evidence_refs');
  ELSIF old IS DISTINCT FROM p_row->'payload' THEN RAISE EXCEPTION 'BONUS_SUBSIDY_EVENT_IMMUTABLE'; END IF;
 ELSE RAISE EXCEPTION 'BONUS_SUBSIDY_TABLE_NOT_ALLOWED';
 END CASE;
END $bonus$;
REVOKE ALL ON FUNCTION anygrok_business.guard_bonus_subsidy_record(),anygrok_business.apply_prepared_bonus_subsidy(uuid,anygrok_business.digest256,text,jsonb) FROM PUBLIC,anygrok_runtime,anygrok_evidence_verifier;

-- Preserve every existing financial and signed-inbox branch byte-for-byte.
DO $upgrade$
DECLARE target regprocedure:='anygrok_business.apply_prepared_unit_supplements(uuid,anygrok_business.digest256)'::regprocedure; definition text; next_definition text;
 needle text:=$old$ ELSE RAISE EXCEPTION 'SUPPLEMENTAL_TABLE_NOT_ALLOWED';END CASE;$old$;
 branch text:=$new$ WHEN 'bonus_grants' THEN PERFORM anygrok_business.apply_prepared_bonus_subsidy(p_id,p_digest,'bonus_grants',r);
 WHEN 'bonus_commands' THEN PERFORM anygrok_business.apply_prepared_bonus_subsidy(p_id,p_digest,'bonus_commands',r);
 WHEN 'subsidy_budgets' THEN PERFORM anygrok_business.apply_prepared_bonus_subsidy(p_id,p_digest,'subsidy_budgets',r);
 WHEN 'subsidy_expenses' THEN PERFORM anygrok_business.apply_prepared_bonus_subsidy(p_id,p_digest,'subsidy_expenses',r);
 WHEN 'bonus_subsidy_events' THEN PERFORM anygrok_business.apply_prepared_bonus_subsidy(p_id,p_digest,'bonus_subsidy_events',r);
 ELSE RAISE EXCEPTION 'SUPPLEMENTAL_TABLE_NOT_ALLOWED';END CASE;$new$;
BEGIN
 SELECT pg_get_functiondef(target) INTO STRICT definition;
 IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 OR definition NOT LIKE '%WHEN ''rounding_accruals'' THEN%' OR definition NOT LIKE '%WHEN ''rounding_releases'' THEN%' OR definition NOT LIKE '%WHEN ''allocation_proposals'' THEN%' OR definition NOT LIKE '%WHEN ''cash_returns'' THEN%' OR definition NOT LIKE '%WHEN ''signed_receipt_inbox'' THEN%' OR definition LIKE '%WHEN ''bonus_grants'' THEN%' THEN RAISE EXCEPTION 'BONUS_SUBSIDY_SUPPLEMENTS_UPGRADE_MISMATCH'; END IF;
 next_definition:=replace(definition,needle,branch);
 IF replace(next_definition,branch,needle) IS DISTINCT FROM definition THEN RAISE EXCEPTION 'BONUS_SUBSIDY_SUPPLEMENTS_UPGRADE_MISMATCH'; END IF;
 EXECUTE next_definition;
END $upgrade$;
COMMIT;
