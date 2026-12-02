import { z } from 'zod';
import { openapi } from './openapi.generated.js';
import { createSchemaCompiler, jsonValueSchema, jsonObjectSchema } from './schema-engine.js';
import type { SchemaName, SchemaType } from './schema-types.js';
export const schemaCompiler = createSchemaCompiler(openapi);
export type ComponentSchemas = {
    readonly [K in SchemaName]: z.ZodType<SchemaType<(typeof openapi.components.schemas)[K]>>;
};
// Runtime guard + compiler are unchanged; the bridge connects generated names to their type-level mirror.
const generated = Object.fromEntries(Object.keys(openapi.components.schemas).map(name => [name, (jsonValueSchema as z.ZodType<unknown>).pipe(schemaCompiler.named(name))])) as unknown as ComponentSchemas;
export type Schemas = ComponentSchemas & {
    readonly JsonValue: typeof jsonValueSchema;
    readonly JsonObject: typeof jsonObjectSchema;
};
export const schemas: Schemas = Object.freeze({ ...generated, JsonValue: jsonValueSchema, JsonObject: jsonObjectSchema });
export const rawBodySchema = z.custom<Uint8Array>(value => value instanceof Uint8Array && value.byteLength > 0 && value.byteLength <= 1048576, 'Expected nonempty raw bytes, at most 1 MiB');

