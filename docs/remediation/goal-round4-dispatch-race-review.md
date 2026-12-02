# K3-1 dispatch race verification

Assessment: the pre-fix authorization TOCTOU (CWE-367/CWE-863) is supported for an initially valid Key request whose BFF session is revoked or consumer becomes held after coordinator admission but before durable reservation loads current state. Retain the prior P2 scope. Shutdown and manifest expiry are supporting operational admission cases, not additional authorization findings. No new bugs were selected.

This bounded delegated review covers dataflow, control flow, synchronization and adversarial input assumptions. The parent owns PoC/regression execution and final six-gate verdict. Only this report and its [JSON companion](<D:/dev/copypaste/anygrok/docs/remediation/goal-round4-dispatch-race-review.json>) were written. No source/test edits, test/build runs, DB access, network, installation, browser or virtualization were used.

## Exact pre-fix evidence

The [prior review](<D:/dev/copypaste/anygrok/docs/remediation/goal-round3-key-live-review.md>) documents the historical reservation callback's idempotency-only checks. The supplied [root-run before report](<D:/dev/copypaste/anygrok/docs/remediation/goal-round4-dispatch-race-before.json>) records **18 total, 4 failed, 14 pending/skipped, 0 passed, success false**. File revision: `26dca36382ba09384e1748ac54be4ec79267f9da31d83a530762366bf295170c`.

| Delayed case | Category | Expected factory-bff PUTs | Actual | Report duration (ms) |
|---|---|---:|---:|---:|
| session-revoked | Authorization | 0 | 1 | 274.0813000000053 |
| consumer-held | Authorization | 0 | 1 | 163.8246999999974 |
| runtime-closed | Operational shutdown | 0 | 1 | 104.09269999999378 |
| manifest-expired | Operational lifetime | 0 | 1 | 105.78979999999865 |

