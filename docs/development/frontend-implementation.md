# 前端实现交付与联调说明

## 范围与运行

本次只修改 [site](<../../apps/site/package.json>)、[console](<../../apps/console/package.json>)、[UI 源码](<../../packages/ui/src/index.ts>)和本说明。不修改 root / 锁文件 / 其他包，没有自行安装依赖，不操作 Docker/WSL，没有请求真实模型、支付或上游授权。

React 19 + Vite 7、React Router 7、TanStack Query 5、RHF 7、Zod 4、Tailwind 4、Radix、Lucide 的精确版本与 [依赖基线](<../../config/dependency-versions.json>)一致。包名 @anygrok/site、@anygrok/console，共享 UI 沿用现有 TS 源码 exports。

```sh
pnpm --filter @anygrok/site dev     # 127.0.0.1:5173
pnpm --filter @anygrok/console dev  # 127.0.0.1:5174
# 根 dev 脚本为相同 console 第二实例设置 VITE_AUDIENCE=ops
pnpm --filter @anygrok/console dev:ops # 127.0.0.1:5175
pnpm --filter @anygrok/site build
pnpm --filter @anygrok/console build
pnpm exec vitest run apps/console/src/frontend.test.ts
```

- 开发仅同源 /api，经 Vite proxy 默认 http://127.0.0.1:4100，ANYGROK_API_TARGET 可覆盖。
- VITE_SITE_ORIGIN、VITE_CONSOLE_ORIGIN（site）、VITE_APP_ORIGIN、VITE_OPS_ORIGIN（console）控制互链。生产不沿用回环默认值。
- 生产通过同一 Caddy 外部入口分发静态资源与 API；ops 独立 origin / cookie audience，不能从 app 会话升级。app origin 的 /ops 显示独立运营入口链接。
- 生产 ops 构建设置 VITE_AUDIENCE=ops。客户端配置不是服务端授权。

## 视觉与可访问实现

已 load frontend-design、ui-ux-pro-max、security-review，并读取技术 07 / 需求 02。数据库设计检索偏向紫/暗色，未机械套用；按用户约束采用冷白、墨蓝、蓝与蓝绿，不生成图片，不做大面积渐变。

- 冷白 #f5f8fc，墨蓝 #102a43，蓝 #1d4ed8，蓝绿 #087f8c，格线 #dce5ef。
- 官网 signature 为公开 API 目录驱动的资源路由仪表，不填假 KPI、客户背书或价格。
- 中文系统无衬线、Bahnschrift 字标、Consolas 数据；不加载外部字体/CDN。
- landmark、skip link、标题层级、focus-visible、44px 主要触屏目标、Radix 模态焦点、label/错误关联、复制 status。
- 320px 起重排，复杂表格局部滚动，窄屏导航可关闭且可键盘操作，尊重 reduced-motion。
- 源码不等于 WCAG 整体合规证据，根代理仍需验证键盘、重排、对比度和焦点恢复。

## 路由覆盖

官网：首页、模型价格、供给合作、开发者与子参考、服务状态、FAQ、规则文件和控制台登录跳转。

[控制台 App](<../../apps/console/src/App.tsx>)挂载：

- /login、/auth/result。
- /app、onboarding、consume、models 与详情、keys 与详情、usage 与详情、analytics。
- /app/billing/top-up、billing/orders 与详情、support 与详情、settings/profile/security/notifications。
- /app/supply、apply、connect、accounts 与详情、accounts/:id/sharing、usage。
- /app/earnings、settlements 与详情、payout-accounts、payouts 与详情。
- /ops 总览、supply、payouts、refunds、settlements、reconciliation、risk、config、audit、support；独立用途 Guard。
- /app/orders、profile、security 提供规范路径重定向。

每个领域有专门字段/表单/状态，不用通用原始 JSON 表填满页面。未有端点的正式法律文本、消息列表或真实连接器明确说明，不造记录。

## API / 请求安全

[API client](<../../apps/console/src/api.ts>)使用 @anygrok/contracts 的 matchOperation、response schemas 和显式 demoCatalogSchema。成功响应无 data envelope；不合契约进入 BAD_RESPONSE，不当作成功。RootAuth 明确扩展的 browser-context / me 采用专用 schema / canonical 白名单投影；运营队列额外 binding_epoch 仅供版本化审核。

全部请求 credentials: include、cache: no-store。写请求从 browser-context 取 cookie 绑定 CSRF；每个意图 crypto UUID，同步锁防双击；unknown 保留原键并锁定不同命令，不自动重试。对象 revision 发 strong ETag，例如 If-Match: "3"，不转 Number。

由 contracts 判定 step-up 动作，演示 POST /me/step-up/demo {action:operationId,target_id,params,body}，root 计算摘要并验证最终命令。无体命令 body=null / 实际省略 HTTP body。原生 OTP/WebAuthn/真实供给支付出款未配置时禁用，不能假验证。

QueryKey 为 [api-v1,audience,userId,scope,path]。退出、401、无秘密 BroadcastChannel session_changed 清私有 cache / 一次性视图；不将 token、secret 或 cache 持久化到 localStorage/sessionStorage。

### root demo 扩展

