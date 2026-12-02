# 07 前端实现：路由、状态、数据与交互

> draft v0.3 · 技术开发规格，待评审。React 页面、API 与测试均是拟建目标，不是实现或验收结果。本轮不创建应用、不安装依赖、不运行浏览器、不用真实用户资源测试。

## 1. 实现边界与固定栈

本章将[页面与旅程](<../requirements/02-pages-and-user-journeys.md>)的 J-01～J-08 落到[仓库模块](<02-repository-and-modules.md>)的 site / console。使用 React 19、Vite 7、React Router 7、TanStack Query 5、Tailwind CSS 4、Radix、React Hook Form 7、Zod 4、TypeScript 5.9；精确 patch 在创建工程时锁定，禁止 latest。wire DTO / 错误 / Operation 由[API契约](<06-api-and-adapter-contracts.md>)冻结，本章 QueryKey、页面字段与专用交付路由均为候选 schema/交互设计，不是新增 HTTP 能力事实；资金与领域状态来自[数据模型](<03-data-model-and-ledgers.md>)、[业务算法](<05-business-algorithms-and-workers.md>)及[需求状态机](<../requirements/04-domain-and-state-machines.md>)。

- site 是公开静态站，console 是静态 SPA；console 同一工程包含 app/ops route。ops 使用独立 origin、session audience、CSRF 和 step-up，不能用 app session 升成 ops。相同静态代码不意味着相同数据权限。
- 浏览器只调用同 origin 的 AnyGrok `/api/v1`。不导入 sub2api-adapter，不知道内核地址、admin API、native JWT 或内部 native user 密码。API消费者的模型协议由其客户端持原生消费 Key 经 Caddy 已验证白名单调用，**不是 console 的常规请求**。
- 首版无自动“测试 Key / 测试供给 / Playground / 试一条模型请求”。目录、余额、健康和示例页面不得暗中烧用户额度。未来若另批 Playground，须明确费用、数据、资源与用户主动确认，不能借 QA/截图偷用真实用户资源。
- 原生 backend_mode 影响普通 user Key/refresh 端点，托管委托首版须按[原生契约](<01-native-sub2api-contracts.md>)关闭该模式并由私网/边缘 allowlist 隐藏内核，不是前端隐藏菜单即可。

## 2. 路由表：先确定页面，再确定数据

### 2.1 路由元信息和守卫

每条 route 需要 `audience`、`auth`、`required_capabilities`、`required_permissions`、`phase`、`title`、`error_boundary`、`sensitive`。Router loader 只协调 session 与 Query 缓存，不另造第二份请求状态。顺序为 origin/audience 校验 → `/me` → subject/权限/capability 投影 → 页面读取；不先展示缓存私有内容再跳登录。不存在/不可见对象沿用服务端统一策略，不在路由错误页泄露所有者。

权限缩写：P=公开；U=本人平台身份；C=本人 ready 消费主体；SA=本人获准供给申请/授权会话；S=本人供给资源/受益主体；O/F/R/A=获权运营/财务/风控/只读审计。角色不自动跨对象/字段扩权。表中 `K(...)` 是第3节 QueryKey 工厂；API 端点最终由06/OpenAPI冻结，不由前端另造通用代理。

### 2.2 公共 site 与登录结果

| 路由 | 权限/阶段 | 字段/主动作 | 查询键 / 特殊失败出口 |
|---|---|---|---|
| `/` | P/G1 | 已验证定位、消费/供给分开入口、开放状态、条款 | `Pub('capabilities')`；来源不可得不宣称开放 |
| `/pricing` | P/G1 | 获准模型、协议、单位、公开价、版本/effective_at；登录看适用价 | `Pub('catalog',version)`；未发布/失败不显示假价 |
| `/supply` | P/G2说明 | 资格/许可/隐私/现金保护、规则链接、邀请状态 | `Pub('supply-policy',version)`；gate关只显示说明 |
| `/developers`、`/developers/:slug` | P/G1 | 已验收Base URL/路径/协议、SSE/错误/重试、占位Key例子 | `Pub('developer-doc',slug,version)`；未知模型端点不出示例，无自动请求 |
| `/status` | P/G1 | 公开组件、事件、observed_at，无内部地址 | `Pub('status')`；无监测显示未知，不画绿色正常 |
| `/faq`、`/legal/:document` | P/对应阶段 | FAQ；条款标题/版本/生效范围/历史 | `Pub('content',kind,version)`；需同意文本取不到则阻止后续同意写 |
| `/login` | 访客/G1 | X身份说明、未预勾的必要同意、站内return目标、恢复 | `Pub('auth-policy')`；未批准client不开OAuth；非站内return拒绝 |
| `/auth/result` | 最小一次性结果/G1/G2 | success/cancel/expired/denied/pending/unknown，非秘密操作引用 | `K('auth-result',result_ref)`；不读取/显示code/token；后端callback清query后303到此页 |

