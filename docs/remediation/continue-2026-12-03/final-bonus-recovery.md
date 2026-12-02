# Final bounded original bonus recovery

## Owned implementation

- [Bonus recovery factory and public config](<../../../apps/worker/src/bonus-subsidy-recovery-config.ts>) binds only the local service profile to an absolute public JSON artifact and one scoped registry credential. Missing both settings explicitly reports disabled; partial settings or simultaneous generic receipt-recovery credentials are rejected.
- [Local service composition](<../../../apps/worker/src/service-runtime.ts>) calls bonus recovery before existing local tasks, reports its separate readiness status, and closes it with the local runtime. Other profile implementations are unchanged; bonus credentials are rejected in non-local auxiliary profiles.
- [Bounded original worker](<../../../apps/worker/src/bonus-subsidy-runtime.ts>) validates each independently resolved original ID, subject command, frozen intent digest, receipt kind, environment/native namespace, current expiry and raw digest on every selected tick. It registers the exact original receipt before its own typed bonus_apply command. Existing differing raw proof identities cannot be overwritten.
- [Verifier hydration and bonus branch](<../../../packages/db/src/normalized-verifier-service.ts>) retain valid sha256 raw digests after fact registration, require per-command typed recovery scope, and independently re-resolve the bonus original at current time before shadow authorization, historical execution and source replay. Legacy source facts without a valid raw digest do not acquire a synthetic raw field.
- [Six factory integration cases](<../../../apps/worker/src/bonus-subsidy-recovery-config.test.ts>) use actual Ed25519 original byte signatures, actual fixed original HTTP lookup and injected fetch; no HTTP server or external network is used.

## Public configuration contract

Local environment keys are BONUS_RECOVERY_CONFIG (absolute public artifact path) and BONUS_RECOVERY_TOKEN (scoped secret kept outside the public artifact). The public JSON is the existing original-receipt schema: schema_version 1, explicit environment, fixed approved HTTPS /source-evidence endpoint, and original authorities with public Ed25519 keys and their current validity/kind scope. It additionally requires command_evidence_refs: an immutable exact command UUID to ORIGINAL evidence UUID dictionary with 1–20 entries. Unknown fields and non-UUID mappings are rejected. This dictionary supplies discovery only; it does not attest an effect, approve a policy, authorize a claim, select a native URL or provide native execution capability.

Construction calls independent registry ready() before any store callback. Factory options expose only clock and read-only source HTTP fetch injection. No balance-adjust/add/subtract/sender/retry implementation or default policy was added. Every effect still requires the current existing approved bonus_subsidy_policy plus the pre-existing source/approval proof closure. Missing or wrong proof remains held/blocked; there is no fallback native effect.

## Cases and validation boundaries

The six added cases cover disabled/partial/profile/mixed credentials; strict immutable public mappings and fixed HTTPS; wrong command/intent/namespace with stable hold IDs; current expiry/signature failure; local composition and terminal duplicate no-ID-churn with current policy rejection; and actual runBonusSubsidyOnce producer through PreparedUnitHttpPort, authoritative replay, Ed25519 normalized signing and VerifierPersistencePort fake SQL persistence. All prerequisite approvals in these tests are independently registered synthetic fixtures, not production approvals.

The final prepared-port case intentionally omits the new original from aggregate state. This catches the runtime/verifier rawDigest mismatch rather than relying on a prehydrated after-state. The verifier receives only a typed proposal and normalized unit; no caller-selected after-state is transmitted. Synthetic normalized tests explicitly use UUID policy IDs and complete consumer environment/native namespace prerequisites without weakening any production guard.

Source test execution initially encountered stale generated JavaScript siblings beside TypeScript source. Those siblings hid the current bonus source-validation branch and caused a misleading source-kind fallthrough stack through old source maps. The integrator owns cleanup; this slice does not regenerate or delete build artifacts. Final source validation forces workspace aliases and relative .js-to-.ts resolution.

No package/lock modifications, full build, dist generation, dependency installs, Docker/WSL/VM, real DB acceptance, native/provider network or real monetary/cash effects were performed by this slice. Focused results below do not assert deployment or production activation.

## Final collected results

| Final check | Actual result | Collected managed job |
|---|---|---|
| Six new factory cases plus 50 existing recovery/service/original-HTTP cases | **56/56 passed, 5 files, 9.38s, exit 0** | bash-99a2feda920d43d3 |
| Strict source-alias noEmit over runtime, factory, new test, local composition and verifier | **5 roots, 537 transitive source files, 0 diagnostics, exit 0** | bash-e316e12793424ee7 |

The prior exact-source run also passed 56/56 (76.92s, bash-8f353decd7854291 exit 0); the final rerun additionally pre-registers the exact known original before local recovery and proves no evidence ID churn. An earlier strict run (bash-171d4a3a222045a6) also exited 0. All jobs started by this slice have been collected; no background work remains.

Final test command uses the [temporary exact-source Vitest config](<C:/Users/carzy/AppData/Local/Temp/anygrok-bonus-recovery-source.vitest.config.mjs>):

```sh
node node_modules/vitest/vitest.mjs run --config C:/Users/carzy/AppData/Local/Temp/anygrok-bonus-recovery-source.vitest.config.mjs
node C:/Users/carzy/AppData/Local/Temp/anygrok-bonus-recovery-noemit.cjs
```

The [temporary noEmit checker](<C:/Users/carzy/AppData/Local/Temp/anygrok-bonus-recovery-noemit.cjs>) explicitly maps workspace package roots to TypeScript source and enables strict, noUncheckedIndexedAccess and exactOptionalPropertyTypes. Neither checker emits code or modifies package configuration. Earlier nonzero attempts (unsupported minWorkers option, fixture policy/namespace deficiencies and stale compiled siblings) are preserved in managed job output and are not acceptance evidence. Source frozen after final readback.
