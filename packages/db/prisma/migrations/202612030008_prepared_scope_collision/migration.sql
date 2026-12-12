BEGIN;
-- Rename the ordered-lock loop variable without changing its lock semantics.
-- Actual API-idempotency SELECT scope collided with the former PLpgSQL name.
DO $repair$
DECLARE target regprocedure:='anygrok_business.apply_prepared_unit_root(uuid,anygrok_business.digest256,bigint,text)'::regprocedure; definition text; updated text; needle text:='name text; scope text; jid uuid;'; replacement text:='name text; locked_scope text; jid uuid;';
 old_loop text:=$old$ FOR scope IN SELECT value FROM jsonb_array_elements_text(u.payload->'rootKeys') ORDER BY value LOOP INSERT INTO anygrok_business.normalized_scope_locks(scope_key)VALUES(scope)ON CONFLICT DO NOTHING;PERFORM 1 FROM anygrok_business.normalized_scope_locks WHERE scope_key=scope FOR UPDATE;END LOOP;$old$;
 new_loop text:=$new$ FOR locked_scope IN SELECT value FROM jsonb_array_elements_text(u.payload->'rootKeys') ORDER BY value LOOP INSERT INTO anygrok_business.normalized_scope_locks(scope_key)VALUES(locked_scope)ON CONFLICT DO NOTHING;PERFORM 1 FROM anygrok_business.normalized_scope_locks WHERE scope_key=locked_scope FOR UPDATE;END LOOP;$new$;
BEGIN
 SELECT pg_get_functiondef(target) INTO STRICT definition;
 IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 OR (length(definition)-length(replace(definition,old_loop,'')))/length(old_loop)<>1 OR definition NOT LIKE '%INDEPENDENT_SOURCE_EVIDENCE_REQUIRED%' OR definition NOT LIKE '%api_idempotency%' THEN RAISE EXCEPTION 'PREPARED_SCOPE_COLLISION_UPGRADE_MISMATCH'; END IF;
 updated:=replace(replace(definition,needle,replacement),old_loop,new_loop);
 IF replace(replace(updated,replacement,needle),new_loop,old_loop) IS DISTINCT FROM definition THEN RAISE EXCEPTION 'PREPARED_SCOPE_COLLISION_UPGRADE_MISMATCH'; END IF;
 EXECUTE updated;
END $repair$;
COMMIT;
