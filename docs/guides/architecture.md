# 架构、证据与业务生命周期

[English](<architecture.en.md>) · [指南索引](<README.md>) · [使用](<usage.md>) · [部署](<deployment.md>)

## 设计目标与非目标

AnyGrok 在**未经修改的 Sub2API**外建立消费/供给/运营控制面。HTTP 是唯一原生适配边界；平台不 fork、不注入内核 hook、不连接内核 DB，也不从业务账本对模型请求再扣一次费。平台负责用户与资源映射、政策、流程、审计、现金与责任；Sub2API 负责实际模型流量和执行余额。

官网、用户 App、Ops 是 Web 入口。用户/运营共用 [console 路由实现](<../../apps/console/src/App.tsx>)，但 audience、origin、会话、权限和静态构建分开。plugins 仅是 [Sub2API adapter](<../../packages/sub2api-adapter/src/index.ts>) 与 [支付 connector](<../../packages/payment-adapters/src/connector.ts>) 等服务端集成，不是浏览器扩展产品。

## 模块职责

| 模块 | 承担 | 不承担 |
| --- | --- | --- |
| [API/BFF](<../../apps/api/src/app.ts>) | 契约校验、cookie/CSRF/Origin、身份、权限、意图持久化、安全查询投影 | 原生全能管理、来源签名、绕过 verifier 的资金生效 |
| [worker](<../../apps/worker/src/main.ts>) | 分 profile 执行外部与本地工作，查询原操作，保留未知责任 | 混用 read/provision/supply/credit/payment 的大凭据 |
| [contracts](<../../packages/contracts/package.json>) | 请求/响应、操作与字段契约 | caller 决定 owner、权限或 source authority |
| [domain](<../../packages/domain/package.json>) | 从 before-state 推导生命周期与不变量 | 网络、ORM、内核改造 |
| [db](<../../packages/db/package.json>) | 业务库、prepared-unit、独立 replay、typed mapper 与迁移 | 直接访问原生表、把 aggregate verified 当原始事实 |
| [testkit](<../../packages/testkit/package.json>) / [ui](<../../packages/ui/package.json>) | 测试基础与共用 Web UI | 模拟即生产、浏览器装入服务端适配器 |

## 两条请求通路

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

[边缘模板](<../../deploy/Caddyfile.production.example>)只示意精确 POST /v1/responses。它不开放原生管理/UI/auth 路径，不自动重试模型 POST。平台 /api/v1 是控制面，不是内核管理 API 代理。模板/图示并不证明已部署、TLS/SSE 正常或全入口 drain 已验证。

## 为什么需要独立证据，而不只要幂等键

1. 在当前时间检查真实会话、owner、权限、配置/政策版本、namespace 和对象 revision。
2. 从原 before-state 推导固定 intent，先原子持久化 operation 与永久发送 fence。
3. 隔离执行器只接 operation ID，自己读取权威原意图，再查当前准入；不接 caller 欲望事实。
4. 外部效果必须匹配原 namespace、actor、operation、command/intent digest、amount 或 native ID。原始签名字节和原签名持久化，不重新签一份“等价且更新”的成功事实。
5. 独立 verifier 重新读取来源与当前批准，从 before 推导 after，并与 proposal 比较；prepared-unit 按 revision/CAS 原子应用。
6. 任何阶段 unknown 保留 fence、责任和原引用。HTTP 200、registry ACK、队列为空、观察到余额变化都不是完整资金生效或排空证明。

