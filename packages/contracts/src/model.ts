import type { z } from 'zod';
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
export type SecurityCategory = 'public' | 'anonymous-csrf' | 'user-cookie' | 'ops-cookie' | 'service' | 'webhook-signature';
/** Security metadata is not authorization. The API engine owns cookie audiences/roles. */
export interface OperationDefinition {
    readonly operationId: string;
    readonly method: HttpMethod;
    /** OpenAPI path, without the /api/v1 mount prefix. */
    readonly path: string;
    readonly permissions: readonly string[];
    readonly security: SecurityCategory;
    readonly securityCategory: SecurityCategory;
    readonly securitySchemes: readonly (readonly string[])[];
    readonly requiresCsrf: boolean;
    readonly requiresIdempotency: boolean;
    readonly requiresIfMatch: boolean;
    readonly requiresStepUp: boolean;
    readonly isPublic: boolean;
    readonly requestSchema: z.ZodType<ParsedRequest>;
    readonly bodySchema: z.ZodType;
    readonly querySchema: z.ZodType;
    readonly pathSchema: z.ZodType;
    readonly responseSchema?: z.ZodType;
    readonly responseSchemas: Readonly<Record<string, z.ZodType>>;
    readonly successStatus: number;
    /** Raw bytes must be retained and verified by a provider adapter before decoding. */
    readonly bodyMode: 'json' | 'none' | 'raw';
    readonly rawBodyRequired: boolean;
    readonly operationKind?: string;
    readonly idempotencyMode: string;
    readonly extensions: Readonly<Record<string, unknown>>;
}
export interface RequestInput {
    readonly body?: unknown;
    readonly query?: unknown;
    readonly params?: unknown;
    /** Alias of params for adapters which call route parameters path. */
    readonly path?: unknown;
}
export interface ParsedRequest {
    readonly body?: unknown;
    readonly query: Record<string, unknown>;
    readonly params: Record<string, unknown>;
}
export interface OperationMatch {
    readonly definition: OperationDefinition;
    readonly params: Record<string, string>;
}

