# 02 仓库结构、模块边界与工程规范

> draft v0.3 · 技术设计目标，待评审。本文规定将来如何创建工程，不表示这些目录、脚本、依赖或应用已存在。本次仅编写文档，不创建应用、package.json、lockfile，不安装依赖，不运行浏览器、虚拟化或部署。

## 1. 基线、范围与禁止项

- 总体决策以[技术基线与架构](<00-stack-and-architecture.md>)为准；原生能力事实及锁定 commit 见[原生契约](<01-native-sub2api-contracts.md>)。功能及页面来源为[功能需求](<../requirements/01-functional-requirements.md>)、[页面与旅程](<../requirements/02-pages-and-user-journeys.md>)，验证规则见[质量验收](<../requirements/06-quality-and-acceptance.md>)。
- AnyGrok 是原生 Sub2API 之外的业务控制面。**不 fork、不打内核补丁、不改内核 schema、不通过 SQL/ORM 写内核库、不 CDC、不要求内核 outbox、不注入 hook。** Platform outbox/inbox 只在 AnyGrok 业务库。旧需求中候选最小扩展/只读复制/CDC 不适用于本基线。
- 模型数据面只有一条：客户端原生消费 Key → Caddy 已验证路径白名单 → 原生 Sub2API → 合格上游。API/worker 不重复转发模型、不按 token 二次扣款。平台拥有现金、预付、收益应付与审计，不是第二运行时余额网关。
- 原生 UI、注册/登录/刷新/admin API、JWT、内部地址不面对终端。首版若采用托管原生用户登录管理 Key，原生 backend_mode 必须关闭，因为它会限制普通用户 Key/refresh 路由；对外隐藏靠私网和边缘精确 allowlist，不把该模式当“隐藏 UI”开关。
- 不假设原生具有强预占、永不透支、全 attempt、原子 usage+debit、精准剩余 quota、天然永久幂等。锁定源码中 usage_log 是 best-effort，不是原子扣款凭证；缺证据的相关收益/释放与硬保证保持关闭。

## 2. 固定技术版本线与锁定责任

| 类别 | 固定设计线 | 创建工程时必须记录 |
|---|---|---|
| 工具链 | Node.js 24 LTS、pnpm 10、TypeScript 5.9 | 完整 Node/pnpm/TS patch、packageManager、engine、宿主架构、唯一 pnpm lockfile |
| Web | React 19、Vite 7、React Router 7、TanStack Query 5 | 四者精确 patch；browser target 与构建 hash |
| UI/表单 | Tailwind CSS 4、Radix primitives、React Hook Form 7、Zod 4 | Radix 各包逐一锁版本；共享 schema 生成工具也锁精确版本 |
| 控制面 | NestJS 11、Fastify 5、Prisma 6 | Nest/Fastify plugins 兼容矩阵与 Prisma client/CLI 同版本 |
| 存储/队列 | PostgreSQL 17、Redis 7.4、BullMQ 5 | 服务完整版本、发行来源/许可证、连接模式、TLS；Redis 兼容证据 |
| 数值/HTTP | decimal.js 10、lossless-json 4、Node fetch/Undici | 序列化策略；禁止将金额经 JS Number 往返 |
| 安全 | jose 6、SimpleWebAuthn server/browser 13 | 适用 JOSE 算法及 WebAuthn browser/server 配对版本 |
| 测试 | Vitest 3、MSW 2、fast-check 4、Playwright 1 | 全部 patch、Playwright 受测浏览器 revision、fixture/seed |
| 边缘/观测 | Caddy 2、OpenTelemetry SDK、Pino、Prometheus 格式指标 | Caddy patch；观测库精确版本及脱敏配置版本 |

这些是**技术设计目标**，不是本机已安装或兼容性已通过的声明。不使用 latest、星号、未锁范围或 install 时自动更新；示例不得代填一个未经验证的 patch。版本线停止维护/存在不可接受风险时走 ADR，不能静默换栈。厂商未选定的支付、出款、邮件和存储默认 mock；缺正式批准时真实 provider 不可启用，不能空实现返回成功。

