# Legacy native Key integration fixture alignment — 2026-12-03

## Scope and reproduced failure

Only the [legacy integration test](<apps/worker/src/native-key-integration.test.ts>) and this note were changed. All paths below are workspace-root relative. No production/source-helper changes were made.

The authorized two-file baseline on Node **24.21.0** / Vitest **3.2.7** reproduced:

- Legacy integration: **1 failed**, `EVIDENCE_NOT_FOUND` from `assertOriginalCreateIdentity` during `applyNativeKeyReadback`.
- Existing [original-receipt replay tests](<packages/db/tests/native-key-original-replay.test.ts>): **21 passed**.

The old fixture signed the original create row in its independent registry but directly assigned `op.native_create_receipt_evidence_id`. It never registered that row in the aggregate or used `recordNativeKeyCreateReceipt`, so the domain correctly rejected the dangling aggregate reference.

## Fix

The [updated fixture](<apps/worker/src/native-key-integration.test.ts#L22-L35>) follows the existing raw-receipt contract from the [original-replay fixture](<packages/db/tests/native-key-original-replay.test.ts#L13-L15>):

1. Generate synthetic original-response bytes and a native-response SHA-256 reference. Serialize the original receipt using `canonicalNativeJSON`, sign those exact bytes with Ed25519, and authenticate them through the unchanged `verifyRawEvidenceReceipt` with a bounded source authority.
2. Preserve exactly the eight original payload fields: `operation_id`, `consumer_id`, `native_user_id`, `native_key_id`, `group_id`, `marker`, `command_digest`, `dispatch_id`. These bind the actual claimed operation/consumer, user `12`, Key `88`, group `201`, its fixed-plan marker/digest and dispatch. The envelope binds the intent target digest and `synthetic` / `native-a` / epoch `1` namespace.
3. Register the authenticated original proof in both the independent registry and aggregate, retaining its original raw digest. The independent lookup checks the original raw signature/authority again and authenticates its signed stored row; it does not fall back to the aggregate.
4. Call the real `recordNativeKeyCreateReceipt` before `verifyNativeKeySource`. Assert the actual operation revision increment, source/capture linkage, pending status and unchanged Key (including no native ID yet). No manual operation evidence-reference assignment remains.
5. Assert the source verifier looked up the policy and captured-original IDs, made exactly one own-user Key GET after mocked login, and left aggregate state byte-identical. Only then register full readback and call the real domain apply. The Key becomes active, the operation succeeds, secret delivery stays unavailable, and the raw Key sentinel never enters aggregate state.

The readonly policy fixture setup was also corrected: the runtime binding now derives its artifact digest from the fixture's fixed policy contract digest rather than mutating a readonly property. No cast/guard weakening was used.

The [source verifier](<apps/worker/src/native-key-source.ts#L109-L147>), [domain create-receipt/readback guards](<packages/domain/src/native-key-transitions.ts#L363-L428>), raw-receipt verifier and all shared fixture helpers remain unchanged.

## Bounded validation

Final test command (one worker, only the two authorized test files):

```sh
node node_modules/vitest/vitest.mjs run apps/worker/src/native-key-integration.test.ts packages/db/tests/native-key-original-replay.test.ts --maxWorkers=1 --minWorkers=1
```

**Exit 0 — 2 files passed, 22/22 tests passed** (1 repaired integration + 21 existing original-replay cases). Final run started 2026-12-03 03:02:24 +08 and reported 4.74 seconds. Earlier post-fix run also passed 22/22; the final run includes the readonly setup correction. No whole-suite claim is made.

Strict scoped CLI typecheck:

```sh
node node_modules/typescript/bin/tsc --noEmit --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --esModuleInterop --skipLibCheck --module NodeNext --moduleResolution NodeNext --target ES2023 --lib ES2023,DOM --experimentalDecorators --emitDecoratorMetadata apps/worker/src/native-key-integration.test.ts packages/db/tests/native-key-original-replay.test.ts --pretty false
```

**Exit 0 — zero diagnostics, no emission.** The first strict run found only the pre-existing readonly contract-digest mutation in this legacy test; the setup correction above resolved it.

An additional in-memory TypeScript `createProgram` used the same two test roots, the same strict/noEmit options, and workspace package source aliases (`@anygrok/{domain,contracts,db,sub2api-adapter,payment-adapters,testkit}` to each package's source index). **478 transitive source files, zero diagnostics**. No temporary config, generated output, shared `dist`, build info or project build was written.

## Limits and held goal

- Synthetic signatures and fixture response bytes only. This is not an actual original native create capture and does not prove production transport, deployed issuer authority, persistent source registration, DB behavior, restart or runtime integration.
- The HTTP client uses the existing injected in-memory fetch mock; there were no external/native requests, external DB calls, dependency installs, browser calls, Docker, WSL or other virtualization.
- Tests were limited to the repaired legacy file plus the existing original-replay file; strict noEmit was scoped to those entries and their transitive dependencies. No full suite/build was run.
- Workspace files are untracked in Git; review used the original readback, targeted-edit history and final file readback, not a tracked Git baseline.
- No background jobs were started by this workstream.
- Actual production original capture is still absent. The broader goal remains **held**, not complete.
