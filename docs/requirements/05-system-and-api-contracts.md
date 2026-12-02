# 05 系统设计与 API 契约

- 版本：draft v0.2 · 待用户评审；状态：待评审、待实现、待契约测试。
- 本文是拟建系统要求，不是代码、部署结果或接口实测报告。所有 URI、方法名、事件字段均为 AnyGrok 建议契约，不能推定 Sub2API 已有同名能力。
- 基线：[总体方案 v0.1](<../01-product-and-architecture.md>)、[Sub2API 能力核验 v0.1](<../02-sub2api-feasibility-and-validation.md>)。源码能力结论沿用基线的固定提交和限制；变更目标版本后须重新验证。
- 范围：集成要求 IR-001～IR-012。质量和测试门禁见[质量与验收](<06-quality-and-acceptance.md>)。
- 功能编号由其他需求负责人定义。本文仅按身份 FR-ID-001～006、消费 FR-CONS-001～008、供给 FR-SUP-001～010、运营 FR-OPS-001～006、账务 FR-BILL-001～008、结算 FR-SET-001～006、收付 FR-PAY-001～006 的主题范围引用，不赋予其中任一具体编号新含义。逐项追踪矩阵由 lead 统一。
- “必须”表示评审通过后应满足的约束；“建议”不是已批准商业规则。费率、币种、服务地区、支付渠道、数据保留期和性能基线均不得由示例隐式决定。

## 1. 架构职责与信任边界

### IR-001 身份、资源与数据所有权命名空间

必须区分平台用户、消费主体、供应商、供给资源、内核下游 user、内核上游 account、API Key、逻辑请求、上游 attempt 和财务操作。不得因同一整数 ID、邮箱、昵称或展示名而关联两个系统对象。

- 平台身份以提供方稳定 subject 绑定；X 登录不意味着拥有 Grok 调用权，也不意味着通过供给审核。
- 内核映射键至少包含 environment、gateway_instance_id、gateway_epoch、object_type、external_id；反向唯一约束防重复归属。平台 ID 是不可变稳定字符串，禁止使用可编辑名称充当关联键。
- 正常进程重启保持 instance/epoch 不变；数据库重建、分叉恢复或重新导入可能重用外部 ID 时必须生成新 gateway_epoch（或新的不可重用实例 ID），旧世代映射保留。commit 是软件版本，不能替代数据世代。
- ownership_version_id 记录供给归属及生效区间；pricing_version_id、sharing_rule_version_id 记录请求时实际生效规则。历史绑定或规则变化不改变已发生交易的受益人。
- 消费者视图、供应商视图和管理视图使用独立投影。供应商只获得其资源的匿名计量、结算引用和收益，不获得客户身份、IP、Key 或请求正文。
- 企业消费主体是后续可扩展边界，不默认将企业资金与某位 X 登录个人永久等同。

主题关联：身份、消费、供给、账务；功能单项映射待统一。

### IR-002 技术栈与原生 Windows 开发边界

React + Vite、TS/JS 业务后端及 Sub2API 内核为用户确认方向；NestJS、PostgreSQL、Redis及具体异步/ORM框架仍是建议选型，须按 DEC-019 评审，不因下图出现就视为最终批准。

~~~text
React + Vite 官网 / Dashboard / 运营前端
               │ 受控业务 API
               ▼
NestJS + TypeScript（控制面/BFF，首版模块化单体）
  ├─ 身份、租户、供给流程、合同与风控
  ├─ 订单、资金账本、收益、结算、退款、提现
  ├─ PostgreSQL 业务库 + inbox/outbox
  └─ adapter + worker + Redis（缓存/队列，不是资金真相源）
               │ 最小权限的内部集成
               ▼
Sub2API（独立内核，固定版本）
  ├─ 下游用户/Key、上游凭证与调度
  ├─ 模型转发、计量、执行扣费
  └─ 内核数据库/缓存 → 获准 Grok 上游资源

客户应用 → 公开模型 API 边缘 → Sub2API 数据面
~~~

职责边界：

| 组件 | 必须承担 | 不应承担或隐式假定 |
|---|---|---|
| React + Vite | 展示授权流程、余额状态、调用明细、供应收益、错误和数据新鲜度 | 保存长期授权秘密、决定支付成功、在前端执行权限和金额权威计算 |
| NestJS 业务服务 | 用户/供给归属、策略、订单与账本、收益/结算/提现、租户投影和内部 adapter 编排 | 重复执行内核消费扣款、向用户透传管理令牌、充当任意内核接口代理 |
| Worker | 投递/摄取、回补、对账、受控结算任务、通知 | 假定消息恰好一次、遇到结果未知就创建新资金操作 |
| Sub2API | 唯一运行时消费扣款执行者、实际模型调度、凭证使用、计量证据 | 自动具备平台供应合同、法定支付/转售许可和完整供应商财务业务 |
| PostgreSQL | 事务、唯一约束、版本快照、不可变账本与可重放集成状态 | 让业务 ORM 直接写内核内部表以绕过接口 |
| Redis | 可重建缓存、排队、协调；实际正确性依赖持久化状态和事务约束 | 以一把可过期分布式锁替代账本唯一性和数据库事务 |

