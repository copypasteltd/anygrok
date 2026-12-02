import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { createSourceESLint, lintSource } from '../lint-source.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const eslint = createSourceESLint();
async function lint(source, file = 'tests/lint-fixture.ts') {
  const [result] = await eslint.lintText(source, { filePath: path.join(root, file) });
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
  return result;
}
async function rejects(source, rule, file) {
  const result = await lint(source, file);
  assert.ok(result.messages.some(message => message.ruleId === rule && message.severity === 2), JSON.stringify(result.messages));
}

test('real ESLint accepts valid production/test TS, TSX, JS, JSX and module variants', async () => {
  assert.match(ESLint.version, /^9\./);
  const cases = [
    ['apps/api/src/lint-fixture.ts', 'export function pick(value: string): string; export function pick(value: number): number; export function pick(value: string | number) { return value; }'],
    ['apps/console/src/lint-fixture.tsx', 'export const Greeting = ({ name }: { name: string }) => <p>{name}</p>;'],
    ['tests/lint-fixture.ts', 'const intentionallyUnused: number = 1; export const ok = Promise.resolve(true);'],
    ['scripts/tests/lint-fixture.mjs', 'export const safe = () => new Promise(resolve => setTimeout(() => resolve(1), 1));'],
    ['scripts/lint-fixture.js', 'export const pattern = new RegExp("[a-z]+", "u");'],
    ['apps/console/src/lint-fixture.jsx', 'export const Card = () => <section />;'],
    ['scripts/lint-fixture.cjs', 'module.exports = function value() { return 1; };'],
    ['tests/control-guard.ts', 'export function clean(value: string) { return !/[\\x00-\\x1f]/.test(value); }'],
    ['tests/lint-fixture.mts', 'export const amount: number = 1;'],
    ['tests/lint-fixture.cts', 'const amount: number = 1; export = amount;'],
  ];
  for (const [file, source] of cases) assert.deepEqual((await lint(source, file)).messages, [], file);
});

test('direct, indirect and member eval fail, including attempted inline suppression', async () => {
  for (const source of ["eval('1');", "(0, eval)('1');", "globalThis.eval('1');", "/* eslint-disable no-eval */ eval('1');"]) await rejects(source, 'no-eval');
});

test('string timer handlers fail implied-eval checks in production and test files', async () => {
  for (const file of ['apps/api/src/lint-fixture.ts', 'scripts/tests/lint-fixture.mjs']) {
    await rejects('setTimeout("work()", 1);', 'no-implied-eval', file);
    await rejects('setInterval("work()", 1);', 'no-implied-eval', file);
  }
});

test('Function construction and direct calls fail no-new-func', async () => {
  for (const source of ['new Function("return 1");', 'Function("return 1");']) await rejects(source, 'no-new-func');
});

test('async promise executors fail while ordinary async callbacks remain valid', async () => {
  await rejects('new Promise(async resolve => { resolve(1); });', 'no-async-promise-executor');
  assert.deepEqual((await lint('export const work = async () => await Promise.resolve(1);')).messages, []);
});

test('constant binary fallback expressions fail correctness checks', async () => {
  await rejects('export const value = [] || [1];', 'no-constant-binary-expression');
  assert.deepEqual((await lint('export function fallback(value: number | undefined) { return value ?? 1; }')).messages, []);
});

test('invalid dynamic regular expressions fail no-invalid-regexp', async () => {
  await rejects('new RegExp("[");', 'no-invalid-regexp');
});

test('TypeScript plugin rules and parser errors are active in test source', async () => {
  await rejects('enum State { Ready = 1, Done = 1 }', '@typescript-eslint/no-duplicate-enum-values');
  const [invalid] = await eslint.lintText('const broken: = ;', { filePath: path.join(root, 'tests/lint-fixture.ts') });
  assert.equal(invalid.fatalErrorCount, 1);
});

test('generated, dist, dependency, docs and runtime outputs are ignored but all source trees participate', async () => {
  for (const file of ['apps/api/generated/bad.ts', 'apps/site/dist/bad.js', 'packages/db/src/client.generated.ts', 'node_modules/example/index.js', 'deps/lib/index.mjs', 'docs/example.ts', '.runtime/example.ts', 'runtime/example.mjs', 'artifacts/run/example.ts', 'releases/demo/example.ts']) assert.equal(await eslint.isPathIgnored(path.join(root, file)), true, file);
  for (const file of ['apps/api/src/index.ts', 'packages/domain/src/example.test.ts', 'tests/integration/example.ts', 'scripts/tests/example.test.mjs', 'playwright.config.ts', 'eslint.config.mjs']) assert.equal(await eslint.isPathIgnored(path.join(root, file)), false, file);
});

test('runner reports real ESLint counts and preserves both supplemental gates without fixing files', async t => {
  const parent = path.join(root, '.runtime');
  await mkdir(parent, { recursive: true });
  const fixture = await mkdtemp(path.join(parent, 'lint-gates-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  async function put(file, source) {
    const target = path.join(fixture, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, source);
  }
  await mkdir(path.join(fixture, 'apps'), { recursive: true });
  await mkdir(path.join(fixture, 'packages'), { recursive: true });
  await put('scripts/clean.mjs', 'export const value = 1;');
  const clean = await lintSource(fixture);
  assert.equal(clean.status, 'PASS');
  assert.equal(clean.gates.eslint.version, ESLint.version);
  assert.equal(clean.files_linted, 1);
  assert.equal(clean.error_count, 0);
  assert.equal(clean.gates.boundaries.findings, 0);
  assert.equal(clean.gates.ast_source.findings, 0);
  const badSource = "import pg from 'pg'; eval('1');";
  await put('apps/console/src/bad.ts', badSource);
  const bad = await lintSource(fixture);
  assert.equal(await readFile(path.join(fixture, 'apps/console/src/bad.ts'), 'utf8'), badSource);
  assert.equal(bad.status, 'FAIL');
  assert.equal(bad.error_count, 1);
  assert.equal(bad.warning_count, 0);
  assert.equal(bad.files_linted, 2);
  assert.ok(bad.findings.some(item => item.gate === 'eslint' && item.rule === 'no-eval'));
  assert.ok(bad.findings.some(item => item.gate === 'boundaries' && item.rule === 'FRONTEND_SERVER_DEPENDENCY'));
  assert.ok(bad.findings.some(item => item.gate === 'ast-source' && item.rule === 'EVAL_DENIED'));
  assert.equal(bad.supplemental_finding_count, bad.gates.boundaries.findings + bad.gates.ast_source.findings);
});
