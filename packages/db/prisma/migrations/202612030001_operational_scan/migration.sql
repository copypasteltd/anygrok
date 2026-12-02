-- Operational usage scans have no verified financial receipt at start/claim/failure.
-- Actual original-page hashes are retained by source_snapshot_ref and cursor position;
-- native_usage_sources retain their actual source reference separately.
ALTER TABLE anygrok_business.source_scan_runs ALTER COLUMN evidence_ref DROP NOT NULL;

CREATE FUNCTION anygrok_business.guard_operational_scan_reference() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, anygrok_business AS $$
DECLARE operational boolean;
BEGIN
 SELECT c.stream = 'usage' AND c.partition_key = 'all_mapped_consumers'
 INTO operational FROM anygrok_business.ingestion_cursors c WHERE c.id = NEW.cursor_id;
 IF NEW.evidence_ref IS NULL AND operational IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'SCAN_SOURCE_REFERENCE_REQUIRED';
 END IF;
 IF NEW.evidence_ref IS NULL AND (
  NEW.page_count > 0 AND (NEW.source_snapshot_ref IS NULL OR NEW.source_snapshot_ref !~ '^native-response-sha256:[a-f0-9]{64}$') OR
  NEW.coverage = 'scan_complete' AND NEW.page_count = 0
 ) THEN
  RAISE EXCEPTION 'OPERATIONAL_SCAN_PAGE_REFERENCE_REQUIRED';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER source_scan_operational_reference BEFORE INSERT OR UPDATE ON anygrok_business.source_scan_runs
FOR EACH ROW EXECUTE FUNCTION anygrok_business.guard_operational_scan_reference();
REVOKE ALL ON FUNCTION anygrok_business.guard_operational_scan_reference() FROM PUBLIC;
COMMENT ON COLUMN anygrok_business.source_scan_runs.evidence_ref IS
 'Null only for operational global usage scans; never a debit or attempt-completeness proof. Actual last GET source hash is source_snapshot_ref.';
