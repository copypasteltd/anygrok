import path from 'node:path';
import { MemoryStore } from './memory-store.js';
import { FileStore } from './file-store.js';
import { PostgresStore } from './postgres-store.js';
import type { CreateStoreOptions, PlatformStore } from './store.js';
import { StoreError } from './errors.js';
export type { PlatformStore, StoreOptions, MemoryStoreOptions, FileStoreOptions, PostgresStoreOptions, CreateStoreOptions } from './store.js';
export { StoreError } from './errors.js';
export {SafeFiles,fsyncDirectory} from './safe-files.js';
export {FileLock} from './file-lock.js';
export {windowsPermissions} from './windows-permissions.js';
export {parseEnvelope,canonicalJson} from './json.js';
export type { StoreErrorCode } from './errors.js';
export { MemoryStore } from './memory-store.js';
export { FileStore } from './file-store.js';
export { PostgresStore, validateBusinessDatabaseUrl,openReadOnlyBusinessDatabase } from './postgres-store.js';
export { RelationalUnitOfWork, RelationalRepositories, RELATIONAL_MAPPING_VERSION, NORMALIZED_CORE_TABLES } from './relational.js';
export type { RelationalTransaction, RelationalConnection, IntegrationInstance, NativeSource, GatewayMapping } from './relational.js';
export { assertStateTransition } from './invariants.js';
export * from './backup.js';
export * from './financial-repositories.js';
export * from './normalized-unit.js';
export {normalizedDigest} from './normalized-validation.js';
export * from './normalized-plan.js';
export * from './prepared-unit-port.js';
export * from './normalized-proposal-context.js';
export * from './normalized-session-admission.js';
export * from './normalized-verifier-service.js';
export * from './normalized-source-port.js';
export * from './receipt-registry.js';
export * from './receipt-replay.js';
export * from './original-receipt-http.js';
export * from './key-delivery-replay.js';
export * from './key-rotation-replay.js';
export * from './supply-refresh-replay.js';
export * from './refund-control-replay.js';
export * from './bonus-subsidy-replay.js';
export * from './bonus-subsidy-source-validation.js';
export * from './bonus-subsidy-mapper.js';
export * from './denied-audit-replay.js';
export * from './local-maintenance-replay.js';
export * from './weekly-replay.js';
export * from './usage-scan-replay.js';
export * from './usage-scan-source.js';
export * from './usage-scan-config.js';
export * from './usage-scan-mapper.js';
export {parseNativeKeyVerifierPolicy,requireNativeKeyVerifierPolicyBootstrap} from './native-key-policy-config.js';
export type {NormalizedRows,NormalizedTable,NormalizedChange} from './normalized-schema.js';
export type {TrustedNormalizedEvidence,TrustedEvidenceLookup} from './normalized-source-validation.js';
/** Shared by API and worker: pass the SAME filePath or dedicated business URL. */
export async function createStore(options: CreateStoreOptions): Promise<PlatformStore> {
    switch (options.driver) {
        case 'memory': return new MemoryStore(options);
        case 'file': return FileStore.open({ ...options, filePath: options.filePath ?? path.resolve('.runtime/platform.runtimestate') });
        case 'postgres': return PostgresStore.open(options);
        default: throw new StoreError('INVALID_CONFIG', 'Unknown storage driver; no automatic fallback is permitted.');
    }
}

