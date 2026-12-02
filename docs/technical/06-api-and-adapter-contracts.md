# 06 平台 API 与原生 Adapter 契约

> draft v0.3 · 拟建平台设计，非已实现服务、非 Sub2API 原生 OpenAPI、非运行验收报告。固定 Native-first / HTTP-only / no-fork profile。**本次仅完成文档与机器工件静态检查；所有运行、授权、资金、调度与业务验收均 NOT_RUN。**

## 1. 权威、范围与交付

先读[技术基线](<00-stack-and-architecture.md>)、[原生源码契约](<01-native-sub2api-contracts.md>)、[身份与Key](<04-identity-keys-and-authorization.md>)、[需求API契约](<../requirements/05-system-and-api-contracts.md>)和[验收规范](<../requirements/06-quality-and-acceptance.md>)。旧需求中的内核最小扩展/CDC/原生outbox只是历史候选；当前禁止 fork、内核表读写、CDC、原生outbox依赖，不以缺口推动默认改核。

本章工件：

- [平台OpenAPI 3.1](<contracts/platform-openapi.json>)：**100 个方法/路径操作、91 个路径、56 个写操作、27 个202异步受理操作、121 个schema**。目录由同一工件逐项列在第6节，不另维护互相矛盾的URI。保留.example只是设计主机。
- [Native兼容矩阵](<contracts/native-compatibility.json>)：固定提交 f53641e53c8da5efd959595c1eac696bdc0a3a57，24项能力，仅 source_only / not_tested / blocked；没有 runtime verified。
- 原生事实以[01](<01-native-sub2api-contracts.md>)和[计费审计](<evidence/native-billing-audit.md>)为证据，本文的adapter方法名、JSON领域字段和内部事件不能当作原生同名能力。

跨章实施索引：[00架构](<00-stack-and-architecture.md>) · [01内核](<01-native-sub2api-contracts.md>) · [02仓库](<02-repository-and-modules.md>) · [03数据与账本](<03-data-model-and-ledgers.md>) · [04身份](<04-identity-keys-and-authorization.md>) · [05算法与Worker](<05-business-algorithms-and-workers.md>) · [06本章](<06-api-and-adapter-contracts.md>) · [07前端](<07-frontend-implementation.md>) · [08安全与测试](<08-security-observability-and-testing.md>) · [09部署升级](<09-deployment-upgrade-and-runbooks.md>) · [10追踪](<10-implementation-and-traceability.md>)。

## 2. 三类入口与单一消费扣款权威

