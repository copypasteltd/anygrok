/** Storage errors are deliberately free of credentials, database URLs and payloads. */
export type StoreErrorCode = 'STORE_CLOSED' | 'STORE_REENTRANT' | 'DEMO_ONLY' | 'INVALID_CONFIG' | 'INVALID_STATE' | 'INVALID_RESULT' | 'STATE_CORRUPT' | 'STATE_TOO_LARGE' | 'UNSAFE_PATH' | 'UNSAFE_PERMISSIONS' | 'LOCK_TIMEOUT' | 'LOCK_LOST' | 'TRANSACTION_TIMEOUT' | 'DATABASE_ERROR' | 'COMMIT_UNCERTAIN';
export class StoreError extends Error {
    constructor(readonly code: StoreErrorCode, message: string) {
        super(message);
        this.name = 'StoreError';
    }
}
export function hasCode(error: unknown, code: string): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}
export function assertDemo(demo: boolean): void {
    if (demo !== true || process.env.NODE_ENV === 'production') {
        throw new StoreError('DEMO_ONLY', 'MemoryStore and FileStore require explicit demo=true and are forbidden in production.');
    }
}
export function positiveInteger(value: number | undefined, fallback: number, name: string, max = 60000): number {
    const resolved = value ?? fallback;
    if (!Number.isSafeInteger(resolved) || resolved <= 0 || resolved > max) {
        throw new StoreError('INVALID_CONFIG', name + ' must be a positive bounded integer.');
    }
    return resolved;
}

