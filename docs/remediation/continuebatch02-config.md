# Batch 02 — W51 exact configuration execution

## Scope and truthful result

Initial scope owns [config-runtime.ts](../../packages/domain/src/config-runtime.ts), the six-kind validation/activation branch in [governance.ts](../../packages/domain/src/governance.ts), the new isolated [fixture](../../tests/integration/fixtures/config-runtime.ts), and [activation regression tests](../../tests/integration/config-runtime.test.ts). The subsequent root-authorized consumer scope also connects [export service](../../packages/domain/src/export-service.ts), [pagination](../../packages/domain/src/pagination.ts), [auth lifecycle](../../apps/api/src/auth-lifecycle.ts), [auth service](../../apps/api/src/auth-service.ts), [WebAuthn service](../../apps/api/src/webauthn-service.ts), [identity service](../../apps/api/src/identity-service.ts), [ops authentication](../../apps/api/src/ops-auth.ts), [local task runtime](../../apps/worker/src/local-task-runtime.ts), [independent maintenance replay](../../packages/db/src/local-maintenance-replay.ts), and [actual consumer tests](../../tests/integration/config-consumers.test.ts). Incident/emergency, access-control wildcards, risk policy, native source adapters, shared verifier composition, app composition and financial calculation implementations were not edited by this agent. Root owns shared kind/export/verifier wiring and final integration review.

No DB, network, native installation, browser, Docker, WSL, virtualization, full build or production/native configuration execution was run. All external receipts in these tests are **signed synthetic fixtures** authenticating the code boundary, not evidence of a real native change.

## Per-kind execution policy

| Kind | Implemented boundary | Completion guard / limit |
|---|---|---|
| `feature_flag` | Actual approved Boolean consumer, scoped to `exports` / `query_snapshots` | Exact approved artifact + source + value + unexpired policy. No wildcard, native, financial, security, or unimplemented attachment scope. Unconfigured legacy functionality can explicitly pass `defaultEnabled=true`; once a published scope exists, expiry/revocation/tamper fails closed. |
| `data_retention` | Bounded local expiry worker; query-snapshot duplicate removal and generated `consumer_usage` export content expiry | Only expired, sufficiently old, nonfinancial copies without proof/amount/unknown/hold markers. Export manifest/digests and original operations retained. Never visits or deletes canonical usage/finance/audit/evidence/approval/dedup/session records; no native retention claim. Audit/finance preservation floors cannot authorize deletion at their end. |
| `identity_policy` | Exact approved state payload consumer | Both generic `activateConfig` review and separate `activateIdentityPolicy` version/digest approval/evidence required. Closed pinned policy vocabulary. The actual auth lifecycle now parses authoritative `identityPolicySchema`, enforces deployment origin/client/notification/RP/action-allowlist pins and reads state policy before auth operations; no mutable shared deployment config replacement is used. |
| `pricing` | Read-only immutable native-observed projection | Actual approved `model_catalog` + exact artifact namespace/model/unit/value source; independent fresh native activation receipt required. No price overlay or native billing implementation. |
| `sharing_rule` | Read-only immutable native-observed projection | Restricted `included_supply` scope and evidence-kind whitelist; exact native namespace and independently observed activation receipt required. Does not override financial calculation policy or historical earning facts. |
| `currency` | Read-only immutable native-observed projection | Closed exact decimal/scale policy and environment simulation/real-value guard; independently observed activation receipt required. Does not silently install financial policy, convert old balances, or reprice old orders. |

## Exact approvals and source binding

The existing register → draft → independent review → activate command sequence remains. Generic reviews for these six kinds additionally bind the exact immutable source using a `config_review` evidence payload:

```ts
{config_id, kind, schema_version, artifact_id, source_ref, payload_digest, review_manifest_ref}
```

The artifact must be the same kind/schema/environment/digest/expiry as the draft. Allowed source namespaces are `repository:`, `deployment:`, `provider:`, `native:` and `signed-artifact:`. These strings are not proof by themselves: a trusted, independently authenticated review must bind the complete source identity and approved payload digest. Browser artifact stubs and source swaps cannot reuse that review.

