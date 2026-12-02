# AnyGrok v0.5 财务 remediation — 第一阶段交接

> 第二阶段已继续实现本页原列出的可编码部分，最新结果与剩余外部边界以 [finance-phase2.md](finance-phase2.md) 及 [finance-phase2-final-validation.json](finance-phase2-final-validation.json) 为准；本页保留第一阶段时间点，不覆盖历史证据。

## 边界与结论

- 原始 review 未改；读入 W-26/W-27/W-39–49、v0.2 财务需求、v0.3 数据/worker/native HTTP 技术约束后实现。
- Native-first / no fork / no native DB / no local Docker or WSL；未调用真实支付、真实资源或凭据，未安装依赖。
- 本次新增的是 **可执行 source + typed service ports + 本地合成证明与负向测试**；不是已获准上线、真实渠道验收或真实内核逐笔 receipt 能力已出现。
- 收款、原生信用、已核实消费镜像、来源、供应应付分域；没有新增消费者调用网关，没有按 token 再次向原生扣款。
- 历史 demo fixture 保留独立 simulation 来源。真实政策不存在时不回退 demo，不把人工审批、raw usage、余额差或单个 not_found 当成现金事实。

## 主要源码与接线

- [financial-policy.ts](../../packages/domain/src/financial-policy.ts)：获批 versioned policy；Money/native unit 分离；独立 ledger/native/channel/calculation scales；费用、税、量化、raw/remainder。
- [financial-evidence.ts](../../packages/domain/src/financial-evidence.ts)：typed service facts、authority method 白名单、不可变 payload digest、环境与主体；构建事务失败不局部写钱。
- [financial-jobs.ts](../../packages/domain/src/financial-jobs.ts)：production quote/payment/payout/refund intent；现金 event 与 transaction 永久分别去重；异常/第二份/迟到现金隔离；原 credit receipt 激活同一 lot；单次 dispatch、未知原单 query；出款结果合并；原 subtract 后才现金退款；边界对账；批准时区 weekly prepare。
- [revenue.ts](../../packages/domain/src/revenue.ts)：logical requests / billing items / actual attempts；只消费独立 committed debit receipt；同 consumer FIFO source allocation；paid-only net basis；冻结实际 attempt/历史 owner epoch、分享和关联许可证明；权重合计 ≤1 与累计 earnings ≤net；探测/整响应缓存/自关联排除；unknown 保留 null；迟到更正独立 signed delta journal。
- [settlement-service.ts](../../packages/domain/src/settlement-service.ts)：完整 manifest / independent approvals / publish 前重核；每 supplier 冻结 statement digest；风险准备金真实分区、显式时长、部分释放、current risk / valid approval / cash evidence 再核。
- [settlement-view.ts](../../packages/domain/src/settlement-view.ts)：preview 不从 gross 推导 available；未知 hold 为 null；closed 从冻结 supplier statement 读，状态变化不会重算历史 digest。
- [commerce.ts](../../packages/domain/src/commerce.ts)：优先调用 production financial commerce handlers。
- [journal.ts](../../packages/domain/src/journal.ts)：production 必须获批 policy + evidence；禁 usage/approval/aggregate 代替原事实；按币种双分录 / 精度 / 余额分区 / 缺失投影守恒检查。
- [worker.ts](../../packages/domain/src/worker.ts)：settlement 委托 publish 再核；supply 委托独占 supply jobs；export 在任何远端 marker 之前委托已验证 local export generator，不调用 done 伪造 upstream verified；旧布尔 reserve release 拒绝执行。

## 测试证据

[financial-remediation.test.ts](../../packages/domain/src/financial-remediation.test.ts) 使用合成隔离 environment 与仅本地 HMAC issuer 校验完整 receipt。未读取真实资源、支付或凭据。

已执行：

1. 2026-12-02 16:26:16 +08：finance **38/38 passed**，exitCode 0；200 次 fast-check 量化守恒属性；maxWorkers=1/minWorkers=1。
2. 2026-12-02 16:30:07 +08 联合局部回归：finance38、projections43、supply33 全部通过；evidence-registry5 中 1 个既有 fixture/权限断言失败。**联合不是 PASS：118 passed / 1 failed，exitCode 1**，已发 root，不擅改其文件。
3. 同轮 domain TypeScript noEmit，exitCode 0；不发 dist，不全仓 formatter/build。
4. 最终 2026-12-02 16:41:44 +08：finance **41/41 passed**，联合 finance41/projections43/supply33/evidence5 **122/122 passed**，exitCode 0；domain noEmit 仍 exitCode 0。修复的是显式 demoStaffGrant 测试夹具与 mixed-source FIFO 同时点随机 UUID 顺序，未放松权限/事实守卫。

原始早期 stdout、stderr、exitCode 保留于 [finance-validation.json](finance-validation.json)；最终完整执行证据见 [finance-final-validation.json](finance-final-validation.json)。失败后更正夹具并重跑，未删除负向断言或放宽守卫。

覆盖的重要负向：未批准 policy、超精度、human attestation 冒充 debit、usage 冒充 receipt、错商户、同 event/tx 重放、第二份/迟到现金、credit unknown / not_found no-resend、资金来源不足、金额纠错重复经济键、实际权重 >1、变更完整 attempt set 二发、关联未知、probe/cache 排除、late FIFO 不重排、preview 新 earning 后 publish 拒绝、随机/self approval、reserve 部分释放新风险、payout paid 不被旧 failed 回退、退款缺 stop/drain 不派发、subtract unknown 保留 lot、原 subtract→退款完整成功、signed late adjustment 原单不变、zero-noop、Taipei Monday weekly restart 幂等。

