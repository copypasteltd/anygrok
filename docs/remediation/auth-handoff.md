# AnyGrok v0.5 — 身份与通知整改交接

## 事实边界

本次负责 API 身份/安全独占范围，以及经 root 追加授权的联系人秘密存储、独立通知 worker 新文件。先读了历史 consolidated review 的 W-02～W-11、W-15 和原需求/身份与安全技术文档；历史 review 原件未改。

只使用已安装依赖和本地合成身份、ES256/Ed25519 密钥、HTTP fixture、临时加密文件。没有 Docker/WSL、install、内核数据库访问、真实 X/IdP/联系人/邮件/短信/资源/支付/凭据调用。以下 PASS 限定为本地源码与合成测试，不是外部授权或生产验收 PASS。

## 最终验证

[机器可读 Vitest 结果](<auth-test-results.json>)：**9 文件 / 71 tests 全部通过，exit 0**，命令为：

~~~bash
node node_modules/vitest/vitest.mjs run apps/api/src/auth-service.test.ts apps/api/src/config.test.ts apps/api/src/identity-service.test.ts apps/api/src/ops-auth.test.ts apps/api/src/webauthn-service.test.ts apps/api/src/contact-channel.test.ts apps/api/src/contact-secret-store.test.ts apps/worker/src/notification-runtime.test.ts tests/integration/webauthn.test.ts --maxWorkers=1 --minWorkers=1 --reporter=default --reporter=json --outputFile=docs/remediation/auth-test-results.json
~~~

- auth 11、config 13、identity 7、OIDC 8、WebAuthn 9、contact 7、contact secret 3、notification 8、既有 WebAuthn integration 5。
- 真实本地 Node ES256/COSE 注册和 assertion 经 SimpleWebAuthn 验签；真实本地签名 OIDC JWT 经 jose 验证；联系人/通知 Ed25519 JWT 经服务器固定公钥验签，不以客户端布尔 verified 替代。
- Windows 私有目录/文件 ACL、AES-GCM/AAD、到期秘密、只读 worker reader 测试在本机实际执行通过；未用生产目录或密钥。
- 最后 API no-emit typecheck **exit 0**。worker no-emit 当时 exit 2，仅并行 payment-runtime 的 currency_code/currency_config_id/monetary_scale_version_id 六处声明不一致；新通知 runtime/reader 无诊断。不能把该 worker 项整体写 PASS，root 仍需集成复验。
- 所有启动的后台 jobs 均已收集。较早测试失败（冷启动超时、storage evidence revoke 不兼容、typed error 断言、reviewer 因子计入全局数量）已具体调查/修正并重跑；没有跳过或降低验签断言。

## 九组源码缺陷与修复

