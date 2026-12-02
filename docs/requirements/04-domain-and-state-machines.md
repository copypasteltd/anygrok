# AnyGrok 建议领域模型与生命周期状态机

> **draft v0.2｜待用户评审｜概念模型，不是物理全 schema、接口实现或已完成能力**
>
> 本文描述业务对象、身份/所有权边界、建议键、必须保持的约束和合法状态迁移。实体名、字段名、状态和事件名均为规划建议，不意味着现有 Sub2API、支付渠道或上游已经暴露相应接口/字段。

## 1. 基线与配套文档

编写前已完整读取[总体方案 v0.1](<../01-product-and-architecture.md>)和[能力核验与技术验证清单 v0.1](<../02-sub2api-feasibility-and-validation.md>)。固定提交存在 user/account/usage/OAuth 结构，不足以证明下述一致性、attempt 级事件、原子不可调度创建、付款查询或 paid 隔离已经实现。

- 财务规则与固定 ID 以[03-financial-rules.md](<03-financial-rules.md>)为准：FR-BILL-001～008、FR-SET-001～006、FR-PAY-001～006。本页不重复发明另一组相同含义的财务需求。
- 身份、授权、资源和 Key 的功能需求由[01-functional-requirements.md](<01-functional-requirements.md>)定义：身份 FR-ID-001～006、消费 FR-CONS-001～008、供给 FR-SUP-001～010、运营 FR-OPS-001～006。本页采用已对齐的 ID，最终由[07-traceability.md](<07-traceability.md>)核对映射。
- 商业范围、上游许可、决策编号和 TBD 关闭以[00-scope-and-decisions.md](<00-scope-and-decisions.md>)统一维护。本页不独立分配可能冲突的 DEC 编号。
- 用户状态用语与动作入口在[02-pages-and-user-journeys.md](<02-pages-and-user-journeys.md>)落地；状态对应契约在[05-system-and-api-contracts.md](<05-system-and-api-contracts.md>)确认；异常与并发验收汇入[06-quality-and-acceptance.md](<06-quality-and-acceptance.md>)。
- 除本文和财务文档外的链接是配套规划引用，不意味着这些文档已完成或已被本轮修改。

## 2. 概念边界与通用类型

### 2.1 三条不可合并的身份链

功能关联：FR-ID-001/002/005 定义身份与主体，FR-CONS-002/003/004 定义 Key，FR-SUP-001/002/003 定义供给授权与绑定；资金关系另见 FR-BILL/SET/PAY。

平台 User 代表自然人登录身份；ConsumerAccount 代表消费与预付资金主体；SupplierProfile 代表供给合同受益主体。

下图是逻辑关联，不是数据库 join 或接口调用图。

~~~text
User ── Identity(provider + stable_subject)
  │
  ├─ ConsumerAccount(个人；企业组织后续)
  │      └─ GatewayMapping(type=user) ── Sub2API 下游 user
  │           └─ ApiKeyRef ── Sub2API 下游 Key
  │
  └─ SupplierProfile(合同/身份核验/受益人)
         └─ SupplyResource
              ├─ OwnershipVersion(生效区间、供应受益人)
              ├─ ConsentVersion(范围、协议与授权引用)
              ├─ GatewayMapping(type=account) ── Sub2API 上游 account
              └─ CapacityObservation(included / paid / unknown)

ConsumerAccount ── LogicalRequest ── RequestAttempt(实际资源 + 所有权快照)
                                    └─ UsageEvidence / DebitEvidence
ConsumerAccount ── PaymentOrder ── CreditLot ── FundingAllocation
DebitEvidence + FundingAllocation + RequestAttempt + RuleVersion
                    └─ EarningLine ── SettlementLine ── WithdrawalOrder
~~~

X 稳定身份不自动等于 Grok 稳定身份；X 登录成功不是 Grok 授权，也不是转售许可。上游可能有 team/product 维度，需按真实可靠标识确定资源粒度，不能按显示名、邮箱或 token 文本简单去重。

### 2.2 通用概念值

| 类型 | 目标定义/约束 | 不得假设 |
|---|---|---|
| InternalId | 平台生成、不可重用的内部 ID | 不要求等于任何内核数字 ID |
| ExternalRef | 环境、内核/渠道实例、商户或租户命名空间、对象类型、外部 ID、必要的实例世代 | 外部 ID 在不同环境/重装后仍全局唯一 |
| Money | 明确 currency/unit + 定点 decimal/整数单位值 + scale；quote/费率/费用运算不使用二进制浮点 | 一份无币种数字就是现金；JS Number 可安全做财务计算 |
| Rate/UnitPrice | 规范十进制、有分母单位、适用模型/计费模式和版本 | 费率与支付最小单位使用相同精度 |
| Time/Interval | UTC 存储，显示/周结保留 IANA 时区；有效区间采用 [valid_from, valid_to) | 服务器本地时区就是财务时区；摄取时间等于发生时间 |
| QuoteSnapshot | 主体、gross/net、费用/税、币种、汇率、有效期、收款资料/规则版本、不可变 payload digest | quote＝占款，或提交后可后台改金额 |
| EvidenceRef | 稳定来源 ID、抓取/发生时间、来源版本、覆盖范围、必要 digest 和可信度 | 字段名“actual”本身证明现金真实性 |
| SecretRef | 受保护凭证的引用、用途、轮换版本和访问域 | 本地明文复制上游凭证；JSONB 等于应用层加密 |
| BusinessIdempotencyKey | 主体/操作命名空间 + 稳定业务引用；另存 payload digest 并在同键内容变化时拒绝 | 队列任务 ID 或短 TTL 等于永久金融防重 |
| AggregateRevision | 原子竞争检查版本，建议用于状态转移和金额占用 | 每次客户端刷新就授予写权限 |

币种、分润比例、准备金比例/期限、最低提现、手续费、税费及精度规则均 **TBD**；周结仅建议 Asia/Taipei。示例数量不构成配置批准。

## 3. 建议领域实体、键与约束

以下只列决定业务正确性的属性，不列完整列类型、索引/分区/存储、迁移与 API DTO。最终物理结构需经授权/财务/性能设计评审。

### 3.1 身份、消费与内核映射

