# AnyGrok v0.5 财务 remediation — 第二阶段冻结交接

## 结论与真实执行证据

第二阶段已补第一阶段明确列出的可编码财务 source builders；不是外部支付/原生能力/真实 PG 验收已完成。

- 最终 2026-12-02 **17:28:51 +08**：financial remediation **59/59 PASS**；finance59 + projections43 + supply48 + evidence5 联合 **155/155 PASS**，exitCode 0。
- domain TypeScript noEmit exitCode 0，不写 dist，不跑全仓 formatter/build，不 install。
- 无后台 job；未使用真实资源、支付、凭据、网络生产服务、Docker/WSL 或内核数据库。
- 完整命令、stdout/stderr/exitCode：[finance-phase2-final-validation.json](finance-phase2-final-validation.json)。较早 54 项版本结果：[finance-phase2-validation.json](finance-phase2-validation.json)。第一阶段证据均保留。

## 第二阶段实现

### 1. 原精度 rounding remainder 累计与释放

[revenue.ts](../../packages/domain/src/revenue.ts) 的 accrueEarningRemainder：每个真实 earning economic key 唯一；按 supplier/currency/scale/policy digest 隔离累计 raw remainder，未够 ledger 精度的差额不丢失。累计跨过 ledger quantum 才新增 Dr supply_rounding_expense / Cr payable_rounding_accrual，保存来源证据和 raw/posted 累计，不把展示截断或内核差异记客户欠款。

[financial-jobs.ts](../../packages/domain/src/financial-jobs.ts) 的 releaseRoundingAccrual：批准 threshold、snapshot、独立 approval、当前风险/现金证据、剩余 posted accrual 再核；单独 rounding_release journal 到 available，业务键重放返回原单。源 earning 之后发生更正则阻断释放，不擅自重算/冲消已发布历史。

政策固定科目白名单：supply_rounding_expense / payable_rounding_accrual / settled_adjustment_loss；不允许请求或政策引入任意科目。

### 2. 已消费退款 / chargeback 来源与收益责任

- prepareConsumedRefund → approveConsumedRefund：typed consumed_refund_plan 只取原 paid allocations，明确原 order/transaction/mirror/lot；守恒、来源未被重复退款/拒付占用、原快照、两名独立 reviewer 及受益人非自审检查。批准后 Dr consumed_refund_loss / Cr refund_payable，原现金退款操作只发送一次。
- **不回收无关剩余额度**：已消费部分不再向原生 subtract，不改 lot.consumed 成 refunded；退款是独立现金损失/责任事实。原已消费来源链永久保留。
- recordChargebackReceipt：只凭真实已扣现金 typed receipt 产生一次 chargeback_cash；不同 event 同经济 cash key 不二扣；错 merchant/provider/currency/original transaction 拒绝。现金事实先入账，原 allocation 责任关联需要另一个完整 plan 和双人批准。
- applyChargebackAllocation / reverseConsumedAllocationEarnings：按原 paid basis、原 sharing ratio/weight/deductions 求 corrected earning；原 pending 可冲减原 pending；原已结算/paid 只能新增 loss reclassification + recovery review，不能挪其他 available/本金/bonus。
- payout funding_sources 冻结原 available journal 与 earning IDs。纠错只引用这些已证明的 paid payout，不把该 supplier 的所有提现都推为该 earning 的责任。

### 3. 迟到 FIFO 独立 proposal 与 additive 更正

proposeLateAllocationCorrection：typed plan 必须覆盖完整 [window_start,window_end)、无 continuation/gaps；按原 policy + occurred_at + 原 lot.available_from/id 重算确定性 FIFO，与 plan 逐项精确核对，不接受“审批过所以任意改来源”。

applyLateAllocationCorrection：重新核对 mirror/lot/原 allocations/earnings 快照、两名独立 approver、policy、来源剩余与非负。只新增 funding_allocation_delta 和 earning delta；**不覆盖或删除原 allocation**。mirror 由 held 恢复必须仍有原 committed debit、精度换算无差额；差额 journal 只核销已有证明的金额，不请求第二次 native debit。新 lot/新 mirror 正 delta 不伪造一条历史 original allocation。

### 4. 原 paid 出款退汇

recordPayoutReturn：核验原 payout intent digest、merchant ref、provider、currency/scale、原实际 paid transaction；return_transaction_id 单独永久唯一。只新增 Dr cash / Cr payable_return_hold；总退回不得超过原 net paid。原 paid payout/statement 不改，不把退汇当 failed 后自动重打。

### 5. 调整不漏关账

[settlement-service.ts](../../packages/domain/src/settlement-service.ts) 的 manifest 包含 exact adjustment IDs、signed delta、source journal、证据/审批及状态；review/publish 均重算。

