# Round 2 pending Key 独立有界 review

## 结论与边界

- **Source-only / noPG。未发现高置信度授权绕过或具体 P1。**
- 仅保留 **1 条有配置前提的 producer/SQL 一致性加固项（P2 / latent availability）**；不是已启用 caller 漏洞，不是 PostgreSQL exploit。
- 本 reviewer 未执行 PostgreSQL、网络、Docker/WSL、安装、构建或 Vitest。无生产/测试代码改动；仅新增本报告及 [JSON 记录](<D:/dev/copypaste/anygrok/docs/remediation/goal-round2-key-independent-review.json>)。
- Root 完成通知（未由本 reviewer 复验）：domain checkedPolicy 在 consumer namespace 合同存在时要求等于 writeIdentity 合同，错误 NATIVE_MAPPING_CONTRACT_CHANGED；mapper boundInstance 核对 resolved integration row 的 environment/instance/generation/contract 与原 intent。SQL 未放宽。**修正后测试/复验由 root 单独报告**，本报告保留所读修正前证据，不宣称已验证修复。

## R2-KEY-01：冻结 policy 与 consumer namespace 合同不一致时，producer 到 SQL helper 的契约不一致

**性质：P2，有条件的可用性加固项；source-only。** SQL 当前是 fail-closed，不存在以此换绑 native ID 的结论。

### 精确证据（所读修正前版本）

