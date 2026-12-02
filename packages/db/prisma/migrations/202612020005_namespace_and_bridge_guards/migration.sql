BEGIN;
-- Typed compatibility claims are separately normalized and versioned, NOT a generic JSON repository.
-- The 66 financial tables remain the authoritative normalized financial design.
ALTER TABLE anygrok_business.supply_resources ADD COLUMN environment text;
ALTER TABLE anygrok_business.supply_resources ADD COLUMN economic_subject_key anygrok_business.digest256;
CREATE UNIQUE INDEX supply_permanent_subject_key ON anygrok_business.supply_resources(economic_subject_key) WHERE economic_subject_key IS NOT NULL;
ALTER TABLE anygrok_business.supply_resources ADD CONSTRAINT supply_namespace_pair CHECK ((environment IS NULL)=(economic_subject_key IS NULL));
CREATE TABLE anygrok_business.runtime_native_namespaces (
 id uuid PRIMARY KEY, environment text NOT NULL CHECK(length(environment)>0),instance_key text NOT NULL CHECK(length(instance_key)>0),
 generation text NOT NULL CHECK(generation ~ '^[1-9][0-9]*$'),mapping_version integer NOT NULL CHECK(mapping_version=1),
 UNIQUE(environment,instance_key,generation)
);
CREATE TABLE anygrok_business.runtime_gateway_claims (
 id uuid PRIMARY KEY,namespace_id uuid NOT NULL REFERENCES anygrok_business.runtime_native_namespaces(id) ON DELETE RESTRICT,
 object_type text NOT NULL CHECK(object_type IN ('user','account')),external_id text NOT NULL CHECK(length(external_id)>0),
 platform_subject_id uuid NOT NULL,owner_user_id uuid NOT NULL REFERENCES anygrok_business.platform_users(id) ON DELETE RESTRICT,
 binding_epoch text,mapping_version integer NOT NULL CHECK(mapping_version=1),
 CHECK((object_type='user' AND binding_epoch IS NULL) OR (object_type='account' AND binding_epoch ~ '^[1-9][0-9]*$')),
 UNIQUE(namespace_id,object_type,external_id),UNIQUE NULLS NOT DISTINCT(namespace_id,object_type,platform_subject_id,binding_epoch)
);
CREATE TABLE anygrok_business.runtime_supply_claims (
 resource_id uuid PRIMARY KEY,environment text NOT NULL CHECK(length(environment)>0),economic_subject_key anygrok_business.digest256 NOT NULL UNIQUE,
 issuer text NOT NULL CHECK(length(issuer)>0),subject text NOT NULL CHECK(length(subject)>0),team text NOT NULL CHECK(length(team)>0),product text NOT NULL CHECK(length(product)>0),
 owner_user_id uuid NOT NULL REFERENCES anygrok_business.platform_users(id) ON DELETE RESTRICT,mapping_version integer NOT NULL CHECK(mapping_version=1),
 UNIQUE(environment,issuer,subject,team,product)
);
DO $$ DECLARE name text; BEGIN FOREACH name IN ARRAY ARRAY['runtime_native_namespaces','runtime_gateway_claims','runtime_supply_claims'] LOOP
 EXECUTE format('CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON anygrok_business.%I FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation()',name);
END LOOP; END $$;
GRANT SELECT,INSERT ON anygrok_business.runtime_native_namespaces,anygrok_business.runtime_gateway_claims,anygrok_business.runtime_supply_claims TO anygrok_runtime;
GRANT SELECT ON anygrok_business.runtime_native_namespaces,anygrok_business.runtime_gateway_claims,anygrok_business.runtime_supply_claims TO anygrok_backup_reader;

CREATE FUNCTION anygrok_business.guard_permanent_mapping() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
 IF TG_OP='DELETE' OR (NEW.id,NEW.instance_id,NEW.object_type,NEW.external_id,NEW.consumer_id,NEW.resource_id,NEW.binding_epoch) IS DISTINCT FROM (OLD.id,OLD.instance_id,OLD.object_type,OLD.external_id,OLD.consumer_id,OLD.resource_id,OLD.binding_epoch) THEN RAISE EXCEPTION 'PERMANENT_MAPPING'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER permanent_mapping BEFORE UPDATE OR DELETE ON anygrok_business.gateway_mappings FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_permanent_mapping();
