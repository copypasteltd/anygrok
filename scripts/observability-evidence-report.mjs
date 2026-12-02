import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const LAYERS = ['synthetic', 'integration', 'native_contract', 'human_authorization'];
const RESULTS = ['PASS', 'FAIL', 'BLOCKED', 'NOT_RUN', 'NOT_APPLICABLE'];
const SHA = /^sha256:[a-f0-9]{64}$/;
function check(condition, code) { if (!condition) throw new Error(code); }
function text(value) { return typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,200}$/.test(value); }
/** Pure evidence classification. A source test PASS never substitutes for native/human authorization. */
export function buildObservabilityEvidenceReport(specification, executions) {
    check(specification?.schema_version === 'anygrok.observability-evidence.v1' && Array.isArray(specification.claims) && specification.claims.length <= 1000 && Array.isArray(executions) && executions.length <= 5000, 'EVIDENCE_INPUT_INVALID');
    const cases = new Map();
    for (const run of executions) {
        check(text(run.case_id) && LAYERS.includes(run.layer) && RESULTS.includes(run.result) && text(run.version) && text(run.environment), 'EVIDENCE_EXECUTION_INVALID');
        const key = run.case_id + '/' + run.layer;
        check(!cases.has(key), 'DUPLICATE_EVIDENCE_CASE'); cases.set(key, run);
        if (run.result === 'PASS') check(run.exit_code === 0 && run.observed === true && SHA.test(run.artifact_sha256) && typeof run.command === 'string' && run.command.length > 0 && run.command.length <= 1000, 'EVIDENCE_PASS_UNPROVEN');
        if (run.result === 'NOT_APPLICABLE') check(text(run.approval_ref) && typeof run.reason === 'string' && run.reason.length > 0, 'EVIDENCE_NA_UNAPPROVED');
    }
    const seen = new Set(), claims = [];
    for (const claim of specification.claims) {
        check(text(claim.gap_id) && !seen.has(claim.gap_id) && Array.isArray(claim.requirements) && claim.requirements.every(text) && Array.isArray(claim.required_cases) && claim.required_cases.length > 0, 'EVIDENCE_CLAIM_INVALID'); seen.add(claim.gap_id);
        const observations = claim.required_cases.map(required => {
            check(text(required.case_id) && LAYERS.includes(required.layer), 'EVIDENCE_CASE_INVALID');
            const run = cases.get(required.case_id + '/' + required.layer);
            return { case_id: required.case_id, layer: required.layer, result: run?.result ?? 'NOT_RUN', artifact_sha256: run?.artifact_sha256 ?? null };
        });
        const statuses = observations.map(run => run.result), status = statuses.includes('FAIL') ? 'FAIL' : statuses.includes('BLOCKED') ? 'BLOCKED' : statuses.includes('NOT_RUN') ? 'NOT_RUN' : statuses.every(x => x === 'NOT_APPLICABLE') ? 'NOT_APPLICABLE' : statuses.every(x => x === 'PASS' || x === 'NOT_APPLICABLE') ? 'PASS' : 'NOT_RUN';
        claims.push({ gap_id: claim.gap_id, requirements: claim.requirements, result: status, observations });
    }
    return { schema_version: specification.schema_version, mode: 'read_only_evidence_classification', scope: 'explicit_claims_and_layers_only', execution_evidence_authority: 'caller_declared_unverified', authorization_verified: false, claims,
        counts: Object.fromEntries(RESULTS.map(result => [result, claims.filter(c => c.result === result).length])), external_authorization_inferred: false };
}
export async function readEvidenceReport(path) {
    const info = await stat(path); check(info.isFile() && info.size <= 4 * 1024 * 1024, 'EVIDENCE_INPUT_LIMIT');
    const bytes = await readFile(path), input = JSON.parse(bytes.toString('utf8'));
    return { ...buildObservabilityEvidenceReport(input.specification, input.executions), input_sha256: 'sha256:' + createHash('sha256').update(bytes).digest('hex') };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try { check(process.argv.length === 3, 'EVIDENCE_ARGUMENTS_REQUIRED'); console.log(JSON.stringify(await readEvidenceReport(process.argv[2]), null, 2)); }
    catch { console.log(JSON.stringify({ mode: 'read_only_evidence_classification', result: 'BLOCKED', reason: 'EVIDENCE_INPUT_REJECTED', external_authorization_inferred: false })); process.exitCode = 2; }
}