## 3. 拟建 monorepo 目录

以下仅是目录蓝图，树内名称不代表本轮已创建文件。

```text
anygrok/
├─ apps/
│  ├─ site/                    # 公共官网，静态 React/Vite 构建
│  │  └─ src/{routes,features,content,lib}/
│  ├─ console/                 # 同一代码工程，用户 app 与 ops 路由
│  │  └─ src/
│  │     ├─ bootstrap/         # 先校验 origin/audience，再装载对应路由树
│  │     ├─ routes/{app,ops,auth}/
│  │     ├─ features/{identity,consumer,supply,finance,support,operations}/
│  │     └─ lib/{http,query,format,security}/
│  ├─ api/                     # NestJS 11 + Fastify 5 控制面
│  │  └─ src/{bootstrap,modules,http,config}/
│  └─ worker/                  # Nest application context，无终端 Web UI
│     └─ src/{bootstrap,jobs,config}/
├─ packages/
│  ├─ contracts/               # Zod4/JSON Schema/OpenAPI/SDK DTO，无秘密
│  │  └─ src/{schemas,errors,operations,generated}/
│  ├─ domain/                  # 纯领域值、规则、用例、Repo/Port 接口
│  │  └─ src/{identity,consumer,supply,finance,operations,shared}/
│  ├─ db/                      # 仅业务库 Prisma schema/migrations/repos/UoW
│  │  └─ {prisma,src/{repositories,transactions,outbox,inbox}}/
│  ├─ sub2api-adapter/          # 原生 HTTP 边界、lossless 解析、契约版本
│  │  └─ src/{http,native-schemas,mappers,capabilities,delegation}/
│  ├─ payment-adapters/         # 收款/出款 Provider，实现领域 Port
│  │  └─ src/{mock,providers,signatures}/
│  ├─ ui/                      # Tailwind4+Radix 无业务访问权的基础组件
│  │  └─ src/{primitives,forms,tables,feedback,tokens}/
│  └─ testkit/                 # 合成数据、fake clock、MSW、断点故障工具
│     └─ src/{fixtures,generators,handlers,assertions,faults}/
├─ docs/{requirements,technical,qa,diagrams}/
├─ scripts/                    # 将来的无秘密校验/生成脚本
├─ config/                     # 将来的版本化非秘密配置/schema
└─ tests/{integration,contract,e2e,fault,upgrade}/
```

### 3.1 应用交付边界

| 应用 | 可以做 | 不能做 |
|---|---|---|
| site | 公开目录、条款、帮助、状态；去平台登录；复制占位 SDK 例子 | 私有 Key/余额、隐式付费测试、嵌入原生 UI |
| console | `/app/*` 用户页面与 `/ops/*` 授权运营页面；只调 AnyGrok DTO API | 直连 Sub2API、持有 native JWT/admin key、把隐藏路由当授权 |
| api | `/api/v1` 平台控制 API、OAuth callback、raw-body webhook、校验/幂等受理 | 模型 BFF 转发、重复消费扣费、HTTP 通用 admin proxy |
| worker | 原生 HTTP 轮询、平台 outbox/inbox、对账、结算、导出、渠道查询 | 内核 DB/CDC、改原生文件、隐式重放结果未知资金命令 |

console 是**静态应用**而非另一个 SSR/BFF。它内含 ops 角色 route，不创建第五个 ops 应用。发布时可以用同一源代码的 audience-specific 静态产物/入口，但必须：app 与 ops 使用独立 origin、独立 host-only session、独立 CSRF/step-up audience；app origin 不注册 ops 路由；ops origin 不接受 app session。客户端代码可被下载不是权限泄露的证明，服务端仍逐动作/字段/对象鉴权。域名都是保留 `.example`，不构成部署授权。

## 4. import 依赖方向与编译目标

箭头表示“允许导入”，不表示 HTTP 调用方向。

