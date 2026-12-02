import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLock } from '../verify-lock.mjs';
import { validateRegistryMetadata, registryUrl, collectRegistryMetadata, parseLockGraph, loadVerifiedMetadata, safeUrl, sanitizeText, readEvidence } from '../dependency-provenance.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const scratch = path.join(root, 'docs/remediation/continue-2026-12-03/dependency-provenance/test-scratch');
const sha256 = value => createHash('sha256').update(value).digest('hex');
const integrity = 'sha512-' + Buffer.alloc(64, 1).toString('base64');
const item = (name = 'fixture-dep', version = '1.2.3') => ({ id: name + '@' + version, name, version, integrity });
const meta = (value = item()) => ({ name: value.name, version: value.version, license: 'MIT', repository: { type: 'git', url: 'git+https://github.com/fixture/repository.git' }, dist: { integrity: value.integrity, tarball: 'https://registry.npmjs.org/' + value.name + '/-/' + value.name.split('/').at(-1) + '-' + value.version + '.tgz' } });
const lock = () => "lockfileVersion: '9.0'\nimporters:\n  .:\n    devDependencies:\n      fixture-dep:\n        specifier: 1.2.3\n        version: 1.2.3\npackages:\n  fixture-dep@1.2.3:\n    resolution: {integrity: " + integrity + "}\n  '@fixture/transitive@2.0.0':\n    resolution: {integrity: " + integrity + "}\nsnapshots:\n  fixture-dep@1.2.3:\n    dependencies:\n      '@fixture/transitive': 2.0.0\n  '@fixture/transitive@2.0.0': {}\n";
async function fixture(t) { await mkdir(scratch, { recursive: true }); const dir = await mkdtemp(path.join(scratch, 'case-')); t.after(() => rm(dir, { recursive: true, force: true })); return dir; }
function response(data, status = 200) { return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', date: 'Wed, 02 Dec 2026 22:00:00 GMT' } }); }

test('actual lock parser plus graph retain exact package/version/integrity and direct/transitive edges', () => {
  const parsed = parseLock(lock());
  assert.equal(parsed.packages.length, 2); assert.equal(parsed.packages.find(row => row.name === 'fixture-dep').integrity, integrity);
  const graph = parseLockGraph(lock(), parsed); assert.equal(graph.nodes.length, 2);
  assert.equal(graph.edges[0].toPackage, '@fixture/transitive@2.0.0');
  assert.equal(graph.directByPackage.get('fixture-dep@1.2.3')[0].kind, 'devDependencies');
  assert.equal(graph.directByPackage.has('@fixture/transitive@2.0.0'), false); assert.deepEqual(graph.unresolved, []);
  for (const bad of [lock().replace('9.0', '8.0'), lock().replace('resolution: {integrity: ' + integrity + '}', 'resolution: {tarball: https://example.invalid/file.tgz}'), lock().replace('fixture-dep@1.2.3:', 'fixture-dep@latest:')]) assert.throws(() => parseLock(bad));
  assert.throws(() => parseLockGraph(lock().replace("  '@fixture/transitive@2.0.0': {}", "  '@fixture/other@2.0.0': {}")), /Snapshot identity/);
});

test('registry accepts only exact scoped/unscoped identity, canonical resolved tarball and lock SRI', () => {
  for (const value of [item(), item('@fixture/scoped', '2.0.0-beta.1')]) {
    assert.equal(validateRegistryMetadata(meta(value), value).license, 'MIT');
    assert.ok(registryUrl(value).startsWith('https://registry.npmjs.org/'));
    for (const invalid of [{ ...meta(value), name: 'other' }, { ...meta(value), version: '99.0.0' }, { ...meta(value), dist: { ...meta(value).dist, integrity: 'sha512-' + Buffer.alloc(64, 2).toString('base64') } }, { ...meta(value), dist: { ...meta(value).dist, tarball: 'https://example.invalid/replaced.tgz' } }, { ...meta(value), dist: { ...meta(value).dist, tarball: meta(value).dist.tarball + '?token=fixture-only' } }]) assert.throws(() => validateRegistryMetadata(invalid, value), /mismatch/);
  }
  const undeclared = meta(); delete undeclared.license; assert.equal(validateRegistryMetadata(undeclared, item()).license, null);
});

test('restart reuses good evidence and retries only failed registry records', async t => {
  const dir = await fixture(t), a = item('fixture-a'), b = item('fixture-b'); const firstCalls = [];
  const first = await collectRegistryMetadata([a, b], { evidenceDir: dir, fetchImpl: async url => { firstCalls.push(url); return url === registryUrl(b) ? response({}, 503) : response(meta(a)); } });
  assert.equal(firstCalls.length, 2); assert.equal(first[0].status, 'VERIFIED'); assert.equal(first[1].status, 'UNKNOWN_FETCH_OR_VALIDATION_FAILED');
  const preserved = await readFile(path.join(dir, first[0].evidence.file)), nextCalls = [];
  const next = await collectRegistryMetadata([a, b], { evidenceDir: dir, fetchImpl: async url => { nextCalls.push(url); return response(meta(b)); } });
  assert.deepEqual(nextCalls, [registryUrl(b)]); assert.equal(next[0].cache, 'REUSED_VALIDATED'); assert.equal(next[1].status, 'VERIFIED');
  assert.deepEqual(await readFile(path.join(dir, first[0].evidence.file)), preserved);
});

test('restart rejects corrupt or digest-valid wrong-identity evidence and preserves other good records', async t => {
  const dir = await fixture(t), a = item('fixture-a'), b = item('fixture-b');
  const first = await collectRegistryMetadata([a, b], { evidenceDir: dir, fetchImpl: async url => response(meta(url === registryUrl(a) ? a : b)) });
  const old = await readFile(path.join(dir, first[0].evidence.file));
  await writeFile(path.join(dir, first[0].evidence.file), Buffer.concat([old, Buffer.from(' ')]));
  const calls = [], next = await collectRegistryMetadata([a, b], { evidenceDir: dir, fetchImpl: async url => { calls.push(url); return response(meta(a)); } });
  assert.deepEqual(calls, [registryUrl(a)]); assert.equal(next[1].cache, 'REUSED_VALIDATED'); assert.equal(next[0].cache, 'REPLACED_BAD_REFERENCE_ONLY');
  assert.equal(next[0].cacheFailure.message, 'Evidence digest mismatch');
  await assert.rejects(readEvidence(dir, first[0].evidence), /digest mismatch/);
  const index = JSON.parse(await readFile(path.join(dir, 'registry-cache.json'))), key = sha256(a.id + '\n' + a.integrity);
  index.records[key].evidence = next[1].evidence; await writeFile(path.join(dir, 'registry-cache.json'), JSON.stringify(index));
  const repairedCalls = []; await collectRegistryMetadata([a, b], { evidenceDir: dir, fetchImpl: async url => { repairedCalls.push(url); return response(meta(a)); } });
  assert.deepEqual(repairedCalls, [registryUrl(a)]);
});

test('SBOM hook is offline, exact-lock-bound and never creates installed metadata', async t => {
  const dir = await fixture(t); await writeFile(path.join(dir, 'pnpm-lock.yaml'), lock());
  const packages = parseLock(lock()).packages, records = await collectRegistryMetadata(packages, { evidenceDir: path.join(dir, 'evidence-root'), fetchImpl: async url => response(meta(packages.find(value => registryUrl(value) === url))) });
  await writeFile(path.join(dir, 'evidence-root/registry-index.json'), JSON.stringify({ generatedAt: new Date().toISOString(), lockSha256: sha256(lock()), packages: records }));
  const loaded = await loadVerifiedMetadata(dir, path.join(dir, 'evidence-root'));
  assert.equal(loaded.metadata.size, 2); assert.equal(loaded.metadata.get('fixture-dep@1.2.3').license, 'MIT'); assert.deepEqual(loaded.missingMetadata, []);
  await assert.rejects(readFile(path.join(dir, 'node_modules/.pnpm/fixture-dep@1.2.3/node_modules/fixture-dep/package.json')), { code: 'ENOENT' });
  await writeFile(path.join(dir, 'pnpm-lock.yaml'), lock() + '\n');
  const stale = await loadVerifiedMetadata(dir, path.join(dir, 'evidence-root')); assert.equal(stale.metadata.size, 0); assert.equal(stale.missingMetadata.length, 2); assert.equal(stale.status, 'UNKNOWN_MISSING_OR_STALE_INDEX');
});

test('bounded concurrency and sanitized metadata failures leave rejected records unknown', async t => {
  const dir = await fixture(t), packages = Array.from({ length: 12 }, (_, index) => item('fixture-' + index)); let active = 0, peak = 0;
  const records = await collectRegistryMetadata(packages, { evidenceDir: dir, concurrency: 6, fetchImpl: async (url, options) => {
    active++; peak = Math.max(peak, active); assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error'); assert.equal(options.headers.authorization, undefined);
    await new Promise(resolve => setImmediate(resolve)); active--;
    const value = packages.find(entry => registryUrl(entry) === url); if (value === packages[0]) throw new Error('failed https://user:fixture-pass@example.invalid/path?token=fixture-token#fragment');
    return response(meta(value));
  } });
  assert.equal(peak, 6); assert.equal(records[0].metadata, undefined); assert.equal(records.filter(record => record.status === 'VERIFIED').length, 11);
  assert.equal(records[0].error.message, 'failed https://example.invalid/path');
  assert.equal(safeUrl('https://user:fixture-pass@example.invalid/path?x=1'), 'https://example.invalid/path');
  assert.equal(sanitizeText('token=SYNTHETIC_ONLY_NOT_VALID_REDACTION_TEST'), '[CREDENTIAL_REDACTED]');
  await assert.rejects(collectRegistryMetadata([], { evidenceDir: dir, concurrency: 9 }), /Concurrency/);
});

test('offline cache absence remains unknown without invoking request function', async t => {
  const dir = await fixture(t); let calls = 0;
  const records = await collectRegistryMetadata([item()], { evidenceDir: dir, offline: true, fetchImpl: async () => { calls++; throw new Error('must not execute'); } });
  assert.equal(calls, 0); assert.equal(records[0].status, 'UNKNOWN_OFFLINE_NO_VALID_EVIDENCE'); assert.equal(records[0].metadata, undefined);
});

test('integrity-rejected evidence exposes no license and only the rejected record is resumed', async t => {
  const dir = await fixture(t), a = item('fixture-a'), b = item('fixture-b');
  const records = await collectRegistryMetadata([a, b], { evidenceDir: dir, fetchImpl: async url => { const value = url === registryUrl(a) ? a : b; const record = meta(value); if (value === a) record.dist.integrity = 'sha512-' + Buffer.alloc(64, 3).toString('base64'); return response(record); } });
  assert.equal(records[0].status, 'UNKNOWN_FETCH_OR_VALIDATION_FAILED'); assert.equal(records[0].metadata, undefined); assert.equal(records[0].evidence, undefined); assert.match(records[0].error.message, /integrity mismatch/);
  const calls = []; const resumed = await collectRegistryMetadata([a, b], { evidenceDir: dir, fetchImpl: async url => { calls.push(url); return response(meta(a)); } });
  assert.deepEqual(calls, [registryUrl(a)]); assert.equal(resumed[1].cache, 'REUSED_VALIDATED'); assert.equal(resumed[0].status, 'VERIFIED');
});
