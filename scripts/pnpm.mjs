import { spawnSync } from 'node:child_process';
import { lstat, realpath, access } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkedTool } from './bootstrap.mjs';

export async function resolvePnpm(root, env = process.env) {
  const bundled = path.join(root, '.tools/pnpm10');
  try { await lstat(bundled); return checkedTool(root, bundled); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const names = process.platform === 'win32' ? ['pnpm.cmd', 'pnpm.exe', 'pnpm'] : ['pnpm'];
  const candidates = env.PNPM_EXECUTABLE ? [env.PNPM_EXECUTABLE] : (env.PATH ?? '').split(path.delimiter).flatMap(dir => names.map(name => path.join(dir, name)));
  for (const candidate of candidates) {
    try { await access(candidate); } catch { continue; }
    const resolved = await realpath(candidate);
    const scripts = [resolved, path.join(path.dirname(resolved), 'node_modules/pnpm/bin/pnpm.cjs')];
    for (const executable of scripts) {
      if (path.basename(executable) !== 'pnpm.cjs' || path.basename(path.dirname(executable)) !== 'bin') continue;
      try { await access(executable); } catch { continue; }
      return checkedTool(root, path.dirname(path.dirname(executable)));
    }
    throw new Error('PATH pnpm launcher cannot be tied to a reviewed SRI distribution; use explicit bootstrap');
  }
  throw new Error('Pinned pnpm unavailable; explicit bootstrap --download is required');
}
export async function runPnpm(args, root = path.resolve('.')) {
  if (Number(process.versions.node.split('.')[0]) !== 24) throw new Error('Node.js 24 LTS is required');
  const tool = await resolvePnpm(root);
  const result = spawnSync(process.execPath, [tool.executable, ...args], { cwd: root, stdio: 'inherit', env: { ...process.env, COREPACK_ENABLE_NETWORK: '0', npm_config_manage_package_manager_versions: 'false' } });
  if (result.error) throw result.error;
  return result.status ?? 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { process.exitCode = await runPnpm(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
