import { Decimal } from 'decimal.js';
import { PlatformError } from './types.js';
/** Isolated Decimal constructor: never mutate the caller's global Decimal configuration. */
export const D = Decimal.clone({ precision: 80, rounding: Decimal.ROUND_DOWN, toExpNeg: -100, toExpPos: 100 });
export const DEMO_IDS = Object.freeze({ currency: '00000000-0000-4000-8000-000000000001', scale: '00000000-0000-4000-8000-000000000002', channel: '00000000-0000-4000-8000-000000000003', legal: '00000000-0000-4000-8000-000000000004', fee: '00000000-0000-4000-8000-000000000005', access: '00000000-0000-4000-8000-000000000006', sharing: '00000000-0000-4000-8000-000000000007', timezone: '00000000-0000-4000-8000-000000000008', region: '00000000-0000-4000-8000-000000000009', product: '00000000-0000-4000-8000-000000000010', agreement: '00000000-0000-4000-8000-000000000011', callback: '00000000-0000-4000-8000-000000000012', model: '00000000-0000-4000-8000-000000000013', pricing: '00000000-0000-4000-8000-000000000014' });
export interface Money {
    amount: string;
    currency_config_id: string;
    monetary_scale_version_id: string;
}
export function decimal(value: unknown, scale = 12, signed = false): string {
    if (typeof value !== 'string' || value.length > 80 || !(signed ? /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/ : /^(0|[1-9][0-9]*)(\.[0-9]+)?$/).test(value))
        throw new PlatformError('INVALID_AMOUNT', 422);
    if ((value.split('.')[1]?.length ?? 0) > scale || (value.startsWith('-') && new D(value).isZero()) || new D(value).abs().gte('100000000000000000000000000'))
        throw new PlatformError('AMOUNT_OUT_OF_RANGE', 422);
    return new D(value).toFixed();
}
export function positive(value: unknown, scale = 12): string { const n = decimal(value, scale); if (new D(n).lte(0))
    throw new PlatformError('AMOUNT_MUST_BE_POSITIVE', 422); return n; }
export function fraction(value: unknown): string { const n = decimal(value, 18); if (new D(n).gt(1))
    throw new PlatformError('INVALID_FRACTION', 422); return n; }
export function add(...values: string[]): string { return values.reduce((s, n) => s.plus(n), new D(0)).toFixed(); }
export function subtract(a: string, b: string): string { return new D(a).minus(b).toFixed(); }
export function demoMoney(amount: string): Money { return { amount: decimal(amount, 12, true), currency_config_id: DEMO_IDS.currency, monetary_scale_version_id: DEMO_IDS.scale }; }
export function validateMoney(value: unknown, positiveOnly = false): Money {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new PlatformError('INVALID_MONEY', 422);
    const o = value as Record<string, unknown>;
    const amount = positiveOnly ? positive(o.amount) : decimal(o.amount);
    if (typeof o.currency_config_id !== 'string' || typeof o.monetary_scale_version_id !== 'string')
        throw new PlatformError('CURRENCY_POLICY_REQUIRED', 503);
    return { amount, currency_config_id: o.currency_config_id, monetary_scale_version_id: o.monetary_scale_version_id };
}

