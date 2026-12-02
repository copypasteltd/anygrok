# AnyGrok Console — shared frontend workspace for APP and Admin

[中文](<README.md>) · [APP branch guide](<../../docs/branches/app/README.en.md>) · [Admin branch guide](<../../docs/branches/admin/README.en.md>)

This workspace implements the customer APP and an independently authorized operations Admin. It is neither the native Grok UI nor a browser extension. Both entries reuse React components, API contracts and styles, but run with distinct origins, audiences, sessions and authorization. A visible action is not a server permission; demo assets are not real balances, earnings or payouts.

## Entries and local operation

Run commands from the monorepo root with Node.js 24, pinned pnpm 10.34.9 and installed workspace dependencies. Check the repository toolchain first. Acquiring dependencies is an explicit network operation; see the [bootstrap implementation](<../../scripts/bootstrap.mjs>). This README does not claim installation was performed.

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs dev
~~~

The [combined launcher](<../../scripts/dev.mjs>) starts the simulated API, public site, APP and Admin. It does not start real native/payment services or a separate worker; the API demo tick advances synthetic operations.

| Entry | Local URL | Workspace/build |
| --- | --- | --- |
| Public site | http://127.0.0.1:5173 | site |
| APP | http://127.0.0.1:5174/app | console / dist |
| Admin | http://127.0.0.1:5175/ops | console / dist-ops |
| API | http://127.0.0.1:4100 | NestJS + Fastify |

Individual commands (start the API separately):

~~~bash
node scripts/pnpm.mjs --filter @anygrok/console dev
node scripts/pnpm.mjs --filter @anygrok/console dev:ops
node scripts/pnpm.mjs --filter @anygrok/console build
node scripts/pnpm.mjs --filter @anygrok/console build:ops
node scripts/pnpm.mjs --filter @anygrok/console typecheck
~~~

The [Vite configuration](<vite.config.ts>) fixes VITE_AUDIENCE=ops for ops mode; the default is app and may be explicitly configured. The [session module](<src/session.tsx>) also detects local port 5175 as ops, which makes dev:ops work at that fixed port. Do not rely on that fallback for custom ports: select ops mode or VITE_AUDIENCE explicitly. Publish separate builds to approved HTTPS origins in production. Serving an app build under /ops does not grant operations privileges.

## Customer APP: access, usage and assets

| Navigation/route | Workflow |
| --- | --- |
| /app, /app/onboarding, /app/consume | Overview, agreement/identity prerequisites and consumer provisioning; signing in does not provision consumption or supply |
| /app/models, /app/models/:modelId | Published models, protocols, prices and effective versions; unknown values are not replaced with zero or guessed routes |
| /app/keys, /app/keys/:keyId | Capability-gated create/update/revoke; plaintext is delivered once and has no historical reveal |
| /app/usage, /app/usage/:requestRef, /app/analytics | Own usage and analysis; source observations, execution and financial posting remain distinct |
| /app/billing/top-up, /app/billing/orders | Server quote → order → verified receipt → verified credit; request refunds from eligible orders and inspect the original order after uncertainty |
| /app/supply/apply, /app/supply/connect | Read current agreements/eligibility, then authorize resources separately; demo never opens real Grok authorization or collects passwords, cookies or codes |
| /app/supply/accounts, /:resourceId, /:resourceId/sharing | Resource health, isolation and sharing policy; scheduling pause does not prove upstream grant revocation or stopped in-flight calls |
| /app/supply/usage, /app/earnings, /app/settlements | Anonymous contribution, estimated/pending/held/released earnings and settlement records without buyer keys, IPs or content |
| /app/payout-accounts, /app/payouts | Destinations and withdrawal requests, limited to server-released eligible assets |
| /app/settings/profile, /security, /notifications, /app/support | Profile, sessions/authenticators, verified contact channels, preferences and tickets; a contact channel is not a login credential |

