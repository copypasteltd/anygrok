# Batch 02 — dependency-aware original receipt recovery

Completed 2026-12-03 (Asia/Taipei). Source frozen after 24 bounded cases; no test expansion beyond this batch.

## Owned scope

- [trusted-receipt.ts](<../../../packages/domain/src/trusted-receipt.ts>) — shared namespace identity import/re-export, exact original verification, stable held replay and case history.
- [receipt-recovery.ts](<../../../packages/domain/src/receipt-recovery.ts>) — pure deterministic dependency digest, bounded held selector, original-event replay entry point.
- [receipt-recovery.test.ts](<../../../packages/domain/src/receipt-recovery.test.ts>) — 24 offline recovery cases.
- [receipt-recovery fixture](<../../../packages/domain/src/fixtures/receipt-recovery.ts>) — invokes the actual [revenue-outcome fixture](<../../../packages/domain/src/fixtures/revenue-outcome.ts>) funding/debit/attempt/basis builders, snapshots before arrival, then delivers independently signed synthetic originals in reverse order. No test module imports.
- [scoped strict source config](<../../../packages/domain/src/fixtures/receipt-recovery.tsconfig.json>) — explicit source aliases, strict inherited settings, noEmit, no incremental/composite output.

No edits by this owner to [revenue.ts](<../../../packages/domain/src/revenue.ts>), [domain index](<../../../packages/domain/src/index.ts>), DB, API, runtime scheduling, or persistent schema. Shared [receipt-identity.ts](<../../../packages/domain/src/receipt-identity.ts>) is root-owned.

## Exact public interfaces

```ts
interface HeldReceiptScope {
  authorityId: string;
  environment: string;
  instance?: string;
  epoch?: string;
  subjectId?: string;
  kind?: string;
}
interface IndependentlyResolvedReceipt {
  evidence: EvidenceInput;
  eventId: string;
  rawDigest: string;
}
listHeldReceiptKeys(
  state: PlatformState, scope: HeldReceiptScope, limit = 25
): string[];
replayHeldReceipt(
  state: PlatformState, deps: EngineDependencies, inboxKey: string,
  independentlyResolvedEvidence: IndependentlyResolvedReceipt,
  authority: EvidenceAuthority
): TrustedReceiptResult;
receiptDependencyDigest(
  state: PlatformState, receipt: EvidenceInput, ownEvidenceId?: string
): string;
```

The held selector returns sorted keys only, never evidence or permission to release funds. `limit` must be an integer from 1 through 100 (default 25). Namespace omission means exact legacy null/null, not all instances. Instance and epoch must both be supplied or both omitted. The selector is pure and does not allocate IDs or call a verifier.

The internal optional fourth argument of `applyTrustedReceiptTransition` binds recovery to a caller-selected original inbox key; it accepts only the computed full namespace key or its exact namespace-checked legacy key. It is not a force or after-state argument.

## Verification and no-loop guarantees

1. Every new inbox identity uses shared `receiptInboxKey(issuer, environment, eventId, receipt.instance, receipt.epoch)`. The legacy omitted-namespace identity remains unchanged. Legacy key fallback is allowed only when the referenced original evidence has **exactly** the same instance/epoch as the independently resolved receipt; it cannot consume another namespace's old row.
2. Replay checks the exact saved event ID, raw digest, issuer, receipt ID, target, immutable complete receipt digest, original stored payload/envelope, source reference and native namespace. Mutation of cached evidence with an unchanged old digest fails closed.
3. `registerEvidence` runs against an isolated clone on every delivery, including unchanged held and accepted duplicates. Its current independent `authority.verify` must succeed; expired/revoked originals or namespace mismatches cannot use an aggregate verified/accepted flag as authentication. This module cannot turn an HTTP boolean or arbitrary state into a verifier.
4. A held event retries its business transition only after its deterministic relevant dependency digest changes. Unchanged replay returns the same receipt/result, allocates zero IDs, creates no additional reconciliation case, and appends no history. An already accepted event remains deduplicated even after relevant dependencies change.
5. The dependency closure includes relevant logical request, mirrors/items, attempts, historical bindings, funds/allocations, operation/payment/refund scope, policy/config/approvals and referenced/subject-scoped evidence. Missing referenced proof is represented, so arrival changes the digest. The original receipt's own evidence record is excluded. Inbox/cases/audit/outbox and row bookkeeping metadata are excluded. Nested immutable signed payload fields are **not** stripped.
6. The persisted dependency digest is taken **after** the completed attempt. Safe pending earning/mirror state therefore cannot immediately schedule itself again. Exceptions discard the attempted business draft while retaining independently registered evidence and the receipt review case.
7. A basis is held when the actual builder returns zero rows, any null amount, or any null raw calculation. Existing evidence-pending rows remain readable; there is no false accepted result merely because the builder returned normally. A debit whose allocation is still held also keeps its signed inbox held.
8. Each original inbox event has a stable receipt case business key. Genuine retries reuse that case, retain prior reason codes and append distinct dependency/reason history; later success resolves that receipt-owned case without deleting history or resolving unrelated financial holds.

