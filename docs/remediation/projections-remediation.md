# W20–25 / W57：查询投影与本地导出修复交接

日期：2026-12-02。验证范围仅本地合成测试；未使用真实资源、支付、凭据、内核数据库、Docker 或 WSL，未安装依赖，未改历史评审。

## 变更边界

本任务仅修改 [Context](<../../packages/domain/src/context.ts>)；新增 [分页](<../../packages/domain/src/pagination.ts>)、[用量投影](<../../packages/domain/src/query-projections.ts>)、[导出服务](<../../packages/domain/src/export-service.ts>) 与 [负向测试](<../../packages/domain/src/projections-remediation.test.ts>)。公共类型、状态升级、HTTP/worker/engine/index/前端接线由对应 owner 集成，本任务未直接修改其文件。

现有路由保持：GET /consumer/usage、GET /consumer/usage-summary、GET /supply/accounts/{id}/usage；POST /consumer/usage-exports；GET /exports/{id}、GET /exports/{id}/content。统一挂载前缀仍为 /api/v1。独立详情 operationId 为 getUsageDetail，由 root 加 /consumer/usage/{id}。

## 源码级已补齐

| gapId | 本地源码与测试结果 | 范围限制 |
|---|---|---|
| GAP-031、GAP-047（cursor 部分） | HMAC-SHA256 签名 cursor，绑定 owner/audience/consumer/supplier/environment/path/filter/schema/sort，以及固定 membership 内容摘要与截止时间；固定投影 rows 存 querySnapshots，不重算变化全局 offset | HTTP/DB 持久化与 CORS headers 的端到端验收由 root；不是 native 自带游标 |
| GAP-039 | 半开 UTC 窗口；Money 按 currency + scale + measurement status 分桶；全 null 保持 unknown/null，null+known 的 known subtotal 不冒充完整总额；可同 snapshot_id 从明细重建 | proven_posted_amount 保守 null：未凭 receipt 存在性或 financial_posted 布尔制造独立确认 |
| GAP-036、GAP-037、GAP-061 | 创建时冻结 projection/owner/audience/window/model/state/其它过滤/原结算单/rows/coverage/format 与摘要；真实 CSV 与 JSONL；窗口、条数与字节限制；结算导出限定指定单据与周期 | 结算分录没有可靠逐项发生时间，因此部分周期请求明确拒绝，不伪造日期切片 |
| GAP-173（下载职责撤权部分） | 创建、生成、状态和下载重验原业务权限、owner/audience、原 session、状态与范围；只撤 audit:export 后旧文件拒绝下载、queued 任务 held | 正式角色/SSO/worker 集成与撤权 HTTP 验收由对应 owner |
| GAP-030、GAP-032、GAP-222（查询部分） | 服务端按 window/key ref/key alias/model/state/source status/measurement/execution/billing 过滤后分页；本人详情；供应商历史 epoch 归属与 keyed opaque contribution UUID，响应不含 buyer Key/request/Prompt/IP | 原生模型映射、扫描、前端 UI 与争议流程属于其它 owner；不宣称整 gap 已闭 |

W22 的 ScanRun 水位/namespace/gaps 被投影消费，但后台摄取本身由 runtime owner 实现。W25 的 worker 装配、W57 全部出口 schema 验证由 root/runtime owner 完成，本报告不据局部测试声称整体 PASS。

### Cursor 与快照契约

- limit 默认 20，只允许 1..100 的安全整数或规范十进制 query 字符串；拒绝 null、数组、科学计数法、200 等旧越界值。
- snapshot_rows 为固定 public DTO membership，双摘要检查 rows/metadata，删除/插入/变化源行不会丢失或重复续页。过期、篡改、换主体/过滤/path/schema/environment、权限/策略/native namespace/历史 epoch 变化明确拒绝；不静默重建。
- 原始缺省窗口参数不随 now 重算到 cursor scope，实际窗口冻结在 metadata；续页返回同 page.snapshot_at。
- 响应 heads：X-Query-Snapshot、X-Query-Snapshot-Digest、X-Query-Snapshot-Expires-At；summary/export 可传 snapshot_id 引用同一明细全集。
- native 必须传 EngineDependencies.cursorKey，至少 32 UTF-8 bytes；密钥不进状态/cursor/文档。仅 demo 可使用进程随机签名密钥（重启需 resnapshot，不跨重启承诺有效）。
- 调用方必须把 querySnapshots 的本地变化持久化。root 已确认使用 GET local projection transaction，而非资金/上游写入。

