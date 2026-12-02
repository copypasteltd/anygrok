# W53 / W59 / W62 第二阶段实现交接

日期 2026-12-02。源码范围：新增 [API telemetry](<../../../apps/api/src/telemetry.ts>)、[telemetry tests](<../../../apps/api/src/telemetry.test.ts>)、[worker telemetry runtime](<../../../apps/worker/src/telemetry-runtime.ts>)、[只读恢复预检](<../../../scripts/observability-restore-plan.mjs>) 与 [分层证据分类](<../../../scripts/observability-evidence-report.mjs>)。第一阶段 context/query/export 已冻结未再修改；app/main/governance/schema 由 root 接线。本阶段没有 install/lock/package 修改，没有真实网络/支付/资源/凭据、内核 DB、Docker 或 WSL。

## GAP 对应与不能外推的范围

| 工作包/gap | 本地实现与合成验证 | 未完成或外部边界 |
|---|---|---|
| W53 GAP-137/138/167 | Pino 真正结构化日志；W3C request trace、request/op/audit refs、HTTP/DB/queue 本地 spans、真实结果 histograms；业务积压/扫描 lag/出款/结算指标；源心跳独立失联 unknown；批准 policy 阈值、incident dedup/owner ack/recover/reopen、通知 outbox/fencing | 尚非 OTel SDK（未安装且未安装依赖），OTLP HTTP JSON port 不冒充 SDK；生产 collector/channel/readiness/DB/queue 跟踪与实际受理另需授权验收 |
| W59 GAP-051/140 | 复用 storage 验证 port，真实所选本地 archive 字节 SHA/size + manifest/责任/审计锚核对，readonly CLI 与负向路径/输入限制 | 不提供/不执行真实 backup/restore、解密、删除、native DB/渠道查询，不声称正式灾备完成或 RPO/RTO PASS |
| W62（observability 子范围） | 显式 case/layer/版本/退出码/产物 hash 的只读分类；未执行/缺失层不计 PASS | 不把 broad W62 数十 TC/AC/ND 由本套件全部关闭；caller evidence authority 未独立认证 |

## 稳定公共签名

~~~ts
createTelemetry(config: TelemetryConfig, deps?: TelemetryDependencies): Telemetry
parseTraceparent(value: unknown): {traceId:string;spanId:string;sampled:boolean} | null
registerTelemetryHooks(server: FastifyInstance, telemetry: Telemetry): void

telemetry.attach(request, {operation_id?,audit_ref?,event_id?,case_id?}): void
telemetry.requestReferences(request): {trace_id,span_id,request_id} | null
telemetry.observeRequest(request, asyncHandler): Promise<T>
telemetry.observe({kind:'db'|'queue'|'worker', task, refs?}, work): Promise<T>
telemetry.businessGauge(metric, value|null, observedAt, 'known'|'unknown'): void
telemetry.metrics(): string
telemetry.flush(): Promise<void>
telemetry.close(): Promise<void>

createTelemetryRuntime({now,id?,environment,demo,telemetry,notify?,deliveryTimeoutMs?})
runtime.recordSource(state, source, 'healthy'|'degraded'|'unavailable')
runtime.sample(state): BusinessHealthSnapshot
runtime.acknowledge(state, actor, incidentId, reasonCode): DomainRecord
runtime.claimNotifications(state, maximum?): NotificationClaim[]
runtime.completeNotification(state, claim, receipt|null): boolean
runtime.flushNotifications(storePort, maximum?): Promise<{delivered,unconfirmed}>
runtime.recoverNotificationLeases(state): number
~~~

worker 仅依赖 WorkerTelemetryPort 结构注入，不跨 app rootDir 导入 API 实现。storePort 只有 transaction(fn)，通知流程 claim transaction commit → transaction 外 transport → fenced result transaction，不能把网络等在 DB lock 中。通知 port 非业务资金 adapter。

## policy 与健康语义

要求 gates.observability_policy 指向 active configs observability_policy，config.environment 同 payload/deps；payload digest、有效期和独立 activateConfig 审批 registry 全检查。payload：environment/expires_at/heartbeat_stale_ms/sources/rules。rule 只允许 id/metric/threshold/comparison/severity/owner_id/channel_ref/runbook_ref/for_ms/resolve_after_ms。threshold 为安全整数、ID/metric/refs 有界；不接 arbitrary URL/body/secret/verified 标志授权。

源允许 business_store/native_read/queue/telemetry_export/audit_store/notification_delivery。source_observed_at 独立于 evaluated_at；sample 不刷新探针。store heartbeat 失联则依赖 state 的值 null/unknown，不制造 0；usage 无 scan 水位也 unknown；源统计完整性不由健康绿灯推断。

## 验证

完整命令、stdout/stderr、exitCode 在 [测试证据](<test-evidence.json>) 和 [原始日志](<tests.log>)。本套件 33 tests（含200生成W3C parser用例），Fastify inject、Pino真实输出、local-only injected collector/notification、合成灾备文件与 native Node24 --import tsx CLI。测试不等生产安装验证。

- 本套件最终 33/33 通过，maxWorkers=1。
- API no-emit typecheck exit 0。
- worker no-emit typecheck 如仍受其它 scope 的 adapter connector/supply d.ts 开发诊断影响，原样记录，不声称全 PASS；telemetry-runtime 未报诊断。
- 早期 plain node CLI 源码 .js resolution 失败已定位，正式文档改用已安装 tsx import，CLI 合成正测已真实执行。--apply 故意拒绝为 exit2 / restoration_attempted:false。

最终集成由 root 审核 diff、接线并跑相关集成测试。参考 [Runbook](<runbook.md>)。外部 SDK/collector、正式阈值/轮值/渠道、依赖探针、真实备份权限和灾备演练仍 NOT_RUN/需授权，绝不写 PASS。
