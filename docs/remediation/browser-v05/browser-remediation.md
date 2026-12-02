# v0.5 browser integration and targeted software corrections

## Isolation and evidence

Only an owned, fresh Edge profile was used. Browser requests were forwarded to actual loopback HTTP responses from root-managed preview/API processes, never mocked. Non-loopback navigation was blocked. No real resource, credential, model call, payment or provider was used. Key rendering screenshots were masked, then the synthetic one-time secret was closed; its plaintext is absent from reports. Root API/preview lifecycle was not changed by this subagent.

## Defects discovered rather than hidden

1. Controlled modal without Radix.Trigger lost original opener focus on Escape. Fixed centrally in [Dialog](<../../../../packages/ui/src/components.tsx>) with actual opener capture and [safe restoration helper](<../../../../packages/ui/src/focus-restoration.ts>); removed/disabled targets are not focused. Four local negative tests plus actual browser rerun verify the original create-Key button.
2. Export accepted response was an Operation with result_ref type=export, not a top-level export_id. [Export pointer](<../../../../apps/console/src/query-state.ts>) now consumes only an explicitly typed original ref; wrong type/subject-only are rejected. Actual task GET and CSV MIME download passed after fix.
3. OrderDetail and OperationPanel used effect dependencies on structurally shared q.data; an unchanged early read stopped polling before a later backend completion. [Bounded read poller](<../../../../apps/console/src/read-polling.ts>) reschedules after every read completion independently of reference identity, prevents overlapping reads, obeys 25/30 attempt budgets, pauses hidden tabs and resumes, cancels on terminal/unmount. It never retries a business write. Original-order diagnostic proved the server was credited while the stale page was queued.
4. Backend issues reported to root with exact HTTP evidence: demo-confirm missing from shared operation matcher; strict SupportTicket/SupplyStatus capacity DTO mismatch; duplicate supply application returned HTTP200 while only201 was declared. These were not masked with fake data or relaxed browser assertions.

## Retained attempts

- [Attempt1](<attempt1-report.json>): failed; focus/payment/export/support and hidden resource-status500. Initial helper cleanup required controlled recovery. [Recovery](<cleanup-recovery.json>) records exact owned process/profile cleanup.
- [Attempt2](<attempt2-report.json>): focus/Key/export/support/resource/status/ops/logout and responsive checks passed; order fulfillment view stalled. [Original order state](<original-order-diagnostic.json>) confirmed backend credited/succeeded.
- [Attempt3](<attempt3-report.json>): payment polling fix passed; duplicate supplier application returned contract500. All tabs, CDP, recorded owned Edge process tree and profile were confirmed closed/removed.
- [Attempt4 final](<attempt4-report.json>) and [latest report](<report.json>): actual final run exit0, nine business flows plus 320/768/1440 site/console overflow and keyboard checks passed, zero HTTP errors, zero page errors and zero blocked outbound requests. Same supplier persona two distinct-idempotency POSTs both returned201 and the identical original application; [reuse diagnostic](<supplier-reuse-diagnostic.json>). All task tabs closed, CDP endpoint closed, exact owned Edge process tree absent and profile removed/absent were confirmed. Only this synthetic local scope is PASS; no external authorization or production assurance is implied.

## Local focused verification

[Targeted tests](<targeted-fixes-tests.json>): 56 passed, 0 failed (48 transport/projection cases +4 modal focus cases +4 bounded-read polling cases), maxWorkers1. TypeScript noEmit passed. Only app and ops were rebuilt; site was not rebuilt. [Polling fix build log](<polling-fix-build.log>) retains actual build exit0 output.

## Coverage limits

Multi-page UI was exercised only if the fixture returned page.next_cursor; otherwise the report records the limitation rather than claiming multi-page PASS. Real X/OIDC/hardware WebAuthn/provider delivery/payments/SSE remain outside this synthetic integration run. Governance and identity list renderability is not a claim of real evidence approval or recovery execution.
