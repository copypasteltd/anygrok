import { z } from 'zod';
/** JSON wire values: no bigint, undefined, non-finite numbers, classes or cyclic graphs. */
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | {
    [key: string]: JsonValue;
};
export type JsonObject = {
    [key: string]: JsonValue;
};
export function isJsonValue(value: unknown): value is JsonValue {
    const stack: {
        value: unknown;
        ancestors: ReadonlySet<object>;
        depth: number;
    }[] = [{ value, ancestors: new Set(), depth: 0 }];
    let visited = 0;
    while (stack.length > 0) {
        const entry = stack.pop();
        if (!entry || ++visited > 100000 || entry.depth > 128)
            return false;
        const current = entry.value;
        if (current === null || typeof current === 'string' || typeof current === 'boolean')
            continue;
        if (typeof current === 'number') {
            if (!Number.isFinite(current) || Object.is(current, -0))
                return false;
            continue;
        }
        if (typeof current !== 'object' || current === null || entry.ancestors.has(current))
            return false;
        if (!Array.isArray(current) && Object.getPrototypeOf(current) !== Object.prototype && Object.getPrototypeOf(current) !== null)
            return false;
        if (Object.getOwnPropertySymbols(current).length > 0)
            return false;
        const ancestors = new Set(entry.ancestors);
        ancestors.add(current);
        for (const key of Object.keys(current)) {
            const descriptor = Object.getOwnPropertyDescriptor(current, key);
            if (!descriptor || !('value' in descriptor))
                return false;
            stack.push({ value: descriptor.value, ancestors, depth: entry.depth + 1 });
        }
        if (Array.isArray(current) && (Object.keys(current).length !== current.length || Object.keys(current).some((key, index) => key !== String(index))))
            return false;
    }
    return true;
}
export const jsonValueSchema = z.custom<JsonValue>(isJsonValue, 'Expected a finite, acyclic JSON value');
export const jsonObjectSchema: z.ZodType<JsonObject> = jsonValueSchema.pipe(z.record(z.string(), jsonValueSchema));
export interface SchemaDocument {
    readonly components: {
        readonly schemas: Readonly<Record<string, unknown>>;
    };
}
export interface SchemaCompiler {
    compile(schema: unknown): z.ZodType;
    named(name: string): z.ZodType;
}
export class ContractSchemaError extends Error {
    constructor(message: string) { super(message); this.name = 'ContractSchemaError'; }
}
const structuralKeys = new Set(['$ref', 'type', 'properties', 'required', 'additionalProperties', 'items', 'anyOf', 'enum', 'const', 'format', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems']);
const annotationKeys = new Set(['title', 'description', 'default', 'example', 'examples', 'readOnly', 'writeOnly', 'deprecated']);
const primitiveTypes = new Set(['string', 'number', 'integer', 'boolean', 'null', 'array', 'object']);
const decimalPattern = '^-?(0|[1-9][0-9]*)(\\.[0-9]+)?$';
function record(value: unknown, label: string): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new ContractSchemaError(label + ' must be an object');
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null)
        throw new ContractSchemaError(label + ' must be a plain object');
    return value as Record<string, unknown>;
}
function bound(value: unknown, name: string): number | undefined {
    if (value === undefined)
        return undefined;
    if (typeof value !== 'number' || !Number.isFinite(value))
        throw new ContractSchemaError(name + ' must be a finite number');
    if (['minLength', 'maxLength', 'minItems', 'maxItems'].includes(name) && (!Number.isSafeInteger(value) || value < 0))
        throw new ContractSchemaError(name + ' must be a nonnegative safe integer');
    return value;
}
/** Pure string normalization; monetary/native identifiers never pass through Number. */
export function canonicalDecimal(value: string): string {
    if (!/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(value))
        throw new ContractSchemaError('Invalid decimal string');
    if (/^-0(?:\.0+)?$/.test(value))
        throw new ContractSchemaError('Negative zero is forbidden');
    if (!value.includes('.'))
        return value;
    return value.replace(/0+$/, '').replace(/\.$/, '');
}
/**
 * Deliberately small JSON Schema interpreter, not a general AJV replacement.
 * Every reference/keyword is checked before lazy recursive Zod schemas are returned.
 * Unknown schema vocabularies and missing refs fail closed at construction time.
 */
