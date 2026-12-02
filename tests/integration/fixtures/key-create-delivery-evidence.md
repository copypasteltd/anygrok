# Actual create-to-delivery integration evidence

Recorded 2026-12-03, Asia/Taipei. This bounded follow-up added only the new [integration test](<../key-create-delivery.test.ts>) and [source-alias no-emit checker](<key-create-delivery-typecheck.mjs>); no frozen production source was changed.

## Result

- Final two-case run: **2/2 passed**. Happy path **27.823 seconds**; explicit aborted-response/original-only recovery **42.511 seconds**; Vitest total **75.65 seconds**. Each case keeps its original 60-second limit; one worker.
- Command: `node node_modules/vitest/vitest.mjs run tests/integration/key-create-delivery.test.ts --maxWorkers=1 --minWorkers=1 --testTimeout=60000`.
- Strict source-alias typecheck: **1 root, 599 source files, 0 diagnostics, noEmit**.
- Command: `node tests/integration/fixtures/key-create-delivery-typecheck.mjs`.
- All spawned jobs collected; resources, Fastify, native clients, source executor, server objects, encrypted-store keys and temporary directories close in finally. No network socket was opened. No existing suites were rerun in this follow-up.

## Actual chain exercised

1. Existing synthetic native-Key domain fixture supplies actual policy/approval/evidence state. Identity policy admission uses actual requestApproval/decideApproval and the existing independent fixture authority.
2. Actual NativeKeyCoordinator/facade creates a fresh reference and commits the native_key_claim through actual session admission, normalized store-unit, authoritative replay and VerifierPersistencePort.
3. Public create-source runtime calls actual createNativeKeyCreateServer request handler through an in-memory IncomingMessage/ServerResponse bridge. Authentication, strict endpoint/body parsing and exact source protocol are not reimplemented in the bridge.
4. Actual NativeKeyCreateExecutor owns its NativeSub2ApiClient, delegation, permanent FileKeySecretStore reservation, native POST capture, encrypted secret and FileNativeKeyCreateReceiptStore. Native transport is synthetic HTTPS; exactly one native create POST occurs and it is executor-owned.
5. Real Ed25519 signatures, actual raw native-response SHA-256, exact independent registry ACK and authenticated original lookup feed caller original receipt transition. Registry reauthenticates original signatures on every read instead of trusting aggregate booleans.
6. Actual independent NativeSourceAttestor and source-verifier client perform separate native GET and sign complete readback; native_key_original_receipt then native_key_apply are independently replayed/prepared.
7. Actual executor secret-ready verifies its file metadata and DB/original/readback scope; caller registers ready through typed receipt_ingress.
8. A synthetic already-verified delivery ceremony fixture is installed. Actual AuthService.verifyCsrf + rotateSession is called through Fastify.inject, producing S2 cookie/CSRF/session and revoking S1 with reciprocal continuation links. No WebAuthn authenticator cryptography is claimed by this test.
9. Facade getKey under S2 reports secret_delivery_available true through the actual shared verified-session-continuation proof. Original create intent and ready evidence remain bound to S1.
10. Actual KeySecretDeliveryCoordinator claims using S2 proof; actual executor validates S2 continuation to S1, durably consumes original secret once, signs consumption, and returns plaintext. Exact registry proof plus key_delivery_apply authoritative replay/prepared unit precede successful facade response.
11. Duplicate delivery returns202 without plaintext, does not call source deliver again, and getKey availability becomes false. Happy path completes six typed proposal contexts/prepared units: native_key_claim, native_key_original_receipt, native_key_apply, receipt_ingress, key_delivery_claim, key_delivery_apply. Recovery adds exactly one native_key_hold unit (seven total).
12. Assert no plaintext in business state, registry raw receipts, captured logs or encrypted/signed files; store metadata changes available->consumed. Global fetch is trapped and must remain unused.

## Explicit abort and read-only recovery

The second case uses the same setup and actual source handler, but aborts only the caller source reply immediately after the executor-owned native create POST has been accepted. The memory fetch bridge now listens to the actual request AbortSignal, rejects the caller on abort, and tracks the independent source handler flight without canceling it. It does not sleep or wait for a fifteen-second timeout.

The first response must be202/result_unknown with may_have_sent, no caller original-receipt reference and no adopted native ID. The test then awaits that exact already-running source flight; its permanent file fence, encrypted secret, signed capture and exact registry ACK must complete. Only then does coordinator.reconcilePending query GET /native-keys/original/<UUID>; recovery never calls POST create again. Full independent readback and ready registration must complete before S2 rotation and one-time delivery. Native create POST count remains exactly one. Finally waits for every tracked source flight before closing stores, so no detached after-test capture survives cleanup.

## Limits

This is actual class/server/facade composition over injected native HTTPS and a separately authenticated in-memory receipt registry, not PostgreSQL, deployment TLS, external native traffic, WebAuthn verification, root native-runtime factory or full buildApp route acceptance. AuthService uses real Fastify.inject routes; create/get/delivery invoke the real facade directly. No money, live DB, real network, dependency install, full build/dist, virtualization or browser is involved.

The first two attempts found fixture errors only: executor scope set must omit native.read, and getKey contract requires undefined body rather than an empty object. Corrected only this new test. A later root full-batch run reported create.result_unknown without stage diagnostics; two isolated diagnostic repetitions passed (39.313s and26.774s), and root independently repeated the diagnostic case successfully (26.044s). That earlier whole-batch cause is not established by these passes. Safe test-only stage/HTTP-status/file-readiness/error-code diagnostics remain for any recurrence.

Current source runtime delegates its fifteen-second deadline to fetch AbortSignal; the original memory bridge ignored that signal, so it could not itself prove deadline behavior. The final bridge respects abort, and the new explicitly controlled abort case proves correct unknown retention and original-only recovery without broadening production timeout or relaxing any proof gate. Neither the happy test nor the recovery case silently retries failed creates. No production defect is claimed or production file changed. This complements, not replaces, root full-suite and real PostgreSQL/network release acceptance.