正式 X/Grok callback 是服务端路由。结果页不能通过 `?success=true` 自行登录、入池或记账；展示的 result_ref 也不是 bearer 凭证，查询仍校验其会话/归属。

### 2.3 console 身份与消费

| 路由 | 权限/阶段 | 关键字段与写动作 | QueryKey / 失败与恢复 |
|---|---|---|---|
| `/app` | U/G1～G3 | 分区消费/供给/收益、独立更新时间、资格与近期操作 | `K('dashboard')`；卡片独立故障，不能混成总可用资产 |
| `/app/onboarding` | U/G1 | provisioning/ready/sync_failed/result_unknown、原操作与as_of | `K('provisioning')`；未ready禁Key/付款，仍可安全设置/工单 |
| `/app/settings/profile` | U/G1/P1 | 稳定身份只读、允许昵称、验证联系渠道、协议记录 | `K('profile')`、`K('consents')`；保存冲突保留非敏感草稿，不改subject/受益人 |
| `/app/settings/security` | U/G1 | 会话、WebAuthn因子/恢复状态、撤销/退出/step-up | `K('sessions')`、`K('security')`；撤销超时查原操作，不假报远端全部退出 |
| `/app/settings/notifications` | U/G1/P1 | 分类/渠道验证、必要与非必要区别 | `K('notification-preferences')`；必要安全/财务通知不随总开关取消 |
| `/app/consume` | C/G1 | native余额、as_of、来源、已核验/待核实分开、Key入口 | `K('balance')`、`K('usage-summary',filter)`；余额源故障未知，不0 |
| `/app/models`、`/app/models/:modelId` | C/G1 | 本人模型、适用价/单位/版本/时点、已验证限制和协议 | `K('catalog',price_version)`、`K('model',id,version)`；陈旧/停用需刷新，不允许客户端扩权 |
| `/app/keys`、`/app/keys/:keyId` | C/G1 | 别名/前缀/末尾、生命周期、模型/期限/受支持限制、时间；创建/撤销/轮换 | `K('keys',filter)`、`K('key',id)`；CAPABILITY_UNAVAILABLE说明；创建unknown只查原操作 |
| `/app/usage`、`/app/usage/:requestRef` | C/G1 | 本人请求引用、执行/计费/证据分轴、模型/计量/费用/版本/时间、争议入口 | `K('usage',filter,cursor,watermark)`、`K('usage-detail',ref)`；源缺口/partial标明，不声称完整流水 |
| `/app/analytics` | C/G1/P1 | 同范围/时区/水位聚合、pending数量、表格、导出任务 | `K('analytics',filter,watermark)`、`K('exports',filter)`；过大范围拒绝/分段，不截取后称全部 |
| `/app/billing/top-up` | C/G1 | 原币/入额度/费用/商户、quote/规则版本/有效期，主动确认/托管支付 | `K('top-up-options')`、`K('quote',id)`；QUOTE_EXPIRED重新报价/确认，不自动付款 |
| `/app/billing/orders`、`/app/billing/orders/:orderId` | C/G1 | receipt/fulfillment两轴、金额快照、支付/加额时间、原引用、退款请求 | `K('orders',filter,cursor)`、`K('order',id)`、`K('credit-operation',id)`；付款成功参数无效，unknown查原单 |
| `/app/support`、`/app/support/:ticketId` | U/G1 | 分类、本人凭证、非秘密说明、消息/状态、补充/升级 | `K('tickets',filter)`、`K('ticket',id)`；引用他人/敏感材料拒绝，工单回复不改账 |

消费 Key 创建界面只显示能力矩阵证实的字段。名称/过期/模型/IP/预算/并发均不能因为需求提到就默认可用；未证明的硬预算、IP限制和硬零透支不开可保存控件，不称“保存成功即执行”。standard group 是服务端派生的安全分组，不允许用户挑原生 group/account 或 arbitrary ID。

### 2.4 供给、收益与资金

