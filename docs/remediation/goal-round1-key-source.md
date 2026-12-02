# Goal round 1 — W18 native Key independent source core

## 本轮结论 / scope freeze

**完成的是可独立注入的 source verifier + 局部强负例，不是整项 W18 production closure。正式 runtime 继续 hold。**

仅新增：

- [native-key-source.ts](<../../apps/worker/src/native-key-source.ts>)：导出 `verifyNativeKeySource`、`NativeKeySourcePorts` 和只含原因代码的 `NativeKeySourceError`。
- [native-key-source.test.ts](<../../apps/worker/src/native-key-source.test.ts>)：20 组 focused tests，内部表驱动负例覆盖多种变体。
- 本报告。

本轮没有修改现有 attestor / attestor CLI / native-control / runtime / shared / DB / native kernel，没有增加 native route、能力 scope 或签名能力，也没有安装依赖、运行 Docker/WSL 或调用真人网络。

## 实际入口与接线边界

```ts
verifyNativeKeySource(
  input: EvidenceInput,
  observation: NativeEvidenceObservation,
  state: PlatformState,
  ports: {
    binding: RuntimeBinding;
    client: NativeSub2ApiClient;
    resolveUserSession(consumerId: string, nativeUserId: string): Promise<string | undefined>;
    now(): string;
    maxPages?: number;
    lookupEvidence?(evidenceId: string): Promise<DomainRecord | undefined>;
  },
): Promise<void>
```

- helper **不签名、不注册证据、不更新 aggregate、不生成新映射、不允许重发原创建**。只有 promise 成功后，未来由现有隔离 attestor 签名。
- 仅接受 `native_key_readback` + `native_http_readback`，subject / dispatch 固定原 operation ID，operation kind 只限 create / update / revoke。
- `RuntimeBinding.profile` 维持现有 manifest 的 `bff`；独立实际读客户端使用 `source-verifier` transport profile。这是独立读身份，不是新 manifest profile/scope。
- `lookupEvidence` 为独立 registry trusted port，所有操作都需要它验证冻结的政策。缺失明确拒绝 `KEY_SOURCE_INDEPENDENT_REGISTRY_UNSUPPORTED`，不能自称服务 fully ready。该 port 必须验证原始签名、issuer authority、当前撤销状态、命名域和 registry 原文，**严禁实现为 `state.evidenceRecords[id]` 的读取**。
- snapshot 只提供已登记 operation / 当前 owner 与会话上下文；worker `rawFacts` 甚至不会被读取或复制。测试使用会抛异常的 getter 证明这一点。
- 独立 native session 只接受现客户端生成的私有 handle，JWT 不进入 proof、aggregate、错误信息或报告。Native 用户禁用引起的 401/403、无 session、registry/HTTP 失败均留在 unknown，不走 admin route 绕过认证。

## 固定 proof shape

```ts
{
  operation_id, consumer_id, native_user_id, native_key_id, group_id,
  name, prefix, status, expires_at, ip_allowlist,
  command_digest, dispatch_id, observed_at, coverage: 'complete',
  source_pages: [{ page, pages, total, response_digest }]
}
```

所有对象 strict，不能 strip secret 或未认可字段后继续签。`status` 仅 active / inactive；`prefix` 仅现 adapter masked projection 或 `[redacted]`；expiry 和 IP 不得 missing-as-null/empty，必须与返回的 normalized NativeKey **精确相等**。

- `input.target_digest` 和 `observation.commandDigest` = `op.intent_digest`，带 `sha256:`。
- `op.fixed_plan_digest` 保持既有 raw 64-hex；必须重新等于 canonical `nativeConfigDigest(op.fixed_plan)`。
- `payload.command_digest` = `sha256:` + 上述 raw 固定 plan hash。
- `dispatch_id`、observation dispatch、subject 固定原 op ID；`send_fence` 固定 `1`；核对冻结 intent 中的 request user / session / first-send / expected-native-status 与 operation 镜像。
- 复核原 `request_digest`、native namespace 环境/实例/epoch、actor、credential version 和 contract ref，且命名域不符 **在任何 native HTTP 前拒绝**。
- `observed_at` = issued_at = observation observedAt；不得早于原 first_send_at，不得未来；输入有效期和 source 年龄均最多 5 分钟，完整读取后再次检查。

## 政策与原创建权威

独立 `native_key_policy` receipt 必须使用 `native_http_verifier`，subject 是 binding instance，target 是下列 snapshot 的 canonical 带前缀 digest：

```ts
{
  write_identity: { environment, instance, epoch, credentialVersionRef, contractDigest, approvedAt },
  groups: { official, market },
  access_profiles: { [profileUuid]: { group: 'official' | 'market' } },
  key_fields: ['expiry', 'ip_allowlist'] // 实际只含已批准字段
}
```

op 与 intent 冻结 policy ID / digest，op policy snapshot 必须与独立 receipt payload 完全相同；检查 method、issuer、verification status、撤销/过期、payload digest 和完整 receipt digest。各字段不能靠 snapshot 的 verified boolean 获得来源权威。group 必须是显式批准的 native official/market ID；expiry/IP 必须有相应独立政策字段能力。