## Gap 分层，不混称整体已闭

| work package / gap | 第一阶段结果 | 未完成范围 |
|---|---|---|
| W-45 / GAP-057 | **源码缺陷及本地回归已闭**：manifest 变化拒绝、supplier final digest 冻结 | 真实 PG 并发/崩溃验收未执行 |
| W-46 / GAP-225 | **源码缺陷及本地回归已闭**：未发布不是已释放，unknown 非 0 | 真实财务资金投影桥接外验 |
| W-26 / GAP-042,066,068,186,279 | source / local synthetic receipt chain 已实现 | 指定获准 provider、外部 sandbox、API raw verifier 到 normalized cash transaction、checkout real flow 未验 |
| W-27 / GAP-045,058,276 | fixed intent single dispatch、原 credit proof 激活同 lot、unknown query-only | 当前 native HTTP 是否可提供充分 original-operation proof；实际重启/TTL/actor 旋转验收未验 |
| W-39 / GAP-059,078,221 | typed committed debit/request/item/actual attempt/历史 epoch source 实现 | 原生完整 attempt / individual commit 外部能力仍未证明；无 proof held |
| W-40 / GAP-062,065,074,224 | paid FIFO allocation、mixed paid/bonus 不扩大净实付、累计分享 ≤net、关联排除 source + local tests | production bonus 发放与独立 subsidy budget 还未开放；PG/source normalization /真实贡献采集未验 |
| W-41 / GAP-072 | 多 scale、换算、raw 与 remainder 显式、微额数学属性已实现 | 独立 rounding remainder 累计/释放 journal builder 尚未完整；不得将剩差静默吞为用户欠款 |
| W-42 / GAP-069 | frozen boundary equation + continuation partial + permanent case + freeze | 真实渠道/platform/native 三方全分页扫描联动及补证关 case 仍需集成；总额相等不造逐笔证明 |
| W-43 / GAP-070 | 未消费退款两阶段 stop/drain→原 subtract→现金 refund intent / unknown reserved / 原证据成功链 | 已消费退款与 chargeback event 自动完整责任源 builder 仍待补；不可从未验证原事实强造 |
| W-44 / GAP-073 | 批准 Taipei Monday 左闭右开 weekly prepare 幂等 port | runtime 调度/可靠 coverage 的生产装配与重启验收；不得自动审批/发布 |
| W-45 / GAP-055 | signed delta builder，原规则/earning/statement/paid refs，独立批准，settled negative loss/recovery 另记 | allocation 历史迟到重分差额 proposal 与所有 refund/chargeback 源自动连接仍 partial |
| W-47 / GAP-071 | 结算创建 hold，比例/期限冻结、部分 release、current risk/approval/cash proof 重核 | 真实风控/现金证明及 PG 并发外验 |
| W-48 / GAP-056,153 | root evidence/approval 实体集成与作用域/阶段/摘要/时效校验，不接受随机 UUID | 全局 role/legacy demo fixture 由 root 统一整合；实际治理/审批外验 |
| W-49 / GAP-067 | 原 ref payout reserve/review/send/query/receipt、tx/event 去重、终局未付才 release，额外现金异常独立 | 获准真实 provider/callback/query、退汇独立自动现金事实 builder 与 sandbox 端到端未验 |

## Root 接线公共接口

操作处理：

- handleFinancialCommerce(c, op) — commerce 已优先接；production only，不影响明确 demo fixture。
- handleFinancialOperation(c, op) — root ops 先调；preview/publish/releaseReserve/decidePayout/decideRefund/buildFinancialAdjustment。
- prepareSettlement / reviewSettlement / publishSettlement / prepareWeeklySettlements。
- recordPaymentReceipt / recordNativeCreditReceipt / recordDebitReceipt / recordAttemptReceipt / buildRevenue / buildLateAdjustment。
- claimFinancialJob(state,deps,operationId)：send_once 或 query_original；本地 marker commit 后才外部发一次。
- applyFinancialOutcome(state,deps,operationId,{kind:unknown|not_found|receipt,evidence_id?,send_fence?})。
- recordPayoutReceipt / recordRefundReclaimReceipt / recordRefundReceipt / reconcileFinancialBoundary。

新增 collection 由 root 加入并迁移：financialPolicies / logicalRequests / attempts / billingItems；其余复用既有 adjustments、paymentAttempts、payoutAttempts、serviceInbox、reconciliationRuns 等。未改 types/state/index/ops/context/engine 或其他 agent 源码。

## 仍需外部授权/证据，不得写 PASS

1. 批准币种/nominal native unit /换算/规模/fee/tax/分享/准备金/时区/退款/区域/支付 provider 契约及审核人职责。
2. 获准 sandbox 真实签名 checkout/payment/payout/refund/query/迟到乱序回调；不得使用真实支付或凭据偷偷补验。
3. 原生固定 namespace / actor / contract 的实际原 credit/subtract receipt、individual debit commit、完整 actual attempts、商业 included 授权与关联排除范围。
4. 专用 normalized relational source repositories → restricted cash/mirror builder transaction 的生产装配与原生 PG 并发/重启/权限验收。当前 aggregate journal 不能伪装已完成 normalized 证明；缺桥 fail closed。
5. 未授权真实测试未执行。本机无 Docker/WSL；不为验收绕开 Native-first。
