import * as fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Read-only, offline diagnostics. Never spawns even --version commands, installs, or loads .env.
const REQUIRE_NATIVE = ['DATABASE_URL', 'REDIS_URL', 'SESSION_HMAC_KEY', 'SUB2API_BASE_URL', 'X_CLIENT_ID', 'X_REDIRECT_URI'];
const TOOLS = ['node', 'pnpm', 'git', 'caddy', 'systemctl', 'psql', 'redis-cli', 'pm2'];
async function exists(p) { try { const st = await fs.stat(p); return st.isFile(); } catch { return false; } }
async function findTool(name, env) {
  const extensions = process.platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : [''];
  for (const dir of (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean)) for (const extension of extensions) if (await exists(path.join(dir, name + extension))) return true;
  return false;
}
export async function diagnose({ root = path.resolve('.'), env = process.env } = {}) {
  const checks = []; const add = (id, status, detail) => checks.push({ id, status, detail });
  const version = Number(process.versions.node.split('.')[0]); add('node24', version === 24 ? 'pass' : 'fail', { version: process.version, platform: process.platform, arch: process.arch });
  let pkg; try { pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')); } catch { add('package_metadata', 'fail', 'Unreadable package metadata'); }
  if (pkg) add('pnpm_pin', /^pnpm@10\.\d+\.\d+$/.test(pkg.packageManager ?? '') ? 'pass' : 'fail', { configured: pkg.packageManager ?? 'missing', note: 'Configuration only; executable version not run.' });
  for (const tool of TOOLS) add('tool_' + tool, await findTool(tool, env) ? 'available' : 'missing', 'PATH presence only; no executable invoked or service state queried.');
  for (const [id, relative] of [['pnpm_lock', 'pnpm-lock.yaml'], ['installed_dependencies', 'node_modules/.modules.yaml'], ['native_binary_config', 'deploy/systemd/sub2api.service'], ['edge_template', 'deploy/Caddyfile.production.example']]) add(id, await exists(path.join(root, relative)) ? 'available' : 'missing', relative);
  const present = key => typeof env[key] === 'string' && env[key].trim().length > 0;
  const mode = env.ANYGROK_MODE ?? 'not-configured';
  add('runtime_mode', mode === 'native' ? 'configured' : 'not_configured', { mode: ['demo', 'native', 'not-configured'].includes(mode) ? mode : 'invalid', production_ready: false });
  // Only presence booleans and variable names are emitted, never values or fingerprints.
  add('native_environment', 'information', { required: REQUIRE_NATIVE, present: REQUIRE_NATIVE.filter(present), missing: REQUIRE_NATIVE.filter(k => !present(k)), note: 'Inherited environment only; no .env/credential/config files are opened.' });
  add('oauth_approval', env.X_OAUTH_APPROVED === 'true' ? 'declared' : 'not_approved', 'Declaration is not proof of provider permission or native compatibility.');
  add('production_gates', 'not_tested', ['Separate native/business PG17 and Redis7.4 identities, backup/restore and exact binary/config must be independently verified.', 'HTTP-only adapter, no kernel DB read/write/fork/hooks; billing gaps and unknown proofs block promotion.', 'No native server, browser, service, database, installer or local virtualization is started.']);
  return { schema_version: 'anygrok.doctor.v1', status: checks.some(c => c.status === 'fail') ? 'attention_required' : 'diagnostics_complete', checks, production_ready: false, installs: false, network: false, service_actions: false };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2) { console.error(JSON.stringify({ status: 'error', code: 'NO_ARGUMENTS_ACCEPTED' })); process.exitCode = 1; }
  else diagnose().then(r => { console.log(JSON.stringify(r, null, 2)); process.exitCode = r.status === 'attention_required' ? 1 : 0; }).catch(() => { console.error(JSON.stringify({ status: 'error', code: 'DOCTOR_READ_FAILED' })); process.exitCode = 1; });
}
