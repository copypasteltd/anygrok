# AnyGrok 技术基线与架构决策 v0.3

> 技术开发设计稿，待评审后成为实现基线。本文固定工程技术选择，不表示代码、部署、真实授权、支付或业务验收已经完成。用户最新约束：尽量原生 Sub2API，作为不直面终端用户的转发中台与消费计费中心，方便后续自动升级。

## 1. 文档优先级与范围

- 产品语义沿用[需求基线](<../requirements/00-scope-and-decisions.md>)与[资金规则](<../requirements/03-financial-rules.md>)，本技术稿不批准分润比例、币种、渠道、上游商业许可或提现门槛。
- 新约束明确选择 **Native-first / HTTP-only 集成模式**。对旧需求中曾提出的“必要内核扩展”不再作为默认路线；原生能力不足时先组合原生能力、受控人工流程或保持功能关闭，另列差异供用户评审。不能既承诺完全不改内核，又假装拥有内核没有的能力。
- 技术文档索引：00 技术栈/ADR，01 原生契约，02 工程模块，03 数据与账本，04 身份/Key/授权，05 业务算法/worker，06 API/adapter，07 前端，08 安全/观测/测试，09 部署/升级，10 任务/追踪；[统一入口](<README.md>)附机器可读契约。
- 技术决策以本章 ADR 为唯一工程基线，原生能力事实以[锁定源码契约](<01-native-sub2api-contracts.md>)为准。原需求和图册保留历史，不把旧图中的候选扩展视为本模式必做。
- 全部项目产物位于 anygrok，文档/设计样例集中在 docs。禁止调度本地 Docker、WSL、容器及其他虚拟化环境。

## 2. 固定技术栈

下列主版本线是实现约束，不是对本机安装情况的报告。创建工程时选择该线维护中的安全补丁版，记录完整精确版本/引擎/lockfile；不使用 latest 或浮动依赖。若该线停止维护，以明确 ADR 升级而非悄悄换栈。

| 层 | 选定技术 | 用法与禁止替代 |
|---|---|---|
| Runtime | Node.js 24 LTS | API、worker、构建工具；不混用Bun/Deno |
| 包管理 | pnpm 10 workspace | packageManager锁精确版本，frozen-lockfile；不混npm/yarn lock |
| 语言 | TypeScript 5.9 strict | 所有自建应用/包，开启noUncheckedIndexedAccess；不写第二套JS业务实现 |
| 前端 | React 19 + Vite 7 | 官网与控制台，React Router 7、TanStack Query 5；不使用Next作为替代全栈 |
| UI/表单 | Tailwind CSS 4 + Radix primitives、React Hook Form 7 + Zod 4 | 自建可访问组件，接口验证由共享schema生成 |
| 业务API | NestJS 11 + Fastify 5 | 模块化单体，cookie/session、raw body webhook；不以Express示例替换实际adapter |
| 数据访问 | Prisma 6 + PostgreSQL 17 | 业务库；原子账本和锁用参数化SQL事务，Decimal不转Number |
| 金额计算 | decimal.js 10 | 规范十进制字符串，内部按批准scale精确量化 |
| 队列/缓存 | Redis 7.4 + BullMQ 5 | Redis仅通知/缓存/任务协调；DB outbox和唯一键负责正确性 |
| HTTP | Node内置fetch/Undici + lossless-json 4 | 原生内核JSON数字保留原始十进制文本；金额不经过JSON.parse→Number往返 |
| 认证 | X OAuth 2.0 PKCE + 平台opaque session | jose 6（适用JWT/JWK验证）、WebAuthn由@simplewebauthn server/browser 13实现step-up；不依赖X昵称 |
| 对外边缘 | Caddy 2 | TLS、静态资源、显式路由白名单、原生转发；不是第二计费网关 |
| 内核 | 原生 Sub2API 官方构建/固定发布 | 独立Go服务及其原生PG/Redis；不改VueUI/Go代码/内核表结构 |
| 观测 | OpenTelemetry SDK + Prometheus格式指标 + Pino日志 | JSON脱敏，不含Prompt、Key、OAuth code/token |
| 单元/契约测试 | Vitest 3 + Fastify inject + MSW 2 + fast-check 4 | 金融状态/并发/重放，实际外部接口另做授权集成测试 |
| 前端端到端 | Playwright 1 | 独立测试profile与合成数据，结束关闭任务浏览器；不取用户登录态 |
| API契约 | OpenAPI 3.1 + JSON Schema 2020-12 | 文档与DTO生成，合成fixture，不宣称存在现成服务 |
| 部署 | 原生Linux服务 + systemd；托管或原生PG/Redis | 生产建议，不启动本地Linux虚拟机；Windows开发使用原生进程/获准托管依赖 |

邮件/支付/出款/对象存储厂商未选定。通过Provider接口，mock是默认开发实现；凭据和商务批准缺失时真实provider必须拒绝启动相关能力，不能当作空实现返回成功。

