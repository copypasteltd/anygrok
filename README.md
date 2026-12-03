# AnyGrok

**围绕原生 Sub2API 的消费、供给与运营 Web 平台。**

[English](<README.en.md>) · [文档中心](<docs/README.md>) · [使用指南](<docs/guides/usage.md>) · [部署与权限隔离](<docs/guides/deployment.md>) · [更新记录](<docs/releases/CHANGELOG.md>) · [GitHub发布回执](<docs/releases/publication.md>)

AnyGrok 将模型消费、API Key、资源供给、收付与审核放进一个可追踪的控制面；模型请求和执行余额仍由**未经修改的 Sub2API**处理。平台通过 HTTP 适配原生能力，不 fork 内核、不直接读取或修改内核数据库、不对同一模型请求再扣一次费。

> **当前是源码候选，不是生产放行。** 仓库版本为 0.5.0；后续工作树含 Key 原响应捕获、一次性秘密交付、轮换、退款控制、奖金/补贴等增量机制。演示和合成测试不证明真实 PG、上游、身份、支付或商业审批已通过。生产状态保持 **HOLD**，以具体版本的独立证据为准。历史报告中的“本轮”只指其生成时快照。

## 先了解三个入口

| 入口 | 用来做什么 | 实际实现 |
| --- | --- | --- |
| 官网 | 产品说明、接入指引、公开页面 | [apps/site](<apps/site/package.json>) |
| 用户 App | 浏览器里的消费/供给工作台：Key、用量、充值订单、供给资源、收益、提现、设置、工单 | [apps/console](<apps/console/src/App.tsx>) 的 app audience；**不是原生安装包** |
| Admin / Ops | 供给审核、退款/提现、结算、风险、对账、身份、配置和审计 | 同一 console 工程的 ops audience，独立 origin 与 [dist-ops 构建](<apps/console/vite.config.ts>)；不是默认管理员后门 |

“plugins”是集成开发分支：原生 Sub2API HTTP adapter、支付/出款 connector 与共享契约。**当前没有 Chrome/Edge 扩展 UI、扩展 manifest 或浏览器插件安装包**。不要把 SDK 集成称作浏览器扩展。

## 解决方案与工作逻辑

~~~mermaid
flowchart LR
  Site[官网] --> App[用户 Web App]
  App --> API[AnyGrok API / BFF]
  Ops[独立 Ops origin] --> API
  API --> Business[(独立业务 PostgreSQL)]
  API --> Verifier[独立 verifier / receipt registry]
  Workers[分权限 worker] --> Business
  Workers --> Verifier
  Workers --> Connectors[支付 / 通知 / 对账 connector]
  Edge[固定模型入口 /v1/responses] --> Stop[私有全局 stop 门]
  Stop --> Native[未修改的 Sub2API]
  Native --> Upstream[获批准的上游资源]
  Native --> Billing[唯一模型扣费与执行余额]
~~~

1. **身份与准入**：用户走经批准的 X 登录；运营走独立 OIDC/MFA。当前用户、会话、权限、配置与必要的 WebAuthn 意图级 step-up 决定能否提交操作。
2. **先记意图，再做外部动作**：原 operation、幂等键、对象 revision、owner 与 namespace 先持久化；独立来源验证与 before-state replay/CAS 决定是否允许应用结果，而不是接收 caller 提供的“成功 after JSON”。
3. **Key 不靠同名猜测**：正式创建要求隔离执行器的原始响应收据与独立回读；秘密放独立加密存储，只在原会话或严格校验的服务端续接会话中一次性交付。秘密被消费不等于浏览器已收到。
4. **资金不混账**：本金、赠金、普通收益、平台补贴、风险保留与提现分域。奖金/补贴源码生命周期不意味着已有真实原生 writer；退款先 stop/drain 和原始 subtract 证据，再走独立现金确认。
5. **未知结果不是失败重试按钮**：超时、丢 ACK、receipt/registry/apply 不确定时保留原操作与永久 fence，只查原引用，不换 key 重发，不凭余额差判成功。

详见 [架构与生命周期](<docs/guides/architecture.md>) 和 [完整历史需求](<docs/requirements/00-scope-and-decisions.md>)。经营许可、上游隐私、OAuth 客户端、财务规则与生产发布都是独立批准，不因代码合并或按钮可用而自动获得。

## 快速体验：仅本地演示

要求**原生 Node.js 24 LTS**及精确 **pnpm 10.34.9**，版本来自 [package.json](<package.json>)。不需要也不得为此调度本地 Docker、WSL、容器或 VM。

~~~sh
# 已准备环境：只核验工具，不自动下载或安装
node scripts/bootstrap.mjs --check
node scripts/verify-lock.mjs

# 启动显式 demo（会启动本地 API 和三个前端进程）
node scripts/pnpm.mjs dev
~~~

| 默认演示地址 | 内容 |
| --- | --- |
| http://127.0.0.1:5173 | 官网 |
| http://127.0.0.1:5174 | 用户 Web App |
| http://127.0.0.1:5175 | Ops 演示 |
| http://127.0.0.1:4100 | 本地 API |

