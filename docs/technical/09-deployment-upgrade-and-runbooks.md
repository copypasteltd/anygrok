# 09 部署、原生内核升级与运维手册

- 版本：**draft v0.3 · 待用户评审**。本章是技术实施规范，不是已部署、升级、恢复或压测成功的报告。
- 用户约束：Sub2API 尽量保持原生，作为不直面用户的转发中台和计费中心，方便后续自动更新。
- 技术基线：Node.js 24 LTS、pnpm 10、TypeScript 5.9、NestJS 11 + Fastify 5、PostgreSQL 17、Redis 7.4 + BullMQ 5、Prisma 6、React 19 + Vite 7。它们是目标版本线，不是当前宿主已安装版本或任意补丁组合兼容的证明；精确补丁与锁文件由[技术栈与架构](<00-stack-and-architecture.md>)冻结。
- 配套：[原生集成契约](<01-native-sub2api-contracts.md>)、[数据与账本](<03-data-model-and-ledgers.md>)、[算法与 Worker](<05-business-algorithms-and-workers.md>)、[API 与 Adapter](<06-api-and-adapter-contracts.md>)、[安全观测测试](<08-security-observability-and-testing.md>)。
- 证据固定为 Wei-Shaw/sub2api 提交 f53641e53c8da5efd959595c1eac696bdc0a3a57；[源码摘录](<evidence/native-upgrade-source-excerpts.md>)和[来源清单](<evidence/native-upgrade-source-manifest.json>)保留行号、范围和字节摘要。本次未运行安装脚本、浏览器、服务、Docker、WSL 或本地虚拟化。

## 1. 原生边界与责任

### OPS-NATIVE-001：原生的严格定义

1. 使用上游发行的**未经修改的 Sub2API 二进制**，不 fork、不保留源码补丁、不重编译注入平台逻辑、不替换其内置前端。目标平台缺少发行资产时，另立可信构建决策，不能默认 Windows binary 已可用。
2. 不修改内核数据库 schema，不创建平台表、trigger、扣费 hook、私有事件回调或业务插件；平台 Prisma 不连接和管理内核表。
3. 不直接写内核数据库，也不绕过原生 API 改余额、身份、幂等、迁移记录或资源状态。
4. 仅使用核实后的原生 HTTP API、官方配置和运维通路集成。Adapter、支付/收益账本、轮询摄取、权限投影、Release Controller 全部外置于 AnyGrok。
5. 原生能力不足时停止相关功能或收窄产品范围；不能为了自动更新而伪造完整用量、估算可提现收益、绕过 paid 隔离或盲重放资金操作。

自动更新意味着“自动发现、固定候选、自动验证、经批准晋级”，不是追随 latest 立即替换生产。首次生产升级必须人工批准；后续无人值守晋级只可在用户明确批准的版本范围、门禁、窗口和恢复策略内实施。本文不创建实际定时任务。

| 平面 | 服务 | 责任与禁止 |
|---|---|---|
| 产品层 | React/Vite 官网、Dashboard、运营前端 | 只展示平台领域状态；不交付原生 UI、JWT、管理令牌或上游凭证 |
| 控制面 | NestJS BFF + Workers | 归属、订单、现金/预付责任、消费凭证镜像、收益/周结/提现；不再次扣模型消费余额 |
| 数据面 | Caddy → 原生 Sub2API | TLS/白名单；Sub2API 执行鉴权、调度、转发和运行时消费扣款 |
| 计费中心 | 原生 Sub2API DB/逻辑 | 执行余额及扣费；不能假定扣款和 usage_log 原子可见 |
| 发布控制 | 外置 Release Controller | 固定制品、契约回归、维护、备份、重启和发布审计；不改内核 |
| 资金事实 | 渠道 + AnyGrok 不可变账本 | 外部已收已付事实不得因恢复快照而消失；unknown 不解冻重付 |

## 2. 环境与网络拓扑

### 2.1 Windows 开发

