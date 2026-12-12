# AnyGrok Worker — 单职责执行与独立证据进程

[English](<README.en.md>) · [API](<../api/README.md>) · [原生 SDK](<../../packages/sub2api-adapter/README.md>) · [支付 SDK](<../../packages/payment-adapters/README.md>)

Worker 推进持久业务操作、外部单次写、原操作查询、用量扫描、对账、通知与观测。它没有浏览器 UI，也不运行 Grok 原生内核。共享源码不意味着可以把所有 profile 与密钥放到同一进程。

## 启动与 profile

从根目录运行，先准备 Node.js 24、pnpm 10.34.9 和工作区依赖：

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs --filter @anygrok/worker build
node scripts/pnpm.mjs --filter @anygrok/worker typecheck
node scripts/pnpm.mjs --filter @anygrok/worker dev
node scripts/pnpm.mjs --filter @anygrok/worker start
~~~

最后两条是不同运行方式，不是同时执行。start 使用已编译产物及 production exports；生产服务还必须显式设置 production/native/postgres、业务环境、DATABASE_URL 与 REDIS_URL。根 dev 启动器不启动本进程，API 自带 demo tick。demo 只操作合成状态，不能当成真金流验收。

| 选择器 | 精确枚举 | 职责 |
| --- | --- | --- |
| WORKER_SERVICE_PROFILE=native + NATIVE_WORKER_PROFILE | read、provision、supply、credit | 只读扫描/恢复；消费主体开通；供给授权/隔离/调度；受控加额 |
| WORKER_SERVICE_PROFILE | payment、notification、observability、local、reconciliation | 渠道连接器；联系通知；观测/告警；本地任务/恢复；差异扫描 |
| 独立 CLI | refund_control、bonus_issue、source-verifier、Key create | 不属于上述 NATIVE_WORKER_PROFILE 四值，不能伪造为通用 worker flag |

以 [native factory](<src/native-runtime.ts>)、[service factory](<src/service-runtime.ts>)、[主入口](<src/main.ts>)为准。队列只是唤醒提示，DB polling 保留；队列故障不允许绕过业务 claim/send fence。主循环按 tick 防重入，关闭时等待在途执行并清理资源。

## 真实业务PG验收

最新[核心PG验收](<../../docs/remediation/core-pg-2026-12-03/README.md>)已运行开户请求／claim／ready／未知hold、实际scanner分页重开、local worker周结准备／审核后原操作发布／重开去重，23迁移和26项实际检查通过。扫描原文和批准为合成来源，周结为空收益批次，不等于真实上游、非零分润或出款验收。

[原生PG指南](<../../docs/guides/postgres-native-acceptance.md>)记录低权runtime、独立verifier与只读source的真实数据库验收，含单次赠金准入／入账与重开。21迁移、23项实际检查、重启和dump恢复通过；不代表所有worker状态、生产目标或真实上游资金通过。

## 新赠金发放与原始回执

[隔离赠金部署](<../../docs/guides/bonus-issue.md>)使用独立[writer入口](<src/bonus-issue-main.ts>)和[只读原始source签名入口](<src/bonus-issue-source-main.ts>)。新批准政策与精确原intent、单次admission、私有永久日志和当前原始registry缺一不可；日志锁／fsync等待之后仍重新核验授权。历史未知命令不重发，单笔恢复不触碰其他命令，writer无签名私钥。仅正向add；共享余额subtract／convert不启用。

## 供给快照与独立来源

[Grok刷新部署](<../../docs/guides/supply-observation.md>)接通固定原生GET、独立读取/签名、原始registry、capacity_observation与native_supply_refresh、权威重演及原子应用。失败走supply_hold，门禁/批准撤销不阻止固定失败状态落库；成功刷新也不自动共享。没有独立权益/额度证明时保持null。签名方单独持只读来源身份与私钥，worker不持签名钥。

## 配置索引（无秘密值）

[根变量表](<../../.env.example>)不是可整体加载的配置。每个进程只选择对应模板：[read](<../../deploy/env.worker-read.example>)、[provision](<../../deploy/env.worker-provision.example>)、[supply](<../../deploy/env.worker-supply.example>)、[credit](<../../deploy/env.worker-credit.example>)、[payment](<../../deploy/env.worker-payment.example>)、[notification](<../../deploy/env.worker-notification.example>)、[observability](<../../deploy/env.worker-observability.example>)、[local](<../../deploy/env.worker-local.example>)、[reconciliation](<../../deploy/env.worker-reconciliation.example>)。

