# U-12 native Grok snapshot refresh and authoritative persistence

[简体中文](<README.md>) · [Status](<status.json>) · [Deployment](<../../guides/supply-observation.en.md>) · [Pinned-source evidence](<upstream-contract.md>)

## Implemented behavior

The fixed account-usage GET at Sub2API commit f53641e53c8da5efd959595c1eac696bdc0a3a57 is connected. Configuration must explicitly enable native.supply.observation with the exact signed configuration digest and freshness policy. It uses only a fixed account and source=active, never force, kernel changes or native DB access. This GET may probe upstream billing/update native caches and is not described as effect-free.

Worker/source credentials remain separate. The independent source rechecks the original command, owner, resource, binding, namespace, approvals and expiry before/after its own reads. Original signed capacity_observation/native_supply_refresh bytes enter the registry; the normalized verifier re-fetches current originals and replays authoritative before-state. The existing capacity_observations mapping is reused.

Request/token counts remain exact strings classified as upstream snapshots. Included entitlement is unverified, so included_remaining/unit stay null. Unknown errors retain fixed markers without raw text. New probe attempts cannot renew old headers into health. Refresh never clears manual pause/risk barriers or enables sharing.

## Actual validation

| Check | Result | Evidence |
| --- | --- | --- |
| Final related regression | 15files,182/182 passed, no skips | [Report](<final-related-regression.json>) |
| Strict current-source test closure | 190source files, zero diagnostics, noEmit | [Report](<strict-source-tests.json>) |
| Actual ESLint | 27changed source/test files, no errors/warnings | [Report](<eslint-final.json>) |
| Full service build | tsc -b --force exited0 | [Status](<status.json>) |
| Actual API responses | 2tests and3redacted status responses | [Capture](<capacity-response-capture.json>) · [Responses](<../../media/responses/README.en.md>) |

Tests use the real HTTP adapter, independent Ed25519 signatures, original-byte verification, exact nested receipts, worker/authoritative replay equivalence and PreparedUnitHttpPort→authoritative verifier→VerifierPersistencePort with fake SQL only. Native transport is injected synthetic HTTP; no real PostgreSQL/native/financial service or local Docker/WSL/container/VM was used. Overlapping report counts are not added into unique requirement totals.

## Concrete fixes

- Refresh failures lacked normalized proposal context. Strict supply_hold proposals now bind original command digest/fence/lease.
- Current policy revocation/stopped gates also prevented recording failure. Fenced failure now persists while positive results retain all current-authorization requirements. Four mid-read gate/policy/approval/evidence revocation scenarios and authoritative replay passed.
- Dropping unknown error codes could make an abnormal snapshot healthy. Fixed error-presence markers now block that positive classification without publishing raw text.
- A recent probe cannot renew old header evidence. Future timestamps, stale sources, changed binding/owner, revoked original receipts and invented included quantities reject.
- Public Supply policy leaked an internal sharing_rule_version_id into a strict DTO, causing HTTP500. Nested public policy is now allowlisted; internal policy/audit state remains unchanged. Actual API responses return200 without native IDs/raw snapshots.

## Preserved failures

[Initial integration](<refresh-integration-initial.json>) retains the fixture credential-domain error; [ACK diagnosis](<refresh-chain-diagnostic.json>) retains the incorrect raw-vs-payload digest fixture. [Policy/projection initial](<refresh-policy-projection-regression.json>) retains the missing profile allowlist/legacy field issue. [API initial](<capacity-http-initial.json>) and [strict DTO diagnosis](<capacity-http-diagnostic.json>) retain internal policy DTO500 and fixture UUID issues. [Strict types initial](<strict-source-tests-initial.json>) retains an invalid test diagnostic field. Corrected results are separate; failures were not rewritten as PASS. A simplified standalone capture fixture was rejected; only responses from the passing actual API test routing were published.

[Source notes](<source-notes.md>) and [replay-seam analysis](<replay-seams.md>) describe their source snapshots; final code/reports govern later implementation. They are not extra acceptance evidence.

Publication checks resolved746local documentation links without missing targets and scanned2526source files without unhandled secret findings. The first scan mistook a lease comparison for a token assignment. Its [original report](<publication-scan-initial.json>) remains; spacing corrected the source expression without changing scanner rules, and all8source tests passed again.

## Remaining work and source archives

U-12 moved from unconditional refresh hold to implemented native snapshot/independent-source/authoritative persistence code. A real independent included-allowance/entitlement provider, native-target scope execution, PostgreSQL migration/roles/concurrency and commercial/privacy/financial approvals remain outstanding. Production remains HOLD.

The preceding bca938d candidate and its13-step independent reconstruction proof remain valid for that fixed commit only. They do not include this round. Candidate candidate-20261203-315ed85 now binds source commit315ed8597711f1a373dd2cdd3c76474d65fc58ab:26,062,654bytes, SHA-2566c041e816e25d92612d3ead35a6eae4563fe1477580e6e02f226ab512a8984f6. [All13independent reconstruction steps passed](<archive/clean-rebuild.json>), [13old files remain unchanged](<archive/preservation.json>), and [source manifest](<archive/archive-manifest.json>)/[archive validation](<archive/archive-validation.json>) remain separate. The170test files/1870declarations are static inventory, not execution passes. Later evidence commits do not rewrite the fixed ZIP. Published logs normalize machine paths/newlines; original and published log hashes remain distinct.
