# Plugins branch — server integrations and SDKs, not a browser extension

[中文](<README.md>) · [Sub2API SDK](<../../../packages/sub2api-adapter/README.en.md>) · [Payment SDK](<../../../packages/payment-adapters/README.en.md>) · [Worker](<../../../apps/worker/README.en.md>)

**The repository currently ships no Chrome extension, extension manifest/background/content script or plugin UI.** Plugins is a branch/documentation focus for server-side Sub2API/payment SDKs and connectors, not native Grok UI or a modified/forked kernel. A developer-page/documentation screenshot is not a running plugin screenshot.

## Branch/workdir separation

Keep the complete monorepo: business gates, durable claims, signed evidence and API dependencies cannot be reproduced by copying one package. Integrate canonical changes into main before propagating to app/admin/plugins branches. Branch landing pages focus on components without deleting shared source. Separate workdirs need separate ports, environments, state and private configuration; never combine all service secrets in one environment.

## Integration map

| Boundary | Implementation and responsibility |
| --- | --- |
| BFF/API | Same-origin identity/authorization/business control plane, native read/user delegation, without generic admin/billing or worker write keys |
| Sub2API SDK | Fixed HTTP contracts, lossless IDs/money, capability manifests, scope-bound secrets and single-dispatch interfaces, not native DB access |
| read/provision/supply/credit worker | One NATIVE_WORKER_PROFILE per process, with durable claim/send fence/CAS |
| refund_control | Standalone writer CLI, separate from the refund source attestor, not a normal worker profile |
| source-verifier | Independent read-only source plus signer/registry, not a runtimeBindingSchema profile or worker-self-reported original proof |
| Standalone key create/delivery | bff binding, separate credentials and secret/receipt/delegation stores, without inventing a key_create enum |
| Payment SDK/worker | Disabled defaults; synthetic mock and controlled signed connector, not a built-in named cash channel |
| Normalized verifier/source registry | Independent authoritative prepare-unit and original signed receipt sources; callers cannot prove themselves with shared authority |

[SDK types](<../../../packages/sub2api-adapter/src/types.ts>) allow NativeClientConfig.profile values bff/read/provision/supply/credit/refund_control/bonus_issue/source-verifier. [Runtime bindings](<../../../packages/sub2api-adapter/src/capability-manifest.ts>) allow only bff/read/provision/supply/credit/refund_control/bonus_issue, and the [normal native worker](<../../../apps/worker/src/native-runtime.ts>) accepts read/provision/supply/credit. These enums are not interchangeable.

## Build and actual standalone CLIs

From the monorepo root with Node.js 24 / pnpm 10.34.9 and installed dependencies:

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs --filter @anygrok/sub2api-adapter build
node scripts/pnpm.mjs --filter @anygrok/payment-adapters build
node scripts/pnpm.mjs --filter @anygrok/worker build
~~~

Packages are private workspace packages, with source exports by default and compiled output under the production condition. Their READMEs document actual exports, money/outcome types and configuration examples without fake credentials; this page does not duplicate unsafe enabled/verified examples.

Actual standalone commands (paths are operator-controlled private placeholders, not bundled configuration):

~~~bash
node --import tsx apps/worker/src/native-key-create-main.ts --check-config /absolute/private/key-create.json
node --import tsx apps/worker/src/refund-control-main.ts --check-config /absolute/private/refund-control.json
node --import tsx apps/worker/src/native-source-attestor-main.ts --check-config /absolute/private/source-attestor.json
~~~

Each also accepts --serve, which requires separate authorization. [Worker](<../../../apps/worker/README.en.md>) explains check strength: check-config is not production readiness; some checks read operator signer/manifest files but connect to no DB/native service. This task ran none and read no secrets. There is no --profile plugins, --verify-live or extension-install command.

## Configuration domains, names/references only