| 路由 | 权限/阶段 | 关键字段与动作 | QueryKey / 特殊恢复 |
|---|---|---|---|
| `/app/supply` | U/S/G2 | 资格、资源各轴数量、匿名用量、收益核验/未开放原因 | `K('supply-dashboard')`；未批准显示说明/申请，无假可交易CTA |
| `/app/supply/apply` | U/G2 | 必要资料、条款/隐私/风险版本、同意、审核进度 | `K('supply-application')`；无许可/同意不给真实授权 |
| `/app/supply/connect` | SA/G2 | 申请/会话引用、官方目标域、scope、expires_at、后端结果、隔离/审核步骤 | `K('supply-authorization',id)`；取消/关闭窗口不等撤权；不问X/Grok密码、Cookie、验证码 |
| `/app/supply/accounts`、`/app/supply/accounts/:resourceId` | S/G2 | 别名/脱敏身份、binding/sharing/health/risk/paid_isolation/schedulability、容量来源/时间、原操作 | `K('resources',filter)`、`K('resource',id)`；未知容量不画100%，暂停/撤销待确认 |
| `/app/supply/accounts/:resourceId/sharing` | S/G2 | 只经证实模型/限制/窗口、旧生效值/草稿/revision、在途说明 | `K('share-policy',id,version)`；版本冲突重确认，未证硬预留无开关 |
| `/app/supply/usage` | S/G2 | 匿名供给凭证、资源/模型/合格贡献、计量/核验等级、探测/缓存、本人收益引用 | `K('supply-usage',filter,cursor,watermark)`；不能反查买方request/Key/IP/正文 |
| `/app/earnings` | S/G2预估/G3资产 | estimated、pending、hold、available、reserved、paid分栏，币种/规则、核验范围 | `K('earnings',period,currency_config_id)`；native纯HTTP证据不足auto release关，不标可提现 |
| `/app/settlements`、`/app/settlements/:settlementId` | S/G3 | 具体周期/时区、水位/覆盖、状态、贡献、保留/释放/调整/延期原因 | `K('settlements',filter)`、`K('settlement',id)`；blocked/迟到不改旧单 |
| `/app/payout-accounts` | S/G3 | 脱敏收款资料、验证/version、变更step-up/通知 | `K('payout-accounts')`；变更废弃旧quote，不显示支付秘密 |
| `/app/payouts`、`/app/payouts/:payoutId` | S/G3 | released余额、quote gross/fee/net、目的账户版本、占款/复核/渠道/unknown、取消意图 | `K('payouts',filter)`、`K('payout',id)`；unknown/cancel_requested继续占款，不给“重新打款” |

供给激活不是本地 toggle。原生 Create 先落 active/schedulable=true 再绑定组，UI不能说“原子不可调度建号”。必须先验证 ungrouped 全程不可达：每把生产Key显式standard group、严格allowed groups、禁group-less/simple/subscription/复合/fallback/unrestricted，quarantine无Key；然后创建、setSchedulable(false)、回读、审核。任一证据失效则向导/激活按钮关闭，由服务端 gate 同时阻断。

### 2.5 同一 console 工程内的 ops 路由

仅 ops origin 装载以下 route，独立认证。每个列表、详情、动作和导出分别授权；金额和个人信息由后台按字段白名单返回。

| 路由 | 最小权限 | 字段/动作 | QueryKey / 特殊错误 |
|---|---|---|---|
| `/ops` | O/R/F按职责 | 获权风险/任务、来源时间、工单/告警 | `K('ops-dashboard')`；无数据非正常 |
| `/ops/users`、`/ops/users/:userId` | 用户查询/限制scope | 脱敏身份、资格、映射状态、允许限制及理由 | `K('ops-users',filter)`、`K('ops-user',id)`；越权字段不随响应下发 |
| `/ops/supply/reviews`、`/ops/supply/reviews/:applicationId` | 供给审核/复核 | 证据/版本/到期、准入矩阵、补充/驳回/批准 | `K('ops-reviews',filter)`、`K('ops-review',id)`；EVIDENCE_GAP不可强批、VERSION_CONFLICT重读 |
| `/ops/supply/accounts/:resourceId` | 供给运维/R | 各轴、现金隔离/组证据、受控停用/恢复、传播结果 | `K('ops-resource',id)`；未知不标完成，恢复不绕用户暂停 |
| `/ops/tickets`、`/ops/tickets/:ticketId` | 分派客服/升级职责 | 分类、最小引用、内部/对外消息、升级结论 | `K('ops-tickets',filter)`、`K('ops-ticket',id)`；普通回复不可调账 |
| `/ops/config`、`/ops/config/:versionId` | 草稿/审核/发布分离 | 差异/范围/批准、未来生效、native核验/版本回退 | `K('ops-configs',filter)`、`K('ops-config',id)`；回退发布新版本，不抹历史 |
| `/ops/alerts`、`/ops/alerts/:alertId` | 分域O/R/F | 原因、范围、observed_at、owner、原操作、ack进展 | `K('ops-alerts',filter)`、`K('ops-alert',id)`；ack告警不等资金成功 |
| `/ops/controls` | 获权紧急操作+step-up | 精确范围、原因、确认/复核、执行传播、恢复守卫 | `K('ops-controls')`；不能靠UI开关截断native数据面 |
| `/ops/audit`、`/ops/audit/:auditRef` | A/获权查询 | actor/角色/对象/动作/时间/审批/diff/结果，受控导出 | `K('ops-audit',filter,cursor)`、`K('ops-audit-detail',ref)`；日志缺口要可见 |
| `/ops/finance/:section` | F经办/复核/R | 订单、对账case、结算/调整、提现审核；允许动作由服务端返回 | `K('ops-finance',section,filter)`；FOUR_EYES_REQUIRED、RESULT_STILL_UNKNOWN不得绕过 |

