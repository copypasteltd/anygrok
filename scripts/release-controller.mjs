import * as fs from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// External operator tool. Default plans never execute services; explicit signed executor delegation is separate.
const REPO = 'Wei-Shaw/sub2api';
const SHA = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const MAX_BINARY = 512 * 1024 * 1024;
const MAX_JSON = 2 * 1024 * 1024;
const ARTIFACT_WARNING = 'SHA256 pins received bytes, NOT publisher authenticity or a signature. Same-origin official checksums are not independent authentication.';
/**
 * Runtime contract descriptor, not a fabricated successful test report.
 * @typedef {Object} NativeComplianceReport
 * @property {'anygrok.native-compliance.v1'} schema_version
 * @property {string} artifact_sha256
 * @property {string} tag
 * @property {string} source_commit
 * @property {string} native_instance_epoch
 * @property {string} adapter_version
 * @property {boolean} productionReady
 * @property {Array<{id:string,status:'pass'|'fail'|'not_run',evidence_ref:string}>} checks
 * @property {string[]} billing_gaps
 * @property {'backward_compatible'|'forward_only'|'unknown'} migration
 * @property {string} approved_by
 * @property {string} expires_at
 */
export const ComplianceReport = Object.freeze({
  schema_version: 'anygrok.native-compliance.v1',
  requiredChecks: ['native_contract', 'migration_restore', 'billing_integrity', 'isolation', 'edge_security', 'secret_redaction', 'backup_restore', 'native_update_disabled', 'drain_accounting'],
});
const PHASES = ['discovered', 'candidate_verified', 'preflight_passed', 'approved', 'quiescing', 'drained', 'backed_up', 'migrating', 'canary_readonly', 'promoted', 'observing', 'completed', 'blocked', 'quarantined', 'result_unknown', 'rollback_review'];
const EFFECTFUL = ['quiescing', 'drained', 'backed_up', 'migrating', 'canary_readonly', 'promoted', 'observing'];
const NEEDS_PROOF = ['preflight_passed', 'approved', ...EFFECTFUL, 'completed'];
export class ReleaseError extends Error {
  constructor(code) { super(code); this.name = 'ReleaseError'; this.code = code; }
}
function requireThat(value, code) { if (!value) throw new ReleaseError(code); }
function text(value) { return typeof value === 'string' && value.length > 0 && value.length <= 512 && !/[\u0000-\u001f\u007f]/.test(value); }
function token(value) { return typeof value === 'string' && TOKEN.test(value) && !['.', '..', 'latest'].includes(value.toLowerCase()); }
function ref(value) { return text(value) && !/^(?:https?:\/\/[^/]*@|[a-z]+:\/\/[^/]*:[^/]*@)/i.test(value); }
function future(value, now) { return text(value) && Number.isFinite(Date.parse(value)) && Date.parse(value) > now.getTime(); }
function plain(value) { return value && typeof value === 'object' && !Array.isArray(value); }
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (plain(value)) return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  const output = JSON.stringify(value); requireThat(output !== undefined, 'INVALID_JSON'); return output;
}
export function sha256(value) { return createHash('sha256').update(value).digest('hex'); }
function objectHash(value) { return sha256(canonical(value)); }
function clone(value) { return structuredClone(value); }

