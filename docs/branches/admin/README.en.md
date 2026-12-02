# Admin branch — independent operations, finance and governance

[中文](<README.md>) · [Shared Console](<../../../apps/console/README.en.md>) · [Customer APP](<../app/README.en.md>) · [Integration SDKs](<../plugins/README.en.md>)

Admin shares apps/console source with APP, but uses its own origin, ops audience, sessions, OIDC MFA and personnel permissions. Ordinary customers do not become administrators; menus and role labels are not server authority. It is not the native Grok admin UI or a browser extension.

## Branch and workdir separation

Retain the complete monorepo: Admin needs shared UI, contracts, API and service packages. Deleting directories is not isolation. Merge canonical changes into main before propagating to component branches; branch landing pages focus on their component. Separate workdirs do not automatically isolate ports, databases or secret files. Two launchers must not compete for the same defaults.

## Run and select production audience

From the workdir root with Node.js 24, pnpm 10.34.9 and installed dependencies:

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs dev
# Admin alone; run the API separately
node scripts/pnpm.mjs --filter @anygrok/console dev:ops
node scripts/pnpm.mjs --filter @anygrok/console build:ops
~~~

Admin is http://127.0.0.1:5175/ops, APP http://127.0.0.1:5174/app, site 5173, API 4100. Ops mode explicitly selects VITE_AUDIENCE=ops and outputs dist-ops. Development sessions also recognize fixed port 5175. Custom deployments must select ops audience and independent approved HTTPS OPS_ORIGIN rather than infer authority from a port. Dev uses synthetic simulation, not real operator/channel permission.

## Navigation and decisions

| Page | Reads and decisions |
| --- | --- |
| /ops | Review, finance, risk and support work scoped by current operation permissions |
| /ops/supply | Eligibility, agreements, authorization and resource isolation/health; an authorization button is not commercial permission |
| /ops/payouts, /ops/refunds | Original intent, amounts, target/version, independent approvals and original-operation state; no resend after uncertainty |
| /ops/settlements | Settlement evidence and release conditions; estimated earnings are not cash |
| /ops/reconciliation | Discrepancies, original receipts/liabilities and recovery; not-found does not automatically prove not paid |
| /ops/risk | Risk cases and holds/blocks; risk decisions do not replace channel/native facts |
| /ops/config | Versioned configuration, target digests, validity and publication prerequisites, not arbitrary server execution |
| /ops/governance | Artifacts, evidence and independent approvals bound to current targets/policies |
| /ops/identity | Personnel, bootstrap/recovery review, not default all-powerful admin creation |
| /ops/audit, /ops/support | Audit correlation, support and escalation without secrets or buyer content |

Alerts/incidents correlate with observability, risk, finance and audit. There is no standalone /ops/alerts page. Delivery does not prove human receipt or resolution: acknowledgement/disposition needs precise permission and current evidence.

## Real identity and bootstrap

Real OIDC MFA, personnel grants and required WebAuthn step-up are separate from APP. [Operation metadata](<../../../apps/console/src/route-meta.ts>) and server capabilities filter routes; backend operations remain individually authorized. Financial/sensitive changes check independent approval, CSRF, idempotency, If-Match/CAS, target digest and expiry. Self-reported verified values confer no authority.

See the [two-person signed bootstrap](<../../remediation/operations-bootstrap.md>) for the first operator. The real source command is:

~~~bash
node --import tsx scripts/bootstrap-operations.ts --artifact /absolute/local/operator-approved-artifact.json
~~~

Default dry-run does not connect to the database. --apply requires separate authorization, fixed trust/deployment binding and an empty-domain check. The script creates no sessions, authenticators, funds or native mappings; real login/enrollment remains necessary. There is no default administrator password.

## Configuration and recovery

| Variables | Boundary |
| --- | --- |
| VITE_AUDIENCE, VITE_OPS_ORIGIN, VITE_APP_ORIGIN, VITE_SITE_ORIGIN | Public build values; no secrets |
| OPS_ORIGIN, OPS_OIDC_CONFIG_JSON, IDENTITY_POLICY_JSON | API-side origin, IdP and identity policy; see the [API-only template](<../../../deploy/env.production.example>) |
| OPERATIONS_BOOTSTRAP_* | Offline operator domain, not ordinary frontend/API runtime configuration |

Do not source the [root variable index](<../../../.env.example>) wholesale. API/worker/native/payment/signer credentials belong to separate processes. Query original references after uncertainty, never replace idempotency keys to resend payouts/refunds/credits. Evidence expiry/revocation, current gates and CAS conflicts require fresh reads/decisions instead of stale approval reuse.

## Real-page media and limits

![Independent Admin workspace](<../../media/screenshots/admin-overview.png>)
![Admin demonstration](<../../media/gif/admin-flow.gif>)

These are stable real-page capture paths. Missing media is not completed recording evidence; demonstrated funds/personnel are synthetic. Responsive/keyboard-navigation support is described in [Console](<../../../apps/console/README.en.md>), not proof of complete accessibility acceptance.

[Admin implementation](<../../../apps/console/src/ops.tsx>) · [Governance](<../../../apps/console/src/governance.tsx>) · [Identity review](<../../../apps/console/src/ops-identity.tsx>) · [Runbook](<../../remediation/v05-runbook.md>).

Real PG/Redis, IdP, payment/cash/KYC and native tests were NOT_RUN in this documentation task. Upstream commercial permission, legality of market sharing and privacy/cash isolation require independent acceptance. Pages, source and mocks do not validate native debits, real payouts or approved legal texts.
