import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import { StoreError } from './errors.js';
const context = new AsyncLocalStorage<readonly symbol[]>();
/** FIFO queue, including reads; a rejected transaction cannot poison the queue. */
export class SerialQueue {
    private readonly id = Symbol('store');
    private tail: Promise<unknown> = Promise.resolve();
    private closing = false;
    private closeResult: Promise<void> | undefined;
    private assertNotNested(): void {
        if (context.getStore()?.includes(this.id))
            throw new StoreError('STORE_REENTRANT', 'Nested store calls inside a transaction are forbidden.');
    }
    run<T>(work: () => Promise<T>): Promise<T> {
        this.assertNotNested();
        if (this.closing)
            return Promise.reject(new StoreError('STORE_CLOSED', 'Store is closed.'));
        const result = this.tail.then(() => context.run([...(context.getStore() ?? []), this.id], work));
        this.tail = result.then(() => undefined, () => undefined);
        return result;
    }
    close(finalize: () => Promise<void>): Promise<void> {
        this.assertNotNested();
        if (this.closeResult)
            return this.closeResult;
        this.closing = true;
        this.closeResult = this.tail.then(finalize);
        this.tail = this.closeResult.then(() => undefined, () => undefined);
        return this.closeResult;
    }
}
export async function runCallback<T>(work: () => T | Promise<T>, timeoutMs: number): Promise<T> {
    const start = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new StoreError('TRANSACTION_TIMEOUT', 'Local transaction callback exceeded its deadline; state was not committed.')), timeoutMs);
    });
    try {
        const result = await Promise.race([Promise.resolve().then(work), timeout]);
        if (performance.now() - start >= timeoutMs)
            throw new StoreError('TRANSACTION_TIMEOUT', 'Local transaction callback exceeded its deadline; state was not committed.');
        return result;
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
}

