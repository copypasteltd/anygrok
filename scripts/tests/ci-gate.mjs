import { spawnSync } from 'node:child_process';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { checkedTool } from '../bootstrap.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function managedServiceConfig(env) {
  if (env.ANYGROK_CI_MANAGED_APPROVED !== '1' || !env.ANYGROK_CI_APPROVAL_REF) throw new Error('Approved managed-service authorization/ref is required');
  const parsed = new URL(env.ANYGROK_TEST_DATABASE_URL ?? '');
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || ['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname) || parsed.searchParams.get('sslmode') !== 'verify-full') throw new Error('Only approved remote TLS-verified managed business PostgreSQL is allowed');
  if (!/^[A-Za-z0-9_.-]{1,160}$/.test(env.ANYGROK_CI_APPROVAL_REF)) throw new Error('Invalid managed approval reference');
  return { ...env, ANYGROK_RUN_POSTGRES_TESTS: '1' };
}
const vitest = (...files) => ['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=1', ...files];
export function commands(gate, env = process.env) {
  switch (gate) {
    case 'typecheck': return [['node_modules/typescript/bin/tsc', '-b', '--pretty', 'false']];
    case 'unit': return [vitest('packages/domain/src', 'packages/sub2api-adapter/src', 'packages/payment-adapters/src', 'apps/api/src', 'apps/worker/src')];
    case 'build': return [['node_modules/typescript/bin/tsc', '-b'], ['scripts/pnpm.mjs', '--filter', '@anygrok/site', 'build'], ['scripts/pnpm.mjs', '--filter', '@anygrok/console', 'build'], ['scripts/pnpm.mjs', '--filter', '@anygrok/console', 'build:ops'], ['scripts/verify-lock.mjs', '--bundle-check'], ['--import', 'tsx', 'scripts/tests/runtime-smoke.mjs', 'source'], ['--conditions=production', 'scripts/tests/runtime-smoke.mjs', 'compiled']];
    case 'boundaries': return [['scripts/check-boundaries.mjs'], ['scripts/verify-lock.mjs', '--source-check']];
    case 'release': return [['--test', '--test-concurrency=1', 'scripts/release-controller.test.ts']];
    case 'storage': return [vitest('packages/db/tests/store.test.ts', 'packages/db/tests/json.property.test.ts')];
    case 'managed-storage': managedServiceConfig(env); return [vitest('packages/db/tests/postgres.integration.test.ts')];
    case 'contract': return [vitest('packages/contracts/src', 'tests/integration/api.test.ts', 'tests/integration/webauthn.test.ts')];
    case 'evidence': return [['scripts/verify-lock.mjs'], ['scripts/verify-lock.mjs', '--supply-chain', 'artifacts/evidence/supply-chain'], vitest('packages/domain/src/evidence-registry.test.ts'), ['--test', '--test-concurrency=1', 'scripts/tests/toolchain.test.mjs']];
    case 'packaging': return [['--test', '--test-concurrency=1', 'scripts/tests/packaging.test.mjs'], ['scripts/package-source.mjs']];
    default: throw new Error('Unknown CI gate');
  }
}
export async function runGate(gate) {
  if (Number(process.versions.node.split('.')[0]) !== 24 || process.env.ANYGROK_CI_NATIVE_APPROVED !== '1' || !process.env.ANYGROK_CI_APPROVAL_REF) throw new Error('Approved preprovisioned native Node24 runner required; no install or virtualization fallback');
  const root = path.resolve('.'), out = path.join(root, 'artifacts', gate);
  await mkdir(out, { recursive: true });
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  const report = { schemaVersion: 'anygrok.ci-gate.v1', gate, version: pkg.version, commit: process.env.GITHUB_SHA ?? 'local-uncommitted', node: process.version, platform: process.platform, arch: process.arch, lockSha256: hash(await readFile('pnpm-lock.yaml')), startedAt: new Date().toISOString(), status: 'RUNNING', releaseEligibility: 'BLOCKED; remote gate results and human license/vulnerability/production reviews are separate required evidence', commands: [], externalServices: gate === 'managed-storage' ? 'explicitly approved remote managed PG; no service startup' : 'NOT_USED', remoteExecutionClaim: 'Only this process execution is reported; workflow source alone is not a run' };
  let exitCode = 0;
  try {
    const allowed = ['PATH', 'Path', 'HOME', 'USERPROFILE', 'SYSTEMROOT', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'COMSPEC', 'ComSpec', 'PATHEXT', 'PYTHON_EXECUTABLE', 'GITHUB_SHA', 'CI', 'ANYGROK_CI_NATIVE_APPROVED', 'ANYGROK_CI_MANAGED_APPROVED', 'ANYGROK_CI_APPROVAL_REF'];
    const clean = Object.fromEntries(allowed.filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
    const env = gate === 'managed-storage' ? managedServiceConfig({ ...clean, ANYGROK_TEST_DATABASE_URL: process.env.ANYGROK_TEST_DATABASE_URL }) : clean;
    // Ordinary jobs cannot inherit live credentials or enable external storage.
    if (gate !== 'managed-storage') { delete env.ANYGROK_TEST_DATABASE_URL; delete env.ANYGROK_RUN_POSTGRES_TESTS; delete env.DATABASE_URL; delete env.BUSINESS_DATABASE_URL; delete env.REDIS_URL; }
    if (gate === 'build') env.ANYGROK_BUNDLE_CANARY = env.SESSION_HMAC_KEY = 'synthetic-ci-build-canary-' + hash(Buffer.from(process.env.GITHUB_SHA ?? 'local'));
    await checkedTool(root);
    for (const [index, args] of commands(gate, env).entries()) {
      const run = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 15 * 60 * 1000 });
      const stdout = run.stdout ?? '', stderr = run.stderr ?? '';
      await writeFile(path.join(out, index + '.stdout.txt'), stdout); await writeFile(path.join(out, index + '.stderr.txt'), stderr);
      report.commands.push({ args, exitCode: run.status, error: run.error?.message ?? null, stdoutSha256: hash(stdout), stderrSha256: hash(stderr) });
      process.stdout.write(stdout); process.stderr.write(stderr);
      if (run.error || run.status !== 0) { exitCode = 1; break; }
    }
    report.status = exitCode ? 'FAIL' : 'PASS';
  } catch (error) { report.status = 'BLOCKED'; report.reason = error.message; exitCode = 1; }
  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(out, 'result.json'), JSON.stringify(report, null, 2) + '\n');
  return exitCode;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) { try { process.exitCode = await runGate(process.argv[2]); } catch (error) { console.error(error.message); process.exitCode = 1; } }
