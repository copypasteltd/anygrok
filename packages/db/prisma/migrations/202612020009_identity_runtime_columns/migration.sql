BEGIN;
-- Identity persistence is non-economic: no verifier or financial DML granted.
GRANT SELECT,INSERT ON anygrok_business.auth_sessions,anygrok_business.step_up_evidence TO anygrok_runtime;
GRANT UPDATE(revoked_at) ON anygrok_business.auth_sessions TO anygrok_runtime;
GRANT UPDATE(consumed_at) ON anygrok_business.step_up_evidence TO anygrok_runtime;
CREATE FUNCTION anygrok_business.guard_auth_session_columns() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
 IF TG_OP='DELETE' OR to_jsonb(NEW)-'revoked_at' IS DISTINCT FROM to_jsonb(OLD)-'revoked_at' OR OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN RAISE EXCEPTION 'AUTH_SESSION_IDENTITY_IMMUTABLE'; END IF;RETURN NEW;
END $$;
CREATE TRIGGER auth_session_identity BEFORE UPDATE OR DELETE ON anygrok_business.auth_sessions FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_auth_session_columns();
CREATE FUNCTION anygrok_business.guard_stepup_columns() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
 IF TG_OP='DELETE' OR to_jsonb(NEW)-'consumed_at' IS DISTINCT FROM to_jsonb(OLD)-'consumed_at' OR OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at THEN RAISE EXCEPTION 'STEPUP_SINGLE_CONSUMPTION'; END IF;RETURN NEW;
END $$;
CREATE TRIGGER stepup_single_consumption BEFORE UPDATE OR DELETE ON anygrok_business.step_up_evidence FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_stepup_columns();
REVOKE ALL ON FUNCTION anygrok_business.guard_auth_session_columns(),anygrok_business.guard_stepup_columns() FROM PUBLIC;
COMMIT;
