# Native/worker remediation — phase 1 (v0.5)

日期：2026-12-02。范围：worker src、API native-control/native-runtime 与 Sub2API adapter src。只使用本地合成资源、独立子进程测试与实际注入的 fetch；没有真实原生、支付、上游授权或凭据调用，没有 install、Docker、WSL、内核 DB/fork，也没有改写历史 review。

## 验证结果与边界

- 局部 Vitest：**8 个文件，116/116 tests passed，exit 0**；每次限定 maxWorkers=1/minWorkers=1。完整机器报告：[native-phase1-tests.json](<native-phase1-tests.json>)。
- 源码 no-emit typecheck：exit 0；配置：[native-typecheck.json](<native-typecheck.json>)。没有运行全仓 build/formatter，也不写并行 dist。
- 测试覆盖了实际 createNativeWorkerRuntime 装配、durable TestStore、真实 NativeSub2ApiClient + injected fetch、独立 Node 子进程、网络调用在业务事务外、创建丢回执后的原 alias 查回、未知 readback 状态、签名/版本/namespace/config/expiry 负测、profile 越权、secrets TTL/close、usage checkpoint/conflict/epoch/lease/mature rescan。
- PASS **仅指以上本地合成测试**。没有真实生产进程 ACL、网络 ACL、公网隔离、scoped native credential、strict-idempotency/coordinator、原生缓存/在途停止、Grok entitlement、资金 receipt 或支付 provider 外部实测；不能据此开放生产能力。

## 已落地的源码接线

### BFF / privileged worker 分离

- BFF 对 admin/billing/provision/supply/credit 私密环境变量名 fail closed，在读取秘密值前拒绝，client 只允许 read + user delegation；不再加载 admin/billing。
- 独立 read/provision/supply/credit profile，独立 NATIVE_<PROFILE>_CONFIG / KEY / SECRET_ENCRYPTION_KEY，固定 task + method/path egress allowlist；跨域 credentials 拒绝。高权限 provision/supply 的上游 full-access 风险仍存在，应用 allowlist **不冒充操作系统/原生最小权限**。
- native mode 拼写错误直接失败；生产要求 native+PostgreSQL+显式环境。缺 profile/config 保持 off，不运行 real native。
- main 实际装配 NativeRunner / resolver / supply stage executor / usage scanner。Redis 仅 wake hint，独立 DB timer 即使 Redis 通知丢失或连接失败也可继续查持久任务。

### 固定 plan、开户与核实

- 创建前持久 exact non-secret fixed command/actor/idempotency/fingerprint；dispatch marker 和 native durable single-dispatch reservation 双层阻止重发。密码由 worker 随机生成并写独立 AEAD secret store，稳定 alias 格式 ag_<consumer_uuid_without_hyphens>@accounts.anygrok.invalid。
- verified capability manifest、固定 namespace、当前 owner/role/状态检查后，才可派发零初始余额下游 user；不创建上游 account。
- 成功 write DTO 不等于业务 ready：独立 GET 校验 exact alias/marker/id/role/status/zero balance/groups 后注册 typed native_user_provision 证据，再调用 domain applyProvisioningReceipt。
- 进程重建或丢回执只用原 alias 精确查询和 GET，禁止重 POST；多匹配/缺证据保留人工 case。
- credit 使用 finance 的 claimFinancialJob/applyFinancialOutcome；HTTP200/consumer balance **不会**作为 original credit receipt；query unsupported 时保留原责任。只有原操作、金额、namespace、intent 绑定的可信 registry receipt 能补完成原 lot，永不新 key/new actor 再 add。

### Key / cursor / secrets

- 每次按当前用户 consumer|supplier roles 验权，而不是信 actor 旧角色。
- revoked 终态不可再 update/re-enable；重复撤销返回原结果。每次写后独立 readback；未知枚举映射 result_unknown/STATE_UNMAPPED，不二值兜底。
- pending/unknown 本地创建意图在列表/详情保留可见，非静默过滤丢失。key 列表持久 query snapshot + HMAC owner/scope/snapshot cursor；默认 usage window 首次冻结进入签名 cursor。
- Key secrets 主动 TTL purge，Facade/Client close 清理内存秘密、sessions、credential handles；持久 Grok handles 带到期清理，密码文件与代码短期凭据不进普通 aggregate。
- callback code 用 BFF 公钥 RSA3072-OAEP + AES-GCM sealed envelope，serviceInbox 只持 ciphertext+绑定 metadata，supply worker 私钥解密。helper 返回同步 domain resolver；code 不进入业务 intent，也不要求 BFF 读取 supply secret 密钥。

### Supply / pause / revoke

- stage-level fixed command + single dispatch + persist receipt，auth-url/exchange/create/stop/policy/enable 独立推进；exchange 需要独立 upstream entitlement/economic subject proof，不能从 token hint/email/昵称推导资格。
- create 后另发停调度和 exact account GET；原创建丢回执的 marker 候选 **不是原对象证明**，需额外原操作/credential digest/economic subject/namespace 绑定的 independent mapping receipt，才接受恢复。
- account GET false 仅证明 flag，不证明 drain/cache；缺 stop-drain evidence 保持 stop_pending/held。policy enforcement 与 enable propagation 必须独立证据，不能由 desired policy hash 伪造已执行事实。
- 未核实 native credentials-destroy/upstream-grant-revoke API：显式 unsupported/local_disabled + upstream pending，绝不把 setSchedulable(false) 当上游 revoke 成功。

### Usage / export / 周结

