# 变更记录

[English](<CHANGELOG.en.md>) · [项目首页](<../../README.md>) · [文档中心](<../README.md>)

本记录区分当前未发布工作与历史归档。package.version、Git commit/push、tag/release、外部商业批准和生产 promote 是不同事实。未记录的版本不推测其发布日期或完成度。

## 开户／扫描／周结真实PG主链 · 2026-12-03

- 真实原生PG17.12执行23迁移、26业务检查，正式开户请求／ready／未知hold、scanner分页重开、空收益周结认证审核及原操作发布通过；引擎重启后三库状态保持。
- 向前008精确重命名scope锁变量，009补受限批次revision＋1；保持原始来源、锁次序及冻结内容保护。持久revocation和SQL回退／篡改拒绝实际通过。
- 7文件133项相关回归、148源码严格类型、9文件ESLint、全仓构建通过。合成来源、空收益范围与早期失败保留，生产／真实上游／非零结算未验收。见[本轮证据](<../remediation/core-pg-2026-12-03/README.md>)。

[c4630e6 候选](<../remediation/core-pg-2026-12-03/archive/status.json>)已通过 13 步独立重建。25 个旧归档及验证文件均保持原哈希。

## 真实原生PG验收与SQL兼容修复 · 2026-12-03

- 官方校验的原生PG17.12在本机新临时实例执行21份迁移、23项权限／事务／财务持久化检查，重启和pg_dump／pg_restore通过；无Docker／WSL／VM，无原生内核DB访问。
- 修复全新迁移的PL/pgSQL变量遮蔽和CASE语法、Prisma读取void锁结果、runtime漏检BYPASSRLS；向前006／007修复JSONB优先级、未使用变量冲突及journal／policy／owner映射。
- 真实原始测试凭证、单次赠金准入／入账／撤销／重复拒绝、正式store重开与journal篡改拒绝通过。92项相关回归、全仓构建、严格类型和ESLint通过。
- 旧失败报告逐次保留；任务PG全部停止，私有凭据／dump不公开。生产迁移历史须DBA审查，不静默改旧摘要。见[本轮实证](<../remediation/postgres-native-2026-12-03/README.md>)。

本轮候选candidate-20261203-b528c64绑定源提交b528c648…，26,738,971字节，[13步独立重建与22个旧归档／证据不变证明](<../remediation/postgres-native-2026-12-03/archive/status.json>)通过。真实PG验收单独记录，后续证据提交不回写固定源码ZIP。

## 新赠金原生发放与独立原始回执 · 2026-12-03

- 新增显式政策协议、两人原始批准、永久发送admission与prepared-unit事件；历史未知claim不能转为新发送。
- 专用bonus_issue入口只执行正向add，记录私有原始HTTP响应；独立只读source／签名方校验当前权威状态和原文，权威重演后生成不可退款、不可普通分成账批。
- 修复日志等待期间授权过期后仍发送、未知原单阻塞后续命令、单笔恢复触碰其他命令，以及规范化政策UUID与原始ID无法对应的问题。
- 原生推荐返利副作用必须独立审查，capture-derived操作引用不冒充上游交易ID；本入口不启用混合余额扣回或换币。
- 最终15文件140/140相关回归、全仓构建、161当前源码闭包严格测试类型及33文件ESLint通过。真实PG／原生／商业批准仍未验收；见[本轮证据](<../remediation/bonus-native-2026-12-03/README.md>)。

最终候选candidate-20261203-720bb37绑定源提交720bb37a…，26,379,683字节，[13步独立重建与19个旧归档／证据不变证明](<../remediation/bonus-native-2026-12-03/archive/status.json>)通过。中间a17b4f2候选原样保留，后续证据提交不回写固定ZIP。

## 原生Grok快照刷新与权威持久化 · 2026-12-03

- 接入固定原生账户用量GET及显式签名scope/配置，不修改Sub2API；接口可能探测上游，不能称完全无副作用。
- 增加独立readback/signing、原始容量/刷新凭证、当前before-state与原始registry重演、规范化持久化。原生计数仍不证明included额度或权益。
- 未知错误、旧header/新probe、过期、错namespace/owner/binding、原始凭证撤销与数值越权均拒绝或保持unknown；健康刷新不恢复共享或人工暂停。
- 修复政策撤权/门禁停止时无法持久化hold，以及公开Supply policy透出内部字段导致严格DTO500。原始失败记录保留。
- 最终相关回归15文件182/182，全仓构建、190当前源码闭包严格测试类型与27文件ESLint通过；捕获3种实际路由容量响应。无真实PG/native/商业验收。详见[本轮证据](<../remediation/capacity-refresh-2026-12-03/README.md>)。

本轮已生成candidate-20261203-315ed85，固定源提交315ed859…，26,062,654字节，[13步独立重建与旧包不变证明](<../remediation/capacity-refresh-2026-12-03/archive/status.json>)通过。后续证据提交不回写源码包。

## 不可变源码候选与重建工具 · 2026-12-03

