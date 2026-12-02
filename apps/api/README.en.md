# AnyGrok API — same-origin BFF and business control plane

[中文](<README.md>) · [Console](<../console/README.en.md>) · [Worker](<../worker/README.en.md>)

A NestJS + Fastify service at http://127.0.0.1:4100 by default. It handles APP/Admin identity boundaries, contracts, business state, capabilities and operations. It is not the native Grok UI, a forked model kernel or an arbitrary upstream proxy. Approved edge configuration connects the real model data plane to native services; do not expose native admin/auth routes to browsers.

## Run from the repository root

Requires Node.js 24, pnpm 10.34.9 and installed workspace dependencies.

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs dev
# Or start only the API
node scripts/pnpm.mjs --filter @anygrok/api dev
node scripts/pnpm.mjs --filter @anygrok/api build
node scripts/pnpm.mjs --filter @anygrok/api start
~~~

The combined dev launcher explicitly selects demo/file storage and starts site 5173, APP 5174, Admin 5175 and API 4100. The API tick advances synthetic operations. API dev alone does not start frontends. Production start uses the production export condition and needs built workspace dependencies; build/start does not approve native/payment capabilities.

## API navigation

| Entry/source | Responsibility |
| --- | --- |
| /health, /metrics | Process health and redacted metrics, not proof of all dependencies or native/payment availability |
| /api/v1/auth/browser-context, /api/v1/me | Current audience, identity, capabilities, permissions and available operations |
| Contract routes under /api/v1 | Consumer, keys, usage, orders/refunds, supply resources, earnings/settlements/payouts, support and settings |
| Contract routes under /api/v1/ops | Reviews, finance, configuration, governance, risk, identity and audit with independent ops sessions |
| /internal/edge/authorize | Private edge global-stop authorization, not a public business API |

Use the [operation catalog](<../../packages/contracts/src/catalog.ts>), [extended contracts](<../../packages/contracts/src/extended.ts>) and [application registration](<src/app.ts>) for exact methods/paths/bodies; do not invent endpoints from prose. Browsers use same-origin /api, with a fixed API target in Vite development. Key plaintext never belongs in normal lists, exports, logs or historical replay.

## Configuration domains

The [variable index](<../../.env.example>) contains blank values and must not be sourced wholesale. Start with the [API-only template](<../../deploy/env.production.example>); operators provide private values separately, not fake credentials from documentation.

| Variables | Purpose |
| --- | --- |
| NODE_ENV, ANYGROK_MODE, ANYGROK_ENVIRONMENT | Production requires native mode, an explicit environment and postgres |
| HOST, PORT, APP_ORIGIN, OPS_ORIGIN | Listen address and exact allowed origins; production requires distinct approved HTTPS APP/Ops origins |
| STORE_DRIVER, STATE_FILE, DATABASE_URL | File/memory for demo; independent business PostgreSQL for production, never the native database |
| SESSION_HMAC_KEY, IDENTITY_POLICY_JSON, OPS_OIDC_CONFIG_JSON | Session signing, current identity policy and independent Ops OIDC |
| X_CLIENT_ID, X_CLIENT_SECRET, X_REDIRECT_URI | Approved X identity login, not supplier resource authorization |
| NORMALIZED_VERIFIER_ENDPOINT, NORMALIZED_VERIFIER_SERVICE_TOKEN | Independent authoritative prepared-unit verification |
| SOURCE_EVIDENCE_ENDPOINT, SOURCE_EVIDENCE_SERVICE_TOKEN, TRUSTED_RECEIPT_AUTHORITIES_JSON | Signed original receipts, independent registry and trusted authorities |
| NATIVE_RUNTIME_CONFIG, NATIVE_CAPABILITY_PUBLIC_KEYS, SUB2API_READ_KEY | BFF-only native read/delegation and signed capability manifest |
| NATIVE_SECRET_ENCRYPTION_KEY, NATIVE_KEY_DELIVERY_ENCRYPTION_KEY | Protected delegation and one-time key delivery, not native admin credentials |
| NATIVE_KEY_POLICY_CONFIG, NATIVE_KEY_EVIDENCE_CONFIG, NATIVE_KEY_ATTESTOR_TOKEN, NATIVE_KEY_REGISTRY_TOKEN | Controlled current key policy/readback sources; absence closes affected capabilities |
| CONTACT_SECRET_DIRECTORY, CONTACT_SECRET_KEY_BASE64, EDGE_CONTROL_SERVICE_TOKEN | Separate contact secret store and edge control domain |

The API must not carry provision/supply/credit worker keys, payment request signing keys, source-attestor signing keys or native database access. Standalone key create/delivery, refund_control and source verifier processes are described in [Worker](<../worker/README.en.md>). Sharing a repository does not permit sharing credentials.

## Mandatory execution rules

1. Validate session audience/origin, object ownership, current personnel grants/capabilities, CSRF, Idempotency-Key, required If-Match and WebAuthn step-up against contracts. Role labels and buttons are not authority.
2. A 202 response means an accepted operation, not confirmed collection, credit or payout. Location and Retry-After refer to the original operation. An unknown effect is neither success nor failure; inspect it before considering further action and never change keys to resend.
3. On CAS conflict reread current state/revision instead of overwriting automatically. Evidence/approvals must be current, unrevoked and exactly bound to environment/instance/epoch, target digest and policy.
4. Native usage is a source observation, not an atomic debit receipt. Balance differences, HTTP 200, expired manifests and hand-written verified fields cannot release funds.
5. Payment receipt versus native credit, and native reclaim versus channel refund, remain separate. Supply sharing, commercial permission, privacy and cash isolation each require their own evidence; demo does not substitute.

## Initial operations authority and limitations

There is no default admin password. The first operator requires the [offline two-person signed bootstrap](<../../docs/remediation/operations-bootstrap.md>), with actual arguments validated by the [script](<../../scripts/bootstrap-operations.ts>):

~~~bash
node --import tsx scripts/bootstrap-operations.ts --artifact /absolute/local/operator-approved-artifact.json
~~~

Default dry-run does not connect to the database. Separately authorized --apply requires full deployment binding and an empty domain. It does not create sessions, authenticators, money or native mappings; real OIDC MFA and authenticator enrollment remain necessary. Never fabricate approvals through browser state or boolean environment flags.

## Verification and troubleshooting

[Configuration](<src/config.ts>) · [Security](<src/security.ts>) · [Native wiring](<../../docs/development/native-connection.md>) · [Runbook](<../../docs/remediation/v05-runbook.md>) · [Deployment](<../../docs/development/deployment-and-upgrade.md>).

This documentation task connected to no real PostgreSQL/Redis, IdP, native Sub2API or payment channel: these validations are NOT_RUN. Commercial permission, legality of market sharing, privacy isolation, KYC and cash payouts require separate review. Main is the canonical merge point before propagation to component branches; every branch retains the monorepo for workspace builds.
