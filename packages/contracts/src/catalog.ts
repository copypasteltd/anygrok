import { z } from 'zod';
import {extendedOperationCatalog,runtimeResponseSchema} from './extended.js';
import {parseRuntimeRequest} from './request-overrides.js';
import { openapi } from './openapi.generated.js';
import { schemaCompiler, rawBodySchema } from './schemas.js';
import { ContractSchemaError, jsonValueSchema } from './schema-engine.js';
import type { HttpMethod, OperationDefinition, OperationMatch, ParsedRequest, RequestInput, SecurityCategory } from './model.js';
type Data = Record<string, unknown>;
interface Parameter {
    name: string;
    in: string;
    required?: boolean;
    schema: unknown;
}
interface WireOperation extends Data {
    operationId: string;
    parameters?: readonly unknown[];
    security?: readonly Readonly<Record<string, readonly string[]>>[];
    responses: Readonly<Record<string, unknown>>;
    requestBody?: unknown;
}
const doc = openapi as unknown as {
    paths: Record<string, Record<string, WireOperation>>;
    components: Record<string, Record<string, unknown>>;
};
const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);
function data(value: unknown, label: string): Data {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new ContractSchemaError(label + ' must be an object');
    return value as Data;
}
function resolve(value: unknown, kind: string, seen = new Set<string>()): Data {
    const object = data(value, kind);
    if (object.$ref === undefined)
        return object;
    const prefix = '#/components/' + kind + '/';
    if (typeof object.$ref !== 'string' || !object.$ref.startsWith(prefix))
        throw new ContractSchemaError('Invalid ' + kind + ' reference');
    const name = object.$ref.slice(prefix.length);
    if (seen.has(name))
        throw new ContractSchemaError('Cyclic ' + kind + ' reference');
    seen.add(name);
    const target = doc.components[kind]?.[name];
    if (target === undefined)
        throw new ContractSchemaError('Unresolved ' + kind + ' reference: ' + name);
    return resolve(target, kind, seen);
}
function jsonContent(container: Data): unknown | undefined {
    if (!container.content)
        return undefined;
    const content = data(container.content, 'content');
    const json = content['application/json'];
    return json === undefined ? undefined : data(json, 'application/json').schema;
}
function parameterShape(parameters: readonly Parameter[], location: string): z.ZodType<Record<string, unknown>> {
    const shape: Record<string, z.ZodType> = {};
    for (const parameter of parameters.filter(p => p.in === location)) {
        if (Object.prototype.hasOwnProperty.call(shape, parameter.name))
            throw new ContractSchemaError('Duplicate parameter: ' + parameter.name);
        let schema = schemaCompiler.compile(parameter.schema);
        const source = data(parameter.schema, 'parameter schema');
        if (location === 'query' && source.type === 'integer') {
            // Only bounded query integer controls are coerced; IDs and decimal strings never are.
            schema = z.preprocess(value => typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value) && value.length <= 15 ? Number(value) : value, schema);
        }
        shape[parameter.name] = parameter.required ? schema : schema.optional();
    }
    return z.strictObject(shape);
}
function category(operation: WireOperation, names: ReadonlySet<string>): SecurityCategory {
    if (operation['x-authentication'] !== undefined)
        return 'webhook-signature';
    if (names.has('serviceBearer') || names.has('mutualTLS'))
        return 'service';
    if (names.has('opsCookieAuth'))
        return 'ops-cookie';
    if (names.has('cookieAuth'))
        return 'user-cookie';
    if (names.has('csrfToken'))
        return 'anonymous-csrf';
    if (names.size !== 0)
        throw new ContractSchemaError('Unknown authentication schemes');
    return 'public';
}
function makeDefinition(path: string, method: string, operation: WireOperation): OperationDefinition {
    const parameters = (operation.parameters ?? []).map(p => resolve(p, 'parameters') as unknown as Parameter);
    const parameterNames = new Set(parameters.filter(p => p.in === 'path').map(p => p.name));
    const templateNames = [...path.matchAll(/\{([^{}]+)\}/g)].map(m => m[1]);
    if (templateNames.some(n => n === undefined || !parameterNames.has(n)) || templateNames.length !== parameterNames.size)
        throw new ContractSchemaError('Path parameters do not match template: ' + path);
    if (parameters.some(p => p.in === 'path' && !p.required))
        throw new ContractSchemaError('Path parameters must be required');
    const securitySchemes = (operation.security ?? []).map(requirement => Object.keys(requirement));
    const names = new Set(securitySchemes.flat());
    for (const name of names)
        if (!Object.prototype.hasOwnProperty.call(doc.components.securitySchemes, name))
            throw new ContractSchemaError('Unresolved security scheme: ' + name);
    const security = category(operation, names);
    const bodyMode = security === 'webhook-signature' ? 'raw' : operation.requestBody === undefined ? 'none' : 'json';
    let bodySchema: z.ZodType = z.undefined();
    if (bodyMode === 'raw')
        bodySchema = rawBodySchema;
    else if (bodyMode === 'json') {
        const request = resolve(operation.requestBody, 'requestBodies');
        const source = jsonContent(request);
        if (source === undefined)
            throw new ContractSchemaError('JSON request schema missing: ' + operation.operationId);
        // Widen only the static pipe output; the finite-JSON guard still executes first.
        bodySchema = (jsonValueSchema as z.ZodType<unknown>).pipe(schemaCompiler.compile(source));
        if (request.required !== true)
            bodySchema = bodySchema.optional();
    }
    const pathSchema = parameterShape(parameters, 'path');
    let querySchema = parameterShape(parameters, 'query');
    if (parameters.some(p => p.name === 'window_start') && parameters.some(p => p.name === 'window_end')) {
        querySchema = querySchema.superRefine((value, context) => {
            if ((value.window_start === undefined) !== (value.window_end === undefined))
                context.addIssue({ code: 'custom', message: 'window_start and window_end must be supplied together' });
            if (typeof value.window_start === 'string' && typeof value.window_end === 'string' && Date.parse(value.window_start) >= Date.parse(value.window_end))
                context.addIssue({ code: 'custom', message: 'window_start must precede window_end' });
        });
    }
    const responseSchemas: Record<string, z.ZodType> = {};
    for (const [status, response] of Object.entries(operation.responses)) {
        const source = jsonContent(resolve(response, 'responses'));
        if (source !== undefined)
            responseSchemas[status] = schemaCompiler.compile(source);
    }
    const successKey = Object.keys(operation.responses).find(status => /^[23][0-9]{2}$/.test(status));
    if (!successKey)
        throw new ContractSchemaError('No success response: ' + operation.operationId);
    const responseSchema = responseSchemas[successKey];
    const idempotency = data(operation['x-idempotency'], 'x-idempotency');
    const hasHeader = (name: string): boolean => parameters.some(p => p.in === 'header' && p.required === true && p.name.toLowerCase() === name.toLowerCase());
    const requiresIdempotency = hasHeader('Idempotency-Key');
    const requiresStepUp = operation['x-step-up-required'] === true;
    const headerModes = ['required_header', 'single_delivery_no_secret_response_replay'];
    if (headerModes.includes(String(idempotency.mode)) !== requiresIdempotency)
        throw new ContractSchemaError('Idempotency metadata mismatch: ' + operation.operationId);
    if (requiresStepUp !== hasHeader('X-Step-Up-Id'))
        throw new ContractSchemaError('Step-up metadata mismatch: ' + operation.operationId);
    const permissions = operation['x-permissions'];
    if (!Array.isArray(permissions) || !permissions.every(value => typeof value === 'string'))
        throw new ContractSchemaError('Invalid x-permissions');
    const extensions = Object.fromEntries(Object.entries(operation).filter(([key]) => key.startsWith('x-')));
    const operationKind = operation['x-operation-kind'];
    const requestSchema = z.strictObject({ body: bodySchema, query: querySchema, params: pathSchema });
    return Object.freeze({
        operationId: operation.operationId, method: method.toUpperCase() as HttpMethod, path,
        permissions: Object.freeze([...permissions]) as readonly string[], security, securityCategory: security,
        securitySchemes: Object.freeze(securitySchemes.map(schemes => Object.freeze(schemes))),
        requiresCsrf: names.has('csrfToken'), requiresIdempotency, requiresIfMatch: hasHeader('If-Match'), requiresStepUp,
        isPublic: security === 'public' || security === 'anonymous-csrf', requestSchema, bodySchema, querySchema, pathSchema,
        ...(responseSchema === undefined ? {} : { responseSchema }), responseSchemas: Object.freeze(responseSchemas), successStatus: Number(successKey),
        bodyMode, rawBodyRequired: bodyMode === 'raw', ...(typeof operationKind === 'string' ? { operationKind } : {}),
        idempotencyMode: String(idempotency.mode), extensions: Object.freeze(extensions),
    });
}
export const operationCatalog: readonly OperationDefinition[] = Object.freeze(Object.entries(doc.paths).flatMap(([path, item]) => Object.entries(item)
    .filter(([method]) => methods.has(method))
    .map(([method, operation]) => makeDefinition(path, method, operation))));
