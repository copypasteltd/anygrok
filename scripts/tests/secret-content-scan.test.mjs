import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseSecretScanArguments, scanSecretFiles } from '../secret-content-scan.mjs';
import { inspectSecretContent, redactSecretContent } from '../../packages/domain/src/secret-content.ts';

test('root-approved exact invalid sk fixture remains runtime-unsafe while candidates classify its exact bytes', async () => fixture(async root => {
  const value = 'sk_synthetic_invalid_' + 'a'.repeat(24), neighbor = 'sk' + '-proj-' + 'a0'.repeat(24);
  assert.equal(inspectSecretContent(value).safe, false); assert.equal(inspectSecretContent(value).syntheticFindings.length, 1); assert(!redactSecretContent(value).includes(value));
  await writeFile(path.join(root, 'synthetic.md'), value); const report = await scanSecretFiles({ root, files: ['synthetic.md'] });
  assert.equal(report.ok, true); assert.equal(report.syntheticFindings.length, 1); assert.equal(report.findings.length, 0);
  await writeFile(path.join(root, 'synthetic.md'), value + '\n' + neighbor); const adjacent = await scanSecretFiles({ root, files: ['synthetic.md'] });
  assert.equal(adjacent.ok, false); assert.equal(adjacent.syntheticFindings.length, 1); assert.equal(adjacent.findings.length, 1); assert.equal(adjacent.findings[0].rule, 'recognized_token');
}));

const cli = fileURLToPath(new URL('../secret-content-scan.mjs', import.meta.url));
const fake = name => 'SYNTHETIC_ONLY_NOT_VALID_' + name;
const shapedToken = () => 'gh' + 'p_' + '0'.repeat(36);
async function fixture(work) { const root = await mkdtemp(path.join(tmpdir(), 'anygrok-secret-scan-')); try { await work(root); } finally { await rm(root, { recursive: true, force: true }); } }
const run = args => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024 });

test('exact-list parser rejects implicit directories/globs/traversal and requires a finite list', () => {
  assert.throws(() => parseSecretScanArguments([]), /EXACT_SECRET_SCAN_FILE_LIST_REQUIRED/);
  for (const args of [['--ignore', 'tests'], ['../escape.md'], ['docs/*.md'], ['--root'], ['--root', '.', '--root', '.'], ['--files-from', 'a', '--files-from', 'b']]) assert.throws(() => parseSecretScanArguments(args));
  assert.deepEqual(parseSecretScanArguments(['--root', '.', '--', 'docs/candidate.md']).files, ['docs/candidate.md']);
});

test('scanner checks candidate documentation and tests, classifies exact fake values without ignoring adjacent material', async () => fixture(async root => {
  await mkdir(path.join(root, 'tests')); await mkdir(path.join(root, 'docs'));
  const token = shapedToken();
  await writeFile(path.join(root, 'tests', 'fixture.ts'), 'Cookie: session=' + fake('COOKIE') + '\n' + 'access_token="' + token + '"\n');
  await writeFile(path.join(root, 'docs', 'candidate.md'), 'Release notes\nOAuth callback https://app.example.invalid/callback?code="<code>"\nclient_secret=' + token + '\n');
  await writeFile(path.join(root, 'not-selected.md'), token);
  const report = await scanSecretFiles({ root, files: ['tests/fixture.ts', 'docs/candidate.md'] });
  assert.equal(report.ok, false); assert.equal(report.filesScanned, 2); assert.equal(report.syntheticFindings.length, 1); assert(report.findings.some(item => item.path === 'tests/fixture.ts')); assert(report.findings.some(item => item.path === 'docs/candidate.md' && item.line === 3));
  for (const row of [...report.findings, ...report.syntheticFindings]) { assert.deepEqual(Object.keys(row).sort(), ['digest', 'line', 'path', 'rule']); assert.match(row.digest, /^sha256:[a-f0-9]{64}$/); assert(!JSON.stringify(row).includes(token)); }
  assert.deepEqual(report, await scanSecretFiles({ root, files: ['docs/candidate.md', 'tests/fixture.ts', 'tests/fixture.ts'] }));
}));