**开发约束**：仅允许宿主机原生 Windows 工具和原生进程，不得调用或启动本地 Docker、Docker Desktop、WSL、容器或其他虚拟化环境。依赖可使用经用户确认的原生数据库/Redis 服务、获准托管测试实例或模拟器；依赖未就绪时标为待验证，不得通过虚拟化绕过约束。本文不启动任何服务。所有新增项目产物位于 AnyGrok 工作目录，文档位于 docs。

Sub2API 的 Go 内核和原 Vue 运维 UI 不改称 TS/React；对外产品前端采用 React + Vite，业务服务采用 TS NestJS，原运维 UI 仅内网使用。

## 2. 内核集成与 adapter

### IR-003 能力声明、adapter 契约与不可用行为

adapter 是 AnyGrok 自己定义的稳定领域接口，不是 Sub2API 原生端点清单。每项能力需绑定 source commit、adapter version、认证路径、权限范围、验证状态和证据引用；状态至少为 verified_integration、source_only、requires_extension、unsupported、not_tested。源码存在不能直接标为集成验证通过。

| 拟定能力名 | 主要输入与返回 | 必须满足的语义 | 需验证或扩展 |
|---|---|---|---|
| getCapabilities / getHealth | 实例、契约版本 → 能力和服务状态 | 结构可版本化，未知状态不伪装健康 | 不把网络存活等同可正确计费 |
| ensureConsumer | 本地消费主体、operation_id → 稳定映射、开户状态 | 并发/重试不重复开户，超时可查询或核验 | 外部唯一引用、查回能力和必填身份字段 |
| getExecutionBalance | 映射 → decimal 金额、币种配置、observed_at、可信度 | 区分可执行余额与平台现金账；陈旧值不能当实时值 | 内核字段、冻结/在途扣款语义 |
| applyCredit / queryCreditOperation | 固定 credit_operation_id、金额和来源 → 状态/证据 | 同一业务键同一载荷，结果未知不重新加款 | 查询未必存在，详见 IR-009 |
| createConsumerKey / revokeConsumerKey | 消费主体、权限、稳定操作 ID → Key 引用/操作结果 | 仅对指定主体委托；明文仅按明确流程短暂返回 | 内核用户 JWT、SSO 或最小服务委托扩展，不能假定 admin key 可代建 |
| beginSupplyAuthorization | 当前用户、应用配置、授权会话 → 允许域名的授权 URL | 会话与用户绑定，短期有效；平台不收集密码/Cookie | 获准 OAuth client、scope、redirect 配置与上游条款 |
| completeSupplyAuthorization | 一次性会话、授权结果 → 资源引用和审核状态 | 校验身份与 PKCE/state；账号先隔离再可调度 | 默认 loopback 不等于 SaaS 回调；先原子不可调度/隔离池 |
| setSupplyPolicy / disableSupply | 资源、版本、操作 ID → 已确认/处理中 | 归属校验、CAS、撤销可观察且不再发新请求 | 内核调度缓存、在途语义、自用预留及关联账号排除 |
| refreshSupplyStatus / getCapacitySnapshot | 资源 → 健康/权益/容量来源/抓取时间 | 上游原始观测与本地估算分开，未知保留 unknown | 套餐与 included/prepaid/on-demand 区分，不能凭蓝标判量 |
| listNormalizedUsage / listSupplyUsage | 稳定 cursor、重叠时间窗 → 归一化记录、水位、覆盖范围 | 分页可恢复、ID 稳定、保留实际账号与计量证据 | 不能把只抓到最终成功行当完整 attempt 日志 |
| ingestBillingEvidence | 受信来源、事件 → inbox 接收结果 | 去重、金额校验、入账镜像与证据关联 | 原子计费事件/outbox 是否需最小扩展 |

生产调用遇到 unsupported、未批准的权限或不兼容契约时，必须返回 CAPABILITY_UNAVAILABLE 并停止相关流程；不得静默回退到收集密码/Cookie、冒用客户端、直接写内核库、放大管理员权限或按估算释放收益。

### IR-004 OAuth 与供给生命周期契约

- X 身份登录与 Grok 资源授权使用独立会话、state、PKCE、凭证作用域及回调配置。按提供方协议验证 issuer/audience/签名和 nonce（适用 OIDC 时）；不能把仅解码 JWT 当身份验证。
- state/授权会话绑定当前登录主体、应用配置、精确 redirect、预期用途、创建和过期时间；授权码单次消费。会话状态须支持多实例原子占用，不依赖单进程内存实现生产单次性。
- HTTPS 自动回调仅在获准登记后采用。正式支持的手工结果只解析白名单结构和 code/state，不跟随用户任意 URL、不请求 loopback/私网/链路本地地址、不泄露原 URL。
- 内核默认 client ID 和 loopback 回调仅是源码事实，不代表 AnyGrok 可使用该客户端或更换回调。**OAuth 客户端资格、后台委托使用与商业范围须由人类授权负责人确认并留证。**
- 完成授权不等于上线调度。资源须处于 verifying/pending_review 或隔离池，审核、范围检查和归属持久化完成后才激活。
- 同一上游稳定身份重复认领时冲突拦截；稳定身份无法核验时保持待审，不按邮箱字符串认领。
- 暂停/撤销返回 operation_id；只有内核停止新调度并确认缓存生效后才称“已停止”。上游撤权未确认时显示 revocation_pending，凭证不可继续调度。
- 在途请求的结束/中止规则须预先公示。解绑保留历史归属和账务证据。included quota 与额外现金不能可靠隔离时，必须拒绝或暂停该资源进入 included 供给池；加免责声明不能替代阻断。