| 入口 | 暴露与认证 | 绝不能做的事 |
|---|---|---|
| 平台控制面 /api/v1 | app origin，NestJS11 + Fastify5，平台HttpOnly opaque session | 返回native DTO/JWT/admin key；任意native URL/body代理；对模型调用二扣 |
| 平台运营控制面 /api/v1/ops | 独立ops origin + VPN/批准身份网关 + 独立session audience | 用户cookie冒充运营；经办复核同人；本人审批自身受益款项 |
| 模型数据面 | Caddy显式method/path白名单 → 私网native；模型/计费策略由原生已验证组与Key配置限制，native消费Key | /v1/*无差别放行；经BFF重计费；自动重发有副作用POST；流式断线跨账号续接 |
| native管理/登录/UI | 只对私网adapter/维护身份开放 | 公网登录/注册/兑换/Key CRUD/管理/UI/setup；不因backend_mode=false而放开端口 |
| 渠道通知 | provider正式raw-byte验签，非cookie/CSRF | 浏览器跳转或IP白名单代签名；持久化前ack；任意来方幂等头主导资金唯一性 |
| /internal/gateway-events | 私网+mTLS+服务Bearer，poller固定实例/epoch | 对外公开；称为native原子webhook；由一行usage直接posted消费/释放收益 |

OpenAPI不收录模型协议路径为平台控制面方法。精确原生数据面method/auth白名单由[01](<01-native-sub2api-contracts.md>)及[部署章](<09-deployment-upgrade-and-runbooks.md>)共同锁定；未审核路由默认拒绝，不猜测某个 /v1 接口已可用。Caddy不创建第二本余额账。

## 3. 认证、权限与请求处理顺序

### 3.1 OpenAPI安全方案不是OAuth角色scope

- cookieAuth：__Host-anygrok_session，Secure/HttpOnly/Path=/，无Domain，SameSite=Lax适配顶层OAuth回调；会话secret只在cookie，库保存哈希。
- opsCookieAuth：__Host-anygrok_ops_session，只在独立ops origin签发和验证；运营SSO正式提供方未选时入口保持关闭，不虚构接入协议。
- csrfToken：X-CSRF-Token。匿名登录会话也先GET /auth/browser-context取得绑定匿名cookie的token。所有cookie写同时验证精确Origin、token和session audience；SameSite不是独立充分防护。
- serviceBearer只用于内部工作负载，不用于浏览器session。/internal同时要求mTLS，不把native消费Key当平台访问凭据。
- x-permissions是平台AuthZGuard的职责需求，不是伪造OAuth security scopes。C/S/SA权限均叠加对象归属；SA在资源尚未建成时校验本人合格application/authorization。
- step-up通过X-Step-Up-Id关联服务端WebAuthn证据：actor、session、audience、action、target、受益人/金额或intent digest、TTL绑定。普通用户无法签运营challenge。初次登记缺高保证凭证必须批准bootstrap/recovery；不能X登录即自动升级财务身份。

### 3.2 Nest + Fastify处理管线

1. request id、大小/速率约束；按路由处理body；webhook只在有界raw-body边界验签。禁止全局JSON重序列化后验签。
2. Origin/CORS/Session/CSRF、职责和当前账号屏障校验；对象查找使用actor/tenant范围查询，不先查全局对象再信客户端owner。
3. Zod4 strict schema校验path/query/header/body，拒绝unknown字段和模型URL。金额、ID、版本不转Number。PATCH至少一个允许字段；错误只输出白名单field/reason_code。
4. step-up及If-Match、幂等查重；命中缓存仍重新检查当前角色、对象归属和秘密交付资格。
5. 本地事务完成唯一意图/业务单/必要占款/outbox，之后才202。不可先202再尝试保存。
6. serializer输出固定DTO，统一错误、脱敏审计；native原body、上游token、code、完整回传URL、Prompt均不能穿透。

同一消费者的Key、原生用户group变更与供给者迁池使用持久写屏障/lease；lease不创造远端幂等和发送安全。

## 4. 公共协议：幂等、CAS、分页和异步

### 4.1 平台幂等与native单次提交必须分开

- 普通平台写要求Idempotency-Key（16–128受限ASCII字符）。作用域含actor_user_id、subject_key/tenant、方法、规范化业务动作/路由、规范化schema验证后的payload digest；相同键异载荷409 IDEMPOTENCY_CONFLICT。
- JCS摘要里的金额已是规范decimal字符串；版本/币种/受益目标/quote hash都参与摘要。秘密码/code字段不进入普通幂等响应缓存。
- 平台永久业务唯一约束绑定订单、入额度、退款、结算行、提现、调整原因，不随响应缓存TTL失效。命中原键只是读回原业务意图和脱敏结果，不授权新远端发送。
- native默认observe_only=true、默认write TTL 86400秒须在正式配置改为strict并验证有效coordinator、actor/key/payload和存储；**strict和同key仍不能消除副作用→MarkSucceeded crash gap**。
- 首版native写自动single dispatch。发送前本地持久化may_have_sent；断网、timeout、5xx、worker崩溃或回执不明后只查原对象/原证据或manual_hold，不自动同key重POST，更不能TTL后换key重加。只有终局证明未应用、原发送链结束且批准恢复时，才走原责任链的显式恢复。
- 只读native GET在限次退避内可重试；401可单次refresh后重试安全GET，不能refresh后盲重放写。
- callback/state/code、WebAuthn验证、授权complete采用协议单次CAS；不要求提供方带普通Idempotency-Key。授权complete同session同结果返回已存operation，不再次交换code。
- Key秘密交付例外：第一次消费信封，重复返回409 SECRET_ALREADY_DELIVERED，不从幂等缓存重显secret。

### 4.2 并发/CAS

平台聚合revision允许数据库初始0并以非负十进制字符串输出，If-Match同样接受0；quote_version与binding_epoch仍要求正整数。读取可变聚合返回强ETag（例如 \"3\"，wire为双引号包围revision）。PATCH、已有对象审批、暂停/撤销等要求If-Match：缺失428 PRECONDITION_REQUIRED，旧版本412 VERSION_CONFLICT，领域状态冲突409 STATE_CONFLICT。quote accept还核对body的quote_version/hash；发布结算核对revision/evidence digest/watermark。

CAS只保护平台数据库，不声称native有If-Match。Adapter串行、写前快照、写后回读；out-of-band修改立即conflict_quarantined，不覆盖。供给命令同时携带resource_id路径与binding_epoch body，防重绑后旧命令作用于新归属。

### 4.3 分页与时间

平台列表使用opaque cursor + limit（1–100，默认20），固定created_at/id确定顺序（审计按occurred_at/id），游标签名绑定actor/tenant/filter/snapshot/sort。输出items、page.next_cursor、has_more、snapshot_at。Usage与收益额外返回coverage；next_cursor=null只表示已读完该投影，不代表native全部日志/attempt完整。

window_start/window_end必须同时给出，UTC RFC3339，采用[start,end)；默认窗口与最大跨度由批准query policy给出，不隐式取服务器本地时区。拒绝秒/毫秒混用、无offset时间和过大查询。导出冻结同筛选、列、时区与水位，并在下载时再次鉴权；CSV防公式注入，URL不是绕权Bearer。

native usage实际使用page/page_size + date/timezone/sort的LIMIT/OFFSET。平台cursor是本地ScanRun/投影分页，不发明native cursor/id>watermark参数。重叠窗、全页、成熟日复扫、迟到/清理缺口须明确记录；source页读完不证明未写入日志不存在。

### 4.4 202和无副作用查询

202返回Accepted{operation}，Location为 /api/v1/operations/{id} 或 /api/v1/ops/operations/{id}，Retry-After仅建议查询间隔。operation_id是平台持久引用，不等于远端原子操作流水。GET operation/credit-operations只查已存状态、回执与case，不触发apply、不发新款、不授权refresh后重写。创建payout在202前已经原子占款；受理不等于渠道已付款。

## 5. DTO与持久/原生字段映射

所有公有对象ID为平台UUID；原生int64一律作为text。UUID由Node24生成，不能把数据库int、昵称、X handle当跨系统ID。对外revision/金额/计量整数为字符串。

| 平台DTO | 平台持久映射/原生输入 | 约束 |
|---|---|---|
| consumer_id | consumer_accounts.id；native user映射经ExternalRef | body不允许改变当前消费主体；主体由session导出 |
| key_ref_id | api_key_refs.id → namespace+native APIKey ID | native /keys subject用该consumer内部user JWT，禁止admin伪装 |
| resource_id | supply_resources.id → namespace+native account ID | 对外不用account_id混淆下游user；供应商看不到买方ID |
| binding_epoch | binding_epochs.epoch，bigint→规范正整数字符串 | 是资源归属绑定序号，不是实例重建世代；新owner/规则需stop/drain/新epoch |
| gateway_instance_id | integration_instances.instance_key稳定引用 | environment+instance+generation与原生object/id组合唯一 |
| gateway_epoch | integration_instances.generation→稳定字符串，含instance上下文 | 正常重启不变；重建/分叉更新；软件commit不是epoch |
| quote_id / quote_version | financial_quotes.id / version→字符串 | 接受/建单均核版本；quote与订单唯一链接 |
| quote_digest | financial_quotes.payload_digest，库digest256裸64位小写hex；入站校验后显式strip sha256:，出站显式add sha256: | 摘要包含冻结主体/terms/有效期，不能客户端覆盖 |
| destination_version | financial_quotes.destination_version_id → payout_destination_versions.id，不可变UUID | 不是物理version序号；收款修改生成新行，不改旧单 |
| Money.amount | decimal.js + SQL numeric，API decimal字符串 | 正负/scale按用途批准；支付/提现>0；unknown=null不造零 |
| Money.currency_config_id / monetary_scale_version_id | 首版均引用同一不可变currency_policies.id（其id关联policy_versions.id），scale包含于该政策 | 服务端验证两ID与当前quote/账务policy一致；不编造不存在的scale-version表。未来拆分需migration+新契约 |
| source_cost / raw_amount_lexeme | native usage.actual_cost number原始lexeme | source金额不等于原子receipt，不等于posted或供应应付 |
| execution debit candidate | Quantize8(native ActualCost) | 量化事实来自源码；读取raw数不能证明提交，绝不能二扣 |
| pricing/ownership/sharing version | 冻结历史快照 | logical request价格与attempt归属冻结时点不同；缺证据=null+held，不拿摄取时当前owner补 |

原生body字段只在adapter内映射：内部login email/password、role=user/balance=0/allowed_groups；Key access_profile→显式standard group/已核字段；供给token→固定commit凭证结构；balance add/subtract→number token（不是字符串）。前端不传native user_id/group_id/proxy_id/base_url/custom_key/credentials。无支持字段立即拒绝，不悄悄忽略Key模型限制或分享政策。

### 5.1 金额边界与无损JSON

平台schema只用非指数decimal字符串，规范化去非必要尾零，禁止+、NaN/Infinity、负零、非法scale。Money还要求currency_config_id和monetary_scale_version_id；不选真实币种、分成、舍入或换算政策。首版赠金/混合资金来源off，不支持后端默认赠额度。

native float64必须用lossless-json4保存原始number lexeme及受控原响应证据，Decimal处理，不先JSON.parse→Number再转字符串。出站native number须用验证过的无损序列化/有限数字词法生成；金额不是通过Number转回。**这不能修复native内部float64已经产生的误差。** 原生执行量化8位、日志/源存储精度和平台posted精度分开核验；half-away-from-zero、边界、round-trip、overflow及合法负余额均需API-NC-07。未批准scale或无法证明精度时held，不补零、不自动平差。

## 6. 完整平台控制面Endpoint目录

以下所有路径均相对平台server的 /api/v1，不是native route。输入/输出名对应[OpenAPI schemas](<contracts/platform-openapi.json>)；每个方法都有具体requestBody、responses content、path parameter required:true、security与x-permissions。PUT原生更新映射由adapter做，不能反推平台PATCH等于原生PATCH。表中未单列的错误统一适用第11节；敏感动作附加本节后的领域门禁。

### 6.1 身份、会话与本人资料

| 方法与平台相对路径 | 输入 → 成功响应 | 授权（x-permissions） | 写语义 / 并发 |
|---|---|---|---|
| `GET /auth/browser-context` | — → 200 BrowserContext | P/匿名CSRF | 纯读 |
| `POST /auth/x/sessions` | LoginStart → 201 LoginSession | P/匿名CSRF | required_header |
| `GET /auth/x/callback` | — → 303 站内303回跳 | callback protocol | callback state/code单次 |
| `POST /auth/logout` | Reason → 200 Empty | session:revoke | required_header |
| `GET /me` | — → 200 UserView | self:read | 纯读 |
| `PATCH /me` | ProfilePatch → 200 UserView | self:profile.write | required_header；If-Match |
| `GET /me/provisioning` | — → 200 Provisioning | self:read | 纯读 |
| `GET /me/sessions` | — → 200 SessionsPage | session:read | 纯读；cursor/limit |
| `POST /me/sessions/revoke` | SessionRevoke → 200 Empty | session:revoke | required_header；step-up |
| `POST /me/step-up/options` | StepUpOptionsRequest → 200 WebAuthnOptions | stepup:begin | required_header |
| `POST /me/step-up/verify` | WebAuthnAssertion → 200 StepUpReceipt | stepup:verify | protocol_single_use |
| `POST /me/authenticators/registration-options` | EnrollmentStart → 200 WebAuthnOptions | authenticator:enroll | required_header |
| `POST /me/authenticators/complete` | WebAuthnRegistration → 200 Empty | authenticator:enroll | protocol_single_use |
| `POST /me/recovery-requests` | RecoveryRequest → 201 SupportTicket | recovery:request | required_header |
| `GET /me/agreements` | — → 200 AgreementsPage | self:read | 纯读；cursor/limit |
| `GET /me/notification-preferences` | — → 200 NotificationPreferences | self:read | 纯读 |
| `PATCH /me/notification-preferences` | NotificationPatch → 200 NotificationPreferences | self:profile.write | required_header；If-Match |

### 6.2 消费、目录、余额、Key与导出

| 方法与平台相对路径 | 输入 → 成功响应 | 授权（x-permissions） | 写语义 / 并发 |
|---|---|---|---|
| `GET /public/catalog` | — → 200 Catalog | P/匿名CSRF | 纯读 |
| `GET /public/status` | — → 200 PublicStatus | P/匿名CSRF | 纯读 |
| `GET /consumer/catalog` | — → 200 Catalog | consumer:read | 纯读 |
| `GET /consumer/balance` | — → 200 Balance | consumer:read | 纯读 |
| `GET /consumer/keys` | — → 200 KeysPage | key:read | 纯读；cursor/limit |
| `POST /consumer/keys` | KeyCreate → 202 Accepted | key:create | required_header；step-up |
| `GET /consumer/keys/{id}` | — → 200 KeyRef | key:read | 纯读 |
| `PATCH /consumer/keys/{id}` | KeyPatch → 202 Accepted | key:update | required_header；If-Match；step-up |
| `POST /consumer/keys/{id}/revoke` | Reason → 202 Accepted | key:revoke | required_header；If-Match；step-up |
| `POST /consumer/keys/{id}/rotate` | KeyRotate → 202 Accepted | key:rotate | required_header；If-Match；step-up |
| `POST /consumer/keys/{id}/secret-delivery` | Reason → 200 SecretDelivery | key:secret.deliver | single_delivery_no_secret_response_replay；step-up |
| `GET /consumer/usage` | — → 200 UsagePage | usage:read | 纯读；cursor/limit |
| `GET /consumer/usage-summary` | — → 200 UsageSummary | usage:read | 纯读 |
| `POST /consumer/usage-exports` | ExportRequest → 202 Accepted | usage:export | required_header |
| `GET /exports/{id}` | — → 200 Export | export:read | 纯读 |
| `GET /exports/{id}/content` | — → 200 raw provider body | export:download | 纯读 |

### 6.3 报价、收款、退款和额度操作

| 方法与平台相对路径 | 输入 → 成功响应 | 授权（x-permissions） | 写语义 / 并发 |
|---|---|---|---|
| `POST /financial-quotes` | QuoteRequest → 201 Quote | quote:create | required_header |
| `POST /financial-quotes/{id}/accept` | QuoteAccept → 200 Quote | quote:accept | required_header；If-Match；step-up |
| `POST /payments/orders` | QuoteReference → 202 Accepted | payment:create | required_header；step-up |
| `GET /payments/orders/{id}` | — → 200 PaymentOrder | payment:read | 纯读 |
| `POST /payments/orders/{id}/refund-requests` | RefundRequest → 201 Refund | refund:create | required_header；If-Match；step-up |
| `GET /refunds/{id}` | — → 200 Refund | refund:read | 纯读 |
| `GET /credit-operations/{id}` | — → 200 CreditOperation | credit:read | 纯读 |

### 6.4 供给申请、授权、资源和匿名用量

| 方法与平台相对路径 | 输入 → 成功响应 | 授权（x-permissions） | 写语义 / 并发 |
|---|---|---|---|
| `POST /supply/applications` | SupplyApplicationCreate → 201 SupplyApplication | supply:apply | required_header |
| `GET /supply/applications/{id}` | — → 200 SupplyApplication | supply:read | 纯读 |
| `POST /supply/authorizations` | SupplyAuthorizationCreate → 201 SupplyAuthorization | supply:authorization.begin | required_header；step-up |
| `GET /supply/authorizations/{id}` | — → 200 SupplyAuthorization | supply:authorization.read | 纯读 |
| `POST /supply/authorizations/{id}/complete` | SupplyAuthorizationComplete → 202 Accepted | supply:authorization.complete | protocol_single_use；step-up |
| `GET /supply/accounts` | — → 200 SuppliesPage | supply:read | 纯读；cursor/limit |
| `GET /supply/accounts/{id}/status` | — → 200 SupplyStatus | supply:read | 纯读 |
| `GET /supply/accounts/{id}/usage` | — → 200 SupplyUsagePage | supply:usage.read | 纯读；cursor/limit |
| `PATCH /supply/accounts/{id}/policy` | SupplyPolicyPatch → 202 Accepted | supply:policy.write | required_header；If-Match；step-up |
| `POST /supply/accounts/{id}/pause` | SupplyAction → 202 Accepted | supply:pause | required_header；If-Match；step-up |
| `POST /supply/accounts/{id}/resume` | SupplyAction → 202 Accepted | supply:resume | required_header；If-Match；step-up |
| `POST /supply/accounts/{id}/revoke` | SupplyAction → 202 Accepted | supply:revoke | required_header；If-Match；step-up |

### 6.5 收益、结算和出款

| 方法与平台相对路径 | 输入 → 成功响应 | 授权（x-permissions） | 写语义 / 并发 |
|---|---|---|---|
| `GET /earnings` | — → 200 Earnings | earnings:read | 纯读 |
| `GET /settlements` | — → 200 SettlementsPage | settlement:read | 纯读；cursor/limit |
| `GET /settlements/{id}` | — → 200 Settlement | settlement:read | 纯读 |
| `GET /settlements/{id}/lines` | — → 200 SettlementLinesPage | settlement:read | 纯读；cursor/limit |
| `POST /settlements/{id}/exports` | ExportRequest → 202 Accepted | settlement:export | required_header |
| `GET /payout-accounts` | — → 200 PayoutAccountsPage | payout-account:read | 纯读；cursor/limit |
| `POST /payout-accounts` | PayoutAccountCreate → 201 PayoutAccount | payout-account:write | required_header；step-up |
| `PATCH /payout-accounts/{id}` | PayoutAccountCreate → 200 PayoutAccount | payout-account:write | required_header；If-Match；step-up |
| `POST /payout-accounts/{id}/disable` | Reason → 200 PayoutAccount | payout-account:write | required_header；If-Match；step-up |
| `GET /payouts` | — → 200 PayoutsPage | payout:read | 纯读；cursor/limit |
| `POST /payouts` | QuoteReference → 202 Accepted | payout:create | required_header；step-up |
| `GET /payouts/{id}` | — → 200 Payout | payout:read | 纯读 |
| `POST /payouts/{id}/cancel` | Reason → 202 Accepted | payout:cancel | required_header；If-Match；step-up |

### 6.6 工单与操作查询

| 方法与平台相对路径 | 输入 → 成功响应 | 授权（x-permissions） | 写语义 / 并发 |
|---|---|---|---|
| `GET /support/tickets` | — → 200 SupportPage | support:read | 纯读；cursor/limit |
| `POST /support/tickets` | SupportCreate → 201 SupportTicket | support:create | required_header |
| `GET /support/tickets/{id}` | — → 200 SupportTicket | support:read | 纯读 |
| `POST /support/tickets/{id}/messages` | SupportMessageCreate → 201 SupportMessage | support:write | required_header；If-Match |
| `GET /operations/{id}` | — → 200 Operation | operation:read | 纯读 |

### 6.7 运营职责、风控、配置、审计

| 方法与平台相对路径 | 输入 → 成功响应 | 授权（x-permissions） | 写语义 / 并发 |
|---|---|---|---|
| `GET /ops/supply` | — → 200 QueuePage | supply:review | 纯读；cursor/limit |
| `POST /ops/supply/{id}/decisions` | SupplyDecision → 202 Accepted | supply:review | required_header；If-Match；step-up |
| `GET /ops/payouts` | — → 200 PayoutsPage | payout:review | 纯读；cursor/limit |
| `POST /ops/payouts/{id}/decisions` | Decision → 202 Accepted | payout:review | required_header；If-Match；step-up |
| `GET /ops/refunds` | — → 200 RefundsPage | refund:review | 纯读；cursor/limit |
| `POST /ops/refunds/{id}/decisions` | Decision → 202 Accepted | refund:review | required_header；If-Match；step-up |
| `POST /ops/settlements/preview` | SettlementPreviewRequest → 202 Accepted | settlement:prepare | required_header |
| `GET /ops/settlements/{id}` | — → 200 Settlement | settlement:review | 纯读 |
| `POST /ops/settlements/{id}/publish` | SettlementPublish → 202 Accepted | settlement:publish | required_header；If-Match；step-up |
| `POST /ops/reserve-holds/{id}/release` | ActionWithEvidence → 202 Accepted | reserve:release | required_header；If-Match；step-up |
| `GET /ops/reconciliation-cases` | — → 200 CasesPage | reconciliation:read | 纯读；cursor/limit |
| `POST /ops/reconciliation-cases/{id}/resolve` | ReconciliationResolution → 202 Accepted | reconciliation:resolve | required_header；If-Match；step-up |
| `GET /ops/risk/cases` | — → 200 RisksPage | risk:read | 纯读；cursor/limit |
| `POST /ops/risk/cases` | RiskCaseCreate → 201 RiskCase | risk:create | required_header |
| `POST /ops/risk/cases/{id}/decisions` | Decision → 202 Accepted | risk:decide | required_header；If-Match；step-up |
| `GET /ops/config/versions` | — → 200 ConfigsPage | config:read | 纯读；cursor/limit |
| `POST /ops/config/versions` | ConfigDraft → 201 ConfigVersion | config:prepare | required_header |
| `POST /ops/config/versions/{id}/decisions` | Decision → 200 ConfigVersion | config:approve | required_header；If-Match；step-up |
| `POST /ops/config/versions/{id}/activate` | ConfigActivate → 202 Accepted | config:activate | required_header；If-Match；step-up |
| `GET /ops/audit` | — → 200 AuditPage | audit:read | 纯读；cursor/limit |
| `POST /ops/audit/exports` | ExportRequest → 202 Accepted | audit:export | required_header；step-up |
| `POST /ops/emergency-controls` | EmergencyControl → 202 Accepted | incident:control | required_header；step-up |
| `GET /ops/operations/{id}` | — → 200 Operation | operation:review | 纯读 |
| `POST /ops/support/tickets/{id}/escalate` | ActionWithEvidence → 202 Accepted | support:escalate | required_header；If-Match |
| `POST /ops/adjustments` | AdjustmentCreate → 201 Adjustment | adjustment:prepare | required_header；step-up |
| `POST /ops/adjustments/{id}/decisions` | Decision → 200 Adjustment | adjustment:approve | required_header；If-Match；step-up |
| `POST /ops/adjustments/{id}/post` | ActionWithEvidence → 202 Accepted | adjustment:post | required_header；If-Match；step-up |

### 6.8 渠道通知与内部摄取

| 方法与平台相对路径 | 输入 → 成功响应 | 授权（x-permissions） | 写语义 / 并发 |
|---|---|---|---|
| `POST /webhooks/payments/{provider}` | raw provider body → 200 WebhookReceipt | WH：正式验签 | provider_event_identity |
| `POST /webhooks/payouts/{provider}` | raw provider body → 200 WebhookReceipt | WH：正式验签 | provider_event_identity |
| `POST /internal/gateway-events` | InternalUsageObservation → 200 IngestReceipt | usage-observation:ingest | event_namespace_and_digest |

目录中 /ops 方法一律独立ops origin；同名聚合的只读查询可由职责授权服务投影复用，不允许运营绕过owner filter用普通用户身份查询。导出下载的200 content为text/csv或application/x-ndjson，OAuth回调303为text/plain/Location，不把二者当JSON成功体。

## 7. 主要写路径的精确领域守卫

| 流程 | request/response的必要含义 | 状态/错误及证据 |
|---|---|---|
| X登录/开户 | return_to仅站内；callback state/code/匿名绑定/PKCE单次；session成功后消费开户可继续pending | 未批准配置503；state错400；开户unknown不重复create，/me/provisioning可读原意图；FR-ID-001/002 |
| Key create/update/revoke/rotate | KeyCreate{name,policy}，policy含access_profile_id/期限/批准预算/IP；202→KeyRef+单次secret交付 | consumer ready/stepup/组隔离；unsupported模型约束拒绝；丢回执不无限建；CAPABILITY_UNAVAILABLE/KEY_POLICY_INVALID/SECRET_ALREADY_DELIVERED；FR-CONS-002~005 |
| Quote | purpose=top_up/payout；签发冻结gross/fee/tax/net/credit/渠道/受益人/资料版本/条款/expiry；accept传quote_version、quote_digest、destination_version(适用)、legal terms | 必须当前主体、未过期、If-Match、hash/目标一致；QUOTE_EXPIRED、QUOTE_DIGEST_MISMATCH、DESTINATION_VERSION_MISMATCH；接受不是收付款；FR-BILL-001/006、FR-PAY-001 |
| 建充值单 | 只传已accept的QuoteReference，不另传金额；202后operation指向PaymentOrder | receipt与fulfillment两轴；可信支付确认同事务现金/预付/credit意图；不因浏览器成功加额度；FR-BILL-002/003 |
| Credit | 客户无公开apply接口；GET仅平台CreditOperation投影 | single-dispatch，超时/5xx=result_unknown+manual_hold；不伪造native原单查询、不按history缺失/余额差重加；FR-BILL-003/007 |
| Refund | 原订单下RefundRequest{requested_amount,reason_code}；不收任意目的账户 | 来源可退、执行额度安全回收/冻结及在途边界核验；无安全机制blocked，不靠read→set；unknown保持原引用与预留；FR-BILL-008 |
| Supply申请/授权 | application同意版本；authorization建立由SA资格而非预先resource；complete仅code/state/callback_config | 正式client/许可/隐私/paid隔离；code不进普通队列。无ungrouped不可达证明时绑定blocked，根本不先建生产可调度account；FR-SUP-001~003 |
| Supply policy/pause/resume/revoke | resource路径 + binding_epoch + If-Match；状态多轴；202查询操作 | 不支持自用精确保留/窗口返回POLICY_UNSUPPORTED。pause_requested不等paused；revoking不等上游grant已撤销。恢复重开全部门禁；FR-SUP-004~008 |
| 供给运营decision | 只允许当下状态对应approve/reject/request_changes/suspend/resume，证据/复核必需 | 不能本人审核受益资源；approve后也等enable回读；risk/health不是同轴；FOUR_EYES_REQUIRED；FR-SUP-005、FR-OPS-002 |
| 结算preview/publish | 预览冻结UTC边界、时区配置、规则、水位；publish锁revision/hash/watermark+approval | preview不入账，缺逐笔扣款/归属/实付来源=EVIDENCE_GAP，不能force；closed不等全部available；FR-SET-001~006 |
| payout account | 托管setup ref + beneficiary verification；不接完整银行/卡秘密 | destination_version为新不可变UUID，stepup和批准生效期；历史quote/payout不跟新资料改；FR-PAY-001/003/005 |
| payout create/decision/cancel | 从已接受quote取得gross/fee/net/目标；202前available→reserved原子占款 | 非本人受益审批；unknown/cancel_requested保占款，取消先撤发送权/证明不会付才释放；paid乱序失败不回退；FR-PAY-002~006 |
| risk/config/audit/support | 风险屏障、配置草案→审批→维护窗生效、不可变审计；工单引用逐项归属 | 不产生任意原生调用/删账/改受益人；配置缺强类型policy或人类批准不生效；工单纯文本不含secret；FR-OPS-001~006 |

报价超时：未发送且能原子撤销发送权后才可终止旧责任链/释放并重新quote确认；可能已发送/unknown绝不因expiry/账户修改解占款。过期迟到实收记录现金事实进exception，不能丢单或悄用旧优惠。经办与复核相同、批准后payload/水位发生变化均重新审，不以已有approval覆盖新hash。

## 8. Native Adapter接口与认证职责

下列是平台TS领域interface，非native SDK/端点事实。实现属于Nest模块后端/worker，前端只能用平台DTO。

~~~ts
type CapabilityStatus = 'source_only' | 'not_tested' | 'blocked';
type RemoteEffect = 'not_sent' | 'may_have_sent' | 'verified';
type PublicEffect = 'none' | 'confirmed' | 'unknown';
type CreditState = 'queued' | 'submitting' | 'applied' | 'result_unknown'
  | 'definitively_not_applied' | 'conflict_quarantined';
type QueryIntentResult<T> =
  | { kind: 'original_evidence'; evidence: T }
  | { kind: 'unsupported'; reason: string }
  | { kind: 'unresolved'; reason: string };
interface NativeSub2ApiAdapter {
  getCapabilities(): Promise<CapabilityManifest>;
  ensureConsumer(intent: PersistedProvisionIntent): Promise<NativeWriteObservation>;
  getExecutionBalance(ref: ExternalRef): Promise<BalanceObservation>;
  createConsumerKey(intent: PersistedKeyIntent): Promise<NativeWriteObservation>;
  updateConsumerKey(intent: PersistedKeyIntent): Promise<NativeWriteObservation>;
  revokeConsumerKey(intent: PersistedKeyIntent): Promise<NativeWriteObservation>;
  applyCredit(intent: PersistedCreditIntent): Promise<NativeWriteObservation>;
  queryCreditOperation(intent: OriginalCreditQueryIntent): Promise<QueryIntentResult<Receipt>>;
  beginSupplyAuthorization(intent: ApprovedAuthorizationIntent): Promise<AuthorizationLink>;
  completeSupplyAuthorization(intent: SingleUseAuthorizationIntent): Promise<NativeWriteObservation>;
  setSupplyPolicy(intent: VersionedSupplyIntent): Promise<NativeWriteObservation>;
  disableSupply(intent: VersionedSupplyIntent): Promise<NativeWriteObservation>;
  getCapacitySnapshot(ref: ExternalRef): Promise<CapacityObservation>;
  listUsagePage(scan: NativeOffsetPage): Promise<NativeUsagePage>;
}
~~~

Persisted*意图必须由平台事务生成，包含原operation、目标映射、actor/credential version、固定native payload/摘要及发送栅栏；adapter拒绝临时拼的任意URL/body。QueryIntentResult不是一个虚构native查询接口：锁定原生未建立按原Idempotency-Key查询receipt的HTTP能力，故通常unsupported/unresolved，仍保留经济unknown。

| 内部通路 | 原生认证/精确能力来源 | 平台外加安全边界 |
|---|---|---|
| usage/余额只读worker | users.read / usage.read / 必要balance.read等，精确catalog见01 | 私网、固定GET、source投影白名单，不持全权 |
| credit worker | 独立users.balance.write/read scoped key | 原订单授权、单writer、permanent unique、single dispatch、unknown人工核验 |
| provisioning/Grok/部分组变更worker | restricted catalog不含users create/update或Grok；专用full_access native key | 独立进程/队列/秘密域，固定origin+path+method+schema egress白名单、审批与审计；不是前端或BFF任意proxy |
| Key worker | 为每consumer生成内部native凭据→正式login/refresh→native userJWT调用 /api/v1/keys | native backend_mode=false，UI/登录仍网络隐藏；JWT不跨consumer/epoch/credential version共享；不自签JWT |

full_access是真实高权限残余风险，egress控制不改名为原生细粒度scope。正式部署captcha/2FA/SSO阻断托管机器登录且无法合规满足时native_user_delegation不可用，Key功能关闭，不绕认证。原生普通Key create存在wrapper与永久平台业务唯一不是同一事。

## 9. 轮询观测、经济候选与收入门禁

### 9.1 四种身份不能混合

1. transport_source：environment/instance/gateway_epoch/object_type=usage_log/external row.id，唯一保留原source行及摘要；同ID异摘要隔离。
2. economic_candidate：(source namespace, request_id, api_key_id)只是当前native去重语义的候选关联；不能按request_id全局吞其他Key行。
3. confirmed_economic_identity：debit_operation_id + billing_item_id仅在逐笔权威证据真实存在时填；当前usage row不能造这些ID来“变成receipt”。
4. event_id/revision/corrects_event_id：平台normalized event传输版本；新事件补全不能绕过经济唯一再扣预付/再分收益。

native未来支持同request/key多个合法工具/媒体billitem时，升级必须先测试并版本化经济键映射，不强行沿旧candidate去重吞行。财务唯一基于已核实最小合法item。首版不凭未知attempt造token/cost/owner。

### 9.2 事件与投影

InternalUsageObservation携带source commit/adapter version、原lexeme、source row ref、候选/已确认经济身份、consumer_id、resource_id/binding_epoch/冻结版本（可null）和投影。它是**平台轮询生成的normalized event，不是native原子usage.accounted webhook**。当前锁定profile接收成功仅accepted_source_observation、financial_posted=false。native金额和usage日志不在同事务，日志actual_cost=0/缺失也不能证明未扣款。

消费视图UsageObservation只展示本人Key/模型/计量/原始cost/证据状态，不给native账号凭证。供应视图SupplyUsage去掉consumer_id/native request/key/IP/正文，只保留匿名contribution_ref与本人资源/binding。运营视图按职责增加受控引用，不把admin raw DTO发给浏览器。

coverage必须展示source水位、窗口、gap、as_of、attempt_coverage=not_complete。HTTP全部页、总额相等、reconciled均不足以证明逐笔扣款/原供给贡献。**financial consumption posted与automatic earnings release默认off；无逐笔证明时只能source_only/provisional/reconciled/held，收益evidence_pending/held，不用余额差补分润。** 任何已独立证实的现金/应付责任继续保留，能力关闭不抹债务。

## 10. 状态与effect映射

### 10.1 CreditOperation六态与通用Operation

| Credit经济状态 | Operation.status | effect_state | 允许动作 |
|---|---|---|---|
| queued | queued | none（确未发送） | 唯一原意图可获一次发送权 |
| submitting | running | 发送前none；一旦可能发送unknown | 不由lease到期回queued盲发 |
| applied | succeeded | confirmed | 有原操作成功/匹配receipt，读回、不再发送 |
| result_unknown | result_unknown | unknown | 查询原证据/人工；保持责任/必要占款 |
| definitively_not_applied | definitively_not_applied | none | 终局未生效证明且旧发送链结束；批准后恢复原责任链，不解永久唯一 |
| conflict_quarantined | conflict_quarantined | unknown，除非已有明确独立证据 | 停止副作用、保留冲突、case复核 |

processing_disposition=normal/manual_hold/blocked独立。manual_hold布尔仅派生兼容展示，不能作为第七个credit经济状态。native_operations通用持久状态也按六态保存；Operation.kind不是新经济状态机。若某kind动作只是“已建立订单/已提出取消/已发布配置”，succeeded仅代表该kind定义的动作，不代表付款终局。

内部remote_effect：not_sent→公开none；may_have_sent→unknown；verified必须结合receipt：已证实成功→confirmed，已证实终局未应用→none，缺决定性receipt→unknown。不能verified一律映射成功。Error/Operation只公开none|confirmed|unknown，不泄内部发送栅栏。

### 10.2 其他领域状态

| 轴 | 值/含义 | 禁止合并 |
|---|---|---|
| UsageObservation | source_only/provisional/reconciled/held | reconciled不是posted |
| BillingMirror | candidate/verified/posted/held（平台内部） | HTTP行不能自己变verified原子receipt |
| Payment | receipt created/awaiting_confirmation/result_unknown/confirmed/definitively_unpaid_closed/exception；fulfillment not_started/credit_queued/credit_submitting/credit_unknown/credited/blocked | 收到钱不等额度生效 |
| Supply | lifecycle/sharing/health/risk_eligibility/paid_isolation/effective_schedulability/native_sync独立 | healthy不等active/enabled/获许可 |
| Settlement | draft/collecting/validating/blocked/ready_for_review/confirmed/closed | closed不等全部available或已付 |
| Payout | reserved/review_required/rejected/approved/queued/processing/result_unknown/cancel_requested/cancelled/paid/definitively_failed | unknown和cancel_requested继续reserved，paid不倒退 |

未知native状态/枚举/主版本不得按成功兜底；adapter隔离并返回SCHEMA_UNSUPPORTED/STATE_UNMAPPED。金融状态转移详见[03](<03-data-model-and-ledgers.md>)与[05](<05-business-algorithms-and-workers.md>)。

## 11. 统一错误契约与HTTP映射

Error顶层只有error；包含code、message、request_id、operation_id或null、effect_state、retry、details[{field,reason_code}]。不以message解析状态。retry=never/same_operation/query_original_operation/after_user_action；same_operation仅指平台相同意图查重或确定未发的受控流程，不授权native未知写重发。

| HTTP | 稳定code示例 | 无副作用/恢复含义 |
|---|---|---|
| 400 | VALIDATION_ERROR、AUTH_STATE_INVALID、CURSOR_INVALID | 格式/未知字段/无效签名cursor；通常effect none |
| 401 | SESSION_REQUIRED、SESSION_EXPIRED | 不返回native401原文/令牌 |
| 403 | PERMISSION_DENIED、CSRF_INVALID、STEP_UP_REQUIRED、FOUR_EYES_REQUIRED、SUPPLY_NOT_ELIGIBLE | actor/对象/Origin/audience/复核失败 |
| 404 | NOT_FOUND | 不存在或不可见统一，不泄跨租户存在性；不是native未应用证明 |
| 409 | IDEMPOTENCY_CONFLICT、STATE_CONFLICT、EVENT_CONFLICT、RESOURCE_OWNERSHIP_CONFLICT、SECRET_ALREADY_DELIVERED | 不重复执行；冲突证据隔离，secret绝不回放 |
| 410 | SECRET_DELIVERY_EXPIRED、EXPORT_EXPIRED | secret不找回，先安全撤销；导出可新合格申请 |
| 412 / 428 | VERSION_CONFLICT / PRECONDITION_REQUIRED | If-Match旧/缺；不覆盖新聚合 |
| 422 | KEY_POLICY_INVALID、POLICY_UNSUPPORTED、QUOTE_EXPIRED、QUOTE_DIGEST_MISMATCH、DESTINATION_VERSION_MISMATCH、INSUFFICIENT_AVAILABLE、REFUND_NOT_ELIGIBLE | 领域/金额/版本不合格；不默认忽略限制 |
| 429 | RATE_LIMITED | Retry-After只指导受控请求/查询，资金写重试仍查原操作 |
| 503 | CAPABILITY_UNAVAILABLE、DEPENDENCY_UNAVAILABLE、EVIDENCE_UNAVAILABLE、AUTH_CONFIG_UNAPPROVED | 前置未批准或依赖失效；若远端可能生效effect unknown+operation_id，查询原操作 |

GET原operation有权时200返回result_unknown通常优于将pending当HTTP失败；操作自身error可表示CREDIT_RESULT_UNKNOWN/PAYOUT_RESULT_UNKNOWN，客户端显示待核实不“重试支付”。webhook验签拒绝与业务冲突分别403/409；正式provider要求特定wire ack时由独立批准契约配置，不用本示例200 JSON假装渠道兼容。

## 12. Webhook、inbox与秘密

支付/出款provider未选定，不发明签名头、算法、时间窗口或渠道状态。相应能力blocked直到正式协议和商户权限锁定。Fastify按实际raw字节、有界长度与配置key/version验签，签名后按provider/environment/merchant/payee/原订单/金额/币种/受益目标逐项核对。签名有效仍可能业务拒绝。

inbox(source namespace,event identity,payload digest)永久防重；同ID同摘要返回原接收结果，不重记账；异摘要隔离。若provider有签名时间才按批准窗口验证，不伪造时间安全。只有可靠inbox/事务后ack；存储不可用fail-closed。异步ack只代表durably_received，业务仍pending。取消、退汇、拒付、乱序失败不覆盖已确认付款。

原始body/回执仅在必要受控证据边界加密保存，策略需法务/财务批准；普通日志/metrics/trace/support/export永不包含OAuth code/token、native JWT/admin key、消费Key、Prompt、完整付款资料、敏感URL query。供应token exchange→create间只短期加密secret envelope，队列只放引用，不长期复制native秘密。

## 13. Zod4 / OpenAPI3.1实施约束

1. 建立共享纯schema包：Zod4 strict objects、显式input/output，非负整数计量字符串、Decimal lexical/scale refinements；以受审schema生成JSON Schema2020-12并组装OpenAPI3.1。不要把Nest decorators与Zod手写成两套漂移来源。
2. OpenAPI的schema是wire合同；不能表达的跨字段约束（purpose/destination、SHA快照、callback code/error二选一、PATCH至少一项、scope所有权、金额>0、state迁移）由Zod superRefine/领域服务补充，contract tests必须覆盖，不能仅JSON.parse通过即视满足。
3. Request/response均校验：native ingress用commit绑定raw parser+lossless数值+白名单；未知required语义、enum或major schema隔离，不默默忽略金融字段。用具名输出DTO裁剪native对象。
4. Fastify serializer要支持OpenAPI3.1/nullable unions与decimal字符串，不把Zod transform后的Decimal实例直接送JSON；Money出站明确string。
5. webhook route启用所需raw bytes能力，不能以Express中间件示例替代Fastify5处理；CSRF/OAuth回调/webhook各自协议边界单独配置，禁止全局放开认证。
6. 缓存只用于公开批准目录或受控投影；session、密钥、报价接受、秘密交付、操作、资金、导出下载no-store。旧catalog需stale/version标记，不据此恢复已停用模型。
7. 全部任务/worker恢复按[05](<05-business-algorithms-and-workers.md>)的持久意图/发送栅栏；内网错误映射到本章Error，原响应作为受控证据不透传。

## 14. 契约验证与未决门禁

### 14.1 本次静态可检查与不可声称的事

本次可以静态解析两个JSON、校验local $ref、唯一operationId、path参数required、响应content、cookie/CSRF配置、公开effect三态、Credit六态、矩阵source commit/状态枚举、目录与JSON计数。**未启动应用、数据库、浏览器、Docker、WSL；未执行Fastify inject、native API或资金业务测试。静态解析不是OpenAPI完整规范认证，更不是业务PASS。**

### 14.2 最小实施测试矩阵

| 范围 | 必要测试/来源 | 失败默认 |
|---|---|---|
| 会话/对象/Key | API-NC-01~05；TC-001~005、TC-037~040；FR-ID/FR-CONS | cross-tenant直接阻发布，native delegation不可用则Key关闭 |
| Credit/金额/支付 | API-NC-06/07；TC-006~010、TC-014/016、TC-045 | unknown/manual_hold保留，既不重add也不抹现金 |
| Supply/OAuth/组隔离 | API-NC-08~11/16；TC-002/003、TC-017~021、TC-026 | ungrouped/paid/隐私/client任一未知，绑定和真实请求入池关闭 |
| usage/attempt/多item | API-NC-12~15；TC-011~016、TC-019、TC-046/047 | coverage gap和held；不造完整attempt、不自动posted/分润 |
| 结算/出款/取消/调整 | TC-022~025、TC-044/045；FR-SET/FR-PAY | missing receipt不发布/释放；unknown保占款，原责任链不新发 |
| config/audit/support/升级 | TC-029/030/033/034/035/041~043；NFR-SEC/REL/OPS | 未批准配置不生效；scope不随升级扩大；审计和历史保留 |

矩阵16条API-NC全部NOT_RUN（API-NC-01～API-NC-16为本章独立编号，不替代01原生契约测试编号）；需求TC沿[验收规范](<../requirements/06-quality-and-acceptance.md>)，不自行重定义编号。FR主题/单项追踪以[功能需求](<../requirements/01-functional-requirements.md>)、[资金规范](<../requirements/03-financial-rules.md>)和[实施追踪](<10-implementation-and-traceability.md>)为准，端点存在不等于FR已实现。

### 14.3 未决项与发布行为

- 正式X/Grok client/scope/redirect/商业池化转售许可、上游内容可见性、套餐/paid硬隔离：未有人类批准与实证，相关真实供给不开。
- native strict配置/有效TTL/coordinator与wrapper crash gap、原操作receipt不可查询：不盲重写；query intent支持unsupported，unknown人工核验。
- native create临时ungrouped可达性、全部Key standard组、禁simple/subscription/composite/fallback、迁池/缓存/排空：未证明时供给绑定blocked，不body传false假原子化。
- 扣费与usage非原子、缺完整attempt/逐笔冻结归因、可能负余额/预占fail-open：不能承诺零超扣，不能HTTP轮询自动posted或释放收益。
- 币种/scale/费率/分成/税/风险保留/退款/提现门槛/地区/渠道、支付raw签名与ack、出款查询取消终局协议：均须批准版本，示例不替人选择；赠金/混合来源off。
- 一次性Key交付存储/TTL/native response与撤销传播、独立ops身份接入/恢复分权/secret保留期：待实施和NC/安全验收。

本章交付只固定平台wire与adapter边界；不批准上线、不暗示native具备缺失的事务API、不以余额差自动补分润、不新增原生outbox或数据库依赖。
