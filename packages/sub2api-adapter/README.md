# @anygrok/sub2api-adapter — 服务端原生边界 SDK

[English](<README.en.md>) · [集成分支](<../../docs/branches/plugins/README.md>) · [Worker](<../../apps/worker/README.md>)

此包是 AnyGrok 到已批准 Sub2API HTTP 契约的服务端适配层，不 fork/修改原生内核，不访问原生 DB，不提供 Chrome 扩展、浏览器插件 UI 或 Grok 原生 UI。package 为 private workspace 包；文中的 public exports 指包的导出面，不代表已发布 npm。

## 构建与导出

从根目录，使用 Node.js 24 / pnpm 10.34.9 与已安装依赖：

~~~bash
node scripts/pnpm.mjs --filter @anygrok/sub2api-adapter typecheck
node scripts/pnpm.mjs --filter @anygrok/sub2api-adapter build
~~~

[包配置](<package.json>)默认解析 TypeScript source，production condition 使用编译 JS/types。[入口](<src/index.ts>)导出：

| 导出组 | 实际接口 |
| --- | --- |
| client / types | NativeSub2ApiClient、NativeSub2Api、NativeClientConfig、RemoteOutcome、WriteOperation、SingleDispatchStore 及 DTO |
| capability | runtimeBindingSchema、verifyNativeCapabilityManifest、canonicalNativeJSON、nativeConfigDigest、RuntimeBinding、NativeScope |
| runtime policy | loadNativeRuntimePolicy、readBoundedNativeJSON |
| secret | sealNativeSecret、openNativeSecret、FileKeySecretStore、KeySecretStoreError 及 scope/metadata 类型 |
| raw usage | createNativeUsageReadSource 及 NativeUsageReadSource/Query/RawPage |
| synthetic / safety | MockNativeSub2ApiClient、mockNativeConfig、MOCK_NATIVE_ACTORS、MemorySingleDispatchStore、NativeBoundaryError、unixSecondsToRFC3339 |

[NativeSub2Api](<src/types.ts>)覆盖 consumer create/get/alias lookup，用户 login/refresh，Key list/create/update/revoke，add/subtract balance，usage page，Grok auth-url/exchange，quarantine create，account read/list/schedulable，group 配置与 capability read。queryCreditOperation 明确 unsupported，不请求虚构收据路径。可选 configureAccount/stopConsumer 以接口和当前实现为准。

## Grok供给快照

可选readGrokUsage只在显式grokUsageReadback与native.supply.observation、supply/source-verifier profile下请求固定账户GET。大整数保留字符串，原始错误和billing/凭据过滤；固定错误标记不会误变健康。原生GET可能触发上游探测，不冒称完全无副作用。快照不证明可共享额度或权益。部署与独立证据见[Grok观测指南](<../../docs/guides/supply-observation.md>)。

## 结果、数值与 secret 契约

- NativeId、计数、金额词元在边界使用 string，lossless JSON 保护 int64 和小数；不得先 Number() 再格式化。原生请求的指定 numeric 字段按原契约序列化，不把字符串展示格式当作 wire 格式。
- RemoteOutcome.effectState 精确为 none / confirmed / unknown。成功 read 的 none 是观察，不是失败；confirmed 只说明该远端写响应，不证明缓存传播、在途终止、上游撤权或资金事实。
- timeout、响应丢失、写 401、无效成功体和 transport failure 保持 unknown。只读受控 refresh/GET 与禁止重发写不同，不可套用通用 HTTP retry。
- login 返回私有 sessionRef，不返回 JWT；Key create 返回受控引用，明文交付由独立授权流程一次完成。过期、消费、重启和未知不能通过重显或重新 create 恢复。
- 使用固定构造目标、受限 method/path、拒绝 redirect、限时/限长与脱敏固定错误。不接受用户 URL、native body 透传或任意 proxy。生产仍需部署者的 egress/DNS/ACL 控制。

## profile 与 capability：准确枚举

签名 runtime binding/policy 支持 bff、read、provision、supply、credit、refund_control、bonus_issue；普通 native worker 只接受 read/provision/supply/credit。source-verifier 只在 NativeClientConfig 的独立只读来源进程使用，不在 runtimeBindingSchema 枚举内。Key create 独立执行器使用 bff binding，并不创造 key_create profile。

绑定包含 environment、instance、epoch、native_commit、native_artifact_sha256、config_sha256、adapter_version 与 schema_version；manifest 还绑定 scope、签名、执行证据和 expiry。静态配置或手写 passed/verified 不等于授权测试。生产默认拒绝 synthetic manifest；过期、撤销、当前 policy/gate 与目标摘要还须由业务层持续核查。

专用bonus_issue profile只允许固定原生余额POST add，要求native.bonus.issue、原始响应私有采集和永久transport栅栏之后的最新业务准入回调。不能复用为普通credit、原生读取或subtract。原始HTTP200只证明准确加额ACK，不是上游交易ID／专用赠金bucket；部署见[赠金指南](<../../docs/guides/bonus-issue.md>)。

## 只读配置示例：无假凭据、无写开关

下面只验证部署者提供的只读 policy 并构造 read client，不发起网络、不启用写。环境值为部署引用，不包含示例 token：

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

此最小示例未启用私网 egress；生产实际工厂依据批准网络策略接线，不以示例取代。参见 [read 模板](<../../deploy/env.worker-read.example>)、[API 模板](<../../deploy/env.production.example>)和 [根变量索引](<../../.env.example>)。provision/supply/credit 仅注入本域 CONFIG/KEY；refund_control、source verifier、Key create 的独立域见 [Worker](<../../apps/worker/README.md>)。不要把 BFF、admin/billing、支付 signer 或所有 profile 密钥组合到一个进程。

## 写安全与业务证据

所有写包括登录/刷新会话默认关闭。真正工厂在批准签名和业务前置成立后注入写策略与 durable SingleDispatchStore；不要复制一个 enabled/verified 样例跳过 gate。store 必须原子保留 operationId 及 actor+idempotencyKey 和精确 payload 指纹，unknown reservation 永不自动到期；MemorySingleDispatchStore 只用于测试/演示。

供给必须验证 official/market/quarantine 标准组隔离、无 ungrouped/cross-group fallback、独立商业/隐私/现金许可。quarantine create 不推导已停调度；应按批准流程暂停、回读和独立核验。native usage 明确为 observation/debitReceipt=false，不能单凭账面余额或 HTTP 成功释放收益。敏感 apply 还需相同 send fence、CAS、当前审批、来源签名、expiry/revocation 与全部 gate。

## 验证与文档

[client 实现](<src/client.ts>) · [HTTP 边界](<src/http.ts>) · [capability](<src/capability-manifest.ts>) · [runtime policy](<src/runtime-config.ts>) · [客户端测试](<src/client.test.ts>) · [原生接线说明](<../../docs/development/native-connection.md>) · [运行手册](<../../docs/remediation/v05-runbook.md>)。

本次文档工作未运行真实原生实例、PG/Redis、IdP、支付、隐私/缓存/隔离/计费测试（NOT_RUN）。已存在的历史技术指南记录各自时期的源码/证据范围；当前 exports 与工厂是接线权威。plugins 分支是服务端集成阅读/交付焦点，保留 monorepo，不意味着 native kernel fork 或 Chrome 插件。
