# 领域实现边界与验收记录

## 范围

本模块固定 TypeScript 5.9 / Node.js 24 / ESM / strict / decimal.js 10。实现位置仅领域包及本文。没有连接真实账户、调用浏览器、使用 Docker/WSL、修改原生内核或执行原生数据库操作；没有安装工作区依赖（由 root lead 统一管理）。

API 需在 store.transaction 中调用 PlatformEngine(state, {now,id,demo}).execute(operationId,actor,{params,query,body,headers})。执行同步、不进行 HTTP；失败抛 PlatformError(code,httpStatus,effectState)，事务失败无领域半写。领域会克隆 aggregate 并在本地守卫全部通过后提交；跨进程并发仍必须由外层存储事务/锁保证，不能以 clone 替代数据库隔离。

## 稳定接口

- PlatformState：schemaVersion=1；用户/身份/消费者/供应者/会话/Key/报价/订单/操作/outbox/幂等/来源/账本/供给 epoch/观察/收益/结算/提现/退款/配置/审计的 JSON 可序列化聚合。金额、revision、epoch 为字符串，非金融计数可为安全整数。没有 Date/Decimal/BigInt 实例、真实 secret。
- Actor：userId、可选 consumerId/supplierId、roles、audience app|ops、sessionId。领域重新从 state.users 读取角色与归属，不信任请求自报 operator；ops audience 与 app audience 不互换。
- createInitialState({demo,now?})；createDemoUser(state,{name,subject,role?},now)。真实模式缺批准币种时不创建消费者、不付款；身份/session bootstrap 由 root auth 管理。
- processPendingDemo(state,deps)、workerTick(state,{now,id,mode})、engine.advanceDemoOperation(id,outcome?)；后者只在 simulation 中推进假 provider。queued/unknown/terminal 独立，unknown 不重发、不释放。
- claimPendingNative：仅在持久事务内认领经 gate 校验的 not_sent 意图；认领后先提交 may_have_sent，再由外部 runner 执行 HTTP。applyNativeOutcome 保留原意图的结果摘要，confirmed 没有能力特定证据 builder 时继续 manual hold，不假成功。
- commandDigest：稳定序列化 action/params/body，供 MFA 与 root 使用；真实 WebAuthn enrollment/assertion 在 root authentication service，领域仅消费已核验 step-up receipt。demo challenge 明确 simulation，不能当作真实 UV 证明。

## 已实现 demo 闭环

1. DEMO_CREDIT 非法币、无真实资产；synthetic currency 到执行单位仅演示 1:1，未批准真实 USD/CNY。
2. 报价 issued → accept → payment order；报价接受没有占款/收款。quote digest 冻结主体、条款和时间；过期/版本/目的/收款版本守卫。
3. 显式 demo confirm payment 独立确认收款，借贷记账并创建 pending-credit lot + credit intent；worker 后续 applied 才加演示执行余额。重复确认不双加，unknown 不重发。
4. Key create/update/revoke/rotate 通过操作意图；生成仅 DEMO_ONLY_NOT_VALID 前缀的无效假 Key。secret 只 POST 一次、短 TTL、绑定创建者、no-store；GET/导出/audit/idem 不含完整 Key。
5. Supply application → 假 OAuth 授权 → 隔离/待审 → 独立 operator 审查 → pause/resume/revoke。policy 变更要求 stop/drain 演示边界，并创建新 immutable epoch。
6. usage observation 一律 held/source-only，不证明原生扣款，不二次扣费，不生成逐笔 native receipt/attempt。候选收益 amount=null，结算 preview 阻断，不伪造 payable_hold。
7. seedSimulatedEarning 是与 usage 候选完全分离、显式标记的 synthetic eligible fixture，用于演示 pending → settled available → withdrawal_reserved → paid；它不是从 source-only 使用记录“升级”为真实收益。
8. 提现先占本人 available 再审核；unknown 与发送后取消保占款；not_sent 取消才释放；paid 不可被迟到失败回退。
9. demo 未消费退款须 review，假 stop/drain → 回收额度 → 退款责任分录 → 假原路退款，来源守恒。未知结果保持消费 barrier。

