# 身份、原生用户委托、API Key 与供给授权开发规范

> draft v0.3 · 技术开发设计，非已实现或真实授权结果。固定技术栈与无改核约束见[技术基线](<00-stack-and-architecture.md>)，真实native路由/字段只以[原生契约](<01-native-sub2api-contracts.md>)和固定版本契约测试为准。

## 1. 五类认证不可混用

| 类型 | 谁持有 | 谁验证 | 禁止 |
|---|---|---|---|
| X OAuth code/token | 平台认证服务临时持有 | X正式协议/用户信息接口 | 不当作Grok授权、native用户JWT或财务资格 |
| AnyGrok opaque session | 浏览器HttpOnly cookie+服务端哈希 | AnyGrok AuthGuard | 不放localStorage，不包含内核凭据 |
| native受限管理凭据 | API/worker秘密域 | 原生Sub2API | 不下发前端，不允许前端传native endpoint代理 |
| native托管用户密码/JWT | 平台服务端秘密域，按consumer隔离 | 原生登录/refresh/用户路由 | 不是用户X/Grok密码，不同consumer共享JWT |
| native消费API Key | 用户创建时展示给其应用；内核验证 | Sub2API数据面 | 不是控制台登录JWT，不具备平台提现权限 |

Grok access/refresh token属于另一上游秘密域，长期尽量只在原生Sub2API保存；授权交换到建号之间必须短生命周期加密，不能进队列普通payload或日志。

## 2. 平台会话与X登录

### 2.1 X登录算法

1. POST平台登录会话时验证Origin/站内return_to白名单和频率；生成256bit随机state与PKCE S256；nonce仅在适用OIDC协议需要时生成并验证。
2. DB保存state哈希、PKCE加密引用、auth config version、return_to、匿名浏览器绑定、expires_at及状态。工程初始TTL建议10分钟，必须小于等于正式提供方允许值；超时新建会话，不复用code。
3. 浏览器跳官方授权站，不接受自定义authorize/token地址。
4. 回调以精确redirect和state查原session，并原子CAS awaiting→exchanging；检查有效期、浏览器绑定和error响应。state被另一个会话消费时拒绝，不重用。
5. 使用正式X应用交换code，查询稳定provider subject；严格解析响应，不以邮箱/handle合并用户。
6. 本地事务upsert identity(provider,subject)→user→consumer，创建内部开户outbox；并发subject唯一冲突重读原对象，不重复消费主体。
7. 签发平台session，失效匿名登录会话；回跳固定站内页。native开户未好则显示开通中，不触发真实充值/Key生成。
8. X token如仅用于登录完成后删除；确需后续资料同步时单独批准最小scope与保留期，不默认申请offline权限。

拒绝/超时/提供方不可用/错误state均无登录副作用。交换可能成功但本地崩溃时不得盲重用code；用户重新发起登录可凭同一subject恢复。回调query全部脱敏，不把URL发给分析工具。

### 2.2 平台session规范

- 32随机字节base64url作为session secret；DB保存HMAC-SHA256索引和用户、auth_strength、创建/活动/绝对到期、revoke_at、角色版本。密钥分版本，原始secret不入库。
- cookie采用 __Host-anygrok_session；Secure、HttpOnly、Path=/、不设置Domain；SameSite=Lax适配跨站顶层OAuth回调。写请求仍校验Origin和CSRF token，不用SameSite单独代替CSRF。
- 首版工程建议闲置30分钟/绝对24小时/step-up证据5分钟，均是可审查安全配置，不是对外SLA；财务要求可收紧，任何部署放宽需审批。
- 登录成功/提权/恢复后轮换session；退出撤销服务端session并清cookie。账号/角色封禁每次高风险写前从权威状态检查；缓存不使撤销永久延迟。
- ops origin独立 __Host-anygrok_ops_session（SameSite=Strict）、独立audience与CSRF验证；普通用户会话不能被复制为ops会话。正式身份提供方回调使用独立Lax preauth事务cookie，不要求Strict主cookie随跨站回调发送。
- WebAuthn使用@simplewebauthn固定RP ID/允许origin、challenge单次、userVerification required，二次验证证据绑定actor/目标动作/受益对象。人工恢复需分权复核、延迟敏感变更和全会话撤销；不能用X昵称找回。

