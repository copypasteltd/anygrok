BEGIN;
-- Diagnostic read output only. This table is never a debit verification or a financial boundary receipt.
CREATE TABLE anygrok_business.reconciliation_scan_proposals (
 id uuid PRIMARY KEY,proposal_digest anygrok_business.digest256 NOT NULL,
 environment text NOT NULL,instance_ref text NOT NULL,epoch text NOT NULL,
 consumer_id uuid NOT NULL REFERENCES anygrok_business.consumer_accounts(id) ON DELETE RESTRICT,
 period_from timestamptz NOT NULL,period_to timestamptz NOT NULL,
 source_evidence_ids jsonb NOT NULL CHECK(jsonb_typeof(source_evidence_ids)='array'),
 totals jsonb NOT NULL CHECK(jsonb_typeof(totals)='object'),
 status text NOT NULL CHECK(status IN ('held','proposal_review_required')),
 created_at timestamptz NOT NULL,CHECK(period_to>period_from),
 UNIQUE(environment,instance_ref,epoch,consumer_id,period_from,period_to,proposal_digest)
);
CREATE TRIGGER reconciliation_scan_proposal_immutable BEFORE UPDATE OR DELETE ON anygrok_business.reconciliation_scan_proposals FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation();
REVOKE ALL ON anygrok_business.reconciliation_scan_proposals FROM PUBLIC;
GRANT SELECT,INSERT ON anygrok_business.reconciliation_scan_proposals TO anygrok_runtime;
GRANT SELECT ON anygrok_business.reconciliation_scan_proposals TO anygrok_backup_reader;
CREATE FUNCTION anygrok_business.apply_reconciliation_diagnostic_hold(p_id uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,anygrok_business AS $$
DECLARE report anygrok_business.reconciliation_scan_proposals%ROWTYPE;
BEGIN
 SELECT * INTO STRICT report FROM anygrok_business.reconciliation_scan_proposals WHERE id=p_id;
 IF report.status<>'held' THEN RAISE EXCEPTION 'SCAN_PROPOSAL_CANNOT_RELEASE_OR_UPGRADE';END IF;
 IF NOT EXISTS(SELECT 1 FROM anygrok_business.runtime_gateway_claims g JOIN anygrok_business.runtime_native_namespaces n ON n.id=g.namespace_id WHERE g.object_type='user' AND g.platform_subject_id=report.consumer_id AND n.environment=report.environment AND n.instance_key=report.instance_ref AND n.generation=report.epoch)
 AND NOT EXISTS(SELECT 1 FROM anygrok_business.gateway_mappings g JOIN anygrok_business.integration_instances i ON i.id=g.instance_id WHERE g.object_type='user' AND g.consumer_id=report.consumer_id AND i.environment=report.environment AND i.instance_key=report.instance_ref AND i.generation::text=report.epoch)
 THEN RAISE EXCEPTION 'DIAGNOSTIC_CONSUMER_NAMESPACE_NOT_BOUND';END IF;
 PERFORM 1 FROM anygrok_business.consumer_accounts WHERE id=report.consumer_id FOR UPDATE;
 UPDATE anygrok_business.consumer_accounts SET consumption_gate='manual_hold',allocation_state='held' WHERE id=report.consumer_id;
 -- No balance, journal, posted receipt, proof_complete, verified state, or release flag is written.
 RETURN report.id;
END $$;
REVOKE ALL ON FUNCTION anygrok_business.apply_reconciliation_diagnostic_hold(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION anygrok_business.apply_reconciliation_diagnostic_hold(uuid) TO anygrok_runtime;
COMMIT;