1. **能力事实**：固定 schema_version=1、部署 environment、精确政策版本/摘要、审批和 EvidenceRegistry 决定 X/OIDC/WebAuthn 就绪；旧 xApproved 布尔单独不能启用。browser-context 发布 enabled/reasons、固定授权 origin、可读协议正文。
2. **回跳/会话契约**：精确站内路径白名单，拒绝外链、编码/查询/dot-segment 绕过；返回 login_session_id；发起登录按浏览器/已有会话、幂等键、请求摘要复用同一事务；临时 state URL/verifier 加密。
3. **OAuth 验证/终态**：X 检查 bearer、最小 scope 集合，事务 CAS awaiting→exchanging→completed/failed/cancelled/expired/result_unknown；不在网络未知后重换 code。回调 303 清敏感 query，不将 error_description/code/token回显到结果页。
4. **稳定 subject/name80/来源**：同 provider subject 唯一关联，不凭昵称/邮箱合并；新 app 用户只有 registered，消费资格通过 root 的获批 domain port；X 名称遵循 UserView 80 UTF-16 限制；来源资料与用户可编辑名称分离，记录 observed_at/last_login_at。
5. **平台同意 provenance**：首次注册必须提交获批平台协议版本/摘要/accepted；政策正文 SHA-256 与 exact text 一致；不可变协议历史保存 accepted_at/source/protocol/login_session_id/policy_version，不能拿供给模拟协议代替。
6. **会话活动/旋转**：日期损坏 fail closed；写 lastSeenAt 与兼容 lastSeen；仅最小浏览器/设备分类，不存完整 UA/IP。登录旋转原 cookie；提权旋转原子迁移刚验签且绑定意图的 grant，其他旧 grants 消费；key/policy 换版使旧 session 失效；logout 必须活会话，提供原 cookie 状态核验方法。
7. **认证/授权分离**：app suspended/closed 仍能成为合法 actor，供 root 的只读历史/安全/support 门禁使用；身份敏感写拒绝受限人。ops 则持续要求 active、固定 origin、可信人员 grant、独立 cookie。
8. **WebAuthn bootstrap/异常回收**：正常产品方法可申请→独立有证据审批→一次 reservation→真实注册。pending 到期可释放；verifying/result_unknown 不因时钟释放。确定验签失败可释放；commit 不明保留 unknown；UV/RP/origin/challenge/user/session/audience/counter CAS 均重查，counter 异常入 risk/outbox。
9. **因子/恢复/人员认证**：因子可列表并受控撤销，最后因子需恢复；恢复申请不认证昵称，证据至少两独立 authority，经办与复核分离、审批冷却、当前权限复核及 exact step-up 后撤销旧 sessions/grants/factors。正式 ops 固定 issuer/client/JWKS/endpoint、state PKCE nonce、签名算法 audience/azp iat/exp/auth_time/acr/amr；可信 subject→获批 personnel grant，拒前端 roles。

## W15 第二阶段已补源码

- 联系渠道 create/list/request-verification/verify/revoke；state 只保存 masked_destination、独立秘密引用、主体/渠道绑定 HMAC 摘要、状态/来源，不保存完整个人地址。
- [API 独立加密秘密存储](<../../apps/api/src/contact-secret-store.ts>)：AES-256-GCM，AAD=完整 contact ref、独立目录/密钥、no-clobber 原子发布、目录及文件 ACL 验证、带认证 expiry、close 清 key。没有配置则关闭；不自动放宽 ACL。
- [只读通知秘密 reader](<../../apps/worker/src/notification-secret-store.ts>)：独立 worker，不 import API，不读 native refs，不提供写/删除能力，验证相同格式/AAD/expiry/ACL。
- provider 已签名收据必须绑定 user/channel/kind/verification_request_id/destination_digest/purpose/environment/provider/time；不能自行说已验证。一次 challenge、重放 fence，注册 kind=contact_channel_verified 的 provider_signature 证据。
- [独立通知 runtime](<../../apps/worker/src/notification-runtime.ts>)：固定 HTTPS origin + 两个 POST 路径及一个 GET 查询路径，出站 HMAC 签名；永久 may_have_sent fence 后只 GET 原单、不重 POST；已送达挑战不等于已验证联系人，必须独立 signed verified 证明。
- mandatory security/contract/financial 不受 marketing opt-out 影响，marketing/product_updates 在发送侧检查当前偏好；无已验证渠道保持 awaiting_verified_channel。只有正确 signed delivered receipt 才标 delivered，不把 HTTP 200、outbox、accepted 冒充送达。
- ops bootstrap/recovery 列表补正常 getter；三类敏感 review 方法都服务端消费 exact intent-bound step-up，不止 frontend 先弹验证。

## 路由与服务接口

[身份严格 schemas 与 manifest](<../../apps/api/src/identity-service.ts>) 是新增路由/请求体唯一交接清单，root 已收到接线消息。所有写经 root 的 Origin/CSRF/header/idempotency wrapper，方法内在事务中继续重查当前政策/权限/证据。

