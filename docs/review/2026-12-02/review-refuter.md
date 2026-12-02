# 独立反驳核验（只读源码）

日期：2026-12-02。范围：五组指定候选与追加 A/B、角色撤销单项。**不是100%需求满足、不是生产验收、不是全面安全审计。**

未执行 target 代码、测试、构建、浏览器、网络或虚拟化；仅工具读源/搜索，Node 标准库解析既有ZIP中央目录。

未读 .runtime、运行时 env/凭据或 secret 文件；源码内变量名不等于部署凭据。

## 复查表

| ID | 候选 | 判定 | 精确结论 | 风险 |
|---|---|---|---|---|
| R1 | ① | confirmed_source | 源码 ZIP 漏掉根 tests：24 个 integration 用例及 3 个 e2e 用例 | medium / 交付可复现性 |
| R2a | ② | confirmed_source | 真实 X 登录 UI 恒禁用，但后端 X OAuth 并非完全缺失 | high / 身份入口功能缺口 |
| R2b | ② | confirmed_source | 首次 X 身份不创建 consumer 或持久 provisioning 意图，未找到生产补齐路径 | high / FR-ID-002 未闭环 |
| R2c | ② | confirmed_source | 正式 ops 没有可达的新会话登录入口 | high / 运营接入缺口 |
| R3 | ③ | confirmed_source | 生产 worker 与金融/供给端点未闭环；不能将 native 开关等同生产链可用 | high / 生产业务完整性 |
| R4 | ④ | confirmed_source | API native runtime 允许同进程持有 admin/billing 凭据；实际部署违背程度待验 | medium / 条件式秘密域隔离偏差 |
| R5 | ⑤ | confirmed_source | 账户级非 active 身份被全拒，保留历史/申诉路径不可达 | medium / FR-ID-005 权利保留功能缺口 |
| R6 | 追加A | confirmed_source | Context.page 游标非签名且未绑定筛选/快照 | low / 列表一致性契约偏差，非越权 |
| R7 | 追加B | confirmed_source | native usage 默认窗口翻页在时钟变化后 cursor 失配 | medium / 用量分页可用性 |
| R8 | 追加角色撤销 | confirmed_source | native facade先返回而缺少consumer/supplier当前角色门禁 | medium / 条件式本人消费授权撤销 |

原五组拆成7项，追加A/B与角色撤销三项，共10条缩窄后的 confirmed_source。R4 **仅确认有条件的代码装载能力**；实际部署是否把高权凭据放入 BFF 为 needs_validation。native-off / provider fail-closed 是正确默认，但不等于开户、供给及资金链已完成。

## R1 — 源码 ZIP 漏掉根 tests：24 个 integration 用例及 3 个 e2e 用例

