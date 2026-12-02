# AnyGrok 首轮源码安全审查事实记录

## 边界与证据状态

- 时间：2026-12-02（Asia/Taipei）首轮，约 10 分钟；源码并发修改中。本报告区分发现时事实与修复后的源码回读，不把旧观察当成当前未修漏洞。
- 范围：packages/domain、packages/db、packages/sub2api-adapter、packages/payment-adapters、apps/api、apps/worker；为追踪入口少量读取共享 contracts。工作树尚无可解析的 HEAD，不能用 commit 号锁定本轮。
- 已读[技术基线](<../technical/00-stack-and-architecture.md#L7-L11>)、[未配置 provider 保持关闭](<../technical/00-stack-and-architecture.md#L38>)、[ops 独立 origin/audience](<../technical/00-stack-and-architecture.md#L75>)及[可能已发送后禁止换键重发](<../technical/00-stack-and-architecture.md#L109-L111>)。
- 审查者未修改业务源码，仅写本报告；未联网、未使用浏览器、未安装、未启动虚拟化、未连接 DB、未调用支付/出款/上游。未执行目标代码。下列 repro test 都是回归建议，不是已运行的执行证据。
- source-fixed / tests-pending 仅表示回读看到相关防护；不等于验证关闭。最终 typecheck/build/test 和每项关闭证据由 root 填写。

## 汇总（6 项，不扩大 scope）

| ID | Severity（按当前可达范围） | 发现时事实 | 当前源码状态 |
|---|---|---|---|
| SR-01 | Medium | If-Match 未与资源 revision 作 CAS | source-fixed / tests-pending |
| SR-02 | Medium（demo 隔离） | supplier 结算视图暴露整批金额 | source-fixed / tests-pending |
| SR-03 | Medium | WebAuthn bootstrap approval 可重复使用/完成时不复核 | source-fixed / tests-pending |
| SR-04 | High | app origin 可携 ops cookie 读取 ops 路由 | source-fixed / tests-pending |
| SR-05 | Medium（source-only adapter） | credentialRef 并发/unknown 后允许重复创建 native account | source-fixed / tests-pending |
| SR-06 | Medium（启动配置隔离） | DB URL canonical identity 防护未接到实际入口 | source-fixed / tests-pending |

## SR-01 — If-Match 未执行资源版本 CAS

- **Severity：Medium。**影响本地并发更新完整性；资金业务受 demo 限制，不表示真实资金可被覆盖。
- **发现时事实：**API 仅检查 If-Match 非空，后续语法校验接入后仍未与资源 revision 比较；[profile handler](<../../packages/domain/src/personal.ts#L10>)、[preferences handler](<../../packages/domain/src/personal.ts#L16>)直接修改并 bump。两个持相同旧 revision、不同幂等键的更新可依次成功并覆盖。对照[契约要求过期 412](<../../packages/contracts/src/openapi.generated.ts#L15257-L15265>)。
- **当前回读：**[engine 在幂等重放后、handler 前调用 CAS](<../../packages/domain/src/engine.ts#L25-L33>)；新增[目标 revision 解析与强 ETag 比较](<../../packages/domain/src/concurrency.ts#L5-L17>)，缺失 428、过期 412。
- **建议 repro test：**内存 store 合成 revision=1 用户；两次 PATCH 使用相同强 ETag、不同 Idempotency-Key 和名称，首个成功，第二个 412，第二个不修改资源/审计/幂等结果；新 revision 成功。同键合法重放不重复执行 CAS/副作用。补 key、供给 policy、payout destination、ops decision 对应资源。
- **状态：source-fixed / tests-pending。**root 需记录最终回归，不以源码函数名证明全覆盖。

## SR-02 — supplier 结算 DTO 返回跨 supplier 聚合金额

- **Severity：Medium（当前 demo 数据隔离）。**不是已接通真实结算的证据。
- **发现时事实：**[preview 聚合全批 earnings/totals](<../../packages/domain/src/ops.ts#L15-L18>)；发现时 supplier list/get 仅验证 supplier_ids 包含自身后直接投影原始批次；[公共 Settlement 允许 totals](<../../packages/domain/src/public-fields.ts#L511-L524>)。A=10、B=90 时，A 返回 totals=100、明细=10，可推得其他供应者合计90。
- **当前回读：**[supplier list/get 改走独立投影](<../../packages/domain/src/supply.ts#L26-L28>)；[supplierSettlement 仅选择本 supplier earnings、重建 totals/digest/reasons](<../../packages/domain/src/settlement-view.ts#L5-L14>)。
- **建议 repro test：**两个合成 supplier 不同金额的 simulated earning，同 period 同 batch；A/B list/get 分别只见自身金额/摘要，不携另一方的 source/ref/reason；第三方 404；ops 仍见全批；覆盖未关闭与 closed 状态，以及 list/get/export 一致性。只用 demoMoney，不启用真实收益释放。
- **状态：source-fixed / tests-pending。**root 需验证最终 DTO，不把仅有行过滤当作 totals 隔离。

## SR-03 — WebAuthn bootstrap approval 一次性授权未执行

- **Severity：Medium。**前提为已有合法独立审批 gate；无 gate 默认拒绝是正确 fail-closed，不属于漏洞。
- **发现时事实：**[beginEnrollment](<../../apps/api/src/webauthn-service.ts#L11>)原只检查 kind/subject/approved/非本人审批/有效期，不检查 consumed_at、也不原子 reserve；[completeEnrollment](<../../apps/api/src/webauthn-service.ts#L13>)原写 credential 后仅标记 consumed，不重新验证审批状态。同一审批可启动多个 ceremony，审批撤销/失效后仍可完成已启动注册。WebAuthn 签名本身有验证，本项不是签名绕过。
- **当前回读：**[begin 检查 consumed/revoked/reserved 并在事务中 reserve](<../../apps/api/src/webauthn-service.ts#L11>)；[complete 重新验证 kind/subject/approval/four-eyes/expiry/consumed/revoked/reserved_by 并原子消耗](<../../apps/api/src/webauthn-service.ts#L13>)。
- **建议 repro test：**合成 gate 连续/并发 begin，最多一次可使用；已 consumed/revoked/expired、错误 subject/self-approved 拒绝。begin 后撤销/过期/改 approved=false，再用本地合成 WebAuthn fixture 完成，断言不写 authenticator。测试 reserved_by 冲突、成功一次后 replay 和事务失败无部分提交。不使用真实身份/安全密钥。
- **状态：source-fixed / tests-pending。**需 root 本地 fixture 回归。

## SR-04 — ops 路由未绑定 ops Origin

- **Severity：High。**前提为浏览器已有有效 ops session，app/API 为可发 cookie 的 same-site 部署（默认同主机不同端口同样满足）；app origin 失守后越过原本独立的 ops 读取边界。不是普通 app cookie 自动变 ops cookie。
- **发现时事实：**[audience 按 ops 路径决定](<../../apps/api/src/auth-service.ts#L12>)，原 actor 没有要求 opsOrigin；原[全路由 CORS](<../../apps/api/src/app.ts#L31>)同时允许 appOrigin/opsOrigin 且 allow-credentials。有效 ops cookie + appOrigin GET ops audit/config 可通过，并由 app JS 读响应；GET 无 CSRF 要求。
- **当前回读：**[actor 拒绝非 opsOrigin](<../../apps/api/src/auth-service.ts#L15>)、[CSRF 额外绑定 opsOrigin](<../../apps/api/src/auth-service.ts#L16>)、[opsPath CORS 只允许 opsOrigin](<../../apps/api/src/app.ts#L31>)。
- **建议 repro test：**Fastify inject 合成有效 operator ops cookie：Origin=appOrigin GET ops audit/config 应403且无允许 appOrigin 的 ACAO；opsOrigin 应成功。覆盖无 Origin、不允许 Origin、只有 app cookie、写请求及 OPTIONS。不能复用真实浏览器登录态。
- **状态：source-fixed / tests-pending。**root 补 Origin/CORS 回归结果。

## SR-05 — credentialRef 在并发/unknown 后可重复 native create

- **Severity：Medium（source-only adapter）。**API/worker 未开启 native writes；不描述为当前生产真实创建已可执行。
- **发现时事实：**[exchange 保存 handle](<../../packages/sub2api-adapter/src/client.ts#L144-L155>)；原 create 读取同 ref、await 后仅有 data 才删除。不同 operationId/key 的并发调用均可取到 secret；第一次 unknown_after_apply 无 data 时，换操作仍可再次 create。[transport reservation](<../../packages/sub2api-adapter/src/http.ts#L49-L62>)只按 operationId、actor/key，不覆盖授权材料业务唯一性。
- **当前回读：**[create 同步预占 credentialRef、再持久 reservation，unknown 不释放](<../../packages/sub2api-adapter/src/client.ts#L157-L175>)；本地重复与资源 reservation conflict 都返回 unknown，而非据此宣称 definitively-not-applied。
- **建议 repro test：**仅用[现有内存 mock](<../../packages/sub2api-adapter/src/mock.ts#L16-L46>)：exchange ref，模拟 unknown_after_apply 后 create A，再相同 ref + 新 op/key create B；accounts POST 最多1次，B conflict/hold 且 effectState=unknown。deferred injected fetch 构造 A/B 并发亦只能一次；补明确发送前失败、响应非法、成功后重放。unknown 不得通过换键恢复。
- **状态：source-fixed / tests-pending。**本审查未调用 mock/真实 native；root 只用 injected fetch 验证，live 保持 off。

## SR-06 — canonical DB identity 检查未接实际启动入口

- **Severity：Medium（启动配置隔离）。**需操作者配置错误；不是未认证远程攻击，也不声称已修改内核表。
- **发现时事实：**原 config 只比较 DATABASE_URL 与 NATIVE_DATABASE_URL 的原始字符串；原 API/worker createStore 未传 nativeDatabaseUrl，使[已有 canonical identity 防护](<../../packages/db/src/postgres-store.ts#L20-L39>)无法比较两者。同库不同 credentials、localhost/127.0.0.1 等变体可绕过预期的业务/内核独立 DB 门禁。
- **当前回读：**[config 在连接前调用 canonical validator](<../../apps/api/src/config.ts#L14-L16>)；[API 传 nativeDatabaseUrl](<../../apps/api/src/app.ts#L22>)；[worker 同样传递](<../../apps/worker/src/main.ts#L7-L9>)；[PostgresStore 在 Prisma 导入/连接前校验](<../../packages/db/src/postgres-store.ts#L54-L62>)。
- **建议 repro test：**纯配置单测同 DB 不同 credentials、localhost/127.0.0.1、不同 schema 参数仍拒绝；不同数据库接受。factory/worker 参数测试确认传值与拒绝发生在 Prisma import/connect 之前，不能为验证连接真实内核/业务 DB。连接串不得输出到日志或公共 DTO。
- **状态：source-fixed / tests-pending。**root 补参数传递与拒绝前置测试结果。

## 明确不列为漏洞的现状

- [payment/payout 默认 disabled](<../../packages/payment-adapters/src/index.ts#L38-L53>)、[API provider/internal service 未配置时拒绝](<../../apps/api/src/app.ts#L43>)、native 自动外写未接通属于显式 scope 限制；完整构建授权不等于真实支付/出款/上游调用授权。realpay 未配必须继续关闭。
- [session HMAC 索引](<../../apps/api/src/auth-service.ts#L14-L17>)、[session 公共 DTO](<../../packages/domain/src/personal.ts#L12>)、[native Key 公共投影移除明文](<../../packages/sub2api-adapter/src/schemas.ts#L9-L12>)及[domain 单次 secret delivery](<../../packages/domain/src/commerce.ts#L37-L38>)均已阅读。没有形成确定的 public session hash/JWT/Key secret 泄漏 finding。
- [独立 Decimal 与字符串校验](<../../packages/domain/src/money.ts#L3-L22>)、[unknown payout 取消保持占款](<../../packages/domain/src/commerce.ts#L57-L58>)、[usage observation 始终 held](<../../packages/domain/src/supply.ts#L29-L30>)没有形成确定的精度/unknown自动释放漏洞。
- [file-lock 不抢活 owner](<../../packages/db/src/file-lock.ts#L17-L21>)、[未提交 temp 不采纳](<../../packages/db/src/file-store.ts#L68-L80>)、[同步后原子 rename](<../../packages/db/src/file-store.ts#L83-L117>)已阅读；在其声明的可信本地 demo 目录模型内未确定互斥/commit 漏洞，没有声称已完成断电/多进程执行验证。
- 未形成可达全局 prototype pollution 的确定结论；JSON.parse、对象展开、Object.assign 本身不是漏洞。domain canonical validator 后续可加 getter/cycle/危险键的有界纯单测，本轮不把未证明候选升级为 finding。

## Root 验证记录（集成者填写）

| ID | 回归命令/用例 | 结果/关闭证据 |
|---|---|---|
| SR-01 | stale CAS、重放、目标资源映射 | PASS：domain 58 项包含 stale/replay；完整套件 [verified-regressions](<../delivery/validation/verified-regressions.stdout.txt>) |
| SR-02 | 双 supplier totals/list/get/export | PASS：domain 58 项中供应商投影隔离回归；仅合成 fixture，不是生产穿透测试 |
| SR-03 | bootstrap reserve/revoke/expiry/replay | PASS：WebAuthn bootstrap 5 项；[最终 HTTP 回归](<../delivery/validation/final-api-regression.stdout.txt>)。不包含真实硬件认证器/生产 RP |
| SR-04 | ops Origin/CORS inject | PASS：API integration Origin/CORS 拒绝 + 浏览器独立 ops session；[浏览器](<../delivery/browser/report.json>) |
| SR-05 | injected fetch single create/unknown/concurrent | PASS：native client 46 项；facade 18 项；真实外写未获批准，继续关闭 |
| SR-06 | canonical DB identity、连接前拒绝 | PASS：config 13 项与 DB identity 单测，连接前拒绝；无实际 PG/内核 DB 连接 |

上述为 root 实际收集的回归证据，覆盖原发现的有限边界；首轮 source-fixed/tests-pending 保留为历史审查记录，不表示当前仍未回归。最终源码构建/测试和未验证生产前提见[交付报告](<../delivery/source-delivery.md>)。不将这些回归表述为完整安全审计或生产无漏洞证明。
