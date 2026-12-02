# Storage phase 2 — 实际规范化写路径与 verifier

## 完成范围（不是全部外部 PASS）

本阶段新增完整 66 核心表的 TypeScript 列类型、严格字段校验、四组实际 state→typed row mappers、固定表/列 SQL apply、实体 scope 锁、源凭证 registry、签名单元、可运行独立 verifier service/CLI，以及新增金融 rounding/late-allocation/cash-return 的独立列式表。不是把任意 JSON 存进 66 张同构表，也不是仅复制 DDL。

生产实际路径为 PostgresStore.transaction → 本地 callback 一次 → createNormalizedStoreUnit → 锁外 PreparedUnitPort.prepare → 同一 DB transaction 重新核 revision/摘要、applyPreparedUnitRoot、typed identity/audit/auth、金融行 readback、aggregate compatibility cache CAS。任何版本变化拒绝，不重跑 callback / 外部副作用。金融表仍无 runtime INSERT/UPDATE/DELETE，普通 runtime 不持 verifier 签名 key；SQL 函数只收独立验证角色已持久的 unit ID/digest/revision/environment。typed规范化列与 compatibility state 同 commit，不把两次连接说成一个事务。

### 来源权威而非 verified 布尔

独立源 adapter 对原凭据核验后提交原 signed receipt，verifier 用固定 key profile 限制 environment/kind/method/instance/epoch/时效，验证 **原始 bytes Ed25519**；保留 raw_digest/payload_digest/target_digest 和永久 namespace/event identity。receipt ID 从 issuer/environment/event/kind 确定性生成。

/evidence-receipt 兼容现 anygrok.evidence-receipt.v1；/proposals 保存限定 command/source intent（无 after-state权威）；/prepare-unit 独立读业务 snapshot + 原 source registry + actor session，重演 PlatformEngine 或白名单 receipt builders，重新做主体/RBAC/政策/金额/namespace 检查，再签和持久化。正确签名但任意换 table/rows 也拒绝；HTTP ack 本身不是金融事实，Store 必须从 DB 找到同 unit。

### 正常身份不被经济门禁锁死

users/external identities/audit 和 auth_sessions/step_up_evidence 使用固定列、同事务专属 lane；runtime 只得到身份表最小列写权限，不得到金融权限。OAuth/PKCE 暂态、contacts/authenticators/ceremonies 非66集合继续 compatibility ACL，不伪称已拆分。webauthn_bootstrap gate/identity policy bootstrap marker 明确不映射经济 feature gate。正式 session token hash 与源时间有真实记录，WebAuthn challenge/verified_at 来源为已验 crypto ceremony，而不是编造。

## 可运行与配置

CLI：node --import tsx scripts/normalized-verifier.mjs --check-config PRIVATE_CONFIG；该模式只解析 synthetic/config key profile，不连接 DB。--serve 才需要明确授权的独立 verifier URL + service token 环境变量，绑定 127.0.0.1 固定端口，TLS/mTLS 由独立 ingress负责；脚本不安装、不 migrate、不 grant。签 key 路径只在 verifier 私有配置，API/worker没有该 key。

Root 注入 PreparedUnitPort；使用 withNormalizedProposalContext 固定 input/session/occurredAt，deps.id 用 captureNormalizedId。源 receipt handler 先 persistOriginalReceipt，再以返回 evidence ID 注册 aggregate 证据；正常经济 commit 会核独立 registry。缺 port、可信 proposal、subject/receipt/namespace/quote/原交易字段，精确拒绝，不默认为成功。

## 本轮验证

- 全 DB package：**76 passed、2 PostgreSQL skipped**；[完整报告](<storage-phase2-final-tests.json>)。
- 最终 source freeze 子集：**17 passed**（追加真实正向late-allocation与 shared trusted receipt wrapper重演/伪rawDigest拒绝），包括真实 typed quote/policy columns、auth-only可用、authoritative command replay、已撤session拒绝、Ed25519内容/环境/key篡改、任意签字tableJSON拒绝、无独立receipt拒绝、raw bytes原签核验与时效/namespace/kind负向、CLI只读configcheck、66固定SQL分支/最小权限检查；[冻结报告](<storage-receipt-replay-final-tests.json>)。
- Storage noEmit TypeScript exit0。未运行PG connect/migrate/roleintegration；Prisma上阶段validate/generate/import不代表SQL已跑。
- 所有后台已collect。中间fixture失败为缺真实幂等/If-Match头，已补合法头复验，未删guard。

## 诚实覆盖与剩余

[逐表checked ledger](<storage-checked-coverage.json>) 区分：66 typed/derived自动路径、源字段齐备性、synthetic fixture实际覆盖与尚未验PG。只有部分实体路径有完整合成 fixture；不能把固定CASE和类型存在说成全部66业务闭环PASS。仍保留 aggregate兼容读取与CAS，不声称全部已是独立normalized读模型。

准确待补项：获准PG17迁移/角色/locks/FK/unique负向；完整源 namespace contract/generation/createdAt，supplier verified beneficiary与destination secret refs；debit三类独立proofs；native credential版本与原幂等归属；已补新增 rounding/late-allocation/consumed-refund/chargeback/return白名单实际domain replay handler，以及正向late-allocation可空原FK+真实mirror/lot/proposal引用；这些SQL及完整跨服务路径仍须实库验收；历史closed/earning/settlement跨行约束的实库验收；独立备份与恢复演练。当前对缺事实报NORMALIZED_MAPPING_REQUIRED，而非编造字段或把未授权项标PASS。fullyClosedGapIds仍为空。

## 最终 worker source 接线补充

新增 pure claimApprovedConnectorDispatch / claimApprovedNativeDispatch，验证原审批政策和 namespace 后只提交调度标记，不创造现金事实。verifier 支持 payment_claim、native_claim、supply_claim、native_provision、supply_stage；native provision 从原 native-plan 取得固定 secret reference，供给事实只从独立 registry 的原始 payload 及 before.stage_command 重建。原意图/connector binding/首次发送时间不可改，send fence 不回退；调度-only lane 无权标记 remote verified、confirmed 或 succeeded。

实际 worker owner 已接对应 proposal wrappers；普通 passive health/observability/worker readiness records 明确不触经济 gate，但伪装观测夹 enabled/stopped/approval/policy 字段会被拒绝。withOriginalReceiptProposal 提供严格固定时钟和 ID 序列，现金 receipt 重演复用共同 pure helper，含 wrapper inbox 而非忽略它。

追加 evidence：[worker context/health 6 passed](<storage-worker-proposal-tests.json>)、[native/worker 9 passed](<storage-worker-final-tests.json>)、[实际 provision/supply replay 4 passed](<storage-native-replay-final-tests.json>)。测试集合重叠，不能累加。最后一项涵盖原 provision bit-exact + 错 secret reference 拒绝、supply refresh bit-exact + 错 fence 拒绝、无批准 integration claim 拒绝，以及 dispatch 不得伪终态。PG 仍未运行；详见 [worker closure](<storage-worker-closure-pending.json>)。
