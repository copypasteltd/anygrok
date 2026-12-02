# Native 独立来源证据持久化 / 可运行 attestor（phase 3）

2026-12-02。追加阶段记录，不覆盖历史 review 或早期验证记录。目标是补齐 native 实际执行到 normalized PG evidence registry 的 caller 接线；不能把 aggregate 内的 registerEvidence 当独立 DB 已登记。

## 架构和事务顺序

1. Native worker 在任何 native claim/send 前检查 signed runtime capability、独立 source evidence profile、namespace/kinds 与 readiness；缺配置或不可达 fail closed。
2. 独立执行原 native single-dispatch。worker 对实际独立 GET/page/response 作具体 owner/marker/group/状态/intent 校验；不是 verified:boolean。
3. 配置工厂调用独立 source attestor。attestor 自己以只读 native profile再次 GET，并读取业务 DB 中原 operation/fixed command/namespace/摘要；调用方 expectations/观察 JSON **不是权威事实**。
4. 独立 source 进程使用仅该进程持有的 Ed25519 issuer key 签 anygrok.evidence-receipt.v1 原始 bytes。普通 worker/BFF 拒绝 source private/signing key 环境变量。
5. worker重新核验 raw signature、scope、target_digest、issuer profile、实际 payload，以及原始 raw bytes；通过 SourceEvidencePersistencePort.persistOriginalReceipt 把**原 signed bytes**提交独立 normalized verifier /evidence-receipt，后者用 verifier DB login写 normalized_evidence_registry。
6. 收到 exact deterministic evidence UUID + payload digest ack后，worker才在 aggregate transaction registerEvidence（明确采用同一 persisted UUID/issuer/target/raw digest），并调用 typed applyProvisioningReceipt/applySupplyJobOutcome。Prepared-unit 仍由存储独立授权重放后在业务 commit transaction内应用。

步骤3–5不持业务 aggregate事务/锁。独立 registry commit 与 native side effect不能宣称同一原子事务；持久化中断保留原 send fence/operation，不重发 native。生产真实 PG及ACL未本轮测试。

## 实际可配置 runtime 工厂

源码：apps/worker/src/native-evidence-runtime.ts，导出：

~~~ts
createNativeEvidenceRuntime(env, binding, {fetcher?, now?})
  : Promise<NativeEvidencePersistence | undefined>
~~~

createNativeWorkerRuntime已自动调用，不只是测试 options injection。

- NATIVE_EVIDENCE_RUNTIME_CONFIG：绝对受控 JSON；schema anygrok.native-evidence-runtime.v1。
- 严格绑定 native RuntimeBinding（环境/实例/epoch/commit/artifact/config/adapter/schema/profile），固定 HTTPS /native-evidence/readback 和 /evidence-receipt，公钥 issuer allowed_kinds/有效期。
- NATIVE_EVIDENCE_ATTESTOR_TOKEN / NATIVE_EVIDENCE_REGISTRY_TOKEN：不同 scoped service bearer。配置不能传 arbitrary native URL 或要求 runtime持 private signing key。
- preflight 固定 /native-evidence/capabilities，随机 challenge；Ed25519 readiness绑定全部 binding/profile/kinds、independent-native-http-readback-v1 策略与 exact registry endpoint/status。有效期最多5分钟；本服务签1分钟。
- source registry readiness由 attestor实际认证 GET /source-evidence/ready，检查同 environment/authority kinds +可读 registry，而不是 cash fact。
- production或未显式synthetic testmode：无port、kind不符、namespace不符、preflight失败，**native派发前**拒绝。supply按 stage 单独preflight，未支持的原response capture stage不领取、不发送。
- NativeWorkerOptions.evidencePersistence仍是server-only组合port，可用于受控集成与合成测试；不能从HTTP body注入函数。

## 独立可运行 source attestor

源码：apps/worker/src/native-source-attestor.ts 与独立可执行入口 apps/worker/src/native-source-attestor-main.ts。

~~~text
node --import tsx apps/worker/src/native-source-attestor-main.ts --check-config <absolute-private-config.json>
node --import tsx apps/worker/src/native-source-attestor-main.ts --serve <absolute-private-config.json>
~~~

--check-config只读配置/密钥类型，不连接DB/native，也不安装或迁移。--serve必须显式配置127.0.0.1非特权端口，另由批准的私网TLS/mTLS ingress暴露固定路由。body/response受限，认证失败/未知能力不签。

