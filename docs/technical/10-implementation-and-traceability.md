# 开发任务、Native模式差异与验收追踪

> draft v0.3 · 技术开发设计。本文把可开发内容、原生能力前提和不能承诺的差异分开；不是应用已实现、业务已验收或许可已批准。需求ID沿用[原追踪矩阵](<../requirements/07-traceability.md>)。

## 1. Native模式差异裁定

用户新约束优先选择保持原生Sub2API。旧需求中可能需要内核hook/outbox/动态调度的实现不能继续作为默认开发任务。**不能靠文档改写声称硬需求已实现**，以下差异须产品/财务/安全共同签认；未签认或缺必要事实时按门禁关闭。

| 差异ID | 原需求/旧实现设想 | Native技术事实与替代 | 首版状态/放行条件 |
|---|---|---|---|
| NG-001 | 原子不可调度建account | create硬设active/schedulable，create与BindGroups分步骤；全体Key显式standard组保证ungrouped/quarantine不可达，随后native setSchedulable(false) | 等效隔离需要全路径契约/负向测试；不成立则绑定blocked |
| NG-002 | 对所有native操作细粒度权限 | scoped catalog不覆盖users create/update及Grok；provision/Grok专用privileged worker+full_access+egress路径白名单，读/余额另凭据 | 正式风险接受与隔离后可用；不称native本身已提供每动作scope |
| NG-003 | 后台模式等于隐藏UI | backend_mode会限制用户Key/refresh；保持关闭，用内网监听、路由allowlist、禁止native auth/UI/admin外网 | 外网测试确认仅允许数据面；不暴露用户native登录 |
| NG-004 | 轮询usage等于原子扣费事件 | native扣费/dedup事务与usage best-effort分离；平台只读source observation，核验后才进入财务凭证 | 自动消费金融posted与自动收益释放默认关闭；聚合对账必要非充分 |
| NG-005 | 完整每次attempt记录 | 原生用量/错误覆盖未证明完整，不能从最终account补全前次失败消耗 | 页面展示可核验记录/覆盖说明；强完整性需求未满足，不能标FR全部PASS |
| NG-006 | 严格零透支硬余额 | native存在负余额和预占fail-open路径；平台不得二扣重造实时计费 | G1真实开放前需批准原生行为与有界风险策略或等上游增强；零透支硬要求仍blocked |
| NG-007 | 精确动态自用预留与paid保护 | 不能依赖滞后本地quota避免paid | 无可证明上游hard boundary就不纳included池；预留UI不启用 |
| NG-008 | 调度器逐请求排除owner | 不插native scheduler；供给者及已识别关联主体consumer改official-only standard组 | 严格组隔离和迁组排空通过，缺官方供给则该consumer消费关闭 |
| NG-009 | 无限期native exactly-once资金操作 | observe_only默认需改strict配置，native TTL/actor/重启/查询有限 | 平台永久业务键+固定native key；过窗未知manual_hold，不换键再add |
| NG-010 | 在线改价/所有权仍有每attempt快照 | 无热路径自定义snapshot注入 | 价格维护窗stop/drain，binding epoch owner/rule不在线改；模糊晚到记录held |
| NG-011 | 自动赠金批次与混合来源收益 | native总余额不提供平台lot顺序权威 | 首版活动赠金/混合支付关闭；有充分排序与资金来源证据再开 |
| NG-012 | 原生一键latest更新可视作安全自动更新 | 原生更新会重新选latest、checksum可能可选、rollback仅二进制 | 外置release controller钉candidate/digest、隔离测试/备份/迁移/批准promote；不fork内核 |

NG项不自动取消原需求，来源事实和替代成本分别进入技术评审。仅有人签字也不能把未知扣款变成事实；无法获得足够来源证据时继续held，人工只能核验而不是创造证据。

## 2. 开发顺序与依赖

不重新指定人力/上线日期；原[依赖路线图](<../roadmap/roadmap.md>)是v0.2示例，Native限制会影响生产放行和实际任务估计。本节为新增工程分解。