```text
apps/site, apps/console  → packages/ui, packages/contracts
apps/api composition    → domain, contracts, db, sub2api-adapter, payment-adapters
apps/worker composition → domain, contracts, db, sub2api-adapter, payment-adapters
packages/db             → packages/domain
packages/sub2api-adapter → packages/domain
packages/payment-adapters → packages/domain
packages/domain         → 受控纯计算库（decimal.js），不导入外层包
packages/contracts      → Zod4及锁定的schema生成工具，不导入外层包
packages/ui             → React/Radix及type-only公开DTO（确有需要时）
测试源                 → packages/testkit → contracts/domain；不反向进入生产依赖
```

- 生产包名用 `@anygrok/<name>`；显式 exports/subpath，禁止跨包 deep import 到 `src`、相对路径越包、从生成输出反导源码。测试工具只在 devDependencies，生产入口不得导出测试替身。
- domain 不依赖 Nest、Fastify、Prisma、Redis、HTTP SDK、浏览器全局或环境变量；金额/状态转换可离线确定性测试。contracts 是传输协议，不是内核类型集合，也不以 Prisma 生成类型冒充 DTO。
- db 不导入 API/worker，adapter 不导入 db；两个 adapter 包不互导。跨领域规则由用例 Service 编排，不让 Repo 各自隐式调用第三方。
- 业务模块的 Controller/Facade 不直接操作 Prisma、Redis 或原生 fetch；只有 composition root 装配实现。Service 依赖 Port，Repo 实现位于 db。
- ESM 为自建包统一目标。服务端 NodeNext，浏览器 Bundler 模式；用独立共享 TS 配置而非一份同时开放 Node 和 DOM 全局。domain/contracts 公共导出不得引用 Node 私密 API。
- TS strict、noUncheckedIndexedAccess、exactOptionalPropertyTypes、useUnknownInCatchVariables；边界输入 `unknown` 经校验后缩窄；不使用 `any`/双重断言逃过金融或原生解析。
- ESLint flat config 和 import-boundary 规则检查上表；同 PR 增边须 ADR 与对应契约测试。依赖环、浏览器包含 server-only 包、生产依赖 testkit 都是阻断项。

## 5. Service / Repo / Port 模块契约

### 5.1 分层责任

| 层 | 输入/输出与职责 | 禁止 |
|---|---|---|
| Controller / webhook ingress | DTO/Zod 验证、可信身份上下文、CSRF、raw body、HTTP 错误映射；调用单一用例 | 根据 body.user_id 信任主体；在 Controller 拼账或重试远端 |
| Application Service | 当前角色/对象/状态/版本/quote 守卫；永久业务键；编排 UoW 与 Port；返回已持久化操作 | 把网络超时当无效果；事务内持锁等待外部服务 |
| Domain policy/value | Decimal/资金分区、状态迁移、归因资格、规则版本；纯函数 | 时间/随机/环境全局读取；当前价格重算历史 |
| Repo / UnitOfWork | 有界查询、对象归属条件、原子锁/CAS、业务唯一约束、append-only journal；参数化 SQL | 跨库写、通用任意 SQL/表名、静默 upsert 覆盖已记账事实 |
| Port | 用例需要的最小能力；声明 confirmed/none/unknown 与证据/能力缺口 | 暴露 native 原始 DTO、把 not_found 等于 definitively_not_applied |
| Adapter | 固定来源路由/schema/错误映射、认证分域、lossless 解析、重试边界 | 任意 URL、通用代理、按猜测字段降级成功 |
| Projection/query | 各角色白名单 DTO、as_of/watermark/coverage、脱敏及分页 | 前端隐藏敏感字段代替服务端删除；源不可得置零 |

用例先在本地事务保存意图、操作、审计与 outbox，提交后由 worker 执行外部动作。业务事务不会与远端天然原子；远端可能生效后本地租约过期仍需查询原操作。ApiOperation 的队列进度、领域 CreditOperation 状态、effect_state 是不同维度，定义见[API与适配器契约](<06-api-and-adapter-contracts.md>)。

### 5.2 拟建模块与所有权