- **判定**：confirmed_source；medium / 交付可复现性。
- **前置**：使用当前 releases/AnyGrok-source-v0.4.0.zip 交付；后续重打包不在本次快照。
- **精确影响**：接收者无法从该 ZIP 重跑这 24 integration 与 3 e2e 用例；pnpm test 仍可能运行其余套件并通过，不能据其余通过数否认遗漏。未执行交付包测试。
- **反证考察**：ZIP 确实含 apps/packages 内测试及配置，故不能说所有测试均缺失。manifest 与 ZIP 成员一致只能证明按同一错误 selection 打包，不能证明完整性。
- **独立来源**：
  - [scripts/package-source.mjs:4-10](<D:/dev/copypaste/anygrok/scripts/package-source.mjs#L4-L10>)：目录白名单不含 tests；只遍历 allowlist 根。
  - [package.json:14-16](<D:/dev/copypaste/anygrok/package.json#L14-L16>)：test/test:e2e 仍作为交付命令存在。
  - [vitest.config.ts:2](<D:/dev/copypaste/anygrok/vitest.config.ts#L2>)：include 包含 tests/integration/**/*.test.ts。
  - [playwright.config.ts:2](<D:/dev/copypaste/anygrok/playwright.config.ts#L2>)：testDir=./tests/e2e。
  - [tests/integration/api.test.ts:20-39](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts#L20-L39>)：19 个 it 用例；不是 19 个文件。
  - [tests/integration/webauthn.test.ts:9-13](<D:/dev/copypaste/anygrok/tests/integration/webauthn.test.ts#L9-L13>)：5 个 it 用例。
  - [tests/e2e/console.spec.ts:2-26](<D:/dev/copypaste/anygrok/tests/e2e/console.spec.ts#L2-L26>)：3 个 test 用例。
  - [releases/source-manifest.json:1-2390](<D:/dev/copypaste/anygrok/releases/source-manifest.json#L1-L2390>)：完整解析 476 files，无 tests/ 成员；2250、2385 仍列两个测试配置。
  - [docs/delivery/source-delivery.md:5](<D:/dev/copypaste/anygrok/docs/delivery/source-delivery.md#L5>)：交付自称完整 monorepo 源码、测试。

## R2a — 真实 X 登录 UI 恒禁用，但后端 X OAuth 并非完全缺失

- **判定**：confirmed_source；high / 身份入口功能缺口。
- **前置**：现有 React 控制台；无外部自定义入口。
- **精确影响**：标准登录页即使真实 X 配置获批也不会启用按钮；正常用户缺正式入口。后端调用与实际 X 成功未经运行验证。
- **反证考察**：可以通过同源受控 API 客户端调用已存在的 beginX；所以“X OAuth 全无实现/只补配置也绝无任何登录可能”是过度说法。
- **独立来源**：
  - [apps/console/src/settings.tsx:22](<D:/dev/copypaste/anygrok/apps/console/src/settings.tsx#L22>)：Button disabled 无条件，未绑定服务端 capability，无 onClick 发起真实 X。
  - [apps/api/src/app.ts:77-87](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L77-L87>)：beginXLogin/completeXLogin 有 custom handler。
  - [apps/api/src/auth-service.ts:64-110](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L64-L110>)：批准配置后可生成 PKCE authorization URL、exchange code、读取稳定 X subject、建立 app 会话。

## R2b — 首次 X 身份不创建 consumer 或持久 provisioning 意图，未找到生产补齐路径

- **判定**：confirmed_source；high / FR-ID-002 未闭环。
- **前置**：首次 X subject，没有运维直接修改 DB 或外部未纳入仓库的补齐程序。
- **精确影响**：即使通过后端 X 登录，新身份仍 absent，无法获得消费 ready、Key/支付相关消费权限；需额外开户/映射/恢复编排，不是仅放入凭据即可。
- **反证考察**：consumer_id 可 null 是为纯 ops/未开户身份合理建模，本身不是缺陷。已有身份若预先具有可信映射可用，不代表新注册自动建户。NativeRunner 和 createConsumer 是反证候选，审查后仅是可注入库。
- **独立来源**：
  - [docs/requirements/01-functional-requirements.md:30-37](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L30-L37>)：首次开户应创建个人消费主体、同步任务、零余额 native user 和映射。
  - [apps/api/src/auth-service.ts:99-109](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L99-L109>)：新 user consumerId:null；事务只写 users/identities 并删 OAuth 会话，无 consumer/outbox。
  - [packages/domain/src/personal.ts:20-23](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L20-L23>)：getProvisioning 只读，缺主体返回 absent/CURRENCY_POLICY_UNAPPROVED。
  - [packages/domain/src/state.ts:19-37](<D:/dev/copypaste/anygrok/packages/domain/src/state.ts#L19-L37>)：唯一直接建 consumer 的用户工厂 createDemoUser 要求 state.demo。
  - [apps/api/src/native-control.ts:64-75](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L64-L75>)：native facade 要求已有 user.consumerId 及完整 native 映射。
  - [apps/api/src/native-runtime.ts:52-70](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L52-L70>)：只消费已有 consumer/native alias/password reference；不负责开户。
  - [apps/worker/src/native-runner.ts:249-253](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L249-L253>)：createConsumer 确有低层封装，但非已接通的生产开户触发器。

## R2c — 正式 ops 没有可达的新会话登录入口

- **判定**：confirmed_source；high / 运营接入缺口。
- **前置**：无外部 SSO/手工 session 注入；搜索范围限仓库生产 API 源码和启动脚本。
- **精确影响**：部署配置和预置 operator user 仍不足以由现有正式入口建立 ops audience 会话。
- **反证考察**：issueSession 支持 ops 且已有有效 ops cookie 可访问；这不提供正常生产获取该 cookie 的路由。不能断言整个权限模型不存在。
- **独立来源**：
  - [apps/api/src/auth-service.ts:49-54](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L49-L54>)：demoLogin 可 issue ops 会话，但 demoAllowed=false 时 503。
  - [apps/api/src/config.ts:46-59](<D:/dev/copypaste/anygrok/apps/api/src/config.ts#L46-L59>)：production 必须 native/postgres；demoAllowed 仅 demo 且非生产。
  - [apps/api/src/auth-service.ts:64-67](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L64-L67>)：beginX 拒绝 ops audience。
  - [apps/api/src/auth-service.ts:109](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L109>)：completeX 只 issueSession(user,app)。
  - [apps/api/src/app.ts:101-104](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L101-L104>)：WebAuthn 在 actor 已存在后才处理 enrollment/step-up。
  - [apps/api/src/webauthn-service.ts:12-16](<D:/dev/copypaste/anygrok/apps/api/src/webauthn-service.ts#L12-L16>)：WebAuthn enrollment 需要已有 actor/session，非初次 ops 登录。

## R3 — 生产 worker 与金融/供给端点未闭环；不能将 native 开关等同生产链可用

- **判定**：confirmed_source；high / 生产业务完整性。
- **前置**：仓库提供的 worker/API 启动入口；外部生产编排未提供且未检查。
- **精确影响**：现有发布入口不因提供 native 环境及凭据自动完成首次开户→credit→supply→payout；缺可达编排、provider wiring、映射与业务 verifier。是交付阶段/需求完成度缺口，不是已确认可导致重复加款或越权出款的漏洞。
- **反证考察**：拒绝在许可/证据缺失时外写是正确安全默认，不应当作不安全实现。NativeRunner 有真实 HTTP dispatch，API 也有 native facade，故“所有 native 功能全模拟”错误。
- **独立来源**：
  - [apps/worker/src/main.ts:16-29](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L16-L29>)：tick 的唯一执行逻辑被 mode===demo 包裹；没有 NativeRunner import/构造；记录 native_writes_enabled:false。
  - [apps/worker/src/native-runner.ts:183-184](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L183-L184>)：部分功能 resolver-required，若干 unsupported，production_verified:false；无 payout dispatch。
  - [apps/worker/src/native-runner.ts:198-240](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L198-L240>)：可注入 resolver/claim/dispatch 模块存在，不等于生产 main 接线。
  - [packages/domain/src/engine.ts:149-164](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L149-L164>)：applyNativeOutcome 对 confirmed 仍 result_unknown/manual_hold，等待 capability verifier。
  - [apps/api/src/app.ts:89-90](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L89-L90>)：webhook-signature/service 一律503，无配置分支。
  - [apps/api/src/app.ts:122-126](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L122-L126>)：内置 tick 同样只处理 demo。
  - [packages/domain/src/commerce.ts:13-14](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts#L13-L14>)：报价受 c.demo 限制。
  - [packages/domain/src/commerce.ts:166-167](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts#L166-L167>)：提现创建受 c.demo 限制。
  - [packages/domain/src/supply.ts:10-15](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L10-L15>)：供给申请受 c.demo 限制。
  - [apps/api/src/native-control.ts:119-174](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L119-L174>)：native facade 仍可支持余额/用量/私有Key读写，非完全 no-op。
  - [docs/delivery/source-delivery.md:54-67](<D:/dev/copypaste/anygrok/docs/delivery/source-delivery.md#L54-L67>)：交付已明确生产开户、供给与资金依赖未闭环，真实支付/出款默认关闭。

## R4 — API native runtime 允许同进程持有 admin/billing 凭据；实际部署违背程度待验

- **判定**：confirmed_source；medium / 条件式秘密域隔离偏差。
- **前置**：NATIVE_RUNTIME_CONFIG 已启用且 API env 实际提供 SUB2API_ADMIN_KEY 或 SUB2API_BILLING_KEY；admin 是否 full_access 需要运维证据。
- **精确影响**：若向 API 提供管理员/账务凭据，API 内存、凭据配置域和未来改动影响面被扩张，与 worker 隔离目标冲突。即使当前调用链未使用，持有本身不是跨进程秘密域隔离。真实 key scope/full_access 与部署 env 未读取。
- **反证考察**：配置字段是可选的；若 API 只注入 read key，则没有已观察的 admin/billing 装载。未找到当前 facade 对这两类高权调用；不能推导远程用户可利用。
- **独立来源**：
  - [docs/technical/06-api-and-adapter-contracts.md:312-319](<D:/dev/copypaste/anygrok/docs/technical/06-api-and-adapter-contracts.md#L312-L319>)：credit 独立 scoped；provision/Grok full_access 要独立进程/队列/秘密域。
  - [docs/technical/10-implementation-and-traceability.md:79-80](<D:/dev/copypaste/anygrok/docs/technical/10-implementation-and-traceability.md#L79-L80>)：ND-002：full_access 不进普通 BFF。
  - [apps/api/src/app.ts:50-51](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L50-L51>)：native 时在 API 进程创建 native runtime。
  - [apps/api/src/native-runtime.ts:42-47](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L42-L47>)：env admin/billing 字段直接放入同一 NativeSub2ApiClient。
  - [packages/sub2api-adapter/src/client.ts:42-44](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L42-L44>)：client 保存 config 并创建 transport。
  - [packages/sub2api-adapter/src/http.ts:28-34](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts#L28-L34>)：transport 校验并保留 admin/read/billing credential。
  - [apps/api/src/native-control.ts:119-174](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L119-L174>)：当前 facade 仅余额/usage/Key；没有 createConsumer/addBalance 入口。
  - [packages/sub2api-adapter/src/http.ts:46-59](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts#L46-L59>)：固定 domain/path 与写门禁，不是任意代理。

## R5 — 账户级非 active 身份被全拒，保留历史/申诉路径不可达

- **判定**：confirmed_source；medium / FR-ID-005 权利保留功能缺口。
- **前置**：账户级 user.status 变为非 active；尚未审查或运行冻结入口/正式冻结政策。
- **精确影响**：只要系统用 user.status 非 active 表示账户冻结，本人已有有效 cookie 也不能走工单/恢复/历史端点；缺窄化保留访问模式。非“所有暂停类型必然失去历史”。
- **反证考察**：仅 consumer.barrier/供给资格暂停而 user.status 仍 active 时，未必影响所有历史；必须区分资源/消费冻结与账户级冻结。规范保留范围依政策，具体字段/可写申诉动作仍需批准。public catalog、logout、OAuth callback 不构成受控历史或申诉通道。
- **独立来源**：
  - [docs/requirements/01-functional-requirements.md:60-67](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L60-L67>)：冻结后按政策保留本人凭证与申诉。
  - [apps/api/src/auth-service.ts:29-41](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L29-L41>)：valid session 后仍因 user.status 非 active 返回401/null。
  - [apps/api/src/app.ts:93-111](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L93-L111>)：所有 cookie 私有路由先 actor，后 domain/native。
  - [packages/domain/src/engine.ts:20-24](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L20-L24>)：非 public 一律要求 active，先于具体 handler。
  - [packages/domain/src/personal.ts:71-85](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L71-L85>)：recovery/support/history handlers 存在但位于总门禁之后。
  - [packages/domain/src/registry.ts:192-203](<D:/dev/copypaste/anygrok/packages/domain/src/registry.ts#L192-L203>)：恢复端点是 /me/recovery-requests。
  - [packages/domain/src/registry.ts:874-919](<D:/dev/copypaste/anygrok/packages/domain/src/registry.ts#L874-L919>)：工单及操作回执均非 public。
  - [packages/domain/src/commerce.ts:65](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts#L65>)：历史订单过滤本人，但仍在总门禁后。
  - [packages/domain/src/supply.ts:93-119](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L93-L119>)：用量和结算历史按主体过滤，但仍在总门禁后。

## R6 — Context.page 游标非签名且未绑定筛选/快照

- **判定**：confirmed_source；low / 列表一致性契约偏差，非越权。
- **前置**：使用 Context.page 的领域列表；非 native 独立分页策略。
- **精确影响**：游标可跨筛选/列表重用且并发插入/删除时页漂移，不能实现文档的冻结投影/签名绑定承诺；无资金或秘密泄露证据。
- **反证考察**：过滤在 c.page 前，伪造 offset 不会由此读到他人记录；相同快照与筛选不变时 offset 可正常翻页。
- **独立来源**：
  - [docs/technical/06-api-and-adapter-contracts.md:73](<D:/dev/copypaste/anygrok/docs/technical/06-api-and-adapter-contracts.md#L73>)：要求 opaque 签名 cursor 绑定 actor/tenant/filter/snapshot/sort。
  - [packages/domain/src/context.ts:48-62](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L48-L62>)：明文 v1:offset，仅检查格式和 offset，重新读取/排序当前 items。
  - [packages/domain/src/personal.ts:73-74](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L73-L74>)：工单先本人过滤。
  - [packages/domain/src/supply.ts:93-95](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L93-L95>)：usage 先消费主体过滤。
  - [packages/domain/src/supply.ts:112-114](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L112-L114>)：结算先本人 supplier 过滤。

## R7 — native usage 默认窗口翻页在时钟变化后 cursor 失配

- **判定**：confirmed_source；medium / 用量分页可用性。
- **前置**：native facade enabled、可信已有 consumer、多页返回；后页省略两窗口且 now 改变。
- **精确影响**：已映射 native consumer 发首请求不带 window 且 has_more=true，第二请求只补 next_cursor、保持相同 limit 时，若时间推进且摘要不同，源码将422 INVALID_CURSOR。此是有界静态推导，未执行请求。
- **反证考察**：调用者把首响应 coverage.window_start/window_end 原样带入后页可保持 hash；相同时钟/fixed now 也不触发。当前 UI 无翻页交互限制了直接可见性，不能说所有用户必遭报错。
- **独立来源**：
  - [apps/api/src/native-control.ts:176-189](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L176-L189>)：缺窗口时 start/end 基于本次 now，cursor scope hash 含精确 start/end；后页要求 hash 相同。
  - [apps/api/src/native-control.ts:214-215](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L214-L215>)：多原生页时返回 next_cursor 与 resolved coverage 窗口。
  - [packages/contracts/src/openapi.generated.ts:2421-2433](<D:/dev/copypaste/anygrok/packages/contracts/src/openapi.generated.ts#L2421-L2433>)：listUsage 接受 cursor/limit/window parameters。
  - [packages/contracts/src/openapi.generated.ts:15311-15330](<D:/dev/copypaste/anygrok/packages/contracts/src/openapi.generated.ts#L15311-L15330>)：两个 window 参数 required:false。
  - [packages/contracts/src/catalog.ts:113-119](<D:/dev/copypaste/anygrok/packages/contracts/src/catalog.ts#L113-L119>)：只拒单边窗口，不拒都缺。
  - [apps/console/src/consumer.tsx:73-81](<D:/dev/copypaste/anygrok/apps/console/src/consumer.tsx#L73-L81>)：当前 UI 请求 /consumer/usage，无显式 window；当前也没完整后页操作。

## R8 — native facade 前置短路绕过消费角色门禁；须两类消费资格角色均撤销才构成差异

- **判定**：confirmed_source；medium / 条件式本人消费授权撤销不生效。实际部署触发为 needs_validation。
- **前置**：native读取策略启用；已有本人映射、active与session仍有效；server-side roles两类资格均撤销而未同步其他撤销措施；client调用成功。
- **精确影响**：native facade启用、有效app session、本人的可信native ready consumer保持不变，而当前user.roles既不含consumer也不含supplier时，getBalance仍可执行本人native读取，普通engine则403。Key/usage共用同一缺角色mapping，但写操作还受step-up/写policy等保护，不据此推导任意写入、他人数据访问、角色自升或公网可利用。
- **反证考察**：仅撤consumer但仍保留supplier时，domain本身也允许消费，不能算旁路；撤角色同时撤session/consumer映射、设置user非active、consumer非ready/barrier都会使native路径拒绝。此项只证明门禁缺失条件，不证明当前存在可达撤角色管理端点或实际生产用户受影响。
- **独立来源**：
  - [apps/api/src/app.ts:93-111](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L93-L111>)：Auth actor 后先执行 nativeControl；有结果立即返回，PlatformEngine 权限校验位于之后。
  - [apps/api/src/auth-service.ts:29-41](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L29-L41>)：会读取服务端当前roles，但app audience不校验consumer/supplier资格，只给actor复制当前roles和既有consumerId。
  - [apps/api/src/native-control.ts:64-75](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L64-L75>)：mapping检查active、app、session、本人consumer归属、ready/barrier/native映射；不检查user.roles或actor.roles。
  - [apps/api/src/native-control.ts:119-138](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L119-L138>)：getBalance经过policy与mapping后直接client.getConsumer并返回，不走domain role guard。
  - [packages/domain/src/engine.ts:37-40](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L37-L40>)：普通engine consumer/key/usage权限要求当前user有consumer或supplier至少其一。

## ZIP 核验口径

只读解析[交付ZIP](<D:/dev/copypaste/anygrok/releases/AnyGrok-source-v0.4.0.zip>)中央目录：477条，无 anygrok/tests/；完整解析[清单](<D:/dev/copypaste/anygrok/releases/source-manifest.json>)476 files，无 tests/。缺的是2个integration文件共24个用例，以及1个e2e文件共3个用例；不是“缺24个integration文件”或“全部测试缺失”。只核验成员选择，没有运行打包器/项目代码。

## 被推翻或仍待验证的过度说法

- **false_positive**：X OAuth 服务端完全没有实现。auth-service.ts:64-110 有完整受控 OAuth 流程；缺的是可用UI/开户/ops闭环。
- **false_positive**：所有 native 路径均为demo no-op。native-control.ts:119-174 与217-331有真实查询/Key client调用；不得抹去已接通边界。
- **needs_validation**：BFF 已经让远程用户可用 admin/billing 任意开户或加款。当前 facade 白名单无该入口；没有读真实部署凭据/scopes，也没有可利用链。
- **false_positive**：Context.page 可通过伪造offset越权。个人/消费/供给过滤位于分页前；只证明游标签名与一致性契约缺失。

## 搜索与调用链覆盖记录（有界）

- **S1**：根目录与 apps/packages/scripts/deploy 的生产src；排除 *.test.ts/*.generated.ts/dist/runtime。检索：`new NativeRunner | issueSession | createDemoUser | consumerId\s*= | consumerId: | createConsumer( | claimPendingNative | native-runner`。结果：完整有界scan，31条相关匹配；new NativeRunner无生产命中。issueSession仅demoLogin与completeX；createConsumer生产caller仅NativeRunner。脚本seed-demo只simulation。
- **S2**：apps/api/src 所有非test ts。检索：`.actor | issueSession`。结果：13匹配，auth actor callers app.ts:73/74/75/93；auth-service:25/58/60；actor->session->requestState/store，所有历史/申诉具体handler在门禁后。
- **S3**：packages/domain/src engine/context/personal/commerce/supply/registry + API native facade。检索：`user.status | requestRecovery | createSupportTicket | listUsage | listPaymentOrders | listSettlements | c.demo`。结果：直接读完整engine/context/personal及具体callee；未找到冻结保留路径。native mapping也要求active。
- **S4**：tests/integration/**/*.ts。检索：`\bit\(`。结果：完整2文件计数：api19+webauthn5=24；只源码计数未执行。e2e源码3test。
- **S5**：releases/source-manifest.json + 既有ZIP。检索：`tests/integration | tests/e2e | playwright.config.ts | vitest.config.ts`。结果：完整manifest 2390行解析无根tests；ZIP 477中央目录条目同样无anygrok/tests；配置仍在。
- **S6**：packages/contracts/src + apps/console/src/consumer.tsx + native-control.ts。检索：`window_start | window_end | next_cursor | listUsage`。结果：WindowStart/End optional，成对校验但允许都缺；UI不总传window；后页静态scope时钟漂移成立。

调用链结论：API catalog→cookie actor→session/requestState→当前user active gate→native facade 或 PlatformEngine；PlatformEngine总门禁→personal/commerce/supply/ops；NativeRunner→claimPendingNative→resolver→client dispatch→applyNativeOutcome，但现有worker main未构造Runner。OAuth建用户→issueSession(app)，无自动consumer/outbox；demoLogin是ops session唯一现成issuer，生产配置禁用。上述“穷举”仅指所记生产入口与匹配范围，不包括外部系统、生成代码动态行为或部署事实。

- **S7**：有界重读API actor→native facade提前返回→mapping，及domain当前role guard。仅撤consumer但仍留supplier不是反例；无两类资格角色时才构成分支差异。

## 未核验与限制

- 未执行或复跑任何 tests/build/browser，历史PASS日志未作为独立运行证据。
- 未核对真实X/native/PG/Redis/provider运行环境、管理员实际scope或部署env注入。
- 未读生产数据库、.runtime、加密secret或浏览器状态。
- 未证明仓库之外不存在独立开户/SSO/worker控制器；absence仅限所记源码入口范围。
- 未逐条覆盖全部FR/AC/TC/ND；父代理其他分工矩阵不在本refuter范围。
- 追加C step-up/永久幂等回放未审，避免扩围。
- R8仅核验指定HTTP控制流；未验证角色撤销管理入口、部署事实或补充撤销措施。
- 冻结入口及正式保留访问政策细目未读；R5是账户非active总门禁的条件式冲突。

未改任何业务源码，仅生成本报告与[机器可读结果](<D:/dev/copypaste/anygrok/docs/review/2026-12-02/review-refuter.json>)。
