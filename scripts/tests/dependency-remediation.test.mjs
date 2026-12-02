import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runProvenance } from '../dependency-provenance.mjs';
import { commands } from './ci-gate.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(root, 'package.json'));
const db = createRequire(path.join(root, 'packages/db/package.json'));
const prisma = createRequire(db.resolve('prisma/package.json'));
const configEntry = prisma.resolve('@prisma/config');
const configRequire = createRequire(configEntry);
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));
const importFromConfig = async name => {
 const entry = configRequire.resolve(name);
 if (name !== 'deepmerge-ts') return import(pathToFileURL(entry).href);
 const pkgRoot = path.resolve(path.dirname(entry), '..');
 const pkg = await readJson(path.join(pkgRoot, 'package.json'));
 return import(pathToFileURL(path.resolve(pkgRoot, pkg.exports.import)).href);
};
async function fixture(body, check) {
 const parent = path.join(root, 'docs/remediation/continue-2026-12-03/dependency-remediation/.scratch');
 await mkdir(parent, { recursive: true });
 const dir = await mkdtemp(path.join(parent, 'config-'));
 try {
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ private: true }));
  await writeFile(path.join(dir, 'prisma.config.cjs'), 'module.exports = ' + JSON.stringify(body));
  await check(dir);
 } finally { await rm(dir, { recursive: true, force: true }); }
}
test('exact patched toolchain pins, Prisma 6 and bounded CLI remain aligned', async () => {
 const pkg = await readJson(path.join(root, 'package.json'));
 assert.equal(pkg.devDependencies.vitest, '4.1.12');
 assert.equal(pkg.devDependencies['@vitest/coverage-v8'], '4.1.12');
 assert.equal(require('vitest/package.json').version, '4.1.12');
 assert.equal(require('@vitest/coverage-v8/package.json').version, '4.1.12');
 assert.equal(require('vite/package.json').version, '7.3.8');
 assert.equal(db('prisma/package.json').version, '6.19.3');
 assert.equal(db('@prisma/client/package.json').version, '6.19.3');
 assert.equal(configRequire('effect/package.json').version, '3.22.1');
 const mergeEntry = configRequire.resolve('deepmerge-ts');
 assert.equal((await readJson(path.join(path.dirname(mergeEntry), '../package.json'))).version, '8.0.0');
 assert.deepEqual(pkg.pnpm.overrides, { '@prisma/config@6.19.3>effect': '3.22.1', '@prisma/config@6.19.3>deepmerge-ts': '8.0.0' });
 assert.equal(pkg.scripts.test, 'vitest run --maxWorkers=1');
 assert.ok(commands('unit')[0].includes('--maxWorkers=1'));
 assert.ok(!commands('unit')[0].some(arg => arg.startsWith('--minWorkers')));
});
test('Prisma-resolved deepmerge named export preserves normal nested merges without mutation', async () => {
 const { deepmerge } = await importFromConfig('deepmerge-ts');
 assert.equal(typeof deepmerge, 'function');
 const left = { migrations: { path: 'migrations' }, flags: ['a'] };
 const right = { migrations: { seed: 'synthetic-never-run' }, flags: ['b'] };
 assert.deepEqual(deepmerge(left, right), { migrations: { path: 'migrations', seed: 'synthetic-never-run' }, flags: ['a', 'b'] });
 assert.deepEqual(left, { migrations: { path: 'migrations' }, flags: ['a'] });
});
test('patched deepmerge and deepmergeInto handle recursive pairs without stack exhaustion', async () => {
 const { deepmerge, deepmergeInto } = await importFromConfig('deepmerge-ts');
 for (const into of [false, true]) {
  const left = { marker: 'left' }, right = { added: true };
  left.self = left; right.self = right;
  let merged;
  try { merged = into ? (deepmergeInto(left, right), left) : deepmerge(left, right); }
  catch (error) { assert.doesNotMatch(error.message, /call stack|stack size/i); assert.match(error.message, /circular|cyclic|recursive|cycle/i); continue; }
  assert.equal(merged.added, true);
  assert.equal(merged.self.added, true);
 }
});
test('installed Prisma loadConfigFromFile uses c12 merge and preserves schema/migration config', async () => {
 await fixture({ schema: 'schema.prisma', migrations: { path: 'migrations', seed: 'synthetic-never-run' } }, async dir => {
  const result = await prisma('@prisma/config').loadConfigFromFile({ configRoot: dir, configFile: path.join(dir, 'prisma.config.cjs') });
  assert.equal(result.error, undefined);
  assert.equal(result.config.schema, path.join(dir, 'schema.prisma'));
  assert.equal(result.config.migrations.path, path.join(dir, 'migrations'));
  assert.equal(result.config.migrations.seed, 'synthetic-never-run');
 });
});
test('installed Prisma rejects malformed config and retains experimental feature guards', async () => {
 await fixture({ schema: 42 }, async dir => {
  const result = await prisma('@prisma/config').loadConfigFromFile({ configRoot: dir, configFile: path.join(dir, 'prisma.config.cjs') });
  assert.equal(result.error?._tag, 'ConfigFileSyntaxError');
 });
 assert.throws(() => prisma('@prisma/config').defineConfig({ studio: {} }), /experimental.studio/);
});
test('patched Effect TemplateLiteral validates normal inputs and bounded ambiguous negative input', async () => {
 const { Schema } = await importFromConfig('effect');
 const schema = Schema.TemplateLiteral(Schema.String, ':', Schema.String, ':', Schema.String, 'X');
 const valid = Schema.is(schema);
 assert.equal(valid('a:b:cX'), true);
 assert.equal(valid('missing-separatorsX'), false);
 const started = performance.now();
 assert.equal(valid(':'.repeat(5000)), false);
 assert.ok(performance.now() - started < 1500, 'fixed string-span matcher must avoid cubic backtracking');
 assert.throws(() => Schema.decodeUnknownSync(schema)('a:b:cY'));
});
test('existing hookform Zod resolver accepts decimal strings and rejects unsupported amount forms', async () => {
 const { z } = await import('zod');
 const { zodResolver } = await import('@hookform/resolvers/zod');
 const schema = z.object({ amount: z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d{1,12})?$/).refine(value => /[1-9]/.test(value)) });
 const resolver = zodResolver(schema), options = { criteriaMode: 'all', fields: {}, shouldUseNativeValidation: false };
 const good = await resolver({ amount: '9007199254740993.1200' }, {}, options);
 assert.deepEqual(good.errors, {}); assert.equal(good.values.amount, '9007199254740993.1200');
 for (const amount of ['0', '1e6', '-1', '1.1234567890123']) {
  const bad = await resolver({ amount }, {}, options);
  assert.equal(bad.errors.amount.type, amount === '0' ? 'custom' : 'invalid_format');
  assert.deepEqual(bad.values, {});
 }
});
test('provenance outputDir rejects arbitrary output before any write or fetch', async () => {
 let requested = false;
 await assert.rejects(runProvenance(root, { outputDir: path.join(root, 'package.json'), fetchImpl: () => { requested = true; throw new Error('must not fetch'); } }), /Unapproved dependency provenance output directory/);
 await assert.rejects(runProvenance(root, { outputDir: '../escape' }), /Unapproved dependency provenance output directory/);
 assert.equal(requested, false);
});
