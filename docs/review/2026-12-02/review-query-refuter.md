# Query/export 候选反驳复核（2026-12-02）

仅复核指定两项；先写 [JSON 证据记录](<D:/dev/copypaste/anygrok/docs/review/2026-12-02/review-query-refuter.json>)，再写本文。**2 项 source-confirmed，0 项整体 falsepositive；未运行验证。** 未执行 target 代码、tests、build、services、browser、网络、secret 或虚拟化；未改业务源码。

## 1. Usage summary：source-confirmed，收窄 state/model 表述

- [supply.ts:97–100](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L97-L100>) 仅按本人 consumer_id 取本地全量行：`const rows = Object.values(s.usage).filter(r => r.consumer_id === con.consumer_id)`；不读 window，也不分 state/model/measurement bucket，固定 partial。非空 rows 将缺失 source_cost 当 `'0'` 后 demoMoney 聚合；空 rows 则 null。
- [money.ts:22–24](<D:/dev/copypaste/anygrok/packages/domain/src/money.ts#L22-L24>) 的 demoMoney 总写 DEMO_IDS 币种/scale，未沿用原 Money 标识。
- native 可达链不是把 demo 当真实证据：[native-control.ts:119–141](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L119-L141>) 支持 listUsage **不支持 getUsageSummary**，后者返回 undefined；[app.ts:105–116](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L105-L116>) 随即回落同 store 的 PlatformEngine → [engine.ts:76](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L76>) → summary。
- 真实观测进入该 store 的条件：[native-control.ts:64–78](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L64-L78>) 要求真实 ready、非 simulation、本人映射/native instance/epoch/numeric ID、会话与无 barrier，且 policy reads/verified/evidenceRef 获准；[native-control.ts:189–209](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L189-L209>) 校验 native user/date 后写 next.usage，simulation:false；#money 在货币映射未获准时给 null。至少一行成功持久化后再 summary，即存在 null→0 静态路径。**未查部署映射、未调用 native；不能称已实测真实生产。**
- 反证成立的限定：listUsage 自己确有日期过滤，但 summary 不调用它；summary 的 partial/incomplete、proven_posted_amount:null 不证明真正扣款或资金损失。单模型/单状态/单窗口 demo 样例可掩盖差异，不能替代多窗口反例。
- 契约修正：[OpenAPI:2504–2510](<D:/dev/copypaste/anygrok/docs/technical/contracts/platform-openapi.json#L2504-L2510>) 当前 summary **只声明 window_start/window_end**；故“接受 state/model 查询却忽略”说法不成立，应描述为缺失规格要求的维度聚合/筛选。[FR-CONS-006/007:134–147](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L134-L147>) 明言“不把未知金额/用量写成0”、明确时间/模型/Key/成功失败聚合及未知数量；[TC-014/041](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L84>) 要求 null 与零分开。

## 2. Export：source-confirmed，完成输出限定 demo 路径

链：[ops.ts:232–244](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L232-L244>) 创建 usage/audit/settlement export 保存 window/settlement_id 与 format → [worker.ts:285–293](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L285-L293>) 只按 owner 选 usage/settlementLines（audit 需 operator），不应用 row.filter/format，`JSON.stringify(content)` → [personal.ts:91–95](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L91-L95>) 原样下载并固定 text/csv → [app.ts:114–116](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L114-L116>) 原样发出。model_ids/state_filter 创建时也未保存。

**具体静态反例，未执行**：同一供应商持有 A 周 [2026-11-16,2026-11-23) 的 a 行及 B 周 [2026-11-23,2026-11-30) 的 b 行，导出 A 单及 A 周；创建通过本人 supplier membership 校验，但 worker 仅 user_id 过滤，a/b 都输出，故“单周文件含多周”有条件成立。format=csv/jsonl 都生成 JSON 数组而非对应 CSV/逐行 JSONL，仍标 text/csv。

反证与边界：
- **不可说跨租户**：usage/settlementLines 的 user_id 过滤仍在；创建结算导出核 supplier membership；下载 c.owned、audience、ready/expiry 检查仍在。
- [worker.ts:8–18](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L8-L18>) 强制 state.demo && deps.demo && op.simulation；[app.ts:122–126](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L122-L126>) tick 也仅 demo。不能由此证明 native 任务已完成且下载同样内容；native 完成执行/未来 renderer 为 **needsruntime / 未验证**。
- 反查已完整读 API 注册/发送路径，无 export custom handler/输出 renderer；检索 console 源码的 jsonl、text/csv、createObjectURL、blob、download、usage-exports、/exports/ **无匹配**。[api.ts:43–55](<D:/dev/copypaste/anygrok/apps/console/src/api.ts#L43-L55>) 只通用 response.json，无 CSV 转换反证。检索 domain 的 row.filter/row.format 未见读取；c.project 仅列白名单，不转换格式或筛选行。无相关后置路径反驳已读主链，但不声称检查了所有外部部署。
- 规格：[ExportRequest:11400–11456](<D:/dev/copypaste/anygrok/docs/technical/contracts/platform-openapi.json#L11400-L11456>) 允许 csv/jsonl、window、model_ids、state_filter；[技术契约:75](<D:/dev/copypaste/anygrok/docs/technical/06-api-and-adapter-contracts.md#L75>) 要求冻结同筛选/列/时区/水位；[AC-SET-006-A:341](<D:/dev/copypaste/anygrok/docs/requirements/03-financial-rules.md#L341>) 要求“自己的周结导出”总额与分录一致。JSON 伪 CSV 是格式违约，**不能直接升级为已证实公式执行或账务损失**。

完整 path/line/quote、call_paths、searched、静态样例和未核实条件见 [JSON](<D:/dev/copypaste/anygrok/docs/review/2026-12-02/review-query-refuter.json>)。
