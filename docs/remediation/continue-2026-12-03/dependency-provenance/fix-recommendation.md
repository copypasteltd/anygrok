# Bounded U29 fixed-version candidates (no changes applied)

Observed at 2026-12-02T22:27:22.879Z against original lock `21ed805edc37c9764c6b858c97f584240e2dee7c727e4d49b4117fa1275e2ebc`. Original registry/audit/status artifacts are unchanged. Thirty exact official registry requests, concurrency6, timeout15s, no retries, no install/package/lock changes or full533 rerun. [Candidate constraints and immutable evidence](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/fix-candidates.json>) · [Machine-readable recommendation](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/fix-recommendation.json>).

## Prefer smallest coordinated parent-tool migration

**Candidate pins: `vitest:4.1.12` and `@vitest/coverage-v8:4.1.12` together.** These exact versions exist. Node24.21.0 and Vite7.3.8 satisfy their published engine/peer ranges. Coverage requires exact Vitest4.1.12; do not mix3.x coverage and4.x core. This is still a **major migration requiring root tests**, not preapproved compatibility. Review the existing worker flags (`--minWorkers`, `--maxWorkers`), mocking and coverage/reporters during validation.

- Vitest4.1.12 pins `@vitest/mocker:4.1.12`, which is at/above both original fix boundaries4.1.11 and4.1.12.
- Vitest4.1.12 has **no tinypool dependency**; selected runner/utils/snapshot4.1.12 metadata likewise have none. Current original lock has exactly one tinypool parent: Vitest3.2.7. Prefer this parent transition over overriding Tinypool2.1.2 into Vitest3 `^1.1.1`.
- Coverage4.1.12 has **no test-exclude dependency**. All original affected `glob@10.5.0` and `minimatch@9.0.9/@10.2.6` paths are solely under test-exclude7.0.2. Removing that parent path is expected to remove those versions; must check the new lock rather than assuming complete removal. Existing minimatch3 consumers are outside these advisory ranges; existing minimatch11.0.10 is beyond the fixes.
- This narrowly coordinated change is expected to remove **10 of12 original affected pairs**. Effect and deepmerge under Prisma configuration remain; no claim about new closure advisories or full remediation.

## Remaining exact-parent constraints

| Dependency | Smallest original source-declared fixed candidate | Actual parent constraint | Root decision / validation needed |
|---|---|---|---|
| `effect@3.21.0` | `3.22.1` | `@prisma/config@6.19.3` pins **3.21.0 exact**; `@hookform/resolvers@5.9.2` optional peer is **^3.10.3**, which accepts3.22.1 |3.x minor (not a patch). Same published dependency maps and root/Function/Schema export entries are retained, but this is not behavioral proof. A root direct pin alone leaves the Prisma exact pin. Consider a deliberate narrowly scoped override only after Prisma config parsing + resolver tests. |
| `deepmerge-ts@7.1.5` | `8.0.0` | `@prisma/config@6.19.3` pins **7.1.5 exact** | Major out-of-range override. Node>=16, no dependencies, identical published export map; installed Prisma config uses named `deepmerge` as c12 merger ([actual call site](<D:/dev/copypaste/anygrok/node_modules/.pnpm/@prisma+config@6.19.3_magicast@0.3.5/node_modules/@prisma/config/dist/index.js#L892-L917>)). Root must test load/merge/config validation/generation behavior before accepting this tooling override; do not assert safe from export metadata alone. |

No Prisma/client major migration is required merely by the registry research. A deliberate scoped override can be evaluated separately from Prisma runtime/client/schema changes. No native DB or migration was run.

## Rejected shortcuts / imaginary patches

- `vitest@3.2.8`, `@vitest/coverage-v8@3.2.8`, `tinypool@1.1.2`, `prisma@6.19.4`, `@prisma/config@6.19.4`: official exact-version metadata returned **HTTP404**, not install candidates. Original Tinypool ranges fix at2.1.1 and2.1.2, no1.x fix is declared.
- `glob@13.0.7` exists and fixes cancellation, but retains `minimatch:^10.2.2`, so it does not clear the minimatch advisories.
- `test-exclude@8.0.0` exists but retains `glob:^13.0.6` and `minimatch:^10.2.2`; it is not a complete alternative.
- `glob@14.0.2` plus `minimatch@11.0.8` exist, but overriding them under old test-exclude crosses multiple parent major constraints. Coverage4 is the cleaner parent-level candidate. Avoid a global minimatch11 override that also changes unaffected ESLint minimatch3 consumers.
- `vitest@5.0.3` and matching coverage/mocker exist, but4.1.12 already satisfies original fix boundaries with one fewer major step.

All proposals remain **candidate changes for root selection and full tests**. Registry dist integrity for candidate files is an observed future pin, not equality to the original lock. No license, compatibility or security approval is granted. After selected edits the root must make a new lock-bound provenance/audit observation, preserving the original snapshot and comparing removals/new findings.
