import * as fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EDGES = {
  'apps/api': ['contracts', 'domain', 'db', 'sub2api-adapter', 'payment-adapters'],
  'apps/worker': ['contracts', 'domain', 'db', 'sub2api-adapter', 'payment-adapters'],
  'apps/site': ['contracts', 'ui'], 'apps/console': ['contracts', 'ui'],
  'packages/contracts': [], 'packages/domain': ['contracts'],
  'packages/db': ['domain'], 'packages/sub2api-adapter': ['contracts'],
  'packages/payment-adapters': ['contracts'], 'packages/ui': ['contracts'],
  'packages/testkit': ['contracts', 'domain', 'db', 'sub2api-adapter', 'payment-adapters'],
};
const CODE = /\.(?:[cm]?js|jsx|tsx?|prisma|sql|ps1|sh|ya?ml|json|cjs)$/;
const OMIT = new Set(['node_modules', '.git', '.tools', '.runtime', 'generated', 'dist', 'dist-ops', 'coverage', 'test-results', 'playwright-report']);
function slash(p) { return p.replaceAll('\\', '/'); }
function owner(p) { return /^(?:apps|packages)\/[^/]+/.exec(p)?.[0] ?? null; }
function isTest(p) { return /(?:^|\/)(?:tests?|__tests__|fixtures?)(?:\/|$)|\.(?:test|spec)\.[^.]+$/.test(p); }
// Lightweight lexical pass, not a full parser; never imports or executes inspected files.
function stripComments(source) {
  let result = ''; let state = 'code';
  for (let i = 0; i < source.length; i++) {
    const c = source[i], n = source[i + 1];
    if (state === 'line') { if (c === '\n') { state = 'code'; result += c; } else result += ' '; continue; }
    if (state === 'block') { if (c === '*' && n === '/') { result += '  '; i++; state = 'code'; } else result += c === '\n' ? '\n' : ' '; continue; }
    if (['single', 'double', 'template'].includes(state)) {
      result += c;
      if (c === '\\') { result += source[++i] ?? ''; continue; }
      if ((state === 'single' && c === "'") || (state === 'double' && c === '"') || (state === 'template' && c === '\x60')) state = 'code';
      continue;
    }
    if (c === '/' && n === '/') { state = 'line'; result += '  '; i++; }
    else if (c === '/' && n === '*') { state = 'block'; result += '  '; i++; }
    else { if (c === "'") state = 'single'; else if (c === '"') state = 'double'; else if (c === '\x60') state = 'template'; result += c; }
  }
  return result;
}
function imports(code) {
  const result = [];
  const pattern = /\b(?:import|export)\s+(?:type\s+)?(?:[^;'"\x60]*?\s+from\s*)?['"]([^'"\n]+)['"]|\b(?:import|require)\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g;
  for (const m of code.matchAll(pattern)) result.push(m[1] ?? m[2]);
  return result;
}
export function inspectSource(file, source) {
  file = slash(file); const from = owner(file); const code = stripComments(source); const test = isTest(file); const findings = [];
  function add(rule, index = 0) { findings.push({ file, line: source.slice(0, index).split('\n').length, rule }); }
  if (!test && from) for (const specifier of imports(code)) {
    const workspace = /^@anygrok\/([^/]+)(\/.*)?$/.exec(specifier);
    if (workspace) {
      if (!EDGES[from]?.includes(workspace[1]) && from !== 'packages/' + workspace[1]) add('IMPORT_DIRECTION');
      if (workspace[2]) add('WORKSPACE_DEEP_IMPORT_DENIED');
    }
    if (specifier.startsWith('.')) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      if (owner(target) !== from) add('CROSS_WORKSPACE_RELATIVE_IMPORT');
    }
    if (/sub2api(?:[\\/].*(?:backend|internal)|-fork)|(?:^|\/)apps\/(?:api|worker)\//i.test(specifier)) add('NATIVE_OR_APPLICATION_INTERNAL_IMPORT');
    if (['apps/site', 'apps/console', 'packages/ui'].includes(from) && /^(?:node:|@prisma\/|pg$|ioredis$|bullmq$)/.test(specifier)) add('FRONTEND_SERVER_DEPENDENCY');
    if (from === 'packages/sub2api-adapter' && /^(?:@prisma\/|pg$|mysql|sqlite)/.test(specifier)) add('NATIVE_ADAPTER_DATABASE_DEPENDENCY');
  }
  if (test) return findings; // Malicious strings in negative fixtures are permitted.
  for (const [rule, pattern] of [
    ['HARD_CODED_SECRET', /(?:['"]?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|client[_-]?secret|session[_-]?hmac[_-]?key)['"]?)\s*[:=]\s*['"]([^'"\n]{12,})['"]/ig],
    ['PRIVATE_KEY_LITERAL', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
    ['LIVE_TOKEN_LITERAL', /\b(?:ghp_|github_pat_|sk-proj-)[A-Za-z0-9_]{18,}/g],
    ['CREDENTIAL_URL_LITERAL', /(?:postgres(?:ql)?|redis):\/\/[^\s'"/]+:[^\s'"@/]+@/ig],
  ]) for (const m of code.matchAll(pattern)) {
    if (rule === 'HARD_CODED_SECRET' && /^(?:fixture|test|demo|fake|example|placeholder|replace|change)[-_:]/i.test(m[1] ?? '')) continue;
    add(rule, m.index);
  }
  if (/env.*\.example$/.test(file)) for (const m of source.matchAll(/^([A-Z][A-Z0-9_]*)=(.*)$/gm)) {
    if (/(?:SECRET|PASSWORD|TOKEN|API_KEY|HMAC_KEY|DATABASE_URL)$/.test(m[1]) && m[2].trim() && !/^(?:\$\{|REPLACE_|CHANGEME|<)/.test(m[2].trim())) add('CONFIGURED_SECRET_IN_EXAMPLE', m.index);
  }
  const literals = /['"\x60]([^'"\x60\n]*)['"\x60]/g;
  for (const m of code.matchAll(literals)) {
    const value = m[1];
    if (/^(?:docker(?:-compose)?|podman|wsl(?:\.exe)?|vagrant|virsh|VBoxManage|qemu-system-[a-z0-9_-]+)(?:\s|$)/i.test(value)) add('LOCAL_VIRTUALIZATION_COMMAND', m.index);
    if (/(?:^|[\s/])(?:docker|podman|wsl(?:\.exe)?|vagrant|virsh|VBoxManage|qemu-system-[a-z0-9_-]+)\s+(?:run|start|up|exec|build|compose|--)/i.test(value)) add('LOCAL_VIRTUALIZATION_COMMAND', m.index);
    if (/^(?:https?:\/\/[^/]+)?\/api\/v1\/(?:admin|system)(?:\/|$)/.test(value) && from && from !== 'packages/sub2api-adapter') add('NATIVE_PATH_OUTSIDE_ADAPTER', m.index);
    if (/(?:postgres(?:ql)?|redis):\/\/[^\s]*sub2api|(?:sub2api|native)[_-](?:database|db)[_-](?:url|connection)/i.test(value) && /(?:PrismaClient|new\s+Pool|new\s+Client|createConnection)/.test(code)) add('KERNEL_DATABASE_CONNECTION', m.index);
  }
  if (from === 'packages/sub2api-adapter' && /\b(?:fetch|request|new\s+URL)\s*\([^)]*(?:input|body|query)\.(?:url|path|endpoint)/.test(code)) add('UNRESTRICTED_NATIVE_PATH');
  if (/\b(?:native|sub2api)[_-]?(?:hook|plugin|fork)\b\s*[:=]\s*(?:true|['"][^'"]+['"])/i.test(code)) add('NATIVE_FORK_OR_HOOK');
  if (from && /\b(?:executeRaw|queryRaw)Unsafe\b/.test(code)) add('UNSAFE_DATABASE_SQL');
  if (from && /(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM|ALTER\s+TABLE|SELECT[\s\S]{0,120}FROM)\s+(?:(?:native|sub2api|public)\.)?['"\x60]?(?:schema_migrations|usage_logs|api_keys|accounts|user_balances)\b/i.test(code)) add('KERNEL_TABLE_ACCESS');
  return findings;
}
async function walk(root, relative, findings, counters) {
  const absolute = path.join(root, relative); let entries;
  try { entries = await fs.readdir(absolute, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  for (const entry of entries) {
    if (OMIT.has(entry.name)) continue;
    const name = slash(path.join(relative, entry.name));
    if (entry.isSymbolicLink()) { findings.push({ file: name, line: 1, rule: 'SOURCE_SYMLINK_NOT_SCANNED' }); continue; }
    if (entry.isDirectory()) { await walk(root, name, findings, counters); continue; }
    if (!entry.isFile() || (!CODE.test(name) && !name.endsWith('.service') && !/env.*\.example$/.test(name)) || name === 'scripts/check-boundaries.mjs') continue;
    const st = await fs.stat(path.join(root, name));
    if (st.size > 2 * 1024 * 1024) { findings.push({ file: name, line: 1, rule: 'SOURCE_TOO_LARGE_NOT_SCANNED' }); continue; }
    const source = await fs.readFile(path.join(root, name), 'utf8'); counters.files++;
    findings.push(...inspectSource(name, source));
  }
}
export async function checkBoundaries(root = path.resolve('.')) {
  root = path.resolve(root); const findings = []; const counters = { files: 0 };
  for (const scope of ['apps', 'packages', 'scripts', 'deploy', 'config']) await walk(root, scope, findings, counters);
  for (const name of ['package.json', '.env.example']) {
    try { const source = await fs.readFile(path.join(root, name), 'utf8'); counters.files++; findings.push(...inspectSource(name, source)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  try {
    const schema = await fs.readFile(path.join(root, 'packages/db/prisma/schema.prisma'), 'utf8');
    if (!/schemas\s*=\s*\[\s*"anygrok_business"\s*\]/.test(schema) || /env\(\s*"(?:NATIVE|SUB2API)[^"]*"\s*\)/.test(schema)) findings.push({ file: 'packages/db/prisma/schema.prisma', line: 1, rule: 'BUSINESS_PRISMA_SCHEMA_BOUNDARY' });
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return { schema_version: 'anygrok.boundary-check.v1', status: findings.length ? 'fail' : 'pass', files_scanned: counters.files, findings, limitations: ['Lightweight static source/import/literal rules; not an AST, secret-vault/history scan, runtime egress proof or security audit.', 'Tests/fixtures may contain negative strings. Generated/dependency/runtime/document trees are not scanned.', 'No commands, services, browser, DB, network or virtualization are invoked.'] };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2) { console.error(JSON.stringify({ status: 'error', code: 'NO_ARGUMENTS_ACCEPTED' })); process.exitCode = 1; }
  else checkBoundaries().then(r => { console.log(JSON.stringify(r, null, 2)); process.exitCode = r.findings.length ? 1 : 0; }).catch(() => { console.error(JSON.stringify({ status: 'error', code: 'BOUNDARY_READ_FAILED' })); process.exitCode = 1; });
}