| 模块 / 核心 Service | Repo | 外部 Port / 关键约束 |
|---|---|---|
| Identity：XLogin、Session、StepUp、Recovery | Identity、Session、Challenge、Consent、RecoveryCase | XIdentityPort、Clock、SecretStore；X 登录与 Grok 授权分离 |
| Consumer：ProvisionConsumer、ManageKey、ReadBalance | Consumer、ExternalMapping、KeyRef、Operation | NativeConsumerPort、NativeKeyPort；内部 native user 凭证托管，不是 X/Grok 密码 |
| Catalog：ReadCatalog、PublishPricing | PublishedCatalog、ConfigVersion、Approval | NativePricingPort；维护窗排空后读/应用/核验，平台只投影原生价格 |
| Supply：Apply、Authorize、Quarantine、ControlSharing | Application、Resource、OwnershipVersion、AuthorizationSession | NativeOAuthPort、NativeAccountPort；隔离组先证明全路径不可达，再创建并停调度 |
| Usage：PollUsage、NormalizeEvidence、ProjectUsage | PollCursor、SourceRecord、Inbox、DebitEvidence、Coverage | NativeUsagePort；来源记录不自动成为已核实 debit |
| Payments/Credit：IssueQuote、ConfirmReceipt、ApplyCredit | Quote、PaymentOrder、CreditLot、CreditOperation | PaymentPort、NativeCreditPort；支付一入口、增量履约、未知不换键加款 |
| Ledger：PostJournal、AllocateSources、Reconcile | Journal、BalancePartition、SourceAllocation、DifferenceCase | Clock；唯一平台现金/应付账，不参与模型实时扣款授权 |
| Settlement：QualifyEarning、ClosePeriod、ReleaseHold | Earning、Statement、ReserveHold、Adjustment | RuleVersionPort；缺净实付/归因/覆盖证据则 held |
| Payout：Reserve、Review、Submit、Resolve、Cancel | Destination、Withdrawal、PayoutAttempt、Approval | PayoutPort；发送权与取消 CAS，unknown 不解占款 |
| Support/Ops：Ticket、Review、PublishConfig、EmergencyControl | Ticket、Audit、Approval、Incident、CapabilityGate | NotificationPort、AuditArchivePort；客服不改账，经办不自审 |
| Export：CreateExport、BuildExport、DownloadExport | ExportJob、ExportManifest | PrivateObjectStoragePort；创建/运行/下载再次鉴权，CSV 防公式 |
| Delivery：DispatchOutbox、ConsumeInbox | Outbox、Inbox、Lease | QueueNotificationPort；BullMQ 是提示，DB 是正确性权威 |

表中 Repo/Port 是职责名称，工程命名在实现前与[数据模型](<03-data-model-and-ledgers.md>)、[身份与授权](<04-identity-keys-and-authorization.md>)、[算法与 worker](<05-business-algorithms-and-workers.md>)联合冻结；不能据此声称存在原生 HTTP 同名端点。

### 5.3 原生适配器特殊边界

