# Scoped supply refresh replay validation

Implemented exports: `replaySupplyHoldProposal` and `replaySupplyRefreshProposal` in the new DB replay module. The existing verifier service only imports those helpers, admits `supply_hold`, and delegates original `supply_refresh` stage commands. Generic evidence hydration remains parent-owned.

Validation completed with direct installed Vitest 4.1.12 and source aliases, no emitted build artifacts:

- 8/8 focused tests passed at 2026-12-03 09:40:43 local tool time, including exact replay, altered rows, fresh lookup revocation/absence/wrong method/wrong fence/wrong source reference, forged quantity/health/nested proofs, current-time staleness, typed hold ID preservation, malformed or late holds, and the actual prepared-unit HTTP adapter plus authoritative verifier persistence using fake SQL.
- Strict TypeScript source-only noEmit configuration: exit 0.
- Actual ESLint on the new helper, scoped verifier service and tests: exit 0.
- Reviewed service diff; only delegated integration edits were made here.

A prior TypeScript run failed with TS2345 at replay lines 75/76 because a const assertion made proof.evidenceIds a readonly tuple. The const assertion was narrowed to outcome.kind. Subsequent typecheck and tests passed.

No PostgreSQL, external network, Docker, WSL, containers or VMs were used. These synthetic tests do not constitute upstream or production acceptance.
