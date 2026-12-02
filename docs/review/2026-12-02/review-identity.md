# review-identity：身份与安全需求独立符合性复核

日期：2026-12-02。身份 FR-ID-001～006，追加 NFR-SEC-001～003，共9项。

## 结论

**不是100%全部满足：8项 partial，1项 contradicted，0项可判完整 implemented。** 已有稳定 subject、opaque HttpOnly 会话、CSRF、部分对象归属、WebAuthn 服务和设置读写；但真实登录/开户/ops认证/验证审批与恢复/通知存在彼此独立的代码和接线缺口。关闭未获批能力是正确安全边界，不能记作功能已经完成。

本轮只读规范、业务调用路径、测试源码与历史执行日志；未修改源码、安装、执行 target 测试/build/服务/浏览器、联网、读取 runtime/真实 secret，未使用 Docker/WSL。通过 SDK subagent 独占分工，不声称运行官方 slash checker。唯一写入本报告及[结构化JSON](<D:/dev/copypaste/anygrok/docs/review/2026-12-02/review-identity.json>)。静态缺陷按具体条件描述，不认定现网可利用。

## 编号总表

| 编号 | 需求 | 判定 | 完全满足 | 独立主要缺口 |
|---|---|---|---|---|
| FR-ID-001 | X 登录、回调与稳定身份关联 | partial | 否 | ID001-G01 真实X按钮及能力接线缺失；ID001-G02 首次平台协议同意无采集和不可变记录；ID001-G03 X响应未显式校验所需scope且无错误结果状态；ID001-G04 return_to和登录会话响应契约未完成；ID001-G05 X资料只首次快照且长度与公开契约不一致；ID001-G06 X正式应用和协议审批及运行验证未确认 |
| FR-ID-002 | 平台开户与 Sub2API 消费主体同步 | partial | 否 | ID002-G01 真实注册未创建个人consumer及开户outbox；ID002-G02 生产开户worker/resolver/安全凭证生成未接线；ID002-G03 结果查询与映射确认回写闭环缺失；ID002-G04 底层契约与内部标识审批仍需真实证据 |
| FR-ID-003 | 会话查看、退出与失效 | partial | 否 | ID003-G01 最近活动字段错配且过期会话仍列为有效项；ID003-G02 会话设备信息未采集且单条撤销未提供UI；ID003-G03 退出超时无原操作可查询且已失效退出未强制需重登录；ID003-G04 退出跨标签和浏览器后退缓存清理不完整；ID003-G05 会话新鲜度政策与轮换版本尚未闭环 |
| FR-ID-004 | 敏感操作二次验证与账户恢复 | partial | 否 | ID004-G01 正式WebAuthn bootstrap审批创建入口缺失；ID004-G02 正式二次验证浏览器路径未接入；ID004-G03 恢复只是普通工单，缺核验证据及恢复后处置；ID004-G04 无法登录者没有恢复入口且因子生命周期不完整；ID004-G05 bootstrap失败/过期永久占用审批且缺风险/会话旋转；ID004-G06 恢复及验证新鲜度策略审批仍未证明 |
| FR-ID-005 | 角色、资格与账户状态门禁 | contradicted | 否 | ID005-G01 冻结身份被整体拒绝，与保留历史凭证和申诉要求冲突；ID005-G02 真实原生消费路径绕过消费角色撤销；ID005-G03 正式ops认证/入职授权链不存在；ID005-G04 细分职责矩阵被operator全权简化；ID005-G05 限制解除责任/理由与账户级门禁政策闭环缺失 |
| FR-ID-006 | 本人资料、规则记录与通知偏好 | partial | 否 | ID006-G01 资料展示和来源模型缺项；ID006-G02 本人平台协议历史没有首次来源；ID006-G03 自愿联系渠道及验证链缺失；ID006-G04 通知偏好仅存开关，实际通知投递/退订执行缺失；ID006-G05 非必要通知入口不可发现且前置审批未确认 |
| NFR-SEC-001 | 身份协议分离、一次性绑定、cookie与CSRF | partial | 否 | SEC001-G01 正式OAuth异常与配置冻结不完整；SEC001-G02 正式ops强认证与提权/恢复旋转未接入；SEC001-G03 协议安全生产验证缺失 |
| NFR-SEC-002 | 租户对象权限、高风险step-up与职责分离 | partial | 否 | SEC002-G01 原生分发遗漏权威消费角色谓词；SEC002-G02 operator全权及真实step-up/恢复闭环不足；SEC002-G03 全对象/导出/异步服务负向矩阵缺证 |
| NFR-SEC-003 | 凭证分域、存储、最小权限、轮换及秘密验证 | partial | 否 | SEC003-G01 API进程合载privileged admin/billing/read秘密；SEC003-G02 会话及托管凭证版本化轮换撤销链不足；SEC003-G03 真实秘密加密/备份/产物canary及撤销验收未证明 |

## 历史测试口径（非本轮执行）