1. 原生管理、托管用户与模型 Key 三类认证完全分域。read worker 使用经核实的 users.read/usage.read scoped凭据，credit worker 使用 users.balance.write；users.create/update、Grok等不在细粒度scope目录的动作由同worker代码的独立 privileged process/profile 执行，所需full_access/legacy admin有全实例blast radius，任务/egress/方法路径白名单不能被宣传成原生细粒度权限。分别隔离秘密、审计及批准。托管内部用户密码仅服务器 SecretStore 保存引用；native JWT 仅短期服务端内存/受保护缓存，绝不返给 UI。若部署认证策略不容许托管委托，Key 创建能力关闭。
2. generic accounts Create / Grok create-from-oauth **不支持直接传 schedulable/status 来保证不可调度创建**，且创建先 insert active/schedulable=true 再 BindGroups，存在 ungrouped 窗口。等效隔离必须覆盖这个最早可见时点：所有生产消费 Key 显式绑定 standard group，用户 allowed groups 严格；禁 group-less、simple、subscription、复合、fallback、unrestricted 路径，quarantine 不允许任何消费 Key 绑定。standard 的 CanBindGroup 证据不能外推到 subscription 分支。通过全路径契约测试后，才可 exchange → 通用创建只绑定 quarantine → 原生 setSchedulable(false) → 回读；任何 ungrouped/默认绑定/回落可达则 supply binding 保持关闭。
3. 轮询只读 HTTP 管理查询，全分页/重叠窗/稳定来源 ID/epoch/水位；来源 usage ID、平台传输 event ID 与经济 billing item ID 分开，缺经济凭证不得凭 event ID 虚构唯一扣款。
4. 原生写默认 single dispatch + 查回/人工核验。wrapper、strict、同actor/key/payload、TTL 都不能证明副作用提交与 MarkSucceeded 同事务；提交成功后标记失败仍可能重复。401/5xx/网络超时或回执丢失不自动重发 create/add；原操作查询不可用返回 evidence_unavailable/manual_hold。平台API重复同幂等键只返回原责任链，不能转成第二次native dispatch。禁止读余额后 set、过窗换键再 add。
5. 原生消费负余额/预占 fail-open 风险在兼容报告显式标出。无法满足批准硬边界就关闭受影响的真实消费、硬限额、退款回收或供给能力，不用平台异步镜像“补成硬预占”。

## 6. 命名、错误与数据类型

- Type/类/Schema 用 PascalCase；函数/变量 camelCase；目录 kebab-case；数据库按[数据模型](<03-data-model-and-ledgers.md>)统一 snake_case；平台 JSON 字段按 OpenAPI 使用 snake_case。映射在边界完成，不能随机混合。
- 类型后缀说明职责：`CreateKeyRequestSchema`、`KeySummaryDto`、`NativeUsageRow`、`CreditOperationRepo`、`NativeCreditPort`；原生类型不由 contracts 公共 re-export。
- ID、原生大整数 ID、版本、外部引用均为字符串；映射键至少含 environment、instance、gateway_epoch、object_type、external_id。不以裸 source id 跨环境关联。
- 金额/费率/用量精度值采用规范十进制字符串；内部 Decimal10 或数据库 NUMERIC，由已批准 scale/rounding 验证。未知为 null 加状态，不用 0、NaN、空字符串替代。原生 JSON 数字用 lossless-json4 从原字节保留十进制文本，禁止先 JSON.parse 得 Number。
- 时间输出 UTC RFC3339；epoch 字段明示 `_ms`，禁止按位数猜单位。业务周期携带 timezone 和 `[from,to)`；用户本地展示与结算时区分别表达。
- 错误使用 contracts 中稳定 code、request_id、operation_id、effect_state、retry 与安全 details；分类基于 code，不解析 message 文本。unknown 金融状态默认隔离，不兜底成功。
- 任何金额/quote/状态/权限的调试日志只白名单字段，SecretString 不实现可泄密的 toJSON/toString；不把防泄密仅寄托在类型品牌。

## 7. DTO / JSON Schema / OpenAPI / 生成契约

设计采用 contracts 中 Zod4 wire schema 为公开 DTO 来源，经锁定工具生成 JSON Schema 2020-12 / OpenAPI 3.1，再生成前端 typed client。实现前以兼容验证冻结转换器；不允许 Zod schema、Nest DTO 装饰器、手写 OpenAPI 三份各自演进。

生成/校验顺序：

1. 评审领域规则 → 定义请求、响应、错误、分页与 async envelope；所有响应 schema 也验证，不能默认原生字段安全。
2. 每个端点在 schema 写权限、CSRF/step-up、Idempotency-Key、If-Match、202/unknown、可用能力和例子；JSON Schema 不支持的精化规则提供明确 invariant 说明和测试，不能悄悄丢失。
3. 从 schema 生成 OpenAPI；lint 后做破坏性 diff；金额 string、null/zero、unknown enum 拒绝行为、分页/导出白名单逐项检查。
4. 从同一 OpenAPI 生成 client/types；生成目录不手改；生成器不得读生产接口/秘密。
5. typecheck、fixture round-trip、Fastify inject 的请求/响应 contract 测试；重新生成后应无未提交差异。

