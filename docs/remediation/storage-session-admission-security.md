# Prepared-unit session admission P1 修复

## 修复的攻击条件

公开 actorSessionId + service bearer token 不能代表最终用户身份；调用者提供的 occurredAt 不能复活已过期审批/step-up。本次在独立 verifier 入口及 replay 双层强制验证，不以文档声明替代执行。

- Root ALS 只临时附 sessionProof={token,csrfToken,origin}，HTTPS请求仅 /proposals admission 内存传输。原 token/CSRF 不进 unit、state、DB proposal 或日志。Cookie/Authorization/CSRF输入头被剥离，额外 proposal 字段拒绝。
- verifier 独立 sessionHmacKey 用 HMAC-SHA256(token) 定位 snapshot.sessions 的真实字典键，核 exact session ID、active user、audience、CSRF、预配置 app/ops exact Origin、当前 absolute/idle expiry 和 revoked 状态。ops session 另要求 oidc_mfa 及原 personnel grant 当前 active/未撤销/未过期，issuer、provider subject、user、audience 均一致。只有公开sessionID不成立。
- admission 用 verifier Ed25519 对完整 proposal（input、生成 IDs、revision、state digest、occurredAt、expiry）签名，持久化只有签名与绑定的sessionhash/user/audience/origin。replay必须验证该签名并再次验证当前session，即使有源服务签名也不能跳engine的用户proof。
- 全 proposal occurredAt 只能在 verifier当前时间前30秒至后1秒内，未知或历史日期拒绝。引用approval/evidence/stepup在admission/replay用server now再核；engine先用server now执行隔离shadow检查，再以原固定时钟重演核结果摘要。审批仅过期1秒也不能利用fresh window复活。
- CLI --serve 需 config.sessionHmacKeyEnv 显式引用 identity 域环境密钥，以及 allowedSessionOrigins={app,ops}；不读取原生凭据，不把key放API/worker。

## 接口

NormalizedProposalContext.sessionProof?:{token:string;csrfToken:string;origin:string}。PreparedUnitHttpOptions不新增秘密字段；Root每请求通过ALS传cookie原token、CSRFheader原值和已核Origin。VerifierServiceOptions新增 sessionHmacKey / allowedSessionOrigins / sessionIdleTimeoutMs。缺独立key或origin配置即SESSION_TOKEN_PROOF_REQUIRED，不回退到sessionID认证。

## 本地证据与边界

[最终安全与回归测试：17 passed](<storage-session-admission-release-tests.json>)及[实际 HTTP admission：8 passed](<storage-session-admission-endpoint-tests.json>)覆盖公开ID无proof、猜token、错CSRF/Origin、签后换input、撤销/过期/idle、ops域、历史/未来时钟、过期审批与stepup、秘密字段夹带与头剥离，和原engine/credit重演回归。所有签名/密钥仅合成临时样本；无真实凭据、无PG连接、无迁移、无真实服务部署。结果不外推PG权限或真实身份提供方验收。
