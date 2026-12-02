import type { openapi } from './openapi.generated.js';
export type SchemaName = keyof typeof openapi.components.schemas;
type RequiredNames<S> = S extends {
    readonly required: readonly (infer K)[];
} ? K : never;
type Literal = string | number | boolean | null;
type Objects<S, P extends Readonly<Record<string, unknown>>> = {
    -readonly [K in keyof P as K extends RequiredNames<S> ? K : never]: SchemaType<P[K]>;
} & {
    -readonly [K in keyof P as K extends RequiredNames<S> ? never : K]?: SchemaType<P[K]>;
};
/** Type-level mirror of the deliberately restricted runtime schema interpreter. */
export type SchemaType<S> = S extends {
    readonly $ref: infer R extends string;
} ? RefType<R> : S extends {
    readonly const: infer L extends Literal;
} ? L : S extends {
    readonly enum: readonly (infer L extends Literal)[];
} ? L : S extends {
    readonly anyOf: readonly (infer A)[];
} ? SchemaType<A> : S extends {
    readonly type: 'null';
} ? null : S extends {
    readonly type: 'string';
} ? string : S extends {
    readonly type: 'integer' | 'number';
} ? number : S extends {
    readonly type: 'boolean';
} ? boolean : S extends {
    readonly type: 'array';
    readonly items: infer I;
} ? SchemaType<I>[] : S extends {
    readonly type: 'object';
    readonly properties: infer P extends Readonly<Record<string, unknown>>;
} ? Objects<S, P> : S extends {
    readonly type: 'object';
    readonly additionalProperties: infer A extends Readonly<Record<string, unknown>>;
} ? Record<string, SchemaType<A>> : S extends {
    readonly type: 'object';
} ? Record<string, never> : never;
type RefType<R extends string> = R extends `#/components/schemas/${infer N extends SchemaName}` ? SchemaType<(typeof openapi.components.schemas)[N]> : never;