Prisma 类型仅限 db；领域对象与 wire DTO 明确 mapper。OpenAPI 的 OAuth/模型示例不宣称未经验证协议；本平台 API 前缀 `/api/v1`，模型端点只按原生已验证路径 whitelist，不硬称任何 chat/media 路径可用。

## 8. 配置、环境变量与秘密

### 8.1 三层配置

1. 版本化非秘密配置：capability matrix、origin allowlist、业务规则引用、currency 配置 ID、限流 profile、worker 租约/批量。金额/币种/费率/TBD 不通过默认值悄悄批准。
2. 运行环境绑定：environment、instance、epoch、host/port、DB/Redis、原生私网 URL。启动时 schema 验证跨环境绑定，不能测试商户连生产实例。
3. 秘密：SecretStore/KMS/获准原生安全存储，运行时注入或以 ref 解析。不得提交真实 `.env`，不得通过 Vite 配置注入秘密。

| 拟定配置键类别 | 允许位置 | 拒绝条件 |
|---|---|---|
| `VITE_PUBLIC_API_BASE=/api/v1`、audience、公开 build/version | site/console 构建；视为公开 | 绝对内核地址、admin key、DSN、OAuth secret、支付 secret 出现在 `VITE_*` |
| `APP_ENV`、`INSTANCE_ID`、`GATEWAY_EPOCH`、app/ops origins | api/worker 启动配置 | origin 非精确匹配、app/ops 混 audience、epoch 缺失 |
| `BUSINESS_DATABASE_URL`、运行角色、`REDIS_URL` | server SecretStore/环境 | 指向内核 DB；测试/生产混用；缺 TLS/权限证据 |
| native base URL/admin secret ref/内部 user secret refs | sub2api-adapter server-only | 来自用户输入；native 主机出现在公开 bundle；scope 无法约束 |
| X client/redirect/scope，Grok 授权批准版本 | server 配置+秘密引用 | 未批准 client/scope/redirect 即启用真实 OAuth |
| payment/payout provider、商户/环境、签名 key ref | payment-adapters server-only | mock 与 production 混用；许可证/资质缺失仍启用收付 |
| session/CSRF/step-up/WebAuthn policy | api server-only | TTL/恢复/复核规则未批准仍开放敏感写 |
| feature gates + evidence/approval refs | 服务端版本配置；前端仅投影 | 客户端 flag 可开启真实能力；失效证据不关闭能力 |

仅 bootstrap 读取 process.env，经 Zod4 验证为不可变 Config 传入组件；业务函数不能随处 process.env。`.env.example` 将来只能合成占位，不提供可用 secret 或安全性未审默认值。启动配置错误即拒绝受影响能力就绪，health 分开报告存活、依赖、capability readiness。

### 8.2 平台开关不等于数据面执行

关闭新充值/提现/授权可由 API 服务端 gate 拦截；停止模型调度需 Caddy/原生 group/key/账号控制实际生效。平台 DB 中暂停标记不在模型请求路径，不能独自提供强阻断。开关返回处理中直到执行证据齐全，传播未知告警；历史查询/账务责任不能因关闭 feature 删除。

## 9. 将来的脚本与 CI 顺序

以下命令名是待创建工程的脚本契约，**本轮没有创建或执行**。全部使用 workspace 固定 Node/pnpm，不能混 npm/yarn。

