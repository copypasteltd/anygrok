# AnyGrok API — 同源 BFF 与业务控制面

[English](<README.en.md>) · [Console](<../console/README.md>) · [Worker](<../worker/README.md>)

NestJS + Fastify 服务，默认 http://127.0.0.1:4100。它负责 APP/Admin 身份边界、契约校验、业务状态、能力与操作记录，不是 Grok 原生 UI、模型内核 fork 或开放式上游代理。真实模型数据面由获批边缘配置连接原生服务；不要把任意 native admin/auth 路由暴露给浏览器。

## 从根目录运行

要求 Node.js 24、pnpm 10.34.9 和已安装工作区依赖。

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs dev
# 或仅启动 API
node scripts/pnpm.mjs --filter @anygrok/api dev
node scripts/pnpm.mjs --filter @anygrok/api build
node scripts/pnpm.mjs --filter @anygrok/api start
~~~

统一 dev 启动器显式选择 demo/file store，在本地运行官网 5173、APP 5174、Admin 5175 和 API 4100，API tick 推进合成操作。单独 API dev 不等于启动其余前端。生产 start 使用 production export condition，须先构建工作区依赖；build/start 不会批准 native/payment 能力。

## API 使用路径

| 入口/源文件 | 职责 |
| --- | --- |
| /health、/metrics | 进程健康与脱敏指标；健康不代表全部依赖、支付或原生已可用 |
| /api/v1/auth/browser-context、/api/v1/me | 当前 audience、身份、能力、权限与可用操作 |
| /api/v1 下的契约路由 | 消费主体、Key、用量、订单/退款、供给资源、收益/结算/提现、支持与设置 |
| /api/v1/ops 下的契约路由 | 审核、财务、配置、治理、风险、身份与审计；独立 ops 会话 |
| /internal/edge/authorize | 私有边缘 global stop 授权；不作为公开业务 API |

精确 method/path/请求体以 [operation catalog](<../../packages/contracts/src/catalog.ts>)、[扩展契约](<../../packages/contracts/src/extended.ts>)和 [应用注册](<src/app.ts>)为准，不从 README 猜造 endpoint。浏览器只经同源 /api；Vite 开发代理保持固定 API 目标。Key 明文不进入普通列表、导出、日志或历史回放。

## 配置分域

[变量索引](<../../.env.example>)是空值目录，不可整份 source。以 [API 专用模板](<../../deploy/env.production.example>)为起点，私有值由部署者配置，不在本文给出假密钥。

| 名称 | 用途 |
| --- | --- |
| NODE_ENV、ANYGROK_MODE、ANYGROK_ENVIRONMENT | 运行模式；production 要求 native、明确环境与 postgres |
| HOST、PORT、APP_ORIGIN、OPS_ORIGIN | 监听与精确允许 origins；生产 origins 必须 HTTPS，APP/Ops 分离 |
| STORE_DRIVER、STATE_FILE、DATABASE_URL | demo 可 file/memory；生产仅独立业务 PostgreSQL，不复用原生数据库 |
| SESSION_HMAC_KEY、IDENTITY_POLICY_JSON、OPS_OIDC_CONFIG_JSON | 会话签名、当前身份策略与独立 Ops OIDC 配置 |
| X_CLIENT_ID、X_CLIENT_SECRET、X_REDIRECT_URI | 受批准 X 身份登录，不能替代资源供给授权 |
| NORMALIZED_VERIFIER_ENDPOINT、NORMALIZED_VERIFIER_SERVICE_TOKEN | 独立 authoritative prepared-unit 校验服务 |
| SOURCE_EVIDENCE_ENDPOINT、SOURCE_EVIDENCE_SERVICE_TOKEN、TRUSTED_RECEIPT_AUTHORITIES_JSON | 外部签名原始收据入口、独立注册库与受信 authority |
| NATIVE_RUNTIME_CONFIG、NATIVE_CAPABILITY_PUBLIC_KEYS、SUB2API_READ_KEY | BFF-only 原生只读/委托边界及签名能力清单 |
| NATIVE_SECRET_ENCRYPTION_KEY、NATIVE_KEY_DELIVERY_ENCRYPTION_KEY | 受保护委托与一次性 Key 交付域，不是原生管理凭据 |
| NATIVE_KEY_POLICY_CONFIG、NATIVE_KEY_EVIDENCE_CONFIG、NATIVE_KEY_ATTESTOR_TOKEN、NATIVE_KEY_REGISTRY_TOKEN | 当前受控 Key policy/readback 来源；缺失即关闭相关能力 |
| CONTACT_SECRET_DIRECTORY、CONTACT_SECRET_KEY_BASE64、EDGE_CONTROL_SERVICE_TOKEN | 独立联系渠道秘密存储与边缘控制服务域 |

API 不持有 provision/supply/credit worker key、payment 请求签名私钥、source-attestor 签名私钥或原生 DB 访问权。独立 Key create/delivery、refund_control、source verifier 进程见 [Worker](<../worker/README.md>)，不可因共享仓库而混装凭据。

## 不可绕过的执行规则

1. Session audience/origin、对象所有权、有效 personnel grant/capability、CSRF、Idempotency-Key、需要时的 If-Match 和 WebAuthn step-up 均按契约验证。角色标签和前端按钮不代授权。
2. 202 表示已接受的操作，不代表已收款/加额/出款；Location 和 Retry-After 指向原操作查询。未知 effect 不变成成功或失败；先查询，不换 key 重发。
3. CAS 冲突后重新读取当前状态和 revision；不得自动覆盖。证据/批准须仍在有效期、未撤销且精确匹配 environment/instance/epoch、目标摘要和当前策略。
4. native usage 是 source observation，不是原子扣款收据；余额差、HTTP 200、过期清单、手填 verified 字段都不能释放资金。
5. 充值收款与原生加额分开；退款回收与渠道退款分开；供给分享、商业许可、隐私和现金隔离每项都必须具备证据，不能以 demo 替代。

## 正式运营初始化与边界

没有默认管理员密码。首名运营人员须使用 [离线双人签名 bootstrap](<../../docs/remediation/operations-bootstrap.md>)，实际参数由 [脚本](<../../scripts/bootstrap-operations.ts>)验证：

~~~bash
node --import tsx scripts/bootstrap-operations.ts --artifact /absolute/local/operator-approved-artifact.json
~~~

默认 dry-run 不连接 DB；只有单独授权的 --apply 和完整部署绑定、空域校验才可能写入。它不创建登录会话、认证器、资金或 native mapping；真实 OIDC MFA 和认证器登记仍需完成。不要用浏览器或环境布尔量伪造批准。

## 验证与排障

[配置](<src/config.ts>) · [安全层](<src/security.ts>) · [原生接线](<../../docs/development/native-connection.md>) · [运行手册](<../../docs/remediation/v05-runbook.md>) · [部署说明](<../../docs/development/deployment-and-upgrade.md>)。

本次仅编写文档，未连接真实 PostgreSQL/Redis、IdP、原生 Sub2API 或支付渠道；这些项目为 NOT_RUN。第三方商业许可、市场共享合法性、隐私隔离、KYC/现金出款需独立评估。main 规范合并后传播到组件分支；所有分支保留 monorepo 以满足 workspace 构建。
