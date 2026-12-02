# W06 — 首名正式运营人员的离线双人签名初始化

## 交付与不代表的事实

[脚本源码](<../../scripts/bootstrap-operations.ts>) 提供正式运营人员没有入口、无法先登录审批政策的空域初始化路径。它不是默认管理员后门，也不把本机生成的签名当成真实人类批准。产品代码**只验签，没有签名/生成批准键的功能**。批准者的私钥在各自独立的人类管理流程中使用，不由此脚本获取、生成或保存。

[本地测试源码](<../../scripts/bootstrap-operations.test.ts>) 为测试创建的 Ed25519 keypairs 仅在进程内存和临时 fixture 中使用；测试通过不等于真实批准。没有连接任何真实数据库或 IdP，没有使用真实人员、凭据或支付。

[机器可读测试证据](<bootstrap-test-results.json>)：15 tests / 1 file 通过；standalone TypeScript no-emit 通过。原身份 71 tests 的证据与边界见 [身份交接](<auth-handoff.md>)。新增 WebAuthn grant 的 verified_at、challenge_hash 均在真实 SimpleWebAuthn 验签之后写入原事务，未由 expires_at 反推验证时间。

## 允许写入的最小初始化范围

必须是 schemaVersion=1、demo=false、revision=0，且**所有字典和审计数组完全空**的业务身份域。已有 owner、用户、会话、配置、经济主体、审计、相同初始化记录等一律拒绝，不覆盖、追加特权或静默幂等重发。

验证通过后原子事务只创建：

- 一位受固定 trust 约束的首名 ops 用户，roles 只有 staff:assigned，唯一 personnel grant 的权限等于 artifact 签名的精确权限；不是 admin、operator 或通配权限。
- requester 与两名批准者的审计主体（roles=[]，无 personnel grant、session 或登录凭据）。不能据此进入运营会话。
- 已签确切 identity policy、OIDC config、personnel grant 对应的审批记录和两位独立 authority 的 human_attestation 证据。EvidenceRegistry 的 verifier 每次实际重新验相同 artifact 签名并对比完整 receipt，不接受 HTTP approved/verified。
- configArtifacts 中的签名 envelope/摘要/来源文件审计 marker，以及 append-only 初始化审计。marker 不作为 executable runtime config，不借用金融 inbox。
- 可选 first_factor_bootstrap：仅给同一受批准 ops subject / audience=ops / policy version 的一次初始 WebAuthn 登记预批准 gate。**不创建 challenge、credential、已注册因子、step-up grant 或会话**。后续仍需真实 OIDC MFA 登录及 SimpleWebAuthn 注册验证。

脚本不创建 consumer、supplier、余额、Key、journal、native mapping、金融权限、native resource、生产会话或因子秘密。权限硬上限限定为初始化治理/安全/配置；finance/native/wildcard 不在该上限中。

## 固定 trust 与双签格式

源码导出 bootstrapTrustSchema、bootstrapPayloadSchema、bootstrapEnvelopeSchema 作为严格格式来源。所有对象 additional fields 均拒绝。

部署者必须预先提供本地 trust 文件，并通过独立部署配置固定其**原始文件 SHA-256**（OPERATIONS_BOOTSTRAP_TRUST_SHA256）。Trust 包含：

- 环境和 validity interval、最大 artifact 生存期。
- 精确业务数据库无凭据绑定摘要、app/ops HTTPS origins。
- 固定 OIDC issuer/client_id/required_acr/required_amr。
- 首名 operator 的平台 UUID、OIDC provider_subject、可授权限上限。
- 至少两个人员 UUID、彼此不同 key_id 与 Ed25519 public JWK、有效期。相同 public key 换名字仍拒绝。
- requester_person_id，与 operator、两个批准人均不同。

artifact payload 明确 scope=operations_initial_bootstrap，签完整部署绑定、policy/config 全正文和摘要、operator/权限/期限/grant IDs、可选因子预批和 target_digest。Envelope 必须恰好两条 decision=approve 的独立签名；person/key 不重复且均匹配固定 trust。时间、issuer、MFA、subject、权限或任何政策正文改变都使签名/摘要或 trust 检查失败。

签名原文由导出函数 bootstrapApprovalMessage(payload, approval_without_signature) 定义：

~~~text
canonical({
  context: anygrok.operations-bootstrap.approval.v1,
  artifact_digest: SHA256(canonical(full_payload)),
  artifact_id,
  key_id, person_id, decision: approve, approved_at
})
~~~

签名算法为 Ed25519，对 UTF-8 原文直接签名，输出 base64url signature。此文不提供生产私钥、示范预签批准文件或任何自动签名命令。

