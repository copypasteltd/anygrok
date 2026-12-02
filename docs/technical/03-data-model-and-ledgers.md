# AnyGrok 数据模型、账本与事务设计

> **draft v0.3｜全中文开发设计｜待评审，非已实现能力。** 固定 Node.js 24 / pnpm 10 / TypeScript 5.9 / NestJS 11 + Fastify 5 / Prisma 6 / PostgreSQL 17 / Redis 7.4 + BullMQ 5 / decimal.js 10。本文与 [SQL 建议稿](<contracts/platform-schema.sql>)构成一致性核心设计；没有执行 DDL、迁移、数据库部署或真实交易。

## 1. 范围、依据和 Native-first 裁定

已完整分段读取[财务规则（520 行）](<../requirements/03-financial-rules.md>)、[领域状态机（459 行）](<../requirements/04-domain-and-state-machines.md>)和[最新架构](<00-stack-and-architecture.md>)。原生事实引用[原生契约](<01-native-sub2api-contracts.md>)及[固定提交计费核验](<evidence/native-billing-audit.md>)；本文不重新猜 endpoint，不给内核增加事件、查询或批次钱包能力。

**覆盖 66 张一致性核心表**：身份/secret 引用、主体映射、不可变供给 epoch、政策、支付与信用操作、原生证据、资金来源、双分录、收益/周结/保留/提现/退款、inbox/outbox/审计/风控/对账。不是“66 个页面”的实现要求。组织、订阅套餐、营销活动管理、通知模板、全文请求内容、完整运营 CMS、BI 明细宽表不在本稿；附属功能未上线前可不建相应模块，不应牺牲金融唯一键和证据表来缩表。

### 1.1 权威与禁止项

1. **Sub2API 唯一运行时消费执行者**：定价、原生 Key、余额检查和扣款由原生内核执行。模型数据面直接反代；Nest 不拿业务库锁预占每次模型请求，也不按 token 二次扣款。
2. AnyGrok 管现金、客户预付负债、内核执行额度确认、资金来源镜像和供应应付；本地账本与原生余额不是一个事务，也不互相覆盖。
3. 仅调用经核验的原生 HTTP。无 fork、无 native DB 读写、无 CDC/trigger/hook/native outbox；本稿函数与 outbox **只在 AnyGrok 库**。不借“对账”直读内核 dedup 表补洞。
4. 当前原生 Apply 对实际扣费/去重/配额可有原子事务，但 usage 日志在其后 best-effort 写入。**稳定 usage row 不证明扣款已原子提交，也不证明所有已扣款都有 row。** 实际 native 扣款口径为 Quantize8(Cost.ActualCost)，不是 total_cost，也不是 account_stats_cost。
5. 原生余额可能负数，在途预留存在 fail-open。完整 attempt、严格零透支、逐笔持久化收据的原需求缺口必须记为能力差异；本地镜像不能使其“通过”。
6. 首版无活动赠金/混合来源；source_kind 和 bonus 字段保留，feature off。首版单币种、执行单位 1:1 只是**现金商品报价到native服务购买力**的一条需审批映射，非原生可任意币种：原生名义计价单位按固定版本契约（含USD credit语义），不因平台收款币种变更。**不预置任何法币、比例、金额、等待期或准备金政策**；若1:1不成立须另批换算策略，保持native定价权威。
7. 自动消费金融 post / 自动供给分润释放默认关闭。G1 消费仍可按原生权威余额运行，账单清楚展示“原生来源观察/待核验”；不能因此把供应候选金额说成已确认可提。足够原单事实的人工证据审查可触发本地 post，但**审批签名不能替代缺失事实**。

### 1.2 三类证据不能混为一谈

| 对象 | 允许证明 | 不允许证明 |
|---|---|---|
| source row + namespace + digest | 曾在原生 HTTP 看见这一行及其内容 | 行与扣款原子、完整失败 attempt、现金来源 |
| 稳定经济候选键 | 避免同请求/Key 的 row 重复产生候选效果 | 仅凭键证明原生 commit 成功 |
| 停止/排空边界的聚合余额与 counters 对账 | 某消费主体某边界的总额必要条件、发现差异 | 差异属于哪个 account、相抵缺口不存在、逐笔供给归因正确 |
| 独立核实原扣费映射 + 覆盖/counter 证据 | 在范围和限度明确时批准一笔镜像 | 未来全量无限迟到都完整 |
| journal posted | 平台账务已按授权证据记账 | 原生刚执行了第二次扣款或渠道已经付款 |

source 的 source_only / provisional / reconciled / held 只是观察状态；reconciled 仍不自动等于 receipt。BillingMirror 的 candidate / verified / posted / held 是独立轴；CreditOperation 固定六态 queued / submitting / applied / result_unknown / definitively_not_applied / conflict_quarantined。manual_hold 只放 processing_disposition 或 case，不能替换经济结果。

内部 remote_effect=not_sent / may_have_sent / verified；公开 API effect_state=none / confirmed / unknown。verified 可能表示已证实未发生，并非一律成功；映射结合原操作结果和证据，[API 契约](<06-api-and-adapter-contracts.md>)统一对外用语。

## 2. 通用类型、精度与保留规则

### 2.1 主键和 namespace

