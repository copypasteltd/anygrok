import { createHmac, randomBytes, timingSafeEqual, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
export const randomToken = () => randomBytes(32).toString('base64url');
export function hashToken(value: string, key: string): string { return createHmac('sha256', key).update(value).digest('hex'); }
export function safeEqual(a: string, b: string): boolean { const aa = Buffer.from(a); const bb = Buffer.from(b); return aa.length === bb.length && timingSafeEqual(aa, bb); }
export function seal(value: string, key: string): string { const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', createHash('sha256').update(key).digest(), iv); const b = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), b]).toString('base64url'); }
export function unseal(value: string, key: string): string { const b = Buffer.from(value, 'base64url'); if (b.length < 28)
    throw new Error('Invalid envelope'); const decipher = createDecipheriv('aes-256-gcm', createHash('sha256').update(key).digest(), b.subarray(0, 12)); decipher.setAuthTag(b.subarray(12, 28)); return Buffer.concat([decipher.update(b.subarray(28)), decipher.final()]).toString('utf8'); }
export const appReturnTargets = Object.freeze(['/app', '/app/keys', '/app/usage', '/app/balance', '/app/payments', '/app/supply', '/app/settings', '/app/settings/security', '/app/settings/profile', '/app/support']);
/** Exact canonical paths only. Encoded separators, nested URLs, query injection and dot segments cannot bypass this list. */
export function validateReturnTo(value: string, allowed: readonly string[] = appReturnTargets, fallback = '/app'): string {
    return allowed.includes(value) ? value : fallback;
}
export function safeDeviceLabel(value: string): string {
    const normalized = value.normalize('NFKC').replace(/[\p{C}<>]/gu, '').trim();
    return Array.from(normalized).slice(0, 80).join('') || 'Browser session';
}
export function safeDisplayName(value: string): string { return value.normalize('NFKC').replace(/[\p{C}]/gu, '').trim().slice(0, 80).replace(/[\uD800-\uDBFF]$/, '') || 'X 用户'; }
export function minimalDeviceLabel(userAgent: unknown): string {
    const ua = typeof userAgent === 'string' ? userAgent : '';
    const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    const device = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'device';
    return browser + ' · ' + device;
}
export const csrfHeader = 'x-csrf-token';

