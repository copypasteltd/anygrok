# Batch 02 — native Key create caller

Date: 2026-12-03, Asia/Taipei. Scope: caller/runtime/tests only. Root owns factory, facade, shared DB/contracts and UI integration.

## Implemented

- [NativeKeyCoordinator](<../../../apps/api/src/native-key-coordinator.ts>) accepts `createSource?: NativeKeyCreatePort`. Supported operations derive from the port: without it `supportsCreate` stays false and only update/revoke are allowed. Rotation remains closed; delivery uses its separate coordinator.
- [Native create source runtime](<../../../apps/api/src/native-key-create-runtime.ts>) exports `createNativeKeyCreateRuntime(env,binding,options)`, `NativeKeyCreatePort` and `NativeKeyCreateRuntime`.
- Create uses actual `claimNativeKeyOperation`, a fresh server-generated Key-reference UUID, original request/session proof and `native_key_claim`. The typed claim must COMMIT before the first source command. BFF never directly creates a native Key.
- Current `nativeKeyDispatchPlan` is checked immediately before first source dispatch. A stale session/policy or rejected prepared claim reaches zero create-source calls.
- Source command bodies contain only the original operation UUID. Desired owner, native identity, group, policy, namespace, marker, native Key ID, URL and scope are never sent by BFF as authority.
- `verifyRawEvidenceReceipt` verifies exact raw Ed25519 bytes. The runtime checks namespace/kind/subject, exact eight original-create payload fields, and `native-response-sha256:<digest>` provenance. The coordinator independently matches target/owner/marker/command/dispatch facts against the committed intent.
- Exact bytes/signature pass through the independent receipt registry. ACK must equal the signature-derived stable evidence ID and payload digest. Local desired facts or aggregate verified booleans do not authorize success.
- `native_key_original_receipt` + `recordNativeKeyCreateReceipt` COMMIT before complete independent readback/apply. Create readback identifies the native Key only from the original receipt's actual native ID, never marker adoption. Generic readback alone cannot complete create.
- Existing single-dispatch update/revoke flows are unchanged.

## Strict operator configuration

`NATIVE_KEY_CREATE_SOURCE_CONFIG` points to public configuration with this exact schema:

```json
{
  "schema_version": "anygrok.native-key-create-source.v1",
  "binding": "<replace with exact full RuntimeBinding object; profile bff>",
  "source_endpoint": "https://approved-source.example.invalid/native-keys/create",
  "registry_endpoint": "https://approved-registry.example.invalid/evidence-receipt",
  "authorities": [{
    "key_id": "approved-public-key-id",
    "issuer": "approved-independent-source",
    "public_key": "<Ed25519 PUBLIC KEY PEM only>",
    "allowed_kinds": ["native_key_create_receipt"],
    "valid_until": "2026-12-04T00:00:00.000Z"
  }]
}
```

This illustrates shape, not deployable authority; binding/key placeholders must be replaced with independently approved values. Bearers come only from separate server env `NATIVE_KEY_CREATE_SOURCE_TOKEN` and existing `NATIVE_KEY_REGISTRY_TOKEN`. Equal/missing/empty/control-bearing/oversized tokens fail closed. No signing key, private PEM, native credential or endpoint override is allowed here. Unknown config fields, binding mismatch, duplicate key IDs/public keys, non-Ed25519 keys, non-HTTPS URLs, userinfo, query/fragment and changed paths are rejected. No source config + no source token means creation disabled; partial config fails startup.

Startup awaits actual authenticated `GET /source-evidence/ready` with exact environment, required kinds, `database: registry-readable` and `cash_effect: none`. Then a fresh source challenge verifies exact RuntimeBinding/profile, `original-native-key-create-v1` strategy, registry endpoint, approved kind set, signer and bounded sixty-second readiness lifetime. Every operation rechecks current readiness; no unconditional or synthetic readiness is fabricated.

All HTTP uses fixed endpoint/origin, explicit bearer, redirect:error, credentials:omit, no-store and fifteen-second deadlines. JSON streams are bounded to 2 MiB, create signed raw to 1 MiB and secret signed raw to 64 KiB. Signed JSON uses fatal UTF-8 and canonical UTC times. Config reading uses the existing bounded native JSON loader.

## Recovery and original proof

- First call: `POST /native-keys/create`, exact `{operation_id}`.
- Recovery: `GET /native-keys/original/<UUID>`, same source bearer, no body/query. No create retry, login replay or TTL renewal.
- Both return exact signed raw envelopes or exact operation-scoped sanitized409 unknown. Missing capture/bad signature/foreign facts/missing registry proof stays held, even if a native marker matches.
- Duplicate requests and restart recovery query only the source's saved original capture. Native ID88 from capture cannot be replaced by marker-identical ID89. Full independent readback must agree before success.
- New execute receipts require the shared current five-minute admission window. Historical lookup may verify unchanged signature at signed issued time only as a cryptographic step. Current local authority/binding/expiry still must be valid. The subsequent independent registry exact-original ACK is mandatory and is the final registered-proof gate. It cannot self-authorize a previously unregistered stale receipt, renew TTL, or treat historical signature verification as current admission.