- 平台 UUID 由 Node 24 crypto 生成；不依赖数据库扩展生成 ID。物理表 id 在 DTO 映射为 user_id / consumer_id / resource_id / quote_id 等语义字段。
- 外部 ID 用 text，即使当前原生是 int64；不可转换成 JS Number。ExternalRef 必带 environment、instance_key、generation 和对象类型；实例重装/恢复新世代另建 integration_instances 行，旧 ID 不重用。
- 经济资源唯一性为 provider + economic_subject_ref + team_ref + product_ref。team/product 为空只有在真实身份契约证明无此维度时用明确的“无维度”规范值；unknown 不能随便填空串合并资源。
- 所有时点 timestamptz，API ISO8601 UTC；周结同时冻结 IANA timezone 与 UTC [from,to) 边界。发生时间、抓取时间、入账时间分别保存。
- **TBD 期间的注册bootstrap**：先允许创建 platform_users / external_identities / 平台session，不创建consumer、不建立可充值订单、不派发native开户。currency_policies只有批准配置落地后才在首次开户事务创建consumer（其currency_policy_id NOT NULL），随后进入provisioning；不能用占位货币/未经批准policy绕外键。页面明确“消费开户未开放”，平台身份注册本身不必失败。
- DTO 的 binding_epoch/gateway generation/quote version统一十进制字符串；destination_version是 payout_destination_versions.id 的opaque UUID，不是其内部递增序号；公开digest带sha256:前缀，库digest256存无前缀小写hex，边界显式转换。
- 金融历史、映射、权属、证据、quote 采用 ON DELETE RESTRICT 或 append-only；用户关闭是状态，不是 cascade。保留政策 TBD，隐私删除优先删除非必要 profile/secret 正文或销毁密钥，保留合法必要的脱敏关联。

### 2.2 金额约束：精确拒绝，而不是数据库帮忙改价

[SQL 建议稿](<contracts/platform-schema.sql>)定义：

| 类型 | 表示上限 | 用途/拒绝条件 |
|---|---|---|
| amount | NUMERIC 无 typmod；scale≤12，绝对值<10^26，等价容纳 38 位但不自动舍入 | 所有记账金额；NaN/Infinity/超精度拒绝；有符号调整允许负数 |
| nonnegative_amount | amount 且 ≥0 | 金额分区、来源批次、正向核销；有效 journal line 必须 >0 |
| unit_rate | NUMERIC scale≤18，0≤value<10^18 | 价格、单位比率；并非所有金额都用费率范围 |
| fraction | unit_rate 且≤1 | 分润率/权重，不代替多行权重合计校验 |
| raw text / JSON 数字 lexeme | 原始字面值保留 | 原生 actual_cost/total_cost/balance、渠道原文证据；不参与浮点金融运算 |

**不用裸 NUMERIC(38,12) 吞掉超精度输入**：PG 会在 CHECK 前按 typmod 舍入。本文故意用 NUMERIC + domain CHECK 来拒绝，或实现时先严格验 lexical scale 后才转换。Prisma 自定义 domain 可映射为 Decimal/Unsupported，由 repository 参数化 SQL 处理，不为迁就 Prisma db push 删 domain。

金额入站规则：JSON string 符合 ^(0|[1-9][0-9]*)(\.[0-9]+)?$，调整单的 sign 单独校验；拒绝指数、逗号、空白、负零、NaN/Infinity。标准化后参与摘要，但必须先拒绝超契约精度，不能先 round。Decimal 运算 precision 建议 80，明确 rounding；每次落账以**历史批准政策 scale**校验 amount=trunc(amount,scale)。

currency_policies 的 ledger_scale、native_scale、channel_scale、calculation_scale 和 rounding_mode **必须批准后填入**；12/18 是工程存储上限，不是商业精度已定。native 当前 8 位是审计观察事实，需兼容回归；usage 10 位与执行 8 位不可直接逐行对比，也不可按 UI 展示位截断后求和。

lossless-json 4 只避免 AnyGrok 再丢原始数字，**不能修复内核 Go float64 之前已发生的误差**。发送 native balance 时适配器按原生契约输出 JSON number token，而非擅自改成 string；先校验合法十进制、执行上限和量化回读。若 float64/序列化不能在批准量级保证所需口径，禁止该金额范围或持有差异；不把二进制差错记成客户欠款，不设置“忽略一分钱”的默认容差。

演算仅用于测试：Decimal('0.10')+Decimal('0.20')='0.30'。分润的 raw_calculation 保留至18位后按批准点量化，余差单列批准 rounding 科目/待累计；会计政策未批不能自动吞余差。

### 2.3 JSONB、秘密和摘要

JSONB 仅存 schema 校验后的政策/覆盖/脱敏负载，不把安全约束塞进任意 JSON。令牌、原生用户密码、完整收款资料、OAuth code/PKCE verifier、native JWT 不进普通表/队列/日志。secret_refs 只有 store locator/version/purpose/access_domain；加密正文由受限存储保存，不能声称 JSONB 本身加密。

payload_digest 为 SHA-256：白名单字段、稳定键序、UUID/ID 规范文本、金额规范字符串、规则/quote/destination 版本、不可变 lines；忽略 trace 等非业务字段。相同 key 内容不同返回幂等冲突，禁止最后写覆盖。source 的 digest 作用于归档原始证据/规范投影，不与金融 digest 混用。

## 3. 物理核心表字典（66 表）

**完整字段、NULL、外键、索引及 CHECK 的逐列定义在 [SQL 建议稿](<contracts/platform-schema.sql>)；以下说明表职责、关键类型及跨表约束。** 本稿不以表存在暗示外部能力存在。无特别说明时 id:uuid PK，时间:timestamptz，version/revision:integer/bigint，所有外键 RESTRICT；表名使用 SQL 标识符。

### 3.1 基础、身份、政策与供给（01—20）

