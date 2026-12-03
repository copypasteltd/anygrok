# 原生赠金发放：单次执行、原始回执与独立签名

[English](<bonus-issue.en.md>) · [部署总览](<deployment.md>) · [本轮证据](<../remediation/bonus-native-2026-12-03/README.md>)

## 能力与边界

固定Sub2API提交f53641e53c8da5efd959595c1eac696bdc0a3a57使用通用POST /api/v1/admin/users/{id}/balance加额。原生没有在该响应中提供赠金专用bucket或交易ID；notes不是独立资金事实。原生服务还调用推荐返利hook，其目标设置和实际副作用必须独立审查。

本实现只发送**新批准的正向加额**。平台账批明确source_kind=bonus、refundable=false、earning_eligible=false，不伪称原生存在专用赠金余额。模型请求仍只由Sub2API扣费，平台不写执行余额、不二次扣费。共享余额扣回无法证明只扣赠金，本入口不发送subtract；换币也不拆成两个写请求。历史claimed/held可能已发送，永远不能通过新入口补发。

## 前置批准

现有bonus_subsidy_policy默认保持原样，只有独立批准后增加issue_dispatch_protocol=original_http_single_dispatch_v1，且原始政策契约同时绑定以下bridge对象的摘要：

~~~json
{
  "protocol": "original_http_single_dispatch_v1",
  "classification": "platform_promotion_only",
  "native_bucket": "shared_execution_balance",
  "affiliate_side_effects": "reviewed",
  "original_ack_scope": "transport_response_only"
}
~~~

这只是协议形状，不是已批准配置。bridge的digest必须等于政策native_contract_digest。政策、独立推广预算／来源、财务政策和两名不同审核人的当前批准均由原始registry证明；申请人和受益人不可自批。原生actor、凭据版本、环境、实例、epoch、金额和精确换算都固定。签名runtime policy还需独立native.bonus.issue目标实测，生产拒绝synthetic执行证明。

## 两个隔离进程

| 进程 | 入口 | 权限 |
| --- | --- | --- |
| 专用writer | [bonus-issue-main](<../../apps/worker/src/bonus-issue-main.ts>) | 专用bonus_issue profile、billing加额凭据、低权业务PG、只读source角色、私有永久日志；不加载来源签名私钥 |
| 独立source/signer | [bonus-issue-source-main](<../../apps/worker/src/bonus-issue-source-main.ts>) | 只读业务source/registry、只读原始日志与独立Ed25519私钥；无原生读写凭据，不请求余额GET |

writer配置schema为anygrok.bonus-issue-runtime.v1，严格字段：binding、actor、contract_digest、credential_version_ref、writer_instance_id、native_runtime_policy_path、evidence_runtime_config、source_endpoint、journal_path、tick_ms。所有文件为操作者选定绝对路径；source_endpoint固定HTTPS /native-evidence/bonus-candidate；journal_path以.runtimestate结尾；tick_ms为1000—60000。原生baseURL从精确签名runtime policy读取，scope只能为native.bonus.issue。

writer环境只放BONUS_ISSUE_BILLING_KEY、JOURNAL_HMAC_KEY、SOURCE_TOKEN、ATTESTOR_TOKEN、REGISTRY_TOKEN、VERIFIER_ENDPOINT、VERIFIER_TOKEN、DATABASE_URL、SOURCE_DATABASE_URL、NATIVE_DATABASE_IDENTITY、CAPABILITY_PUBLIC_KEYS（均有BONUS_ISSUE_前缀）。可选CONFIG只为配置引用。mutable/source数据库必须是同一业务库的不同角色与口令，原生DB地址仅用于身份隔离比较，不连接原生DB。SOURCE_TOKEN与ATTESTOR_TOKEN可对应同一个来源服务；billing凭据必须与服务凭据、HMAC密钥分离。

source配置schema为anygrok.bonus-issue-source.v1：binding、issuer、key_id、private_key_path、host=127.0.0.1、port、native_base_url、registry_endpoint、runtime_policy_path、journal_path、actor、contract_digest、credential_version_ref、writer_instance_id、max_capture_age_ms（1000—300000）。source环境为NATIVE_SOURCE_DATABASE_URL、NATIVE_DATABASE_URL（仅身份比较）、NATIVE_SOURCE_SERVICE_TOKEN、NATIVE_SOURCE_REGISTRY_TOKEN、NATIVE_SOURCE_BONUS_JOURNAL_HMAC_KEY、NATIVE_SOURCE_BONUS_CAPABILITY_PUBLIC_KEYS；拒绝writer/native读写和付款秘密。

~~~sh
node --conditions=production apps/worker/dist/bonus-issue-main.js --check-config ABSOLUTE_WRITER_CONFIG
node --conditions=production apps/worker/dist/bonus-issue-source-main.js --check-config ABSOLUTE_SOURCE_CONFIG
~~~

check-config只解析公开配置，不读签名私钥、打开日志、连接数据库、请求原生或证明就绪。部署者完成私有文件ACL、审查迁移005、精确签名政策与registry配置后，分别使用--serve显式运行。writer先创建私有日志和永久.initialized标记；source只读打开，缺失绝不初始化。若来源尚未就绪，writer启动会安全拒绝但保留日志，启动source后再重启writer；这不发送命令。source loopback后使用受控TLS/mTLS入口。不要把原始日志、HMAC密钥或签名私钥提交仓库。Windows文件fsync与原子rename不冒称断电后的目录元数据强持久保证，目标宿主须验收。

## 原始执行流程

1. 新政策与claim把协议写入原始intent摘要，旧命令没有dispatch_admission=available，不能发送。
2. 本次writer永久预留command、actor/idempotency identity、精确请求与随机admission；再提交bonus_dispatch_reserve规范化提案及不可变事件。只有本次明确赢得新预留且提交ACK明确成功，才可继续。
3. 原生adapter再次永久预留transport fingerprint。等待日志锁／fsync后重新读当前政策、审核、owner、风险和独立原始registry，用最新时钟检查，再允许一次固定POST。
4. 私有callback验证原请求、目标、原生成功包络和用户身份，保存原始HTTP200响应字节、SHA-256和时间。余额字段仅作响应字段验证，不和前后余额求差。原始响应可能含个人字段，永不返回公开API。
5. 独立source从自己的权威业务状态、原始registry与只读日志重建候选，重复核对当前授权。签名只证明这次原始HTTP加额成功，不生成上游交易ID。native_operation_ref以native-http-operation标识capture-derived引用。
6. 签名原文经独立registry校验与持久化，既有bonus_apply权威重演后原子生成不可退款、不可普通分成账批和配平journal。source age不会因重新请求候选续期。

崩溃、ACK丢失、日志状态不确定、提交不确定或原始响应缺失均保持未知，重启不重发。未知原单永久保留，但有界轮转扫描不会挡住后续独立批准命令。单笔恢复只查询自己的command，不把其他待处理命令改为hold。

## 仍需验收

[相关140项回归](<../remediation/bonus-native-2026-12-03/final-exact-request-regression.json>)使用合成HTTP、独立测试签名、真实本机日志及fake SQL，不能替代真实PostgreSQL迁移/角色/并发、原生加额与推荐返利副作用、推广预算、商业/财务批准。生产保持HOLD。扣回／换币只保留既有原始凭证处理，本入口没有新的发送能力。界面未变，不使用旧截图冒充真实赠金执行。
