# 技术开发文档交付检查 v0.3

> 检查范围是文档、契约和离线阅读器；不是应用运行、原生API接入、真实授权/付费、数据库迁移或生产安全验收。全部业务TC/ND/NC/UPG仍为NOT_RUN。

## 静态检查

最终文档结构与契约引用检查通过（0错误）：11章、12项ADR、12项Native差异、24个开发任务、14项ND技术验收；100个API操作/91条路径/121个schema；66张业务核心表、176处外键目标引用；47个业务TC映射完整。4个JSON代码样例可解析。均仅代表静态结构，不是运行认证。

[机器报告](<static-validation.json>)检查章节/链接/代码围栏/JSON样例、OpenAPI引用/路径参数/唯一operationId、SQL表定义和外键目标、47TC映射及ADR/NG/DEV/ND编号。SQL仅进行声明和引用级检查，未执行PostgreSQL、未验证migration/运行权限；不能称可直接生产执行。

## 原生能力证据

- [用户、Key、权限、OAuth与隔离契约](<../01-native-sub2api-contracts.md>)：固定上游commit的源码阅读，source-only非runtime verified。
- [计费与日志语义](<../evidence/native-billing-audit.md>)：native扣款和usage不同事务、负余额、single dispatch与原单查询局限。
- [升级源码](<../evidence/native-upgrade-source-excerpts.md>)与[安装器说明](<../evidence/native-upgrade-installer-audit.md>)：固定candidate/digest与原生binary rollback边界。

## 适配决策与残余风险

无fork/DB读写/CDC/hook/native outbox策略已跨章节对齐。原生BackendMode、account创建窗口、标准组/跨组回落、full_access权限风险、usage非原子流水、native幂等崩溃窗口、负余额与paid来源限制均写成明确门禁，而非隐藏实现假设。商业参数和正式许可未关闭；人工审批不能捏造来源事实。

## 阅读器与清理

阅读器只用于本地交付，复用独立headless Edge、无用户登录态，采用注入本地HTML的DOM检查方式；11章在1600/768/390视口逐章验证无页面横溢，目录/检索/移动菜单/Escape焦点归还已检查，桌面与手机截图已实际查看。此测试只覆盖阅读器，不验证产品业务或整体无障碍认证；具体导航/检索/响应式及关闭target/端口/profile结果记录在[阅读器报告](<reader/report.json>)。不使用本地Docker/WSL或虚拟化，不启动业务服务。

## 未验证事项

- 真实X/Grok OAuth与自有client、商业池化/转售和上游隐私。
- native版本实际HTTP行为、分组隔离和Key生命周期、native金额/扣费恢复。
- SQL语法/扩展/角色/安全函数、并发/死锁/崩溃与数据迁移。
- 真实支付出款、Webhook、退款/拒付、KYC/税务及渠道审批。
- 实际性能容量、SLO/灾备、原生Linux部署和自动升级演练。

## 集成审查修订

已修正跨章节实际冲突：原生写TTL内也不视为可安全重发；CreditOperation六态与remote_effect/API effect_state分轴；cookie名称与ops策略统一；初始revision=0与quote_version>=1区分；公开sha256:前缀与数据库裸digest映射；destination_version为UUID；Native名义服务额度与实际法币报价分离；货币policy未批时只建平台身份不建消费主体。

账本审查补齐周结/退款锁序、消费journal确定经济业务键、mirror/verification主体和金额校验、唯一约束与禁止重复post负向测试；参考函数与GRANT/builder仍未运行/部署。01原生测试NC-01~12与06接口测试API-NC-01~16分开，避免同号异义。模型白名单依赖原生组/Key配置，不声称Caddy core能解析JSON模型或自带通用限流。

## 最终资源状态

阅读器目标、CDP端口、独立profile已关闭/删除；按任务路径标记检查无残留自建浏览器。不触碰用户浏览器tab、登录态或其他环境。没有运行中构建/检查任务，未启动业务服务或本地虚拟化。

因此交付状态为“技术设计与静态契约可评审”，不是“系统已可上线”。