export function createSchemaCompiler(document: SchemaDocument): SchemaCompiler {
    const snapshot = (value: unknown): unknown => {
        if (!isJsonValue(value))
            throw new ContractSchemaError('Schema definitions must be finite plain JSON');
        return JSON.parse(JSON.stringify(value)) as unknown;
    };
    // Own stable bytes: callers cannot mutate a previously audited schema into an unknown ref.
    const definitions = record(snapshot(document.components.schemas), 'components.schemas');
    const audited = new WeakSet<object>();
    const auditing = new WeakSet<object>();
    const cache = new Map<string, z.ZodType>();
    const bodies = new Map<string, z.ZodType>();
    const refName = (ref: unknown): string => {
        if (typeof ref !== 'string' || !ref.startsWith('#/components/schemas/'))
            throw new ContractSchemaError('Unsupported schema ref: ' + String(ref));
        const token = ref.slice('#/components/schemas/'.length);
        if (token.includes('/') || /~(?![01])/u.test(token))
            throw new ContractSchemaError('Invalid schema ref: ' + ref);
        const name = token.replace(/~1/g, '/').replace(/~0/g, '~');
        if (!Object.prototype.hasOwnProperty.call(definitions, name))
            throw new ContractSchemaError('Unresolved schema ref: ' + ref);
        return name;
    };
    const audit = (value: unknown): void => {
        const s = record(value, 'schema');
        if (audited.has(s) || auditing.has(s))
            return;
        auditing.add(s);
        try {
            for (const key of Object.keys(s))
                if (!structuralKeys.has(key) && !annotationKeys.has(key) && !key.startsWith('x-'))
                    throw new ContractSchemaError('Unsupported schema keyword: ' + key);
            if (s.$ref !== undefined)
                audit(definitions[refName(s.$ref)]);
            if (s.type !== undefined && (typeof s.type !== 'string' || !primitiveTypes.has(s.type)))
                throw new ContractSchemaError('Unsupported schema type: ' + String(s.type));
            if (s.anyOf !== undefined) {
                if (!Array.isArray(s.anyOf) || s.anyOf.length < 1)
                    throw new ContractSchemaError('anyOf must be a nonempty schema array');
                s.anyOf.forEach(audit);
            }
            if (s.enum !== undefined && (!Array.isArray(s.enum) || s.enum.length < 1 || !s.enum.every(v => v === null || ['string', 'boolean'].includes(typeof v) || (typeof v === 'number' && Number.isFinite(v) && !Object.is(v, -0)))))
                throw new ContractSchemaError('enum must contain finite JSON primitive literals');
            if (s.const !== undefined && s.const !== null && !['string', 'number', 'boolean'].includes(typeof s.const))
                throw new ContractSchemaError('const must be a JSON primitive literal');
            if (s.$ref === undefined && s.type === undefined && s.anyOf === undefined && s.enum === undefined && !Object.prototype.hasOwnProperty.call(s, 'const'))
                throw new ContractSchemaError('Schema has no supported validation type');
            if (s.format !== undefined && !['uuid', 'date-time', 'uri'].includes(String(s.format)))
                throw new ContractSchemaError('Unsupported schema format: ' + String(s.format));
            if (s.pattern !== undefined) {
                if (typeof s.pattern !== 'string')
                    throw new ContractSchemaError('pattern must be string');
                try {
                    new RegExp(s.pattern, 'u');
                }
                catch {
                    throw new ContractSchemaError('Invalid schema pattern');
                }
            }
            for (const key of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems'])
                bound(s[key], key);
            if (['format', 'pattern', 'minLength', 'maxLength'].some(key => s[key] !== undefined) && s.type !== 'string')
                throw new ContractSchemaError('String constraints require type string');
            if (['minimum', 'maximum'].some(key => s[key] !== undefined) && s.type !== 'number' && s.type !== 'integer')
                throw new ContractSchemaError('Numeric bounds require numeric type');
            if (['minItems', 'maxItems'].some(key => s[key] !== undefined) && s.type !== 'array')
                throw new ContractSchemaError('Array bounds require type array');
            if (s.type === 'object') {
                const props = s.properties === undefined ? {} : record(s.properties, 'properties');
                for (const [key, child] of Object.entries(props)) {
                    if (['__proto__', 'constructor', 'prototype'].includes(key))
                        throw new ContractSchemaError('Unsafe schema property name: ' + key);
                    audit(child);
                }
                if (s.required !== undefined && (!Array.isArray(s.required) || !s.required.every(k => typeof k === 'string' && Object.prototype.hasOwnProperty.call(props, k))))
                    throw new ContractSchemaError('required must name declared object properties');
                if (s.additionalProperties !== undefined && typeof s.additionalProperties !== 'boolean')
                    audit(s.additionalProperties);
            }
            else if (s.properties !== undefined || s.required !== undefined || s.additionalProperties !== undefined)
                throw new ContractSchemaError('Object constraints require type object');
            if (s.type === 'array') {
                if (s.items === undefined)
                    throw new ContractSchemaError('Array schema requires items');
                audit(s.items);
            }
            else if (s.items !== undefined)
                throw new ContractSchemaError('items requires type array');
            audited.add(s);
        }
        finally {
            auditing.delete(s);
        }
    };
    const union = (items: z.ZodType[]): z.ZodType => {
        const first = items[0];
        if (!first)
            throw new ContractSchemaError('Empty union');
        return items.length === 1 ? first : z.union(items as [
            z.ZodType,
            z.ZodType,
            ...z.ZodType[]
        ]);
    };
    const named = (name: string): z.ZodType => {
        if (!Object.prototype.hasOwnProperty.call(definitions, name))
            throw new ContractSchemaError('Unknown schema name: ' + name);
        const existing = cache.get(name);
        if (existing)
            return existing;
        audit(definitions[name]);
        const lazy = z.lazy(() => { const body = bodies.get(name); if (!body)
            throw new ContractSchemaError('Unresolved lazy schema: ' + name); return body; });
        cache.set(name, lazy);
        bodies.set(name, build(record(definitions[name], 'schema')));
        return lazy;
    };
    const build = (s: Record<string, unknown>): z.ZodType => {
        const parts: z.ZodType[] = [];
        if (s.$ref !== undefined)
            parts.push(named(refName(s.$ref)));
        if (s.anyOf !== undefined)
            parts.push(union((s.anyOf as unknown[]).map(v => build(record(v, 'schema')))));
        if (s.enum !== undefined)
            parts.push(union((s.enum as (string | number | boolean | null)[]).map(v => z.literal(v))));
        if (Object.prototype.hasOwnProperty.call(s, 'const'))
            parts.push(z.literal(s.const as string | number | boolean | null));
        switch (s.type) {
            case 'string': {
                let result = z.string();
                const min = bound(s.minLength, 'minLength'), max = bound(s.maxLength, 'maxLength');
                if (min !== undefined)
                    result = result.min(min);
                if (max !== undefined)
                    result = result.max(max);
                if (s.pattern !== undefined)
                    result = result.regex(new RegExp(s.pattern as string, 'u'));
                if (s.format === 'uuid')
                    result = result.uuid();
                if (s.format === 'date-time')
                    result = result.datetime({ offset: true });
                if (s.format === 'uri')
                    result = result.url();
                if (s.pattern === decimalPattern) {
                    parts.push(result.refine(value => !/^-0(?:\.0+)?$/.test(value), 'Negative zero is forbidden').transform(canonicalDecimal));
                }
                else
                    parts.push(result);
                break;
            }
            case 'number':
            case 'integer': {
                let result = s.type === 'integer' ? z.number().int() : z.number();
                const min = bound(s.minimum, 'minimum'), max = bound(s.maximum, 'maximum');
                if (min !== undefined)
                    result = result.min(min);
                if (max !== undefined)
                    result = result.max(max);
                parts.push(result.refine(value => Number.isFinite(value) && !Object.is(value, -0), 'Finite canonical number required'));
                break;
            }
            case 'boolean':
                parts.push(z.boolean());
                break;
            case 'null':
                parts.push(z.null());
                break;
            case 'array': {
                let result = z.array(build(record(s.items, 'items')));
                const min = bound(s.minItems, 'minItems'), max = bound(s.maxItems, 'maxItems');
                if (min !== undefined)
                    result = result.min(min);
                if (max !== undefined)
                    result = result.max(max);
                parts.push(result);
                break;
            }
            case 'object': {
                const props = s.properties === undefined ? {} : record(s.properties, 'properties');
                const required = new Set((s.required ?? []) as string[]);
                const shape: Record<string, z.ZodType> = {};
                for (const [key, child] of Object.entries(props)) {
                    if (['__proto__', 'constructor', 'prototype'].includes(key))
                        throw new ContractSchemaError('Unsafe schema property name: ' + key);
                    const childSchema = build(record(child, 'property'));
                    shape[key] = required.has(key) ? childSchema : childSchema.optional();
                }
                const result = z.strictObject(shape);
                if (s.additionalProperties === true)
                    parts.push(result.catchall(jsonValueSchema));
                else if (s.additionalProperties && typeof s.additionalProperties === 'object')
                    parts.push(result.catchall(build(record(s.additionalProperties, 'additionalProperties'))));
                else
                    parts.push(result);
                break;
            }
        }
        const first = parts[0];
        if (!first)
            throw new ContractSchemaError('Unsupported empty schema');
        return parts.slice(1).reduce<z.ZodType>((left, right) => z.intersection(left, right), first);
    };
    // Eagerly audit even currently unreferenced components: incomplete schemas cannot hide.
    for (const schema of Object.values(definitions))
        audit(schema);
    return { compile(schema) { const copy = snapshot(schema); audit(copy); return build(record(copy, 'schema')); }, named };
}

