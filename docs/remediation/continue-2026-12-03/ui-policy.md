# W18 + W33 UI policy remediation

## Scope and contracts

Only the authorized console sources, their new focused tests, and this note are changed by the UI worker:

- [Consumer UI](../../../apps/console/src/consumer.tsx)
- [Supply UI](../../../apps/console/src/supply.tsx)
- [Consumer behavioral tests](../../../apps/console/src/consumer-policy.test.tsx)
- [Supply behavioral tests](../../../apps/console/src/supply-policy.test.tsx)

No redesign, dependency installation, browser session, live credential, native gateway call, Docker/WSL job, or frontend-wide formatting was used. Backend/domain/contracts and runner changes belong to lead; the UI worker does not edit them.

### W18 — Key requests and returned restrictions

- Key restriction features come **only** from top-level `browserContext.options.native_key_fields`, with the strict supported subset `expiry` / `ip_allowlist`. Missing, malformed, duplicate, or unknown feature values fail closed. Public catalog configuration, role, demo/native mode, and global manifest flags do not grant these controls.
- Create still requires the actual `createKey` action, ready provisioning, and a valid backend-approved access profile. Publishing restriction fields cannot unhold creation. A submit helper checks these same facts, not only button presentation.
- Expiry is a text ISO/RFC3339 value containing seconds and an explicit `Z` or numeric offset, at most millisecond precision. Invalid calendar dates and offset-less/local-time drafts are rejected; the browser does not use a local datetime picker or `Date` rollover to reinterpret the request. The server owns future-window validation and canonicalization.
- IP drafts accept IPv4, IPv6 addresses, and IPv4 CIDR only, at most 32 unique entries. The browser trims separators/outer whitespace but does not invent DNS resolution or native policy semantics. The server revalidates/normalizes addresses. Empty requested values mean `expires_at:null` / `ip_allowlist:[]`; unsupported nonempty drafts are rejected rather than silently dropped.
- Existing policy edit uses PATCH, the original string revision (`If-Match` through the existing command hook), the existing access profile, and a complete known policy. Returned actual expiry/IP observations initialize the draft and replace older stored values; hidden actual restrictions are preserved. Terminal/unconfirmed states, missing policy/revision, unknown policy fields, unknown actual expiry/IP, and any non-null budget block editing. Loss of a field capability does not silently remove a draft.
- No numeric money input, client floating-point budget calculation, hard budget, or zero-overdraft guarantee is introduced. The request budget is always `null`.
- Key facts render the actual top-level expiry/IP observation when supplied; explicit top-level unknown/null IP is not replaced by the stored policy. A null actual expiry means no expiry only when `expiry_observation_status:'observed'`; status `unknown` remains unknown and blocks editing. Only absent optional observation fields may fall back to the returned policy, with the explicit label `策略记录，非新观测`. Missing restriction facts are not presented as unlimited or already effective.
- Revoke preserves an optional non-sensitive user comment with `{reason_code:'user_requested',comment}`. Empty comments omit the optional property; bounded text/control-character checks are explicit. Lead confirmed the domain change to accept/freeze this public-contract comment without passing it to the native DTO or logging its content. The UI does not promise independent comment storage or silently discard typed nonempty text.
- All mutations retain the existing `useCommand` idempotency/uncertain-intent fence, real intent-bound step-up where required, and original operation lookup. UI acceptance is not an effective-state claim.

### W33 — Supply source refresh and optional facts

- Resource detail has a gated **POST** `/supply/accounts/:id/refresh` command with the exact empty request body. `useCommand` determines the real step-up requirement from the operation contract; no demo grant or fake verified flag is added.
- A separately named read-only control re-fetches the stored status. Query `as_of` is labeled as query time, never source observation time. The POST response and operation lookup do not fabricate new capacity or advance a source timestamp.
- Source status, actual observation/update timestamps, staleness, and a returned optional `capacity.unknown_reason` remain visible. Missing capacity is unknown, not zero or a computed percentage. No hard self-reservation promise is added.
- Alias, masked identity, allowed capabilities, last-used time, and authorization-update time render only from optional public response fields. Unpublished data has explicit unknown labels. No native account identifier, token, or arbitrary source payload is displayed.

## Required coordinated backend changes

Lead owns and confirmed the following integration work:

1. Publish top-level browser-context `options.native_key_fields` from the actual configured key coordinator/policy; native absence yields `[]`. Demo fields are an explicit simulation policy, not production enablement.
2. Accept bounded optional revoke comment, freeze it in original intent/digest, reject sensitive/control content, and omit it from native requests/logs.
3. Add optional actual Key `ip_allowlist` (nullable unknown), `expiry_observation_status` (`observed` / `unknown`), and safe optional supply public fields to runtime response schemas/projections.
4. Accept real `supply_refresh` operation kinds in Accepted/operation responses. Initial UI hook regression reproduced `BAD_RESPONSE` for the previously valid domain response. Add authoritative refresh hold/error reason to optional `capacity.unknown_reason`.
5. Include focused TSX tests and automatic JSX transform in the root-owned Vitest configuration.

## Verification

- Scoped no-emit TypeScript: `node node_modules/typescript/bin/tsc --noEmit --project apps/console/tsconfig.json --pretty false` — passed before and after focused test addition.
- Focused source Vitest command: `node node_modules/vitest/vitest.mjs run apps/console/src/consumer-policy.test.tsx apps/console/src/supply-policy.test.tsx --maxWorkers=1 --minWorkers=1 --no-cache`.
- Final focused source run: **46/46 passed** (38 consumer + 8 supply), two test files, exit 0. This includes the real `useCommand` POST receiving the actual `supply_refresh` Accepted response after lead's coordinated schema correction.
- Scoped console no-emit TypeScript passed again with the final components and focused tests, exit 0.
- An earlier hook test reproduced `BAD_RESPONSE` for the missing Accepted `supply_refresh` enum; the root-owned runtime schema now accepts the actual kind. The test retains the actual response parser and does not weaken validation.
- Tests exercise real SSR components, pure builders used by those components, strict request schemas, action/feature gates, hidden-policy preservation, string revisions beyond 2^53, source POST transport, uncertain-intent fencing, and the native options/assertion/verify flow for a step-up-required command. They are not brittle source-string tests.

## Remaining validation boundary

No live browser, WebAuthn device, source-worker delivery, independent native observation, or production restriction enforcement is claimed by these local synthetic tests. Formal create remains held according to the real action capability. Full repository TypeScript/build and backend/domain integration checks belong to lead.