export function validatePin(input) {
  requireThat(plain(input) && input.schema_version === 'anygrok.release-pin.v1', 'INVALID_PIN_SCHEMA');
  requireThat(input.component === 'sub2api' && input.source_repo === REPO, 'UNAPPROVED_REPOSITORY');
  requireThat(token(input.tag) && !/latest/i.test(input.tag), 'EXPLICIT_TAG_REQUIRED');
  requireThat(typeof input.source_commit === 'string' && COMMIT.test(input.source_commit), 'INVALID_SOURCE_COMMIT');
  requireThat(input.os === 'linux' && ['amd64', 'arm64'].includes(input.arch), 'UNSUPPORTED_PLATFORM');
  requireThat(input.artifact_type === 'raw-binary', 'RAW_BINARY_ONLY_NO_ARCHIVE_EXTRACTION');
  requireThat(token(input.asset_name) && !/\.(?:tar|gz|tgz|zip|xz|bz2|zst|7z)$/i.test(input.asset_name), 'UNSAFE_ASSET_NAME');
  requireThat(typeof input.sha256 === 'string' && SHA.test(input.sha256), 'INVALID_PINNED_SHA256');
  requireThat(Number.isSafeInteger(input.size) && input.size >= 64 && input.size <= MAX_BINARY, 'INVALID_ARTIFACT_SIZE');
  const expected = 'https://github.com/' + REPO + '/releases/download/' + input.tag + '/' + input.asset_name;
  requireThat(input.asset_url === expected, 'URL_TAG_OR_ASSET_MISMATCH');
  requireThat(ref(input.provenance_ref), 'PROVENANCE_REVIEW_REQUIRED');
  // Project only fixed identity fields; never persist unreviewed metadata, URLs or secret fields.
  return Object.fromEntries(['schema_version', 'component', 'source_repo', 'tag', 'source_commit', 'os', 'arch', 'artifact_type', 'asset_name', 'asset_url', 'sha256', 'size', 'provenance_ref'].map(k => [k, input[k]]));
}
export function candidateId(pin) { return objectHash(validatePin(pin)); }
function normalizedRelease(raw, pin) {
  requireThat(plain(raw) && raw.tag_name === pin.tag, 'METADATA_TAG_MISMATCH');
  requireThat(raw.draft === false && raw.prerelease === false, 'DRAFT_OR_PRERELEASE_DENIED');
  requireThat(raw.html_url === 'https://github.com/' + REPO + '/releases/tag/' + pin.tag, 'METADATA_REPOSITORY_MISMATCH');
  requireThat(Array.isArray(raw.assets), 'INVALID_RELEASE_ASSETS');
  const assets = raw.assets.filter(a => a.name === pin.asset_name);
  requireThat(assets.length === 1, 'EXACT_ASSET_REQUIRED');
  const asset = assets[0];
  requireThat(asset.browser_download_url === pin.asset_url && asset.size === pin.size, 'METADATA_ARTIFACT_MISMATCH');
  if (asset.digest != null) requireThat(asset.digest === 'sha256:' + pin.sha256, 'METADATA_DIGEST_MISMATCH');
  // GitHub target_commitish can be a branch: NEVER treat it as tag->commit proof.
  return { tag: pin.tag, asset_name: pin.asset_name, size: pin.size, metadata_digest: asset.digest ?? null, commit_binding: 'operator-pinned; metadata target_commitish is not commit proof' };
}
function allowedUrl(value) {
  let u; try { u = new URL(value); } catch { throw new ReleaseError('INVALID_DOWNLOAD_URL'); }
  requireThat(u.protocol === 'https:' && !u.username && !u.password && !u.hash && (!u.port || u.port === '443'), 'HTTPS_REQUIRED');
  requireThat(['api.github.com', 'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(u.hostname), 'UNAPPROVED_DOWNLOAD_HOST');
  return u;
}
async function fetchSafe(fetchImpl, input, accept) {
  let url = allowedUrl(input);
  for (let redirects = 0; redirects <= 3; redirects++) {
    const response = await fetchImpl(url.href, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(60_000), headers: { accept, 'user-agent': 'AnyGrok-Release-Controller/1' } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location'); await response.body?.cancel();
      requireThat(location && redirects < 3, 'REDIRECT_LIMIT'); url = allowedUrl(new URL(location, url).href); continue;
    }
    requireThat(response.ok, 'RELEASE_FETCH_FAILED');
    return response;
  }
  throw new ReleaseError('REDIRECT_LIMIT');
}
async function boundedBytes(response, max) {
  const advertised = response.headers.get('content-length');
  requireThat(advertised === null || (/^\d+$/.test(advertised) && Number(advertised) <= max), 'RESPONSE_TOO_LARGE');
  requireThat(response.body, 'EMPTY_RESPONSE');
  const chunks = []; let count = 0;
  for await (const part of response.body) { count += part.byteLength; requireThat(count <= max, 'RESPONSE_TOO_LARGE'); chunks.push(Buffer.from(part)); }
  return Buffer.concat(chunks);
}
export async function discoverRelease(input, { fetchImpl = fetch, now = () => new Date() } = {}) {
  const pin = validatePin(input);
  const metadataUrl = 'https://api.github.com/repos/' + REPO + '/releases/tags/' + pin.tag;
  const response = await fetchSafe(fetchImpl, metadataUrl, 'application/vnd.github+json');
  let raw; try { raw = JSON.parse((await boundedBytes(response, MAX_JSON)).toString('utf8')); } catch (e) { if (e instanceof ReleaseError) throw e; throw new ReleaseError('INVALID_RELEASE_JSON'); }
  return { schema_version: 'anygrok.release-discovery.v1', candidate_id: candidateId(pin), pin, observed_at: now().toISOString(), metadata_url: metadataUrl, release: normalizedRelease(raw, pin), authenticity: ARTIFACT_WARNING };
}
function validateDiscovery(discovery) {
  requireThat(discovery?.schema_version === 'anygrok.release-discovery.v1', 'DISCOVERY_REQUIRED');
  const pin = validatePin(discovery.pin);
  requireThat(discovery.candidate_id === candidateId(pin), 'DISCOVERY_IDENTITY_MISMATCH');
  requireThat(discovery.release?.tag === pin.tag && discovery.release?.asset_name === pin.asset_name && discovery.release?.size === pin.size, 'DISCOVERY_ARTIFACT_MISMATCH');
  return pin;
}
function checkBinding(evidence, manifest, now, code) {
  requireThat(plain(evidence), code + '_REQUIRED');
  const p = manifest.candidate;
  requireThat(evidence.artifact_sha256 === p.sha256 && evidence.tag === p.tag && evidence.source_commit === p.source_commit, code + '_IDENTITY_MISMATCH');
  requireThat(token(evidence.approved_by) && future(evidence.expires_at, now), code + '_APPROVAL_EXPIRED_OR_MISSING');
}
export function validateComplianceReport(report, manifest, now = new Date()) {
  checkBinding(report, manifest, now, 'COMPLIANCE');
  requireThat(report.schema_version === ComplianceReport.schema_version && report.productionReady === true, 'COMPLIANCE_PRODUCTION_BLOCKED');
  requireThat(token(report.native_instance_epoch) && token(report.adapter_version), 'COMPLIANCE_RUNTIME_IDENTITY_REQUIRED');
  requireThat(['backward_compatible', 'forward_only'].includes(report.migration), 'UNKNOWN_MIGRATION_MAINTENANCE_REQUIRED');
  requireThat(Array.isArray(report.billing_gaps) && report.billing_gaps.length === 0, 'BILLING_GAP_PRODUCTION_BLOCKED');
  requireThat(Array.isArray(report.checks) && report.checks.length > 0, 'COMPLIANCE_CHECKS_REQUIRED');
  const ids = new Set();
  for (const c of report.checks) { requireThat(token(c.id) && !ids.has(c.id) && c.status === 'pass' && ref(c.evidence_ref), 'COMPLIANCE_CHECK_NOT_PROVEN'); ids.add(c.id); }
  requireThat(ComplianceReport.requiredChecks.every(id => ids.has(id)), 'COMPLIANCE_REQUIRED_CHECK_MISSING');
  return objectHash(report);
}
function validateEvidence(evidence, manifest, now) {
  requireThat(plain(evidence), 'EVIDENCE_REQUIRED');
  const complianceHash = validateComplianceReport(evidence.compliance, manifest, now);
  const b = evidence.backups;
  checkBinding(b, manifest, now, 'BACKUP');
  requireThat(b.schema_version === 'anygrok.backup-evidence.v1' && token(b.id), 'BACKUP_SET_REQUIRED');
  for (const flag of ['verified', 'consistent', 'offsite']) requireThat(b[flag] === true, 'BACKUP_' + flag.toUpperCase() + '_REQUIRED');
  for (const key of ['native_snapshot_ref', 'business_snapshot_ref', 'redis_snapshot_ref', 'config_ref', 'external_facts_ref', 'responsibility_ref', 'restore_test_ref']) requireThat(ref(b[key]), 'BACKUP_EVIDENCE_INCOMPLETE');
  requireThat(SHA.test(b.sha256), 'BACKUP_DIGEST_REQUIRED');
  const backupHash = objectHash(b); const a = evidence.approval;
  requireThat(a?.schema_version === 'anygrok.release-approval.v1' && a.action === 'promote', 'OPERATOR_APPROVAL_REQUIRED');
  requireThat(a.candidate_id === manifest.candidate_id && a.compliance_sha256 === complianceHash && a.backup_sha256 === backupHash, 'APPROVAL_BINDING_MISMATCH');
  requireThat(token(a.approved_by) && future(a.expires_at, now) && a.unsigned_hash_risk_accepted === true, 'OPERATOR_APPROVAL_INVALID');
  const c = evidence.compatibility; checkBinding(c, manifest, now, 'COMPATIBILITY');
  requireThat(c.schema_version === 'anygrok.compatibility-evidence.v1' && c.migration === evidence.compliance.migration && c.isolated_linux_tested === true && c.single_writer === true && c.native_online_update_disabled === true, 'COMPATIBILITY_NOT_PROVEN');
  requireThat(ref(c.test_ref) && ref(c.migration_plan_ref) && SHA.test(c.native_config_sha256), 'COMPATIBILITY_EVIDENCE_INCOMPLETE');
  requireThat(c.native_instance_epoch === evidence.compliance.native_instance_epoch && c.adapter_version === evidence.compliance.adapter_version, 'COMPATIBILITY_RUNTIME_MISMATCH');
  requireThat(evidence.maintenance?.enabled === true && evidence.maintenance.ingress_closed === true && evidence.maintenance.callbacks_durable === true && ref(evidence.maintenance.evidence_ref), 'MAINTENANCE_NOT_PROVEN');
  requireThat(evidence.drain?.complete === true && evidence.drain.unknown_responsibilities_held === true && ref(evidence.drain.evidence_ref), 'DRAIN_NOT_PROVEN');
  const { receipts: _receipts, ...coreEvidence } = evidence;
  return { compliance_sha256: complianceHash, backup_sha256: backupHash, evidence_sha256: objectHash(coreEvidence) };
}
export function newManifest(discovery, now = new Date()) {
  const candidate = validateDiscovery(discovery);
  return { schema_version: 'anygrok.release-manifest.v1', revision: 1, candidate_id: candidateId(candidate), candidate, state: 'discovered', created_at: now.toISOString(), stage: null, proof_sha256: null, approval_sha256: null, history: [], production_promoted: false };
}
function validateManifest(m) {
  requireThat(m?.schema_version === 'anygrok.release-manifest.v1' && Number.isSafeInteger(m.revision) && m.revision >= 1 && PHASES.includes(m.state) && Array.isArray(m.history), 'INVALID_MANIFEST');
  requireThat(m.candidate_id === candidateId(m.candidate), 'MANIFEST_IDENTITY_MISMATCH');
  requireThat(m.production_promoted === false, 'CONTROLLER_CANNOT_ATTEST_PRODUCTION_PROMOTION');
  return m;
}
export function transitionManifest(input, to, { operationId, expectedRevision, evidence, now = new Date() } = {}) {
  const m = clone(validateManifest(input));
  requireThat(token(operationId) && PHASES.includes(to), 'INVALID_TRANSITION');
  const fingerprint = objectHash({ to, evidence: evidence ?? null });
  const previous = m.history.find(x => x.operation_id === operationId);
  if (previous) { requireThat(previous.fingerprint === fingerprint && m.state === to, 'OPERATION_REPLAY_CONFLICT'); return m; }
  requireThat(expectedRevision === m.revision, 'STALE_MANIFEST_REVISION');
  const next = { discovered: 'candidate_verified', candidate_verified: 'preflight_passed', preflight_passed: 'approved', approved: 'quiescing', quiescing: 'drained', drained: 'backed_up', backed_up: 'migrating', migrating: 'canary_readonly', canary_readonly: 'promoted', promoted: 'observing', observing: 'completed' };
  const safety = (to === 'blocked' && !['completed', 'quarantined'].includes(m.state)) || (to === 'quarantined' && m.state === 'discovered') || (to === 'result_unknown' && EFFECTFUL.includes(m.state)) || (to === 'rollback_review' && ['migrating', 'canary_readonly', 'promoted', 'observing', 'result_unknown'].includes(m.state));
  requireThat(next[m.state] === to || safety, 'TRANSITION_NOT_ALLOWED');
  if (to === 'candidate_verified') requireThat(m.stage?.verified === true && m.stage.sha256 === m.candidate.sha256, 'VERIFIED_STAGE_REQUIRED');
  if (NEEDS_PROOF.includes(to)) {
    const proof = validateComplianceReport(evidence?.compliance, m, now);
    if (m.proof_sha256) requireThat(m.proof_sha256 === proof, 'COMPLIANCE_CHANGED_RECHECK_REQUIRED');
    m.proof_sha256 = proof;
  }
  if (['approved', ...EFFECTFUL, 'completed'].includes(to)) {
    const hashes = validateEvidence(evidence, m, now);
    const approval = objectHash(evidence.approval);
    if (m.approval_sha256) requireThat(m.approval_sha256 === approval, 'APPROVAL_CHANGED');
    if (m.evidence_sha256) requireThat(m.evidence_sha256 === hashes.evidence_sha256, 'APPROVED_EVIDENCE_CHANGED');
    m.approval_sha256 = approval; m.evidence_sha256 = hashes.evidence_sha256;
  }
  if (['canary_readonly', 'promoted', 'observing', 'completed'].includes(to)) {
    const receipt = evidence?.receipts?.[to];
    requireThat(receipt?.candidate_id === m.candidate_id && receipt.status === 'pass' && ref(receipt.evidence_ref) && token(receipt.approved_by), 'MANUAL_RUNTIME_RECEIPT_REQUIRED');
  }
  m.state = to; m.revision++; m.history.push({ operation_id: operationId, from: input.state, to, at: now.toISOString(), fingerprint });
  // Even a manually acknowledged state is not automated proof of deployment success.
  return m;
}

// Root is a private operator-owned directory. Never use a path/filename from release metadata.
async function privateDirectory(directory, create = false) {
  const absolute = path.resolve(directory); const parsed = path.parse(absolute); let at = parsed.root;
  for (const component of absolute.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    at = path.join(at, component);
    let st; try { st = await fs.lstat(at); } catch (e) { if (e.code !== 'ENOENT' || !create) throw e; try { await fs.mkdir(at, { mode: 0o700 }); } catch (x) { if (x.code !== 'EEXIST') throw x; } st = await fs.lstat(at); }
    requireThat(st.isDirectory() && !st.isSymbolicLink(), 'UNSAFE_DIRECTORY_SYMLINK');
  }
  const st = await fs.stat(absolute);
  if (process.platform !== 'win32') requireThat((st.mode & 0o022) === 0 && (process.getuid?.() === 0 || st.uid === process.getuid?.()), 'PRIVATE_OPERATOR_DIRECTORY_REQUIRED');
  return absolute;
}
async function syncDirectory(dir) {
  if (process.platform === 'win32') return false; // Node/Windows cannot guarantee directory fsync; report it.
  const h = await fs.open(dir, 'r'); try { await h.sync(); } finally { await h.close(); } return true;
}
async function regularFile(file, max) {
  const st = await fs.lstat(file); requireThat(st.isFile() && !st.isSymbolicLink() && st.nlink === 1 && st.size <= max, 'UNSAFE_REGULAR_FILE'); return st;
}
export async function readJson(file) {
  const absolute = path.resolve(file); await privateDirectory(path.dirname(absolute)); await regularFile(absolute, MAX_JSON);
  try { return JSON.parse(await fs.readFile(absolute, 'utf8')); } catch { throw new ReleaseError('INVALID_JSON_FILE'); }
}
async function atomicJson(file, value) {
  const temp = path.join(path.dirname(file), '.write-' + randomUUID()); let h;
  try { h = await fs.open(temp, 'wx', 0o600); await h.writeFile(JSON.stringify(value, null, 2) + '\n'); await h.sync(); await h.close(); h = null; await fs.rename(temp, file); await syncDirectory(path.dirname(file)); }
  finally { await h?.close(); await fs.rm(temp, { force: true }); }
}
async function locked(root, fn) {
  const lock = path.join(root, '.controller-lock'); let h;
  try { h = await fs.open(lock, 'wx', 0o600); } catch (e) { if (e.code === 'EEXIST') throw new ReleaseError('RELEASE_LOCKED_MANUAL_REVIEW_NO_AUTO_STEAL'); throw e; }
  try { await h.writeFile(JSON.stringify({ pid: process.pid, acquired_at: new Date().toISOString() })); await h.sync(); return await fn(); }
  finally { await h.close(); await fs.unlink(lock); await syncDirectory(root); }
}
function manifestPath(root, id) { requireThat(SHA.test(id), 'INVALID_CANDIDATE_ID'); return path.join(root, id, 'manifest.json'); }
async function artifactHash(file) {
  await regularFile(file, MAX_BINARY); const h = await fs.open(file, 'r'); const hash = createHash('sha256');
  try { for await (const b of h.createReadStream({ autoClose: false })) hash.update(b); } finally { await h.close(); } return hash.digest('hex');
}
async function verifyStage(root, m) {
  requireThat(m.stage?.verified === true && m.stage.relative_path === m.candidate_id + '/sub2api' && m.stage.sha256 === m.candidate.sha256, 'STAGE_BINDING_MISMATCH');
  await privateDirectory(path.join(root, m.candidate_id)); const file = path.join(root, m.candidate_id, 'sub2api');
  const st = await regularFile(file, m.candidate.size); requireThat(st.size === m.candidate.size && await artifactHash(file) === m.candidate.sha256, 'STAGED_DIGEST_MISMATCH'); return file;
}
function validateElf(header, arch) {
  requireThat(header.length >= 64 && header.subarray(0, 4).equals(Buffer.from([127, 69, 76, 70])) && header[4] === 2 && header[5] === 1, 'RAW_ELF64_REQUIRED');
  requireThat(header.readUInt16LE(18) === (arch === 'amd64' ? 62 : 183), 'BINARY_ARCH_MISMATCH');
}
export async function stageRelease(discovery, { root, fetchImpl = fetch, now = () => new Date(), dryRun = true } = {}) {
  const pin = validateDiscovery(discovery); const id = candidateId(pin);
  if (dryRun) return { status: 'dry_run', candidate_id: id, would: ['download explicit HTTPS raw binary', 'verify size, ELF architecture and pinned SHA256', 'fsync and atomically publish manifest'], network: false, writes: false, authenticity: ARTIFACT_WARNING };
  requireThat(text(root), 'STAGE_ROOT_REQUIRED'); root = await privateDirectory(root, true);
  return locked(root, async () => {
    const finalDir = path.join(root, id); const mf = manifestPath(root, id);
    let exists = true; try { await fs.lstat(finalDir); } catch (e) { if (e.code !== 'ENOENT') throw e; exists = false; }
    if (exists) {
      await privateDirectory(finalDir);
      const current = validateManifest(await readJson(mf)); requireThat(current.candidate_id === id, 'EXISTING_CANDIDATE_MISMATCH');
      requireThat(!['quarantined', 'blocked', 'result_unknown', 'rollback_review'].includes(current.state), 'CANDIDATE_REQUIRES_MANUAL_REVIEW');
      await verifyStage(root, current); return { status: 'already_staged', manifest: current, manifest_path: mf, authenticity: ARTIFACT_WARNING };
    }
    const temp = path.join(root, '.stage-' + randomUUID()); await fs.mkdir(temp, { mode: 0o700 }); let output;
    try {
      const response = await fetchSafe(fetchImpl, pin.asset_url, 'application/octet-stream');
      const length = response.headers.get('content-length'); requireThat(length === null || length === String(pin.size), 'DOWNLOAD_SIZE_MISMATCH');
      requireThat(response.body, 'EMPTY_BINARY');
      const binary = path.join(temp, 'sub2api'); output = await fs.open(binary, 'wx', 0o600);
      let size = 0; const hash = createHash('sha256'); let header = Buffer.alloc(0);
      for await (const chunk of response.body) {
        const bytes = Buffer.from(chunk); size += bytes.length; requireThat(size <= pin.size, 'DOWNLOAD_SIZE_MISMATCH');
        if (header.length < 64) header = Buffer.concat([header, bytes.subarray(0, 64 - header.length)]);
        hash.update(bytes); await output.writeFile(bytes);
      }
      requireThat(size === pin.size, 'DOWNLOAD_SIZE_MISMATCH'); requireThat(hash.digest('hex') === pin.sha256, 'PINNED_DIGEST_MISMATCH'); validateElf(header, pin.arch);
      await output.chmod(0o500); await output.sync(); await output.close(); output = null;
      let m = newManifest(discovery, now());
      m.stage = { verified: true, sha256: pin.sha256, relative_path: id + '/sub2api', staged_at: now().toISOString(), directory_fsync: process.platform !== 'win32' };
      m = transitionManifest(m, 'candidate_verified', { operationId: 'stage-' + id.slice(0, 24), expectedRevision: m.revision, now: now() });
      await atomicJson(path.join(temp, 'manifest.json'), m); await fs.rename(temp, finalDir); const durable = await syncDirectory(root);
      return { status: 'staged', manifest: m, manifest_path: mf, directory_fsync: durable, authenticity: ARTIFACT_WARNING };
    } catch (e) {
      // No unverified candidate is published. Cleanup is awaited and failures are visible.
      if (output) { await output.close(); output = null; }
      throw e;
    } finally { await fs.rm(temp, { recursive: true, force: true }); }
  });
}
export async function loadManifest(root, id) {
  requireThat(SHA.test(id), 'INVALID_CANDIDATE_ID');
  root = await privateDirectory(root); await privateDirectory(path.join(root, id));
  return validateManifest(await readJson(manifestPath(root, id)));
}
export async function advanceCandidate({ root, id, to, operationId, expectedRevision, evidence, dryRun = true, now = new Date() }) {
  root = await privateDirectory(root);
  const advance = async () => { const m = await loadManifest(root, id); await verifyStage(root, m); const result = transitionManifest(m, to, { operationId, expectedRevision, evidence, now }); if (!dryRun && result.revision !== m.revision) await atomicJson(manifestPath(root, id), result); return { status: dryRun ? 'dry_run' : 'manifest_updated', manifest: result, writes: !dryRun, production_promoted: false }; };
  return dryRun ? advance() : locked(root, advance);
}
export function rollbackPlan(manifest, evidence = {}) {
  validateManifest(manifest);
  const c = evidence.compatibility;
  let complete = false; try { validateEvidence(evidence, manifest, new Date()); complete = true; } catch { /* Incomplete recovery evidence is maintenance, never permission to revert. */ }
  const allowed = complete && c?.migration === 'backward_compatible' && c?.old_binary_new_schema_tested === true && ref(c?.rollback_test_ref) && evidence.approval?.rollback_approved === true;
  return { status: allowed ? 'manual_rollback_review_required' : 'maintenance_required', execute: false, keep_maintenance: true, database_restore_automated: false, steps: allowed ? ['Reconcile all post-upgrade native/platform/external financial facts before any action.', 'Operator reviews exact old digest/config and approved schema compatibility evidence.', 'Keep ingress closed; coordinate native binary/config and DB/cursor/epoch responsibility plan; independently recheck contracts before reopening.'] : ['Unknown, partial or forward-only migration: do not swap binary or restore databases.', 'Keep maintenance and financial holds; reconcile actual schema, original operations and external facts; approved forward-fix or coordinated recovery only.'] };
}
export async function promotionPlan({ root, id, evidence, expectedManifestSha256, current, now = new Date(), apply = false, env = {} }) {
  root = await privateDirectory(root); const mf = manifestPath(root, id); await privateDirectory(path.dirname(mf));
  await regularFile(mf, MAX_JSON); const raw = await fs.readFile(mf);
  let parsed; try { parsed = JSON.parse(raw.toString('utf8')); } catch { throw new ReleaseError('INVALID_JSON_FILE'); }
  const m = validateManifest(parsed); await verifyStage(root, m);
  requireThat(SHA.test(expectedManifestSha256) && sha256(raw) === expectedManifestSha256, 'APPROVED_MANIFEST_DIGEST_REQUIRED');
  requireThat(m.state === 'approved', 'APPROVED_CANDIDATE_REQUIRED');
  const hashes = validateEvidence(evidence, m, now);
  requireThat(m.proof_sha256 === hashes.compliance_sha256 && m.approval_sha256 === objectHash(evidence.approval) && m.evidence_sha256 === hashes.evidence_sha256, 'MANIFEST_APPROVAL_EVIDENCE_MISMATCH');
  if (apply) requireThat(env.ANYGROK_RELEASE_APPLY === 'manual-operator-approved' && env.ANYGROK_RELEASE_APPROVED_CANDIDATE === id, 'EXPLICIT_OPERATOR_ENV_REQUIRED');
  if (current) {
    requireThat(current.schema_version === 'anygrok.current-release.v1' && SHA.test(current.artifact_sha256) && token(current.tag) && COMMIT.test(current.source_commit) && ref(current.evidence_ref), 'INVALID_CURRENT_RELEASE_EVIDENCE');
    if (current.artifact_sha256 === m.candidate.sha256 && current.tag === m.candidate.tag && current.source_commit === m.candidate.source_commit) return { status: 'already_current_noop', execute: false, commands: [], production_promoted: false };
  }
  const digest = m.candidate.sha256;
  return {
    status: apply ? 'manual_operator_action_required' : 'dry_run', execute: false, production_promoted: false,
    candidate_id: id, manifest_sha256: expectedManifestSha256, authenticity: ARTIFACT_WARNING,
    automation_completed: ['stage', 'integrity-check', 'evidence-gates', 'plan'],
    commands: [
      { gate: 'maintenance, durable callbacks, responsibility snapshot, drain and backup proof already approved; worker stop must NOT lose callbacks', executable: '/usr/bin/systemctl', args: ['stop', 'anygrok-worker.service'] },
      { gate: 'all native inflight and async billing accounted or safely held; confirm only one writer', executable: '/usr/bin/systemctl', args: ['stop', 'sub2api.service'] },
      { gate: 'confirm old PID inactive; do NOT restart AnyGrok API while it is the durable callback receiver', executable: '/usr/bin/systemctl', args: ['is-active', 'sub2api.service'], expected_exit_code: 3 },
      { gate: 'MANUAL filesystem action, not a shell: install verified unchanged binary/config read-only at /opt/sub2api/releases/' + digest + '/sub2api, rehash, atomic current symlink to this exact release. Preserve old binary/config; do not write any DB.' },
      { gate: 'stop if partial/unknown schema. This start MAY migrate DB; confirm approved backups and migration plan', executable: '/usr/bin/systemctl', args: ['start', 'sub2api.service'] },
      { gate: 'keep public ingress closed; verify actual PID/hash/config/schema and approved readonly canary+financial reconciliation; health alone insufficient', executable: '/usr/bin/systemctl', args: ['is-active', 'sub2api.service'], expected_exit_code: 0 },
      { gate: 'ONLY after independent post-migration approval and canary receipts; no unknown credit/payout replay', executable: '/usr/bin/systemctl', args: ['start', 'anygrok-worker.service'] },
      { gate: 'MANUAL separate approval: limited ingress restoration, observation and evidence archive. No command auto-opens routes.' },
    ],
    rollback: rollbackPlan(m, evidence),
    limitations: ['No service, shell, symlink or DB action is executed by this controller.', 'apply is a gated human runbook, not automatic deployment; CLI exits 3 until operator completes independent actions.', 'No runtime success or production promotion is attested; native in-place online update is not the controller path.'],
  };
}

function cliArgs(argv) {
  const [command = 'help', ...rest] = argv; const flags = {};
  const keys = new Set(['pin', 'discovery', 'root', 'candidate', 'evidence', 'operation', 'revision', 'manifest-sha256', 'current', 'write', 'dry-run', 'executor-policy', 'execution-bundle', 'approval-id', 'execute']);
  for (let i = 0; i < rest.length; i++) { const arg = rest[i]; requireThat(arg.startsWith('--') && keys.has(arg.slice(2)) && !(arg.slice(2) in flags), 'INVALID_CLI_ARGUMENT'); const k = arg.slice(2); if (['write', 'dry-run', 'execute'].includes(k)) flags[k] = true; else { requireThat(rest[i + 1] && !rest[i + 1].startsWith('--'), 'MISSING_CLI_VALUE'); flags[k] = rest[++i]; } }
  requireThat(!(flags.write && flags['dry-run']), 'CONFLICTING_WRITE_FLAGS'); return { command, flags };
}
export async function main(argv = process.argv.slice(2), { env = process.env, fetchImpl = fetch, output = value => console.log(JSON.stringify(value, null, 2)), runner, now } = {}) {
  const { command, flags: f } = cliArgs(argv);
  if (command === 'help') { output({ commands: ['discover --pin PIN', 'stage --discovery DISCOVERY --root STAGING', 'check --root STAGING --candidate ID --evidence EVIDENCE --operation ID --revision N', 'approve --root STAGING --candidate ID --evidence EVIDENCE --operation ID --revision N', 'validate-compliance --root STAGING --candidate ID --evidence EVIDENCE', 'plan|apply --root STAGING --candidate ID --evidence EVIDENCE --manifest-sha256 HEX [--current CURRENT]', 'rollback --root STAGING --candidate ID [--evidence EVIDENCE]', 'apply --root STAGING --candidate ID --evidence EVIDENCE --manifest-sha256 HEX --executor-policy TRUSTED_POLICY --execution-bundle SIGNED_BUNDLE [--execute --approval-id ID]'], defaults: 'dry-run; no network/write without --write and ANYGROK_RELEASE_WRITE=stage-and-record; legacy apply remains manual exit 3; --execution-bundle + --executor-policy defaults dry-run; --execute plus exact approval environment uses signed native executor', apply_env: ['ANYGROK_RELEASE_APPLY=manual-operator-approved', 'ANYGROK_RELEASE_APPROVED_CANDIDATE=<exact candidate id>'], warnings: [ARTIFACT_WARNING, 'Evidence is operator-supplied and not signed; protect files/ACLs. Reports must be produced from independent authorized Linux checks.'] }); return 0; }
  requireThat(['discover', 'stage', 'check', 'approve', 'validate-compliance', 'plan', 'apply', 'rollback'].includes(command), 'UNKNOWN_COMMAND');
  const write = f.write === true;
  requireThat(!write || env.ANYGROK_RELEASE_WRITE === 'stage-and-record', 'EXPLICIT_WRITE_ENV_REQUIRED');
  requireThat(!write || !['plan', 'apply', 'rollback', 'validate-compliance'].includes(command), 'PLAN_AND_APPLY_NEVER_WRITE');
  requireThat(!f.execute || command === 'apply' && f['execution-bundle'] && f['executor-policy'] && !f['dry-run'], 'EXPLICIT_EXECUTOR_FLAGS_REQUIRED');
  let result;
  if (command === 'discover') {
    requireThat(text(f.pin), 'PIN_FILE_REQUIRED'); const pin = validatePin(await readJson(f.pin));
    result = write ? await discoverRelease(pin, { fetchImpl }) : { status: 'dry_run', network: false, writes: false, candidate_id: candidateId(pin), pin, metadata_url: 'https://api.github.com/repos/' + REPO + '/releases/tags/' + pin.tag, authenticity: ARTIFACT_WARNING };
  } else if (command === 'stage') {
    requireThat(text(f.discovery), 'DISCOVERY_FILE_REQUIRED'); result = await stageRelease(await readJson(f.discovery), { root: f.root, fetchImpl, dryRun: !write });
  } else {
    requireThat(text(f.root) && SHA.test(f.candidate), 'ROOT_AND_CANDIDATE_REQUIRED');
    const evidence = f.evidence ? await readJson(f.evidence) : undefined;
    if (['check', 'approve'].includes(command)) result = await advanceCandidate({ root: f.root, id: f.candidate, to: command === 'check' ? 'preflight_passed' : 'approved', operationId: f.operation, expectedRevision: Number(f.revision), evidence, dryRun: !write });
    else if (command === 'validate-compliance') { const manifest = await loadManifest(f.root, f.candidate); await verifyStage(f.root, manifest); result = { status: 'compliance_validated', compliance_sha256: validateComplianceReport(evidence?.compliance, manifest), production_promoted: false, execute: false }; }
    else if (command === 'rollback') result = rollbackPlan(await loadManifest(f.root, f.candidate), evidence);
    else if (f['execution-bundle']) { requireThat(['plan','apply'].includes(command) && text(f['executor-policy']), 'EXECUTOR_POLICY_REQUIRED'); const {executeRelease} = await import('./release-executor.mjs'); result = await executeRelease({root:f.root,id:f.candidate,evidence,expectedManifestSha256:f['manifest-sha256'],policy:await readJson(f['executor-policy']),bundle:await readJson(f['execution-bundle']),execute:f.execute===true,approvalId:f['approval-id'],env,...(runner?{runner}:{}),...(now?{now}:{})}); }
    else result = await promotionPlan({ root: f.root, id: f.candidate, evidence, expectedManifestSha256: f['manifest-sha256'], current: f.current ? await readJson(f.current) : undefined, apply: command === 'apply' && !f['dry-run'], env });
  }
  output(result); return ['manual_operator_action_required','maintenance_hold'].includes(result.status) ? 3 : 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; }).catch(e => { console.error(JSON.stringify({ status: 'blocked', code: e instanceof ReleaseError ? e.code : 'LOCAL_IO_OR_NETWORK_FAILURE', production_promoted: false, execute: false })); process.exitCode = 1; });
}
