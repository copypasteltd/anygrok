# Continue batch 03: actual ESLint source gate

The source lint gate uses ESLint's flat config and API. It composes the pre-existing boundary and TypeScript AST/source checks as additional gates; those checks are not presented as ESLint. No formatter or automatic source fixes are used.

## Dependencies and ownership

The initial workspace preflight resolved TypeScript 5.9.3 and found no resolvable ESLint, typescript-eslint, parser, or plugin. The local npm cache contained tarball metadata for ESLint 9.39.5 and typescript-eslint 8.73.0, including parser/plugin 8.73.0. Those two exact direct dependency pins were sent to the root agent. Cache tarball metadata establishes available exact versions, not pnpm offline metadata completeness. Root reported that the offline attempt lacked pnpm metadata and completed the official-registry addition with lifecycle scripts disabled. Root owns dependency additions, linking, the manifest, and the lockfile; this worker performs no install.

## Configuration and interface

- [Flat config](../../eslint.config.mjs) covers production, tests, scripts, and root configurations: TS, TSX, MTS, CTS, JS, JSX, MJS, and CJS. It ignores dependency, generated, dist/build, documentation, runtime, coverage, test-report, artifact, and release-output trees.
- The TypeScript override uses the actual typescript-eslint parser/plugin without a project service or type-aware whole-repository program. Curated rules check duplicate class/enum declarations and other TypeScript correctness issues. Type checking remains a separate compiler gate.
- Core rules reject direct/indirect eval, string timers, Function construction, async Promise executors, constant binary expressions, invalid regular expressions, unsafe optional chaining/finally, precision loss, assignment errors, and other correctness bugs. No formatting or unused-code rules are added. `no-control-regex` is intentionally omitted because explicit control-byte patterns implement input validation and spreadsheet-injection defenses; regex validity rules remain enabled. Inline comments cannot turn rules off.
- [Runner](../../scripts/lint-source.mjs) exports `createSourceESLint(root)` and `lintSource(root)`. Its default root is this repository, independent of the invoking shell's directory.
- `lintSource` returns schema `anygrok.source-lint.v1`, uppercase `PASS`/`FAIL`, `files_linted`, ESLint-only `error_count`/`warning_count`, `supplemental_finding_count`, per-gate counts, and file/line/column/rule findings. Supplemental gates retain their original scopes and overlapping findings remain separately identified.
- `node scripts/lint-source.mjs` accepts no arguments: exit 0 means all gates pass; 1 means diagnostics, including warnings; 2 means an operational failure. It changes no source, dependency, configuration, or cache files.

## Focused verification

[Focused tests](../../scripts/tests/lint-source.test.mjs) use the actual ESLint API and contain ten test cases: valid source variants; eval and suppression attempts; implied eval; Function construction; async Promise executors; constant expressions; invalid regex; TypeScript plugin/parser failures; ignored outputs/source inclusion; and an integrated clean/bad fixture preserving both supplemental gates and source bytes.

Run `node --test scripts/tests/lint-source.test.mjs`, `node node_modules/eslint/bin/eslint.js . --max-warnings=0`, and `node scripts/lint-source.mjs`. Repository diagnostics are reported for coordinated fixes; no bulk formatting is permitted.

## Measured results

Native Node 24.21.0 now resolves ESLint 9.39.5, typescript-eslint 8.73.0, and TypeScript 5.9.3 after the root-owned dependency addition. Syntax checks passed. The actual ESLint API suite passes all ten tests with zero failures or skips, including the intentional control-byte guard.

The final actual ESLint CLI returned exit 0 after scanning 472 source files: zero errors, zero warnings, and no diagnostics. The composed runner also returned exit 0 with status `PASS`: ESLint 472 files/0 errors/0 warnings/0 fatal parser errors; boundary gate 536 files/0 findings; AST/source gate 461 files/0 findings. The final ten-case API test run returned exit 0 with 10 passes, zero failures, zero cancellations, and zero skips (1293.8484 ms).

The initial scan recorded 37 errors across 444 files. Root approved omitting the unsuitable control-regex rule, accounting for 32 intentional validation patterns. The root agent and source owner addressed the other five diagnostics with explicit switch control flow, same-line SQL template tags, and a cleanup helper whose errors are caught and recorded before report persistence. An intermediate scan recorded one remaining cleanup diagnostic across 467 files; the final scan confirms zero. Source-file counts grew while the other assigned workers completed their changes.

[CLI evidence](continue-2026-12-03/batch03-eslint-findings.json) retains exact commands, package versions, timestamps, exit codes, counts, bounded file/line/rule findings for all three runs, and the final API test counts. Assigned source files are frozen. The temporary runtime capture helper was removed, test fixture directories were cleaned automatically, and this worker has no background jobs.

The gate is static and does not replace the TypeScript compiler, a dependency vulnerability review, or a security audit. No external service, real credential, virtualization, full build, or browser is used.
