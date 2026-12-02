# Batch02 / W54 — immutable structured domain audit

## Owned scope

This patch owns [audit-service](../packages/domain/src/audit-service.ts), the constructor snapshot and audit delegation in [Context](../packages/domain/src/context.ts), successful/denied/terminal audit integration in [Engine](../packages/domain/src/engine.ts), [focused fixtures](../packages/domain/src/audit-test-fixtures.ts), and [focused regressions](../packages/domain/src/audit-service.test.ts). Database relational/postgres mappings, API composition, exception filters, public projections/contracts, and root exports remain root-owned. No new table is requested.

## Fact semantics

- A v2 event retains actor reference, actor kind, exact current stored roles (not asserted client roles), audience, action, target, server correlation ID, structured reason code, registered evidence/approval references, whitelisted policy/digest metadata, outcome, and effect state.
- Unknown/null actors are anonymous, never a spoofed user or implicitly a local worker. Explicit terminal-worker paths use fixed service identities.
- Capture occurs before the command's draft or grant can mutate. The snapshot retains selected business-target digests and ID membership only. It does not clone the whole business aggregate per Context, retain target plaintext, or copy the request payload into an event.
- before_digest is SHA-256 over the actual detached target object at mutation begin. after_digest is SHA-256 over the actual final target object. A new target has digest(null) before; deletion has digest(null) after. Existing but uncaptured targets fail closed rather than inventing an absent-before digest.
- previous_event_digest and event_digest are an independent event chain. The previous audit's after_digest is never a business before state. Legacy records are anchored by their actual event-object digest at the migration boundary; v2 existing records and their predecessor links are checked before appending.
- Appends clone and recursively freeze events, including nested arrays. Hydration necessarily removes JavaScript freezing; subsequent append validates retained v2 content/links and freezes retained v2 events again. Durable append-only enforcement and independent normalized replay remain necessary.

## Payload safety

Only explicit structured reason codes, registered reference IDs, approved digest-shaped values, and bounded server correlation IDs enter audit facts. Free-form comment/message/reason content is completely omitted; only comment_redacted records its presence. No authorization/cookie/token/password/code, full headers, raw payload, arbitrary extra object, or provider response body is copied. Selected business objects may contain sensitive properties in memory, but only their cryptographic digests are retained. Missing/unregistered targets are opaque digest references rather than echoed request IDs. Root HTTP composition must overwrite x-request-id with its server-generated request ID.

## Denied transaction contract — no pretend persistence

Engine.execute attaches a non-enumerable Symbol-backed, immutable safe DeniedAuditIntent to a PlatformError. It does not append a denied event then throw. A surrounding store transaction correctly rolls back a throwing callback, including attempted business changes and consumed grants.

Root API composition must first let the original transaction roll back, then open a separate audit-only normalized proposal/transaction with original authenticated cookie proof, original operation ID/input, and expected error code. appendDeniedCommandAudit re-executes that original command on a fresh replica, requires an identical PlatformError code and equal business-before/after target digests, then appends only its reproduced safe audit fact. It never copies the replica's draft, step-up consumption, idempotency reservation, business effects, or financial postings.

Failed-replica generated IDs are intentionally consumed before the audit ID. Root must capture the entire ID sequence, and the independent verifier must reproduce denial at verifier-now with its own shadow ID cursor, require the same reason, then reproduce the deterministic proposal-time append with its real cursor. A caller-supplied arbitrary after-state or a reason-only audit append is insufficient. API/root integration tests must prove actual separate-transaction persistence; the scoped rollback-store regression proves only the domain composition contract, not production PostgreSQL persistence.

## Outcomes

Successful commands distinguish accepted asynchronous commands from synchronous succeeded commands and held/not-applied results. Native applyNativeOutcome with captured now/id dependencies appends a structured operation-terminal event: none stays definitively_not_applied; confirmed is still CAPABILITY_VERIFICATION_REQUIRED/unknown until capability-specific proof; unknown stays held. Audit never proves received cash or creates a journal. The legacy three-argument native outcome signature preserves its existing non-audited behavior until root wiring supplies deterministic dependencies. Demo terminal transitions are explicitly simulation-worker facts and are not native/cash proof.

## Bounded verification

All commands use one Vitest worker, local source entrypoints, and noEmit TypeScript. No build/dist writes, dependency install, virtualization, browser, or network operation was used.

- Focused audit regressions: 21 passed (including denial rollback, independent deterministic replay, untouched step-up, secret absence, frozen nested metadata, business digests, event chain, native none/confirmed/unknown, and terminal demo hold).
- Domain workflows: 58 passed after primary target mapping selected payment/order instead of nested quote/consumer.
- Financial remediation: 59 passed in the affected bounded run.
- Domain scoped tsc --noEmit --incremental false --composite false: exit 0 after concurrent projection owner settled.
- Root removed the riskAudit post-mutation helper, then risk 14 + financial 59 + domain 58 + focused audit 16 passed together (147 total, exit 0); the added bulk-session focused test then passed separately. Three projection fixture expectations changed concurrently and remain with their owner/root; they were not silently reported as passing or edited outside scope.
- Authenticated API denial and independent verifier follow-up modules and integration status are documented in [batch02-audit](remediation/continue-2026-12-03/batch02-audit.md).

Production completion is contingent on root's existing-column mapping, explicit package exports, real API denial composition, server request-ID override, native_hold dependency wiring, and independent normalized verifier regression coverage. This document does not claim those root-owned changes from domain source alone.
