import { createHash } from 'node:crypto';
import { upgradePlatformState, type PlatformState } from '@anygrok/domain';
import { StoreError } from './errors.js';
export const DEFAULT_MAX_STATE_BYTES = 32 * 1024 * 1024;
const FORMAT = 'anygrok-runtime-state';
export const ENVELOPE_VERSION = 1;
function wellFormedUtf16(value: string): boolean {
    for (let index = 0; index < value.length; index++) {
        const code = value.charCodeAt(index);
        if (code >= 0xd800 && code <= 0xdbff) {
            const next = value.charCodeAt(++index);
            if (!(next >= 0xdc00 && next <= 0xdfff))
                return false;
        }
        else if (code >= 0xdc00 && code <= 0xdfff)
            return false;
    }
    return true;
}
/** Only exact JSON data: decimals, rates and int64 IDs must already be strings. */
export function canonicalJson(value: unknown): string {
    const seen = new Set<object>();
    let nodes = 0;
    function encode(item: unknown, depth: number): string {
        if (++nodes > 1000000 || depth > 150)
            throw new StoreError('INVALID_STATE', 'State nesting or node budget exceeded.');
        if (item === null)
            return 'null';
        if (typeof item === 'string') {
            if (!wellFormedUtf16(item) || item.includes(String.fromCharCode(0)))
                throw new StoreError('INVALID_STATE', 'PostgreSQL-compatible strings must be well-formed Unicode without NUL.');
            return JSON.stringify(item);
        }
        if (typeof item === 'boolean')
            return JSON.stringify(item);
        if (typeof item === 'number') {
            if (!Number.isSafeInteger(item) || Object.is(item, -0)) {
                throw new StoreError('INVALID_STATE', 'Only exact safe integer JSON numbers are permitted; money must be decimal strings.');
            }
            return String(item);
        }
        if (typeof item !== 'object')
            throw new StoreError('INVALID_STATE', 'State must contain JSON values only.');
        if (seen.has(item))
            throw new StoreError('INVALID_STATE', 'Cyclic state is not serializable.');
        if (Object.getOwnPropertySymbols(item).length)
            throw new StoreError('INVALID_STATE', 'Symbol state properties are forbidden.');
        seen.add(item);
        try {
            if (Array.isArray(item)) {
                const keys = Object.keys(item);
                if (keys.length !== item.length || keys.some((key, index) => key !== String(index))) {
                    throw new StoreError('INVALID_STATE', 'Sparse arrays and array properties are forbidden.');
                }
                return '[' + keys.map(key => {
                    const descriptor = Object.getOwnPropertyDescriptor(item, key)!;
                    if (!('value' in descriptor))
                        throw new StoreError('INVALID_STATE', 'State accessors are forbidden.');
                    return encode(descriptor.value, depth + 1);
                }).join(',') + ']';
            }
            const prototype = Object.getPrototypeOf(item);
            if (prototype !== Object.prototype && prototype !== null)
                throw new StoreError('INVALID_STATE', 'State must use plain objects, not class instances.');
            const descriptors = Object.getOwnPropertyDescriptors(item);
            return '{' + Object.keys(descriptors).sort().map(key => {
                const descriptor = descriptors[key]!;
                if (!descriptor.enumerable || !('value' in descriptor))
                    throw new StoreError('INVALID_STATE', 'Non-data state properties are forbidden.');
                return encode(key, depth + 1) + ':' + encode(descriptor.value, depth + 1);
            }).join(',') + '}';
        }
        finally {
            seen.delete(item);
        }
    }
    return encode(value, 0);
}
export function cloneState(value: PlatformState, maxBytes = DEFAULT_MAX_STATE_BYTES): PlatformState {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new StoreError('INVALID_STATE', 'PlatformState must be an object.');
    const text = canonicalJson(value);
    if (Buffer.byteLength(text, 'utf8') > maxBytes)
        throw new StoreError('STATE_TOO_LARGE', 'State exceeds the configured byte budget.');
    const cloned = JSON.parse(text) as PlatformState;
    if (cloned.schemaVersion !== 1)
        throw new StoreError('INVALID_STATE', 'PlatformState schemaVersion must be 1.');
    try { return upgradePlatformState(cloned); }
    catch { throw new StoreError('INVALID_STATE', 'Persisted state collections have invalid shapes.'); }
}
export function detachResult<T>(value: T): T {
    try {
        return structuredClone(value);
    }
    catch {
        throw new StoreError('INVALID_RESULT', 'Transaction results must be cloneable data.');
    }
}
export interface StateEnvelope {
    format: typeof FORMAT;
    version: typeof ENVELOPE_VERSION;
    revision: string;
    digest: string;
    payload: PlatformState;
}
function digestOf(revision: string, payload: PlatformState): string {
    const text = canonicalJson({ format: FORMAT, version: ENVELOPE_VERSION, revision, payload });
    return 'sha256:' + createHash('sha256').update(text, 'utf8').digest('hex');
}
export function makeEnvelope(state: PlatformState, revision: string, maxBytes = DEFAULT_MAX_STATE_BYTES): StateEnvelope {
    if (!/^(0|[1-9][0-9]{0,77})$/.test(revision))
        throw new StoreError('INVALID_STATE', 'Invalid storage revision.');
    const payload = cloneState(state, maxBytes);
    return { format: FORMAT, version: ENVELOPE_VERSION, revision, digest: digestOf(revision, payload), payload };
}
export function parseEnvelope(text: string, maxBytes = DEFAULT_MAX_STATE_BYTES): StateEnvelope {
    if (Buffer.byteLength(text, 'utf8') > maxBytes + 2048)
        throw new StoreError('STATE_TOO_LARGE', 'Snapshot exceeds the configured byte budget.');
    try {
        const value: unknown = JSON.parse(text);
        if (!value || typeof value !== 'object' || Array.isArray(value))
            throw new Error('shape');
        const record = value as Record<string, unknown>;
        if (Object.keys(record).sort().join(',') !== 'digest,format,payload,revision,version' || record.format !== FORMAT || record.version !== ENVELOPE_VERSION || typeof record.revision !== 'string' || typeof record.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(record.digest))
            throw new Error('shape');
        // Verify the original v1 payload BEFORE hydrating new dictionaries. The persisted digest
        // remains attached to its original bytes until a subsequent successful commit.
        if (!/^(0|[1-9][0-9]{0,77})$/.test(record.revision) || digestOf(record.revision, record.payload as PlatformState) !== record.digest) throw new Error('digest');
        const payload = cloneState(record.payload as PlatformState, maxBytes);
        return { format: FORMAT, version: ENVELOPE_VERSION, revision: record.revision, digest: record.digest, payload };
    }
    catch (error) {
        if (error instanceof StoreError && error.code === 'STATE_TOO_LARGE')
            throw error;
        throw new StoreError('STATE_CORRUPT', 'Snapshot format, version or integrity digest is invalid; refusing to reset it.');
    }
}
export function nextRevision(current: string): string { return (BigInt(current) + 1n).toString(); }

