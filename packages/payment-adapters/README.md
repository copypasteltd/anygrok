# @anygrok/payment-adapters — 默认关闭的服务端支付契约

[English](<README.en.md>) · [集成分支](<../../docs/branches/plugins/README.md>) · [Worker](<../../apps/worker/README.md>)

此 private workspace 包提供支付/出款接口、合成 mock，以及受控外部连接器协议；没有 Chrome 扩展或插件 UI，也没有内置 Stripe、微信、支付宝或真实银行渠道。SDK 是服务器边界，不是资金账本、托管牌照、出款许可或已验收现金能力。

## 构建与实际导出

从 monorepo 根目录，Node.js 24、pnpm 10.34.9、依赖已安装：

~~~bash
node scripts/pnpm.mjs --filter @anygrok/payment-adapters typecheck
node scripts/pnpm.mjs --filter @anygrok/payment-adapters build
~~~

[包配置](<package.json>)默认使用 TypeScript source，production condition 使用编译输出。[入口](<src/index.ts>)与 [connector](<src/connector.ts>)导出：

| 导出 | 契约 |
| --- | --- |
| PaymentProvider、PayoutProvider、ProviderOutcome | create/query/verifyWebhook 与 send/query；effectState 为 none / confirmed / unknown |
| DisabledPaymentProvider、DisabledPayoutProvider、createDefaultPaymentProvider、createDefaultPayoutProvider、disabledPaymentProvider、disabledPayoutProvider | 真正默认关闭的实现，不偷偷回退到 mock |
| MockProvider、MockWebhookVerifier、MemoryMockReplayStore、signMockWebhook | 纯合成、无 network；mock:true，不是某个渠道的签名协议 |
| connectorPolicySchema、connectorMoneySchema、connectorIntentSchemas、connectorCommandSchema、connectorRequestSchema、connectorReceiptSchema、connectorPayloadSchemas | 严格配置、金额、冻结意图、请求及签名收据校验 |
| createPaymentConnector、ConnectorError、connectorCanonical、connectorDigest、connectorPolicyDigest | 受控连接器构造、摘要与固定错误 |
| PaymentConnector、ConnectorCommand、ConnectorPolicy、SignedConnectorReceipt、ConnectorResult 等 | 可类型化的受控发送/原查询/收据验证接口 |

## 两层金额与结果语义

旧 mock/provider PaymentRequest/PayoutRequest 用正整数字符串 amountMinor 与三字母 currency；不要传 JS number。受控 connector 使用 decimal string amount、currency_config_id、monetary_scale_version_id，币种由批准 policy 指定，不能把二者混成同一种 wire schema。

ProviderOutcome 的 effectState 与业务支付 status 分轴：成功 query 的 none 不等于查询失败；confirmed 不等于到账、账本已提交或可提现。ConnectorResult 精确为 kind=receipt 或 kind=unknown；收据仍须验签、核对 namespace/意图/金额并经独立业务 apply。

## 配置示例：先关闭，后由操作者装配

无配置时保持关闭；以下为纯服务端构造，不发起付款：

~~~ts
import { readFile } from 'node:fs/promises';
import { createDefaultPaymentProvider, createDefaultPayoutProvider,
  createPaymentConnector, connectorPolicySchema } from '@anygrok/payment-adapters';
const payment = createDefaultPaymentProvider();
const payout = createDefaultPayoutProvider();
const disabledConnector = createPaymentConnector(undefined);
// 仅操作者在 payment worker 的独立环境提供获批 policy 和私钥。
const policyPath = process.env.PAYMENT_CONNECTOR_POLICY;
const policyText = policyPath ? await readFile(policyPath, 'utf8') : undefined;
const privateKey = process.env.PAYMENT_REQUEST_PRIVATE_KEY;
const connector = policyText && privateKey
  ? createPaymentConnector(connectorPolicySchema.parse(JSON.parse(policyText)),
      { request_private_key: privateKey })
  : undefined;
~~~

示例无假 token、无自动生成批准、无硬编码 verified。policy enabled 仍不代替 [payment runtime](<../../apps/worker/src/payment-runtime.ts>)对当前审批、配置版本、gate、余额责任、冻结 send fence 和独立原始证据持库的校验。参见 [payment-only 环境模板](<../../deploy/env.worker-payment.example>)；PAYMENT_CONNECTOR_POLICY 实际读取方式/文件装载以 [service runtime](<../../apps/worker/src/service-runtime.ts>)为准，上例只演示 SDK 接受的 JSON 对象，不是完整服务环境装载器。不要整份 source [空值变量索引](<../../.env.example>)。

## 受控协议与信任边界

- command.operation_kind 为 create_payment / payout / refund；execute mode 为 send_once / query_original。请求 action 还包括 query_create_payment / query_payout / query_refund。
- 固定 HTTPS origin，路径精确为 /v1/payments、/v1/payouts、/v1/refunds 及各自 /query；不接受用户任意 URL、redirect、IP/localhost/internal 目的地。checkout_url 须匹配获批 checkout origins。
- 原始请求字节由 Ed25519 签名，响应使用相同原始字节 envelope 验签；验证 authority 有效期、当前 policy expiry、环境/instance/epoch、target/intent digest、主体、merchant/channel、币种/scale 和原始操作引用。
- receipt payload 类型为 checkout_session、payment_receipt、payout_receipt、refund_receipt、connector_status；pending/not_found 不证明原写无效。出款 definitively_not_paid 需要对应 finality 约束，不可仅凭一个查无记录释放责任。
- 超时、断连、超长/无效响应、签名无法确认返回 unknown。不要将 send_once 当作 SDK 自带持久幂等保证：durable claim、单次 fence 与防重由业务 worker/store 提供。
- 恢复只 query_original；未知不能换 key 重发支付/提现/退款。CAS/批准/证据过期或撤销后必须按当前状态重新判断，不自动复用旧许可。

## Mock webhook 不是生产签名

Mock 使用 HMAC-SHA256(timestamp + '.' + raw bytes)，校验原始字节后解析 JSON，并核对 merchant/order/transaction/amount/currency、时间窗口、mock:true 与 replay new/duplicate/conflict。MemoryMockReplayStore 和 MockProvider 内存状态只适用于测试；生产需独立可持久化 inbox、唯一约束、渠道来源验证与资金核算。

## 来源、媒体与 NOT_RUN

[接口/mock 源码](<src/index.ts>) · [connector 源码](<src/connector.ts>) · [connector 测试](<src/connector.test.ts>) · [provider 测试](<src/payment.test.ts>) · [运行手册](<../../docs/remediation/v05-runbook.md>)。

[集成说明截图](<../../docs/media/screenshots/integrations.png>) / [集成流程 GIF](<../../docs/media/gif/integrations-flow.gif>)为仓库统一媒体验收位置；SDK 没有插件页面，不可把文档/开发者页演示说成已安装扩展或已转账。

本次文档工作未运行真实 PG/IdP、支付渠道、现金/退款/出款、KYC 或 native 集成（NOT_RUN）。市场共享法律许可、上游条款、隐私/现金隔离须独立评估；mock 和源码通过不能变成生产签名验收。组件分支保留完整 monorepo，main 规范合并后传播。