| 概念实体 | 关键身份/引用 | 建议唯一性与约束 | 生命周期/关联需求 |
|---|---|---|---|
| User | user_id；profile 引用；状态；revision | 不以 X handle/邮箱为主键；财务主体不随昵称变动 | FR-ID-001/005/006；财务历史保护关联 FR-BILL-008、FR-SET-004、FR-PAY-006 |
| Identity | identity_id、provider、stable_subject、user_id | 同环境 provider + stable_subject 唯一关联一个有效用户；账号合并需受控流程，不转移历史凭证 | FR-ID-001/004；不替代 FR-SUP-002/003 的 Grok 授权 |
| Session / StepUpEvidence | session_id、user_id、auth_strength、expires_at | 会话过期/撤销后不能触发敏感动作；不在日志存令牌原文 | FR-ID-003/004、FR-PAY-001/003、FR-CONS-002/003、FR-SUP-008 |
| ConsumerAccount | consumer_id、owner_type/owner_id、currency policy | MVP 一个个人消费主体映射一个下游 user；组织后续不借用员工个人账户；余额主体明确 | FR-BILL-001～008 |
| Organization / Membership（后续） | organization_id、member_user_id、role/version | 员工离职不抹去组织账单；管理员角色变动不重写交易时主体 | 范围待定；FR-BILL-001、FR-SET-006 |
| GatewayMapping | mapping_id、local_object_ref、ExternalRef | 外部 ref 唯一映射当前合法对象；平台 consumer 到指定内核 user 的有效映射唯一；重建保留旧世代 | FR-BILL-003/005/007；开户与 Key 功能 |
| ApiKeyRef | key_ref_id、consumer_id、mapping_id、外部 Key ID、前缀、权限版本 | 不把完整 Key 放报表；所有 CRUD 检查 consumer 归属；Key 删除不删使用/账单 | FR-BILL-005、FR-SET-006 |

### 3.2 供给、授权与所有权

| 概念实体 | 关键身份/引用 | 建议唯一性与约束 | 生命周期/关联需求 |
|---|---|---|---|
| SupplierProfile | supplier_id、user/beneficiary_ref、合同与身份核验版本 | 同一登录用户与真实受益人可不同概念；资金资格须可核验，关联受益人用于防刷 | FR-SET-001/005、FR-PAY-001 |
| SupplyResource | resource_id、provider、可靠 upstream subject/team/product 引用、binding_epoch | 同一可用资源不得同时归多个有效受益人重复计酬；同资源多分组不复制经济供给 | FR-BILL-005、FR-SET-001/005；供给功能 |
| OwnershipVersion | ownership_version_id、resource_id、supplier_id、valid interval、approval/evidence | 同一经济资源有效区间不重叠；版本不可变；历史贡献引用具体版本；在途迁移需排空/冻结守卫 | FR-SET-001/004/006 |
| ConsentVersion | consent_id/version、resource_id、grant_scope、协议版本、授权引用、有效时间/撤销时间 | 有效同意与许可分开；不能扩大上游实际 scope；协议改变不得事后覆盖旧快照 | FR-SET-001/002；授权/撤销功能 |
| SupplyAuthorizationSession | authorization_id、owner_user_id、resource/application_ref、nonce/state binding、PKCE/SecretRef、expires_at | 一次性消费；和平台用户/正式客户端/回调绑定；不存可回显 code 或任意回传 URL | 资源授权功能；结果影响 FR-SET-001 |
| CredentialVersion | credential_ref/version、resource_id、issuer/audience/scope、expires/rotation、revocation | 不把换 token 当新经济资源；凭证仅受限域访问；没有验证不能声称完整 OIDC/加密已具备 | FR-BILL-005、FR-SET-001；授权功能 |
| SharePolicyVersion | policy_id/version、resource_id、模型/时段/限制、user pause、paid_policy | 每次调度使用生效版本；硬自用预留仅在可证明时承诺；paid 默认不允许 | FR-BILL-005、FR-SET-001/005 |
| CapacityObservation | observation_id、resource_id、product/window/source、included/paid/unknown、observed_at/coverage | 区分本地统计和权威观测；未知非零；额度估算不能做现金资产或硬剩余保证 | FR-BILL-005、FR-SET-001；容量/健康功能 |
| RiskCase / RelatedBeneficiaryLink | case_id、受影响主体/金额/证据、policy_version、review | 风控结论可申诉、可追踪；不能任意删除分录或保留无来源没收 | FR-SET-005、FR-PAY-001/003 |

### 3.3 支付、额度来源与扣费证据

| 概念实体 | 关键身份/引用 | 建议唯一性与约束 | 生命周期/关联需求 |
|---|---|---|---|
| FinancialQuote | quote_id、purpose、payer/beneficiary、Money 明细、账户/政策版本、expires_at、digest | 金额与费用用 Decimal/整数；已签发快照不可改；过期重签需用户重确认 | FR-BILL-001/006、FR-PAY-001 |
| PaymentOrder | payment_order_id、consumer_id、quote_id、merchant_ref | 一个明确实付责任；多尝试分别保存；收款与入额度分轴 | FR-BILL-001/002/003 |
| PaymentAttempt / ProviderPaymentEvent | attempt_id、order_id、channel/merchant、原交易/事件引用、effect_state | 渠道事件去重不同于成功交易去重；多个通知不能多入账；未知保留原引用 | FR-BILL-002/007/008 |
| CreditOperation | operation_id、consumer_id、原订单/批准调整、gateway_ref、idempotency_key/payload | 同业务加额度意图唯一；金额/币种/actor 变化不能同键重放；状态不确定不再 add | FR-BILL-003/007 |
| CreditLot（bonus provenance） | lot_id、consumer_id、paid/bonus/subsidy 等 source、原订单/活动、资格/过期/规则版本 | 不可负分配；来源额度守恒；赠金不自动实付化；转换保留来源链 | FR-BILL-004/008、FR-SET-002/005 |
| FundingAllocation | allocation_id、debit_ref、lot_id、金额、allocation_rule/version、effective order | 合计等于镜像核实扣费；同批次可用额原子保护；迟到需按冻结排序/规则纠正 | FR-BILL-004/005/008 |
| LogicalRequest | logical_request_id、consumer/key ref、报价/价格规则、requested model、execution status | 客户重试幂等语义须契约；一次逻辑请求只有一个最终可对账结论，允许多个明细 | FR-BILL-005、FR-SET-001 |
| RequestAttempt | attempt_id、logical_request_id、ordinal、实际 resource/gateway account、owner/consent/policy version、result | ordinal/来源 ID 可区分每次尝试；实际资源必须有证据，不能后补当前所有者 | FR-BILL-005、FR-SET-001/002 |
| UsageEvidence | usage_evidence_id、source event/record、attempt_ref、计量/缓存/模型/时间、可信度 | 不同计量单位不混加；源 ID 只在实例/世代内唯一；原始证据不可默改 | FR-BILL-005/006/007、FR-SET-001 |
| DebitEvidence / BillingMirror | debit_id、kernel instance/epoch、源经济扣费 operation/合法明细、event 引用、logical/attempt 引用、Money、rule | 经济扣费 operation/明细唯一与传输 event 去重分开；新补全 event 不能重核销；内核唯一扣款，usage 与扣款可分离待核验 | FR-BILL-005/007、FR-SET-002 |
| RefundCase / ChargebackCase | case_id、原支付/渠道退款或争议 ref、source lots/usage/earning refs、reserved amount | 原路退款、拒付独立事实不混提现；原单退款上限与并发保护；未知不重退 | FR-BILL-008、FR-SET-004 |

