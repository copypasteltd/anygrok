# Architecture, evidence and business lifecycles

[简体中文](<architecture.md>) · [Guide index](<README.en.md>) · [Usage](<usage.en.md>) · [Deployment](<deployment.en.md>)

## Goals and non-goals

AnyGrok adds a consumption/supply/operations control plane around **unmodified Sub2API**. HTTP is the native boundary: no kernel fork, injected hooks, kernel database access or second model debit. AnyGrok owns identity/resource mapping, policy, workflows, audit, cash and obligations. Sub2API owns actual model traffic and execution balance.

Site, user App and Ops are Web entry points. App and Ops share the [console routes](<../../apps/console/src/App.tsx>) but separate audience, origin, sessions, permissions and static builds. Plugins means server-side [Sub2API adapters](<../../packages/sub2api-adapter/src/index.ts>) and [payment connectors](<../../packages/payment-adapters/src/connector.ts>), not a browser-extension product.

## Module responsibilities

| Module | Owns | Does not own |
| --- | --- | --- |
| [API/BFF](<../../apps/api/src/app.ts>) | Contracts, cookie/CSRF/Origin, identity, permissions, durable intents and safe projections | Omnipotent native administration, source signing or verifier-free financial effects |
| [Workers](<../../apps/worker/src/main.ts>) | Profile-scoped local/external execution and original-operation recovery | Combined read/provision/supply/credit/payment credentials |
| [Contracts](<../../packages/contracts/package.json>) | Wire requests, responses and operation fields | Caller-selected owners, permissions or source authority |
| [Domain](<../../packages/domain/package.json>) | Before-state transitions and invariants | Network, ORM or kernel modifications |
| [Database](<../../packages/db/package.json>) | Business storage, prepared units, independent replay, typed mappers and migrations | Native tables or aggregate verified flags as original facts |
| [Testkit](<../../packages/testkit/package.json>) / [UI](<../../packages/ui/package.json>) | Test infrastructure and shared Web UI | Production proof from mocks or server adapters in browsers |

## Two request paths

~~~mermaid
flowchart TB
  Browser[App / Ops browser] --> BFF[Cookie + CSRF + Origin + current authorization]
  BFF --> Claim[Persist original intent / operation / revision]
  Claim --> Verify[Independent before-state verifier]
  Verify --> Unit[Signed prepared unit + CAS]
  Unit --> DB[(Business PostgreSQL)]
  Claim --> Executor[Isolated original-effect executor]
  Executor --> Native[Unmodified native HTTP]
  Native --> Capture[Original bytes / signed receipt]
  Capture --> Registry[Independent receipt registry]
  Registry --> Verify
  Model[Consumer opaque model key] --> Edge[Exact model route + private stop authorization]
  Edge --> Native
  Native --> Debit[Sole model execution / debit]
~~~

The [edge template](<../../deploy/Caddyfile.production.example>) illustrates exact POST /v1/responses only. It does not expose native management/UI/auth routes or automatically retry model POSTs. Platform /api/v1 is a control plane, not a native-admin proxy. Templates and diagrams do not prove deployment, TLS/SSE behavior or complete-entrypoint drain.

## Why independent evidence is needed in addition to idempotency

1. At the current clock, validate actual session, owner, permissions, policy/configuration, namespace and object revision.
2. Derive a fixed intent from authoritative before-state and atomically persist the operation and permanent send fence first.
3. The isolated executor accepts an operation ID, reads the authoritative original intent itself and rechecks current admission. Caller-proposed facts are not authority.
4. Match the external effect to original namespace, actor, operation, command/intent digest, amount or native ID. Persist exact signed bytes and signature; never re-sign equivalent success as a fresh fact.
5. The independent verifier rereads source and current approval, derives after-state from before, compares the proposal and atomically applies a prepared unit under revision/CAS.
6. Unknown at any step retains fences, obligations and original references. HTTP 200, registry ACK, empty queues and balance changes do not establish full financial completion or drain.

