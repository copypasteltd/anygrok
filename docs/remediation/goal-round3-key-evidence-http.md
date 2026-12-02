# Round 3 — BFF native Key original-evidence HTTP transport

## Scope and completion boundary

Implemented the new [BFF evidence runtime](<../../apps/api/src/native-key-evidence-runtime.ts>) and its [injected transport tests](<../../apps/api/src/native-key-evidence-runtime.test.ts>). This document is the third owned file. No other source/configuration files were edited by this subtask.

This is a concrete public-key-only HTTP client for an **independently deployed source attestor**, followed by original signed receipt verification and original-byte registry persistence. It does not import worker code, possess a source signer, call native APIs, mutate an aggregate, create a financial entry, or deliver an API secret. Its HTTP implementation is executable, but all verification in this round used an injected fetcher and ephemeral synthetic signing fixtures, never real network traffic.

**Create remains unsupported.** The literal API capability is always `supportsCreate: false`. Generic complete Key readback is not proof of the original create response. The integrating coordinator must keep create held; successful preflight does not enable create or secret delivery.

## Exact integration API

```ts
export interface NativeKeyEvidencePort {
    readonly binding: RuntimeBinding;
    readonly supportsCreate: false;
    preflight(): Promise<void>;
    attest(input: EvidenceInput): Promise<TrustedNormalizedEvidence>;
}

export async function createNativeKeyEvidenceRuntime(
    env: NodeJS.ProcessEnv,
    binding: RuntimeBinding,
    options: { fetcher?: NativeFetch; now?: () => string } = {},
): Promise<NativeKeyEvidencePort | undefined>;
```

The factory performs configuration validation only; it sends no HTTP request. Configuration absence returns undefined. An explicit empty, missing, relative, nonregular, symbolic-link, oversized, invalid-JSON or schema-invalid configuration fails closed. Call preflight explicitly before claim/dispatch; attest performs its own fresh preflight even if preflight was called earlier. No readiness cache, polling, retry, or background work is started.

## Configuration and credentials

Optional environment variable: `NATIVE_KEY_EVIDENCE_CONFIG`, an absolute JSON file bounded by the existing [native configuration reader](<../../packages/sub2api-adapter/src/runtime-config.ts>). File limit: 262,144 bytes. The schema is strict at every declared object level:

| Property | Required value / restriction |
| --- | --- |
| schema_version | anygrok.native-key-evidence.v1 |
| binding | Complete exact RuntimeBinding; profile must be bff |
| attestor_endpoint | HTTPS, exact /native-evidence/readback path |
| registry_endpoint | HTTPS, exact /evidence-receipt path |
| authorities | 1–10 entries, no duplicate key_id or normalized public SPKI |
| authorities[].key_id | Nonempty, at most 100 characters |
| authorities[].issuer | Nonempty, at most 200 characters |
| authorities[].public_key | Public-only PEM SPKI, Ed25519; no private PEM |
| authorities[].allowed_kinds | Exactly [native_key_readback] |
| authorities[].valid_until | Valid future timestamp |

The binding compares environment, instance, epoch, native_commit, native_artifact_sha256, config_sha256, adapter_version, schema_version and profile. Unknown properties are rejected rather than stripped. Multiple distinct authority keys support explicit rotation; duplicate aliases of the same public key are rejected.

Both configured endpoint URLs prohibit userinfo, query and fragment delimiters (including empty query/hash delimiters). The capabilities endpoint is derived at /native-evidence/capabilities on the attestor origin, never from the candidate.

Only these scoped service tokens are read:

- `NATIVE_KEY_ATTESTOR_TOKEN`
- `NATIVE_KEY_REGISTRY_TOKEN`

Each must be nonempty printable non-space ASCII, at most 8,192 characters. No token or payload is logged. Matching environment variable names `/^NATIVE_KEY_.*(?:PRIVATE_KEY|SIGNING_KEY)/i` are forbidden, even if configuration is absent or the forbidden value is empty. No signing/private-key configuration field is allowed.

## Readiness protocol (unchanged wire shape)

POST /native-evidence/capabilities uses the existing anygrok.native-source-readiness.v1 request with a newly generated random UUID challenge, exact binding, required_kinds [native_key_readback], required_strategy independent-native-http-readback-v1 and the fixed registry endpoint.

The signed reply schema contains **only** these fields:

```text
schema_version: anygrok.native-source-capabilities.v1
challenge
binding
profile: bff
strategy: independent-native-http-readback-v1
registry_endpoint
registry_status: ready
kinds: [native_key_readback]
issued_at
expires_at
key_id
signature
```

There are no added Key/create metadata fields. Unknown fields, extra/duplicate kinds, alternate binding/profile/strategy/registry endpoint, unknown/expired signing authority, expired/future readiness, a nonpositive TTL, or a TTL over 60 seconds are rejected. The exact fresh challenge must match. Ed25519 signature verification uses canonicalNativeJSON of every reply field except signature and the independently configured public authority. Readiness cannot outlive the authority.

## Attestation and persistence sequence