客服不改余额、审计不写、经办不自审、运营不默认可读全部秘密。ops 也无“任意 native 路径执行器”和模型“测试用户Key”按钮；privileged worker 的 full_access 风险不能转移给一个隐藏前端 route。

## 3. QueryKey、请求与缓存约束

### 3.1 键工厂与数据所有者

```ts
// 设计示意；principal/scope 来自服务端 /me，全部 ID 为 string。
K(resource, ...parts) = [
  'api-v1', audience, principal_id, subject_scope_id, resource, ...parts
];
Pub(resource, ...parts) = ['public-v1', resource, ...parts];
```

- `audience=app|ops`；scope 区分 consumer/supplier/受益主体或ops职责域，不能只按“当前用户”把买方/供给者数据拼接。列表键包含归一化 filter、cursor、sort、timezone、水位；详情包含对象ID/需要的版本。
- session cookie/token、nativeKey明文、OAuth state/code、PKCE、收款原文不得进 QueryKey、URL、Router state、TanStack devtools、错误追踪或 analytics。query 的 owner ID 仅本地隔离键，不成为服务端授权依据。
- 不持久化私有 Query cache 到 localStorage/IndexedDB；不创建缓存私有 API 的 Service Worker。公共静态内容可缓存但独立 cache namespace，不能缓存登录结果/秘密交付。
- 身份切换/退出/401：先 cancelQueries、停止轮询/订阅、清 query 和 mutation cache、清一次性明文/表单秘密，再进入访客态。跨标签仅 BroadcastChannel 发“session_changed”无secret信号，接收方重新 `/me`，不交换cookie/token。
- 窗口重获焦点可受控刷新普通GET；敏感页/余额按server as_of标过时，不因重渲染称“实时”。background轮询关闭，离开页面abort读取；abort POST不代表撤销已发送业务。

### 3.2 HTTP 与 Router 的单一数据通道

通过 contracts 生成 typed fetch client；同源 `credentials: same-origin`，写操作附 CSRF、Idempotency-Key、If-Match（适用）。响应按 schema 验证；不认识的金融枚举进入“不支持/待核实”而不是 active/paid 兜底。Router loader用 QueryClient ensureQueryData/prefetch 编排，不同时开启两套 raw fetch。route/card 各有 ErrorBoundary；async错误显式反馈，不只靠渲染边界。

只读 GET 的 retry 有界，遵守 Retry-After和server策略；401/403/404/409/422不盲重试；503/网络错误可对幂等GET退避。mutation retry默认关闭；重试取决于server `retry`与effect。每次用户**新意图**生成一个请求键，当前意图的键在双击/重发时保持；未收到operation_id的unknown先用同键/原命令查询契约恢复，不能每点一次生成新key。没有安全恢复接口则进工单，不让浏览器猜测无效果。

### 3.3 缓存失效表

| 经服务端确认的变化 | 允许失效 | 不允许乐观修改 |
|---|---|---|
| Key创建/停用/轮换 | 本主体keys/key、provisioning或capabilities（需要时） | 未确认即active/disabled；在缓存保留Key明文 |
| 支付确认/credit确认 | 原order、原credit-operation、balance；原单详情驱动 | 付款返回立即balance += amount |
| supply命令确认 | 本资源/列表/sharing及原Operation | toggle即paused/revoked/active，清历史收益 |
| quote/destination变更 | 原quote与目的账户/可确认动作 | 修改旧quote快照；unknown出款释放reserved |
| settlement/payout状态更新 | 本period/statement/payout、资金分区 | estimated移available、paid回failed |
| role/session变化 | 清整个该audience私有cache并重新`/me` | 沿用旧权限直到页面刷新 |

