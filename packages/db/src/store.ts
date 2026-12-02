import type { PlatformState } from '@anygrok/domain';
import type { PreparedUnitPort } from './prepared-unit-port.js';
/**
 * One serial, atomic aggregate transaction. Callback must do local domain work only:
 * no HTTP, filesystem I/O, nested store calls, timers or external side effects.
 * Reads, committed state, and callback results never share references with callers.
 */
export interface PlatformStore {
    read(): Promise<PlatformState>;
    transaction<T>(fn: (state: PlatformState) => T | Promise<T>): Promise<T>;
    close(): Promise<void>;
}
export interface StoreOptions {
    seed: PlatformState;
    /** Explicit opt-in, never inferred from NODE_ENV. */
    demo: boolean;
    transactionTimeoutMs?: number;
    maxStateBytes?: number;
}
export interface MemoryStoreOptions extends StoreOptions {
}
export interface FileStoreOptions extends StoreOptions {
    filePath: string;
    /** The private, caller-owned runtime directory; defaults to filePath's parent. */
    rootPath?: string;
    lockTimeoutMs?: number;
    leaseMs?: number;
}
export interface PostgresStoreOptions extends StoreOptions {
    databaseUrl: string;
    /** Required in non-demo mode; stable identity namespace, never request-controlled. */
    environment?: string;
    preparedUnitPort?: PreparedUnitPort;
    /** Defense in depth; root configuration must reject native and business DB identity equality. */
    nativeDatabaseUrl?: string;
    lockTimeoutMs?: number;
}
export type CreateStoreOptions = StoreOptions & ({
    driver: 'memory';
} | {
    driver: 'file';
    filePath?: string;
    rootPath?: string;
    lockTimeoutMs?: number;
    leaseMs?: number;
} | {
    driver: 'postgres';
    databaseUrl: string;
    environment?: string;
    preparedUnitPort?: PreparedUnitPort;
    nativeDatabaseUrl?: string;
    lockTimeoutMs?: number;
});

