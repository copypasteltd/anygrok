# Batch 02 — independently verified held-receipt runtime

## Scope and ownership

Implemented the new [receipt runtime](<../../../apps/worker/src/receipt-recovery-runtime.ts>), its [20-case financial fixture suite](<../../../apps/worker/src/receipt-recovery-runtime.test.ts>), the new [signed original lookup port](<../../../packages/db/src/original-receipt-http.ts>) and [10-case source-port suite](<../../../packages/db/src/original-receipt-http.test.ts>), and recovery-only startup composition in [worker main](<../../../apps/worker/src/main.ts>) and [service runtime](<../../../apps/worker/src/service-runtime.ts>). The added [five-case composition suite](<../../../apps/worker/src/receipt-recovery-composition.test.ts>) exercises the actual source port and real funded domain receipt transition. No domain transition, local task runtime, DB schema, verifier dispatcher, or DB package barrel was edited by this owner. Root owns those integrations.

> Document paths above are relative to this note's directory through the repository root.

## Public runtime contract

```ts
runReceiptRecoveryOnce(
  store: PlatformStore,
  deps: EngineDependencies,
  options: { lookup: TrustedEvidenceLookup; limit?: number },
): Promise<ReceiptRecoveryResult>

interface ReceiptRecoveryResult {
  selected: number; replayed: number; accepted: number;
  held: number; blocked: number; skipped: number;
}
```

- `lookup` is mandatory and independent. There is no aggregate-derived, demo, or synthetic default lookup. Unknown options, a missing environment, or a limit outside safe integers `1..20` fail before store reads.
- Candidate scopes come from each stored original issuer/environment/instance/epoch. Legacy null/null is its own namespace, not a wildcard. Candidate selection calls the domain's pure changed-dependency selector and sorts/caps the combined queue at twenty.
- Each selected event independently resolves its original evidence ID **outside** transactions. Before replay the runtime compares original ID, raw digest, issuer, method, complete namespace, event, subject/kind, target, payload and payload digest, source reference, immutable receipt fingerprint, issued/expiry times, revocation, and current verified/non-simulation status. Missing, unavailable, expired, revoked, mismatched, or malformed proof increments `blocked` without creating a new case or transaction.
- Each eligible original has its own synchronous transaction and typed `receipt_replay` context. `input.body` contains **only** `inbox_key`; subject, evidence ID and raw receipt metadata remain original. The occurrence time is captured after lookup and all generated IDs are captured for verifier replay. The transaction rechecks current aggregate proof/dependency conditions and invokes only pure `replayHeldReceipt`. There is no network, callback I/O, new event, force flag, manual after-state, financial dispatch or second debit.
- Accepted and unchanged rows are not rescheduled. Genuinely changed but still incomplete dependencies use the domain's existing event case/history; legacy rows without a dependency baseline receive one no-effect baseline. Unknown persistence failures propagate instead of being silently treated as proof failures.

## Independent signed source port

```ts
createOriginalReceiptHttpLookup({
  endpoint, environment, token, authorities, now?, fetch?,
}): { environment; lookup: TrustedEvidenceLookup; ready(): Promise<void> }
```

- The server-selected endpoint is fixed HTTPS `/source-evidence` (optional trailing slash); credentials/query/hash/other paths are rejected. Only UUID lookups can select `/source-evidence/:UUID`; no receipt source reference or payload becomes a fetch destination. All calls are GET, no-store, bearer-authenticated, redirect-error, and time-bounded.
- `ready()` must succeed before any lookup. `/source-evidence/ready` must return matching `environment`, all currently configured `capability_kinds`, and `database: "registry-readable"`. A failed readiness refresh disarms a prior success.
- The exact successful lookup envelope is `{raw_body_base64, signature, registered_at}`. Bodies are streamed with byte limits (64 KiB readiness; 2 MiB receipt response), JSON/encoding is validated, and the raw receipt itself remains bounded by the shared verifier's 1 MiB limit. HTTP 404/410 means absent, never synthetic proof.
- `verifyRawEvidenceReceipt` verifies the **original bytes** and Ed25519 signature at independently returned historical `registered_at`, preserving the original five-minute admission window. The port separately checks current authority lifetime, receipt expiry, ID, environment, paired namespace, event and raw identity. This is historical admission, **not** a refresh/re-sign of expired evidence. Revocation remains the independent registry's responsibility: it must omit/reject revoked originals. Root's authoritative replay must independently resolve and validate them again before persistence.
- Authority configuration accepts public Ed25519 keys only; no private signing key or human-attestation authority is accepted. Returned proof objects and startup authority arrays are detached from caller mutation.

