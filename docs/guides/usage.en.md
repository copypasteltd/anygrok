# From local demo to formal use

[简体中文](<usage.md>) · [Guide index](<README.en.md>) · [Architecture](<architecture.en.md>) · [Deployment prerequisites](<deployment.en.md>)

## 1. Choose the correct mode

| Mode | Can exercise | Does not establish |
| --- | --- | --- |
| demo | UI, operation states, simulated identities/orders/supply/review and local file recovery | Real X/IdP/hardware passkeys, upstream consent, actual debit/cash, PG transactions or commercial permission |
| native | Individually enabled formal paths after configuration, approval, independent source and target acceptance | Changing ANYGROK_MODE alone does not deploy dependencies or create missing evidence |

[Configuration](<../../apps/api/src/config.ts>) rejects production demo and non-PostgreSQL formal mode. The [native factory](<../../apps/api/src/native-runtime.ts>) does not convert missing capability into simulated success. Unavailable/pending verification is an honest state, not a boolean to bypass.

## 2. Fastest path in a prepared environment

Run from the repository root with native Node.js 24 LTS. The verified wrapper selects exact pnpm 10.34.9. These commands describe entry points, not actions performed by this documentation update.

~~~sh
node scripts/bootstrap.mjs --check
node scripts/verify-lock.mjs
node scripts/pnpm.mjs dev
~~~

The [launcher](<../../scripts/dev.mjs>) explicitly sets development/demo/file mode, creates development-only session/mock-webhook keys and starts site :5173, App :5174, Ops :5175 and API :4100. State lives in the Git-excluded .runtime directory. Do not delete/overwrite original state to “fix” unknown business effects. New development keys on restart invalidate old cookies; log in again.

If tools are not prepared, obtain download/install authorization and explicitly run:

~~~sh
node scripts/bootstrap.mjs --download --install-dependencies
~~~

This downloads SRI-pinned pnpm and frozen-lock dependencies with lifecycle scripts disabled; it is not an implicit prerequisite. Existing tools are not overwritten automatically; --download-replace is a separate decision. No local Docker/WSL/container/VM path is needed or permitted. Documentation exploration does not require installing browsers or databases.

## 3. User App journey

App is a browser product, not a native installer. Routes come from [App.tsx](<../../apps/console/src/App.tsx>).

| Goal | Page | Interpretation |
| --- | --- | --- |
| Login and agreement | /login, /auth/result, /app/onboarding | Demo identities in demo; formal X requires approved current configuration and exact agreement version |
| Keys | /app/keys, /app/keys/:keyId | Server projects capabilities and supported expiry/IP fields; missing original-create/delivery prerequisites keep actions closed |
| Models and consumption | /app/models, /app/consume | Control plane does not debit models again; use only approved entrypoints and your own consumer Key |
| Records | /app/usage, /app/analytics | Request/item/attempt/native-source coverage can differ; missing data is not zero consumption |
| Top-ups and orders | /app/billing/top-up, /app/billing/orders | demo-confirm is simulation only; hosted-checkout completion is not confirmed original payment receipt |
| Supply | /app/supply, /app/supply/apply, /app/supply/connect, /app/supply/accounts | Review, consent, quarantine, sharing, health and risk are separate; absent real capacity source stays held |
| Earnings and payouts | /app/earnings, /app/settlements, /app/payout-accounts, /app/payouts | Available/held/settled/reserved differ; payouts require permission, beneficiary proof, cooldown and review |
| Security/notifications | /app/settings/security, /app/settings/notifications | Formal passkeys use real WebAuthn; contact secrets do not enter public projections |
| Support | /app/support | Retain original operation/request references; never paste Keys, tokens or complete payment privacy |

**Retrieve Key secrets once.** On supported formal paths, creation, native readback, secret readiness and consumption are separate facts. Follow the UI in the original session or a strictly verified server-owned step-up continuation. Store a copied secret in your own secure store, not screenshots or the repository. Lost responses can mean consumed at source but never received by the browser. Query the original delivery; do not request it again or claim browser receipt. Expired/unknown Key and rotation outcomes follow hold/compensation policy rather than a new create hiding responsibility.

## 4. Admin / Ops journey

Ops is the same console's ops audience, with separate :5175 demo and separate formal origin/dist-ops. **Adding /ops to a normal user's URL does not grant administrator access.** Formal staff require approved OIDC/MFA, current personnel grants and real step-up. The first operator uses offline two-person signed bootstrap, not a default password.

