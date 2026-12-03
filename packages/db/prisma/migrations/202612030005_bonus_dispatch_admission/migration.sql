BEGIN;
-- Extend the event-kind allowlist only; existing statuses and send fences remain unchanged.
ALTER TABLE anygrok_business.bonus_subsidy_events DROP CONSTRAINT bonus_subsidy_events_command_kind_check;
ALTER TABLE anygrok_business.bonus_subsidy_events ADD CONSTRAINT bonus_subsidy_events_command_kind_check CHECK(command_kind IN ('bonus_request','bonus_issue_claim','bonus_expiry_claim','bonus_conversion_claim','bonus_dispatch_reserve','bonus_apply','bonus_hold','subsidy_budget_request','subsidy_budget_approve','subsidy_expense_request','subsidy_expense_claim','subsidy_expense_apply','subsidy_expense_hold'));

-- Historical commands have no admission. Explicit ISSUE commands carry one permanent reservation.
ALTER TABLE anygrok_business.bonus_commands ADD CONSTRAINT bonus_commands_dispatch_admission_check CHECK((CASE
 WHEN payload ? 'dispatch_admission' OR payload->'intent' ? 'dispatch_protocol' THEN
  kind='native_bonus_issue' AND payload->'intent'->>'dispatch_protocol'='original_http_single_dispatch_v1' AND
  CASE payload->>'dispatch_admission'
   WHEN 'available' THEN NOT(payload ?| ARRAY['dispatch_admission_id','writer_instance_id','reserved_at'])
   WHEN 'reserved' THEN jsonb_typeof(payload->'dispatch_admission_id')='string' AND payload->>'dispatch_admission_id' ~* '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' AND jsonb_typeof(payload->'writer_instance_id')='string' AND length(btrim(payload->>'writer_instance_id')) BETWEEN 1 AND 200 AND jsonb_typeof(payload->'reserved_at')='string' AND payload->>'reserved_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$' AND payload->>'reserved_at'>=payload->>'created_at' AND payload->>'reserved_at'<=payload->>'updated_at'
   ELSE false END
 ELSE NOT(payload ?| ARRAY['dispatch_admission_id','writer_instance_id','reserved_at']) END) IS TRUE);
CREATE UNIQUE INDEX bonus_commands_dispatch_admission_id_key ON anygrok_business.bonus_commands((payload->>'dispatch_admission_id')) WHERE payload ? 'dispatch_admission_id';

-- Preserve all existing prepared-unit checks and branches. Admit only the exact
-- available -> reserved command/event capsule; no native database is involved.
DO $upgrade$
DECLARE target regprocedure:='anygrok_business.apply_prepared_bonus_subsidy(uuid,anygrok_business.digest256,text,jsonb)'::regprocedure; definition text; next_definition text;
 needle text:=$old$   IF (old-ARRAY['status','effect_state','remote_effect','effect_evidence_id','native_effect_key','reason_code','manual_hold','updated_at','revision']) IS DISTINCT FROM (p_row->'payload'-ARRAY['status','effect_state','remote_effect','effect_evidence_id','native_effect_key','reason_code','manual_hold','updated_at','revision']) OR old->>'status'='succeeded' THEN RAISE EXCEPTION 'BONUS_ORIGINAL_COMMAND_IMMUTABLE'; END IF;$old$;
 replacement text:=$new$   IF (old-ARRAY['status','effect_state','remote_effect','effect_evidence_id','native_effect_key','reason_code','manual_hold','updated_at','revision','dispatch_admission','dispatch_admission_id','writer_instance_id','reserved_at']) IS DISTINCT FROM (p_row->'payload'-ARRAY['status','effect_state','remote_effect','effect_evidence_id','native_effect_key','reason_code','manual_hold','updated_at','revision','dispatch_admission','dispatch_admission_id','writer_instance_id','reserved_at']) OR old->>'status'='succeeded' THEN RAISE EXCEPTION 'BONUS_ORIGINAL_COMMAND_IMMUTABLE'; END IF;
   IF jsonb_build_array(old->'dispatch_admission',old->'dispatch_admission_id',old->'writer_instance_id',old->'reserved_at') IS DISTINCT FROM jsonb_build_array(p_row->'payload'->'dispatch_admission',p_row->'payload'->'dispatch_admission_id',p_row->'payload'->'writer_instance_id',p_row->'payload'->'reserved_at') THEN
    IF (old->>'kind'='native_bonus_issue' AND old->'intent'->>'dispatch_protocol'='original_http_single_dispatch_v1' AND old->>'dispatch_admission'='available' AND NOT(old ?| ARRAY['dispatch_admission_id','writer_instance_id','reserved_at']) AND p_row->'payload'->>'dispatch_admission'='reserved' AND old->>'status'='claimed' AND p_row->'payload'->>'status'='claimed' AND old->>'effect_state'='unknown' AND p_row->'payload'->>'effect_state'='unknown' AND old->>'remote_effect'='may_have_sent' AND p_row->'payload'->>'remote_effect'='may_have_sent' AND old->>'send_fence'='1' AND p_row->'payload'->>'send_fence'='1' AND (old-ARRAY['dispatch_admission','updated_at','revision'])=(p_row->'payload'-ARRAY['dispatch_admission','dispatch_admission_id','writer_instance_id','reserved_at','updated_at','revision']) AND EXISTS(SELECT 1 FROM jsonb_array_elements(u.payload->'supplemental') e WHERE e->>'table'='bonus_subsidy_events' AND e->'row'->'payload'->'command'->>'kind'='bonus_dispatch_reserve' AND e->'row'->'payload'->'command'->>'commandId'=old->>'command_id' AND e->'row'->'payload'->'command'->>'admissionId'=p_row->'payload'->>'dispatch_admission_id' AND e->'row'->'payload'->'command'->>'writerInstanceId'=p_row->'payload'->>'writer_instance_id' AND e->'row'->'payload'->>'occurred_at'=p_row->'payload'->>'reserved_at' AND e->'row'->'payload'->'result'=p_row->'payload')) IS NOT TRUE THEN RAISE EXCEPTION 'BONUS_DISPATCH_PERMANENT_RESERVATION_REQUIRED'; END IF;
   END IF;$new$;
BEGIN
 SELECT pg_get_functiondef(target) INTO STRICT definition;
 IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 OR definition NOT LIKE '%BONUS_SUBSIDY_EXACT_PREPARED_ROW_REQUIRED%' OR definition NOT LIKE '%BONUS_SUBSIDY_CURRENT_ORIGINAL_REQUIRED%' THEN RAISE EXCEPTION 'BONUS_DISPATCH_ADMISSION_UPGRADE_MISMATCH'; END IF;
 next_definition:=replace(definition,needle,replacement);
 IF replace(next_definition,replacement,needle) IS DISTINCT FROM definition THEN RAISE EXCEPTION 'BONUS_DISPATCH_ADMISSION_UPGRADE_MISMATCH'; END IF;
 EXECUTE next_definition;
END $upgrade$;
COMMIT;
