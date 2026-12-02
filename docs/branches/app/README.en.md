# APP branch — customer and supplier workspace

[中文](<README.md>) · [Console component guide](<../../../apps/console/README.en.md>) · [Admin](<../admin/README.en.md>) · [Server integrations](<../plugins/README.en.md>)

APP is AnyGrok's own customer console, not the native Grok UI, a chat product or a Chrome extension. Consumers and eligible suppliers manage access, usage, orders and assets within their own scope. Operations authority belongs to the independent Admin audience. This branch retains the full monorepo for shared contracts, UI, API and SDK builds; its landing page focuses on APP without removing other components.

## Branch/workdir separation and local entries

Main is the canonical source integration point. Review focused APP branch/workdir changes into main, then propagate to Admin/plugins branches. Branch separation is not runtime isolation: different workdirs still compete for ports and external dependencies. Assign separate ports/environments/origins and never share private env/state files.

Run from that workdir's root with Node.js 24, pnpm 10.34.9 and installed workspace dependencies:

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs dev
# APP only; start the API separately
node scripts/pnpm.mjs --filter @anygrok/console dev
node scripts/pnpm.mjs --filter @anygrok/console build
~~~

Defaults: site http://127.0.0.1:5173, APP http://127.0.0.1:5174/app, Admin http://127.0.0.1:5175/ops, API http://127.0.0.1:4100. The combined launcher explicitly uses demo, with no real payments/native calls and no separate worker. Production selects VITE_AUDIENCE=app and an independent HTTPS APP origin. See [Console](<../../../apps/console/README.en.md>) for full build/configuration details.

## Navigation and workflow

1. **Entry/provisioning:** /login → /app/onboarding → /app/consume. Read current agreements, identity and capabilities before explicit consumer provisioning. Identity login does not authorize supply resources.
2. **Models/keys:** /app/models → /app/keys. Models, protocols and prices follow effective server versions. Create/update/revoke requires current capability and step-up; plaintext is delivered once, never revealed from lists.
3. **Usage:** /app/usage and /app/analytics use the current customer's scope. Success/failure, timeout/interruption, native source observations and financial posting are distinct. UI does not automatically execute models or establish SSE acceptance.
4. **Top-up/refund:** /app/billing/top-up obtains a server quote, while /app/billing/orders tracks payment receipt and native credit separately. Request refunds from eligible orders. Payment return parameters do not prove collection. Query original orders/operations after uncertainty rather than repeating payment, credit or refund.
5. **Supply authorization/sharing:** /app/supply/apply → /app/supply/connect → /app/supply/accounts. Eligibility/agreement, resource authorization, isolation/health and sharing policy are separate checks. Demo never opens real Grok authorization or collects passwords/cookies/codes. Scheduling pause does not prove stopped in-flight work or upstream revocation.
6. **Contribution/funds:** /app/supply/usage, /app/earnings, /app/settlements, /app/payout-accounts, /app/payouts. Anonymous contribution reveals no buyer secrets. Estimated, pending, held, released and withdrawable values remain separate. Consumer balance is not supplier earnings; synthetic assets cannot be withdrawn.
7. **Account/support:** /app/settings/profile, /app/settings/security, /app/settings/notifications, /app/support. Manage sessions, authenticators, contact verification/preferences and tickets. No public response-time commitment or demo email-delivery guarantee exists.

## Configuration and safety

| Public configuration | Purpose |
| --- | --- |
| VITE_AUDIENCE | app build selection, not permission |
| VITE_APP_ORIGIN, VITE_OPS_ORIGIN, VITE_SITE_ORIGIN | Exact navigation origins, explicit in production |
| ANYGROK_API_TARGET | Development same-origin /api proxy target, port 4100 by default |

The [variable index](<../../../.env.example>) is deliberately blank and must not be sourced wholesale. See [API](<../../../apps/api/README.en.md>) for server configuration. Never put secrets into VITE_*. The server ultimately checks ownership, session/CSRF, idempotency, CAS/If-Match, step-up and current policy. Expired/revoked evidence, lost key delivery and uncertain requests never permit fabricated proof or a replacement-key resend.

## Page media and accessibility

![Customer workspace](<../../media/screenshots/app-overview.png>)
![APP demonstration](<../../media/gif/app-flow.gif>)

Real-page capture workflows publish these stable paths. Missing media is not completed evidence; present media demonstrates synthetic state only, not cash/native authorization. Mobile navigation, skip-to-content, semantic controls and sub-760px layouts are implemented. Keyboard, focus, zoom, screen-reader and wide-table acceptance still needs verification; no accessibility certification is claimed.

## Authority and unvalidated scope

[Actual routes](<../../../apps/console/src/App.tsx>) · [Consumer](<../../../apps/console/src/consumer.tsx>) · [Supply](<../../../apps/console/src/supply.tsx>) · [Finance](<../../../apps/console/src/finance.tsx>) · [Current runbook](<../../remediation/v05-runbook.md>).

Real PostgreSQL/Redis, IdP, payment and native tests were NOT_RUN in this documentation task. Upstream commercial terms, legality of market sharing, supplier privacy/cash isolation, KYC and real earnings/payouts require independent permission and acceptance. Demo, screenshots and examples must not be presented as approved production capability.