| Area | Routes | Critical boundary |
| --- | --- | --- |
| Overview/supply | /ops, /ops/supply | Isolation, current ownership, binding epoch, review permission and actual capability evidence |
| Finance | /ops/payouts, /ops/refunds, /ops/settlements | No requester/beneficiary self-approval; cash/native effects need original independent receipts |
| Reconciliation/risk | /ops/reconciliation, /ops/risk | Missing original records hold/review, not observations rewritten as success |
| Configuration/identity | /ops/config, /ops/governance, /ops/identity | Versioned proposal/review/activation/revocation, not enabled=true |
| Audit/support | /ops/audit, /ops/support | Current permissions, safe projections/exports and immutable provenance |

Hidden UI, client capability and origin separation do not replace backend authorization. Four-eyes review and target-bound step-up do not approve all later effects. Real funds and production release still need separate authorization.

## 5. API integration sequence

Use the [contract package](<../../packages/contracts/package.json>), [API implementation](<../../apps/api/src/app.ts>) and [browser client](<../../apps/console/src/api.ts>); do not invent fields from prose.

1. GET /api/v1/auth/browser-context obtains mode, audience, login/capabilities and CSRF context. The corresponding origin owns the server session cookie. Never put a native admin token in the browser.
2. Writes send the current cookie and X-CSRF-Token from the appropriate origin. Include permanent Idempotency-Key, object If-Match and required X-Step-Up-Id according to the operation contract. A changed target/body does not reuse the previous step-up authority.
3. After 202, retain the original operation/status_url. The [API](<../../apps/api/src/app.ts>) also sets Location/Retry-After. Perform authorized **read-only status queries**, not repeated external-action submissions.
4. NETWORK_UNKNOWN/result_unknown is not proof of no execution. Client [useCommand](<../../apps/console/src/api.ts>) retains the original intent/key and blocks replacement. Reloading a page does not authorize a new key/resend.
5. For VERSION_CONFLICT, reread and review the original object. Without explicit effect_state=none, a broad 4xx/5xx classification is not sufficient permission to send again.
6. Native model calls use the approved edge's exact POST /v1/responses and your opaque model Key, separate from control-plane cookie/CSRF APIs. Do not extrapolate arbitrary /v1/* or kernel-admin routes.

External connectors bind fixed endpoints, original namespace/merchant/currency, intent digest and signed original receipts. Generic connector source is not an already-connected named payment provider.

## 6. Validate, build and preview

~~~sh
node scripts/pnpm.mjs typecheck
node scripts/pnpm.mjs test
node scripts/pnpm.mjs check:boundaries
node scripts/pnpm.mjs test:release

# Requires explicit client-generation permission; not migration
node scripts/pnpm.mjs db:generate
node scripts/pnpm.mjs build
node scripts/pnpm.mjs preview
~~~

[Build](<../../package.json>) includes TypeScript, site, console/app and console/ops. [Preview](<../../scripts/preview.mjs>) serves built directories and proxies a separately running loopback API; it does not launch the API. Demo dev and preview share default ports, so do not run both. db:migrate connects to the business database and must never be an implicit demo/startup step.

## 7. Troubleshooting

| Symptom | Do | Do not |
| --- | --- | --- |
| pnpm verification fails | Check Node24, fixed archive/SRI/members and existing directory; preserve prior tool | Switch floating versions, overwrite unknown tools or silently download |
| Native capability closed | Inspect current config/approval/source/readiness/expiry and public blocking reason | Enable demo fallback or fake verified/approval |
| 401/CSRF/step-up expiry | Login at the correct origin, refresh context and verify original intent | Copy another cookie or use App session for Ops |
| Unknown/lost ACK | Query original operation and independent original evidence; retain fence/obligation | Repeat POST, replace idempotency key or infer from balance |
| Empty records/charts | Distinguish loading, failure, unconfigured, missing-source and genuine zero | Turn absent evidence into no-consumption/healthy claims |
| PG/provider unavailable | Keep NOT_RUN; use existing source tests or explicit demo | Provision prohibited local virtualization or manufacture production PASS |

## 8. Stop and capture responsibly

Ctrl+C stops your launcher. Close only your task-owned processes/tabs, not unrelated user services. Browser validation needs authorization first and cleanup of its browser/profile/listeners afterward.

The [project overview](<../../README.en.md#screenshots-gifs-and-video>) lists stable media targets/status. Capture visible demo labels and exclude copyable secrets, real identities/payments and internal URLs. Static SDK explainers must be labeled as such, not as browser-plugin UI. Demo media proves only its observed frames, not production acceptance.
