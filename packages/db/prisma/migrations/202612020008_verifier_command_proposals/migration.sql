BEGIN;
ALTER TABLE anygrok_business.normalized_evidence_registry ADD COLUMN target_digest anygrok_business.digest256 NOT NULL;
ALTER TABLE anygrok_business.normalized_evidence_registry ADD COLUMN raw_digest anygrok_business.digest256;
ALTER TABLE anygrok_business.normalized_evidence_registry ADD COLUMN event_id text;
CREATE TABLE anygrok_business.normalized_command_proposals(id uuid PRIMARY KEY,environment text NOT NULL,expected_revision bigint NOT NULL,state_digest anygrok_business.digest256 NOT NULL,payload jsonb NOT NULL,payload_digest anygrok_business.digest256 NOT NULL,expires_at timestamptz NOT NULL);
CREATE TRIGGER command_proposal_immutable BEFORE UPDATE OR DELETE ON anygrok_business.normalized_command_proposals FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation();
GRANT SELECT,INSERT ON anygrok_business.normalized_command_proposals TO anygrok_evidence_verifier;
GRANT SELECT ON anygrok_business.runtime_state TO anygrok_evidence_verifier;
REVOKE ALL ON anygrok_business.normalized_command_proposals FROM anygrok_runtime;
-- Source-only evidence is immutable; revocation is a distinct independently authorized record.
CREATE TRIGGER normalized_evidence_immutable BEFORE UPDATE OR DELETE ON anygrok_business.normalized_evidence_registry FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation();
CREATE TABLE anygrok_business.normalized_evidence_revocations(evidence_id uuid PRIMARY KEY REFERENCES anygrok_business.normalized_evidence_registry(id) ON DELETE RESTRICT,revoked_at timestamptz NOT NULL,reason_ref text NOT NULL,issuer text NOT NULL);
CREATE TRIGGER evidence_revocation_immutable BEFORE UPDATE OR DELETE ON anygrok_business.normalized_evidence_revocations FOR EACH ROW EXECUTE FUNCTION anygrok_business.reject_history_mutation();
GRANT SELECT,INSERT ON anygrok_business.normalized_evidence_revocations TO anygrok_evidence_verifier;
COMMIT;
