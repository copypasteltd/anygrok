# AnyGrok Console — APP 与 Admin 的共享前端工作区

[English](<README.en.md>) · [APP 分支说明](<../../docs/branches/app/README.md>) · [Admin 分支说明](<../../docs/branches/admin/README.md>)

本工作区包含用户 APP 和独立运营 Admin 两个入口，不是原生 Grok 页面，也不是浏览器扩展。二者复用 React 组件、API 契约和样式，但以不同 origin、audience、会话与授权运行。前端显示操作入口不等于服务端授予权限；演示资产不是真实余额、收益或出款。

## 入口与运行

在 monorepo 根目录运行，要求 Node.js 24、锁定 pnpm 10.34.9 和已安装的工作区依赖。先执行仓库工具检查；首次获取依赖属于显式网络操作，参见 [bootstrap 源码](<../../scripts/bootstrap.mjs>)，不要假设本 README 已执行安装。

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs dev
~~~

[统一启动器](<../../scripts/dev.mjs>)启动本地模拟 API、官网、APP、Admin；不启动真实原生或支付服务，也不单独启动 worker。API 内置 demo tick 推进合成操作。

| 入口 | 本地 URL | 工作区/构建 |
| --- | --- | --- |
| 官网 | http://127.0.0.1:5173 | site |
| APP | http://127.0.0.1:5174/app | console / dist |
| Admin | http://127.0.0.1:5175/ops | console / dist-ops |
| API | http://127.0.0.1:4100 | NestJS + Fastify |

分别启动（API 需另行运行）：

~~~bash
node scripts/pnpm.mjs --filter @anygrok/console dev
node scripts/pnpm.mjs --filter @anygrok/console dev:ops
node scripts/pnpm.mjs --filter @anygrok/console build
node scripts/pnpm.mjs --filter @anygrok/console build:ops
node scripts/pnpm.mjs --filter @anygrok/console typecheck
~~~

[Vite 配置](<vite.config.ts>)的 ops mode 固定 VITE_AUDIENCE=ops；默认 app，可通过环境明确指定。[会话模块](<src/session.tsx>)还为本地 5175 端口提供 ops 兜底，因此 dev:ops 可用于上述固定端口。自定义端口不要依赖此兜底；显式使用 ops mode 或 VITE_AUDIENCE。生产必须分别发布两个构建到批准的 HTTPS origins；仅把 app 构建挂到 /ops 不会获得运营权限。

## 用户 APP：从接入到资产

| 导航/路由 | 使用逻辑 |
| --- | --- |
| /app、/app/onboarding、/app/consume | 总览、条款/身份前置和消费主体开通；登录不等于已经开通消费或供给 |
| /app/models、/app/models/:modelId | 读取已发布模型、协议、价格和生效版本；未发布不以 0 或猜测路由替代 |
| /app/keys、/app/keys/:keyId | 依据当前能力创建、修改、撤销 Key；明文仅一次性交付，不提供历史重显 |
| /app/usage、/app/usage/:requestRef、/app/analytics | 本人日志和分析；source observation、执行状态与资金入账分别表示 |
| /app/billing/top-up、/app/billing/orders | 服务端报价 → 订单 → 收款核验 → 加额核验；退款在对应订单条件满足后发起，未知结果先查原单 |
| /app/supply/apply、/app/supply/connect | 先读有效协议/资格，再单独授权资源；演示不打开真实 Grok 授权，不收集密码、Cookie、验证码 |
| /app/supply/accounts、/:resourceId、/:resourceId/sharing | 资源健康、隔离与共享策略；暂停调度不证明上游授权撤销或在途请求终止 |
| /app/supply/usage、/app/earnings、/app/settlements | 匿名贡献、预计/待结算/保留/已释放收益和结算凭证，不暴露买方 Key、IP 或正文 |
| /app/payout-accounts、/app/payouts | 收款账户和提现申请；只能使用服务端已释放且符合规则的可提资产 |
| /app/settings/profile、/security、/notifications、/app/support | 个人资料、会话/认证器、验证联系渠道、偏好与工单；联系渠道不等于登录凭据 |

