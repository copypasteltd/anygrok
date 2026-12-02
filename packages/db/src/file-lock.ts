import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import type { FileHandle } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import { SafeFiles } from './safe-files.js';
import { StoreError, hasCode } from './errors.js';
interface LockOwner {
    version: 1;
    host: string;
    pid: number;
    nonce: string;
    createdAt: number;
    leaseMs: number;
}
function parseOwner(text: string): LockOwner | undefined {
    try {
        const owner = JSON.parse(text) as LockOwner;
        return owner.version === 1 && typeof owner.host === 'string' && Number.isSafeInteger(owner.pid) && owner.pid > 0 && typeof owner.nonce === 'string' && /^[a-f0-9-]{36}$/.test(owner.nonce) && Number.isSafeInteger(owner.createdAt) && Number.isSafeInteger(owner.leaseMs) && owner.leaseMs > 0 && owner.leaseMs <= 60000 ? owner : undefined;
    }
    catch {
        return undefined;
    }
}
function definitelyDead(owner: LockOwner): boolean {
    if (owner.host !== hostname())
        return false;
    try {
        process.kill(owner.pid, 0);
        return false;
    }
    catch (error) {
        return hasCode(error, 'ESRCH');
    } // EPERM and PID reuse must block, not steal.
}
/** wx lock for trusted local demo directories, never NFS/shared-host production. */
export class FileLock {
    private timer: ReturnType<typeof setInterval> | undefined;
    private heartbeatWork: Promise<void> | undefined;
    private lost = false;
    private released = false;
    private constructor(private readonly files: SafeFiles, private readonly handle: FileHandle, private readonly owner: LockOwner) {
        this.timer = setInterval(() => {
            if (this.heartbeatWork)
                return;
            this.heartbeatWork = this.heartbeat().catch(() => { this.lost = true; }).finally(() => { this.heartbeatWork = undefined; });
        }, Math.max(20, Math.floor(owner.leaseMs / 3)));
        this.timer.unref();
    }
    static async acquire(files: SafeFiles, timeoutMs: number, leaseMs: number): Promise<FileLock> {
        const started = performance.now();
        const lockPath = files.filePath + '.lock';
        while (true) {
            if (!(await files.check(lockPath + '.reap', true))) {
                let handle: FileHandle | undefined;
                try {
                    handle = await files.create(lockPath);
                }
                catch (error) {
                    if (!hasCode(error, 'EEXIST'))
                        throw error;
                }
                if (handle) {
                    const owner: LockOwner = { version: 1, host: hostname(), pid: process.pid, nonce: randomUUID(), createdAt: Date.now(), leaseMs };
                    const stat = await handle.stat();
                    try {
                        await handle.writeFile(JSON.stringify(owner), 'utf8');
                        await handle.sync();
                        // A reaper may have started between the guard check and our wx open.
                        if (await files.check(lockPath + '.reap', true)) {
                            await handle.close();
                            await files.removeOwned(lockPath, stat);
                        }
                        else {
                            return new FileLock(files, handle, owner);
                        }
                    }
                    catch (error) {
                        await handle.close().catch(() => undefined);
                        await files.removeOwned(lockPath, stat).catch(() => undefined);
                        throw error;
                    }
                }
                else {
                    await FileLock.reapDeadOwner(files);
                }
            }
            if (performance.now() - started >= timeoutMs)
                throw new StoreError('LOCK_TIMEOUT', 'Runtime file is locked; live, foreign, malformed or uncertain owners are never stolen.');
            await delay(Math.min(25, Math.max(1, timeoutMs - (performance.now() - started))));
        }
    }
    private static async reapDeadOwner(files: SafeFiles): Promise<void> {
        const lockPath = files.filePath + '.lock';
        const candidate = await files.read(lockPath, 4096, true);
        if (!candidate)
            return;
        const owner = parseOwner(candidate.text);
        if (!owner || Date.now() - candidate.stat.mtimeMs <= owner.leaseMs || !definitelyDead(owner))
            return;
        const guardPath = lockPath + '.reap';
        let guard: FileHandle;
        try {
            guard = await files.create(guardPath);
        }
        catch (error) {
            if (hasCode(error, 'EEXIST'))
                return;
            throw error;
        }
        const guardStat: Stats = await guard.stat();
        try {
            await guard.writeFile(JSON.stringify({ nonce: randomUUID(), pid: process.pid, host: hostname() }), 'utf8');
            await guard.sync();
            const current = await files.read(lockPath, 4096, true);
            if (!current)
                return;
            const currentOwner = parseOwner(current.text);
            if (currentOwner?.nonce !== owner.nonce || currentOwner.pid !== owner.pid || currentOwner.host !== owner.host || Date.now() - current.stat.mtimeMs <= currentOwner.leaseMs || !definitelyDead(currentOwner))
                return;
            await files.removeOwned(lockPath, current.stat);
        }
        finally {
            await guard.close();
            await files.removeOwned(guardPath, guardStat);
        }
        // A crash leaving .reap is deliberately fail-closed: an operator must verify
        // all writers stopped before removing it. Never recursively steal reapers.
    }
    private async heartbeat(): Promise<void> {
        await this.assertOwned();
        const now = new Date();
        await this.handle.utimes(now, now);
    }
    async assertOwned(): Promise<void> {
        if (this.released || this.lost)
            throw new StoreError('LOCK_LOST', 'Runtime lock ownership was lost.');
        const record = await this.files.read(this.files.filePath + '.lock', 4096, true);
        const current = record && parseOwner(record.text);
        if (!current || current.nonce !== this.owner.nonce || current.pid !== this.owner.pid || current.host !== this.owner.host) {
            this.lost = true;
            throw new StoreError('LOCK_LOST', 'Runtime lock ownership was lost.');
        }
    }
    async release(): Promise<void> {
        if (this.released)
            return;
        if (this.timer)
            clearInterval(this.timer);
        await this.heartbeatWork;
        try {
            await this.assertOwned();
            const stat = await this.handle.stat();
            await this.handle.close();
            await this.files.removeOwned(this.files.filePath + '.lock', stat);
        }
        finally {
            this.released = true;
            await this.handle.close().catch(() => undefined);
        }
    }
}

