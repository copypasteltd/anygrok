# 原生部署与固定候选升级工具

## 1. 本轮交付边界

v0.5 运行入口与权限域以 [当前运行手册](<../remediation/v05-runbook.md>)为准；历史 v0.4 阶段的 manual-only 描述已被受控 source executor 扩展。当前已有 stage/check/plan 与明确授权才运行的签名执行器；**代码可执行不等于生产已部署或验证通过**。本次文档同步没有运行服务/浏览器/内核 DB/真实 release 网络请求/安装/本地 Docker/WSL。

- [release-controller](<../../scripts/release-controller.mjs>)：仅 Node 24 内置 fs/fetch/crypto。只接受原仓库、显式 tag、40 位 commit、64 位 SHA256、固定 asset URL/name/size/OS/arch；不读 latest、不执行上游安装脚本，不 fork、不注入 hook。
- [离线测试](<../../scripts/release-controller.test.ts>)：Node test runner + 临时真实文件系统 + fetch 注入。所有 release 字节/元数据/批准/备份都是**合成 fixture**；测试 pass 不等于真实 Linux/财务兼容。
- [Caddy 模板](<../../deploy/Caddyfile.production.example>)、[API unit](<../../deploy/systemd/anygrok-api.service>)、[worker unit](<../../deploy/systemd/anygrok-worker.service>)、[Sub2API unit](<../../deploy/systemd/sub2api.service>)及[生产 env 模板](<../../deploy/env.production.example>)。
- [边界检查](<../../scripts/check-boundaries.mjs>)和[只读 doctor](<../../scripts/doctor.mjs>)：不执行所检查的程序、服务或源码，不打开真实 env/凭据文件。

当前默认没有任何真实 production passed 报告；内核计费记录与 usage best-effort 缺口、未知迁移、未验证隔离等，仍须阻断生产 promote。**绝不因为 demo 或模拟用例通过就打开商业能力。**

## 2. 精确本地检查命令

在仓库根、已准备好的原生 Node 24 执行，下列命令无需 pnpm 安装完成、不会启动服务或联网：

~~~text
node --check scripts/release-controller.mjs
node --check scripts/check-boundaries.mjs
node --check scripts/doctor.mjs
node --check deploy/pm2/ecosystem.config.cjs
node --test --test-concurrency=1 scripts/release-controller.test.ts scripts/release-executor.test.mjs scripts/tests/caddy-contract.test.mjs
node scripts/check-boundaries.mjs
node scripts/doctor.mjs
node scripts/release-controller.mjs help
~~~

[测试文件](<../../scripts/release-controller.test.ts>)使用 Node 内置 test，而不是 Vitest；根 Vitest include 不包括 scripts，必须显式运行上述命令。root 全量 build/typecheck/test 由集成者另做，本工具不改根依赖或 scripts，也不自行 install。

### doctor 含义

[doctor](<../../scripts/doctor.mjs>)读取 Node 自身版本、包管理器 pin 配置、PATH 文件存在性、lock/dependencies 标志及**继承环境的变量名/存在性**。不会调用 systemctl、任何 --version 子进程、网络或数据库；不会输出环境值/摘要，不从真实 env 加载 secret。工具 available 只说明 PATH 存在，不证明版本兼容或服务运行。报告始终 production_ready=false。

要求报告的 native env 项为 DATABASE_URL、REDIS_URL、SESSION_HMAC_KEY、SUB2API_BASE_URL、X_CLIENT_ID、X_REDIRECT_URI。实际适配器的其他凭据/权限域需独立配置审查，不能把这份缺项列表当完整投产检查。

## 3. Caddy：固定文本白名单与 fail-closed 控制门