### 3.4 账本、收益、周结与出款

| 概念实体 | 关键身份/引用 | 建议唯一性与约束 | 生命周期/关联需求 |
|---|---|---|---|
| LedgerAccount | ledger_account_id、主体、币种、用途分区 | 消费实付/赠金、供应 pending/hold/available/reserved 分开；余额是分录投影 | FR-BILL-004/006/007、FR-PAY-002 |
| Journal / JournalLine | journal_id、业务键、原交易/冲正引用、Money、posted_at | 每币种借贷平衡，posted 不改删；同动作仅一次有效记账 | FR-BILL-001～008、FR-SET-002～005、FR-PAY-002/005/006 |
| PricingVersion / ShareRuleVersion | rule_id/version、适用范围/期间、费率、扣除/补贴/舍入 | 生效区间与优先级明确；请求/贡献引用不可变版本；TBD 不得当 0 | FR-BILL-006、FR-SET-002/003/004 |
| Attribution | attribution_id、billing item、attempt/owner_version、weight、evidence_status | 同服务总权重≤1；归因修正保留旧版本并走调整链 | FR-SET-001/002/004 |
| EarningLine | earning_id、billing/attribution、beneficiary、source allocation、rule_version、amount | 合格证据与非关联约束齐备；同贡献收益不因重绑重建一份；估算不是可提现 | FR-SET-001/002/005 |
| SettlementBatch / Statement / Line | batch_id、period/timezone、currency、beneficiary、watermark、earning/adjustment refs | 同项只进入一份有效确认行；已发布关账不可原地改；周期 UTC 边界与时区冻结 | FR-SET-003/004/006 |
| Adjustment | adjustment_id、原 earning/statement/request/payment、原因事件、delta、审批 | 原因唯一性防重复；不覆盖历史；现金追回与业务差额分开 | FR-BILL-008、FR-SET-004 |
| ReserveHold / Release | hold_id、受益主体、原因/风险版本、金额、conditions、release refs | 比例/期限 TBD；仅释放已批准部分；重复释放无新增可用 | FR-SET-005、FR-PAY-001/002 |
| PayoutDestinationVersion | destination_id/version、beneficiary、channel、加密资料 ref、核验/有效期 | 改收款资料不篡改已确认提现单；脱敏展示；变更 step-up | FR-PAY-001/003/005 |
| WithdrawalOrder | withdrawal_id、beneficiary/currency、quote/destination version、gross/net/fee/tax、reservation journal | 可提现合格额原子占款；unknown 不释放；删除账号不取消历史资金责任 | FR-PAY-001～006 |
| PayoutAttempt / PayoutEvent | payout_attempt_id、withdrawal_id、merchant payout ref、channel tx/event、effect_state | 对外引用稳定；原结果未终局前不可换键打第二笔；成功现金事实唯一核销 | FR-PAY-003/004/005/006 |
| ReconciliationRun / DifferenceCase | run_id、source snapshot/watermark/as_of、coverage、difference ref | 未分页完或源不可用不称完整；差异修复有原证据和幂等补偿 | FR-BILL-007、FR-SET-006 |
| Inbox / Outbox / AuditEvent | event_id、origin、aggregate revision、业务键/digest、delivery/effect status | 同事务保存本地意图/效果与消费去重；敏感内容不进普通日志；不虚称跨系统 exactly-once | FR-BILL-002/003/005/007/008、FR-PAY-004/005 |

## 4. 所有权版本、归因时间与保留历史

### 4.1 两种冻结时间

1. logical request 接受时冻结消费者、Key 权限/价格规则和计费政策。
2. 每个实际 attempt 被接纳时冻结实际上游资源、OwnershipVersion、授权/分享范围和分润规则引用；A 失败切 B 必须分别冻结，不能用第一次或最后一次的账号覆盖全链。
3. 迟到 usage/扣费关联原 attempt；没有可靠发生时间或原版本引用，进入证据待核实，不回填当前所有者作为答案。
4. 结算归期依据批准发生时间/规则，而不是随意按摄取时间。请求跨边界、attempt 跨边界的最终归期政策 TBD，应在发生前冻结并统一用于报表。

### 4.2 资源迁移与重绑约束

| 场景 | 必须满足的约束 | 关联需求 |
|---|---|---|
| 同资源被另一供给者申请认领 | 稳定上游身份/资源粒度核实；旧有效 ownership 不可重叠；先隔离争议，不能抢绑后即调度 | FR-SET-001/005 |
| 旧资源解绑后新受益人合法重绑 | 旧 epoch 关新调度、排空/按政策处置在途；终止旧有效区间；审批后新 epoch/ownership；同经济资源仍可关联旧身份 | FR-SET-001/004 |
| token 刷新或轮换 | 更新凭证版本，不创建新经济资源/所有权，不重新发收益 | FR-SET-001 |
| 资源换组、名称变化、内核重新导入 | 不改变历史受益人和计费事实；映射世代变化可追溯 | FR-BILL-005/007、FR-SET-001 |
| 原账号撤销授权后迟到计费 | 不重新启用凭证；仅按已发生的原贡献和授权时点核验，历史补记依旧引用旧版本 | FR-SET-001/004 |
| 用户注销、Key 删除、供给撤销 | 关闭新的业务能力，历史财务留存按批准法律/隐私政策处理；不得 cascade 删除 journal/usage 结算证据 | FR-BILL-008、FR-SET-004/006、FR-PAY-006 |

所有权变更不是“把 owner_id 改成别人”这么简单；默认不提供自由转卖/转让资源能力。获准变更需有明确权属证据和审批。

## 5. 通用状态迁移协议

所有表格的状态名为平台规范建议；adapter 可映射真实内核/渠道状态，但不得删掉未知/在途状态。

