import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PNPM_PIN, archiveEntries, validateMetadata, verifyPnpmDistribution, checkVersion, expectedPnpm } from '../bootstrap.mjs';
import { resolvePnpm } from '../pnpm.mjs';
import { parseLock, verifyLock, supplyChain, sourceConstraints, checkBundles } from '../verify-lock.mjs';
import { commands, managedServiceConfig } from './ci-gate.mjs';

const root = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
async function fixture(t) { const dir = await mkdtemp(path.join(root, 'releases', 'toolchain-test-')); t.after(() => rm(dir, { recursive: true, force: true })); await mkdir(path.join(dir, 'apps')); await mkdir(path.join(dir, 'packages')); return dir; }
async function put(dir, name, bytes) { const file = path.join(dir, name); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, bytes); }
function tar(files) {
  const parts = [];
  for (const [name, data] of Object.entries(files)) {
    const bytes = Buffer.from(data), header = Buffer.alloc(512);
    header.write(name, 0); header.write('0000644\0', 100); header.write('0000000\0', 108); header.write('0000000\0', 116); header.write(bytes.length.toString(8).padStart(11, '0') + '\0', 124); header.write('00000000000\0', 136); header.fill(32, 148, 156); header.write('0', 156); header.write('ustar\0', 257); header.write('00', 263);
    const sum = header.reduce((total, byte) => total + byte, 0); header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    parts.push(header, bytes, Buffer.alloc((512 - bytes.length % 512) % 512));
  }
  const bytes = gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]));
  return { bytes, pin: { ...PNPM_PIN, integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64') } };
}
function canonicalTool() { return tar({ 'package/package.json': JSON.stringify({ name: 'pnpm', version: PNPM_PIN.version, type: 'commonjs' }), 'package/bin/pnpm.cjs': "console.log('10.34.9');\n", 'package/dist/worker.js': 'module.exports = {};\n' }); }
const integrity = 'sha512-' + Buffer.alloc(64, 1).toString('base64');
function lock(name = 'fixture-dep', version = '1.2.3') { return "lockfileVersion: '9.0'\nimporters:\n  .:\n    devDependencies:\n      " + name + ':\n        specifier: ' + version + '\n        version: ' + version + '\npackages:\n  ' + name + '@' + version + ':\n    resolution: {integrity: ' + integrity + '}\nsnapshots:\n  ' + name + '@' + version + ': {}\n'; }
await mkdir(path.join(root, 'releases'), { recursive: true });

test('reviewed metadata requires exact version, fixed host, tarball path and sha512 SRI', () => {
  const good = { name: 'pnpm', version: PNPM_PIN.version, dist: { tarball: PNPM_PIN.tarball, integrity: PNPM_PIN.integrity } };
  assert.doesNotThrow(() => validateMetadata(good));
  for (const changed of [{ ...good, version: '10.34.8' }, { ...good, name: 'other' }, { ...good, dist: { ...good.dist, tarball: 'https://evil.example/pnpm.tgz' } }, { ...good, dist: { ...good.dist, integrity: integrity } }]) assert.throws(() => validateMetadata(changed), /differs/);
});
test('pnpm archive corruption, wrong metadata and unsafe tar paths are rejected before execution', () => {
  const good = canonicalTool(); assert.equal(archiveEntries(good.bytes, good.pin).size, 3);
  assert.throws(() => archiveEntries(Buffer.from('not an archive'), good.pin), /SRI/);
  const traversal = tar({ 'package/../escape': 'x' }); assert.throws(() => archiveEntries(traversal.bytes, traversal.pin), /Unsafe/);
  const wrong = tar({ 'package/package.json': '{"name":"pnpm","version":"0.0.0","type":"commonjs"}', 'package/bin/pnpm.cjs': 'x' }); assert.throws(() => archiveEntries(wrong.bytes, wrong.pin), /metadata/);
});
test('existing pnpm must match every canonical archive member; no package rewrite or silent repair', async t => {
  const dir = await fixture(t), good = canonicalTool();
  for (const [name, bytes] of archiveEntries(good.bytes, good.pin)) await put(dir, name, bytes);
  assert.equal((await verifyPnpmDistribution(dir, good.bytes, good.pin)).files, 3);
  const original = await readFile(path.join(dir, 'package.json'));
  await put(dir, 'package.json', '{"name":"pnpm-project-tool","version":"10.34.9","type":"commonjs"}');
  await assert.rejects(verifyPnpmDistribution(dir, good.bytes, good.pin), /Noncanonical/);
  assert.match((await readFile(path.join(dir, 'package.json'))).toString(), /pnpm-project-tool/);
  await put(dir, 'package.json', original); await put(dir, 'extra.js', 'malicious synthetic');
  await assert.rejects(verifyPnpmDistribution(dir, good.bytes, good.pin), /Additional/);
});
test('wrong pnpm version, failed version subprocess and missing status all fail closed', () => {
  for (const result of [{ status: 0, stdout: '10.34.8' }, { status: 1, stdout: '10.34.9' }, { stdout: '10.34.9' }, { status: null, stdout: '10.34.9' }, { status: 0, stdout: '10.34.9', error: new Error('failed') }]) assert.throws(() => checkVersion(result));
  assert.doesNotThrow(() => checkVersion({ status: 0, stdout: '10.34.9\n' }));
});
test('unreviewed packageManager and arbitrary PATH launcher are rejected without running it', async t => {
  const dir = await fixture(t); await put(dir, 'package.json', '{"packageManager":"pnpm@10.35.0"}');
  await assert.rejects(expectedPnpm(dir), /reviewed exact/);
  await put(dir, 'package.json', '{"packageManager":"pnpm@10.34.9"}');
  const launcher = path.join(dir, 'fake-pnpm.cmd'); await put(dir, 'fake-pnpm.cmd', 'this is not executed');
  await assert.rejects(resolvePnpm(dir, { PATH: '', PNPM_EXECUTABLE: launcher }), /cannot be tied/);
});
test('lock parser rejects unsupported formats, missing integrity and unreviewed dependency sources', () => {
  assert.equal(parseLock(lock()).packages.length, 1);
  for (const changed of [lock().replace('9.0', '8.0'), lock().replace(integrity, 'invalid'), lock().replace('resolution: {integrity: ' + integrity + '}', 'resolution: {tarball: https://evil.example/pkg.tgz}'), lock().replace('fixture-dep@1.2.3:', 'fixture-dep@latest:')]) assert.throws(() => parseLock(changed));
});
test('manifest/lock drift and floating versions fail without changing manifests or lock', async t => {
  const dir = await fixture(t); await put(dir, 'package.json', JSON.stringify({ name: 'anygrok', version: '0.5.0', packageManager: 'pnpm@10.34.9', devDependencies: { 'fixture-dep': '1.2.3' } })); await put(dir, 'pnpm-lock.yaml', lock());
  assert.equal((await verifyLock(dir)).status, 'PASS');
  const before = await readFile(path.join(dir, 'pnpm-lock.yaml'));
  await put(dir, 'package.json', JSON.stringify({ name: 'anygrok', version: '0.5.0', packageManager: 'pnpm@10.34.9', devDependencies: { 'fixture-dep': '^1.2.3' } }));
  const bad = await verifyLock(dir); assert.equal(bad.status, 'FAIL'); assert.deepEqual(bad.findings.map(item => item.rule), ['FLOATING_DEPENDENCY', 'MANIFEST_LOCK_DRIFT']);
  assert.deepEqual(await readFile(path.join(dir, 'pnpm-lock.yaml')), before);
  await assert.rejects(supplyChain(dir, path.join(dir, 'report')), /prevents SBOM/);
});
test('SPDX/CycloneDX and local-license inventory are deterministic and CVE status remains NOT_RUN', async t => {
  const dir = await fixture(t); await put(dir, 'package.json', JSON.stringify({ name: 'anygrok', version: '0.5.0', packageManager: 'pnpm@10.34.9', devDependencies: { 'fixture-dep': '1.2.3' } })); await put(dir, 'pnpm-lock.yaml', lock());
  await put(dir, 'node_modules/.pnpm/fixture-dep@1.2.3/node_modules/fixture-dep/package.json', '{"name":"fixture-dep","version":"1.2.3","license":"MIT"}');
  const out = path.join(dir, 'reports'); const first = await supplyChain(dir, out); assert.equal(first.missingMetadata, 0); assert.equal(first.vulnerabilityReview, 'NOT_RUN');
  const names = ['sbom.spdx.json', 'sbom.cyclonedx.json', 'dependency-licenses.json', 'supply-chain-status.json']; const hashes = await Promise.all(names.map(async name => sha256(await readFile(path.join(out, name)))));
  await supplyChain(dir, out); assert.deepEqual(await Promise.all(names.map(async name => sha256(await readFile(path.join(out, name))))), hashes);
  const spdx = JSON.parse(await readFile(path.join(out, names[0]))); const cdx = JSON.parse(await readFile(path.join(out, names[1]))); const licenses = JSON.parse(await readFile(path.join(out, names[2])));
  assert.equal(spdx.spdxVersion, 'SPDX-2.3'); assert.equal(cdx.bomFormat, 'CycloneDX'); assert.equal(cdx.components[0].hashes[0].content.length, 128); assert.equal(licenses.packages[0].license, 'MIT');
  await rm(path.join(dir, 'node_modules'), { recursive: true }); const missing = await supplyChain(dir, out); assert.equal(missing.missingMetadata, 1);
});
test('read-only AST/source constraints catch syntax, eval and forbidden imports but are not full ESLint', () => {
  assert.ok(sourceConstraints('apps/console/src/bad.ts', "import p from 'pg'; eval('1'); const x = ;").some(item => item.rule === 'FRONTEND_SERVER_DEPENDENCY'));
  assert.ok(sourceConstraints('apps/console/src/bad.ts', "eval('1');").some(item => item.rule === 'EVAL_DENIED'));
  assert.ok(sourceConstraints('apps/api/src/bad.ts', 'const x = ;').some(item => item.rule === 'SOURCE_SYNTAX'));
  assert.deepEqual(sourceConstraints('packages/contracts/src/clean.ts', 'export const x = 1;\n'), []);
});
test('bundle scan requires built outputs and catches raw/base64/hex synthetic canary', async t => {
  const dir = await fixture(t), canary = 'synthetic-only-bundle-canary-123456';
  await assert.rejects(checkBundles(dir, canary));
  for (const base of ['apps/site/dist', 'apps/console/dist', 'apps/console/dist-ops']) await put(dir, base + '/index.html', 'safe synthetic output');
  assert.equal((await checkBundles(dir, canary)).status, 'PASS');
  for (const value of [canary, Buffer.from(canary).toString('base64'), Buffer.from(canary).toString('hex')]) { await put(dir, 'apps/site/dist/leak.js', value); assert.equal((await checkBundles(dir, canary)).status, 'FAIL'); }
});
test('native CI gates are separate, single-worker, never install or auto-start virtualization', () => {
  for (const name of ['typecheck', 'unit', 'build', 'boundaries', 'release', 'storage', 'contract', 'evidence', 'packaging']) {
    const planned = commands(name); assert.ok(planned.length); assert.ok(!JSON.stringify(planned).match(/(?:docker|wsl|install|audit --)/i));
    for (const command of planned.filter(args => args[0].includes('vitest'))) assert.ok(command.includes('--maxWorkers=1'));
  }
  assert.throws(() => commands('unknown'));
});
test('managed storage requires approval reference and remote verify-full TLS, not local service fallback', () => {
  const approved = { ANYGROK_CI_MANAGED_APPROVED: '1', ANYGROK_CI_APPROVAL_REF: 'synthetic-ref', ANYGROK_TEST_DATABASE_URL: 'postgresql://synthetic.example/test?sslmode=verify-full' };
  assert.equal(managedServiceConfig(approved).ANYGROK_RUN_POSTGRES_TESTS, '1');
  for (const env of [{}, { ...approved, ANYGROK_CI_MANAGED_APPROVED: '0' }, { ...approved, ANYGROK_CI_APPROVAL_REF: '' }, { ...approved, ANYGROK_TEST_DATABASE_URL: 'postgresql://127.0.0.1/test?sslmode=verify-full' }, { ...approved, ANYGROK_TEST_DATABASE_URL: 'postgresql://synthetic.example/test?sslmode=require' }]) assert.throws(() => managedServiceConfig(env));
});