| operationId | method/path（省略 /api/v1） | 输入或作用 |
|---|---|---|
| requestAuthenticatorBootstrap | POST /me/authenticator-bootstrap-requests | reason_code |
| listAuthenticatorBootstrapRequests | GET 同上 | 本人列表 |
| listOpsBootstrapRequests | GET /ops/identity/bootstrap-requests | 获准审核队列 |
| reviewAuthenticatorBootstrap | POST /ops/identity/bootstrap-requests/{id}/review | decision,expected_digest,reason_code,evidence_refs + step-up |
| revokeAuthenticatorBootstrap | POST /me/authenticator-bootstrap-requests/{id}/revoke | reason_code；unknown 不可取消 |
| listAuthenticators | GET /me/authenticators | 本人公开白名单 |
| revokeAuthenticator | POST /me/authenticators/{id}/revoke | reason_code + 另一因子 step-up |
| requestPublicRecovery | POST /auth/recovery-requests | user_id,contact_channel_ref?,reason_code；匿名 preauth CSRF，只 pending |
| requestRecovery | POST /me/recovery-requests | contact_channel_ref?,reason_code |
| listRecoveryCases | GET /me/recovery-cases | 本人历史 |
| listOpsRecoveryCases | GET /ops/identity/recovery-cases | 获准审核队列 |
| reviewRecovery | POST /ops/identity/recovery-cases/{id}/review | supplement/reject/recommend_approve,expected_digest,reason_code,evidence_refs + step-up |
| approveRecovery | POST /ops/identity/recovery-cases/{id}/approve | expected_digest,reason_code,evidence_refs + 独立 reviewer step-up |
| executeRecovery | POST /ops/identity/recovery-cases/{id}/execute | expected_digest,reason_code + step-up |
| createContactChannel | POST /me/contact-channels | kind=email/sms,destination；目的地仅转独立 secret port |
| listContactChannels | GET /me/contact-channels | 仅 masked/ref/状态，不含 secretref/digest/地址 |
| requestContactVerification | POST /me/contact-channels/{id}/verification-requests | reason_code；unknown 永久返回原 request |
| verifyContactChannel | POST /me/contact-channels/{id}/verify | receipt（provider Ed25519 JWT，非前端 verified） |
| revokeContactChannel | POST /me/contact-channels/{id}/revoke | reason_code + exact step-up |

[AuthService](<../../apps/api/src/auth-service.ts>) 保留既有接口，并提供 logoutStatus、rotateSession(req,reply,stepUpId?)；constructor 的 fetch/now/provisionConsumer 可注入。root 将 approved provisioning domain port 注入，503 政策不足不撤销身份注册；consumer 仍 absent，有真实阻断原因。

[OpsAuthService](<../../apps/api/src/ops-auth.ts>) 提供 begin/complete；root routes POST beginOpsLogin /auth/ops/sessions、GET completeOpsLogin /auth/ops/callback。回调使用独立 Lax preauth binding，不借 Strict 主 cookie。

[WebAuthnService](<../../apps/api/src/webauthn-service.ts>) 保留四方法；root 在 enrollment 完成合并 rotateSession，在 verifyStepUp 完成合并 rotateSession(req,reply,step_up_id)。frontend 必须更新 csrf_token 后再提交原意图；不让迁移后的 grant 绑定旧 session。

## 政策/人员事实契约

[固定配置 schema](<../../apps/api/src/config.ts>)：IDENTITY_POLICY_JSON / OPS_OIDC_CONFIG_JSON 明确 schema_version:1、environment，native 必须 ANYGROK_ENVIRONMENT。身份政策版本化 TTL、key_version、X client/redirect/scope、协议正文、WebAuthn 动作/恢复标准、通知 provider 公钥/固定 origin。

