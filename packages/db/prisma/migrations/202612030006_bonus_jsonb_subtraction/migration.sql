BEGIN;
-- Parenthesize JSONB extraction before field subtraction. This forward repair
-- preserves the existing exact-row/original-source/owner/admission guards.
DO $repair$
DECLARE target regprocedure:='anygrok_business.apply_prepared_bonus_subsidy(uuid,anygrok_business.digest256,text,jsonb)'::regprocedure; definition text; updated text; occurrences integer;
 needle text:=$old$p_row->'payload'-ARRAY[$old$;
 replacement text:=$new$(p_row->'payload')-ARRAY[$new$;
BEGIN
 SELECT pg_get_functiondef(target) INTO STRICT definition;
 occurrences:=(length(definition)-length(replace(definition,needle,'')))/length(needle);
 IF occurrences<>5 OR definition NOT LIKE '%BONUS_DISPATCH_PERMANENT_RESERVATION_REQUIRED%' OR definition NOT LIKE '%BONUS_SUBSIDY_CURRENT_ORIGINAL_REQUIRED%' OR definition NOT LIKE '%BONUS_ORIGINAL_COMMAND_IMMUTABLE%' THEN RAISE EXCEPTION 'BONUS_JSONB_SUBTRACTION_UPGRADE_MISMATCH'; END IF;
 updated:=replace(definition,needle,replacement);
 IF replace(updated,replacement,needle) IS DISTINCT FROM definition THEN RAISE EXCEPTION 'BONUS_JSONB_SUBTRACTION_UPGRADE_MISMATCH'; END IF;
 EXECUTE updated;
END $repair$;
-- The old root declared an unused source_id variable that collides with typed
-- SELECT source_id columns during actual financial inserts.
DO $root_repair$
DECLARE target regprocedure:='anygrok_business.apply_prepared_unit_root(uuid,anygrok_business.digest256,bigint,text)'::regprocedure; definition text; updated text; needle text:='scope text; source_id text; jid uuid;'; replacement text:='scope text; jid uuid;';
BEGIN
 SELECT pg_get_functiondef(target) INTO STRICT definition;
 IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 OR definition NOT LIKE '%INDEPENDENT_SOURCE_EVIDENCE_REQUIRED%' OR definition NOT LIKE '%anygrok_business.post_journal%' THEN RAISE EXCEPTION 'PREPARED_SOURCE_ID_COLLISION_UPGRADE_MISMATCH'; END IF;
 updated:=replace(definition,needle,replacement);
 IF replace(updated,replacement,needle) IS DISTINCT FROM definition THEN RAISE EXCEPTION 'PREPARED_SOURCE_ID_COLLISION_UPGRADE_MISMATCH'; END IF;
 EXECUTE updated;
END $root_repair$;
COMMIT;