| 顺序 | 拟定脚本 / 作用 | 失败处理 |
|---|---|---|
| 0 | `pnpm run preflight`：工具 patch、Windows/托管依赖身份、origin/env、禁虚拟化、无秘密 | 缺环境标 BLOCKED；不得自动拉容器或降为 mock 计 PASS |
| 1 | `pnpm install --frozen-lockfile`（仅获准建工程/安装后）；依赖完整性/许可证/SBOM | lockfile 不符即失败，不使用自动 audit fix |
| 2 | `pnpm run check:format`、`lint`、`check:imports`、`check:secrets` | 依赖环/跨边界/secret 阻断 |
| 3 | `pnpm run contracts:generate`、`contracts:check`、`openapi:lint`、`openapi:diff` | 生成差异/破坏协议须审批，不能跳过字段 |
| 4 | `pnpm run typecheck`：contracts/domain→db/adapters/ui→apps | 服务端模块进入 browser build 即失败 |
| 5 | `pnpm run test:unit`、`test:property`、`test:contract:mock` | 只产生模拟级报告；随机 seed/path 留证 |
| 6 | `pnpm run db:validate`、`db:check-migrations`；隔离业务库 integration | 只业务库；缺 PG17/Redis7.4 不替换假实现当集成通过 |
| 7 | `pnpm run test:contract:native`、`test:integration`、`test:fault` | 原生版本/能力缺口与 unknown 分支必须报告 |
| 8 | `pnpm run build`、`check:bundle-secrets`、`test:e2e` | 独立测试 profile、合成数据；无自动生产模型测试 |
| 9 | `pnpm run test:upgrade`、`test:security`、获准 `test:performance` | 候选版本失败不能 promote；不双发真实业务 |
| 10 | `pnpm run release:evidence`：TC/FR/IR/NFR、版本、未开放项、人类审批 | 技术 PASS 不替代许可/商户/上游隐私；缺证据关闭 feature |

`db:generate`/`db:migrate:*` 将来只显式使用业务 schema；禁止启动应用时自动 migrate 生产。api/worker/site/console 的 dev/build 脚本职责分开，worker 不以 api import 启动第二 HTTP listener。详细验证见[安全、观测与测试](<08-security-observability-and-testing.md>)，发布门禁见[部署升级](<09-deployment-upgrade-and-runbooks.md>)及[实施追踪](<10-implementation-and-traceability.md>)。

## 10. Windows 原生与获准依赖环境

- 本机只用经核验的 Windows 原生 Node24/pnpm10、PG17 和原生测试进程。Redis7.4 若无获准且版本/许可证/行为兼容的 Windows 原生发行，使用**预先获准的托管隔离测试实例**；不假设任一 Windows 兼容服务就是 Redis7.4。无依赖就 BLOCKED。
- **禁止 Testcontainers、Docker、Docker Desktop、WSL、虚拟机、容器 runner、自动下载 Linux 镜像作为“快速测试环境”。** CI 必须使用已批准的原生主机/专用服务；默认托管流水线的容器作业也不能偷用。
- 原生 Sub2API 官方 Linux 二进制不代表本机 Windows 可运行。没有本机运行证据时，开发用 MSW/合成 HTTP mock；真实契约测试仅使用经明确批准的专用测试机/托管内核实例。不得改源码造 Windows fork，不能用 mock PASS 宣称真实原生通过。
- 系统依赖、专用测试机、数据库创建、真实 OAuth/支付、浏览器测试执行和部署均需对应授权；本文不授予安装/连接/启用权限。本轮不启动它们。
- integration/fault 使用独立数据库、最小角色、合成数据集、固定 seed/时钟与资源清理清单；任何 unknown 金融责任留 case，不以删库/解占款强行清场。

## 11. 工程评审退出点

1. 四 apps/七 packages 的边界与无环 import 检查可执行；浏览器不含内核/DB/server 秘密。
2. 公开 DTO、native schema、领域类型、Prisma 类型分离；金额和 ID 不损精度，时间/quote/状态可追溯。
3. 每个写用例有归属/角色/step-up/版本/业务唯一键/外部 unknown/审计/outbox 方案，不存在 Controller 直接二扣或 Repo 调远端。
4. mock、native contract、正式渠道沙箱、受控真实范围分别留证；依赖缺失不绕过虚拟化限制，不改 47 TC 为 PASS。
5. 无硬预占、usage best-effort、隔离组、backend_mode、许可/隐私缺口均有 server feature gate，未批准前不生产放行。
6. 任何新增目录/依赖边/技术线/公开路由都同步[技术基线](<00-stack-and-architecture.md>)与[实施追踪](<10-implementation-and-traceability.md>)，不在本章静默扩大 scope。
