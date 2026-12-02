# Batch03 synthetic marker remediation

## Result

- **41 owned paths complete and frozen:** 36 existing test files, 2 referenced TypeScript fixture files, 1 demo seed string, and 2 technical docs.
- Original assigned scan: **106 findings across 45 paths**. The owned subset had **101 unclassified findings; final owned scan has 0**, while **99 explicit synthetic locations remain detected and runtime-unsafe**.
- **39 changed TypeScript files: ESLint 0 errors / 0 warnings.**
- **6 changed non-FS source-alias test files: 86/86 pass**, one worker, no unhandled errors, 56.27 s. Full suite and source-FS expensive cases remain root-owned.

## Preserved security semantics

Only exact locally reviewed fake literals were changed; repeated same values and related expectations were synchronized. Key-shaped markers use the root-approved lowercase invalid grammar without assembling values to evade scanning. Three independent marker controls remain unsafe and redacted at runtime. No credential checks or cases were removed. The existing native-key source mismatch matrix now explicitly sets a wrong visible prefix for its key-patch case, asserts KEY_SOURCE_NATIVE_KEY_MISMATCH, and proves exactly one GET with no extra native writes. No production/helper/schema/scanner/vendor functions were edited by this agent. Root separately synchronized the demo equality and console request.

Technical Bearer prose uses a visibly symbolic native-user access-token reference; HTML encodes the angle brackets within a var element so rendered content and scanner semantics agree.

## Validation

| Source test | Passed |
|---|---:|
| [apps/worker/src/native-key-source.test.ts](<../../../apps/worker/src/native-key-source.test.ts>) | 20 |
| [apps/api/src/denied-audit.test.ts](<../../../apps/api/src/denied-audit.test.ts>) | 7 |
| [packages/db/src/denied-audit-replay.test.ts](<../../../packages/db/src/denied-audit-replay.test.ts>) | 6 |
| [packages/domain/src/audit-service.test.ts](<../../../packages/domain/src/audit-service.test.ts>) | 21 |
| [packages/domain/src/incident-service.test.ts](<../../../packages/domain/src/incident-service.test.ts>) | 18 |
| [packages/payment-adapters/src/connector.test.ts](<../../../packages/payment-adapters/src/connector.test.ts>) | 14 |

Test API used configFile=false with package source aliases and one worker, not a replacement config or build. No external network, database, cash-effect, dependency-install, virtualization, build, or dist action was performed. No background jobs remain.

## Safe scan evidence and exclusions

The [batch scan snapshot](<batch03-synthetic-markers-after-scan.json>) records 45 original paths, 99 synthetic locations, and two unclassified findings deliberately excluded from this agent's edit authority:

