import { buildApp } from './app.js';
const runtime = await buildApp();
await runtime.app.listen(runtime.config.port, runtime.config.host);
console.log(JSON.stringify({ service: 'anygrok-api', mode: runtime.config.mode, url: `http://${runtime.config.host}:${runtime.config.port}`, live_payments: false, live_payouts: false }));
let closing = false;
const close = async () => { if (closing)
    return; closing = true; await runtime.close(); process.exitCode = 0; };
process.once('SIGTERM', () => { void close(); });
process.once('SIGINT', () => { void close(); });