All failures name `/api/v1/keys/88` and report “to have a length of +0 but got 1.” Each [delayed case](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.test.ts#L59>) fails at the PUT-count assertion. Its later unchanged-native-name assertion and terminal local status are not proven by that artifact. The fixture fetch implementation mutates its native model on a permitted PUT; this is not a real deployed network mutation.

The [root-run after report](<D:/dev/copypaste/anygrok/docs/remediation/goal-round4-dispatch-race-after.json>) was also read and parsed: **18 total, 18 passed, 0 failed, 0 pending, success true**. Revision: `636c89f906854b6f53c1a5a5454eeb9e00d90d35951aafa6d93aa0c368480ff1`. No test was rerun by this reviewer. The root reports seven adapter cancellation cases and existing client tests in progress; this report does not claim their completion.

## Dataflow and reachable schedule

The [HTTP route](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L76>) forwards cookie/CSRF/Origin proof. The [coordinator](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.ts#L25>) checks proof and policy/source availability, resolves a delegated native session, commits the authoritative typed claim, reads a snapshot and calls `nativeKeyDispatchPlan`. It then calls the native mutation client, which awaits a separate durable reservation before fetch.

The [domain session/mapping checks](<D:/dev/copypaste/anygrok/packages/domain/src/native-key-transitions.ts#L73>) require a live unrevoked session, active user/permission, ready mapped consumer and no barrier. [Dispatch admission](<D:/dev/copypaste/anygrok/packages/domain/src/native-key-transitions.ts#L198>) additionally checks immutable intent/plan/policy, ownership/mapping, key revision/no successor, running revision 1 and first-send age at most 30,000 ms. Historical execution checked these before the later reservation await.

The test uses the actual runtime factory and configured signed fixture authorities. Its [serialized hook](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.test.ts#L29>) runs on the non-proposal reservation after a running typed Key claim exists, immediately before current state is cloned. It changes the session or consumer row before that reservation snapshot, so it targets the claimed post-check window rather than bypassing the claim.

The concrete sequence is:

1. A valid request passes cookie/CSRF/Origin, step-up, typed claim and coordinator dispatch admission.
2. A legitimate authority writer commits session revocation or a consumer barrier after that snapshot, before reservation's initial load.
3. Reservation loads the changed state. The historical callback ignores the authority fields, records permanent idempotency and returns reserved.
4. Transport resumes with its captured delegated native session and invokes the native PUT.
5. Readback/apply can reject current authority and retain result-unknown, after the request has already been issued.

Required ordering: `t_check < t_authority_commit < t_reservation_load <= t_reservation_commit < t_fetch`. This is an async queue/database scheduling window; no production duration or attacker widening primitive was measured. The manifest test's `advance(1200)` advances 1200 seconds to the manifest deadline, which does not measure the authorization window.

The hook directly changes trusted fixture state. It models the result of a legitimate committed authority change; it neither proves a real PostgreSQL revocation transaction nor gives the attacker row-write access. Legitimate writers include [identity recovery](<D:/dev/copypaste/anygrok/apps/api/src/identity-service.ts#L169>) through the [session revoker](<D:/dev/copypaste/anygrok/apps/api/src/auth-lifecycle.ts#L43>), and a checked [risk restriction](<D:/dev/copypaste/anygrok/packages/domain/src/risk-service.ts#L20>) that can set a consumer barrier. Their trusted decisions/evidence are outside attacker control.

## Synchronization and secondary controls

The [FIFO SerialQueue](<D:/dev/copypaste/anygrok/packages/db/src/serial.ts#L15>) serializes individual store calls, not the whole coordinator-read/reserve/fetch chain. A writer already queued between distinct calls can precede reservation; an independent PostgresStore/connection can also commit first. A same-store writer queued behind an already queued reservation cannot overtake it.

Non-demo [PostgresStore](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L212>) loads the initial snapshot and invokes the callback exactly once, then [locks and compares revision/digest](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L233>) before commit. A cross-connection change after the initial load can cause CAS rejection and zero PUT. A revocation committed before that load is already part of both previous/draft snapshots, so CAS cannot reject merely because coordinator authority was stale. No callback retry or fetch inside a transaction is required. Actual PostgreSQL concurrency was source-reviewed, not executed.

Typed claim/CAS and independent sourceproof prevent forged claims and false terminal success. They do not keep earlier authority current across a separate await. [Apply](<D:/dev/copypaste/anygrok/packages/domain/src/native-key-transitions.ts#L363>) re-enters current authority checks, but [completion follows mutation](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.ts#L35>). An apply rejection cannot prevent or undo a PUT already sent. Permanent idempotency, local fingerprints and the duplicate-claim path bound this operation to one send and query-only recovery.

## Attacker control and bounded impact

The requester controls an initially valid authenticated update for their own mapped Key, permitted body/target, valid request metadata and submission timing. They do not control trusted policy/evidence/revocation rows, risk decisions, signatures, prepared authority, the fixture hook/store schedule, native privileged credentials or another user's mapping. Invalid initial authority is not the demonstrated path.

Impact is **one otherwise prohibited native update under previously valid delegated authority** when legitimate revocation or a barrier becomes effective in the interval. The delegated native session must still be accepted; an independent effective native revocation/stop could prevent the deployed effect. No unauthenticated access, remote privilege escalation, cross-owner write, forged policy or automatic resend is established. Shutdown and manifest expiry alone are operational and do not independently pass the real-security-impact gate as authorization bugs.

## Negative controls and gate caveats

The following source controls were inspected. Coordinator controls were skipped in the before artifact and passed as part of the root's 18/18 after artifact. The domain test was inspected only.

| Source | Control |
|---|---|
| [Missing/wrong proof](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.test.ts#L44>) | Invalid initial session proof cannot dispatch. |
| [Source/verifier unavailable](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.test.ts#L45>) | Failed earlier claim/source admission prevents a write. |
| [Earlier revocation](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.test.ts#L46>) | Revocation before coordinator admission yields zero PUT; a distinct earlier window. |
| [Duplicate replay](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.test.ts#L43>) | Original operation returned without resend. |
| [HTTP proof](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.test.ts#L57>) | Missing CSRF or wrong Origin rejected. |
| [Apply drift](<D:/dev/copypaste/anygrok/packages/domain/src/native-key-transitions.test.ts#L331>) | Session/barrier/policy/revision drift rejects local apply, after dispatch. |

Process: delegated verification complete; parent owns workflow closure. Reachability: legitimate before-load authority change supported, with fixture execution and production source rather than real-PG race evidence. Real impact: bounded authorization violation for session/barrier only. PoC validation: before proves a native PUT was observed; after proves caller cases pass in the synthetic fixture, not deployed effects. Math bounds: the ordering is feasible and permanent idempotency limits one send; no overflow claim applies. Environment: FIFO/CAS prevent other schedules but not before-load change; remote rejection can prevent a deployed mutation. The parent should preserve these limits in the final gate verdict.

## Current fix observed

The [runtime reservation](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L26>) now calls `nativeKeyDispatchPlan` on its current transaction snapshot before insertion, checks closure/capability lifetime and matches operation/actor/idempotency/runtime identity. [Transport](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts#L99>) checks close/generation/expiry after the reservation await, with a close/expiry check again at entry to send. These checks align with the requested fix; caller regression evidence is the root-run after artifact above.

Authorization linearizes at reservation. This review makes no promise to cancel a request after that boundary or retroactively cancel one already sent. The root owns outstanding adapter regression evidence and final disposition.