- durable ScanRun/ScanPage，固定 bound window、全页 checkpoint、短租约、重叠窗 + 成熟日复扫、暂退和有界失败 hold；跨环境/instance/epoch 源身份和 adapter/schema/commit 保存。
- 同源 ID 异 payload 保留原值并建不可变冲突 case；offset drift、空源/可能清理、attempt/debit receipt 覆盖缺口保留。scan 完成仍 complete_for_declared_window=false；观察金额不能自动 posted。
- read profile 处理 projections owner 提供的真实 export generation/expiry port；显式批准的 settlement_publish 才调用 finance 本地发布，缺证据 held。
- 定时 settlement schedule 仅生成 settlement.approval_required wake task，不自动结算释放、不付款、不捏造 coverage。

## gapId 进度（不能把外部未测写 closed）

| Work package / gapId | 本轮源码结果 | 仍未闭或需外部授权 |
|---|---|---|
| W05 GAP-001/085/086/087 | durable worker/resolver、worker-owned alias/password、独立 readback typed-ready、原 alias 恢复已有并合成执行 | 原生审批/命名政策/真实隔离实例、并发注册由 root auth+domain 集成；真实 native 未测 |
| W16 GAP-044/193/196 | BFF privileged credentials loading 已移除，独立 profile/env/allowlist 源码与负测已闭 | 生产 secret ACL/进程/egress/公网/轮换外部实测未闭 |
| W18 GAP-021/277 | 终局 revoked、未知状态 quarantine、独立 postwrite readback 的源码缺口已闭，合成负测通过 | 原生实际失效/传播未测 |
| W18 GAP-017/018/022/024 | pending/unknown 可见、深链本人详情、fail-closed advanced limits 保留 | **未完成**未知创建原对象充分 proof 查回/受控撤销、expires/last-used DTO 全量、轮换 saga、逐模型/expiry/IP/budget 执行子集，不能标整个 W18 closed |
| W21 GAP-031/047 | 默认 native window cursor 冻结、signed owner/scope cursor 和 key frozen snapshot 已闭本地源码缺口 | regular usage API 由 root 接本地 projections；真实 offset 源仍声明 coverage 不完整 |
| W22 GAP-033/149/177 | 后台 durable bounded scan/full page/overlap/mature/checkpoint/conflict/coverage 源码已接线并合成测试 | 真实清理/迟到/生产故障、业务金融归因完整性仍待外部验证 |
| W27 GAP-045/058/276 | credit 专用 profile、fixed intent、typed claim/apply、unsupported query/manual case/原 receipt 恢复路径接线 | 原生 original receipt/source-verifier 外验与 provider 模拟端到端并非本轮 PASS；不使用余额差 |
| W28 GAP-110/182 | main worker/resolver/poller/exports/outbox-backed recovery 已装配 | mTLS/service ingress 网络身份与全边界 crash 演练由 root/部署继续；不声称 GAP-110 全闭 |
| W30 GAP-200/204/228 | encrypted callback resolver、逐 stage saga、proof ports/反重放/原 marker+独立 provenance | 上游许可/entitlement/商业授权、真实 Grok/隔离窗口/缓存、删除与 revoke 外证缺失时 held；仅部分补齐 |
| W36 GAP-156/215/216 | 正式 stop/policy/enable readback+独立 drain/propagation proof 接线，no fake upstream revoke | 真实 in-flight drain/cache 全路由演练未测；缺证据不可恢复、不可暂停成功 |
| W56 GAP-009/278 | Ed25519 签名 attestation 绑定 commit/artifact/config/adapter/schema/environment/instance/epoch/profile/scope/expiry，过期/篡改拒绝 | 签名验证不制造运行事实：实际授权 native 执行证据/CI 签发来源/release promotion 一致性仍未实测 |

## 配置/集成约定

- Runtime 配置 schema：anygrok.native-runtime.v2；能力 attestation：anygrok.capabilities.v1。旧 verified:boolean v1 配置不再能开启 runtime。
- 验签公钥来自进程配置 NATIVE_CAPABILITY_PUBLIC_KEYS；签名包含 execution evidence SHA，不代表本轮已获得真实生产 attestation。synthetic 仅 NODE_ENV!=production 且显式 ANYGROK_ALLOW_SYNTHETIC_TESTS=true，生产拒绝 synthetic。
- BFF scopes：native.read / native.user.delegate / native.key.write；worker scope 与进程 profile 必须匹配。
- API helper：prepareSupplyAuthorizationResolver(store, actor, input, NATIVE_SUPPLY_CALLBACK_PUBLIC_KEY, options)；普通 worker 只 supply profile 可读取 NATIVE_SUPPLY_CALLBACK_PRIVATE_KEY。
- secrets/cursor signing key 是 server-only 注入，不序列化。生产 manifest 与 secret ACL 仍由部署授权者提供。

## 已运行命令

~~~text
node node_modules/vitest/vitest.mjs run apps/api/src/native-control.test.ts apps/api/src/native-runtime.test.ts apps/worker/src/native-runner.test.ts apps/worker/src/native-runtime.test.ts apps/worker/src/usage-scanner.test.ts apps/worker/src/runtime-child.test.ts packages/sub2api-adapter/src/client.test.ts packages/sub2api-adapter/src/remediation.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=docs/remediation/native-phase1-tests.json
node node_modules/typescript/bin/tsc -p docs/remediation/native-typecheck.json --pretty false
~~~

所有启动的后台 job 已收集。源仓库初始全部文件未跟踪，git diff 为空并不证明没修改；最终按独占路径逐文件 readback/局部 typecheck/tests 审查，没有借此修改别人代码。
