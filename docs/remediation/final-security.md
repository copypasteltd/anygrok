# AnyGrok 0.5 最终有界源码安全复核

审查时间：2026-12-02T10:55:31.497Z；只读3条路线，未运行目标代码/联网/安装/浏览器/虚拟化，未修改业务源码。

**结论：3项当前P1源码缺陷，均有明确攻击前提；没有确认匿名P0。不是v0.4已修问题复报，不把缺真实PG/商业审批算漏洞。live默认仍off。**

完整机器可读证据见[final-security.json](<final-security.json>)。

## FS-01 — Verifier accepts unsigned user commands authenticated only by a public session ID
- Severity: **High / P1**；状态：源码确认，未执行复现。
- **前提：**Attacker controls the scoped normalized verifier service token (for example compromised API/worker service principal), can reach the verifier, and knows an unrevoked not-absolutely-expired privileged session ID. This is an internal service-to-user trust-boundary violation, not an unauthenticated Internet exploit.
- **证据：**
  - [normalized-verifier-service.ts:15,16,54,57](<../../packages/db/src/normalized-verifier-service.ts#L15-L57> )：The same bearer token authenticates the verifier. /proposals accepts kind=session_command without signed() for engine; only actorSessionId presence is required.
  - [normalized-verifier-service.ts:22,48](<../../packages/db/src/normalized-verifier-service.ts#L22-L48> )：Replay finds a session by public sessionId, derives all current user roles, then calls PlatformEngine. No original session cookie/token hash, CSRF, user-intent signature, OIDC grant linkage or per-service allowed-action check is required.
  - [auth-service.ts:82,112](<../../apps/api/src/auth-service.ts#L82-L112> )：session_id is explicitly returned in user-facing session responses; it is not the opaque authentication secret.
  - [prepared-unit-port.ts:16,18](<../../packages/db/src/prepared-unit-port.ts#L16-L18> )：Runtime posts these unsigned proposals using only scoped service authorization.
- **影响：**A service credential can select another principal and authorize domain mutations as that user. For example registerConfigArtifact requires config:prepare but no step-up, so an attacker can register caller-selected configuration payloads under another preparer's identity. Exact step-up action/intent binding still limits sensitive operations requiring step-up; this finding does not claim arbitrary financial approval without matching evidence.
- **最小修复：**For user/ops engine and session-revoke proposals require an independently verified request authorization bound to session credential, environment, operation, canonical input, nonce and fresh timestamp. Limit bearer-only service proposals to specific job claims/source receipts, never allow a public session ID to act as bearer authority. Revalidate live session policy/idle/key-version and personnel grant in the verifier.
- **负例回归：**With a valid service token and an existing ops sessionId, submit unsigned engine registerConfigArtifact with no end-user credential/signature; reject before persist/replay even if permissions, request digest and output state digest are otherwise correct. Add legitimate independently authenticated request control.

## FS-02 — Caller-controlled occurredAt backdates approval and step-up expiry during authoritative replay
- Severity: **High / P1**；状态：源码确认，未执行复现。
- **前提：**Attacker can submit normalized proposals using the service authorization. A payout/job remains queued with an approval expired at real verifier time, while its provider policy and underlying original evidence remain valid.
- **证据：**
  - [normalized-verifier-service.ts:19,20,57](<../../packages/db/src/normalized-verifier-service.ts#L19-L57> )：Proposal expiry is checked against verifier now, but occurredAt has no freshness/future bound or trusted source and becomes deps.now for every replayed transition.
  - [normalized-verifier-service.ts:24,48](<../../packages/db/src/normalized-verifier-service.ts#L24-L48> )：Unsigned payment_claim and engine use that deps clock.
  - [connector-dispatch.ts:8,10,16](<../../packages/domain/src/connector-dispatch.ts#L8-L16> )：Connector approval checks and claimFinancialJob use deps.now.
  - [financial-jobs.ts:173,178,181,183,184,191](<../../packages/domain/src/financial-jobs.ts#L173-L191> )：The payout first-send branch checks approvals with deps.now and then sets may_have_sent/first_send_at.
  - [evidence-registry.ts:23,26](<../../packages/domain/src/evidence-registry.ts#L23-L26> )：Evidence/approval expiration is compared with supplied now, so a historical timestamp can make expired approval valid again.
  - [context.ts:59,60,61](<../../packages/domain/src/context.ts#L59-L61> )：Engine step-up receipt expiry also uses supplied this.now.
- **影响：**A newly submitted proposal can have a future proposal expiry but historical occurredAt; an expired approval/step-up is accepted as valid at replay time. Independent source validation uses actual time for receipts, but does not revalidate approval expiry, so valid still-current source evidence does not stop revival of expired human authorization.
- **最小修复：**Validate occurredAt against trusted verifier time with a tightly bounded allowed skew and bind it to independently authenticated original intent. For permissions, revocations, session liveness, step-up, approvals, policy gates and first-send eligibility use real verifier time; keep historical event time only for immutable source-event/accounting semantics.
- **负例回归：**Create approved queued payout with approval.expires_at<T_real and valid policy/receipts until>T_real. Submit payment_claim with occurredAt<T_expiry but proposal.expiresAt>T_real; reject and preserve remote_effect=not_sent/send_fence unchanged. Test stale and future engine timestamps similarly.

## FS-03 — Payout first-send retains authority from revoked finance personnel approvals
- Severity: **High / P1**；状态：源码确认，未执行复现。
- **前提：**Payout was independently approved and is queued but not yet sent. Before first dispatch the approving user loses the relevant finance/personnel grant or role, while the user account remains active and approval row itself is unrevoked. Connector is explicitly configured and enabled; otherwise live remains off.
- **证据：**
  - [governance.ts:70](<../../packages/domain/src/governance.ts#L70-L70> )：revokePersonnel revokes the personnel grant and ops sessions, but does not revoke approvals issued using that authority.
  - [evidence-registry.ts:26](<../../packages/domain/src/evidence-registry.ts#L26-L26> )：assertApprovalRecords requires approval state/scope/expiry and approver user.active, but never current permission or live personnel grant.
  - [financial-jobs.ts:180,181,182,183,184,191](<../../packages/domain/src/financial-jobs.ts#L180-L191> )：Payout first-send calls assertApprovalRecords and risk/cash proof checks, then claims send rights. No current permission/grant validation for approval reviewers or row.approved_by.
  - [financial-evidence.ts:14,15,16](<../../packages/domain/src/financial-evidence.ts#L14-L16> )：Other two-finance-approver paths check distinct reviewer IDs, not their current finance authority.
  - [payment-runtime.ts:64,65,66,73](<../../apps/worker/src/payment-runtime.ts#L64-L73> )：Actual worker path claims via claimApprovedConnectorDispatch then calls adapter.execute; no extra reviewer authority check intervenes.
  - [risk-service.ts:26](<../../packages/domain/src/risk-service.ts#L26-L26> )：Risk release already explicitly revalidates reviewer current permission and personnel proof, showing finance path lacks the equivalent guard.
- **影响：**Revoking a finance staff member stops interactive login but does not stop an already queued payout from using their stale authorization for its first external send. Account status can intentionally remain active for other duties; deactivating the whole user should not be required to enforce staff revocation.
- **最小修复：**At payout/refund/settlement first-send or money-release boundaries validate each approving actor and decision actor against current action-specific permission, target-scoped active personnel grant and its evidence/approval chain. Store authority/grant/version in approval provenance or revoke affected approvals when grant is revoked; keep original unknown operations held and never reinterpret an already sent result as not-applied.
- **负例回归：**Approve queued payout with scoped finance personnel, revoke only approving grant (keep user.active), then run claimFinancialJob/worker with injected connector. Expect blocked before adapter.execute and unchanged not_sent/fence/funds reservation. Positive control with current grant sends once. Cover role downgrade as well as grant.revoked_at.

## 集成者收尾
- 此报告只确认本次读取时的源码行为；root修复后需回读并运行对应纯fixture/injectedconnector负例。
- 已修的payout行risk_hold、旧ops Origin、旧bootstrap replay等不再列项。
- 源码构建/本地验证授权不等于实际支付、出款或外部服务调用授权。
