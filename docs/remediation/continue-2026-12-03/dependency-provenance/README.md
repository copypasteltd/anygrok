# U-29 dependency provenance and current advisory review

## Bound observation

- Host observation: **2026-12-03 06:08:02–06:08:51 Asia/Taipei**, UTC `2026-12-02T22:08:02.322Z`–`2026-12-02T22:08:51.736Z`.
- Current [pnpm lock](<D:/dev/copypaste/anygrok/pnpm-lock.yaml>) SHA-256: `21ed805edc37c9764c6b858c97f584240e2dee7c727e4d49b4117fa1275e2ebc`; **533 exact package/version pins**. The prior 447-package/75-missing baseline is not the current lock inventory.
- **533/533** official registry version documents passed exact name/version, lock `dist.integrity` equality, and canonical official tarball URL checks. License declarations are present for **533/533**, with **0 unknown declarations**. No local installed metadata was invented. Five registry repository declarations are actually absent; these remain null.
- Public OSV **533 exact npm package/version queries in six batches**, followed by **nine full current advisory GETs**. **12 package/advisory pairs, nine advisory IDs, eight affected exact package versions**; two critical, two high, eight moderate pairs. Zero request failures. **No blanket security PASS.**
- License approval, vulnerability risk acceptance/exception expiry, supported upgrade decisions and remote CI remain human/external. **No approvals granted.**

[Run status](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/status.json>) · [complete license declarations](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/license-declarations.json>) · [exact registry index](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/registry-index.json>) · [OSV queries/findings](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/advisory-review.json>) · [open triage](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/triage.json>) · [test/API validation](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/validation.json>)

## Advisory matches

Severity is the current source declaration. An exact-version OSV match is not proof of runtime exploitability. Fix versions below are branch-specific source declarations, **not approved update instructions**. Some require supported major upgrades and must be reviewed by the root owner.