## 3. 原生下游用户开户：不fork的委托路径

### 3.1 创建与恢复

```text
consumer absent → provisioning → ready
                       ├→ explicit_failure（可纠正）
                       └→ result_unknown（查原对象/人工，不重复创建）
```

- 每consumer生成不可修改的内部native login标识，例如 ag_<opaque-id>@accounts.anygrok.invalid；使用保留.invalid域，只作内部用户标识，不声称真实邮箱验证、不发验证邮件。原生若不接受该格式，改为平台控制的专用域+禁止外部找回并契约测试，不伪造用户邮箱。
- 内部密码至少32随机字节，独立secret version。仅为平台创建的native user服务凭据，与用户X/Grok密码无关。secret引用记录在AnyGrok Vault/KMS/加密秘密表，凭据原文不放consumer普通行。
- 通过原生管理API创建user，balance=0、approved concurrency/rpm、group访问严格限定；创建使用固定platform operation ID，native若支持幂等则带固定key。
- 超时先按稳定内部login精确匹配查回，验证唯一user和创建参数/metadata，再保存external id；模糊q结果必须逐条精确比较，不能取第一条。多匹配或字段矛盾则manual_hold。
- 创建后原生user ID映射键含environment/instance/epoch/type/id；正常重启不换epoch，数据库重建/分叉不得重用旧引用。
- 平台事务与native写不原子：先持久化意图再调用、最后保存结果。每consumer同类写一个DB lease；lease不替代远端幂等。

### 3.2 Key委托认证顺序

1. 先使用锁定版本已提供且契约验证的native scoped admin Key管理能力；不得仅因路由名称有admin就推定可代建。
2. 若没有通用代建入口，首版组合：管理API创建内部native user→服务端原生登录→获得该user JWT/refresh→服务端调用原生/keys。原生普通路由仍检查自己的subject。
3. native backend_mode若禁用户Key/refresh，则保持关闭；内核HTTP监听loopback/private并由Caddy白名单隐藏UI/login/register/admin，外部不能自己登录native。不能为了隐藏UI打开backend_mode而破坏委托链。
4. 部署强制验证码/2FA/SSO等使平台托管用户无法合规登录时，capability native_user_delegation=unavailable，Key功能不开放；不接验证码打码、不绕认证、不修改native JWT密钥自签用户令牌。
5. native session缓存按consumer+instance+epoch+credential_version隔离，加密保存过期信息；刷新用per-consumer single-flight，过期后仅走正式refresh/login。
6. 401仅可触发认证更新。原请求如果是写且可能已生效，更新认证不自动重发原写；先检查原操作，避免新JWT actor变化绕开native幂等。

## 4. API Key创建、交付与轮换

### 4.1 创建

- 平台验证consumer ready、区域/风险许可、step-up、获准模型/分组以及Idempotency-Key。
- key创建意图保存operation ID、consumer、native group、预算/期限/IP规范、稳定name marker、digest及状态。用户输入不能携带native user_id或未批准group_id。
- Adapter以该consumer的原生JWT调用native createKey；payload只用已验证字段。不能把平台不支持的model allowlist假装写进native。
- 响应在服务端丢弃所有非白名单字段，保存外部Key ID/前缀/政策版本，明文仅以短时受控方式交付当前actor。API/日志不得打印Authorization。
- 未配置秘密保管的原生重显规则时，平台只展示一次。网络丢回执时先按稳定name marker+consumer+外部列表核实；name不保证唯一，出现歧义则全部可疑Key禁用并manual_hold，不能无界再建。
- native Key明文在内核如何保存属于来源事实；UI遮罩不证明hash存储。AnyGrok不长期额外存Key明文；如为一次性交付使用加密存储，建议TTL 5分钟/消费一次/强角色绑定，过期要求撤销后重建，不支持随意找回明文。