### Historical baseline limitation

Older held inbox rows without `dependency_digest` cannot prove that a dependency changed. Their first independently authenticated recovery establishes a baseline **without applying business effects or allocating IDs**. They become eligible only after a later relevant dependency change. No force flag or guessed prior digest is provided. Persist the baseline aggregate update transactionally, but do not report it as a completed financial effect.

## Concrete bounded evidence

All 24 cases use local synthetic receipts and a real receipt-byte HMAC verifier. Main outcomes:

| Scenario | Verified result |
|---|---|
| Attempt before original debit | Held; no logical request/attempt invention |
| Eight unchanged held replays | Same result/state, zero new IDs/cases, eight current verifier calls |
| Inbox/case/audit/self metadata and unrelated scoped facts change | No retry eligibility |
| Relevant request/mirror/attempt/funds/evidence changes | Dependency digest changes; row revision/verification timestamps alone do not |
| Original debit then attempt replay | Same original receipt ID accepted; one debit journal |
| Original referenced metering arrives later | Previously held original attempt replays successfully |
| Basis → attempt → debit → metering/support → original attempt → original basis | Payable `3` from actual paid debit `6`, sharing `0.5`; one consumption journal, one earning journal, one earning |
| Unknown outcome with complete coverage | Held basis, null earning amount/raw calculation, zero payable, no self-loop |
| Independent eligibility proof arrives later | Original held basis becomes accepted; one earning journal |
| Current verifier false, original revoked/expired, changed raw/event/target/evidence/payload/source | Rejected; no financial effects |
| Accepted duplicate after dependency change | Still deduplicated; no new journal or IDs |
| Same event/source in A/1, A/2, B/1 and legacy namespace | Four independent inbox identities; half namespace rejected |
| Legacy held inbox | Exact namespace readback; no-effect baseline; later genuine dependency change replays original key |
| Held debit then genuine paid funding arrives | Same mirror recovers, one allocation and one consumption journal; ledger invariant holds |

## Exact commands and results

Node version: `v24.21.0`. Final checks completed foreground, exit `0`; no jobs were promoted or left running by this owner.

```sh
node node_modules/vitest/vitest.mjs run packages/domain/src/receipt-recovery.test.ts --maxWorkers=1 --minWorkers=1
```

Final run 2026-12-03 04:05:49 Asia/Taipei: **1 file, 24/24 passed**, tests 236 ms, total 1.53 s.

```sh
node node_modules/typescript/bin/tsc --project packages/domain/src/fixtures/receipt-recovery.tsconfig.json --pretty false
```

Final strict source-alias noEmit check: **exit 0**, no diagnostics. The scoped config includes the owned transition/recovery sources, test and fixtures, follows actual relative source imports, and has `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `useUnknownInCatchVariables` inherited from the root base.

An earlier domain-project noEmit check also completed exit 0:

```sh
node node_modules/typescript/bin/tsc --noEmit --incremental false --composite false -p packages/domain/tsconfig.json --pretty false
```

## Boundaries and limits

- Dependency digest and selector identify **when** to retry, not **what is true**. The caller/verifier must independently authenticate any newly registered evidence; DB source validation and exact original-byte lookup are root-owned. Existing financial builders re-check evidence scope/time/revocation and financial prerequisites. A wrong proof cannot release funds merely because it changes a digest.
- Runtime/API must resolve one original event independently and commit one replay per transaction with the root-owned `receipt_replay` proposal path. This module has no scheduler, DB lookup, arbitrary after-state, or multi-event transaction loop.
- Raw conflicts are rejected without overwriting original facts. Persistent raw quarantine, source request validation, ID port and schema are root-owned.
- No financial economics, contribution weights, rates, journals, correction guards or money-release policies were changed here. Existing deduplicating builders remain the only source of financial effects.
- These are bounded domain tests, not a proof of production native/provider capabilities or DB atomicity. Missing original facts stay held. Historical no-baseline rows need the explicit baseline behavior above.
- No full build, generated dist, installation, network/upstream traffic, real DB, Docker, WSL, virtualization, or browser was used. Every command completed and its exit status was collected.
