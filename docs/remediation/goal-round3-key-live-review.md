# Round 3 bounded Key live review

Status: complete; read-only source review; one concrete source-level finding.
Reviewed: 2026-12-02; final evidence refreshed at 2026-12-02T14:14:52.666Z.
No source/test changes, commands, builds, network, databases, installations, or virtualization were used. This reviewer did not execute a reproducer. Parent-reported passing coordinator/factory/HTTP-route tests are not independently rerun evidence.

## Finding K3-1 — Authorization check precedes another awaited dispatch reservation

Priority: P2. Confidence: high from exact source; executable validation outstanding.

### Evidence

- [Coordinator:30–33](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.ts#L30-L33>) runs `nativeKeyDispatchPlan` against a state snapshot, then invokes `updateKey`/`revokeKey`.
- [Runtime:25](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L25>) supplies the transport reservation as a separate `store.transaction`. The callback examines duplicate/conflict records only; it does not recheck requesting session, consumer barrier/mapping, key revision, policy, or first-send age.
- [Transport:84–96](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts#L84-L96>) awaits `dispatchStore.reserve(...)` and then calls `#send` whenever it returns `reserved`. There is no authorization/closed/expiry check after that await.
- [Store:212–240](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L212-L240>) loads a new snapshot for the reservation transaction. A revocation committed before this transaction is therefore visible but ignored by its callback.

### Deterministic reproduction recipe (not executed)

Use the actual runtime fixture with valid signed policy, source, session proof, and step-up. Defer only the `native-dispatch` reservation transaction, after the typed claim and coordinator dispatch-plan check have completed.

1. Submit a valid `updateKey` and let its typed claim commit.
2. Let the coordinator dispatch-plan check succeed; pause just before the runtime reservation transaction starts.
3. Commit revocation of the originating BFF session, or set its consumer barrier to true.
4. Resume the reservation transaction. It loads the changed state but returns `reserved`, since its only checks concern idempotency.
5. The transport sends the native PUT with the already captured delegated native session.

Expected: zero native PUTs once the reservation observes revoked authority. Actual source path: one PUT. A later failed apply/readback preserves uncertainty but cannot undo the native mutation. This is a specific post-check database await, not a claim that revocations can retroactively cancel requests already sent.

Related closure effect: if `runtime.close()` occurs while that reservation is pending, the transport continuation still retains its captured access token and reaches `#send`; closing the client clears stored state but does not invalidate that continuation.

### Minimal fix

Make the durable reservation the Key send-authorization linearization point: for typed Key writes call `nativeKeyDispatchPlan` against that transaction’s current state before inserting the permanent reservation, and match its operation/actor/fixed plan to the request. Recheck closure and manifest expiry after the await, before fetch; use a closed generation/cancellation guard so already pending continuations cannot send. Failed admission must leave the original operation held, never authorize redispatch.

The existing [immediate-after-claim revocation test:43](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.test.ts#L43>) covers an earlier window, not the delayed-reservation schedule above.

## Other boundaries examined

No second high-confidence finding was selected. Source inspection supports the following narrow observations:

- [HTTP route:76–77](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L76-L77>) forwards real cookie/CSRF/origin proof through [facade:203](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L203>) to the typed claim.
- The authoritative mutation branch precedes legacy recovery. [Recovery/reconciler:449–458](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L449-L458>) avoids inline legacy recovery under authoritative mode.
- [Coordinator:29,42](<D:/dev/copypaste/anygrok/apps/api/src/native-key-coordinator.ts#L29>) returns duplicate claims without sending and pending reconciliation only reads/applies.
- Creation, rotation, and secret delivery remain release-held; they are not findings.
- [Runtime:38–41](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L38-L41>) requires paired config, prepared-unit availability, relevant scopes, exact groups/profiles, and matching credential version for mutation.
- [Attestor:37–43,61–62](<D:/dev/copypaste/anygrok/apps/worker/src/native-source-attestor.ts#L37-L43>) supplies an independent registry lookup for Key authority rather than snapshot evidence fallback.
- [Evidence runtime:149–182](<D:/dev/copypaste/anygrok/apps/api/src/native-key-evidence-runtime.ts#L149-L182>) rejects Key signing-private-key env names and accepts Ed25519 public-only configured authority material.
- [Policy bootstrap:104–136](<D:/dev/copypaste/anygrok/packages/db/src/native-key-policy-config.ts#L104-L136>) checks independent registry proof and aggregate receipt agreement.
- Normal shutdown calls the facade/coordinator/client/secret cleanup chain. K3-1 concerns in-flight work, not omitted normal cleanup.

## Limits

Source-only bounded review of the requested modules and immediate callees needed to substantiate the dispatch path. No claim of full-repository coverage, deployed configuration correctness, or executed PostgreSQL/race reproduction. Missing creation support and real-PG deployment validation were explicitly excluded from new findings.
