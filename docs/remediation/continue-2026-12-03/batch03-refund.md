# Batch 03 — refund control, safe native subtract, and cash-review boundary

## Scope and ownership

This batch owns the new refund-control domain contract at packages/domain/src/refund-control.ts, the authoritative source at apps/worker/src/refund-control-source.ts, the worker runtime at apps/worker/src/refund-control-runtime.ts, the offline source/runtime fixtures, and authoritative replay admission at packages/db/src/refund-control-replay.ts. It also adds the requested financial-jobs hooks. Root owns the standalone refund_control worker entrypoint/config composition and final adapter profile integration; the current config handoff must not be treated as deployable until that work is complete.

Existing financial-jobs/native-runtime/main/source-attestor/types/index ownership remains root-owned except for the explicitly authorized refund hooks. No real database, network, cash provider, installation, virtualization, full build, dist, or kernel access was used.

## Frozen source and identity contract

freezeRefundControl derives its immutable control snapshot from the original credited payment operation, original payment receipt, original consumer mapping, original native actor, original native contract digest, original namespace, native user, and mapped native key IDs. The caller cannot provide a replacement stopped flag, actor, namespace, native user, key, or contract. assertRefundControlFrozen rejects namespace, owner, original credit, payment, policy/contract, or key changes. New requests freeze once; an already queued or unknown legacy operation is never re-frozen from current policy.

assertRefundOriginalPaymentAvailable requires exactly one allocated original payment and rejects non-final refunds or linked chargebacks for the same original transaction and namespace. This is a concurrency/review hold, not a newly invented gross-limit policy. routeRefundCashConflictToReview preserves forced provider chargeback cash facts and marks related refunds for review/hold rather than deleting, netting, or fabricating cash.

The existing decideRefund path now calls these helpers before reservation and creates the exact existing native_subtract reservation chain. The first-send claim calls assertRefundControlFreshClaim; it rechecks original payment, current hold/risk, frozen original identity, amount, namespace, actor, contract, and idempotency. It does not alter legacy already-sent recovery. recordRefundReclaimReceipt requires an independently bound native_subtract_receipt with original-operation scope, operation ID, intent digest, fence, native identity, amount, actor, namespace, contract, and idempotency.

## Actual native stop/drain source

RefundControlSource has no signer and no registry write. It reads its own authoritative state callback, uses the fixed native read port, resolves the original user session, and inventories every native key page with complete page/total/owner evidence. The user and every key must read inactive. A cache deadline starts only after the last successful disable write; missing or unknown control completion remains unknown. A disabled flag or balance delta is never accepted as inflight drain proof.

The source requires an independent original signed native_inflight_drain registry record bound to refund, control snapshot, original native user, namespace, control digest, inventory digest, cache deadline, watermark, complete coverage, zero remaining inflight work, and drained time. Missing drain capability is REFUND_INFLIGHT_PROVIDER_NOT_READY; absent original subtract capture is REFUND_ORIGINAL_SUBTRACT_NOT_READY.

RefundOriginalSubtractExecutor permanently reserves both operation ID and original actor/idempotency identity before one subtract. It captures an original response only when response identity, role, inactive status, amount contract, and native response provenance match. Returned balance is retained as a response fact; it does not prove the original debit committed. Lost ACK has no capture, becomes unknown, and cannot resubmit. Query recovery is allowed only through an explicitly configured and independently readiness-verified original query endpoint.

The root standalone worker composition must use an explicit refund_control adapter profile with separate credentials and signing/registry source ports. It must bind to the same original consumer environment/instance/epoch, not a different upstream target; process actor and credential identity are separate frozen fields. No bff credential profile, credit fallback, aggregate-only lookup, or approved_by string is a source authority.

## Replay boundary

replayRefundControlProposal accepts only refund_control_evidence with no actor session, operation, input body, and exactly two evidence IDs: stop evidence followed by drain evidence. It independently resolves both source records, checks signature, issuer, method, namespace, expiry, revocation, and payload digests, and persists only verified evidence and the stop reference. It creates no approval, reservation, journal, native operation, or cash.

requireRefundClaimSources and requireRefundOriginalSubtractSource repeat independent registry checks at claim and receipt time. replayRefundSubtractReceipt delegates to the exact financial receipt transition after source admission. An aggregate verified flag alone never authorizes a subtract or drain.

## Focused verification

Final bounded run with Node v24.21.0, one Vitest worker, offline only:

    node node_modules/vitest/vitest.mjs run packages/domain/src/refund-control.test.ts apps/worker/src/refund-control-source.test.ts apps/worker/src/refund-control-runtime.test.ts packages/db/src/refund-control-replay.test.ts packages/domain/src/financial-remediation.test.ts --maxWorkers=1 --minWorkers=1

Result: 5 files passed; 81 tests passed (22 new refund-control cases and 59 existing financial-remediation cases).

The owned source/runtime/replay modules and tests also pass a strict scoped TypeScript noEmit check with zero diagnostics. Cases cover frozen original namespace/key/payment identity, foreign namespace, missing barrier/drain, full disable inventory and cache deadline, independent source reads, permanent one-send fence, balance-only proof rejection, lost-ACK unknown/no second subtract, cross-original non-final refund/chargeback hold, forced cash review, exact native subtract receipt, replay source substitution, and legacy hold/query behavior.

No claim is made here that the standalone root refund_control profile/config is deployed, that a real source DB role or drain endpoint is reachable, or that external cash completion has occurred. Those remain explicit root composition/readiness gates.