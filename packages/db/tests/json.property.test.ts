import { test, expect } from 'vitest';
import fc from 'fast-check';
import { canonicalJson, makeEnvelope, parseEnvelope } from '../src/json.js';
import { MemoryStore } from '../src/memory-store.js';
import { seed } from './store-cases.js';
const string = fc.stringMatching(/^[a-zA-Z0-9 _-]{0,30}$/);
const scalar = fc.oneof(string, fc.boolean(), fc.constant(null), fc.integer({ min: -1000000, max: 1000000 }));
const value = fc.oneof(scalar, fc.array(scalar, { maxLength: 10 }), fc.dictionary(string, scalar, { maxKeys: 10 }));
test('canonical JSON round-trips the complete supported generated data subset', () => {
    fc.assert(fc.property(fc.dictionary(string, value, { maxKeys: 15 }), data => {
        expect(JSON.parse(canonicalJson(data))).toEqual(data);
        const state = seed();
        state.configs.generated = data;
        expect(parseEnvelope(canonicalJson(makeEnvelope(state, '123'))).payload).toEqual(state);
    }), { numRuns: 150, seed: 20261201 });
});
test('digest is independent of generated object insertion order', () => {
    fc.assert(fc.property(fc.dictionary(string, scalar, { maxKeys: 20 }), data => {
        const state = seed();
        state.configs.generated = data;
        const reversed = seed();
        reversed.configs.generated = Object.fromEntries(Object.entries(data).reverse());
        expect(makeEnvelope(state, '3').digest).toBe(makeEnvelope(reversed, '3').digest);
    }), { numRuns: 150, seed: 20261202 });
});
test('generated failed transaction sequences conserve only committed increments', async () => {
    await fc.assert(fc.asyncProperty(fc.array(fc.boolean(), { minLength: 0, maxLength: 40 }), async (failures) => {
        const store = new MemoryStore({ seed: seed(), demo: true });
        let committed = 0;
        try {
            for (const fail of failures) {
                try {
                    await store.transaction(state => { state.revision = (BigInt(state.revision) + 1n).toString(); if (fail)
                        throw new Error('expected rollback'); });
                    committed++;
                }
                catch (error) {
                    if (!fail)
                        throw error;
                }
            }
            expect((await store.read()).revision).toBe(String(committed));
        }
        finally {
            await store.close();
        }
    }), { numRuns: 50, seed: 20261203 });
});

