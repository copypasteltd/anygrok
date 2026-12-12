# AnyGrok Worker — single-purpose execution and independent evidence processes

[中文](<README.md>) · [API](<../api/README.en.md>) · [Native SDK](<../../packages/sub2api-adapter/README.en.md>) · [Payment SDK](<../../packages/payment-adapters/README.en.md>)

Workers advance durable business operations, one-shot remote writes, original-operation queries, usage scanning, reconciliation, notifications and observability. There is no browser UI or embedded Grok kernel. Shared source does not permit combining every profile and credential in one process.

## Startup and profiles

Run from the root with Node.js 24, pnpm 10.34.9 and installed workspace dependencies:

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs --filter @anygrok/worker build
node scripts/pnpm.mjs --filter @anygrok/worker typecheck
node scripts/pnpm.mjs --filter @anygrok/worker dev
node scripts/pnpm.mjs --filter @anygrok/worker start
~~~

The last two commands are alternatives, not simultaneous services. Start uses compiled output and production exports. Production also requires explicit production/native/postgres, environment, DATABASE_URL and REDIS_URL. The root dev launcher does not start this worker: the API has its own demo tick. Demo changes only synthetic state and does not validate real money flows.

| Selector | Exact values | Responsibility |
| --- | --- | --- |
| WORKER_SERVICE_PROFILE=native plus NATIVE_WORKER_PROFILE | read, provision, supply, credit | Read scan/recovery; consumer provisioning; supply authorization/isolation/scheduling; controlled credit |
| WORKER_SERVICE_PROFILE | payment, notification, observability, local, reconciliation | Channel connector; contact delivery; telemetry/alerts; local tasks/recovery; discrepancy scanning |
| Standalone CLI | refund_control, bonus_issue, source-verifier, key create | Not values of the four-value NATIVE_WORKER_PROFILE selector or invented generic worker flags |

The [native factory](<src/native-runtime.ts>), [service factory](<src/service-runtime.ts>) and [main entry](<src/main.ts>) are authoritative. Queues are wakeup hints while database polling remains; queue failures never bypass claims or send fences. Ticks avoid reentry, and shutdown awaits in-flight work and resource cleanup.

## Actual business PostgreSQL acceptance

Latest [core PG evidence](<../../docs/remediation/core-pg-2026-12-03/README.en.md>) exercises onboarding request/claim/ready/unknown hold,actual scanner page reopen,and local worker weekly prepare/review/original publication/reopen dedup.23migrations/26checks passed. Scan bytes/approvals are synthetic;weekly is an empty-earning batch,not actual upstream/nonzero revenue/payout acceptance.

[Native PG guide](<../../docs/guides/postgres-native-acceptance.en.md>) records actual low-privilege runtime,independent verifier and read-only source execution,including bonus reserve/apply/reopen.21migrations,23checks,restart and dump/restore passed; not every worker transition,production target or actual upstream effect is accepted.

## New bonus issues and original acknowledgements

[Isolated bonus deployment](<../../docs/guides/bonus-issue.en.md>) uses separate [writer](<src/bonus-issue-main.ts>) and [read-only original source signer](<src/bonus-issue-source-main.ts>). New explicit policy, exact intent/admission, permanent private journal and current original registry are mandatory. Authorization is rechecked after journal lock/fsync waits. Historical unknown commands never resend; recovery is command-scoped and writer has no signing key. Only positive add is enabled, without shared-balance subtract/conversion.

## Supply snapshots and independent source

[Grok refresh deployment](<../../docs/guides/supply-observation.en.md>) connects fixed native GETs, independent readback/signing, original registry receipts, capacity_observation/native_supply_refresh and authoritative atomic replay. Failures use supply_hold; gate/approval revocation cannot prevent recording a fenced failure. Successful refresh never enables sharing; included capacity stays null without independent entitlement evidence. The isolated source owns its read identity/signing key; the worker does not.

## Configuration index, without secrets

The [root variable list](<../../.env.example>) must not be loaded as a combined environment. Choose the appropriate per-process template: [read](<../../deploy/env.worker-read.example>), [provision](<../../deploy/env.worker-provision.example>), [supply](<../../deploy/env.worker-supply.example>), [credit](<../../deploy/env.worker-credit.example>), [payment](<../../deploy/env.worker-payment.example>), [notification](<../../deploy/env.worker-notification.example>), [observability](<../../deploy/env.worker-observability.example>), [local](<../../deploy/env.worker-local.example>), [reconciliation](<../../deploy/env.worker-reconciliation.example>).

