# Source publication verification

[简体中文](<verification.md>) · [Changelog](<CHANGELOG.en.md>) · [Media provenance](<../media/README.en.md>)

## Actual local checks

- Native Node24.21.0 / pnpm10.34.9 / TypeScript5.9.3 / Vitest4.1.12.
- Repository service TypeScript build exited0; APP, Admin and public-site Vite builds exited0. Nonblocking Rollup warnings about third-party comments were retained without editing vendor code.
- Real ESLint checked478 files with0 errors and0 warnings. Boundary539-file and AST464-file checks were retained.
-684 local README/guide links resolved. Exact publication-member text secret scanning had no unresolved findings; binary media is hash-inventoried and visually reviewed, not falsely claimed as pixel-scanned.
- Actual browser interaction, screenshots and silent recordings covered APP, Admin and developer pages. The corrected audit endpoint returned200 after restart. No real upstream, IdP, payment, bank or funds were used.
- The final core run had2468 cases:2465 passed, one20-second HTTP timeout and2PG skips. The affected HTTP file subsequently passed3/3 in isolation. Encrypted secret storage passed28/28. Creation/delivery coverage combines48 completed passes before a600-second process limit plus the final2passes separately; no single50-case PASS is claimed.
- Fixed-source core regression and two Windows disk suites are recorded separately: [core](<../remediation/continue-2026-12-03/publication-core-final.json>), [secret store](<../remediation/continue-2026-12-03/publication-secret-store-final.json>), [Vitest compatibility](<../remediation/continue-2026-12-03/vitest4-compat.md>). Do not add overlapping run counts as unique requirements.
- Earlier failures remain archived. Narrow fixes cover accidentally emitted JS shadowing TS, stale refund/weekly/isolation fixtures, a recursive Vitest4 spy on an existing mock, measured disk-test time budgets and the actual audit output contract. No production evidence guard was removed.

## Fixed-candidate independent reconstruction

[Candidate evidence](<../remediation/source-candidate-2026-12-03/README.en.md>) binds commit bca938d9d3fff5ab31ed148d5ba65f2a626fe772. ZIP size25,729,021 bytes, SHA-256610afd2730cf1273592a786a8592d1bc55becb273a28e02a9fc057b8de82d724. Fresh frozen dependency installation, service/site/APP/Admin builds, source/compiled smoke, synthetic-marker bundle checks and13 archive regressions passed across13 exit0 steps. Earlier console-encoding and missing-canary failures remain;10 old ZIP/evidence/pointer hashes are unchanged.

## Native supply snapshot refresh

[Evidence](<../remediation/capacity-refresh-2026-12-03/README.en.md>) records15files182/182related regressions, full tsc build,190current-source strict test closure and27-file ESLint passing. Actual API routing captured3unknown/stale/heldcapacity responses over synthetic HTTP/in-memory state, not live upstream/PG acceptance. Fenced holds now persist after mid-read revocation and internal policy fields no longer cause public DTO500. Failed reports remain.

## Newly approved positive bonus issue

[Evidence](<../remediation/bonus-native-2026-12-03/README.en.md>) records15files140/140related regressions,full build,161current-source strict test closure and33-file ESLint passing. It covers original HTTP add ACK,permanent journal,independent signing/original registry,prepared-unit authoritative replay with fake SQL,expiry during journal waits and no resend of historical unknown commands. Actual native affiliate effects,treasury,target PG and commercial/financial approval remain unaccepted. This writer sends neither shared-balance subtract nor conversion.

## Actual local native PostgreSQL acceptance

[Final run17](<../remediation/postgres-native-2026-12-03/run-17/status.json>) executed21migrations and23real role/transaction/financial checks on native Windows/PostgreSQL17.12,plus restart and pg_dump/pg_restore. Original test Ed25519receipts,bonus reserve/apply/duplicate/revocation rejection,formal store reopen and aggregate journal tamper denial actually ran. Owned engine processes stopped. Related source regressions92/92,full build,126source strict types and10-file ESLint passed. [Scope/failures](<../remediation/postgres-native-2026-12-03/README.en.md>) remain explicit; production targets/real upstream are not accepted.

## Supply chain and unexecuted acceptance

[Current dependency evidence](<../remediation/continue-2026-12-03/dependency-remediation/provenance/status.json>) verifies494 exact metadata records and OSV queries for494 versions with no returned advisory matches. The old533-package/12-affected-pair snapshot remains. This is neither a vulnerability-free guarantee nor legal approval.

Real PostgreSQL migration/permissions/concurrency, Redis faults, X/OIDC, hardware WebAuthn, upstream guarantees, named payment/payout channels, Linux/TLS/egress, backup/restore and human commercial/financial approval remain target-specific NOT_RUN/unapproved. Source push does not deploy production or create a formal release/tag.