### 4.2 停用/撤销/轮换

- 原生接口能做到的禁用、到期、删除语义分别契约测试，不把删除等于历史消费删除。记录effective observation。
- 轮换为创建新Key→用户迁移→确认旧Key停用；默认立即撤销旧Key也可选择，重叠窗口需明确批准，不能自动产生无限新Key。
- 并发修改通过平台revision/If-Match和per-consumer写lease；内核无CAS时重新读验证并检测out-of-band改动，冲突暂停而非覆盖。
- 模型数据面只认原生Key，平台session不能调用；平台不维护第二份运行时现金余额鉴权。

## 5. 资源池与关联自消费的原生组合

首版三种分组是逻辑角色，不假定native支持嵌套组：

| 组 | 可含资源 | 可被哪些Key使用 |
|---|---|---|
| quarantine | 新授权待审核account | 无任何生产Key；禁fallback/混合调度 |
| market | 经许可/权益/隐私审核的贡献资源 | 非供给者且非已识别关联主体的market消费Key |
| official | 独立获准官方/API资源 | 供给者及关联主体的消费Key，其他consumer可选 |

平台禁止给普通用户原生group管理入口，并在native user.allowed groups/restrict public groups等可验证能力上施加约束。未被native强制的前端下拉禁用不是安全措施。

### 5.1 用户加入供给或新关联关系发现

1. 持久化consumer restriction与pool migration屏障。
2. 原生禁用其消费user/所有Key，确认并保守排空；新Key创建同时受平台屏障拒绝。
3. 将既有Key权限改为official-only、限制原生可选择组并回读；如原生不能安全变更，撤销旧Key、引导重建official Key。
4. 验证不同模型/alias/fallback/备用/媒体路径都不可达market。Key旧缓存失效/在途边界未证实前不激活供给。
5. 无可用official合格资源或无严格组能力则保持供给者消费关闭，不为兼容而回落market。
6. 才允许本人供给资源激活。已识别关联受益人同样处理。未知关联不能凭技术保证自动全发现；后续识别到时冻结新调度及相关收益并审查历史。

此方案避免在native调度器插入“排除owner”的自定义代码，代价是供给者不能消费市场池。需要供给者也自由消费market时列后续需求，不默认fork。

## 6. Grok OAuth绑定与隔离流程

### 6.1 授权会话

- 只有当前用户拥有的合格application能发起；未绑定资源时使用application/session权限SA，不要求S资源已存在。
- 正式client/scope/redirect必须已有独立许可与测试，不使用代码里默认client冒充我们的资格。
- 平台会话记录owner、application、native session ref、state哈希、callback config version、expires_at、一次性CAS；native自己的PKCE会话不暴露前端。
- 首版内核单实例控制面，避免无法证明的native多实例OAuth session共享；扩容前验证正式持久会话能力。
- 手工回传仅解析允许格式的code/state，禁止GET用户回传URL；自动回调仅用获准地址。

### 6.2 不改核的严格隔离创建

```text
验证预建隔离组不可达 → native generate auth URL → 官方授权
→ 校验平台会话 → native exchange code（秘密短时中转）
→ generic native create account，显式只绑定quarantine
→ setSchedulable(false)+回读 → 归属/权益/paid/隐私验证
→ 审核 → 准备market组绑定 → enable并回读 → active
```

锁定版本generic create与create-from-oauth不能在body设置schedulable=false；service先Create为active/schedulable=true再BindGroups，短暂ungrouped。隔离并非同事务属性，依赖所有有效Key显式standard组且调度不读ungrouped。simple、无组Key、subscription、复合/回落分支全部禁用；standard组的canUserBindGroup创建/更新/运行时校验必须真通过。以下任一不明则绑定入口blocked：