1. **Validate and detach candidate before HTTP.** Only native_key_readback is accepted. Strict schemas reject create receipts, mapping proofs, financial kinds, unknown fields, secret-like payload additions and invalid JSON values. Namespace must exactly match the BFF binding. Target and command fields must be SHA-256 digests. The candidate must be nonsimulated, issued no more than five minutes ago, not future-dated, and unexpired; its positive lifetime is at most five minutes.
2. **Validate complete coverage.** The payload must include all explicit Key facts, a masked/redacted prefix, explicit nullable expiry/IP restrictions and contiguous complete source page facts. Operation, subject and dispatch IDs must all match; observed_at equals issued_at. The declared total/page count must be consistent with 100-item native pages, and source_ref must equal the final page response digest. These are expectations only, not a replacement for the attestor's independent native read.
3. **Fresh signed readiness**, using the unchanged protocol above.
4. **POST /native-evidence/readback** using anygrok.native-independent-readback.v1 and independent-native-http-readback-v1. expected_receipt is the detached candidate. observed_source has kind native_http_readback, operationId from subject_id, dispatchId from payload.dispatch_id, commandDigest from target_digest, sourceRef from source_ref, observedAt from issued_at, rawFacts {}, sourceEvidenceIds [], and the existing canonical observation_digest. No caller raw facts or prior registry IDs are promoted into authority.
5. **Verify original bytes.** The response permits only raw_body_base64 and signature. Base64 must round-trip canonically; decoded bytes must be nonempty and at most 1 MiB. The shared [original receipt verifier](<../../packages/db/src/normalized-source-port.ts>) verifies Ed25519 over those exact bytes, authority, kind, namespace and timestamps. No reconstruction/re-signing occurs.
6. **Compare every candidate-bound original fact before registry persistence.** Kind, subject, target, environment, instance, epoch, source reference, issued/expiry times and payload must all exactly match. Payload comparison uses both normalizedDigest and canonicalNativeJSON. The caller's proposed evidence_id is intentionally not trusted; the authoritative ID is the deterministic original signed receipt ID derived by the shared verifier. The signer/key, event ID, schema and simulation fields are independently validated by that verifier.
7. **Persist unchanged original receipt.** createSourceEvidenceHttpPort.persistOriginalReceipt receives the exact decoded original bytes and original signature. A local fetch adapter hardens the existing shared port with the same response bound, redirect refusal, credential omission and cache policy. ACK is strict: only a UUID evidence_id and SHA-256 digest. They must equal the verifier's actual stable evidence ID and normalized payload digest, not the proposal ID or raw-body hash.
8. **Recheck time/authority and return** a deep-cloned, recursively frozen TrustedNormalizedEvidence including the authenticated rawDigest. No aggregate writes occur here. Any uncertainty/error leaves the caller without a usable returned proof.

All service POSTs use redirect:error, credentials:omit, cache:no-store and a 15,000 ms abort timeout. Request JSON and actually consumed response bytes are bounded to 2 MiB; Content-Length is checked against that limit, and UTF-8/JSON decoding fails closed. Readiness, readback and registry calls are never retried automatically.

A registry ACK failure or an authority/candidate expiring during persistence can happen after the independent registry committed. It still must not authorize the coordinator to apply a result, re-send a native write, or manufacture an alternative proof. The coordinator must retain unknown/held state and resolve via its separate authoritative workflow. This transport does not claim a distributed transaction or real-deployment availability.

## Bounded verification evidence

Environment: existing Windows-native Node.js v24.21.0 and installed workspace dependencies. No installation, build, dist output, Docker, WSL, real credentials, native execution or cash movement was used. No background job was started; final job inventory was empty.

Final commands, run from the repository root:

```bash
node node_modules/vitest/vitest.mjs run apps/api/src/native-key-evidence-runtime.test.ts --maxWorkers=1 --minWorkers=1
# exit 0; 1 file, 25/25 tests passed; 7.70 s total; tests 1.43 s

node node_modules/typescript/bin/tsc --noEmit --target ES2023 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --skipLibCheck apps/api/src/native-key-evidence-runtime.ts apps/api/src/native-key-evidence-runtime.test.ts
# exit 0; no compiler output; no emitted build artifacts
```

The 25 top-level tests contain bounded mutation matrices for config absence/size/schema, exact binding/paths, token/private-key isolation, duplicate public authorities, signer rotation/expiry, strict readiness shape/challenge/scope/TTL/signature, early create/invalid-candidate rejection, source coverage, every original receipt fact, original byte/signature/base64 tampering, JSON/raw/ACK bounds, network exception/no-retry behavior, ACK ID/digest substitution, input detachment and time changes across every boundary. A global fetch spy rejects any accidental real network call and is asserted unused after each test.

During development, scoped noEmit caught Zod optional-property incompatibility (TS2379) and a Vitest spy annotation mismatch (TS2322); both were corrected before the final successful commands above. Test runs remained scoped to the owned file, single worker. The noEmit check uses existing workspace package declarations and does not constitute a whole-monorepo build/typecheck.

**Limits:** synthetic HTTP contract/cryptographic tests only. No real attestor/registry/native round-trip, no database migration or privilege execution, no facade/app wiring in this ownership scope, and no claim that production create or release gates are open.