| # / 表 | 关键字段类型 | 唯一/索引/CHECK 与实现守卫 |
|---|---|---|
| 01 integration_instances | environment/kind/instance_key:text，generation:bigint，contract_digest:digest256 | namespace四元唯一；kind/status白名单；凭证scope是引用，不存key |
| 02 policy_versions | kind/scope_key:text，version:int，payload:jsonb，digest，approved_by:uuid，valid区间 | kind+scope+version唯一；approved需批准人/时间；已批不可改，retired仍供历史结算使用 |
| 03 currency_policies | policy id:uuid，currency/native_unit:text，四种scale:smallint，native_to_money:unit_rate | scale范围、channel≤ledger、比率=1；只有一种获准货币生效；purpose正确性由builder校验 |
| 04 platform_users | status:text，display_name:text?，revision:bigint，closed_at | 不以昵称为主键；只软关闭；先bootstrap非财务管理员再批准政策 |
| 05 external_identities | user_id:uuid，environment/provider/stable_subject:text | provider+稳定subject在环境内永久唯一；user_id索引；身份合并另审，不转历史现金 |
| 06 secret_refs | store/locator/version/purpose/access_domain:text，fingerprint:digest? | store+locator+version唯一；locator不得嵌秘密；可销毁正文不删金融引用 |
| 07 auth_sessions | user_id:uuid，token_hash:digest，audience/auth_strength:text，expires/revoked | hash唯一、用户/到期索引、expires>created；cookie只存opaque随机值 |
| 08 step_up_evidence | session/user:uuid，purpose/action_digest/challenge_hash，期限、consumed_at | challenge唯一；confirm内同事务检查未消费+主体+purpose+digest，一次性置consumed |
| 09 consumer_accounts | user_id:uuid UNIQUE，currency_policy_id，status/gate/allocation_state:text，revision | 个人一主体；post/分配/退款根锁；gate不是模型热路径余额锁 |
| 10 supplier_profiles | user_id:uuid UNIQUE，beneficiary_ref/fingerprint，contract_policy，status | fingerprint索引供关联核验；申请与真实受益人不是同一字段 |
| 11 related_beneficiary_links | consumer/supplier/policy:uuid，evidence/status，有效区间 | 当前consumer+supplier partial唯一；合法关联事实只在受限风控域读取 |
| 12 feature_gates | (gate_key,scope_key):text PK，enabled:boolean=false，revision，批准证据 | 启用必须policy+evidence+approver+time；缺行等同off，不自动创造native能力 |
| 13 supply_resources | 稳定经济资源四元组，current_epoch:bigint，六个状态轴 | 稳定资源唯一；current epoch延迟外键允许同事务插resource+epoch；不以token更新生成新资源 |
| 14 binding_epochs | (resource_id,epoch) PK，supplier/ownership UUID，owner/rule/consent快照，paid状态 | 不可变owner/rule，同epoch不能在线修改；引用三元外键固定受益人；只有新epoch改变 |
| 15 epoch_lifecycles | (resource_id,epoch) PK，started/ended/stop/drain/closed_by | GiST EXCLUDE禁止resource半开区间重叠；end只能在stop+drain后单次设置 |
| 16 gateway_mappings | instance/object_type/external_id，consumer或resource+epoch，active/retired | 外部ref唯一；CHECK两类对象互斥；consumer当前native user唯一；epoch当前account唯一 |
| 17 api_key_refs | consumer/mapping/external_key_id，prefix，policy/secret ref，native_group_ref | mapping+external key唯一；复合FK保证consumer一致；只保留必要前缀，撤销不删usage |
| 18 supply_authorization_sessions | user/resource，state_hash，PKCE secret ref，client/redirect/scope，状态/期限 | state唯一，一次claim；exchange结果未知不复用code，不接受任意redirect |
| 19 resource_credentials | resource/epoch/version，secret ref，issuer/audience/scope，expires/revoked | resource+version唯一；轮换不变经济归属；凭证版本与epoch历史可追溯 |
| 20 capacity_observations | resource/source/分类/measurement_kind，quantity:numeric?，unit/time/coverage | source+时间唯一；有限非负quantity或NULL；unknown不是0；不是现金资产 |