Identity retains the existing extra approval action `activateIdentityPolicy`, keyed by policy version and `commandDigest('identityPolicy', payload_without_approval_id)`. This is not replaced with generic approval.

## Native activation is confirmation, never fabricated write

There is no native configuration write adapter/scope in the inspected native capability catalogue. An activation without proof is therefore `backend_pending`; its original operation is `result_unknown`, `effect_state=unknown`, `manual_hold=true`, `remote_effect=not_sent`. Its outbox is finished so a generic demo worker cannot turn it into a false succeeded state. A later separately authorized activate command may confirm the **same original operation**, with the same maintenance plan.

Only `native_config_activation` evidence from `provider_signature` / `native_http_verifier` authority is acceptable. The source must be `native:`, `provider:` or `signed-receipt:`; human/browser attestation is insufficient. The payload is closed and exact:

```ts
{
  config_id, kind, artifact_id, source_ref, payload_digest,
  environment, instance, epoch,
  observed_state, observed_digest, observed_at, conclusion: 'active',
  native_operation_ref, maintenance_plan_id,
  stop_new_calls: 'confirmed', inflight: 'drained'
}
```

The observed state is the exact approved payload, not a Boolean. Receipt/observation are current (five-minute maximum), observed at or after this activation request, bound to exact instance/epoch and original maintenance plan. Native projection reads revalidate the current independent observation; stale proofs block current use. An explicit historical version reads the retained snapshot, not a newly inferred price.

Root receipt ingress must remain explicitly authority-configured; code does not invent a native issuer or permit arbitrary browser evidence registration. **External/native activation remains unexecuted** in this round.

## APIs for root integration

```ts
featureFlagEnabled(state, deps, scope, defaultEnabled = false): boolean
runDataRetentionWorker(state, deps, {limit?: number} = {}):
  {processed, skipped, policy_id, complete_for_scan}
approvedIdentityPolicy(state, deps): DomainRecord | undefined
approvedNativeConfigProjection(state, deps, kind, configId?, at?): DomainRecord | undefined
assertConfigActivationReplay(context, operationId): void
```

`complete_for_scan` reports bounded candidate enumeration, **not** legal retention completeness or authorization to delete preserved/unknown copies. Default batch size is 100, maximum 1,000; cursor state prevents protected first-page rows from starving later safe candidates.

Activation snapshots are append-only under `config_snapshot/<config_id>` and include exact payload, source, digest, confirmation boundary and proof IDs. Retirement updates lifecycle metadata only. Rollback is a new draft + new independent approval + the same effect-confirmation path, never a destructive overwrite of a historical snapshot. Old financial objects are not visited or repriced by these configuration transitions.

Root must call `assertConfigActivationReplay` before returning cached config command results. Permanent idempotency is not authorization to replay after revoked approval, source swap, policy expiry or stale current native proof.

## Validation evidence

Executed on the local Windows Node toolchain, without full build:

```text
node node_modules/vitest/vitest.mjs run tests/integration/config-runtime.test.ts --maxWorkers=1 --minWorkers=1
15 tests passed / 15; exit 0 (latest focused run: 6.79 s).

node node_modules/typescript/bin/tsc -p packages/domain/tsconfig.json --noEmit --incremental false --composite false --pretty false
exit 0
```

The new fixture is isolated (no import of existing test modules). Initial identity bootstrap uses actual domain request/decide approval functions with distinct users. Subsequent config requests, decisions, approvals and activations use `PlatformEngine`; protected operations use genuine locally signed EC WebAuthn assertions verified through `WebAuthnService`. No manually assigned approved owner flags or synthetic step-up rows are used.

Tests compare consumer values before/after (Boolean value, exact native projection payload, bounded removal/content expiry, state identity session TTL), immutable snapshots across rollback and preserved finance/audit/proof/unknown copies. Negative cases cover human authority, wrong epoch/config/value, undrained native execution, browser source, stale observation, source swapping, unimplemented/wildcard scopes, opaque YAML fields, invalid preservation bounds, expired/revoked/tampered authority and missing step-up.

