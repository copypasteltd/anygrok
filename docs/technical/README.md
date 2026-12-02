# AnyGrok 完整技术开发文档 v0.3

> **draft v0.3 · 待评审的实现基线。** 本册响应最新要求：尽量保持原生Sub2API，作为不面向终端用户的转发中台与消费计费中心。不是已经开发、部署、收费或验收完成。

## 阅读入口

- **[打开技术开发手册](<index.html>)**：11章离线阅读、章节导航与关键词检索。
- [原需求工作册](<../index.html>) / [需求追踪矩阵](<../requirements/07-traceability.md>)。
- [原生计费专项审计](<evidence/native-billing-audit.md>)：解释原生额度与使用日志的金融证据边界。

## 开发章节

| 章节 | 内容/开发时使用 |
|---|---|
| [00 技术栈与架构](<00-stack-and-architecture.md>) | 固定版本线、12项ADR、权威边界、Native-first定义与门禁 |
| [01 原生Sub2API契约](<01-native-sub2api-contracts.md>) | 固定提交真实native路径/权限/body/限制；Key委托与隔离组 |
| [02 工程与模块](<02-repository-and-modules.md>) | 4个apps、7个packages、导入方向、Service/Repo/Port、环境与CI |
| [03 数据模型与账本](<03-data-model-and-ledgers.md>) | 业务数据、唯一约束、Decimal、锁顺序、journal与资金来源 |
| [04 身份、Key与供给授权](<04-identity-keys-and-authorization.md>) | X会话、原生内部user/JWT、一次性交付、分组隔离、Grok绑定/撤销 |
| [05 业务算法与worker](<05-business-algorithms-and-workers.md>) | 支付确认、native加款、unknown恢复、轮询、归因、周结、提现退款和对账 |
| [06 API与适配契约](<06-api-and-adapter-contracts.md>) | 平台API、事件/状态/错误、认证、幂等、分页、能力矩阵 |
| [07 前端实现](<07-frontend-implementation.md>) | React路由/QueryKey、表单/金额/quote、202、Key秘密交付及权限UI |
| [08 安全、观测与测试](<08-security-observability-and-testing.md>) | cookie/CSRF/WebAuthn、secret/RBAC、指标、47TC映射和CI |
| [09 部署、升级与运维](<09-deployment-upgrade-and-runbooks.md>) | 原生Linux/systemd建议、Caddy白名单、外置固定制品升级、备份/回滚/Runbook |
| [10 开发任务与追踪](<10-implementation-and-traceability.md>) | 24个开发包、14项Native验证、12项差异、FR/IR/NFR映射和生产门禁 |

## 固定技术选择

React 19 + Vite 7 + TypeScript 5.9；NestJS 11 + Fastify 5；Node.js 24 LTS + pnpm 10；Prisma 6 + PostgreSQL 17；Redis 7.4 + BullMQ 5；decimal.js 10 + lossless-json 4；Caddy 2；原生Sub2API独立部署。具体补丁/插件兼容需创建工程时锁定验证，不使用latest。

## “尽量原生”的明确约束

- 不fork、不打内核补丁、不改内核schema、不直接读写内核数据库、不CDC、不插hook、不要求内核新增outbox。
- AnyGrok只通过已核实原生HTTP能力集成，原生Go/Vue保持上游形态。
- Sub2API只执行一次消费计费；平台管理现金、预付责任、候选消费投影、供应应付、周结、提现和风控，不按token二次扣客户。
- 原生UI/auth/admin/内部JWT只在私网，客户只通过AnyGrok域名的批准模型路径与原生消费Key调用。
- 原生能力有缺口时组合原生机制或关闭对应功能，不以无证据“已完成”换自动升级便利。

## 原生模式的四个关键限制

1. **Key管理**：优先原生权限，缺admin代建时用服务端托管内部native用户登录/JWT；不是收集X/Grok用户密码。backend_mode不能当隐藏UI开关。
2. **供给隔离**：generic create先建active再bind groups；全Key强制standard显式组、禁止无组/simple/subscription/跨域fallback等，使ungrouped/quarantine全路径不可达后才接入。未证明则绑定关闭。
3. **账务证据**：native扣款/dedup与usage日志不是一个事务，原生允许负余额。HTTP usage只作候选投影，对账相等不是逐笔证明；自动金融posted/收益释放无充分证据时保持关闭。
4. **自动更新**：不盲点内核latest；外置release controller钉已测candidate/digest，隔离验证、排空、备份、单迁移、canary和批准晋级。原生binary rollback不能当DB/外部支付回滚。

这些限制在[NG差异表](<10-implementation-and-traceability.md>)登记，原需求的完整attempt/零透支等不能在Native模式下静默视为已满足。

## 机器可读设计工件

- [技术栈约束JSON](<contracts/stack-constraints.json>)：设计版本线、禁止项和默认关闭门禁，非本机安装清单。

- [平台OpenAPI](<contracts/platform-openapi.json>)：拟建AnyGrok控制面，不是Sub2API现成接口。
- [业务DDL建议稿](<contracts/platform-schema.sql>)：只在业务库评审，未运行；角色/函数/迁移需实施验收，禁止应用到内核DB。
- [原生兼容矩阵](<contracts/native-compatibility.json>)：source_only/not_tested/blocked，不伪造已通过的集成结果。
- [技术文档检查](<qa/validation.md>)：静态结构、链接、样例与阅读器检查边界。

## 实施前需要批准

具体币种/渠道、分润/税费/准备金、对负余额风险的产品策略、原生HTTP证据不足时收益确认方式、正式OAuth客户端与上游商用/隐私范围均未因技术选型自动确认。首版默认不启赠金与混合来源、不自动释放缺证收益、不执行真实provider。

所有技术源、示例和检查文件位于本docs树。本文档不创建定时任务、不安装应用、不执行DDL、不部署服务、不触发用户授权或真实收付款；开发环境不得调用本地Docker/WSL或其他虚拟化。
