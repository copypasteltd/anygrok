# Revenue outcome success gate — 2026-12-03

本轮完成 W39/W40 的 domain 成功履约门槛：正常收益必须由原始且仍有效的 attempt receipt 明确证明 `outcome=succeeded`，并有实际 native account、稳定上游经济主体、开始/结束时刻和独立计量证据。完整 coverage、贡献权重、最终显示 account 或 caller verified 标志不能替代这些事实。

## 规则与改动范围

对应 [03-financial-rules.md](../../requirements/03-financial-rules.md#L160) 的 FR-BILL-005（每次 attempt 独立事实）、[FR-SET-001](../../requirements/03-financial-rules.md#L242)（正常分润给实际完成合格服务者）与 [FR-SET-002](../../requirements/03-financial-rules.md#L259)（实付、结果、授权、归因、关联风险及版本）。

- [revenue.ts](../../../packages/domain/src/revenue.ts#L56)：输入类型、原 receipt 查询、历史 scope 验证、正常收益成功 gate。
- [revenue-outcome.test.ts](../../../packages/domain/src/revenue-outcome.test.ts)：独立 outcome 回归测试。
- [fixtures/revenue-outcome.ts](../../../packages/domain/src/fixtures/revenue-outcome.ts)：独立签名 synthetic issuer/verifier、真实 domain paid funding/debit 路径；不导入其他测试模块。
- [financial-remediation.test.ts:41](../../../packages/domain/src/financial-remediation.test.ts#L41)：仅升级已有 attempt fixture，显式补入 synthetic native account/经济主体、完成时间、succeeded、独立计量 receipt。原测试断言与 formal guards 没有放宽。

DB schema/mapper、其他 domain financial builders、调用方均由各自 owner 处理，本轮未编辑。

## 实际调用契约

签名保持：

`recordAttemptReceipt(state, deps, logicalRequestId, evidenceId): DomainRecord`

`buildRevenue(state, deps, logicalRequestId, evidenceId): DomainRecord[]`

已现场核对调用方：[trusted-receipt.ts](../../../packages/domain/src/trusted-receipt.ts#L25) 与 [normalized-verifier-service.ts](../../../packages/db/src/normalized-verifier-service.ts#L61)。新类型通过已有 revenue export 暴露，不改变调用参数；向 lead 提前同步 canonical fields 及结果枚举供 DB owner 衔接。

## Canonical facts

新 [AttemptReceiptFacts](../../../packages/domain/src/revenue.ts#L61) 显式声明以下字段。nullable 表示事实尚未知，不表示成功或零：

| 字段 | 契约 |
|---|---|
| attempt_id / logical_request_id | 原 attempt 的稳定 ID 与 logical request scope |
| native_instance / native_epoch | 实际内核实例及 epoch；receipt envelope 必须同 scope |
| resource_id / binding_epoch / ownership_version_id / supplier_id | attempt 接纳时的历史绑定和所有权版本 |
| native_account_id | string 或 null；复用历史 binding 的实际 native account 名称 |
| economic_subject_key | string 或 null；复用历史 binding 的稳定 upstream issuer/subject/team/product 经济身份 key |
| started_at / completed_at | UTC 时间或 null；完成不得早于开始，也不能在未来 |
| outcome | succeeded / failed / cancelled / timed_out / partial / unknown |
| metering_evidence_id | 独立 service-registered attempt_metering evidence ID 或 null |
| contribution_weight | 有限、非负、≤1 的规范十进制字符串；全部 attempt 合计仍须≤1 |

旧 receipt 缺 outcome 时，派生 attempt 明确为 unknown；缺 native/completion/metering 字段为 null。原 evidence payload 和 fact digest 原样保留，持久旧 row 缺这些字段时采用同样未知语义做原 receipt 比对。不从最终 account 推回 retry，也不从缺 outcome 推断成功。

[AttemptMeteringFacts](../../../packages/domain/src/revenue.ts#L68) 独立 kind 为 `attempt_metering`，evidence subject 为 logical request ID，payload 必须逐项重复并匹配：logical_request_id、attempt_id、native_instance、native_epoch、native_account_id、economic_subject_key、started_at、completed_at。

计量 `source` 允许 upstream_reported / platform_measured / estimated / unknown。`measurements` 是 dimension → 非负规范十进制字符串或 null 的对象，最多使用既有 decimal parser 允许的 36 位小数；空对象、缺失、null quantity、estimated 或 unknown 均不足以确认正常收益。上游 token 只是 synthetic fixture 示例，生产 verifier 必须提供真实原计量事实，不能由 builder 合成。

## 计算行为

1. 登记 attempt 时校验原 receipt authority、有效期、revocation、logical request 与 native envelope scope；核对历史 binding 的 account、subject、namespace 和开始时刻所属 epoch。冲突直接拒绝；缺失事实不补猜。
2. buildRevenue 每次重新查原 attempt receipt、独立计量 receipt，继续查原 eligibility / related-party proofs。缓存 attempt row 必须与原 receipt 对齐；row 标志没有 verification authority。原证过期/撤销/缺失或 payload 与 cached facts 冲突会阻断。
3. 只有 succeeded + normal service + 完整 native/completion/metering scope + included / commercial authorized / unrelated / policy 与 pricing version 均符合，才按净实付 × 分享比例 × 该 attempt 自己的权重计算正常收益。
4. 明确 failed / cancelled / timed_out / partial 或 probe / 平台整响应 cache / official_paid / self / related 项，在事实和 paid basis 完整时记 excluded、正常金额 0，保留各自 attempt/计量证据；不会发 payable journal。失败补偿成本政策没有被放入正常收益链。
5. outcome unknown、来源/计量/授权不完整或 coverage 不完整时，保持 evidence_pending、amount/raw_calculation/journal_id 为 null。即使明确排除服务，未知 outcome 仍保留未知。
6. 全部 attempt 的权重（包括失败和排除项）都参与总和≤1 检查，不把 A 失败的份额自动转给 B。原 basis freeze、经济去重、paid upper bound 和 correction guard 保持。

## 具体验证结果

本机 Node v24.21.0，全部使用单 worker、离线 synthetic receipts。

```sh
node node_modules/vitest/vitest.mjs run packages/domain/src/revenue-outcome.test.ts packages/domain/src/financial-remediation.test.ts --maxWorkers=1 --minWorkers=1
```

最终执行时间 2026-12-03 02:43:22 Asia/Taipei，exit 0：2 个测试文件、133/133 项通过，其中新 revenue outcome 74 项、原 financial remediation 59 项。耗时 2.28 秒。最终测试 job `bash-66cf00be573545d5` 已收集。

| synthetic 场景 | 已验证结果 |
|---|---|
| paid debit 6，succeeded included 正常 attempt，分享比例 0.5，权重 1 | pending payable 3；重复计算只有一笔 earning 和一笔 supply_earning journal |
| A failed，账号101/subject A，权重0.25；B succeeded，账号202/subject B，权重0.75 | A 正常收益0；B 正常收益2.25；一份最终 debit 与一笔正常 payable；两次计量归属独立 |
| A failed weight0，B succeeded weight1 | B 得3，仅使用显式权重，未自动再分配 |
| failed 与 succeeded 权重各1 | ATTRIBUTION_WEIGHT_EXCEEDED；atomic 无 earning/payable |
| all unknown / legacy outcome absent / final account 已知 / coverage complete | evidence_pending/null，无 normal payable |
| probe / platform_response_cache / official_paid / self / related（self 与 related 分别独立负例） | 无 normal payable |
| succeeded 但 eligibility / related-party 独立证明缺失 | evidence_pending/null，无 normal payable |
| actual account/subject/native namespace/时间/计量 scope 冲突 | 拒绝；无 attempt 或 payable 副作用 |
| attempt、metering、eligibility、related proof 过期或撤销 | buildRevenue 直接重新查询后拒绝 |

严格 scoped noEmit：

```sh
node node_modules/typescript/bin/tsc --noEmit --incremental false --composite false --target ES2023 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --esModuleInterop --skipLibCheck --types node --pretty false packages/domain/src/revenue.ts packages/domain/src/revenue-outcome.test.ts packages/domain/src/fixtures/revenue-outcome.ts
```

最终 scoped noEmit job `bash-17dad3fd7e224a81` 已完成并收集，exit 0。先前 domain project `--noEmit --incremental false --composite false` 也已 exit 0。本轮没有 full-repo build、shared dist 产物、Docker/WSL、依赖安装、真实现金或上游网络调用。所有本轮 background jobs 均已收集。

## 本轮边界与 next

原始 native 部署若不给稳定 per-attempt ID、成功结果、实际账号/上游主体或可核计量，本机制会保持收益 held；本地 synthetic 测试不证明真实 native 能力存在。没有编造 native 新事实或探测真实 upstream。

receipt 在 logical request 建立之前到达的乱序恢复、跨 builder 补证与失败补偿独立政策留给后续工作；本轮保持既有 logical request prerequisite，没有扩大到其他 financial jobs。DB 持久化/source validation 由 lead 按上述字段独立整合，并需自己的 DB 层验证。