test('actual CLI parses JSON exact lists and returns only safe metadata with correct failure status', async () => fixture(async root => {
  const token = shapedToken(); await writeFile(path.join(root, 'candidate.md'), 'notes\nSet-Cookie: session=' + token + '; HttpOnly\n');
  await writeFile(path.join(root, 'files.json'), JSON.stringify(['candidate.md']));
  const result = run(['--root', root, '--files-from', path.join(root, 'files.json')]); assert.equal(result.error, undefined); assert.equal(result.status, 1); assert.equal(result.stderr, '');
  const report = JSON.parse(result.stdout); assert.equal(report.ok, false); assert.equal(report.filesScanned, 1); assert.equal(report.findings[0].line, 2); assert.equal(report.findings[0].rule, 'cookie'); assert(!result.stdout.includes(token));
  await writeFile(path.join(root, 'candidate.md'), 'I forgot my password. Cookie header guidance is not a credential.\n');
  const clean = run(['--root', root, '--', 'candidate.md']); assert.equal(clean.status, 0); assert.equal(JSON.parse(clean.stdout).ok, true);
  const invalid = run(['--files-from', path.join(root, 'missing-private-name.json')]); assert.equal(invalid.status, 2); assert.equal(invalid.stderr.trim(), 'SECRET_SCAN_INPUT_REJECTED'); assert(!invalid.stderr.includes(root));
}));

test('missing/directory inputs fail closed while large ordinary text and exact fake placeholders remain classified', async () => fixture(async root => {
  await mkdir(path.join(root, 'directory')); await writeFile(path.join(root, 'large.md'), 'a'.repeat(1024 * 1024 + 1));
  await writeFile(path.join(root, 'placeholder.md'), 'Cookie: session=' + fake('COOKIE') + '\n');
  const result = await scanSecretFiles({ root, files: ['missing.md', 'directory', 'large.md', 'placeholder.md'] });
  assert.equal(result.ok, false); assert.equal(result.findings.filter(item => item.rule === 'file_unreadable').length, 2); assert.equal(result.findings.filter(item => item.rule === 'content_too_large').length, 0); assert.equal(result.syntheticFindings.length, 1);
  assert.equal((await scanSecretFiles({ root, files: ['placeholder.md'] })).ok, true);
}));

test('streaming scans multi-megabyte text, UTF8 and credentials across every 64KB boundary with whole-file digests', async () => fixture(async root => {
  const token = shapedToken(), boundary = 65536;
  const segments = ['Cookie: session=' + token + '; HttpOnly', 'https://app.example.invalid/callback?code=' + token, ['-----BEGIN ' + 'PRIVATE KEY-----', fake('PRIVATE_KEY'), '-----END ' + 'PRIVATE KEY-----'].join('\n')];
  for (let i = 0; i < segments.length; i++) {
    const name = 'stream-' + i + '.md', prefix = 'x'.repeat(boundary - 6) + '\n', text = prefix + segments[i] + '\n' + '界'.repeat(800000);
    await writeFile(path.join(root, name), text); const report = await scanSecretFiles({ root, files: [name] });
    const rows = i === 2 ? report.syntheticFindings : report.findings; assert(rows.some(row => row.line === 2));
    assert.equal(rows[0].digest, 'sha256:' + createHash('sha256').update(text).digest('hex')); assert.equal(rows.filter(row => row.rule === (i === 0 ? 'cookie' : i === 1 ? 'oauth_parameter' : 'private_key')).length, 1);
  }
}));

test('streaming rejects overlong credential candidates and excessive findings; binary bytes are explicitly not interpreted as UTF8', async () => fixture(async root => {
  await writeFile(path.join(root, 'long.md'), 'code_verifier=' + 'x'.repeat(200000));
  await writeFile(path.join(root, 'many.md'), Array.from({ length: 130 }, () => 'Cookie: session=' + shapedToken()).join('\n'));
  await writeFile(path.join(root, 'asset.bin'), Buffer.from([0, 255, 1, 254]));
  const report = await scanSecretFiles({ root, files: ['long.md', 'many.md', 'asset.bin'] }); assert.equal(report.ok, false);
  assert(report.findings.some(row => row.path === 'long.md' && row.rule === 'credential_value_limit')); assert(report.findings.some(row => row.path === 'many.md' && row.rule === 'finding_limit'));
  assert.equal(report.nonTextFiles.length, 1); assert.equal(report.nonTextFiles[0].rule, 'binary_not_scanned'); assert.deepEqual(Object.keys(report.nonTextFiles[0]).sort(), ['digest', 'line', 'path', 'rule']);
}));