- 空group触发默认组、quarantine被生产Key选择、组fallback回落、group更新不是replace、调度候选绕开组、隔离账号自动被批量任务改组。
- group不具备严格安全意义时，不允许“先可调度创建，再立即停”。

exchange成功后native create失败，授权码不可重用。若token仅在内存则引导新授权，确保旧资源不存在；必要恢复使用加密短时secret envelope，不保存到普通outbox，过期清理并待人工确认远端状态。create超时按唯一binding marker查回，不能重复account和收益归属；marker不能替代可信上游subject。

## 7. 审核、分享和所有权冻结

资源多轴状态沿用[领域规范](<../requirements/04-domain-and-state-machines.md>)，技术上再加native synchronization status。

- 审核前验证commercial permission、正式client、upstream subject/team/product、权益scope、账号内容可见性和included-vs-paid硬阻断。仅拿token不是通过。
- 某些native字段无法表达分享窗口/自用预留/每owner限制时不显示已生效选项；worker定时停启只属于粗粒度运营功能，不冒充上游硬容量预留。
- binding epoch内owner、分润规则和资源身份不可在线改。变更必须stop→drain→封存旧epoch→新审批/新epoch，确保原生只有最终记录时仍可按确定区间映射。
- 资源当前owner只用于管理授权；收益必须引用贡献发生时的immutable owner/rule版本，晚到日志不能转给新owner。无法确定归属时held。
- native自动refresh更新凭证不创建新供给资源/新收益；不让上游健康恢复绕过用户暂停/风控屏障。

## 8. 暂停与撤销

1. 本地落pause/revoke屏障与outbox。该屏障只阻止平台控制面新操作，不假装能单独挡住原生已在途调度。
2. 调用原生setSchedulable(false)，回读确认；必要移入隔离组。超时查原状态，stop_pending不展示paused成功。
3. 等待已验证的调度缓存最大传播与最大请求期限；无全attempt API时不能声称严格检测所有在途，使用经故障测试证明的保守排空策略。若无法证明停止，关闭相关数据面维护并升级处置。
4. 暂停仅保留受保护凭证，恢复重新验证全部门禁。撤销需移除native凭证/删除原生account并按证据政策保留外部引用；上游无公开revoke端点时引导用户官方撤权并记录revocation_pending。
5. 原生删除语义是否删usage历史要核实；必要先永久归档平台凭证、映射和原日志。不能为了撤权cascade删除财务。
6. 未知撤销持续blocked，不回active；已产生应付和提现链继续存在。

## 9. 直接可执行的契约测试

| 编号 | 必须在固定native版本测试 | 失败处理 |
|---|---|---|
| AUTH-01 | 服务端内部user创建/查询/登录/refresh/keys全链，backend_mode与验证码配置 | Key delegation unavailable |
| AUTH-02 | 错consumer JWT不能管理另一Key；平台body换owner无效 | 禁止上线 |
| AUTH-03 | market/official/quarantine在所有允许模型路径、alias及fallback中隔离 | 供给池blocked |
| AUTH-04 | 创建account时quarantine独占；create-time不会默认挂生产组 | 绑定blocked |
| AUTH-05 | pause/revoke缓存、inflight、重启恢复及取消权限 | 停止操作保持pending/数据面隔离 |
| AUTH-06 | 原生用户没有公开auth/注册/兑换/管理入口；Key只能走模型白名单 | 外网边界阻断 |
| AUTH-07 | 资源token刷新不改变owner/epoch；重复授权不多建经济资源 | 风险case与held |
| AUTH-08 | 加入供给期间所有Key迁组与新Key创建竞争 | 供给者消费关闭 |

本轮仅定义测试；对应FR-ID、FR-CONS-002~005、FR-SUP-001~008、NFR-SEC及TC映射见[实施追踪](<10-implementation-and-traceability.md>)。
