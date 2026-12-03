# Grok supply snapshots, independent attestation and capacity limits

[简体中文](<supply-observation.md>) · [Deployment](<deployment.en.md>) · [Executed validation](<../remediation/capacity-refresh-2026-12-03/README.en.md>)

## Behavior and authority

Pinned native commit f53641e53c8da5efd959595c1eac696bdc0a3a57 supports GET /api/v1/admin/accounts/{id}/usage?source=active. AnyGrok uses that exact account path and query, never force or native POST, and changes neither the Sub2API kernel nor its database.

**This GET is not entirely free of effects.** Native code may probe upstream billing, update its own cache or clear recoverable account errors. Failed probes may return stored snapshots. The response source can say passive, and updated_at can be construction time without a source observation. Operators must explicitly approve the capability and exact native credential API permissions. Ordinary read/BFF/provision/credit/refund_control profiles do not receive this capability.

Request/token counts are upstream observations, never included allowance or entitlement proof. The SDK excludes billing money, local soft gates, credentials, raw errors, arbitrary entitlement text and complete response bodies. int64 stays string-valued, including zero; negative/fractional/overflow values and invalid timestamps are rejected. Unknown errors retain a fixed marker so redaction cannot turn failure into health.

## Explicit configuration

Supply workers keep their existing NATIVE_SUPPLY_CONFIG and signed runtime binding, adding these non-secret fields:

~~~json
{
  "supply_observation": {
    "enabled": true,
    "max_snapshot_age_ms": 60000
  }
}
~~~

This is a field example, not a complete executable policy. max_snapshot_age_ms must be an integer from1000 to600000. The exact configuration digest must be signed with both native.supply and native.supply.observation plus actual approved target execution evidence. A changed config cannot reuse an old signature. Production rejects synthetic execution evidence.

The independent evidence runtime must allow both capacity_observation and native_supply_refresh. Only the separate source process holds its signing key. It uses the existing native-source-attestor-main entry, a read-only business source role and restricted NATIVE_SOURCE_READ_KEY, adding:

~~~json
{
  "supply_observation": {
    "runtime_policy_path": "/operator/approved-supply-runtime.json"
  }
}
~~~

That absolute operator path names the same approved runtime configuration; binding and native origin/path must match the worker. NATIVE_SOURCE_OBSERVATION_CAPABILITY_PUBLIC_KEYS supplies verification public keys. Startup and each read check capability expiry. allowed_kinds includes only implemented concrete verifiers; a refresh-only source chooses the two kinds above. It receives no native admin/billing writer credentials or worker secrets.

~~~sh
node --conditions=production apps/worker/dist/native-source-attestor-main.js --check-config ABSOLUTE_SOURCE_CONFIG
node --conditions=production apps/worker/dist/native-source-attestor-main.js --serve ABSOLUTE_SOURCE_CONFIG
~~~

--check-config parses only, with no database/native connection or readiness claim. --serve connects approved read-only business storage, registry and native endpoints under target deployment authorization. Use controlled TLS/mTLS ingress behind its private loopback listener. Never commit signing keys, database passwords or service tokens.

## Evidence and persistence

1. A refresh intent fixes resource, binding epoch, owner, namespace and policy. Claim freezes dispatch/lease/fence; no model request is executed.
2. Outside the transaction, the worker GETs the account and usage and constructs an exact safe projection. updated_at and query time cannot renew source evidence.
3. The independent source uses its own current before-state and restricted HTTP credentials. It rechecks owner, binding, approvals, gate, expiry and source content before/after reads.
4. Original signed capacity_observation bytes are persisted first; native_supply_refresh then binds the same observation, command, account, resource, time and namespace.
5. Both receipts apply in one normalized proposal. The verifier queries original registry rows even when IDs already appear in the aggregate, checking revocation, expiry, issuer, payload and raw digest before authoritative replay.
6. Observations use the existing capacity_observations mapping. No native DB access, second debit or balance-derived effect is added. Failures use strict supply_hold proposals. Stale fences/leases cannot replace commands, and policy revocation or a stopped gate cannot prevent persisting an already fenced failure.

Healthy requires fresh actual header observation, known observed state,2xx and no error. A newer probe attempt cannot renew old headers.401/403,429,exhaustion, unknown errors and stale snapshots remain distinct. Refresh never enables sharing or clears a manual pause/risk barrier.

## Public API and remaining work

GET /api/v1/supply/accounts/{id}/status returns only an owner-scoped strict public projection. Without independent allowance/entitlement evidence, included_remaining and unit stay null and unknown_reason is CAPACITY_ENTITLEMENT_NOT_VERIFIED. A stale source gives CAPACITY_OBSERVATION_STALE; failed refresh retains its operation code. as_of is query time only. Internal policy fields are excluded publicly and remain in audit storage.

[Three actual API responses](<../media/responses/README.en.md>) were captured through real routing/schema validation in a synthetic in-memory app. They are not live native calls or production acceptance. Page components did not change; existing screenshots/recordings are not relabeled as new upstream capability proof. Response artifacts are updated separately.

U-12 now has native snapshot transport, independent attestation and authoritative persistence code. Independent included-capacity sources, actual entitlement guarantees, native-target execution, real PostgreSQL migration/role/concurrency checks and commercial approval remain outstanding. Snapshot counters, plan names, local soft gates and HTTP200 cannot replace them.
