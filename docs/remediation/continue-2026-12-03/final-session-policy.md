# U08 final bounded native-key session policy integration

## Boundary and changes

This is a source-only, bounded integration check, not a new security audit or a claim of native/DB end-to-end deployment readiness.

- [Native runtime](<../../../apps/api/src/native-runtime.ts>) now passes the coordinator's `sessionIdleTtlMs` expectation only when explicitly configured. Undefined deployment options do not impose the legacy 30-minute value over an independently approved shorter policy. The root integrator separately aligned dispatch, delivery and rotation factory options.
- [Native key coordinator](<../../../apps/api/src/native-key-coordinator.ts>) checks the original request session against current approved identity policy immediately after loading a pending operation in `#complete`, before original lookup or native inventory GET. Historical command time is not substituted for the current clock.
- [Independent source](<../../../apps/worker/src/native-key-source.ts>) has a fresh server-owned `readState` port. After its own native inventory read it rechecks current policy/session liveness and compares the original identity configs, artifacts, immutable snapshots and session, plus operation/owner/consumer/key authority. The same operation ID and native namespace alone are insufficient. Managed policy requires this fresh state port; legacy unmanaged callers remain compatible. Root wires the production attestor port to its actual snapshot reader.
- The root-owned [shared helper](<../../../packages/domain/src/native-key-session-policy.ts>) resolves managed identity through the actual [config-runtime authority](<../../../packages/domain/src/config-runtime.ts>), including artifact/source digest, independent review/activation approval and identity approval. Sessions pin policy version, key version and identity policy digest. Expected TTL constrains rather than overrides approved policy. Only genuinely unmanaged state gets the 30-minute legacy default; invalid/revoked managed authority does not fall back.
- Root's native-key, delivery and rotation domain owner/session checks use this same helper. DB native claim/apply replay therefore reaches the same domain authority instead of choosing a different managed TTL.

## Focused cases

[Pure helper tests](<../../../packages/domain/src/native-key-session-policy.test.ts>) contain two bounded cases: legacy 30-minute default versus invalid overrides, and configured-but-invalid managed authority without fallback.

[Integration tests](<../../../tests/integration/native-key-session-policy.test.ts>) contain eight focused cases. [Their fixture](<../../../tests/integration/fixtures/native-key-session-policy.ts>) uses [the existing real config-runtime fixture](<../../../tests/integration/fixtures/config-runtime.ts>): separate signed identity evidence and independent identity approval, registered config artifact, draft, independent review/WebAuthn step-up and real activation. No test modules are imported; no production file imports a fixture.

The integration cases cover:

1. Approved 120-second policy through native claim, dispatch plan, independent native source read and terminal readback apply.
2. Omitted/exact TTL expectations accepted; hardcoded 30-minute expectation and invalid TTL options rejected.
3. Original session policy version/key version/digest mismatches rejected at claim/dispatch.
4. Current identity approval revocation and artifact-source tampering rejected before native read, without legacy fallback.
5. Recovery at the exact idle boundary performs no native inventory GET and preserves the original send fence.
6. Source clock crossing from 119,999 ms to the 120,000 ms idle boundary rejects after its independent GET.
7. A second genuinely approved/activated policy plus newly pinned session during the GET is rejected even though operation and namespace remain unchanged.
8. Current identity approval or original-session revocation during native read is rejected at the final fresh-state gate.

All native responses are local injected transport fixtures. A global real-fetch denial is asserted in each new integration test. No real network, SQL, native database, full build/dist emission, Docker, WSL or virtualization was used.

## Actual validation and exit codes

Executed from the repository root with the bundled Node executable. All Vitest runs used `--maxWorkers=1 --minWorkers=1`.

| Job | Result | Notes |
| --- | --- | --- |
| `bash-afe8b8e564d24a1b` | exit 1, 6/10 | Initial test bring-up: fixture prefix mismatch and missing root domain helper gate. Preserved as an actual failure, not a successful run. |
| `bash-e67c99a6ec1b41c1` | exit 1, 47/48 | Fixture fixed; sole remaining failure showed domain claim accepted managed policy pin substitution before the root helper hook landed. Legacy coordinator/source tests passed. |
| `bash-a2587f3f8b9f4e8b` | exit 0 | Initial strict source-alias noEmit: 5 roots, 668 transitive source files, 0 diagnostics. |
| `bash-e70be0c1d126409d` | **exit 0, 48/48** | Final source after root hook: 10 new policy tests + 18 coordinator legacy tests + 20 source legacy tests, 4/4 files pass, 14.92 seconds. |
| `bash-fcd421b0e10a40ed` | **exit 0** | Final strict source-alias noEmit: 5 roots, 668 transitive source files, 0 diagnostics. |

Final commands (bundled Node path omitted for portability):

```sh
node node_modules/vitest/vitest.mjs run packages/domain/src/native-key-session-policy.test.ts tests/integration/native-key-session-policy.test.ts apps/worker/src/native-key-source.test.ts apps/api/src/native-key-coordinator.test.ts --maxWorkers=1 --minWorkers=1
node tests/integration/fixtures/native-key-session-policy-noemit.mjs
```

The [noEmit runner](<../../../tests/integration/fixtures/native-key-session-policy-noemit.mjs>) explicitly maps workspace package aliases to source, enables strict/noUncheckedIndexedAccess/exactOptionalPropertyTypes, and never calls TypeScript emit.

## Non-renewal and release limit

An authentic original-create or binding proof does not become fresh again merely because its payload matches an original command or a later inventory. After its expiry it remains expired and the affected operation remains held/unknown until a **new independently approved mapping/policy protocol** authorizes the transition. This work does not rewrite original timestamps, extend receipt expiry, mutate past proof, sign a duplicate as a renewal or replay a native write. A safe hold is not completion, and these synthetic/source checks do not certify production deployment or a real native financial workflow.

Source freeze: final scoped source reviewed after the root helper hook; no active child jobs remain at handoff.
