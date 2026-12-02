import { FileStore } from '../src/file-store.js';
import { seed } from './store-cases.js';
const filePath = process.argv[2]!;
const mode = process.argv[3]!;
if (mode === 'pid') {
    console.log(process.pid);
    process.exit(0);
}
const store = await FileStore.open({ seed: seed(), demo: true, filePath, leaseMs: 100, lockTimeoutMs: 20000 });
if (mode === 'crash') {
    await store.transaction(state => { state.revision = 'uncommitted-crash'; process.exit(31); });
}
else {
    for (let i = 0; i < Number(process.argv[4] ?? '1'); i++) {
        await store.transaction(state => { state.revision = (BigInt(state.revision) + 1n).toString(); });
    }
}
await store.close();

