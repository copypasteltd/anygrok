import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import { inspectSource } from './check-boundaries.mjs';
import { diagnose } from './doctor.mjs';
import path from 'node:path';
import { ComplianceReport, ReleaseError, candidateId, canonical, sha256, validatePin, discoverRelease, newManifest, transitionManifest, stageRelease, loadManifest, advanceCandidate, validateComplianceReport, promotionPlan, rollbackPlan, main } from './release-controller.mjs';

// ALL binary/metadata/evidence below is synthetic. No official release or production proof.
const NOW = new Date('2030-01-01T00:00:00Z');
const future = '2030-01-02T00:00:00Z';
function binary() { const b = Buffer.alloc(128, 0); b.set([127, 69, 76, 70, 2, 1, 1]); b.writeUInt16LE(62, 18); return b; }
function pin(overrides = {}) {
  const b = binary();
  return { schema_version: 'anygrok.release-pin.v1', component: 'sub2api', source_repo: 'Wei-Shaw/sub2api', tag: 'v0.0.0-fixture', source_commit: 'a'.repeat(40), os: 'linux', arch: 'amd64', artifact_type: 'raw-binary', asset_name: 'sub2api_linux_amd64', asset_url: 'https://github.com/Wei-Shaw/sub2api/releases/download/v0.0.0-fixture/sub2api_linux_amd64', sha256: sha256(b), size: b.length, provenance_ref: 'fixture-only-not-production', ...overrides };
}
function metadata(p = pin(), overrides = {}) { return { tag_name: p.tag, draft: false, prerelease: false, target_commitish: 'main', html_url: 'https://github.com/Wei-Shaw/sub2api/releases/tag/' + p.tag, assets: [{ name: p.asset_name, size: p.size, browser_download_url: p.asset_url, digest: 'sha256:' + p.sha256 }], ...overrides }; }
async function discovery(p = pin()) { return discoverRelease(p, { fetchImpl: async () => new Response(JSON.stringify(metadata(p))), now: () => NOW }); }
function code(expected) { return e => e instanceof ReleaseError && e.code === expected; }
function hashObject(x) { return sha256(canonical(x)); }
function evidence(m) {
  const binding = { tag: m.candidate.tag, artifact_sha256: m.candidate.sha256, source_commit: m.candidate.source_commit, approved_by: 'fixture-reviewer', expires_at: future };
  const compliance = { schema_version: ComplianceReport.schema_version, ...binding, native_instance_epoch: 'fixture-epoch', adapter_version: 'fixture-v1', productionReady: true, checks: ComplianceReport.requiredChecks.map(id => ({ id, status: 'pass', evidence_ref: 'fixture-only/' + id })), billing_gaps: [], migration: 'backward_compatible' };
  const backups = { schema_version: 'anygrok.backup-evidence.v1', ...binding, id: 'fixture-backup', verified: true, consistent: true, offsite: true, sha256: 'b'.repeat(64), ...Object.fromEntries(['native_snapshot_ref', 'business_snapshot_ref', 'redis_snapshot_ref', 'config_ref', 'external_facts_ref', 'responsibility_ref', 'restore_test_ref'].map(k => [k, 'fixture-only/' + k])) };
  const approval = { schema_version: 'anygrok.release-approval.v1', action: 'promote', approved_by: 'fixture-operator', candidate_id: m.candidate_id, compliance_sha256: hashObject(compliance), backup_sha256: hashObject(backups), expires_at: future, unsigned_hash_risk_accepted: true };
  const compatibility = { schema_version: 'anygrok.compatibility-evidence.v1', ...binding, migration: 'backward_compatible', isolated_linux_tested: true, single_writer: true, native_online_update_disabled: true, test_ref: 'fixture-only/linux', migration_plan_ref: 'fixture-only/migration', native_config_sha256: 'c'.repeat(64), native_instance_epoch: 'fixture-epoch', adapter_version: 'fixture-v1' };
  return { compliance, backups, approval, compatibility, maintenance: { enabled: true, ingress_closed: true, callbacks_durable: true, evidence_ref: 'fixture-only/maintenance' }, drain: { complete: true, unknown_responsibilities_held: true, evidence_ref: 'fixture-only/drain' } };
}
function step(m, to, e, op = 'operation-' + to) { return transitionManifest(m, to, { operationId: op, expectedRevision: m.revision, evidence: e, now: NOW }); }
async function stagedManifest() { let m = newManifest(await discovery(), NOW); m.stage = { verified: true, sha256: m.candidate.sha256, relative_path: m.candidate_id + '/sub2api' }; return step(m, 'candidate_verified'); }
async function withRoot(t) { const root = await fs.mkdtemp(path.join(os.tmpdir(), 'anygrok-release-fixture-')); await fs.chmod(root, 0o700); t.after(() => fs.rm(root, { recursive: true, force: true })); return root; }
async function stage(t, p = pin(), fetchImpl = async () => new Response(binary())) { const root = await withRoot(t); const d = await discovery(p); const result = await stageRelease(d, { root, dryRun: false, fetchImpl, now: () => NOW }); return { root, d, m: result.manifest, id: result.manifest.candidate_id, result }; }
async function approved(t) { const x = await stage(t); const e = evidence(x.m); let r = await advanceCandidate({ root: x.root, id: x.id, to: 'preflight_passed', operationId: 'fixture-check', expectedRevision: x.m.revision, evidence: e, dryRun: false, now: NOW }); r = await advanceCandidate({ root: x.root, id: x.id, to: 'approved', operationId: 'fixture-approve', expectedRevision: r.manifest.revision, evidence: e, dryRun: false, now: NOW }); return { ...x, m: r.manifest, e, digest: sha256(await fs.readFile(x.result.manifest_path)) }; }