## 4. 表单、DTO 与金额/时间/quote

### 4.1 RHF7 + Zod4

表单schema复用 contracts 可公开验证部分；服务端仍校验权限、状态、source/quote。输入采用文本、明确单位/格式/空值含义；金额不用 `valueAsNumber`、parseFloat、Number、科学计数法或浮点toFixed补差。非敏感草稿可在组件内保留，原则上不跨身份持久化。错误有字段关联和顶部摘要；不是所有网络失败都清空用户输入。协议与分享同意不预勾。

### 4.2 金额与计量展示

- API金额/费率/大ID全是字符串；金额值结合 `currency_config_id`、已批准scale/rounding和来源版本显示。可用Decimal10或字符串分组的formatter，不先转Number。Intl用于语言/分隔模式时不得导致精度损失。
- 正式金额未批准显示“未发布”，未知显示“待核实/未知”，显式0才显示0。实付、赠金、消费执行余额、预估收益、pending/hold/available/reserved/paid分别显示，不相加为“总可用资产”。
- 原生source amount可展示为“来源报告金额”，必须携带 source/as_of/核验状态；不能把usage_log金额当已完成平台扣费镜像。计量known只说字段已知，coverage可仍partial。
- 分币种/口径统计，不擅自换汇；费用/税费/gross/net字段按server quote，前端只排版不重算可信总额。

### 4.3 时间与范围

wire 使用 UTC RFC3339；epoch显式`_ms`并拒绝单位错配。展示用户选择时区与原UTC可查；结算period展示服务端确定的业务时区、`[from,to)`边界，切浏览器时区不改周期。每个卡片保留自己的 observed_at/as_of/watermark，不用“刚刷新整页”覆盖数据来源时间。预计日期只能来自批准服务端字段并标预计，不用倒计时自行推定到账。

### 4.4 Quote 两阶段确认

quote签发/接受/建单协议见06。DTO统一引用 `quote_id`、`version`、`digest`；订单/提现的字段名称以生成client为准。确认页展示purpose、原币/入额度/gross/fee/net、destination版本、规则版本、有效期；只能提交引用与用户确认，不覆盖金额/币种/digest/目的。服务端校验为最终权威，前端倒计时只是提示。

- 过期/资料变化 → 保留原非秘密输入，明确新旧差异，重新取quote并要求用户确认，不自动接受新费用。
- 已占款但未发 → 显示暂停待处理，由server先撤销发送权/终止原责任链，再允许新报价；UI不能直接解占款。
- 可能已发/result_unknown → 原引用只读查询/工单；quote过期不能退款/释放/重付。迟到实收显示异常认领/原路退款进度，不按过期优惠悄履约。

## 5. async 202、错误与一次性秘密交付

### 5.1 Operation 容器不等于领域终态

1. mutation返回202时，仅说明**平台意图已可靠持久化**。显示operation_id、动作对象、安全摘要、受理时间，读同一Operation。不能把202当Key已建、额度可用、暂停完成或出款成功。
2. Operation工作进度、CreditOperation/Withdrawal领域状态、公开API effect_state各自显示。内部dispatch效果分类不由UI自行推导；例如worker结束不证明外部未发生。
3. 只轮询原操作，server建议间隔/Retry-After有界退避，可见性控制；unknown显示待核实和人工入口，不能换键提交同义动作。native写采用single dispatch，重复平台幂等请求只恢复原责任链，不允许触发第二次native create/add；401认证更新也不盲重放原写。
4. 刷新通过对象/operation引用恢复，不靠localStorage token/secret。若POST回执丢失且无引用，以原幂等查询契约或工单恢复，不重新建户/Key/付款。
5. 查询202/GET进度不具有副作用；取消HTTP请求仅停止等待，不等于取消业务。真正取消必须有对应命令与server终局证据。

### 5.2 统一错误映射