CREATE FUNCTION anygrok_business.guard_epoch_close() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
 IF TG_OP='DELETE' OR OLD.ended_at IS NOT NULL OR (NEW.resource_id,NEW.epoch,NEW.started_at) IS DISTINCT FROM (OLD.resource_id,OLD.epoch,OLD.started_at) OR NEW.ended_at IS NULL OR NEW.drain_evidence_ref IS NULL OR NEW.stop_confirmed_at IS NULL THEN RAISE EXCEPTION 'EPOCH_SINGLE_CLOSE_WITH_DRAIN'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER epoch_single_close BEFORE UPDATE OR DELETE ON anygrok_business.epoch_lifecycles FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_epoch_close();
CREATE FUNCTION anygrok_business.guard_journal_line_insert() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,anygrok_business AS $$ BEGIN
 PERFORM 1 FROM anygrok_business.journals WHERE id=NEW.journal_id AND state='draft' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'POSTED_JOURNAL_LINE_APPEND_FORBIDDEN'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER journal_line_insert BEFORE INSERT ON anygrok_business.journal_lines FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_journal_line_insert();
CREATE FUNCTION anygrok_business.guard_runtime_normalized_journals() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,anygrok_business AS $$
DECLARE item record; proof anygrok_business.journals%ROWTYPE; expected_lines jsonb; actual_lines jsonb;
BEGIN
 IF NEW.payload->>'demo'='true' THEN RETURN NEW; END IF;
 FOR item IN SELECT key,value FROM jsonb_each(coalesce(NEW.payload->'journals','{}'::jsonb)) LOOP
  IF TG_OP='UPDATE' AND OLD.payload->'journals'->item.key IS NOT NULL THEN CONTINUE; END IF;
  SELECT * INTO proof FROM anygrok_business.journals WHERE id=item.key::uuid;
  IF NOT FOUND OR proof.state<>'posted' OR proof.business_key IS DISTINCT FROM item.value->>'business_key' OR proof.currency IS DISTINCT FROM (SELECT currency FROM anygrok_business.currency_policies WHERE id=(item.value->>'policy_id')::uuid) THEN RAISE EXCEPTION 'NORMALIZED_FINANCIAL_PROOF_REQUIRED'; END IF;
  SELECT jsonb_agg(jsonb_build_object('owner',coalesce(a.consumer_id::text,a.supplier_id::text,'platform'),'account',a.code,'side',l.side,'normal',a.normal_side,'amount',l.amount::numeric) ORDER BY l.line_no)
  INTO actual_lines FROM anygrok_business.journal_lines l JOIN anygrok_business.ledger_accounts a ON a.id=l.account_id WHERE l.journal_id=proof.id;
  SELECT jsonb_agg(jsonb_build_object('owner',v->>'owner','account',v->>'account','side',v->>'side','normal',v->>'normal','amount',(v->>'amount')::anygrok_business.amount::numeric) ORDER BY n)
  INTO expected_lines FROM jsonb_array_elements(item.value->'lines') WITH ORDINALITY t(v,n);
  IF actual_lines IS NULL OR actual_lines IS DISTINCT FROM expected_lines THEN RAISE EXCEPTION 'NORMALIZED_JOURNAL_LINES_MISMATCH'; END IF;
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER runtime_financial_proof BEFORE INSERT OR UPDATE ON anygrok_business.runtime_state FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_runtime_normalized_journals();
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA anygrok_business FROM PUBLIC;
-- Revoke-and-grant preserves only these two specialized builder entry points after default-public lockdown.
GRANT EXECUTE ON FUNCTION anygrok_business.post_cash_receipt(uuid,uuid,uuid,uuid),anygrok_business.post_consumption_mirror(uuid,uuid,uuid,uuid) TO anygrok_ledger_builder;
COMMIT;