An adjacent regression command also ran domain/evidence/risk/projection suites plus the new suite: **132/135 passed**, with three concurrent projection/filter failures at `projections-remediation.test.ts:155`, `:219`, `:240` reported to root. These are not represented as a passing full regression. Root owns final shared verifier composition/build/type review. The later section below records the actual authorized consumer wiring and its executed effect tests, superseding the initial helper-only boundary.

## Authorized actual consumer integration (completed after initial freeze)

- **Exports:** [export service](../../packages/domain/src/export-service.ts) checks `featureFlagEnabled(...,'exports',true)` both when creating a new consumer usage export and while generating a queued artifact. Existing ready downloads keep their normal owner/session/permission/expiry/content-integrity authorization; the feature switch does not retrospectively invalidate them.
- **Snapshots:** [pagination](../../packages/domain/src/pagination.ts) checks `query_snapshots` only on creation. Existing signed immutable cursors continue to work until normal expiration/scope revocation.
- **Identity:** [auth lifecycle](../../apps/api/src/auth-lifecycle.ts) resolves `approvedIdentityPolicy` from state once a managed policy has been published; it fails closed rather than silently falling back to deployment JSON after retirement, revocation or source failure. The unchanged deployment policy provides X callback/client pins, notification provider/origin/key pins and action/evidence allowlist ceilings. Provider secrets, request origins, RP origin and OIDC configuration are never replaced by a browser policy.
- **Session behavior:** [auth service](../../apps/api/src/auth-service.ts) actually issues cookies/state using approved runtime TTL and policy digest. Session reads/heartbeat revalidate policy; rotation preserves the prior absolute expiration and sends only its remaining cookie lifetime. Old sessions cannot gain time from a later policy.
- **Mid-flow changes:** OAuth app/ops transactions, WebAuthn challenges, identity bootstrap/recovery/contact transitions store the full `identityPolicyDigest`. Begin/claim/final commit check exact matching current digest; changing a policy under the same version string is not sufficient to complete an old challenge.
- **Retention worker:** [local task runtime](../../apps/worker/src/local-task-runtime.ts) exports `runDataRetentionRuntimeOnce(store,deps,limit=100)`. This runs one `local_maintenance` proposal with body `{policy_id,payload_digest,limit}` and exactly one state transaction, separate from weekly finance. A managed retention configuration disables old untyped export/snapshot cleanup paths, including read-time cleanup. Invalid/revoked managed policy never falls back to legacy deletion. Expired views/downloads remain blocked by their own expiry even when protected stored content must be preserved.
- **Independent persistence:** [maintenance replay](../../packages/db/src/local-maintenance-replay.ts) requires an authoritative unchanged before-state, exact typed fields, current unexpired policy/source/approval and independently looked-up original `config_review` receipts. It compares all issuer/method/namespace/source/digest/time/raw commitment facts before replaying only bounded `runDataRetentionWorker`. Root's shared verifier remains responsible for the final full-state/unit equality check; no after-state authorization was added.

### Conservative retention limitation demonstrated by actual producers

A real `snapshotPage` nonfinancial metadata copy is deleted after its approved age and expiry. A real generated usage export currently includes debit-receipt coverage/gap fields even with zero rows; the conservative preservation guard therefore **skips physical deletion** of that proof-bearing copy, retaining all digest/coverage/history. Tests confirm this behavior rather than weakening the guard to make a deletion counter pass. `complete_for_scan=true` is not a claim that all retention obligations are satisfied. Original financial/audit/receipt/unknown records remain untouched.

### Latest executed results

```text
node node_modules/vitest/vitest.mjs run tests/integration/config-consumers.test.ts tests/integration/config-runtime.test.ts --maxWorkers=1 --minWorkers=1
23 / 23 passed (8 actual consumer tests + original 15); exit 0; 6.03 s

node node_modules/vitest/vitest.mjs run tests/integration/config-consumers.test.ts tests/integration/config-runtime.test.ts apps/api/src/auth-service.test.ts apps/api/src/webauthn-service.test.ts apps/api/src/identity-service.test.ts apps/api/src/ops-auth.test.ts apps/api/src/contact-channel.test.ts apps/api/src/composition-identity.test.ts --maxWorkers=1 --minWorkers=1
71 / 71 passed, eight files; exit 0; 16.67 s

node tests/integration/fixtures/check-config-consumers-types.mjs
source-alias-no-emit-strict; 11 scoped roots; diagnostics 0; exit 0
strict=true; noUncheckedIndexedAccess=true; exactOptionalPropertyTypes=true; noEmit=true
Uses actual @fastify/cookie type augmentation and source aliases, not stale package dist or a build.

node node_modules/typescript/bin/tsc -p packages/domain/tsconfig.json --noEmit --incremental false --composite false --pretty false
exit 0
```

