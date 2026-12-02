import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { operationsById, validateOperationHeaders } from './index.js';
import type { OperationDefinition } from './index.js';
const id = '00000000-0000-4000-8000-000000000001';
const operation = (name: string): OperationDefinition => { const result = operationsById[name]; if (!result)
    throw new Error(name); return result; };
describe('exact security header schemas', () => {
    it('normalizes names but never changes header value lexemes', () => {
        const headers = validateOperationHeaders(operation('deliverKeySecret'), { 'Idempotency-Key': 'abcdefghijklmnop-1', 'X-Step-Up-Id': id, 'If-Match': '"90071992547409931234"', 'Content-Type': 'application/json' });
        expect(headers['idempotency-key']).toBe('abcdefghijklmnop-1');
        expect(headers['if-match']).toBe('"90071992547409931234"');
        expect(headers['x-step-up-id']).toBe(id);
        expect(headers['content-type']).toBe('application/json');
    });
    it('requires only headers flagged for the selected operation', () => {
        expect(validateOperationHeaders(operation('getPublicCatalog'), {})).toEqual({});
        expect(() => validateOperationHeaders(operation('createKey'), {})).toThrow(z.ZodError);
        expect(() => validateOperationHeaders(operation('updateKey'), { 'idempotency-key': 'abcdefghijklmnop' })).toThrow(z.ZodError);
        expect(() => validateOperationHeaders(operation('deliverKeySecret'), { 'idempotency-key': 'abcdefghijklmnop' })).toThrow(z.ZodError);
    });
    it.each(['abc', 'a'.repeat(129), 'abcdefghijklmnop.key', 'abcdefghijklmnop:key', ' abcdefghijklmnop', 'abcdefghijklmnop,abcdefghijklmnop'])('rejects invalid optional Idempotency-Key on read operation: %s', key => {
        expect(() => validateOperationHeaders(operation('getPublicCatalog'), { 'idempotency-key': key })).toThrow(z.ZodError);
    });
    it.each(['1', 'W/"1"', '*', '"01"', '"-1"', '"1", "2"', ' "1"'])('rejects weak/bare/noncanonical optional If-Match %s', value => {
        expect(() => validateOperationHeaders(operation('getPublicCatalog'), { 'if-match': value })).toThrow(z.ZodError);
    });
    it('checks optional Step-Up UUID and rejects duplicate case-insensitive headers', () => {
        expect(() => validateOperationHeaders(operation('getPublicCatalog'), { 'x-step-up-id': 'not-uuid' })).toThrow(z.ZodError);
        expect(() => validateOperationHeaders(operation('getPublicCatalog'), { 'If-Match': '"1"', 'if-match': '"2"' })).toThrow(z.ZodError);
        expect(validateOperationHeaders(operation('getPublicCatalog'), { 'If-Match': '"0"' })['if-match']).toBe('"0"');
    });
});

