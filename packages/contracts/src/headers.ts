import { z } from 'zod';
import { openapi } from './openapi.generated.js';
import { schemaCompiler } from './schemas.js';
import type { OperationDefinition } from './model.js';
const headerSchemas: Readonly<Record<string, z.ZodType>> = Object.freeze(Object.fromEntries(Object.values(openapi.components.parameters).filter(parameter => parameter.in === 'header').map(parameter => [parameter.name.toLowerCase(), schemaCompiler.compile(parameter.schema)])));
/**
 * Lowercase names, preserve exact value lexemes, validate all recognized present headers.
 * Does not authenticate CSRF/session/step-up receipts or silently trim weak/quoted ETags.
 */
export function validateOperationHeaders(definition: OperationDefinition, headers: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
    const normalized: Record<string, string | undefined> = Object.create(null) as Record<string, string | undefined>;
    for (const [key, value] of Object.entries(headers)) {
        const name = key.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(normalized, name))
            throw new z.ZodError([{ code: 'custom', path: ['headers', name], message: 'Duplicate case-insensitive header name' }]);
        if (value !== undefined && typeof value !== 'string')
            throw new z.ZodError([{ code: 'custom', path: ['headers', name], message: 'Expected a single string header value' }]);
        normalized[name] = value;
    }
    const required = new Set([
        ...(definition.requiresIdempotency ? ['idempotency-key'] : []),
        ...(definition.requiresIfMatch ? ['if-match'] : []),
        ...(definition.requiresStepUp ? ['x-step-up-id'] : []),
    ]);
    const issues: z.core.$ZodIssue[] = [];
    for (const [name, schema] of Object.entries(headerSchemas)) {
        const value = normalized[name];
        if (value === undefined && !required.has(name))
            continue;
        const parsed = schema.safeParse(value);
        if (!parsed.success)
            issues.push(...parsed.error.issues.map(issue => ({ ...issue, path: ['headers', name, ...issue.path] })));
    }
    if (issues.length > 0)
        throw new z.ZodError(issues);
    return normalized;
}