| Process | Variables/template |
| --- | --- |
| API/BFF | NATIVE_RUNTIME_CONFIG, NATIVE_CAPABILITY_PUBLIC_KEYS, SUB2API_READ_KEY; [API-only template](<../../../deploy/env.production.example>) |
| Native worker | NATIVE_WORKER_PROFILE and matching NATIVE_<PROFILE>_CONFIG/KEY; [read](<../../../deploy/env.worker-read.example>) / [provision](<../../../deploy/env.worker-provision.example>) / [supply](<../../../deploy/env.worker-supply.example>) / [credit](<../../../deploy/env.worker-credit.example>) |
| Native evidence/scanner | NATIVE_EVIDENCE_RUNTIME_CONFIG, NATIVE_EVIDENCE_ATTESTOR_TOKEN, NATIVE_EVIDENCE_REGISTRY_TOKEN, NATIVE_USAGE_SCAN_SOURCE_CONFIG, NATIVE_USAGE_SCAN_SOURCE_READ_KEY |
| Payment | PAYMENT_CONNECTOR_POLICY, PAYMENT_REQUEST_PRIVATE_KEY; [payment template](<../../../deploy/env.worker-payment.example>) |
| Standalone writer/source | REFUND_CONTROL_*, NATIVE_KEY_CREATE_*, NATIVE_SOURCE_*; exact variables/file schemas in [Worker entries](<../../../apps/worker/README.en.md>) |
| Verifier | Clients use NORMALIZED_VERIFIER_ENDPOINT/SERVICE_TOKEN; NORMALIZED_USAGE_READ_KEY belongs only to the independent verifier, never API/workers |

The [root .env index](<../../../.env.example>) is deliberately blank and must not be sourced wholesale. Configuration references, signed policies and public keys may be documented; real tokens/private keys/native JWTs/passwords/key plaintext never belong in source, frontend, logs, tickets or media. Scopes must also match environment/instance/epoch, native commit/artifact, config digest, adapter/schema, expiry and current business approvals.

## Execution and recovery rules

- Native RemoteOutcome.effectState is none/confirmed/unknown; connectors return receipt/unknown. HTTP 200, balance differences, usage rows and SDK mocks are not transaction-level financial proof.
- Persist the frozen original operation/actor/key/payload/send_fence before network. Apply afterward only with the same fence, CAS, current policy, unexpired/unrevoked evidence and every gate. Memory dispatch/replay stores are test-only.
- Timeout, write 401, interrupted stream or lost receipt is unknown. Query the original reference, never replace keys to resend. Native credit-operation query is explicitly unsupported; hold without proof instead of inventing endpoints.
- Continuously check key/delegation/authorization/evidence expiry. Lost one-time delivery permits neither redisplay nor recreation. Scheduling pause is not upstream revocation or proof all in-flight work stopped.
- Real supply needs commercial permission, lawful sharing terms, privacy isolation and cash isolation. Real collection/refund/payout needs channel approval, KYC and independent cash acceptance. Frontend gates and synthetic manifests cannot bypass those conditions.

## Visible media: developer/integration documentation, not plugin UI

![Server integration reference](<../../media/screenshots/integrations.png>)
![Integration demonstration](<../../media/gif/integrations-flow.gif>)

These stable paths are filled by real-page recording workflows. Missing files are not completed evidence. Actual entries are site http://127.0.0.1:5173/developers, APP 5174, Admin 5175 and API 4100. Demonstrations show public documentation/control-plane pages, not an installed extension, native request or cash transaction.

## Sources and acceptance status

[Sub2API SDK](<../../../packages/sub2api-adapter/README.en.md>) · [Payment SDK](<../../../packages/payment-adapters/README.en.md>) · [Native wiring](<../../development/native-connection.md>) · [Runbook](<../../remediation/v05-runbook.md>).

Real PG/Redis, IdP, native authorization/cache/isolation/billing, payment channels, cash/KYC and legal permission verification were NOT_RUN in this documentation task. Source, synthetic tests and page media establish only their respective scopes. An SDK specification is neither a native kernel fork nor production readiness.
