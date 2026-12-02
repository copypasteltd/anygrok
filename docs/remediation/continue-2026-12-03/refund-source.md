# W43 consumed-refund source boundary remediation

## Scope and confirmed conflict

Authoritative rule: [03-financial-rules.md:495–497](<../../requirements/03-financial-rules.md#L495-L497>) distinguishes unused principal reclamation from consumed-service refund cost and preserves paid supplier history. A consumed-service refund must not reclaim unrelated remaining native credit or repeat the original debit.

The real producer [financial-jobs.ts:299–310](<../../../packages/domain/src/financial-jobs.ts#L299-L310>) creates a consumed refund control journal with **exactly the consumed_refund_plan and original payment_receipt**. The old typed source validator merged this kind with refund_control and demanded native_subtract_receipt, rejecting the actual legitimate producer. The linked earnings reversal also used these same original sources, so merely fixing the control journal would not complete eligible-earned / settled / paid refunds.

## Implemented

- [normalized-source-validation.ts](<../../../packages/db/src/normalized-source-validation.ts>) now separates refund_control from consumed_refund_control.
  - Unused-principal control still requires the exact independent original native subtract proof: operation, immutable intent digest, applied/original-operation conclusion, native identity/namespace/amount and exact prepaid-paid → refund-payable lines. A consumed plan is not a substitute.
  - One shared consumedRefundSource validator requires the exact two registry source IDs and their aggregate projection equality: immutable payload/target, authority method, issuer/source reference, namespace, lifetime and optional raw digest. Caller verified flags cannot authorize anything.
  - Original payment must be received, allocated once to the same order and consumer/user, with exact transaction/provider/merchant/channel/namespace/quote-gross binding.
  - Plan amount and monetary policy, original transaction, reason, canonical allocation parts, pre-refund source snapshot and frozen approval digest are recomputed. Actual approval records must still have two distinct active reviewers independent of requester and beneficiary.
  - Control journal must be exactly platform consumed_refund_loss debit and the same consumer refund_payable credit at the approved total.
  - Generic adjustment acceptance is expanded **only** for this refund-owned linked_earning_delta with exact adjustment membership, unchanged original earning, original settlement and paid-payout references, exact original paid reversal, recomputed corrected earning/delta, and exact pending-reversal or settled-loss lines. Adding any plan does not bypass the ordinary source assertion.
  - Validation does not mutate aggregate evidence/approval arrays or source state.
- [financial-jobs.ts:187](<../../../packages/domain/src/financial-jobs.ts#L187>) calls the narrowly scoped [fresh-send helper:272–288](<../../../packages/domain/src/financial-jobs.ts#L272-L288>) only for the consumed-refund claim branch. It rechecks received original payment evidence, exact plan→amount/parts/frozen approval→intent binding, order/consumer/owner and current holds before sending. A failed claim changes no fence, funds or journals. Existing sent/unknown operations remain original queries; source revocation cannot cause a second send.
- No approved gross cap was introduced; no chargeback accounting or cash-loss policy was changed. No native consumption write was added.

## Real producer evidence

The new [test-only fixture](<../../../packages/db/tests/fixtures/consumed-refund-source.ts>) extracts the existing financial fixture pattern without importing a test module or registering tests. It creates actual domain quote/order, original HMAC-verified receipt registration, payment receipt, native credit, individual committed debit, eligible attempt/metering/basis, settlement, paid payout, consumed refund preparation and dual-review approval. The independent original-source map stores copies separate from the aggregate. No fabricated positive journal is used.

[consumed-refund-source.test.ts](<../../../packages/db/tests/consumed-refund-source.test.ts>) contains 36 focused positive/negative tests:

- Real no-earning / eligible-earned / settled / paid producer → createNormalizedStoreUnit → validateFinancialSources → Ed25519 VerifierPersistencePort → fake RelationalTransaction (prepared insert/readback only).
- Real authoritative consumed_refund_approve proposal replay with captured generated IDs reaches the same normalized unit and verifier persistence.
- Preserves all original earnings, funding lots, settlement statements and paid payouts; exact linked delta is -1 for the synthetic 2 service refund. No native_subtract job is produced.
- Wrong original transaction/order/owner, expired or unavailable independent proof, substituted payload, pending payment, changed approved amount/parts/snapshot, wrong loss account or balanced wrong exact total, duplicate reviewer or beneficiary self-approval all reject before prepared SQL.
- Unrelated adjustment plan, wrong original earning, incorrect delta, lost original payout IDs and extra correction receipt do not bypass source checks.
- Fresh send rejects revoked original receipt, wrong original transaction, changed plan, prepared amount/intent rebinding and current risk hold without state/fence changes. Unknown recovery remains query_original after revocation/risk.
- Actual unused-principal refund keeps original subtract enforcement, including exact native amount; consumed plan cannot replace it.

## Executed verification

Single-worker command (no real database, network/cash, Docker or WSL):

~~~text
node node_modules/vitest/vitest.mjs run packages/db/tests/consumed-refund-source.test.ts packages/db/tests/normalized-unit.test.ts packages/db/tests/normalized-source-port.test.ts packages/db/tests/normalized-late-allocation.test.ts packages/domain/src/financial-remediation.test.ts --maxWorkers=1 --minWorkers=1
~~~

Result: **5 files / 108 tests passed** (36 new source/claim tests, 59 existing domain financial tests, 10 normalized-unit tests, 2 late-allocation tests, 1 source-port test). All commands completed in the foreground; no relevant background jobs remain.

Scoped TypeScript noEmit uses an external temporary configuration with only the changed source/test/fixture entries and direct domain/contracts source aliases; no project build, dist emission or tsc -b was run. The final run completed **exit 0, zero diagnostics across the scoped files and their transitive source dependencies**. Earlier runs surfaced concurrent usage mapper and supply lifecycle diagnostics; their owners/root repaired them before this final check. This is a scoped noEmit result, not a full repository project build.

## Root integration / remaining boundary

1. **Root independent registry integration is complete for fresh consumed-refund payment_claim.** Delegate handoff identified a gap when aggregate-projected proofs skipped a fresh lookup. Root added `payment-claim-source.ts` and actual authoritative-replay tests: before first send, it reloads the exact plan and original received payment from the independent registry, compares original scope/metadata/time/revocation and aggregate correspondence, then performs current-time and deterministic claim validation. Sent/unknown jobs remain original-query recovery and are not resubmitted. See `payment-claim-source.test.ts` and the parent final report.
2. Real PostgreSQL constraints/permissions, external provider cash completion, deployed connector identity and HTTP route admission were not exercised. This batch deliberately uses fakeTx and real in-process authoritative replay only; it is not proof of deployed payout/refund completion.
3. Other source branches and domain chargeback policy are read-only. This document closes the confirmed typed consumed-refund/linked-adjustment source conflict, not all financial policy TODOs.