Source CLI 配置 schema anygrok.native-source-attestor.v1：host/port、binding、allowed_kinds、key_id/issuer、私有绝对 keyfile、native_base_url、registry_endpoint；可选 delegation_secret_directory。

独立环境：

- NATIVE_SOURCE_DATABASE_URL：只读业务库 login；不是 PostgresStore.open，不seed、不写DDL、不初始化状态。显式验证无runtime_state/registry INSERT/UPDATE/DELETE/TRUNCATE、非super/createrole/bypassRLS；通过原envelope digest验证当前registered operation。
- NATIVE_DATABASE_URL仅用于业务库隔离identity guard，绝不连接或查询内核DB。
- NATIVE_SOURCE_READ_KEY：native只读源凭证。source-verifier transport允许固定GET与本人受控login/refresh，不允许Key/native账户/额度写。
- NATIVE_SOURCE_SERVICE_TOKEN / NATIVE_SOURCE_REGISTRY_TOKEN：source入口与独立registry auth。
- Key inventory需独立已批准的 consumer delegation reader；可配置独立 AEAD secret read domain NATIVE_SOURCE_SECRET_DECRYPTION_KEY。原native disabled user拒绝登录/Key管理则不签、不绕过认证。
- Ed25519 issuer私钥只从该独立 source进程配置keyfile读取；普通API、worker不拥有此私钥或registry INSERT权限。

## 来源特定核实

- provision：原 durable native-plan + operation.intent / namespace / consumer owner / group / zero-balance /固定aliasmarker；source自己GET exact user并校status/role/余额/组，才签 native_user_provision。
- account stop/policy/enable：原 stage_command摘要重算、lease/dispatch范围、资源/owner/binding/namespace；source自己GET exactaccount核platform/type/status/组/schedulable与concurrency。
- consumer stop/groups：原relatedconsumer operation与mapping/barrier，source自己GETuser inactive和group restriction。
- inventory/legacy migration/final reread：独立user delegation下全页读取，逐页owner/总数/页数/集合校验；只读获取到的Key ID/group/status才作为签发依据。所有来源命令不接受任意URL。

**不可查回的原 auth-url/exchange/create response、上游 entitlement、drain/cache、native credential destruction及原 credit receipt不是普通GET可证明。**本CLI没有独立 transport-capture实现，因此这些kinds配置直接拒绝，不 advertise。可由独立原 dispatch transport capture port注入真实不可变before/after receipt verifier，不能由worker转述response冒充。生产无该port时相应stage在send前关闭，而不是先发再held。

## 尚未接通的源码集成（非仅外部授权）

存储 owner 于 18:05 更新确认：normalized authoritative replay 尚没有 native_user_provision / supply stage 的专属重放 handler。金融 receipt 的 withOriginalReceiptProposal 不能作任意 after-state 通行证。本阶段解决了实际 source readback 与独立 registry 持久化的先后顺序，但最终真实 PG prepared-unit/aggregate commit 仍会在缺专属 handler 时精确 reject/held。这个状态属于 **尚需开发集成**，不是“全部代码完成只差配置”，不能把 W05/W30/W28 或相关 gap 整包标 closed。

原 claim 若被 prepared-unit gate 拒绝不得发送；此前已经 may_have_sent 的原责任继续保留证据并查询原对象，不重发 native。source attestor 缺 auth-url/exchange/create 原 transport capture 也是实际能力缺口，本 CLI 明确 unsupported，不能只由一份配置使之具备。

## 验证与残余

新增 sourceattestor tests 5项：实际只读native injected fetch、registered intent核验、callerrawFacts不作为证据、未知capture不advertise、真实loopback HTTP认证+readiness、独立Node子进程 CLI --check-config且DB/native not-contacted。

新增 persistence tests 8项：实际配置工厂和attestor/registry injectedHTTP顺序、独立registry先commit再aggregate ready、无port/preflight失败零native发送、错ack/registry中断/namespace篡改/source不匹配不apply、拒私钥与跨kind/namespace。

完整组合结果另见 [phase3测试报告](<native-phase3-tests.json>)。源执行不等于真实PG/mTLS/native来源授权已验；真实资源/支付/凭据/本地DockerWSL均未使用。--serve真实生产部署与PG17角色/迁移/网络ACL未执行，必须另行授权，不能写PASS。原preparedunit/authoritative command integration由root/storage统一集成，本文不声称绕过normalized gate即可正式入账。
