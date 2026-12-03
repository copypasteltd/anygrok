# 部署、凭据分域与放行门禁

[English](<deployment.en.md>) · [指南索引](<README.md>) · [架构](<architecture.md>) · [使用](<usage.md>)

> 本文是当前源码的部署地图，不是自动生产安装器。本机已执行[隔离原生PG验收](<postgres-native-acceptance.md>)，不代表目标生产放行。指南中的启动、联网与迁移命令须按操作者具体目标执行；禁止本地Docker、WSL、容器或VM。真实宿主、账户、资金与外部能力分别验收。

## 1. 目标拓扑

默认目标是原生 Linux + systemd、业务 PostgreSQL 17/Redis 7.4、独立静态官网/App/Ops origins、私有 API/worker 与未经修改的 Sub2API。目标版本与服务能力仍须 operator 核实，不能把模板存在性当可用性。平台数据库与 Sub2API 数据库、用户、数据目录和缓存 ACL 不共享；平台服务不读写内核表。

[API unit](<../../deploy/systemd/anygrok-api.service>)、[worker unit](<../../deploy/systemd/anygrok-worker.service>)、[Sub2API unit](<../../deploy/systemd/sub2api.service>)与 [Caddy 模板](<../../deploy/Caddyfile.production.example>)均未因文档写入而安装。源码与编译命令不同：默认 workspace exports 指向 src；生产使用 **node --conditions=production** 选择 dist，NODE_ENV=production 不替代条件导出。

## 2. 工具与构建

~~~sh
# 核验：不会自动联网/安装
node scripts/bootstrap.mjs --check
node scripts/verify-lock.mjs
node scripts/doctor.mjs

# 以下生成/构建需事先允许；db:generate 不是 DB 迁移
node scripts/pnpm.mjs db:generate
node scripts/pnpm.mjs build
~~~

工具要求 Node24 / pnpm10.34.9；新机器显式 bootstrap 下载/安装流程见 [使用指南](<usage.md>)。[doctor](<../../scripts/doctor.mjs>)只报告可观察配置/工具标志，不证明运行状态或 production_ready。**db:migrate 会连接业务 DB**，仅在审查迁移、独立备份/恢复与目标角色后由授权身份执行，不能混进启动步骤，更不能对内核库执行。

## 3. 不要整体加载“大 env”

[根变量索引](<../../.env.example>)列互斥 profile，不能整体 source。[API 生产 env](<../../deploy/env.production.example>)留空秘密是故意的 fail-closed 占位，非可用部署。服务使用专用非 root 身份、独立 env 文件/ACL、固定 egress method/path 与单实例。PM2 如需采用是单独评审的进程管理替代，不和 systemd 重复启动，也不是权限沙箱。

| 进程 | 配置/凭据职责 | 必须分离 |
| --- | --- | --- |
| API/BFF | SESSION_HMAC_KEY、APP_ORIGIN/OPS_ORIGIN、业务 DATABASE_URL、IDENTITY_POLICY_JSON、OPS_OIDC_CONFIG_JSON、受限 native read/delegation | 无 native admin/billing/provision/supply/credit、支付签名、来源签名、release execute 权限 |
| native read/provision/supply/credit worker | WORKER_SERVICE_PROFILE=native + 单一 NATIVE_WORKER_PROFILE；[read](<../../deploy/env.worker-read.example>)/[provision](<../../deploy/env.worker-provision.example>)/[supply](<../../deploy/env.worker-supply.example>)/[credit](<../../deploy/env.worker-credit.example>) 各自 config/key | 不混 profile，不共享高权 key；签名私钥不放业务 worker |
| local/payment/notification/observability/reconciliation | 单一 WORKER_SERVICE_PROFILE；[local](<../../deploy/env.worker-local.example>)/[payment](<../../deploy/env.worker-payment.example>)/[notification](<../../deploy/env.worker-notification.example>)/[observability](<../../deploy/env.worker-observability.example>)/[reconciliation](<../../deploy/env.worker-reconciliation.example>) | 通知联系人 reader、付款 signer、只读 reconciliation 与本地任务不能共用身份 |
| 独立原 Key create/secret source | [standalone entry](<../../apps/worker/src/native-key-create-main.ts>)；自己的只读业务 source DB、受限委托、原始 receipt/加密 secret store、来源 signer 与 registry token | BFF 只持对应服务 token/public authorities；原单 ID-only，三个私有 store 不能同目录 |
| refund_control writer | [standalone entry](<../../apps/worker/src/refund-control-main.ts>)；独立 mutable runtime 与 readonly source DB roles、固定 native profile、journal/委托解密 key | 不加载 signer；外置 drain/subtract attestor、registry、original-query readiness 各自隔离 |
| verifier / registry / attestor | NORMALIZED_VERIFIER 与 SOURCE_EVIDENCE 端点/独立 scoped token；固定公钥、原始签名、来源只读身份 | BFF/普通 runtime 不拿 ledger_builder/evidence_verifier 或来源私钥 |
| release operator | 固定 candidate/policy/批准、私有 staging/备份与受控 host helper | 普通应用不能写 release/staging、持 sudo/systemctl 或 release apply flags |