- 迁移必须校验当前状态、aggregate revision、主体权限、必要 quote/规则版本、证据与幂等键；并发旧版本写入应拒绝或重新核验。
- 本地订单/分录/outbox 尽量同事务；外部动作一旦可能生效，保留 effect_state 和原引用，不能因本地失败回滚外部事实。
- 同一事件重复不会重复产生副作用；同键不同 payload 是冲突，不是覆盖。事件可以乱序到达，禁止用“最后通知 wins”管理现金。
- 系统状态和用户显示语句分开；unknown 要显示待核实，不能翻译成失败或已到账。
- 没有列出的迁移默认不允许；确有新业务需补规则和验收，不由后台直接改字段绕过。
- 以下“终局失败”指可信证据证明该对外责任链不会再执行付款/加额度，不等于超时、单次查询未找到或任务重试耗尽。

## 6. 身份开户与 API Key 状态

关联 FR-ID-001/002/003/004/005、FR-CONS-002/003/004；平台资料与通知由 FR-ID-006 管理，不应借资料编辑改变已发生财务主体。

### 6.1 ConsumerAccount 内核开户/映射

| 当前状态 → 目标状态 | 触发与守卫 | 必须记录的动作/副作用 | 禁止/异常处理 | 关联 |
|---|---|---|---|---|
| absent → provisioning | 平台身份已验证；消费主体唯一性通过 | 创建本地主体、映射意图与 outbox；初始未有充值余额 | 不能把 X 昵称当唯一键 | 功能文档登录/开户；FR-BILL-003 |
| provisioning → ready | 查到正确外部 user 且映射唯一 | 记录环境/实例/世代/外部 ID 和回执 | 回执超时不新建第二 user | FR-BILL-003/007 |
| provisioning → sync_failed / result_unknown | 明确拒绝/可能已建但结果未知 | 保存原操作，显示开通中/待核实 | 不开放未就绪 Key/充值执行流程 | FR-BILL-001/003 |
| sync_failed/result_unknown → provisioning/ready | 核查原引用；证明重试安全或已成功 | 重用业务引用；补齐映射 | 不凭“查不到一次”判不存在 | FR-BILL-003/007 |
| ready → restricted → ready | 风控限制/解除，权限与证据有效 | 控制新消费/Key 变更，保留历史 | 不抹账、不释放提现占款 | FR-BILL-007/008、FR-PAY-006 |
| 任一 → closed_for_new_business | 合格注销/关闭 | 停止新操作；保留财务与补偿入口 | 不直接删除已存责任 | FR-BILL-008、FR-SET-004 |

### 6.2 ApiKeyRef

| 当前状态 → 目标状态 | 触发与守卫 | 动作/结果 | 关联 |
|---|---|---|---|
| requested → creating → active | consumer ready、归属与允许能力核实；受控委托方式可用 | 建 Key 与本地引用；必要时仅创建环节展示明文 | 功能文档 Key 管理；FR-BILL-005 |
| creating → result_unknown / failed | 外部可能成功/已明确拒绝 | 查原 Key，不能生成无限新 Key | FR-BILL-007 |
| active → disable_requested → disabled | 用户/风控停用且内核生效确认 | 新请求不再接受；在途按冻结政策处理 | FR-BILL-005、FR-SET-006 |
| active → expired / revoked | 到期/撤销生效 | 关闭使用，保留历史 usage/账单 | FR-BILL-005/008 |

Key 的额度/模型/IP 等能力只有固定版本支持并验证后才能承诺；本状态机不隐含全套 API 已可用。

## 7. OAuth 与供给资源状态

关联 FR-SUP-001 申请、FR-SUP-002 授权会话、FR-SUP-003 结果绑定、FR-SUP-004 状态/容量、FR-SUP-005 审核激活、FR-SUP-006 分享限额与现金保护、FR-SUP-007 暂停恢复、FR-SUP-008 撤销重授权。FR-SUP-009/010 分别投影匿名用量与收益/提现入口，不改变底层财务规则。

### 7.1 授权会话

| 当前状态 → 目标状态 | 触发与守卫 | 动作/结果 | 不得发生 |
|---|---|---|---|
| requested → auth_url_ready → awaiting_authorization | 用户有申请权，正式 client/redirect/scope 已获准 | 绑定平台用户、授权用途、state/PKCE、有效期和回调；只输出必要链接 | 不能把默认 client 可配置推成允许冒用；不开放任意回传 URL 请求 |
| awaiting_authorization → exchanging | 收到匹配 session/state 的未过期回调/正式回传，用户归属通过 | 原子声明本次会话使用权；校验 state/PKCE/redirect；按正式 token 协议交换 | 不跨用户提交，不重复消费 code，不把 code/token 送普通日志 |
| exchanging → authorized_quarantined | 可信 token/上游资源身份取得，创建路径能证明先不可调度 | 凭证受控保存；先隔离资源/映射再验证权益 | 不能 active 创建后“马上关闭”留下短暂流量窗口 |
| exchanging → result_unknown | 已可能交换成功但本地结果/创建失败未明 | 保存非秘密关联引用；查询恢复或要求重新授权，旧会话不盲重放 | 不假定 code 可复用或 token 没发出 |
| awaiting_authorization → denied/expired/cancelled | 用户拒绝/会话过期/取消且未进入交换 | 终止会话；新申请用新会话 | 不自动建立资源 |
| authorized_quarantined → consumed | 资源安全映射创建完毕 | 会话终结，后续用资源生命周期管理 | “会话 consumed”不代表资源可调度或商业许可成立 |

若现有内核 OAuth create-from-oauth 无法在首次持久化/可见前保障不可调度，应把该路径列为待扩展/验证门禁，不能用补偿式“先建再停”代替。隔离池方案只有证明所有默认路由均不可见才算等效。

### 7.2 资源状态必须分轴

| 状态轴 | 候选值 | 含义 |
|---|---|---|
| binding lifecycle | quarantined、pending_review、active、revoking、revoked、rejected | 授权资源的建立、审批和撤销阶段 |
| user sharing control | enabled、pause_requested、paused、resume_requested | 用户意图与已生效分享开关分离 |
| operational health | unknown、healthy、rate_limited、quota_exhausted、reauth_required、upstream_error | 观测健康/容量，不代替权属与权限 |
| risk eligibility | pending、allowed、suspended、rejected | 平台风险/合同批准，不代替授权有效性 |
| paid isolation | unverified、included_only_verified、paid_separately_authorized、failed | 上游费用来源边界；paid 路线不默认为 included 池可用 |
| effective schedulability | blocked、enabling、enabled、disabling | 平台请求与内核执行确认，非单纯 React 开关 |

调度放行至少要求：binding=active、分享已生效 enabled、授权及合同/规则未过期、风险 allowed、真实模型/窗口满足、included-only 池隔离已核实、所有者/关联消费排除已通过、内核 enable 确认且无撤销屏障。健康恢复或刷新 token 成功不能绕过用户暂停和风险冻结。

### 7.3 供给生命周期迁移

