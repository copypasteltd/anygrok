# 批准后启用的告警投递 connector

本组件只定义 AnyGrok 的固定 HTTPS + Ed25519 原始回执协议，不声称任意真实通知商已支持。没有真实 provider 配置时返回 undefined，原 notification outbox 保持 queued；不能将未配置写成 delivered。

源码为 [alert-delivery](<../../../apps/worker/src/alert-delivery.ts>)，对应 [30 项负向与正向测试](<../../../apps/worker/src/alert-delivery.test.ts>)。本次独占仅这两个新源码文件；未改 [telemetry runtime](<../../../apps/worker/src/telemetry-runtime.ts>) 或 root 主入口。

## 接线

~~~ts
const notify = await createApprovedAlertDelivery(env, store, fetcher?);
// 只将非 undefined notify 注入 createTelemetryRuntime；由 flushNotifications 执行事务外网络。
~~~

签名：

~~~ts
createApprovedAlertDelivery(
  env: NodeJS.ProcessEnv,
  store: Pick<PlatformStore, 'read'>,
  fetcher?: typeof fetch
): Promise<AlertDeliveryNotify | undefined>
alertDeliveryConfigDigest(config): string
~~~

env：ALERT_DELIVERY_CONFIG_FILE 是可信部署方选择的绝对本地 JSON 路径，ANYGROK_ENVIRONMENT 为固定环境。没有配置或合法完整配置 enabled=false 返回 undefined。factory/preflight 仅本地配置读取和 store.read/审批检查，零网络。

## 严格配置

schema_version=anygrok.alert-delivery.v1；config_id；enabled；environment；expires_at；origin（精确 HTTPS origin，不带 credentials/query/hash/path）；path 固定 /v1/alerts；receipt_key_id；receipt_public_key（Ed25519 SPKI PEM 公开验证材料，不含私钥）；receipt_valid_until；max_receipt_age_ms=1000..300000；timeout_ms=10..10000；max_receipt_bytes=256..65536；routes=[{owner_id,channel_ref,runbook_refs}]；approval_ids；approved_digest。未知字段拒绝。

approved_digest 用 alertDeliveryConfigDigest 计算，覆盖全部业务字段，仅排除 approval_ids 与 approved_digest 本身。审批 registry 必须 independently approved：action=activateAlertDelivery，subjectId=config_id，targetDigest=approved_digest，当前未撤回/未过期且 approver active。布尔 verified、任意文档 ref 或只填摘要都不能授予投递权。

## 请求与回执

notify(message, signal) 每次重读固定文件与实时审批/owner/outbox/incident，严格匹配 owner/channel/runbook、notification/incident ID、kind/severity/source observed timestamp。outbox 必须 sending 且有未过期 lease；回执后重新校验相同 fence 和最新配置/批准，避免发送期间撤权、禁用、换 owner 或旧 worker 返回补造送达。

POST 固定 origin + /v1/alerts，redirect:error，Content-Type application/json，Idempotency-Key=notification ID，X-Alert-Request-Digest 为发送 canonical 原字节 SHA-256。正文只含最小事件引用，不含凭据/秘密/Prompt/用户正文。adapter 不重试；通知级有界 retry 由现有 outbox 生命周期负责，不涉及金融任务。

响应必须 HTTP 200 application/json，无重定向。先读取有界原始字节，严格 base64url 64-byte Ed25519 签名头 X-Alert-Delivery-Signature；签名覆盖未经重序列化的响应原字节。再严格解析 anygrok.alert-delivery-receipt.v1，逐项校验 key/environment/config/notification/incident/owner/channel/runbook/event kind/severity/source timestamp/request_digest，status=accepted，delivery_ref 有界安全字符，issued_at/expires_at 与本机时间、最大年龄、key validity 一致。

500/307、签名无效、raw byte 篡改、错绑定、future/过期、过大、超时、abort、审批撤回、owner suspension 或 fence 变化都拒绝返回 accepted=true。异常不回显原配置、网络返回正文或秘密。签名的 accepted 仅证明批准 connector 对此通知受理，不等 owner 已 ack，也不改变业务 unknown/放款/credit/原生调用。

## 实测与外部边界

[原始证据](<alert-delivery-evidence.json>)：本地生成合成 Ed25519 keypair、临时配置、真实签名 bytes、injected fetch 响应。

- 单独 adapter：30/30 passed，maxWorkers=1。
- 联合 adapter30 + telemetry33：63/63 passed，2026-12-02 17:58:36，exit 0。
- worker tsc noEmit / incremental=false / composite=false：exit 0。

未访问真实 endpoint/资源/凭据；未安装依赖、修改 package/lock、启动 Docker/WSL。真实渠道协议/密钥托管、正式 route/轮值 owner、独立 activateAlertDelivery 审批、生产网络和实际送达受理均需单独授权。W53 全外验或 W60 现场运维验证不因本合成测试关闭，状态仍 NOT_RUN/需授权。
