import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { LosslessNumber, isLosslessNumber, parse, stringify } from 'lossless-json';
import { z } from 'zod';
import type { FrozenDispatch, RemoteEffectState, RemoteError, RemoteOutcome, SingleDispatchStore } from './types.js';
export class NativeBoundaryError extends Error {
    constructor(readonly code: RemoteError['code']) { super('Native adapter boundary rejected the operation.'); this.name = 'NativeBoundaryError'; }
}
export const failure = <T>(code: RemoteError['code'], effectState: RemoteEffectState = 'none'): RemoteOutcome<T> => ({ effectState, error: { code, message: 'Native adapter operation could not be confirmed.' } });
export const idSchema = z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v => BigInt(v) <= 9223372036854775807n);
export const decimalSchema = z.string().max(128).regex(/^-?(?:0|[1-9][0-9]*)(?:[.][0-9]+)?(?:[eE][+-]?[0-9]{1,3})?$/);
export const amountSchema = z.string().max(40).regex(/^(?:0|[1-9][0-9]{0,15})(?:[.][0-9]{1,8})?$/).refine(v => /[1-9]/.test(v));
export const nativeNumeric = z.custom<LosslessNumber>(isLosslessNumber).transform(v => v.value);
export const nativeId = nativeNumeric.pipe(idSchema);
export const nativeDecimal = nativeNumeric.pipe(decimalSchema);
export const nativeInteger = nativeNumeric.pipe(z.string().regex(/^(?:0|[1-9][0-9]*)$/));
export function parseNative(text: string): unknown { return parse(text); }
export function nativeNumber(value: string): LosslessNumber { return new LosslessNumber(value); }
export function serializeNative(value: unknown): string {
    const text = stringify(value);
    if (typeof text !== 'string')
        throw new NativeBoundaryError('invalid_input');
    return text;
}
export function digest(value: string): string { return createHash('sha256').update(value).digest('hex'); }
export function evidence(text: string): string { return 'native-response-sha256:' + digest(text); }
export function validate<T>(schema: z.ZodType<T>, input: unknown): T {
    const result = schema.safeParse(input);
    if (!result.success)
        throw new NativeBoundaryError('invalid_input');
    return result.data;
}
export function assertServer(): void {
    if (typeof window !== 'undefined')
        throw new NativeBoundaryError('disabled');
}
export function fixedBaseURL(input: string, network?: {
    allowPrivateNetwork: boolean;
    allowInsecureHttp: boolean;
}): URL {
    let url: URL;
    try {
        url = new URL(input);
    }
    catch {
        throw new NativeBoundaryError('invalid_input');
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || !['/', ''].includes(url.pathname))
        throw new NativeBoundaryError('invalid_input');
    const host = url.hostname.startsWith('[') ? url.hostname.slice(1, -1).toLowerCase() : url.hostname.toLowerCase();
    const privateHost = host === 'localhost' || !host.includes('.') || host.endsWith('.local') || host.endsWith('.internal') || isIP(host) !== 0;
    // IP literals (public or private) require the operator-network acknowledgement too.
    if (privateHost && network?.allowPrivateNetwork !== true)
        throw new NativeBoundaryError('precondition');
    if (url.protocol === 'http:' && network?.allowInsecureHttp !== true)
        throw new NativeBoundaryError('precondition');
    return url;
}
export function unixSecondsToRFC3339(seconds: string): string {
    if (!/^(?:0|[1-9][0-9]{0,11})$/.test(seconds))
        throw new NativeBoundaryError('invalid_input');
    const milliseconds = BigInt(seconds) * 1000n;
    if (milliseconds > 253402300799000n)
        throw new NativeBoundaryError('invalid_input');
    // Date requires a Number; conversion is bounded below 2^53, never used for IDs or money.
    return new Date(Number(milliseconds)).toISOString().replace('.000Z', 'Z');
}
/** Test/demo only. Production must reserve durably before native dispatch, in the platform DB. */
export class MemorySingleDispatchStore implements SingleDispatchStore {
    #operations = new Map<string, FrozenDispatch>();
    #keys = new Map<string, string>();
    async reserve(operation: FrozenDispatch): Promise<'reserved' | 'duplicate' | 'conflict'> {
        const prior = this.#operations.get(operation.operationId);
        if (prior)
            return prior.fingerprint === operation.fingerprint && prior.actor === operation.actor && prior.idempotencyKey === operation.idempotencyKey ? 'duplicate' : 'conflict';
        const key = JSON.stringify([operation.actor, operation.idempotencyKey]);
        if (this.#keys.has(key))
            return 'conflict';
        this.#operations.set(operation.operationId, Object.freeze({ ...operation }));
        this.#keys.set(key, operation.operationId);
        return 'reserved';
    }
}