| HTTP / 错误族 | 页面行为 | 副作用规则 |
|---|---|---|
| 400/422 格式/领域失败 | 字段错误+摘要，保留非敏感输入 | 只有server明确effect=none才说未执行 |
| 401 | 清秘密及私有cache、去登录、保留合法站内目标 | 不自动登录后重放资金mutation |
| 403 / STEP_UP_REQUIRED | 无权则安全说明；step-up则绑定原意图重新验证 | 不因弹窗成功绕过对象/版本复验 |
| 404 不存在/不可见 | 通用对象不可用、返回本人列表 | 不提供存在性/主人提示 |
| 428 缺If-Match / 412 VERSION_CONFLICT | 先重读聚合版本/ETag并重新确认；不能覆盖新状态 | 不自动重放原写 |
| 409 幂等/领域状态冲突 | 展示安全差异、重读/重新确认；幂等冲突不换键重做 | 原责任链保留 |
| 429 | 显示可重试时间与请求引用、遵守Retry-After | 不无限轮询，尤其不重发mutation |
| 503 / CAPABILITY_UNAVAILABLE / EVIDENCE_GAP | 对应模块失败/未开放、时间/来源、查询/帮助 | 不降为假成功或混入mock真钱包 |
| CREDIT/PAYOUT/REVOCATION_RESULT_UNKNOWN、网络超时 | “已可能受理，结果待核实”，原操作只读查询/工单 | 不等价失败、不释放、不换key/new payout |

`message`只用于安全文案，不作为程序分支。unknown error code记录脱敏request_id并给通用提示，不原样渲染第三方错误体/HTML/stack。

### 5.3 Key secret 仅一次安全交付

- 普通列表/详情、GET Operation、导出、query cache永不含明文。创建/轮换的专用交付环节在当前认证、对象归属和必要step-up下只允许claim一次。若异步创建，Operation只返回“可交付”标志；专用一次性claim（具体路由由06冻结）才交明文，不能把poll结果变成历史secret查看API。
- secret只在一次性交付组件的短生命周期内存；不进入TanStack mutation持久缓存/调试面板、Router state、URL、analytics、错误报告、自动截图/trace。关闭、离开、logout、pagehide/过期后清引用；浏览器内存不可承诺安全擦除，风险通过最小驻留/不持久化/重新鉴权控制。
- 显示一次性提示、手动选择、用户主动复制及可读复制成功/失败反馈。不得读取剪贴板、后台自动复制、发送客服或把Key夹带在SDK复制样例。复制失败保留当前视图供手选，不假报成功。
- claim/创建回执丢失属于可能已交付或已建，不重新展示历史明文、不自动再创建；展示安全原操作进度并提供受控撤销/重建。刷新/后退不可重开秘密固定URL。
- token、native JWT、OAuth code/verifier、session bearer不进localStorage/sessionStorage/IndexedDB；HttpOnly session由浏览器管理，WebAuthn不要求用户交X/Grok密码。

## 6. 权限与状态的UI投影

### 6.1 Permission / capability 不是一个布尔 admin

`/me`投影可见模块、对象范围、允许动作和不可用原因；页面按allowlist渲染，写前服务端再次鉴权。功能关闭保留解释/历史/申诉，不保留可点击的真钱动作。运营动作需职责、step-up、证据、revision、审批，不能仅看角色名。双身份切模块不合并数据可见性；supplier凭证不含买方requestRef/Key/IP/正文。

已证实standard组执行才可开放关联消费隔离；供给者与已识别关联主体的消费只允许独立官方standard供给组，不可访问市场贡献池。无独立合格组/强制allowed groups证据则禁止供给者消费，不以UI提示替代执行；未知关联身份不是已全部识别。

### 6.2 领域状态到展示/动作

| 领域轴/值 | 文案与可见动作 | 禁止 |
|---|---|---|
| Consumer provisioning/sync_failed/result_unknown | 开通中/明确同步失败/结果待核实；查原任务、帮助 | 未ready创建Key/真实充值 |
| Key requested/creating/result_unknown/disable_requested | 已受理/创建中/待核实/停用待确认；查询原操作 | 原生未确认即active/disabled |
| Resource binding quarantined/pending_review/active/revoking/revoked/rejected | 隔离核验/待审核/绑定有效/撤销处理中/已撤销/不合格 | binding active自动等价可调度 |
| sharing + effective schedulability | 已请求暂停/已暂停/申请恢复；blocked/enabling/enabled/disabling分列 | 本地toggle当执行完成 |
| health unknown/rate_limited/quota_exhausted/reauth_required | 来源/时间、未知/受限/耗尽/需重授权 | healthy覆盖风险暂停/用户暂停 |
| paid isolation unverified/failed | 来源保护未核实/不合格，真实激活关闭 | 免责复选框允许误烧prepaid/on-demand |
| execution completed/partial/failed/cancelled | 调用结果独立标识，未知计量/扣费另列 | 失败自动免费，取消自动零用量 |
| metering known/partial/estimated/unknown + coverage | 数值已知程度和记录覆盖分别显示；conflicting待核验 | known=全量完整、最终account推导全attempt |
| source_only/provisional/reconciled/held | 来源报告/暂定待证/已对账范围/保留核验 | 四等级自动当verified或可提现 |