## 3. AnyGrok 建议 API 目录

### IR-005 公共契约、权限、幂等和错误

以下路径全部是 **AnyGrok 拟定路由**，前缀 /api/v1 仅为设计示例；不是已实现接口，不是 Sub2API 真实路径或上游产品接口。最终 OpenAPI、动作状态机和 FR 单项映射须在实现前联合评审。模型数据面协议另按经验证的兼容能力发布，不在这里宣称已完整支持所有 /v1 接口。

权限代码：P=公开只读；U=登录用户；C=当前消费主体；SA=拥有已获准继续的供给申请/一次性授权会话；S=当前供给者且拥有目标资源；O=获授权运营；F=财务；R=风控；SV=受信服务身份；WH=已验签渠道。O/F/R 不等于系统超级权限，重要财务动作要求职责分离、step-up 和审计。

通用规则：

1. 写操作采用 Idempotency-Key，与 actor/tenant、方法、业务动作及规范化 payload digest 绑定；同键同载荷返回同一操作，同键不同载荷返回冲突，不重新执行。
2. 财务业务唯一性以永久业务 ID/账本约束维持，不能依赖短期响应缓存 TTL。回放需重新鉴权，不因缓存命中泄露他人结果。
3. PATCH/审批等并发修改使用版本号或 If-Match；旧版本返回冲突，不覆盖新政策。读请求不得产生充值、发款或重新发起授权等隐性副作用。
4. OAuth callback 使用一次性会话/state/code 的协议幂等，不要求提供方附带业务 Idempotency-Key。Webhook 使用渠道事件身份和验签机制，不能信任来方任选的普通幂等头。
5. 异步操作用 202 + operation_id + query/status 表示“已受理”，不是成功；结果未知不能伪装 failed、not_applied 或 paid。
6. 业务身份由可信会话和映射导出；body 中的 user_id/account_id 不得改变授权主体。跨租户对象可统一返回不泄露存在性的 404，内部保留审计原因。
7. 查询采用有界页大小、明确排序及 opaque cursor，返回 observed_at、as_of 或水位；前端显示同步中、未知和陈旧状态。
8. 金额和费率采用规范十进制字符串；币种仅引用已批准的 currency_config_id，金额精度与舍入按配置版本验证。时间输出 UTC RFC3339，epoch 毫秒字段显式命名，版本/ID 使用字符串。