[Caddy 模板](<../../deploy/Caddyfile.production.example>)仅精确 POST /v1/responses（原 URI 精确，无 query/编码别名），先以独立 EDGE_CONTROL_SERVICE_TOKEN 调私有 /internal/edge/authorize；子请求不转 caller Cookie/Key，控制 token 不进原生数据面。缺 token、stop 或不可达 fail-closed。native 保留原 caller opaque API Key，仍唯一负责 consumer/group/扣费；没有 /v1/* 通配或 GET models。模板并未部署，上游 route/account/model/许可仍需批准与真实契约验证。

- 默认拒绝内核首页/UI/auth/admin/setup/user/Key/update/rollback/restart/health/metrics，Caddy 不持有共享原生管理 Key，不生成客户消费身份。
- www/app/ops 分别服务平台静态资源；/api/v1/* 只送 Nest 4100，保留原 prefix。这里的 /api/v1 是 **AnyGrok 控制面，不是原生管理面**。其他 /api 路径拒绝，不透传到内核。app 额外拒绝 ops API；后端仍必须执行 ops session audience 与权限检查，host 不是授权替代。
- ops 独立 origin，必须在 VPN/批准的 MFA 身份网关后；其静态产物需单独以 VITE_AUDIENCE=ops 构建到 dist-ops，不可直接复用 app 构建。
- 反代没有 POST 自动重试（lb_try_duration=0s），模型范例 flush_interval=-1，不做完整响应缓冲。超时/断线不能自动重发推理。
- 范例的 remote_host 仅适用直连 Caddy；接 CDN 后需要精确受信代理 CIDR、真实 client IP 与源站直连阻断，不可照抄。
- **Caddy core 没有通用 rate-limit 指令。** 限流/抗 DDoS 需要单独批准的 WAF、受审模块或宿主策略，本模板没有伪造内置限流。
- 本轮未安装或启动 Caddy，未运行 Caddy parser/validate；上线前须在授权原生 Linux 做语法校验及路径编码、双斜杠、尾斜杠、方法覆盖、大小写负测。静态模板审查不是 TLS 或公网验收。

## 4. systemd、目录与权限

**生产默认是原生 Linux + systemd。** 这些是需人工审阅后部署的模板，不是本机可运行服务证明。

| 域 | 身份/只读 | 唯一可写范围 |
|---|---|---|
| [API](<../../deploy/systemd/anygrok-api.service>) | anygrok-api；平台 release/config | 其 StateDirectory、RuntimeDirectory |
| [普通 worker](<../../deploy/systemd/anygrok-worker.service>) | anygrok-worker；平台 release/config | 独立 StateDirectory、RuntimeDirectory |
| [内核](<../../deploy/systemd/sub2api.service>) | sub2api；原生 release/config | 原生 DATA_DIR 和运行目录 |
| 外置 controller | 独立 operator；无平台/内核 DB 身份 | 私有 staging/发布目录，精确人工运维动作 |

目标目录：平台 /opt/anygrok/releases/<id> 和 current；原生 /opt/sub2api/releases/<digest>/sub2api 和 current；配置分别 /etc/anygrok 与 /etc/sub2api；数据分别 /var/lib/anygrok-api、/var/lib/anygrok-worker、/var/lib/sub2api。账号与目录需由授权 operator 预建；普通服务不能写 release/staging/备份目录，不能拥有 systemctl/sudo 权限。

[API](<../../deploy/systemd/anygrok-api.service>)与[local worker](<../../deploy/systemd/anygrok-worker.service>)均为 node --conditions=production + dist/main.js，必须先完成 workspace build 与业务 Prisma client generate；NODE_ENV 不是条件导出开关。源码开发另用 node --import tsx。worker 拆 native read/provision/supply/credit 与 payment/notification/observability/local/reconciliation 固定 profile、独立用户/env/egress，见 [v0.5 配置表](<../remediation/v05-runbook.md>)；不要共享大 env 或高权 key。

[原生 unit](<../../deploy/systemd/sub2api.service>)固定 CONFIG_FILE 和 DATA_DIR，只读 /opt/sub2api，Restart=no 防止失败迁移自动循环。服务启动可能执行自动迁移，**不是只读探针**。保持一个内核 writer；内网/loopback 监听、标准计费 RUN_MODE、独立 PG17/Redis7.4、JWT/幂等/代理信任/日志脱敏均需按锁定原生配置实测。未杜撰禁 updater 的 env。原生在线 update/rollback 不作为 controller 路径：二进制目录禁止写，内部 credential egress proxy 必须拒绝 system update/rollback/restart，平台应用不取得这些权限。

TimeoutStopSec=90 不会延长原生自身约 5 秒 HTTP Shutdown；SSE/延迟计费应先关新入口并排空，不能 kill 后推断 drained。平台 API 可能是持久 webhook 接收者，升级原生时不能未经替代持久入口就停 API。

[生产 env 模板](<../../deploy/env.production.example>)的 secret 留空且故意不可直接投产；独立 root:service 0640，使用批准 secret manager。业务 DB 与原生 DB/用户/Redis ACL 必须不同；不配置 NATIVE_DATABASE_URL 给平台服务。未实现 provider 的“approved=true”也不是实现，保持真实付款/出款/收益发布关闭。

[可选 PM2 模板](<../../deploy/pm2/ecosystem.config.cjs>)只是原生 Node 进程管理替代示意，不安装或引入新业务栈，不与相同 systemd 进程并跑；强制显式绝对 release root、单实例、不 watch、不自动重启、不接管 Sub2API。PM2 不是权限沙箱，必须专用非 root 身份/ACL；release CLI 的固定 systemd runbook **不适用于 PM2**，PM2 环境需另行人工审查操作，本轮未执行。

## 5. 固定候选输入与供应链声明

controller 不提供“猜当前最新”的可用 pin。operator 须独立审查仓库/tag→commit/发布者与制品来源，按以下结构准备私有 JSON。示意中的占位符**有意不合法，不可当真实 release**：

~~~json
{
  "schema_version": "anygrok.release-pin.v1",
  "component": "sub2api",
  "source_repo": "Wei-Shaw/sub2api",
  "tag": "REVIEWED_EXACT_TAG",
  "source_commit": "REPLACE_WITH_40_HEX",
  "os": "linux",
  "arch": "amd64",
  "artifact_type": "raw-binary",
  "asset_name": "REVIEWED_RAW_BINARY_ASSET",
  "asset_url": "https://github.com/Wei-Shaw/sub2api/releases/download/REVIEWED_EXACT_TAG/REVIEWED_RAW_BINARY_ASSET",
  "sha256": "REPLACE_WITH_64_HEX",
  "size": 123456,
  "provenance_ref": "operator-review-reference"
}
~~~

- 只支持明确的 raw ELF64 little-endian linux amd64/arm64；检查 ELF magic 与 machine。**不做任何 tar/zip 解压**，因此不存在把 archive symlink/traversal 展开到宿主的通路。如果上游只有 archive，则该版本 stage 被阻断，不能改 type 冒充 binary；需另行实现/审查安全解包器或批准可信构建路线，不默认有 Windows 发行资产。
- artifact URL 必须精确等于原仓库 releases/download/<tag>/<asset>，asset/tag 不含路径、百分号、shell 字符或 latest。HTTPS 手动重定向最多 3 次，只接受 GitHub API/仓库及明确 release asset hosts，拒绝 HTTP 降级、userinfo、任意 host。
- discover 只读该 tag metadata，拒 draft/prerelease、不同 tag/repo/asset/size 和已提供 digest 不符；target_commitish 的 main/branch **不证明 tag 对应 commit**，commit pin 与 provenance 是 operator 审查责任。
- **SHA256 只 pin 收到字节，不是签名，不证明发布者真实性。官方 archive checksum 与 archive 同源，也不是独立认证。** 本轮未核验官方签名/attestation，不声称通过签名。approval 必须明确 unsigned_hash_risk_accepted=true；未来签名验证须另接可信链。

## 6. CLI：默认 dry-run，写入双开关

命令输出是 JSON。discover/stage/check/approve 默认不写，discover/stage 默认不联网。下列 PATH/ID 都是 operator 提供的示意，使用前需准备且审查；未在本轮执行任何写入生产命令。

~~~text
node scripts/release-controller.mjs discover --pin /private/pin.json
node scripts/release-controller.mjs stage --discovery /private/discovery.json --root /var/lib/anygrok-release/staging
node scripts/release-controller.mjs validate-compliance --root /var/lib/anygrok-release/staging --candidate CANDIDATE_ID --evidence /private/evidence.json
node scripts/release-controller.mjs check --root /var/lib/anygrok-release/staging --candidate CANDIDATE_ID --evidence /private/evidence.json --operation review-001 --revision 2
node scripts/release-controller.mjs approve --root /var/lib/anygrok-release/staging --candidate CANDIDATE_ID --evidence /private/evidence.json --operation approval-001 --revision 3
~~~

真正执行 discover 网络读取、stage 下载或记录 check/approve 状态，必须**同时**设置 ANYGROK_RELEASE_WRITE=stage-and-record 并添加 --write。discover JSON 写 stdout，不自动保存发现文件；operator 可审阅后把其原样保存为 discovery 输入。不要把 dry-run JSON 当已发现/已 stage 结果。

~~~text
ANYGROK_RELEASE_WRITE=stage-and-record node scripts/release-controller.mjs discover --pin /private/pin.json --write
ANYGROK_RELEASE_WRITE=stage-and-record node scripts/release-controller.mjs stage --discovery /private/discovery.json --root /var/lib/anygrok-release/staging --write
~~~

以上为授权 Linux Bash 的 env 语法示意，不要求本机 Windows 执行；Windows 环境设置由 operator 按宿主方式传入。服务 env 中不要持久设置 release write/apply 开关。

stage 使用固定 candidate_id 子目录、随机隔离 temp、wx 排他创建、流式 size+SHA 校验、ELF 架构检查、文件 fsync、manifest fsync 与同文件系统 rename 发布。校验失败不会发布可用 candidate，等待清理 temp/lock；清理失败不会隐藏。正常同 candidate 重放会重验现有 binary 后返回 already_staged，不再次下载；存在不完整目录、hash 不符或已有 lock 则失败，不覆盖、不偷锁。

候选文件最终为 <staging>/<candidate_id>/sub2api 与 manifest；路径不使用 metadata 返回的文件名。拒绝目录/文件 symlink、junction、hardlink、路径穿越；Linux staging root 必须 operator-owned 且非 group/world writable。**该工具不是抵御同 UID/root 并发篡改的沙箱**，整个祖先目录/Windows ACL 必须由可信 operator 管理。Windows 只保证文件 fsync，directory_fsync=false 明示不能提供 Linux 目录持久性保证。崩溃遗留 lock 需人工查原操作，不依据时间自动抢占。

### 状态机及重复操作

[状态机实现](<../../scripts/release-controller.mjs>)有 discovered → candidate_verified → preflight_passed → approved → quiescing → drained → backed_up → migrating → canary_readonly → promoted → observing → completed；安全分支为 blocked/quarantined/result_unknown/rollback_review。legacy controller 状态机/plan 仅到批准记录，不代表生产已改变。v0.5 独立 [executor](<../../scripts/release-executor.mjs>)可在显式门禁后执行固定 argv/文件动作，用独立 signed stage receipts 和 durable journal 记录结果；不得将 dry-run 或合成执行器测试当实际投产。

operation ID + revision/CAS 保证正常重复幂等、不同 payload 重放冲突、旧 revision 拒绝。approved 后 core evidence 摘要不可变；新证明或新候选要重审，不能测 A 安装 B。可能副作用后 result_unknown 不允许盲继续或并行第二升级。

## 7. validate-compliance 与批准证据

[ComplianceReport 描述符](<../../scripts/release-controller.mjs>)导出 schema 和必需 check ID。CLI 的 --evidence 输入封装以下对象；不读取 DB，不假造 runtime runner，不把静态文档转换成 pass。

~~~text
evidence = { compliance, backups, approval, compatibility, maintenance, drain }
compliance = {
  schema_version: "anygrok.native-compliance.v1",
  artifact_sha256, tag, source_commit,
  native_instance_epoch, adapter_version, productionReady,
  checks: [{ id, status: "pass" | "fail" | "not_run", evidence_ref }],
  billing_gaps: [], migration: "backward_compatible" | "forward_only" | "unknown",
  approved_by, expires_at
}
~~~

必须 productionReady=true、所有 check pass 且非空 evidence_ref、没有重复/遗漏 required ID、billing_gaps=[]、未来有效期及非空 reviewer。至少这些 ID：native_contract、migration_restore、billing_integrity、isolation、edge_security、secret_redaction、backup_restore、native_update_disabled、drain_accounting。未知/缺项/fail/not_run/过期、不同 tag/hash/commit、usage 缺口均拒绝。forward_only 可作为批准正向迁移的已知分类，但**不授权二进制回退**；unknown 必须 maintenance。

- backups：schema_version=anygrok.backup-evidence.v1，同 tag/hash/commit/reviewer/expiry；id、sha256，verified/consistent/offsite 必须 true；native_snapshot_ref、business_snapshot_ref、redis_snapshot_ref、config_ref、external_facts_ref、responsibility_ref、restore_test_ref 全部必需。
- compatibility：schema_version=anygrok.compatibility-evidence.v1，同 tag/hash/commit/reviewer/expiry、instance epoch/adapter/migration；isolated_linux_tested、single_writer、native_online_update_disabled 都 true，test_ref、migration_plan_ref、native_config_sha256 必需。
- approval：schema_version=anygrok.release-approval.v1，action=promote、exact candidate_id、compliance_sha256、backup_sha256、approved_by、expires_at、unsigned_hash_risk_accepted=true。对象摘要为 sha256(canonical(object))，canonical 递归排序对象 key；使用源码导出的 canonical/sha256，勿把 pretty JSON 文件 hash 与对象摘要混淆。
- maintenance：enabled/ingress_closed/callbacks_durable=true、evidence_ref；drain：complete/unknown_responsibilities_held=true、evidence_ref。队列为空或无连接不是充分排空证明，需计费/责任快照。

这些是**受保护的 operator 证明与批准记录**，不是密码学签名。工具只检查结构/绑定/摘要/有效期，不替代真实独立 Linux 检查，不证明 evidence_ref 内容真实存在或 reviewer 身份。私有 evidence/manifest ACL、审批分权、引用可审计性由 operator 保证。合成 fixture 只能用于测试，禁止提交 productionReady=true 的伪生产报告。

## 8. plan/apply 人工门禁与退出码

~~~text
node scripts/release-controller.mjs plan --root /var/lib/anygrok-release/staging --candidate CANDIDATE_ID --evidence /private/evidence.json --manifest-sha256 MANIFEST_FILE_SHA256
~~~

需要真实已 stage candidate、approved manifest、完整且同摘要 evidence、manifest **文件原始字节** SHA256。输出 dry_run、execute=false；不写状态、不运行任何 systemctl。可选 --current 的结构为 {schema_version:"anygrok.current-release.v1",artifact_sha256,tag,source_commit,evidence_ref}，精确当前 hash/tag/commit 相同返回 already_current_noop 且 commands=[]，不再切换。该记录依然需 operator 独立核对实际 PID/hash，不能当自动进程检查。

apply 还要求显式 ANYGROK_RELEASE_APPLY=manual-operator-approved 及 ANYGROK_RELEASE_APPROVED_CANDIDATE=<exact candidate id>；不接受 --write。--dry-run 可禁用 apply 人工动作请求。门禁齐全输出 manual_operator_action_required、execute=false，**退出码 3**，明确需要人工完成，不伪装成功。普通 dry-run/检查通过 exit 0，拒绝/缺证据/IO 网络失败 exit 1；已 current noop exit 0 也不代表本工具做了部署。

以上 manual 行为仅指未提供 execution bundle 的 legacy apply。提供可信 executor-policy 与签名 execution-bundle 默认仍 dry-run；只有 --execute、--approval-id 及 exact candidate/policy/approval 环境门才委托 [executor](<../../scripts/release-executor.mjs>)。实际 source 有 shell:false 固定 argv runner、受控 copy/fsync/atomic symlink、signed maintenance/drain/backup/migration/canary/resume；未知保持维护/锁，不重放。DB改变回退要 signed restore-verifier。目标宿主 helper/systemd/DB/Caddy 仍须授权实测，本轮没有执行。

## 9. 回退：不是只换 binary/DB

~~~text
node scripts/release-controller.mjs rollback --root /var/lib/anygrok-release/staging --candidate CANDIDATE_ID --evidence /private/evidence.json
~~~

未知、partial 或 forward-only migration 一律 maintenance_required，keep_maintenance=true，execute=false，database_restore_automated=false。不凭 native .backup 换回旧 binary 后开流量，不回滚数据库抹掉外部收付事实，不换 epoch 绕原业务幂等，不重发 unknown credit/payout。

即使完整有效的 compatibility 声明 backward_compatible、old_binary_new_schema_tested=true 且有 rollback_test_ref/rollback_approved，也只输出 manual_rollback_review_required，维护仍保留；需要核查旧 binary/config、实际 schema、业务 inbox/outbox/cursor、原幂等责任、native 扣款差异与外部新收付事实，批准 forward-fix 或协调恢复后再验证。

## 10. 边界检查与验证记录

[边界脚本](<../../scripts/check-boundaries.mjs>)轻量静态扫描 apps/packages/scripts/deploy/config 及根包/env 示例：workspace import 方向、跨包相对/深层 import、前端服务依赖、adapter DB 依赖、内核表/任意原生管理路径、fork/hook、unsafe SQL、常见 literal secrets/credential URL 及本地虚拟化命令字串。tests/fixtures 的负向字符串允许。只输出路径/行/规则，不回显 secret。依赖/构建/runtime/文档树跳过；不是 AST、git history 全量 secret 扫描或网络 egress 证明。

**本轮已测**：原生 Windows Node 24.21.0，35/35 离线 release/CLI/boundary/doctor 用例通过；包含 digest mismatch、traversal、different tag、unknown migration、失败 cleanup、symlink/junction、独占锁、replay/CAS、idempotent current、dry-run 无网络无写、apply exit3、重新 hash 防篡改、边界规则和 env 不泄漏。边界扫描通过。doctor 命令完成，正确报告本机未配 native env/缺生产工具，production_ready=false；工具可用不等于生产可用。

**未测**：真实 GitHub release/签名/下载（raw asset 是否存在未知）、Linux directory fsync/权限/systemd/Caddy parser/TLS/路径穿透/公网 ingress、真实 Sub2API/PG/Redis/迁移/恢复/计费缺口关闭/支付/出款、完整生产兼容与 promote。没有本地 Linux 虚拟化补测；缺环境保持 NOT_RUN。root 全仓依赖安装/构建/类型检查由集成者另报，不在这里重复执行或宣称。