## Dry run 与显式 apply

默认仅本地读取严格限长的 regular file，拒绝符号链接/UNC artifact 路径；核查固定 trust digest、双人签名、环境/DB绑定等后输出摘要。**不开 createStore，不连接数据库，不改文件或注册事实。** 未连接时 empty_domain_check=not_connected，不虚称已核查远端为空。

调用使用现有本地 TypeScript runner，不 install、不改根 package scripts：

~~~bash
node --import tsx scripts/bootstrap-operations.ts --artifact /absolute/local/operator-approved-artifact.json
~~~

实际 apply 必须由用户另行授权，然后在操作者控制的环境显式配置：

- ANYGROK_MODE=native、STORE_DRIVER=postgres、ANYGROK_ENVIRONMENT。
- ANYGROK_OPERATIONS_BOOTSTRAP=allow-empty-domain。
- OPERATIONS_BOOTSTRAP_TRUST_FILE：独立批准并固定的本地绝对路径。
- OPERATIONS_BOOTSTRAP_TRUST_SHA256：该文件精确 raw-byte sha256: 摘要。
- OPERATIONS_BOOTSTRAP_ARTIFACT_SHA256：artifact 文件精确 raw-byte 摘要。
- OPERATIONS_BOOTSTRAP_EXPECTED_DIGEST：规范化完整 payload 摘要。
- APP_ORIGIN、OPS_ORIGIN、IDENTITY_POLICY_JSON、OPS_OIDC_CONFIG_JSON：与 artifact 全匹配。
- DATABASE_URL、NATIVE_DATABASE_URL：独立业务/内核数据库身份；只连接业务库，不连接内核库。
- SESSION_HMAC_KEY：正式配置必需，脚本只校验配置、不生成或输出会话。

~~~bash
node --import tsx scripts/bootstrap-operations.ts --artifact /absolute/local/operator-approved-artifact.json --apply
~~~

脚本在上述所有前置通过后才动态导入并调用业务 createStore；在单个 store transaction 内再次验签、检查最新空域并应用 detached 推导结果。数据库 role/isolation/原审计与 storage 门禁仍生效；没有绕过 financial prepared-unit 的分支。正常身份 bootstrap gate 由 storage owner 保持 identity lane，非金融 feature-gate/inbox。

apply 若回执丢失或 COMMIT_UNCERTAIN，不换 artifact 或脚本重置用户；只能在批准的只读核验下查原 artifact_id / configArtifacts marker / audit 与人员 grant。再次运行遇非空域会拒绝。

## 独立 replay helper

verifyOperationsBootstrapTransition(before, envelope, trust, binding, now, source) 是纯实现：从原 before + 固定 trust + 两个真实签名推导 after 和 facts，不接受外部 after JSON，不进行网络请求。此函数可供独立 verifier 重新校验初始身份变更。确定性的证据/audit IDs 来源于 artifact ID，不用随机 ID 破坏可重演性。

**范围限制**：该 helper 只覆盖初始化事件；它不是普通 OAuth / WebAuthn / 联系人所有后续身份事件的统一 independent source-replay verifier。普通身份 direct typed auth/session lane 与是否覆盖全部 normal transition 应由 root/storage 分开记录，不能拿此 bootstrap helper 冒充整个生产身份 replay 已验收。

## 测试与外部待批准项

~~~bash
node node_modules/vitest/vitest.mjs run --config docs/remediation/bootstrap-vitest.config.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=docs/remediation/bootstrap-test-results.json
node node_modules/typescript/bin/tsc --noEmit --target ES2023 --module NodeNext --moduleResolution NodeNext --strict --skipLibCheck --esModuleInterop --types node scripts/bootstrap-operations.ts
~~~

测试包括：双签正向、两独立 authority、相同 key 冒名、requester 自批、错/缺签名、未信 key、过期/未来/错环境/错 DB/origin、MFA/subject/issuer/policy/因子 scope 篡改、finance/wildcard 权限扩大、非空/重放拒绝、确定性 replay、拒 injected after、defaultdryrun无DB、apply 缺授权无DB，以及完整授权的 in-memory apply。临时文件在 finally 清理。

本机合成验证 **PASS**；真实人类两人批准、可信 keyring 发放/保管、正式 DB apply、真实 OIDC MFA 登录和真实浏览器 WebAuthn 注册均 **NOT_RUN / 待外部授权**。W06/GAP-102/152/188 的“无正式首名运营引导入口”源码缺口因此有受控实现，真实部署验收仍不能标 PASS。