- GET /auth/browser-context: csrf_token、mode、demo_allowed、authenticated、audience、capabilities。
- POST /auth/demo-login {persona}: consumer/supplier，operator 仅独立 ops origin。
- GET /public/catalog.options: 服务端 seed 的币种/scale/channel/access_profile/region/product_scope/协议/同意摘要/callback/legal/sharing/timezone 引用。前端不造业务 UUID，不写死真实币种、费率或等待天数。
- GET /payments/orders: 本人订单列表扩展。POST /payments/orders/:id/demo-confirm: mode=demo && demo_allowed 才显示。

### 主要闭环

- 充值：QuoteRequest → QuoteAccept → QuoteReference 建单 → 收款/履约分轴 → 主动 demo-confirm → 原 credit operation / 原订单 → 重读余额，不前端 balance += amount。
- Key：创建 202 → 原操作 → 列表回读 → 主动 POST secret-delivery 一次。秘密仅当前组件内存，主动复制，关闭/离开/401 清引用；不进 Query/mutation 缓存、storage、URL、日志或 SDK。停用/轮换真实写请求、有确认/版本/step-up。
- 供给：未预勾演示同意 → 申请 → begin authorization → 模拟授权视图（不打开外站）→ 合成 code/state complete → 原操作 → 隔离资源 → 独立运营审核。暂停/恢复/撤销/策略都发真实本地 API，不做乐观 toggle。
- 提现：目的版本 → 服务端 quote/accept → 原出款申请占款 → 独立复核，unknown/cancel_requested 不释放、不重付。
- 审核：显式已有证据/批准引用，不临时生成。服务端校验不能自审/权限/版本/门禁。真实收益自动释放关闭。
- 支持：纯文本与本人引用，创建/追加真实请求，普通工单不改账。

## 状态 / 隐私

- formatDecimal 纯字符串分组，任意精度与 trailing zero 保留，显式 0 和 unknown 分开。
- State 未知枚举为“未知状态 · 待核实”，不兜底 active/paid。
- 消费余额、预付责任与 estimated/pending/held/available/withdrawal_reserved/paid 分开，不汇总“可用总资产”。
- 每来源保留 observed_at/as_of 与 stale，未知容量不画百分比，来源报告不冒充可信逐笔扣款。
- 供给匿名日志只渲染批准字段，无买方请求/Key/IP/正文。
- 202 仅受理，原操作有界可见性轮询；unknown 不换键再造。

## 验证证据与待 QA

[单元测试](<../../apps/console/src/frontend.test.ts>)覆盖大额小数、0 vs unknown、非法金额/时间、新财务枚举、safe return、audience、scope QueryKey、路由 manifest、credentials/CSRF/quoted ETag/稳定键、秘密交付精确 Reason 请求/no-store、unknown 不重试与 HTML 错误不回显。

初稿时 root 依赖仍在统一安装，首次静态检查发现官网多行示例转义问题已修。依赖完成后，2026-12-02 前端局部 Vitest 真实执行：1 个文件 / 26 项测试全部通过，exitCode 0（1.24s）。首轮 25/26 的失败是秘密交付请求体假设错误，已核对 OpenAPI Reason 契约，修正实际交付与退出请求并重跑，不通过删除断言掩盖问题。18 个前端源码语法预检 parseErrors=0。2026-12-02 13:18–13:23 的实际验证已完成：官网和控制台分别 TypeScript --noEmit exitCode 0，共享 UI TypeScript --noEmit exitCode 0；官网 Vite build exitCode 0（1856 modules，1m16s），控制台 Vite build exitCode 0（1972 modules，41.37s）。控制台初次类型检查发现 NavLink 可选 end 属性与 exactOptionalPropertyTypes 不兼容，已仅修改该属性为明确 boolean，复验通过。构建后限定 Vitest 再次 26/26 全通过（exitCode 0，3.59s）。

构建提示：控制台主 JS 853.34 kB（gzip 218.11 kB）触发 >500 kB chunk warning；Zod 依赖的两处 PURE 注释被 Rollup 移除。两者均为非阻断 warning，未通过提高阈值或修改依赖掩盖，后续可独立优化分包。官网 JS 329.00 kB（gzip 105.27 kB）。

可复现的等价底层命令（避免此 Windows 环境的 pnpm PATH 问题）：

```sh
node node_modules/typescript/bin/tsc -p apps/site/tsconfig.json --noEmit --pretty false
node node_modules/typescript/bin/tsc -p apps/console/tsconfig.json --noEmit --pretty false
node node_modules/typescript/bin/tsc -p packages/ui/tsconfig.json --noEmit --pretty false
# 下列 Vite 命令分别在 apps/site 与 apps/console 执行
node ../../node_modules/vite/bin/vite.js build
node node_modules/vitest/vitest.mjs run apps/console/src/frontend.test.ts
```

浏览器 QA 由 root 统一执行。本代理没有浏览器会话，没有消耗真实资源。应覆盖 demo 登录、充值、Key、供给授权/审核、两个 origin 的 audience、错误/unknown/412、320/768/1440、键盘与焦点恢复。源码交付不代表真实业务许可/资金批准。