### Query policy

native 要求 gates.query_policy 指向 active query_policy 配置，gate expiry 未过期，payload_digest 匹配，且审批 registry 中有独立 activateConfig 批准，subject=config ID、target digest=payload digest。单纯 state=active 或 verified=true 不授予查询策略。

payload 为 timezone=UTC、default_window_ms、max_window_ms（硬上限 31 天）、snapshot_ttl_ms（1 秒..15 分钟）、可选 max_export_rows（硬上限 10000）、max_export_bytes（硬上限 8 MiB）。demo 只在无 gate 时使用本地工程默认 7 天/31 天；这不是生产批准政策。配置/审批过期或撤回 fail closed。

### 导出生成与下载

公开签名：

~~~ts
queryProjections(c: Context, operationId: string): EngineResult | undefined
exportService(c: Context, operationId: string): EngineResult | undefined
generateExport(state: PlatformState, exportId: string, deps: EngineDependencies): DomainRecord
cleanupExpiredExports(state: PlatformState, deps: EngineDependencies): number
getExportDownload(c: Context): EngineResult
~~~

exportService 支持 canonical operation IDs：createUsageExport / exportSettlement / exportAudit / getExport / downloadExport。

worker 处理 operation kind=export、subject_id=export ID。generateExport 是同步本地源码路径，不需要 demo、网络或原生请求；自行更新 export、operation 与 outbox。不得再调用 c.done 来把纯本地产物误标 remote_effect=verified。导出成功为本地 output 确认，remote_effect 保持 not_sent。

CSV 全部 cell 引号、双引号转义、逗号/CRLF 正确；=、+、-、@ 及前导空白/制表/换行公式攻击加 apostrophe。JSONL 为每行一个 JSON object，附 _export 范围/快照/条数/不完整元数据，不是 JSON 数组冒 CSV。CSV 同样含明确 manifest 列。空 CSV 仍有表头；空 JSONL 为合法空文件，范围/条数在受控下载 headers 与 Export.coverage。

下载 MIME 分别 text/csv 与 application/x-ndjson，正确 attachment 扩展名、UTF-8 byte count、SHA-256 digest、范围与 row-count headers，no-store/nosniff。到期清空 content/snapshot_rows/download_path；内容摘要不符拒绝。导出状态 queued/building/ready/failed/expired/held，operation 遵循原六态 enum 并用 processing_disposition/manual_hold 分轴。

## 本轮执行证据

最终执行命令、stdout/stderr/exitCode 见 [机器可读证据](<projections-test-evidence.json>) 与 [原始局部日志](<projections-tests.log>)。

- node node_modules/vitest/vitest.mjs run packages/domain/src/projections-remediation.test.ts --maxWorkers=1：43/43 passed，exit 0。包含 200 次 CSV 文本 roundtrip/property 与 80 次变化源列表固定 membership property。
- node node_modules/typescript/bin/tsc -p packages/domain/tsconfig.json --noEmit --incremental false --composite false：exit 0；不生成或覆盖其它 agent 的 dist。
- 额外旧领域兼容联合运行：85 passed / 9 failed / 94 total，exit 1，后台晋升 job 已收集。失败为旧错误码预期、供给新 epoch fixture、旧财务随机 approval IDs；不是本任务测试通过，未修改他人测试掩盖问题，已报 root。

## 未获授权 / 未执行，不写 PASS

1. 真实 native 服务、正式资源、实际支付/出款、真实凭据/租户，以及正式 DB 的 querySnapshots hydration/并发/expiry/清理验收。
2. 正式查询/导出保留、窗口、隐私及独立审批政策；生产 stable cursorKey 配置与轮换 runbook。
3. HTTP 页面刷新、跨进程 worker 完整接线、前端 filter/pagination/export 全链验收（root/其它 owner 工作，不由本源测替代）。
4. 原生 usage 非原子/retention/失败 attempt 缺口仍存在；scan completed 不意味着交易或原生日志完整。coverage.complete_for_declared_window 始终 false，attempt_coverage=not_complete。
5. 明确 usage 到原始独立 debit receipt / posted mirror / journal 的不可变关联与真实证明之前，不产 proven_posted_amount；不得将 known subtotal 标成完整已确认总额。