Actual consumer evidence covers export create/generate blocking plus ready download continuity, snapshot create blocking plus old cursor continuity, state-selected 120-second session lifetime and unchanged absolute expiry with 90-second remaining rotation cookie, forbidden X origin/client and action allowlist widening, genuine signed WebAuthn mid-flow digest change rejection, producer-created snapshot deletion and proof-bearing export preservation, one typed maintenance transaction and exact independent replay state equality. Independent lookup is backed by separately retained original signed fixture receipts, not a newly trusted clone of aggregate evidence. Missing receipts, source swap and revoked policy fail closed.

No network, external auth provider, DB, native activation, installation, browser, virtualization or full build was run during this continuation. Production normalized persistence and external/native confirmation are not claimed by these bounded source/fixture tests.

## Additional independent config-command source guard

The root-authorized bounded addition is [config-source-validation.ts](<../../packages/db/src/config-source-validation.ts>) with eight [focused tests](<../../tests/integration/config-source-validation.test.ts>). It exports `requireRuntimeConfigCommandSources(state,operationId,input,environment,now,lookup): Promise<void>` for root's engine verifier before current-time shadow replay. It handles only `decideConfig` / `activateConfig` and the six newly managed kinds. No existing domain/source validators or shared verifier source were changed by this addition; root connected the hook separately.

The guard independently re-obtains current original config reviews and every approval evidence reference; compares raw commitment, issuer/method, namespace, source, exact target/payload and time against the aggregate projection; and binds the full exact reviewed artifact identity, schema, environment, payload, source and review manifest. Approved human review is accepted only for review/policy document authority, never as native activation authority. An issuer/receipt becoming expired, revoked, unavailable or substituted causes rejection even when aggregate state still says verified.

Identity additionally revalidates the original `activateIdentityPolicy` version/digest approval document. Pricing separately revalidates original catalogue artifact/review/approval sources. Native activation candidates require independently authenticated service authority, exact current instance/epoch, maintenance plan, observed payload/digest and five-minute freshness. No native receipt means only the existing pending domain transition remains possible: this hook does not create an issuer, perform a native write, overlay prices or claim completion.

```text
node node_modules/vitest/vitest.mjs run tests/integration/config-source-validation.test.ts --maxWorkers=1 --minWorkers=1
8 / 8 passed; exit 0; test execution 353 ms (first collection elapsed 94.28 s)

node tests/integration/fixtures/check-config-consumers-types.mjs
managed job bash-8e25b208b3b54ff6 completed exit 0
source-alias-no-emit-strict; roots 11; diagnostics 0; strict/noUncheckedIndexedAccess/exactOptionalPropertyTypes enabled
```

Frozen SHA-256 additions:

- `packages/db/src/config-source-validation.ts`: `2c98b1d021f637a0b312acb503c1c587d7dd92b19a296773f8a41b71570fe4b3`
- `tests/integration/config-source-validation.test.ts`: `72c3608f157d82ff3b38865cd858dcafa3c48ef1ec568846c9d0caf97d7ddd67`

The tests cover valid signed/human review; missing/revoked/expired originals; aggregate issuer/method/epoch/source/raw/payload substitutions; actual artifact identity/schema/environment/value/source substitutions; pending without native evidence; exact authenticated native proof and missing source; rejection of human/wrong-native-namespace/stale/nonexact native facts; identity original policy document expiry/target mismatch; and missing original pricing catalogue review. The guard itself is asserted read-only. External/native execution and real PostgreSQL persistence remain **not run**, not completed by passing these fixture tests.
