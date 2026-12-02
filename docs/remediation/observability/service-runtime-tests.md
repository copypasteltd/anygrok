# 实际 auxiliary service-runtime 组合测试

范围只新增 [service-runtime.test](<../../../apps/worker/src/service-runtime.test.ts>)，不改任何 production 源码。目标为 root 新 [service-runtime](<../../../apps/worker/src/service-runtime.ts>) 的实际构造与 tick 路径，而不是重新 mock 一个服务入口。

## 真实调用的合成路径

- 四种 profile 构造，未指定/native 委托、非法 profile、环境缺失、native/payment/contact 凭据跨域；所有 constructor/preflight 断言零 fetch。
- observability tick：有独立 policy/activateConfig/activateAlertDelivery 审批，sample 产生告警 outbox；实际 Ed25519 签名 alert receipt 验证，断言 fetch 与 receipt 持久化都在 store transaction 外；本地 snapshot 可以通过 canonical 严格序列化，年龄/lag 不写浮点；非 business_store 源不由 tick 补造 heartbeat。
- 没 alert provider 只 queued；没有 observability policy 为 unknown；只有 HTTP 200 没签名仍 retry/unconfirmed，不假 delivered；closed 后 tick 不写、不网络。
- local profile 实际处理 native 合成 export task，生成真 CSV 和摘要，operation remote_effect=not_sent，无网络。
- payment profile 使用临时 absolute connector policy JSON、本地生成 Ed25519 request/provider keypair、独立注册审批、真实 request signature 检查、真实原始 receipt 签名和 SourceEvidencePersistencePort verifyRawEvidenceReceipt 验证。成功仅证明该本地合成协议，未使用真实商户/凭据/支付/资源，不以 verified=true 返回假结果。
- 缺 signing key/source port、unsafe endpoint、disabled policy、错误 source environment/capability、撤回 connector 审批、缺 receipt signature 负测，不重发资金。

## 本轮发现的具体生产缺陷

首批 25/25 通过后新增 source evidence 凭据跨 profile 负测，发现 local/observability profile 携 SOURCE_EVIDENCE_SERVICE_TOKEN 仍可构造。18:08 与 18:09 实测分别 27/29 与 28/30，通过两条明确失败揭示 isolation guard 缺失。已向 root 报告，测试不删除/放宽，不修改 production。root 已补 profile!=payment 的 token/endpoint guard，测试改为准确断言 Source evidence credentials crossed worker profile。最终 18:10:44 service-runtime30 + alert30 + telemetry33 合计 93/93 passed、exit 0；详见 [机器证据](<service-runtime-evidence.json>)。worker no-emit 受新一轮 native/PreparedUnit 接口生成不同步而 exit 2，无本任务源码诊断，不宣称全 typecheck PASS。

任何合成结果都不代表 production DB durability、真实 notification provider/on-call acceptance、正式支付或 W60 现场验收。无 install、Docker/WSL、内核 DB 或真实网络。
