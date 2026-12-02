# Contracts implementation

## Scope and source of truth

- HTTP-only package: no imports of domain Actor/State or any API runtime, and no network/real-provider calls.
- The reviewed source is [platform-openapi.json](../technical/contracts/platform-openapi.json). A lead-approved v0.4 source-contract overlay changes only UserView.consumer_id from UUID to UUID | null (still required), with x-runtime-change provenance. Authenticated operators or identities whose consumer has not been provisioned must expose null, never a fabricated consumer identity. The source info.version remains 0.3.0-draft; this isolated correction is annotated as runtime change 0.4.0.
- [Generated snapshot](../../packages/contracts/src/openapi.generated.ts) contains the exact JSON as a TypeScript const: 100 operations, 121 component schemas.
- [Generator](../../packages/contracts/src/codegen.mjs) runs with `node packages/contracts/src/codegen.mjs`. It also regenerates named DTO exports, routes, and operation input/response type maps. Regeneration is deterministic and requires no installed dependencies or network access.

## Public API

Import from `@anygrok/contracts` ([entry point](../../packages/contracts/src/index.ts)).

```ts
const matched = matchOperation('POST', '/api/v1/consumer/keys');
if (matched) {
  const parsed = parseRequest(matched.definition, {
    body: requestBody,
    query: new URLSearchParams(),
    params: matched.params,
  });
  // parsed = { body?, query, params }; structural validation throws ZodError.
}
```

- `operationCatalog`: frozen array of all 100 definitions; method is uppercase, path excludes the API mount.
- `operationsById`: definition lookup. Unknown ids return undefined with strict/noUncheckedIndexedAccess enabled.
- `routes`: operationId → path template, no transport client or hidden request behavior.
- `matchOperation(method, path)`: pure exact segment matcher; supports bare contract paths and the explicit /api/v1 mount. Returns `{definition,params}|undefined`. It decodes each segment once without URL dot-segment normalization, refuses encoded separators/double encoding/traversal/controls, and never falls back from HEAD to GET.
- `parseRequest(def, {body?,query?,params?})` (alias `validateOperationInput`): normalized-envelope parsing. `path` can be used as a params alias, never together with params.
- `requestSchema` validates that envelope; `bodySchema/querySchema/pathSchema` are also available separately.
- `validateOperationHeaders(def, headers)` returns lowercase header names without altering value lexemes. Required Idempotency-Key / If-Match / X-Step-Up-Id are checked from catalog flags; any recognized header that is present is validated even on read routes. Duplicate case-insensitive header names are rejected. Unrelated transport headers are preserved; CSRF/Origin/session authentication remains the API engine’s job.
- `parseOperationResponse(def, value, status?)` selects status-specific JSON schema. Successful projections are naked DTOs, not `{data:...}`. Accepted responses are `{operation: Operation}`. Non-JSON downloads/redirects have no responseSchema and are not silently accepted as arbitrary JSON.
- `schemas` exposes all 121 named strict component schemas plus JsonValue/JsonObject. DTOs are exported as `z.infer<typeof schemas.Name>`; aliases include User, Key, Usage. JsonValue is recursive finite JSON, excluding bigint, undefined, accessors, class instances, cycles, sparse arrays, and negative zero. A bounded traversal (128 levels / 100,000 values) prevents runaway validation.
- `OperationRequest<Id>/OperationResponse<Id>` and map interfaces provide per-operation UI HTTP types.

## Security contract, not authorization

Definitions expose `permissions`, `security/securityCategory`, `securitySchemes` (OR alternatives containing AND scheme names), all requested `requires*` flags, isPublic, bodyMode, rawBodyRequired, operationKind, idempotencyMode and original x-* extensions.

Categories: public, anonymous-csrf, user-cookie, ops-cookie, service, webhook-signature. CSRF-only login is unauthenticated but still requires browser-bound CSRF/Origin checks. The private ingest service is never public: both serviceBearer and mutualTLS are required. Provider webhooks are signature-authenticated, not public just because OpenAPI security is empty.

