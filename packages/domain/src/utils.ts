import { createHash } from 'node:crypto';
import type { DomainRecord, JsonValue } from './types.js';
import { PlatformError } from './types.js';
export function object(value: unknown): DomainRecord { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
    throw new PlatformError('INVALID_REQUEST', 422); return value as DomainRecord; }
export function text(value: unknown, max = 500): string { if (typeof value !== 'string' || value.length < 1 || value.length > max || /[\u0000-\u0008]/.test(value))
    throw new PlatformError('INVALID_REQUEST', 422); return value; }
export function str(o: DomainRecord, field: string): string { return text(o[field], 10000); }
export function strings(value: unknown): string[] { if (!Array.isArray(value) || !value.every(v => typeof v === 'string'))
    throw new PlatformError('INVALID_REQUEST', 422); return value as string[]; }
export function canonical(value: unknown): string {
    if (value === null || typeof value === 'string' || typeof value === 'boolean')
        return JSON.stringify(value);
    if (typeof value === 'number' && Number.isSafeInteger(value))
        return JSON.stringify(value);
    if (Array.isArray(value))
        return '[' + value.map(canonical).join(',') + ']';
    if (value && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null))
        return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical((value as Record<string, unknown>)[k])).join(',') + '}';
    throw new PlatformError('NON_JSON_VALUE', 422);
}
export function digest(value: unknown): string { return 'sha256:' + createHash('sha256').update(canonical(value)).digest('hex'); }
export function bump(o: DomainRecord): void { o.revision = (BigInt(typeof o.revision === 'string' ? o.revision : '0') + 1n).toString(); }
export function utc(value: unknown): string { const s = text(value); if (!/T.*(Z|[+-][0-9]{2}:[0-9]{2})$/.test(s) || !Number.isFinite(Date.parse(s)))
    throw new PlatformError('INVALID_TIMESTAMP', 422); return new Date(s).toISOString(); }
export function after(now: string, milliseconds: number): string { return new Date(Date.parse(now) + milliseconds).toISOString(); }
export function required<T>(value: T | undefined | null, code = 'NOT_FOUND'): T { if (value === undefined || value === null)
    throw new PlatformError(code, 404); return value; }
export function assert(condition: unknown, code: string, status = 409): asserts condition { if (!condition)
    throw new PlatformError(code, status); }
export function json(value: unknown): JsonValue { canonical(value); return value as JsonValue; }
export function fields(value: DomainRecord, allowed: readonly string[]): DomainRecord { return Object.fromEntries(allowed.filter(k => Object.hasOwn(value, k)).map(k => [k, value[k]!])) as DomainRecord; }

