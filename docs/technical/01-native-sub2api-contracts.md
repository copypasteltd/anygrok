# 01 原生 Sub2API 集成契约与不可修改边界

> **draft v0.3 · 技术提案，待实现和契约实测。** 本文给出尽量不改内核的具体接法，不把源码阅读写成运行验证。固定核验提交：`f53641e53c8da5efd959595c1eac696bdc0a3a57`。未运行目标代码、未创建真实用户或 Key、未发起上游 OAuth、未读写内核数据库、未使用浏览器或本地虚拟化。

## 1. 集成原则与术语

1. Sub2API 作为**内部转发中台与调用计费中心**；不向用户暴露原生面板、管理接口、普通用户登录接口或内核 JWT。
2. AnyGrok 维护平台身份、消费主体、供应归属、订单、收益、结算、提现及投影；不复制内核模型调度器，不对同一次调用二次扣消费余额。
3. 只用固定版本可核验的 HTTP 原生接口和外部 Adapter；不 fork、不补表、不直接读写内核库、不凭数据库字段名假造 API。
4. 本文“source-only”仅表示看到了方法、路由或结构；认证配置、缓存传播、响应 DTO、幂等有效性、调度隔离和上游许可仍须集成测试。不能安全满足的能力按开关禁用，不自动走内核改造路线。
5. 余额/计费/usage轮询与会计解释由配套计费审计文档负责；本文聚焦用户、Key、权限、Grok入池和分组隔离，避免把供应商收益当内核余额。
6. [需求基线](<../requirements/00-scope-and-decisions.md>)中的币种、分润等TBD不会被以下样例数值关闭。[技术总纲](<00-stack-and-architecture.md>)定义其余栈和模块边界。

### 1.1 原生对象

| AnyGrok 对象 | Sub2API 对象 | 约束 |
|---|---|---|
| 平台User / X Identity | 不直接映射为上游账号 | X stable subject仅证明平台身份，不是Grok授权 |
| ConsumerAccount | 下游user | 有余额、Key、标准分组访问权；MVP个人一对一 |
| ApiKeyRef | APIKey | Key归属内核user；公开给客户的仅调用Key，不是native JWT |
| SupplyResource / OwnershipVersion | 上游account | 一个真实资源的所有权/授权版本在平台维护，凭证由内核使用 |
| GatewayExternalRef | environment + instance + epoch + object_type + native_id | 内核重建世代不可复用旧映射；软件commit不是数据epoch |

## 2. 原生端点总表：以路由注册为准

下表路径均为**内网 Sub2API 原生路径**，不直接成为AnyGrok公网API。前缀为 `/api/v1`。部分handler注释仍写旧 `/api-keys`，实际注册为 `/keys`，必须以routes文件为准。

| 能力 | 方法与路径 | 原生认证 | 关键输入 | 本轮结论 |
|---|---|---|---|---|
| 创建下游用户 | POST /api/v1/admin/users | admin JWT / admin API key；受admin合规守卫 | email、password必填；role=user、balance=0、allowed_groups、restrict_public_groups | source-only；该handler没有写入幂等wrapper |
| 查用户/分页查回 | GET /api/v1/admin/users/:id；GET /api/v1/admin/users | 同上；读取可用users.read scoped | search过滤email/username；分页结果必须本地精确匹配 | search是候选查找，不是全局exact lookup API |
| 修改用户访问分组 | PUT /api/v1/admin/users/:id | admin；restricted scoped catalog未登记该写路由 | allowed_groups数组、restrict_public_groups=true、可选status | source-only；遗漏balance字段，禁止借通用更新改余额 |
| 内部托管用户登录 | POST /api/v1/auth/login | 原生邮箱/密码、可能captcha/2FA | 后端生成的内部邮箱与随机密码 | 取得native access/refresh，不能发到浏览器 |
| 内部token刷新/退出 | POST /api/v1/auth/refresh；POST /api/v1/auth/logout | refresh_token | 后端托管native refresh | 普通user在backend模式开启时刷新被拒 |
| 本人Key CRUD | GET/POST /api/v1/keys；GET/PUT/DELETE /api/v1/keys/:id | Authorization: Bearer <native-user-access-token> | name、group_id、原生限制字段 | userId由JWT上下文决定，不接受客户端冒充 |
| 管理员Key分组调整 | PUT /api/v1/admin/api-keys/:id | admin | group_id；reset_rate_limit_usage | 本次读到的管理Key路由只有此项；不是代建Key API |
| Grok能力与链接 | GET /api/v1/admin/grok/oauth/capabilities；POST .../oauth/auth-url | admin | proxy_id（运营配置）、redirect_uri（登记值） | capabilities仅返回password_auth_enabled，**不是上游授权资格发现** |
| Grok交换 | POST /api/v1/admin/grok/oauth/exchange-code | admin | session_id、code、state、redirect_uri、proxy_id | token结果含敏感值，只留服务端边界 |
| Grok直建（非首选） | POST /api/v1/admin/grok/oauth/create-from-oauth | admin | 交换字段 + name/concurrency/priority/group_ids | 创建路径缺native写幂等wrapper，不作为默认可靠建号通路 |
| 通用建上游账号 | POST /api/v1/admin/accounts | admin；账户类型/字段另受scoped规则 | name、platform=grok、type=oauth、credentials、group_ids | 有admin写幂等wrapper；**无schedulable/status创建字段** |
| 上游分组调整 | PUT /api/v1/admin/accounts/:id | admin或明确账户规则 | group_ids；其余字段白名单 | 普通update无schedulable字段；暂停用独立端点 |
| 调度开关 | POST /api/v1/admin/accounts/:id/schedulable | admin或accounts.status scoped | {schedulable:false/true} | 后端仍须回读/传播验证，不等于在途已终止 |
| 查询/刷新Grok账号 | GET /api/v1/admin/grok/accounts/:id/quota；POST .../refresh | admin；restricted catalog未登记Grok路由 | id | source-only；不把quota快照当官方完整余额保证 |