if (operationCatalog.length !== 100 || new Set(operationCatalog.map(def => def.operationId)).size !== operationCatalog.length)
    throw new ContractSchemaError('Expected exactly 100 unique operations');
export const allOperationCatalog: readonly OperationDefinition[] = Object.freeze([...operationCatalog,...extendedOperationCatalog]);
export const operationsById: Readonly<Record<string, OperationDefinition>> = Object.freeze(Object.fromEntries(allOperationCatalog.map(def => [def.operationId, def])));
function safeSegments(path: string): string[] | undefined {
    if (!path.startsWith('/') || path.includes('#') || /[\\\x00-\x20\x7f]/.test(path))
        return undefined;
    const pathname = path.split('?', 1)[0];
    if (!pathname)
        return undefined;
    const withoutMount = pathname.startsWith('/api/v1/') ? pathname.slice(7) : pathname;
    if (withoutMount.includes('//') || withoutMount.endsWith('/'))
        return undefined;
    try {
        const segments = withoutMount.slice(1).split('/').map(segment => decodeURIComponent(segment));
        return segments.some(segment => !segment || segment === '.' || segment === '..' || /[/%\\\x00-\x20\x7f?#]/.test(segment)) ? undefined : segments;
    }
    catch {
        return undefined;
    }
}
/** Exact method/segment match, never URL-normalizes dot segments or encoded separators. */
export function matchOperation(method: string, path: string): OperationMatch | undefined {
    const segments = safeSegments(path);
    if (!segments)
        return undefined;
    for (const definition of allOperationCatalog) {
        if (definition.method !== method.toUpperCase())
            continue;
        const template = definition.path.slice(1).split('/');
        if (template.length !== segments.length)
            continue;
        const params: Record<string, string> = {};
        let matches = true;
        for (let i = 0; i < template.length; i++) {
            const token = template[i], segment = segments[i];
            if (token === undefined || segment === undefined) {
                matches = false;
                break;
            }
            if (token.startsWith('{') && token.endsWith('}'))
                params[token.slice(1, -1)] = segment;
            else if (token !== segment) {
                matches = false;
                break;
            }
        }
        if (matches)
            return { definition, params };
    }
    return undefined;
}
function normalizeQuery(input: unknown): unknown {
    if (!(input instanceof URLSearchParams))
        return input ?? {};
    const output: Record<string, string | string[]> = {};
    for (const [key, value] of input) {
        if (['__proto__', 'constructor', 'prototype'].includes(key))
            throw new z.ZodError([{ code: 'custom', path: ['query', key], message: 'Unsafe query key' }]);
        const previous = output[key];
        output[key] = previous === undefined ? value : Array.isArray(previous) ? [...previous, value] : [previous, value];
    }
    return output;
}
/** Structural validation only; role/audience/object ownership and monetary rules belong to the engine. */
export function parseRequest(definition: OperationDefinition, input: RequestInput = {}): ParsedRequest {
    if (input.params !== undefined && input.path !== undefined)
        throw new z.ZodError([{ code: 'custom', path: ['params'], message: 'Specify params or path, not both' }]);
    return parseRuntimeRequest(definition,{...input,query:normalizeQuery(input.query)}) ?? definition.requestSchema.parse({ body: input.body, query: normalizeQuery(input.query), params: input.params ?? input.path ?? {} });
}
export const validateOperationInput = parseRequest;
export function parseOperationResponse(definition: OperationDefinition, value: unknown, status = definition.successStatus): unknown {
    const schema = definition.operationId==='deliverKeySecret'&&status===202?runtimeResponseSchema(definition.operationId,status):status===definition.successStatus ? runtimeResponseSchema(definition.operationId,status)??definition.responseSchemas[String(status)] : definition.responseSchemas[String(status)];
    if (!schema)
        throw new ContractSchemaError('No JSON response schema for ' + definition.operationId + '/' + status);
    return schema.parse(value);
}

