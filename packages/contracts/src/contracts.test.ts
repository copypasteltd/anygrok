import { describe, expect, expectTypeOf, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { operationCatalog, operationsById, matchOperation, parseRequest, parseOperationResponse, validateOperationHeaders, schemas, routes, createSchemaCompiler, ContractSchemaError, jsonValueSchema, demoCatalogSchema, openapi } from './index.js';
import type { OperationDefinition, Money, OperationRequest, OperationResponse, User, JsonValue } from './index.js';
const id = '00000000-0000-4000-8000-000000000001';
const digest = 'sha256:' + 'a'.repeat(64);
const operation = (name: string): OperationDefinition => { const definition = operationsById[name]; if (!definition)
    throw new Error(name); return definition; };
const money = { amount: '90071992547409931234567890.1200', currency_config_id: id, monetary_scale_version_id: id };
const catalog = { catalog_version_id: id, digest, items: [], observed_at: '2026-12-01T00:00:00Z', stale: false };
const options = { currency_config_id: id, monetary_scale_version_id: id, channel_config_id: id, access_profile_id: id, region_config_id: id, product_scope_id: id, agreement_version_ids: [id], consent_digest: digest, callback_config_id: id, legal_terms_version_id: id, currency_label: 'DEMO_CREDIT', sharing_rule_version_id: id, timezone_config_id: id };
describe('OpenAPI inventory and security metadata', () => {
    it('retains the exact reviewed OpenAPI JSON snapshot', () => {
        const source = JSON.parse(readFileSync(new URL('../../../docs/technical/contracts/platform-openapi.json', import.meta.url), 'utf8')) as unknown;
        expect(openapi).toEqual(source);
    });
    it('exports exactly 100 unique operations and operationId routes', () => {
        expect(operationCatalog).toHaveLength(100);
        expect(new Set(operationCatalog.map(def => def.operationId)).size).toBe(100);
        expect(new Set(operationCatalog.map(def => def.method + ' ' + def.path)).size).toBe(100);
        expect(Object.keys(routes)).toHaveLength(100);
        for (const def of operationCatalog)
            expect(routes[def.operationId as keyof typeof routes]).toBe(def.path);
    });
    it('matches every route with every declared path parameter', () => {
        for (const definition of operationCatalog) {
            const path = definition.path.replace(/\{([^{}]+)\}/g, (_token, name: string) => name === 'provider' ? 'demo-provider' : id);
            const found = matchOperation(definition.method, path);
            expect(found?.definition.operationId).toBe(definition.operationId);
            expect(Object.keys(found?.params ?? {})).toEqual([...definition.path.matchAll(/\{([^{}]+)\}/g)].map(m => m[1]));
        }
    });
    it('distinguishes internal AND authentication from public access', () => {
        expect(operation('ingestGatewayObservation')).toMatchObject({ security: 'service', isPublic: false, requiresCsrf: false });
        expect(operation('ingestGatewayObservation').securitySchemes).toEqual([['serviceBearer', 'mutualTLS']]);
        expect(operation('getMe').security).toBe('user-cookie');
        expect(operation('listAudit').security).toBe('ops-cookie');
    });
    it('preserves CSRF for anonymous login and signature authentication for webhooks', () => {
        expect(operation('beginXLogin')).toMatchObject({ security: 'anonymous-csrf', isPublic: true, requiresCsrf: true, requiresIdempotency: true });
        expect(operation('receivePaymentWebhook')).toMatchObject({ security: 'webhook-signature', isPublic: false, rawBodyRequired: true });
        expect(operation('completeXLogin')).toMatchObject({ successStatus: 303, bodyMode: 'none' });
    });
    it('preserves every x-* permission, write security and header requirement', () => {
        for (const [path, item] of Object.entries(openapi.paths)) {
            for (const [method, original] of Object.entries(item)) {
                const source = original as unknown as {
                    operationId: string;
                    parameters: readonly ({
                        $ref?: string;
                        in?: string;
                        name?: string;
                    })[];
                    security: readonly Record<string, unknown>[];
                    'x-permissions': readonly string[];
                    'x-step-up-required': boolean;
                };
                const def = operation(source.operationId);
                expect(def.permissions).toEqual(source['x-permissions']);
                expect(def.requiresStepUp).toBe(source['x-step-up-required']);
                const refs = source.parameters.flatMap(p => p.$ref ? [p.$ref] : []);
                expect(def.requiresIdempotency).toBe(refs.includes('#/components/parameters/IdempotencyKey'));
                expect(def.requiresIfMatch).toBe(refs.includes('#/components/parameters/IfMatch'));
                expect(def.requiresStepUp).toBe(refs.includes('#/components/parameters/StepUp'));
                expect(def.requiresCsrf).toBe(source.security.some(s => Object.hasOwn(s, 'csrfToken')));
                expect(def.path).toBe(path);
                expect(def.method).toBe(method.toUpperCase());
                if (method !== 'get' && (def.security === 'user-cookie' || def.security === 'ops-cookie'))
                    expect(def.requiresCsrf).toBe(true);
            }
        }
        expect(operation('deliverKeySecret')).toMatchObject({ requiresIdempotency: true, idempotencyMode: 'single_delivery_no_secret_response_replay', requiresStepUp: true });
    });
});
describe('pure route matching', () => {
    it('decodes escaped path segments without regex interpolation or method fallback', () => {
        const result = matchOperation('get', '/api/v1/consumer/keys/%30' + id.slice(1) + '?cursor=ignored');
        expect(result?.params.id).toBe(id);
        expect(matchOperation('POST', '/public/catalog')).toBeUndefined();
        expect(matchOperation('HEAD', '/public/catalog')).toBeUndefined();
        expect(matchOperation('GET', '/consumer/keysX/' + id)).toBeUndefined();
    });
    it.each(['../me', '%2e%2e/me', '%252e%252e/me', '%2fme', '%5cme', '%00', '%E0%A4%A', 'a//b', './x', '..', '%2e', '%252f'])('rejects traversal, separators, controls or malformed escape %s', attack => {
        expect(matchOperation('GET', '/consumer/keys/' + attack)).toBeUndefined();
    });
    it('does not normalize repeated slashes, fragments, URL authorities or trailing slashes', () => {
        for (const path of ['https://example.test/me', '//me', '/me/', '/me#fragment', '/api/v1//me', '/consumer/keys/a\\b'])
            expect(matchOperation('GET', path)).toBeUndefined();
    });
});
describe('request boundaries', () => {
    it('requires declared body and rejects unrecognized nested fields', () => {
        expect(() => parseRequest(operation('createKey'), {})).toThrow(z.ZodError);
        expect(() => parseRequest(operation('createKey'), { body: { name: 'x', policy: { access_profile_id: id, expires_at: null, budget: null, ip_allowlist: [], native_group_id: 'forbidden' } } })).toThrow(z.ZodError);
        expect(() => parseRequest(operation('createQuote'), { body: { purpose: 'top_up', requested_amount: money, channel_config_id: id, user_id: id } })).toThrow(z.ZodError);
    });
    it('validates UUID path params and rejects unknown path keys', () => {
        expect(parseRequest(operation('getKey'), { path: { id } }).params).toEqual({ id });
        expect(() => parseRequest(operation('getKey'), { params: { id: 12 } })).toThrow(z.ZodError);
        expect(() => parseRequest(operation('getKey'), { params: { id, tenant_id: id } })).toThrow(z.ZodError);
        expect(() => parseRequest(operation('getKey'), { params: { id }, path: { id } })).toThrow(z.ZodError);
    });
    it('derives callback GET schema from parameters, never from body', () => {
        expect(parseRequest(operation('completeXLogin'), { query: new URLSearchParams({ state: 'abc', code: 'code' }) }).query).toEqual({ state: 'abc', code: 'code' });
        expect(() => parseRequest(operation('completeXLogin'), {})).toThrow(z.ZodError);
        expect(() => parseRequest(operation('completeXLogin'), { body: { state: 'abc' } })).toThrow(z.ZodError);
        expect(() => parseRequest(operation('completeXLogin'), { query: { state: 'a'.repeat(2049) } })).toThrow(z.ZodError);
    });
    it('coerces only canonical bounded query integers and refuses unknown/duplicate query fields', () => {
        expect(parseRequest(operation('listKeys'), { query: { limit: '100', cursor: 'opaque' } }).query).toEqual({ limit: 100, cursor: 'opaque' });
        for (const limit of ['0', '101', '-1', '-0', '01', '1.5', '1e2', '', ' 1', '9007199254740992', true, ['1']])
            expect(() => parseRequest(operation('listKeys'), { query: { limit } })).toThrow(z.ZodError);
        expect(() => parseRequest(operation('listKeys'), { query: { native_user: '1' } })).toThrow(z.ZodError);
        expect(() => parseRequest(operation('listKeys'), { query: new URLSearchParams('limit=1&limit=2') })).toThrow(z.ZodError);
        expect(() => parseRequest(operation('listKeys'), { query: { cursor: 'x'.repeat(2049) } })).toThrow(z.ZodError);
    });
    it('requires bounded offset timestamp window pairs and increasing intervals', () => {
        expect(() => parseRequest(operation('listUsage'), { query: { window_start: '2026-01-01T00:00:00Z' } })).toThrow(z.ZodError);
        expect(() => parseRequest(operation('listUsage'), { query: { window_start: '2026-01-02T00:00:00Z', window_end: '2026-01-01T00:00:00Z' } })).toThrow(z.ZodError);
        expect(() => parseRequest(operation('listUsage'), { query: { window_start: '2026-01-01T00:00:00', window_end: '2026-01-02T00:00:00' } })).toThrow(z.ZodError);
        expect(parseRequest(operation('listUsage'), { query: { window_start: '2026-01-01T00:00:00+08:00', window_end: '2026-01-02T00:00:00Z' } }).query.window_end).toBe('2026-01-02T00:00:00Z');
    });
    it('does not JSON-decode, stringify or transform raw provider webhook bytes', () => {
        const body = new TextEncoder().encode('{ "native_id": 90071992547409931234 }');
        expect(parseRequest(operation('receivePaymentWebhook'), { body, params: { provider: 'demo' } }).body).toBe(body);
        for (const invalid of ['{}', {}, new Uint8Array(), new Uint8Array(1048577)])
            expect(() => parseRequest(operation('receivePaymentWebhook'), { body: invalid, params: { provider: 'demo' } })).toThrow(z.ZodError);
    });
});
describe('wire scalar and JSON invariants', () => {
    it('retains arbitrary precision decimal strings and canonicalizes fractional zeros without Number', () => {
        const result = schemas.Money.parse(money);
        expect(result.amount).toBe('90071992547409931234567890.12');
        expect(schemas.Decimal.parse('-12345678901234567890.000')).toBe('-12345678901234567890');
        expect(schemas.Decimal.parse('0.000')).toBe('0');
    });
    it.each(['-0', '-0.0', '-0.000000', '1e9', '+1', '01', '.1', '1.', 'NaN', 'Infinity'])('rejects noncanonical or negative-zero decimal %s', value => expect(schemas.Decimal.safeParse(value).success).toBe(false));
    it('never coerces native identifiers, epochs, revisions or decimals into numbers', () => {
        const external = { environment: 'test', gateway_instance_id: 'g', gateway_epoch: '90071992547409931234', object_type: 'usage_log', external_id: '90071992547409931235' };
        expect(schemas.ExternalRef.parse(external).external_id).toBe(external.external_id);
        expect(schemas.ExternalRef.safeParse({ ...external, external_id: 123 }).success).toBe(false);
        expect(schemas.Money.safeParse({ ...money, amount: 1.2 }).success).toBe(false);
        expect(schemas.Version.safeParse(1).success).toBe(false);
    });
    it('validates UUID, timestamp and URI formats', () => {
        expect(schemas.Id.safeParse('not-uuid').success).toBe(false);
        expect(schemas.Timestamp.safeParse('2026-02-30T12:00:00Z').success).toBe(false);
        expect(schemas.Timestamp.safeParse('2026-12-01T12:00:00').success).toBe(false);
        const uri = createSchemaCompiler({ components: { schemas: {} } }).compile({ type: 'string', format: 'uri' });
        expect(uri.safeParse('https://example.test/callback').success).toBe(true);
        expect(uri.safeParse('/relative').success).toBe(false);
    });
    it('accepts JSON nested maps/unions while rejecting non-JSON values and cycles', () => {
        const value: JsonValue = { a: [null, 'string', 1, true, { amount: '9007199254740993' }] };
        expect(jsonValueSchema.parse(value)).toEqual(value);
        const cyclic: Record<string, unknown> = {};
        cyclic.self = cyclic;
        for (const invalid of [undefined, NaN, Infinity, -0, 1n, Symbol('x'), () => 1, new Date(), { missing: undefined }, cyclic, new Array(2)])
            expect(jsonValueSchema.safeParse(invalid).success).toBe(false);
    });
    it('rejects accessor properties without invoking their code', () => {
        let called = false;
        const input = Object.defineProperty({}, 'x', { enumerable: true, get() { called = true; return 'x'; } });
        expect(jsonValueSchema.safeParse(input).success).toBe(false);
        expect(called).toBe(false);
    });
    it('allows absent consumer provisioning without fabricating an operator consumer', () => {
        const user = { user_id: id, consumer_id: null, display_name: 'Operator', locale: 'zh-CN', roles: ['operator'], permissions: [], account_state: 'active', revision: '0' };
        expect(schemas.UserView.parse(user).consumer_id).toBeNull();
        expect(schemas.UserView.parse({ ...user, consumer_id: id }).consumer_id).toBe(id);
        expect(schemas.UserView.safeParse({ ...user, consumer_id: 1 }).success).toBe(false);
        const { consumer_id: omitted, ...missing } = user;
        expect(omitted).toBeNull();
        expect(schemas.UserView.safeParse(missing).success).toBe(false);
    });
    it('derives exported frontend DTOs from Zod and operation maps', () => {
        expectTypeOf<Money['amount']>().toEqualTypeOf<string>();
        expectTypeOf<OperationRequest<'createQuote'>['body']['requested_amount']>().toEqualTypeOf<Money>();
        expectTypeOf<OperationResponse<'getMe'>>().toEqualTypeOf<User>();
        expectTypeOf<User['consumer_id']>().toEqualTypeOf<string | null>();
    });
});
describe('strict schema compiler', () => {
    const empty = (): ReturnType<typeof createSchemaCompiler> => createSchemaCompiler({ components: { schemas: {} } });
    it('rejects unresolved and external refs eagerly including dormant union branches', () => {
        for (const ref of ['#/components/schemas/Missing', '#/components/headers/ETag', 'https://evil.test/schema'])
            expect(() => empty().compile({ anyOf: [{ type: 'null' }, { $ref: ref }] })).toThrow(ContractSchemaError);
        expect(() => createSchemaCompiler({ components: { schemas: { Unused: { $ref: '#/components/schemas/Missing' } } } })).toThrow(ContractSchemaError);
    });
    it('rejects annotation-only schemas and unsupported vocabularies/types/formats', () => {
        for (const schema of [{}, { description: 'raw JSON' }, { type: 'object', allOf: [] }, { type: 'date' }, { type: 'string', format: 'email' }, { type: ['string', 'null'] }, { type: 'string', minimum: 1 }])
            expect(() => empty().compile(schema)).toThrow(ContractSchemaError);
    });
    it('does not cache failed audits as valid on repeated input', () => {
        const compiler = empty(), bad = { type: 'object', properties: { bad: { $ref: '#/components/schemas/Missing' } }, additionalProperties: false };
        expect(() => compiler.compile(bad)).toThrow(ContractSchemaError);
        expect(() => compiler.compile(bad)).toThrow(ContractSchemaError);
    });
    it('supports recursive refs, anyOf nullable values and typed additional-property maps', () => {
        const compiler = createSchemaCompiler({ components: { schemas: { Node: { type: 'object', properties: { name: { type: 'string' }, next: { anyOf: [{ $ref: '#/components/schemas/Node' }, { type: 'null' }] } }, required: ['name', 'next'], additionalProperties: false } } } });
        expect(compiler.named('Node').parse({ name: 'a', next: { name: 'b', next: null } })).toEqual({ name: 'a', next: { name: 'b', next: null } });
        const map = empty().compile({ type: 'object', additionalProperties: { anyOf: [{ type: 'string' }, { type: 'null' }] } });
        expect(map.parse({ a: 'x', b: null })).toEqual({ a: 'x', b: null });
        expect(map.safeParse({ a: 1 }).success).toBe(false);
    });
    it('snapshots schema bytes instead of trusting caller mutation after validation', () => {
        const compiler = empty();
        const schema: Record<string, unknown> = { type: 'string' };
        const valid = compiler.compile(schema);
        schema.$ref = '#/components/schemas/Missing';
        expect(valid.parse('stable')).toBe('stable');
        expect(() => compiler.compile(schema)).toThrow(ContractSchemaError);
    });
    it('strictly rejects additional properties rather than stripping them', () => {
        expect(schemas.ProfilePatch.safeParse({ display_name: 'x', role: 'admin' }).success).toBe(false);
        expect(schemas.Empty.safeParse({ unsafe: 'x' }).success).toBe(false);
        expect(schemas.Empty.parse({ ok: true })).toEqual({ ok: true });
        expect(schemas.Empty.safeParse({}).success).toBe(false);
    });
    it('preserves finite literals, arrays and numeric bounds', () => {
        const schema = empty().compile({ type: 'array', items: { anyOf: [{ const: 'x' }, { type: 'integer', minimum: 1, maximum: 5 }] }, minItems: 1, maxItems: 2 });
        expect(schema.parse(['x', 5])).toEqual(['x', 5]);
        for (const value of [[], [6], ['bad'], [1, 2, 3], [NaN]])
            expect(schema.safeParse(value).success).toBe(false);
    });
});
describe('response DTO selection', () => {
    it('validates naked response projections and typed error responses', () => {
        expect(parseOperationResponse(operation('getPublicCatalog'), catalog)).toEqual(catalog);
        expect(() => parseOperationResponse(operation('getPublicCatalog'), { data: catalog })).toThrow(z.ZodError);
        expect(() => parseOperationResponse(operation('completeXLogin'), '', 303)).toThrow(ContractSchemaError);
    });
    it('keeps demo-only options explicit and does not weaken production catalog strictness', () => {
        const demo = { ...catalog, simulation: true, options };
        expect(demoCatalogSchema.parse(demo)).toEqual(demo);
        expect(schemas.Catalog.safeParse(demo).success).toBe(false);
        expect(demoCatalogSchema.safeParse({ ...demo, native_token: 'bad' }).success).toBe(false);
        expect(demoCatalogSchema.safeParse({ ...demo, options: { ...options, access_profile_id: 1 } }).success).toBe(false);
    });
});

