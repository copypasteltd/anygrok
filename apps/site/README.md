# AnyGrok Site — 公开官网与开发者说明

[English](<README.en.md>) · [用户 APP](<../console/README.md>)

官网是独立 React/Vite 工作区，默认 http://127.0.0.1:5173。它发布公开目录、价格、状态、供给边界、开发者契约与规则说明，并引导到独立 APP 登录。它不是 Grok 官网、原生内核 UI 或浏览器插件；页面明确说明 AnyGrok 不代表 xAI 官方合作。

## 运行与构建

从 monorepo 根目录运行；Node.js 24、pnpm 10.34.9、已安装工作区依赖是前提：

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs dev
# 或仅启动官网（需另行运行 API）
node scripts/pnpm.mjs --filter @anygrok/site dev
node scripts/pnpm.mjs --filter @anygrok/site typecheck
node scripts/pnpm.mjs --filter @anygrok/site build
node scripts/pnpm.mjs --filter @anygrok/site preview
~~~

统一 dev 提供 site 5173 / APP 5174 / Admin 5175 / API 4100；官网单独 dev 仍依赖 API 才能显示动态目录/状态。不要把静态预览可打开等同于 API 已连接。

## 页面与行为

| 路由 | 内容与使用边界 |
| --- | --- |
| / | 资源入口、公开模型卡片与服务状态，按钮跳转 APP，不自动调用模型 |
| /pricing | API 发布的模型、协议、单价、计量单位和有效版本；未知价格显示未发布，不填 0 |
| /supply | 资格、独立授权、隔离、匿名贡献与结算说明；真实供给未批准时关闭 |
| /developers、/developers/:slug | 只读 catalog 示例，以及当前部署清单批准的精确 method/path/Base URL；不猜 chat/completions 或 responses |
| /status | 公开组件观测、时间和事件引用；无事件引用不证明历史无故障 |
| /faq | 身份与供给授权、资产分域、付款与加额、未知恢复、Key 一次性交付 |
| /legal/:document | terms/privacy/financial/supply 边界说明；当前占位说明不是已批准法律文本 |
| /login | 跳转独立控制台登录，不在官网创建 ops 会话 |

公开数据来自 /api/v1/public/catalog 和 /api/v1/public/status。API 错误、空目录、stale 快照均有明确显示；不要将缺失依赖伪装为正常可用。开发者复制示例只复制文本，不发网络请求。SSE 仅在有效部署清单明确声明时开放，断流不证明零用量，未知执行不得自动重发。

## 环境与部署

| 名称 | 用途 |
| --- | --- |
| VITE_CONSOLE_ORIGIN | 公开 APP 导航 origin；开发默认 http://127.0.0.1:5174，生产明确填写批准地址 |
| ANYGROK_API_TARGET | Vite 开发代理的服务端目标，默认 http://127.0.0.1:4100 |

VITE_* 将公开到浏览器；不放数据库、API key、密码或签名私钥。[Vite 配置](<vite.config.ts>)仅代理 /api，不代理任意原生 UI/admin/auth。生产使用批准的 TLS/同源 API 接线，参见 [部署指南](<../../docs/development/deployment-and-upgrade.md>)与 [变量索引](<../../.env.example>)，不能把空值目录整体 source。

## 移动端、可访问性与联系边界

有跳至正文链接、语义导航、带 aria-expanded 的移动菜单；800px 以下导航折叠，420px 以下进一步调整布局。价格表保留可横向查看的完整列。仍需实际键盘、屏幕阅读器、触控与缩放验收，不宣称无障碍认证。

当前没有官网联系销售表单或可用的客服邮箱承诺。现有入口是 APP /app/support 工单及账户通知设置；演示工单/联系验证不证明真实人员会回复或邮件已送达。正式联系方式、法律文本、商业共享许可与现金规则必须由运营批准发布，不在 README 编造。

## 媒体、来源与验证范围

官网引导到真实 APP/Admin 页面，演示媒体见 [APP 概览](<../../docs/media/screenshots/app-overview.png>)与 [APP 流程](<../../docs/media/gif/app-flow.gif>)；媒体验收缺失时不视为已录制。它们不证明原生、支付或法律许可。

[页面实现](<src/main.tsx>) · [开发者契约映射](<src/developer-contract.ts>) · [响应式样式](<src/site.css>) · [Console 指南](<../console/README.md>) · [运行手册](<../../docs/remediation/v05-runbook.md>)。

本次文档工作未运行真实 PostgreSQL/IdP/支付/原生连接、真实模型或 SSE（NOT_RUN）。官网、APP、Admin、SDK 分支仍保留 monorepo；main 是规范源码合并点，分支首页只改变阅读焦点。