| 名称/域 | 要求 |
| --- | --- |
| ANYGROK_MODE、ANYGROK_ENVIRONMENT、STORE_DRIVER、DATABASE_URL、REDIS_URL | 生产 native、明确环境、独立业务 PG、队列唤醒；非原生 DB |
| NORMALIZED_VERIFIER_ENDPOINT、NORMALIZED_VERIFIER_SERVICE_TOKEN | 独立 prepare-unit 验证，不把 verifier 的原始 read key 注入 worker |
| NATIVE_WORKER_PROFILE、NATIVE_<PROFILE>_CONFIG、NATIVE_<PROFILE>_KEY | 每进程只选 read/provision/supply/credit 之一，其他域连空值变量也不要注入 |
| NATIVE_CAPABILITY_PUBLIC_KEYS、NATIVE_EVIDENCE_RUNTIME_CONFIG、NATIVE_EVIDENCE_ATTESTOR_TOKEN、NATIVE_EVIDENCE_REGISTRY_TOKEN | 固定签名 manifest 与独立 native 证据验证/注册域 |
| NATIVE_USAGE_SCAN_SOURCE_CONFIG、NATIVE_USAGE_SCAN_SOURCE_READ_KEY | read scanner 使用独立原始只读来源 |
| PAYMENT_CONNECTOR_POLICY、PAYMENT_REQUEST_PRIVATE_KEY | 仅 payment；私钥不属于 BFF 或 native worker |
| CONTACT_SECRET_DIRECTORY、CONTACT_SECRET_KEY_BASE64、NOTIFICATION_REQUEST_SIGNING_KEY_BASE64 | 仅通知所需联系渠道域；与 native 秘密分离 |
| ALERT_DELIVERY_CONFIG_FILE、RECONCILIATION_SCAN_CONFIG、RECONCILIATION_CHANNEL_TOKEN、RECONCILIATION_NATIVE_TOKEN | 分别由相应观测/对账 profile 处理 |
| RECOVERY_RECEIPT_CONFIG、RECOVERY_RECEIPT_TOKEN | 可选原收据恢复，仅 local 或 native read profile；未知不补发 |

## 三个独立入口：参数与检查强度

下面是源码实际接受的两种模式，绝对路径为操作者私有配置占位，不是仓库随附文件：

~~~bash
node --import tsx apps/worker/src/native-key-create-main.ts --check-config /absolute/private/key-create.json
node --import tsx apps/worker/src/native-key-create-main.ts --serve /absolute/private/key-create.json
node --import tsx apps/worker/src/refund-control-main.ts --check-config /absolute/private/refund-control.json
node --import tsx apps/worker/src/refund-control-main.ts --serve /absolute/private/refund-control.json
node --import tsx apps/worker/src/native-source-attestor-main.ts --check-config /absolute/private/source-attestor.json
node --import tsx apps/worker/src/native-source-attestor-main.ts --serve /absolute/private/source-attestor.json
~~~

- [Key create](<src/native-key-create-main.ts>)：使用 bff capability binding、独立 NATIVE_KEY_CREATE_* 凭据、分离的 secret/receipt/delegation stores；check-config 会读配置、签名 manifest 和操作者 signer 文件，但不连接 DB/native/registry，不打开 stores；输出 configuration-parsed-not-ready，不能称生产 ready。
- [refund_control](<src/refund-control-main.ts>)：独立 REFUND_CONTROL_* 域、journal 和只读 source 身份；writer 不加载签名私钥，依赖外部独立 refund attestor。check-config 仅解析配置，签名 manifest 未验证、DB/native 未联系，original query 为 unsupported-no-resends。
- [source-verifier](<src/native-source-attestor-main.ts>)：独立只读 business/native source 与 NATIVE_SOURCE_* 域、受控 signer、固定 registry；无 native 写凭据。check-config 会读取 signer/校验其类型，不连接 DB/native。此入口不支持原始 auth-url/exchange/create 响应捕获；不能从 worker 自报补造 provenance。Key create 原始捕获由专门入口承担。

--serve 是实际服务操作，会连接其批准依赖；不能把 --check-config 结果当作 --serve 验收。本次文档任务没有执行这些命令或读取任何私有配置/凭据。

## 单次发送、未知与过期

1. 先持久 claim、冻结 operation/actor/idempotency/payload 与 send_fence；网络在事务外；apply 时核对相同 fence、当前策略、签名来源与业务前置。
2. claim 后崩溃可能已经发送。timeout、401 写、无效成功体、transport failure 或回执丢失都不能推为未执行；不得重置 journal、换 key 或重新 POST。
3. 只查询原操作/原收据。native queryCreditOperation 不支持，余额差也不是收据；缺少独立证明时保持 unknown/manual hold。重新读取或本地恢复不等于重新远端发送。
4. 每次敏感 apply/恢复重新检查批准、证据有效期、撤销、namespace、target digest、CAS 和当前 gate；TTL、旧 ready 状态或历史签名不保证现在可写。
5. Key/委托秘密使用受保护存储、绑定 scope 和一次性交付；过期/消费/重启不允许历史重显。供应暂停不等于终止在途或撤销上游 grant。
6. 原始用量扫描只产生 observation，不能直接证明原子扣款、完整 attempt、收入或可提资金。financial release 依赖独立验证的整条证据链。

## 验证范围与来源

[runner](<src/native-runner.ts>) · [scanner](<src/usage-scanner.ts>) · [支付 runtime](<src/payment-runtime.ts>) · [恢复 runtime](<src/receipt-recovery-runtime.ts>) · [当前运行手册](<../../docs/remediation/v05-runbook.md>) · [原生接线](<../../docs/development/native-connection.md>)。

本文为源码说明，真实 PG/Redis、IdP、原生隔离/计费/缓存、渠道签名/现金/KYC、TLS 和上游商业/共享许可均未在本次文档工作执行（NOT_RUN）。无 Docker/WSL 要求。组件分支保留完整工作区，在 main 规范合并后传播，而不复制 native kernel。