| 当前 → 目标 | 触发/守卫 | 动作与历史保留 | 关联需求 |
|---|---|---|---|
| absent → quarantined | 授权会话成功，首次创建原子不可调度/等效隔离成立 | 建 resource、credential ref、ownership/consent 草拟版、gateway mapping；调度 blocked | FR-SET-001；授权功能 |
| quarantined → pending_review | 上游稳定身份、权益、模型、来源隔离和合同资料可核验 | 保存验证证据/抓取时间；探测成本标运维，不作客户分润 | FR-BILL-005、FR-SET-001/002 |
| pending_review → active | 受益所有权/同意生效，许可/隐私等门禁及审核通过 | 冻结有效版本后请求内核开启；等待 enable 确认 | FR-SET-001/005 |
| pending_review → rejected | 资格明确不合格/拒绝 | 保持 blocked，清理不必要凭证，保留审批/财务必要证据 | FR-SET-001/006 |
| sharing enabled → pause_requested → paused | 资源所属用户/授权角色提出暂停，内核新调度屏障生效 | 先阻断新 attempt，保存 effective_at；在途按规则处理 | FR-BILL-005、FR-SET-001 |
| paused → resume_requested → enabled | 当前身份、同意、风险、容量、隔离全部仍合格 | 请求新调度许可并确认；不复用过期审核/旧 token | FR-SET-001/005 |
| healthy → quota_exhausted/rate_limited/reauth_required | 可信观测或上游拒绝 | 阻止对应新调度，显示来源与时间；不切换到未授权 paid 支付 | FR-BILL-005、FR-SET-001 |
| 异常健康 → healthy | 正式刷新/观察确认恢复 | 更新观测；只有全部状态轴守卫成立才可重新调度 | FR-BILL-005、FR-SET-005 |
| active/paused/quarantined 等 → revoking | 用户撤销/上游撤销/平台必须终止 | 优先落持久化撤销屏障并使内核停新调度；追踪在途、缓存和外部撤销 | FR-SET-001/004、FR-PAY-006 |
| revoking → revoked | 新调度停止确认，在途按政策结清，上游撤销/凭证移除达到要求 | 关闭有效授权/ownership 区间，移除不再需要秘密；保留历史事件及债权债务 | FR-BILL-008、FR-SET-001/004/006 |
| revoking → revoking（待核实） | 外部撤销超时或缓存/worker 生效未知 | 保持 blocked，查原操作，提示必要官方撤销步骤 | 不回 active、不把“超时”当撤销已完成 |

供给撤销不等于提现撤销；已产生收益和出款责任继续按财务状态处理。任何重绑/转移都需新 epoch/版本和严格无重叠，而不是把 revoked 原记录清空重用。

## 8. 支付、充值与退款状态机

### 8.1 Quote 生命周期

| 当前 → 目标 | 守卫/动作 | 禁止 | 关联需求 |
|---|---|---|---|
| draft → issued | 金额、币种、规则已批准；精确计算并冻结 snapshot/digest/有效期 | TBD 自动当零或 JS 浮点补差 | FR-BILL-001/006、FR-PAY-001 |
| issued → accepted | 当前主体确认且未过期，账户资料版本匹配 | 接受时暗换费用/收款资料 | FR-BILL-001、FR-PAY-001/002 |
| issued → expired/cancelled | 明确到期或未产生业务责任前取消 | 已存在外部责任不能仅凭 quote 失效解占款 | FR-PAY-004/006 |
| accepted → linked/consumed | 绑定 PaymentOrder/WithdrawalOrder 等唯一责任链 | 直接篡改 snapshot；必要新报价应明确重确认 | FR-BILL-001、FR-PAY-001/002 |

### 8.2 PaymentOrder 两轴

不能使用单一“paid”同时表示收到了现金和内核额度已可用。

| 轴 | 状态候选 | 说明 |
|---|---|---|
| receipt status | created、awaiting_confirmation、result_unknown、confirmed、definitively_unpaid_closed、exception | 原收款事实；退款/拒付用独立对象 |
| fulfillment status | not_started、credit_queued、credit_submitting、credit_unknown、credited、blocked | 向内核入服务额度的独立执行状态 |

| 当前 → 目标 | 触发/守卫 | 副作用/异常 | 关联需求 |
|---|---|---|---|
| created → awaiting_confirmation | 有效 quote、主体/商户/渠道确认 | 建支付尝试，记录稳定订单/渠道引用 | FR-BILL-001/002 |
| awaiting_confirmation → result_unknown | 渠道可能已处理但证据不足 | 等回调/查原交易，不能先给额度或换键重复收费 | FR-BILL-002 |
| awaiting/result_unknown → confirmed | 服务端证据核对一致 | 收款、客户预付及 CreditLot、credit outbox 同事务；幂等 | FR-BILL-002/003/004 |
| awaiting → definitively_unpaid_closed | 已证实终局未付 | 关闭未履约订单；保留引用防晚到冲突 | FR-BILL-001/002 |
| closed → exception | 迟到可信实收或状态矛盾 | 记录现金事实/异常；受控认领或退款，不丢单不旧价悄履约 | FR-BILL-001/002/008 |
| fulfillment not_started → credit_queued → credit_submitting | receipt confirmed、业务意图唯一 | 提交原 CreditOperation，增量 add 语义待核实 | FR-BILL-003 |
| credit_submitting → credited | 原操作已核实生效且金额一致 | 保存回执和 as_of，展示可用额度；无第二笔收款分录 | FR-BILL-003/007 |
| credit_submitting → credit_unknown/blocked | 可能已生效/明确拒绝或缺关键配置 | 未知查原操作，明拒可修复条件再受控执行 | FR-BILL-003/007 |
| credit_unknown → credited / blocked | 可信原操作查询/对账确认 | 按真实效果收敛；TTL 到期不等于可以再 add | FR-BILL-003/007 |
| confirmed/credited + 后续退款拒付 | 独立事件 | 原收款事实保留，创建 RefundCase/ChargebackCase | FR-BILL-008 |

### 8.3 CreditOperation 状态

| 当前 → 目标 | 条件/动作 | 禁止 | 关联需求 |
|---|---|---|---|
| queued → submitting | outbox 有效、原业务唯一、actor/键/payload 冻结 | 同订单换新键重复 add | FR-BILL-003 |
| submitting → applied | 核实原内核操作与预期金额/消费主体一致 | 只看本地任务成功即认为 applied | FR-BILL-003/007 |
| submitting → result_unknown | 请求已可能生效、响应丢失 | 自动回 queued 并无键发送；强制 set 余额 | FR-BILL-003 |
| result_unknown → applied / definitively_not_applied | 查原流水或终局可证明结果 | 单次 not_found/TTL 到期当从未生效 | FR-BILL-003/007 |
| definitively_not_applied → queued | 修复条件、批准重试且保证原责任链不会重复 | 解除长期业务唯一约束 | FR-BILL-003 |
| 任一 → conflict_quarantined | 同键金额/币种/actor/对象冲突或证据矛盾 | 新 case 与审计，停止副作用 | FR-BILL-003/007 |