来源：[admin路由](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/admin.go#L186-L190)、[user路由](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/user.go#L20-L22)、[Key CRUD注册](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/user.go#L82-L90)、[Grok注册](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/admin.go#L494-L510)。

### 2.1 能力证据矩阵

`VERIFIED_SOURCE` 表示已在锁定提交的路由/handler/service正文确认相应事实；**不表示已部署、已启用或已实测**。`BLOCKED_NATIVE_PROFILE` 是对拟采用组合的门禁，不声称源码缺失全部实现；`NOT_PROVEN` 保留不确定性。

| 核验点 | 证据状态 | 原生结论 | 验证范围与限制 |
|---|---|---|---|
| admin创建下游user | VERIFIED_SOURCE | POST /admin/users 必填email/password；普通role=user；balance可显式0；允许组/公开组限制有字段 | 建户handler未见幂等wrapper；不是运行验证 |
| 用户Key CRUD | VERIFIED_SOURCE | /keys用户Bearer JWT、以subject.UserID创建并核验owner；PUT status可inactive | admin路由只读到Key分组PUT；没有据此发明admin代建 |
| scoped admin动作 | VERIFIED_SOURCE | 精确动作catalog、账户资源规则；full_access另走全权准入 | users create/update、Grok路径未在已读restricted目录登记；单纯配置自造scope无效 |
| native写幂等配置 | VERIFIED_SOURCE | Key/account/余额部分handler有wrapper；默认write TTL24h、coordinator可覆盖；ObserveOnly默认true | writer副作用与MarkSucceeded的原子性不能从wrapper推出；生产single-dispatch |
| balance add/subtract/history | VERIFIED_SOURCE（并行源码审计） | POST /admin/users/:id/balance，number>0、operation=set/add/subtract、notes；GET balance-history存在 | AnyGrok仅批准add/subtract；history best-effort，缺记录不证明未执行；严格同key/TTL也不补crash gap |
| 余额原操作查询 | NOT_PROVEN | 已读admin清单未见按Idempotency-Key原单或usage_billing_dedup只读HTTP查询 | query intent必须能返回unsupported/manual_hold，不伪造端点 |
| 管理usage HTTP投影/分页 | VERIFIED_SOURCE（并行源码审计） | GET /admin/usage的page/page_size、对象/date/timezone/sort过滤；响应有row id、account_id、request_id、actual_cost | LIMIT/OFFSET非cursor；日志在扣费事务后best-effort写，actual_cost不是独立committed receipt |
| 完整attempt金融归因/零透支 | BLOCKED_NATIVE_PROFILE | 当前HTTP日志不是全部失败attempt，原生消费最终扣减可透支 | 不补扣、不以总额平衡替代逐笔证据，不自动释放缺证收益 |
| 创建即schedulable=false | VERIFIED_SOURCE（否定该创建字段假设） | 创建DTO无该字段，service默认active/true；空group可能绑default，Create→BindGroups有未组窗口风险 | “传false就原子隔离”不得使用；只可采用严格路由隔离组合并测试 |
| quarantine组合及全部fallback隔离 | NOT_PROVEN / BLOCKED_NATIVE_PROFILE until tested | 标准组、所有Key显式组、禁止simple/无组/跨域回退后可作为原生组合候选 | 所有开放端点、sticky/previous_response/缓存/组迁移负向测试通过前供给关闭 |
| 暂停、删除与上游撤权 | VERIFIED_SOURCE（本地开关） / NOT_PROVEN（上游grant撤销） | schedulable端点可以改本地调度；删除路由存在 | 不证明在途已结束、缓存立即传播、提供方grant已撤销 |

余额、成本、usage与attempt的详细来源和故障语义统一引用[原生计费审计](<evidence/native-billing-audit.md>)；该审计保存独立固定源码引用，本报告不再重复深挖或把其发现写成真实API测试。

### 2.2 已确认的响应字段边界

| 响应 | 正文确认的内容 | Adapter不得假定 |
|---|---|---|
| 登录/refresh | AuthResponse有access_token、可选refresh_token/expires_in、token_type、user；2FA分支requires_2fa/temp_token | 不保证每次都有refresh；不把user原DTO透传；未在本文审完通用response envelope，最终以受控契约fixture固定 |
| Key创建/读取 | handler经dto.APIKeyFromService返回；owner来自JWT/service校验 | 未在本文读完该DTO，不假定只返回hash、只展示一次或所有属性可公开；AnyGrok输出固定白名单 |
| Grok auth-url/exchange | auth_url/session_id/state；TokenInfo包含access/refresh、expires、issuer/client相关元信息与subject/team等 | capabilities不证明client资格；decoded claims不替代完整OIDC校验；token不进前端 |
| 余额更新/usage | 见并行审计的原生number字段和HTTP投影 | 不擅自发decimal字符串到原生number字段；不把日志行当不可逆posted扣款回执 |
| 通用账号/调度回读 | handler返回account runtime DTO，可查询原账号状态及组 | 未审完全DTO，不能回显credentials/内部网络/其他客户信息；HTTP200不等于调度传播和上游grant状态均已确认 |

## 3. 管理凭证分层：不能假装所有动作都有细粒度权限

### 3.1 原生支持

[admin_auth](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/middleware/admin_auth.go#L25-L90)支持两种HTTP认证：`x-api-key`管理密钥，或 `Authorization: Bearer` 管理员JWT；`adm_sc_`前缀进入scoped管理密钥路径。JWT需要有效且active的admin角色，scoped key还验证创建者仍是active admin、来源IP和逐路由准入。

[scoped权限目录](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/adminaccess/catalog.go#L20-L83)使用精确method+Gin完整路径登记，默认不因同目录而继承权限：

- `users.read`：GET users与详情；`usage.read`：全站usage及用户usage。
- `users.balance.read`：balance-history；`users.balance.write`：POST users/:id/balance。
- `accounts.status`：账户状态/调度开关；`accounts.groups`：分组关联，另需账户资源规则。
- **本次完整目录未登记 POST/PUT users、Grok OAuth路径及管理员代建Key。** 不能发明 `users.create` / `grok.oauth.write` 权限名。
- `full_access=true` 的scoped policy能进入admin前缀内除admin密钥管理的原路由；该能力不是最小权限，必须承认其高权限风险。[RouteAllowed](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/adminaccess/catalog.go#L93-L123)。

### 3.2 AnyGrok首版三条内部通路

| 通路 | 持有者与凭证 | 允许行为 | 外部防护 |
|---|---|---|---|
| 只读同步 | Usage/Projection worker；非full_access scoped | 明确users.read、usage.read及必要groups.read | 内网/来源IP；固定目的地与GET白名单；不回传原DTO |
| 额度资金操作 | Credit worker；独立非full_access scoped | users.balance.write/read，所需查询另显式授权 | 独立队列、订单授权、单一资金writer、审计，不能调用Grok或建管理员 |
| 开户/Grok/分组变更 | Provisioning/Supply worker；专用full_access scoped或legacy admin key | 平台定义的有限任务映射到未登记的原生管理动作 | 不在BFF通用请求线程持有；网络/进程隔离、固定path+method+schema egress allowlist、任务授权与审计、轮换；不提供任意URL/body内核代理 |

AnyGrok的egress白名单**不是内核细粒度授权的替代声明**；若高权限worker受攻陷仍有原生全权风险，必须列入威胁模型。后续上游正式增加相应scoped能力时，升级Adapter后再缩权，不为此fork。

## 4. 平台开户：内部native身份，不收用户X密码

### 4.1 原生必填字段与平台映射

[CreateUserRequest](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/user_handler.go#L61-L92)要求有效格式email、password（最短6），role可user/admin；balance不传时service可能采用默认初始余额。因此平台**显式发送role=user、balance=0**，不能依赖内核默认值。

服务端生成 `kernel_login_alias` 与随机高熵 `kernel_login_password`：

- alias属于运营者控制的内部身份命名空间，确定性绑定consumer_id；不是用户真实邮箱，不写“邮箱已验证”。格式需通过原生email验证，不使用昵称、X handle或用户可编辑邮箱作主键。
- 密码由CSPRNG生成，强度显著高于native最短值；加密存储在AnyGrok SecretStore，仅内部native登录使用。不向用户展示、不发邮件、不让用户输入X/Grok密码。
- 所有消费者创建时设置 `restrict_public_groups=true`，`allowed_groups=[当前获准标准消费组]`，concurrency/rpm由批准配置导出；原生默认组/默认余额/默认新用户奖励必须检查。
- username/notes可以带非秘密的稳定consumer关联引用，但不是身份权威；不能把账务归属建立在文本查找上。
- 后端身份映射和创建意图先在AnyGrok事务保存；原生CreateUser没有本次可见的幂等wrapper，队列同consumer串行，网络不确定时进入provisioning_unknown，不盲发第二次。

原生管理分页 `GET /admin/users?search=<alias>` 只是候选搜索；遍历返回页并按规范化email精确匹配，复核非admin角色、消费映射、初始策略及关联marker。0候选但查询覆盖不全不能证明未建；多候选/不一致人工核验。不要仅选第一页第一行。

### 4.2 native登录/JWT仅托管于服务端

使用后端内部身份调用 `POST /auth/login`，随后 `Bearer <native-user-access-token>` 调用 `/keys`。这不是模拟用户X登录，也不是伪造JWT：**不得掌握内核JWT签名密钥后自行签发token，不得通过管理员JWT假充普通用户上下文**。

[AuthResponse](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/auth_handler.go#L76-L100)可能有access_token、refresh_token、expires_in、token_type、user。Token pair生成失败可能回退只返回access token；Adapter不得假定refresh永远存在。refresh轮换必须单flight/CAS；401只允许一次受控refresh后重试安全GET查询；写操作若已有发送可能性则先查原效果，不能刷新后自动重发。不能无限重新登录或换新操作键。

原生登录有captcha与可选2FA分支。[登录实现](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/auth_handler.go#L237-L283)。首版内部native身份须通过**正式配置**满足机器登录：专用私网实例、受控native账号配置、保留原生限流；遇captcha/2FA要求不能接外部打码/自动读验证码来规避，改为人工恢复或停止Key管理。AnyGrok面对用户的2FA与native内部身份是不同层，不能混为一套。

### 4.3 backend-only模式的反直觉约束

原生 `BackendModeUserGuard` 会拦普通用户`/keys`等自服务路由，[guard](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/middleware/backend_mode_guard.go#L12-L27)；登录handler检查admin-only，刷新也拒非admin，[refresh](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/auth_handler.go#L698-L709)。

因此此接法须使**原生后台模式开关为关闭**（程序语义上IsBackendModeEnabled=false）。本轮未追持久化键，不能据此发明环境变量名。配置通过原生配置界面/正式配置并用普通内部user契约测试确认。

“不直面用户”通过网络隔离实现：

- 公网只给AnyGrok官网/Dashboard/BFF以及明确模型API白名单；内核原生静态UI、`/api/v1/auth/*`、`/api/v1/user/*`、`/api/v1/keys*`、`/api/v1/admin/*`、setup等默认404/拒绝。
- Adapter到内核私网地址访问上述路由，不经用户可达的通用代理。
- 内部alias/password/refresh/access token、内核管理令牌绝不进入浏览器、日志、客服、导出或前端bundle。
- 内核原生captcha全局开关的改变有安全影响，必须由部署安全评审，不以“开关关掉即可”免除保护；必要时该功能不开放。

## 5. API Key：原生用户CRUD，而不是不存在的admin代建

### 5.1 端点、字段与所有权

[Key请求结构](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/api_key_handler.go#L33-L64)含name、group_id、custom_key、IP白/黑名单、quota、expires_in_days及5h/1d/7d原生窗口限制。PUT含status=active/inactive、expires_at、reset_quota等。它们属于**内核服务额度计价单位**，例如结构注释quota为USD；不得把客户收款币种数字直接复制过去，换算/报价由平台资金规范统一。

`POST /keys`使用JWT`subject.UserID`传给service，不读body.user_id；查询/更新/删除也校验owner。[创建](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/api_key_handler.go#L180-L226)、[更新删除](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/api_key_handler.go#L229-L317)。

首版规则：

1. group_id必须显式且属于平台当前准入的标准组；禁止null/0未分组Key。
2. 前端不直接选择任意native group id，只选平台公开模型/产品，BFF解析为固定批准配置。
3. Key明文创建时仅通过平台自己的one-time delivery展示，正常列表仅prefix；原生返回DTO须白名单裁剪，不假定原生只返回hash。
4. 原生Key由内核生成；`custom_key`虽存在，但首版默认不开放用户自定义、也不靠自定义字符串作为永久幂等替代。若以后启用需额外审查格式、熵、重复错误及token泄漏风险。
5. 删除/撤销不删平台Key历史和账务归属，轮换新Key和旧Key并列有生效时间，不覆盖已有映射。
6. 用PUT的`status=inactive`受控停用，再回读；不能靠前端隐藏后称撤销完成。原生DELETE能力可用但保留本地审计与来源引用。

### 5.2 幂等与丢失回执

原生创建handler存在`executeUserIdempotentJSON(..., "user.api_keys.create", ..., DefaultWriteIdempotencyTTL())`，但这只是**source-only**。[对应行](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/api_key_handler.go#L220-L226)。

- 内核`Idempotency-Key`固定绑定native user、route、相同payload。AnyGrok建Key操作先保存稳定operation_id、actor与payload digest，永远复用同一native键/原身份作用域。
- [DefaultIdempotencyConfig](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/idempotency.go#L70-L78)默认写TTL为**24小时**、system operation TTL为1小时、ObserveOnly=true；`DefaultWriteIdempotencyTTL`可被有效coordinator配置覆盖，[代码](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/idempotency.go#L122-L135)。因此不能把“有wrapper”当成部署已启用强制防重，更不能当永久金融业务键。
- 幂等coordinator是否启用、是否observe-only、存储可用、actor稳定、返回明文响应保存策略均是上线测试；状态不明不无限重试。
- 首版所有native写采用**single dispatch + 查回**：Key/account wrapper的副作用与幂等成功标记是否同事务未被本轮证明，不能仅凭wrapper、strict、同键和TTL推导崩溃后安全重发。请求已可能执行、回执丢失、5xx或网络超时均不自动重POST；先查原用户Key全页列表/账号列表及来源证据，name可携带稳定非秘密marker，逐条匹配owner、group和操作证据。name不是数据库唯一键，歧义保持key_create_unknown/account_create_unknown。
- 同键自动重发写不是首版通用恢复策略；只有证明原操作未执行、原发送链已终止、且有批准恢复流程时才可由人工/受控新尝试恢复。超过TTL或配置不可信时更不得换新键再次POST以“修复”。用户不需要无界重复建Key才能恢复；人工受控核验/撤销异常Key后由新明确操作处理。
- PUT/DELETE没有在本次handler范围看到同类写幂等wrapper；平台先记录操作并采用固定目标、版本/回读，对update/delete效果不明保持unknown，不把网络超时当未执行。

## 6. Grok授权与隔离入池：禁止先进生产池再关掉

### 6.1 交换与通用创建

原生`auth-url`响应包含auth_url、session_id、state；服务端会话维护PKCE，交换校验state、redirect、一致性及单次消费。其存在不等于我们拥有OAuth client或商业转售许可。前端只接收去除敏感内核session信息的业务展示；用户回传由BFF绑定自己创建的授权会话，解析code/state，不请求任意回传URL。

推荐路径：

~~~text
合格申请/平台authorization_id持久化
→ POST /admin/grok/oauth/auth-url（登记的redirect）
→ 官方授权
→ POST /admin/grok/oauth/exchange-code（一次性，服务端）
→ 短期加密保留TokenInfo并核实资源身份/许可
→ POST /admin/accounts（固定幂等键，显式隔离group）
→ POST /admin/accounts/:id/schedulable {false}
→ 回读并核实归属/组/状态，平台verifying
→ 审核后受控调度激活
~~~

AnyGrok需在Adapter中严格映射native`BuildAccountCredentials`规则：access_token、refresh_token（可选）、expires_at转UTC RFC3339、token_type/client_id/scope及可验证subject/team等，native默认base_url为CLI通路。不要将expires_at秒数直接塞入期望RFC3339的凭证，不省略来源事实，更不接受用户任意base_url/proxy_id覆盖。此映射必须绑定commit而非随升级猜字段。[凭证构造](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/grok_oauth_service.go#L344-L384)。

Token只在受保护的Adapter临时秘密边界短期留存以支持“交换成功、创建失败/未知”的恢复；正常完成后不另建长期重复副本。交换会消耗code且删除原会话，交换失败或回执丢失不能重新用同一个code推测成功，进入authorization_unknown，按原证据/人工核验或用户重新明确授权处理。

### 6.2 源码否定了atomic schedulable=false的假设

**不能发送不存在的`schedulable:false`创建字段并宣称已原子禁调度。**

- [通用CreateAccountRequest](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/account_handler.go#L122-L141)和[Grok直建请求](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/grok_oauth_handler.go#L264-L310)没有schedulable/status。
- [buildAccountForCreate](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/admin_account.go#L418-L445)硬设StatusActive、Schedulable=true。
- [CreateAccount](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/admin_account.go#L511-L563)若group_ids为空可能自动绑`grok-default`；该方法先accountRepo.Create再BindGroups，本方法未见二者共同事务，不能排除暂时ungrouped窗口。外层是否有事务不是本次已证明事实。
- 普通UpdateAccountRequest也没有schedulable；独立POST .../schedulable才是明确调度开关。bulk有相关字段也不等于通用create可用。

因此原生不改造方案依赖**从首次可被实际生产请求选中之前就有效的路由隔离**，不是属性原子false。隔离策略必须全部成立：

1. 预建一个明确的`quarantine`标准专属组，仅运营持有，所有用户allowed_groups不包含它；绝不使用空group_ids或`grok-default`代替隔离。
2. 所有可用消费者Key都有明确非空标准group；禁止未分组Key、全平台无组访问及可绕入隔离池的额外入口。
3. 内核必须完整SaaS计费模式而非simple；[调度代码](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/openai_gateway_scheduling.go#L1505-L1534)在simple模式按平台取全体，standard按确切group或ungrouped分域；[sticky匹配](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/openai_account_scheduler.go#L618-L635)仍需受同组约束。
4. 所有normal/sticky/previous_response/model-routing路径均须证明不会越过group；禁用subscription/composite/跨组fallback。组结构中`FallbackGroupID`、`FallbackGroupIDOnInvalidRequest`和ModelRouting存在，源码局部组匹配**不能证明所有调用链**。禁止任何production→quarantine、official→shared、反向或间接回退图。
5. 通用create显式group_ids=[quarantine_id]；成功后native setSchedulable(false)并回读exact membership。途中任意失败只留平台verifying/unknown，不能激活。
6. 审核激活：保持false→配置批准group（去除quarantine）/模型/并发→回读→单独开启true→验证缓存传播后才显示active。
7. 暂停/撤销：先false并核实停止新调度，再处置在途、移入隔离/撤凭证；错误时保持“停止确认中”，不能先删除平台映射导致资源失控。
8. 管理异步探测不是消费者流量，但可能消耗供给额度，须单独控制/授权并记平台成本。group隔离不能禁止所有原生主动probe；不把probe算作供应商实付收益。
9. 该隔离方案须在真实版本的全部开放端点做负向契约测试。无法证明隔离，就保持供给绑定/入池能力关闭；**不以fork修补作为默认完成条件**。

### 6.3 暂停与撤销不等于上游撤权

`POST /accounts/:id/schedulable`只改变本地调度开关；它不证明Grok OAuth授权在提供方已撤销，也不终止在途请求。`DELETE /accounts/:id`能力也不能解释成“官方grant已经撤销”。本次未核验原生上游revoke授权端点；需要提供方支持时由获准API/用户官方账户撤销，并保持`upstream_revocation_pending`与本地stop分轴。财务历史、所有权版本和用量引用不随解绑删除。

## 7. 禁止供应者自买自卖：使用标准组隔离而非改调度器

### 7.1 原生可用机制

[User.CanBindGroup](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/user.go#L82-L99)对标准组：公开组默认所有用户可绑，设置`restrict_public_groups=true`后也必须出现在allowed_groups；专属组始终需allowed_groups。

[Key create](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/api_key_service.go#L519-L529)和[Key update](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/api_key_service.go#L836-L853)均验证目标组；[runtime鉴权](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/middleware/api_key_auth.go#L426-L445)对已有standard组Key继续校验User.CanBindGroup，因此撤allowed_groups不仅影响将来建Key。`admin_user`更新组/限制后有auth cache失效调用，[对应逻辑](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/admin_user.go#L294-L326)。这是代码路径证据，不是传播时效保证。

### 7.2 首版约束：供给者消费只走official组

| 资源池/用户 | official标准组 | shared订阅供给标准组 | quarantine标准专属组 |
|---|---:|---:|---:|
| 普通消费者 | 按批准产品可用 | 按批准范围可用 | 不可用 |
| 供给者及经核验关联受益人 | 可用 | 不可用 | 不可用 |
| 未审核资源 | 不加入 | 不加入 | 唯一隔离归属 |

- 供给者开启共享前先冻结其消费入口/受控操作，收窄native user.allowed_groups=[official]且restrict_public_groups=true，枚举其所有Key；撤销/迁移所有shared Key，禁止group=null，回读并确认鉴权缓存失效。未确认前不激活共享。
- 原生`PUT /admin/api-keys/:id`可以改group，还可能自动授予用户新组访问权（返回auto_granted_group_access）；**严禁把它当普通用户可调用的“切组”入口**。需要迁移时先平台审批并在mutation后重新校验native user.allowed_groups，禁止意外回授shared。
- admin用户通用更新不要发送余额；组控制、密码轮换、状态变更与资金writer分开。
- 不创建subscription型标准例外：原生canUserBindGroup对subscription组走独立订阅授权分支，runtime也特殊处理；不能认为restrict_public_groups涵盖它。
- 关闭复合路由、跨组fallback、共享默认池、无group Key以及运营手工给supplier授予shared的旁路。
- 官方供给池仅放平台自己获准的官方/API供给，不能偷偷fallback到共享池。official故障时明确失败，而不是用supplier自己/关联资源完成。
- 对关联账号跨平台身份的识别由风控证据与审核完成，native分组不会自动发现“同一真实受益人”。证据不足可以冻结收益或限制资格，但不能宣称group机制独立解决所有刷量。
- 该方案牺牲供给者消费共享折扣池的自由，换取不改内核的粗粒度防自消费。若产品坚持“供给者可用shared但每次仅排除自己的account”，本轮没有核验出原生per-request beneficiary exclusion契约，**该能力不进入首版**；可等待上游正式支持，不默认fork。

### 7.3 原生HTTP请求body合成样例

下面只是Adapter fixture，数字ID 101/201/301分别代表已配置的official/shared/quarantine标准组，必须来自环境映射；不是生产配置、价格或真实凭证。所有原生端点在私网访问，公开平台API另用自己的身份/权限契约。敏感占位值不得被日志原样替换成真实秘密。

**A. 创建托管native user**（专用provisioning worker，原生admin认证；没有本次已核验的原生建户幂等wrapper）：

~~~json
{
  "email": "consumer_fixture_01@kernel-id.example.invalid",
  "password": "CSPRNG_SECRET_FROM_SERVER_SIDE_STORE",
  "username": "consumer_fixture_01",
  "notes": "anygrok:consumer_fixture_01",
  "role": "user",
  "balance": 0,
  "concurrency": 1,
  "rpm_limit": 5,
  "allowed_groups": [101],
  "restrict_public_groups": true
}
~~~

域名仅为语法示例；部署应使用运营者控制的内部命名空间，不把该alias作为用户联系地址。concurrency/rpm只是低成本fixture，不批准真实限额。

内部原生登录body只包含该托管email/password与正式协议要求的proof，绝不使用X/Grok密码；缺captcha/2FA能力时停止，不绕过。access/refresh仅由服务端保管。

**C. 原生创建Key**（POST /api/v1/keys；Authorization: Bearer <native-user-access-token>；Idempotency-Key固定为平台KeyOperation的native键）：

~~~json
{
  "name": "anygrok:key_operation_fixture_01",
  "group_id": 101,
  "expires_in_days": 30
}
~~~

此处不传user_id、custom_key、quota等未明确批准字段；30天只作fixture。状态停用通过PUT /api/v1/keys/{id}发送 {"status":"inactive"}，不能通过换用户JWT来任意操作别人的Key。

Grok交换body由已保存的session_id、code、state、登记redirect_uri及运营proxy配置组成；前端不能任意更换。交换结果敏感token留服务端，不能返回消费者。

**E. 原生通用建上游账号**（POST /api/v1/admin/accounts；固定建号业务幂等键；仅创建到隔离组）：

~~~json
{
  "name": "anygrok:supply_binding_fixture_01",
  "notes": "binding_fixture_01",
  "platform": "grok",
  "type": "oauth",
  "credentials": {
    "access_token": "TOKEN_FROM_VERIFIED_NATIVE_EXCHANGE",
    "expires_at": "2026-12-02T10:00:00Z",
    "base_url": "https://cli-chat-proxy.grok.com/v1"
  },
  "group_ids": [301],
  "concurrency": 1,
  "priority": 50,
  "upstream_billing_probe_enabled": false,
  "upstream_billing_group_sync_enabled": false
}
~~~

实际credentials严格复现已读BuildAccountCredentials的条件映射：TokenInfo.ExpiresAt是Unix秒int64，而credentials.expires_at由time.Unix(...).UTC().Format(time.RFC3339)转换成字符串，故上例ISO为正确目标类型但时间仅合成；refresh_token仅在原TokenInfo.RefreshToken非空时加字段，本例刻意省略，不发送null或占位的OPTIONAL。client_id/scope/sub/team_id/token_type/id_token等同样仅按源值与原生builder分支复制，不随意补造。base_url取锁定来源CLI常量，不接受用户URL。

**明确不包含schedulable字段**。创建后由同一任务独立POST /api/v1/admin/accounts/{id}/schedulable发送 {"schedulable":false}，在未确认隔离前不允许任何生产路径命中该账号。即使body禁止主动billing探测，Grok原生create后异步import/model探测是否仍发生必须单独验证；不能承诺完全零消耗。

供给者消费组收窄仅发allowed_groups=[official_id]与restrict_public_groups=true，不发送balance，不自动允许shared；枚举/迁移/撤销已有shared Key并验证传播后才激活供给。

## 8. Adapter实现约束与契约测试矩阵

### 8.1 固定来源映射，不泛化透传

~~~text
PlatformConsumer -> NativeConsumerProvisioner -> 原生admin/users
PlatformKeyOperation -> NativeUserSessionBroker -> 原生auth + /keys
PlatformSupplyAuthorization -> NativeGrokBroker -> 原生grok/exchange
PlatformSupplyBinding -> NativeAccountAdapter -> 原生admin/accounts + schedulable
PlatformPoolPolicy -> NativeGroupPolicyAdapter -> 原生user/key/account group控制
~~~

内部代码不能接受用户传入任意native path/method/body。每个Adapter方法固定DTO schema、超时、目的地、认证档位和readback验证器。HTTP成功不等于领域成功；`202`受理、unknown效果、冲突或功能unsupported均保留业务状态和操作引用。

### 8.2 最小source-only契约用例（均NOT_RUN）

| 编号 | 测试 | 必须结果 |
|---|---|---|
| NC-01 | 首次开户、重复任务、原生建户成功丢回执 | 只有正确consumer映射；按email精确核查，未知不盲建 |
| NC-02 | CreateUser不传balance与显式0对比 | 首版始终0；不得继承default余额/奖励影响资金 |
| NC-03 | 内部user登录、refresh轮换/只access回退、captcha/2FA分支 | Token仅服务端；不规避安全验证；unsupported停止Key操作 |
| NC-04 | backend模式开/关，公网访问auth/keys/UI/admin/setup | broker需要时普通user路由私网可用；公网始终拒绝，不靠admin-only模式遮挡 |
| NC-05 | admin代建Key、native user create/list/update/delete跨用户 | 管理假路径不被使用；JWT subject决定归属，越权拒绝 |
| NC-06 | 隔离测试中建Key同原幂等键重复、异payload、coordinator观察/关闭、标记前崩溃与24h后恢复 | 不把wrapper/strict/同键/TTL当事务证明；生产single dispatch，未知先查回/人工，不自动重POST |
| NC-07 | 分组收窄后既有shared Key、auth cache传播、多实例 | 全部相关端点拒绝供应商shared消费，传播失败不激活供给 |
| NC-08 | Grok exchange完成、通用create超时、回执丢失/重试 | 原code不重放猜测；固定建号业务键，不多建/不提前调度 |
| NC-09 | create前后模拟请求、未分组窗口、group默认、simple/sticky/previous_response | 未审核资源不被任何开放消费者路径选中；隔离无法证明则关闭供给 |
| NC-10 | 暂停/在途/撤销失败、分组移除失败 | stop与上游grant分轴，未知不称完成，历史不删 |
| NC-11 | restricted scoped对users.create/Grok调用，full_access worker egress误用 | 未登记权限被拒；高权限任务只能发批准path/body，BFF无全权凭证 |
| NC-12 | official/shared/quarantine fallback或composite/model route配置变化 | 禁止跨隔离域回退；升级/运营变更重新检查，不假定配置一次永远安全 |

## 9. 证据清单与升级兼容性

[核心12文件片段快照](<evidence/native-contracts-source-excerpts.json>)保存已读取的代码片段、固定URL、行区间及成功取得的源全文SHA256。两项重抓因网络失败仅保存prior-read限制；结论基于本轮先前实际读取，并在下列固定URL可复核。相关辅助来源只作边界，不代表穷举仓库。

| 核心来源 | 本文事实 |
|---|---|
| [routes/admin](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/admin.go) | admin、user、Key分组、Grok路径注册 |
| [admin/user_handler](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/user_handler.go) | 建户必填、search、组策略、无建户幂等wrapper |
| [auth_handler](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/auth_handler.go) | 托管邮箱密码登录/refresh/captcha/2FA/backend guard |
| [middleware/admin_auth](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/middleware/admin_auth.go) | x-api-key/admin JWT/scoped路径 |
| [adminaccess/catalog](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/adminaccess/catalog.go) | 精确动作目录与full_access边界 |
| [api_key_handler](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/api_key_handler.go) | 本人Key CRUD与写幂等包装 |
| [api_key_service](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/api_key_service.go) | Key组权限、自定义Key、update所有权 |
| [admin/grok_oauth_handler](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/grok_oauth_handler.go) | Grok交换/建号、敏感TokenInfo |
| [admin/account_handler](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/account_handler.go) | 创建无schedulable、通用建号幂等、独立调度开关 |
| [service/admin_account](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/admin_account.go) | 默认active/true、空组默认绑定、create→bind顺序 |
| [openai_gateway_scheduling](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/openai_gateway_scheduling.go) | standard exact group/nil ungrouped、simple模式广池例外 |
| [middleware/api_key_auth](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/middleware/api_key_auth.go) | 已有standard Key运行时组授权 |

升级时契约基线至少检查：路径/方法、登录DTO/token轮换、原生idempotency配置、scoped目录、CreateAccount字段/默认组/事务、分组类型和fallback、Key runtime组校验/cache、Grok凭证格式/issuer/endpoint/client资格。若任一变化无法解释，Adapter将能力标`unsupported_pending_verification`并停止对应任务，不通过自动更新强行放量。内核更新部署流程另见升级运维文档。

### 9.1 不作的保证

- 未核验/未实测，不能声称官方OAuth客户端资格、商业池化许可、Grok所有套餐、完整token身份验证、prompt隔离或paid来源硬隔离已成立。
- 未证明每个attempt完整落日志、不重复收费、并发绝不透支、原幂等操作无限期可查询；由计费审计和实际版本契约测试分别把关。
- 没有“零风险全权管理密钥”、没有“把后台模式打开就隐藏全部内核而普通用户CRUD仍正常”、没有“发schedulable=false即可原子隔离创建”的捷径。
- 以上限制可以收敛首版功能；不能以用户不看内核UI为理由将不安全内核管理接口映射到公网。