- 原 earning 尚未关账：已 post 的 positive/negative pending adjustment 与原 earning **净额转账一次**，signed adjustment line 单独冻结，但不二次转现金。
- 原 earning 已 closed 后的 positive adjustment：下一批新增 settlement_adjustment journal 与独立 line，转 pending→hold/available 一次。
- 原 settled negative：新增冻结 non_cash_adjustments/loss line，不偷扣当前无关 available。
- 已 closed 周期之后迟到的已证 earning 在新批携原周期进入；原 closed statement 不增加行、不变 digest。
- preview 后新增 adjustment 会使 manifest 失效；重跑 closed 批次不二发。

### 6. 生产 source 接线字段

- PaymentOrder：真实 API idempotency_id，merchant_order_ref，payment_attempt_id；不是 builder 自造“真实请求” UUID。
- PaymentAttempt：冻结 namespace(environment/provider/merchant)、ordinal、provider_order_ref|null、created_at。
- Payout：真实 consumed step_up_id / API idempotency_id / reserve_journal_id / funding_sources。
- Earnings：paid_base、deductions、share_ratio、weight、net_paid_basis 在原事实时冻结，不让 DB 按当前政策重算。
- NativeDebit：verification_id、mapping_evidence_id、counter_evidence_id、coverage_evidence_id、debit_order_key、raw_native_amount 来自 typed source。没有事实的字段不伪造，normalized mapper 必须给 precise MAPPING_REQUIRED/held。
- applyFinancialOutcome(create_payment) 已识别原 intent digest 的 payment_receipt 并调用 cash-once builder；只有正常 allocated 才完成原操作，异常 cash 继续 held/case；checkout_session 本身不入现金。

## Root API / service 接线

handleFinancialOperation 已有以下严格 cases：

| case | body / params |
|---|---|
| releaseRounding | scope_digest, amount(decimal string), release_business_key, approval_ids[], evidence_id |
| proposeLateCorrection | consumer_id, evidence_id |
| applyLateCorrection | params.id=proposal；approval_ids[] |
| prepareConsumedRefund | order_id, evidence_id |
| approveConsumedRefund | params.id=refund；approval_ids[] |
| chargebackAllocate | params.id=chargeback；evidence_id, approval_ids[] |

service-only typed cash ingress：recordChargebackReceipt(state,deps,orderId,evidenceId) / recordPayoutReturn(state,deps,payoutId,evidenceId)。计划不是现金回执；其类名不可混用。

新增 collections 已由 root 加入：roundingAccruals / roundingReleases / allocationProposals / cashReturns；没有修改共享 types/state/index/engine/ops。

## source → normalized DB 对齐约束

已直接与 fix-storage 对齐 source 字段，不跨层 import db 到 domain。storage 负责专用 normalized mapper / source-specific restricted builder。已发现并告知的关键差异：

1. late 正 delta 可对应以前不存在的 mirror/lot allocation；DB 需要 nullable original_allocation_id + exact mirror_id/lot_id/proposal，而不能制造历史 allocation。
2. raw rounding remainder 最多 36 小数，posted ledger 最多批准的 ledger scale；不能用 exactAmount12 静默截断 raw。
3. cashReturns 关联原 payout result，不能捏成新的 payout attempt 或改原 paid。
4. zero 经济结果允许 no-op line 的 journal_id=null；signed adjustment line 金额可能负，不能误用 unsigned validator。
5. 真实 channel namespace generation/contract_digest/secret_reference/beneficiary_digest 等由批准配置/提供商证据产生；不从 UUID、opaque hash 或空默认值推导。
6. 原 native pricing_version_id 必须已有获批 policy version；原 debit 三类证明 ref 必须真实。缺字段精确拒绝，不把 aggregate JSON 当成 normalized proof。

这些是在 source 范围完成的契约对齐；**没有执行真实 PostgreSQL migration/并发/重启/数据库角色权限验证**，不能因此写生产桥已 PASS。

## Gap 更新（仅 source/local 层）

- GAP-072 / W41：第二阶段补 remainder 累计/释放 journal 与测试；更正后自动放款保持安全阻塞。
- GAP-070 / W43：补已消费退款/chargeback 原 allocation→earning→closed statement→paid responsibility 与现金 single-effect，独立审批。
- GAP-055 / W45：补 late source allocation additive proposal + 双人审批；正向 adjustment 关账真实接入，不再 pending 永久遗漏。
- GAP-067 / W49：补原 ref/transaction 退汇单独现金入账与 held review；不自动重复出款。
- GAP-057/GAP-225：第一阶段源码缺陷关闭仍成立，新增 adjustment 不影响已冻结历史摘要。

## 外部未验，不得写 PASS

真实 provider sandbox、native original-operation/individual committed debit/完整 actual attempts、商业 included 与关联范围、真实 PG 并发/权限/故障恢复与 normalized builder 的线上装配仍未授权实测。无真实证明继续 held 是正确边界，不代表外部缺口已通过。全部本地测试使用显式 synthetic environment/HMAC fixtures，不用了真实凭据或真实业务资源。