这些是启动器默认端口，不是本次文档更新已启动服务的声明。演示使用独立本地文件状态、模拟登录/收付/上游数据；不是“已有真实账号连通”。从页面选择演示身份，依次查看 Key/用量、订单、供给和审核流程；用完 Ctrl+C 停止启动器并关闭任务页签。重启会生成新的开发会话密钥，旧会话需要重新登录。

**新机器尚未准备工具？** 先审查 [bootstrap](<scripts/bootstrap.mjs>)，在允许下载/安装后明确运行：

~~~sh
# 显式联网下载固定 SRI 的 pnpm，并安装精确锁依赖；不等于生产部署
node scripts/bootstrap.mjs --download --install-dependencies
~~~

已有工具不隐式覆盖；异常先检查，只有明确同意替换才使用 --download-replace。依赖安装禁用生命周期脚本，业务 Prisma client 需另经允许生成。不要用任意 PATH pnpm 或浮动 latest 代替核验 wrapper。

## 开发与检查

~~~sh
node scripts/pnpm.mjs typecheck
node scripts/pnpm.mjs test
node scripts/pnpm.mjs check:boundaries
node scripts/pnpm.mjs test:release

# 明确允许生成后才做；不连接数据库迁移
node scripts/pnpm.mjs db:generate
node scripts/pnpm.mjs build

# 已构建静态资源预览；API 需另行启动
node scripts/pnpm.mjs preview
~~~

[根 scripts](<package.json>) 还提供 test:storage、test:e2e 与 test:browser。不同 runner 的计数与重叠 scope 不能相加为独立需求数；浏览器检查需获准的本地服务并清理 owned tabs/process/profile。本次集成另行执行了原生构建、实际浏览器采集与回归检查，精确结果见[发布验证记录](<docs/releases/verification.md>)；未运行真实业务数据库或生产服务。

## 代码与文档放在哪里

~~~text
apps/        site · console(app + ops) · api · worker
packages/    contracts · domain · db · sub2api-adapter · payment-adapters · testkit · ui
scripts/     工具链、校验、demo、打包与受控发布工具
deploy/      分权限 env、systemd、反向代理模板（不是已部署服务）
config/      非秘密策略示例与版本约束
docs/        guides、requirements、technical、development、review/remediation、releases
~~~

[源码定位](<docs/development/source-map.md>) · [技术手册](<docs/technical/README.md>) · [运行手册](<docs/remediation/v05-runbook.md>)

## 一个仓库，五条专注分支

仓库：**copypasteltd/anygrok**；SSH remote：git@github.com:copypasteltd/anygrok.git。