Consumption credit, platform prepayment liability, supplier earnings and cash are separate accounting domains, not one withdrawable balance. Model requests must use the precise protocol/path in a published deployment manifest. Console UI does not establish real model, SSE or billing acceptance.

## Admin: separate authority, not extra customer menus

Navigation includes /ops overview, /ops/supply, /ops/payouts, /ops/refunds, /ops/settlements, /ops/reconciliation, /ops/risk, /ops/config, /ops/governance, /ops/identity, /ops/audit and /ops/support. Alert/incident handling is associated with financial, risk and audit records; there is no invented /ops/alerts page.

[Route metadata](<src/route-meta.ts>) filters navigation by exact operations and server capabilities/permissions, not role labels. Real deployments require independent Ops OIDC MFA, personnel grants and WebAuthn step-up where required. A customer login cannot become an ops session. Approvals bind current target digests, validity and independent approvers; a frontend confirmation is not evidence.

## Configuration: public browser values versus server secrets

| Variable | Purpose/boundary |
| --- | --- |
| VITE_AUDIENCE | app / ops build selection, not an authorization switch |
| VITE_APP_ORIGIN, VITE_OPS_ORIGIN, VITE_SITE_ORIGIN | Public build-time navigation origins; configure approved production addresses explicitly |
| ANYGROK_API_TARGET | Vite development proxy, local port 4100 by default, not a browser native endpoint |
| APP_ORIGIN, OPS_ORIGIN | Exact API-side origin checks; see the [API guide](<../api/README.en.md>) |

All VITE_* values may become public. Never put keys, service tokens, signing private keys or database URLs there. The [root variable index](<../../.env.example>) deliberately has blank values and must not be sourced wholesale. Use the [API template](<../../deploy/env.production.example>) and individual worker profile templates; never merge privileged credentials into frontend configuration.

## Safety, accessibility and recovery

- The browser uses same-origin /api/v1. The server ultimately validates sessions/CSRF, idempotency keys, If-Match revisions, step-up and current capabilities.
- Mutations do not retry automatically. Timeouts, interrupted streams and missing receipts are unknown outcomes: do not change keys to recreate a key, credit or payout. Inspect the original operation; for CAS changes, reread the current revision before a new human decision.
- Key delivery, delegated sessions and evidence can expire. Expiry/restart does not authorize secret redisplay, fabricated proof or a repeated remote write.
- Implemented UI includes skip-to-content, semantic navigation, a mobile navigation dialog and responsive layouts, with a mobile entry below 760px and reduced-motion styling. Continue keyboard, zoom, screen-reader and wide-table checks; this is not WCAG certification.
- Demo login and simulated step-up are limited to explicit simulation. This guide does not validate a real IdP, notification delivery, hardware WebAuthn or contact delivery.

## Page media and evidence boundary

These stable publication paths are completed by the repository media acceptance workflow; a missing file is not captured evidence. Even visible screenshots/GIFs establish only the demonstrated page, not native behavior, payment, commercial permission or real cash.

![APP overview](<../../docs/media/screenshots/app-overview.png>)
![Admin overview](<../../docs/media/screenshots/admin-overview.png>)
[APP flow GIF](<../../docs/media/gif/app-flow.gif>) · [Admin flow GIF](<../../docs/media/gif/admin-flow.gif>)

## Sources and validation

[Entries/routes](<src/App.tsx>) · [Consumer workflows](<src/consumer.tsx>) · [Supply workflows](<src/supply.tsx>) · [Finance pages](<src/finance.tsx>) · [Frontend implementation](<../../docs/development/frontend-implementation.md>) · [Current runbook](<../../docs/remediation/v05-runbook.md>).

This guide is source-backed. This documentation task did not run real PostgreSQL/Redis, IdP, payment or native integration tests. APP/Admin branches retain the whole monorepo for shared workspace builds, while each branch landing page focuses on its component. Main is the canonical integration point, not a reason to delete other directories from component branches.