| 建议方法/路径 | 权限与对象范围 | 幂等/并发 | 主要错误/待定状态 | 敏感字段要求 |
|---|---|---|---|---|
| GET /public/catalog；GET /public/status | P，仅获准公开能力 | 只读、ETag 可选 | CATALOG_UNAVAILABLE、陈旧标志 | 不含上游账号、容量秘密、内部故障详情 |
| POST /auth/x/sessions | 未登录浏览器会话，防滥用 | 会话创建键或限流后的单会话约束 | AUTH_CONFIG_UNAPPROVED、RATE_LIMITED | state/verifier 服务端保护；不返回 client secret |
| GET /auth/x/callback | 一次性授权会话 | state/code 单次消费 | AUTH_STATE_INVALID、AUTH_SESSION_EXPIRED | 不记录完整 query/code；回跳白名单 |
| GET /me；GET /me/provisioning | U，本人 | 只读 | PROVISIONING_PENDING、DEPENDENCY_UNAVAILABLE | 用户私密资料仅本人；不回显内核凭证 |
| POST /me/sessions/revoke | U，本人，敏感场景 step-up | I-Key，session 版本 | STEP_UP_REQUIRED、VERSION_CONFLICT | 不返回 session token |
| GET /consumer/balance | C，当前消费主体 | 只读、as_of | BALANCE_STALE、RECONCILIATION_PENDING | 金额、映射经投影，不含内核管理字段 |
| GET/POST /consumer/keys；POST /consumer/keys/{id}/revoke | C，拥有 Key；创建/撤销 step-up | 创建/撤销 I-Key；更新用版本 | CAPABILITY_UNAVAILABLE、KEY_POLICY_INVALID、OPERATION_PENDING | Key secret 仅明确创建流程短暂展示；日志永不记录 |
| GET /consumer/usage；POST /consumer/usage-exports | C，仅本人记录 | 查询只读；导出 I-Key | QUERY_LIMIT_EXCEEDED、EXPORT_PENDING | 导出授权与下载再次检查；默认无 Prompt/输出正文 |
| POST /payments/orders；GET /payments/orders/{id} | C，拥有订单 | 创建 I-Key；读取只读 | PAYMENT_CHANNEL_UNAPPROVED、ORDER_PENDING | 仅托管支付 URL/订单引用，不接收完整卡资料 |
| POST /payments/orders/{id}/refund-requests | C，拥有订单 | I-Key，退款来源/状态约束 | REFUND_NOT_ELIGIBLE、REFUND_REVIEW_REQUIRED | 支付引用脱敏；不得由用户指定收益钱包变现 |
| GET /credit-operations/{id} | C，仅对应消费主体；SV/F 按职责 | 纯查询，不触发 apply | CREDIT_RESULT_UNKNOWN、EVIDENCE_UNAVAILABLE | 不暴露渠道原始签名、内核管理响应 |
| POST /supply/applications；GET /supply/accounts | U/S，仅本人 | 创建 I-Key；列表只读 | SUPPLY_NOT_ELIGIBLE、REVIEW_PENDING | 供应身份资料分级访问 |
| POST /supply/authorizations；POST /supply/authorizations/{id}/complete | SA，当前主体拥有合格申请/会话，不要求预先拥有尚未建成的资源 | 发起 I-Key；完成会话单次性 | AUTH_NOT_APPROVED、RESOURCE_OWNERSHIP_CONFLICT | 不回显 token、授权码、完整敏感回传 URL |
| GET /supply/accounts/{id}/status；GET /supply/accounts/{id}/usage | S，仅自有资源 | 只读；数据来源及更新时间 | CAPACITY_UNKNOWN、STATUS_STALE | 仅匿名用量和本资源收益，不含买方身份/Key/IP |
| PATCH /supply/accounts/{id}/policy | S，仅自有资源 | I-Key + If-Match | VERSION_CONFLICT、POLICY_UNSUPPORTED | 共享范围不含凭证，不接受任意代理/上游 URL |
| POST /supply/accounts/{id}/pause；POST /supply/accounts/{id}/revoke | S，仅自有资源，step-up | I-Key，返回停止操作 ID | STOP_PENDING、REVOCATION_PENDING | 不把错误中的上游 token/地址 query 透出 |
| GET /earnings；GET /settlements；GET /settlements/{id} | S，仅自己的收益/结算 | 只读、结算版本 | EARNINGS_UNVERIFIED、SETTLEMENT_PENDING | 匿名结算引用，不返回买方信息 |
| POST /payout-accounts；POST /payouts；GET /payouts/{id} | S，受益人、地区与验证通过；写操作 step-up | I-Key，提现原子占款 | PAYOUT_NOT_APPROVED、INSUFFICIENT_AVAILABLE、PAYOUT_RESULT_UNKNOWN | 收款资料加密/脱敏；变更高风险验证 |
| POST /ops/supply/{id}/decisions | O/R 对应审核权限，不能审核自己的受益资源 | I-Key + version | FOUR_EYES_REQUIRED、VERSION_CONFLICT | 仅职责所需审核材料，不返回凭证明文 |
| POST /ops/settlements/preview；POST /ops/settlements/{id}/publish | F，发布双人复核 | I-Key + 锁定批次版本/证据水位 | EVIDENCE_GAP、APPROVAL_REQUIRED | 预览不是入账；导出金融信息受控 |
| POST /ops/payouts/{id}/decisions；POST /ops/reconciliation-cases/{id}/resolve | F/R 分权审批 | I-Key + version；禁止自行删账 | RESULT_STILL_UNKNOWN、APPROVAL_REQUIRED | 审计原因必填，不保存秘密至备注 |
| POST /webhooks/payments/{provider}；POST /webhooks/payouts/{provider} | WH，匹配配置的提供方/环境/收款主体 | 签名+事件业务唯一性 | WEBHOOK_INVALID、EVENT_CONFLICT | raw body 只在必要的受控验签/证据边界保存，日志脱敏 |
| POST /internal/gateway-events | SV，内网受信实例、最小授权 | inbox(source,event_id) 去重 | SCHEMA_UNSUPPORTED、EVENT_CONFLICT | 仅内部计量证据，禁止 Prompt、Key、token |
| GET /operations/{id} | U/SV，操作归属与职责检查 | 纯查询 | OPERATION_PENDING、RESULT_UNKNOWN | 返回领域化错误，不透传内核原文 |

#### Quote 签发、接受与责任链契约

- 建议 POST /financial-quotes 根据 purpose=top_up/payout、当前主体和收款资料版本签发；POST /financial-quotes/{id}/accept 完成明确确认。它们是候选接口，不是现有能力。
- 创建支付订单/提现时必须引用已接受且未过期的 quote_id、quote_version、quote_digest、destination_version（适用时）；金额、税费、币种、入额度由服务端冻结快照导出，不能由客户端覆盖。接受与建单可合为单一原子动作，但不得省略同一组校验。
- quote 与原订单唯一关联，接受不等于收款/占款/发款。资料或费用改变需新 quote 并重新确认，不修改旧快照。
- 已占款但尚未发送且 quote 失效：进入处理暂停；首版建议原子撤销发送权并证明不会发款后终止原申请/释放，再以新报价和用户确认建立新责任链。不得后台改原金额继续发送。
- 已可能发送或 result_unknown 时，quote 过期/资料修改均不得解占款；查询原交易至终局。迟到实收记录现金事实并进入异常认领或原路退款，不悄悄套用过期优惠。

