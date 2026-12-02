# AnyGrok 需求追踪矩阵与评审闭环

- 版本：draft v0.2 · 待用户评审。
- 本表关联的是需求、设计和拟执行验收，不是实现覆盖率或测试通过率。所有TC均为 NOT_RUN；外部门禁未因文档交付而通过。
- 功能需求50条，集成要求12条，非功能21条；资金子验收62组，系统场景47条，决策22项。

## 1. 追踪规则

1. 单条功能以原文为权威；这里给出主要页面/实体、所属门禁、集成契约和主要验收场景。映射不表示少数TC替代原条目全部验收。
2. 62个AC为资金细粒度Given/When/Then，和TC互补，不能仅跑TC就宣称全部AC通过。
3. 需求变更保留ID并版本化；语义完全变更时新增ID，更新规则、页面、状态、API、图表和测试，不能只改营销文案。
4. 页面路由是建议，领域实体是概念；图表为主路径摘要，复杂守卫以领域/资金文档为准。

## 2. 功能—页面—领域—契约—验收

| 需求 | 优先级/阶段 | 页面入口 | 关键实体/状态 | 主要IR | 主要TC（均未执行） |
|---|---|---|---|---|---|
| [FR-ID-001 X 登录、回调与稳定身份关联](<01-functional-requirements.md#L20>) | P0 / G1 | /login; /auth/x/callback | Identity / Session | IR-001, IR-004, IR-005 | TC-001, TC-002, TC-003 |
| [FR-ID-002 平台开户与 Sub2API 消费主体同步](<01-functional-requirements.md#L30>) | P0 / G1 | /app/onboarding | ConsumerAccount / GatewayMapping | IR-001, IR-003, IR-009 | TC-001, TC-004, TC-008, TC-016, TC-046 |
| [FR-ID-003 会话查看、退出与失效](<01-functional-requirements.md#L40>) | P0 / G1 | /app/settings/security | Session | IR-001, IR-005, IR-011 | TC-004, TC-037 |
| [FR-ID-004 敏感操作二次验证与账户恢复](<01-functional-requirements.md#L50>) | P0 / G1 | /app/settings/security; 恢复流程 | StepUpEvidence | IR-001, IR-005, IR-011 | TC-004, TC-025, TC-037 |
| [FR-ID-005 角色、资格与账户状态门禁](<01-functional-requirements.md#L60>) | P0 / G1 | /app; 资格提示 | 角色 / 资格 / account status | IR-001, IR-005, IR-011 | TC-004, TC-035, TC-037 |
| [FR-ID-006 本人资料、规则记录与通知偏好](<01-functional-requirements.md#L70>) | P1 / G1-P1 | /app/settings/profile; notifications | User / ConsentVersion | IR-001, IR-005 | TC-038, TC-039 |
| [FR-CONS-001 消费总览、模型能力与价格](<01-functional-requirements.md#L82>) | P0 / G1 | /app/consume; /app/models | Catalog / BalanceObservation | IR-003, IR-005, IR-007 | TC-020, TC-035, TC-041 |
| [FR-CONS-002 创建 API Key 与首次明文交付](<01-functional-requirements.md#L92>) | P0 / G1 | /app/keys | ApiKeyRef / KeyOperation | IR-001, IR-003, IR-005, IR-011 | TC-004, TC-005, TC-040 |
| [FR-CONS-003 Key 查询、停用、撤销与轮换](<01-functional-requirements.md#L102>) | P0 / G1 | /app/keys/:keyId | ApiKeyRef | IR-003, IR-005, IR-011 | TC-005, TC-029, TC-040 |
| [FR-CONS-004 Key 模型、有效期和预算/访问限制](<01-functional-requirements.md#L111>) | P0 / G1 | /app/keys/:keyId | KeyPolicyVersion | IR-003, IR-005, IR-010 | TC-010, TC-034, TC-040 |
| [FR-CONS-005 API 接入、调用生命周期与错误说明](<01-functional-requirements.md#L120>) | P0 / G1 | /app/models; API数据面 | LogicalRequest / RequestAttempt | IR-003, IR-007, IR-010 | TC-010, TC-011, TC-012, TC-013, TC-014, TC-031, TC-040 |
| [FR-CONS-006 本人调用日志、详情与扣费凭证](<01-functional-requirements.md#L130>) | P0 / G1 | /app/usage/:requestRef | UsageEvidence / DebitEvidence | IR-001, IR-005, IR-007, IR-008 | TC-004, TC-012, TC-014, TC-015, TC-041 |
| [FR-CONS-007 用量聚合、筛选与受控导出](<01-functional-requirements.md#L140>) | P1 / G1-P1 | /app/analytics | UsageProjection / ExportOperation | IR-005, IR-007, IR-008 | TC-004, TC-015, TC-032, TC-039, TC-041 |
| [FR-CONS-008 充值入口、订单状态与财务服务入口](<01-functional-requirements.md#L149>) | P0 / G1 | /app/billing/top-up; orders | PaymentOrder / CreditOperation | IR-005, IR-006, IR-009, IR-010 | TC-006, TC-007, TC-008, TC-009, TC-010, TC-045 |
| [FR-SUP-001 供给申请、资格与协议同意](<01-functional-requirements.md#L161>) | P0 / G2 | /app/supply/apply | SupplierProfile / Application | IR-001, IR-004, IR-005 | TC-002, TC-003, TC-017, TC-035 |
| [FR-SUP-002 生成独立 Grok 授权会话与链接](<01-functional-requirements.md#L171>) | P0 / G2 | /app/supply/connect | SupplyAuthorizationSession | IR-004, IR-005, IR-011 | TC-002, TC-003, TC-017 |
| [FR-SUP-003 授权结果校验、身份去重与绑定](<01-functional-requirements.md#L181>) | P0 / G2 | /app/supply/connect | SupplyResource / GatewayMapping | IR-001, IR-003, IR-004 | TC-002, TC-004, TC-017, TC-019, TC-046 |
| [FR-SUP-004 资源列表、生命周期与健康/容量快照](<01-functional-requirements.md#L191>) | P0 / G2 | /app/supply/accounts/:resourceId | CapacityObservation / 多轴状态 | IR-003, IR-004, IR-005 | TC-018, TC-020, TC-035 |
| [FR-SUP-005 权益审核、明确激活与调度资格](<01-functional-requirements.md#L201>) | P0 / G2 | /app/supply/accounts/:resourceId; /ops | verifying / approval / schedulable | IR-003, IR-004, IR-011 | TC-017, TC-020, TC-026, TC-035 |
| [FR-SUP-006 分享范围、并发/用量限制与现金保护](<01-functional-requirements.md#L211>) | P0 / G2 | /app/supply/accounts/:resourceId/sharing | SharePolicyVersion / included isolation | IR-003, IR-004, IR-010 | TC-020, TC-021, TC-040 |
| [FR-SUP-007 暂停分享、恢复与操作进度](<01-functional-requirements.md#L221>) | P0 / G2 | /app/supply/accounts/:resourceId | 暂停操作 / 调度确认 | IR-003, IR-004, IR-005 | TC-018, TC-033, TC-043 |
| [FR-SUP-008 撤销、解绑、重新授权与历史归属](<01-functional-requirements.md#L230>) | P0 / G2 | /app/supply/accounts/:resourceId | revoking / revoked / 凭证版本 | IR-001, IR-004, IR-011 | TC-002, TC-018, TC-019, TC-028 |
| [FR-SUP-009 本人资源用量、匿名请求记录与争议引用](<01-functional-requirements.md#L240>) | P0 / G2 | /app/supply/usage | 匿名UsageProjection | IR-001, IR-005, IR-007, IR-008 | TC-004, TC-011, TC-014, TC-019, TC-026 |
| [FR-SUP-010 收益概览、周结记录与提现进度入口](<01-functional-requirements.md#L250>) | P0 / G2估算-G3真实 | /app/earnings; settlements; payouts | EarningLine / Statement / WithdrawalOrder | IR-005, IR-010 | TC-022, TC-023, TC-024, TC-039, TC-044 |
| [FR-OPS-001 运营入口、职责授权与最小数据访问](<01-functional-requirements.md#L262>) | P0 / G1 | /ops | RBAC / ApprovalEvidence | IR-001, IR-005, IR-011 | TC-004, TC-025, TC-042, TC-043 |
| [FR-OPS-002 资格审核、风险暂停及受控解除](<01-functional-requirements.md#L271>) | P0 / G2 | /ops/supply; risk | RiskCase / 审核 | IR-003, IR-004, IR-005 | TC-017, TC-020, TC-021, TC-035, TC-043 |
| [FR-OPS-003 用户工单、计费争议与申诉升级](<01-functional-requirements.md#L280>) | P0 / G1 | /app/support; /ops/tickets | SupportCase / DisputeRef | IR-001, IR-005, IR-011 | TC-004, TC-042 |
| [FR-OPS-004 模型、价格、分润及业务规则版本管理](<01-functional-requirements.md#L289>) | P0 / G1-G3 | /ops/configuration | PricingVersion / RuleVersion | IR-005, IR-007, IR-012 | TC-019, TC-030, TC-041, TC-043, TC-047 |
| [FR-OPS-005 告警、故障态与紧急控制](<01-functional-requirements.md#L299>) | P0 / G1-G3 | /ops/alerts; incidents | Incident / CapabilityFlag | IR-002, IR-008, IR-011, IR-012 | TC-027, TC-030, TC-033, TC-043 |
| [FR-OPS-006 管理审计、查询与受控导出](<01-functional-requirements.md#L309>) | P0 / G1-G3 | /ops/audit | AuditLog / AdjustmentRef | IR-005, IR-008, IR-011 | TC-004, TC-025, TC-036, TC-042, TC-043 |
| [FR-BILL-001 支付订单与 quote 快照](<03-financial-rules.md#L80>) | P0 / G1 | /app/billing/top-up | FinancialQuote / PaymentOrder | IR-005, IR-006, IR-010 | TC-006, TC-007, TC-045 |
| [FR-BILL-002 支付服务端确认与重复通知](<03-financial-rules.md#L98>) | P0 / G1 | /app/billing/orders | PaymentAttempt / ProviderPaymentEvent | IR-005, IR-006, IR-008 | TC-006, TC-007, TC-009, TC-045 |
| [FR-BILL-003 充值入额度、outbox 与跨系统幂等](<03-financial-rules.md#L116>) | P0 / G1 | /app/billing/orders; onboarding | CreditOperation / Outbox | IR-008, IR-009, IR-010 | TC-008, TC-009, TC-010, TC-016, TC-046 |
| [FR-BILL-004 实付、赠金与 bonus provenance](<03-financial-rules.md#L135>) | P0 / G1 | /app/billing; earnings | CreditLot / FundingAllocation | IR-007, IR-010 | TC-013, TC-021, TC-022, TC-023 |
| [FR-BILL-005 计费镜像、logical request 与 attempt](<03-financial-rules.md#L154>) | P0 / G1 | /app/usage | LogicalRequest / Attempt / DebitEvidence | IR-007, IR-008, IR-010 | TC-010, TC-011, TC-012, TC-013, TC-014, TC-015, TC-046, TC-047 |
| [FR-BILL-006 金额、费率、quote 精度与舍入](<03-financial-rules.md#L177>) | P0 / G1 | /app/billing; /app/payouts | Money / Rate / QuoteSnapshot | IR-005, IR-007, IR-010 | TC-014, TC-045 |
| [FR-BILL-007 三方对账、差异与补偿](<03-financial-rules.md#L195>) | P0 / G1-G3 | /ops/reconciliation | ReconciliationRun / Case | IR-008, IR-009, IR-010 | TC-008, TC-009, TC-015, TC-016, TC-027, TC-028, TC-046 |
| [FR-BILL-008 退款、拒付与已消费资金追溯](<03-financial-rules.md#L214>) | P0 / G1-G3 | /app/billing/orders; /ops/refunds | RefundCase / ChargebackCase | IR-006, IR-009, IR-010 | TC-006, TC-010, TC-022, TC-024, TC-045 |
| [FR-SET-001 实际供给归因与历史所有权](<03-financial-rules.md#L235>) | P0 / G2-G3 | /app/supply/usage | OwnershipVersion / RequestAttempt | IR-001, IR-007, IR-010 | TC-011, TC-015, TC-017, TC-019, TC-046, TC-047 |
| [FR-SET-002 净实付分润、缓存与专项补贴](<03-financial-rules.md#L253>) | P0 / G2-G3 | /app/earnings | EarningLine / FundingAllocation | IR-007, IR-008, IR-010 | TC-011, TC-012, TC-013, TC-014, TC-021, TC-022, TC-046 |
| [FR-SET-003 周结周期、关账与重复执行](<03-financial-rules.md#L272>) | P0 / G3 | /app/settlements; /ops/settlements | SettlementBatch / Statement | IR-007, IR-008, IR-010 | TC-015, TC-016, TC-022, TC-032 |
| [FR-SET-004 迟到记录、退款与结算调整](<03-financial-rules.md#L290>) | P0 / G3 | /app/settlements/:id | Adjustment / CreditLot追溯 | IR-007, IR-008, IR-010 | TC-019, TC-022, TC-024, TC-044, TC-047 |
| [FR-SET-005 风险保留、自买自卖与释放](<03-financial-rules.md#L308>) | P0 / G3 | /app/earnings; /ops/risk | RiskCase / pending-held-available | IR-003, IR-007, IR-010 | TC-020, TC-021, TC-022, TC-023, TC-025 |
| [FR-SET-006 账单、结算报表与隐私](<03-financial-rules.md#L327>) | P1 / G3 | /app/settlements; 受控导出 | Statement / 匿名凭证 | IR-001, IR-005, IR-007, IR-008 | TC-004, TC-019, TC-022, TC-026, TC-032, TC-036, TC-041 |
| [FR-PAY-001 提现资格、收款主体与 quote](<03-financial-rules.md#L347>) | P0 / G3 | /app/payout-accounts; payouts | FinancialQuote / BeneficiaryRef | IR-005, IR-010, IR-011 | TC-023, TC-025, TC-035, TC-045 |
| [FR-PAY-002 提现占款与并发控制](<03-financial-rules.md#L365>) | P0 / G3 | /app/payouts | available → reserved | IR-005, IR-008, IR-010 | TC-023, TC-024, TC-044 |
| [FR-PAY-003 提现审核与受控提交](<03-financial-rules.md#L383>) | P0 / G3 | /ops/payouts; /app/payouts | review / ApprovalEvidence | IR-005, IR-010, IR-011 | TC-023, TC-025, TC-043, TC-044, TC-045 |
| [FR-PAY-004 出款结果未知与防止重复打款](<03-financial-rules.md#L401>) | P0 / G3 | /app/payouts/:payoutId | PayoutAttempt / result_unknown | IR-006, IR-008, IR-010 | TC-009, TC-016, TC-024, TC-028, TC-044 |
| [FR-PAY-005 出款回调、最终结果与乱序冲突](<03-financial-rules.md#L420>) | P0 / G3 | /app/payouts/:payoutId | ProviderPayoutEvent / paid | IR-006, IR-008, IR-010 | TC-007, TC-024, TC-025, TC-029, TC-044 |
| [FR-PAY-006 撤销、取消与释放占款](<03-financial-rules.md#L438>) | P0 / G3 | /app/payouts/:payoutId | cancel_requested / cancelled | IR-005, IR-006, IR-010 | TC-018, TC-023, TC-024, TC-044, TC-045 |

## 3. 资金AC的完整登记

| 功能需求 | 细粒度AC（全部 NOT_RUN） | 汇入TC |
|---|---|---|
| FR-BILL-001 | AC-BILL-001-A, AC-BILL-001-B, AC-BILL-001-C | TC-006, TC-007, TC-045 |
| FR-BILL-002 | AC-BILL-002-A, AC-BILL-002-B, AC-BILL-002-C | TC-006, TC-007, TC-009, TC-045 |
| FR-BILL-003 | AC-BILL-003-A, AC-BILL-003-B, AC-BILL-003-C | TC-008, TC-009, TC-010, TC-016, TC-046 |
| FR-BILL-004 | AC-BILL-004-A, AC-BILL-004-B, AC-BILL-004-C | TC-013, TC-021, TC-022, TC-023 |
| FR-BILL-005 | AC-BILL-005-A, AC-BILL-005-B, AC-BILL-005-C, AC-BILL-005-D, AC-BILL-005-E | TC-010, TC-011, TC-012, TC-013, TC-014, TC-015, TC-046, TC-047 |
| FR-BILL-006 | AC-BILL-006-A, AC-BILL-006-B, AC-BILL-006-C | TC-014, TC-045 |
| FR-BILL-007 | AC-BILL-007-A, AC-BILL-007-B, AC-BILL-007-C | TC-008, TC-009, TC-015, TC-016, TC-027, TC-028, TC-046 |
| FR-BILL-008 | AC-BILL-008-A, AC-BILL-008-B, AC-BILL-008-C | TC-006, TC-010, TC-022, TC-024, TC-045 |
| FR-SET-001 | AC-SET-001-A, AC-SET-001-B, AC-SET-001-C | TC-011, TC-015, TC-017, TC-019, TC-046, TC-047 |
| FR-SET-002 | AC-SET-002-A, AC-SET-002-B, AC-SET-002-C | TC-011, TC-012, TC-013, TC-014, TC-021, TC-022, TC-046 |
| FR-SET-003 | AC-SET-003-A, AC-SET-003-B, AC-SET-003-C | TC-015, TC-016, TC-022, TC-032 |
| FR-SET-004 | AC-SET-004-A, AC-SET-004-B, AC-SET-004-C | TC-019, TC-022, TC-024, TC-044, TC-047 |
| FR-SET-005 | AC-SET-005-A, AC-SET-005-B, AC-SET-005-C | TC-020, TC-021, TC-022, TC-023, TC-025 |
| FR-SET-006 | AC-SET-006-A, AC-SET-006-B, AC-SET-006-C | TC-004, TC-019, TC-022, TC-026, TC-032, TC-036, TC-041 |
| FR-PAY-001 | AC-PAY-001-A, AC-PAY-001-B, AC-PAY-001-C | TC-023, TC-025, TC-035, TC-045 |
| FR-PAY-002 | AC-PAY-002-A, AC-PAY-002-B, AC-PAY-002-C | TC-023, TC-024, TC-044 |
| FR-PAY-003 | AC-PAY-003-A, AC-PAY-003-B, AC-PAY-003-C | TC-023, TC-025, TC-043, TC-044, TC-045 |
| FR-PAY-004 | AC-PAY-004-A, AC-PAY-004-B, AC-PAY-004-C | TC-009, TC-016, TC-024, TC-028, TC-044 |
| FR-PAY-005 | AC-PAY-005-A, AC-PAY-005-B, AC-PAY-005-C | TC-007, TC-024, TC-025, TC-029, TC-044 |
| FR-PAY-006 | AC-PAY-006-A, AC-PAY-006-B, AC-PAY-006-C | TC-018, TC-023, TC-024, TC-044, TC-045 |

## 4. 集成契约追踪

| IR | 相关功能 | 主要测试 |
|---|---|---|
| [IR-001 身份、资源与数据所有权命名空间](<05-system-and-api-contracts.md#L12>) | FR-ID-001, FR-ID-002, FR-ID-003, FR-ID-004, FR-ID-005, FR-ID-006, FR-CONS-002, FR-CONS-006, FR-SUP-001, FR-SUP-003, FR-SUP-008, FR-SUP-009, FR-OPS-001, FR-OPS-003, FR-SET-001, FR-SET-006 | TC-001, TC-004, TC-017, TC-019, TC-046 |
| [IR-002 技术栈与原生 Windows 开发边界](<05-system-and-api-contracts.md#L25>) | FR-OPS-005 | TC-027, TC-028, TC-031, TC-036 |
| [IR-003 能力声明、adapter 契约与不可用行为](<05-system-and-api-contracts.md#L65>) | FR-ID-002, FR-CONS-001, FR-CONS-002, FR-CONS-003, FR-CONS-004, FR-CONS-005, FR-SUP-003, FR-SUP-004, FR-SUP-005, FR-SUP-006, FR-SUP-007, FR-OPS-002, FR-SET-005 | TC-004, TC-005, TC-017, TC-020, TC-021, TC-040 |
| [IR-004 OAuth 与供给生命周期契约](<05-system-and-api-contracts.md#L85>) | FR-ID-001, FR-SUP-001, FR-SUP-002, FR-SUP-003, FR-SUP-004, FR-SUP-005, FR-SUP-006, FR-SUP-007, FR-SUP-008, FR-OPS-002 | TC-002, TC-003, TC-017, TC-018, TC-020, TC-035 |
| [IR-005 公共契约、权限、幂等和错误](<05-system-and-api-contracts.md#L98>) | FR-ID-001, FR-ID-003, FR-ID-004, FR-ID-005, FR-ID-006, FR-CONS-001, FR-CONS-002, FR-CONS-003, FR-CONS-004, FR-CONS-006, FR-CONS-007, FR-CONS-008, FR-SUP-001, FR-SUP-002, FR-SUP-004, FR-SUP-007, FR-SUP-009, FR-SUP-010, FR-OPS-001, FR-OPS-002, FR-OPS-003, FR-OPS-004, FR-OPS-006, FR-BILL-001, FR-BILL-002, FR-BILL-006, FR-SET-006, FR-PAY-001, FR-PAY-002, FR-PAY-003, FR-PAY-006 | TC-004, TC-005, TC-006, TC-023, TC-025, TC-034, TC-037, TC-038, TC-039, TC-042, TC-043, TC-045 |
| [IR-006 Webhook 验签、来源绑定与重放防护](<05-system-and-api-contracts.md#L174>) | FR-CONS-008, FR-BILL-001, FR-BILL-002, FR-BILL-008, FR-PAY-004, FR-PAY-005, FR-PAY-006 | TC-006, TC-007, TC-024, TC-029 |
| [IR-007 归一化用量事件、时间与未知值](<05-system-and-api-contracts.md#L187>) | FR-CONS-001, FR-CONS-005, FR-CONS-006, FR-CONS-007, FR-SUP-009, FR-OPS-004, FR-BILL-004, FR-BILL-005, FR-BILL-006, FR-SET-001, FR-SET-002, FR-SET-003, FR-SET-004, FR-SET-005, FR-SET-006 | TC-011, TC-012, TC-013, TC-014, TC-015, TC-019, TC-046, TC-047 |
| [IR-008 Outbox、Inbox 与回补对账](<05-system-and-api-contracts.md#L303>) | FR-CONS-006, FR-CONS-007, FR-SUP-009, FR-OPS-005, FR-OPS-006, FR-BILL-002, FR-BILL-003, FR-BILL-005, FR-BILL-007, FR-SET-002, FR-SET-003, FR-SET-004, FR-SET-006, FR-PAY-002, FR-PAY-004, FR-PAY-005 | TC-009, TC-015, TC-016, TC-022, TC-027, TC-028, TC-046 |
| [IR-009 Credit operation 的查询和不确定效果](<05-system-and-api-contracts.md#L317>) | FR-ID-002, FR-CONS-008, FR-BILL-003, FR-BILL-007, FR-BILL-008 | TC-008, TC-009, TC-010, TC-016 |
| [IR-010 跨系统唯一扣费职责与财务事实](<05-system-and-api-contracts.md#L340>) | FR-CONS-004, FR-CONS-005, FR-CONS-008, FR-SUP-006, FR-SUP-010, FR-BILL-001, FR-BILL-003, FR-BILL-004, FR-BILL-005, FR-BILL-006, FR-BILL-007, FR-BILL-008, FR-SET-001, FR-SET-002, FR-SET-003, FR-SET-004, FR-SET-005, FR-PAY-001, FR-PAY-002, FR-PAY-003, FR-PAY-004, FR-PAY-005, FR-PAY-006 | TC-010, TC-011, TC-012, TC-013, TC-021, TC-022, TC-023, TC-024, TC-044, TC-045 |
| [IR-011 密钥管理、部署隔离与最小权限](<05-system-and-api-contracts.md#L355>) | FR-ID-003, FR-ID-004, FR-ID-005, FR-CONS-002, FR-CONS-003, FR-SUP-002, FR-SUP-005, FR-SUP-008, FR-OPS-001, FR-OPS-003, FR-OPS-005, FR-OPS-006, FR-PAY-001, FR-PAY-003 | TC-003, TC-004, TC-005, TC-025, TC-026, TC-029, TC-034, TC-035 |
| [IR-012 集成策略、升级与兼容性门禁](<05-system-and-api-contracts.md#L366>) | FR-OPS-004, FR-OPS-005 | TC-030, TC-031, TC-035, TC-036, TC-041, TC-043 |

## 5. 非功能验收追踪

| NFR | 原规范 | 主要TC |
|---|---|---|
| NFR-SEC-001 | [要求与方法](<06-quality-and-acceptance.md#L24>) | TC-001, TC-002, TC-003, TC-037 |
| NFR-SEC-002 | [要求与方法](<06-quality-and-acceptance.md#L25>) | TC-004, TC-023, TC-025, TC-037, TC-038, TC-042, TC-043 |
| NFR-SEC-003 | [要求与方法](<06-quality-and-acceptance.md#L26>) | TC-005, TC-018, TC-029 |
| NFR-SEC-004 | [要求与方法](<06-quality-and-acceptance.md#L27>) | TC-002, TC-003, TC-034, TC-042 |
| NFR-SEC-005 | [要求与方法](<06-quality-and-acceptance.md#L28>) | TC-006, TC-007, TC-024, TC-029 |
| NFR-SEC-006 | [要求与方法](<06-quality-and-acceptance.md#L29>) | TC-004, TC-013, TC-026 |
| NFR-SEC-007 | [要求与方法](<06-quality-and-acceptance.md#L30>) | TC-009, TC-014, TC-021, TC-022, TC-023, TC-025, TC-045 |
| NFR-SEC-008 | [要求与方法](<06-quality-and-acceptance.md#L31>) | TC-003, TC-020, TC-026, TC-029, TC-035 |
| NFR-REL-001 | [要求与方法](<06-quality-and-acceptance.md#L37>) | TC-001, TC-006, TC-009, TC-010, TC-016, TC-017, TC-023, TC-024, TC-044, TC-046 |
| NFR-REL-002 | [要求与方法](<06-quality-and-acceptance.md#L38>) | TC-007, TC-015, TC-016, TC-027, TC-030, TC-046 |
| NFR-REL-003 | [要求与方法](<06-quality-and-acceptance.md#L39>) | TC-008, TC-009, TC-012, TC-016, TC-018, TC-024, TC-027, TC-044 |
| NFR-REL-004 | [要求与方法](<06-quality-and-acceptance.md#L40>) | TC-011, TC-012, TC-013, TC-014, TC-015, TC-019, TC-020, TC-022, TC-047 |
| NFR-REL-005 | [要求与方法](<06-quality-and-acceptance.md#L41>) | TC-027, TC-028 |
| NFR-PERF-001 | [要求与方法](<06-quality-and-acceptance.md#L49>) | TC-031 |
| NFR-PERF-002 | [要求与方法](<06-quality-and-acceptance.md#L50>) | TC-031 |
| NFR-PERF-003 | [要求与方法](<06-quality-and-acceptance.md#L51>) | TC-032 |
| NFR-PERF-004 | [要求与方法](<06-quality-and-acceptance.md#L52>) | TC-032 |
| NFR-OPS-001 | [要求与方法](<06-quality-and-acceptance.md#L60>) | TC-027, TC-032, TC-033 |
| NFR-OPS-002 | [要求与方法](<06-quality-and-acceptance.md#L61>) | TC-028, TC-036 |
| NFR-OPS-003 | [要求与方法](<06-quality-and-acceptance.md#L62>) | TC-030, TC-033, TC-043 |
| NFR-OPS-004 | [要求与方法](<06-quality-and-acceptance.md#L63>) | TC-036 |

## 6. 逻辑图与文档主题

| 图 | 主要主题 | 关联需求 |
|---|---|---|
| [Archify A1 总体架构](<../diagrams/archify/architecture-20261202-042029/anygrok-architecture.html>) | 业务控制面/内核数据面/唯一扣费 | IR-001/002/003/010/011 |
| [Archify A2 资金证据流](<../diagrams/archify/funds-20261202-042029/anygrok-funds.html>) | 本金、规则快照、计量与分润 | FR-BILL-003/004/005/007；FR-SET-001~005 |
| [Archify A3 提现状态](<../diagrams/archify/payout-20261202-042029/anygrok-payout.html>) | 占款/审批/支付/unknown | FR-PAY-001~006；TC-023/024/044/045 |
| [Draw.io 图册](<../diagrams/drawio/atlas-review.html>) / [编辑源](<../diagrams/drawio/anygrok-logic-atlas.drawio>) | 系统、身份关系、授权/撤销、充值、消费归因、资金、周结、提现 | 具体页对照见图册说明；涉及全部七类FR |
| [甘特依赖路线图](<../roadmap/roadmap.html>) | G0~G3情景依赖、外部门禁、缓冲、G4另列 | [DEC-022及排期假设](<00-scope-and-decisions.md>) |

## 7. 待决策与责任闭环

- 决策唯一登记源为[范围与决策](<00-scope-and-decisions.md>)的 DEC-001~022；图表或示例不关闭TBD。
- 开放真实订阅供给的前提：DEC-001商业、DEC-011客户端、DEC-012上游隐私、DEC-016现金隔离，以及DEC-017/018计量/重试。
- 收款/出款的前提：DEC-006地区币种税务、DEC-007渠道、DEC-008分润、DEC-009周期释放、DEC-010提现准备金。
- G0研究评审与外部许可状态独立；即使原型完成，也不得把未批业务改为生产。

## 8. 静态可追踪与真实验证的区别

- 本轮可验证：ID唯一/连续、引用存在、AC与FR归属、TC映射、JSON样例、文件链接、图源结构及路线图派生一致性。
- 本轮不能证明：真实OAuth、上游权益/许可、支付出款、内核计费准确性、性能SLA、隐私门禁或生产可用性。
- [交付检查报告](<../qa/documentation-validation.md>)列实际完成的静态/图表检查及未完成的浏览器标准门禁。
