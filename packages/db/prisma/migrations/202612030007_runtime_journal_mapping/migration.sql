BEGIN;
-- Match the existing TypeScript mappedId/stableUuid rule exactly. This helper
-- only names original rows; it confers no evidence, grant or journal authority.
CREATE FUNCTION anygrok_business.runtime_mapped_uuid(p_value text) RETURNS uuid LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog AS $map$
DECLARE h text;
BEGIN
 IF p_value ~* '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' THEN RETURN p_value::uuid; END IF;
 h:=encode(sha256(convert_to('platform-opaque-id/v2','UTF8')||decode('00','hex')||convert_to(p_value,'UTF8')),'hex');
 RETURN (substr(h,1,8)||'-'||substr(h,9,4)||'-5'||substr(h,14,3)||'-a'||substr(h,18,3)||'-'||substr(h,21,12))::uuid;
END $map$;
REVOKE ALL ON FUNCTION anygrok_business.runtime_mapped_uuid(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION anygrok_business.guard_runtime_normalized_journals() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,anygrok_business AS $guard$
DECLARE item record; proof anygrok_business.journals%ROWTYPE; expected_lines jsonb; actual_lines jsonb;
BEGIN
 IF NEW.payload->>'demo'='true' THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(coalesce(NEW.payload->'journals','{}'::jsonb)) j GROUP BY anygrok_business.runtime_mapped_uuid(j.key) HAVING count(*)>1) THEN RAISE EXCEPTION 'NORMALIZED_JOURNAL_IDENTITY_ALIAS'; END IF;
 FOR item IN SELECT key,value FROM jsonb_each(coalesce(NEW.payload->'journals','{}'::jsonb)) LOOP
  IF TG_OP='UPDATE' AND OLD.payload->'journals'->item.key IS NOT NULL THEN CONTINUE; END IF;
  SELECT * INTO proof FROM anygrok_business.journals WHERE id=anygrok_business.runtime_mapped_uuid(item.key);
  IF NOT FOUND OR proof.state<>'posted' OR proof.business_key IS DISTINCT FROM item.value->>'business_key'
   OR proof.payload_digest IS DISTINCT FROM replace(item.value->>'digest','sha256:','')
   OR proof.currency IS DISTINCT FROM (SELECT currency FROM anygrok_business.currency_policies WHERE id=anygrok_business.runtime_mapped_uuid(item.value->>'policy_id'))
  THEN RAISE EXCEPTION 'NORMALIZED_FINANCIAL_PROOF_REQUIRED'; END IF;
  SELECT jsonb_agg(jsonb_build_object('owner',coalesce(a.consumer_id::text,a.supplier_id::text,'platform'),'account',a.code,'side',l.side,'normal',a.normal_side,'amount',l.amount::numeric) ORDER BY l.line_no)
   INTO actual_lines FROM anygrok_business.journal_lines l JOIN anygrok_business.ledger_accounts a ON a.id=l.account_id WHERE l.journal_id=proof.id;
  SELECT jsonb_agg(jsonb_build_object('owner',CASE WHEN v->>'owner'='platform' THEN 'platform' ELSE anygrok_business.runtime_mapped_uuid(v->>'owner')::text END,'account',v->>'account','side',v->>'side','normal',v->>'normal','amount',(v->>'amount')::anygrok_business.amount::numeric) ORDER BY n)
   INTO expected_lines FROM jsonb_array_elements(item.value->'lines') WITH ORDINALITY t(v,n);
  IF actual_lines IS NULL OR actual_lines IS DISTINCT FROM expected_lines THEN RAISE EXCEPTION 'NORMALIZED_JOURNAL_LINES_MISMATCH'; END IF;
 END LOOP;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION anygrok_business.guard_runtime_normalized_journals() FROM PUBLIC;
COMMIT;