## 3. ADR 决策表

| ID | 已选设计 | 直接约束 |
|---|---|---|
| ADR-001 | Native-first、无持久fork | 不打补丁、不注入内核hook、不改内核schema、不依赖内部SQL/CDC、不得脚本改内核文件 |
| ADR-002 | Sub2API为唯一消费计费执行中心 | 原生价格、分组倍率、余额检查和扣款；平台不可按token再扣一次 |
| ADR-003 | 业务现金/供应应付归AnyGrok | 充值订单、收款确认、实付/赠金来源、分润、周结、提现、退款和审计在业务库 |
| ADR-004 | 原生接口只在适配层使用 | 前端只见AnyGrok业务DTO，不知道内核地址/JWT/admin key；禁止通用proxy接口 |
| ADR-005 | 模型数据面直接反代原生内核 | 客户持原生消费API Key调用AnyGrok域名；不经Nest重复转发/计费，不在边缘自动重试有副作用的POST |
| ADR-006 | 原生能力组合优于扩展 | Key委托/账号隔离等用已证实native入口；没有接口的能力标为unavailable，而非“下周加内核插件” |
| ADR-007 | 原生HTTP轮询摄取 | usage等只读原生管理API，DB inbox/outbox只在AnyGrok，不要求Sub2API给我们自建outbox |
| ADR-008 | 两边余额不同权威 | 可执行余额以内核为准，现金/预付/应付以平台journal为准，差异核验而非set抹平 |
| ADR-009 | 原生Key即客户端Key | 平台Key页面为native user Key管理投影；不再创造可提现token/第二鉴权余额系统 |
| ADR-010 | 固定版本自动验证升级 | 自动发现、下载、测试可做；生产promote受批准policy和门禁控制，不直接拉latest热更 |
| ADR-011 | 以scope/contract批准能力 | 无许可client不发OAuth、paid不可隔离不开included池、隐私未知不处理真实跨用户请求 |
| ADR-012 | 原生局限显式收窄承诺 | 不伪造每次attempt、强零超扣、自用预留、精确剩余quota；未满足硬需求则对应功能不开放 |

## 4. 拟建服务拓扑

```text
浏览器 → www/app/ops.anygrok.example → Caddy
           ├─ 官网/控制台静态资源（React构建）
           └─ /api/v1/* → anygrok-api（NestJS）
                              ├─ 业务PostgreSQL
                              ├─ Redis / worker / platform outbox
                              └─ NativeSub2ApiAdapter → 内网Sub2API HTTP管理面

开发者SDK → api.anygrok.example / 明确批准的模型路径
           → Caddy白名单反代 → 原生Sub2API数据面 → 合格Grok供给
                                      └─ 内核PG/Redis（独立库/用户）

运营 → VPN/身份网关 → 原生Sub2API管理UI（仅紧急维护，受审计）
支付/出款渠道 → AnyGrok验签webhook → 业务订单/journal/outbox
```

域名为保留.example示例，非实际注册部署。官网和app可同站点部署以减小cookie/CSRF复杂度；ops独立origin与session audience。

**不直面用户**指不公开内核UI、登录/注册、管理接口和内部地址。锁定源码的backend_mode会限制普通用户Key/刷新路由，首版需要原生用户委托流程时保持该模式关闭；UI隐藏由网络白名单实现，而不是用该开关替代。API消费者仍会通过AnyGrok域名透明使用原生模型协议和消费Key，这是必要的数据面，不是把内核管理面开放出去。

## 5. 数据权威与禁止写入

| 数据 | 唯一可写权威 | AnyGrok保存 |
|---|---|---|
| X identity / session /业务角色 | AnyGrok | 稳定subject、会话哈希、审计、授权同意 |
| native user/Key/account/group | 原生Sub2API HTTP API | 外部映射、允许字段、操作证据；不直接写表 |
| 模型价格、用户倍率、实际消费扣款 | 原生Sub2API | 版本/变更证据、原始费用文本、镜像与对账 |
| 上游access/refresh token | 原生Sub2API受保护边界 | 尽量仅secret ref；交换到建号短暂中转不留日志/队列 |
| 支付订单与现金/预付分录 | AnyGrok + 渠道事实 | 不可变journal、原单与幂等链 |
| 分润、风险保留、周结、提现 | AnyGrok | 金额分区和受益版本；不写入native user.balance |
| 上游quota/健康 | 上游原始观测 | source/time/unknown；不是现金、不是可提现资产 |

原生余额/Key quota的Nominal USD服务计价单位与平台实际收款/结算法币不是同一概念。首版1:1仅为需批准的“金额→服务购买力”报价映射，不表示内核支持任意法币钱包或真实外汇兑换；所有quote同时标明currency、native_unit与native_credit_amount。选定非1:1需独立转换policy/费用/精度审查。原生负余额中超出实付来源部分不能伪装客户已付，归因保持held；客户应收债权需合同和会计政策另批准。

