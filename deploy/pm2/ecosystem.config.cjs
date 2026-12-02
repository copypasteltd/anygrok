// Optional native process supervision, NOT another gateway/DB/queue stack.
// Do not run these alongside the same systemd units. No installer is provided.
// Run as a dedicated non-root identity with audited OS ACLs; PM2 is not a sandbox.
const path = require('node:path');
const root = process.env.ANYGROK_RELEASE_ROOT;
if (!root || !path.isAbsolute(root) || /[\r\n\0]/.test(root)) throw new Error('Explicit absolute ANYGROK_RELEASE_ROOT required');
const app = (name, entry) => ({
  name, cwd: root,
  script: path.join(root, 'apps', entry, 'dist', 'main.js'),
  node_args: ['--conditions=production'],
  interpreter: process.execPath,
  exec_mode: 'fork', instances: 1,
  watch: false, autorestart: false,
  kill_timeout: 90000,
  env: { NODE_ENV: 'production', ANYGROK_MODE: 'native', STORE_DRIVER: 'postgres', HOST: '127.0.0.1' },
});
module.exports = { apps: [app('anygrok-api', 'api'), app('anygrok-worker', 'worker')] };
// No Sub2API entry: it stays a single separately-identified native systemd writer.
// Inherit only service-specific approved environment; never paste secret literals here.
// Release CLI systemd runbook does NOT operate PM2. PM2 deployments need manual reviewed actions.
