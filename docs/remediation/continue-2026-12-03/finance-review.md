# First repair financial batch — 独立只读 review

- Reviewer：review-repair-finance；委派方：lead。
- 开始：2026-12-03 03:09:10 Asia/Taipei；预算：最多 10 分钟，确认两条后即收束。
- 范围：当前财务首修批次的实际 domain producer、独立 source validation / authoritative replay / prepared persistence 调用链，以及实际新测试和 fixtures。
- **结论：2 条强源码级交互问题，均已提前发送给 root 并获接修；以下是修复前观察，不是 root 后续修改的验收。**
- 本 reviewer 没有运行测试、构建、网络、PG、现金或虚拟化；只读源码/测试，且只新建本报告和配套 JSON。根报告的 scoped 133 revenue + 36 refund / payment 通过，以及 full retest / assertion 数量，均不算本 reviewer 的独立认证。
- 源版本：当前工作树；只读 git 探测显示 HEAD 尚不存在，不能引用一个已提交版本。root 同时修复中，以下行号锚定阅读时的 pre-fix 内容。

## F1 — 已排除/失败的 0 收益被 consumed refund 重算为正收益，持久化 fail-closed 导致合法退款不可用

**分类：已确认源码级逻辑可用性问题；不是已证明现金盗付。**

### 触发条件及实际链