| 任务ID | 工作包 | 依赖 | 必交付/验收 |
|---|---|---|---|
| DEV-001 | 确认ADR与NG评审 | 无 | 固定技术版本线、需求差异、责任人、禁止fork/DB写策略 |
| DEV-002 | 原生版本及能力清单 | DEV-001 | 01证据、固定artifact/revision、native config哈希与compatibility状态 |
| DEV-003 | Monorepo与CI | DEV-001 | 02目录、严格TS、lockfile、lint/typecheck、依赖边界，不启动虚拟化 |
| DEV-004 | 业务schema与事务原语 | DEV-003 | 03设计DDL→经评审migration、journal post/行锁/幂等/outbox单元测试 |
| DEV-005 | Native mock与HTTP adapter | DEV-002/003 | read/billing/privileged/user委托分域，lossless numeric，错误效果分类 |
| DEV-006 | X身份/平台会话/step-up | DEV-004/005 | subject唯一、CSRF、ops隔离、恢复与撤销测试 |
| DEV-007 | native user开户和Key委托 | DEV-005/006 | backend_mode/native auth配置、create/查回/JWT刷新/Key幂等/权限回读 |
| DEV-008 | 数据面Caddy白名单 | DEV-002/007 | 仅批准模型path、native UI/auth/admin 404、无POST自动重试/缓存 |
| DEV-009 | Quote/收款mock与webhook | DEV-004/006 | raw-body验签、订单/交易双去重、quote不可变、真实provider默认off |
| DEV-010 | Credit操作与unknown恢复 | DEV-005/009 | strict原生幂等配置、actor冻结、TTL边界、no set抹账、人工核验入口 |
| DEV-011 | usage轮询与证据分层 | DEV-005/008 | 日期全分页+重叠/回补、source ID/经济候选键去重、coverage、部分失败可见 |
| DEV-012 | 消费账单与余额对账 | DEV-010/011 | native余额权威、source provisional不冒充posted、差异case与冻结 |
| DEV-013 | 控制台消费页面 | DEV-006~012 | 07queries/202状态/金额字符串/Key一次展示/日志导出/a11y |
| DEV-014 | 分组隔离契约 | DEV-007/008 | standard-only、禁无组/simple/subscription/fallback，quarantine+ungrouped不可达 |
| DEV-015 | 供给授权与审核 | DEV-014 | 04session/可信身份/隔离建号/paused/revoke，paid与上游隐私许可门禁 |
| DEV-016 | 所有权epoch与关联主体迁组 | DEV-014/015 | stop/drain/new epoch、official-only、历史不转归属 |
| DEV-017 | 收益候选、资金分配与核验 | DEV-011/012/016 | rule/owner/funding证据，auto-post默认off，全部缺口held |
| DEV-018 | 周结与风险保留 | DEV-017 | 预览不入账，关账批次digest、水位/全量覆盖、迟到调整 |
| DEV-019 | 提现及退款mock | DEV-004/010/018 | atom reserve、分权审核、查原单unknown、refund先停消费/核实回收再现金 |
| DEV-020 | 运营/工单/审计 | DEV-006/012/015/019 | 职责范围、不能自审、配置发布维护窗、不可变审计 |
| DEV-021 | 可观测与故障演练 | DEV-003~020 | 08指标、秘密canary、DB/Redis/内核断开与重启重放/并发 |
| DEV-022 | 原生部署与升级controller | DEV-002/005/021 | 09候选钉死、备份、单迁移、排空、canary、DB回滚限制与cash追补 |
| DEV-023 | 真实限定G1验收 | DEV-013/021/022 | OAuth/收款/数据处理/原生余额行为批准与相关TC实测；不是订阅市场已闭环 |
| DEV-024 | 受控G2/G3放行 | DEV-015~023 | 商业池/客户端/paid/隐私/资金来源完整证据，auto收益能力若blocked不得假释放 |

实现时将DEV拆成可合并PR，每PR写需求ID、接口schema/测试/迁移/回滚和native兼容范围；不能只提交“接接口页面”。

## 3. 需求主题—实现章节—验证

| 需求 | 主要实现 | 关键验证/差异 |
|---|---|---|
| FR-ID-001~006 | 02Auth/Consumer模块，04身份，06 API，07账户UI | TC-001~004/025/037/038；不以X身份当Grok资格 |
| FR-CONS-001~008 | native balance/catalog/Key投影，04委托，05credit/轮询，06contract | TC-005~016/031/032/040/041/045/046；NG-004/005/006/009 |
| FR-SUP-001~010 | 04quarantine与多轴状态，05归属/收益，07供给页 | TC-002/003/017~021/026/035；NG-001/007/008/010 |
| FR-OPS-001~006 | 02Ops模块，06角色API，07管理，08审计，09runbooks | TC-025/027~030/033/034/042/043/036 |
| FR-BILL-001~008 | 03schema/journal，05支付/credit/对账/退款，06quote | 全部AC-BILL与TC-006~016/022/045/046；金融镜像不能凭source row自动posted |
| FR-SET-001~006 | 03earning/settlement，05候选核验/周结/调整 | AC-SET、TC-019/021/022/032/047；auto收益off不计PASS |
| FR-PAY-001~006 | 03payout账户/占款，05出款恢复，06 API，08职责 | AC-PAY与TC-023~025/044/045；unknown持续占款 |
| IR-001~012 | 00/01/03/04/06/09 | namespace/数字精度/adapter/not原生webhook/升级contract |
| NFR-SEC/REL/PERF/OPS | 08安全测试，09部署升级 | 性能数值是候选验收目标；mock/静态通过不等于真实外部许可 |