消费额度、平台预付责任、供给收益和现金分别核算，不能合并当作可提现余额。模型请求只使用已发布部署清单的精确协议/路径；Console 不把页面按钮等同于真实模型、SSE 或计费验收。

## Admin：独立授权，不是客户的额外菜单

Admin 导航包括 /ops 总览、/ops/supply 供给审核、/ops/payouts 提现复核、/ops/refunds 退款复核、/ops/settlements、/ops/reconciliation、/ops/risk、/ops/config、/ops/governance、/ops/identity、/ops/audit 与 /ops/support。告警/事件处置与金融、风险、审计记录关联，不虚构独立的 /ops/alerts 页面。

[路由元数据](<src/route-meta.ts>)按具体 operation 和服务端 capability/permission 裁剪导航；角色名称本身不授予权限。真实环境需要独立 Ops OIDC MFA、人员授权和需要时的 WebAuthn step-up；客户登录不能升级为 ops。审批必须绑定当前目标摘要、有效期和独立批准者；前端确认框不能代替证据。

## 配置：浏览器公开值与服务端秘密分离

| 名称 | 用途/边界 |
| --- | --- |
| VITE_AUDIENCE | app / ops 构建选择，不是授权开关 |
| VITE_APP_ORIGIN、VITE_OPS_ORIGIN、VITE_SITE_ORIGIN | 构建时公开导航 origins；生产明确填写批准的地址 |
| ANYGROK_API_TARGET | Vite 开发代理目标，默认本地 4100，不是浏览器 native endpoint |
| APP_ORIGIN、OPS_ORIGIN | API 端的精确 origin 校验，见 [API 文档](<../api/README.md>) |

任何 VITE_* 值均可能公开，禁止放入 API key、服务令牌、签名私钥或数据库 URL。[根变量索引](<../../.env.example>)故意留空且不可整份 source；实际部署分进程使用 [API 模板](<../../deploy/env.production.example>)与单 profile worker 模板。不要把所有凭据合并到前端环境。

## 安全、可访问性与恢复

- 浏览器只调用同源 /api/v1；Session/CSRF、操作幂等键、If-Match revision、step-up 与当前 capability 均由服务端最终校验。
- mutation 不自动重试；超时、断流、丢失回执为未知，不得换幂等键重建 Key、重复加额或重复出款。先查询原操作；需要 CAS 的变更重新读取当前 revision，再由用户判断。
- Key 交付、委托会话和证据都可能过期；重启或过期不构成重显明文、补造证明、重发远端写的理由。
- 页面含跳至正文、语义导航、移动导航对话框与窄屏布局，760px 以下使用移动入口；减少动态效果样式已实现。请继续验证键盘焦点、缩放、屏幕阅读器和长表横向滚动，不能据此宣称完成 WCAG 认证。
- demo 登录/演示 step-up 仅在明确模拟环境开放；真实 IdP、邮件/通知、WebAuthn 硬件和联系人送达未在本文验收。

## 页面媒体与证据边界

以下为真实页面记录的统一发布位置，由仓库媒体验收流程补齐；缺失时不是已经录制的证据。截图/GIF 即使可见，也只证明所示演示页面，不证明原生、支付、商业许可或真实现金。

![APP 页面概览](<../../docs/media/screenshots/app-overview.png>)
![Admin 页面概览](<../../docs/media/screenshots/admin-overview.png>)
[APP 操作 GIF](<../../docs/media/gif/app-flow.gif>) · [Admin 操作 GIF](<../../docs/media/gif/admin-flow.gif>)

## 进一步阅读与验证

[入口与路由](<src/App.tsx>) · [消费流程](<src/consumer.tsx>) · [供给流程](<src/supply.tsx>) · [资金页面](<src/finance.tsx>) · [前端实现说明](<../../docs/development/frontend-implementation.md>) · [当前运行手册](<../../docs/remediation/v05-runbook.md>)。

本 README 依据当前源码编写，本次文档工作未运行真实 PostgreSQL/Redis、IdP、支付或原生集成测试。APP/Admin 分支保留完整 monorepo 以构建共享依赖，分支首页聚焦各自组件；main 是规范合并点，而非从分支删除其他目录。
