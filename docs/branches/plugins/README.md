# Plugins 分支 — 服务端集成与 SDK，不是浏览器扩展

[English](<README.en.md>) · [Sub2API SDK](<../../../packages/sub2api-adapter/README.md>) · [Payment SDK](<../../../packages/payment-adapters/README.md>) · [Worker](<../../../apps/worker/README.md>)

**当前仓库没有 Chrome 扩展、manifest/background/content-script 交付或插件 UI。** plugins 是服务端 Sub2API/payment SDK 与连接器的分支阅读焦点，不是原生 Grok UI，不改/fork 原生 kernel。不要把开发者页或集成文档截图叫作插件运行截图。

## 分支与工作目录

分支保留完整 monorepo，SDK 的业务 gate、持久 claim、签名证据和 API 依赖不能通过只复制一个包重建。先在 main 规范合并，再传播到 app/admin/plugins 组件分支；分支首页聚焦组件，不删除共享源码。独立 workdir 需独立端口、业务环境、state 和私有配置；不把所有服务秘密合并到一个 env。

## 集成地图

| 边界 | 当前实现与责任 |
| --- | --- |
| BFF/API | 同源身份/授权/业务控制面；原生只读/用户委托，不持有通用 admin/billing 或 worker 写 key |
| Sub2API SDK | 固定 HTTP 契约、lossless ID/金额、能力清单、scope-bound secret、单次 dispatch 接口，不访问 native DB |
| read/provision/supply/credit worker | 各进程一个 NATIVE_WORKER_PROFILE，持久 claim/send fence/CAS 后执行特定任务 |
| refund_control | 独立 writer CLI，与独立 refund source attestor 分离；不是通用 worker profile |
| source-verifier | 独立只读 source + signer/registry；不是 runtimeBindingSchema 的 profile 值，不能用 worker 自报补造原始证据 |
| 独立 Key create/delivery | bff capability binding、独立凭据及 secret/receipt/delegation stores，不创建 key_create 枚举 |
| Payment SDK/worker | 默认关闭；合成 mock 与受控签名 connector，不内置命名现金渠道 |
| normalized verifier / source registry | 独立 authoritative prepare-unit 与原始签名收据来源，不与调用者共用权限证明自己 |

[SDK 类型](<../../../packages/sub2api-adapter/src/types.ts>)的 NativeClientConfig.profile 为 bff/read/provision/supply/credit/refund_control/bonus_issue/source-verifier；[runtime binding](<../../../packages/sub2api-adapter/src/capability-manifest.ts>)仅为 bff/read/provision/supply/credit/refund_control/bonus_issue；[通用 worker](<../../../apps/worker/src/native-runtime.ts>)只接受 read/provision/supply/credit。这些枚举不可互换。

## 启动、构建与真实 CLI

从 monorepo 根，Node.js 24 / pnpm 10.34.9 和依赖已安装：

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs --filter @anygrok/sub2api-adapter build
node scripts/pnpm.mjs --filter @anygrok/payment-adapters build
node scripts/pnpm.mjs --filter @anygrok/worker build
~~~

包是 private workspace 包；默认 source exports，production condition 解析编译输出。原生与支付 SDK 的详细 public exports、金额/结果类型及无假凭据配置示例见各包 README；本页不重复创建不安全的 enabled/verified 示例。

实际独立命令（路径为操作者私有占位，不是随仓库交付的配置）：

~~~bash
node --import tsx apps/worker/src/native-key-create-main.ts --check-config /absolute/private/key-create.json
node --import tsx apps/worker/src/refund-control-main.ts --check-config /absolute/private/refund-control.json
node --import tsx apps/worker/src/native-source-attestor-main.ts --check-config /absolute/private/source-attestor.json
~~~

各入口也接受 --serve，只有独立批准后才运行。[Worker 文档](<../../../apps/worker/README.md>)逐项说明其检查强度：check-config 不是生产 ready，部分会读操作者 signer/manifest，但不连接 DB/native；此文档任务没有执行它们或读秘密。没有 --profile plugins、--verify-live 或扩展安装命令。

## 配置域（只列名称/引用）