纯原生HTTP下，usage_log与debit非同事务且可能缺行。`source_only/provisional/reconciled/held`是候选证据等级，**不是独立经济验证结论**；BillingMirror posted需要 verification=verified、逐笔可信映射与覆盖证据，聚合余额一致不足。当前缺证据模式中auto consumption-post、auto earning-release关闭；页面可展示native余额及来源账单并诚实标范围，不虚称全量实时原子流水。

### 6.3 财务状态独立映射

| 对象/状态 | 展示/动作 | 金额说明 |
|---|---|---|
| Payment receipt created/awaiting_confirmation/result_unknown/confirmed/closed/exception | 待付款核验/未知/已确认收款/终局未付关闭/异常；查原单 | receipt confirmed不等额度可用；closed迟到实收异常不丢 |
| fulfillment not_started/credit_queued/credit_submitting/credit_unknown/credited/blocked | 待履约/额度到账中/入额核实中/已确认入额/受阻 | 不把等待显示为可调用；余额再查询native |
| CreditOperation queued/submitting/applied/result_unknown/definitively_not_applied/conflict_quarantined | 排队/提交中/核实已应用/待核实/核实未应用/冲突隔离 | manual_hold是处理标记，不第七个经济终态 |
| Earning estimated/evidence_pending/eligible/excluded | 预计/核验中/合格/排除；附原因/规则 | estimated不成应付；合格不等released |
| 金额分区 pending/hold/available/withdrawal_reserved/paid | 待结算/风险保留/已释放可提/提现中/已出款 | 同一金额不能跨卡重复累计 |
| Statement collecting/validating/blocked/ready_for_review/confirmed/closed | 数据收集/核验/受阻/待复核/已确认/已关账 | 周结确认不是全额立即可提 |
| Withdrawal reserved/review_required/approved/queued/processing/result_unknown/cancel_requested | 已占款/待审核/已批准/排队/处理中/结果未知/取消申请中 | 全程保持reserved；申请取消≠已取消 |
| paid/definitively_failed/rejected/cancelled | 已核实出款/终局未付/未发送且拒绝/终局取消 | 由server一次核销或释放；UI不算，paid乱序失败不回退 |
| Adjustment/Return | 关联原单/周期的新凭证 | 原记录不改写，不自动重发 |

表中closed等概括文案只映射具体schema值，例如付款终局未付为`definitively_unpaid_closed`，不新建持久枚举。操作status、领域状态、证据等级不得复用同一Tag把unknown吞掉。

## 7. 表格、筛选、图表与导出

1. 服务端有界分页、稳定排序+tie-breaker、opaque cursor；URL仅时间/时区/模型/状态/允许别名等非敏感筛选，绝不把收款详情/Key/code放query。筛选对象经Zod归一化，非法query反馈而非默默查全站。
2. 切filter/sort时重置cursor；同查询翻页保留范围/水位说明；page间插入/迟到不假装“已读全量”。保留上一页仅限同身份/同scope且标加载，换身份绝不placeholder旧数据。
3. 空历史、筛选空、权限不可见、来源故障、数据迟到/部分五种状态不同。null金额显示未知；统计只在同币种/时区/口径/水位可重建，待核实数量单列。
4. 表格姓名/别名/说明按文本渲染，禁止用户HTML。排序`aria-sort`，表头/caption/行操作可读；复杂列允许容器内横滚，有首列标签/当前范围，不截断关键金额/状态。
5. 图表提供同口径可读数据表、单位/图例、非仅颜色编码。按模型/Key drill-down保持筛选，不跳至更宽权限。
6. 导出是202任务，创建/执行/下载每次授权；文件manifest给范围、时区、水位、条数、coverage、生成/到期。链接/任务ID非权限，不用可长期转发的公开对象URL；服务端授权后受控下载。
7. CSV/XLSX文本防公式，处理`= + - @`、前导制表/换行与编码，不让“字符串以负号开头”误成公式；金额值按规范列schema处理，不能将任意用户文本标成可信数值。文件无明文Key/凭证/Prompt/买方泄露字段。
8. 导出过大/失败/过期有原因/受控重建动作；撤权或subject变化中止可访问性，不因任务创建时授权就永久可下载。

