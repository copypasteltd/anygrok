# First repair batch — independent service review

## 结论与状态

- 有界只读复核：**2 个具体问题（P1 × 1，P2 × 1）**；没有扩展 whole65audit。
- 观察窗口：2026-12-03 03:09–03:16 Asia/Taipei。以下证据是本轮**修前读到的源码**；root 正在并发修复，不能当成修后认证。
- root 已接收两项，告知 R1 已去除 legacy fallback，并将补 active 普通 session negative；R2 将补完整 canonical equality early return 和 fake-Prisma boundary tests。**本代理未复验这些修复/测试。**
- 不修改源/测试；唯一新增本报告及[机器可读报告](<service-review.json>)。未执行目标代码/测试/DB/网络/构建/虚拟化/安装，未启动后台任务，结束前 job_list 为空。

## R1 — P1：非 null 普通 session 绕过新 weekly service publication replay

### 修前路径

1. [Prepared HTTP port:16–18](<../../../packages/db/src/prepared-unit-port.ts#L16-L18>) 将 typed proposal 提交成 `session_command`。
2. [Verifier HTTP route:77](<../../../packages/db/src/normalized-verifier-service.ts#L77>) 把 `settlement_publish` 列为免 sessionProof 的 service kind；[replay:28–31](<../../../packages/db/src/normalized-verifier-service.ts#L28-L31>) 不对该 kind 做 session admission，非 null 时只要求 session/user 活跃。
3. [修前 dispatcher:68](<../../../packages/db/src/normalized-verifier-service.ts#L68>) 仅 `actorSessionId === null` 调 weekly hook，非 null 直接 `publishSettlement`，未要求普通 session 具有 publish 权限或 original operation input。
4. [Legacy publish:63–71](<../../../packages/domain/src/settlement-service.ts#L63-L71>) 校验 validating batch、manifest、aggregate 审批/coverage，但审批调用未传 `requiredPermission`。[assertApprovalRecords:25–26](<../../../packages/domain/src/evidence-registry.ts#L25-L26>) 只在显式传该字段时重查 reviewer 权限。
5. 新[publication guard:83–94](<../../../packages/domain/src/weekly-transitions.ts#L83-L94>) 则要求 original queued/not-sent operation、exact manifest/watermark、当前 reviewer permission 和 scoped coverage；[weekly replay:56–59](<../../../packages/db/src/weekly-replay.ts#L56-L59>) 再验证当前时钟和 independent publication sources。
6. [Prepared validation:48–49](<../../../packages/db/src/normalized-unit.ts#L48-L49>) 不补调 weekly hook；[financial source validation:57–58](<../../../packages/db/src/normalized-source-validation.ts#L57-L58>) 的 settlement journal 分支也不补 original publication operation 或 reviewer 权限。

### 最小条件与后果

- 调用者持有 verifier service bearer：**不是公开匿名漏洞**。
- authoritative before 已有真实 validating/unpublished batch；原 aggregate 审批以及外部 coverage/source facts 都真实且当前有效。
- 原 reviewer 仍 active，但 publish 权限已撤销；另有任意普通 active app session，服务调用者知道其 ID。
- 以非 null 普通 session 提交 `settlement_publish`，after/unit 按真实 legacy transition 推导。新 null-session hook 会因权限拒绝，修前 fallback 却可关闭 batch，可能完成原结算 transfer，但不声称能造外部事实、无凭据造款或直接生成 payout。

全局 after digest/rebuild 没失效；问题是可选择较弱的真实 replay 分支，不是任意 after forgery。

### 最小修复和回归

- service `settlement_publish` 一律调用 weekly replay，其严格拒绝非 null session；真实 human review 经已有 `engine` API 创建 original publication operation。
- 若保留 legacy command，需另设受签名/admission 保护边界，并补同等 current permission、original operation、source 校验，不能靠是否非 null 选择权限强度。
- actual dispatcher negative：真实 validating batch、普通 active app session、无 sessionProof、原 reviewer 权限撤销；不得关闭 batch 或完成 operation。
- 现有[测试:122–130](<../../../apps/worker/src/local-task-runtime.test.ts#L122-L130>) 的 fallback negative/dispatcher positive 都是 null-session，未覆盖此变体。
- **root 告知已移除 fallback、补回归；本代理未复验。**

## R2 — P2：完整无变化 scanner tick 仍写全局 revision，干扰真实 writer

### 修前路径

1. [Worker main:22–26](<../../../apps/worker/src/main.ts#L22-L26>) read profile 每秒 tick；[scanner:41–46](<../../../apps/worker/src/usage-scanner.ts#L41-L46>) 每次先开 `usage_scan_start` store transaction。
2. [Start:75–77](<../../../packages/domain/src/usage-scan-transitions.ts#L75-L77>) 复用 active run 或 complete run 尚处 minInterval 时返回原 run/undefined，不改 state；[claim:96–102](<../../../packages/domain/src/usage-scan-transitions.ts#L96-L102>) 活跃 lease/retry 时也无变更。
3. [Production store:225–252](<../../../packages/db/src/postgres-store.ts#L225-L252>) 无 full before/after equality early return：空 unit 仅跳 prepare（228），[applyPreparedUnitRoot:57–58](<../../../packages/db/src/normalized-unit.ts#L57-L58>) 返回，但随后仍 nextRevision（244）并无条件 UPDATE（249–252）。
4. SerialQueue 只保护单进程；另一个 store 的[最终 commit:233–235](<../../../packages/db/src/postgres-store.ts#L233-L235>) 会拒绝 revision/digest 变化且不重跑 callback。

### 最小条件与后果

正常 read worker 已有 complete scan，下一 tick 尚未到 minInterval，该 transaction before/draft 完全相同。另一个进程真实 writer 已读取 revision R 并完成独立 verifier 准备；若无工作 scanner 先提交成 R+1，真实 writer 在最终锁检查失败 `NORMALIZED_UNIT_CONCURRENT_REVISION_CHANGED`。

**确定事实是无变化仍写 revision**；并发拒绝是源码可构造 interleaving，不冒充本轮实跑 PostgreSQL 或已测生产吞吐。这不是以“PG NOT RUN”推断漏洞。

### 最小修复和回归

- callback 成功后，完整 `canonicalJson(previous.payload) === canonicalJson(draft)` 才直接 `detachResult(result)` 返回，不 prepare/apply/UPDATE。
- **不能用 unit.changes/supplemental 为空代替完整 equality**：真实业务变化即便未映射也不是 no-op，不能悄悄丢弃或绕原提交保护。
- fake Prisma 注入真实 production store boundary：完整无变更不增加 UPDATE/revision，真实变化仍走原 guard/prepare/commit；无需 DB 才能验证该控制流。
- [Scanner test store:26–34](<../../../apps/worker/src/usage-scanner-authoritative.test.ts#L26-L34>) 自身无 normalized change 仍增内存 revision，未验证真实 PostgresStore no-op skip；[weekly held test:116–117](<../../../apps/worker/src/local-task-runtime.test.ts#L116-L117>) 只验证 planner 不重复安排 held command。
- **root 已接收 full canonical equality early return 与 fake-Prisma 回归；本代理未复验。**

## 覆盖与限制

- Provisioning：阅读实际 request/claim/receipt/hold、independent policy/approval/readback helper、20-test 新 suite 与 fixture 调用。frozen intent namespace、UUID credential、operation_id/readback、send fence/password ref、zero balance/group scope/current independent source 均有明确约束；未把 aggregate verified 当权威。
- Usage：阅读 domain start/claim/apply/fail、raw receipt parser/replay、source-only mapper、DB source protocol、固定 HTTPS GET adapter、worker config/read runtime、verifier CLI composition。fresh clock callback 与 independent GET 前后 live lease 双查存在；raw bytes/hash/query/namespace 绑定，日志仍 held，不产生 debit authority。
- Weekly：阅读 schedule/service user/explicit grant/period/coverage/mapping/publication original-op、current-time/source replay、one-command local runtime，以及 main/service 实际 caller。R1 是具体弱分支，并非 weekly 主路径可任意 forge after。
- Closed starters：缺 source、failed probe、policy namespace 不匹配有关闭代码及现有测试依据，不声称部署 readiness。
- 没有重跑 root tsc、20/50/38 scope suites 或 full regression；委派上下文中的既有结果不冒充本代理实测。
- 未执行 migration/SQL/native service/network/browser/Docker/WSL/install/build/dist/full tests；无 jobs 待 collect。未将 PG 未验、未部署、未持有外部 source facts 当 finding。
- root 并发修后的 diff/测试/最终交付由 root 负责。本报告停在两条修前问题，不继续第三条调查。
