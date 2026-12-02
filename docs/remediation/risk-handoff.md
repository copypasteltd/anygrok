# W14 — 正式风险限制/独立解除 service 交接

## 范围与验证

新增 [risk-service](<../../packages/domain/src/risk-service.ts>) 与 [局部测试](<../../packages/domain/src/risk-service.test.ts>)，未修改 governance、engine、shared 或现有金融/供给 worker。root 负责先分发 riskService(c,op) 及启用已审批 risk_policy。历史 W14 review 原件未改。

本地严格 native state 合成测试 **14/14 PASS**（maxWorkers=1/minWorkers=1），[机器可读结果](<risk-test-results.json>)；domain no-emit typecheck exit 0。没有真实资源、资金、原生操作、凭据或外部风控审批。本测试不表示任何 native 停用已实测。

## 集成端口

- riskService(c:Context,op:string):EngineResult|undefined，仅处理正式 createRiskCase / decideRisk，demo 返回 undefined 保留原演示路径。
- validateRiskPolicyPayload(value) 是 typed 严格手工 validator，不增加依赖；root configArtifact 验证时调用它。
- riskTargetSnapshot / riskCreationDigest / riskReleaseDigest 提供确切证据/审批摘要，不以人名或备注代替目标绑定。
- Engine 原子事务/CAS/幂等/step-up 在 root 入口继续执行；service 再验当前 personnel grant、角色/人员审批/证据与目标归属。create 返回旧严格 RiskCase、201；decide 返回旧 Accepted、202，未扩大公开 DTO。

## 政策结构

configs 中必须恰好一个 active risk_policy（或已有 case 固定该 policy_id）；environment、effective/expiry、payload_digest、configArtifact 同摘要/同环境与 expiry 均核验；原 activateConfig 审批及 config_review evidence 不能缺失或使用 request booleans。

~~~json
{
  "policy_version": "risk-v1",
  "rules": {
    "schema_version": "anygrok.risk.v1",
    "target_types": ["consumer", "resource", "beneficiary", "payout"],
    "reason_codes": ["region_review", "identity_review"],
    "release_evidence_kinds": ["risk_release", "risk_qualification", "risk_region_eligibility"],
    "stop_proof_kind": "risk_stop_drain",
    "release_requires_two_approvers": true,
    "stop_before_release": true
  },
  "reserve_policy_id": null,
  "allow_self_supply": false,
  "evidence_refs": []
}
~~~

值只是结构示例，不是生产批准。root 必须将 risk_policy 放入治理 localConsumers，并由正常 configArtifact→独立审批→激活路径发布；不能直接 seed active 或跳验证。

## 创建与停止事实

当前 ops personnel 必须拥有 risk:create，正式时其 personnel grant 还必须有 grantPersonnel 审批及人员身份 evidence；consumer/supplier/resource epoch/payout 目标必须有确定 owner 关系，创建者不能是受益所有人。

输入 risk_trigger 注册证据 subject=target_id，target_digest=riskCreationDigest(当前目标版本、policy_id、reason)。创建保存原目标/所有权/native namespace、政策摘要/版本、理由、证据与责任人。

- consumer：barrier=true。
- beneficiary：risk_hold=true、payout_hold=true。
- payout：risk_hold=true、manual_hold=true。
- resource：risk_eligibility=suspended、control_barrier=true、effective_schedulability=blocked；这只是本地阻断，不谎称原生已停。

每条 case 排持久停止意图/outbox。resource 已有可用 shutdown supply policy/namespace 时复用 supply_pause / supply_stop stage；无现成执行政策或任意缺失则 risk_stop result_unknown/manual_hold。consumer 的新增原生停用 port 本轮未实现，意图保持 result_unknown，不能把本地 barrier 当成原生 runtime 已阻断。

## 解除

只 approve/resume 进入解除；其他决定保存 reason/evidence/approval/reviewer，并保持限制。

解除必须：

1. 当前 policy、case、owner、binding/native mapping/目标快照有效；一般 revision 变化拒绝。
2. 精确 riskReleaseDigest：case UUID、原 restriction_digest、政策摘要/版本、当前完整目标快照、risk revision。证据 subject=case_id；kind 在批准 release_evidence_kinds 中。
3. action=releaseRisk 的原审批至少两名不同当前获准人员；审批人不得是 owner、case creator 或此次 executor。当前权限及人员 grant/evidence 重新核验，过期/撤权拒绝。
4. 独立 risk_stop_drain 证据 subject=target_id、target_digest=原 restriction_digest，核验 owner_id、risk_case_id、all_entrypoints=stopped、inflight=drained、精确 native namespace。resource 还绑定 binding_epoch/native_account_id。只能来自 native_http_verifier / independent_reconciliation / provider_signature。
5. 审批一次消费，移除的只是本 case 的 risk_case_ids；已有其他风险、金融退款、supplier isolation、先前 barrier 均不被抹掉。

同一 case 自己的已确认 native stop saga 可合法改变 resource 控制 revision。仅当原 stop_operation 已 succeeded/remote verified、risk/subject 绑定不变、原生 schedulable=false、paused/blocked 且所有权/native policy 身份未变时，允许此控制变化；仍须对**最新**目标版本重新生成 release evidence/approval，旧摘要不会被接受。

解除后不自动恢复资金或供给：resource 保持 paused/blocked/risk pending，必须另走 supply resume；payout 保持 manual_hold，必须另走资金审核。只在没有其他 barrier 且前态未受限时解除 consumer 本风险 barrier。

## 审计与 root 责任

新 audit 明示 reason_code/evidence_refs/approval_ids/policy_id/target_digest（不仅 extra 摘要），保存 before/after 摘要；安全通知只 queue，不冒充现实送达。

root 仍需：

- Engine 优先 dispatch、Risk policy validator 和 local activation；既有 If-Match/idempotency/step-up 不跳过。
- 金融执行器实际尊重 supplier.risk_hold/payout_hold、payout.risk_hold/manual_hold；此新增 service 不能独自修改旧金融 guards。
- 原生停止 saga 的具体 connector、readback、drain 事实和独立 evidence 注册；consumer stop 缺 port 必须保持 pending。
- Public RiskCase DTO 不含内部 digest；若运营 UI 要发 evidence/approval artifact，需获准只读详情/受控 getter，不能猜摘要或改裸 DB。

W14 的 GAP-104/GAP-158 正式源码缺口由此有可集成受控实现与强负向本地证据；完整执行面/地区政策/真实独立审批/native 停用验收仍 **NOT_RUN**，不得将本地 PASS 写成外部 PASS。
