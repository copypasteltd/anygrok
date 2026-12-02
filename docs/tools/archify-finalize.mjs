import { spawnSync } from 'node:child_process';
const node = process.execPath;
const cli = 'C:/dsh/data/skills/ai-software-archify/bin/archify.mjs';
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const args = process.argv.slice(2);
const run = spawnSync(node, [cli, ...args], { encoding: 'utf8', env: {...process.env, ARCHIFY_CHROME: edge}, windowsHide: true, maxBuffer: 8*1024*1024 });
process.stdout.write(run.stdout ?? '');
process.stderr.write(run.stderr ?? '');
process.exitCode = run.status ?? 1;
