# @anygrok/sub2api-adapter — server-side native boundary SDK

[中文](<README.md>) · [Integration branch](<../../docs/branches/plugins/README.en.md>) · [Worker](<../../apps/worker/README.en.md>)

This package adapts AnyGrok to approved Sub2API HTTP contracts. It does not fork/change the native kernel, access the native database, or provide a Chrome extension, browser plugin UI or native Grok UI. It is a private workspace package: public exports means its package API, not a published npm release.

## Build and exports

From the root with Node.js 24 / pnpm 10.34.9 and installed dependencies:

~~~bash
node scripts/pnpm.mjs --filter @anygrok/sub2api-adapter typecheck
node scripts/pnpm.mjs --filter @anygrok/sub2api-adapter build
~~~

[Package configuration](<package.json>) resolves TypeScript source by default and compiled JS/types under the production condition. The [entry](<src/index.ts>) exports:

| Group | Actual surface |
| --- | --- |
| Client/types | NativeSub2ApiClient, NativeSub2Api, NativeClientConfig, RemoteOutcome, WriteOperation, SingleDispatchStore and DTOs |
| Capability | runtimeBindingSchema, verifyNativeCapabilityManifest, canonicalNativeJSON, nativeConfigDigest, RuntimeBinding, NativeScope |
| Runtime policy | loadNativeRuntimePolicy, readBoundedNativeJSON |
| Secrets | sealNativeSecret, openNativeSecret, FileKeySecretStore, KeySecretStoreError and scope/metadata types |
| Raw usage | createNativeUsageReadSource and NativeUsageReadSource/Query/RawPage |
| Synthetic/safety | MockNativeSub2ApiClient, mockNativeConfig, MOCK_NATIVE_ACTORS, MemorySingleDispatchStore, NativeBoundaryError, unixSecondsToRFC3339 |

[NativeSub2Api](<src/types.ts>) covers consumer create/get/alias lookup, user login/refresh, key list/create/update/revoke, balance add/subtract, usage pages, Grok auth-url/exchange, quarantine creation, account read/list/schedulability, group configuration and capability reads. queryCreditOperation is explicitly unsupported and sends no invented receipt request. Optional configureAccount/stopConsumer follow the actual interface and implementation.

## Grok supply snapshots

Optional readGrokUsage requires explicit grokUsageReadback, native.supply.observation and supply/source-verifier profiles. It GETs a fixed account, preserves int64 strings and filters billing/credentials/raw errors while retaining fixed error markers. The native GET may probe upstream; counters establish neither included allowance nor entitlement. See [observation deployment and evidence](<../../docs/guides/supply-observation.en.md>).

## Outcomes, numbers and secrets

- NativeId, counts and money lexemes use strings at the boundary; lossless JSON preserves int64/decimal values. Never convert through Number(). Specific native numeric request fields follow the wire contract rather than display-string formatting.
- RemoteOutcome.effectState is exactly none / confirmed / unknown. A successful read with none is an observation, not a failure. Confirmed describes that mutation response only, not cache propagation, stopped in-flight calls, upstream revocation or financial proof.
- Timeout, lost response, write 401, invalid success body and transport failure preserve unknown. Controlled read refresh/GET behavior does not authorize generic HTTP retries on writes.
- Login returns a private sessionRef, not JWTs; create returns a controlled key reference and independent authorized one-time plaintext delivery. Expiry, consumption, restart and uncertainty cannot be recovered by redisplay or another create.
- Construction fixes the destination; method/path allowlists, redirect refusal, time/size bounds and fixed redacted errors constrain transport. No user URL, native-body forwarding or arbitrary proxy. Operators still own egress/DNS/ACL controls.

## Exact profiles and capabilities

Signed runtime bindings/policies support bff, read, provision, supply, credit, refund_control, bonus_issue. The normal native worker accepts only read/provision/supply/credit. source-verifier exists only in NativeClientConfig for the separate read-source process and is not in runtimeBindingSchema. The standalone key-create executor uses a bff binding, not a new key_create profile.

Bindings include environment, instance, epoch, native_commit, native_artifact_sha256, config_sha256, adapter_version and schema_version. Manifests also bind scopes, signature, execution evidence and expiry. Static configuration or handwritten passed/verified values are not authorized test evidence. Production rejects synthetic manifests by default; the business layer must continually check revocation, current policies/gates and target digests as well.

Dedicated bonus_issue permits only a fixed native balance POST add, requiring native.bonus.issue, private original-response capture and fresh business admission after the permanent transport fence. It cannot be reused for credit/read/subtract. HTTP200 establishes the exact add acknowledgement, not an upstream transaction ID or native bonus bucket. See [bonus deployment](<../../docs/guides/bonus-issue.en.md>).

## Read-only configuration example: no fake credential or write switch

This verifies an operator-provided read policy and constructs a read client. It sends no request and enables no writes. Environment values are deployment references, not sample tokens:

~~~ts
import { loadNativeRuntimePolicy, NativeSub2ApiClient } from '@anygrok/sub2api-adapter';
const required = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error('Missing operator configuration: ' + name);
  return value;
};
const loaded = await loadNativeRuntimePolicy(
  required('NATIVE_READ_CONFIG'), 'read',
  JSON.parse(required('NATIVE_CAPABILITY_PUBLIC_KEYS')),
);
const client = new NativeSub2ApiClient({
  baseURL: loaded.policy.base_url, profile: 'read',
  capabilityScopes: loaded.capabilities.scopes,
  capabilityExpiresAt: loaded.capabilities.expiresAt,
  credentials: { read: { apiKey: required('NATIVE_READ_KEY'), actor: 'native-read' } },
});
client.close();
~~~

This minimal example does not enable private-network egress. Actual production factories apply approved network policy; examples do not replace them. See the [read template](<../../deploy/env.worker-read.example>), [API template](<../../deploy/env.production.example>) and [root variable index](<../../.env.example>). Provision/supply/credit receive only their own CONFIG/KEY domain. Separate refund_control, source-verifier and key-create domains are described in [Worker](<../../apps/worker/README.en.md>). Never combine BFF, admin/billing, payment signer or all profiles' credentials.

## Write safety and business evidence

All writes, including login/refresh session creation, default off. Real factories inject write policy and a durable SingleDispatchStore only after signed approvals and prerequisites. Do not bypass gates by copying enabled/verified flags. Storage must atomically reserve operationId and actor+idempotencyKey with the exact payload fingerprint; unknown reservations never expire automatically. MemorySingleDispatchStore is test/demo only.

Supply requires approved official/market/quarantine isolation, no ungrouped/cross-group fallback and separate commercial/privacy/cash permissions. Quarantine creation does not imply stopped scheduling: pause, read back and independently verify through the approved workflow. Native usage is explicitly an observation with debitReceipt=false; balance observations or HTTP success cannot release earnings. Sensitive apply also requires the same send fence, CAS, current approvals, signed source, expiry/revocation and all gates.

## Validation and references

[Client](<src/client.ts>) · [HTTP boundary](<src/http.ts>) · [Capability](<src/capability-manifest.ts>) · [Runtime policy](<src/runtime-config.ts>) · [Client tests](<src/client.test.ts>) · [Native wiring](<../../docs/development/native-connection.md>) · [Runbook](<../../docs/remediation/v05-runbook.md>).

Real native, PG/Redis, IdP, payment, privacy/cache/isolation/billing tests were NOT_RUN in this documentation task. Historical technical guides describe their own source/evidence periods; current exports and factories are wiring authority. The plugins branch is a server-integration documentation/delivery focus retaining the monorepo, not a native kernel fork or Chrome plugin.
