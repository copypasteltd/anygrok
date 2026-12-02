# Batch02 — W20 / W23 / W39 verified usage projections

## Scope and public API

Implementation is restricted to [query-projections.ts](<../../../packages/domain/src/query-projections.ts>), the [new finance-backed fixture](<../../../packages/domain/src/fixtures/batch02-usage.ts>), the [36-case regression suite](<../../../packages/domain/src/batch02-usage.test.ts>), and meaningful source-fixture adaptations in [the existing projection suite](<../../../packages/domain/src/projections-remediation.test.ts>). Shared contracts, export service, native facade and finance builders were not edited by this worker. The integrating owner supplies strict runtime schema extensions.

Existing consumer observation fields are retained. New fields:

- `source`: `native_usage | verified_billing | joined`.
- `source_refs`, `proof_refs`: owner-scoped UUID arrays.
- `economic_item_ref`: owner-scoped UUID or null.
- `billed_amount`: Money or null.
- `attempts`: { `attempt_ref`, `outcome`, `started_at`, `completed_at`, `measurement`, `proof_refs` }[]. Outcome is `succeeded | failed | cancelled | timed_out | partial | unknown`; times are nullable.
- Row `attempt_coverage`: `complete | not_complete`. Request-scoped completeness is not window completeness.

Existing debit-receipt fields remain, but every receipt/item/operation/evidence reference is owner-scoped. `request_ref` is also owner-scoped. Existing synthetic source-only rows lacking a native identity retain their observation UUID for compatibility; native and economic rows use `scopedReference`.

Supplier additions: `source`, `source_refs`, `proof_refs`, `attempt_ref` (nullable scoped UUID), `attempt_outcome`, nullable `started_at/completed_at`, `earning_status` (`qualified | pending | excluded | unknown`), nullable `earned_amount`, and `earning_posted`. Existing `earning_ref` is scoped. No buyer request text, buyer IDs, native consumer/account IDs, or source costs are exposed in supplier output.

Summary keeps existing `totals` fields: `measurement_status`, `count`, `source_cost`, `proven_posted_amount`. Reported source Money and proven posted debit Money are distinct, partitioned by currency and scale. No implementation-debug DTO fields were added.

## Verification rules

1. A source usage row is never a debit receipt, regardless of cached posted/execution flags. Raw native actual cost has no verified currency/scale conversion and remains `source_cost: null`; no zero or guessed conversion is inserted.
2. Requests must match the immutable registered original committed debit receipt and identity digest. Held/proven mirrors retain original amount and scoped proof even when usage is absent.
3. Billing item, mirror, economic key, original receipt item, approved historical conversion and Money must agree. Posted status additionally requires the actual posted `consumption_mirror` journal: source mirror, policy, currency/scale, immutable command digest, evidence, balanced amount, actual owner debit plus platform earned-revenue credit. A usage posted flag is not authority.
4. Exact source joining requires owner, request digest, owner-native key, native user, namespace/epoch and occurrence time. Ambiguous source sets remain separate; source costs are not copied once per financial item. Exact native source identities are deduplicated only for source subtotals. Posted totals deduplicate economic items.
5. Consumer execution derives only from immutable verified attempt outcomes when a signed request/debit/revenue basis declares `attempt_coverage: complete` and an exact explicit attempt ID set. Cached complete flags, one known successful attempt, or a late uncovered attempt cannot establish execution. Partial/unknown outcomes remain unknown. A full single failure is failed, independently from a posted debit.
6. Suppliers are limited to their own resource and historical binding epoch. Qualified earnings require the matching attempt, independent eligibility/relationship receipts and actual earning journal; absent evidence is pending/null. An explicitly verified excluded zero is zero, not a substitute for unknown.
7. `complete_for_declared_window` remains false absent independent signed exact-window proof. Known receipts yield `known_items` or `partial`, never completeness merely because some receipts exist. Window attempt coverage is likewise independent of row/request coverage.
8. Existing signed immutable cursor/snapshot bindings remain unchanged. Fresh queries see late receipts; existing snapshot pages, summary and snapshot exports retain frozen content. GET does not mutate finance/business records; only the existing querySnapshots mechanism writes query snapshots.

### Independent window proof input

Evidence kind `usage_window_coverage`, subject equal to consumer ID, immutable verified receipt with expected environment. Payload must match consumer, native instance/epoch, exact `window_start/window_end`, `continuation: null`, empty `gaps`, and `complete_for_declared_window: true`. Explicit `attempt_coverage` / `debit_receipt_coverage` establish their respective window facts. Optional `as_of/source_watermark` are projected. Unsigned scan completion, offset pagination exhaustion and narrower ranges do not qualify.

## Tests and limits

The fixture composes the existing real [revenue fixture builders](<../../../packages/domain/src/fixtures/revenue-outcome.ts>), registered synthetic HMAC evidence, actual funding/debit/attempt/revenue builders, and separately requested/independently decided query-policy approval. It imports no test module. No database, network, browser, dependency installation, virtualization or full build was used.

36 new bounded cases cover: real query approval, missing logs, held debit, exact/ambiguous joins, source identity deduplication, source-only fake flags, forged journal owner/source/currency, changed mirror amount, missing exact attempt set, failed/partial/late attempts, changed cached outcome, foreign buyers/suppliers, stable opaque references, qualified/excluded/pending earnings, independent receipt/window coverage, currency/scale partitions, late receipt snapshots, verified filters, JSONL/CSV content including actual posted consumption, and GET read-only finance invariants.

Existing source fixtures were adapted without weakening guards: cached failure filters explicitly verify unknown/source-only; CSV formula payload moved to an allowed text field with a raw-request privacy assertion; encoded-byte guard uses permitted reason-code payload rather than raw request text.

Completed checks before the final combined compatibility run:

- `node node_modules/vitest/vitest.mjs run packages/domain/src/batch02-usage.test.ts --maxWorkers=1 --minWorkers=1`: **exit 0, 36/36 passed** (2.23s, tests 428ms).
- `node node_modules/typescript/bin/tsc --noEmit --composite false --incremental false --declaration false --declarationMap false -p packages/domain/tsconfig.json --pretty false`: **exit 0**, including final run after source freeze.
- Targeted encoded-byte legacy test: **exit 0**, 1 passed / 42 intentionally skipped.
- Earlier failures were not reported as success: initial native-state fixture used a demo-only bootstrap; next run had one local function/row name collision. Both fixed. Initial noEmit saw local optional-access errors plus concurrent unrelated retention-gate errors; later complete scoped noEmit runs exited 0.

Final combined check: `node node_modules/vitest/vitest.mjs run packages/domain/src/batch02-usage.test.ts packages/domain/src/projections-remediation.test.ts --maxWorkers=1 --minWorkers=1` — **actual exit 0, 79/79 passed across 2 files**, duration 2.55s (36 new cases in 289ms; 43 legacy cases in 528ms). Final domain noEmit also completed **actual exit 0**. This does not assert full-build, database, browser or production-integration coverage.