[审批摘要/校验 helper](<../../apps/api/src/auth-lifecycle.ts>)：
- identityPolicyDigest=commandDigest(identityPolicy,{params:{},body:policy 去 approval_id})；审批 action=activateIdentityPolicy，subject=version；证据 kind=identity_policy、同 subject/digest/environment。
- opsOidcDigest 类似，action=activateOpsOidc，kind=ops_oidc_config。
- personnelGrantDigest 完全匹配 root canonical SHA-256({subject_id,issuer,provider_subject,permissions,expires_at})；approval_ids action=grantPersonnel + evidence_refs kind=personnel_identity，当前撤权/证据撤销/过期立即拒绝。
- notification policy 在身份政策批准摘要内，不可只用 endpoint 已配置布尔绕过；worker 解析完整同一政策并核查原审批/证据。

## root 集成提醒

1. merge identity capability entries，不能把 generic action 可用当 provider 已获批。contact action 还必须实际 secret runtime 可用。
2. 所有新敏感 review 的 requiresStepUp=true，root extended contract 与 service method 一致；未授权 action 必须保持 off。
3. public recovery/start/login/callback分别按批准 CSRF/幂等/速率策略，callback 专用 state 例外。所有异常回调应 no-store，无 code/token 日志。
4. 联系人完整目的地和 provider JWT 不进普通 command input/result/audit/log；root wrapper 只保留摘要和安全 DTO。
5. API factory=createContactSecretRuntime(env)；worker factory=createNotificationSecretReader(env)。CONTACT_SECRET_DIRECTORY、CONTACT_SECRET_KEY_BASE64 是专用联系人域，不复用 native secret/key。ACL 不安全或缺配置停止启用。
6. worker NotificationRuntime({store,policy:fullIdentityPolicy,environment,secrets,requestSigningKey,fetch?,now?})；close 清签名 key，独立 notification profile 不能借原生管理权限。
7. 通知队列/accepted/delivered/verified 是四种不同事实。无真实 provider 授权不能把合成 delivered 测试写成现实送达。

## W06 首名运营初始化补充

另已补[离线双人签名运营 bootstrap](<operations-bootstrap.md>) 与[15 项纯测试证据](<bootstrap-test-results.json>)。固定 trust/keyring/env/subject/MFA/权限/DB绑定，defaultdryrun 无 DB；--apply 还需显式授权并只允许全空 native 域。可选 first-factor 只预批登记，绝不发 session 或假 credential。真实 DB apply、人员签名批准与 IdP 尚未执行。

## gapId 范围与尚未外部验收

**本 scope 源码已覆盖并有本地负向证据**：GAP-080/081/083/094/096/098/105/106/107/108/187；其中 107/108 是这轮第二阶段联系人验证与真实软件发送端口完成，现实渠道投递仍 NOT_RUN。

**共享接线/本地集成后才能由 root 关闭完整 gap**：GAP-079/082（前端按钮/契约/路由）、GAP-085（获批建户 port）、GAP-089/090/091/092（domain 会话列表/命令 wrapper/frontend 广播）、GAP-093（版本化 TTL/key/旋转已有，部署轮换验证未运行）、GAP-095/097（WebAuthn/因子恢复 UI 与浏览器验证）、GAP-100（restricted actor 已实现，domain guards root）、GAP-102/152/188（正式 OIDC/人员服务已有，真实 IdP 未运行）、GAP-109（导航与偏好 UI frontend）。

**不在本 scope 闭合**：GAP-001/086/087（native provisioning worker/秘密/回读）、GAP-016/194（native secret TTL/JWT cache 版本等）。

仍需独立外部授权：X 应用/最小 scope/部署 callback，固定真实 IdP/JWKS/MFA、人员入职权限审批、平台法律文本与身份/恢复/privacy/notification政策、专用通知 provider 协议公钥与签名请求密钥、真实邮件/短信权限、TLS/business PostgreSQL 并发与 commit-loss、浏览器真实 passkey、native 开户政策/秘密/隔离 worker/readback。**全部外部项目 NOT_RUN，不是 PASS。**
