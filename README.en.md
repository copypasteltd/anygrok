# AnyGrok

**A consumption, supply and operations Web platform around unmodified Sub2API.**

[简体中文](<README.md>) · [Documentation](<docs/README.en.md>) · [Usage](<docs/guides/usage.en.md>) · [Deployment and isolation](<docs/guides/deployment.en.md>) · [Changelog](<docs/releases/CHANGELOG.en.md>) · [GitHub publication receipt](<docs/releases/publication.en.md>)

AnyGrok provides a traceable control plane for model access, API keys, contributed resources, payments and review. **Unmodified Sub2API remains the authority for model execution and execution balance.** Integrations use HTTP: no kernel fork, no direct kernel database access and no second model debit for the same request.

> **Source candidate, not a production release approval.** The repository version is 0.5.0. Later worktree changes include original Key-response capture, one-time secret delivery, rotation, refund control and bonus/subsidy mechanisms. Demo flows and synthetic tests do not establish acceptance of real PostgreSQL, upstream services, identity, payment or commercial approvals. Production remains **HOLD**. Historical reports describe their own snapshots, not permanent current-state claims.

## Three product entry points

| Entry | Purpose | Implementation |
| --- | --- | --- |
| Public site | Product information, onboarding and public pages | [apps/site](<apps/site/package.json>) |
| User App | Browser workspace for keys, usage, top-up orders, supply resources, earnings, payouts, settings and support | app audience of [apps/console](<apps/console/src/App.tsx>); **not a native installer** |
| Admin / Ops | Supply review, refunds/payouts, settlements, risk, reconciliation, identity, configuration and audit | ops audience of the same console, separate origin and [dist-ops build](<apps/console/vite.config.ts>); no default-admin backdoor |

The plugins branch focuses on integration SDKs: native Sub2API HTTP adapters, payment/payout connectors and shared contracts. **There is currently no Chrome/Edge extension UI, browser-extension manifest or extension installation package.** Do not describe these SDKs as a browser extension.

## Architecture and operating logic

~~~mermaid
flowchart LR
  Site[Public site] --> App[User Web App]
  App --> API[AnyGrok API / BFF]
  Ops[Separate Ops origin] --> API
  API --> Business[(Separate business PostgreSQL)]
  API --> Verifier[Independent verifier / receipt registry]
  Workers[Least-privilege workers] --> Business
  Workers --> Verifier
  Workers --> Connectors[Payment / notification / reconciliation]
  Edge[Fixed model entry /v1/responses] --> Stop[Private global stop gate]
  Stop --> Native[Unmodified Sub2API]
  Native --> Upstream[Approved upstream resources]
  Native --> Billing[Sole model debit and execution balance]
~~~

1. **Authenticate and authorize.** Users use an approved X login; operators use separate OIDC/MFA. Current user/session/permission/configuration state and, where required, intent-bound WebAuthn step-up determine admission.
2. **Commit intent before external action.** Persist the original operation, idempotency, object revision, owner and namespace first. Independent source verification and before-state replay/CAS admit effects; caller-supplied successful after-images do not.
3. **Do not infer Key creation from a name.** Formal creation requires an isolated executor's original response receipt plus independent readback. A separate encrypted store supports one-time original-session or strictly verified server-rotated-session delivery. Source consumption is not proof that the browser received the secret.
4. **Keep financial domains separate.** Principal, bonus, ordinary earnings, platform subsidies, risk holds and payouts are distinct. A bonus lifecycle in source is not a deployed native writer. Refunds require stop/drain and original subtract evidence before independently confirmed cash processing.
5. **Unknown is not a retry button.** Timeouts, lost acknowledgements and uncertain receipt/registry/apply outcomes retain the original operation and permanent fence. Query the original reference; do not resend with a new key or infer success from balance differences.

See [architecture and lifecycles](<docs/guides/architecture.en.md>) and the [historical requirements baseline](<docs/requirements/00-scope-and-decisions.md>). Commercial permission, upstream privacy, OAuth clients, financial rules and production promotion require separate approvals. Code merge and button availability grant none of them.

## Quick start: local demo only

Use **native Node.js 24 LTS** and exact **pnpm 10.34.9**, as pinned in [package.json](<package.json>). Do not provision local Docker, WSL, containers or VMs for this workflow.

~~~sh
# Prepared environment: validate only; no automatic download or installation
node scripts/bootstrap.mjs --check
node scripts/verify-lock.mjs

# Explicit demo: starts a local API and three frontend processes
node scripts/pnpm.mjs dev
~~~

| Default demo address | Entry |
| --- | --- |
| http://127.0.0.1:5173 | Public site |
| http://127.0.0.1:5174 | User Web App |
| http://127.0.0.1:5175 | Ops demo |
| http://127.0.0.1:4100 | Local API |

