# 可观测与只读恢复核对 Runbook

本手册不批准生产操作。只使用已有依赖、原生 Windows/获准托管环境；禁止 Docker/WSL、真实凭据/资金/资源的未授权实验。程序存活、依赖可用、业务健康必须分别报告，失联只能 unknown。

## 1. 源健康与告警受理

1. 由真实探针/已完成数据库事务/源响应记录 source health；不要在 sample 或 HTTP /health 被调用时刷新全部健康时间。sample 的 evaluated_at 不是 source_observed_at。
2. 检查 observability_policy 的环境、有效期、payload digest、active 状态和独立 activateConfig 审批 registry；policy 缺失/撤销/过期时业务健康为 unknown，不默认套用生产阈值。
3. 只按注册 rule/metric 分组告警，记 incident_id、首次/最后/源观测时间、owner、runbook 和关联 case；不要把用户、订单、Key 或 trace ID 用作 metric label。
4. 通知先持久 claim + lease/fence，commit 后才走通知 port，再由匹配 fence 更新受理回执。未配 channel adapter 只 queued；accepted=false、异常、超时不算 delivered。通知有限三次重试不触发任何付款/credit/native 写重试。
5. ack 只由 policy 指定的 active owner 且拥有 incident:control 的 ops actor 执行。ack 不是经济问题已解决，也不释放 unknown 占款/收益。
6. resolve 要连续已知健康满足批准 resolve_after_ms；source unknown 中断健康等待。恢复后新异常 reopen 同 incident/cycle，保留历史。
7. 启动/重启先 recoverNotificationLeases：过期 sending 标 held/result unknown，不无证据抹成 delivered。过期旧 worker 回执不能覆盖新 fence。
8. exporter/日志/审计源自身失联单独标 unknown；API liveness 不能替代业务 readiness。外部通知/collector 的实际可达性与轮值受理仍需另获授权验收。

## 2. OTLP 与日志的硬边界

[API telemetry](<../../../apps/api/src/telemetry.ts>) 使用已安装 Pino。仅允许 W3C traceparent version 00 的合法非零小写 trace/span IDs，忽略 baggage/tracestate/任意 request-id。请求 ID 由服务端生成。

日志和 span 只含注册 route pattern、固定任务名、结果、批准 error code、duration 与合法 UUID refs，不含 path 实值/query/body/header/token/secret/Prompt/output/支付资料或 Error.message/stack。

exporter 是标准 OTLP HTTP JSON 的可注入 port，**不是 OpenTelemetry SDK、不是自动 instrumentation**。只有显式配置 fixed HTTPS /v1/traces exact allowlist/environment、可选 secret-ref 且注入 transport 才发送；默认没有网络。注入 adapter 必须 honor AbortSignal 与 redirect:error，不执行任意 DNS/URL 变化，不记录 Authorization。queue/batch/bytes/deadline/重试/dropcounter 有界；close 受 flush deadline 限制。

## 3. 备份与恢复：只读预检

[只读脚本](<../../../scripts/observability-restore-plan.mjs>) 调用 [storage backup 验证 port](<../../../packages/db/src/backup.ts>)，实际读取并重算所选文件字节 SHA-256、size、snapshot/LSN/version，检查责任/审计锚与归属快照；**不连数据库、不执行备份/恢复、不拿密钥、不解密、不删档、不回放资金任务**。

使用已安装 tsx 解析源码 .js→.ts 导入，不安装依赖：

~~~sh
node --import tsx scripts/observability-restore-plan.mjs --manifest D:/approved-drill/manifest.json --state D:/approved-drill/state.json --artifact-index D:/approved-drill/index.json --artifact-root D:/approved-drill/artifacts
~~~

只有用户/恢复负责人提供并授权的本地演练副本才可替换示例参数。manifest/state/index 为本地 JSON 文件，artifact index 每项只允许 artifactId/file/snapshotId/lsn/version。file 为 artifact-root 内相对 regular file；拒绝绝对路径、跨根、symlink 出界、输入变化、超大/重复项目。报错不回显路径、秘密或原 payload。

输出 ready_for_authorized_drill 仅表示选中字节与声明的 manifest 核对一致，**不是恢复成功，不是 backup authority 验证，不是 RPO/RTO PASS**。所有 caller metadata 明确 unverified，externalChecksPending 不能删除。

正式恢复须另获授权：

- 独立 backup/restore/key custodian，批准 retention/归档/删除 policy；真实加密/KMS 与独立故障域证据。
- native 管理方提供受控原生快照权限/版本/水位；本工具不连接其 DB，不新增内核访问路径。
- 进入维护态、阻断新风险写、确认 stop/drain；固定业务与原生 snapshot/LSN/config/secret版本/adapter/binary/归属 epoch。
- 恢复后逐一保留原经济责任、永久幂等键、不可变 journal/audit/授权撤销；不让撤销资源复活，不换新 key 盲加/盲付。
- 故障窗口支付/出款原单查询、usage 补扫、独立归账差异核对；没补齐不放款。人工记录实际 RPO/RTO，建议指标不能当实测。
- 任何 destructive apply、delete、DB restore 或真实调度都不由本脚本实现；停止并请求相应负责人授权。

## 4. 分层证据分类

[证据报告脚本](<../../../scripts/observability-evidence-report.mjs>) 只读分类明确的 gap/case/layer。输入 executions 是 caller-declared unverified，并不因 observed=true 或字符串 hash 自动认证事实。

~~~sh
node scripts/observability-evidence-report.mjs D:/approved-drill/evidence-index.json
~~~

每个 PASS 需该层 exit_code=0/命令/版本/环境/产物 hash；NOT_APPLICABLE 需批准 ref 和理由。重复 case/layer、缺 hash/退出值/观测声明的 PASS 拒绝。native_contract 或 human_authorization 缺失则整体 NOT_RUN/BLOCKED，不拿 synthetic PASS 替代。原日志/审批与哈希的独立验证仍由放行负责人执行。
