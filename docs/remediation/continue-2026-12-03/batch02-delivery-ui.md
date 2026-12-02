# Batch 02 — one-time Key delivery UI contract

## Scope and result

Implemented only the delivery call/state in [consumer.tsx](../../../apps/console/src/consumer.tsx#L97-L214), the new [key-delivery.test.tsx](../../../apps/console/src/key-delivery.test.tsx), and this note. Existing policy, revoke, rotate and disable behavior and their tests are unchanged. No backend files, dependencies or generated build artifacts were changed by this worker.

The Impeccable hardening and security-review skills were loaded before UI work. Impeccable context identified an incumbent interface without PRODUCT.md/DESIGN.md and explicitly allowed narrow refinement. This is an Operate-mode functional hardening: existing Dialog, Notice, Button, CopyButton and OperationPanel are reused; no visual redesign or new route was introduced. As a delegated, bounded implementation, the supplied task brief was the design authority rather than a separate design interview.

## Source-backed behavior

- The selected row is copied as **{ id, revision }**. Only a UUID and a canonical non-negative decimal **string** are accepted; numeric/malformed revisions disable delivery. The wire string is neither trimmed nor parsed with Number. The request retains the selected revision even if a subsequent row value changes. This includes revisions above 2^53 and the contract's initial revision "0": [selection/request](../../../apps/console/src/consumer.tsx#L134-L143), [row action/state](../../../apps/console/src/consumer.tsx#L97-L132).
- The exact same reason body, **{ reason_code: 'initial_delivery' }**, is used for **stepUpForIntent('deliverKeySecret', id, body)** and the delivery POST. The request passes **options.revision** to the actual [write helper](../../../apps/console/src/api.ts#L94-L106), which supplies the quoted strong **If-Match** header, CSRF, no-store credentials and the one-shot idempotency key. No alternate fetch path or hand-built header was added.
- Native step-up continues through the existing [intent and session-rotation implementation](../../../apps/console/src/api.ts#L124-L138). The modal tolerates only its own in-progress step_up session-change notification; other session changes clear/close it. The post-verification write uses the current browser context/rotated CSRF rather than a captured token.
- A synchronous, modal-local fence is set **before** any verification await and is never reset. Concurrent clicks, 202 responses, a lost reply, errors and later re-renders do not create another delivery POST. The helper stores no response in the fence and does not use the generic command result/query cache for a secret: [one-shot call](../../../apps/console/src/consumer.tsx#L144-L165).
- **200 { key_ref_id, secret, delivered_at }** is shown only for the selected key and valid secret/timestamp fields. **202 { operation }**, without a secret, becomes the pending/unknown branch instead of BAD_RESPONSE. It renders the original operation through the existing [OperationPanel](../../../apps/console/src/shared.tsx#L24-L29), retaining its reference, server status, bounded GET observation and manual re-query. It does not invent an /app/operations route or open raw API JSON. The claim button remains disabled while that modal is open, regardless of later operation status: [content branches](../../../apps/console/src/consumer.tsx#L166-L175).
- The unknown branch explicitly says there is no plaintext in this reply and an operation status is not evidence the user received the Key. No optimistic availability, delivery acknowledgment or received-proof record is appended. Closing/reopening resets only component memory, never the backend's permanent claim fence. There is no automatic re-open/POST/resend path; backend refusal remains authoritative.
- Plaintext remains local component state. Close, navigation, pagehide, session expiry/other session changes and the existing 60-second timer clear/close the view. Dismissal marks it inactive synchronously; a step-up that finishes after dismissal does not submit, and a delivery reply arriving after dismissal cannot repopulate the secret. Unmount removes listeners and cancels the timer: [lifecycle](../../../apps/console/src/consumer.tsx#L176-L214). No localStorage, sessionStorage, persisted idempotent-response cache, plaintext logger or automatic clipboard copy was added. User-initiated copying retains the incumbent behavior.

## Verification

Ran the following commands from the repository root with the installed Node v24.21.0 and existing dependencies:

~~~bash
node node_modules/vitest/vitest.mjs run apps/console/src/key-delivery.test.tsx apps/console/src/consumer-policy.test.tsx apps/console/src/frontend.test.ts --maxWorkers=1 --minWorkers=1
node node_modules/typescript/bin/tsc --noEmit -p apps/console/tsconfig.json --pretty false
~~~

Final results:

- **6/6** new delivery cases passed: exact row revision/invalid revision UI gate; real If-Match + identical intent digest/body + rotated CSRF; concurrent clicks/only one delivery POST; 202/no secret + original operation SSR + disabled reclaim; lost reply/no timed retry/storage; and dismissal before/after the write boundary.
- **38/38** existing consumer-policy tests passed unchanged.
- **26/26** existing frontend transport tests passed unchanged.
- **70/70 tests total**, three scoped files, one worker. Final Vitest duration: **3.14s**; no stderr.
- Console-only TypeScript **noEmit passed** (exit 0), no output/artifacts.
- Impeccable scoped mechanical detector from the console directory: **detect --json src/consumer.tsx** returned **[]**, exit 0. It is a static check, not rendered-browser verification.

The first new-test run failed during transformation due to an unescaped slash in a test assertion regex; that assertion was corrected before the passing run. The policy and frontend suites passed in that initial run as well. No background jobs were started; the final job list was empty.

## Test/coverage limits

The six tests exercise the actual delivery request builder, one-shot helper, native stepUpForIntent, write and api implementations with mocked fetch responses and passkey assertion boundary. The SSR checks render the actual Key list/content and original OperationPanel while mocking read-query/session data. They are not source-string tests and do not replace the mutation with a GET. They do not perform a real network request or store a real credential.

Per the task's bounds, no browser/network run, dependency installation, full build, dist regeneration, Docker, WSL or other virtualization was run. No responsive screenshot, mounted DOM effect/event timing, real passkey ceremony, live backend claim persistence or production database fence was verified here. The navigation/pagehide/session/timer cleanup was reviewed in source and the late-boundary active guard was exercised directly; SSR alone does not prove native event dispatch or visual layout. The permanent cross-modal/server fence is a backend responsibility, not a new browser guarantee.