| 进程 | 名称/模板 |
| --- | --- |
| API/BFF | NATIVE_RUNTIME_CONFIG、NATIVE_CAPABILITY_PUBLIC_KEYS、SUB2API_READ_KEY；[API 专用模板](<../../../deploy/env.production.example>) |
| 原生 worker | NATIVE_WORKER_PROFILE、对应 NATIVE_<PROFILE>_CONFIG/KEY；[read](<../../../deploy/env.worker-read.example>) / [provision](<../../../deploy/env.worker-provision.example>) / [supply](<../../../deploy/env.worker-supply.example>) / [credit](<../../../deploy/env.worker-credit.example>) |
| 原生证据/扫描 | NATIVE_EVIDENCE_RUNTIME_CONFIG、NATIVE_EVIDENCE_ATTESTOR_TOKEN、NATIVE_EVIDENCE_REGISTRY_TOKEN、NATIVE_USAGE_SCAN_SOURCE_CONFIG、NATIVE_USAGE_SCAN_SOURCE_READ_KEY |
| Payment | PAYMENT_CONNECTOR_POLICY、PAYMENT_REQUEST_PRIVATE_KEY；[payment 模板](<../../../deploy/env.worker-payment.example>) |
| 独立 writer/source | REFUND_CONTROL_*、NATIVE_KEY_CREATE_*、NATIVE_SOURCE_*；精确变量及文件 schema 见 [Worker 入口](<../../../apps/worker/README.md>) |
| verifier | NORMALIZED_VERIFIER_ENDPOINT/SERVICE_TOKEN 供客户端；NORMALIZED_USAGE_READ_KEY 只属于独立 verifier，不能注入 API/worker |

[根 .env 索引](<../../../.env.example>)故意空白且不可整体 source。配置引用、签名 policy/public keys 可以说明；真实 token、私钥、原生 JWT/密码/Key 明文不进仓库、前端、日志、工单或媒体。scope 还需匹配 environment/instance/epoch、native commit/artifact、config digest、adapter/schema、expiry 与当前业务批准。

## 执行与恢复底线

- 原生 RemoteOutcome.effectState 为 none/confirmed/unknown；connector 返回 receipt/unknown。HTTP 200、balance difference、usage row 或 SDK mock 都不是逐笔资金证明。
- 网络前持久冻结原 operation/actor/key/payload/send_fence；网络后按同 fence、CAS、当前 policy、未过期未撤销证据和全部 gate apply。Memory dispatch/replay stores 仅测试用。
- timeout、401 写、断流或丢失回执按 unknown 处理；只查询原引用，不换 key 重发。native credit operation query 明确 unsupported，缺证明保持 hold，不推造 endpoint。
- Key/delegation/授权/证据 expiry 必须持续检查；一次性交付丢失不重显、不重建。供给暂停不等于上游 grant 撤销或所有在途停止。
- 真实供给需要商业许可、共享条款合法性、隐私隔离、cash isolation；真实收款/退款/提现需要渠道、KYC 和独立现金验收。不能用 frontend gate 或 synthetic manifest 绕过。

## 可见媒体：开发者/集成说明，而非插件 UI

![服务端集成说明](<../../media/screenshots/integrations.png>)
![集成说明演示](<../../media/gif/integrations-flow.gif>)

以上是统一真实页面录制发布位置，缺失时不是已录制证据。实际网页入口为官网 http://127.0.0.1:5173/developers、APP 5174、Admin 5175、API 4100。演示展示公开文档/控制面，不表示已安装扩展、真实原生请求或现金交易。

## 来源与验收状态

[Sub2API SDK](<../../../packages/sub2api-adapter/README.md>) · [Payment SDK](<../../../packages/payment-adapters/README.md>) · [原生接线](<../../development/native-connection.md>) · [运行手册](<../../remediation/v05-runbook.md>)。

本次文档工作没有运行真实 PG/Redis、IdP、原生授权/缓存/隔离/计费、支付渠道、现金/KYC 或法律许可验证（NOT_RUN）。源码、模拟测试与页面媒体各自只证明其范围；SDK spec 不等于 native kernel fork，也不等于生产 readiness。