以上不是完整 env schema；以 [运行手册](<../remediation/v05-runbook.md>)和各 entry/runtime 的严格解析为准。Key create 的 BFF NATIVE_KEY_CREATE_SOURCE_CONFIG/SOURCE_TOKEN 与 NATIVE_KEY_REGISTRY_TOKEN 不同；独立 source 的 signer/store/env 不复制进 BFF。模板未收录某后续变量不表示可以绕过源码前置。

## 4. X、OIDC、WebAuthn 与初始运营身份

- 用户 X 登录需要独立批准客户端、准确 redirect URI、当前 identity policy/scopes/协议 digest。X_CLIENT_ID、X_REDIRECT_URI 与政策不一致会拒绝；客户端秘密只在服务端，URL 不带秘密。
- Ops OIDC 配置固定 HTTPS issuer、同 issuer origin 的 authorization/token/JWKS endpoint、精确 OPS_ORIGIN 下 callback；required acr/amr、nonce/PKCE/state、人员 grant 与 audience 都不能用 app cookie 代替。
- WebAuthn 注册、二次验证、恢复都是独立生命周期；生产要求真实 challenge/assertion 验签，意图/目标/期限/当前 session 绑定。step-up 后 session/CSRF 轮换，客户端重新取上下文。演示 step-up 不可进入 native。
- [首名运营 bootstrap](<../remediation/operations-bootstrap.md>)默认 dry-run，验证独立固定 trust、两个不同人/公钥、requester/beneficiary 排除、完整 policy/config/权限与时间绑定；只适用于完全空域。--apply、精确文件/规范摘要与显式允许缺一不可，不创建默认密码、已注册 Passkey、资金权限或生产会话。
- 真实人类批准、私钥托管、IdP/MFA 与硬件因子验收依然外置。测试生成 keypair 只证明验签代码，不是两人真实批准。

## 5. 当前授权、原始来源与业务 PG

[配置实现](<../../apps/api/src/config.ts>)强制正式 PostgreSQL 并验证业务/内核库区分。[迁移树](<../../packages/db/package.json>)含 runtime、ledger_builder、evidence_verifier、audit_reader/backup_reader 及后续 prepared-unit/receipt/bonus guards；**DDL文本和fake-SQL本身不证明数据库行为**。[本机原生PG实证](<../remediation/postgres-native-2026-12-03/README.md>)现已覆盖21迁移、23项实际检查、原始凭证／赠金prepared-unit、重启和恢复；生产目标、所有其他业务转移与RLS策略仍按具体范围验收。迁移历史与升级注意事项见[原生PG指南](<postgres-native-acceptance.md>)。

资金/受保护 Key 路径要求：

1. caller 真实当前 session cookie/CSRF/Origin 证明与当前 owner/权限/政策/配置，原 before-state 和 revision。
2. 独立 verifier authoritative replay，不把 proposal after/aggregate verified=true 当来源；单元绑定 before/after 摘要、原 source IDs 与当前批准。
3. 原 raw bytes/signature 先独立验签持久化，核 registry stable evidence ID/摘要；HTTP ACK 本身不证明后续 DB apply。
4. 低权 runtime 原子 apply prepared unit，永久幂等与发送 fence；原业务/财务/审计和 typed rows 一致。
5. 缺来源、错 namespace/epoch、撤权、过期、CAS冲突或 COMMIT_UNCERTAIN 均保留 hold/unknown，不偷锁、不改时钟、不重发。

真实部署需额外验证只读 source role/egress、数据库 owner/runtime 分权、崩溃前后事务、原单恢复、namespace冲突隔离、receipt retention 与迁移兼容。配置里写一个 HTTPS URL 并不代表 independent service 已存在。

## 6. 原生与金融 capability gates

固定 NATIVE_RUNTIME_CONFIG、签名 capability/public authorities 与 exact environment/instance/epoch/commit/artifact/config/profile/scopes/expiry。供给与消费 group（official/market/quarantine）、supplier restriction、Key delegate、所有 entrypoint 隔离必须目标实测。source observation 不证明完整 attempt、逐笔原子 debit、零透支或 hard budget；缺能力就 hold 或正式裁定需求差异，不改核补造。