目录中出现的模型、支付、Key 和供给能力只有通过 capability matrix 验证后才可对外开启；占位目录不构成接口兼容承诺。

统一错误信封建议：

~~~json
{
  "error": {
    "code": "CREDIT_RESULT_UNKNOWN",
    "message": "额度操作结果待核实，请查询原操作。",
    "request_id": "req_fixture_001",
    "operation_id": "credit_fixture_001",
    "effect_state": "unknown",
    "retry": "query_original_operation",
    "details": { "state": "result_unknown" }
  }
}
~~~

- HTTP 400/422：格式/领域校验失败；401：未认证；403：职责/资格不符；404：不存在或不可见；409：幂等载荷冲突、状态/版本冲突；429：限流；503：依赖或能力不可用。具体映射由 OpenAPI 冻结。
- effect_state 至少为 none、confirmed、unknown；retry 使用 never、same_operation、query_original_operation 等显式提示。普通网络超时不得自动推导“未产生效果”。
- 不返回堆栈、原始上游响应、token、完整支付资料、授权 URL query 或第三方个人信息。message 不承担状态机判断职责。

## 4. 外部通知与事件

### IR-006 Webhook 验签、来源绑定与重放防护

支付/出款通知只有在对应渠道获准使用后接入，不能靠浏览器成功跳转判定成功。

1. 验签前保留原始请求字节，按渠道正式协议验证签名、签名版本、key id 和必要的时间戳/nonce；算法和头名称不在需求稿中伪造。不能对重序列化 JSON 验签。只信配置的算法和密钥，不信来方任选算法。
2. 将通知绑定 provider、environment、merchant/payee 配置、order/payout reference，逐项验证金额、币种配置、渠道流水、状态迁移和受益人。签名有效也不等于业务字段匹配。
3. 如果渠道签名覆盖时间戳，按批准的时间偏差窗口验签；如果没有，不能发明“签名时间”证明新鲜度，改用持久化事件去重、业务唯一约束及必要的官方查询核实。
4. 同一来源事件重复投递应返回同一接收结果，不重复入账；同一 event_id 不同摘要必须隔离告警，不能覆盖。乱序事件按正式状态机处理，不以“最新收到”覆盖 paid 等事实。
5. inbox 与本地入账/状态迁移同事务成功后才确认接收；不能在持久化前返回成功。渠道要求快速确认时，先可靠写 inbox，再异步处理并标记 pending，不丢失待处理事件。
6. 网络结果未知时查询原渠道流水，不用相同目的新建另一笔出款；已确认拒付/撤回用关联调整表达，不抹掉历史付款。
7. IP allowlist 可作补充但不替代密码学验证；入口限流、大小限制、防恶意 JSON，重放存储故障时资金确认 fail-closed。
8. 密钥轮换重叠期须绑定 key id/有效期和渠道规则；测试旧签名、新签名、失效签名和多次通知。回调证据保留期限须由人类确认。

### IR-007 归一化用量事件、时间与未知值

这是 AnyGrok 内部拟定 schema，不是 Sub2API 已实现的事件格式。adapter 负责转换并验证证据覆盖，不能把不存在的原始字段填成零或编造稳定 ID。所有业务示例都是合成 fixture，不是实际费率、币种、上游模型或交易。

#### 4.1 字段约束

| 字段组 | 必须语义 |
|---|---|
| schema_version / event_type | 明确版本与用途；不支持的主版本隔离，不做宽松金融解析 |
| event_id / source_record_id | 来源事件与记录的稳定 ID；同一事件重放保持 event_id，不能每次摄取随机新建后绕过去重 |
| source.environment / gateway_instance_id / gateway_epoch / gateway_commit | 隔离环境、实例及数据重建世代；正常重启保持身份，重装/分叉数据用新 epoch；commit 不是 epoch |
| request_id / attempt_id / debit_operation_id / billing_item_id | 区分逻辑请求、实际上游尝试、扣费操作与最小合法经济明细；同 operation 的工具/分项费用可有不同 item。最小经济键=(来源环境,instance,epoch,operation,item)；缺 item 时必须验证 operation 已是最小粒度，否则暂停金融摄取 |
| consumer_account_id / api_key_ref / supply_account_id | 内部稳定引用，经映射验证；不能直接作为供应商前端 DTO |
| ownership_version_id / pricing_version_id / sharing_rule_version_id | 价格在 logical request 接受时冻结，所有权/授权/分享/分润规则在每次 attempt 接纳时冻结；事件引用原快照，不按异步事件写入时间取新规则。未知/歧义为 null、阻止自动结算 |
| occurred_at_utc / occurred_at_epoch_ms | UTC RFC3339 与 Unix epoch 毫秒一致；毫秒命名明确、类型为安全整数；不混入秒或本地时间 |
| observed_at_utc / ingested_at_utc | 上游观测时间与平台摄取时间分开；账务周期依约定事件时间，迟到不改成当前时间 |
| measurement.status / source / quantities | complete、partial、estimated、unknown、conflicting 与领域状态同名；来源 known 仅在覆盖完整且无冲突时映射 complete，冲突不得丢失。token 为非负整数字符串，未知为 null，已知零才写 "0" |
| financial.debit_status / debit_amount / currency_config_id | 已确认扣款独立于 token 完整度；金额必须为 decimal 字符串，未知金额为 null；币种配置必须存在且与原始证据一致 |
| evidence_refs / payload_digest / revision | 可追到原计费记录与受控证据；不可改原事件；补全或更正用新 event_id、revision 与 corrects_event_id/causation 引用 |
| eligibility.status / reasons | verified 或 held_pending_verification 等；计量、归属、规则、实付资金来源任一未知，不得自动变为可提现收益 |

