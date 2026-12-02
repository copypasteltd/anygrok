# v0.4 源码导航

- apps/site：React/Vite官网，真实读取公开目录与状态。
- apps/console：消费/供给/资金/运营React控制台；ops独立origin。
- apps/api：NestJS/Fastify，X PKCE、opaque session、CSRF、WebAuthn、共享契约路由、领域事务。
- apps/worker：持久意图、演示状态推进、可注入的原生single-dispatch runner。
- packages/contracts：OpenAPI派生catalog、严格Zod编译器、请求/headers/响应schema。
- packages/domain：纯事务业务引擎、Decimal、不可变journal、quote/payment/credit/Key/supply/settlement/payout/refund/support/risk。
- packages/db：Memory/File demo、Prisma PostgreSQL行锁聚合事务、runtime业务migration；不连接内核DB。
- packages/sub2api-adapter：原生HTTP隔离与lossless数字、安全写reservation、用户委托会话/秘密handle、测试mock。
- packages/payment-adapters：真实默认Disabled、明确mock签名与幂等provider接口。
- packages/ui：可访问组件、表格、对话框、精确金额格式。
- packages/testkit：确定性时间/ID与测试助手。
- deploy与scripts：原生进程部署模板、固定制品release计划、doctor、边界检查、源码manifest/ZIP。

文档/图表/交付报告全部放docs，源码包排除node_modules/.runtime/秘密env/构建cache。尚未配置的真实资源不会自动被mock冒充；具体功能与验证等级在最终source-delivery列明。