These are launcher defaults, not a claim that this documentation update started services. Demo uses separate file state and simulated login/payment/upstream data, not connected real accounts. Select a demo identity and explore keys/usage, orders, supply and review. Stop the launcher with Ctrl+C and close task-owned tabs. Restart generates new development session keys, so old sessions require login again.

**Preparing a new machine?** Review [bootstrap](<scripts/bootstrap.mjs>) first and run the following only with download/install authorization:

~~~sh
# Explicit network download of SRI-pinned pnpm and exact locked dependencies
node scripts/bootstrap.mjs --download --install-dependencies
~~~

Existing tools are not silently overwritten. Inspect failures first; --download-replace requires an explicit replacement decision. Installation disables lifecycle scripts; generating the business Prisma client is a separate authorized step. Do not substitute floating latest or an unverified PATH pnpm for the wrapper.

## Development and validation

~~~sh
node scripts/pnpm.mjs typecheck
node scripts/pnpm.mjs test
node scripts/pnpm.mjs check:boundaries
node scripts/pnpm.mjs test:release

# Generate only when authorized; this is not a database migration
node scripts/pnpm.mjs db:generate
node scripts/pnpm.mjs build

# Preview built static resources; start the API separately
node scripts/pnpm.mjs preview
~~~

[Root scripts](<package.json>) also expose test:storage, test:e2e and test:browser. Counts across runners and overlapping scopes must not be added into a unique requirements total. Browser checks need approved local services and cleanup of owned tabs/processes/profiles. The integrated delivery separately ran native builds, actual browser capture and regression checks; see the [verification record](<docs/releases/verification.en.md>). No real business database or production service was used.

## Repository map

~~~text
apps/        site · console(app + ops) · api · worker
packages/    contracts · domain · db · sub2api-adapter · payment-adapters · testkit · ui
scripts/     toolchain, validation, demo, packaging and controlled release tools
deploy/      scoped env, systemd and reverse-proxy templates, not installed services
config/      non-secret policy examples and version constraints
docs/        guides, requirements, technical, development, review/remediation, releases
~~~

[Source map](<docs/development/source-map.md>) · [Technical manual](<docs/technical/README.md>) · [Runtime runbook](<docs/remediation/v05-runbook.md>)

## One repository, five focused branches

Repository: **copypasteltd/anygrok**. SSH remote: git@github.com:copypasteltd/anygrok.git.

