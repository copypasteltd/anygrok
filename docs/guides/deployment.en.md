# Deployment, credential separation and release gates

[简体中文](<deployment.md>) · [Guide index](<README.en.md>) · [Architecture](<architecture.en.md>) · [Usage](<usage.en.md>)

> This is a source-backed deployment map,not an automatic production installer. [Isolated native PG acceptance](<postgres-native-acceptance.en.md>) has actually run locally; it does not approve a production target. Startup,network and migration commands apply only to operator-selected targets. Local Docker,WSL,containers and VMs remain prohibited. Real hosts,identities,funds and external capabilities require separate acceptance.

## 1. Target topology

The default target is native Linux/systemd, business PostgreSQL 17/Redis 7.4, separate static site/App/Ops origins, private API/workers and unmodified Sub2API. Operators must verify target versions/capabilities; template existence is not availability. Platform and kernel databases, users, state directories and cache ACLs are separate. Platform services do not read/write kernel tables.

[API](<../../deploy/systemd/anygrok-api.service>), [worker](<../../deploy/systemd/anygrok-worker.service>), [Sub2API](<../../deploy/systemd/sub2api.service>) and [Caddy](<../../deploy/Caddyfile.production.example>) templates are not installed by writing these docs. Source and compiled entrypoints differ: workspace exports default to src; production uses **node --conditions=production** for dist. NODE_ENV=production does not select conditional exports.

## 2. Tools and build

~~~sh
# Validation: no automatic network or installation
node scripts/bootstrap.mjs --check
node scripts/verify-lock.mjs
node scripts/doctor.mjs

# Requires prior generation/build permission; not database migration
node scripts/pnpm.mjs db:generate
node scripts/pnpm.mjs build
~~~

Use Node24/pnpm10.34.9. Explicit fresh-machine download/install is in [Usage](<usage.en.md>). [Doctor](<../../scripts/doctor.mjs>) reports observable configuration/tool flags, not running-service or production readiness. **db:migrate connects to the business DB.** Review migrations, independent backup/restore and target roles before an authorized identity runs it. Never hide migration in startup or target the native database.

## 3. Never load one combined environment

The [root variable inventory](<../../.env.example>) includes mutually exclusive profiles; do not source it wholesale. Blank secrets in the [API env template](<../../deploy/env.production.example>) deliberately fail closed. Use dedicated non-root identities, separate env files/ACLs, fixed method/path egress and one instance. PM2, if separately reviewed, replaces process management rather than duplicating systemd and is not a permission sandbox.

| Process | Configuration/credential responsibility | Separation requirement |
| --- | --- | --- |
| API/BFF | SESSION_HMAC_KEY, APP_ORIGIN/OPS_ORIGIN, business DATABASE_URL, IDENTITY_POLICY_JSON, OPS_OIDC_CONFIG_JSON, restricted native read/delegation | No native admin/billing/provision/supply/credit, payment signer, source signer or release execution authority |
| Native read/provision/supply/credit | WORKER_SERVICE_PROFILE=native plus one NATIVE_WORKER_PROFILE; separate [read](<../../deploy/env.worker-read.example>)/[provision](<../../deploy/env.worker-provision.example>)/[supply](<../../deploy/env.worker-supply.example>)/[credit](<../../deploy/env.worker-credit.example>) config/key | Do not combine profiles or privileged keys; source private signing keys stay outside business workers |
| Local/payment/notification/observability/reconciliation | One WORKER_SERVICE_PROFILE; [local](<../../deploy/env.worker-local.example>)/[payment](<../../deploy/env.worker-payment.example>)/[notification](<../../deploy/env.worker-notification.example>)/[observability](<../../deploy/env.worker-observability.example>)/[reconciliation](<../../deploy/env.worker-reconciliation.example>) | Contact reader, payment signer, read-only reconciliation and local tasks use distinct identities |
| Original Key create/secret source | [Standalone entry](<../../apps/worker/src/native-key-create-main.ts>), read-only business source DB, restricted delegation, original receipts/encrypted secret store, own signer and registry token | BFF has service tokens/public authorities only; ID-only original requests; three private stores require separate directories |
| refund_control writer | [Standalone entry](<../../apps/worker/src/refund-control-main.ts>), separate mutable runtime/read-only source roles, fixed native profile, journal/delegation keys | Loads no signer; external drain/subtract attestor, registry and original-query readiness remain isolated |
| Verifier/registry/attestor | NORMALIZED_VERIFIER and SOURCE_EVIDENCE endpoints/scoped tokens, pinned public keys, original signatures, source read-only identity | BFF/ordinary runtime do not receive ledger_builder/evidence_verifier or source private keys |
| Release operator | Exact candidate/policy/approval, private staging/backups and constrained host helpers | Application cannot write releases/staging, hold sudo/systemctl or release-apply flags |

