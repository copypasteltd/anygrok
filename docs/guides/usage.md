# 从本地演示到正式使用

[English](<usage.en.md>) · [指南索引](<README.md>) · [架构](<architecture.md>) · [部署前置](<deployment.md>)

## 1. 先选择正确模式

| 模式 | 可以验证 | 不能证明 |
| --- | --- | --- |
| demo | 页面、操作状态、模拟身份、模拟订单、供给/审核流程与本地文件恢复 | 真实 X/IdP/硬件 Passkey、上游授权、真实扣费/收付、PG 事务、商业许可 |
| native | 仅在完整配置/批准/独立来源与目标环境验收后，逐能力开放正式通路 | 仅把 ANYGROK_MODE 改成 native 不会完成部署或补齐来源 |

[配置代码](<../../apps/api/src/config.ts>)拒绝生产 demo 或非 PostgreSQL 正式模式；[原生工厂](<../../apps/api/src/native-runtime.ts>)缺能力不回落成模拟成功。界面“不可用/待核验”是诚实状态，不需要通过改布尔值绕过。

## 2. 已准备环境的最快路径

在仓库根、原生 Node.js 24 LTS 下执行；pnpm 由已核验 wrapper 选择精确 10.34.9。本文命令是可用入口，不是此次已执行的结果。

~~~sh
node scripts/bootstrap.mjs --check
node scripts/verify-lock.mjs
node scripts/pnpm.mjs dev
~~~

[启动器](<../../scripts/dev.mjs>)显式设置 development/demo/file 模式，生成仅用于开发进程的会话与 mock webhook 密钥，启动官网 :5173、App :5174、Ops :5175、API :4100。开发状态在被 Git 排除的 .runtime 目录中；不要删除/覆盖原状态来“修复”未知业务。重启开发密钥变化，旧 cookie 失效时重新登录。

如工具尚未准备，先取得下载/安装授权，再明确执行：

~~~sh
node scripts/bootstrap.mjs --download --install-dependencies
~~~

此命令联网获取固定 SRI 的 pnpm 与 frozen lock 依赖并禁用安装脚本；不是静默前置。存在工具不自动覆盖，--download-replace 是独立替换选择。没有本地 Docker/WSL/容器/VM 路线，不需要为文档体验安装浏览器或数据库。

## 3. 用户 App 旅程

App 是浏览器 Web 产品，不提供原生安装器。实际路由来自 [App.tsx](<../../apps/console/src/App.tsx>)。

| 目标 | 页面 | 正确理解 |
| --- | --- | --- |
| 登录与注册协议 | /login、/auth/result、/app/onboarding | demo 用演示身份；正式 X 跳转需当前获批配置及准确协议版本 |
| 创建/管理 Key | /app/keys、/app/keys/:keyId | 操作能力、expiry/IP字段以服务端投影为准；原创建/交付前置不齐则关闭 |
| 看模型/消费 | /app/models、/app/consume | 模型请求不由控制面二次扣费；只使用获批数据入口和自己的消费 Key |
| 查看记录 | /app/usage、/app/analytics | request/item/attempt/原生来源完整度可不同；缺数据不是零消费 |
| 充值与订单 | /app/billing/top-up、/app/billing/orders | demo-confirm 是模拟专用；正式 hosted checkout 完成不等于原支付 receipt 已确认 |
| 供给资源 | /app/supply、/app/supply/apply、/app/supply/connect、/app/supply/accounts | 审核、授权、隔离入池、sharing、健康/风险是不同状态；真实容量来源缺失则 hold |
| 收益与提现 | /app/earnings、/app/settlements、/app/payout-accounts、/app/payouts | 可用/保留/结算/占款分开；提现需要当前权限、收款人证明、冷却与审核 |
| 安全与通知 | /app/settings/security、/app/settings/notifications | 正式 Passkey 需真实 WebAuthn；联系人秘密不进入公开查询 |
| 请求帮助 | /app/support | 保留原 operation/request reference，不在工单贴 Key、token 或完整付款隐私 |

**Key 秘密只取一次。** 在受支持的正式通路，创建成功、原生回读、secret ready、交付消费是分开的事实；按页面提示在原会话或严格验证的服务端 step-up 轮换续接会话中领取。复制后只存自己的安全秘密存储，不拍屏、不写到仓库。若响应丢失，source 已消费也可能未送达浏览器；查询原交付状态，不重复索取或声称已收到。过期和 unknown 的 Key/轮换按保留/补偿政策处理，不能新 create 掩盖原责任。

## 4. Admin / Ops 旅程

Ops 使用同一 console 源码的 ops audience，但独立 :5175 演示入口，正式环境独立 origin 与 dist-ops。**不是把 /ops 加到普通用户 URL 就获得管理员身份。** 正式人员通过已批准 OIDC/MFA、当前 personnel grant 与真实 step-up；首名人员有离线双人签名 bootstrap，不发默认密码。