| Branch | Focus | Shared rule |
| --- | --- | --- |
| [main](<https://github.com/copypasteltd/anygrok/tree/main>) | Canonical platform and overview | Integration baseline |
| [docs](<https://github.com/copypasteltd/anygrok/tree/docs>) | Solution, guides, evidence and media | Full monorepo, not a documentation-only partial checkout |
| [app](<https://github.com/copypasteltd/anygrok/tree/app>) | User Web App | Retains shared API/domain/contracts |
| [admin](<https://github.com/copypasteltd/anygrok/tree/admin>) | Separate Ops entry and governance | Retains build dependencies and security boundaries |
| [plugins](<https://github.com/copypasteltd/anygrok/tree/plugins>) | Server-side SDKs and adapters | Not a browser extension |

Use separate worktrees without splitting the product into incompatible repositories. Do not force-push to manufacture synchronization. See [branch and directory conventions](<docs/guides/branch-layout.en.md>).

## Screenshots, GIFs and video

Captured from the actual local in-memory demo, without real upstream resources or funds. MP4 files are actual interaction recordings; GIFs are sequences of actual screenshots, not continuous video. See [media provenance and hashes](<docs/media/README.en.md>) and [redacted HTTP responses](<docs/media/responses/README.en.md>).

| Surface | Screenshots | GIF preview | Actual recording |
| --- | --- | --- | --- |
| APP | [Overview](<docs/media/screenshots/app-overview.png>) · [Key policy](<docs/media/screenshots/app-key-policy.png>) · [Usage](<docs/media/screenshots/app-usage.png>) | [APP preview](<docs/media/gif/app-flow.gif>) | [MP4](<docs/media/video/app-flow.mp4>) |
| Admin | [Overview](<docs/media/screenshots/admin-overview.png>) · [Configuration](<docs/media/screenshots/admin-config.png>) | [Admin preview](<docs/media/gif/admin-flow.gif>) | [MP4](<docs/media/video/admin-flow.mp4>) |
| Integrations/SDK | [Developer contracts](<docs/media/screenshots/integrations.png>) | [Integration preview](<docs/media/gif/integrations-flow.gif>) | [MP4](<docs/media/video/integrations-flow.mp4>) |

![Actual APP interface](<docs/media/screenshots/app-overview.png>)

![APP preview: actual screenshot sequence](<docs/media/gif/app-flow.gif>)

The integration screenshot shows the actual developer-contract page, **not an unimplemented browser-extension UI**. Unpublished model routes remain closed. Media does not establish real payment, upstream billing, PostgreSQL durability or production security acceptance.

## Actual native PostgreSQL acceptance

Latest [onboarding/scan/weekly PG evidence](<docs/remediation/core-pg-2026-12-03/README.en.md>) covers23migrations and26business checks:ready/unknown-hold onboarding,scan reopen,authenticated empty-batch weekly review/original-operation publication,persistent revocation,frozen-content SQL denial and restart state.133related regressions,full build,strict types and ESLint passed. Actual upstream/nonzero settlement/production remain separate acceptance.

Native Windows/PostgreSQL17.12 executed21migrations and23role/transaction/financial-persistence checks,plus engine restart and pg_dump/pg_restore. Real SQL,driver and journal-mapping failures were fixed. See [operator guide](<docs/guides/postgres-native-acceptance.en.md>) and [execution evidence](<docs/remediation/postgres-native-2026-12-03/README.en.md>). This accepts an isolated local business database; production PG/Linux/remote TLS and actual upstream funds remain separate.

## Single dispatch for newly approved bonus issues

Positive native additions, permanent send journals, independent original acknowledgement signing and authoritative persistence are implemented behind explicit policy;140related regressions passed. Native affiliate side effects require independent review. Historical unknown commands never resend; this entry enables neither subtraction nor conversion. See [deployment](<docs/guides/bonus-issue.en.md>) and [evidence](<docs/remediation/bonus-native-2026-12-03/README.en.md>).

## Native supply snapshot refresh

Fixed Grok usage GETs, independent attestation and authoritative persistence are implemented;182 related regression tests passed. Snapshot counters do not become verified included capacity. Unknown, stale and revoked states remain explicit. See [deployment](<docs/guides/supply-observation.en.md>) and [executed evidence](<docs/remediation/capacity-refresh-2026-12-03/README.en.md>).

## Source candidates and reconstruction

Latest verified candidate:`candidate-20261203-b528c64`, containing actual native PG acceptance and SQL/persistence repairs at source commit`b528c6488bc182346622f79281b4e239d72fb9df`,26,738,971bytes. All13independent clean reconstruction steps passed. See [candidate hashes and reconstruction proof](<docs/remediation/postgres-native-2026-12-03/archive/status.json>). Earlier [720bb37bonus](<docs/remediation/bonus-native-2026-12-03/archive/status.json>),[315ed85supply](<docs/remediation/capacity-refresh-2026-12-03/archive/status.json>) and bca938d candidates remain unchanged for their fixed source commits.

[Immutable candidates and independent clean reconstruction](<docs/guides/source-reconstruction.en.md>) covers fixed-commit archives, preservation of old bytes, fresh dependency installation, builds and in-memory smoke. CRC/hashes and AST declarations are not executed tests or production acceptance; actual results are recorded separately.

Retained historical verified candidate: `candidate-20261203-bca938d`, source commit`bca938d9d3fff5ab31ed148d5ba65f2a626fe772`,25,729,021 bytes. All13 independent installation/build/smoke/archive-regression steps passed. See [candidate reconstruction evidence](<docs/remediation/source-candidate-2026-12-03/README.en.md>). Later evidence documentation commits do not rewrite the ZIP; old archive hashes remain unchanged.

## Before production

The [deployment guide](<docs/guides/deployment.en.md>) covers scoped credentials/env, X/OIDC/WebAuthn, verifier/registry/attestor separation, business database roles, financial gates, refund control, pinned upgrades and recovery.

- Production requires native mode and PostgreSQL with separate API/worker/kernel identities. Never source the entire root env inventory.
- Protect the independent Ops origin. Page origin and hidden buttons do not replace server authorization.
- Complete attempts, atomic debit, zero overdraft, hard budgets, isolation and drain guarantees require target evidence or formal requirement decisions. Usage mirrors cannot invent them.
- Real PG/Redis, Linux/systemd/Caddy/TLS, upstream, OAuth/IdP/hardware passkeys, payment/banks, backup/restore and commercial/financial approvals remain NOT_RUN unless independent evidence covers that exact version.
- The [current ledger](<docs/remediation/current-progress.json>) is a navigation aid. The [older delivery status](<docs/remediation/final-status.md>) and later batches are bounded historical evidence, not automatic current release approval. No blanket all-tests/security/production-passed assertion is made.

## Maintenance and licensing

Each feature change updates both languages, actual commands, source links, media status and [changelog](<docs/releases/CHANGELOG.en.md>). Validation records identify commit, time, runner, scope, exit code and exclusions. Commit, push, version release and production promotion are separate actions within the current user's authorization; do not create automatic schedules.

No root project LICENSE declaration is present. **Do not assume MIT, Apache or commercial-use permission.** Maintainers must choose the project license; third-party and upstream licenses require separate review. Exact locks and SBOMs are not completed vulnerability or legal reviews.