Source authenticity, current authorization and business outcome are separate facts. Signing private keys belong only to the independent source process. BFF must not also hold source-signing and privileged ledger authority. See the [prepared-unit runtime boundary](<../remediation/v05-runbook.md#3-pg-prepared-unit-与独立-source-evidence>).

## Key creation, secret delivery and rotation are separate lifecycles

**Creation and mapping.** The real [caller](<../../apps/api/src/native-key-coordinator.ts>) commits a claim first. The [isolated entry](<../../apps/worker/src/native-key-create-main.ts>) and [executor](<../../apps/worker/src/native-key-create-executor.ts>) create once from the original record and retain an original-response receipt. Complete independent readback must identify the Key by the actual native ID from that receipt. A matching marker cannot adopt another Key; readback cannot replace original-create proof.

**Secret.** A [separate secret store](<../../packages/sub2api-adapter/src/key-secret-store.ts>) and distinct readiness/consumption receipts precede the [delivery coordinator](<../../apps/api/src/key-delivery-coordinator.ts>). Original-session or strictly verified server-owned session continuation, current permission, step-up, one-time scope and source proof are required before a no-store plaintext response. Consumption is durably recorded first; response loss may permanently lose delivery. Retries cannot reveal the secret again. Expiry does not renew, and encrypted storage does not certify GC, backup or physical-media erasure. The earlier [capture journal](<../remediation/goal-round5-key-journal.md>) and current [120-second delivery design](<../remediation/continue-2026-12-03/batch02-key-delivery.md>) describe different modules/stages; do not merge their TTLs.

**Rotation.** The [parent coordinator](<../../apps/api/src/key-rotation-coordinator.ts>) freezes child IDs. Zero overlap allows old-key revocation only after original new-key capture/readback and independent secret consumption. Consumption is not proof of browser receipt. Nonzero overlap first requires independently verified native-enforced expiry and readback of the exact old-key deadline, not a local timer. Unknown create/consumption does not trigger automatic compensation or another create. Safe compensation is limited to a separately proved never-consumed, expired new Key. See the [rotation report](<../remediation/continue-2026-12-03/batch03-rotation.md>).

## Cash, refunds, bonuses and subsidies

- **Execution debit:** only Sub2API performs it. A usage mirror does not prove complete atomic debit or all attempts.
- **Cash principal:** bind the original receipt/order, merchant/currency, policy, namespace and original credit intent. Unknown credit never becomes another add; a successful checkout page is not a cash receipt.
- **Ordinary earnings:** require original successful normal-service attempt, metering/debit/ownership and commercial-policy evidence. Failed/unknown attempts, self-supply, related-party risk and bonus cannot silently enter ordinary settled paid base.
- **Refunds:** [refund control](<../../packages/domain/src/refund-control.ts>) freezes original payment/credit/actor/namespace/native IDs. Inactive user/all keys, complete inventory, cache deadline and independent inflight drain precede original subtract. A returned balance does not prove subtract committed; lost ACK stays unknown. Actual refund/chargeback cash facts are preserved for conflict review, not deleted or arbitrarily netted.
- **Bonuses:** [dedicated lifecycle](<../../packages/domain/src/bonus-subsidy.ts>) covers request/two-person review/claim/original native confirmation, expiry and conversion. Bonus is neither refundable principal nor ordinary earnings. Conversion preserves the original lot/provenance rather than issuing a second award. The real bonus writer remains absent/unconfigured; source/DDL is not a completed grant.
- **Platform subsidies:** separate treasury budgets/expenses satisfy total = available + reserved + spent, outside customer paid base, ordinary earnings and payout-eligible partition. Two current reviewers exclude requester/beneficiary. Holds retain reservations; timeouts cannot release them.

[Bonus/subsidy notes](<../remediation/continue-2026-12-03/batch03-bonus.md>) · [Refund notes](<../remediation/continue-2026-12-03/batch03-refund.md>) · [Financial baseline](<../requirements/03-financial-rules.md>)

## State, permission and approval

~~~mermaid
stateDiagram-v2
  [*] --> intent_committed
  intent_committed --> source_dispatched: current admission + permanent fence
  source_dispatched --> source_confirmed: original independent receipt
  source_dispatched --> result_unknown: timeout / missing original proof
  source_confirmed --> applied: authoritative replay + CAS
  source_confirmed --> held: receipt / registry / apply uncertainty
  result_unknown --> held: preserve original references
  held --> source_confirmed: original evidence only
~~~

This is an explanatory cross-module diagram, not a merged enumeration of all source states. Each domain constrains actual transitions. Configuration approval, financial review, identity bootstrap, external commercial permission and release promotion are different authorizations. Two test private keys, approved=true, a privileged demo identity or a well-formed receipt do not constitute human approval.

## Implemented is not accepted

The [native factory](<../../apps/api/src/native-runtime.ts>) enables capabilities individually. Missing original policy, current signatures/registry readiness, independent source, prepared units or secret/rotation prerequisites fail closed. Native failure never silently falls back to demo. Expired original proof is not retimed, renewed or re-signed; see [current session-policy constraints](<../remediation/continue-2026-12-03/final-session-policy.md>).

Unit tests, static SQL checks, injected HTTP and file restarts are useful evidence, not acceptance of real database roles/triggers/concurrency/power-loss recovery, native services, hardware passkeys, banks or production security. The [deployment guide](<deployment.en.md>) lists remaining separately authorized target and commercial gates.
