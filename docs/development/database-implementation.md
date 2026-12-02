# 数据库实现与运行边界（ADR v0.4）

## 1. 已实现什么、没有实现什么

本包不是仅有 schema 的占位包。它提供 [公开入口](<../../packages/db/src/index.ts>)、[Store 契约](<../../packages/db/src/store.ts>)、可直接运行的 Memory/File/PostgreSQL 三种实现，以及 [Prisma 模型](<../../packages/db/prisma/schema.prisma>)和 [runtime migration](<../../packages/db/prisma/migrations/202612010001_runtime_aggregate/migration.sql>)。

**经 lead 明确批准的 v0.4 ADR：执行版以一个业务 aggregate snapshot 持久化整个 PlatformState。** API 与 worker 必须使用同一业务数据库或同一个绝对快照路径。消费原生额度仍由 Sub2API 权威执行；本包既不读写 native DB，也不会把本地事务当作跨 native/payment 的分布式事务。

[03 数据模型设计](<../technical/03-data-model-and-ledgers.md>)与 [66 表 normalized DDL](<../technical/contracts/platform-schema.sql>)仍是规范化演进设计输入，**不是已实现的 66 张 repository、不是默认迁移，不会自动执行，也没有在本机部署过**。运行版只建 anygrok_business.runtime_state；JSONB 中的 journals/outbox/operations 等是领域 aggregate 的字典，不是这些设计表的物理实现。领域金融约束当前由同一临界区内的 domain builder 执行，不得宣传为 PG 66 表约束已落地。

| Driver | 当前用途 | 并发/持久化边界 |
|---|---|---|
| MemoryStore | 单元测试、显式 demo | 进程内 FIFO mutex；不跨进程，不耐重启；禁止 production |
| FileStore | 可运行的单机开发/demo | 本地私有目录、跨进程 wx lock、原子快照；可重启；禁止 production/NFS/多主机 |
| PostgresStore | 目标 PostgreSQL 17 业务持久化路径 | Prisma 6.19.3 interactive transaction + singleton FOR UPDATE；必须先迁移；真实数据库验收尚需获准环境 |

## 2. 稳定接口和集成示例

~~~ts
import { createStore, type PlatformStore } from '@anygrok/db';
import type { PlatformState } from '@anygrok/domain';

