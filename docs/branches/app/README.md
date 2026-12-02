# APP 分支 — 用户与供给者工作空间

[English](<README.en.md>) · [Console 组件手册](<../../../apps/console/README.md>) · [Admin](<../admin/README.md>) · [服务端集成](<../plugins/README.md>)

APP 是 AnyGrok 自有用户控制台，不是 Grok 原生 UI、聊天产品或 Chrome 扩展。消费用户与合格供给者在本人工作空间管理接入、用量、订单和资产；运营权限只存在于独立 Admin audience。本分支保留完整 monorepo 以构建共享契约、UI、API 和 SDK，首页聚焦 APP，不删除其他组件。

## 分支、工作目录与本地入口

main 是规范源码合并点；在 APP 分支/独立 workdir 完成聚焦文档后先审查合并到 main，再传播到 Admin/plugins 分支。分支隔离不等于运行隔离：不同 workdir 仍会争抢相同端口和共享外部依赖，需分别分配端口、环境和 origin，不共用私有 env/state 文件。

从该工作目录根运行，要求 Node.js 24、pnpm 10.34.9 与已安装 workspace 依赖：

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs dev
# 仅启动 APP，API 另行运行
node scripts/pnpm.mjs --filter @anygrok/console dev
node scripts/pnpm.mjs --filter @anygrok/console build
~~~

默认官网 http://127.0.0.1:5173、APP http://127.0.0.1:5174/app、Admin http://127.0.0.1:5175/ops、API http://127.0.0.1:4100。统一 launcher 显式 demo，无真实付款、native 调用，也不单独启动 worker。生产使用 VITE_AUDIENCE=app 与独立 HTTPS APP origin；完整构建/配置见 [Console](<../../../apps/console/README.md>)。

## 页面与使用顺序

1. **进入与开通**：/login → /app/onboarding → /app/consume。读取当前协议/身份/能力，显式开通消费主体；登录身份不自动授权供给资源。
2. **模型与 Key**：/app/models → /app/keys。模型、协议与价格以服务端有效版本为准；Key 创建/变更/撤销需当前能力与 step-up，明文仅一次交付，不可从列表重显。
3. **日志与消费**：/app/usage、/app/analytics 按本人 scope 查看。成功/失败、超时/断流、native source observation、资金入账不是同一状态；UI 不自动执行模型，也不推导已验收 SSE。
4. **充值与退款**：/app/billing/top-up 获取服务端报价，/app/billing/orders 跟踪收款与原生加额两个状态；满足条件后在订单中申请退款。页面支付返回参数不能证明到账。unknown 先查原单/原操作，不重复付款/加额/退款。
5. **供给授权与共享**：/app/supply/apply → /app/supply/connect → /app/supply/accounts。资格/协议、资源授权、隔离健康与共享策略独立检查；演示授权不打开真实 Grok 页面，不收集密码/Cookie/验证码。暂停调度不证明在途终止或上游撤权。
6. **贡献与资金**：/app/supply/usage、/app/earnings、/app/settlements、/app/payout-accounts、/app/payouts。匿名贡献不展示买方秘密；预计、待结算、保留、已释放与可提资金分别显示。消费余额不是供应收益，合成资产不可提现。
7. **账户与支持**：/app/settings/profile、/app/settings/security、/app/settings/notifications、/app/support。管理会话、认证器、联系验证/偏好及工单；无公开客服响应时限或演示邮件送达保证。

## 配置与安全习惯

| 公开配置 | 用途 |
| --- | --- |
| VITE_AUDIENCE | app 构建选择，不授予权限 |
| VITE_APP_ORIGIN、VITE_OPS_ORIGIN、VITE_SITE_ORIGIN | 精确导航来源，生产显式配置 |
| ANYGROK_API_TARGET | 开发期同源 /api 代理目标，默认 4100 |

[变量索引](<../../../.env.example>)故意空值，不能整体 source；服务器配置见 [API](<../../../apps/api/README.md>)，任何秘密不能进入 VITE_*。服务端最终检查对象所有权、Session/CSRF、幂等键、CAS/If-Match、step-up 与当前策略。证据过期/撤销、Key 交付丢失、未知请求都不允许补造证明或换 key 重发。

## 页面媒体与可访问性

![用户工作空间](<../../media/screenshots/app-overview.png>)
![APP 演示流程](<../../media/gif/app-flow.gif>)

媒体由真实页面采集流程发布到以上稳定路径；未存在时不视为已录制，存在也只展示合成环境，不证明真实现金/原生授权。移动导航、跳至正文、语义控件和 760px 以下布局已有实现；仍应验键盘、焦点、缩放、屏幕阅读器和长表，不宣称无障碍认证。

## 权威与未验收范围

[实际路由](<../../../apps/console/src/App.tsx>) · [consumer](<../../../apps/console/src/consumer.tsx>) · [supply](<../../../apps/console/src/supply.tsx>) · [finance](<../../../apps/console/src/finance.tsx>) · [当前运行手册](<../../remediation/v05-runbook.md>)。

本次文档工作没有运行真实 PostgreSQL/Redis、IdP、支付或 native 测试（NOT_RUN）。上游商业条款、市场共享合法性、供给隐私/现金隔离、KYC 与真实收益/提现须独立许可和验收；不得把 demo、截图或代码样例转述成已获批准。
