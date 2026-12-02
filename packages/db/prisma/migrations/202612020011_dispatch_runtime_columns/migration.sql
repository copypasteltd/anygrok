BEGIN;
-- No amount, owner, namespace, intent, evidence or policy columns are writable here.
GRANT SELECT ON anygrok_business.native_operations TO anygrok_runtime;
GRANT UPDATE(state,remote_effect,first_send_at,lease_token,lease_until,revision) ON anygrok_business.native_operations TO anygrok_runtime;
CREATE FUNCTION anygrok_business.guard_native_dispatch_columns() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'NATIVE_HISTORY_DELETE_FORBIDDEN';END IF;
 IF pg_has_role(current_user,'anygrok_runtime','MEMBER') AND (NEW.remote_effect='verified' OR NEW.state='applied') THEN RAISE EXCEPTION 'DISPATCH_CANNOT_VERIFY_REMOTE_EFFECT';END IF;
 IF NEW.revision<OLD.revision OR OLD.first_send_at IS NOT NULL AND NEW.first_send_at IS DISTINCT FROM OLD.first_send_at OR OLD.remote_effect IN ('may_have_sent','verified') AND NEW.remote_effect='not_sent' THEN RAISE EXCEPTION 'NATIVE_DISPATCH_FENCE_OR_EFFECT_REWIND';END IF;RETURN NEW;
END $$;
CREATE TRIGGER native_dispatch_guard BEFORE UPDATE OR DELETE ON anygrok_business.native_operations FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_native_dispatch_columns();
REVOKE ALL ON FUNCTION anygrok_business.guard_native_dispatch_columns() FROM PUBLIC;
COMMIT;
