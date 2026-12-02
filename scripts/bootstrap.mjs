import { spawnSync } from 'node:child_process';
import { readFile, writeFile, mkdir, lstat, readdir, rename, rm } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Reviewed official registry metadata, not fetched from an arbitrary dist.tarball URL.
export const PNPM_PIN = Object.freeze({ version: '10.34.9', metadata: 'https://registry.npmjs.org/pnpm/10.34.9', tarball: 'https://registry.npmjs.org/pnpm/-/pnpm-10.34.9.tgz', integrity: 'sha512-9JtajqD97bRLs8DB1ldQkqU8KVDZW3rRXfEfF5dId6LeOgHAfpNOmyjOcW5RwJqUlixzBtCb4uHksYqMh2L9Mg==' });
export async function expectedPnpm(root) {
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  if (pkg.packageManager !== 'pnpm@' + PNPM_PIN.version) throw new Error('packageManager has no reviewed exact pnpm SRI pin');
  return PNPM_PIN;
}
export function validateMetadata(meta, pin = PNPM_PIN) {
  if (meta?.name !== 'pnpm' || meta.version !== pin.version || meta.dist?.tarball !== pin.tarball || meta.dist?.integrity !== pin.integrity) throw new Error('Official pnpm metadata differs from reviewed version/SRI/host');
}
export function archiveEntries(bytes, pin = PNPM_PIN) {
  if (bytes.length > 40 * 1024 * 1024 || 'sha512-' + createHash('sha512').update(bytes).digest('base64') !== pin.integrity) throw new Error('pnpm archive SRI mismatch');
  const tar = gunzipSync(bytes, { maxOutputLength: 100 * 1024 * 1024 });
  const entries = new Map();
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every(byte => byte === 0)) break;
    const text = (start, length) => header.subarray(start, start + length).toString('utf8').split('\0')[0];
    const checksum = Number.parseInt(text(148, 8).trim(), 8);
    const actual = header.reduce((sum, byte, index) => sum + (index >= 148 && index < 156 ? 32 : byte), 0);
    if (checksum !== actual) throw new Error('Invalid pnpm tar header checksum');
    const prefix = text(345, 155), name = (prefix ? prefix + '/' : '') + text(0, 100);
    const sizeText = text(124, 12).trim();
    if (!/^[0-7]+$/.test(sizeText)) throw new Error('Invalid pnpm tar entry size');
    const size = Number.parseInt(sizeText, 8), kind = text(156, 1);
    if (!name.startsWith('package/') || name.includes('\\') || name.includes(':') || name.split('/').some(part => part === '..' || part === '.')) throw new Error('Unsafe pnpm tar path');
    if (!['', '0', '5'].includes(kind)) throw new Error('pnpm tar links/extensions are not supported');
    if (offset + 512 + size > tar.length) throw new Error('Truncated pnpm tar entry');
    if (kind !== '5') {
      const relative = name.slice(8);
      if (!relative || entries.has(relative) || relative.startsWith('/')) throw new Error('Duplicate pnpm archive member');
      entries.set(relative, Buffer.from(tar.subarray(offset + 512, offset + 512 + size)));
    }
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  const pkg = JSON.parse(entries.get('package.json')?.toString('utf8') ?? '{}');
  if (pkg.name !== 'pnpm' || pkg.version !== pin.version || pkg.type !== 'commonjs' || !entries.has('bin/pnpm.cjs')) throw new Error('Invalid pinned pnpm archive metadata');
  return entries;
}
async function regularFile(root, relative) {
  let cursor = path.resolve(root);
  if ((await lstat(cursor)).isSymbolicLink()) throw new Error('pnpm directory must not be a symlink');
  for (const part of relative.split('/')) { cursor = path.join(cursor, part); if ((await lstat(cursor)).isSymbolicLink()) throw new Error('pnpm member must not be a symlink'); }
  if (!(await lstat(cursor)).isFile()) throw new Error('pnpm member is not a file');
  return readFile(cursor);
}
export async function verifyPnpmDistribution(toolRoot, bytes, pin = PNPM_PIN) {
  const entries = archiveEntries(bytes, pin);
  for (const [name, expected] of entries) {
    let actual;
    try { actual = await regularFile(toolRoot, name); } catch (error) { throw new Error('Pinned pnpm member missing/unsafe: ' + name + ': ' + error.message); }
    if (!actual.equals(expected)) throw new Error('Noncanonical pinned pnpm member: ' + name + '; preserved existing tool, use explicit --download-replace after review');
  }
  // Additional executable/package files could alter Node resolution, so refuse them too.
  async function walk(relative = '') {
    for (const item of await readdir(path.join(toolRoot, relative), { withFileTypes: true })) {
      const name = relative ? relative + '/' + item.name : item.name;
      if (item.isSymbolicLink()) throw new Error('Additional pnpm symlink refused');
      if (item.isDirectory()) await walk(name);
      else if (item.isFile() && !entries.has(name)) throw new Error('Additional pnpm distribution member: ' + name);
    }
  }
  await walk();
  return { version: pin.version, integrity: pin.integrity, files: entries.size, scope: 'reviewed npm archive byte equality; publisher identity/signature not independently verified' };
}
export function checkVersion(result, expected = PNPM_PIN.version) {
  if (result.error || result.status !== 0 || result.stdout?.trim() !== expected) throw new Error('Pinned pnpm runtime version mismatch/unavailable');
}
export async function checkedTool(root, toolRoot = path.join(root, '.tools/pnpm10')) {
  const pin = await expectedPnpm(root);
  let bytes;
  try { bytes = await readFile(path.join(root, '.tools/pnpm10.tgz')); } catch { throw new Error('Reviewed pnpm archive missing; explicit bootstrap --download required (no automatic network)'); }
  const evidence = await verifyPnpmDistribution(toolRoot, bytes, pin);
  const executable = path.join(toolRoot, 'bin/pnpm.cjs');
  checkVersion(spawnSync(process.execPath, [executable, '--version'], { cwd: root, encoding: 'utf8', env: { ...process.env, COREPACK_ENABLE_NETWORK: '0', npm_config_manage_package_manager_versions: 'false' } }), pin.version);
  return { executable, evidence };
}
async function downloadPinned(root, replace) {
  const pin = await expectedPnpm(root), tools = path.join(root, '.tools'), target = path.join(tools, 'pnpm10');
  await mkdir(tools, { recursive: true });
  if ((await lstat(tools)).isSymbolicLink()) throw new Error('Tool cache directory must not be a symlink');
  let exists = false;
  try { const found = await lstat(target); if (found.isSymbolicLink() || !found.isDirectory()) throw new Error('Existing tool target is not a regular directory'); exists = true; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (exists && !replace) throw new Error('Existing pnpm is never overwritten implicitly; first --check or explicit --download-replace');
  const metadata = await fetch(pin.metadata, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!metadata.ok || metadata.url !== pin.metadata) throw new Error('Fixed pnpm metadata host request failed');
  validateMetadata(await metadata.json(), pin);
  const response = await fetch(pin.tarball, { redirect: 'error', signal: AbortSignal.timeout(60000) });
  if (!response.ok || response.url !== pin.tarball) throw new Error('Fixed pnpm archive host request failed');
  const bytes = Buffer.from(await response.arrayBuffer()), entries = archiveEntries(bytes, pin);
  const staging = path.join(tools, 'pnpm10-staging-' + randomUUID()), backup = path.join(tools, 'pnpm10-backup-' + randomUUID());
  await mkdir(staging);
  try {
    for (const [name, data] of entries) { const file = path.join(staging, name); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, data, { flag: 'wx' }); }
    await verifyPnpmDistribution(staging, bytes, pin);
    if (exists) {
      // Explicit replacement still inspects metadata first; old bytes are preserved in the backup.
      await readFile(path.join(target, 'package.json'), 'utf8');
      await rename(target, backup);
    }
    try { await rename(staging, target); } catch (error) { if (exists) await rename(backup, target); throw error; }
    const archive = path.join(tools, 'pnpm10.tgz'), temp = archive + '.' + randomUUID() + '.partial';
    try { const old = await lstat(archive); if (old.isSymbolicLink() || !old.isFile()) throw new Error('Existing archive is not a regular file'); await readFile(archive); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    await writeFile(temp, bytes, { flag: 'wx' }); await rename(temp, archive);
    return { installed: target, preservedBackup: exists ? backup : null };
  } finally { await rm(staging, { recursive: true, force: true }); }
}
export async function bootstrap(args = process.argv.slice(2), root = path.resolve('.')) {
  if (Number(process.versions.node.split('.')[0]) !== 24) throw new Error('Node.js 24 LTS is required');
  if (args.some(arg => !['--check', '--download', '--download-replace', '--install-dependencies'].includes(arg)) || (args.includes('--download') && args.includes('--download-replace'))) throw new Error('Usage: bootstrap.mjs [--check] [--download|--download-replace] [--install-dependencies]');
  if (args.includes('--download') || args.includes('--download-replace')) await downloadPinned(root, args.includes('--download-replace'));
  const tool = await checkedTool(root);
  if (args.includes('--install-dependencies')) {
    const result = spawnSync(process.execPath, [tool.executable, 'install', '--frozen-lockfile', '--ignore-scripts'], { cwd: root, stdio: 'inherit', env: { ...process.env, PNPM_MAX_WORKERS: '1', npm_config_manage_package_manager_versions: 'false' } });
    if (result.error || result.status !== 0) throw new Error('Explicit frozen dependency install failed');
  }
  return { status: 'PASS', ...tool.evidence, dependencyInstallation: args.includes('--install-dependencies') ? 'explicitly requested' : 'NOT_RUN' };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(await bootstrap())); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