## 安全不变量

- decimal 字符串先检查词法、scale≤12、绝对值<10^26，禁止指数/空白/符号零/NaN/Infinity/数字金额；Decimal precision=80，费率/fraction 单独限制。
- journal 至少双边正金额、同一政策币种、借贷相等；nonnegative partition 禁负；投影从 immutable posted lines 可重建。全局资金不能由 profile 或 API 输入直设。
- 永久幂等比较 canonical digest：same key/different command →409；same key/same command →原脱敏响应，不按 TTL 清除金融 tombstone。
- OpenAPI 明确的 27 个 If-Match 操作在领域再次校验 quoted revision：缺少428、格式422、过期412。永久幂等回放先于版本/MFA重消费，成功命令只消费一次。
- ops 不能自审；角色与对象归属在领域检查。供应者 statement list/get/lines 为本人投影，不返回多供应者 batch totals、原始 source watermark、他人风险原因。
- native 余额可能负数；Balance 显式 overdraft_possible=true / hard_zero_overdraft_guaranteed=false。平台镜像不是第二钱包、不是原生无透支保证。

## 100 operationId 覆盖

capabilities.ts 导出 supportedOperationIds / unavailableDomainOperationIds。**92/100 有领域 handler，不等于 92 个生产外部能力已开放。**

| 范围 | 实现状态 |
|---|---|
| 个人资料/偏好/协议/session 投影与撤销、support CRUD | 本地实现；session crypto/auth 由 root |
| Quote/payment/credit/Key/supply | 完整本地 simulation 状态流；真实 provider 默认 fail closed |
| Usage/earning/settlement/payout/refund | 观察 held + synthetic 资金流程；真实自动金融 post/释放/出款关闭 |
| Ops queue/review/risk/config/audit/export/emergency control | 本地状态与审计实现；真实 gate 不可由 demo 配置开启 |
| getBrowserContext / beginXLogin / completeXLogin | root authentication 专管，领域默认不可用 |
| beginAuthenticatorEnrollment / completeAuthenticatorEnrollment | root WebAuthn 专管，领域默认不可用 |
| receivePaymentWebhook / receivePayoutWebhook | 认证原文证据需外部 adapter/inbox verifier；领域不信任裸输入确认现金 |
| postAdjustment | 缺 approved source-specific builder，明确503；草稿和复核实现，但不凭审批伪造资金调整 |

另外提供 app-owned listPaymentOrders 只读和 demoConfirmPayment 扩展（不计入规范100项）。真实 native outcome verifier、币种/财税/合同政策、逐笔扣款收据、完整 attempt、停止排空证明、生产 least-privilege DB 权限和真实渠道验收均未完成，不宣称生产上线。

## 测试

测试位于领域 src 内，由 package tsconfig exclude 测试源码。已编写金额词法/性质、借贷/来源守恒、永久幂等、报价跨用户、支付双轴、unknown 不重发、一次 Key secret、供给独立审查、观察 held、synthetic 周结/提现占款、退款顺序、CAS 和双供应者隐私回归。fast-check 性质包括：精确加减逆、decimal 规范化幂等、任意金额平衡 journal 投影重建。

执行结果（2026-12-02，Node.js 24.21.0 / TypeScript 5.9.3 / Vitest 3.2.7）：

- `node node_modules/typescript/bin/tsc -b packages/domain --pretty false`：**exit 0，无编译诊断**。
- `node node_modules/vitest/vitest.mjs run packages/domain/src/domain.test.ts --maxWorkers=1`：**58/58 passed，exit 0**；最后一次运行 Duration 1.25s，tests 212ms。
- 性质运行：精确加减逆 250 组、规范化幂等 200 组、journal 不变量 100 组。首次运行 57/58，发现性质 predicate 表达式意外返回 Vitest matcher 值，改为 block/void 后全部通过；不是跳过/弱化性质。
- 依赖尚未链接时的早期 MODULE_NOT_FOUND 已在 root 完成安装后解决。没有真实 provider、生产数据库权限、完整 native 经济证据或真实出入款的验收 PASS 声明。
