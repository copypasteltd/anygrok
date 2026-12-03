# 源码发布验证记录

[English](<verification.en.md>) · [变更记录](<CHANGELOG.md>) · [媒体来源](<../media/README.md>)

## 本地实际执行

- 原生Node24.21.0 / pnpm10.34.9 / TypeScript5.9.3 / Vitest4.1.12。
- TypeScript全仓服务构建exit0；APP、Admin、官网Vite构建exit0。Rollup对第三方注释给出非阻断警告，未更改其代码。
- 实际ESLint检查478个文件，0错误、0警告；保留boundary539文件与AST464文件检查。
- README/指南684个本地链接检查无缺失。精确提交成员文本秘密扫描无未处理命中；二进制媒体登记哈希并人工核对，不伪称文本扫描检查像素。
- 实际浏览器中APP、Admin、开发者页面已操作、截图、录屏；重启后审计页面返回200。无真实上游、IdP、支付、银行或资金。
- 最终核心回归2468项：2465通过、1项20秒HTTP测试超时、2项PG跳过；该HTTP文件随后单独复验3/3通过。加密秘密存储28/28通过；创建/交付50场景组合覆盖为48项完成后600秒总预算退出加剩余2项单独通过，不声明单次50项全通过。
- 固定源码核心回归与两组Windows实盘测试分别留存，结果见[最终核心报告](<../remediation/continue-2026-12-03/publication-core-final.json>)、[秘密存储报告](<../remediation/continue-2026-12-03/publication-secret-store-final.json>)、[Vitest兼容记录](<../remediation/continue-2026-12-03/vitest4-compat.md>)。不得将重叠报告测试数相加为独立需求数。
- 旧失败报告原样保留，后续定向修复包括：误生成JS掩盖TS源码、旧退款/周结/隔离夹具、Vitest4既有mock再次spy导致递归、实盘测试时长预算及真实审计输出契约。未移除生产证据校验。

## 固定候选独立重建

[源码候选实证](<../remediation/source-candidate-2026-12-03/README.md>)绑定源提交bca938d9d3fff5ab31ed148d5ba65f2a626fe772，ZIP为25,729,021字节，SHA-256为610afd2730cf1273592a786a8592d1bc55becb273a28e02a9fc057b8de82d724。全新目录独立安装锁定依赖、服务/官网/APP/Admin构建、源码/编译烟测、合成标记包检查及13项归档回归均通过（13步exit0）。此前编码输出失败、缺少合成标记的失败报告保留；10个旧ZIP/证据/指针哈希未变。

## 原生供给快照刷新

[本轮证据](<../remediation/capacity-refresh-2026-12-03/README.md>)记录15文件182/182相关回归、全仓tsc构建、190当前源码闭包严格测试类型与27源码文件ESLint通过。真实API路由产生3种容量响应，明确保留unknown/stale/held；来源为合成HTTP与内存状态，不是实时上游或PG验收。修复执行中撤权无法持久化hold和内部policy字段引起的公开DTO500；旧失败报告保留。

## 新批准赠金正向发放

[本轮证据](<../remediation/bonus-native-2026-12-03/README.md>)记录15文件140/140相关回归、全仓构建、161当前源码闭包严格测试类型和33源码文件ESLint通过。包括原始HTTP加额ACK、永久日志、独立签名／原始registry、prepared-unit权威重演与fake SQL持久化、日志等待期间过期及历史未知不重发。真实原生推荐返利副作用、推广预算、目标PG和商业／财务批准仍未验收；本writer不发送共享余额扣回或换币。

## 真实本机原生PG验收

[最终run-17](<../remediation/postgres-native-2026-12-03/run-17/status.json>)在真实Windows原生PostgreSQL17.12执行21份迁移，23项实际角色／事务／财务路径检查及实例重启、pg_dump／pg_restore通过。原始测试Ed25519凭证、赠金准入／入账／重复拒绝／撤销拒绝、正式store重开和聚合journal篡改拒绝已真实执行；任务进程已停止。源码相关回归92/92、全仓构建、126源码严格类型和10文件ESLint通过。详见[本轮范围与失败记录](<../remediation/postgres-native-2026-12-03/README.md>)；生产目标和真实上游仍未验收。

## 供应链与未执行项

[当前依赖复核](<../remediation/continue-2026-12-03/dependency-remediation/provenance/status.json>)核对494个精确依赖元数据，并完成494个版本的OSV查询，未返回公告匹配。原533个依赖、12组受影响关系的历史记录保留。扫描结果不等于无漏洞保证或法律批准。

真实PG迁移/权限/并发、Redis故障、X/OIDC、硬件WebAuthn、上游强保证、具名收付渠道、Linux/TLS/egress、备份恢复、许可与人类商业/财务批准仍按具体目标保持NOT_RUN/未批准。源码推送不触发生产部署，不创建正式release/tag。
