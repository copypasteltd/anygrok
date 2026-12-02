import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Run only against local synthetic memory state. This never starts a listener or calls native/payment services.
export async function runtimeSmoke(mode) {
  if (!['source', 'compiled'].includes(mode)) throw new Error('Choose source or compiled smoke');
  const root = path.resolve('.'), pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const apiPath = mode === 'compiled' ? 'apps/api/dist/app.js' : 'apps/api/src/app.ts';
  const configPath = mode === 'compiled' ? 'apps/api/dist/config.js' : 'apps/api/src/config.ts';
  if (mode === 'compiled' && !process.execArgv.some(arg => arg === '--conditions=production' || arg === '--conditions' && process.execArgv[process.execArgv.indexOf(arg) + 1] === 'production')) throw new Error('Compiled smoke requires actual --conditions=production; NODE_ENV alone does not select exports');
  for (const name of ['contracts', 'domain', 'db', 'sub2api-adapter', 'payment-adapters']) {
    const resolved = import.meta.resolve('@anygrok/' + name);
    if (mode === 'compiled' && !resolved.includes('/dist/')) throw new Error('Compiled workspace export did not resolve to dist: ' + name);
    if (mode === 'source' && !resolved.includes('/src/')) throw new Error('Source workspace export did not resolve to src: ' + name);
  }
  const [{ buildApp }, { loadConfig }] = await Promise.all([import(pathToFileURL(path.join(root, apiPath)).href), import(pathToFileURL(path.join(root, configPath)).href)]);
  const runtime = await buildApp({ config: loadConfig({ ANYGROK_MODE: 'demo', NODE_ENV: 'test', STORE_DRIVER: 'memory', SESSION_HMAC_KEY: 'synthetic-runtime-smoke-session-key-'.repeat(2) }), tickDemo: false });
  try {
    const health = await runtime.server.inject('/health'); assert.equal(health.statusCode, 200); assert.equal(health.json().mode, 'demo');
    const privateRead = await runtime.server.inject('/api/v1/consumer/balance'); assert.equal(privateRead.statusCode, 401);
    const login = await runtime.server.inject({ method: 'POST', url: '/api/v1/auth/demo-login', headers: { origin: 'http://127.0.0.1:5174' }, payload: { persona: 'consumer' } }); assert.equal(login.statusCode, 403);
    const modules = await Promise.all([apiPath, configPath].map(async file => ({ file, sha256: createHash('sha256').update(await readFile(path.join(root, file))).digest('hex') })));
    return { status: 'PASS', version: pkg.version, node: process.version, mode, modules, checks: ['synthetic memory app initializes', 'health explicitly demo', 'unauthenticated private read denied', 'CSRF-less login denied'], networkListener: 'NOT_STARTED', externalIntegrations: 'NOT_RUN', limitations: ['Synthetic in-memory smoke only; no live startup, real DB/Redis/native/OAuth/payment or browser behavior is claimed.'] };
  } finally { await runtime.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const watchdog = setTimeout(() => { console.error('Synthetic runtime smoke timed out after 300000ms; not PASS'); process.exit(1); }, 300000);
  watchdog.unref();
  try { console.log(JSON.stringify(await runtimeSmoke(process.argv[2]))); } catch (error) { console.error(error.message); process.exitCode = 1; } finally { clearTimeout(watchdog); }
}