- [verified-regressions.stdout.txt:22–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22-L41>)：api19/domain58/adapter46/native-control18/frontend26/native-runner19/WebAuthn5/http-security8；总357 passed、PG1 skipped。
- [verified-regressions.json:11–15](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.json#L11-L15>)：exitCode=0；命令结果不代表真实集成。
- [final-api-regression.stdout.txt:4–10](<D:/dev/copypaste/anygrok/docs/delivery/validation/final-api-regression.stdout.txt#L4-L10>)：API19+NativeControl18+WebAuthn5，共42 passed。
- [final-api-regression.json:13–17](<D:/dev/copypaste/anygrok/docs/delivery/validation/final-api-regression.json#L13-L17>)：exitCode=0。
- [report.json:2–32](<D:/dev/copypaste/anygrok/docs/delivery/browser/report.json#L2-L32>)：历史9项demo浏览器检查；in-memory API+HTTP loopback forwarding，不是真实X/WebAuthn/生产ops。

读取了日志及 exitCode=0，但 demo/合成 HTTP、helper 单测不能外推真实 X、WebAuthn 正向、生产 ops、PG 及通知恢复通过。日志与当前源码没有独立提交摘要证明，保留版本适用性未知。

## 逐项证据与全部缺口

### FR-ID-001 — X 登录、回调与稳定身份关联

**判定：partial。**

- 规范：[01-functional-requirements.md:24](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L24>)：访客从允许入口发起登录；后端创建一次性 state/PKCE 会话；取得稳定 X subject…首次注册保存所接受的平台协议版本与时间。
- 实现与调用证据：
  - [auth-service.ts:64–110](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L64-L110>)：真实X后端存在：固定官方地址、state/PKCE、浏览器binding、事务awaiting→exchanging、稳定x:subject关联；首次仅建user/identity，无协议；回跳固定/app。
  - [security.ts:2–9](<D:/dev/copypaste/anygrok/apps/api/src/security.ts#L2-L9>)：32字节随机token、HMAC、AES-GCM；return_to仅拒绝明显外链/反斜线换行并回退/app。
  - [settings.tsx:12–23](<D:/dev/copypaste/anygrok/apps/console/src/settings.tsx#L12-L23>)：Login只有demo处理；真实X按钮无条件disabled；AuthResult仅静态说明。
  - [auth-service.ts:22–25](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L22-L25>)：browser-context不发布x_login就绪/阻断信息。
  - [postgres-store.ts:135–178](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L135-L178>)：单状态行FOR UPDATE事务可串行化subject upsert；尚无真实PG并发验收。
  - [openapi.generated.ts:9784–9807](<D:/dev/copypaste/anygrok/packages/contracts/src/openapi.generated.ts#L9784-L9807>)：LoginSession要求login_session_id，beginX响应没有该字段。
- 现有测试断言（执行依据见上述历史日志）：
  - [api.test.ts:33](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts#L33>)：仅未配置X fail-closed。
  - [http-security.test.ts:4–9](<D:/dev/copypaste/anygrok/apps/api/src/http-security.test.ts#L4-L9>)：外部return URL回退、seal错误key等。
- 验证边界：未见真实X回调/同subject并发、错误scope、回调query日志canary测试；PG历史SKIP。

| 缺口 | 优先级 / 类型 | 影响与具体条件 | 修复建议 | 验收 |
|---|---|---|---|---|
| ID001-G01 真实X按钮及能力接线缺失 | P0 / wiring_missing | 即使X配置和审批齐全，正常登录页面仍不能发起真实流程。 | 由服务端发布X就绪/原因，前端调用/auth/x/sessions并跳官方URL；ops另走正式认证。 | 获批配置启用真实按钮；未配置显示真实原因；不得走demo。 |
| ID001-G02 首次平台协议同意无采集和不可变记录 | P0 / code_missing | 真实注册未保存协议版本、摘要和accepted_at；demo边界勾选也未提交为平台协议。 | 登录前展示获批协议，带冻结版本/同意证明入注册事务。 | 首次X注册能查询不可覆盖协议历史；缺同意拒注册。 |
| ID001-G03 X响应未显式校验所需scope且无错误结果状态 | P0 / code_missing | token仅检查access_token，profile仅校验数字id；取消/交换失败无可追踪cancel/expired/unknown结果。 | 对正式协议规定scope及响应严格验证；单次事务终态与非秘密结果引用落库，失败清敏感query。 | scope不足不得建会话；取消/超时/重放明确结果；交换不明不可盲重用code。 |
| ID001-G04 return_to和登录会话响应契约未完成 | P1 / wiring_missing | 保存returnTo后completeX忽略，始终跳/app；beginX不返回必须login_session_id且自定义handler绕过header验证/幂等层。 | 按冻结站内白名单使用returnTo；返回login_session_id并执行约定头/幂等验证。 | 合法目标精确回跳；站外目标拒绝/批准降级；同键重复begin只得原事务；响应通过真实契约校验。 |
| ID001-G05 X资料只首次快照且长度与公开契约不一致 | P1 / code_missing | 已有关联身份登录不更新允许资料/来源/登录时间；初次name截120而UserView max80，长名称可能使控制台/me验证BAD_RESPONSE。 | 使用公开字段限制，分离用户展示名与X来源资料并记录更新时间/最近登录。 | 81~120字名称不破坏/me；同subject改昵称仍同主体且资料来源可查。 |
| ID001-G06 X正式应用和协议审批及运行验证未确认 | P0 / external_approval | 本轮未读取真实配置，不能据源码认定client/redirect/scope获批或协议已打通。 | 由责任人提供最小scope/回调/告知批准与受控契约证据。 | 审批绑定具体应用/范围，完成真实受控正负向验收。 |

搜索和入口范围（只代表所列范围，不以未找到外推全库绝对不存在）：
- 模式 `beginX|completeX|xApproved`；范围 `apps/api/src`；结果：真实handler仅auth-service；app.ts77接线。
- 模式 `agreements|lastLogin|last_login`；范围 `packages/domain/src + apps/api/src`；结果：平台首次协议写入未找到；agreements唯一业务赋值是supply.ts20的simulation_supply。
- 模式 `Login + 使用 X 登录`；范围 `apps/console/src/settings.tsx`；结果：无条件disabled，无beginX调用。

未知：
- X客户端获批范围/真实服务器返回scope语义未验证。
- 真实PG同subject多实例并发未执行。
- X/Grok分离在本身份路径未触发供给；未据此宣称整个供给协议已验收。

### FR-ID-002 — 平台开户与 Sub2API 消费主体同步

**判定：partial。**

- 规范：[01-functional-requirements.md:34](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L34>)：创建平台用户及个人消费主体；持久化内核同步任务；幂等建立零初始消费额度的 Sub2API 下游 user；保存环境/实例/对象类型/外部 ID 映射；只有确认映射可用才展示消费功能 ready。
- 实现与调用证据：
  - [auth-service.ts:99–110](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L99-L110>)：真实X首次consumerId=null且只建user/identity，无consumer/outbox。
  - [state.ts:19–40](<D:/dev/copypaste/anygrok/packages/domain/src/state.ts#L19-L40>)：只有createDemoUser创建ready消费主体；有明确simulation标记。
  - [personal.ts:20–23](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L20-L23>)：getProvisioning只读既有consumer；absent时固定CURRENCY_POLICY_UNAPPROVED，无任务推进。
  - [client.ts:75–112](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L75-L112>)：底层createConsumer零余额/受限组及精确alias查询确实存在。
  - [native-runner.ts:193–238](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L193-L238>)：runner可claim并调用注入resolver；没有默认生产resolver。
  - [native-runner.ts:249–253](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L249-L253>)：provision需预存passwordSecretRef才能调用createConsumer。
  - [main.ts:16–29](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L16-L29>)：正式worker只在demo执行tick，未实例化NativeRunner。
  - [engine.ts:149–165](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L149-L165>)：applyNativeOutcome连confirmed都保持result_unknown/manual_hold，不应用consumer映射。
  - [native-runtime.ts:56–76](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L56-L76>)：API只消费预先存在native_alias/password_ref/id/instance/epoch映射。
- 现有测试断言（执行依据见上述历史日志）：
  - [native-runner.test.ts:38–48](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.test.ts#L38-L48>)：已执行合成runner测试含success仍held、unknown不重发、missing password不发送。
  - [client.test.ts:25–32](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.test.ts#L25-L32>)：合成HTTP超时/401/重复payload dispatch防重。
  - [client.test.ts:46–47](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.test.ts#L46-L47>)：精确alias及歧义查找测试。
- 验证边界：没有从真实X注册→持久任务→真实worker→映射ready的端到端历史证据；不能把适配器接口存在当闭环完成。

| 缺口 | 优先级 / 类型 | 影响与具体条件 | 修复建议 | 验收 |
|---|---|---|---|---|
| ID002-G01 真实注册未创建个人consumer及开户outbox | P0 / wiring_missing | 真实新用户永久停在consumer absent，底层createConsumer不会被注册调用。 | 在稳定身份事务创建唯一consumer及固定业务键开户意图。 | 重复注册/同subject并发仅一个consumer和任务；零初始额度；不建上游account。 |
| ID002-G02 生产开户worker/resolver/安全凭证生成未接线 | P0 / wiring_missing | worker.main无NativeRunner；无稳定alias/随机托管密码生成和secret put的业务路径。 | 实现批准的内部alias政策、独立秘密存储和生产受限worker resolver，并只领取开户任务。 | 真实worker读取原任务且密码不进普通状态；未审批内部标识不开。 |
| ID002-G03 结果查询与映射确认回写闭环缺失 | P0 / code_missing | alias查询是底层能力但没有业务调用；confirmed也保持held，不能进入ready，丢回执不能查回原户并恢复。 | 添加能力专属verifier，用原稳定alias精确查回并校验创建参数，持久化完整ExternalRef与ready/sync_failed/unknown状态。 | 成功丢回执只查原对象不重建；多匹配manual_hold；映射含环境/实例/epoch/type/id；ready需回读证明。 |
| ID002-G04 底层契约与内部标识审批仍需真实证据 | P0 / external_approval | 模拟零余额、组限制和接口测试不能证明指定内核部署可用。 | 关闭DEC-003/017等并提供固定内核建户/委托/秘密隔离受控证据。 | 批准后真实新户balance0、归属正确、无上游account增长；未ready禁Key/付款而安全设置可用。 |

搜索和入口范围（只代表所列范围，不以未找到外推全库绝对不存在）：
- 模式 `provision|createConsumer|findConsumerByAlias`；范围 `apps/api/src + apps/worker/src + packages/domain/src`；结果：API注册无provision；runner只有注入接口/测试实例；worker main未用runner；业务域无alias查询调用。
- 模式 `native_alias|native_password_ref`；范围 `packages/domain/src`；结果：没有生成/写映射路径。
- 模式 `consumerId|outbox`；范围 `apps/api/src/auth-service.ts:99-110`；结果：仅consumerId:null；无consumer/outbox写。

未知：
- 没有读取runtime映射、secret或真实DB；不确认现网是否人工预建户。
- 原生没有强幂等/权威查询时的native_limitation由原生契约负责人详列；此处代码缺口不能归咎原生。

### FR-ID-003 — 会话查看、退出与失效

**判定：partial。**

- 规范：[01-functional-requirements.md:44](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L44>)：本人会话列表，查看脱敏设备/最近活动/当前会话标识；可退出当前会话或撤销其他本人会话；后端失效会话并清除客户端敏感缓存。
- 实现与调用证据：
  - [auth-service.ts:26–47](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L26-L47>)：opaque token HMAC索引、24h绝对/30m闲置失效、每60s写lastSeenAt、HttpOnly/Secure及app/ops cookie分离。
  - [auth-service.ts:55–57](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L55-L57>)：logout服务端标revokedAt再清cookie；无Key删除。
  - [personal.ts:24–38](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L24-L38>)：会话列表/撤销按userId+audience筛选，公开session_id非hash；列表却读取lastSeen非lastSeenAt，未排除过期。
  - [public-fields.ts:94–103](<D:/dev/copypaste/anygrok/packages/domain/src/public-fields.ts#L94-L103>)：Session公开白名单不含秘密。
  - [session.tsx:24–35](<D:/dev/copypaste/anygrok/apps/console/src/session.tsx#L24-L35>)：401及收到BroadcastChannel消息清Query缓存；数据query key带user/audience/scope。
  - [App.tsx:40–44](<D:/dev/copypaste/anygrok/apps/console/src/App.tsx#L40-L44>)：退出确认成功只clearContext+全页跳/login；没有广播其他标签退出。
  - [settings.tsx:29–33](<D:/dev/copypaste/anygrok/apps/console/src/settings.tsx#L29-L33>)：Security只提供others，无单会话撤销动作。
- 现有测试断言（执行依据见上述历史日志）：
  - [api.test.ts:36](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts#L36>)：历史已执行：logout后原cookie访问/me=401。
  - [domain.test.ts:99](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L99>)：不公开session hash。
  - [frontend.test.ts:19](<D:/dev/copypaste/anygrok/apps/console/src/frontend.test.ts#L19>)：queryKey不同user/audience/scope隔离。
- 验证边界：未见跨用户会话读取/撤销全矩阵、最近活动字段、idle/绝对过期列表、logout丢回执、多标签/后退/bfcache敏感页自动测试。

| 缺口 | 优先级 / 类型 | 影响与具体条件 | 修复建议 | 验收 |
|---|---|---|---|---|
| ID003-G01 最近活动字段错配且过期会话仍列为有效项 | P1 / code_missing | AuthService写lastSeenAt，listSessions读lastSeen，活跃会话显示创建时间；列表只排revoked不排expires/idle。 | 统一lastSeenAt/last_active_at模型；列表按批准策略显式标expired或过滤。 | 模拟活动推进后显示真实新时间；过期/idle条目不冒充可用会话。 |
| ID003-G02 会话设备信息未采集且单条撤销未提供UI | P1 / wiring_missing | 所有会话退回Browser session，不足以辨认设备；API one已实现但安全页只能撤所有others。 | 采集最小化脱敏设备标签/必要时间；为本人session提供确认后的单条撤销。 | 多设备会话可区分且不泄完整IP/UA秘密；A不能撤B。 |
| ID003-G03 退出超时无原操作可查询且已失效退出未强制需重登录 | P1 / code_missing | logout绕过通用幂等/operation层，不调用required actor；丢回执后前端uncertain无可用原操作，旧cookie重POST也signed_out:true。 | 定义经批准的幂等退出/状态核验契约；超时能核对原session已撤销，不声称所有远端已退出。 | 注入提交后断响应可核验原退出；过期会话遵循需重登录契约。 |
| ID003-G04 退出跨标签和浏览器后退缓存清理不完整 | P1 / wiring_missing | 当前tab全页跳转会清JS内存，但其他已打开tab只在401/60s context刷新后发现；logout不发送已有BroadcastChannel事件。 | 统一logout/失效广播，隐藏私有视图并取消请求/清query和一次secret；pageshow复核会话。 | logout后另一tab及后退立即无可操作私有敏感内容；网络失败仍显示未确认。 |
| ID003-G05 会话新鲜度政策与轮换版本尚未闭环 | P1 / code_missing | 24h/30m硬编码，未见审批版本和session key版本/角色版本；issueSession新增会话不轮换已有会话。 | 将获批TTL/旋转策略版本化；登录/提权/恢复轮换并审计，旧key版本安全失效。 | 配置未审批不称生产ready；轮换后旧会话按策略失效，API Key不被默认撤销。 |

搜索和入口范围（只代表所列范围，不以未找到外推全库绝对不存在）：
- 模式 `lastSeen|deviceLabel|revokedAt`；范围 `apps/api/src/auth-service.ts + packages/domain/src/personal.ts`；结果：写lastSeenAt/读lastSeen；未采集deviceLabel。
- 模式 `BroadcastChannel|auth/logout`；范围 `apps/console/src/App.tsx + settings.tsx + session.tsx`；结果：登录发送session_changed；logout不发送；接收方存在。
- 模式 `logout|session revoke`；范围 `tests/integration/api.test.ts + packages/domain/src/domain.test.ts`；结果：只发现logout旧cookie与hash不泄漏测试；无上述列表/多标签场景。

未知：
- 本轮未运行浏览器，bfcache实际残留没有动态观测；报告仅确认缺主动处理及验证。
- 不把跨标签短时显示残留夸大为越权访问：后端撤销检查存在。

### FR-ID-004 — 敏感操作二次验证与账户恢复

**判定：partial。**

- 规范：[01-functional-requirements.md:54](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L54>)：敏感动作前验证当前会话及step-up；恢复申请进入可追踪工单，由受权人员核验，批准后撤销有风险会话并通知用户。
- 实现与调用证据：
  - [webauthn-service.ts:10–39](<D:/dev/copypaste/anygrok/apps/api/src/webauthn-service.ts#L10-L39>)：真实SimpleWebAuthn RP/origin/UV签名验证、challenge原子claim、计数CAS、grant绑定用户/session/action/target/digest；存在独立approval消费。
  - [app.ts:96–104](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L96-L104>)：API接入原生WebAuthn与enrollment服务。
  - [context.ts:64–70](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L64-L70>)：领域敏感grant按actor/session/action/target/command digest一次消费。
  - [native-control.ts:83–89](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L83-L89>)：native grant拒simulation且再次绑定意图后消费。
  - [webauthn-service.ts:12–27](<D:/dev/copypaste/anygrok/apps/api/src/webauthn-service.ts#L12-L27>)：初次/新增因子都要求gate bootstrap；reserved_by无超时/失败释放。
  - [api.ts:100–138](<D:/dev/copypaste/anygrok/apps/console/src/api.ts#L100-L138>)：所有敏感UI useCommand只调用demoStepUp，native直接503。
  - [settings.tsx:29–33](<D:/dev/copypaste/anygrok/apps/console/src/settings.tsx#L29-L33>)：通行密钥注册无条件disabled；无正式认证器/恢复流程UI。
  - [personal.ts:71–100](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L71-L100>)：requestRecovery丢弃输入，只建普通identity ticket；无RecoveryCase。
  - [registry.ts:191–204](<D:/dev/copypaste/anygrok/packages/domain/src/registry.ts#L191-L204>)：恢复申请位于/me，仍需已认证身份。
- 现有测试断言（执行依据见上述历史日志）：
  - [webauthn.test.ts:8–13](<D:/dev/copypaste/anygrok/tests/integration/webauthn.test.ts#L8-L13>)：5个历史测试只测无approval/已消费/并发占用/自批/无factor拒绝，审批数据由测试直接seed。
  - [api.test.ts:20](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts#L20>)：HTTP成功只为demo签名和demo Key。
- 验证边界：没有真实注册/assertion成功、counter异常处置、bootstrap审批入口、恢复审核→撤销旧session/grant→已验证渠道通知的历史端到端证据。

| 缺口 | 优先级 / 类型 | 影响与具体条件 | 修复建议 | 验收 |
|---|---|---|---|---|
| ID004-G01 正式WebAuthn bootstrap审批创建入口缺失 | P0 / wiring_missing | 只读取state.gates中的approved记录；正常操作员无法经产品申请/审核/签发该记录，不能凭既有后端代码完成注册。 | 实现受权申请/独立复核/签发/到期/撤销审批入口，并带身份、用途、policy审计。 | 不改DB seed也能完成独立审批→一次注册；申请/审核人不得同人；过期/撤销拒绝。 |
| ID004-G02 正式二次验证浏览器路径未接入 | P0 / wiring_missing | 就算服务器有真实凭证，native所有requiresStepUp按钮先走demoStepUp并503；注册按钮恒disabled。 | 前端接入SimpleWebAuthn登记/assertion及正式begin/verify，将获准动作规范化意图与grant传写接口。 | native下真实UV成功后执行对应动作；A/异session/异动作/异对象/变更意图复用全拒。 |
| ID004-G03 恢复只是普通工单，缺核验证据及恢复后处置 | P0 / code_missing | requestRecovery忽略contact_channel_ref/reason_code，却固定写verified contact文案；无证据补充/拒绝/独立审核/批准执行/旧因子及风险session撤销/通知。 | 实现RecoveryCase及批准标准、职责分离、延迟敏感变更、全部相关grant/session与旧恢复材料失效；通知已验证渠道。 | 不足证据进入补充或拒绝；获准恢复后原session与grant不可用；无秘密进入通知/审计。 |
| ID004-G04 无法登录者没有恢复入口且因子生命周期不完整 | P0 / wiring_missing | /me/recovery需有效登录，登录页无恢复；无因子列表/撤销/另一因子恢复；不要求OTP本身，但必需恢复能力未实现。 | 提供获批低权限恢复申请通道；现有因子管理需CSRF+既有因子/独立恢复政策。 | 丢全部因子或X暂不可用可进入待核验流程而非被迫已有session；不能直接获得敏感权限。 |
| ID004-G05 bootstrap失败/过期永久占用审批且缺风险/会话旋转 | P1 / code_missing | begin写reserved_by；claim先verifying，验证失败不收尾；没有重新授权/释放路径；正计数异常仅通用错误，无风险case；成功未轮换session。 | 终结失败/过期仪式并受控释放或重发审批，记录风险及counter冲突；批准的提权/恢复执行session旋转。 | 关闭登记后能经安全流程重发而不手工改状态；重放仍拒；异常风险可追踪。 |
| ID004-G06 恢复及验证新鲜度策略审批仍未证明 | P0 / external_approval | 5min TTL硬编码，bootstrap强审批不能代替获批恢复/等待/动作矩阵。 | 责任人冻结DEC-014/021，明确actor/action/beneficiary/revision/audience范围、TTL与等待政策。 | 未批策略保持关闭且明示原因；批准与版本变更可追溯。 |

搜索和入口范围（只代表所列范围，不以未找到外推全库绝对不存在）：
- 模式 `webauthn_bootstrap|bootstrap_approval`；范围 `apps/api/src + packages/domain/src + apps/worker/src`；结果：只见服务消费与测试seed；无创建/审核生产入口。
- 模式 `RecoveryCase|recovery|contact_channel`；范围 `packages/domain/src + apps/api/src + apps/worker/src`；结果：requestRecovery只有普通ticket；无RecoveryCase与执行者。
- 模式 `Native step-up|demoStepUp`；范围 `apps/console/src/api.ts:100-138 + settings.tsx:29`；结果：所有敏感命令走demo，正式UI未接线。

未知：
- 恢复证据/冷却期/动作矩阵外部审批本轮不读取。
- 真实设备签名/同步passkey counter行为未动态验证。
- bootstrap强审批属更严格设计，但因完整恢复/审批流缺失仍不能判功能已实现。

### FR-ID-005 — 角色、资格与账户状态门禁

**判定：contradicted。**

- 规范：[01-functional-requirements.md:67](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L67>)：直接调用隐藏页面接口仍被后端限制…管理员角色撤销后管理接口不可继续使用；被冻结用户仍可按政策看本人既有凭证和提交申诉，不能悄悄执行受限写动作。
- 实现与调用证据：
  - [auth-service.ts:29–41](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L29-L41>)：身份来自权威state而非cookie自报；但任何非active用户统一401，连本人历史/申诉也不能取actor。
  - [engine.ts:21–46](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L21-L46>)：领域再次强制active；ops operator绕过每条scope，其余角色按字面permission检查。
  - [context.ts:13–32](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L13-L32>)：consumer/supplier归属和ready/barrier；供给身份不自动允许其他买方读取。
  - [app.ts:101–112](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L101-L112>)：native facade及WebAuthn在领域权限层前分发。
  - [native-control.ts:64–75](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L64-L75>)：native mapping有归属/ready，但没有consumer/supplier角色检查。
  - [auth-service.ts:49–54](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L49-L54>)：只有demo可issue ops；真实beginX明确拒ops且completeX只发app会话。
  - [ops.ts:193–210](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L193-L210>)：有审计紧停和普通工单升级，无账户角色限制解除完整入口。
- 现有测试断言（执行依据见上述历史日志）：
  - [domain.test.ts:72–76](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L72-L76>)：合成非本人quote、伪造ops/audience及禁止profile改角色。
  - [api.test.ts:27–30](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts#L27-L30>)：demo ops独立origin/cookie与串CSRF拒绝。
- 验证边界：没有suspended仍历史只读/可申诉、原生消费角色实时撤销、真实ops登录及最小角色负向矩阵。

| 缺口 | 优先级 / 类型 | 影响与具体条件 | 修复建议 | 验收 |
|---|---|---|---|---|
| ID005-G01 冻结身份被整体拒绝，与保留历史凭证和申诉要求冲突 | P0 / code_missing | 用户状态suspended/closed时AuthService.actor和Engine全部拒绝，/me、历史凭证、support/recovery亦不可达；这不是只有缺测试。 | 分离authentication与action authorization，冻结后保留获批只读历史和申诉scope、拒受限写，展示限制范围。 | suspended可读本人获准历史/建申诉，不能新Key/授权/资金；A仍不能读B。 |
| ID005-G02 真实原生消费路径绕过消费角色撤销 | P0 / code_missing | 条件：用户active、已ready映射保留、consumer/supplier角色被移除；native facade在Engine前处理且#mapping无角色判定，仍可读balance/keys/usage。写另需有效grant及policy，不声称现网可利用。 | 在所有native/WebAuthn分发前统一权威RBAC/资格predicate并重新检查；读写按动作范围处理。 | 撤销消费角色后保留旧cookie/native映射也不能调用被撤销接口；允许的历史scope单独定义。 |
| ID005-G03 正式ops认证/入职授权链不存在 | P0 / wiring_missing | demo ops明确不能生产；X begin拒ops，complete只issue app；无正式IdP/preauth/强因子ops session签发路径。 | 实现独立已批准人员IdP/认证与强因子、独立preauth和ops cookie，不提升普通X会话。 | 生产正式人员能经批准入口登录；普通app cookie不可复用；撤销角色即时生效。 |
| ID005-G04 细分职责矩阵被operator全权简化 | P0 / code_missing | Engine对operator直接跳过所有def.permissions；同一operator可列audit/config/risk/payout等；noSelf可挡部分自审，但不等于客服/审计/财务职责分离。 | 冻结可审计角色→权限矩阵，operator不隐含所有ops范围；审批/经办/审计分别检查。 | 客服不能财务review；审计只读；经办不得自审；角色撤销后每请求重新判定。 |
| ID005-G05 限制解除责任/理由与账户级门禁政策闭环缺失 | P1 / code_missing | 现有emergency scope和risk对象不能代替user/consumer地区资格、限制范围及解封审批。 | 建立账户/模块限制记录、理由、责任人、政策版本、申诉和分权解除。 | 每个模块拒绝理由可见；解除有获权责任与审计，历史不删改。 |

搜索和入口范围（只代表所列范围，不以未找到外推全库绝对不存在）：
- 模式 `user.status|ACCOUNT_RESTRICTED`；范围 `apps/api/src/auth-service.ts + packages/domain/src/engine.ts + replay.ts`；结果：无保留查询/申诉例外；native#mapping同样全拒非active。
- 模式 `issueSession|beginX|ops.*login`；范围 `apps/api/src`；结果：ops只demo；无正式ops入口。
- 模式 `operator|def.permissions|roles`；范围 `packages/domain/src/engine.ts + apps/api/src/native-control.ts`；结果：operator通配；native mapping不检查consumer/supplier角色。

未知：
- 冻结保留查阅的精确政策尚待审批，但当前全拒明显不能满足“仍可…提交申诉”。
- 真实管理员/consumer角色数据未读取，不宣称已发生角色撤销绕过。

### FR-ID-006 — 本人资料、规则记录与通知偏好

**判定：partial。**

- 规范：[01-functional-requirements.md:74](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L74>)：查看稳定内部身份、X账号脱敏信息、注册/最近登录时间与协议接受记录；修改允许展示资料并验证联系渠道；按类型管理非必要通知偏好，查看验证结果。
- 实现与调用证据：
  - [auth-service.ts:48–58](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L48-L58>)：本人userView提供稳定ID/name/locale/timezone/createdAt；不返回X脱敏资料/最近登录；user稳定subject不在可改字段。
  - [personal.ts:11–19](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L11-L19>)：display_name/locale白名单、revision更新；稳定身份/受益者不变。
  - [personal.ts:40–52](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L40-L52>)：本人通知偏好persist、security/financial必要开关true，协议本人筛选。
  - [settings.tsx:24–40](<D:/dev/copypaste/anygrok/apps/console/src/settings.tsx#L24-L40>)：资料页只有内部ID+显示名+协议列表；偏好页两可选开关，无联系渠道和验证结果。
  - [supply.ts:20](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L20>)：唯一agreement写入是simulation_supply，不是首次平台条款。
  - [concurrency.ts:9–26](<D:/dev/copypaste/anygrok/packages/domain/src/concurrency.ts#L9-L26>)：profile和preferences CAS/If-Match。
  - [App.tsx:32–46](<D:/dev/copypaste/anygrok/apps/console/src/App.tsx#L32-L46>)：notification路由存在但账户导航无其入口。
- 现有测试断言（执行依据见上述历史日志）：
  - [domain.test.ts:76](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L76>)：禁止profile角色变更并回滚。
  - [domain.test.ts:105](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L105>)：profile同键重放不受旧If-Match误伤。
- 验证边界：未见联系渠道验证、必要通知实际送达、营销撤订不再发送、X资料来源/更新时间、协议不可覆盖的端到端历史证据。

| 缺口 | 优先级 / 类型 | 影响与具体条件 | 修复建议 | 验收 |
|---|---|---|---|---|
| ID006-G01 资料展示和来源模型缺项 | P1 / code_missing | X脱敏account/头像handle来源、最近登录/同步状态未存取；注册时间虽API扩展存在但Profile未显示。 | 增加受控源资料、last_login_at/source/observed_at；前端展示注册/最近登录及同步失败旧值。 | 同subject资料更新不迁移归属；邮箱空正常展示；失败保留原来源时间。 |
| ID006-G02 本人平台协议历史没有首次来源 | P1 / wiring_missing | listAgreements与表格能读，但真实X注册无平台同意记录；不能用simulation_supply当平台协议证据。 | 与ID001-G02共用不可变平台同意记录并提供历史查询。 | 真实首次接受版本/摘要/时间可读，更新资料不能覆盖协议。 |
| ID006-G03 自愿联系渠道及验证链缺失 | P1 / code_missing | 没有联系资料创建/验证/结果记录，更无法保证未验证渠道不承担唯一恢复责任。 | 按批准隐私政策实现contact channel pending/verified状态、验证单次性和恢复资格。 | 未验证不能显示已验证；验证失败保留旧值并提示；新地址不能自证恢复。 |
| ID006-G04 通知偏好仅存开关，实际通知投递/退订执行缺失 | P1 / wiring_missing | 安全/财务checkbox标必要不等于真实送达；worker/domain搜索未见通知事件与渠道消费；marketing关闭没有发送侧执行证据。 | 接通知outbox、已验证渠道和分类发送策略；必要通知独立于营销偏好。 | 关闭marketing后营销发送被阻止；安全/合同/必要财务通知仍实际送达且脱敏审计。 |
| ID006-G05 非必要通知入口不可发现且前置审批未确认 | P2 / wiring_missing | 路由存在但导航无通知页链接；可用渠道/隐私/必要通知政策未被本轮证实。 | 提供设置导航并呈现渠道/验证状态；责任人发布批准隐私及通知分类。 | 普通用户无需猜URL能访问偏好；不得提供误导总开关。 |

搜索和入口范围（只代表所列范围，不以未找到外推全库绝对不存在）：
- 模式 `notification|Notification|contact_channel|lastLogin|last_login`；范围 `apps/api/src + apps/worker/src + packages/domain/src`；结果：仅preferences读写/public fields；无业务通知dispatcher/contact模型和最近登录写入。
- 模式 `agreements`；范围 `packages/domain/src + apps/api/src`；结果：真实认证无写入；供给demo写一条。
- 模式 `Profile|Notifications`；范围 `apps/console/src/settings.tsx + App.tsx`；结果：显示名、协议表及两个开关；无contact；仅路由未导航。

未知：
- 真实外部通知渠道、隐私批准与送达无读取；不声称实际营销被错误发送。
- 联系验证尚无代码，不能以“不允许未验证恢复”阻断替代功能完整。

### NFR-SEC-001 — 身份协议分离、一次性绑定、cookie与CSRF

**判定：partial。**

- 规范：[06-quality-and-acceptance.md:24](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L24>)：身份会话、X登录与Grok资源授权独立；state/PKCE…精确回调、会话单次性、过期和跨主体绑定正确；Web会话HttpOnly/Secure，写操作CSRF防护。
- 实现与调用证据：
  - [auth-service.ts:13–47](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L13-L47>)：app/ops独立opaque cookie、CSRF exact Origin+session token+Fetch Metadata；production Secure/HttpOnly，state HMAC。
  - [auth-service.ts:64–110](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L64-L110>)：X官方URL/PKCE/binding/expiry/原子claim；scope/profile响应校验及回调结果失败态不完整。
  - [app.ts:55–65](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L55-L65>)：全API no-store、精确CORS。
  - [config.ts:34–59](<D:/dev/copypaste/anygrok/apps/api/src/config.ts#L34-L59>)：production HTTPS/native/PG与key长度强制；TTL及key版本无审批数据。
  - [exception-filter.ts:17–22](<D:/dev/copypaste/anygrok/apps/api/src/exception-filter.ts#L17-L22>)：错误白名单但OAuth callback异常直接JSON，无清query重定向。
- 现有测试断言（执行依据见上述历史日志）：
  - [api.test.ts:25–36](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts#L25-L36>)：demo CSRF/cookie/appops隔离/logout。
  - [http-security.test.ts:4–9](<D:/dev/copypaste/anygrok/apps/api/src/http-security.test.ts#L4-L9>)：安全helper测试。
- 验证边界：真实OAuth协议错误/重放/跨session/错scope/日志canary；Secure HTTPS浏览器；多实例DB未获历史证明。

| 缺口 | 优先级 / 类型 | 影响与具体条件 | 修复建议 | 验收 |
|---|---|---|---|---|
| SEC001-G01 正式OAuth异常与配置冻结不完整 | P0 / code_missing | state/session绑定部分成立，但未显式验证scope、未保存auth config version/purpose/audience，失败query未重定向清理；单布尔批准不能证明精确部署批准。 | 完成协议响应/绑定及配置版本、终态结果和敏感query清理；严格限定批准redirect与站内target。 | 错state/过期/重放/串号/scope不足全无会话；日志/结果页无code/token；callback回无秘密303。 |
| SEC001-G02 正式ops强认证与提权/恢复旋转未接入 | P0 / wiring_missing | 独立cookie保护不等于有正式认证签发/强因子；风险恢复后旧session处置未实现。 | 完成ID004/ID005闭环和获批会话策略；独立Lax preauth不借Strict主cookie。 | 正式ops可登录且不能借app会话；提权/恢复旋转与旧会话失效有历史正负向证据。 |
| SEC001-G03 协议安全生产验证缺失 | P0 / verification_missing | 已有357/42 pass覆盖模拟/helper，不覆盖真实X/Grok及正式恢复；PG明确skip。 | 在批准隔离环境按TC001/002及会话负向矩阵补证，不需要本轮运行。 | 证据绑定版本/配置/真实路径，区分demo与生产，不把NOT_RUN算PASS。 |

搜索和入口范围（只代表所列范围，不以未找到外推全库绝对不存在）：
- 模式 `state|scope|audience|returnTo|exchanging`；范围 `apps/api/src/auth-service.ts`；结果：找到一次性binding实现；无scope显式判定/config version/失败终态。
- 模式 `cookie|csrf`；范围 `tests/integration/api.test.ts + http-security.test.ts`；结果：仅demo/helper及未配置X关闭。

未知：
- 无真实配置/网络/日志读取；不判定已泄漏code或token。
- Grok正式协议实现由供给负责人覆盖；此NFR不以X路径外推其通过。

### NFR-SEC-002 — 租户对象权限、高风险step-up与职责分离

**判定：partial。**

- 规范：[06-quality-and-acceptance.md:25](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L25>)：所有API、日志详情、导出、下载、异步任务与服务委托执行租户/对象归属和RBAC；高风险资金操作step-up、职责分离和双人复核。
- 实现与调用证据：
  - [context.ts:24–29](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L24-L29>)：owned统一本人谓词及公开DTO。
  - [personal.ts:84–95](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L84-L95>)：operation/export/download检查owner及audience/到期。
  - [engine.ts:21–46](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L21-L46>)：领域角色门禁但operator全权。
  - [app.ts:101–112](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L101-L112>)：真实facade先于领域RBAC分发。
  - [native-control.ts:64–89](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L64-L89>)：native归属与grant绑定有实现，但缺角色检查。
  - [ops.ts:28–40](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L28-L40>)：部分noSelf获批和quote绑定；不是完整职责矩阵。
  - [ops.ts:95–100](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L95-L100>)：结算发布反自批。
  - [ops.ts:222–229](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L222-L229>)：adjustment禁止创建人自批。
- 现有测试断言（执行依据见上述历史日志）：
  - [domain.test.ts:72–80](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L72-L80>)：跨用户quote、伪造ops、禁止profile角色、demo敏感Key无grant拒。
  - [domain.test.ts:115](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L115>)：supplier自审拒。
- 验证边界：现有合成负向不覆盖全部角色/对象/委托；无消费角色移除→native拒绝、正式恢复、真实资金多角色全矩阵。

| 缺口 | 优先级 / 类型 | 影响与具体条件 | 修复建议 | 验收 |
|---|---|---|---|---|
| SEC002-G01 原生分发遗漏权威消费角色谓词 | P0 / code_missing | 同ID005-G02；active既有映射用户撤消费角色后，真实facade读接口不经domain消费角色检查。 | 统一入口RBAC并在调用/回写前复核当前资格。 | 移除角色后旧session与映射不能继续被撤销范围；service也只限获批方法/subject。 |
| SEC002-G02 operator全权及真实step-up/恢复闭环不足 | P0 / code_missing | operator通配跳scope；前端正式step-up未接；恢复不具分权审批。 | 实现批准角色矩阵和ID004/005正式认证审批，不把noSelf等于双人全矩阵。 | 客服/审计/经办/复核有独立负向结果；step-up绑定scope且不可跨主体复用。 |
| SEC002-G03 全对象/导出/异步服务负向矩阵缺证 | P0 / verification_missing | 本次只读范围能确认部分owned/DTO，不能据几例测试声称所有API与任务均符合。 | 补每类对象详情/导出/下载/服务委托及异步任务归属矩阵，记录查询与副作用。 | A/B及角色撤销/对象版本变化/任务执行时重鉴权均有历史证据。 |

搜索和入口范围（只代表所列范围，不以未找到外推全库绝对不存在）：
- 模式 `owned|audience|user_id`；范围 `packages/domain/src/personal.ts + context.ts`；结果：当前操作/导出路径有owner/audience谓词。
- 模式 `roles|permissions`；范围 `packages/domain/src/engine.ts + apps/api/src/native-control.ts`；结果：领域有消费角色门禁，native没有；operator通配。
- 模式 `noSelf|SELF_APPROVAL`；范围 `packages/domain/src/ops.ts`；结果：部分动作自审限制存在；不能扩推全部职责矩阵。

未知：
- 全部金融/供给异步路径和DTO由各独占负责人复核，本条不声称穷尽。
- 没有证明具体跨租户数据泄露；已确认是指定角色撤销条件的RBAC缺口。

### NFR-SEC-003 — 凭证分域、存储、最小权限、轮换及秘密验证

**判定：partial。**

- 规范：[06-quality-and-acceptance.md:26](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L26>)：凭证分域、安全存储、最小权限、轮换和撤销；浏览器产物/代码/日志/错误/普通测试数据不含秘密；核实内核凭证与备份的真实加密路径。
- 实现与调用证据：
  - [security.ts:2–7](<D:/dev/copypaste/anygrok/apps/api/src/security.ts#L2-L7>)：session token HMAC与OAuth verifier AES-GCM；使用同sessionKey派生，未见版本keyring。
  - [auth-service.ts:47–48](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L47-L48>)：会话公开投影不含token；DB存HMAC索引而非secret。
  - [exception-filter.ts:17–22](<D:/dev/copypaste/anygrok/apps/api/src/exception-filter.ts#L17-L22>)：通用异常不返回原始内部error。
  - [native-runtime.ts:24–47](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L24-L47>)：原生秘密独立key AES-GCM/AAD引用，但API进程同时加载read/admin/billing凭证到一个client。
  - [app.ts:50–51](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L50-L51>)：API直接构建nativeRuntime。
  - [native-runner.ts:47–98](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L47-L98>)：加密SecretStore与引用域存在。
  - [native-control.ts:55–60](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L55-L60>)：一次secret交付映射是内存短时actor/session引用。
  - [api.ts:43–81](<D:/dev/copypaste/anygrok/apps/console/src/api.ts#L43-L81>)：浏览器只same-origin API，fetch不缓存，无native凭证。
- 现有测试断言（执行依据见上述历史日志）：
  - [api.test.ts:26](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts#L26>)：/me无native_password/access/refresh token。
  - [api.test.ts:39](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts#L39>)：audit/operation有限秘密检查。
  - [domain.test.ts:77–99](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L77-L99>)：demo secret只交付、正常列表/audit/idem不明文；session hash不暴露。
  - [native-runner.test.ts:43](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.test.ts#L43>)：异常合成SECRET不会写状态。
- 验证边界：未据本轮源码扫描声称浏览器构建/日志/备份无秘密；真实内核静态加密、凭证吊销轮换与备份路径未检。

| 缺口 | 优先级 / 类型 | 影响与具体条件 | 修复建议 | 验收 |
|---|---|---|---|---|
| SEC003-G01 API进程合载privileged admin/billing/read秘密 | P0 / wiring_missing | 若配置这些环境变量，API createNativeRuntime会把三域秘密装入同进程client；违背技术08独立privileged worker进程/profile。不证明真实部署已配或泄露。 | 将开户/特权写及其secret注入独立受限worker进程；API仅获当前读/委托必要域，保持明确egress/路由allowlist。 | API环境/进程不具admin/billing secret；worker任务/路径/方法/字段范围有独立负向测试。 |
| SEC003-G02 会话及托管凭证版本化轮换撤销链不足 | P1 / code_missing | sessionKey无版本keyring；托管native会话cache仅consumer key，映射/credential版本变更时既有缓存可能先命中；未见生产轮换流程。 | 引入受审计key版本、credential版本、instance/epoch版本的缓存隔离与撤销；保留原写不自动重放。 | 轮换/撤销后旧session/JWT不可用；换instance/epoch/credential不能复用旧委托缓存；旧秘密不落普通state。 |
| SEC003-G03 真实秘密加密/备份/产物canary及撤销验收未证明 | P0 / verification_missing | 合成测试局部检查不能证明native自身持久化/备份已加密，也不能证明旧凭证已实际无权。 | 责任人核实真实静态路径、访问角色/备份及canary构建/日志/导出/异常，并验证轮换撤销。 | 只用合成canary交证据，不输出真实秘密；内核/备份加密与访问ACL有版本绑定记录。 |

搜索和入口范围（只代表所列范围，不以未找到外推全库绝对不存在）：
- 模式 `SUB2API_READ_KEY|SUB2API_ADMIN_KEY|SUB2API_BILLING_KEY`；范围 `apps/api/src/native-runtime.ts:42-47`；结果：三域都被API进程条件装入同client。
- 模式 `SESSION_HMAC_KEY|key version|sessions.get`；范围 `apps/api/src/config.ts + auth-service.ts + native-runtime.ts`；结果：单HMAC key；native cache先按consumerId命中，无credential version。
- 模式 `canary|SECRET|token`；范围 `已读tests/integration/api.test.ts + domain.test.ts + native-runner.test.ts`；结果：有限合成断言已历史执行；不等同完整产物/日志/备份扫描。

未知：
- 禁止读取真实runtime secret；因此不确认真实密钥是否已配、是否泄漏、是否完成轮换。
- 原生凭证存储和备份真实加密路径未观察；须保留external/native证据边界。

## notChecked / 未检查范围

- 其他FR、完整资金账本/供给授权/计费、SEC004-008及REL/PERF不在本份独占范围，交其他reviewer。
- 未运行任何target测试/build/服务/浏览器；所有PASS仅引用历史记录。
- 未读取.runtime、真实secret、数据库、正式OAuth/内核/支付/通知或外部系统。
- 未全读前端样式/产物与浏览器bfcache行为；退出多标签残留仅静态路径与验证缺口。
- 未穷尽所有金融/供给对象导出和异步任务；NFR-SEC002保留全矩阵verification_missing。
- 技术08非身份部分、技术04供给组/全原生底层实现由相关reviewer复核。
- 首次全workspace AGENTS glob超时未得结果；之后只用精确源码/文档范围；未运行shell或递归node_modules。

## 分类说明

- code_missing：业务逻辑、校验或状态迁移缺失。
- wiring_missing：已有局部能力但未接真实入口/真实调用闭环。
- verification_missing：缺适用历史已执行证据，不是本轮 FAIL。
- external_approval：须人类责任人批准应用、策略和范围，代码不能代签。
- native_limitation：本份未据未配置行为新增原生缺陷；原生边界不能掩盖本地接线缺失。

冻结身份的全拒是 **contradicted**，不是更强安全实现：规范明确要求保留本人历史凭证和申诉。WebAuthn bootstrap 的独立审批限制虽更严格，但缺审批/恢复入口不能称完整敏感操作功能。