- **供给刷新**：[Grok观测指南](<supply-observation.md>)要求供给scope与独立签名方显式启用native.supply.observation、固定runtime摘要和快照年龄。原生GET可能探测上游并更新缓存；快照计数不是已验证的可共享额度或权益。
- **Key**：原始 create capture + 独立 readback，ready/consumption 与当前会话续接严格绑定；120秒秘密 TTL 不重置。非零 overlap 无真实 native expiry 强保证则关闭。receipt 过期不续签原事实。
- **付款/出款**：[connector](<../../packages/payment-adapters/src/connector.ts>)是通用受控协议，不是命名商户已接入。商户/币种/beneficiary、hosted checkout allowlist、原签名与独立 registry、双人审批/冷却、KYC/银行均需逐项就绪。
- **退款**：原付款/credit、原 namespace/actor/contract/native IDs 冻结；完整 stop/inactive inventory/cache deadline 与独立 inflight drain；原 subtract capture/query 与现金确认分开。现有 unknown 禁止二次 subtract/refund。
- **赠金/补贴**：policy、双人批准、独立预算/历史成功 attempt、原生专用原收据与独立账本。[新批准赠金正向发放writer](<bonus-issue.md>)已实现显式政策、单次准入、原始回执和独立签名，默认不接真实目标。原生推荐返利副作用需独立批准；历史未知命令不重发，共享余额扣回／换币未启用。代码通过不表示业务已开放。
- **运维**：未知依赖观测不是健康；恢复证据、告警实际投递、审计/retention 和持久 callback/outbox 需端到端验收。

经营许可、上游池化/转售和隐私授权、OAuth 客户端、财务政策、商户渠道、生产发布是不同门禁。Git push/源码测试不授予其中任何批准。

## 7. 边缘与静态入口

官网/App/Ops 分 origin；Ops 在批准 VPN/MFA gateway 后，独立 ops 构建到 dist-ops。反代不能把普通 App 静态目录当 ops 成品。后端仍验证 audience/权限，host 不替代认证。

模型边缘只有精确 POST /v1/responses，私有 stop authorize 缺 token、关闭或不可达则 fail-closed；不得透传 caller cookie 到 stop control，也不把 control token 给 native。拒绝内核 UI/admin/auth/system/setup/internal、通配 /v1/* 与自动 POST retry。Caddy core 没有通用内置 rate-limit 指令，WAF/受审模块另批；CDN 真实 IP/受信代理和源站阻断另验。

Caddy parser/TLS、编码路径负测、SSE/连接断开、限流/抗 DDoS 和所有 profile drain 不能从静态模板声称 PASS。

## 8. 固定版本升级与未知状态恢复

[release controller](<../../scripts/release-controller.mjs>)与[executor](<../../scripts/release-executor.mjs>)固定 repository/tag/commit/asset/SHA，不追 latest，不执行上游安装脚本。默认 dry-run；下载/记录与 execute 是不同显式开关。SHA 只固定字节，不证明发布者签名。

真实执行要独立 policy、signed bundle、exact candidate/approval、维护/排空/一致备份/迁移/只读 canary/受限 resume 收据。覆盖**所有启用 worker、独立 Key/refund source 与 callback 责任**；默认单一 worker unit 名不能自动代表全部 profile 已停止。unknown 保留 maintenance、journal/lock/原引用，不并行第二升级。

DB-changing rollback 需要真实恢复 proof 和外部新收付事实协调，不是换旧 binary 或回滚账本抹现金。[详细 runbook](<../development/deployment-and-upgrade.md>)说明门禁、幂等/CAS、目录权限、签名批准与恢复限制。未授权时只读规划，不能拿 dry-run 的 execute=false 当已部署。

## 验收与证据不是批准的替代

每份验证记录必须固定 commit/artifact、环境、时间、原命令、runner/scope、实际退出码、原报告、fixture与未测项。不能将重复运行总数累加成独立功能；旧归档不自动包含后续工作树。

| 可以局部 PASS | 仍需独立目标验收/批准 |
| --- | --- |
| Markdown/相对链接、源码/锁静态检查 | 真实依赖供应链、CVE、项目/第三方许可 |
| 合成源测试、注入 HTTP、local file restart | PG17/Redis7.4角色/并发/恢复、真实来源服务/native |
| 本地 demo截图与流程 | X/OIDC/MFA/硬件 Passkey、隐私/上游许可 |
| signed fixture/通用 connector | 命名支付商/银行/KYC、真实人类财务批准/现金 |
| 升级 dry-run、静态 systemd/Caddy | 原生 Linux/TLS/egress/drain/备份恢复/生产 promote |

缺证据写 NOT_RUN/未完成，不伪造通过，不将安全 hold 当业务完成。生产仍 HOLD，直到所有适用需求/验收与人类批准在同一版本闭合。此指南更新不改变该状态。
