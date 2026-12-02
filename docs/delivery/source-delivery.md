# AnyGrok v0.4 源码交付报告

## 结论与适用范围

交付 Node.js 24 / pnpm 10.34.9 的完整 monorepo 源码、精确版本锁、测试、迁移、部署模板与运行说明。**已验证的是本地模拟业务体系和原生 HTTP 接入边界；不是已接通正式渠道的生产平台。**

核心约束保持：尽量使用原生 Sub2API，不 fork、不修改内核代码/数据库，不注入 CDC/hook；原生承担实际模型转发与消费计费，用户只接触 AnyGrok 控制面。

## 交付内容

| 部分 | 已落盘实现 |
|---|---|
| 官网 | 首页、模型/价格、供给、开发者、FAQ、状态、法律边界与响应式布局 |
| 应用控制台 | 消费/余额、模型、Key、调用日志、充值/订单、供给申请/授权/资源/分享、收益/结算/提现、账户安全/工单 |
| 独立运营端 | 供给/退款/提现审核、结算、对账、风控、配置、审计和工单；独立 audience 构建与 origin/session |
| 平台 API | NestJS + Fastify，严格请求 schema、CSRF、角色/对象归属、If-Match、永久业务幂等、操作回执、一次性明文 |
| 领域与资金 | 精确 Decimal、借贷平衡账本、预付责任与供给收益分离、synthetic 周结/占款/出款状态、未知不释放 |
| 持久化 | Demo Memory/FileStore、原生 PostgreSQL/Prisma aggregate 事务与 row lock、独立业务 migration |
| 原生与支付适配 | 原生真实 HTTP client、lossless numeric、私有用户 JWT、single-dispatch、可信映射的 Key facade、受控 runner；真实支付/出款默认 Disabled |
| Worker | DB 意图优先、可注入原生 runner、Redis/BullMQ 唤醒；没有资格/证明时不外写，不凭 usage 自动发收益 |
| 运维与交付 | Caddy/systemd/PM2 模板、固定候选 release-controller、证据门禁、源码 manifest/hash/CRC 打包 |

共有 4 个应用、7 个共享包；[100 操作覆盖表](<operation-coverage.json>)中 92 项由领域处理，5 项服务端身份流程，3 项明确保持 provider/构建器未配置关闭。静态覆盖不等于 100 项生产业务均已获准。

## 实际验证结果

| 检查 | 实际结果与证据 |
|---|---|
| 精确依赖/锁文件 | 安装完成，12 workspace，浮动版本 0；[版本锁](<../../pnpm-lock.yaml>) |
| 后端/共享包 strict TypeScript | exit 0；[最终类型检查](<validation/final-types.json>) |
| 全量 Vitest | **357 PASS，1 SKIP，0 FAIL**；15 文件通过，1 文件显式跳过；[日志](<validation/verified-regressions.stdout.txt>)、[结果](<validation/verified-regressions.json>) |
| HTTP 与 WebAuthn/原生 facade | 42 项通过，含 step-up→Key 创建→一次性交付、Origin/CSRF/注销/白名单/审批占用；[日志](<validation/final-api-regression.stdout.txt>) |
| Release controller | **35/35 PASS**，合成制品/证据，不联网真实 release；[日志](<validation/release-final.stdout.txt>) |
| 文件存储 | 全量套件覆盖 36 项存储 +3 性质测试；包括真实跨进程锁/崩溃恢复/ACL/原子替换/超时回滚。先前独立 Node runner 35/35 亦通过；不等于生产 PG 验收 |
| Prisma 6.19.3 | validate、generate、无连接 import smoke 均 exit 0；[数据库记录](<../development/database-implementation.md>) |
| 前端 | site/console/ui 类型检查通过，site、app console 与独立 ops production build 均 exit 0；[前端记录](<../development/frontend-implementation.md>) |
| 浏览器 | **9 个流程检查通过，page errors 0**；[报告](<browser/report.json>)，见下一节具体口径 |
| 架构边界 | 扫描通过，无已报告 findings；轻量静态规则，不是完整安全审计 |
| Demo seed | 实际初始化 exit 0，重复运行 changed=false，状态摘要不变；生产/native 预先拒绝；[复验](<../development/demo-seed.md>) |
| 源码包 | 由最终 [package-validation](<../../releases/package-validation.json>) 给出实际文件数、SHA、CRC、成员集合及清单一致性，不预写散列 |

唯一 SKIP 是 PostgreSQL integration：没有显式授权且已迁移的 PG17 测试库。它不计为 PG 测试通过。

## 浏览器验收口径

使用独立任务 Edge profile，不复用用户浏览器、不关闭用户标签。实际加载 production bundle，使用真实 API/HTTP-only cookie/CSRF，不伪造服务端成功响应。

通过：演示边界登录页；消费者登录；Key 创建；绑定 step-up 的一次性交付（明文未截图/未写报告）；服务端报价接受→建单→模拟付款→额度到账；供给申请→模拟授权→隔离待审资源；普通 app 不变 ops；独立运营登录；官网桌面/390px 移动端无横向溢出。

宿主 Edge 直连 loopback 的导航不稳定，QA 显式使用 Node 同源 HTTP 转发。完整 UI 流程采用内存 demo API；**这不证明浏览器到正式公网/TLS/WAF/真实支付网关的网络兼容**。FileStore 持久化单独验证；本机持续文件演示高频读写曾触发排队/超时，已去掉 GET 写事务和空 worker commit，仍不把它宣传为生产吞吐。

截图：[官网](<browser/site-desktop.png>)、[移动端](<browser/site-mobile.png>)、[工作台](<browser/dashboard.png>)、[Key](<browser/keys.png>)、[订单](<browser/payment-order.png>)、[供给](<browser/supplier-resource.png>)、[运营](<browser/ops-dashboard.png>)。

## 与原设计的明确差异

- v0.4 采用业务 aggregate 事务；66 张 normalized schema 是后续拆分参考，不是声称 66 套 repository 均已实现。
- UserView.consumer_id 必填但可 null，避免为纯 ops/未开户身份伪造消费主体；已修源契约并重生成。
- 真实支付/出款的厂商、商户、KYC、计费/币种政策未指定，不用 mock 冒充生产 provider。
- 原生 Key facade 已接到 API，但生产自动开户/供给商业池和金融 posting 依赖可信映射/正式许可/证据；未获准继续关闭。
- Release apply 只生成受控人工 runbook，返回 manual_operator_action_required/exit 3，不是自动更新服务/迁移数据库。
- OpenTelemetry 端到端链路、正式告警/邮件/对象存储与目标环境性能压测未实现生产接通；现有 health/metrics/审计和安全错误不能替代完整观测部署。

## 生产上线仍必须补齐

真实 X/Grok OAuth、商业转售/隐私和额外付费隔离许可；原生固定版本实际契约与调度/计费/严格幂等；正式币种/scale/分润/结算规则；支付/出款/KYC provider；PG17 与 Redis 7.4 连接、迁移、断连恢复与备份演练；Linux/systemd/Caddy/TLS/WAF/生产性能和安全验收。

usage 是 best-effort 来源观察，不是原子扣款凭证。原生余额可透支，不能承诺硬零超支；未知外写不重发，未知出款不释放占款。默认生产门禁不因本地测试 PASS 打开。

## 如何运行与继续开发

从[运行入口](<../development/README.md>)开始；原生接线见[连接说明](<../development/native-connection.md>)；数据/领域/契约/前端/部署实施说明均在 [development](<../development/>)。全项目未使用本地 Docker/WSL/虚拟化，也未修改任何内核源码或生产数据库。