## Root-authorized optional secret source adapter

Operator `allowed_kinds` must explicitly permit all3: `native_key_create_receipt`, `native_key_secret_ready` and `native_key_secret_consumption`. Signed source capabilities and actual registry readiness must support all3. Create-only configuration tolerates the source advertising the other approved two kinds but exposes no secret delivery port. Guessed kinds and partial ready/consumption sets are rejected.

Runtime adds:

- `authorities`: readonly public receipt authorities, exact configured kind scopes.
- Optional `secretDelivery` matching [KeySecretDeliverySourcePort](<../../../apps/api/src/key-delivery-coordinator.ts>): `preflight()`, `deliver({delivery_operation_id})`, `persistReceipt({raw_body_base64,signature})`.
- `prepareSecretReady(createOperationId)`: fixed `POST /native-keys/secret-ready`, exact `{create_operation_id}`, verifies and persists ready proof before returning trusted evidence.

Delivery uses only fixed `POST /native-keys/deliver` with delivery UUID. Actual source `{secret,raw_body_base64,signature}` is validated and mapped to `{secret,receipt}` for the separately owned delivery coordinator. It does not auto-deliver from create, persist/log plaintext, return a secret in create response, or provide a recovery resend. Consumption exact11 payload and ready exact9 payload must satisfy namespace, subject, target, provenance and fixed lifetime. `persistReceipt` rechecks exact raw signature/live authority and independent ACK. Sanitized unknown never carries plaintext.

After fresh create or pending-create recovery succeeds, caller may obtain independent ready proof and publish it via `withOriginalReceiptProposal` + `applyTrustedReceiptTransition`. Actual `receipt_ingress` replay independently resolves event ID/raw digest/issuer from registry. Caller does not set key availability true. Root projection/delivery consumes persisted proof. Unavailable/expired readiness leaves the already-confirmed create unchanged. Caller does not arbitrarily reprepare readiness on terminal create duplicates or GET requests. Original secret expiry is never renewed.

## Validation

1. [Bounded test report](<batch02-key-caller-tests.json>): **28/28 passed**, two files, one worker, final run **9.83 seconds**.
   - [18 runtime tests](<../../../apps/api/src/native-key-create-runtime.test.ts>): strict config; real Ed25519 over exact noncanonical raw; registry readiness; challenge/binding/strategy/kinds; expired authority; exact ACK; historical original gate; response bounds/redirects; ID-only secret adapter; payload scope/TTL; post-ACK recheck; zero plaintext persistence.
   - [10 coordinator tests](<../../../apps/api/src/native-key-create-coordinator.test.ts>): actual domain claim/original/apply; real session admission; normalized store-unit/prepared persistence and authoritative replay; independent native client reads + actual NativeSourceAttestor Ed25519; unknown/lost ACK/duplicate/restart; foreign/missing originals; no ID89 marker adoption; receipt_ingress ready publication; unavailable readiness leaves create confirmed.
2. [Strict source-alias checker](<batch02-key-caller-typecheck.mjs>): **4 selected roots, 497 source files, 0 diagnostics**, strict/noUncheckedIndexedAccess/exactOptionalPropertyTypes, **noEmit**. No dist/declaration/build output.
3. Existing [update/revoke regression](<../../../apps/api/src/native-key-coordinator.test.ts>): **9 selected tests passed**, 9 unrelated tests skipped, exit0. Total306.34s was dominated by304.52s collection; tests962ms. It completed before a bounded cancellation request; tool returned already-finished, not termination.

All transports are injected. Both new suites trap global fetch and assert zero real network. Store fixtures use synthetic memory plus actual typed normalized-unit/admission/replay/prepared verification, not live PostgreSQL. The create source is a signed protocol fixture, not a spawned complete executor; sibling executor tests own native POST/permanent-fence validation. This does not establish live native/DB deployment behavior. No native DB, cash routes, virtualization, Docker, WSL, installation, full build, production secrets or browser was used. All relevant background jobs were collected.

## Integration boundary

Root owns [native runtime](<../../../apps/api/src/native-runtime.ts>), [native facade](<../../../apps/api/src/native-control.ts>), shared DB/contracts, capability/UI changes and combined-runtime verification. This worker did not modify those files. Deployment still requires independent executor, signed registry, prepared verifier and complete readback attestor. Missing mandatory readiness/configuration fails closed. Rotation remains separately pending.