| Variables/domain | Requirement |
| --- | --- |
| ANYGROK_MODE, ANYGROK_ENVIRONMENT, STORE_DRIVER, DATABASE_URL, REDIS_URL | Production native, explicit environment, separate business PostgreSQL and wakeup queue, not native DB |
| NORMALIZED_VERIFIER_ENDPOINT, NORMALIZED_VERIFIER_SERVICE_TOKEN | Independent prepare-unit verification; do not inject the verifier's raw read key into workers |
| NATIVE_WORKER_PROFILE, NATIVE_<PROFILE>_CONFIG, NATIVE_<PROFILE>_KEY | Exactly one of read/provision/supply/credit; omit other domains entirely, even blank variables |
| NATIVE_CAPABILITY_PUBLIC_KEYS, NATIVE_EVIDENCE_RUNTIME_CONFIG, NATIVE_EVIDENCE_ATTESTOR_TOKEN, NATIVE_EVIDENCE_REGISTRY_TOKEN | Fixed signed manifest and independent native attestation/registry |
| NATIVE_USAGE_SCAN_SOURCE_CONFIG, NATIVE_USAGE_SCAN_SOURCE_READ_KEY | Independent raw read source for the read scanner |
| PAYMENT_CONNECTOR_POLICY, PAYMENT_REQUEST_PRIVATE_KEY | Payment only; never BFF or native worker credentials |
| CONTACT_SECRET_DIRECTORY, CONTACT_SECRET_KEY_BASE64, NOTIFICATION_REQUEST_SIGNING_KEY_BASE64 | Contact delivery domain, separate from native secrets |
| ALERT_DELIVERY_CONFIG_FILE, RECONCILIATION_SCAN_CONFIG, RECONCILIATION_CHANNEL_TOKEN, RECONCILIATION_NATIVE_TOKEN | Respective observability/reconciliation profiles |
| RECOVERY_RECEIPT_CONFIG, RECOVERY_RECEIPT_TOKEN | Optional original receipt recovery, local or native read only; never resend unknown writes |

## Three standalone entries: actual arguments and check strength

Source accepts the following two modes. Absolute paths are operator-controlled private configuration placeholders, not bundled files:

~~~bash
node --import tsx apps/worker/src/native-key-create-main.ts --check-config /absolute/private/key-create.json
node --import tsx apps/worker/src/native-key-create-main.ts --serve /absolute/private/key-create.json
node --import tsx apps/worker/src/refund-control-main.ts --check-config /absolute/private/refund-control.json
node --import tsx apps/worker/src/refund-control-main.ts --serve /absolute/private/refund-control.json
node --import tsx apps/worker/src/native-source-attestor-main.ts --check-config /absolute/private/source-attestor.json
node --import tsx apps/worker/src/native-source-attestor-main.ts --serve /absolute/private/source-attestor.json
~~~

- [Key create](<src/native-key-create-main.ts>): bff capability binding, separate NATIVE_KEY_CREATE_* credentials and separate secret/receipt/delegation stores. Check-config reads policy, signed manifest and the operator signer file, but connects to no DB/native/registry and opens no stores. Its configuration-parsed-not-ready result is not production readiness.
- [refund_control](<src/refund-control-main.ts>): independent REFUND_CONTROL_* domain, journal and read-only source identity. The writer loads no signing private key and depends on an independent external refund attestor. Check-config parses configuration only: the signed manifest is not verified, DB/native are not contacted, and original query is unsupported-no-resends.
- [source-verifier](<src/native-source-attestor-main.ts>): independent read-only business/native source, NATIVE_SOURCE_* credentials, controlled signer and fixed registry, without native write credentials. Check-config reads/type-checks the signer but contacts no DB/native service. This entry cannot capture original auth-url/exchange/create responses or fabricate provenance from worker reports; the dedicated key-create entry owns original create capture.

--serve is a real service action that contacts approved dependencies. A --check-config result does not validate --serve. This documentation task ran none of these commands and read no private configuration or credentials.

## Single dispatch, unknown outcomes and expiry

1. Persist the claim, frozen operation/actor/idempotency/payload and send_fence first; network runs outside transactions. Apply checks the same fence, current policy, signed sources and business prerequisites.
2. A crash after claim may already have sent. Timeouts, write 401, invalid success bodies, transport failures and lost receipts do not prove non-execution. Never reset a journal, replace a key or repeat POST to recover.
3. Query only the original operation/receipt. Native queryCreditOperation is unsupported and a balance difference is not a receipt; preserve unknown/manual hold without independent proof. Read/local recovery is not remote resubmission.
4. Every sensitive apply/recovery rechecks current approvals, evidence expiry/revocation, namespaces, target digests, CAS and gates. TTL, historical ready status or old signatures do not authorize a current write.
5. Key/delegation secrets use protected scope-bound storage and one-time delivery; expiry/consumption/restart never authorizes historical reveal. Supply scheduling pause does not terminate in-flight calls or revoke upstream grants.
6. Raw usage scanning creates observations, not atomic debits, complete attempts, income or withdrawable cash. Financial release requires the independently verified evidence chain.

## Validation scope and sources

[Runner](<src/native-runner.ts>) · [Scanner](<src/usage-scanner.ts>) · [Payment runtime](<src/payment-runtime.ts>) · [Receipt recovery](<src/receipt-recovery-runtime.ts>) · [Current runbook](<../../docs/remediation/v05-runbook.md>) · [Native wiring](<../../docs/development/native-connection.md>).

This guide describes source. Real PG/Redis, IdP, native isolation/billing/cache, channel signatures/cash/KYC, TLS and upstream commercial/sharing permission were NOT_RUN in this documentation task. Docker/WSL is not required. Component branches retain the workspace and receive canonical main changes; they do not copy/fork the native kernel.
