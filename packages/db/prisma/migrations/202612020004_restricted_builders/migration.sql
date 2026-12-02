BEGIN;
-- Versioned, source-specific financial entry points. No generic journal/lines SQL to runtime.
SET search_path=anygrok_business,pg_catalog;
-- Database trusted digest uses PostgreSQL built-in SHA-256 (no pgcrypto extension).
CREATE FUNCTION anygrok_business.builder_digest(p_value text) RETURNS anygrok_business.digest256
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$ SELECT encode(sha256(convert_to(p_value,'UTF8')),'hex')::anygrok_business.digest256 $$;

CREATE FUNCTION anygrok_business.post_cash_receipt(p_receipt uuid,p_journal uuid,p_clearing uuid,p_prepaid uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,anygrok_business AS $$
DECLARE r anygrok_business.payment_receipts%ROWTYPE; o anygrok_business.payment_orders%ROWTYPE;
 q anygrok_business.financial_quotes%ROWTYPE; attempt anygrok_business.payment_attempts%ROWTYPE;
 cp anygrok_business.currency_policies%ROWTYPE; j anygrok_business.journals%ROWTYPE; h anygrok_business.digest256; key text;
BEGIN
 SELECT * INTO STRICT r FROM anygrok_business.payment_receipts WHERE id=p_receipt FOR UPDATE;
 SELECT * INTO STRICT attempt FROM anygrok_business.payment_attempts WHERE id=r.attempt_id;
 SELECT * INTO STRICT o FROM anygrok_business.payment_orders WHERE id=attempt.order_id FOR UPDATE;
 SELECT * INTO STRICT q FROM anygrok_business.financial_quotes WHERE id=o.quote_id;
 SELECT * INTO STRICT cp FROM anygrok_business.currency_policies WHERE id=q.currency_policy_id;
 IF r.classification<>'expected' OR r.gross<=0 OR r.gross IS DISTINCT FROM q.gross OR r.currency IS DISTINCT FROM q.currency OR q.consumer_id IS DISTINCT FROM o.consumer_id
 OR q.purpose<>'payment' OR attempt.instance_id<>r.instance_id OR attempt.merchant_ref<>r.merchant_ref
 OR attempt.remote_effect<>'verified' OR attempt.state<>'confirmed' OR r.confirmed_at>q.expires_at
 OR NOT EXISTS(SELECT 1 FROM anygrok_business.integration_instances i WHERE i.id=r.instance_id AND i.kind='payment' AND i.status='verified')
 OR NOT EXISTS(SELECT 1 FROM anygrok_business.policy_versions p WHERE p.id=q.policy_id AND p.status IN ('approved','retired') AND p.approved_at IS NOT NULL)
 THEN RAISE EXCEPTION 'RECEIPT_SCOPE_OR_QUOTE_MISMATCH'; END IF;
 IF NOT EXISTS(SELECT 1 FROM anygrok_business.ledger_accounts WHERE id=p_clearing AND owner_kind='platform' AND code='payment_clearing' AND normal_side='debit' AND currency=r.currency AND currency_policy_id=cp.id AND state='open')
 OR NOT EXISTS(SELECT 1 FROM anygrok_business.ledger_accounts WHERE id=p_prepaid AND owner_kind='consumer' AND consumer_id=o.consumer_id AND code='prepaid_paid' AND normal_side='credit' AND nonnegative_required AND currency=r.currency AND currency_policy_id=cp.id AND state='open')
 THEN RAISE EXCEPTION 'RECEIPT_LEDGER_SCOPE_MISMATCH'; END IF;
 key:='receipt/'||r.instance_id::text||'/'||r.merchant_ref||'/'||r.provider_transaction_ref;
 h:=anygrok_business.builder_digest(jsonb_build_array('cash-receipt.v1',r.id,r.instance_id,r.merchant_ref,r.provider_transaction_ref,o.consumer_id,cp.id,r.currency,r.gross,p_clearing,p_prepaid)::text);
 SELECT * INTO j FROM anygrok_business.journals WHERE business_key=key;
 IF FOUND THEN
  IF j.payload_digest<>h OR j.id<>p_journal OR j.state<>'posted' THEN RAISE EXCEPTION 'JOURNAL_PAYLOAD_CONFLICT'; END IF;
  RETURN j.id;
 END IF;
 IF EXISTS(SELECT 1 FROM anygrok_business.journals WHERE source_type='payment_receipt' AND source_id=r.id) THEN RAISE EXCEPTION 'RECEIPT_ALREADY_POSTED'; END IF;
 INSERT INTO anygrok_business.journals(id,business_key,payload_digest,kind,currency_policy_id,currency,state,source_type,source_id,evidence_ref)
 VALUES(p_journal,key,h,'cash_receipt',cp.id,r.currency,'draft','payment_receipt',r.id,r.evidence_ref);
 INSERT INTO anygrok_business.journal_lines(journal_id,line_no,account_id,currency,side,amount,memo_code)
 VALUES(p_journal,1,p_clearing,r.currency,'debit',r.gross,'cash_receipt'),(p_journal,2,p_prepaid,r.currency,'credit',r.gross,'prepaid_paid');
 PERFORM anygrok_business.post_journal(p_journal,h);
 UPDATE anygrok_business.payment_receipts SET journal_id=p_journal WHERE id=r.id;
 UPDATE anygrok_business.payment_orders SET receipt_status='confirmed',revision=revision+1 WHERE id=o.id;
 RETURN p_journal;
END $$;
CREATE UNIQUE INDEX receipt_source_journal_once ON anygrok_business.journals(source_id) WHERE source_type='payment_receipt';

CREATE FUNCTION anygrok_business.post_consumption_mirror(p_mirror uuid,p_journal uuid,p_prepaid uuid,p_revenue uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,anygrok_business AS $$
DECLARE m anygrok_business.billing_mirrors%ROWTYPE; v anygrok_business.debit_verifications%ROWTYPE;
 j anygrok_business.journals%ROWTYPE; h anygrok_business.digest256; key text;
BEGIN
 SELECT * INTO STRICT m FROM anygrok_business.billing_mirrors WHERE id=p_mirror FOR UPDATE;
 -- Global root lock before journal/accounts; this is NOT a model-request hot-path lock.
 PERFORM 1 FROM anygrok_business.consumer_accounts WHERE id=m.consumer_id FOR UPDATE;
 SELECT * INTO STRICT v FROM anygrok_business.debit_verifications WHERE id=m.verification_id;
 IF m.amount<=0 OR v.consumer_id<>m.consumer_id OR v.instance_id<>m.instance_id OR v.economic_debit_key<>m.economic_debit_key
 OR v.decision<>'verified' OR NOT v.proof_complete OR v.authority NOT IN ('verified_native_receipt','approved_evidence_bundle')
 OR v.source_to_debit_mapping_proof_ref IS NULL OR v.counter_proof_ref IS NULL OR v.coverage_proof_ref IS NULL
 OR v.native_debit_amount*(SELECT native_to_money FROM anygrok_business.currency_policies WHERE id=m.currency_policy_id)<>m.amount OR v.currency_policy_id<>m.currency_policy_id OR m.state NOT IN ('verified','posted')
 THEN RAISE EXCEPTION 'DEBIT_PROOF_OR_SCOPE_MISMATCH'; END IF;
 IF NOT EXISTS(SELECT 1 FROM anygrok_business.ledger_accounts WHERE id=p_prepaid AND owner_kind='consumer' AND consumer_id=m.consumer_id AND code='prepaid_paid' AND normal_side='credit' AND nonnegative_required AND currency=m.currency AND currency_policy_id=m.currency_policy_id AND state='open')
 OR NOT EXISTS(SELECT 1 FROM anygrok_business.ledger_accounts WHERE id=p_revenue AND owner_kind='platform' AND code='earned_revenue' AND normal_side='credit' AND currency=m.currency AND currency_policy_id=m.currency_policy_id AND state='open')
 THEN RAISE EXCEPTION 'DEBIT_LEDGER_SCOPE_MISMATCH'; END IF;
 key:='consumption/'||m.instance_id::text||'/'||m.economic_debit_key;
 h:=anygrok_business.builder_digest(jsonb_build_array('consumption.v1',m.id,v.id,m.consumer_id,m.currency_policy_id,m.currency,m.amount,p_prepaid,p_revenue)::text);
 SELECT * INTO j FROM anygrok_business.journals WHERE business_key=key;
 IF FOUND THEN
  IF j.payload_digest<>h OR j.id<>p_journal OR j.state<>'posted' THEN RAISE EXCEPTION 'JOURNAL_PAYLOAD_CONFLICT'; END IF;
  RETURN j.id;
 END IF;
 INSERT INTO anygrok_business.journals(id,business_key,payload_digest,kind,currency_policy_id,currency,state,source_type,source_id,verification_id,evidence_ref)
 VALUES(p_journal,key,h,'consumption_mirror',m.currency_policy_id,m.currency,'draft','billing_mirror',m.id,v.id,v.evidence_ref);
 INSERT INTO anygrok_business.journal_lines(journal_id,line_no,account_id,currency,side,amount,memo_code)
 VALUES(p_journal,1,p_prepaid,m.currency,'debit',m.amount,'prepaid_paid'),(p_journal,2,p_revenue,m.currency,'credit',m.amount,'earned_revenue');
 PERFORM anygrok_business.post_journal(p_journal,h);
 UPDATE anygrok_business.billing_mirrors SET state='posted',journal_id=p_journal WHERE id=m.id;
 RETURN p_journal;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA anygrok_business FROM PUBLIC;
GRANT EXECUTE ON FUNCTION anygrok_business.post_cash_receipt(uuid,uuid,uuid,uuid),anygrok_business.post_consumption_mirror(uuid,uuid,uuid,uuid) TO anygrok_ledger_builder;
-- Runtime gets read-only financial proof for aggregate compatibility checks, never DML.
GRANT SELECT ON anygrok_business.journals,anygrok_business.journal_lines,anygrok_business.ledger_accounts TO anygrok_runtime;
-- Explicit, scoped operational grants. Immutable/versioned entities get INSERT not UPDATE/DELETE.
GRANT SELECT,INSERT ON anygrok_business.supply_resources,anygrok_business.binding_epochs,anygrok_business.epoch_lifecycles,anygrok_business.gateway_mappings,anygrok_business.inbox_events,anygrok_business.outbox_events TO anygrok_runtime;
GRANT UPDATE(lifecycle,sharing_state,health,risk_state,schedulability,current_epoch,revision) ON anygrok_business.supply_resources TO anygrok_runtime;
GRANT UPDATE(state,processed_at) ON anygrok_business.inbox_events TO anygrok_runtime;
GRANT UPDATE(state,available_at,lease_token,lease_until,deliveries,last_error_code,completed_at) ON anygrok_business.outbox_events TO anygrok_runtime;
-- No generic builder_execute(text), no role escalation, no grant on native DB.
COMMIT;