## Startup composition

`RECOVERY_RECEIPT_CONFIG` identifies an absolute, regular, non-symlink, at-most-1-MiB JSON artifact; `RECOVERY_RECEIPT_TOKEN` is its separate scoped read token. Both absent yields explicit `disabled`; one missing fails closed. Public config shape:

```json
{
  "schema_version": 1,
  "endpoint": "https://approved-registry.example/source-evidence",
  "environment": "approved_environment",
  "authorities": [{
    "keyId": "approved-key-id",
    "issuer": "approved-issuer",
    "environment": "approved_environment",
    "publicKey": "<public Ed25519 SPKI PEM>",
    "method": "native_http_verifier",
    "allowedKinds": ["attempt_receipt", "revenue_basis"],
    "validUntil": "2027-02-01T00:00:00.000Z"
  }]
}
```

The config is strict and environment-bound; the example contains placeholders, not a deployable key/approved endpoint. Recovery is composed only into the existing local service or native-read process, after awaited source readiness. It runs in separate receipt transactions before local task execution, not inside an outer local-task transaction. Other service profiles reject recovery credentials. Startup logs/returned local runtime state expose `receipt_recovery`/`recovery_status` as `disabled` or `configured`; no unmapped aggregate readiness rows are invented. This status describes configuration/readiness at startup, not proof that every held event is recoverable or that a later source outage is healthy.

## Verification evidence

Executed offline with the existing installed Node v24.21.0/Vitest, one worker, no install/build/dist/real DB/network/browser/virtualization:

```text
node node_modules/vitest/vitest.mjs run \
  packages/db/src/original-receipt-http.test.ts \
  apps/worker/src/receipt-recovery-runtime.test.ts \
  apps/worker/src/receipt-recovery-composition.test.ts \
  --maxWorkers=1 --minWorkers=1

Test Files  3 passed (3)
Tests       35 passed (35)
Duration    18.34s
```

Runtime tests use the actual non-demo funded revenue-outcome/receipt-recovery fixture, independently issued offline HMAC originals, and a fake serial store executing **real** domain transitions. They demonstrate: attempt-before-debit remains held; debit/dependency arrival accepts the same original attempt once; original revenue basis yields one earning and payable pending `3`, no second consumption debit; unchanged repeats have no transaction/case/ID churn; missing/mismatched/revoked/expired proofs remain blocked; strict namespace/legacy/limit handling; and callback lookup isolation. A real `createNormalizedStoreUnit` for the recovered attempt succeeds and exactly equals the unit rebuilt from captured IDs/time; it contains attempt evidence, no second journal or billing mirror.

Source-port tests use real offline Ed25519 signatures and injected fetch responses, including historical admission/current expiry, wrong signatures/ID/namespace/event, readiness/capability/credential/public-key boundaries, absence, body limits, encoding and detached data. Composition tests exercise public config parsing, explicit disabled/partial/relative behavior, readiness startup failure, profile isolation, and actual signed HTTP-port-to-funded-attempt recovery. Every background test job was collected.

## Remaining integration boundary

Root is responsible for the actual registry GET route, DB package export, `receipt_replay` proposal admission/independent authoritative replay, signed-inbox normalized mapping, and full prepared-unit persistence gate. No claim of live deployment, real registry availability, migration success, or whole-repository no-emit/build is made here. The root's bounded source-alias no-emit/integration batch remains the integration check. The entire repository was already untracked at baseline, so final review used the scoped final source and exact targeted edits rather than treating an empty tracked diff as coverage.