`contractDigest` 本轮遵当前实际 runtime：`sha256:` + binding.native_artifact_sha256，是 **artifact-bound approved route-contract reference**，并不等于新进行过完整 native HTTP contract audit，也没有擅自改成 commit+artifact 组合哈希。完整 RuntimeBinding 的 native commit/artifact/config 等结构仍按既有 schema 校验；真实客户端和 binding 同部署领域须由接线端保证。

create 另需原独立 registry 证据 ID，raw BFF `native_create_receipt` 永不作 authority：

1. `op.native_create_receipt_evidence_id` → `native_key_create_receipt`，严格八字段：operation / consumer / native user / exact native key ID / group / marker / command digest / original dispatch。
2. 或 `op.native_key_mapping_evidence_id` → `native_key_mapping`，严格使用完整 readback shape；核对原 scope / intent / fixed plan / marker-name / dispatch、时效和 complete source-pages。此 helper 只消费既有独立映射，**不接受/输出 mapping evidence kind 的泛用签名**。

即使同名 marker 唯一也不是原创建权威；有原证据仍必须自己 GET 全页，exact ID 的 row 匹配且 marker 无碰撞。update/revoke 的 native ID 固定为原 plan 与当前 owner mapping；不存在不能推出 revoked，必须真实观测 inactive row。

## 真 native client 的固定 GET 与分页

所有 source 请求调用现有 `NativeSub2ApiClient.listKeys(session,{page,pageSize:100})`，固定现有 `/api/v1/keys` GET，现客户端固定 sort_by=created_at / sort_order=asc。

每页核 page scope、pageSize=100、稳定 total/pages、每页数量与页总数数学关系、所有 row owner、全局不重复 native key ID；必须真的到最后页，合计数量等于 total。默认 maxPages=100，可收窄，硬上限1000；超过限制、缺页、重复页、漂移均拒绝，不能分页重复当 complete。

每页 `source_pages.response_digest` **仅从自己收到的** `RemoteOutcome.evidenceRef` 的 `native-response-sha256:<raw response hash>` 转为 `sha256:<hash>`。不重哈希 normalized JSON 冒充 raw response。evidenceRef 缺失/格式未知一律拒绝。`input.source_ref` / observation sourceRef = 真实最后页的 `native-response-sha256:<hash>`。

这是一次实际已加载页集的有界遍历；能检测显式 offset drift、重复、总量变化，不宣称原生接口提供不存在的 snapshot transaction / 全局并发一致性。

## 已跑验证

最终复跑（本机 Node 24.21.0，2026-12-02，single worker，注入 HTTP，不访问网络）：

```text
node node_modules/vitest/vitest.mjs run apps/worker/src/native-key-source.test.ts --maxWorkers=1 --minWorkers=1
1 test file passed; 20 tests passed
Start 20:11:42 (Asia/Taipei); tests 521 ms; total 10.43 s
exitCode 0
```

```text
node node_modules/typescript/bin/tsc --noEmit --incremental false --composite false --target ES2023 --lib ES2023,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --skipLibCheck apps/worker/src/native-key-source.ts apps/worker/src/native-key-source.test.ts
exitCode 0; no emitted build files
```

20 组涵盖：205 keys / 3 pages 真实固定 GET；create 原独立 receipt / full mapping；revoke 真实 inactive；原意图哈希/firstsend/fence/dispatch；错误 owner/group/ID、namespace HTTP 前拒绝；原 session revoked/idle/expired/ambiguous；独立政策失效/issuer/method/hash；Ed25519 registry lookup signature tamper；marker-only 和 raw BFFrow 拒绝；marker collision；partial/cursor drift/重复keyID；页上限；rawdigest未知/错误；prefix/name/unknown enum；expiry/IP exact和missing字段；secret extra；native 401/403/500；过早/未来/过期观察；absence-not-revoked。每个拒绝保留 aggregate 不变。

测试 registry 是**与业务 snapshot 分离的内存 trusted-port fixture**：通过 registerEvidence 构造已注册形状，再用独立测试 Ed25519 key 签每条记录，lookup 每次验证签名。它验证 verifier 端口合同，不证明部署中的 PostgreSQL registry/真人 native 源已经接通，也不把测试的签名者当 production authority。

## 明确剩余边界

- 现有 attestor / CLI 未接入该 helper；本轮没有 production capability/readiness 广告。source 原响应采集、独立 registry PostgreSQL read port、正式 policy 注入、signed receipt 落库与 normalized replay 由 root 后续集成。
- 明确 pending：正式 runtime / attestor CLI 接线、pending-operation reconciliation、production normalized replay 的真实部署接入、原 native create response 的独立 capture、secret delivery/recovery、rotation。局部 pure/domain/DB replay 测试不等于这些生产链路完成；本报告不改写既有 v0.5 历史验收结论。
- 本轮 helper app session idle 上限固定 30 分钟；domain `sessionIdleTtlMs` 可配置，当前 helper **不支持任意不同 TTL**，后续需要批准端口/政策后同步，不能宣传完全一致。
- 当前严格要求 provider 明示 expiresAt / ipAllowlist；省略不是解除限制的证明，仍拒绝。
- 未跑全仓并行 build / 全量测试，未进行 Docker/WSL、真人 native、浏览器或授权外网络验证。没有启动任何 background job。
- 结论仅为 W18 source verifier 的 round-1 core + focused tests，正式 runtime 继续 hold，不能用本报告宣称整项 W18 或已部署系统验收通过。