#### 4.2 已知事件的合成样例

~~~json
{
  "schema_version": "anygrok.usage.v1",
  "event_type": "usage.accounted",
  "event_id": "evt_fixture_usage_001_r1",
  "source_record_id": "usage_fixture_001",
  "source": {
    "environment": "test",
    "gateway_instance_id": "gw_fixture_01",
    "gateway_epoch": "epoch_fixture_01",
    "gateway_commit": "pinned_commit_fixture",
    "adapter_version": "adapter_fixture_v1"
  },
  "request_id": "req_fixture_001",
  "attempt_id": "attempt_fixture_001_b",
  "debit_operation_id": "debit_fixture_001",
  "billing_item_id": "billing_item_fixture_001",
  "consumer_account_id": "consumer_fixture_01",
  "api_key_ref": "key_ref_fixture_01",
  "supply_account_id": "supply_fixture_b",
  "ownership_version_id": "owner_fixture_v3",
  "pricing_version_id": "pricing_fixture_v2",
  "sharing_rule_version_id": "sharing_fixture_v4",
  "model": {
    "requested": "model_fixture",
    "observed_upstream": "model_fixture",
    "source": "upstream_response"
  },
  "occurred_at_utc": "2026-12-01T20:30:00.000Z",
  "occurred_at_epoch_ms": 1796157000000,
  "observed_at_utc": "2026-12-01T20:30:01.000Z",
  "ingested_at_utc": "2026-12-01T20:30:02.000Z",
  "measurement": {
    "status": "complete",
    "source": "upstream_reported",
    "input_tokens": "1200",
    "output_tokens": "240",
    "cache_read_tokens": "0",
    "cache_write_tokens": "0",
    "unknown_reason": null
  },
  "financial": {
    "debit_status": "confirmed",
    "debit_amount": "0.01230000",
    "currency_config_id": "currency_config_fixture",
    "monetary_scale_version_id": "scale_fixture_v1",
    "funding_allocation_ref": "funding_fixture_001"
  },
  "eligibility": {
    "status": "verified",
    "reasons": []
  },
  "evidence_refs": ["gateway_debit_fixture_001", "usage_fixture_001"],
  "payload_digest": "sha256_fixture_digest",
  "revision": 1,
  "corrects_event_id": null
}
~~~

样例金额只是测试输入，不定义真实收费或分润；currency_config_fixture 是测试配置引用，不是币种选择。生产 payload_digest 必须为按冻结规范计算的真实摘要，不能使用示例字符串。规则版本仅引用真实快照，不在事件中用浮点展开费率。source 的推理计量来源与 financial 的扣款权威来源应分别验证；不能仅凭 event_type 字样相信已扣费。

#### 4.3 未知用量的替换片段

以下只展示相对同一信封结构的不同字段，不能单独作为完整事件发送：

~~~json
{
  "event_type": "usage.pending_verification",
  "measurement": {
    "status": "unknown",
    "source": "unavailable",
    "input_tokens": null,
    "output_tokens": null,
    "cache_read_tokens": null,
    "cache_write_tokens": null,
    "unknown_reason": "stream_ended_before_usage"
  },
  "financial": {
    "debit_status": "unknown",
    "debit_amount": null,
    "currency_config_id": "currency_config_fixture",
    "monetary_scale_version_id": "scale_fixture_v1",
    "funding_allocation_ref": null
  },
  "eligibility": {
    "status": "held_pending_verification",
    "reasons": ["usage_unknown", "debit_unconfirmed"]
  }
}
~~~

若扣款已确认但 token 不完整，应忠实表达这两个事实，不能再次扣款或把已扣款改零；是否可按其他计量方式结算须另有已批准规则，否则收益仍待核验。补全使用新事件与原事件关联，不修改历史 JSON。一个逻辑请求的多个 attempt 不能各复制完整客户扣款；运维探测、失败尝试与平台整响应缓存应单独标记来源及是否可分润。

### IR-008 Outbox、Inbox 与回补对账

