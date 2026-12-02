import { describe, it, expect } from 'vitest';
import { loadConfig } from './config.js';
import { seal, unseal, safeEqual, validateReturnTo, hashToken } from './security.js';
describe('runtime safety', () => {
    it('isolates local simulation', () => { const c = loadConfig({}); expect(c.demoAllowed).toBe(true); expect(c.storeDriver).toBe('file'); expect(c.host).toBe('127.0.0.1'); });
    it('rejects production demo', () => expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow());
    it('rejects native local files', () => expect(() => loadConfig({ ANYGROK_MODE: 'native', STORE_DRIVER: 'file' })).toThrow());
    it('requires business database', () => expect(() => loadConfig({ ANYGROK_MODE: 'native' })).toThrow());
    it('requires HTTPS secure secrets', () => expect(() => loadConfig({ NODE_ENV: 'production', ANYGROK_MODE: 'native', STORE_DRIVER: 'postgres', DATABASE_URL: 'postgresql://x:y@localhost/business' })).toThrow());
    it('rejects kernel database identity', () => expect(() => loadConfig({ ANYGROK_MODE: 'native', DATABASE_URL: 'postgresql://x:y@localhost/business', NATIVE_DATABASE_URL: 'postgresql://x:y@localhost/business' })).toThrow());
    it('rejects canonical native database alias identities', () => expect(() => loadConfig({ ANYGROK_MODE: 'native', DATABASE_URL: 'postgresql://app:pw@localhost/shared?schema=anygrok_business', NATIVE_DATABASE_URL: 'postgresql://kernel:different@127.0.0.1:5432/shared?schema=public' })).toThrow());
    it('validates listen port', () => expect(() => loadConfig({ PORT: 'abc' })).toThrow());
    it('rejects origin paths', () => expect(() => loadConfig({ APP_ORIGIN: 'https://app.example/path' })).toThrow());
    it('authenticates encrypted ephemeral state', () => { const s = seal('verifier', 'k'.repeat(32)); expect(s).not.toContain('verifier'); expect(unseal(s, 'k'.repeat(32))).toBe('verifier'); expect(() => unseal(s, 'x'.repeat(32))).toThrow(); });
    it('uses nonreversible session index', () => { expect(hashToken('session', 'key')).toHaveLength(64); expect(hashToken('session', 'key')).not.toContain('session'); expect(hashToken('session', 'key')).not.toEqual(hashToken('session', 'key2')); });
    it('compares values and length safely', () => { expect(safeEqual('a', 'a')).toBe(true); expect(safeEqual('a', 'long')).toBe(false); });
    it('blocks external return targets', () => { expect(validateReturnTo('//evil.example')).toBe('/app'); expect(validateReturnTo('https://evil.example')).toBe('/app'); expect(validateReturnTo('/app/keys')).toBe('/app/keys'); expect(validateReturnTo('/\\evil')).toBe('/app'); });
});