| 运营领域 | 路由 | 关键边界 |
| --- | --- | --- |
| 总览/供给 | /ops、/ops/supply | 隔离、当前归属、binding epoch、审核权限与实际能力证据 |
| 资金 | /ops/payouts、/ops/refunds、/ops/settlements | 请求者/受益人不能自批；真实现金/原生效果须原始独立收据 |
| 对账/风险 | /ops/reconciliation、/ops/risk | 缺原单进入 hold/复核，不能用观察值改造成已成功 |
| 配置/身份 | /ops/config、/ops/governance、/ops/identity | 版本化申请/审批/激活与撤权，不是一个 enabled=true |
| 审计/工单 | /ops/audit、/ops/support | 按当前权限查询，安全投影与导出，保留不可变来源 |

页面隐藏、客户端 capability 和分 origin 都不替代后端授权。双人复核与目标绑定 step-up 不是自动批准全部后续效果。真实资金和生产发布仍要独立授权。

## 5. API 集成顺序

查看 [契约包](<../../packages/contracts/package.json>)、[API 实现](<../../apps/api/src/app.ts>)和[浏览器客户端](<../../apps/console/src/api.ts>)，不要凭文档杜撰字段。

1. GET /api/v1/auth/browser-context 得到 mode、audience、登录/能力与 CSRF 上下文。cookie 由对应 origin 的服务端会话管理；不把 native admin token 塞给浏览器。
2. 安全写入在对应 origin 发送当前 cookie 和 X-CSRF-Token。依契约携带永久 Idempotency-Key、对象 If-Match 及必要的 X-Step-Up-Id；目标和完整 body 改变后原 step-up 不再通用。
3. 接受 202 后保留原 operation 与 status_url；[API](<../../apps/api/src/app.ts>)也设置 Location/Retry-After。按当前能力做**只读状态查询**，不是重复提交外部动作。
4. NETWORK_UNKNOWN / result_unknown 不等于未执行。客户端 [useCommand](<../../apps/console/src/api.ts>)保留原 intent/key 并阻止替换命令。重开页面也不赋予“换 key 重发”的权利。
5. VERSION_CONFLICT 重新读取原对象并审查差异；若无明确 effect_state=none，不凭 4xx/5xx 粗略认定可以新发送。
6. 原生模型调用使用获批边缘的精确 POST /v1/responses 与自己的 opaque model Key，和控制面 cookie/CSRF API 分离。不要从本文复制任意 /v1/* 或内核管理路由。

外部 connector 采用固定端点、原 namespace/merchant/币种、原 intent digest 和原始签名收据；通用 connector 源码不是某命名支付商已经接通。

## 6. 检查、构建与预览

~~~sh
node scripts/pnpm.mjs typecheck
node scripts/pnpm.mjs test
node scripts/pnpm.mjs check:boundaries
node scripts/pnpm.mjs test:release

# 需明确允许 client 生成；不是迁移
node scripts/pnpm.mjs db:generate
node scripts/pnpm.mjs build
node scripts/pnpm.mjs preview
~~~

[build](<../../package.json>)包括 TypeScript、site、console/app 与 console/ops；[preview](<../../scripts/preview.mjs>)服务已构建目录并代理到另行运行的 loopback API，它本身不启动 API。demo dev 与 preview 默认端口相同，不要同时抢占。db:migrate 会连接业务 DB，绝不能当本地体验或应用启动的隐式步骤。

## 7. 遇到问题

| 现象 | 应做 | 不应做 |
| --- | --- | --- |
| pnpm 校验失败 | 核对 Node24、固定 archive/SRI/成员与现有目录，保留原工具 | 改浮动版本、覆盖不明工具或偷偷下载 |
| native 能力关闭 | 查当前配置/批准/source/readiness/expiry 和公开 blocking reason | 开 demo fallback、伪造 verified/approval |
| 401/CSRF/step-up 过期 | 对应 origin 重新登录/读上下文并核原意图 | 复制他人 cookie、用 app 会话进入 ops |
| unknown/丢 ACK | 查原 operation 与独立原始证据，保留 fence/责任 | 重 POST、换幂等键、凭余额差当成功 |
| 记录/图表为空 | 区分加载、失败、未配置、缺源与真的零值 | 把缺证据写成“无消费/已健康” |
| PG/真实渠道未准备 | 保持 NOT_RUN，使用既有源测试或显式 demo | 调度禁止的本地虚拟化、造生产 PASS |

## 8. 退出与媒体

Ctrl+C 停止自己启动的 launcher；检查并关闭只属于本任务的进程与 tabs，不碰无关用户服务。浏览器验收脚本需先取得运行许可，结束清理自己的 browser/profile 与监听器。

截图/GIF/视频的稳定目标与状态见 [项目首页](<../../README.md#截图gif-与视频>)。采集时展示 demo 标识，避免可复制秘密、真实身份/付款/内部 URL；静态 SDK 说明必须标成集成说明，不冒充浏览器插件。演示文件仅证明画面所见，不替代生产验收。
