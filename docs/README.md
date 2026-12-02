# AnyGrok 文档中心

[English](<README.en.md>) · [项目首页](<../README.md>) · [快速指南](<guides/README.md>) · [变更记录](<releases/CHANGELOG.md>)

这里区分 **当前源码怎么用**、**历史设计为何这样做**、**某次验证究竟测了什么**。架构方案不等于已实现功能，合成测试不等于生产验收，提交/push 不等于发布批准。

## 推荐阅读路线

| 我想… | 从这里开始 | 接着阅读 |
| --- | --- | --- |
| 体验产品 | [使用指南](<guides/usage.md>) | [官网/用户/运营源入口](<development/source-map.md>) |
| 理解解决方案 | [架构、数据流与生命周期](<guides/architecture.md>) | [原始产品方案](<01-product-and-architecture.md>)、[需求边界](<requirements/00-scope-and-decisions.md>) |
| 准备正式部署 | [部署与权限隔离](<guides/deployment.md>) | [运行契约](<remediation/v05-runbook.md>)、[升级与恢复](<development/deployment-and-upgrade.md>) |
| 找代码或分支 | [分支/目录约定](<guides/branch-layout.md>) | [模块定位](<development/source-map.md>)、[技术开发手册](<technical/README.md>) |
| 判断是否可以放行 | [证据规则](<guides/deployment.md#验收与证据不是批准的替代>) | [当前进度入口](<remediation/current-progress.json>)、[后续批次目录](<remediation/continue-2026-12-03/batch-01.md>) |

## 当前实现与历史报告的边界

- 用户 App 是 Web 应用；Admin 是同一 console 的独立 ops audience/origin/build；plugins 是服务端 HTTP adapters/connector SDK，当前没有浏览器扩展 UI。
- Native-first：未修改的 Sub2API 是唯一模型执行余额/扣费权威。平台不连内核 DB、不 fork、不二次扣费。
- [Key 创建接线](<remediation/continue-2026-12-03/batch02-key-caller.md>)、[秘密交付](<remediation/continue-2026-12-03/batch02-key-delivery.md>)、[轮换](<remediation/continue-2026-12-03/batch03-rotation.md>)、[退款控制](<remediation/continue-2026-12-03/batch03-refund.md>)、[奖金/补贴](<remediation/continue-2026-12-03/batch03-bonus.md>) 有后续源码说明；旧报告写“尚未实现”时须查看当时 commit/时间，不能覆盖后来的实现，也不能据后续局部通过删除历史失败。
- 真实 PostgreSQL/Redis、独立来源服务、原生行为、OAuth/IdP/硬件因子、命名支付/银行、Linux/TLS、备份恢复与商业放行需对应环境证据；生产仍 HOLD。奖金原生 sender 等明确缺口不能用“可配置”冒充已完成。
- 每份测试报告只覆盖该次 runner/scope。不同批次、fixture 重复用例、Node/Vitest/browser 的数字不简单累加。这里不把旧总数冒充此次重新执行的结果。

## 文档树

| 路径 | 定位 |
| --- | --- |
| [guides](<guides/README.md>) | 当前双语产品/架构/使用/部署/分支指南 |
| [requirements](<requirements/00-scope-and-decisions.md>) | v0.2 需求基线、FR/IR/AC/TC 与待裁定项 |
| [technical](<technical/README.md>) | v0.3 详细方案与原生能力审计；注意版本和来源限定 |
| [development](<development/README.md>) | 模块、契约、实现与运行说明 |
| [review](<review/2026-12-02/review-delivery.md>) / [remediation](<remediation/final-status.md>) | 历史审查、修复、反证、后续批次和机器证据 |
| [releases](<releases/CHANGELOG.md>) | 变更记录；已有归档保留历史身份，不暗示包含最新工作树 |
| [图册](<diagrams/drawio/README.md>) / [交互图](<diagrams/archify/README.md>) | 设计视图，不是生产部署证明 |

## 媒体与维护

截图/GIF/视频使用项目首页列出的稳定目标；仅在真实文件提交后链接/嵌入，并注明 demo 或静态说明、commit、采集与剪辑方式、覆盖范围、脱敏结果。不得把集成架构动画称作不存在的浏览器插件 UI，不用生成图片代替真实运行截图。

修改源码时同步同名 .md / .en.md、更新 [CHANGELOG](<releases/CHANGELOG.md>) 并重新检查相对链接。需求/审查历史保留原判定，只追加新事实和精确来源，不回写“从未失败”。功能提交、Git push 和生产发布逐项授权，不注册自动定时任务。

---

## 历史 v0.2 需求索引（保留原文）

以下内容保留其生成时语境。“本轮只制作文档”等句子只描述历史 v0.2，不描述整个当前仓库。当前操作应使用上方指南与可定位的后续源码证据。


> **draft v0.2 · 待用户评审。** 这是需求基线草案，不是已实现系统、已通过业务测试、已获得商业许可或上线承诺。

## 从这里开始

- **[最新：完整技术开发手册 v0.3](<technical/index.html>)** / [技术文档索引](<technical/README.md>)：固定技术栈、具体业务算法、数据库/API设计、原生Sub2API适配与自动升级。
- 最新约束采用Native-first：旧需求中的候选内核扩展不自动实施；[原生差异与发布门禁](<technical/10-implementation-and-traceability.md>)说明未满足硬需求的处理，不把文档方案视为业务已通过。

- **[打开完整需求评审工作册](<index.html>)**：八章离线阅读，支持章节导航、需求编号/标题检索、打印本章和源文档下载。
- [浏览九页逻辑图册](<diagrams/drawio/atlas-review.html>) / [下载可编辑 draw.io 图册](<diagrams/drawio/anygrok-logic-atlas.drawio>)。
- [查看甘特依赖路线图](<roadmap/roadmap.html>) / [阅读排期假设](<roadmap/roadmap.md>) / [日历文件](<roadmap/roadmap.ics>)。
- [查看实际交付检查与限制](<qa/documentation-validation.md>)。

## 本次形成的需求体系

| 文档 | 主要内容 |
|---|---|
| [00 范围与决策](<requirements/00-scope-and-decisions.md>) | 产品定义、目标与非目标、确认/建议/外部待验证、角色权限、G0～G4及22项决策 |
| [01 功能需求](<requirements/01-functional-requirements.md>) | 身份、消费、Key、供给授权/撤销、日志、运营30条稳定FR |
| [02 页面与用户旅程](<requirements/02-pages-and-user-journeys.md>) | 路由/字段/交互/空加载失败未知态、隐私矩阵、8条端到端旅程及可访问性 |
| [03 资金、计费与结算](<requirements/03-financial-rules.md>) | 20条财务FR、62组GWT，账本不变量、充值/赠金/分润/周结/退款拒付/提现 |
| [04 领域与状态机](<requirements/04-domain-and-state-machines.md>) | 概念实体、键/世代/所有权版本、多个独立生命周期、状态守卫与禁止迁移 |
| [05 系统与 API 契约](<requirements/05-system-and-api-contracts.md>) | 12条IR、职责与信任边界、拟定API/事件/错误契约、adapter、幂等与恢复 |
| [06 质量与验收](<requirements/06-quality-and-acceptance.md>) | 21条NFR、47个NOT_RUN验收场景、故障/性能/恢复与人类放行门禁 |
| [07 需求追踪矩阵](<requirements/07-traceability.md>) | 50条FR与页面、实体、IR、TC、全部62个AC的关系；[CSV](<requirements/07-traceability.csv>)可导入表格 |

金额、币种、分润比例、最低提现、准备金、渠道、SLA等没有因本稿自动确定，统一通过[决策登记表](<requirements/00-scope-and-decisions.md#8-决策登记表>)关闭。

## 配套逻辑图

### Archify 交互图

1. [总体职责与调用通路](<diagrams/archify/architecture-20261202-042029/anygrok-architecture.html>)：业务控制面、内核数据面、唯一扣费。
2. [资金证据流](<diagrams/archify/funds-20261202-042029/anygrok-funds.html>)：充值本金、扣费证据、规则快照到收益。
3. [提现生命周期](<diagrams/archify/payout-20261202-042029/anygrok-payout.html>)：占款、审核、支付及结果未知。

均有可编辑语义JSON；[图表说明与检查限制](<diagrams/archify/README.md>)记录官方browser-check未完成和独立截图审阅边界。

### Draw.io 可编辑图册

九个视图：系统/信任边界、身份资源概念ER、Grok授权隔离入池、审核调度与撤销、充值到账时序、调用重试与扣费、收益归因、周结/风险保留/调整、提现未知结果。不是物理全库ERD或实际部署清单。

### 甘特路线图

起点按用户确认采用 **2026-12-07**，只做依赖情景，**不承诺团队、人力、工期或上线日期**。日历仅为可导入文件，无提醒、无定时任务注册。外部审批占位不是审批时间估计；未满足的经营许可、客户端、上游隐私和支付门禁会阻止相关真实业务，Mock可独立推进。

## 建议评审顺序

1. 先批准产品范围与对象边界，确认“平台user / 内核user / 上游account”映射。
2. 商业/合规确认池化转售、OAuth客户端、上游隐私和支付经营范围。
3. 产品/财务确认币种、价格分润、赠金、周结释放、提现及退款拒付规则。
4. 技术确认固定内核版本、Key委托、计费证据、余额行为和paid隔离；按最新Native-first优先原生组合，缺口列门禁或范围差异，不默认改核。
5. 用页面旅程与验收矩阵冻结首版，再做资源评估与实际研发排期。

## 维护与版本

- 新需求以Markdown为单一可评审来源，修改后重建离线工作册和追踪矩阵。
- 图源、生成脚本、检查报告均在本docs树，临时浏览器缓存不属于交付包。
- 先前[总体方案v0.1](<01-product-and-architecture.md>)与[能力核验v0.1](<02-sub2api-feasibility-and-validation.md>)保留为来源；新需求的结构化裁定以本v0.2为准。
- 本轮只制作文档/图表/排期，没有应用编码、真实账号授权、模型转发、支付出款或生产部署；全部业务TC仍是NOT_RUN。