This table is not a complete env schema. Follow the [runtime runbook](<../remediation/v05-runbook.md>) and strict entry/runtime parsers. BFF NATIVE_KEY_CREATE_SOURCE_CONFIG/SOURCE_TOKEN differs from NATIVE_KEY_REGISTRY_TOKEN; source signer/stores/env do not belong in BFF. A template missing a later variable does not permit bypassing source prerequisites.

## 4. X, OIDC, WebAuthn and first operator

- User X login requires an independently approved client, exact redirect URI, current identity policy/scopes/agreement digest. X_CLIENT_ID/X_REDIRECT_URI must match policy. Client secrets stay server-side, never in URLs.
- Ops OIDC pins HTTPS issuer, same-issuer-origin authorization/token/JWKS endpoints and exact callback under OPS_ORIGIN. Required acr/amr, nonce/PKCE/state, personnel grant and audience cannot be replaced with an App cookie.
- WebAuthn registration, step-up and recovery are separate lifecycles. Production verifies real challenges/assertions bound to intent, target, expiry and current session. Step-up rotates session/CSRF; client refreshes context. Demo step-up does not enter native mode.
- [First-operator bootstrap](<../remediation/operations-bootstrap.md>) defaults to dry-run and verifies pinned independent trust, two distinct people/keys, requester/beneficiary exclusions, full policy/configuration/permission/time binding. It applies only to an entirely empty domain. --apply, exact file/canonical digests and explicit permission are all required. It creates no default password, registered passkey, financial privilege or production session.
- Human approval, key custody, real IdP/MFA and hardware-factor acceptance remain external. Test-generated keypairs prove verification code, not two actual approvals.

## 5. Current authorization, original source and business PG

[Configuration](<../../apps/api/src/config.ts>) requires PostgreSQL in formal mode and validates business/kernel database separation. The [migration tree](<../../packages/db/package.json>) defines runtime, ledger_builder, evidence_verifier, audit_reader/backup_reader and later prepared-unit/receipt/bonus guards. **DDL/fake SQL alone does not validate database behavior.** [Actual native PG evidence](<../remediation/postgres-native-2026-12-03/README.en.md>) now covers21migrations,23real checks,original-receipt/bonus prepared units,restart and restore. Production targets,other business transitions and RLS policies remain scope-specific acceptance. See [native PG guide](<postgres-native-acceptance.en.md>) for migration-history/upgrade limits.

Financial/protected-Key paths require:

1. Actual current session-cookie/CSRF/Origin proof, current owner/permission/policy/configuration, original before-state and revision.
2. Independent authoritative replay, not caller after-images/aggregate verified=true. Prepared units bind before/after digests, exact source IDs and current approval.
3. Independent verification/persistence of original raw bytes/signature, checking stable evidence ID/digest. HTTP ACK is not proof of later database apply.
4. Atomic low-privilege prepared-unit apply with permanent idempotency/send fences and consistent business/financial/audit/typed rows.
5. Missing source, wrong namespace/epoch, revocation, expiry, CAS conflict or COMMIT_UNCERTAIN retains hold/unknown. Do not steal locks, retime proof or resend.

Target deployment must validate read-only source roles/egress, owner/runtime separation, crash boundaries, original-operation recovery, namespace-conflict quarantine, receipt retention and migration compatibility. A configured HTTPS URL is not an existing independent service.

## 6. Native and financial capability gates

Pin NATIVE_RUNTIME_CONFIG and signed capabilities/public authorities to exact environment/instance/epoch/commit/artifact/config/profile/scopes/expiry. Official/market/quarantine groups, supplier restriction, delegated keys and all-entrypoint isolation require target testing. Source observations do not prove complete attempts, atomic per-request debit, zero overdraft or hard budgets. Hold or formally decide requirement gaps rather than modifying the kernel or inventing guarantees.

