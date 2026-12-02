# Bounded dependency remediation — 2026-12-03

## Actual result

Exact published fixes are installed and locally tested. The fresh current-lock OSV scan returned **0 advisory/package pairs, 0 unique advisories, 0 failed batches, all 494 exact npm pins queried** at 2026-12-02T22:57:37Z (2026-12-03 06:57:37 Asia/Taipei). This is not a security or legal approval.

- Original evidence is preserved in [the original snapshot](<../dependency-provenance/status.json>): 533 exact registry identities, 9 unique advisories / 12 affected pairs.
- [Current provenance](<provenance/status.json>): 494/494 exact registry name/version/SRI matches; no missing declarations; graph unresolved edges 0; installed graph read with unknown nodes 0.
- [Current OSV results](<provenance/advisory-review.json>) contain actual newly obtained querybatch evidence, not stale old-lock output.
- [Hash-bound remediation summary](<remediation-summary.json>) records the full before/after identities, 57 removed and 18 added package identities, all 12 prior affected pairs absent, and no integrity changes for retained identities.

## Changes retained

1. Exact matching `vitest@4.1.12` and `@vitest/coverage-v8@4.1.12`. Vite stays 7.3.8; Node tested is 24.21.0.
2. Only scoped overrides `@prisma/config@6.19.3>effect=3.22.1` and `@prisma/config@6.19.3>deepmerge-ts=8.0.0`. Prisma/client remain 6.19.3. No global minimatch override, native-kernel changes, arbitrary latest or audit fix.
3. Removed unsupported `--minWorkers=1` from root test and CI helper; retained `--maxWorkers=1`. Installed Vitest 4 help confirms this. Existing Vitest configuration needed no change and passed real coverage-v8 checks under Vite 7.
4. Added only bounded `runProvenance(root, { outputDir })` support: resolved output must be the previous default or this remediation provenance directory. Registry evidenceDir is bound to that validated output. Old report path/default remains unchanged. New tests reject arbitrary output before write/network.

## Actual focused checks

[Retained commands, timestamps, exits](<checks.json>): all exit 0.

- [New Node tests](<node-regression.stdout.txt>): 8 passed, 0 skipped. Exact installed pins; ESM named deepmerge normal and recursive-pair behavior; actual installed Prisma config valid/invalid load through c12; feature guard; Effect TemplateLiteral ordinary/negative 5,000-character match; existing hookform Zod amount validation; outputDir safety.
- [Existing Vitest cases](<focused-vitest.stdout.txt>): exactly 8 passed, 64 nonselected cases skipped, 3 files. Real coverage-v8 enabled and [JSON coverage](<focused-coverage/coverage-final.json>) emitted. No full suite or build claimed.
- [Prisma validate](<prisma-validate.stdout.txt>): existing schema valid, exit 0; isolated scratch CWD, allowlisted environment, local preexisting schema-engine and synthetic `postgresql://fixture:fixture@dependency-remediation.invalid:1/synthetic` URL. No query, migration, generation or seed runs.
- Original 8 provenance regression tests also passed unchanged (`node --test scripts/tests/dependency-provenance.test.mjs`).
- [Pre-override actual config baseline](<baseline-result.json>) passed using the originally installed merger 7.1.5 before scoped override application.

The critical tinypool findings were dependency/toolchain exposures in the prior graph; the affected pin was removed by the exact Vitest upgrade. No code-execution payload, public endpoint exposure or application exploitability is asserted or tested.

## Transport and retained failure

Direct native Node fetch to api.osv.dev timed out (UND_ERR_CONNECT_TIMEOUT): [first status](<attempt-1-status.json>) and [failed advisory batches](<attempt-1-advisory-review.json>) are preserved. A one-package probe using Node 24's existing native `--use-env-proxy` transport succeeded; then the real full current-lock run was explicitly repeated. Registry cache entries were revalidated; all five OSV batches were newly fetched successfully. No proxy credentials were printed or stored.

Reproduce with Node 24 and the configured official registry/network transport:

~~~sh
node scripts/pnpm.mjs add -Dw --save-exact --ignore-scripts --registry=https://registry.npmjs.org vitest@4.1.12 @vitest/coverage-v8@4.1.12
# Scoped overrides are already configured in the manifest; no global override.
node scripts/pnpm.mjs install --ignore-scripts --registry=https://registry.npmjs.org
node docs/remediation/continue-2026-12-03/dependency-remediation/run-checks.mjs
node --use-env-proxy docs/remediation/continue-2026-12-03/dependency-remediation/run-provenance.mjs
node docs/remediation/continue-2026-12-03/dependency-remediation/finalize-evidence.mjs
~~~

Final SBOM integration must call `loadVerifiedMetadata(root, path.join(root, 'docs/remediation/continue-2026-12-03/dependency-remediation/provenance'))`, not the old default snapshot. This actual loader returned 494 exact records, missing 0.

## Frozen root identities

- Root manifest SHA-256: `3cc9827842688cd75b859cd7899de9a0a1e117f8d655a803d9c1c259891b00b1`.
- Lock SHA-256: `2db88c8d3eb1bc7bb4a5e673a3b0920fb4c338563c27887d85146e04be73aab4`.
- Original root-manifest reconstruction matches its original recorded SHA-256 including newline formatting, proving no unrelated manifest setting was changed.

Human license approval, release/security approval and remote execution remain separate **NOT RUN / NOT GRANTED**. This worker did not run full repository suite/build/dist, install lifecycles, generated client, virtualization, Docker/WSL, browser, database query, cash activity, commit or push.