test('pin rejects latest, missing digest, a fork and unsupported artifact type', () => {
  assert.throws(() => validatePin(pin({ tag: 'latest' })), code('EXPLICIT_TAG_REQUIRED'));
  assert.throws(() => validatePin(pin({ sha256: '' })), code('INVALID_PINNED_SHA256'));
  assert.throws(() => validatePin(pin({ source_repo: 'attacker/sub2api' })), code('UNAPPROVED_REPOSITORY'));
  assert.throws(() => validatePin(pin({ artifact_type: 'tar.gz' })), code('RAW_BINARY_ONLY_NO_ARCHIVE_EXTRACTION'));
});
test('path traversal and URL different-tag pin are denied before fetch', () => {
  for (const asset_name of ['../sub2api', '/tmp/payload', 'C:\\payload', '%2e%2e', 'sub2api.tar.gz']) assert.throws(() => validatePin(pin({ asset_name })), code('UNSAFE_ASSET_NAME'));
  assert.throws(() => validatePin(pin({ asset_url: pin().asset_url.replace('v0.0.0-fixture', 'v9.9.9') })), code('URL_TAG_OR_ASSET_MISMATCH'));
});
test('discover reads only explicit tag metadata and never treats commitish main as proof', async () => {
  let fetched; const d = await discoverRelease(pin(), { fetchImpl: async (url, options) => { fetched = url; assert.equal(options.redirect, 'manual'); return new Response(JSON.stringify(metadata()), { headers: { 'content-length': String(Buffer.byteLength(JSON.stringify(metadata()))) } }); }, now: () => NOW });
  assert.equal(fetched, 'https://api.github.com/repos/Wei-Shaw/sub2api/releases/tags/v0.0.0-fixture');
  assert.equal(d.pin.source_commit, 'a'.repeat(40)); assert.match(d.release.commit_binding, /not commit proof/); assert.match(d.authenticity, /NOT publisher authenticity/);
});
test('discover rejects different tag, changed digest and duplicate assets', async () => {
  for (const [raw, expected] of [[metadata(pin(), { tag_name: 'v-other' }), 'METADATA_TAG_MISMATCH'], [metadata(pin(), { assets: [{ ...metadata().assets[0], digest: 'sha256:' + 'f'.repeat(64) }] }), 'METADATA_DIGEST_MISMATCH'], [metadata(pin(), { assets: [...metadata().assets, ...metadata().assets] }), 'EXACT_ASSET_REQUIRED']]) await assert.rejects(discoverRelease(pin(), { fetchImpl: async () => new Response(JSON.stringify(raw)) }), code(expected));
});
test('metadata cannot downgrade HTTPS or redirect to an unapproved host', async () => {
  await assert.rejects(discoverRelease(pin(), { fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'http://github.com/release' } }) }), code('HTTPS_REQUIRED'));
  await assert.rejects(discoverRelease(pin(), { fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/release' } }) }), code('UNAPPROVED_DOWNLOAD_HOST'));
});
test('default stage dry-run neither fetches nor creates a directory', async t => {
  const root = path.join(await withRoot(t), 'must-not-exist'); let calls = 0;
  const result = await stageRelease(await discovery(), { root, fetchImpl: async () => { calls++; throw new Error('no network'); } });
  assert.equal(result.status, 'dry_run'); assert.equal(calls, 0); await assert.rejects(fs.lstat(root), { code: 'ENOENT' });
});
test('stage pins unchanged raw binary, fsyncs and writes a matching manifest', async t => {
  const x = await stage(t); const m = await loadManifest(x.root, x.id);
  assert.equal(m.state, 'candidate_verified'); assert.equal(m.revision, 2); assert.equal(m.production_promoted, false);
  assert.equal(sha256(await fs.readFile(path.join(x.root, x.id, 'sub2api'))), pin().sha256);
  assert.deepEqual((await fs.readdir(x.root)).sort(), [x.id]);
});
test('stage digest mismatch cleans temporary and lock files and publishes no manifest', async t => {
  const root = await withRoot(t); const corrupt = binary(); corrupt[100] = 99;
  await assert.rejects(stageRelease(await discovery(), { root, dryRun: false, fetchImpl: async () => new Response(corrupt) }), code('PINNED_DIGEST_MISMATCH'));
  assert.deepEqual(await fs.readdir(root), []);
});
test('stage transport failure cleans temporary and lock files', async t => {
  const root = await withRoot(t); await assert.rejects(stageRelease(await discovery(), { root, dryRun: false, fetchImpl: async () => { throw new Error('fixture network failure'); } }), /fixture network failure/); assert.deepEqual(await fs.readdir(root), []);
});
test('stage refuses non-ELF archive bytes even if their pinned hash matches', async t => {
  const root = await withRoot(t); const bytes = Buffer.alloc(128, 42); bytes.set([80, 75, 3, 4]); const p = pin({ sha256: sha256(bytes) });
  await assert.rejects(stageRelease(await discovery(p), { root, dryRun: false, fetchImpl: async () => new Response(bytes) }), code('RAW_ELF64_REQUIRED')); assert.deepEqual(await fs.readdir(root), []);
});
test('stage rejects wrong architecture and oversized stream, with cleanup', async t => {
  const root = await withRoot(t); const bytes = binary(); bytes.writeUInt16LE(183, 18); const p = pin({ sha256: sha256(bytes) });
  await assert.rejects(stageRelease(await discovery(p), { root, dryRun: false, fetchImpl: async () => new Response(bytes) }), code('BINARY_ARCH_MISMATCH'));
  await assert.rejects(stageRelease(await discovery(), { root, dryRun: false, fetchImpl: async () => new Response(Buffer.alloc(129)) }), code('DOWNLOAD_SIZE_MISMATCH')); assert.deepEqual(await fs.readdir(root), []);
});
test('same candidate stage is idempotent and refetch is forbidden', async t => {
  const x = await stage(t); const r = await stageRelease(x.d, { root: x.root, dryRun: false, fetchImpl: async () => { throw new Error('must not fetch'); } });
  assert.equal(r.status, 'already_staged'); assert.equal(r.manifest.revision, x.m.revision);
});
test('different tag with same digest is a different candidate identity', async () => {
  const p = pin({ tag: 'v0.0.1-fixture', asset_url: pin().asset_url.replace('v0.0.0-fixture', 'v0.0.1-fixture') }); assert.notEqual(candidateId(pin()), candidateId(p));
});
test('filesystem symlink stage root is rejected (native symlink privilege if available)', async t => {
  const parent = await withRoot(t); const target = path.join(parent, 'target'); const link = path.join(parent, 'link'); await fs.mkdir(target);
  try { await fs.symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir'); } catch (e) { if (e.code === 'EPERM') { t.skip('host does not grant symlink privilege'); return; } throw e; }
  await assert.rejects(stageRelease(await discovery(), { root: link, dryRun: false, fetchImpl: async () => new Response(binary()) }), code('UNSAFE_DIRECTORY_SYMLINK'));
});
test('existing exclusive controller lock is not stolen or auto-expired', async t => {
  const root = await withRoot(t); await fs.writeFile(path.join(root, '.controller-lock'), 'fixture-existing-operator');
  await assert.rejects(stageRelease(await discovery(), { root, dryRun: false }), code('RELEASE_LOCKED_MANUAL_REVIEW_NO_AUTO_STEAL'));
  assert.equal(await fs.readFile(path.join(root, '.controller-lock'), 'utf8'), 'fixture-existing-operator');
});
test('state-machine denies skips, missing stage and stale revision', async () => {
  const m = newManifest(await discovery(), NOW); assert.throws(() => step(m, 'approved'), code('TRANSITION_NOT_ALLOWED'));
  assert.throws(() => step(m, 'candidate_verified'), code('VERIFIED_STAGE_REQUIRED'));
  assert.throws(() => transitionManifest(m, 'blocked', { operationId: 'fixture', expectedRevision: 0, now: NOW }), code('STALE_MANIFEST_REVISION'));
});
test('valid preflight then approval needs complete evidence bound to candidate', async () => {
  let m = await stagedManifest(); const e = evidence(m); m = step(m, 'preflight_passed', e); m = step(m, 'approved', e); assert.equal(m.state, 'approved'); assert.equal(m.production_promoted, false);
  const bad = structuredClone(e); delete bad.backups.restore_test_ref;
  const preflight = step(await stagedManifest(), 'preflight_passed', e);
  assert.throws(() => step(preflight, 'approved', bad), code('BACKUP_EVIDENCE_INCOMPLETE'));
});
test('proof unknown, not_run, missing required check, billing gap and expired evidence all reject production', async () => {
  const m = await stagedManifest(); const e = evidence(m);
  for (const [mutate, expected] of [
    [r => { r.productionReady = false; }, 'COMPLIANCE_PRODUCTION_BLOCKED'],
    [r => { r.migration = 'unknown'; }, 'UNKNOWN_MIGRATION_MAINTENANCE_REQUIRED'],
    [r => { r.checks[0].status = 'not_run'; }, 'COMPLIANCE_CHECK_NOT_PROVEN'],
    [r => { r.checks.pop(); }, 'COMPLIANCE_REQUIRED_CHECK_MISSING'],
    [r => { r.billing_gaps = ['usage is best-effort']; }, 'BILLING_GAP_PRODUCTION_BLOCKED'],
    [r => { r.expires_at = NOW.toISOString(); }, 'COMPLIANCE_APPROVAL_EXPIRED_OR_MISSING'],
    [r => { r.tag = 'v-other'; }, 'COMPLIANCE_IDENTITY_MISMATCH'],
  ]) { const r = structuredClone(e.compliance); mutate(r); assert.throws(() => validateComplianceReport(r, m, NOW), code(expected)); }
});
test('approval rejects missing backups, disabled maintenance and a changed approval digest', async () => {
  let m = await stagedManifest(); const e = evidence(m); m = step(m, 'preflight_passed', e);
  for (const [change, expected] of [[x => { delete x.backups.restore_test_ref; }, 'BACKUP_EVIDENCE_INCOMPLETE'], [x => { x.maintenance.enabled = false; }, 'MAINTENANCE_NOT_PROVEN'], [x => { x.approval.compliance_sha256 = 'f'.repeat(64); }, 'APPROVAL_BINDING_MISMATCH'], [x => { x.compatibility.native_online_update_disabled = false; }, 'COMPATIBILITY_NOT_PROVEN']]) { const bad = structuredClone(e); change(bad); assert.throws(() => step(m, 'approved', bad), code(expected)); }
});
test('operation replay is idempotent only for identical state and fingerprint', async () => {
  const m = await stagedManifest(); const e = evidence(m); const r = step(m, 'preflight_passed', e, 'stable-id');
  assert.deepEqual(transitionManifest(r, 'preflight_passed', { operationId: 'stable-id', expectedRevision: m.revision, evidence: e, now: NOW }), r);
  const changed = structuredClone(e); changed.compliance.adapter_version = 'changed';
  assert.throws(() => transitionManifest(r, 'preflight_passed', { operationId: 'stable-id', expectedRevision: r.revision, evidence: changed, now: NOW }), code('OPERATION_REPLAY_CONFLICT'));
});
test('advance dry-run never changes persisted manifest', async t => {
  const x = await stage(t); const before = await fs.readFile(x.result.manifest_path, 'utf8');
  const r = await advanceCandidate({ root: x.root, id: x.id, to: 'preflight_passed', operationId: 'fixture', expectedRevision: x.m.revision, evidence: evidence(x.m), now: NOW }); assert.equal(r.status, 'dry_run'); assert.equal(await fs.readFile(x.result.manifest_path, 'utf8'), before);
});
test('full recorded state-machine requires runtime receipts and never attests auto promotion', async () => {
  let m = await stagedManifest(); const e = evidence(m);
  for (const to of ['preflight_passed', 'approved', 'quiescing', 'drained', 'backed_up', 'migrating']) m = step(m, to, e);
  assert.throws(() => step(m, 'canary_readonly', e), code('MANUAL_RUNTIME_RECEIPT_REQUIRED'));
  e.receipts = {};
  for (const to of ['canary_readonly', 'promoted', 'observing', 'completed']) { e.receipts[to] = { candidate_id: m.candidate_id, status: 'pass', evidence_ref: 'fixture-only/' + to, approved_by: 'fixture-runtime-operator' }; m = step(m, to, e); }
  assert.equal(m.state, 'completed'); assert.equal(m.production_promoted, false);
});
test('result_unknown forces review and rollback unknown keeps maintenance without DB restore', async () => {
  let m = await stagedManifest(); const e = evidence(m); for (const to of ['preflight_passed', 'approved', 'quiescing']) m = step(m, to, e);
  m = step(m, 'result_unknown'); assert.throws(() => step(m, 'quiescing', e, 'new-after-unknown'), code('TRANSITION_NOT_ALLOWED'));
  m = step(m, 'rollback_review'); const r = rollbackPlan(m, { compatibility: { migration: 'unknown' } }); assert.equal(r.keep_maintenance, true); assert.equal(r.database_restore_automated, false); assert.equal(r.status, 'maintenance_required');
});
test('apply requires exact approved manifest digest, matching evidence and explicit environment', async t => {
  const x = await approved(t); const base = { root: x.root, id: x.id, evidence: x.e, now: NOW, expectedManifestSha256: x.digest };
  await assert.rejects(promotionPlan({ ...base, expectedManifestSha256: 'f'.repeat(64) }), code('APPROVED_MANIFEST_DIGEST_REQUIRED'));
  await assert.rejects(promotionPlan({ ...base, apply: true }), code('EXPLICIT_OPERATOR_ENV_REQUIRED'));
  const r = await promotionPlan({ ...base, apply: true, env: { ANYGROK_RELEASE_APPLY: 'manual-operator-approved', ANYGROK_RELEASE_APPROVED_CANDIDATE: x.id } });
  assert.equal(r.execute, false); assert.equal(r.status, 'manual_operator_action_required'); assert.equal(r.production_promoted, false);
  for (const s of r.commands.filter(x => x.executable)) { assert.equal(s.executable, '/usr/bin/systemctl'); assert.ok(s.args.every(a => /^[a-z0-9.-]+$/.test(a))); }
  assert.equal((await loadManifest(x.root, x.id)).state, 'approved');
});
test('idempotent current release produces no service actions', async t => {
  const x = await approved(t); const current = { schema_version: 'anygrok.current-release.v1', artifact_sha256: x.m.candidate.sha256, tag: x.m.candidate.tag, source_commit: x.m.candidate.source_commit, evidence_ref: 'fixture-only/actual-pid-hash' };
  const r = await promotionPlan({ root: x.root, id: x.id, evidence: x.e, now: NOW, expectedManifestSha256: x.digest, current }); assert.equal(r.status, 'already_current_noop'); assert.deepEqual(r.commands, []);
});
test('staged bytes tamper is detected again before plan', async t => {
  const x = await approved(t); await fs.chmod(path.join(x.root, x.id, 'sub2api'), 0o600); const bytes = binary(); bytes[99] = 1; await fs.writeFile(path.join(x.root, x.id, 'sub2api'), bytes);
  await assert.rejects(promotionPlan({ root: x.root, id: x.id, evidence: x.e, now: NOW, expectedManifestSha256: x.digest }), code('STAGED_DIGEST_MISMATCH'));
});
test('CLI defaults discover to dry-run and refuses unapproved write without network', async t => {
  const root = await withRoot(t); const p = path.join(root, 'pin.json'); await fs.writeFile(p, JSON.stringify(pin())); let calls = 0; let result;
  const config = { env: {}, fetchImpl: async () => { calls++; throw new Error('network forbidden'); }, output: x => { result = x; } };
  assert.equal(await main(['discover', '--pin', p], config), 0); assert.equal(result.network, false); assert.equal(calls, 0);
  await assert.rejects(main(['discover', '--pin', p, '--write'], config), code('EXPLICIT_WRITE_ENV_REQUIRED')); assert.equal(calls, 0);
});

test('existing incomplete candidate is not overwritten or downloaded again', async t => {
  const root = await withRoot(t); const d = await discovery(); await fs.mkdir(path.join(root, d.candidate_id)); let requests = 0;
  await assert.rejects(stageRelease(d, { root, dryRun: false, fetchImpl: async () => { requests++; return new Response(binary()); } }), { code: 'ENOENT' });
  assert.equal(requests, 0); assert.deepEqual(await fs.readdir(path.join(root, d.candidate_id)), []);
});
test('candidate path traversal is rejected before filesystem access', async t => {
  const root = await withRoot(t); await assert.rejects(loadManifest(root, '../outside'), code('INVALID_CANDIDATE_ID'));
});
test('approved evidence cannot change during migration even with same approval', async () => {
  let m = await stagedManifest(); const e = evidence(m); for (const to of ['preflight_passed', 'approved']) m = step(m, to, e);
  const changed = structuredClone(e); changed.drain.evidence_ref = 'fixture-only/different-drain'; assert.throws(() => step(m, 'quiescing', changed), code('APPROVED_EVIDENCE_CHANGED'));
});
test('apply CLI returns explicit manual-action exit 3 and never mutates manifest', async t => {
  const x = await approved(t); const ev = path.join(x.root, 'operator-evidence.json'); await fs.writeFile(ev, JSON.stringify(x.e)); let result;
  const before = await fs.readFile(x.result.manifest_path, 'utf8');
  const exit = await main(['apply', '--root', x.root, '--candidate', x.id, '--evidence', ev, '--manifest-sha256', x.digest], { env: { ANYGROK_RELEASE_APPLY: 'manual-operator-approved', ANYGROK_RELEASE_APPROVED_CANDIDATE: x.id }, output: x => { result = x; } });
  assert.equal(exit, 3); assert.equal(result.execute, false); assert.equal(result.status, 'manual_operator_action_required'); assert.equal(await fs.readFile(x.result.manifest_path, 'utf8'), before);
});
test('boundary checker enforces import direction and cross-package/deep imports', () => {
  for (const source of ["import {x} from '@anygrok/sub2api-adapter';", "export {x} from '../../worker/src/main.js';", "const x=import('@anygrok/db');", "import '@anygrok/ui/src/internal';"]) assert.ok(inspectSource('apps/console/src/check.ts', source).length > 0);
  assert.deepEqual(inspectSource('apps/console/src/check.ts', "import {Amount} from '@anygrok/ui'; import {routes} from '@anygrok/contracts';"), []);
  assert.ok(inspectSource('packages/domain/src/check.ts', "import {store} from '@anygrok/db';").some(x => x.rule === 'IMPORT_DIRECTION'));
});
test('boundary checker rejects kernel tables, raw paths, SQL and virtualization command literals', () => {
  const cases = [["const p='/api/v1/admin/users';", 'NATIVE_PATH_OUTSIDE_ADAPTER'], ["const sql='SELECT balance FROM user_balances';", 'KERNEL_TABLE_ACCESS'], ["client.$queryRawUnsafe(query);", 'UNSAFE_DATABASE_SQL'], ["spawn('docker',['run','x']);", 'LOCAL_VIRTUALIZATION_COMMAND'], ["spawn('wsl.exe',['--exec','x']);", 'LOCAL_VIRTUALIZATION_COMMAND']];
  for (const [source, rule] of cases) assert.ok(inspectSource('apps/api/src/bad.ts', source).some(x => x.rule === rule), rule);
  assert.deepEqual(inspectSource('apps/api/src/bad.test.ts', cases.map(x => x[0]).join('\n')), []);
});
test('boundary checker secret reports never echo secret values and mocks are permitted', () => {
  const secret = 'not-a-real-sensitive-value'; const result = inspectSource('apps/api/src/bad.ts', "const client_secret='" + secret + "';"); assert.ok(result.some(x => x.rule === 'HARD_CODED_SECRET')); assert.equal(JSON.stringify(result).includes(secret), false);
  assert.deepEqual(inspectSource('packages/sub2api-adapter/src/mock.ts', "const apiKey='FAKE_MOCK_ADMIN_NOT_A_SECRET';"), []);
  assert.ok(inspectSource('deploy/env.production.example', 'DATABASE_URL=postgresql://user:secret@private/anygrok').some(x => x.rule === 'CONFIGURED_SECRET_IN_EXAMPLE'));
});
test('offline doctor only reports env presence and never opens real env credentials', async t => {
  const root = await withRoot(t); await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@10.34.9' })); await fs.writeFile(path.join(root, '.env'), 'THIS_FILE_MUST_NOT_BE_READ=private-canary');
  const report = await diagnose({ root, env: { SESSION_HMAC_KEY: 'private-canary', DATABASE_URL: 'private-db-canary' } }); const json = JSON.stringify(report);
  assert.equal(json.includes('private-canary'), false); assert.equal(json.includes('private-db-canary'), false); assert.equal(json.includes('THIS_FILE_MUST_NOT_BE_READ'), false); assert.equal(report.production_ready, false); assert.equal(report.network, false); assert.equal(report.service_actions, false);
  const presence = report.checks.find(x => x.id === 'native_environment'); assert.ok(presence.detail.present.includes('SESSION_HMAC_KEY')); assert.ok(presence.detail.missing.includes('SUB2API_BASE_URL'));
});

