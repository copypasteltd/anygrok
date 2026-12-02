# Batch02 W54 — structured audit and authenticated denial replay

## Ownership and integration

The domain implementation is in [audit-service](../../../packages/domain/src/audit-service.ts), [Context](../../../packages/domain/src/context.ts), and [Engine](../../../packages/domain/src/engine.ts). Domain behavior is frozen after 21 focused tests, including four actual-engine reused-create target regressions; the affected domain/risk/financial and authenticated denial suites passed. No database relational, PostgreSQL, API app, exception-filter, or shared-verifier entrypoint edits were made by this worker; those remain root-owned.

New authorized integration modules:

- [persistDeniedCommandAudit](../../../apps/api/src/denied-audit.ts) opens an audit-only transaction **after** the original throwing business transaction settled and rolled back. Its exact API is persistDeniedCommandAudit(store, deps, { actor, operationId, input, sessionProof, error }): Promise<boolean>.
- [replayDeniedAudit](../../../packages/db/src/denied-audit-replay.ts) is the independent verifier transition. Its exact API is replayDeniedAudit(before, after, deps, proposal, actor, verifierNow): void. The root must verify the actual signed session admission before calling it.
- [assertDeniedAuditReplayInput](../../../packages/db/src/denied-audit-replay.ts) must run at verifier proposal ingress **before persistProposal**, not just after a secret-bearing proposal has already been stored.

The only new proposal metadata is deniedAuditMetadata: { expectedCode }. No arbitrary event, business after-state, actor roles, or client assertion of authorization is accepted.

## Immutable facts, business digests, and separate chain

The command takes a read-only, mutation-begin snapshot of relevant target rows. It stores only digests and ID membership, not a whole-aggregate snapshot or target plaintext. before_digest and after_digest hash the actual target object; previous_event_digest and event_digest separately link immutable audit events. The previous audit digest is never reused as business-before evidence. Bulk session revocation hashes its actual per-user session collection instead of an unchanged user.

Current stored user roles are captured, not asserted request roles. Missing/unknown actors are anonymous; native/demo worker outcomes have explicit service identities. All retained v2 events and predecessor links are verified before append, and event metadata is detached and recursively frozen.

Only safe structured reason/reference/digest fields enter facts. Free-form comments are omitted entirely. Secret headers, token/cookie/password/authorization-code fields, full client payloads, and arbitrary extra objects are never copied. Native outcome audit records preserve held/unknown or definitively-not-applied truth and never confirm cash or create a journal.

## Denied transaction and proof boundary

Engine.execute attaches immutable Symbol-backed safe denial intent, and throws. A throwing store transaction persists **neither** the attempted business draft nor an audit event. The API helper requires that real domain intent plus a genuine live session:

1. HMAC the supplied cookie token with the configured server session key and resolve that exact stored session.
2. Require the actor/session/user/audience binding, live expiry/idle state, unrevoked user/session, exact CSRF, exact approved origin, and current personnel grant for ops.
3. Persist only a bounded typed replay input; unknown/free-text/nested/secret body fields cause false/no persistence. Missing proof or policy also returns false. The original API error remains unchanged when audit persistence fails.
4. Independently re-execute the denied original command in a discarded clone and require the exact expected PlatformError code. Only the resulting audit append is committed; failed draft IDs are captured for deterministic replay, but grants, idempotency reservations, business state and journals are not committed.
5. The independent verifier first verifies real admission, replays on a clone at verifier-now using its own complete shadow ID sequence, then replays on another before-state clone at proposal-time using the real sequence. It copies only audit into after. Changed reason, current-time denial, sequence, unsafe input, stale session, or pre-mutated after-state fails closed.

An expired grant/evidence reference can be the reason for a denial. The audit_denied admission path must still verify session proof/signature, but must not require that the rejected business grant itself be valid. The cloned original command proves the denial; the denial event is not a new business authorization.

## Evidence and commands

No virtualization, install, browser, network, full build, or dist emission was used. All Vitest runs use one worker.

- Domain affected run: audit 16 + domain 58 + risk 14 + financial 59 = 147 passed, exit 0. An additional bulk-session regression makes the focused audit suite 17 passed, exit 0.
- API helper [regressions](../../../apps/api/src/denied-audit.test.ts): 7 passed, exit 0; actual rollback + separate helper transaction, cookie/CSRF/origin/revocation, safe proposal input, failure preservation, and untouched step-up/business state.
- Independent verifier [regressions](../../../packages/db/src/denied-audit-replay.test.ts): 6 passed using real Ed25519 session admission, including the actual root replayAuthoritativeProposal switch, verifier-now shadow and deterministic proposal-time ID sequence.
- Initial combined focused run: domain 17 + API 7 + verifier 6 = 30 passed / 3 files, exit 0.
- Final bounded run after reused-target remediation: audit 21 + API 7 + verifier 6 + domain 58 + risk 14 + financial 59 = **165 passed / 6 files, exit 0**.
- Final strict source-only [checker](./batch02-audit-typecheck.mjs): **exit 0**, 6 roots / 470 source files / **0 diagnostics**. Earlier in-progress root receipt-replay narrowing diagnostics are fixed and verified clean.

Run after root hook integration:

~~~sh
node node_modules/vitest/vitest.mjs run apps/api/src/denied-audit.test.ts packages/db/src/denied-audit-replay.test.ts packages/domain/src/audit-service.test.ts --maxWorkers=1 --minWorkers=1
node docs/remediation/continue-2026-12-03/batch02-audit-typecheck.mjs
~~~

The reused-target snapshot edge is now repaired: createSupportTicket captures only the same owner and normalized exact fingerprint; createSupplyApplication captures the same owner/product/region/current-policy application-period business key; beginSupplyAuthorization captures only the exact owned application's authorization candidates. Four actual-engine fresh-idempotency regressions prove reused rows retain their real equal before/after digests while a new linked audit appends. Unrelated tickets, other application periods, other owners, and unrelated authorizations are not captured. No fake null-before, global object snapshot, duplicate business row or financial mutation is used.

These tests exercise real domain errors, transaction rollback semantics, genuine HMAC cookie proof and cryptographic signed admission, plus authoritative root replay when its hook is present. The helper-store fixture is not a real PostgreSQL service and is not an HTTP route test. Root must separately verify actual app catch wiring, server request-ID override, existing relational column preservation, proposal metadata copying, and native dependency wiring before claiming production persistence.