interface Contract {
  read(): Promise<PlatformState>;
  transaction<T>(fn: (state: PlatformState) => T | Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const store: PlatformStore = await createStore({
  driver: 'file',
  seed: initialPlatformState, // domain 生成；DB 不导入其 runtime seed 工厂
  demo: true,
  filePath: absoluteRuntimeFile, // API/worker 显式传入相同的 .runtimestate 路径
});

const result = await store.transaction(state => executeLocalDomainCommand(state));
const snapshot = await store.read();
await store.close();
~~~

- 工厂返回 Promise；导出 MemoryStore constructor、FileStore.open、PostgresStore.open。
- filePath 缺省时为进程 cwd 下的 .runtime/platform.runtimestate；多进程应显式绝对路径，不能依赖不同 cwd。
- seed 仅在首次无快照/无 singleton 时使用，已有数据绝不被新 seed 覆盖；打开后文件/行被移除将拒绝普通 read/transaction，不自动 reset。
- driver 不合法、PostgreSQL 不可用、快照损坏时均 fail closed；**没有自动退回 MemoryStore/FileStore**。
- Memory/File 要求 options.demo===true、state.demo===true 且 NODE_ENV 不为 production。Postgres 配置 demo 必须与 seed/已持久状态一致，production 进程不能打开 demo 数据。
- 参数有边界：transactionTimeoutMs 默认 5s、lockTimeoutMs 默认 5s，最大 60s；File leaseMs 默认 30s，范围 100ms–60s；maxStateBytes 默认 32MiB，最高 128MiB。

### 2.1 clone / rollback / callback 纪律

所有 read 都返回独立 clone。transaction 先 clone draft，在同一个临界区执行回调，验证 JSON 后再 clone commit；返回结果也 structuredClone。保留 draft 引用、修改返回对象或 read snapshot，都不能绕过事务改持久状态。callback 抛错、非 JSON state、超时、不可 clone 的结果都会回滚。

close 等待已经排队的操作、拒绝新操作，可重复调用。相同 Store 内嵌套 read/transaction/close 会立即拒绝，而不是自锁。

**callback 只能做短时本地领域运算，不能 HTTP、支付、native 调用、文件 I/O、等待人为操作或嵌套 Store。** JS 无法沙箱化任意回调；超时只能阻止 commit、隔离后续 draft 修改，不能取消已发送网络副作用/CPU 死循环，也不能回滚闭包中的外部可变状态。API/worker 必须先在 transaction 内写 durable intent/outbox 和发送 fence，释放锁后才做远端调用，再用独立 transaction 记结果。提交 ACK 丢失不得把异常当“肯定没发”盲重试远端操作。

## 3. 精度、JSON 与秘密

[序列化实现](<../../packages/db/src/json.ts>)接受 plain JSON：null、boolean、well-formed Unicode string、不含负零的 safe integer、dense array、plain object。拒绝 undefined、getter、Symbol、Date/Decimal/Map/class、BigInt、循环引用、NaN/Infinity、unsafe integer、所有小数 number、NUL 与不完整 surrogate。金额、费率、int64 外部 ID、版本计数需要按领域契约用十进制 string；Store 不做 Number(金额)、round 或量化。版本/revision 增量用 BigInt，仅将其字符串持久化。

File envelope 独立于 state.schemaVersion：format=anygrok-runtime-state、version=1、revision 为十进制字符串、digest=sha256:hex、payload=PlatformState。稳定排序对象 key，摘要同时绑定 format/version/revision/payload。PG revision 是 BIGINT、SQL 读取 ::text，不经过 JS Number。

SHA-256 仅发现意外损坏或未重算摘要的改写，**不是 MAC/签名、防恶意管理员篡改、不可回放存档或加密**。本实现没有独立外部锚，恢复一份旧的有效快照无法仅凭 digest 检测。JSONB 不是 encrypted vault。

普通 PlatformState 只允许脱敏数据、credential/secret 引用、必要公钥/哈希；禁止 access/refresh token、provider API key、原生密码、PKCE verifier、session 明文令牌、完整收款资料。Store 不能依据任意 JSON 字段名证明“没有 secret”；入口白名单和 domain 类型/策略是安全边界。日志与 StoreError 不包含 state payload 或数据库连接 URL。查询全部是 Prisma 参数化 tagged SQL，无 SQL 拼接用户值。

## 4. FileStore：开发持久路径的真实保证

[FileStore](<../../packages/db/src/file-store.ts>)、[文件锁](<../../packages/db/src/file-lock.ts>)、[路径守卫](<../../packages/db/src/safe-files.ts>)与 [Windows ACL 守卫](<../../packages/db/src/windows-permissions.ts>)仅使用 Node/OS 原生能力，不依赖 Redis、PostgreSQL 或虚拟化。

### 4.1 根路径和权限

- 必须是私有、当前用户管理的本地运行目录，目标扩展名 .runtimestate。
- 拒绝 parent traversal、UNC/network root、node_modules、设备/保留名、ADS、NUL、symbolic link/junction/reparse alias、非普通文件、多硬链接文件、目录 root 逃逸；临时文件/lock/reaper 都限制在相同目标目录。
- POSIX 新目录 0700、新文件 0600；已有 root/file 的 owner 或 group/other 权限不合规即拒绝，不擅自 chmod 无关祖先。
- Windows 使用本机 PowerShell 的原生 SecurityIdentifier/ACL API：只对本操作新建的目录设私有继承 ACL，允许当前 SID、SYSTEM、local Administrators；打开已有 root/snapshot 时核验 ACL，不把 chmod 当 Windows 安全保证。执行策略/PowerShell 不可用或 ACL 太宽会拒绝启动。没有安装/下载任何服务。
- 每个文件操作重检祖先和 inode/regular-file 身份。已打开的私有目录由同一 OS 用户信任管理；本包不是用于对抗恶意同用户进程/管理员的 OS sandbox，也不承诺任意并发 ACL 改写无竞态。Windows ACL 在 open 时检验；不能把它当持续权限监控。

### 4.2 锁、lease、崩溃恢复

每一 read/transaction 都在本地 FIFO + 跨进程 .lock 的 wx/O_EXCL 临界区。锁正文携带 hostname、PID、随机 nonce、创建时间、lease；通过文件 mtime 心跳更新 lease，提交和释放前回读 nonce 验证所有权。

**lease 超时本身不是抢锁许可。** 只有相同 hostname、lease 已过期、process.kill(pid,0) 明确 ESRCH 证明 PID 已退出，才在额外 wx .lock.reap guard 内重读 nonce/inode、再次验死、移除原锁。活进程（即使 lease 已过期）、PID reuse、EPERM、不明主机、损坏/空锁均不盲抢。多个 reaper 由 guard 串行；普通持锁者/等待者正常释放与再创建的竞态只重新等待，不将它当作可写许可。

无法自动恢复的损坏锁或崩溃遗留 reaper guard 会 LOCK_TIMEOUT。人工恢复必须先停全部 API/worker、核实 PID/host 与路径、保留快照和锁证据，确认没有 writer 后才移走遗留锁；不要用“超过几秒就 rm lock”的运维脚本。

### 4.3 提交点

1. 持锁读取/验证旧 envelope。
2. clone + callback + clone commit/result。
3. 同目录随机 nonce .tmp 文件 wx 创建，写完整 JSON，file fsync，关闭。
4. 再验锁 nonce 与路径，rename 原子替换目标，绝不先 unlink 旧快照。
5. POSIX fsync 目录后应答。Windows Node 无可用的目录 fsync 能力，保证为 file fsync + 原子 rename；**不宣称所有 Windows/硬盘/断电场景的目录元数据绝对 durable**。

Windows AV/读者的临时共享冲突 EPERM/EACCES/EBUSY 仅有限重试 rename，旧文件始终不先删。rename 前崩溃保留旧 committed snapshot；未完成 temp 下次持锁清理，**不因其摘要有效就重放**。rename 后、ACK 前崩溃属于可能已提交；重开 read+业务幂等核实，不重复远端效果。若替换完成但 durability ACK 失败返回 COMMIT_UNCERTAIN。

## 5. PostgreSQL / Prisma：业务库单 aggregate 事务

[PostgresStore](<../../packages/db/src/postgres-store.ts>)仅引用 anygrok_business.runtime_state；无 native DB 连接、读权限探测、native schema introspection、CDC/trigger/hook 或扩展安装。

- 运行前迁移必须由获准操作者对**专用业务 PG17 库**执行；runtime 不做 DDL。
- 初始化 INSERT ON CONFLICT DO NOTHING，不覆盖已有状态。
- 每次写使用 Prisma interactive transaction，SET LOCAL 语义的 set_config lock_timeout / statement_timeout，然后 SELECT ... FOR UPDATE，callback、revision+1、digest/payload UPDATE 都在同一个 tx/client 中。
- ReadCommitted + 所有 writer 持同一 singleton row lock，给这一个 aggregate 提供串行 read-modify-write；revision WHERE 条件额外校验。读取一次完整 row 是 old/new committed snapshot，不是部分记录。
- 本地 FIFO 防同一连接对象并发过载；跨进程一致性依赖 PostgreSQL row lock，不依赖进程内 mutex。
- 不自动重放 transaction callback，不自动吞 deadlock/lock timeout；不可用/commit ACK 不明返回 sanitized DATABASE_ERROR。调用方应按持久业务键读/查证，不能把它转换为金融成功/明确未发生。
- 工厂只为 postgres driver 动态加载生成 client，因此 demo 不需要 generated code；client 输出在 packages/db/generated/client，**不把应用源文件写入 node_modules**。

### 5.1 配置与最小权限

数据库 URL 必须 PostgreSQL protocol、明确专用 DB 名，拒绝 postgres/template0/template1 系统库；schema 只能 anygrok_business。nativeDatabaseUrl 如传入，比较 hostname（loopback 规范化）+port+database，忽略账号/schema/query，拒绝同库不同凭证伪隔离。**URL 比较不能识别所有 DNS 别名/代理；root 配置仍须强制 business/native 独立库、独立凭证与权限，禁止只依赖字符串不等。** 不要求把 native DB 密码给应用来验证隔离。

迁移角色与应用角色分离。应用仅需 USAGE ON SCHEMA anygrok_business 与 SELECT/INSERT/UPDATE ON runtime_state；不授 DELETE/TRUNCATE/CREATE/native schema 权限。迁移已 REVOKE PUBLIC 的 table 权限与 schema CREATE；具体 role/GRANT 由部署者按环境审批，不硬编码生产账号。

准备好获准业务库后（下列是操作步骤，不表示本机已运行）：

~~~sh
# DATABASE_URL 在受保护环境注入，不打印、不提交。
pnpm --filter @anygrok/db validate
pnpm --filter @anygrok/db generate
pnpm --filter @anygrok/db migrate
~~~

不可用 prisma db push 覆盖自定义 CHECK。normalized DDL 中 DOMAIN、partial index、EXCLUDE、append-only、金融授权要求尚未迁移为运行版 PG 约束；上线前的规范化迁移必须另做数据转换、账务重建、冲突检查、rollback rehearsal 与权限验收。

## 6. 已运行测试与未运行验证

[测试用例](<../../packages/db/tests/store-cases.ts>)由 Node 原生 runner 与 Vitest 共用。无需依赖安装即可执行：

~~~sh
node --experimental-transform-types --import ./packages/db/tests/source-loader.mjs --test ./packages/db/tests/native-runner.mjs
~~~

Node 24.21.0 / Windows 上已经实跑 **35 tests，35 PASS，0 FAIL**，包括：同步/异步 rollback、60 concurrent memory tx、seed/read/draft/result 防逃逸、timeout 后 late mutation 隔离、nested-call 拒绝、close 排队、生产禁止、重启保留、同进程双 FileStore、三个独立 Node 进程共享 12 次 increment、tamper/version/truncation、真实已退出 child PID stale lock 恢复、活 PID expired lease 不抢、foreign/malformed lock fail closed、callback 内 process.exit(31) 后恢复旧状态、有效 temp 不重放、读者只看到有效完整原子快照、path/junction/hardlink 守卫、decimal/int64 string 无损、URL 同库隔离。

依赖安装后，2026-12-02 在相同 Windows / Node 24.21.0 环境执行 DB 局部 Vitest：**39 PASS、1 SKIP（共 40 tests）**，其中 [Store 用例](<../../packages/db/tests/store-cases.ts>)36 项全部通过，[property tests](<../../packages/db/tests/json.property.test.ts>)3 项全部通过（canonical JSON roundtrip、插入顺序无关 digest、生成的失败交易序列仅累计成功 commit）。新增 File callback timeout 回滚、迟到 callback mutation 隔离与 read 不增 storage revision 均已通过。一次无限频率裸文件 reader 导致 Win32 rename 共享拒绝的测试已修正为间隔 5ms 采样；仍检查每次观察都是摘要有效的完整旧/新 envelope，实现仍保持有限重试，而且绝不先删旧文件。

[PostgreSQL integration test](<../../packages/db/tests/postgres.integration.test.ts>)只有 ANYGROK_RUN_POSTGRES_TESTS=1 与 ANYGROK_TEST_DATABASE_URL 同时显式提供才会连接。缺少获准 PG17 业务库时显示具体 skip 原因，而非伪造 database pass。本机未发现/启用 PG/Redis 服务，本包未创建 Docker/WSL/任何虚拟化环境，未自行安装或启动服务。

已完成并保留准确边界的专项验证：

- Prisma 6.19.3 validate **exit 0**，输出 schema is valid。首次 CLI 引擎初始化较慢，诊断重试完成；使用 localhost:1 的虚构 DATABASE_URL 只供解析，未连接数据库。
- Prisma generate **exit 0**，实际生成 client v6.19.3 至包内 generated/client，输出生成用时 3.62s。
- [生成代码 import smoke](<../../packages/db/tests/prisma-import-smoke.mjs>) **exit 0**：从 source 和 dist 相对位置定位到同一 generated client；PrismaClient 可构造、RuntimeState delegate 与 runtime_state 模型映射存在，然后 $disconnect；不调用 $connect、transaction 或 SQL。
- 局部 TypeScript 5.9.3 **exit 0**；DB 局部 Vitest **39 PASS / 1 SKIP**。

~~~sh
# 以下命令均已实际完成；generate/validate 环境仅用虚构本地 URL。
pnpm exec tsc -p packages/db/tsconfig.json --noEmit --pretty false
pnpm exec vitest run packages/db/tests --maxWorkers=1 --no-file-parallelism
pnpm --filter @anygrok/db validate
pnpm --filter @anygrok/db generate
node packages/db/tests/prisma-import-smoke.mjs
~~~

migration deploy、真实 PG17 row-lock/权限/故障注入/备份恢复和真实交易目前没有执行证据。上述静态和无连接验证通过，不等于真实数据库已上线。

## 7. 上线前明确剩余工作

- 在获准 PG17 上 migrate deploy 与真实并发/lock timeout/断连/重启集成验收；资金域的幂等、唯一键、业务授权由 domain/API 完整测试。
- 单 aggregate 是正确性优先的起步实现，所有写同一锁，JSONB 每次重写，列表/审计读取也加载全部快照；**没有高吞吐、独立 append-only audit、防管理员改账或 66-table production repository 的承诺**。
- 生产数据增长、账务合规、审计独立保留、金融权限 negative tests、备份/PITR/RPO/RTO、隐私/保留规则、schema upgrade 策略需要完成，不能把默认 maxStateBytes 当容量规划。
- FileStore 不是生产替代品；开发目录受限、内容不加密，禁止真实支付/提现/供给凭证。任何 live 缺失配置不得绕过 demo-only 检查。