1. 完整、已计量的 failed / cancelled / timed_out / partial attempt 或被排除的供给，已有 earning.amount=0、status=excluded。这是合法 producer 输出，不是手造坏行：
   - [revenue.ts:161–168](<D:/dev/copypaste/anygrok/packages/domain/src/revenue.ts#L161-L168>) 的 zeroNormal 明确生成 excluded / 0。
   - [revenue-outcome.test.ts:33–48](<D:/dev/copypaste/anygrok/packages/domain/src/revenue-outcome.test.ts#L33-L48>) 也将失败/排除的 0 和未知的 null 分开。
2. 原 paid allocation=6，原 share=0.5、weight=1、deductions=0；合法已消费服务退款 2，具有原 payment、allocation parts、批准 loss policy 和两名独立 approver。
3. [financial-jobs.ts:299–310](<D:/dev/copypaste/anygrok/packages/domain/src/financial-jobs.ts#L299-L310>) 的 approveConsumedRefund 调用 reverseConsumedAllocationEarnings。
4. [revenue.ts:282–285](<D:/dev/copypaste/anygrok/packages/domain/src/revenue.ts#L282-L285>) 遍历所有 amount!==null 的 earnings，未保留 excluded/failed 的原 0，直接算 remaining=(6-2)，corrected=4*0.5=2。
5. [revenue.ts:260–263](<D:/dev/copypaste/anygrok/packages/domain/src/revenue.ts#L260-L263>) 的 applyLinkedEarningDelta 因 current=0 得 delta=+2，生成正向 financial_adjustment / payable_pending。
6. [normalized-source-validation.ts:90–95](<D:/dev/copypaste/anygrok/packages/db/src/normalized-source-validation.ts#L90-L95>) 对 consumed linked delta 要求 delta<0，真实 producer 产生的 +2 因而被拒绝；[normalized-unit.ts:48–50](<D:/dev/copypaste/anygrok/packages/db/src/normalized-unit.ts#L48-L50>) 在 prepared SQL 前执行该验证。

### 反证与边界

- 持久化的负 delta 约束确实挡住了该正向收益；不能据此宣称已经能盗付现金。可证影响是这类本应合法的 partial consumed-service refund 在持久化边界整体被拒绝。
- 不是原 payment / parts / 双人审批缺失导致；这些条件在该路径可以全部真实满足。
- 不是要求未完成/未知收益强行变成 0：unknown/null 应继续保持未知。
- 新退款正向覆盖只枚举 none / eligible / settled / paid，未与 excluded/failed 0 交叉：[consumed-refund-source.test.ts:37–47](<D:/dev/copypaste/anygrok/packages/db/tests/consumed-refund-source.test.ts#L37-L47>)。

**最小修复方向：** 原 excluded / 已知失败 0 始终保持 0，不因退款重新激活；允许 no_effect、无新收益 journal。不要放松持久化对正向 consumed delta 的拒绝。

**交给 root 的复现伪代码（未执行）：** 实际 funding/debit → 完整 failed attempt → buildRevenue 得 excluded/0 → plan/refund2/双人 approve → 要求 refund control 可 persist，earning 仍 0，无正向 linked journal。

## F2 — consumed reversal 先于首次收益，后到成功 basis 仍用旧 paid base，漏掉已消费退款的收益责任

**分类：已确认源码级时序/会计逻辑问题；真实 PG / 现金最终效果未验证。**

### 触发条件及实际链

1. 已有 posted paid allocation=6，但收益证据尚未到达，或 earning 仍为 amount=null。退款 fixture 明确允许无 earnings 的合法退款：
   - [consumed-refund-source.ts:117–122](<D:/dev/copypaste/anygrok/packages/db/tests/fixtures/consumed-refund-source.ts#L117-L122>)；
   - [consumed-refund-source.test.ts:37–47](<D:/dev/copypaste/anygrok/packages/db/tests/consumed-refund-source.test.ts#L37-L47>) 的 none 分支。
2. approveConsumedRefund 处理退款 2，追加 consumed_paid_reversal，但 [revenue.ts:282–285](<D:/dev/copypaste/anygrok/packages/domain/src/revenue.ts#L282-L285>) 只调整当时 amount!==null 的收益；none / pending 没有 linked earning delta。
3. 等原现金退款已确认后，再收到同一消费的完整 succeeded attempt / revenue_basis。这个顺序不依赖发送前篡改 review snapshot：
   - [financial-jobs.ts:247–254](<D:/dev/copypaste/anygrok/packages/domain/src/financial-jobs.ts#L247-L254>) 可完成同一原退款，保留 consumed reversal；
   - 实际入口 [trusted-receipt.ts:25–26](<D:/dev/copypaste/anygrok/packages/domain/src/trusted-receipt.ts#L25-L26>) 调用 recordAttemptReceipt / buildRevenue；独立 replay 同样在 [normalized-verifier-service.ts:68](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L68>) 调用它们。
4. [revenue.ts:150–169](<D:/dev/copypaste/anygrok/packages/domain/src/revenue.ts#L150-L169>) 只取旧 mirror.eligible_paid=6、deductions=0，再按成功 attempt 计算 6*0.5=3；没有读取已有 consumed_paid_reversal。effective refundable basis 已有 2 的 reversal，责任调整后的有效收益应是 (6-2)*0.5=2，却没有后补 -1。
5. 可见 TS 持久化门没有弥补此遗漏：[normalized-source-validation.ts:53–56](<D:/dev/copypaste/anygrok/packages/db/src/normalized-source-validation.ts#L53-L56>) 核验真实成功/计量，不读取先前 consumed reversal；[normalized-finance-mapper.ts:26](<D:/dev/copypaste/anygrok/packages/db/src/normalized-finance-mapper.ts#L26>) 只投影 producer 的 paid_base / net_paid_basis / amount。

### 反证与边界

- 如果收益已存在，再做退款，本批既有 reverseConsumedAllocationEarnings 会新增负 delta；本问题严格限定为退款先于首次收益完成 / pending→known 的顺序。
- fresh send 的 snapshot 检查确实能挡住发送前相关事实变化：[financial-jobs.ts:283–287](<D:/dev/copypaste/anygrok/packages/domain/src/financial-jobs.ts#L283-L287>)。因此复现将后到收益放在退款已确认之后，而不是假定该检查不存在。
- 成功 attempt 的 gate 本身不应放松，missing/unknown 也不能用推测补齐。本缺口是已有 reversal 的生命周期未闭合，不是 outcome 判定失败。
- 未验证数据库存储过程是否另有最终阻断；不把真实 PG / 现金未验当漏洞。即使最终阻断，当前 producer 输出也未闭合到正确责任结果。

**最小修复方向：** 首次收入完成时将已有 consumed reversal 纳入有效收益责任；保留原 mirror/paid-base/原 earning 的历史语义，可用明确 additive correction。已有原收益 3 + linked -1 重播时不能重复再扣，也不能把旧 earning 改成 2 后再保留 -1。

**交给 root 的复现伪代码（未执行）：** 实际 funding/debit6 → 无 earning → consumed refund2/approve/同原退款 receipt confirmed → 后到完整 success+basis → effective earning=2；重复 basis 不追加第二份 -1；原 paid history 不变。

## 本次覆盖与正向反证

| 主题 | 当前实际代码观察 | 边界 |
|---|---|---|
| consumed service refund 不 subtract | [financial-jobs.ts:307–310](<D:/dev/copypaste/anygrok/packages/domain/src/financial-jobs.ts#L307-L310>) 直接 loss/control + cash refund op；[consumed-refund-source.test.ts:37–47](<D:/dev/copypaste/anygrok/packages/db/tests/consumed-refund-source.test.ts#L37-L47>) 检查无 native_subtract、funding lots 不变。 | 已读测试，未执行。 |
| 原 payment / parts / amount / 2 approvers | [normalized-source-validation.ts:14–35](<D:/dev/copypaste/anygrok/packages/db/src/normalized-source-validation.ts#L14-L35>) 重载独立 plan/payment，绑定原 order/consumer/transaction/policy/amount/parts/snapshot；[financial-evidence.ts:14–16](<D:/dev/copypaste/anygrok/packages/domain/src/financial-evidence.ts#L14-L16>) 检查至少两名独立 reviewer、受益人禁止自审。 | 未发现这组 predicates 的独立强绕过。 |
| paid history immutable | [normalized-source-validation.ts:87–95](<D:/dev/copypaste/anygrok/packages/db/src/normalized-source-validation.ts#L87-L95>) 核原 earning、settlement、paid payout 和 exact original_payout_ids；domain 追加 linked delta/loss，不抹原 paid 事实。 | 此处保持为修复不变量。 |
| unknown fence / recovery | [financial-jobs.ts:173–200](<D:/dev/copypaste/anygrok/packages/domain/src/financial-jobs.ts#L173-L200>) 先对已 sent/unknown 返回 query_original，fresh send 才递增 fence；未知不是 success。 | 未做实际网络恢复。 |
| 独立 registry 撤销 | [payment-claim-source.ts:7–16](<D:/dev/copypaste/anygrok/packages/db/src/payment-claim-source.ts#L7-L16>) 在 fresh consumed cash claim 重新核 registry/aggregate 精确绑定、撤销、期限和 raw digest；[normalized-verifier-service.ts:43](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L43>) 实际 payment_claim hook 已接入；已 sent/unknown 不为重复发送重新验证 fresh sources。 | [payment-claim-source.test.ts:10–16](<D:/dev/copypaste/anygrok/packages/db/tests/payment-claim-source.test.ts#L10-L16>) 为独立 map 的合成测试，不是真现金认证。 |
| 成功 attempt gate 到 persist | [revenue.ts:93–136](<D:/dev/copypaste/anygrok/packages/domain/src/revenue.ts#L93-L136>) 重读原 attempt/metering、校验历史 account/subject/namespace/time；[normalized-source-validation.ts:53–56](<D:/dev/copypaste/anygrok/packages/db/src/normalized-source-validation.ts#L53-L56>) 在 positive earning journal 验证时调用 assertNormalRevenueAttempt；[normalized-unit.ts:34–50](<D:/dev/copypaste/anygrok/packages/db/src/normalized-unit.ts#L34-L50>) 在 SQL 前闭合验证。 | F1/F2 是与 reversal 的交互，不是把此 gate 当不存在。 |
| failed 0 / unknown null | [revenue.ts:161–168](<D:/dev/copypaste/anygrok/packages/domain/src/revenue.ts#L161-L168>) 本体正确区分；[revenue-outcome.test.ts:33–48](<D:/dev/copypaste/anygrok/packages/domain/src/revenue-outcome.test.ts#L33-L48>)、[revenue-outcome.test.ts:72–105](<D:/dev/copypaste/anygrok/packages/domain/src/revenue-outcome.test.ts#L72-L105>) 有实际 producer 覆盖。 | F1 正是该正确的 0 后续被退款误重算。 |
| 新 fixture 的根生产者 | [consumed-refund-source.ts:18–43](<D:/dev/copypaste/anygrok/packages/db/tests/fixtures/consumed-refund-source.ts#L18-L43>) 明示独立 HMAC original map；[consumed-refund-source.ts:58–95](<D:/dev/copypaste/anygrok/packages/db/tests/fixtures/consumed-refund-source.ts#L58-L95>) 由 quote/payment receipt/credit/debit/attempt/revenue/settlement 实际 domain producer 建链。 | fakeTx 仅证明 TS prepared persistence 调用：[consumed-refund-source.test.ts:14–22](<D:/dev/copypaste/anygrok/packages/db/tests/consumed-refund-source.test.ts#L14-L22>)，不宣称真实 PG 认证。 |

## 交付状态

- 两项均已即时回报，root 已接修并计划增加真实 fixture 的 excluded/0 与 late reversal basis 回归。
- 本报告不抢写 source/test，不代替 root 测试集结论；没有新增财务 policy，也没有推导 gross 绝对退款上限。
- review 截止于以上两项；root 修复后的结果由 root 单独复验。