- **Supply refresh:** [Grok observation](<supply-observation.en.md>) requires explicit native.supply.observation, exact runtime digest/freshness policy and an independent source verifier. The native GET may probe upstream/update caches. Counters are not verified included allowance or entitlement.
- **Keys:** original create capture plus independent readback; readiness/consumption and current-session continuation bind strictly. The 120-second secret lifetime does not renew. Nonzero overlap is closed without real native expiry guarantees. Expired original facts are not re-signed.
- **Payments/payouts:** the [connector](<../../packages/payment-adapters/src/connector.ts>) is generic controlled protocol, not a connected named provider. Merchant/currency/beneficiary, checkout allowlist, original signatures/registry, four-eyes/cooldown and KYC/bank gates must each be ready.
- **Refunds:** freeze original payment/credit/namespace/actor/contract/native IDs; require complete stop/inactive inventory/cache deadline and independent inflight drain. Original subtract capture/query and cash confirmation are separate. Unknown prohibits another subtract/refund.
- **Bonus/subsidy:** approved policy, two-person review, independent budget/historical successful attempt, dedicated original native receipts and separate ledger. [New approved positive bonus writer](<bonus-issue.en.md>) implements explicit policy,single admission,original capture and independent signing,without a live target enabled by default. Affiliate effects require independent approval; historical unknown commands never resend and shared-balance subtraction/conversion remain disabled. Source checks are not business enablement.
- **Operations:** unknown dependency observations are not health. Restore proof, actual alert delivery, audit/retention and durable callbacks/outbox require end-to-end acceptance.

Commercial permission, upstream pooling/resale/privacy, OAuth clients, financial rules, merchants and production releases are distinct gates. Git push/source tests authorize none of them.

## 7. Edge and static entry points

Site/App/Ops use separate origins. Ops belongs behind an approved VPN/MFA gateway and a separate dist-ops build, not the user-App static directory. Backend audience/permission checks remain mandatory.

Only exact model POST /v1/responses passes the private stop authorization gate. Missing token, stop or unavailability fails closed. Caller cookies do not enter stop control; control tokens do not enter native. Reject native UI/admin/auth/system/setup/internal, broad /v1/* and automatic POST retries. Caddy core has no generic built-in rate-limit directive; WAF/reviewed modules are separate approvals. CDN real-IP/trusted proxies and origin bypass need separate acceptance.

Caddy parser/TLS, encoded-path negatives, SSE/disconnect handling, rate limiting/DDoS and all-profile drain cannot be marked PASS from static templates.

## 8. Pinned upgrades and uncertain recovery

[Release controller](<../../scripts/release-controller.mjs>) and [executor](<../../scripts/release-executor.mjs>) pin repository/tag/commit/asset/SHA, never follow latest or execute upstream installers. Dry-run is default; download/record and execution use separate explicit gates. SHA pins bytes, not publisher authenticity.

Execution needs independent policy, signed bundle, exact candidate/approval and maintenance/drain/consistent backup/migration/read-only canary/limited resume receipts. Cover **every enabled worker, standalone Key/refund source and callback obligation**. One default worker unit name does not prove all profiles stopped. Unknown retains maintenance, journal/lock and original references; no parallel replacement upgrade.

Database-changing rollback requires real restore proof and coordination of newly observed external cash facts, not an old binary swap or ledger rollback erasing cash. The [detailed runbook](<../development/deployment-and-upgrade.md>) covers gates, idempotency/CAS, directory permissions, signed approval and recovery limits. Without authorization, plan read-only; execute=false dry-run is not deployment.

## Acceptance evidence does not replace approval

Each record pins commit/artifact, environment, time, original command, runner/scope, actual exit, report, fixtures and exclusions. Repeated runs do not add into independent features; old archives do not automatically contain later worktree changes.

| May have scoped PASS | Still needs independent target acceptance/approval |
| --- | --- |
| Markdown/relative links and source/lock static checks | Real dependency provenance, CVEs, project/third-party licensing |
| Synthetic source tests, injected HTTP, local file restart | PG17/Redis7.4 roles/concurrency/recovery, independent services/native |
| Local demo screenshots/flows | X/OIDC/MFA/hardware passkeys, privacy/upstream permission |
| Signed fixtures/generic connector | Named payment/bank/KYC, actual human financial approval/cash |
| Upgrade dry-run/static systemd/Caddy | Native Linux/TLS/egress/drain/backup restore/production promote |

Missing evidence is NOT_RUN/incomplete, not manufactured PASS. A safe hold is not business completion. Production remains HOLD until every applicable requirement/acceptance gate and human approval closes on the same version. This guide update does not change that status.
