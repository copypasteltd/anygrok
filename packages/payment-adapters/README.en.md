# @anygrok/payment-adapters — default-off server payment contracts

[中文](<README.md>) · [Integration branch](<../../docs/branches/plugins/README.en.md>) · [Worker](<../../apps/worker/README.en.md>)

This private workspace package provides payment/payout interfaces, synthetic mocks and a controlled external connector protocol. It has no Chrome extension/plugin UI and no built-in Stripe, WeChat, Alipay or bank channel. An SDK boundary is not a ledger, custody license, payout permission or validated cash capability.

## Build and actual exports

From the monorepo root with Node.js 24, pnpm 10.34.9 and installed dependencies:

~~~bash
node scripts/pnpm.mjs --filter @anygrok/payment-adapters typecheck
node scripts/pnpm.mjs --filter @anygrok/payment-adapters build
~~~

[Package configuration](<package.json>) uses TypeScript source by default and compiled output under the production condition. The [entry](<src/index.ts>) and [connector](<src/connector.ts>) export:

| Export | Contract |
| --- | --- |
| PaymentProvider, PayoutProvider, ProviderOutcome | create/query/verifyWebhook and send/query; none / confirmed / unknown effects |
| DisabledPaymentProvider, DisabledPayoutProvider, createDefaultPaymentProvider, createDefaultPayoutProvider, disabledPaymentProvider, disabledPayoutProvider | Truly disabled defaults, without silent fallback to mock |
| MockProvider, MockWebhookVerifier, MemoryMockReplayStore, signMockWebhook | Synthetic, network-free, mock:true; not any named channel's signature protocol |
| connectorPolicySchema, connectorMoneySchema, connectorIntentSchemas, connectorCommandSchema, connectorRequestSchema, connectorReceiptSchema, connectorPayloadSchemas | Strict policies, money, frozen intents, requests and signed receipts |
| createPaymentConnector, ConnectorError, connectorCanonical, connectorDigest, connectorPolicyDigest | Controlled connector factory, digests and fixed errors |
| PaymentConnector, ConnectorCommand, ConnectorPolicy, SignedConnectorReceipt, ConnectorResult and related types | Typed send/original-query/receipt-verification boundary |

## Two money schemas and outcome semantics

The mock/provider PaymentRequest/PayoutRequest uses positive integer-string amountMinor and three-letter currency. Never pass JS numbers. Controlled connector money uses decimal-string amount, currency_config_id and monetary_scale_version_id, with currency defined by approved policy. Do not conflate these wire schemas.

ProviderOutcome.effectState is independent of payment status: a successful query with none is not a failed query, and confirmed does not establish receipt of funds, committed ledgers or withdrawability. ConnectorResult is exactly kind=receipt or kind=unknown. A receipt still requires signature/namespace/intent/money verification and independent business apply.

## Configuration example: disabled first, operator assembly later

Missing configuration remains disabled. This server-only example constructs objects but sends no payment:

~~~ts
import { readFile } from 'node:fs/promises';
import { createDefaultPaymentProvider, createDefaultPayoutProvider,
  createPaymentConnector, connectorPolicySchema } from '@anygrok/payment-adapters';
const payment = createDefaultPaymentProvider();
const payout = createDefaultPayoutProvider();
const disabledConnector = createPaymentConnector(undefined);
// Operators supply approved policy and key in the isolated payment-worker domain.
const policyPath = process.env.PAYMENT_CONNECTOR_POLICY;
const policyText = policyPath ? await readFile(policyPath, 'utf8') : undefined;
const privateKey = process.env.PAYMENT_REQUEST_PRIVATE_KEY;
const connector = policyText && privateKey
  ? createPaymentConnector(connectorPolicySchema.parse(JSON.parse(policyText)),
      { request_private_key: privateKey })
  : undefined;
~~~

There is no fake token, generated approval or hardcoded verified flag. Policy enabled does not replace the [payment runtime](<../../apps/worker/src/payment-runtime.ts>) checks of current approvals, versions, gates, liabilities, frozen send fences and independent original-evidence persistence. See the [payment-only template](<../../deploy/env.worker-payment.example>). Actual PAYMENT_CONNECTOR_POLICY file/loading behavior follows the [service runtime](<../../apps/worker/src/service-runtime.ts>); the example only shows the SDK's accepted JSON object, not a complete service environment loader. Never source the [blank variable index](<../../.env.example>) wholesale.

## Controlled protocol and trust boundary

- command.operation_kind is create_payment / payout / refund; execute mode is send_once / query_original. Request actions also include query_create_payment / query_payout / query_refund.
- The fixed HTTPS origin uses /v1/payments, /v1/payouts, /v1/refunds and their /query paths. No arbitrary user URLs, redirects or IP/localhost/internal destinations. Checkout URLs must match approved checkout origins.
- Ed25519 signs exact request bytes and verifies exact response envelope bytes. Validation includes authority validity, current policy expiry, environment/instance/epoch, target/intent digest, subject, merchant/channel, currency/scale and original-operation binding.
- Receipt payload kinds are checkout_session, payment_receipt, payout_receipt, refund_receipt, connector_status. Pending/not_found does not prove the original write ineffective. Payout definitively_not_paid requires the corresponding finality conditions; a single not-found query cannot release liability.
- Timeouts, disconnects, oversized/invalid responses and unconfirmed signatures yield unknown. send_once is not an SDK-owned durable idempotency guarantee: business workers/stores own durable claims, fences and deduplication.
- Recovery uses query_original only. Never change keys to resend uncertain payments/payouts/refunds. CAS, approvals, evidence expiry/revocation and current state must be rechecked rather than reusing old permission automatically.

## Mock webhook is not a production signature

The mock signs HMAC-SHA256(timestamp + '.' + raw bytes), verifies before JSON parsing, and checks merchant/order/transaction/amount/currency, time window, mock:true and new/duplicate/conflict replay disposition. MemoryMockReplayStore and MockProvider in-memory state are test-only. Production needs durable inboxes, unique constraints, channel-source verification and financial accounting.

## Sources, media and NOT_RUN

[Interfaces/mock](<src/index.ts>) · [Connector](<src/connector.ts>) · [Connector tests](<src/connector.test.ts>) · [Provider tests](<src/payment.test.ts>) · [Runbook](<../../docs/remediation/v05-runbook.md>).

[Integration screenshot](<../../docs/media/screenshots/integrations.png>) / [Integration flow GIF](<../../docs/media/gif/integrations-flow.gif>) are stable repository media acceptance paths. This SDK has no plugin page; a documentation/developer-page demonstration is not an installed extension or a transferred payment.

Real PG/IdP, payment channels, cash/refund/payout, KYC and native integration were NOT_RUN in this documentation task. Market-sharing legality, upstream terms and privacy/cash isolation require separate assessment. Mock/source results do not become production signature acceptance. Component branches retain the monorepo and receive canonical main changes.