### 8.4 RefundCase / ChargebackCase

| 当前 → 目标 | 守卫与资金影响 | 关联需求 |
|---|---|---|
| requested → verifying | 校验原交易、资格、实付来源和在途消费；无现金副作用 | FR-BILL-008 |
| verifying → funds_controlled | 原子占用可退来源并核实执行额度撤回/冻结；无安全机制则阻断 | FR-BILL-004/008 |
| funds_controlled → submitted → confirmed | 原渠道引用提交、结果核实；实际退款现金凭证与原单关联 | FR-BILL-008 |
| submitted → result_unknown | 保留原引用和退款预留，查原退款 | FR-BILL-008 |
| result_unknown → confirmed / definitively_not_refunded | 有可信终局证据；未知不重退、不提前释放 | FR-BILL-008 |
| verifying → rejected；明确未发/未付 → cancelled | 有资格/渠道终局证据，批准一次释放对应预留 | FR-BILL-008 |
| received chargeback → investigating → won/lost/adjusted | 保存渠道争议引用；原收款/消费/供应收益/出款联查；现金与会计调整独立 | FR-BILL-008、FR-SET-004/005 |

拒付不等于主动退款的同一事件，也不表示原有 paid 事实从未发生。双重赔付/追回风险必须核查。

## 9. 请求、尝试、计量与收益状态

### 9.1 LogicalRequest：执行结果与财务结果分轴

| 状态轴 | 候选状态 | 约束/关联需求 |
|---|---|---|
| execution | accepted、running、streaming、completed、partial、failed、cancelled、rejected | 网络失败/客户端取消不证明无实际用量；FR-BILL-005 |
| billing | awaiting_debit_evidence、verified、mirrored、disputed | 镜像一次已核实扣款，不再次扣费；已知扣款不能因 token 尚缺而在客户账单消失；已镜像后新争议保留原分录另走调整；FR-BILL-005/007/008 |
| metering evidence | complete、partial、estimated、unknown、conflicting | 独立描述 token/工具/缓存计量完整度；扣费已知不自动补成完整计量，影响供应资格核验；FR-BILL-005、FR-SET-001/002 |
| earning eligibility | not_applicable、evidence_pending、eligible、risk_held、excluded | 非客户流量/平台缓存可能不适用；未知不得可提现；FR-SET-001/002/005 |

| 当前 → 目标 | 触发/守卫 | 动作/禁止 | 关联需求 |
|---|---|---|---|
| accepted → running | 内核身份/余额/能力检查合格，消费政策冻结 | 接纳 attempt，冻结实际资源/所有权；平台不另扣 | FR-BILL-005、FR-SET-001 |
| running → streaming → completed/partial/cancelled/failed | 真实上游与客户端事件 | 记录最终执行结果；流开始后不未经定义跨资源透明续接 | FR-BILL-005 |
| 任一执行终态 + billing awaiting_debit_evidence | 扣费金额/状态尚未核实 | 显示计费待核实，不宣称免费、不释放收益 | FR-BILL-005、FR-SET-002 |
| billing awaiting_debit_evidence → verified → mirrored | 真实扣款主体/金额/来源事件可核对 | inbox 去重、原精度保存，只记镜像一次；来源批次分配可另待核验，不能虚填实付 | FR-BILL-004/005/006 |
| billing mirrored + metering partial/unknown | 已核实扣费但 token 或归因欠证 | 客户看已知扣款与计量未完整；供应收益保持 evidence_pending，不篡改 token 或二次扣费 | FR-BILL-005、FR-SET-001/002 |
| verified/mirrored → disputed | 证据冲突/投诉/退款 | 不删除原证据；建立 case/调整并控制相关释放 | FR-BILL-008、FR-SET-004 |

### 9.2 RequestAttempt

| 当前 → 目标 | 必须冻结/记录 | 归因与未知处理 | 关联需求 |
|---|---|---|---|
| admitted → dispatching | 实际资源/account、OwnershipVersion、Consent/SharePolicy、规则版本、paid 隔离 | 调度守卫完整通过，拒绝关联自消费资源 | FR-SET-001/005 |
| dispatching → in_flight/streaming | 上游已可能接收、开始时间与外部引用 | 平台响应超时不抹掉 attempt | FR-BILL-005 |
| in_flight/streaming → succeeded/partial/failed/cancelled | 真实结果、用量证据类型及完成时间 | 失败也可能消耗；不能将成本记给下一成功 attempt | FR-BILL-005、FR-SET-001 |
| dispatching/in_flight → result_unknown | 外部副作用/用量结果未知 | 等待核验，不能默认为 0 或正常分润资格齐备 | FR-BILL-005、FR-SET-001 |
| result_unknown → 可证明的最终结果 | 补充原 attempt 证据 | 不重新 dispatch 同一个 attempt 伪造执行；必要新尝试另有 ID | FR-BILL-005 |

### 9.3 EarningLine 与收益金额分区

资格状态与已记账资金分区分开，避免一个“settled”同时表示已确认和已可提。

| 当前 → 目标 | 守卫/动作 | 金额含义 | 关联需求 |
|---|---|---|---|
| estimated → evidence_pending | 有可展示估算但欠计量/来源/归因 | 仅备忘，不是可提现负债 | FR-BILL-005、FR-SET-001/002 |
| evidence_pending → eligible | 已核实净实付、实际贡献、历史权属、规则与非关联 | 确认 pending payable；重复事件不重发 | FR-SET-001/002/005 |
| evidence_pending → excluded | 纯赠金未有批准补贴、缓存/探测、无资格或关联等明确原因 | 保留解释，不生成正常供给应付 | FR-SET-002/005 |
| eligible → included_in_statement | 周期/水位完整、唯一确认行 | 周结确认，不自动全部 available | FR-SET-003 |
| statement confirmed → hold / available（可拆金额） | 批准风险/准备金规则与释放资格 | pending 分区转 hold/available，各分区金额守恒 | FR-SET-003/005 |
| hold → available | 复核/时间/风险条件全部合格 | 独立 release 凭证，重复释放不多可用 | FR-SET-005 |
| available → withdrawal_reserved → paid | 提现与支付流程验证 | 见第 11 节；同钱不重复可用 | FR-PAY-001～006 |
| 任一已有财务效果 + 新纠错 | 确认差额和责任 | 新 Adjustment/冲正，不篡改原 earning/statement/paid | FR-BILL-008、FR-SET-004 |

