BEGIN;
-- The root executes under its fixed function owner. Role membership is not a call origin:
-- superusers may satisfy pg_has_role(... runtime ...), but runtime sessions still cannot prove effects.
-- Replacing only the guard keeps the existing trigger, grants and permanent fence.
CREATE OR REPLACE FUNCTION anygrok_business.guard_native_dispatch_columns() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $dispatch$
DECLARE root_owner oid;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'NATIVE_HISTORY_DELETE_FORBIDDEN'; END IF;
 SELECT p.proowner INTO STRICT root_owner FROM pg_catalog.pg_proc p
 WHERE p.oid='anygrok_business.apply_prepared_unit_root(uuid,anygrok_business.digest256,bigint,text)'::regprocedure;
 IF (NEW.remote_effect='verified' OR NEW.state='applied') AND current_user::regrole::oid IS DISTINCT FROM root_owner
 THEN RAISE EXCEPTION 'DISPATCH_CANNOT_VERIFY_REMOTE_EFFECT'; END IF;
 IF NEW.revision<OLD.revision OR OLD.first_send_at IS NOT NULL AND NEW.first_send_at IS DISTINCT FROM OLD.first_send_at
  OR OLD.remote_effect IN ('may_have_sent','verified') AND NEW.remote_effect='not_sent'
 THEN RAISE EXCEPTION 'NATIVE_DISPATCH_FENCE_OR_EFFECT_REWIND'; END IF;
 RETURN NEW;
END $dispatch$;
REVOKE ALL ON FUNCTION anygrok_business.guard_native_dispatch_columns() FROM PUBLIC;
COMMIT;
