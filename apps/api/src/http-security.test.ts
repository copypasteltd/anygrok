import { describe, it, expect } from 'vitest';
import { validateReturnTo, safeEqual, seal, unseal } from './security.js';
import { loadConfig } from './config.js';
describe('security transport regression', () => {
    it.each(['//attacker.test', 'https://attacker.test', '/\nmalicious', '/\\attacker'])('does not accept external return URL %s', v => expect(validateReturnTo(v)).toBe('/app'));
    it('uses distinct per-run nonproduction session keys', () => expect(loadConfig({}).sessionKey).not.toBe(loadConfig({}).sessionKey));
    it('rejects a misspelled native mode rather than falling back to demo', () => expect(() => loadConfig({ ANYGROK_MODE: 'nativ' })).toThrow());
    it('does not unseal token bytes with a different master key', () => { const e = seal('synthetic-verifier', 'a'.repeat(64)); expect(() => unseal(e, 'b'.repeat(64))).toThrow(); });
    it('does not disclose timing-safe equal comparison size exceptions', () => expect(safeEqual('short', 'long-value')).toBe(false));
});