来源真实性、当前授权和业务结果是不同事实。签名私钥只属于其独立来源进程；BFF 不同时拥有来源签名与业务写入特权。详见 [运行手册的 prepared-unit 边界](<../remediation/v05-runbook.md#3-pg-prepared-unit-与独立-source-evidence>)。

## Key：原响应、秘密与轮换三个生命周期

**创建与绑定**：真实 [caller](<../../apps/api/src/native-key-coordinator.ts>)先提交 claim；[隔离 create entry](<../../apps/worker/src/native-key-create-main.ts>)及[执行器](<../../apps/worker/src/native-key-create-executor.ts>)从权威原单执行一次 create，持久化原响应收据。独立完整回读必须使用原收据中的 native Key ID；同名 marker 不能领养其他 Key，readback 不能替代原 create 证明。

**秘密**：[独立 secret store](<../../packages/sub2api-adapter/src/key-secret-store.ts>)、readiness 与 consumption 收据分开。浏览器只在独立 [delivery coordinator](<../../apps/api/src/key-delivery-coordinator.ts>)完成原会话/安全续接会话、当前权限、step-up、一次性 scope 和来源回执核验后，收到 no-store 响应。消费 tombstone 先落盘；网络丢失可能导致秘密永久不可再取，不能把重试变成第二次交付。过期不续命；加密存储不保证 JavaScript GC、备份或物理介质已擦除。早期 [capture journal](<../remediation/goal-round5-key-journal.md>) 与当前 [120 秒交付说明](<../remediation/continue-2026-12-03/batch02-key-delivery.md>)是不同模块/阶段，不能混写 TTL。

**轮换**：[parent coordinator](<../../apps/api/src/key-rotation-coordinator.ts>)冻结固定 child IDs。零 overlap 在新 Key 原创建/回读与独立秘密 consumption 后才允许撤销旧 Key；consumption 不是浏览器收到证明。非零 overlap 必须先以原生强制 expiry 及独立精确回读证明旧 Key 的固定期限，不能只靠本地定时器。unknown create/consumption 不自动补偿或再 create；安全补偿仅限独立证明未消费且过期的新 Key。见 [轮换报告](<../remediation/continue-2026-12-03/batch03-rotation.md>)。

## 资金、退款、赠金与补贴

- **执行扣费**：只有 Sub2API 执行；usage 镜像不是完整原子 debit 或所有 attempt 的证明。
- **现金本金**：原支付收据、原订单、商户/币种、policy、namespace 与 credit 原意图绑定；unknown credit 不再 add，不因充值页返回成功就认现金。
- **普通收益**：要求原成功 normal-service attempt、计量/扣费/归属与商业政策证据；失败、未知、自供、关联方风险及赠金不能自动进入普通可结算 paid base。
- **退款**：[refund control](<../../packages/domain/src/refund-control.ts>)冻结原支付/credit/actor/namespace/native IDs。原生 user/所有 Key inactive、完整 inventory、cache deadline 与独立 inflight drain 均满足，才可执行原 subtract。余额响应不证明原 subtract 已提交；丢 ACK 保持 unknown。真实现金 refund/chargeback 保留原付款事实并进入冲突复核，不删除或任意相抵。
- **赠金**：[独立生命周期](<../../packages/domain/src/bonus-subsidy.ts>)覆盖申请/双人审批/claim/原生确认、到期及转换。非退款本金、非普通收益来源；转换沿用原 lot/provenance，不生第二份奖励。真实 bonus writer 当前缺失/未配置，不能因领域/DDL存在宣称已发放。
- **平台补贴**：独立 treasury budget 与 expense，total = available + reserved + spent；与客户 paid base、普通收益、可提现分区分离。当前双人审批排除请求者/受益者；hold 保留占款，不凭 timeout 释放。

[奖金说明](<../remediation/continue-2026-12-03/batch03-bonus.md>) · [退款说明](<../remediation/continue-2026-12-03/batch03-refund.md>) · [财务原需求](<../requirements/03-financial-rules.md>)

## 状态、权限与批准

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

这是跨模块的说明性状态图，不是所有源枚举的机械合并；实际路径由各领域契约限制。配置批准、资金审批、身份 bootstrap、外部商业许可和 release promote 是不同的授权。两个测试私钥、approved=true、带权限的演示账号或符合格式的 receipt 不是人类批准。

## 已实现不等于已验收

正式入口由 [native runtime](<../../apps/api/src/native-runtime.ts>)逐能力启用：缺原政策、当前签名/registry readiness、独立 source、prepared-unit、secret/rotation 前置时 fail-closed，不从 native 失败回退 demo。原证明过期不改 issued_at/expiry、不续签原事实；见 [当前会话政策边界](<../remediation/continue-2026-12-03/final-session-policy.md>)。

源单测、静态 SQL 检查、注入 HTTP 或 file restart 都有价值，但不是实库角色/trigger/并发/掉电恢复、真实 native、硬件 Passkey、银行或生产安全证明。当前实环境与商业门禁按 [部署指南](<deployment.md>)仍需逐项授权和验收。