| 分支 | 阅读重点 | 共享原则 |
| --- | --- | --- |
| [main](<https://github.com/copypasteltd/anygrok/tree/main>) | 全平台规范源码与总览 | 规范集成基线 |
| [docs](<https://github.com/copypasteltd/anygrok/tree/docs>) | 方案、指南、证据与媒体 | 全 monorepo，不是只有文档的残缺拷贝 |
| [app](<https://github.com/copypasteltd/anygrok/tree/app>) | 用户 Web App | 保留共享 API/domain/contracts |
| [admin](<https://github.com/copypasteltd/anygrok/tree/admin>) | Ops 独立入口与治理 | 保留完整构建依赖与安全边界 |
| [plugins](<https://github.com/copypasteltd/anygrok/tree/plugins>) | 服务端集成 SDK/adapters | 不是浏览器扩展 |

分支配合独立 worktree；不把应用复制成四个互不兼容仓库，不 force-push 伪造同步。分支说明、贡献和更新步骤见 [分支与目录约定](<docs/guides/branch-layout.md>)。

## 截图、GIF 与视频

以下均来自本地内存演示的实际浏览器页面，未调用真实上游或资金服务。视频为真实操作录屏；GIF为实际截图序列预览（不是连续录屏）。详见[媒体来源与哈希](<docs/media/README.md>)及[脱敏HTTP响应](<docs/media/responses/README.md>)。

| 场景 | 截图 | GIF预览 | 实际录屏 |
| --- | --- | --- | --- |
| APP | [工作台](<docs/media/screenshots/app-overview.png>) · [Key策略](<docs/media/screenshots/app-key-policy.png>) · [用量](<docs/media/screenshots/app-usage.png>) | [APP预览](<docs/media/gif/app-flow.gif>) | [MP4](<docs/media/video/app-flow.mp4>) |
| Admin | [运营总览](<docs/media/screenshots/admin-overview.png>) · [配置版本](<docs/media/screenshots/admin-config.png>) | [Admin预览](<docs/media/gif/admin-flow.gif>) | [MP4](<docs/media/video/admin-flow.mp4>) |
| 集成/SDK | [开发者集成页](<docs/media/screenshots/integrations.png>) | [集成预览](<docs/media/gif/integrations-flow.gif>) | [MP4](<docs/media/video/integrations-flow.mp4>) |

![APP实际界面](<docs/media/screenshots/app-overview.png>)

![APP操作预览：实际截图序列](<docs/media/gif/app-flow.gif>)

集成页是实际开发者契约页面，**不是不存在的浏览器扩展UI**。页面未发布的模型路径仍保持关闭，不为宣传补造可用能力。媒体不证明真实付款、上游计费、PG持久性或生产安全通过。

## 本机真实PostgreSQL验收

最新[开户／扫描／周结PG实证](<docs/remediation/core-pg-2026-12-03/README.md>)已执行23份迁移和26项业务检查：开户ready／未知hold、扫描分页重开、空收益周结认证审核及原操作发布、持久撤销和SQL冻结内容拒绝、引擎重启状态保持。133项相关回归、全仓构建、严格类型与ESLint通过；真实上游／非零结算／生产目标仍需独立验收。

已在原生Windows／PostgreSQL17.12执行21份迁移、23项角色／事务／财务持久化检查，并完成进程重启与pg_dump／pg_restore恢复。发现并修复了实际SQL、驱动和journal映射问题；详见[操作指南](<docs/guides/postgres-native-acceptance.md>)与[真实执行证据](<docs/remediation/postgres-native-2026-12-03/README.md>)。这是隔离本机业务库验收，生产PG／Linux／远端TLS和真实上游资金仍需单独验证。

## 新批准赠金的单次原生发放

已补齐显式政策下的新赠金正向加额、永久发送日志、独立原始回执签名和权威持久化，140项相关回归通过。原生加额的推荐返利副作用需独立审查；历史未知命令不补发，扣回／换币本入口保持关闭。见[部署说明](<docs/guides/bonus-issue.md>)与[本轮证据](<docs/remediation/bonus-native-2026-12-03/README.md>)。

## 原生供给快照刷新

已补齐固定Grok用量GET、独立签名与权威持久化；182项相关回归通过。快照计数不当作已验证可共享额度，未知/超龄/撤权保持明确。详见[部署指南](<docs/guides/supply-observation.md>)与[本轮证据](<docs/remediation/capacity-refresh-2026-12-03/README.md>)。

## 源码候选与重建

最新已验证候选为`candidate-20261203-b528c64`，包含真实原生PG验收及SQL／持久化修复，绑定源提交`b528c6488bc182346622f79281b4e239d72fb9df`，26,738,971字节，13步独立干净重建通过。见[候选哈希与重建证明](<docs/remediation/postgres-native-2026-12-03/archive/status.json>)。前轮[720bb37赠金候选](<docs/remediation/bonus-native-2026-12-03/archive/status.json>)、[315ed85供给刷新候选](<docs/remediation/capacity-refresh-2026-12-03/archive/status.json>)和bca938d均保持原样，只绑定各自源提交。

[不可变候选与独立干净重建](<docs/guides/source-reconstruction.md>)说明固定提交打包、旧归档不覆盖、独立依赖安装、构建与内存烟测。CRC/哈希和AST声明清单不是已执行测试或生产验收；实际候选结果单独记录。

保留的历史已验证候选：`candidate-20261203-bca938d`，源提交`bca938d9d3fff5ab31ed148d5ba65f2a626fe772`，25,729,021字节；独立目录安装、服务/三端构建、烟测和归档回归13步全部通过。详见[候选与重建实证](<docs/remediation/source-candidate-2026-12-03/README.md>)。后续证据文档提交不回写候选ZIP，旧包哈希保持不变。

## 生产前必须读

[部署指南](<docs/guides/deployment.md>) 解释 env/凭据分域、X/OIDC/WebAuthn、独立 verifier/registry/attestor、业务 PG 角色、资金门禁、退款控制、固定版本升级与恢复。

- 生产要求 native + PostgreSQL，API/worker/内核各自身份与凭据，不能整体加载根 env 清单。
- ops origin 必须独立保护；同源页面或隐藏按钮不是授权边界。
- 原生完整 attempt/原子扣费、零透支、预算、隔离与 drain 等强保证须逐项实测或正式裁定，不能从 usage 镜像补造。
- 真实 PG/Redis、Linux/systemd/Caddy/TLS、上游、OAuth/IdP/硬件 Passkey、支付/银行、备份恢复与商业/财务批准保持 NOT_RUN，除非对应版本有独立有效证据。
- [当前进度台账](<docs/remediation/current-progress.json>) 是定位入口；[旧交付状态](<docs/remediation/final-status.md>) 和后续批次是有时间范围的历史记录，不是当前代码永久限制或新放行结论。没有“全部测试/安全/生产已通过”背书。

## 维护与许可

每次功能变更同步中英文说明、实际命令、源码链接、媒体状态与 [变更记录](<docs/releases/CHANGELOG.md>)；测试记录注明 commit、时间、runner、scope、退出码和未测项。提交、push、版本发布与生产 promote 是不同动作；按当前用户授权范围执行，不自动创建定时同步任务。

仓库尚无根项目 LICENSE 声明，**不能推定为 MIT、Apache 或已获商业使用许可**；项目许可由维护者确认，第三方依赖及上游许可另审。精确锁和 SBOM 不等于 CVE 或法律审查通过。