The API engine owns credentials, Origin checks, user/ops cookie audience separation, role membership, object ownership, state transitions, idempotency storage, If-Match CAS and step-up receipt binding. Catalog metadata never authorizes a request. Idempotency-Key, If-Match and X-Step-Up-Id requirements are derived from declared required headers and checked against x-* policy. One-shot key secret delivery retains Idempotency-Key but its mode explicitly prohibits secret-response replay.

## Runtime schema whitelist

[Interpreter](../../packages/contracts/src/schema-engine.ts) supports local component refs (including recursive references), strict object properties/required, typed additional-property maps, anyOf, primitive enum/const, scalar/array types, uuid/date-time/uri formats, patterns, lengths, numeric and array bounds. Annotation keys have no validation authority. Unsupported types, formats, keywords, annotation-only schemas, inapplicable constraints and unresolved/external refs throw ContractSchemaError. Every component is audited eagerly, including unused components and dormant union branches. The compiler snapshots input schema bytes so callers cannot mutate a validated schema to bypass reference resolution.

The package defaults objects to strict rejection, never stripping unknown input keys. Optional query integer limits allow canonical decimal digit strings only, bounded by schema (1..100), and reject duplicate or unknown query keys. Paired time windows require offsets and an increasing interval. Callback GET query validation is generated from parameters, not from a request body. JSON decimal strings and native identifiers never pass through Number; trailing fractional zeros are normalized using only string operations, and every spelling of negative zero is rejected. Monetary positivity, scale and approved policy remain domain responsibilities.

## Raw-body and demo-only exceptions

Both webhook definitions use bodyMode=raw. Their schema accepts only nonempty Uint8Array bytes (including Buffer), at most 1 MiB; it never JSON-parses, reserializes or mutates them. Raw byte validation does not verify authenticity: a configured provider adapter must verify signature/timestamp/replay identity before processing.

[demoCatalogSchema](../../packages/contracts/src/demo.ts) is an explicit opt-in Catalog extension with simulation=true and strict typed options. These fields never widen canonical Catalog or any production response. It is only appropriate when the engine is in its clearly marked simulation mode. Other DTOs remain exact canonical projections.

## Source contract limitations reported to integration lead

1. KeyPatch description requires at least one field, but its JSON Schema has required=[] and no minProperties. The strict structural compiler mirrors the source; the domain engine must reject an empty patch.
2. Callback GET declares required state and optional code/error, without an exclusive-success/error relation or state minLength. Protocol logic must reject malformed combinations and validate single-use state/PKCE/browser binding.
3. Webhook application/json schemas intentionally contain only descriptions (no structural validation). They are handled exclusively by the explicit raw-body path; the generic interpreter refuses annotation-only schemas instead of falling back to any.
4. Positive money, purpose-specific quote destination fields, version/scale approval, capability gates and state-dependent decision subsets are described business rules, not encoded schema constraints. They require domain validation.
5. Redirect (303) and export content responses are not JSON DTOs; response validation must select media type/status appropriately.

## Verification

[Unit tests](../../packages/contracts/src/contracts.test.ts) cover all 100 operation IDs/routes/path parameters/security/header/x-* metadata plus escaping/traversal, unknown fields, UUID/URI/timestamp, raw body identity, precision/negative zero, JSON types/cycles, query limits/window pairs, recursive maps/unions, unknown schema/ref fail-closed behavior, inferred DTO types and demo strictness.

Commands after the root-managed dependency installation is complete:

```sh
node node_modules/typescript/bin/tsc -b packages/contracts --pretty false
node node_modules/vitest/vitest.mjs run packages/contracts/src/contracts.test.ts
```

No browsers, virtualization, real provider API or package installation are invoked by this package task. Verification results are reported separately once tools are available; no runtime PASS is inferred from generated source alone.
