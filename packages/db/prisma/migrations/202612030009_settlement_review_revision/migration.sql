BEGIN;
-- Actual authenticated review and original weekly publication advance revision.
-- Keep period/currency/policy/watermark/coverage immutable and constrain each step.
DO $repair$
DECLARE target regprocedure:='anygrok_business.apply_prepared_unit_root(uuid,anygrok_business.digest256,bigint,text)'::regprocedure; definition text; updated text;
 needle text:=$old$    ELSIF prior-ARRAY['state','approved_by','approved_at'] IS DISTINCT FROM r-ARRAY['state','approved_by','approved_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:settlement_batches';
    ELSIF prior IS DISTINCT FROM r THEN UPDATE anygrok_business.settlement_batches t SET state=p.state,approved_by=p.approved_by,approved_at=p.approved_at FROM jsonb_populate_record(NULL::anygrok_business.settlement_batches,r) p WHERE t.id=p.id;$old$;
 replacement text:=$new$    ELSIF prior-ARRAY['revision','state','approved_by','approved_at'] IS DISTINCT FROM r-ARRAY['revision','state','approved_by','approved_at'] THEN RAISE EXCEPTION 'IMMUTABLE_COLUMN_CONFLICT:settlement_batches';
    ELSIF prior IS DISTINCT FROM r THEN
     IF (r->>'revision')::bigint<>(prior->>'revision')::bigint+1 OR NOT (
      (prior->>'state'='ready_for_review' AND r->>'state'='validating' AND prior->>'approved_by' IS NULL AND r->>'approved_by' IS NOT NULL AND r->>'approved_at' IS NULL)
      OR (prior->>'state'='validating' AND r->>'state'='closed' AND r->>'approved_by' IS NOT DISTINCT FROM prior->>'approved_by' AND r->>'approved_by' IS NOT NULL AND r->>'approved_at' IS NOT NULL)
     ) THEN RAISE EXCEPTION 'SETTLEMENT_BATCH_ORIGINAL_REVIEW_TRANSITION_REQUIRED'; END IF;
     UPDATE anygrok_business.settlement_batches t SET revision=p.revision,state=p.state,approved_by=p.approved_by,approved_at=p.approved_at FROM jsonb_populate_record(NULL::anygrok_business.settlement_batches,r) p WHERE t.id=p.id;$new$;
BEGIN
 SELECT pg_get_functiondef(target) INTO STRICT definition;
 IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1 OR definition NOT LIKE '%INDEPENDENT_SOURCE_EVIDENCE_REQUIRED%' THEN RAISE EXCEPTION 'SETTLEMENT_REVIEW_REVISION_UPGRADE_MISMATCH'; END IF;
 updated:=replace(definition,needle,replacement);
 IF replace(updated,replacement,needle) IS DISTINCT FROM definition THEN RAISE EXCEPTION 'SETTLEMENT_REVIEW_REVISION_UPGRADE_MISMATCH'; END IF;
 EXECUTE updated;
END $repair$;
COMMIT;
