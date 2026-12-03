BEGIN;
-- v2 source-validated prepared units. No runtime private key, verifier login or arbitrary SQL.
CREATE TABLE anygrok_business.normalized_evidence_registry(id uuid PRIMARY KEY,kind text NOT NULL,subject_id text NOT NULL,environment text NOT NULL,instance_ref text,epoch text,issuer text NOT NULL,verification_method text NOT NULL CHECK(verification_method IN ('provider_signature','native_http_verifier','independent_reconciliation','human_attestation')),source_ref text NOT NULL,payload jsonb NOT NULL,payload_digest anygrok_business.digest256 NOT NULL,issued_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,revoked_at timestamptz,UNIQUE(issuer,environment,kind,source_ref),CHECK(expires_at>issued_at));
CREATE TABLE anygrok_business.normalized_prepared_units(id uuid PRIMARY KEY,environment text NOT NULL,expected_revision bigint NOT NULL,state_digest anygrok_business.digest256 NOT NULL,unit_digest anygrok_business.digest256 NOT NULL UNIQUE,payload jsonb NOT NULL,issuer text NOT NULL,key_id text NOT NULL,signature text NOT NULL,issued_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,CHECK(expires_at>issued_at));
CREATE TABLE anygrok_business.normalized_applied_units(id uuid PRIMARY KEY REFERENCES anygrok_business.normalized_prepared_units(id) ON DELETE RESTRICT,unit_digest anygrok_business.digest256 NOT NULL,applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE anygrok_business.normalized_scope_locks(scope_key text PRIMARY KEY);
GRANT SELECT,INSERT ON anygrok_business.normalized_evidence_registry,anygrok_business.normalized_prepared_units TO anygrok_evidence_verifier;
GRANT SELECT ON anygrok_business.normalized_prepared_units TO anygrok_runtime;
GRANT SELECT ON anygrok_business.normalized_evidence_registry,anygrok_business.normalized_prepared_units,anygrok_business.normalized_applied_units TO anygrok_backup_reader;
CREATE TRIGGER prepared_unit_immutable BEFORE UPDATE OR DELETE ON anygrok_business.normalized_prepared_units FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation();
CREATE TRIGGER applied_unit_immutable BEFORE UPDATE OR DELETE ON anygrok_business.normalized_applied_units FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation();
-- Defer business foreign keys to commit: source/journal/receipt cycles remain atomic, never disabled.
DO $$ DECLARE foreign_key record; BEGIN FOR foreign_key IN SELECT n.nspname,t.relname,con.conname FROM pg_catalog.pg_constraint con JOIN pg_catalog.pg_class t ON t.oid=con.conrelid JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='anygrok_business' AND con.contype='f' LOOP EXECUTE format('ALTER TABLE %I.%I ALTER CONSTRAINT %I DEFERRABLE INITIALLY DEFERRED',foreign_key.nspname,foreign_key.relname,foreign_key.conname);END LOOP;END $$;
CREATE FUNCTION anygrok_business.apply_prepared_unit_root(p_id uuid,p_digest anygrok_business.digest256,p_revision bigint,p_environment text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,anygrok_business AS $$
DECLARE u anygrok_business.normalized_prepared_units%ROWTYPE; item jsonb; r jsonb; prior jsonb; name text; scope text; source_id text; jid uuid;
BEGIN
 PERFORM 1 FROM anygrok_business.runtime_state WHERE id='platform' AND revision=p_revision FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'PREPARED_RUNTIME_REVISION_CHANGED';END IF;
 SELECT * INTO STRICT u FROM anygrok_business.normalized_prepared_units WHERE id=p_id FOR UPDATE;
 IF u.environment<>p_environment OR u.unit_digest<>p_digest OR u.expected_revision<>p_revision OR u.expires_at<=CURRENT_TIMESTAMP OR u.payload->>'format'<>'anygrok-normalized-unit' OR u.payload->>'version'<>'2' THEN RAISE EXCEPTION 'PREPARED_UNIT_SCOPE_OR_DIGEST';END IF;
 IF EXISTS(SELECT 1 FROM anygrok_business.normalized_applied_units WHERE id=p_id AND unit_digest=p_digest) THEN RETURN p_id; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(u.payload->'evidenceIds') x(id) LEFT JOIN anygrok_business.normalized_evidence_registry e ON e.id=x.id::uuid WHERE e.id IS NULL OR e.environment<>p_environment OR e.revoked_at IS NOT NULL OR e.expires_at<=CURRENT_TIMESTAMP OR EXISTS(SELECT 1 FROM anygrok_business.normalized_evidence_revocations v WHERE v.evidence_id=e.id)) THEN RAISE EXCEPTION 'INDEPENDENT_SOURCE_EVIDENCE_REQUIRED'; END IF;
 FOR scope IN SELECT value FROM jsonb_array_elements_text(u.payload->'rootKeys') ORDER BY value LOOP INSERT INTO anygrok_business.normalized_scope_locks(scope_key)VALUES(scope)ON CONFLICT DO NOTHING;PERFORM 1 FROM anygrok_business.normalized_scope_locks WHERE scope_key=scope FOR UPDATE;END LOOP;
 SET CONSTRAINTS ALL DEFERRED;
 FOR name IN SELECT unnest(ARRAY['integration_instances','policy_versions','currency_policies','platform_users','external_identities','secret_refs','auth_sessions','step_up_evidence','consumer_accounts','supplier_profiles','related_beneficiary_links','feature_gates','supply_resources','binding_epochs','epoch_lifecycles','gateway_mappings','api_key_refs','supply_authorization_sessions','resource_credentials','capacity_observations','api_idempotency','financial_quotes','payment_orders','payment_attempts','payment_receipts','native_operations','credit_operations','funding_lots','ingestion_cursors','native_usage_sources','logical_requests','request_attempt_evidence','debit_verifications','billing_mirrors','funding_allocations','funding_allocation_adjustments','ledger_accounts','ledger_balances','journals','journal_lines','attributions','earning_lines','financial_adjustments','settlement_batches','settlement_statements','settlement_lines','reserve_holds','reserve_releases','payout_destination_versions','withdrawal_orders','withdrawal_approvals','payout_attempts','payout_results','refund_cases','refund_lot_reservations','refund_attempts','provider_disputes','inbox_events','outbox_events','audit_events','risk_cases','native_balance_snapshots','reconciliation_runs','reconciliation_differences','source_scan_runs','control_barriers']) LOOP
  FOR item IN SELECT value FROM jsonb_array_elements(u.payload->'changes') WHERE value->>'table'=name LOOP
   r:=item->'row';
   CASE name
   WHEN 'integration_instances' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.integration_instances,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.integration_instances t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.integration_instances,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.integration_instances(id,environment,kind,instance_key,generation,contract_digest,actor_scope_ref,credential_version_ref,status,created_at) SELECT id,environment,kind,instance_key,generation,contract_digest,actor_scope_ref,credential_version_ref,status,created_at FROM jsonb_populate_record(NULL::anygrok_business.integration_instances,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:integration_instances';
    END IF;
   WHEN 'policy_versions' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.policy_versions,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.policy_versions t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.policy_versions,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.policy_versions(id,kind,scope_key,version,status,payload,payload_digest,approved_by,approved_at,valid_from,valid_to) SELECT id,kind,scope_key,version,status,payload,payload_digest,approved_by,approved_at,valid_from,valid_to FROM jsonb_populate_record(NULL::anygrok_business.policy_versions,r);
    ELSIF prior-ARRAY['status','valid_to'] IS DISTINCT FROM r-ARRAY['status','valid_to'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:policy_versions';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.policy_versions t SET status=p.status,valid_to=p.valid_to FROM jsonb_populate_record(NULL::anygrok_business.policy_versions,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'currency_policies' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.currency_policies,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.currency_policies t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.currency_policies,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.currency_policies(id,currency,native_unit,ledger_scale,native_scale,channel_scale,calculation_scale,rounding_mode,native_to_money) SELECT id,currency,native_unit,ledger_scale,native_scale,channel_scale,calculation_scale,rounding_mode,native_to_money FROM jsonb_populate_record(NULL::anygrok_business.currency_policies,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:currency_policies';
    END IF;
   WHEN 'platform_users' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.platform_users,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.platform_users t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.platform_users,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.platform_users(id,status,display_name,revision,created_at,closed_at) SELECT id,status,display_name,revision,created_at,closed_at FROM jsonb_populate_record(NULL::anygrok_business.platform_users,r);
    ELSIF prior-ARRAY['status','display_name','revision','closed_at'] IS DISTINCT FROM r-ARRAY['status','display_name','revision','closed_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:platform_users';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.platform_users t SET status=p.status,display_name=p.display_name,revision=p.revision,closed_at=p.closed_at FROM jsonb_populate_record(NULL::anygrok_business.platform_users,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'external_identities' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.external_identities,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.external_identities t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.external_identities,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.external_identities(id,user_id,environment,provider,stable_subject,verified_at,disabled_at) SELECT id,user_id,environment,provider,stable_subject,verified_at,disabled_at FROM jsonb_populate_record(NULL::anygrok_business.external_identities,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:external_identities';
    END IF;
   WHEN 'secret_refs' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.secret_refs,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.secret_refs t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.secret_refs,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.secret_refs(id,store,locator,version,purpose,access_domain,fingerprint,created_at,revoked_at) SELECT id,store,locator,version,purpose,access_domain,fingerprint,created_at,revoked_at FROM jsonb_populate_record(NULL::anygrok_business.secret_refs,r);
    ELSIF prior-ARRAY['revoked_at'] IS DISTINCT FROM r-ARRAY['revoked_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:secret_refs';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.secret_refs t SET revoked_at=p.revoked_at FROM jsonb_populate_record(NULL::anygrok_business.secret_refs,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'auth_sessions' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.auth_sessions,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.auth_sessions t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.auth_sessions,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.auth_sessions(id,user_id,token_hash,audience,auth_strength,expires_at,revoked_at,created_at) SELECT id,user_id,token_hash,audience,auth_strength,expires_at,revoked_at,created_at FROM jsonb_populate_record(NULL::anygrok_business.auth_sessions,r);
    ELSIF prior-ARRAY['revoked_at'] IS DISTINCT FROM r-ARRAY['revoked_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:auth_sessions';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.auth_sessions t SET revoked_at=p.revoked_at FROM jsonb_populate_record(NULL::anygrok_business.auth_sessions,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'step_up_evidence' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.step_up_evidence,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.step_up_evidence t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.step_up_evidence,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.step_up_evidence(id,session_id,user_id,purpose,action_digest,challenge_hash,verified_at,expires_at,consumed_at) SELECT id,session_id,user_id,purpose,action_digest,challenge_hash,verified_at,expires_at,consumed_at FROM jsonb_populate_record(NULL::anygrok_business.step_up_evidence,r);
    ELSIF prior-ARRAY['consumed_at'] IS DISTINCT FROM r-ARRAY['consumed_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:step_up_evidence';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.step_up_evidence t SET consumed_at=p.consumed_at FROM jsonb_populate_record(NULL::anygrok_business.step_up_evidence,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'consumer_accounts' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.consumer_accounts,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.consumer_accounts t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.consumer_accounts,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.consumer_accounts(id,user_id,currency_policy_id,status,consumption_gate,allocation_state,revision,created_at) SELECT id,user_id,currency_policy_id,status,consumption_gate,allocation_state,revision,created_at FROM jsonb_populate_record(NULL::anygrok_business.consumer_accounts,r);
    ELSIF prior-ARRAY['status','consumption_gate','allocation_state','revision'] IS DISTINCT FROM r-ARRAY['status','consumption_gate','allocation_state','revision'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:consumer_accounts';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.consumer_accounts t SET status=p.status,consumption_gate=p.consumption_gate,allocation_state=p.allocation_state,revision=p.revision FROM jsonb_populate_record(NULL::anygrok_business.consumer_accounts,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'supplier_profiles' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.supplier_profiles,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.supplier_profiles t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.supplier_profiles,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.supplier_profiles(id,user_id,beneficiary_ref,beneficiary_fingerprint,contract_policy_id,status,verification_evidence_ref,revision,created_at) SELECT id,user_id,beneficiary_ref,beneficiary_fingerprint,contract_policy_id,status,verification_evidence_ref,revision,created_at FROM jsonb_populate_record(NULL::anygrok_business.supplier_profiles,r);
    ELSIF prior-ARRAY['status','beneficiary_ref','beneficiary_fingerprint','verification_evidence_ref','contract_policy_id','revision'] IS DISTINCT FROM r-ARRAY['status','beneficiary_ref','beneficiary_fingerprint','verification_evidence_ref','contract_policy_id','revision'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:supplier_profiles';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.supplier_profiles t SET status=p.status,beneficiary_ref=p.beneficiary_ref,beneficiary_fingerprint=p.beneficiary_fingerprint,verification_evidence_ref=p.verification_evidence_ref,contract_policy_id=p.contract_policy_id,revision=p.revision FROM jsonb_populate_record(NULL::anygrok_business.supplier_profiles,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'related_beneficiary_links' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.related_beneficiary_links,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.related_beneficiary_links t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.related_beneficiary_links,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.related_beneficiary_links(id,consumer_id,supplier_id,policy_id,evidence_ref,status,valid_from,valid_to) SELECT id,consumer_id,supplier_id,policy_id,evidence_ref,status,valid_from,valid_to FROM jsonb_populate_record(NULL::anygrok_business.related_beneficiary_links,r);
    ELSIF prior-ARRAY['status','valid_to'] IS DISTINCT FROM r-ARRAY['status','valid_to'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:related_beneficiary_links';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.related_beneficiary_links t SET status=p.status,valid_to=p.valid_to FROM jsonb_populate_record(NULL::anygrok_business.related_beneficiary_links,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'feature_gates' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.feature_gates,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.feature_gates t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.feature_gates,r) p WHERE t.gate_key=p.gate_key AND t.scope_key=p.scope_key FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.feature_gates(gate_key,scope_key,enabled,policy_id,evidence_ref,revision,approved_by,approved_at) SELECT gate_key,scope_key,enabled,policy_id,evidence_ref,revision,approved_by,approved_at FROM jsonb_populate_record(NULL::anygrok_business.feature_gates,r);
    ELSIF prior-ARRAY['enabled','policy_id','evidence_ref','revision','approved_by','approved_at'] IS DISTINCT FROM r-ARRAY['enabled','policy_id','evidence_ref','revision','approved_by','approved_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:feature_gates';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.feature_gates t SET enabled=p.enabled,policy_id=p.policy_id,evidence_ref=p.evidence_ref,revision=p.revision,approved_by=p.approved_by,approved_at=p.approved_at FROM jsonb_populate_record(NULL::anygrok_business.feature_gates,r) p WHERE t.gate_key=p.gate_key AND t.scope_key=p.scope_key;
    END IF;
   WHEN 'supply_resources' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.supply_resources,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.supply_resources t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.supply_resources,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.supply_resources(id,provider,economic_subject_ref,team_ref,product_ref,current_epoch,lifecycle,sharing_state,health,risk_state,schedulability,revision,created_at) SELECT id,provider,economic_subject_ref,team_ref,product_ref,current_epoch,lifecycle,sharing_state,health,risk_state,schedulability,revision,created_at FROM jsonb_populate_record(NULL::anygrok_business.supply_resources,r);
    ELSIF prior-ARRAY['current_epoch','lifecycle','sharing_state','health','risk_state','schedulability','revision'] IS DISTINCT FROM r-ARRAY['current_epoch','lifecycle','sharing_state','health','risk_state','schedulability','revision'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:supply_resources';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.supply_resources t SET current_epoch=p.current_epoch,lifecycle=p.lifecycle,sharing_state=p.sharing_state,health=p.health,risk_state=p.risk_state,schedulability=p.schedulability,revision=p.revision FROM jsonb_populate_record(NULL::anygrok_business.supply_resources,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'binding_epochs' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.binding_epochs,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.binding_epochs t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.binding_epochs,r) p WHERE t.resource_id=p.resource_id AND t.epoch=p.epoch FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.binding_epochs(resource_id,epoch,supplier_id,ownership_version_id,share_rule_id,share_policy_id,consent_policy_id,consent_evidence_ref,paid_isolation,effective_from,approved_by,approval_ref,snapshot_digest) SELECT resource_id,epoch,supplier_id,ownership_version_id,share_rule_id,share_policy_id,consent_policy_id,consent_evidence_ref,paid_isolation,effective_from,approved_by,approval_ref,snapshot_digest FROM jsonb_populate_record(NULL::anygrok_business.binding_epochs,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:binding_epochs';
    END IF;
   WHEN 'epoch_lifecycles' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.epoch_lifecycles,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.epoch_lifecycles t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.epoch_lifecycles,r) p WHERE t.resource_id=p.resource_id AND t.epoch=p.epoch FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.epoch_lifecycles(resource_id,epoch,started_at,ended_at,stop_confirmed_at,drain_evidence_ref,closed_by) SELECT resource_id,epoch,started_at,ended_at,stop_confirmed_at,drain_evidence_ref,closed_by FROM jsonb_populate_record(NULL::anygrok_business.epoch_lifecycles,r);
    ELSIF prior-ARRAY['ended_at','stop_confirmed_at','drain_evidence_ref','closed_by'] IS DISTINCT FROM r-ARRAY['ended_at','stop_confirmed_at','drain_evidence_ref','closed_by'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:epoch_lifecycles';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.epoch_lifecycles t SET ended_at=p.ended_at,stop_confirmed_at=p.stop_confirmed_at,drain_evidence_ref=p.drain_evidence_ref,closed_by=p.closed_by FROM jsonb_populate_record(NULL::anygrok_business.epoch_lifecycles,r) p WHERE t.resource_id=p.resource_id AND t.epoch=p.epoch;
    END IF;
   WHEN 'gateway_mappings' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.gateway_mappings,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.gateway_mappings t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.gateway_mappings,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.gateway_mappings(id,instance_id,object_type,external_id,consumer_id,resource_id,binding_epoch,active,created_at,retired_at) SELECT id,instance_id,object_type,external_id,consumer_id,resource_id,binding_epoch,active,created_at,retired_at FROM jsonb_populate_record(NULL::anygrok_business.gateway_mappings,r);
    ELSIF prior-ARRAY['active','retired_at'] IS DISTINCT FROM r-ARRAY['active','retired_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:gateway_mappings';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.gateway_mappings t SET active=p.active,retired_at=p.retired_at FROM jsonb_populate_record(NULL::anygrok_business.gateway_mappings,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'api_key_refs' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.api_key_refs,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.api_key_refs t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.api_key_refs,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.api_key_refs(id,consumer_id,mapping_id,external_key_id,prefix,policy_id,secret_ref_id,state,native_group_ref,created_at,revoked_at) SELECT id,consumer_id,mapping_id,external_key_id,prefix,policy_id,secret_ref_id,state,native_group_ref,created_at,revoked_at FROM jsonb_populate_record(NULL::anygrok_business.api_key_refs,r);
    ELSIF prior-ARRAY['state','revoked_at'] IS DISTINCT FROM r-ARRAY['state','revoked_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:api_key_refs';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.api_key_refs t SET state=p.state,revoked_at=p.revoked_at FROM jsonb_populate_record(NULL::anygrok_business.api_key_refs,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'supply_authorization_sessions' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.supply_authorization_sessions,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.supply_authorization_sessions t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.supply_authorization_sessions,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.supply_authorization_sessions(id,user_id,resource_id,state_hash,pkce_secret_ref,registered_client_ref,redirect_ref,requested_scope_digest,expires_at,state,claimed_at,consumed_at,created_at) SELECT id,user_id,resource_id,state_hash,pkce_secret_ref,registered_client_ref,redirect_ref,requested_scope_digest,expires_at,state,claimed_at,consumed_at,created_at FROM jsonb_populate_record(NULL::anygrok_business.supply_authorization_sessions,r);
    ELSIF prior-ARRAY['state','resource_id','claimed_at','consumed_at'] IS DISTINCT FROM r-ARRAY['state','resource_id','claimed_at','consumed_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:supply_authorization_sessions';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.supply_authorization_sessions t SET state=p.state,resource_id=p.resource_id,claimed_at=p.claimed_at,consumed_at=p.consumed_at FROM jsonb_populate_record(NULL::anygrok_business.supply_authorization_sessions,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'resource_credentials' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.resource_credentials,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.resource_credentials t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.resource_credentials,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.resource_credentials(id,resource_id,binding_epoch,version,secret_ref_id,issuer_ref,audience_ref,scope_digest,expires_at,revoked_at,created_at) SELECT id,resource_id,binding_epoch,version,secret_ref_id,issuer_ref,audience_ref,scope_digest,expires_at,revoked_at,created_at FROM jsonb_populate_record(NULL::anygrok_business.resource_credentials,r);
    ELSIF prior-ARRAY['revoked_at'] IS DISTINCT FROM r-ARRAY['revoked_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:resource_credentials';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.resource_credentials t SET revoked_at=p.revoked_at FROM jsonb_populate_record(NULL::anygrok_business.resource_credentials,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'capacity_observations' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.capacity_observations,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.capacity_observations t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.capacity_observations,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.capacity_observations(id,resource_id,source_key,classification,measurement_kind,quantity,unit,observed_at,fetched_at,coverage,evidence_ref) SELECT id,resource_id,source_key,classification,measurement_kind,quantity,unit,observed_at,fetched_at,coverage,evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.capacity_observations,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:capacity_observations';
    END IF;
   WHEN 'api_idempotency' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.api_idempotency,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.api_idempotency t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.api_idempotency,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.api_idempotency(id,scope,actor_user_id,subject_key,idempotency_key,payload_digest,state,response_code,response_redacted,resource_type,resource_id,lease_token,lease_until,created_at,response_expires_at) SELECT id,scope,actor_user_id,subject_key,idempotency_key,payload_digest,state,response_code,response_redacted,resource_type,resource_id,lease_token,lease_until,created_at,response_expires_at FROM jsonb_populate_record(NULL::anygrok_business.api_idempotency,r);
    ELSIF prior-ARRAY['state','response_code','response_redacted','resource_type','resource_id','lease_token','lease_until','response_expires_at'] IS DISTINCT FROM r-ARRAY['state','response_code','response_redacted','resource_type','resource_id','lease_token','lease_until','response_expires_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:api_idempotency';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.api_idempotency t SET state=p.state,response_code=p.response_code,response_redacted=p.response_redacted,resource_type=p.resource_type,resource_id=p.resource_id,lease_token=p.lease_token,lease_until=p.lease_until,response_expires_at=p.response_expires_at FROM jsonb_populate_record(NULL::anygrok_business.api_idempotency,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'financial_quotes' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.financial_quotes,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.financial_quotes t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.financial_quotes,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.financial_quotes(id,version,purpose,consumer_id,supplier_id,currency_policy_id,currency,gross,fee,tax,net,execution_amount,destination_version_id,policy_id,payload,payload_digest,issued_at,expires_at) SELECT id,version,purpose,consumer_id,supplier_id,currency_policy_id,currency,gross,fee,tax,net,execution_amount,destination_version_id,policy_id,payload,payload_digest,issued_at,expires_at FROM jsonb_populate_record(NULL::anygrok_business.financial_quotes,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:financial_quotes';
    END IF;
   WHEN 'payment_orders' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.payment_orders,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.payment_orders t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.payment_orders,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.payment_orders(id,consumer_id,quote_id,idempotency_id,merchant_order_ref,receipt_status,fulfillment_status,revision,created_at) SELECT id,consumer_id,quote_id,idempotency_id,merchant_order_ref,receipt_status,fulfillment_status,revision,created_at FROM jsonb_populate_record(NULL::anygrok_business.payment_orders,r);
    ELSIF prior-ARRAY['receipt_status','fulfillment_status','revision'] IS DISTINCT FROM r-ARRAY['receipt_status','fulfillment_status','revision'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:payment_orders';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.payment_orders t SET receipt_status=p.receipt_status,fulfillment_status=p.fulfillment_status,revision=p.revision FROM jsonb_populate_record(NULL::anygrok_business.payment_orders,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'payment_attempts' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.payment_attempts,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.payment_attempts t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.payment_attempts,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.payment_attempts(id,order_id,instance_id,ordinal,merchant_ref,provider_order_ref,payload_digest,state,remote_effect,submitted_at,resolved_at,evidence_ref) SELECT id,order_id,instance_id,ordinal,merchant_ref,provider_order_ref,payload_digest,state,remote_effect,submitted_at,resolved_at,evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.payment_attempts,r);
    ELSIF prior-ARRAY['provider_order_ref','state','remote_effect','submitted_at','resolved_at','evidence_ref'] IS DISTINCT FROM r-ARRAY['provider_order_ref','state','remote_effect','submitted_at','resolved_at','evidence_ref'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:payment_attempts';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.payment_attempts t SET provider_order_ref=p.provider_order_ref,state=p.state,remote_effect=p.remote_effect,submitted_at=p.submitted_at,resolved_at=p.resolved_at,evidence_ref=p.evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.payment_attempts,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'payment_receipts' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.payment_receipts,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.payment_receipts t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.payment_receipts,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.payment_receipts(id,attempt_id,instance_id,merchant_ref,provider_transaction_ref,currency,gross,confirmed_at,evidence_ref,journal_id,classification) SELECT id,attempt_id,instance_id,merchant_ref,provider_transaction_ref,currency,gross,confirmed_at,evidence_ref,journal_id,classification FROM jsonb_populate_record(NULL::anygrok_business.payment_receipts,r);
    ELSIF prior-ARRAY['journal_id'] IS DISTINCT FROM r-ARRAY['journal_id'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:payment_receipts';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.payment_receipts t SET journal_id=p.journal_id FROM jsonb_populate_record(NULL::anygrok_business.payment_receipts,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'native_operations' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.native_operations,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.native_operations t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.native_operations,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.native_operations(id,instance_id,consumer_id,resource_id,kind,business_key,actor_scope_ref,credential_version_ref,native_idempotency_key,route_contract_ref,payload_redacted,payload_digest,state,processing_disposition,remote_effect,query_intent_state,native_ttl_seconds,first_send_at,replay_deadline,lease_token,lease_until,result_evidence_ref,revision,created_at) SELECT id,instance_id,consumer_id,resource_id,kind,business_key,actor_scope_ref,credential_version_ref,native_idempotency_key,route_contract_ref,payload_redacted,payload_digest,state,processing_disposition,remote_effect,query_intent_state,native_ttl_seconds,first_send_at,replay_deadline,lease_token,lease_until,result_evidence_ref,revision,created_at FROM jsonb_populate_record(NULL::anygrok_business.native_operations,r);
    ELSIF prior-ARRAY['state','processing_disposition','remote_effect','query_intent_state','first_send_at','replay_deadline','lease_token','lease_until','result_evidence_ref','revision'] IS DISTINCT FROM r-ARRAY['state','processing_disposition','remote_effect','query_intent_state','first_send_at','replay_deadline','lease_token','lease_until','result_evidence_ref','revision'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:native_operations';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.native_operations t SET state=p.state,processing_disposition=p.processing_disposition,remote_effect=p.remote_effect,query_intent_state=p.query_intent_state,first_send_at=p.first_send_at,replay_deadline=p.replay_deadline,lease_token=p.lease_token,lease_until=p.lease_until,result_evidence_ref=p.result_evidence_ref,revision=p.revision FROM jsonb_populate_record(NULL::anygrok_business.native_operations,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'credit_operations' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.credit_operations,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.credit_operations t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.credit_operations,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.credit_operations(id,consumer_id,payment_receipt_id,refund_case_id,adjustment_id,direction,currency_policy_id,currency,amount,native_amount_raw,verified_at,applied_evidence_ref) SELECT id,consumer_id,payment_receipt_id,refund_case_id,adjustment_id,direction,currency_policy_id,currency,amount,native_amount_raw,verified_at,applied_evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.credit_operations,r);
    ELSIF prior-ARRAY['verified_at','applied_evidence_ref'] IS DISTINCT FROM r-ARRAY['verified_at','applied_evidence_ref'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:credit_operations';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.credit_operations t SET verified_at=p.verified_at,applied_evidence_ref=p.applied_evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.credit_operations,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'funding_lots' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.funding_lots,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.funding_lots t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.funding_lots,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.funding_lots(id,consumer_id,source_kind,source_ref,credit_operation_id,parent_lot_id,currency_policy_id,currency,funding_rule_id,initial_amount,consumed_amount,refund_reserved,refunded_amount,expired_amount,remaining_amount,refundable,earning_eligible,state,available_from,expires_at,revision) SELECT id,consumer_id,source_kind,source_ref,credit_operation_id,parent_lot_id,currency_policy_id,currency,funding_rule_id,initial_amount,consumed_amount,refund_reserved,refunded_amount,expired_amount,remaining_amount,refundable,earning_eligible,state,available_from,expires_at,revision FROM jsonb_populate_record(NULL::anygrok_business.funding_lots,r);
    ELSIF prior-ARRAY['consumed_amount','refund_reserved','refunded_amount','expired_amount','remaining_amount','state','revision'] IS DISTINCT FROM r-ARRAY['consumed_amount','refund_reserved','refunded_amount','expired_amount','remaining_amount','state','revision'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:funding_lots';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.funding_lots t SET consumed_amount=p.consumed_amount,refund_reserved=p.refund_reserved,refunded_amount=p.refunded_amount,expired_amount=p.expired_amount,remaining_amount=p.remaining_amount,state=p.state,revision=p.revision FROM jsonb_populate_record(NULL::anygrok_business.funding_lots,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'ingestion_cursors' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.ingestion_cursors,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.ingestion_cursors t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.ingestion_cursors,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.ingestion_cursors(id,instance_id,stream,partition_key,last_observed_position,safe_position,scan_upper_bound,continuation,source_retention_from,coverage_state,overlap_seconds,lease_token,lease_until,last_success_at,revision) SELECT id,instance_id,stream,partition_key,last_observed_position,safe_position,scan_upper_bound,continuation,source_retention_from,coverage_state,overlap_seconds,lease_token,lease_until,last_success_at,revision FROM jsonb_populate_record(NULL::anygrok_business.ingestion_cursors,r);
    ELSIF prior-ARRAY['last_observed_position','safe_position','scan_upper_bound','continuation','source_retention_from','coverage_state','lease_token','lease_until','last_success_at','revision'] IS DISTINCT FROM r-ARRAY['last_observed_position','safe_position','scan_upper_bound','continuation','source_retention_from','coverage_state','lease_token','lease_until','last_success_at','revision'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:ingestion_cursors';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.ingestion_cursors t SET last_observed_position=p.last_observed_position,safe_position=p.safe_position,scan_upper_bound=p.scan_upper_bound,continuation=p.continuation,source_retention_from=p.source_retention_from,coverage_state=p.coverage_state,lease_token=p.lease_token,lease_until=p.lease_until,last_success_at=p.last_success_at,revision=p.revision FROM jsonb_populate_record(NULL::anygrok_business.ingestion_cursors,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'native_usage_sources' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.native_usage_sources,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.native_usage_sources t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.native_usage_sources,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.native_usage_sources(id,instance_id,source_row_key,payload_digest,evidence_ref,native_request_id,native_api_key_id,native_user_id,native_account_id,raw_actual_cost,raw_total_cost,raw_metering,occurred_at,fetched_at,source_contract_digest,observation_level) SELECT id,instance_id,source_row_key,payload_digest,evidence_ref,native_request_id,native_api_key_id,native_user_id,native_account_id,raw_actual_cost,raw_total_cost,raw_metering,occurred_at,fetched_at,source_contract_digest,observation_level FROM jsonb_populate_record(NULL::anygrok_business.native_usage_sources,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:native_usage_sources';
    END IF;
   WHEN 'logical_requests' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.logical_requests,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.logical_requests t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.logical_requests,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.logical_requests(id,consumer_id,instance_id,native_request_id,native_api_key_id,price_policy_id,requested_model,execution_status,billing_status,metering_status,earning_eligibility,occurred_at) SELECT id,consumer_id,instance_id,native_request_id,native_api_key_id,price_policy_id,requested_model,execution_status,billing_status,metering_status,earning_eligibility,occurred_at FROM jsonb_populate_record(NULL::anygrok_business.logical_requests,r);
    ELSIF prior-ARRAY['execution_status','billing_status','metering_status','earning_eligibility'] IS DISTINCT FROM r-ARRAY['execution_status','billing_status','metering_status','earning_eligibility'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:logical_requests';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.logical_requests t SET execution_status=p.execution_status,billing_status=p.billing_status,metering_status=p.metering_status,earning_eligibility=p.earning_eligibility FROM jsonb_populate_record(NULL::anygrok_business.logical_requests,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'request_attempt_evidence' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.request_attempt_evidence,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.request_attempt_evidence t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.request_attempt_evidence,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.request_attempt_evidence(id,logical_request_id,instance_id,native_attempt_key,resource_id,binding_epoch,started_at,completed_at,outcome,evidence_ref) SELECT id,logical_request_id,instance_id,native_attempt_key,resource_id,binding_epoch,started_at,completed_at,outcome,evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.request_attempt_evidence,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:request_attempt_evidence';
    END IF;
   WHEN 'debit_verifications' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.debit_verifications,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.debit_verifications t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.debit_verifications,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.debit_verifications(id,consumer_id,instance_id,economic_debit_key,logical_request_id,source_id,decision,authority,native_debit_amount,currency_policy_id,raw_amount,proof_complete,source_to_debit_mapping_proof_ref,counter_proof_ref,coverage_proof_ref,evidence_ref,approved_by,verified_at) SELECT id,consumer_id,instance_id,economic_debit_key,logical_request_id,source_id,decision,authority,native_debit_amount,currency_policy_id,raw_amount,proof_complete,source_to_debit_mapping_proof_ref,counter_proof_ref,coverage_proof_ref,evidence_ref,approved_by,verified_at FROM jsonb_populate_record(NULL::anygrok_business.debit_verifications,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:debit_verifications';
    END IF;
   WHEN 'billing_mirrors' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.billing_mirrors,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.billing_mirrors t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.billing_mirrors,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.billing_mirrors(id,consumer_id,instance_id,economic_debit_key,logical_request_id,verification_id,currency_policy_id,currency,amount,raw_native_amount,state,allocation_state,debit_order_key,occurred_at,journal_id) SELECT id,consumer_id,instance_id,economic_debit_key,logical_request_id,verification_id,currency_policy_id,currency,amount,raw_native_amount,state,allocation_state,debit_order_key,occurred_at,journal_id FROM jsonb_populate_record(NULL::anygrok_business.billing_mirrors,r);
    ELSIF prior-ARRAY['state','allocation_state','journal_id'] IS DISTINCT FROM r-ARRAY['state','allocation_state','journal_id'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:billing_mirrors';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.billing_mirrors t SET state=p.state,allocation_state=p.allocation_state,journal_id=p.journal_id FROM jsonb_populate_record(NULL::anygrok_business.billing_mirrors,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'funding_allocations' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.funding_allocations,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.funding_allocations t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.funding_allocations,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.funding_allocations(id,mirror_id,lot_id,allocation_rule_id,amount,allocation_version,order_key,created_at) SELECT id,mirror_id,lot_id,allocation_rule_id,amount,allocation_version,order_key,created_at FROM jsonb_populate_record(NULL::anygrok_business.funding_allocations,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:funding_allocations';
    END IF;
   WHEN 'funding_allocation_adjustments' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.funding_allocation_adjustments,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.funding_allocation_adjustments t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.funding_allocation_adjustments,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.funding_allocation_adjustments(id,original_allocation_id,mirror_id,lot_id,proposal_ref,correction_key,delta,approval_ref,evidence_ref,created_at) SELECT id,original_allocation_id,mirror_id,lot_id,proposal_ref,correction_key,delta,approval_ref,evidence_ref,created_at FROM jsonb_populate_record(NULL::anygrok_business.funding_allocation_adjustments,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:funding_allocation_adjustments';
    END IF;
   WHEN 'ledger_accounts' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.ledger_accounts,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.ledger_accounts t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.ledger_accounts,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.ledger_accounts(id,owner_kind,consumer_id,supplier_id,currency_policy_id,currency,code,normal_side,nonnegative_required,state) SELECT id,owner_kind,consumer_id,supplier_id,currency_policy_id,currency,code,normal_side,nonnegative_required,state FROM jsonb_populate_record(NULL::anygrok_business.ledger_accounts,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:ledger_accounts';
    END IF;
   WHEN 'ledger_balances' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.ledger_balances,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.ledger_balances t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.ledger_balances,r) p WHERE t.account_id=p.account_id FOR UPDATE OF t;
    RAISE EXCEPTION 'LEDGER_BALANCE_NOT_AN_INPUT';
   WHEN 'journals' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.journals,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.journals t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.journals,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NOT NULL THEN IF prior->>'payload_digest' IS DISTINCT FROM r->>'payload_digest' OR prior->>'business_key' IS DISTINCT FROM r->>'business_key' THEN RAISE EXCEPTION 'JOURNAL_PAYLOAD_CONFLICT'; END IF;
    ELSE INSERT INTO anygrok_business.journals(id,business_key,payload_digest,kind,currency_policy_id,currency,state,source_type,source_id,verification_id,reverses_journal_id,evidence_ref,created_at,posted_at) SELECT id,business_key,payload_digest,kind,currency_policy_id,currency,state,source_type,source_id,verification_id,reverses_journal_id,evidence_ref,created_at,posted_at FROM jsonb_populate_record(NULL::anygrok_business.journals,r);END IF;
   WHEN 'journal_lines' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.journal_lines,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.journal_lines t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.journal_lines,r) p WHERE t.journal_id=p.journal_id AND t.line_no=p.line_no FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.journal_lines(journal_id,line_no,account_id,currency,side,amount,memo_code) SELECT journal_id,line_no,account_id,currency,side,amount,memo_code FROM jsonb_populate_record(NULL::anygrok_business.journal_lines,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:journal_lines';
    END IF;
   WHEN 'attributions' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.attributions,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.attributions t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.attributions,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.attributions(id,mirror_id,contribution_key,attempt_evidence_id,resource_id,binding_epoch,supplier_id,weight,source_level,evidence_ref,state) SELECT id,mirror_id,contribution_key,attempt_evidence_id,resource_id,binding_epoch,supplier_id,weight,source_level,evidence_ref,state FROM jsonb_populate_record(NULL::anygrok_business.attributions,r);
    ELSIF prior-ARRAY['state'] IS DISTINCT FROM r-ARRAY['state'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:attributions';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.attributions t SET state=p.state FROM jsonb_populate_record(NULL::anygrok_business.attributions,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'earning_lines' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.earning_lines,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.earning_lines t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.earning_lines,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.earning_lines(id,attribution_id,mirror_id,contribution_key,supplier_id,currency_policy_id,currency,rule_id,paid_base,deductions,eligible_net,share_ratio,weight,amount,raw_calculation,eligibility,occurred_at,evidence_ref,accrual_journal_id) SELECT id,attribution_id,mirror_id,contribution_key,supplier_id,currency_policy_id,currency,rule_id,paid_base,deductions,eligible_net,share_ratio,weight,amount,raw_calculation,eligibility,occurred_at,evidence_ref,accrual_journal_id FROM jsonb_populate_record(NULL::anygrok_business.earning_lines,r);
    ELSIF prior-ARRAY['eligibility','accrual_journal_id'] IS DISTINCT FROM r-ARRAY['eligibility','accrual_journal_id'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:earning_lines';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.earning_lines t SET eligibility=p.eligibility,accrual_journal_id=p.accrual_journal_id FROM jsonb_populate_record(NULL::anygrok_business.earning_lines,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'financial_adjustments' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.financial_adjustments,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.financial_adjustments t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.financial_adjustments,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.financial_adjustments(id,correction_key,reason_code,reason_evidence_ref,original_journal_id,original_earning_id,original_statement_id,original_payment_id,supplier_id,consumer_id,currency,delta,approval_ref,state,journal_id,created_at) SELECT id,correction_key,reason_code,reason_evidence_ref,original_journal_id,original_earning_id,original_statement_id,original_payment_id,supplier_id,consumer_id,currency,delta,approval_ref,state,journal_id,created_at FROM jsonb_populate_record(NULL::anygrok_business.financial_adjustments,r);
    ELSIF prior-ARRAY['state','approval_ref','journal_id'] IS DISTINCT FROM r-ARRAY['state','approval_ref','journal_id'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:financial_adjustments';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.financial_adjustments t SET state=p.state,approval_ref=p.approval_ref,journal_id=p.journal_id FROM jsonb_populate_record(NULL::anygrok_business.financial_adjustments,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'settlement_batches' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.settlement_batches,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.settlement_batches t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.settlement_batches,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.settlement_batches(id,period_from,period_to,timezone,currency,policy_id,revision,state,watermark_snapshot,coverage_digest,approved_by,approved_at) SELECT id,period_from,period_to,timezone,currency,policy_id,revision,state,watermark_snapshot,coverage_digest,approved_by,approved_at FROM jsonb_populate_record(NULL::anygrok_business.settlement_batches,r);
    ELSIF prior-ARRAY['state','approved_by','approved_at'] IS DISTINCT FROM r-ARRAY['state','approved_by','approved_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:settlement_batches';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.settlement_batches t SET state=p.state,approved_by=p.approved_by,approved_at=p.approved_at FROM jsonb_populate_record(NULL::anygrok_business.settlement_batches,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'settlement_statements' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.settlement_statements,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.settlement_statements t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.settlement_statements,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.settlement_statements(id,batch_id,supplier_id,currency,gross,held,releasable,state,payload_digest,published_at) SELECT id,batch_id,supplier_id,currency,gross,held,releasable,state,payload_digest,published_at FROM jsonb_populate_record(NULL::anygrok_business.settlement_statements,r);
    ELSIF prior-ARRAY['state','published_at'] IS DISTINCT FROM r-ARRAY['state','published_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:settlement_statements';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.settlement_statements t SET state=p.state,published_at=p.published_at FROM jsonb_populate_record(NULL::anygrok_business.settlement_statements,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'settlement_lines' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.settlement_lines,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.settlement_lines t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.settlement_lines,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.settlement_lines(id,statement_id,earning_id,adjustment_id,signed_amount,original_period_from,journal_id) SELECT id,statement_id,earning_id,adjustment_id,signed_amount,original_period_from,journal_id FROM jsonb_populate_record(NULL::anygrok_business.settlement_lines,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:settlement_lines';
    END IF;
   WHEN 'reserve_holds' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.reserve_holds,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.reserve_holds t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.reserve_holds,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.reserve_holds(id,supplier_id,statement_id,currency,reason_key,policy_id,initial_amount,released_amount,earliest_review_at,conditions,evidence_ref,journal_id) SELECT id,supplier_id,statement_id,currency,reason_key,policy_id,initial_amount,released_amount,earliest_review_at,conditions,evidence_ref,journal_id FROM jsonb_populate_record(NULL::anygrok_business.reserve_holds,r);
    ELSIF prior-ARRAY['released_amount'] IS DISTINCT FROM r-ARRAY['released_amount'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:reserve_holds';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.reserve_holds t SET released_amount=p.released_amount FROM jsonb_populate_record(NULL::anygrok_business.reserve_holds,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'reserve_releases' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.reserve_releases,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.reserve_releases t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.reserve_releases,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.reserve_releases(id,hold_id,business_key,amount,approval_ref,journal_id,released_at) SELECT id,hold_id,business_key,amount,approval_ref,journal_id,released_at FROM jsonb_populate_record(NULL::anygrok_business.reserve_releases,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:reserve_releases';
    END IF;
   WHEN 'payout_destination_versions' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.payout_destination_versions,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.payout_destination_versions t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.payout_destination_versions,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.payout_destination_versions(id,supplier_id,version,instance_id,secret_ref_id,masked_label,beneficiary_digest,verification_evidence_ref,valid_from,retired_at) SELECT id,supplier_id,version,instance_id,secret_ref_id,masked_label,beneficiary_digest,verification_evidence_ref,valid_from,retired_at FROM jsonb_populate_record(NULL::anygrok_business.payout_destination_versions,r);
    ELSIF prior-ARRAY['retired_at'] IS DISTINCT FROM r-ARRAY['retired_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:payout_destination_versions';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.payout_destination_versions t SET retired_at=p.retired_at FROM jsonb_populate_record(NULL::anygrok_business.payout_destination_versions,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'withdrawal_orders' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.withdrawal_orders,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.withdrawal_orders t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.withdrawal_orders,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.withdrawal_orders(id,supplier_id,quote_id,destination_version_id,idempotency_id,step_up_id,state,reserve_journal_id,resolution_journal_id,send_fence,revision,created_at) SELECT id,supplier_id,quote_id,destination_version_id,idempotency_id,step_up_id,state,reserve_journal_id,resolution_journal_id,send_fence,revision,created_at FROM jsonb_populate_record(NULL::anygrok_business.withdrawal_orders,r);
    ELSIF prior-ARRAY['state','resolution_journal_id','send_fence','revision'] IS DISTINCT FROM r-ARRAY['state','resolution_journal_id','send_fence','revision'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:withdrawal_orders';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.withdrawal_orders t SET state=p.state,resolution_journal_id=p.resolution_journal_id,send_fence=p.send_fence,revision=p.revision FROM jsonb_populate_record(NULL::anygrok_business.withdrawal_orders,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'withdrawal_approvals' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.withdrawal_approvals,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.withdrawal_approvals t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.withdrawal_approvals,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.withdrawal_approvals(id,withdrawal_id,reviewer_id,approval_stage,decision,snapshot_digest,evidence_ref,reviewed_at) SELECT id,withdrawal_id,reviewer_id,approval_stage,decision,snapshot_digest,evidence_ref,reviewed_at FROM jsonb_populate_record(NULL::anygrok_business.withdrawal_approvals,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:withdrawal_approvals';
    END IF;
   WHEN 'payout_attempts' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.payout_attempts,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.payout_attempts t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.payout_attempts,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.payout_attempts(id,withdrawal_id,instance_id,ordinal,merchant_payout_ref,payload_digest,send_fence,state,remote_effect,first_send_at,replay_deadline,lease_token,lease_until,evidence_ref,definitive_no_pay_evidence_ref) SELECT id,withdrawal_id,instance_id,ordinal,merchant_payout_ref,payload_digest,send_fence,state,remote_effect,first_send_at,replay_deadline,lease_token,lease_until,evidence_ref,definitive_no_pay_evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.payout_attempts,r);
    ELSIF prior-ARRAY['state','remote_effect','first_send_at','replay_deadline','lease_token','lease_until','evidence_ref','definitive_no_pay_evidence_ref'] IS DISTINCT FROM r-ARRAY['state','remote_effect','first_send_at','replay_deadline','lease_token','lease_until','evidence_ref','definitive_no_pay_evidence_ref'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:payout_attempts';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.payout_attempts t SET state=p.state,remote_effect=p.remote_effect,first_send_at=p.first_send_at,replay_deadline=p.replay_deadline,lease_token=p.lease_token,lease_until=p.lease_until,evidence_ref=p.evidence_ref,definitive_no_pay_evidence_ref=p.definitive_no_pay_evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.payout_attempts,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'payout_results' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.payout_results,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.payout_results t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.payout_results,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.payout_results(id,attempt_id,instance_id,merchant_ref,provider_transaction_ref,result_kind,currency,net,confirmed_at,evidence_ref,journal_id) SELECT id,attempt_id,instance_id,merchant_ref,provider_transaction_ref,result_kind,currency,net,confirmed_at,evidence_ref,journal_id FROM jsonb_populate_record(NULL::anygrok_business.payout_results,r);
    ELSIF prior-ARRAY['journal_id'] IS DISTINCT FROM r-ARRAY['journal_id'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:payout_results';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.payout_results t SET journal_id=p.journal_id FROM jsonb_populate_record(NULL::anygrok_business.payout_results,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'refund_cases' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.refund_cases,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.refund_cases t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.refund_cases,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.refund_cases(id,payment_order_id,consumer_id,business_key,kind,currency,amount,policy_id,state,drain_evidence_ref,reclaim_operation_id,reserve_journal_id,final_journal_id,revision,created_at) SELECT id,payment_order_id,consumer_id,business_key,kind,currency,amount,policy_id,state,drain_evidence_ref,reclaim_operation_id,reserve_journal_id,final_journal_id,revision,created_at FROM jsonb_populate_record(NULL::anygrok_business.refund_cases,r);
    ELSIF prior-ARRAY['state','drain_evidence_ref','reclaim_operation_id','reserve_journal_id','final_journal_id','revision'] IS DISTINCT FROM r-ARRAY['state','drain_evidence_ref','reclaim_operation_id','reserve_journal_id','final_journal_id','revision'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:refund_cases';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.refund_cases t SET state=p.state,drain_evidence_ref=p.drain_evidence_ref,reclaim_operation_id=p.reclaim_operation_id,reserve_journal_id=p.reserve_journal_id,final_journal_id=p.final_journal_id,revision=p.revision FROM jsonb_populate_record(NULL::anygrok_business.refund_cases,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'refund_lot_reservations' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.refund_lot_reservations,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.refund_lot_reservations t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.refund_lot_reservations,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.refund_lot_reservations(id,refund_case_id,lot_id,amount,state) SELECT id,refund_case_id,lot_id,amount,state FROM jsonb_populate_record(NULL::anygrok_business.refund_lot_reservations,r);
    ELSIF prior-ARRAY['state'] IS DISTINCT FROM r-ARRAY['state'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:refund_lot_reservations';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.refund_lot_reservations t SET state=p.state FROM jsonb_populate_record(NULL::anygrok_business.refund_lot_reservations,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'refund_attempts' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.refund_attempts,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.refund_attempts t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.refund_attempts,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.refund_attempts(id,refund_case_id,instance_id,merchant_ref,provider_refund_ref,payload_digest,state,remote_effect,evidence_ref) SELECT id,refund_case_id,instance_id,merchant_ref,provider_refund_ref,payload_digest,state,remote_effect,evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.refund_attempts,r);
    ELSIF prior-ARRAY['provider_refund_ref','state','remote_effect','evidence_ref'] IS DISTINCT FROM r-ARRAY['provider_refund_ref','state','remote_effect','evidence_ref'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:refund_attempts';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.refund_attempts t SET provider_refund_ref=p.provider_refund_ref,state=p.state,remote_effect=p.remote_effect,evidence_ref=p.evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.refund_attempts,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'provider_disputes' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.provider_disputes,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.provider_disputes t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.provider_disputes,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.provider_disputes(id,payment_order_id,instance_id,provider_dispute_ref,state,currency,amount,evidence_ref,adjustment_id) SELECT id,payment_order_id,instance_id,provider_dispute_ref,state,currency,amount,evidence_ref,adjustment_id FROM jsonb_populate_record(NULL::anygrok_business.provider_disputes,r);
    ELSIF prior-ARRAY['state','adjustment_id'] IS DISTINCT FROM r-ARRAY['state','adjustment_id'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:provider_disputes';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.provider_disputes t SET state=p.state,adjustment_id=p.adjustment_id FROM jsonb_populate_record(NULL::anygrok_business.provider_disputes,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'inbox_events' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.inbox_events,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.inbox_events t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.inbox_events,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.inbox_events(id,instance_id,source_event_key,payload_digest,topic,evidence_ref,state,received_at,processed_at) SELECT id,instance_id,source_event_key,payload_digest,topic,evidence_ref,state,received_at,processed_at FROM jsonb_populate_record(NULL::anygrok_business.inbox_events,r);
    ELSIF prior-ARRAY['state','processed_at'] IS DISTINCT FROM r-ARRAY['state','processed_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:inbox_events';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.inbox_events t SET state=p.state,processed_at=p.processed_at FROM jsonb_populate_record(NULL::anygrok_business.inbox_events,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'outbox_events' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.outbox_events,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.outbox_events t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.outbox_events,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.outbox_events(id,business_key,topic,aggregate_type,aggregate_id,aggregate_revision,payload,payload_digest,state,available_at,lease_token,lease_until,deliveries,last_error_code,created_at,completed_at) SELECT id,business_key,topic,aggregate_type,aggregate_id,aggregate_revision,payload,payload_digest,state,available_at,lease_token,lease_until,deliveries,last_error_code,created_at,completed_at FROM jsonb_populate_record(NULL::anygrok_business.outbox_events,r);
    ELSIF prior-ARRAY['state','available_at','lease_token','lease_until','deliveries','last_error_code','completed_at'] IS DISTINCT FROM r-ARRAY['state','available_at','lease_token','lease_until','deliveries','last_error_code','completed_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:outbox_events';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.outbox_events t SET state=p.state,available_at=p.available_at,lease_token=p.lease_token,lease_until=p.lease_until,deliveries=p.deliveries,last_error_code=p.last_error_code,completed_at=p.completed_at FROM jsonb_populate_record(NULL::anygrok_business.outbox_events,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'audit_events' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.audit_events,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.audit_events t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.audit_events,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.audit_events(id,actor_user_id,actor_service_ref,action,subject_type,subject_id,correlation_id,reason_code,evidence_ref,payload_redacted,previous_digest,event_digest,occurred_at) SELECT id,actor_user_id,actor_service_ref,action,subject_type,subject_id,correlation_id,reason_code,evidence_ref,payload_redacted,previous_digest,event_digest,occurred_at FROM jsonb_populate_record(NULL::anygrok_business.audit_events,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:audit_events';
    END IF;
   WHEN 'risk_cases' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.risk_cases,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.risk_cases t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.risk_cases,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.risk_cases(id,case_key,consumer_id,supplier_id,resource_id,mirror_id,reason_code,policy_id,state,affected_amount,currency,evidence_ref,assigned_to,created_at,resolved_at) SELECT id,case_key,consumer_id,supplier_id,resource_id,mirror_id,reason_code,policy_id,state,affected_amount,currency,evidence_ref,assigned_to,created_at,resolved_at FROM jsonb_populate_record(NULL::anygrok_business.risk_cases,r);
    ELSIF prior-ARRAY['state','assigned_to','resolved_at'] IS DISTINCT FROM r-ARRAY['state','assigned_to','resolved_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:risk_cases';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.risk_cases t SET state=p.state,assigned_to=p.assigned_to,resolved_at=p.resolved_at FROM jsonb_populate_record(NULL::anygrok_business.risk_cases,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'native_balance_snapshots' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.native_balance_snapshots,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.native_balance_snapshots t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.native_balance_snapshots,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.native_balance_snapshots(id,instance_id,consumer_id,raw_balance,normalized_balance,raw_counters,observed_at,fetched_at,evidence_ref,boundary_kind,drain_evidence_ref) SELECT id,instance_id,consumer_id,raw_balance,normalized_balance,raw_counters,observed_at,fetched_at,evidence_ref,boundary_kind,drain_evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.native_balance_snapshots,r);
    ELSIF prior IS DISTINCT FROM r THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:native_balance_snapshots';
    END IF;
   WHEN 'reconciliation_runs' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.reconciliation_runs,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.reconciliation_runs t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.reconciliation_runs,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.reconciliation_runs(id,scope_key,from_at,to_at,state,source_watermarks,coverage,evidence_digest,started_at,finished_at) SELECT id,scope_key,from_at,to_at,state,source_watermarks,coverage,evidence_digest,started_at,finished_at FROM jsonb_populate_record(NULL::anygrok_business.reconciliation_runs,r);
    ELSIF prior-ARRAY['state','source_watermarks','coverage','evidence_digest','finished_at'] IS DISTINCT FROM r-ARRAY['state','source_watermarks','coverage','evidence_digest','finished_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:reconciliation_runs';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.reconciliation_runs t SET state=p.state,source_watermarks=p.source_watermarks,coverage=p.coverage,evidence_digest=p.evidence_digest,finished_at=p.finished_at FROM jsonb_populate_record(NULL::anygrok_business.reconciliation_runs,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'reconciliation_differences' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.reconciliation_differences,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.reconciliation_differences t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.reconciliation_differences,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.reconciliation_differences(id,run_id,difference_key,consumer_id,supplier_id,currency,expected,observed,delta,reason_code,state,evidence_ref,remediation_journal_id,resolution_evidence_ref) SELECT id,run_id,difference_key,consumer_id,supplier_id,currency,expected,observed,delta,reason_code,state,evidence_ref,remediation_journal_id,resolution_evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.reconciliation_differences,r);
    ELSIF prior-ARRAY['state','remediation_journal_id','resolution_evidence_ref'] IS DISTINCT FROM r-ARRAY['state','remediation_journal_id','resolution_evidence_ref'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:reconciliation_differences';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.reconciliation_differences t SET state=p.state,remediation_journal_id=p.remediation_journal_id,resolution_evidence_ref=p.resolution_evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.reconciliation_differences,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'source_scan_runs' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.source_scan_runs,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.source_scan_runs t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.source_scan_runs,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.source_scan_runs(id,cursor_id,started_at,finished_at,requested_range,page_count,row_count,continuation,coverage,source_snapshot_ref,evidence_ref) SELECT id,cursor_id,started_at,finished_at,requested_range,page_count,row_count,continuation,coverage,source_snapshot_ref,evidence_ref FROM jsonb_populate_record(NULL::anygrok_business.source_scan_runs,r);
    ELSIF prior-ARRAY['finished_at','page_count','row_count','continuation','coverage','source_snapshot_ref'] IS DISTINCT FROM r-ARRAY['finished_at','page_count','row_count','continuation','coverage','source_snapshot_ref'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:source_scan_runs';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.source_scan_runs t SET finished_at=p.finished_at,page_count=p.page_count,row_count=p.row_count,continuation=p.continuation,coverage=p.coverage,source_snapshot_ref=p.source_snapshot_ref FROM jsonb_populate_record(NULL::anygrok_business.source_scan_runs,r) p WHERE t.id=p.id;
    END IF;
   WHEN 'control_barriers' THEN
    r:=to_jsonb(jsonb_populate_record(NULL::anygrok_business.control_barriers,r));
    SELECT to_jsonb(t) INTO prior FROM anygrok_business.control_barriers t CROSS JOIN LATERAL jsonb_populate_record(NULL::anygrok_business.control_barriers,r) p WHERE t.id=p.id FOR UPDATE OF t;
    IF prior IS NULL THEN INSERT INTO anygrok_business.control_barriers(id,business_key,consumer_id,resource_id,kind,state,native_operation_id,start_watermark,final_watermark,proof_ref,created_at,drained_at) SELECT id,business_key,consumer_id,resource_id,kind,state,native_operation_id,start_watermark,final_watermark,proof_ref,created_at,drained_at FROM jsonb_populate_record(NULL::anygrok_business.control_barriers,r);
    ELSIF prior-ARRAY['state','final_watermark','proof_ref','drained_at'] IS DISTINCT FROM r-ARRAY['state','final_watermark','proof_ref','drained_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:control_barriers';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.control_barriers t SET state=p.state,final_watermark=p.final_watermark,proof_ref=p.proof_ref,drained_at=p.drained_at FROM jsonb_populate_record(NULL::anygrok_business.control_barriers,r) p WHERE t.id=p.id;
    END IF;
   ELSE RAISE EXCEPTION 'NORMALIZED_TABLE_NOT_ALLOWED';END CASE;
  END LOOP;
 END LOOP;
 -- Journals post only after their typed immutable lines and source entities exist.
 FOR item IN SELECT c.value FROM jsonb_array_elements_text(u.payload->'journalOrder') WITH ORDINALITY j(id,n) JOIN LATERAL jsonb_array_elements(u.payload->'changes') c(value) ON c.value->>'table'='journals' AND c.value->'row'->>'id'=j.id ORDER BY j.n LOOP
  r:=item->'row';jid:=(r->>'id')::uuid;PERFORM anygrok_business.post_journal(jid,(r->>'payload_digest')::anygrok_business.digest256);
 END LOOP;
 INSERT INTO anygrok_business.normalized_applied_units(id,unit_digest)VALUES(p_id,p_digest);
 RETURN p_id;
END $$;
REVOKE ALL ON FUNCTION anygrok_business.apply_prepared_unit_root(uuid,anygrok_business.digest256,bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION anygrok_business.apply_prepared_unit_root(uuid,anygrok_business.digest256,bigint,text) TO anygrok_runtime;
COMMIT;