逐条47TC到测试层与CI位置由[安全与测试规范](<08-security-observability-and-testing.md>)登记，原62个AC仍完整有效。最终不能因No-fork限制把BLOCKED记成NOT_APPLICABLE而不做产品批准。

## 4. 关键技术验收清单

| ID | 测试 | 必须观察 |
|---|---|---|
| ND-001 | 普通origin请求native /auth /admin /keys /UI /redeem /setup等 | Caddy 404/拒绝，native私网不可达；public仅明确批准模型path |
| ND-002 | scoped读/余额权限与privileged worker任务注入 | native实际权限+内部path白名单+平台role三层拒绝；full_access不进普通BFF |
| ND-003 | 原生strict幂等与observe_only误配置 | strict配置缺失则写blocked；已持久化succeeded的原键回放不新增；余额变化后MarkSucceeded前崩溃必须unknown，生产不重POST，不把TTL内同键当原子证明 |
| ND-004 | native首次create与BindGroups之间故障 | group-less/simple等全禁，ungrouped不被任何有效Key调度 |
| ND-005 | 账号为供给者/已识别关联主体但旧Key缓存仍market | 先停/排空/迁组/回读，未完成不启供给，不能只UI切换 |
| ND-006 | 原生扣费成功但usage写失败 | native余额已变、usage缺口显式case，收益held，不凭余额差补造某资源贡献 |
| ND-007 | 同native请求重放或日志重复/更正 | 来源row去重与(request,key)经济候选分开，不重复镜像，不吞合法新明细 |
| ND-008 | 负余额及预占不可用 | 与原生语义一致，超额风险可见，零透支硬gate不假通过 |
| ND-009 | native token实际费用10位与余额Quantize8 | 保存原文+Decimal，按已验证scale/舍入，不丢差/不把total_cost当实收 |
| ND-010 | 加额度超时后TTL已过/actor轮换 | result_unknown+manual case，不新key/actor再add |
| ND-011 | native价格/rate变更与在途调用 | 维护窗拒新调用、排空、前后版本对照；无法归属held |
| ND-012 | release候选已测但上游又发布latest | controller仍升级已批准digest，不调用重新挑latest的native更新路径 |
| ND-013 | 新内核启动migration部分失败/DB已变化 | maintenance停止资金与调度；不仅换旧binary就开放，按一致恢复runbook |
| ND-014 | 源接口缺少proof但人工点“通过” | 不生成无证据financial posted，证据类型/覆盖缺口可审计，继续held |

本轮这些测试全部NOT_RUN；文档静态校验只能验证ID、链接、schema与示例结构，不能填写ND/TC已通过。

## 5. 生产前置门禁矩阵

每项具有approved scope/version、证据、有效期、责任人，撤销或版本变化重开。

- LEGAL_SUPPLY / OAUTH_CLIENT / UPSTREAM_PRIVACY / PAID_ISOLATION：任何未过，不接入真实跨用户订阅池。
- PAYMENT_RECEIPT / PAYOUT_CHANNEL / CURRENCY_POLICY / BENEFICIARY_KYC：未过，不收付真实资金。
- NATIVE_KEY_DELEGATION / GROUP_ISOLATION / STRICT_IDEMPOTENCY / BILLING_BEHAVIOR：未过，不开放对应消费/供给能力。
- PER_DEBIT_EVIDENCE / FUNDING_PROVENANCE / ATTRIBUTION_COVERAGE：未过，不自动posted消费金融镜像或确认可提现供应应付；原生已扣款事实依旧诚实显示，不能隐瞒。
- UPGRADE_COMPATIBILITY / BACKUP_RESTORE / CASH_RECONCILIATION：未过，不自动promote新版本。

门禁不是只在前端禁按钮；API、worker、原生配置和公开数据面策略共同执行。运营经办不能给自己受益动作审批，紧急停机不会删除历史债务。

## 6. 开发文档与机器工件

- [数据库DDL建议稿](<contracts/platform-schema.sql>)：仅业务库，不连接/改写内核DB，未执行。
- [平台OpenAPI](<contracts/platform-openapi.json>)：我们拟建路由，不是已实现API或原生路由替身。
- [原生兼容矩阵](<contracts/native-compatibility.json>)：默认source_only/not_tested/blocked，不把源码存在写成runtime verified。
- [原生来源核验](<01-native-sub2api-contracts.md>)与[evidence目录内计费审计](<evidence/native-billing-audit.md>)：固定提交证据，非运行结果。

版本变更后重跑文档/契约检查与受控集成测试，发布清单绑定应用commit、native release/digest、adapter/schema/config/价格版本。文档更新不自动授权安装服务、开户、发OAuth或执行SQL。
