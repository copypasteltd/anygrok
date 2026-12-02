import { randomUUID } from 'node:crypto';
import { readdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { PlatformState } from '@anygrok/domain';
import { assertStateTransition } from './invariants.js';
import type { FileStoreOptions, PlatformStore } from './store.js';
import { assertDemo, positiveInteger, StoreError, hasCode } from './errors.js';
import { canonicalJson, cloneState, detachResult, DEFAULT_MAX_STATE_BYTES, makeEnvelope, nextRevision, parseEnvelope, type StateEnvelope } from './json.js';
import { SerialQueue, runCallback } from './serial.js';
import { SafeFiles, fsyncDirectory } from './safe-files.js';
import { FileLock } from './file-lock.js';
// Fair local FIFO across multiple instances; cross-process exclusion is still the wx lock.
const localQueues = new Map<string, SerialQueue>();
function localQueue(filePath: string): SerialQueue {
    const key = process.platform === "win32" ? filePath.toLowerCase() : filePath;
    let queue = localQueues.get(key);
    if (!queue) {
        queue = new SerialQueue();
        localQueues.set(key, queue);
    }
    return queue;
}
/** Durable development path, not a production database. Open with FileStore.open. */
export class FileStore implements PlatformStore {
    private readonly queue = new SerialQueue();
    private readonly timeoutMs: number;
    private readonly lockTimeoutMs: number;
    private readonly leaseMs: number;
    private readonly maxBytes: number;
    private constructor(private readonly files: SafeFiles, options: FileStoreOptions) {
        this.timeoutMs = positiveInteger(options.transactionTimeoutMs, 5000, 'transactionTimeoutMs');
        this.lockTimeoutMs = positiveInteger(options.lockTimeoutMs, 5000, 'lockTimeoutMs');
        this.leaseMs = positiveInteger(options.leaseMs, 30000, 'leaseMs');
        if (this.leaseMs < 100)
            throw new StoreError('INVALID_CONFIG', 'leaseMs must be at least 100ms.');
        this.maxBytes = positiveInteger(options.maxStateBytes, DEFAULT_MAX_STATE_BYTES, 'maxStateBytes', 128 * 1024 * 1024);
    }
    static async open(options: FileStoreOptions): Promise<FileStore> {
        assertDemo(options.demo);
        const files = await SafeFiles.prepare(options.filePath, options.rootPath);
        const store = new FileStore(files, options);
        const seed = makeEnvelope(options.seed, '0', store.maxBytes);
        assertStateTransition(seed.payload, seed.payload);
        if (seed.payload.demo !== true)
            throw new StoreError('DEMO_ONLY', 'FileStore requires a demo-only initial state.');
        await store.locked(async (lock) => {
            await store.cleanupUncommittedTemps();
            const existing = await store.load();
            if (existing) assertStateTransition(existing.payload, existing.payload);
            if (!existing)
                await store.write(seed, lock);
            else if (!existing.payload.demo)
                throw new StoreError('DEMO_ONLY', 'Non-demo state must not be opened by FileStore.');
        });
        return store;
    }
    private async locked<T>(work: (lock: FileLock) => Promise<T>): Promise<T> {
        return localQueue(this.files.filePath).run(async () => {
            const lock = await FileLock.acquire(this.files, this.lockTimeoutMs, this.leaseMs);
            try {
                return await work(lock);
            }
            finally {
                await lock.release();
            }
        });
    }
    private async load(): Promise<StateEnvelope | undefined> {
        const record = await this.files.read(this.files.filePath, this.maxBytes + 2048);
        return record ? parseEnvelope(record.text, this.maxBytes) : undefined;
    }
    private async required(): Promise<StateEnvelope> {
        const value = await this.load();
        if (!value)
            throw new StoreError('STATE_CORRUPT', 'Initialized snapshot was removed; refusing to recreate or reseed.');
        return value;
    }
    private async cleanupUncommittedTemps(): Promise<void> {
        const base = path.basename(this.files.filePath) + '.tmp.';
        const names = await readdir(path.dirname(this.files.filePath));
        for (const name of names) {
            if (!name.startsWith(base) || !/^[a-f0-9-]{36}$/.test(name.slice(base.length)))
                continue;
            const target = path.join(path.dirname(this.files.filePath), name);
            const stat = await this.files.check(target, true);
            if (stat)
                await this.files.removeOwned(target, stat);
        }
        // Never adopt a temp, even if its digest is valid: rename alone is the commit point.
    }
    private async write(envelope: StateEnvelope, lock: FileLock): Promise<void> {
        await lock.assertOwned();
        const target = this.files.filePath;
        const temporary = target + '.tmp.' + randomUUID();
        const handle = await this.files.create(temporary);
        const temporaryStat = await handle.stat();
        let renamed = false;
        try {
            await handle.writeFile(canonicalJson(envelope), 'utf8');
            await handle.sync();
            await handle.close();
            await lock.assertOwned();
            await this.files.check(target, true);
            await this.files.check(temporary);
            // Same-directory replacement: no unlink-before-rename and no partial snapshot.
            for (let attempt = 0;; attempt++) {
                try {
                    await rename(temporary, target);
                    break;
                }
                catch (error) {
                    // Windows readers/AV may momentarily hold delete-sharing restrictions.
                    // Keep the old file intact; retry only recognized sharing failures, never unlink.
                    if (process.platform !== "win32" || attempt >= 9 || !["EPERM", "EACCES", "EBUSY"].some(code => hasCode(error, code)))
                        throw error;
                    await lock.assertOwned();
                    if (!(await this.files.check(temporary, true)))
                        throw new StoreError("COMMIT_UNCERTAIN", "Rename result is uncertain; refusing to replay it.");
                    await this.files.check(target, true);
                    await delay(Math.min(250, 10 * 2 ** attempt));
                }
            }
            renamed = true;
            await fsyncDirectory(path.dirname(target));
        }
        catch (error) {
            if (renamed)
                throw new StoreError('COMMIT_UNCERTAIN', 'Snapshot was atomically replaced but durability acknowledgement failed; read before retrying.');
            throw error;
        }
        finally {
            await handle.close().catch(() => undefined);
            if (!renamed)
                await this.files.removeOwned(temporary, temporaryStat);
        }
    }
    async read(): Promise<PlatformState> {
        return this.queue.run(() => this.locked(async () => cloneState((await this.required()).payload, this.maxBytes)));
    }
    async transaction<T>(fn: (state: PlatformState) => T | Promise<T>): Promise<T> {
        return this.queue.run(() => this.locked(async (lock) => {
            await this.cleanupUncommittedTemps();
            const previous = await this.required();
            const draft = cloneState(previous.payload, this.maxBytes);
            const result = await runCallback(() => fn(draft), this.timeoutMs);
            const next = makeEnvelope(draft, nextRevision(previous.revision), this.maxBytes);
            if (next.payload.demo !== true)
                throw new StoreError('DEMO_ONLY', 'FileStore cannot commit non-demo state.');
            assertStateTransition(previous.payload, next.payload);
            const detached = detachResult(result);
            await this.write(next, lock);
            return detached;
        }));
    }
    async close(): Promise<void> { return this.queue.close(async () => undefined); }
}