1. [Reserved new rotation test:35](<../../../apps/api/src/key-rotation-coordinator.test.ts#L35>) — token_assignment, file digest sha256:33eda13d2a43d4496a4f026b0273a40100a77a9bfd44c152a064f892ca479f0a.
2. [Generated fixture JavaScript:5](<../../../packages/db/tests/fixtures/native-key-fixture.js#L5>) — token_assignment, file digest sha256:178e217223168f57e7e66e05f3b428f9bbb1d5f2c43ccb70e271b0b14dc2f54f. Untouched; root will remove the exact accidental emission.

The [generated declaration sibling](<../../../packages/db/tests/fixtures/native-key-fixture.d.ts>) is also report-only, digest sha256:907363175a36ea3c2cc483aaba6fa8c6dcb752c3ab0762419b78b8b5f94cad9c. No generated artifact was edited or removed. The root scan file was subsequently replaced by a newer root snapshot; this report does **not** claim whole-repository zero or claim the current root file still contains the assigned 106 rows.

## Diff review and coverage limitations

The checkout has no HEAD and all project paths are untracked, so a meaningful git diff is unavailable. Exact read-before-edit substitutions and expected readbacks were reviewed, related prefix/leak assertions were synchronized, and the changed prefix guard passed its 20-test file.

The [JSON evidence](<batch03-synthetic-markers.json>) preserves the original 45-path inventory, current full-file SHA-256 values, safe after-locations, and retained literal digest evidence. **Only 14 before-edit hashes were persisted before root replaced the original report**; remaining before hashes are explicitly null rather than reconstructed or invented. Most retained before hashes commit normalized LF read text (without trailing newline); their format is stated per row and must not be compared as raw-byte equivalence. The exact original literal occurrence count is not fully retained and is not fabricated. No possible auth values appear in this report.

## Owned path evidence

| Path | Synthetic after-locations | Current file digest |
|---|---:|---|
| [apps/api/src/auth-service.test.ts](<../../../apps/api/src/auth-service.test.ts>) | 7 | `sha256:cbad9963b9cba617e7a778a960ee2ef5896b3a312614689b477294ef2e8bfd98` |
| [apps/api/src/denied-audit-http.test.ts](<../../../apps/api/src/denied-audit-http.test.ts>) | 1 | `sha256:0841784c02ceaa671431b72ac8df77f2da5b084d612860dd93b82e635c5cd561` |
| [apps/api/src/denied-audit.test.ts](<../../../apps/api/src/denied-audit.test.ts>) | 4 | `sha256:bc77e69069afd05f752acdec867d74589d50d01823dbb6f9192b2be843f8902d` |
| [apps/api/src/native-key-coordinator.test.ts](<../../../apps/api/src/native-key-coordinator.test.ts>) | 7 | `sha256:d422fc10bd28f1b1733e1b6e92469aa6e6b1f341c1686a6f752c56349af697f1` |
| [apps/api/src/native-key-create-coordinator.test.ts](<../../../apps/api/src/native-key-create-coordinator.test.ts>) | 5 | `sha256:b54dff5bdd63f05af811654c5dc81c218f1759dfb619e1183c959eaab6eb26f5` |
| [apps/api/src/native-key-create-runtime.test.ts](<../../../apps/api/src/native-key-create-runtime.test.ts>) | 2 | `sha256:56438435de6dd61ac108e9c694b20c2de62db7c1f8d3b40aa6e47f01b9464d92` |
| [apps/api/src/native-key-evidence-runtime.test.ts](<../../../apps/api/src/native-key-evidence-runtime.test.ts>) | 2 | `sha256:3f295bb4295912888e12b6c50b73e4a8d48be8fb81671b5abb6b2171af0934a5` |
| [apps/api/src/native-key-saga.test.ts](<../../../apps/api/src/native-key-saga.test.ts>) | 8 | `sha256:590df2127aba939eed18a054f0b9501f5fa9211c16988de4daf2cb226a4bfe2e` |
| [apps/api/src/native-runtime.test.ts](<../../../apps/api/src/native-runtime.test.ts>) | 2 | `sha256:15f39e3204b262f26aaa626855c1e41f530238b3a1eabb543615c3645a157b54` |
| [apps/api/src/ops-auth.test.ts](<../../../apps/api/src/ops-auth.test.ts>) | 5 | `sha256:b14773d5d5cb9b216ce731c988ee55b039fd2daacb8d5121183699cea5d5b48c` |
| [apps/worker/src/fixtures/supply-domain.ts](<../../../apps/worker/src/fixtures/supply-domain.ts>) | 1 | `sha256:50110bff93daa56af0ec205fe84f15d936d94ccb356538bf9c8c518cc421e65a` |
| [apps/worker/src/native-evidence.test.ts](<../../../apps/worker/src/native-evidence.test.ts>) | 2 | `sha256:7a7ae2157ebd74a4840bb408ba45150cbea29c8c426ef63f185278c3859c03f4` |
| [apps/worker/src/native-key-attestor.test.ts](<../../../apps/worker/src/native-key-attestor.test.ts>) | 3 | `sha256:14f0feac9cdd1e614594d9167f88d060deff342d49c2d5049a555618dca5233f` |
| [apps/worker/src/native-key-capture-integration.test.ts](<../../../apps/worker/src/native-key-capture-integration.test.ts>) | 3 | `sha256:2d56b12acf5237876c00b3ac21d7725750754c3147d77469a802f94672a13088` |
| [apps/worker/src/native-key-capture-journal.test.ts](<../../../apps/worker/src/native-key-capture-journal.test.ts>) | 1 | `sha256:8395ea9598124c740b890dc2cc9315b7324e37f7cf4956f880cc5df7db3db3e3` |
| [apps/worker/src/native-key-create-executor.test.ts](<../../../apps/worker/src/native-key-create-executor.test.ts>) | 1 | `sha256:b698305c9378d1b0a90f5606af0fe17683ad615aeeeaad5ce27fe8d07cdf2154` |
| [apps/worker/src/native-key-integration.test.ts](<../../../apps/worker/src/native-key-integration.test.ts>) | 2 | `sha256:69732b4b994778249138a46a42be212161163cd527522b14ac138b2be4fdb090` |
| [apps/worker/src/native-key-original-executor.test.ts](<../../../apps/worker/src/native-key-original-executor.test.ts>) | 2 | `sha256:56e04d542031321386bffda123f7229d39ce74d56350060fa92d7c18572ce6e3` |
| [apps/worker/src/native-key-source.test.ts](<../../../apps/worker/src/native-key-source.test.ts>) | 4 | `sha256:ed36be3615c69feb77291f5c574bc0c8e58ef3a0302d5f6d341107ff1ee01d39` |
| [apps/worker/src/native-source-attestor.test.ts](<../../../apps/worker/src/native-source-attestor.test.ts>) | 1 | `sha256:a7abb5a9729259a50596cb27b62f0089fe744c02ace121a179fff7a13d1ff349` |
| [apps/worker/src/receipt-recovery-composition.test.ts](<../../../apps/worker/src/receipt-recovery-composition.test.ts>) | 1 | `sha256:197bd525525beb141da8701d37e70f9134f6809480f6502897575e822bb4634e` |
| [apps/worker/src/supply-isolation-http.test.ts](<../../../apps/worker/src/supply-isolation-http.test.ts>) | 1 | `sha256:8da0a69411cf367f7f31514aed384c6cf8e701aa3ef58ed3f98911ef7b3a6908` |
| [apps/worker/src/worker-telemetry-exporter.test.ts](<../../../apps/worker/src/worker-telemetry-exporter.test.ts>) | 1 | `sha256:778322f7497304ea4b079ae4b9fbfee4d734f1504aa401c03dbc21490efe0151` |
| [docs/technical/01-native-sub2api-contracts.md](<../../../docs/technical/01-native-sub2api-contracts.md>) | 0 | `sha256:46fa36d73868170915adc5482d21a08cbfa8c4a11a5031baacd2e93f3b65957d` |
| [docs/technical/index.html](<../../../docs/technical/index.html>) | 0 | `sha256:ba789b12c5bcf65e037375e9f6ece070b5c7ffac4a34f32dbfdeaadfc15951f1` |
| [packages/db/src/denied-audit-replay.test.ts](<../../../packages/db/src/denied-audit-replay.test.ts>) | 3 | `sha256:20552e156250bc0d037c4ec1b61b020934844875270f1d9687603a0f4b3dba38` |
| [packages/db/src/original-receipt-http.test.ts](<../../../packages/db/src/original-receipt-http.test.ts>) | 2 | `sha256:146124b08e10ae3665f93e61c7c9dc2077b081e79865dd5afc43ac69baffd428` |
| [packages/db/tests/audit-mapper.test.ts](<../../../packages/db/tests/audit-mapper.test.ts>) | 2 | `sha256:242eade420df27b7409fa9d7d906e63c4c1aa191f2cf17dba90b2521582ae5ee` |
| [packages/db/tests/fixtures/native-key-fixture.ts](<../../../packages/db/tests/fixtures/native-key-fixture.ts>) | 1 | `sha256:dacf513f3592b1fd3491e4877b1f145f8f16395885ee1f6c8f00ae6d409db4e9` |
| [packages/db/tests/native-key-replay.test.ts](<../../../packages/db/tests/native-key-replay.test.ts>) | 1 | `sha256:a735ece3a2530110292d578482fe1142dbf5b6e27766f20da14899aedb5da37c` |
| [packages/db/tests/normalized-mapping.test.ts](<../../../packages/db/tests/normalized-mapping.test.ts>) | 1 | `sha256:04032efc742612b61fd2f27a6a96a59f8a36c2c07d2e13f3f515cb5a1d81116c` |
| [packages/db/tests/normalized-session-admission.test.ts](<../../../packages/db/tests/normalized-session-admission.test.ts>) | 3 | `sha256:a8391604d9cca6998c4b849259e63845a49bba8bd160d944070f12f4192e69de` |
| [packages/db/tests/receipt-registry-http.test.ts](<../../../packages/db/tests/receipt-registry-http.test.ts>) | 1 | `sha256:c8e78db86d2adc7c06198fba3ad371e4d80a1a630a7277eba0b2b0b0cf11705a` |
| [packages/domain/src/audit-service.test.ts](<../../../packages/domain/src/audit-service.test.ts>) | 1 | `sha256:1262587834e9fdeadd5439616c3f963e522226362c91f15f8dda2f8bc1362c52` |
| [packages/domain/src/domain.test.ts](<../../../packages/domain/src/domain.test.ts>) | 1 | `sha256:9478a6f081100ae8d1aeea06d6bd2d746524e9fce0abdd51aa6d6d8bf426f842` |
| [packages/domain/src/incident-service.test.ts](<../../../packages/domain/src/incident-service.test.ts>) | 1 | `sha256:013bb6512227cde98616df7509a6a9d3385322d55de78b8a1b7b4e3351d4d8ff` |
| [packages/domain/src/supply-lifecycle.test.ts](<../../../packages/domain/src/supply-lifecycle.test.ts>) | 3 | `sha256:26dfc8bb1ebf4e4bf1a822c8615203f0f8ab32d8a07997021d7a455ee8305d00` |
| [packages/payment-adapters/src/connector.test.ts](<../../../packages/payment-adapters/src/connector.test.ts>) | 1 | `sha256:0af458aceececce3939a5885b8b2933edf21525fa69872b4aef2c650c420d63d` |
| [packages/sub2api-adapter/src/remediation.test.ts](<../../../packages/sub2api-adapter/src/remediation.test.ts>) | 4 | `sha256:fa2d1ac018bff30932670d85bc50b6c38b2952df21d0027219d0479042f0662f` |
| [scripts/seed-demo.ts](<../../../scripts/seed-demo.ts>) | 1 | `sha256:ae1e6a908e8c075ed9ae622c7eceb8e254f461beb08b353d8e7a9529509fa767` |
| [tests/integration/key-create-delivery.test.ts](<../../../tests/integration/key-create-delivery.test.ts>) | 6 | `sha256:e00fe15842c016b4a8fcc3dead348e80a1c7d882875a5e302c628c2cb07dacbf` |
