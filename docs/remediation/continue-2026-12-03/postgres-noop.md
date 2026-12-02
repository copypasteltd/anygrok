# PostgreSQL production no-op transaction remediation

## Scope and change

Only these three owned files were changed/created:

- [Production store](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L225-L229>): four-line canonical-equality guard/comment block, immediately after the callback and `assertStateTransition`, before unit creation or the second database transaction.
- [Focused regression tests](<D:/dev/copypaste/anygrok/packages/db/tests/postgres-noop.test.ts>): 17 tests against the actual `PostgresStore.open` and `transaction` implementations, with only the existing generated-client import mocked.
- This remediation note.

The production early return is exactly:

```ts
assertStateTransition(previous.payload, draft);
// A callback-only read must not prepare a unit, acquire the commit lock, or advance CAS.
// Empty normalized changes alone are insufficient: auth and operational roots still commit.
if (canonicalJson(previous.payload) === canonicalJson(draft))
    return detachResult(result);
```

Previously, an unchanged callback still opened the second database transaction, loaded the row for update, and advanced the runtime revision/digest. Frequent scanner callbacks returning `undefined` could therefore invalidate an ordinary writer's initial snapshot. Equality is now evaluated over the entire canonical payload, **not** over `unit.changes` or `unit.supplemental`. No-op transactions retain one initial snapshot read and the existing transaction timeout settings, but perform zero prepare calls, zero SQL writes, no commit-row lock, no CAS and no revision update.

## Preserved boundaries

- Callback still executes exactly once through the existing timeout/queue wrapper. Callback errors and timeouts are not converted into successful no-ops.
- State transition protections execute before equality, including identity/history/financial invariants. Canonical JSON still rejects invalid state data.
- Return values still pass through `detachResult`; retained callback references and caller mutations cannot mutate committed state. Uncloneable results still reject with `INVALID_RESULT`.
- Auth session revocation and operational health/readiness changes still commit when the economic normalized unit is empty.
- Nonempty financial normalized changes still require a prepared port and a persisted normalized record. Missing preparation/persistence still fails closed; prepared changes still invoke both normalized apply boundaries before revision publication.
- Genuine concurrent writes still fail the existing revision/digest guard without rerunning the callback. SQL-update failures and zero-row CAS still roll back publication.
- Dedicated business/native identity validation and the runtime role gate remain in the real startup path.
- Demo transaction behavior was deliberately left unchanged. No shared types, exports, runtime composition, financial modules, SQL migrations or generated output were edited.

## Test seam and coverage

The existing dynamic generated-client module is replaced by a Vitest constructor mock registered for one fixed synthetic `.invalid` PostgreSQL URL. The store's private constructor is not bypassed and no new production injection API was added. The fake refuses unexpected queries and direct connection reads/writes, exposes call counts, provides atomic transaction publication and shares revision/CAS state between two actual stores. Production seeds use `demo: false`, with separate business and native database identities.

The 17 tests cover:

1. Real production startup checks; unchanged callback returns undefined with one initial snapshot, zero writes/prepares and unchanged envelope.
2. Domain result detachment from callback/caller/committed state.
3. Canonical insertion-order equality and mutate-then-restore no-ops.
4. Invariant execution order on unchanged state (call-through spy only for this order assertion).
5. Uncloneable no-op result rejection.
6. Exact synchronous/asynchronous callback-error propagation and rollback.
7. Unchanged callback timeout and harmless late callback mutation.
8. Identity/history protections and invalid JSON rejection.
9. Auth-only revocation still writes a typed auth row and revision with an empty economic unit.
10. Operational observation changes still advance revision with an empty economic unit.
11. Financial changes still require the prepared port.
12. Missing persisted prepared records remain rejected.
13. Prepared financial unit apply calls still precede revision publication.
14. Eight no-op scanner callbacks cannot invalidate an ordinary writer held after its initial snapshot.
15. Real concurrent writer still invalidates a stale writer, once per callback.
16. Snapshot failure, changed-write failure and zero-row CAS error/rollback behavior.
17. Isolated database identity and unsafe-role startup rejection.

## Executed verification and actual exits

All commands used existing local dependencies from the workspace; no installation or network access occurred.

```bash
node node_modules/vitest/vitest.mjs run packages/db/tests/postgres-noop.test.ts --maxWorkers=1 --minWorkers=1
```

Latest result: **exit 0, 1 file passed, 17/17 tests passed** (test phase 110 ms; total 4.45 s).

```bash
node node_modules/typescript/bin/tsc --noEmit --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --target ES2023 --module NodeNext --moduleResolution NodeNext --lib ES2023,DOM --esModuleInterop --skipLibCheck --pretty false packages/db/src/postgres-store.ts packages/db/tests/postgres-noop.test.ts
```

Latest result: **exit 0**, no diagnostics. This is strict scoped no-emit validation, not the root project build/integration check.

During fixture development, the first focused run exited 1 (16 passed, one test-only recursive invariant spy failed); the first strict check exited 2 (test constructor factory typed as unknown). The original invariant function is now captured before spying, and the factory returns object. Both issues were corrected before the successful runs.

A controlled pre-fix probe, completed before the parent freeze request, temporarily removed only the new guard and ran three selected no-op tests: **exit 1, exactly 3 failed / 14 not selected**, each observing two database transactions instead of one. The guard was restored in a `finally` block before the latest successful full 17-test run and strict check. No temporary production changes remain.

## Limits and handoff

This is **fake-client application-flow evidence, not real PostgreSQL evidence**. SQL parsing, engine-level locks/isolation, grants/RLS, trigger behavior, verifier signatures/approval authority and real commit acknowledgement were not exercised. The successful prepared-unit fake models normalized lookup/apply responses; it does not establish independent financial authorization. The no-op path's initial snapshot semantics are intentional; it does not revalidate that snapshot after a concurrent genuine writer commits.

No real DB, unsafe SQL, dependency installation, Docker, WSL, virtualization, network, full build, dist emission or browser was used. The root agent owns final project `tsc -b`/integration/full-suite verification. Source and tests are frozen after the above results; exactly three owned files comprise this change. The repository was already entirely untracked at inspection, so no tracked baseline diff was available; final production source review confirmed the only functional change is the four-line post-invariant equality block.
