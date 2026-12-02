# Batch 03 — bonus provenance and separate platform subsidies

## Scope and status

FR-BILL004 / FR-SET002 mechanisms are implemented in source. This is **not** a live/native-provider acceptance result. No Docker, WSL, VM, kernel work, native database, real cash, credentials, installation, full build, dist output, or network operation was used.

- Source lifecycle, strict ops producer, independent replay/source validation, typed prepared-unit mapping and static migration: implemented.
- Focused validation: **23 / 23 cases pass**, three files, one worker; source-alias strict TypeScript **noEmit exits 0**.
- Actual bonus-native write provider / sender: **NOT_RUN / not configured by this change**.
- Actual native database migration execution, RLS/role behavior, SQL function execution, real provider credit/subtract/conversion: **NOT_RUN**. SQL was only inspected and tested statically; fake SQL tests exercise TypeScript statement dispatch, not PostgreSQL semantics.

## Delivered source

- [Pure domain lifecycle](../../../packages/domain/src/bonus-subsidy.ts)
- [Restricted ops producer](../../../packages/domain/src/bonus-subsidy-ops.ts)
- [Domain and actual-engine cases](../../../packages/domain/src/bonus-subsidy.test.ts)
- [Independent signed synthetic fixture](../../../packages/domain/src/fixtures/bonus-subsidy.ts)
- [Before-state command replay](../../../packages/db/src/bonus-subsidy-replay.ts)
- [Independent source validation](../../../packages/db/src/bonus-subsidy-source-validation.ts)
- [Dedicated typed supplements](../../../packages/db/src/bonus-subsidy-mapper.ts)
- [Replay / normalized-unit / original-registry / static-DDL cases](../../../packages/db/src/bonus-subsidy.test.ts)
- [Original-effect-only runtime](../../../apps/worker/src/bonus-subsidy-runtime.ts)
- [Runtime cases](../../../apps/worker/src/bonus-subsidy-runtime.test.ts)
- [Migration: five dedicated collections and restricted prepared-unit extension](../../../packages/db/prisma/migrations/202612030004_bonus_subsidy/migration.sql)

The authorized shared hooks are in [governance](../../../packages/domain/src/governance.ts), [operation metadata](../../../packages/domain/src/remediation-operations.ts), [strict contracts](../../../packages/contracts/src/extended.ts), [normalized supplements](../../../packages/db/src/normalized-supplemental.ts), and the bonus funding-lot branch of [finance mapping](../../../packages/db/src/normalized-finance-mapper.ts). Root-owned state, exports, verifier, journal-source guard, audit targets and idempotent replay admission were integrated by the lead.

## Bonus mechanism

Dedicated state: `bonusGrants / bonusCommands`.

1. **Explicit policy first.** A versioned `bonus_subsidy_policy` config is closed when absent, expired, revoked, stale, incomplete or unapproved. It names the exact financial policy, native namespace, native actor and contract digest, credential *reference*, issue/conversion/subsidy switches, grant cap, expiry mode and exact conversion pairs. These are approved configuration inputs, not newly invented product defaults. The policy itself needs original policy-contract evidence and two current finance reviewers.
2. **Request does not purchase.** A request binds grant, consumer, amount, expiry and policy/config versions to an original promotion source and an independent treasury/budget proof. It creates no funding lot, journal or execution balance.
3. **Claim is an original typed intent, not proof of credit.** Two distinct current finance reviewers must exclude requester and consumer owner. The intent binds exact grant, command, consumer, native instance/epoch/user, original amount/native unit conversion, config digest and financial policy digest. A permanent single send fence prevents arbitrary replacement/reissue. No existing cash-credit or payment receipt can satisfy it.
4. **Original native confirmation only.** Apply accepts the exact original typed native bonus receipt for that intent. Only then does the same atomic transition create an active funding lot with `source_kind=bonus`, `refundable=false` and `earning_eligible=false`, and balanced promotion-expense debit / prepaid-bonus liability credit. The consumer execution-balance field is never written; native remains its sole authority.
5. **Expiry is controlled.** Verified complete stop/drain binds the lot and measured remaining/consumed amount. Claim holds the original lot and retains liability. Expiry requires either an exact original native bonus-subtract effect, or explicitly configured approved measured-unused contract evidence proving unused liability release and no reissue. Missing/unknown effect never writes off liability. Expired grant retains a closed historical lot.
6. **Conversion is not an award.** Exact approved source and destination financial-policy versions, 1:1 accounting amount and original native conversion effect are required. The *same* nonrefundable bonus provenance lot is updated; no second grant/lot, cash credit, refundable principal or normal earning base is introduced. Conversion cannot repeat or resurrect an expired grant.