## 10. 周结、调整与对账状态

### 10.1 SettlementBatch / Statement

| 当前 → 目标 | 触发/守卫 | 动作/禁止 | 关联需求 |
|---|---|---|---|
| draft → collecting | 冻结周期、建议 Asia/Taipei 时区与 UTC 边界、政策、水位 | 收集有范围的数据；参数未批准不能冒作生产账单 | FR-SET-003 |
| collecting → validating | 分页/补拉达到要求；未知项单列 | 校验去重、归因、来源、守恒、风险 | FR-BILL-007、FR-SET-001/002/003 |
| validating → blocked | 缺数据、归属不明、差异或未批准政策 | 记录影响范围，保持待核验；不能强凑金额 | FR-BILL-007、FR-SET-003/005 |
| validating → ready_for_review | 已核验项覆盖及异常处置满足政策 | 冻结可发布预览和证据引用 | FR-SET-003/006 |
| ready_for_review → confirmed/closed | 授权审批、无并发重复确认 | 原子确认唯一行与相应账本；发布后不可原地改 | FR-SET-003 |
| confirmed/closed + 迟到/退款等 | 独立新证据 | 新调整单关联原周期，不回 draft 改历史 | FR-SET-004 |

周结确认、保留释放、实际出款不是同一次状态迁移；不能因为 closed 就认为拒付风险结束或所有收益已付。

### 10.2 Adjustment / ReconciliationRun

| 对象 | 状态迁移 | 守卫与结果 | 关联需求 |
|---|---|---|---|
| Adjustment | proposed → verifying → approved → posted | 原因事件/差额/原单可追溯；post 幂等；同原因不多补/多扣 | FR-BILL-008、FR-SET-004 |
| Adjustment | verifying → rejected；posted → 独立反向 Adjustment | 明拒保留原因；posted 原记录不删除；追索现金另有对象 | FR-SET-004 |
| ReconciliationRun | created → collecting → comparing → complete/partial/failed | source watermark/as_of/coverage 必须明确；partial 不能发布全对平 | FR-BILL-007 |
| DifferenceCase | open → investigating → remediation_proposed → resolved | 解决凭证核对原操作；修复无不安全副作用；不得 set 平衡 | FR-BILL-003/007、FR-PAY-004 |
| ReserveHold | active → release_review → released/partially_released | 比例/期限/条件 TBD，复核合格才释放；余额与原 hold 一致 | FR-SET-005 |

## 11. 提现与出款状态机：unknown 不得解冻重付

### 11.1 订单资金位置与渠道结果分开

提现订单的 quote/destination 快照不可变；金额和费用不用浮点。

- available 尚无占款时，不能向渠道发送。
- review/approved/queued/processing/result_unknown/cancel_requested 期间，原 gross 金额仍在 withdrawal_reserved。
- paid 核销原占款；definitively_failed/rejected/cancelled 只有证明不再付款时才一次释放。
- 对外真实支付至少有一个 PayoutAttempt。订单可保存多个历史 attempt，但原 attempt 未终局前不能换新引用再打款。

### 11.2 WithdrawalOrder 迁移表

| 当前 → 目标 | 触发/守卫 | 金额副作用与禁止 | 关联需求 |
|---|---|---|---|
| request + valid quote → reserved | 身份/地区/来源/最低额等批准规则合格；资金足够；quote 未过期 | 本地事务将 available 转 reserved，建订单/凭证；并发不能双用 | FR-PAY-001/002 |
| reserved → review_required | 首版建议人工复核 | 保持占款，不视为已付款 | FR-PAY-003 |
| review_required → rejected | 有权限的审核拒绝且未可能发送 | 一次释放原 reserved，保留原因/证据 | FR-PAY-002/003 |
| review_required → approved | 合格审核/必要复核、quote 与资料未失效 | 记录审批版本；无现金副作用 | FR-PAY-001/003 |
| approved → queued → processing | 条件仍合格、outbox 与稳定商户引用已保存 | 原占款保留；发送不等于已到账 | FR-PAY-003/004 |
| processing → result_unknown | 渠道已可能收单但平台超时/崩溃/不可验证 | **不解冻、不转失败、不新引用重付**；查原交易 | FR-PAY-004 |
| processing/result_unknown/cancel_requested → paid | 验证成功原交易/回调，金额主体币种一致 | 核销原 reserved 一次；不再发送 | FR-PAY-004/005/006 |
| processing/result_unknown → definitively_failed | 可信终局证据证明原链不会付款且无悬而未决 attempt | 一次释放原 reserved；如需重提走新的合格申请或批准原单重试规则 | FR-PAY-002/004/005 |
| reserved/review_required/approved/queued → cancelled | 发送权已被原子撤销且能证明从未可能发送 | 一次释放；worker 不能随后发送 | FR-PAY-002/006 |
| processing/result_unknown → cancel_requested | 用户/管理员要求取消 | 只表达意图，**继续占款**并查原渠道取消结果 | FR-PAY-004/006 |
| cancel_requested → cancelled | 渠道确认终局取消/未付且不会再支付 | 一次释放原 reserved | FR-PAY-006 |
| cancel_requested → result_unknown/processing | 取消失败、仍处理中或证据不足 | 保持占款，不当取消已完成 | FR-PAY-004/006 |
| paid + 后续退汇 | 核实实际回款 | 独立 Return/Adjustment 事实及分录；不能把旧 paid 擦掉并直接重付 | FR-PAY-005、FR-SET-004 |

任何状态收到重复/乱序失败通知不得使 paid 回退；结果矛盾应开 case。用户注销、Grok 授权撤销、quote 过期、周结关闭都不能解除 unknown 占款。

### 11.3 PayoutAttempt 迁移表

| 当前 → 目标 | 守卫/证据 | 允许与禁止 | 关联需求 |
|---|---|---|---|
| prepared → submitting | 订单已占款/审批、稳定商户引用、payload/destination 冻结 | 与取消发送权竞争安全；提交前可证明未发才能取消 | FR-PAY-002/003/006 |
| submitting → accepted/processing | 渠道确认受理 | 不等于 success，不核销占款 | FR-PAY-003/005 |
| submitting/processing → result_unknown | 对外可能生效，结果缺失 | 保留原引用，后续仅安全查询/契约内同键相同 payload 重发 | FR-PAY-004 |
| result_unknown → processing/succeeded/definitively_failed/cancelled | 可信原交易证据 | 单次 not_found 不是终局失败；新 attempt 前必须核实旧责任不会再付 | FR-PAY-004/005/006 |
| processing → succeeded | 验证同一 transaction 最终成功 | 同一现金事实只核销一次 | FR-PAY-005 |
| prepared/processing → cancelled | 分别证明未发送/渠道终局取消 | cancellation_requested 不是 cancelled | FR-PAY-006 |
| succeeded + conflicting notification | 失败/退汇等后续信号 | 旧成功不回退；真实退汇独立核验 | FR-PAY-005 |