| Advisory / CVE | Source severity | Exact lock versions and directness | Source-declared fixes | Immutable source |
|---|---|---|---|---|
| [GHSA-5gmw-xhrv-c9v3](<https://osv.dev/vulnerability/GHSA-5gmw-xhrv-c9v3>) / CVE-2026-104848 | CRITICAL | tinypool@1.1.1 (transitive) | 2.1.1 | [retained source](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/evidence/6123f1402f7bfc341a6c129225a7f2c1004a1f1e2debddb77c5a4152b3187a08.json>) |
| [GHSA-85c8-ppgw-ccpr](<https://osv.dev/vulnerability/GHSA-85c8-ppgw-ccpr>) / CVE-2026-104849 | CRITICAL | tinypool@1.1.1 (transitive) | 2.1.2 | [retained source](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/evidence/63f4fbb8c41333a44e4865b395d6b2ce228b0bc9ea6fac84e8883ace96581f3c.json>) |
| [GHSA-7589-6fvf-x4pw](<https://osv.dev/vulnerability/GHSA-7589-6fvf-x4pw>) / CVE-2026-121707 | HIGH | effect@3.21.0 (transitive) | 3.22.1 | [retained source](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/evidence/2876dabef3639c33dc583e7bf8255a740219da82a52ffab10a6b06c64fc00992.json>) |
| [GHSA-ggr8-5vv4-36mx](<https://osv.dev/vulnerability/GHSA-ggr8-5vv4-36mx>) / CVE-2026-40345 | HIGH | deepmerge-ts@7.1.5 (transitive) | 8.0.0 | [retained source](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/evidence/1745ac70d68f9af9505ecd4973efe87e00c584cee00fb99c3e39365087e46d37.json>) |
| [GHSA-3g3m-2fjr-6pw4](<https://osv.dev/vulnerability/GHSA-3g3m-2fjr-6pw4>) / CVE-2026-118773 | MODERATE | glob@10.5.0 (transitive) | 14.0.2, 13.0.7 | [retained source](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/evidence/e15c49539d8a7db51551ff1262ca470fef1125b9c742384560182ed4aee8c9c2.json>) |
| [GHSA-82fw-gwwq-j7x9](<https://osv.dev/vulnerability/GHSA-82fw-gwwq-j7x9>) / CVE-2026-84373 | MODERATE | @vitest/mocker@3.2.7 (transitive)<br>vitest@3.2.7 (direct) | 4.1.11, 5.0.0-rc.2 | [retained source](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/evidence/fe764d4e2aebf93432aa534783721a71cdf0bdb0a5d53ef1218b0aa944fb2cfd.json>) |
| [GHSA-c859-jr93-m5j4](<https://osv.dev/vulnerability/GHSA-c859-jr93-m5j4>) / CVE-2026-140006 | MODERATE | minimatch@10.2.6 (transitive)<br>minimatch@9.0.9 (transitive) | 11.0.8 | [retained source](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/evidence/a962d5f66f32011ad0cecdb036b1da19188baa16ad5fa64bdbfb4ce721e9c402.json>) |
| [GHSA-g3hv-75wg-m249](<https://osv.dev/vulnerability/GHSA-g3hv-75wg-m249>) / CVE-2026-118764 | MODERATE | minimatch@10.2.6 (transitive)<br>minimatch@9.0.9 (transitive) | 11.0.1 | [retained source](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/evidence/d4669f771a20ccc0743da031c775f7772f3af38f47b1946f4cf3ff1935ff639b.json>) |
| [GHSA-qxg6-89mg-rqv8](<https://osv.dev/vulnerability/GHSA-qxg6-89mg-rqv8>) / CVE-2026-112949 | MODERATE | @vitest/mocker@3.2.7 (transitive) | 4.1.12, 5.0.3 | [retained source](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/evidence/3202a90864244b2d8a8bf468d2a5c2c6f298b0148c517c9f2d0af5f99f08b441.json>) |

### Preconditions and owner review

- **GHSA-3g3m-2fjr-6pw4** — Attacker-influenced glob patterns/directory trees and reliance on AbortSignal cancellation permit background traversal after rejection. Reported impact is availability, not established data disclosure. **Review:** Review traversal input/control and external execution budgets. Candidate supported glob13/14 fixes are major changes from the pin10; parent tooling needs compatibility review.
- **GHSA-5gmw-xhrv-c9v3** — A separate prototype-pollution primitive influences inherited worker options execArgv/env. The advisory describes a gadget, not a demonstrated pollution source in this repository. **Review:** Review untrusted test/code/config execution and inherited worker options; assess compatible supported parent-tool migration. Do not claim arbitrary remote RCE from lock presence alone.
- **GHSA-7589-6fvf-x4pw** — Untrusted strings reach Effect Schema.TemplateLiteral with multiple Schema.String spans. Advisory recommends an input-side length check; an output-side pipe filter runs too late. **Review:** Review actual resolver/Effect schema usage and body limits. Candidate fix3.22.1 requires owner compatibility review; no update applied.
- **GHSA-82fw-gwwq-j7x9** — Reachable dev-server WebSocket and public mockerPlugin/interceptorPlugin redirect registration bypass the file-serving boundary. Advisory distinguishes token-authenticated Vitest browser RPC from unauthenticated standalone plugin exports. **Review:** Check whether the public plugins are used and whether a dev server is network/proxy exposed. Keep untrusted clients away from dev ports; review a supported Vitest major migration, not a mass upgrade.
- **GHSA-85c8-ppgw-ccpr** — A separate Object.prototype.filename pollution source plus a caller-supplied pool.run(task, options) object lacking its own filename. Advisory explicitly excludes pool.run(task) without a second argument. **Review:** Review actual Vitest/tinypool call options and pollution sources, then parent-tool compatibility. Do not auto-override tinypool across major versions.
- **GHSA-c859-jr93-m5j4** — minimatch.escape output used as a literal allow/deny/ignore boundary can widen or empty matches for leading !/# or brace/backslash cases, with Windows-specific options also described. **Review:** Review whether untrusted literals become authorization/exclusion patterns. Parent-tool migration to minimatch11 may change pattern semantics; verify compatibility rather than overriding blindly.
- **GHSA-g3hv-75wg-m249** — Attacker-controlled patterns and minimatch optimizationLevel >=2 trigger globparts amplification and quadratic preprocessing. **Review:** Review actual optimizationLevel and attacker pattern control in coverage/file tools; candidate11.0.1 is not a same-major fix for the pinned9/10.
- **GHSA-ggr8-5vv4-36mx** — Two merged object graphs contain matching recursive self-references. The advisory explicitly says plain JSON alone does not create this condition. **Review:** Trace Prisma configuration/plugin merge inputs for cyclic attacker-controlled graphs. Review deepmerge-ts8/Prisma compatibility before any controlled lock change.
- **GHSA-qxg6-89mg-rqv8** — Reachable unauthenticated standalone mocker/interceptor registration interpolates a manual-mock URL into browser module code. Advisory says Node runs do not register these handlers and build/preview do not run configureServer. **Review:** Review plugin registration and reachable dev-server origin. Treat this separately from the redirect fix; assess supported parent-tool versions with both corrections.

Every pair in [triage](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/triage.json>) retains source IDs/CVEs, severity/CVSS, exact version, direct/transitive scope, affected ranges, branch-specific fixes, current source URL, publication/modification time, immutable evidence hashes, this lock hash, and null owner/risk acceptance/expiry. No advisory PoC was run.

## Actual dependency paths and coverage

[Lock graph](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/dependency-graph.json>) retains **533 peer-context snapshot nodes, 884 resolved snapshot edges and 130 importer edges** from actual current lock data. Three alias edges from `@isaacs/cliui@8.0.2` (`string-width-cjs`, `strip-ansi-cjs`, `wrap-ansi-cjs`) are explicitly unresolved by this bounded graph reader. They are not silently guessed.

`node scripts/pnpm.mjs list --recursive --json --depth Infinity` succeeded read-only: **560 public identity nodes / 1029 edges**, including workspace and installed graph entries. Paths and resolved/auth URLs are excluded. [Actual pnpm graph projection](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/evidence/1f22a078665dbc8712fdaed0307a9e26e92a52742e58b7a25338f77e387819b8.json>) is not an all-platform installation-completeness claim. Example exact lock paths (shortest observed path, not the only path or runtime reachability):

- `@vitest/mocker@3.2.7`: `.` devDependencies → `vitest@3.2.7` → `@vitest/mocker@3.2.7`
- `deepmerge-ts@7.1.5`: `packages/db` devDependencies → `prisma@6.19.3` → `@prisma/config@6.19.3` → `deepmerge-ts@7.1.5`
- `effect@3.21.0`: `.` devDependencies → `@hookform/resolvers@5.9.2` → `effect@3.21.0`
- `glob@10.5.0`: `.` devDependencies → `@vitest/coverage-v8@3.2.7` → `test-exclude@7.0.2` → `glob@10.5.0`
- `minimatch@10.2.6`: `.` devDependencies → `@vitest/coverage-v8@3.2.7` → `test-exclude@7.0.2` → `minimatch@10.2.6`
- `minimatch@9.0.9`: `.` devDependencies → `@vitest/coverage-v8@3.2.7` → `test-exclude@7.0.2` → `glob@10.5.0` → `minimatch@9.0.9`
- `tinypool@1.1.1`: `.` devDependencies → `vitest@3.2.7` → `tinypool@1.1.1`
- `vitest@3.2.7`: `.` devDependencies → `vitest@3.2.7`

## License declarations and deprecated packages

Declaration groups: MIT430; Apache-2.0 33; ISC24; BSD-3-Clause14; MPL-2.0 12; BlueOak-1.0.0 8; BSD-2-Clause7; 0BSD3; Python-2.0 1; CC-BY-4.0 1. These are registry declarations only, not SPDX-expression validation, full license-text review, attribution fulfillment or legal approval. The human reviewer must examine obligations, combinations, modifications and distribution use.

Registry deprecation messages are retained for `cron-parser@4.9.0`, `eslint@9.39.5`, `glob@10.5.0` and `node-abort-controller@3.1.1`. Repository metadata is actually undeclared for `@isaacs/nonrecursive-glob-match@1.1.0`, `confbox@0.3.2`, `exsolve@1.2.0`, `nypm@0.6.12`, `pkg-types@2.4.0`; it is not fabricated.

## Remote CI: concrete NOT_CONFIGURED

[Remote CI evidence](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/remote-ci.json>): `git rev-parse --verify HEAD` returned128 (`fatal: Needed a single revision`); `git remote` returned0 and **zero remote names**. The repository is unborn with no configured remote. Existing [workflow wiring](<D:/dev/copypaste/anygrok/.github/workflows/native-validation.yml#L23-L29>) explicitly is not proof of an executed remote run. No push, remote git write, remote CI dispatch or runner action was attempted.

## Reproduction and SBOM integration

Collector: [dependency-provenance.mjs](<D:/dev/copypaste/anygrok/scripts/dependency-provenance.mjs>). Tests: [dependency-provenance.test.mjs](<D:/dev/copypaste/anygrok/scripts/tests/dependency-provenance.test.mjs>).

```sh
node --test scripts/tests/dependency-provenance.test.mjs
node scripts/dependency-provenance.mjs
node scripts/dependency-provenance.mjs --offline
# Only when a new observation is desired:
node scripts/dependency-provenance.mjs --refresh-advisories
```

Eight offline tests pass. They cover the actual lock parser/graph, scoped/unscoped metadata identity/SRI/resolved mismatches, good-cache reuse with failed-only resume, corrupt and wrong-identity evidence, exact-lock offline SBOM consumption/no fake installation, concurrency6/error redaction, offline missing records, and integrity-rejected record recovery. They do not add live-network test cases. [Validation evidence](<D:/dev/copypaste/anygrok/docs/remediation/continue-2026-12-03/dependency-provenance/validation.json>) retains actual command output and source hashes. Network job `bash-cf196983648e438c` exited0 and was collected.

Stable export for the root SBOM hook:

```js
import { DEFAULT_EVIDENCE_ROOT, loadVerifiedMetadata } from './dependency-provenance.mjs';
const result = await loadVerifiedMetadata(root, evidenceDirectory);
// result: {status, lockSha256, generatedAt, metadata: Map, missingMetadata: string[]}
// metadata.get(name + '@' + version):
// {license, legacyLicenses, repository, deprecated, integrity,
//  metadataSha256, source, fetchedAt, status}
```

`loadVerifiedMetadata` does **no network or writes** and returns zero accepted entries if the index lock hash differs. It rereads content-addressed evidence, checks its SHA-256, exact lock identity/version/SRI and official tarball origin/path before returning declarations. Metadata remains supplemental registry evidence; the root can prefer actual local installed declarations, then supplement true gaps while preserving source/hash.

## Collection limits / restart behavior

The routine writes only this documentation/JSON evidence tree. Registry concurrency6 (bounded4–8), timeout15s per request, no credentials/auth headers/config loading, redirects refused, response bytes bounded. Good registry records are revalidated and reused indefinitely by exact identity+SRI; only absent/failed/corrupt records are retried on restart. `--refresh-registry` explicitly makes new observations. Advisory evidence is reused only for the same request and less than24h; `--refresh-advisories` refreshes it. Immutable content-addressed evidence is not overwritten; indexes are replaceable. No automatic process retry or unbounded recovery occurs.

The lock stores SRI but **does not store resolved tarball URLs** for these entries; canonical npm URLs are therefore checked against the exact version rather than falsely claimed to be present in the lock. No tarball was downloaded, so SRI equality is metadata provenance corroboration, **not tarball-byte verification or independent publisher authentication**.

No package/lock changes, mass upgrade, audit fix, installation, virtual environment, Docker/WSL, native database, real-cash operation, build/dist, credential output or remote write was performed. Advisory database completeness/publication lag and local exploitability remain unknown.
