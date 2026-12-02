import type { PlatformState } from '@anygrok/domain';
import { assertStateTransition } from './invariants.js';
import type { MemoryStoreOptions, PlatformStore } from './store.js';
import { assertDemo, positiveInteger, StoreError } from './errors.js';
import { cloneState, detachResult, DEFAULT_MAX_STATE_BYTES } from './json.js';
import { runCallback, SerialQueue } from './serial.js';
/** Test/demo only. No restart durability and never a production wallet. */
export class MemoryStore implements PlatformStore {
    private state: PlatformState;
    private readonly queue = new SerialQueue();
    private readonly timeoutMs: number;
    private readonly maxBytes: number;
    constructor(options: MemoryStoreOptions) {
        assertDemo(options.demo);
        this.timeoutMs = positiveInteger(options.transactionTimeoutMs, 5000, 'transactionTimeoutMs');
        this.maxBytes = positiveInteger(options.maxStateBytes, DEFAULT_MAX_STATE_BYTES, 'maxStateBytes', 128 * 1024 * 1024);
        this.state = cloneState(options.seed, this.maxBytes);
        assertStateTransition(this.state, this.state);
        if (this.state.demo !== true)
            throw new StoreError('DEMO_ONLY', 'MemoryStore requires a demo-only initial state.');
    }
    async read(): Promise<PlatformState> { return this.queue.run(async () => cloneState(this.state, this.maxBytes)); }
    async transaction<T>(fn: (state: PlatformState) => T | Promise<T>): Promise<T> {
        return this.queue.run(async () => {
            const draft = cloneState(this.state, this.maxBytes);
            const result = await runCallback(() => fn(draft), this.timeoutMs);
            const commit = cloneState(draft, this.maxBytes);
            if (commit.demo !== true)
                throw new StoreError('DEMO_ONLY', 'MemoryStore cannot commit non-demo state.');
            assertStateTransition(this.state, commit);
            const detached = detachResult(result);
            this.state = commit;
            return detached;
        });
    }
    async close(): Promise<void> { return this.queue.close(async () => undefined); }
}