1. [domain checkedPolicy:111–128](<D:/dev/copypaste/anygrok/packages/domain/src/native-key-transitions.ts#L111-L128>) 核对 policy 的 environment/instance/epoch 与当前 mapping，但不把 contractDigest 与 consumer.native_namespace.contract_digest 比较。
2. [domain claim:282–288](<D:/dev/copypaste/anygrok/packages/domain/src/native-key-transitions.ts#L282-L288>) 把所选 policy contract 冻结进 intent/native_namespace，并生成 pending、未绑定 Key。
3. [typed mapper:12–17](<D:/dev/copypaste/anygrok/packages/db/src/normalized-key-mapper.ts#L12-L17>) 的 policyProof 核对 op 内部 frozen identity；operationRow/typedKeyRow 调用 integration 时传入 consumer。
4. [integration resolver:5–9](<D:/dev/copypaste/anygrok/packages/db/src/normalized-finance-mapper.ts#L5-L9>) 的 contract_digest 优先取 consumer namespace；[instance projection:32–35](<D:/dev/copypaste/anygrok/packages/db/src/normalized-mapper.ts#L32-L35>) 把其写入 integration_instances。
5. [SQL013:136–150](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612020013_native_key_pending_binding/migration.sql#L136-L150>)，尤其 **142 行**，硬要求 intent.native_contract_digest 等于 sha256:ns.contract_digest，不等即 NATIVE_KEY_ORIGINAL_INTENT_SCOPE。

### Minimal reproducer（仅提案，未执行）

使用已存在的 [真实 producer fixture](<D:/dev/copypaste/anygrok/packages/db/tests/fixtures/native-key-normalized-fixture.ts#L32-L41>)，不改 SQL、不伪造 verified flag：

1. 建立 fixture，保持 ready consumer 的 native_namespace.contract_digest 为合同 A。
2. 构造 policy B：相同 environment/instance/epoch/approvedAt，仅 contractDigest 改为另一个合法摘要，并给新的 evidenceRef。
3. 用 fixture 已有 signSource/register 注册精确 snapshot 的独立 synthetic native_key_policy B；保留 consumer/global namespace A。签名 receipt、target/payload digest 均真实一致。
4. 调用 `f.claim({...f.request(), ...policyB})`，再 `f.unit(t)`。所读修正前 TS 比较维持在 op/policy 内部，未检查 A/B 跨层一致性。
5. unit 内 native_operations.payload_redacted.native_contract_digest 是 B，integration_instances.contract_digest 是 A。SQL013:142 的不等谓词为 true，因此 SQL 会保护性回滚整个 claim unit。

### Minimal fix

- **保留 SQL013:142，不能为跑通而放宽。**
- 在 typed mapper/admission 用同一 namespace resolver，对生成的 integration_instances 的 environment、instance、generation、contract_digest 与冻结 intent 做 fail-fast 等值核对。错误配置应在准备 unit 前给明确 MAPPING_REQUIRED。
- 合同变更须显式重新批准并采用兼容 namespace/generation；不要静默用“当前 active 全局配置”替换旧 intent。
- 在既有 fixture 增加“合法签名 policy B + namespace A”的单个拒绝 case及同合同 positive case。无需把此项扩成整库审计。

## 已核对的关键契约与反证

| 范围 | 当前源码证据与结论 |
|---|---|
| new pending NULL → single original bind | [source validator:17–30](<D:/dev/copypaste/anygrok/packages/db/src/native-key-source-validation.ts#L17-L30>)、[mapper:15–17](<D:/dev/copypaste/anygrok/packages/db/src/normalized-key-mapper.ts#L15-L17>)、[SQL013:176–225](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612020013_native_key_pending_binding/migration.sql#L176-L225>) 显式区分新 pending 和已有 original operation readback。未发现具体当前绕过。 |
| mapping-only nonterminal / hold old policy | [domain:293–300,389–406](<D:/dev/copypaste/anygrok/packages/domain/src/native-key-transitions.ts#L293-L406>) 与 [SQL013:164–175,227–240](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612020013_native_key_pending_binding/migration.sql#L164-L240>) 分开保守 hold、mapping-only 和 terminal full proof。没有把 mapping-only 当 active 证明。 |
| immutable policy history | [mapper snapshot:13](<D:/dev/copypaste/anygrok/packages/db/src/normalized-key-mapper.ts#L13>) 是独立 per-op draft；[SQL013:31–56](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612020013_native_key_pending_binding/migration.sql#L31-L56>) 禁改历史。[007:34–40](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612020007_prepared_normalized_units/migration.sql#L34-L40>) exact row 重发不执行 UPDATE，因此不会被 immutable trigger 误杀。 |
| native ID 不换绑 / reverse unique | [mapper:16](<D:/dev/copypaste/anygrok/packages/db/src/normalized-key-mapper.ts#L16>)、[domain:330–339,367–370](<D:/dev/copypaste/anygrok/packages/domain/src/native-key-transitions.ts#L330-L370>)、[SQL013:120–123,209–225](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612020013_native_key_pending_binding/migration.sql#L120-L225>) 有原 native ID 不变与 namespace advisory-lock/reverse collision 检查。未发现具体 scoped 绕过。 |
| invoker/root owner/table order/current unit | [007:14–25](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612020007_prepared_normalized_units/migration.sql#L14-L25>) 固定 api_key_refs 在 native_operations 之前；[013:98–108,130–155](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612020013_native_key_pending_binding/migration.sql#L98-L155>) 因此从当前 unit 精确取 op row 并与已存 old_op CAS；helper 不自行改 op success。[014:5–19](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612020014_current_owner_dispatch_guard/migration.sql#L5-L19>) 用 exact root function owner，不用角色 membership 泛推 caller 来源。 |
| proof raw digest / source validator | [readback gate:9](<D:/dev/copypaste/anygrok/packages/db/src/native-key-replay.ts#L9>) 要 original rawDigest；[source validator:16,23–30](<D:/dev/copypaste/anygrok/packages/db/src/native-key-source-validation.ts#L16-L30>) 校验 policy rawDigest、独立 proof 和精确纯转换；[persistence:48–49](<D:/dev/copypaste/anygrok/packages/db/src/normalized-unit.ts#L48-L49>) 即便无经济 journal 也调用该 validator。未将 requireNativeKeyPolicy 单函数缺 rawDigest 检查误报为持久化绕过。 |
| no arbitrary after / 全 snapshot fake | [authoritative replay:20–32,61](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L20-L61>) 从服务 readSnapshot 克隆并重放已存 proposal，再核对完整 after digest；[prepare-unit:70](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L70>) 完整 remap；[persist:35–49](<D:/dev/copypaste/anygrok/packages/db/src/normalized-unit.ts#L35-L49>) 再核对内容与 source。测试注入 fake tx 不等于生产允许任意 after。 |

### 已排除而非保留为 finding

- **controlled revoke hold 的两个 held controllers**：已撤回。key 已 result_unknown 时 domain hold 不改变 Key；[mapper changed(keys) 门槛:19](<D:/dev/copypaste/anygrok/packages/db/src/normalized-key-mapper.ts#L19>) 不会进入 typedKeyRow，也不会调用 SQL Key helper。不能绕过真实 changed-only 路径凭空主张失败。
- **immutable snapshot 每次重发必失败**：007 exact row 是 no-op，不触发 UPDATE。
- **policy gate 单独未查 rawDigest = 持久化可绕**：typed source validator/persistence 另有该检查。
- **fake SQL 测试 = 生产快照全部可伪造**：混淆测试注入与生产 authoritative replay；没有此结论。

## 真实 producer 测试已读、未在本 reviewer 执行

- [native-key-normalized-producer](<D:/dev/copypaste/anygrok/packages/db/tests/native-key-normalized-producer.test.ts#L26-L247>)：真实 claim/hold/full apply/mapping-only/update/revoke，独立原始 synthetic receipt fixture，不仅手填 normalized rows。
- [native-key-persistence](<D:/dev/copypaste/anygrok/packages/db/tests/native-key-persistence.test.ts#L10-L22>)：有签名 prepared unit、source rejection 与纯转换检查；transaction 为 fake，不执行 SQL。
- [native-key-complete-replay](<D:/dev/copypaste/anygrok/packages/db/tests/native-key-complete-replay.test.ts#L12-L22>)：auth proposal replay → 全量 remap → verifier persistence；断言完整 producer after，但 DB transaction 同样为 fake。
- [native-key-pending-sql](<D:/dev/copypaste/anygrok/packages/db/tests/native-key-pending-sql.test.ts#L9-L110>)：明确 source-contract/adapter only，不能认作 PL/pgSQL 或真实 PG 集成证明。

**限制不等于 finding：** 未运行 PG，因此不认证迁移语法、触发器实际交互、事务/锁并发或部署权限。也不因为“PG 未授权未运行”虚构 source 漏洞。范围到此收束，不扩展全仓库。