- 平台本地事务必须同时提交订单/状态/账本变化与 outbox；发送网络请求不可能与远端数据库成为天然同一事务。worker 领取、发送、回执确认使用持久化操作 ID 和可恢复租约。
- 内核若缺少稳定扣费事件，应评估最小扩展，让扣费事实、usage 和内核 outbox 在其数据库事务内一致落地。不能仅在 HTTP 响应后另发一个可能丢失的金融通知。
- 消费者 inbox 唯一键至少为 source environment + source instance + gateway_epoch + event_id；保存 payload digest。去重、必要账本镜像和业务状态在同一平台事务提交；重复投递无新分录。同 ID 不同 payload 进隔离区。
- 传输去重与经济效果去重分开：即使更正/补全事件具有新 event_id，同一来源命名空间 + gateway_epoch + debit_operation_id + billing_item_id 的原消费镜像也只能入账一次；同 operation 的不同合法明细可分别入账并守恒，不能被 operation 级去重吞掉；补全只完善证据，不再核销客户预付或再生成一份收益。金额更正必须采用关联原交易的明确差额/冲正操作，并以独立业务唯一键防重。收益还需按原供给贡献与规则版本约束，不能换事件 ID 就重复结算。
- 采用至少一次投递 + 业务唯一约束 + 去重 + 对账补偿，不宣称端到端 exactly-once。不依赖消息队列 ack、Redis 锁或有限 TTL 单独保证资金不重复。
- 单聚合版本和因果关联明确；乱序时等待前置/查询核实，不按到达时间回退最终事实。不同来源时间排序不构成因果证明。
- 轮询备选必须有持久化 cursor、重叠时间窗、稳定 ID 去重、全页遍历、迟到回补和覆盖水位；不能只取第一页或仅用最大 observed_at 断言无缺口。
- 需保存 pending、retry_scheduled、quarantined/dead_letter、applied 等状态；重试有界、退避和告警，进入隔离不表示业务已安全完成。账务证据缺口阻止相关结算释放。
- 财务事件、归属/费率快照在内核清理原日志前归档；保留策略经法务/财务批准。对账发现差异只创建 case 和关联调整，禁止定时 set 余额掩平。

## 5. 资金操作和单一扣费权威

### IR-009 Credit operation 的查询和不确定效果

credit_operation_id 必须在平台持久化生成并永久关联原订单、消费主体、来源金额/币种、应加执行额度、payload digest 和对内核的稳定幂等键。建议状态：

~~~text
queued → submitting → applied
                  ↘ result_unknown → 查询/对账（操作，不是已成功）→ applied
                                                        ↘ definitively_not_applied
                                                        ↘ manual_hold（处理标记，继续保留未知效果）
任一状态 + 证据冲突 → conflict_quarantined
~~~

状态命名以[领域状态规范](<04-domain-and-state-machines.md>)的 CreditOperation 为准；API 的 operation_id 是引用，不另造一套业务状态。来源内核可有不同枚举，由 adapter 显式映射；manual_hold 是处理/风控标记，不能把未知效果变成失败。

- queryCreditOperation 是必须被 adapter 表达的**查询意图**，不证明锁定 Sub2API 已有可直接查回的端点。映射可来自权威操作记录、已验证的余额历史关联或受控最小扩展。
- 内核已成功但响应丢失时进入 result_unknown。查询不得再次触发 apply；查询不支持或没有充分证据时返回 evidence_unavailable/manual_hold，不能捏造 not_applied。
- 远端 not_found 只有在已证明查找范围完整、索引一致、原操作不在途时，才可能成为未应用证据；一般 404、超时或最终一致窗口都不足以证明未加款。
- 前后余额差不能单独证明这笔加款是否成功，因为可能同时消费、退款或有其他调整。必须查原操作的唯一引用和实际记账证据。
- 在验证了持久化幂等及其有效窗口后，有限自动重试仅复用原 operation_id、原 key、同一身份作用域和完全相同 payload。重试不重新生成 key、不更换 actor 绕过隔离；TTL 到期或协调器未启用时停止盲重试。
- 原订单已确认收款但额度结果不明时展示“到账核实中”，不能再次收款、重复加款或无证据直接退款；必要时受控冻结相关风险动作并交财务核验。
- Definitively_not_applied 也不授权任意创建新指令；恢复必须符合原业务 ID 唯一性、正式重放流程和审计，确认没有旧指令继续执行。
- 资金操作以永久业务约束防重复，即使幂等响应缓存已清理也不得产生第二笔同义入额度。

### IR-010 跨系统唯一扣费职责与财务事实

**Sub2API 是模型消费的唯一运行时扣款执行者。** AnyGrok 不能又在 BFF、Worker 或账本镜像中对同一调用二次扣减执行余额。前端展示不是另一个账本。