**隔离不是一个数据库布尔值。** 原生 create 可能先持久化 active/schedulable=true，之后才 BindGroups；即使传 quarantine group 也存在短暂 ungrouped 窗口。必须先证明所有有效 Key 都显式绑定受控 standard group，禁用 group-less/simple/subscription/composite/fallback 等可能选到 ungrouped 的路径，再使用无任何生产 Key 可达的 quarantine group。exchange→generic create显式仅隔离组→原生 setSchedulable(false)→回读只是**等效隔离组合**，不是 atomic create(false)。任一窗口不可证明则供给 gate off；具体见[算法 A02](<05-business-algorithms-and-workers.md#3-a02供给隔离建号与immutable-binding-epoch>)。

成为供给者及已识别关联者的消费者，按[00 架构裁定](<00-stack-and-architecture.md>)先停native消费+排空，迁移所有Key到非市场官方组，禁止回市场组；无独立合格组或无法强制则不开放其消费，不靠事后扣收益代替强隔离。

### 3.2 支付、来源与原生证据（21—36）

| # / 表 | 关键字段类型 | 唯一/索引/CHECK 与实现守卫 |
|---|---|---|
| 21 api_idempotency | scope/actor/subject/key，digest，state，response_redacted，resource ref，lease | 四元永久唯一；response过期不删除金融防重；不缓存明文Key/支付资料 |
| 22 financial_quotes | id/version，purpose，consumer或supplier，gross/fee/tax/net/execution:金额，currency_policy，destination，digest/期限 | 一个经济主体；gross=fee+tax+net；已签发不可改；accepted状态由唯一业务单表达 |
| 23 payment_orders | consumer/quote/idempotency，merchant_order_ref，receipt/fulfillment双轴，revision | quote与idem及商户引用唯一；consumer+时间索引；收到钱不等于native已加额度 |
| 24 payment_attempts | order/instance/ordinal，merchant/provider ref，digest，state/remote_effect，send/resolved时间 | order+ordinal、instance+merchant ref唯一；多次尝试需先确认原责任终局 |
| 25 payment_receipts | attempt/instance/merchant/transaction，gross/currency，confirmed/evidence/journal | 渠道transaction唯一与事件去重分离；第二笔/迟到钱记录unapplied现金及case，不丢事实 |
| 26 native_operations | instance/consumer/resource，kind/business_key，原actor/credential/route/key/payload摘要，六态，processing_disposition，query intent，TTL/deadline/lease | business key永久唯一；操作重启不换actor/key；query可unsupported；有发送标记的过期lease不能当未发 |
| 27 credit_operations | id继承native op，consumer，receipt/refund/adjustment三选一，direction/currency/amount/native raw | 来源恰一；payment receipt只加一次；add/subtract与kind/主体一致由builder校验 |
| 28 funding_lots | consumer/source_kind/source_ref/parent/credit op，policy/单位，initial/consumed/refund_reserved/refunded/expired/remaining，资格/期限/state | source唯一；余额恒等式CHECK；非paid不可现金退款；仅active且native add已核实可分配 |
| 29 ingestion_cursors | instance/stream/partition，position/safe/upper/continuation JSON，coverage，retention/overlap/lease | 分区唯一；scan_complete不等于财务完整；position是平台本地位置，不假造native cursor |
| 30 native_usage_sources | instance/source_row_key/digest/evidence，request/key/user/account，raw actual/total/metering，发生/摄取，观察级别 | 三元去重保留同row异digest多个不可变版本并开case；不能新增一笔经济扣款 |
| 31 logical_requests | consumer/instance/request_id/api_key_id，price，execution/billing/metering/earning四轴 | instance+request+key唯一；只能已知稳定关联时创建；不由最终account虚构attempt |
| 32 request_attempt_evidence | logical/instance/native_attempt_key，resource/epoch，起止/结果/evidence | native attempt键唯一；没有真实来源ID就不建行；首版零行可表示覆盖未知不是没有失败 |
| 33 debit_verifications | consumer/instance/economic_key/source/logical，decision/authority，native_amount/raw，mapping/counter/coverage proof，approved_by/time | verified需要完整且独立逐笔证明；aggregate authority不得verified；历史判定追加版本不改 |
| 34 billing_mirrors | consumer/instance/economic_key/verification，amount/raw/unit，state/allocation_state/order/time/journal | instance+economic key永久唯一；posted需要journal；来源一致/已核验由verifier+builder双守卫 |
| 35 funding_allocations | mirror/lot/rule，正金额/version/order_key | mirror+lot+allocation_version唯一；总额、同consumer/币种/时序需根锁事务验证；append-only |
| 36 funding_allocation_adjustments | 原allocation/correction_key，有符号delta，审批/证据 | correction key唯一；不删历史重分；合计可重建，不直接改成当前规则 |

**稳定键建议**：source_row_key=原生usage.id的规范文本，namespace由instance行含世代；economic_debit_key=规范序列化(request_id,api_key_id)，按固定版本原生dedup语义，并允许经审查的独立计费明细键。不能仅request_id全局去重、也不能将每个新row.id当新扣款。forcedRequestID/工具费用先锁定支持范围；没证明明细归并就held，不吞并合法分项。

核验分层：usage_only → candidate；aggregate_reconciliation → reconciled但仍candidate/held；只有 verified_native_receipt（将来确有已证实原生HTTP能力时）或 approved_evidence_bundle（具备事实链，不是审批补猜）才可verified。当前native mode没有已证实的全量逐笔收据查询，不能给此枚举自动填值。

### 3.3 账本、收益与周结（37—48）

| # / 表 | 关键字段类型 | 唯一/索引/CHECK 与实现守卫 |
|---|---|---|
| 37 ledger_accounts | owner_kind，consumer/supplier显式FK，currency_policy/currency，code/normal_side，nonnegative_required/state | 主体+币种+code UNIQUE NULLS NOT DISTINCT；账户同币种复合唯一供line FK |
| 38 ledger_balances | account PK，balance:amount，revision/updated | journal同事务投影；只从posted重建，禁止运营set；负债分区nonnegative由post守卫 |
| 39 journals | business_key/digest/kind，currency/policy，source ref，verification，reverses，draft/posted/time/evidence | business key唯一；posted↔posted_at；每journal一币；消费必须verification；全额冲正唯一原单 |
| 40 journal_lines | (journal_id,line_no) PK，account/currency，side，amount，memo_code | journal与account两套复合币种FK；正金额；account+journal索引；无独立update/delete入口 |
| 41 attributions | mirror/contribution_key/真实attempt?，resource/epoch/supplier，weight，source_level/state | mirror+contribution唯一；复合FK钉死受益人；sum(weight)≤1由镜像根锁验证 |
| 42 earning_lines | attribution/mirror/contribution/supplier/rule，paid_base/deductions/net/ratio/weight/amount/raw，资格/time/accrual | 同贡献+受益人唯一，换规则不重发；base=deductions+net、amount≤net；合计不超基数由事务校验 |
| 43 financial_adjustments | correction_key/reason/evidence，原journal/earning/statement/payment，主体/currency/delta，approval/state/journal | 原因唯一；posted需审批+凭证；不能无权从其他本金/应付追收 |
| 44 settlement_batches | period UTC/timezone/currency/policy/revision，state，watermark/coverage/批准 | 周期+版本唯一；period正区间；同经济项全局唯一有效结算行，不靠batch version绕过 |
| 45 settlement_statements | batch/supplier/currency，gross/held/releasable，state/digest/published | batch+supplier唯一；gross=held+releasable；已发布不可原地改 |
| 46 settlement_lines | statement，earning或adjustment，signed_amount，original_period，journal | earning唯一、adjustment唯一且恰一；预览不提前占此表；确认才插有效行 |
| 47 reserve_holds | supplier/statement/currency/reason/policy，initial/released，review/conditions/evidence/journal | reason唯一、released≤initial；证据未知但尚无应付的项只入case，不伪造hold负债 |
| 48 reserve_releases | hold/business_key/amount/approval/journal/time | business key与journal唯一；锁hold验证未释放额，更新累计与转账同事务 |

### 3.4 提现、退款、恢复与核验（49—66）

| # / 表 | 关键字段类型 | 唯一/索引/CHECK 与实现守卫 |
|---|---|---|
| 49 payout_destination_versions | supplier/version/instance/secret_ref，masked_label/beneficiary_digest/verification，有效期 | supplier+version唯一；每次变更新行+step-up；旧单保留旧版本 |
| 50 withdrawal_orders | supplier/quote/destination/idempotency/stepup，state，reserve/resolution journal，send_fence/revision | quote/idem/stepup/reserve各唯一；金额读quote不维护漂移副本；order锁协调send/cancel |
| 51 withdrawal_approvals | withdrawal/reviewer/stage/decision/snapshot_digest/evidence/time | order+stage+reviewer唯一；审核人非申请人且满足复核政策，runtime不可直写 |
| 52 payout_attempts | order/instance/ordinal/merchant_ref/digest/send_fence，state/remote_effect/TTL/lease/evidence | 未终局attempt partial唯一；原ref不变；unknown或manual_hold保留未决唯一性 |
| 53 payout_results | attempt/instance/merchant/transaction/result_kind，currency/net/time/evidence/journal | 实际渠道现金事实唯一；退汇独立事实不覆盖paid，超额成功也记录并开case |
| 54 refund_cases | payment/consumer/business_key/kind/currency/amount/policy，state/drain/reclaim/reserve/final/revision | key唯一；unused本金先停消费+drain+核实subtract，再资金控制和退款；chargeback独立事实 |
| 55 refund_lot_reservations | refund/lot/amount/state | refund+lot唯一；锁consumer+lot防并发重退；state变化不改原金额 |
| 56 refund_attempts | refund/instance/merchant/provider_ref/digest，state/remote_effect/evidence | instance+merchant唯一；unknown只查原单，不换引用退款 |
| 57 provider_disputes | payment/instance/provider_dispute_ref，state/currency/amount/evidence/adjustment | 渠道争议唯一；主动退款交叉核验防双重赔付 |
| 58 inbox_events | instance/source_event_key/digest/topic/evidence，state/time | event唯一；同键异digest冲突case；交易去重仍由receipt/result唯一键负责 |
| 59 outbox_events | business_key/topic/aggregate/revision/payload/digest，state/available/lease/deliveries | 业务键唯一；ready partial索引；只平台意图，无秘密，无“消息发出=钱已付” |
| 60 audit_events | actor user或service，action/subject/correlation/reason/evidence/payload_redacted，prev/event digest/time | 单actor，event digest唯一；主体时点索引；链仅辅助防篡改，还需独立受控日志保留 |
| 61 risk_cases | case_key/受影响主体/resource/mirror，reason/policy/state/amount/evidence/owner | case key唯一；scope+state索引；held不是没收，解除要审批和凭证 |
| 62 native_balance_snapshots | instance/consumer，raw_balance/normalized:amount?，raw_counters，observed/fetched，boundary/drain | 原生负数如实留存；stopped_drained需drain证明；live快照不直接作边界差额证据 |
| 63 reconciliation_runs | scope/window/state，watermarks/coverage/evidence_digest/time | complete需来源范围明示；窗口正长度；complete是本次范围完成非全系统绝对完整 |
| 64 reconciliation_differences | run/difference_key/主体/currency，expected/observed/delta，reason/state/repair proof | difference唯一；delta=observed−expected；修复不能set余额 |
| 65 source_scan_runs | cursor/range/pages/rows/continuation/coverage/source_snapshot/evidence | 计数非负；空数组不等于零消费，未扫完不得complete |
| 66 control_barriers | business_key/consumer/resource/kind/state/native op/start+final水位/proof/time | key唯一；drained需证据；等待时长不是排空证明，撤销未知继续阻断 |

## 4. 账本科目、借贷与金额位置

科目 code 由批准 chart policy 创建，不在 SQL 插生产种子。建议最小分区如下，**会计/税务总额法或净额法仍待审核**：

| 主体 / code | normal side | nonnegative_required | 用途 |
|---|---|---|---|
| platform / payment_clearing、bank_cash | debit | 按批准策略 | 渠道清算应收、银行/托管资产，非可提现承诺 |
| platform / unapplied_cash_liability | credit | true | 重复、迟到、未认领款责任，不能无凭重复加额度 |
| consumer / prepaid_paid | credit | true | 已收未履约实付本金；不是第二实时钱包 |
| consumer / prepaid_bonus | credit | true | 预留独立来源；首版禁用，不假借现金发赠金 |
| platform / service_clearing_or_revenue、supply_cost、fee/tax/rounding | 依科目性质 | 按批准策略 | 履约及费用/税/余差，不能把观察token当收入 |
| supplier / payable_pending | credit | true | 已核实但未周结应付 |
| supplier / payable_hold | credit | true | 已确认应付的风险保留，与证据候选held不同 |
| supplier / payable_available | credit | true | 已批准可提应付 |
| supplier / payable_withdrawal_reserved | credit | true | gross占款；unknown不转回available |
| consumer/platform / refund_payable | credit | true | 核实回收额度后的退款责任；不是供应商提现 |

典型 postings（仅演算规则，不是法定科目认定）：

1. 核实收款：Dr payment_clearing / Cr consumer.prepaid_paid。创建pending_credit lot和credit intent同事务；核实native add后**不再记第二份现金/预付**。
2. 核实原生消费：Dr consumer.prepaid_paid / Cr service_clearing；不再调用native subtract。native唯一已扣；平台仅核销已履约负债。若扣款已核实但lot分配未完整，可先post明确来源负债子账的履约金额，未知部分入经批准的待分配过渡科目且继续held；**首版更保守：single paid lot集合分配与post同事务，来源未齐则不post**。
3. 核实净分润：Dr supply_cost / Cr supplier.payable_pending。只能合格净实付；bonus/探测/平台整响应缓存没有正常供给收益。
4. 周结：Dr pending / Cr hold + available。证据不足的候选不进入这条分录；不能因周结到期补成应付。
5. 提现预留：Dr available / Cr withdrawal_reserved；成功：Dr reserved / Cr bank + fee/tax科目。终局未付：Dr reserved / Cr available，二者互斥；unknown不post释放。
6. 未消费退款：停消费+drain+原生subtract核实后，Dr prepaid / Cr refund_payable；退款成功 Dr refund_payable / Cr cash。不再给客户第二次扣运行时消费。

已确定原生透支但来源本金不足不能强塞负lot。首版相关mirror held，原生负余额和差异如实呈现；若需客户应收账款，必须先批准债权合同/科目/政策并另建明确分录，本稿不把native差额自行当作可追偿现金。

## 5. API 幂等与原生操作幂等

### 5.1 平台业务幂等

API schema和错误代码由[API 契约](<06-api-and-adapter-contracts.md>)统一。创建支付/提现/退款/调整等写请求要求 Idempotency-Key；作用域=(operation scope, actor_user_id, subject_key, key)。先认证授权，再规范请求摘要（包含主体、金额、currency、quote/version/digest、destination版本、规则）；同键同摘要返回原resource/operation，同键异摘要409；验证失败不能先创建外部交易。

短事务内 insert on conflict do nothing → SELECT ... FOR UPDATE原幂等行 → 校验digest → 若completed返回脱敏结果，否则锁业务根创建唯一单。第一次响应丢失后重试读原单，不能换key建议用户再付。已有in_progress且lease过期只能恢复本地流程；如remote_effect=may_have_sent则转query intent/case，不把它当新发送权。

响应缓存可按保留政策清理，金融幂等tombstone、订单唯一引用与digest永久依政策保留；不能按Redis TTL删掉金融业务约束。展示型/非金融key可另议TTL，但不复用此表删除逻辑。敏感一次性Key展示不能放response_redacted，恢复只回key ref，丢失则按受控撤销/重建流程。

### 5.2 native CreditOperation 不是“传一个header就安全”

固定审计事实：原生scope/actor/method/route/payload参与指纹，受限admin key权限变更可能改变actor；默认TTL 24h、锁30s、失败退避5s只是源码默认，不是已验证部署值。coordinator=nil可直接执行，observe_only默认启用等装配/配置必须检查，详情由[原生契约](<01-native-sub2api-contracts.md>)和[部署升级](<09-deployment-upgrade-and-runbooks.md>)约束。

准入至少验证：coordinator实际装配、require key严格模式、observe_only=false、TTL/存储可用、原actor/凭证版本固定、部署合约摘要一致。余额执行→读取用户→best-effort history→coordinator成功不属一事务，所以 **5xx或丢回执在TTL内也不能默认安全重发**。首版自动发送一次；其后只查证据/受控恢复，TTL后绝不重发旧add。

native_operations保存first_send_at、replay_deadline、原key/actor/body digest、remote_effect及query_intent_state；query intent为平台任务。适配器只有经证实能力才执行原单查询；不支持则unsupported+processing_disposition=manual_hold，保留result_unknown。不存在虚构 queryCreditOperation 原生 API。history notes匹配是辅助正证据，history缺失和余额差均非原单未生效证明。

## 6. SQL 事务、行锁与死锁规则

### 6.1 全局锁序（所有writer共同遵守）

禁止HTTP跨网络调用持有数据库事务。默认 READ COMMITTED + 显式行锁；SERIALIZABLE只用于经过评审的批次发布计算，不能替代锁设计。每事务按下列类顺序，同类按UUID升序：

1. api_idempotency / inbox唯一认领（如果有，先独立解析权限，事务内核对）。
2. 业务根：consumer_accounts → supplier_profiles → supply_resources。需要多主体时在开始时收齐并排序锁，不先supplier后再补consumer。
3. 业务单/操作：payment_orders → native_operations → refund_cases → withdrawal_orders → payout_attempts；跨单操作不得临时逆序拿锁。
4. 证据/经济单：billing_mirrors → earning_lines → settlement_batches/statements → reserve_holds；按事务实际依赖取子集。
5. 来源批次 funding_lots（按id排序**锁**），分配选择的FIFO排序另算；不能用FIFO顺序锁与退款UUID顺序锁互相死锁。
6. journals（先创建/按UUID锁），随后 ledger_accounts(UUID排序) → ledger_balances(相同顺序)。**禁止先account再journal**；post后不得再锁前面业务根。
7. 末尾写outbox/audit/幂等结果；outbox relay只锁outbox短事务，不反向拿业务锁。

新建不存在根用唯一insert竞争（identity/consumer等）；需要跨多个新根的路径一次按规范顺序创建，避免互相交错。不能为了SKIP LOCKED跳过资金lot来绕余额不足；资金校验必须等待/超时后重试，不跳过。

### 6.2 事务配方

| 本地动作 | 锁与事务内顺序 | 事务外动作 |
|---|---|---|
| 支付确认 | inbox→consumer→payment→验证成功transaction唯一→insert receipt→lot/credit op→journal builder/post→order双轴→outbox+audit | 之后才由worker发送native add；重复transaction不再post |
| 核实消费post | consumer→mirror/verification事实→按id锁lots→校验来源/合计→insert allocations/update守恒计数→journal/post→mirror posted→outbox | 无native消费扣款，禁止再subtract |
| 分润确认 | consumer(如需读取来源资格)→supplier→mirror/earning→校验sum权重/总收益→journal/post→earning eligible→outbox | 不在核验期间锁数据库等外部数据 |
| 周结发布 | supplier→earning（UUID序）→batch/statement→hold→唯一settlement lines→journal/post→statement frozen→outbox | 数据准备/全分页在发布前完成；大周期按supplier幂等分块 |
| 提现申请 | idem→supplier→quote/stepup验证→新withdrawal→journal draft/lines→post原子转available到reserved→order/outbox | quote不是余额预占；原生不参与供应应付 |
| 提现取消/发送认领 | supplier→withdrawal→attempt→比较send_fence+remote_effect；not_sent才撤销权/释放journal | worker先提交may_have_sent再HTTP；取消不能抢回已可能发出的责任 |
| 退款准备 | consumer→native_operations→refund_cases→lots（UUID序）；先barrier、后核验drain，最终锁定来源并建subtract意图 | 原生停消费/subtract都事务外；现金退款必须等已核实回收 |

表中schema/跨表引用仍需受信任builder检查，如quote主体=order主体、收款实例kind、lot/mirror相同consumer/currency、credit kind/direction一致、policy类型正确、有效期、风险资格、审批人非申请人。单列CHECK无法表达这些聚合/跨表约束，不能声称DDL已经自动证明。

### 6.3 post_journal 的原子边界

[SQL 建议稿](<contracts/platform-schema.sql>)提供post_journal参考实现，未执行。路径为：

~~~text
BEGIN
  claim business unique key; compare canonical digest
  lock business roots + source/lot rows in canonical order
  trusted builder inserts draft journal + all immutable lines
  post_journal(journal_id, computed_digest)
    lock journal; if posted+same digest return same id
    verify approved historical currency policy (retired historical allowed)
    verify >=2 positive lines, debit_total=credit_total>0, all quantized
    if consumption: verified independent mapping/counter/coverage evidence
    for account_id ASC: lock account+projection, validate currency/state
      next = balance + SUM(line.side==normal_side ? amount : -amount)
      reject forbidden negative; update projection+revision
    mark posted
  write domain state, allocations, outbox, audit and idem result
COMMIT
~~~

消费journal的business_key由受信builder确定为 consumption/<instance UUID>/<canonical economic_debit_key>，不接受客户端指定或通过换verification id变出新经济效果；source_type固定billing_mirror、source_id固定唯一mirror.id。builder及post函数须验证verification的consumer/instance/economic key与mirror、journal source、借方consumer、金额、currency policy完全一致。SQL另以消费source和verification的partial UNIQUE兜底；同一economic key即使生成新verification也受mirror唯一性和确定业务键约束。普通runtime不获post_journal直接EXECUTE，必须经完成scope验证的builder。

同一币种journal至少双边，跨币种不净抵；首版不启用FX。非平衡、币种冲突、金额超精度、受限分区负数会使**整个本地事务回滚**，没有半份projection。对已posted凭证任何修正均另建reversal/adjustment，不修改原lines。所有line追加都先锁同一draft journal，post后builder拒绝追加，防“检查后又加行”。

**权限是无trigger方案的一部分，不是注释即安全**：runtime无journal/line/balance直接写权限；ledger owner不可登录，受控ledger_builder函数拥有最小写权限，验证business scope；verifier独立批准证据，普通运行角色不能把candidate改verified。运行应用不具备任意SECURITY DEFINER执行或任意SQL代理。SQL建议稿未创建真实角色/密码，也不声称最小权限已部署；迁移评审必须补角色GRANT及builder封装。缺这些权限门禁不能生产post。

### 6.4 Deadlock、重试和事务预算

建议工程起点（不是压测结果）：lock_timeout=2s、statement_timeout=5s、交互事务总预算8s；只对40P01/40001或已知锁超时重试**整个本地事务**，最多3次，随机退避50–250ms并回到同业务key。异常不转换成“外部失败”；外部HTTP从未放入这类事务，禁止连带重试add/payout。唯一冲突先读原业务摘要决定幂等或冲突；不能把所有23505视为成功。

多journal在一事务时预收齐全部账户并统一排序锁，或改为一个多行journal；不能post第一个后再按较小UUID锁第二个账户。batch worker若需要跨supplier大事务，拆成supplier级幂等发布，batch最终manifest列已确认/held，不锁全平台资产。

## 7. 投影、来源守恒和历史约束

### 7.1 资金来源

lot恒等式：initial = consumed + refund_reserved + refunded + expired + remaining。未核实credit的pending lot不能参与消费；本地保留余额不是原生可用保证。allocations有效合计（正向+调整）必须等于已核实mirror金额，同一lot的有效消费合计必须等于consumed；所有跨表验证在consumer根锁内做。

只有原生时序/边界证明充分后，才按冻结funding_rule选择确定FIFO（available_from,lot_id）。锁顺序按id，选择顺序按FIFO两者分开。迟到记录可能打破旧分配时：先held该consumer及相关未释放收益，重算**建议差额**，经批准建立allocation_adjustment/financial_adjustment，不删旧allocation、不用新政策重分。首版无混合bonus的目的就是缩小这个风险面；相关test未通过不启用bonus。

### 7.2 余额投影和重建

ledger_balances是posted line的normal-side累计；日终/按需重建到临时投影并比较revision/checksum，再在维护屏障下切换。不能在生产边写边用旧快照覆盖新balance；检查期间用as_of journal集合或一致性snapshot。投影差异只开case，不由Redis缓存覆盖DB。

source counts、raw balance snapshots、candidate consumption与posted消费分别展示；平台prepaid账上尚未核销不代表用户还能花一次，runtime可花以内核为准。禁止将“native balance − provisional usage”再当可消费余额展示或下发。

### 7.3 所有权和规则冻结

binding_epochs整行INSERT-only，epoch_lifecycles只允许关闭一次区间。resource current_epoch变更需stop/drain证明、旧区间关闭、新区间插入和当前指针同事务。EXCLUDE用GiST本地扩展防区间重叠；若托管不允许扩展，必须以resource行锁+区间冲突SQL实现等价约束并测试，不删掉约束了事。

迟到usage关联原native mapping世代和历史epoch；不能按当前owner补猜。原生没有accepted时价快照/attempt owner证据时，唯有整epoch价格/owner/rule固定且证明所有可能时段无歧义，才可作为候选归因条件，仍不补成完整attempt。价格变更也须维护屏障，时间不可靠跨epoch则held。

## 8. 读取、安全和保留

- 每查询先固定authenticated audience + user_id + consumer_id/supplier_id，异步导出同样检查；URL中uuid不是权限。供应商只见匿名结算引用，不返回consumer/user/IP/Prompt/完整Key/native credential。
- 财务凭证默认不收模型正文；evidence_ref指向脱敏/加密、访问审计的受控证据。source行字段只允许白名单，不能把全HTTP响应夹带敏感token入JSONB。
- 库按模块授予读/写role，审计append-only并外部留存；不依赖“管理员不乱改”保护posted。超级用户破坏不在应用防护保证内，须单独访问审计和备份。
- 分区/归档先保外键及永久业务唯一性。本稿首版不做按日期DROP财务分区，避免连唯一性和历史证据一起删掉；保留/脱敏/税务政策批准后单独设计归档。
- session/PKCE正文可按安全期限销毁，但相关stepup/audit/交易引用保留脱敏证明；清理不得cascade破坏未决责任。

## 9. FR 到数据、约束和验收映射

| FR | 数据/约束落实 | 必须验收 |
|---|---|---|
| FR-BILL-001 | quote不可变、gross恒等、payment双轴、多receipt异常现金 | 篡改/过期/迟到实收不丢单 |
| FR-BILL-002 | inbox事件唯一+receipt交易唯一、认证evidence | 不同event同tx只post一次，旧failed不回退 |
| FR-BILL-003 | credit_operations/native_operations+outbox永久key+原actor+TTL门禁 | 崩溃/5xx/TTL后unknown不盲add |
| FR-BILL-004 | lot守恒/资格+allocation与adjustment，bonus gate off | 来源缺口不默认为paid，不洗赠金 |
| FR-BILL-005 | source/economic key分层、verification/mirror、真实attempt可空缺口 | 不二扣、usage非收据、缺attempt不伪造 |
| FR-BILL-006 | amount/rate domain、raw lexeme、currency policy、量化/余差 | 超精度拒绝、无Number、nativefloat误差held |
| FR-BILL-007 | scan/cursor/snapshot/run/difference覆盖范围 | continuation不complete，总额相等不替逐笔 |
| FR-BILL-008 | barrier/refund lot reservation/subtract/refund attempts/dispute/adjustment | 先drain再回收再退钱、unknown不重退 |
| FR-SET-001 | immutable epoch+mapping世代+attribution真实资源 | stop/drain新epoch，晚到不归现owner |
| FR-SET-002 | paid base/扣除/net/ratio/weight、候选与eligible分轴 | total_cost不充收入，sum收益≤合格基数 |
| FR-SET-003 | batch水位、有效line全局唯一、statement冻结 | 周界一次、重跑不双结、未决不释 |
| FR-SET-004 | correction key+原单链，append-only | 已关账不改、已paid不假回款 |
| FR-SET-005 | 关联links/官方组/barrier、hold/release/risk | 自买自卖排除，七天不自动解除风险 |
| FR-SET-006 | 主体scope、匿名DTO、as_of/coverage | 页面/导出同权限，held不显示0保证 |
| FR-PAY-001 | destination/quote版本+step-up+supplier资格 | 旧quote不暗换收款人，TBD阻断真实付 |
| FR-PAY-002 | available→reserved原子post，idem+order唯一 | 并发不能双占，response丢失原单 |
| FR-PAY-003 | approval快照职责分离+outbox+send fence | 未审不发/本人不自审 |
| FR-PAY-004 | unresolved partial唯一、remote_effect、原merchant ref | unknown保占款，not_found不失败 |
| FR-PAY-005 | payout_results现金事实唯一、inbox冲突case | 乱序不能paid→failed+release |
| FR-PAY-006 | order锁+send_fence，cancel请求与终局分开 | send/cancel竞争无双效果，关闭账户不解冻 |

## 10. 静态检查与实现退出条件

本轮只做文件静态核对，没有连接PG、执行SQL或声称migration已通过。实现阶段至少执行以下**未来测试**：

1. domain拒绝13位小数/NaN/Infinity，金额校验先于写入；Decimal测试0.10+0.20精确0.30；禁止Number roundtrip。
2. journal借贷不平/同account币种不匹配/posted后追加line被拒绝；并发post同key只一凭证；全rollback不留半份projection；复用verification换business_key、换source mirror、换consumer或另建同economic key verification均不能多post或穿透借方主体。
3. 两笔提现争同available、同lot消费/退款争用；锁超时/40P01恢复保持唯一效果。
4. 乱序/重复usage、同row异digest、同request不同Key、原生扣款有而日志无：candidate/held，不合成receipt/attempt。
5. 原生加款后GetUser/MarkSucceeded失败；result_unknown保留原actor/key，TTL过期不发送，query unsupported进入manual_hold标记。
6. 已发布statement重复run、跨周边界、旧epoch迟到、退款/拒付后已paid历史保持；所有负向修正具原原因唯一键。
7. 不同主体所有详情/导出/队列payload篡改都拒绝；secret与Prompt不进入审计/queue。
8. schema解析、迁移回滚计划、PG17权限negative tests、真实原生/渠道契约和性能压测必须在后续获准环境完成；本稿的SQL只能作为评审输入。

### 10.1 需要 lead 统一本体的字段

- DTO consumer_id/resource_id/binding_epoch 与物理id映射；quote_id/version/digest/expires_at/destination_version的对外命名。
- source_row_key、economic_debit_key、native generation/gateway epoch用同一namespace；不能把binding_epoch当实例世代。
- source观察四态、BillingMirror四态、CreditOperation六态、processing_disposition、内部remote_effect与公开effect_state各自含义。
- policy类型词表、chart科目与source_type跨表引用注册表；record reference不可借任意UUID穿透权限。
- 项目统一错误码和job schema归[API契约](<06-api-and-adapter-contracts.md>)，本稿算法错误描述不是另造一套公开API。
- 所有币种、scale、分润/准备金/税费、等待期、最低提现/退款资格、周结归期与合规决定仍TBD；不能用SQL工程上限或审计默认关闭这些决策。
