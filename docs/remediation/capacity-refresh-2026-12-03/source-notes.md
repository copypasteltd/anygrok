# Independent native supply refresh source / 独立原生供给刷新来源

## English

The new worker source is read-only. Its constructor requires `binding`, `readSnapshot`, `lookupEvidence`, `client`, `now`, and explicit `maxSnapshotAgeMs` (1,000–600,000 ms). It exposes `preflight(kinds?)`, `observe(command, at)` returning `{facts, capacityPayload, sourceRef, rawFacts}`, and `verifyCandidate(input, observation)`. The root composition owns the source-verifier client, runtime, attestor, executor, and domain helper. This source owns no signing keys or write port.

Each observation validates the registered refresh stage, dispatch/fence/lease, original command digest, resource owner/supplier, current binding epoch and ownership version, native account and namespace, and the active supply policy. Policy approval and all six permission evidence categories must remain valid both before and after the fixed-account account and usage GETs. No user session is needed. Caller desired plans never select the account or policy.

Facts and capacity payload come unchanged from `nativeSupplyRefreshObservation`; quota counters never become included allowance. Source freshness comes from the upstream header/probe timestamps. Stale healthy snapshots become unknown, future source timestamps reject, and the adapter's fallback `updated_at` cannot renew freshness. The producer's raw facts contain only the strict account projection and whitelisted usage observation. The root wrapper may add the validated combined `original_source_ref`.

The base source reference hashes the actual account and usage GET response SHA-256 references. The only supported wrapper suffixes are `:dispatch:capacity:issuedAt` for capacity and `:dispatch:issuedAt` for the outer refresh. The verifier reconstructs the candidate with the pure helper, performs its own two GETs at the candidate issue time, and compares projected content. Only the helper's documented removal of volatile `updated_at` is ignored. Candidates must be no more than 30 seconds old and cannot be future-issued; receipt expiry is bounded to five minutes.

An outer refresh requires exactly one nested capacity evidence ID. The source consults the separate authenticated original registry before and after independent GETs, checking namespace, resource subject, command target, exact unknown-quantity payload and digest, source reference, verified issuer/method, current timestamps/revocation, and original raw receipt digest. This works before aggregate import and never trusts a caller or snapshot-only verified flag.

Validation: eight injected-source tests pass, covering fresh healthy with unknown allowance and volatile response time, stale source and stale candidate, future source/candidate time, mapping/owner/binding races, wrong command/candidate/current native content, an original capacity receipt absent the aggregate plus revoked/unbound variants, policy revocation before/after GET, and quantity escalation/raw extras/stale fabricated health. Scoped real ESLint passes. The first test run failed because the fixture read `accepted.body.operation_id` instead of `accepted.body.operation.operation_id`; the corrected fixture passes all eight tests. A plain no-emit invocation resolved old package declarations; the live-source mapped strict TypeScript check reports no diagnostics in the two new modules, with two concurrent root-owned readonly-tuple errors in supply refresh replay initially reported to the root. No full build, dist changes, network, database, Docker, WSL, or VM was used.

## 中文

新增 worker 来源完全只读。构造参数必须包含 `binding`、`readSnapshot`、`lookupEvidence`、`client`、`now` 以及显式 `maxSnapshotAgeMs`（1,000–600,000 毫秒）。接口为 `preflight(kinds?)`、返回 `{facts, capacityPayload, sourceRef, rawFacts}` 的 `observe(command, at)`，以及 `verifyCandidate(input, observation)`。source-verifier 客户端、运行时、签名证明器、执行器与领域纯函数由根代理集成；此来源没有写入接口或私有签名密钥。

每次观测都在固定账号的 account 与 usage 两次 GET 前后校验：权威状态中的原始刷新阶段、dispatch/fence/lease、命令摘要、资源所属用户与供应商、当前 binding epoch 与所有权版本、原生账号与命名空间，以及当前生效的供给政策。政策审批与六类权限证据均须有效。不需要用户会话，也不采用调用者期望计划指定账号或政策。

领域纯函数原样决定事实与容量载荷；配额计数绝不转换为 included allowance。新鲜度来自上游 headers/probe 时间，陈旧健康快照降为 unknown，未来来源时间拒绝；fallback `updated_at` 不能刷新来源。raw facts 仅含严格投影后的 account 与白名单 usage，根包装器只能附加通过校验的组合 `original_source_ref`。

基础来源引用由实际两个 GET 响应的 SHA-256 引用组合生成。容量与外层刷新只接受各自固定的 dispatch/issuedAt 后缀。候选验证会用纯函数重建，再独立执行两个 GET 并比较内容；仅忽略领域纯函数明确移除的易变 `updated_at`。候选不得晚于当前时间，最大年龄 30 秒，证明有效期最多五分钟。

外层刷新必须恰有一个嵌套容量证据 ID。来源在独立 GET 前后查询原始签名注册表，核对命名空间、资源主体、命令目标、精确 unknown 数量载荷及摘要、来源引用、验证主体与方式、当前时间及撤销状态、原始回执摘要。即使聚合状态尚未导入该证据也能验证。

验证记录：八项注入来源测试通过，覆盖新鲜健康但数量 unknown、易变响应时间、陈旧及未来时间、映射/所属用户/绑定竞态、错误命令与候选、独立注册表证据尚未导入以及撤销或错绑、GET 前后政策撤销、数量抬高及额外原始字段。真实 ESLint 定向检查通过。首次运行因测试误读 accepted 响应的 operation 包装层而失败，修正后八项全部通过。普通 no-emit 检查解析到旧包声明；改为映射当前源码的严格 TypeScript 检查后，两个新增模块无诊断；最初发现的两项并发根目录 replay readonly tuple 错误已报告根代理。未运行全量构建、改动 dist、访问网络或数据库，也未调用 Docker、WSL 或虚拟机。
