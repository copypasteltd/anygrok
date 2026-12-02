import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, readdir, symlink } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { packageSource, selectSource, forbidden, verifyExtracted } from '../package-source.mjs';
import { REQUIRED_TESTS, declaredCases, safeRelative, testInventory } from './delivery-support.mjs';

const repository = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const python = process.env.PYTHON_EXECUTABLE || (process.platform === 'win32' ? 'python' : 'python3');
async function put(root, name, bytes) { const file = path.join(root, name); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, bytes); }
async function fixture(t) {
  const root = await mkdtemp(path.join(repository, 'releases', 'packaging-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const name of ['scripts/package-source.mjs', 'scripts/zip-source.py', 'scripts/tests/delivery-support.mjs', 'scripts/secret-content-scan.mjs', 'packages/domain/src/secret-content.ts']) await put(root, name, await readFile(path.join(repository, name)));
  await put(root, 'package.json', JSON.stringify({ name: 'anygrok', version: '0.5.13', type: 'module' }));
  await put(root, 'pnpm-lock.yaml', "lockfileVersion: '9.0'\n");
  await put(root, 'vitest.config.ts', "export default {test:{include:['tests/integration/**/*.test.ts']}};\n");
  await put(root, 'playwright.config.ts', "export default {testDir:'tests/e2e'};\n");
  for (const name of REQUIRED_TESTS) await put(root, name, name.includes('/e2e/') ? "import {test} from '@playwright/test'; test('synthetic browser declaration',()=>{});\n" : "import {it} from 'vitest'; it('synthetic unit declaration',()=>{});\n");
  await put(root, '.github/workflows/native-validation.yml', 'name: synthetic-local-fixture\n');
  await put(root, 'apps/api/src/main.ts', 'export const synthetic = true;\n');
  await put(root, 'releases/package-validation.json', '{"status":"STALE_PASS"}');
  return root;
}
function runPython(root, manifest) { return spawnSync(python, [path.join(repository, 'scripts/zip-source.py'), manifest, '--node', process.execPath], { cwd: root, encoding: 'utf8' }); }

await mkdir(path.join(repository, 'releases'), { recursive: true });
test('source policy excludes runtime, reviewtmp, secrets, builds, artifacts and old archives', () => {
  for (const name of ['docs/reviewtmp/out.json', 'docs/.reviewtmp/out.json', 'apps/api/runtime/a.json', 'apps/api/.runtime/a.json', 'packages/db/build/a.js', 'docs/artifacts/report.json', 'releases/old.json', 'docs/old.zip', 'scripts/secrets.json', 'scripts/credentials.txt', 'apps/api/.env', 'packages/db/dist/a.js']) assert.equal(forbidden(name), true, name);
  assert.equal(forbidden('docs/releases/CHANGELOG.md'), false);assert.equal(forbidden('docs/media/screenshots/app.png'),false);
  assert.equal(forbidden('tests/integration/api.test.ts'), false); assert.equal(forbidden('.env.example'), false);
});
test('unsafe member paths are rejected including Windows aliases and path normalization', () => {
  for (const name of ['../x', '/x', 'a/../b', 'a//b', 'a/./b', 'C:/x', 'a\\b', 'a/NUL.txt', 'a/file.', 'a/file ']) assert.throws(() => safeRelative(name));
});
test('AST inventory counts aliased tests but not comments, strings, or describe blocks', () => {
  assert.equal(declaredCases('x.test.ts', "import {it as check, describe} from 'vitest'; // it('fake',()=>{});\nconst text=\"test('fake')\"; describe('suite',()=>{check('one',()=>{}); check.skip('two',()=>{});});"), 2);
  assert.throws(() => declaredCases('x.test.ts', "import {it} from 'vitest'; it('broken', ()=> {"), /syntax/);
});
test('selected root tests and CI are mandatory, and source symlinks cannot leak targets', async t => {
  const root = await fixture(t);
  await put(root, 'docs/reviewtmp/private.txt', 'synthetic');
  await put(root, 'outside-source.txt', 'synthetic outside selection');
  await symlink(path.join(root, 'outside-source.txt'), path.join(root, 'docs', 'symlink.txt'));
  const selection = await selectSource(root);
  for (const required of REQUIRED_TESTS) assert.ok(selection.files.includes(required));
  assert.ok(selection.files.includes('.github/workflows/native-validation.yml'));
  assert.ok(!selection.files.includes('docs/symlink.txt'));
  assert.ok(!selection.files.some(name => name.includes('reviewtmp')));
  await rm(path.join(root, REQUIRED_TESTS[0]));
  await assert.rejects(selectSource(root), /Required source member missing/);
});
test('new archive reads package version, verifies exact set and clean extracted AST inventory', async t => {
  const root = await fixture(t);
  const first = await packageSource(root, { ...process.env, PYTHON_EXECUTABLE: python });
  assert.equal(first.version, '0.5.13'); assert.equal(first.archive, 'AnyGrok-source-v0.5.13.zip');
  assert.equal(first.crc, 'PASS'); assert.equal(first.cleanExtraction.status, 'PASS');
  assert.equal(first.testInventory.fileCount, 3); assert.equal(first.testInventory.declaredCases, 3);
  assert.equal(first.cleanExtraction.testExecution.startsWith('NOT_RUN'), true);
  const second = await packageSource(root, { ...process.env, PYTHON_EXECUTABLE: python });
  assert.equal(second.sha256, first.sha256);
  const inventory = await testInventory(root, (await selectSource(root)).files);
  assert.deepEqual(second.testInventory, inventory);
});
test('failure removes stale PASS and cannot replace a previously verified archive', async t => {
  const root = await fixture(t);
  const first = await packageSource(root, { ...process.env, PYTHON_EXECUTABLE: python });
  const before = await readFile(path.join(root, 'releases', first.archive));
  await put(root, 'apps/api/src/leak.ts', 'export const synthetic = "-----BEGIN ' + 'PRIVATE KEY-----";\n');
  await assert.rejects(packageSource(root, { ...process.env, PYTHON_EXECUTABLE: python }), /Credential-pattern/);
  await assert.rejects(readFile(path.join(root, 'releases/package-validation.json')), { code: 'ENOENT' });
  assert.deepEqual(await readFile(path.join(root, 'releases', first.archive)), before);
  assert.ok(!(await readdir(path.join(root, 'releases'))).some(name => name.endsWith('.partial')));
});
test('missing Python is actionable and removes stale validation without claiming success', async t => {
  const root = await fixture(t);
  await assert.rejects(packageSource(root, { ...process.env, PYTHON_EXECUTABLE: path.join(root, 'missing-python') }), /Python 3 is required/);
  await assert.rejects(readFile(path.join(root, 'releases/package-validation.json')), { code: 'ENOENT' });
});
test('Python independently rejects traversal, duplicate/case-colliding paths, digest drift and false test totals', async t => {
  const root = await fixture(t);
  await packageSource(root, { ...process.env, PYTHON_EXECUTABLE: python });
  const good = JSON.parse(await readFile(path.join(root, 'releases/source-manifest.json'), 'utf8'));
  const existing = await readFile(path.join(root, 'releases/AnyGrok-source-v0.5.13.zip'));
  for (const mutation of [m => m.files.push({ ...m.files[0], path: '../escape' }), m => m.files.push(m.files[0]), m => m.files.push({ ...m.files[0], path: m.files[0].path.toUpperCase() }), m => m.files[0].sha256 = '0'.repeat(64), m => m.testInventory.declaredCases++, m => m.testInventory.suites[0].declaredCases++, m => { m.testInventory.suites[0].declaredCases++; m.testInventory.declaredCases++; }, m => m.testInventory.suites[0].runner = 'pretend-runner']) {
    const changed = structuredClone(good); mutation(changed);
    const manifest = path.join(root, 'candidate.json'); await writeFile(manifest, JSON.stringify(changed));
    const result = runPython(root, manifest);
    assert.notEqual(result.status, 0, result.stderr);
    await assert.rejects(readFile(path.join(root, 'releases/package-validation.json')), { code: 'ENOENT' });
    assert.deepEqual(await readFile(path.join(root, 'releases/AnyGrok-source-v0.5.13.zip')), existing);
  }
});
test('clean extraction verification rejects added source files and changed declarations', async t => {
  const root = await fixture(t);
  await packageSource(root, { ...process.env, PYTHON_EXECUTABLE: python });
  await put(root, 'apps/api/src/extra.ts', 'export const extra = true;\n');
  await assert.rejects(verifyExtracted(root), /exact set/);
  await rm(path.join(root, 'apps/api/src/extra.ts'));
  await put(root, REQUIRED_TESTS[0], "import {it} from 'vitest'; it('extra',()=>{}); it('tampered',()=>{});\n");
  await assert.rejects(verifyExtracted(root), /hash\/size/);
});