Native receipt kinds are `native_bonus_credit_receipt / native_bonus_subtract_receipt / native_bonus_conversion_receipt`; measured expiry uses `bonus_measured_unused_expiry`. All bind an exact original command intent and target digest. The actual external writer is deliberately absent; the runtime does not synthesize a receipt from local journal state.

## Separate subsidy mechanism

Dedicated state: `subsidyBudgets / subsidyExpenses`.

- An independent platform treasury budget proof explicitly excludes customer paid base. Budget approval requires two current independent reviewers. Treasury reservation references are permanently unique.
- Every expense names an original historical attempt and independent expense proof. It rechecks original successful normal-service attempt/metering, immutable supplier/binding ownership, commercial included authorization, related-party clearance and current supplier risk. Self supply, failed/unknown attempts, revoked reviewer permissions or missing proof remain closed.
- Expense approval also requires two current reviewers excluding requester and supplier owner. Claim reserves available budget exactly once. Hold keeps the reservation; no cancellation/release/reuse escape hatch is exposed.
- Budget conservation is `total = available + reserved + spent`, with reserved/spent totals independently derived from permanent expense rows.
- Apply posts a **separate** platform-subsidy-expense debit and supplier subsidy-payable credit; it does not create normal earnings, inflate paid allocation base, create consumer funding lots, or enter the ordinary payout-eligible payable partition. `customer_paid_base=0 / normal_earning_base=0` remain explicit. No payout eligibility bypass is implemented.

## API / admission / replay

The formal ops producer is `POST /ops/bonus-subsidy/commands` with strict discriminated schemas, CSRF, permanent engine idempotency and intent-bound step-up. It derives requester from the current authenticated ops actor; new grant/budget/expense identities come from independently registered source subject IDs, and native command IDs come from exact approved review subjects. Event IDs are generated by the server. The browser cannot choose event/requester IDs or call native bonus apply/hold.

Permissions are checked per kind: request preparation requires `adjustment:prepare`; approval/claim/subsidy posting requires `adjustment:post`. Current permission is also checked on permanent-idempotency replay. Apply/hold for bonus-native effects is a restricted internal worker proposal, not a public mutation route.

The pure APIs are one-purpose request/claim/apply/hold builders. Every successful transition appends an immutable event. Independent verifier replay starts from **before**, hydrates only exact externally resolved original proof records, checks current approval facts and prerequisite immutability, then derives the new rows, lot, journal and accounts. Proposed result/after rows are comparison targets, never authority inputs. New and changed source records are mapped to exact supplemental rows and source-evidence references in the signed normalized unit.

The migration denies runtime/evidence-verifier direct DML, retains the existing financial and signed-receipt supplement branches, and adds owner-only exact prepared-row dispatch. Dedicated tables enforce lifecycle/amount/conservation columns, immutable origins/events and permanent treasury/attempt/reservation uniqueness. Existing funding-lot source reference is text and its cash credit-operation FK is nullable: bonus never fakes a paid credit. Ledger account code is text; promotion/subsidy accounts use that existing contract.

## Validation evidence

| Scope | Cases | Result |
| --- | ---: | --- |
| Domain lifecycle, strict contract and actual engine producer | 13 | PASS |
| Independent replay, tamper, real normalized-unit construction / fake SQL prepared-root, exact Ed25519 original-receipt registry / fake SQL, static migration | 6 | PASS |
| Bounded original-effect-only runtime, absent/wrong sources, revoked approvals, no extra sender capability | 4 | PASS |
| Strict source-alias TypeScript noEmit | — | exit 0 |

Exact commands (existing dependencies, no install/build/network):

~~~bash
./node_modules/.bin/vitest run --config docs/remediation/continue-2026-12-03/batch03-bonus.vitest.config.ts --maxWorkers=1 --minWorkers=1
./node_modules/.bin/tsc --project docs/remediation/continue-2026-12-03/batch03-bonus.tsconfig.json --noEmit --pretty false
~~~

Configs: [focused Vitest](batch03-bonus.vitest.config.ts), [strict source-alias noEmit](batch03-bonus.tsconfig.json). Observed final focused test output: three passed test files, 23 passed tests; noEmit output empty with exit code 0. All started jobs were collected.

## Honest remaining acceptance boundary

Production still needs an explicitly approved, independently operated **actual native bonus action writer** for issue / subtract / conversion (or the separately approved measured-unused expiry contract), plus authenticated immutable original receipts in the registered native namespace. The runtime port supplied here is only `resolveOriginalEffect(command) + lookup(evidenceId)`: it can recover an existing original effect; it cannot execute native mutations. Until configured and actually verified, requests/claims remain pending or held and provide no local purchasing authority. PostgreSQL migration/permissions, external provider execution and real money are not claimed as tested or enabled.