- 候选ZIP、manifest和validation使用独立不可变名称，拒绝同名覆盖；候选绑定完整Git提交，要求干净工作树与精确跟踪成员。
- 修复Windows控制台默认编码下含中文路径的JSON输出失败；终端JSON采用ASCII转义保持Unicode可逆，13项归档测试通过，失败候选不覆盖。
- 在外部校验成员/CRC/哈希后执行解包后的检查入口，明确记录外部解析器来源；静态声明计数排除Playwright分组和step。
- 新增独立解包、隔离环境与依赖store、ignore-scripts锁定安装、服务/三端构建、源码与编译烟测工具。构建与包边界扫描共同使用随机合成环境标记，仅记录其哈希；缺少标记的首次失败报告保留。实际候选和重建结果另行记录，不预先声明PASS。
- 公开重建日志对本机路径（含JSON转义形式）与换行标准化，原日志哈希和公开日志哈希分别记录；不改候选ZIP或原执行结果。
- 实际候选candidate-20261203-bca938d已完成13步独立重建，旧10个归档/证据文件哈希未变；[结果与失败尝试](<../remediation/source-candidate-2026-12-03/README.md>)分别记录，后续证据提交不冒称包含在固定源码ZIP内。
- 指南与测试见[源码重建](<../guides/source-reconstruction.md>)。真实数据库/上游/商业批准仍未验收。

## 源码文档发布 · 2026-12-03

五个分支已实际推送并逐一核对远端哈希，见[发布回执](<publication.md>)及[初次原子推送记录](<publication-initial.json>)。这不是生产放行或正式tag/release。

### 本次集成交付

- 整理完整双语README体系：平台、文档中心、APP、Admin、API、worker、Sub2API与支付适配器，保留历史需求和验收证据。
- 实际采集APP、Admin及开发者集成页面，公开PNG截图、静音MP4、截图序列GIF和脱敏HTTP响应，绑定媒体及源码SHA-256。
- 修复实际浏览器发现的审计响应契约错误，并在重启后验证GET /ops/audit返回200；保留原失败记录。
- 提供安全分支同步脚本：默认预览、显式应用、普通原子推送、拒绝脏工作目录，保持main/docs/app/admin/plugins完整历史及有效双语入口链接。
- 依赖升级为Vitest/coverage 4.1.12，限域修复Prisma配置依赖；当前494个精确依赖OSV查询无公告匹配，不能替代整体安全或法律批准。

### 文档与导航

- 新增中英文产品首页，明确官网、用户 Web App、独立 Ops 与服务端 integrations 的真实边界。
- 新增双语架构、使用、部署和分支指南，覆盖原始收据/before-state replay/CAS、分域凭据、X/OIDC/WebAuthn、数据库角色、Key秘密/轮换、退款和奖金/补贴。
- 文档中心增加当前阅读路线，**保留原 v0.2 需求索引与历史语境**，不抹掉旧限制、失败或待批准项。
- 规范单仓 main/docs/app/admin/plugins 全 monorepo + 独立 worktree 模型；docs 分支有配对入口。工作流说明不单独证明已推送远端。
- 固定截图/GIF/MP4目标与诚实媒体来源规则；实际文件存在后才链接，不以静态/生成UI冒充运行证据。

### 当前源码增量的定位（非本次文档执行结果）

后续工作树实现见 [Key caller](<../remediation/continue-2026-12-03/batch02-key-caller.md>)、[原会话一次性秘密交付](<../remediation/continue-2026-12-03/batch02-key-delivery.md>)、[轮换](<../remediation/continue-2026-12-03/batch03-rotation.md>)、[退款控制](<../remediation/continue-2026-12-03/batch03-refund.md>)、[奖金/补贴](<../remediation/continue-2026-12-03/batch03-bonus.md>)与[当前会话政策](<../remediation/continue-2026-12-03/final-session-policy.md>)。这些链接分别限定实现、合成测试和目标未测范围，不把独立批次数字累加为全部完成。

### 验证与未放行

- 本次文档整理仅做源码/配置/脚本/历史文档读取和最终静态路径检查；不运行依赖安装、build、浏览器、网络、数据库或生产操作。整合者若另行执行，需单独记录准确命令与结果。
- 用户 App **不是原生安装器**；plugins **不是浏览器扩展UI**；Sub2API **未修改且唯一模型扣费**。
- 真实 PG/Redis、来源 verifier/registry/attestor、原生强保证、IdP/OAuth/硬件因子、命名支付/银行/KYC、Linux/TLS/egress/drain、备份恢复与商业/财务批准仍需对应版本独立实证。
- 真实 bonus-native sender 未配置/未完成验收；partial/held/unknown 不能因 fail-closed 就改成业务完成。生产状态 **HOLD**。本条目不批准新 tag、商业放行或生产发布。
- 未声明根项目 LICENSE，不自行授予 MIT/Apache 或商业许可。SBOM/lock不替代CVE与法律审查。

## 历史候选 · 0.5.0

[包元数据](<../../package.json>)版本为 0.5.0；[原交付状态](<../remediation/final-status.md>)与[当前进度入口](<../remediation/current-progress.json>)保留历史候选及后续批次。旧报告的测试数字是当时 scope，旧源码包不自动包含后续工作树。本索引没有据文件时间杜撰正式 release 日期，也不覆盖历史 archive。

## 历史设计 · v0.1 / v0.2 / v0.3

[总体方案](<../01-product-and-architecture.md>)、[v0.2需求](<../requirements/00-scope-and-decisions.md>)、[v0.3技术手册](<../technical/README.md>)是设计/审查来源，不是产品版本均已商业发布的声明。维护时追加有来源的新事实，不回写历史为“全部已通过”。
