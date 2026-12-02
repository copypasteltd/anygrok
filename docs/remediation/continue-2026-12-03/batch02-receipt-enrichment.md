# Batch02 — receipt enrichment and pending revenue completion

## Bounded ownership and contract

This slice changes only proof-enrichment branches in [revenue.ts](<../../../packages/domain/src/revenue.ts>), adds [15 focused tests](<../../../packages/domain/src/receipt-enrichment.test.ts>), an [independently signed original-source fixture](<../../../packages/domain/src/fixtures/receipt-enrichment.ts>), and a [strict source-alias noEmit configuration](<../../../packages/domain/src/fixtures/receipt-enrichment.tsconfig.json>). No financial-jobs, DB mapper/schema, receipt recovery, or other builder implementation was edited.

Public signatures are unchanged: `recordDebitReceipt(state, deps, logicalRequestId, evidenceId)` and `buildRevenue(state, deps, logicalRequestId, evidenceId)`. No new native fact kind or caller-verified flag was introduced. These are original service-registered synthetic receipts, not real native/payment/DB acceptance evidence.

## Debit receipt merge behavior

- Authenticate every arriving `native_debit_receipt` with the current financial evidence guard and native envelope instance/epoch scope.
- Require exact logical identity: consumer, key, request, pricing version, occurrence time, policy, native debit reference, native instance and epoch. Stored identity fields and the original digest must agree.
- For an existing request, the economic billing-item key set must match. For each item, original `fact_digest` and all core fields (request, consumer, economic key, item reference, raw native amount, converted Money, policy, occurrence) must match. This is proof-only enrichment, not an implicit protocol for adding new billing items.
- Append the arriving evidence ID to request/mirror/billingItem `evidence_ids`, deduplicated and in original-first order. A posted mirror no longer skips enrichment. The first original source remains the first element for existing normalized mapper behavior.
- Do not rewrite posted journals, amounts, core digests, allocations, funding lot state, mapping/counter/coverage reference fields, or their financial effects. A conflict anywhere in a multi-item receipt rolls back the whole business transition through `financialAtomic`.
- Request `metering_status` and `attempt_coverage` change only when a newly received independent original receipt explicitly supplies a valid enum. Missing fields preserve the existing value. Replaying an already-recorded old unknown receipt cannot downgrade a later completed fact.
- `metering_status` allows complete/partial/estimated/unknown/conflicting; request `attempt_coverage` allows complete/partial/unknown/not_complete. Neither update creates independent window coverage, guesses a complete attempt set, or copies a caller `complete_for_declared_window` field.

## Pending earning completion

Only an existing `evidence_pending` earning with both `raw_calculation=null` and `amount=null`, no journal and no settlement may be completed. All original successful-attempt/metering/eligibility/related-party checks remain in force. Immutable earning identity, historical beneficiary, policy, sharing ratio and per-attempt weight must match.

The earning ID remains unchanged. `revenue_basis_evidence_id` identifies the exact currently adopted basis; newly created/resolved pending rows take the new basis ID while already computed rows remain unchanged. Old proof IDs stay in original order; new basis, original attempt, independent metering, eligibility/related-party and newly enriched mirror proofs are appended without duplicates. Old pending metadata is retained. A genuine change increments the prior revision by one; replaying the same basis without changed facts leaves revision and all state unchanged. New pending proof alone may append evidence and increment revision while the amount remains null. Completion can produce at most the one normal earning journal for the original business key.

A basis lacking explicit per-item deductions is not frozen as a final financial basis. A persisted legacy premature freeze may change only if every earning for the request remains evidence_pending with raw/amount null and no journal/settlement. Any computed or excluded row keeps the original conflict guard. Already computed/posted eligible or excluded-zero rows are returned unchanged, not rewritten just to append a newer basis. Corrections still require their existing separate adjustment path. The original consumed-refund/reversal net-basis, frozen-reversal and cumulative upper-bound calculations are untouched.

No replacement/upgrade semantics were added to immutable `recordAttemptReceipt`: the focused completion path consumes already authenticated attempt/metering facts plus a later sufficient basis. Receipt-before-request recovery and changes to an originally missing/unknown immutable attempt remain outside this slice.

## Focused evidence

The new fixture stores signed canonical originals independently of mutable aggregate state. It uses real domain funding/payment/credit/debit/earning/refund builders and independent dual approval for consumed refunds. No existing test module is imported.

15 focused cases cover:

1. New debit proof is appended to request, posted mirror and billing item without changing historical economics.
2. Same proof and older original proof replays are idempotent, preserve the first original, and do not downgrade newer coverage facts.
3. Missing per-request coverage remains unknown and explicit per-request complete never fabricates a window-coverage fact.
4–5. Expired and revoked supplementary proofs reject without appending references.
6. Changed amount or logical identity conflicts atomically.
7. A conflicting later billing item rolls back earlier matching-item proof appends too.
8. Renamed billing item cannot evade the same-economic-core requirement.
9. Pending completion preserves earning ID and all old/new exact refs, increments revision, and produces one consumption/one earning journal.
10. Same pending basis replay does not increment revision.
11. New pending-only proof appends with revision increment; later complete basis resolves without a second earning.
12. Posted eligible and excluded-zero rows remain immutable during later debit proof enrichment.
13. Pending immutable-field conflict rolls back completion and preserves old proofs.
14. A legacy prematurely frozen basis with missing deductions can complete from a new independently signed basis while all earnings remain unresolved; active basis ID, old evidence, earning ID and revision are exact. Once computed, changing deductions conflicts atomically.
15. Real consumed-refund transitions preserve original earning 3 plus adjustment -1, late completion 2 on remaining paid basis 4, and excluded-zero semantics.

## Validation commands and limits

```sh
node node_modules/vitest/vitest.mjs run packages/domain/src/receipt-enrichment.test.ts packages/domain/src/revenue-outcome.test.ts packages/domain/src/financial-remediation.test.ts packages/db/tests/refund-revenue-interaction.test.ts --maxWorkers=1 --minWorkers=1
```

Collected job `bash-6acf72996fee4966`, exit 0: **156/156 passed across 4 files** (new 14, revenue outcome 74, original financial remediation 59, refund interaction 9), 30.91s at 2026-12-03 04:55:05 Asia/Taipei. This combined run preceded the final two-line old-proof replay guard and strengthened assertion inside the same focused case.

```sh
node node_modules/vitest/vitest.mjs run packages/domain/src/receipt-enrichment.test.ts --maxWorkers=1 --minWorkers=1
node node_modules/typescript/bin/tsc --project packages/domain/src/fixtures/receipt-enrichment.tsconfig.json --pretty false
```

Final replay-guard focused test job: `bash-9bf4a830c51047e3`. Final strict source-alias noEmit job: `bash-ab364dc02f0b4ba9`. Results are collected in the final status below.

An initial strict typecheck correctly reported a test reference to nonexistent `state.usageCoverage`; the assertion was repaired to check actual independent `usage_window_coverage` evidence. The next source-alias check (`bash-3e7aa688eea64f43`) completed exit 0. No production guard was loosened.

No full suite, full build, shared dist/declaration/build-info output, installation, real DB, native/upstream/payment network, cash operation, Docker, WSL or other virtualization was used. Source review was bounded to the selected branches and final owned files; the repository baseline is untracked, so an empty tracked diff is not treated as review evidence.

## Final status

Replay-guard checkpoint: **14/14 PASS**, 1 file, 1.43s at 2026-12-03 04:56:21 Asia/Taipei; managed job `bash-9bf4a830c51047e3` collected exit 0. An active-basis checkpoint also passed 14/14 (`bash-c0d16735405147a4`), but concurrent duplicate insertion of the same active-basis property caused a strict TS1117; the duplicate was removed in coordination with root and the next strict check (`bash-2def457cd70740f0`) completed exit 0. No alternate field alias remains.

Final **15/15 PASS**, one file, one worker, 9.47s at 2026-12-03 05:00:00 Asia/Taipei; managed test job `bash-d27d985dc5234bfa` collected exit 0. Final strict source-alias noEmit job `bash-7442800efa394896` collected exit 0 with no diagnostics. All jobs from this slice have been collected/completed.

Final source SHA-256 snapshot:

| Owned artifact | SHA-256 |
|---|---|
| [revenue.ts](<../../../packages/domain/src/revenue.ts>) | `88a68715c86fdadee3bf84aad787557505bd523d90c5bf7c575486c04d333937` |
| [receipt-enrichment.test.ts](<../../../packages/domain/src/receipt-enrichment.test.ts>) | `f87aa7d5c6a859f1a13d78b6bd9fe2b49e5982d6aa807ec663a258cb392224ea` |
| [receipt-enrichment.ts](<../../../packages/domain/src/fixtures/receipt-enrichment.ts>) | `785a6637e081c75c01736109a7065916b3fd7743dad47ca4e21072b6981d9a0b` |
| [receipt-enrichment.tsconfig.json](<../../../packages/domain/src/fixtures/receipt-enrichment.tsconfig.json>) | `9899b721ae0afc8a55c27edd80f1607e6ba60125ac24d7d44b537019ebe311be` |

Root integration: pending earning evidence arrays preserve older basis references before new basis refs. `revenue_basis_evidence_id` is now the exact active basis field coordinated with root; the DB/query owners select it first with legacy-first-reference fallback only for old rows without this field. Both newly complete coverage and missing-deduction completion are covered. This slice did not edit DB/query source selection. Debit mirror original-first evidence order intentionally remains unchanged.