## 8. a11y、响应式与组件约束

遵循[页面第7节](<../requirements/02-pages-and-user-journeys.md#7-可访问性与响应式验收>)适用WCAG2.2 AA目标，不用自动扫描宣称整体合规。Tailwind4语义token管理颜色/字号/焦点/空间；Radix负责基础焦点行为仍需产品验证；不强行引入新UI框架。

- landmark、跳过导航、连续标题层级；所有图标按钮有可读名，装饰图标aria-hidden。字体正文默认16px/可缩放；金额用tabular数字，状态/单位不可被省略。
- label/说明/单位对应input id；字段错误aria-describedby、aria-invalid；提交错误摘要可跳到字段并合理聚焦。异步保存/复制/unknown用status/live区域，避免每次余额轮询重复报读。
- Dialog打开聚焦标题/首安全项、关闭回原触发点，陷阱只在正确模态范围；破坏性动作默认不聚焦“确认付款/撤销”。不在modal关闭时假称取消已发送业务。
- 键盘完成登录、Key交付、筛选、暂停、撤销、quote确认；WebAuthn允许平台辅助方式及批准恢复，不禁粘贴/密码管理器，不以安全降级解决障碍。
- 文本对比4.5:1、大字3:1、适用非文本3:1；unknown/失败/已确认均文字+图标，不只红绿。交互目标至少满足24×24 CSS px或合规例外，主要触屏动作目标44×44，危险按钮有间隔。
- 测320/768/1440 CSS px、200%文字/浏览器缩放、长金额/多字状态/空数据；页面不整体横溢，只有复杂表格局部滚动；导航窄屏抽屉仍可键盘/读屏关闭。
- respect prefers-reduced-motion；不闪烁危险提示、不用旋转动画作为唯一进度。会话/quote时间由server，过期提示不暗中延长授权。外部授权/新窗口提前告知，弹窗被拦提供正规同页跳转。

## 9. 前端测试与退出条件

测试栈固定Vitest3/MSW2/fast-check4、Playwright1；全部patch创建工程时锁定。本章是计划，**所有业务TC仍NOT_RUN**。详细47条实现映射见[安全、观测与测试](<08-security-observability-and-testing.md>)。

| 层 | 具体测试对象 | 必须断言 |
|---|---|---|
| Unit / property | formatter、filter codec、QueryKey、状态Tag、quotediff、action guard | Decimal字符串不损精度；decode(encode(filter))等价；unknown不零；跨audience/scope键不同；金融新枚举fail-closed |
| Component+MSW | 每route/card loading/empty/error/stale/202/unknown/403/409 | 不乐观到账/停用/paid；字段错误可达；失败局部；真实未开放不混demo余额 |
| Secret security | 一次claim、close/back/reload/401/copy-failure、bundle/cache/console扫描 | 明文只当前交付视图；Query/mutation/storage/URL/日志无canary；回执丢失不重造 |
| Frontend contract | 生成client对OpenAPI、consumer/supplier/ops DTO | 无native raw字段/ID泄露；金额ID string；permission撤销/未知枚举安全呈现 |
| Playwright E2E（另行获准） | J-01～J-08与TC-037～045；独立合成profile | 同幂等键恢复、会话清cache、跨对象拒绝、quotediff重确认、unknown不重付 |
| Accessibility / responsive | TC-039键盘/屏幕阅读器/焦点、320/768/1440/缩放/低运动 | 标签、错误关联、tab顺序、局部表格滚动、状态非仅颜色；人工证据补自动断言 |

E2E默认MSW/隔离假上游，不读取用户浏览器登录态，不自动访问实际模型/支付。需真实native/渠道验证时另有明确授权、测试资源、最大支出与清理清单；模拟PASS不能写成G1/G2/G3批准。测试artifact对secret步骤禁trace/screenshot或做可信脱敏，使用合成canary，不留真实Key。

退出清单：所有开放route有角色/字段/query/error/202覆盖；source_only与verified分开；金额/时间/quote从server且无硬编码比率/币种/周期；native限制缺口对应控件与服务端feature关闭；API响应/缓存/下载不泄露；[技术基线](<00-stack-and-architecture.md>)、[身份安全](<04-identity-keys-and-authorization.md>)和[实施追踪](<10-implementation-and-traceability.md>)一致。