### 11.4 禁止迁移清单

~~~text
result_unknown  -X-> available                  （仅因超时不能释放）
result_unknown  -X-> new_payout_with_new_key      （原结果未终局不能换键重付）
cancel_requested -X-> cancelled                 （仅凭用户请求不能认定已取消）
paid             -X-> failed + release          （乱序失败回调不能制造可用余额）
revoked_resource -X-> delete_financial_history   （授权撤销不抹去收益/债务）
authorized       -X-> schedulable               （还缺不可调度创建、权益与审查门禁）
quote_changed    -X-> send_without_reconfirmation（金融快照不能悄悄更改）
~~~

## 12. 事件、幂等与故障恢复概念

| 事件/意图类别 | 事务目标与消费去重 | 不确定性边界 | 关联需求 |
|---|---|---|---|
| PaymentConfirmed → CreditIntent | 平台收款/来源批次/状态/outbox 一致；消费者 inbox 防重 | 原支付确认真实不等于内核已入额 | FR-BILL-002/003/004 |
| KernelDebitEvidence → BillingMirror | 核实源经济 operation/明细 ID 与原精度；本地镜像/inbox 同事务，资金来源分配可恢复核验；新 event 补全不重核销 | 固定内核若无稳定经济 ID、持久化事件/补拉契约，列缺口，不以 event_id 假造效果唯一性 | FR-BILL-004/005/007 |
| BillingQualified → EarningQualified | 归因/所有权/规则/实付来源快照完整；正向收益业务唯一 | 缺失不能默认为零成本、默认 owner 或现金基数 | FR-SET-001/002 |
| StatementConfirmed → ReleaseReview | 原 earning 唯一结算行，保留风险释放条件 | 周结不是放弃拒付期 | FR-SET-003/005 |
| WithdrawalApproved → PayoutIntent | 占款/审批/quote/outbox 一致；发送引用不变 | worker 崩溃可能已发送，不能本地回滚假装没付 | FR-PAY-002/003/004 |
| ProviderResult → PayoutResolution | 来源认证、原交易核验、inbox/分录/状态一致 | 渠道结果冲突先控制资金，不最后写覆盖 | FR-PAY-004/005/006 |
| AdjustmentApproved | 原因唯一、原单可追溯、差额与分录 | posted 调整错误也需新冲正，不能删改 | FR-SET-004 |

稳定事件 ID、幂等键格式、actor/route/payload 范围、TTL、原流水查询、投递确认与分页水位的最终协议归属[05-system-and-api-contracts.md](<05-system-and-api-contracts.md>)。本文不提供已可调用的 endpoint。任何外部效果未知的动作优先查询和对账，不能用重试次数耗尽来证明“未发生”。

## 13. 领域级验收与跨文档集成清单

| 验收焦点 | 必须验证的结果 | 财务需求关联 |
|---|---|---|
| 注册/回调重复、映射重装 | 同一稳定身份无重复经济主体；实例世代不会串账 | FR-BILL-003/007 |
| OAuth 建资源 | 从首次可见起不可调度；审批之前任何默认路由都无法选中 | FR-SUP-002/003/005、FR-SET-001/005 |
| 撤销/重绑/迟到用量 | 停新调度不删历史；新旧所有权无重叠，原贡献仍归原版本 | FR-SET-001/004/006 |
| 同请求多 attempt | 失败/成功分开留证；一次最终计费结论；不重扣、不重分 | FR-BILL-005、FR-SET-001/002 |
| included 用尽或来源未知 | 不触发供给者未经同意的 paid 支出，不把估算当精确余额 | FR-BILL-005、FR-SET-001 |
| bonus 混合消费/退款 | 来源分配守恒，赠金不洗成实付现金/正常供应收益 | FR-BILL-004/008、FR-SET-002/005 |
| 金融 quote/费率变化 | 固定精度、版本和收款资料明确；无浮点、无静默改价 | FR-BILL-001/006、FR-PAY-001 |
| 入额度与支付未知 | 同一原引用收敛，未知不盲 add/退款，平台/内核不双扣 | FR-BILL-002/003/005/008 |
| 周结、迟到和拒付 | 边界不重结，关账不重写，风险持续并有调整链 | FR-SET-003/004/005 |
| 并发提现与 unknown | 原子占款；unknown 不解冻重付；cancel intent 不等于 cancelled | FR-PAY-001～006 |
| 账户关闭/删除 | 新操作停止，但 paid、原分录与未决责任可核验 | FR-BILL-008、FR-SET-004、FR-PAY-006 |
| 报表/导出越权 | 同租户/角色白名单保护；匿名资源报表不泄露买方正文 | FR-SET-006 |

集成评审必须核对：

1. [01-functional-requirements.md](<01-functional-requirements.md>)的 FR-ID-001～006、FR-CONS-002～007、FR-SUP-001～010、FR-OPS-001/002/004/005/006 与本页身份、Key、供给、调用、规则和审计状态映射一致；财务入口 FR-CONS-008、FR-SUP-010 只导航到本页流程，不另创一套账。
2. [02-pages-and-user-journeys.md](<02-pages-and-user-journeys.md>)不可将 result_unknown、credit_unknown、pause_requested、cancel_requested 翻译为成功终态。
3. [05-system-and-api-contracts.md](<05-system-and-api-contracts.md>)核对真实 source ID、Money 编码、状态守卫、原操作查询、outbox/inbox 和首次不可调度能力；不存在的能力列验证/扩展项。
4. [06-quality-and-acceptance.md](<06-quality-and-acceptance.md>)至少覆盖本页禁止迁移、并发取消/发送、回调乱序、断电恢复和所有权晚到案例。
5. [07-traceability.md](<07-traceability.md>)记录 FR-BILL/SET/PAY 到实体、状态、契约、页面和验收的对应；不通过本页存在某状态就认定内核已支持。
6. 所有币种、比例、准备金、最低提现、周期规则和会计口径仍回[00-scope-and-decisions.md](<00-scope-and-decisions.md>)审议；本稿仅建议周结 Asia/Taipei，不用路线图起点代替财务生效日。