消费平台账本不参与模型请求的实时扣款授权。本轮锁定源码证实native消费扣费/dedup在其事务内，但usage_log另行best-effort写，故只读usage不是完整原子扣费流水。HTTP轮询得到source observation/provisional明细，不能见一行即自动posted金融镜像或释放收益；聚合对账只是必要非充分条件。另native允许负余额、预占存在fail-open，不能承诺零透支。硬要求未满足时对应生产门禁不通过，详见[计费审计](<evidence/native-billing-audit.md>)。

## 6. 无改核模式的业务实现裁定

1. **支付入口只保留一套**：AnyGrok负责订单和渠道确认，到账后通过native余额增量接口履约；native支付/兑换/自注册等不向终端公开，禁止双入口重复入额。
2. **消费Key托管委托**：优先native受限管理能力；若没有代建Key原生接口，可用平台生成的内部native用户凭证，在服务端走原生登录和Key路由。它不是用户X/Grok密码，不向浏览器交native JWT。是否可用以01证据和实际部署认证策略为准。
3. **隔离建号**：锁定源码建号硬设active/schedulable=true，且先Create再BindGroups，存在暂时ungrouped窗口，不能称quarantine原子化。Native profile必须所有有效Key显式绑定standard组，禁止无组Key、simple、subscription/复合/回落通路；证明ungrouped资源全路径不可达，再OAuth exchange→generic create显式仅quarantine→setSchedulable(false)+回读。quarantine无Key可绑定、空group触发default路径禁用。任一隔离条件未证明，绑定功能关闭，不先创建进生产池再停用。
4. **消费者与供给者池隔离**：首版买方Key只进已批准市场分组；同时是供给者及已识别关联主体的消费者Key限定非市场官方供给组，不能进贡献资源池。加入供给前先冻结其native消费、排空并迁移所有Key，禁止native用户自助改组。只有原生组权限隔离被契约测试证明才恢复。此策略不声称发现所有未知关联身份；发现新的关联风险先停相关主体/收益。若无独立合格供给组或无法强制组权限，供给者不开放消费。
5. **价格变更维护窗**：内核为价格权威；价格变更先停止新调用、排空在途、读取/应用native配置并验证，再发布平台只读目录版本。禁止原生管理员绕过流程临时改倍率。原生远端价卡/后台刷新也会改变实际价，pin二进制不等于pin价格；必须用有证据的原生配置固定刷新来源/策略并验证，不能编造关闭开关。若不能证明期间价固定，目录仅显示observed/as_of，不承诺热路径按平台快照收费，相关自动财务确认继续held并需产品批准该差异。
6. **归因保守**：只对平台摄取、原生确认的合格计费行归因；未记录失败尝试不虚构日志，也不承诺其全量补偿。完整attempt硬需求在Native模式可能受限，需用户批准范围收窄或等待上游原生能力。
7. **升级不双写**：业务迁移与内核迁移分开；不对真实模型请求做双发灰度，不用两份真实充值/出款比较结果。

## 7. Native能力缺口与发布策略

| 缺口 | 默认处理，不改核 | 不可冒充实现 |
|---|---|---|
| 无通用事件/webhook | 管理API轮询、重叠窗、全分页、源ID去重、定期对账 | 自建platform事件不是native outbox；不能宣称绝不漏源记录 |
| 无全attempt可靠证据 | 页面仅展示可核验请求与计费记录，未决/失败覆盖说明 | 从最终account推导全部attempt或精确订阅余量 |
| 无无限期资金幂等/原操作查询 | 先验证native strict幂等配置（锁定配置observe_only默认true，不可保留观察模式）；固定键/actor与原payload作恢复关联；余额与幂等成功记录非同事务，默认单次提交，任何可能已生效的错误只查询/核验，不能仅凭TTL内就自动重发 | 只传key就视幂等、TTL到期换key再add、余额差等于原单证明 |
| 原生并发可透支 | 核实最大并发/输出上限/已批准风险敞口；硬零超扣要求未满足不放行 | 异步平台余额镜像等于硬预占 |
| 无精确暂停/在途观测 | 原生不可调度确认+隔离+保守排空，未证实期间显示处理中 | HTTP200就称全球无新尝试/已撤权 |
| 无可靠paid边界 | 不接入仅included池 | 免责声明允许误烧现金 |

## 8. 开发交付定义

技术文档、示例schema/OpenAPI/SQL是设计工件，不是应用代码或执行过的migration。开发完成至少需：锁精确依赖、原生兼容矩阵通过、FR/IR/NFR/AC/TC追踪、金融并发/恢复、权限与内容隔离、升级演练、许可签认与可观测告警。参见[实施与追踪](<10-implementation-and-traceability.md>)。
