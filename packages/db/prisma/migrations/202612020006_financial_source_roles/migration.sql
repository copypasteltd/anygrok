BEGIN;
-- Financial policy/provisioning and command preparation are separate from receipt verification and journal building.
CREATE ROLE anygrok_financial_provisioner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE ROLE anygrok_financial_commands NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
GRANT USAGE ON SCHEMA anygrok_business TO anygrok_financial_provisioner,anygrok_financial_commands;
GRANT SELECT,INSERT ON anygrok_business.policy_versions,anygrok_business.currency_policies,anygrok_business.consumer_accounts,anygrok_business.ledger_accounts TO anygrok_financial_provisioner;
GRANT SELECT ON anygrok_business.platform_users TO anygrok_financial_provisioner;
GRANT SELECT,INSERT ON anygrok_business.api_idempotency,anygrok_business.financial_quotes,anygrok_business.payment_orders,anygrok_business.payment_attempts TO anygrok_financial_commands;
GRANT SELECT ON anygrok_business.consumer_accounts,anygrok_business.currency_policies,anygrok_business.policy_versions,anygrok_business.integration_instances TO anygrok_financial_commands;
GRANT SELECT,INSERT ON anygrok_business.payment_receipts,anygrok_business.billing_mirrors TO anygrok_evidence_verifier;
GRANT SELECT ON anygrok_business.payment_attempts,anygrok_business.payment_orders,anygrok_business.financial_quotes,anygrok_business.consumer_accounts,anygrok_business.currency_policies TO anygrok_evidence_verifier;
-- Immutable approved policies and partition account identity. New version/subject rather than rewrite.
CREATE TRIGGER currency_policy_immutable BEFORE UPDATE OR DELETE ON anygrok_business.currency_policies FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation();
CREATE TRIGGER ledger_account_immutable BEFORE UPDATE OR DELETE ON anygrok_business.ledger_accounts FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation();
CREATE FUNCTION anygrok_business.guard_approved_policy() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
 IF TG_OP='DELETE' OR OLD.status IN ('approved','retired') THEN RAISE EXCEPTION 'APPROVED_POLICY_IMMUTABLE'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER approved_policy_immutable BEFORE UPDATE OR DELETE ON anygrok_business.policy_versions FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_approved_policy();
CREATE FUNCTION anygrok_business.guard_receipt_identity() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,anygrok_business AS $$ BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-'journal_id') IS DISTINCT FROM (to_jsonb(OLD)-'journal_id') OR OLD.journal_id IS NOT NULL OR NEW.journal_id IS NULL
 OR NOT EXISTS(SELECT 1 FROM anygrok_business.journals WHERE id=NEW.journal_id AND state='posted' AND source_type='payment_receipt' AND source_id=OLD.id) THEN RAISE EXCEPTION 'RECEIPT_FACTS_IMMUTABLE'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER receipt_facts_immutable BEFORE UPDATE OR DELETE ON anygrok_business.payment_receipts FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_receipt_identity();
CREATE FUNCTION anygrok_business.guard_mirror_identity() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-ARRAY['state','allocation_state','journal_id']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','allocation_state','journal_id']) OR (OLD.state='posted' AND (NEW.state IS DISTINCT FROM OLD.state OR NEW.journal_id IS DISTINCT FROM OLD.journal_id)) THEN RAISE EXCEPTION 'MIRROR_FACTS_IMMUTABLE'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER mirror_facts_immutable BEFORE UPDATE OR DELETE ON anygrok_business.billing_mirrors FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_mirror_identity();
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA anygrok_business FROM PUBLIC;
COMMIT;