- 使用宿主原生 Node/pnpm、前端构建、BFF/Worker、单元/契约 mock 测试；数据库/Redis使用获准原生服务或托管测试实例。
- 禁止为 Linux、Redis、systemd 兼容而运行本地 Docker Desktop、WSL、Hyper-V 等虚拟化。
- 本次[README 原生部署证据](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/README_CN.md#L269-L339>)针对 Linux amd64/arm64、PG15+、Redis7+和systemd。源码存在 sub2api.exe 解包分支，不证明已发布 Windows 资产或原生自更新可用。
- 真内核集成、迁移、升级在**另行授权的 Linux 宿主测试机**或获准托管环境完成；缺环境记 NOT_RUN/BLOCKED，继续 mock，不以模拟通过代替生产兼容。

### 2.2 首版生产目标

建议 Linux 原生进程 + systemd + 私网 PostgreSQL17/Redis7.4。首版每个计费数据域一个生产内核 writer，未证明混合版本兼容前不同时运行 old/new。业务与内核分进程、库、服务身份和部署单元。

~~~text
用户浏览器 → www/app.anygrok.example → AnyGrok 静态站和 BFF
消费者应用 → api.anygrok.example → Caddy 精确模型白名单 → 私有 Sub2API
BFF/Workers → 私网受限身份 → 原生管理/用户 API
运维 → VPN/SSH隧道+MFA → 原生 UI/setup/auth/admin

AnyGrok PostgreSQL（业务） ≠ Sub2API PostgreSQL（计费）
AnyGrok Redis（BullMQ/缓存） ≠ 内核 Redis（会话/限流/调度）
Release Controller → 固定制品 + 精确 systemd 单元切换
~~~

域名、路径和端口只是设计示例。跨宿主时，loopback替换为限定私网地址和TLS/mTLS；不能将loopback HTTP例子当公网部署。

| 来源 | 允许 | 禁止 |
|---|---|---|
| 公网浏览器 | AnyGrok 官网/控制台/BFF | 原生 setup/auth/user/keys/admin/UI/更新/内部health |
| 公网模型客户 | 通过验收的精确模型方法+路径 | /api/v1/*、原生 /、任意新增模型/媒体路径 |
| 普通BFF身份 | 只调用平台领域服务；不持有通用高权内核身份 | 通用内核代理、系统update/rollback/restart、直接DB写 |
| Provision/Grok专用高权Worker | 仅已持久化单任务对应的原生建户/Grok路径，经命令白名单执行 | 同一身份不能借给普通BFF/读服务；不能透传用户任意path/body |
| 摄取Worker | 必要用量/余额/状态只读API | 写余额、发款、凭证导出、升级 |
| 加额度Worker | 已批准原操作加额度与必要查询 | set掩平余额、历史unknown换键重发、系统升级 |
| 发布控制器 | 允许制品源、release目录和精确systemd动作 | 用户Key、业务发款身份、通用root shell |
| 应急运维 | 受控内网原生运维 | 未审核公网暴露或将超级权限借给BFF |

### 2.3 原生权限能力不均等：拆分凭证域

本次原生细粒度scope catalog未证明存在users.create/update/Grok全部动作scope，不能写“每个集成动作都可使用独立最小scope”。以[原生契约](<01-native-sub2api-contracts.md>)锁定目录为准：读usage/users和余额写可拆受限身份；建户/Grok可能需要原生full_access或legacy admin这类高权身份。full_access也不等于可代任意用户建Key或管理admin key。

实施上至少拆：只读、余额写、Provision高权、Grok高权、原生user-delegated JWT五类凭证域。后两种高权任务只能由独立Worker单元持有，通过网络egress allowlist、原生路径/方法/body schema白名单、单任务claim/CAS、业务对象归属校验、受审计service principal、限频和完整审计补偿。无法在原生scope中排除system-update时，必须由独立内部代理/网络策略阻断该Worker访问system/凭证导出/其他非任务路径；不能只在代码注释中说“不用”。

普通BFF、只读摄取和加额度Worker不得持有这些高权凭证。高权Worker不暴露公网接口，不提供通用代理，不接受用户指定upstream URL/任意内核ID；所有任务由平台数据库里的已授权领域意图生成。凭证名只表达平台用途，不能冒充原生不存在的scope。

### OPS-NATIVE-002：不直面用户不等于关用户JWT

Key管理若依赖原生登录/JWT，就必须保持普通user登录、refresh和Key路由所需模式开放。不能为了隐藏UI开启会阻断它们的 backend-mode guard。具体开关、持久配置键与运行行为以[原生契约](<01-native-sub2api-contracts.md>)为准，本章不杜撰YAML/环境变量。

隐藏内核靠**公网默认拒绝、私网认证、BFF字段投影**，不是破坏服务端原生用户会话。原生JWT只保存在服务端，不发AnyGrok浏览器。

## 3. Caddy 公开入口

公网 API 域名默认拒绝。原生 /api/v1、setup、静态站、登录注册和管理全部不公开。只为已测模型协议登记精确路径和方法，新版新增路由不会自动公开。

以下为单文本协议评审示意，不是已部署配置；真实Caddy版本、模型与身份契约通过后才采用：

~~~caddyfile
api.anygrok.example {
    @approved_inference {
        method POST
        path /v1/responses
    }
    handle @approved_inference {
        reverse_proxy 127.0.0.1:8080 {
            header_up X-Real-IP {remote_host}
            header_up X-Forwarded-For {remote_host}
            flush_interval -1
        }
    }
    handle {
        respond 404
    }
}
~~~

- 路径只是候选；[原生契约矩阵](<01-native-sub2api-contracts.md>)未确认该账号/模型支持则不开放。models、Chat Completions、工具、媒体逐项批准，不能用 /v1/* 兜底。
- 原生API Key仍由客户提供并由内核验证，边缘不生成消费身份，不用共享admin Key代表所有客户。Authorization不进入访问日志。
- 反代不自动重试已可能产生模型效果的请求，不因超时复制推理；SSE不整响应缓存/缓冲，头部、请求体、空闲、连接与整流生命周期分别治理。
- 示例为直连Caddy。如有CDN，按精确受信CIDR和解析后的client_ip重写，阻断源站直连；不能照搬remote_host把CDN出口当客户IP。
- 内核 security.trust_forwarded_ip_for_api_key_acl=false；server.trusted_proxies只列实际直接代理，不信任用户传入X-Forwarded-For。原生[Edge安全说明](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/deploy/EDGE_SECURITY.md#L126-L163>)揭示旧版raw-header takeover风险。
- Caddy core没有通用限流器。分布式速率/DDoS需已批准CDN/WAF、受审模块或宿主网络策略，不能声称一个Caddyfile全覆盖。
- 编码路径、重复斜杠、尾斜杠、大小写、方法覆盖要反向测试，不能穿透到原生admin/setup。

## 4. 配置、目录和权限

~~~text
/opt/anygrok/releases/<app-release-id>/       # 平台只读制品
/opt/sub2api/releases/<kernel-digest>/        # 未修改原生制品
/opt/sub2api/current                         # 发布控制管理指向
/etc/anygrok/                               # 平台配置/secret引用
/etc/sub2api/config.yaml                    # 原生配置，独立版本
/var/lib/anygrok/                            # 平台运行文件
/var/lib/sub2api/                            # 原生DATA_DIR/本地状态
/var/backups/anygrok/<backup-set-id>/         # 加密备份索引，非唯一副本
~~~

目录是目标方案，不代表已经创建。备份须独立故障域、审计和恢复测试；下载staging不混业务数据。

| 配置域 | 约束 |
|---|---|
| 平台配置 | 独立schema验证；VITE公开变量不放secret |
| 内核配置 | [原生读取](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/config/config.go#L1919-L1930>)和[路径优先级](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/config/config.go#L2117-L2135>)支持CONFIG_FILE/DATA_DIR及环境映射；每次升级复查，不假设任意YAML键都能靠env覆盖 |
| 原生DB设置 | 仅通过批准管理API/内网控制台修改；有效DB设置可能优先于文件，升级前后比较允许的有效投影，不直接改表 |
| JWT/TOTP | 独立secret域和备份；[JWT bootstrap](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/security_secret_bootstrap.go#L27-L57>)可能优先持久值，不能只改env就宣称轮换 |
| 支付/业务加密 | secret manager或获准加密注入；不在Git、清单、日志、普通QA和CSV写明文 |
| 定价/分组倍率 | 远端价可能独立于binary刷新，记录实际价版本/摘要；pin binary不等于价格固定 |

### OPS-NATIVE-003：启动强制检查

1. RUN_MODE为标准计费模式，禁止SIMPLE。原生main明确SIMPLE关闭billing/quota checks。
2. 内核只监听loopback/限定私网，默认0.0.0.0不是安全默认，公网不开放8080。
3. 原生幂等强制策略经测试后配置；示例idempotency.observe_only默认true、default TTL86400秒。只对接入保护的接口生效，TTL不是永久资金唯一性。
4. backend-mode状态允许服务端所需user JWT通路；不透出JWT。
5. Grok password auth关闭，不收密码/Cookie，不装私有业务插件/hook。
6. 实测日志/上游错误摘要/访问日志secret canary；info和“摘要”不保证脱敏。
7. usage清理与聚合保留须覆盖摄取/对账落后窗口，归档后才清理；示例90天不是财务法定保留期。
8. 原生DB/Redis账号、库和ACL与平台隔离；Prisma只迁移业务DB。

### 4.1 systemd

- API、Worker、Sub2API、Release Controller分身份/单元，普通服务不root、不共享目录写权。
- 内核只读release，写DATA_DIR/受控日志；controller才可切制品并重启精确单元。
- 采用外部controller后，原生in-place updater不作为正常入口，BFF无system update/rollback/restart权；避免两个更新器竞争。
- 官方systemd模板给/opt/sub2api写权限以支持自身更新；本方案收窄它，保持原生binary不变。不能同时要求只读release又依赖原生进程自写成功。
- Restart=always支持Linux exit触发重启；维护使用systemd明确stop，不是kill后假定已停止。
- [restart helper](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/sysutil/restart.go#L11-L38>)仅明确Linux+systemd。非LinuxHTTP成功不证明进程重启。
- main的SIGTERM HTTP Shutdown只给5秒。TimeoutStopSec更长不代表长SSE完整排空；须先边缘停新流、等待在途再stop。

## 5. 原生更新事实与限制

| 锁定证据 | 原生行为 | 平台决策 |
|---|---|---|
| [README U01](<evidence/native-upgrade-source-excerpts.md>) | 管理台可检查下载更新并声明回滚 | 仅私网运维查询/应急，不用户可见 |
| [安装脚本版本逻辑](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/deploy/install.sh#L531-L650>) | 默认upgrade取latest；install_version支持指定tag并验证release存在。下载尝试SHA比对，checksum获取失败仅warning，不是严格必验 | 不说官方脚本完全无验证；但它没有平台契约/排空/跨库恢复门禁，生产采用固定已验制品控制器 |
| [UpdateService](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/update_service.go#L163-L175>) | PerformUpdate再次强制检查latest，不接受已测candidate digest | controller安装已测固定制品；不能测A后装B |
| [checksum分支](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/update_service.go#L181-L241>) | 域名allowlist，有checksums.txt才验SHA | 平台额外要求固定可验证制品摘要，缺少身份依据则阻断 |
| [替换与Rollback](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/update_service.go#L254-L304>) | 同目录rename、保留一个.backup，rollback恢复binary | 不恢复DB、Redis、平台账本/cursor或外部收付 |
| [handler context](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/system_handler.go#L26-L44>) | 更新/指定回退脱离HTTP取消，最多15分钟运行 | 客户端断线保持result_unknown，不盲重复更新 |
| [handler结果](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/system_handler.go#L88-L134>) | 成功返回need_restart | 替换文件不等于新版运行/业务验证通过 |
| [InitEnt](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/ent.go#L133-L156>) | 启动自动应用SQL迁移，context10分钟 | 新进程不是只读探针，不能直接连生产DB预试 |
| [runner锁](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/migrations_runner.go#L141-L168>) | advisory lock串行迁移、filename/checksum验证 | 仍只允许一个晋级writer，锁不是跨版本兼容协议 |
| [notx](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/migrations_runner.go#L229-L283>) | 普通逐文件事务，notx逐语句非事务 | 整次升级非全局事务；失败可保留已提交/部分效果 |

GitHub API tree/release本次403，未核验“当前最新release号、资产或签名”。不声称latest已可部署。

### 5.1 SHA不是发布者签名

本地SHA可锚定收到字节；binary和checksum同源被篡改时，校验一致不证明真实性。控制器限制仓库/发布者/渠道，记录tag→commit、精确asset URL/名称/OS/arch/size、archive/binary SHA和获取时间；测试后资产变化必须重新验证。若官方提供可验证签名/attestation，验证可信链；本次没证实存在，不捏造“官方签名通过”。缺签名需明确风险及批准策略，不把官方SHA叫签名。

## 6. 外部 Release Controller

它是AnyGrok运维代码，不是内核hook，不把宿主权限给普通BFF。仅设计自动发现；实际定时调度与无人值守发布另获批准。

### 6.1 记录结构（合成示例）

~~~json
{
  "release_id": "rel_fixture_001",
  "component": "sub2api",
  "source_repo": "Wei-Shaw/sub2api",
  "candidate_tag": "approved_tag_fixture",
  "candidate_commit": "fixed_commit_fixture",
  "os_arch": "linux_amd64_fixture",
  "archive_sha256": "verified_archive_digest_fixture",
  "binary_sha256": "verified_binary_digest_fixture",
  "native_config_hash": "redacted_config_digest_fixture",
  "adapter_contract_version": "native_contract_fixture_v1",
  "migration_plan_ref": "migration_review_fixture",
  "backup_set_id": "backup_fixture_001",
  "gateway_instance_id": "gateway_fixture",
  "gateway_epoch": "data_epoch_fixture",
  "approval_id": null,
  "state": "candidate_verified",
  "production_promoted": false
}
~~~

fixture摘要不是合法SHA，样例不是可执行配置。生产严格验证40位commit/64位SHA、制品身份与批准；缺字段不自动填0或latest。

### 6.2 升级状态机

| 当前→目标 | 守卫/动作 | 失败/未知 |
|---|---|---|
| idle→discovered | 只读取得候选元数据 | 源失败用带时间缓存，不判已最新 |
| discovered→candidate_verified | 隔离staging下载，固定identity/digest | 不符quarantined |
| candidate_verified→preflight_passed | 独立Linux环境迁移、契约、安全、账务、恢复演练全过 | blocked，生产旧版不变 |
| preflight_passed→approved | 人类批准或明确获批policy匹配精确candidate | 未批不晋级 |
| approved→quiescing | release lease/CAS；关闭新调用/开户/Key变更/授权/付款订单/出款发送 | 关停失败不继续 |
| quiescing→drained | 请求/发送/异步计费/摄取达到已证排空条件；unknown责任安全持有 | 超时不假成功，不能杀完当已结算 |
| drained→backed_up | 一致备份集校验、恢复路径可用，记录责任/水位 | 无备份不换binary |
| backed_up→migrating | 停旧writer，切固定binary，单进程启动原生迁移 | 不双开迁移，不改checksum跳过 |
| migrating→canary_readonly | 迁移成功、版本/config/健康正确，公开入口仍关 | 失败隔离，判断forward-fix/恢复 |
| canary_readonly→promoted | 无副作用读契约、快照/账务核对及批准有效 | 无证据不放量 |
| promoted→observing→completed | 有限恢复、批准观察指标通过，归档证据 | 异常关新调用/收益释放 |
| 任一可能副作用→result_unknown | 响应丢失/主机失联/API超时 | 查原release/进程/hash/DB，不并行发第二升级 |
| migrating及之后→rollback_review | DB兼容/外部事实有批准恢复计划 | 不仅凭.backup决定恢复DB |

不能用“没有HTTP连接/队列长度为0”单独证明drained。原生计费dedup和余额可原子，但usage日志随后best-effort；升级需核验账务与日志完整性差异，必要保持收益冻结。没有可证明排空/计量完整性时，记录保守窗口与对账case，不能凭猜测放行商业结算。

### 6.3 隔离候选验证

1. 合成/充分脱敏数据；备份副本需另授权加密搬运，不能克隆可用真实refresh token/支付secret。
2. 候选不得连生产DB/Redis/真实上游/支付/出款，默认egress deny；启动可能迁移、seed、token刷新和后台任务，不是被动动作。
3. 不同真实请求不双发old/new做影子；用fixture、mock upstream或独立获准测试资源。
4. 回归用户登录/refresh/Key、user/account状态、OAuth会话、额度幂等/TTL、usage分页/费用/ID、扣费与usage缺口、负余额/inflight fail-open、代理信任、secret/config持久、迁移恢复。
5. 缺字段、费用语义变更、改权、数值精度、ID重用、新fallback让契约失败，不宽松解析接受。
6. health200只证明可响应；还核验hash、启动日志、schema版本、有效配置和核心契约。

## 7. 维护屏障与备份

### OPS-NATIVE-004：排空顺序

1. 发布维护，停止新模型调用、付款订单、提现提交/发送、授权、开户/Key变更；只读投影/工单按策略继续。
2. **继续可靠接收并持久化回调**，或外部可靠入口排队；不能丢通知或未入库就回成功。渠道仍可能在维护时完成收付。
3. Worker停领新副作用任务，已发送原操作完成/查询。credit/payout unknown保留原ID与占款，不为清队列换键/标失败。
4. 等待在途SSE；超界仅按公示政策受控结束，记录部分输出与待核实，不自动重放。
5. 记录内核运行余额、原生扣费/账务可用投影、usage、差异、平台inbox/outbox/cursor与重叠窗。usage可能晚到/缺失，不能强行把usage sum当全部真实扣费。
6. 相关收益释放/周结发布冻结；unknown和缺口先核实或持有可追溯责任继续hold，不置零。
7. 明确stop旧内核并确认无第二writer，备份才切换。5秒SIGTERM Shutdown不能替代第4步。

| 备份域 | 包含 | 校验 |
|---|---|---|
| 原生DB | user/Key、余额冻结、扣费/幂等、usage、资源/凭证、settings、安全secret、migration记录等完整一致快照 | 原生DB工具或托管恢复，密钥/schema匹配，不删幂等减体积 |
| 业务DB | 订单、账本、credit/payout责任、归属/规则、inbox/outbox/cursor、epoch、release状态 | 可重建余额，外部责任可追原单 |
| secret/config | 加密版本、有效配置、商户环境、binary/adapter引用 | 不生成新secret误作恢复，不把解密密钥与密文同权公开 |
| Redis/队列 | 区分可重建cache与有责任作业/会话/锁 | 由DB outbox恢复任务，unknown资金不重放 |
| 外部证据 | 渠道收付流水、原生扣款差异、回调收据/核实位置 | DB时间点不是外部世界，恢复后逐原单追认 |

备份集有统一backup_set_id、各库时间/LSN或snapshot ID、digest、加密/config/binary版本、restore演练引用和独立故障域副本。两个独立在线快照不天然原子，通过维护屏障/责任快照/外部事实弥合。

## 8. 迁移、只读 canary 与回退

### 8.1 正向迁移

原生InitEnt启动迁移；advisory lock只串行，不证明混版本兼容。只开一个candidate生产writer。普通迁移逐文件事务，notx逐语句执行；超时/取消/退出不证明DB旧态。不得改schema_migrations checksum、删记录或索引绕过；DBA只读诊断，修复按上游公开方案及批准操作。平台迁移不进入原生目录。

候选兼容分级：binary-only-compatible、backward-compatible-schema、forward-only-or-unknown；无测试按unknown。

### 8.2 Canary 的准确含义

本章canary是**迁移后公开入口仍关的无副作用检查**，不是启动前的只读模式。新进程可能已经迁移/seed/启动后台任务，预试只能在隔离环境。核验当前binary/config、映射、余额/history、权限投影与缺口未被吞；读API也要核查不会触发真实probe/refresh等副作用，不对未授权资源运行健康推理。

### OPS-NATIVE-005：恢复决策表

| 事实 | 允许 | 禁止 |
|---|---|---|
| 已换binary但确认未启动/未触DB | 恢复已留旧binary/config并核hash | 未知进程当没迁移 |
| 已迁移且已证明旧binary兼容新schema | 审批binary回退，DB责任链保留 | semver小版本猜兼容 |
| 不兼容/部分迁移/未知 | 维护，优先forward-fix；必要协调恢复 | 仅.backup回退后放流量 |
| 新版有新收付/扣款/收益事实 | 对账保留外部事实，向前修复/补偿 | 旧快照抹掉已付又发款 |
| 内核DB回退但平台较新 | 全链关闭，恢复case，协调镜像/cursor与原单 | 旧平台cursor继续、set掩平 |
| 平台DB恢复但渠道/内核较新 | 原单查询补回事件与幂等责任，unknown hold | 旧outbox盲重放收付/加款 |

gateway_epoch仅在DB重建/分叉恢复/ID可能重用时由恢复流程创建；正常binary升级/重启保持instance/epoch。旧映射与账保留。**换epoch不是绕旧业务幂等的办法**；原credit/payout先有安全归属/终局或hold，不将未知责任当全新业务。

## 9. Runbooks

### RB-01 首次部署

前置：宿主/网络/经营范围批准、固定版本和兼容矩阵、独立DB/Redis、备份恢复。步骤：固定原生制品验身份/digest → 最小身份目录 → 标准计费/私网/secret/幂等 → 内网setup → 安全备份生成状态 → BFF契约 → Caddy白名单/源站阻断 → 合成/获准验证 → 批准有限放量。退出证据含公网禁止原生UI/admin、服务端JWT可用、无secret进入前端、当前hash/schema/config/restore记录。无Linux实测不关闭门禁。

### RB-02 常规升级

前置candidate已测试+批准+备份、无第二更新器。第6.2顺序：维护 → 排空/责任快照 → 备份 → 停旧writer → 同hash原生binary → 单实例迁移 → canary/对账 → 有限恢复 → 观察归档。失败保留最后证实状态，未过不开放，锁过期不授权第二controller。

### RB-03 原生 update API 超时

应急使用原生update/rollback后，detached context可能仍运行15分钟。保持维护和原operation，查binary hash/.backup、PID实际版本、原生锁/回执，确认是否需restart。禁止重复点击/新key/并行controller。不能判断result_unknown/manual_hold交运维。

### RB-04 迁移/启动失败

公开入口保持关闭；取脱敏日志、candidate、last migration、DB实际schema/锁/错误，识别已提交和notx效果。不要改checksum/删migration行/反复重启。按兼容分级forward-fix或协调恢复；完成重跑契约与对账，不只health。

### RB-05 用量摄取落后或扣费不一致

冻结相关收益/周结；保留已知扣款与缺口。用原生只读API全页重叠回补/稳定ID去重，不改内核表、不缺日志当零、不从余额差伪造单请求token或账号归因。核实晚到/永久缺失/异步失败。不能归因不自动结算；收窄/停供给池，客户争议保留。

### RB-06 充值加额度 unknown

停盲重试，查同一原操作权威证据，余额差不能证明。超过原生TTL/coordinator不可用不回放历史key；已实收仍保留预付责任和case。无证据不二次加款、set或直接退款；只有证明没生效且旧请求不会再执行，按原责任链恢复。

### RB-07 提现 unknown

保留占款，查同一merchant reference/transaction，不另发新款。成功一次核销、确定终局失败一次释放、未知继续hold和通知财务。升级/恢复不解除外部已付事实。

### RB-08 授权失效或额外现金风险

原生API停调度/确认cache；在途未收敛显示停止中，不假撤销。included/paid无法证明隔离立即排除，不免责声明继续。凭证不传客服，正式授权恢复，不收密码/Cookie。

### RB-09 凭证泄露/管理面公网暴露

关入口、撤销受影响身份/Key、停止未知风险、保留审计；正式轮换并验证旧secret失效。持久JWT不能只改env。查build/日志/备份/工单/上游历史和导出，按范围通知合规，不公开secret作为证据。

### RB-10 备份恢复/灾难演练

先断真实egress防副本自动调用/刷新/发款，在独立获准宿主恢复制品/config/secret及两库责任快照；核对渠道新事实、扣费/usage缺口、cursor/epoch/幂等；按原单补回、unknown hold；验证撤销资源不复活、不多加扣分付、权限正确再申请生产切换。RPO/RTO是演练量测，不凭计划数承诺。

## 10. 角色、观测与验收

| 角色 | 权限 | 分离 |
|---|---|---|
| Discoverer | 只读release/下载staging | 无生产systemd/DB/付款 |
| Contract Runner | 隔离fixture/mock环境 | egress deny，无生产secret |
| Approver | 审candidate/兼容/备份/风险 | 不能手写通过豁免失败 |
| Executor | 精确release目录/单元动作 | 参数allowlist，无通用root shell |
| 财务控制 | 维护门禁、原单核验/对账 | 不改schema或任意set |
| 应急运维 | 受限私网维护 | 原因/双人复核/审计/事后对账 |

必须观测：app/kernel/adapter/config/pricing版本、release状态；在途SSE/请求、摄取延迟/覆盖缺口、实际余额与已摄取扣费差；credit/payout unknown龄期、inbox/outbox、收益hold；迁移锁/启动失败、DB/Redis/磁盘/备份；公网管理面暴露、错误SIMPLE/backend-mode、secret canary。缺原生指标标unavailable，不加hook补、不用0伪装。

| 验收ID | 证明事项 | 缺证据 |
|---|---|---|
| UPG-01 | 原生binary不改，测试/安装同digest | 阻断 |
| UPG-02 | 精确模型allowlist，UI/setup/auth/admin不可公网达 | 关入口 |
| UPG-03 | user登录/refresh/Key与有效模式一致 | 关受影响Key管理 |
| UPG-04 | 标准计费、余额/usage/幂等TTL语义已测 | 停加款/收益自动化 |
| UPG-05 | 扣款与best-effort usage缺口可对账/hold，不伪造完整流水 | 不放行结算 |
| UPG-06 | 负余额/inflight fail-open已测，产品风险约束真实 | 收窄/停止，不称硬防超扣 |
| UPG-07 | 两库/cursor/epoch/外部资金协调恢复通过 | 不迁移生产 |
| UPG-08 | 普通/notx迁移、失败恢复、旧binary兼容分级 | 按unknown维护 |
| UPG-09 | 旧writer停止，无第二更新器 | 不双开 |
| UPG-10 | pause/revoke、paid隔离、隐私授权未退化 | 停供给 |
| UPG-11 | 无真实双发、不多加/扣/付，unknown升级不释放 | 不放量放款 |
| UPG-12 | secret、价格、mode、代理信任有效值差异审核 | 保持维护修复 |

关联IR-002/003/008/009/010/011/012、NFR-REL-001~005、NFR-OPS-001~004、TC-008/009/010/015/016/018/020/022/024/027/028/029/030/035/036/046。全部为计划，NOT_RUN。

## 11. 完成条件

先实现controller状态机/fixture，默认只到candidate/preflight，生产晋级要批准。原生变化仅改外置Adapter/契约，不改内核；无法兼容则停已验版本或收窄功能。计量证据、资金恢复、隔离和升级兼容均实测后，才可称“该版本在该范围可自动更新”，不能由README更新按钮外推无人值守安全。