- AnyGrok 拥有支付订单、现金及预付负债账、消费凭证镜像、供应收益应付、结算、提现、退款/拒付及其审计责任；消费镜像只能来自核实过的内核扣费证据。
- 充值是预付资金，不立即成为收入或可提现供应收益。赠金、实付本金、补偿、收益和上游容量不同域；使用来源分配引用确保分润基数可核验。
- 运行时预占/并发预算应在实际执行扣款的内核边界完成并验证。业务后端的异步镜像不能替代内核实时约束。无法保证时不得把风险上限描述为“绝不超支”。
- 普通 add、subtraction、退款额度回收、人工调整与在途消费必须有一致的原子/冻结契约；不采用读取余额后 set 的覆盖式修复。
- 成功请求、失败重试、流式中断、客户端取消、上游已计费但回复丢失分别定义；一次逻辑服务扣款与多次上游 attempt 成本分开。同一实付分润基数不得重复分配。
- 比例、扣除范围、币种、舍入与收入总额/净额政策由有权人类批准并版本化；本文不设费率或币种。实际 provider cost、模型公开参考价和客户实际扣款不是同一个金额。
- 退款/拒付通过原交易关联冲正/调整，周结不改历史分录。提现占款原子化，结果未知保持占款，不解冻后新发第二笔。
- 控制面、数据面、支付面各有紧急关闭开关；暂停收益释放不能删掉已经发生的消费和供给债权债务。

## 6. 安全、部署与演进

### IR-011 密钥管理、部署隔离与最小权限

1. 开发、测试、预发和生产分离 OAuth client、数据库/Redis、Key、支付商户、Webhook secret、存储和内核实例命名空间。生产凭证和客户正文不复制到普通 QA。
2. X token、Grok token、下游 API Key、支付密钥、内核管理密钥和签名密钥分域存储、最小授权和轮换。秘密管理工具/KMS 或等效原生安全存储由部署方案选定，不硬编码、不进源码和构建产物。
3. React 构建期环境变量属于公开信息，禁止注入服务器秘密。浏览器会话用 HttpOnly、Secure cookie 和适当 SameSite；跨站 OAuth 与普通写请求各自满足 state/PKCE 或 CSRF 防护。
4. 上游长期凭证由内核/受控秘密边界托管，核实 JSONB 实际加密、解密角色、备份和日志路径；UI 掩码不等于静态加密。业务库尽量保存引用而非第二份明文副本。
5. 内核管理端口/UI、数据库和 Redis 不向公网开放；公开模型数据面、业务 API 和回调入口分别限流。服务身份按 adapter 能力授权，禁止给前端通用 admin token。
6. 业务库和内核库至少独立数据库/角色/迁移权限，不允许业务 ORM 直接改内核表。只读复制/CDC 仅在明确授权、schema 固定、访问审计和重放契约下作为备选。
7. 默认不保存 Prompt/输出，必要例外须有清晰授权、加密和最短保留策略。供给者在上游历史、文件、线程可见性必须人类实测确认；无法成立则不开放该供给模式或缩减数据承诺。
8. OAuth 客户端许可、商业池化/转售许可、支付/出款业务许可、服务地区/KYC/税务及上游隐私结论必须由人类责任人签认；自动测试、源码能力和“用户同意”不能替代。

### IR-012 集成策略、升级与兼容性门禁

实施优先级为：已证实的管理接口/正式认证 → 薄 adapter 的领域归一化 → 经批准的最小内核扩展 → 必要时受控只读复制/CDC。优先复用不等于盲信；不为“零修改内核”牺牲资金和权限正确性。

- 维护版本清单：Sub2API 仓库/commit、adapter、事件 schema、业务 API/OpenAPI、数据库迁移、签名协议、能力矩阵及许可证审查引用。
- 来源仅证实 user/account/usage/OAuth 相关结构时保持 source_only；“可运行、可授权、可正确计费、可合法经营”分别取证，不相互替代。
- 升级前在原生 Windows/获准隔离测试环境执行 consumer-driven contract tests、事件重放、金融不变量、OAuth/Key 委托和数据投影回归；使用模拟或授权测试服务，不运行本地虚拟化。
- schema 优先向后兼容的扩展；破坏性变化升级主版本。旧消费者不能默默忽略必需金融语义；不支持则隔离并停止受影响资金动作。未知枚举不得按成功状态兜底。
- 迁移采用可审查的 expand/contract 和备份恢复策略；版本滚动期间明确唯一写入者、outbox 兼容窗口与 worker 排空方式。数据库不兼容时不能靠回滚二进制冒充完整回退。
- 灰度不双发真实付费模型请求、不双扣、不双发款。影子验证只读观测、脱敏记录重放或测试流量，不能复制真实令牌到影子环境。
- 核心回归失败、证据覆盖缺口、幂等配置丢失、权限扩大、凭证泄露或法务/支付许可不明时阻止升级放量。生产变更需人类批准、影响范围、回退/前滚方案和审计。
- 新模型、媒体、地区、支付通道或供给套餐属于独立能力增量；不得借内核升级自动扩大已授权范围。最终 G0～G4 放行以质量文档为准。

## 7. 本文交付边界

实际定义集成要求共 12 条：IR-001、IR-002、IR-003、IR-004、IR-005、IR-006、IR-007、IR-008、IR-009、IR-010、IR-011、IR-012。建议 API 目录和事件样例用于实现/验收评审，未生成端点、服务、迁移或实际测试结果；仅新增本文与配套质量文档。
