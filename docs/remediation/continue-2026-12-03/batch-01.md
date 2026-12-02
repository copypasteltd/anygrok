# 持续补齐：第1批主链修复完成记录

> **整体目标仍进行中，生产HOLD。** 本批优先修正12月3日进度清单中会阻断开户、扫描、周结及财务来源持久化的代码/接线缺口。没有将本地验证升级为真实PG、native、现金或商业验收；没有改Sub2API内核、使用本地Docker/WSL或访问原生数据库。

## 本批完成

| 范围 | 实际变化 |
|---|---|
| 开户W-05 | 完整冻结批准namespace、进程actor、UUID凭据版本、原幂等键和contract；独立组/委托原证据；实际producer→claim→回读ready/typedhold→normalized完整重演。 |
| 扫描W-22/W-28/W-55 | start/claim/apply/fail服务命令，实际producer字段与globalpartition mapper一致；独立原字节读取、摘要/分页/租约核查；HTTP固定GET仅在adapter，worker和verifier启动配置均接入。 |
| 周结W-44/W-55 | 一事务一命令，确定时点与ID序列；服务身份/grant/来源当前重核，prepare只待审；publish绑定原操作/manifest/水位。普通active session不能选旧发布路径。 |
| 收益W-39/W-40 | 真实account/上游主体、起止、明确结果和独立计量gate；成功合格服务才正常正额应付，失败/排除0，未知/缺证null；持久化再次重查原证据与未冲回基数。 |
| 退款W-43 | 已消费退款不误要求额度subtract；关联收益调整精确原单scope；首次现金发送独立重查原支付/计划与当前hold，sent/unknown仍只查原单。失败零收益和退款先于收益的重算交互已修复。 |
| 界面W-18/W-33 | revoke可选comment与正式contract一致并冻结；实际能力声明的expiry/IP编辑，观测/策略/未知分开；刷新POST与GET重读分离，真实hold原因和安全资源字段可见。 |
| 存储 | 完整canonical no-op不prepare、不锁提交、不UPDATE/revision推进；真实变化、错误、超时及CAS仍受约束。 |

原31条细化待办中11条代码/接线项本地闭合，另2条取得部分进展；不等于11个原W工作包全面验收完成。精确状态见[当前细化清单](<remaining-work-current.json>)，历史检查报告仍保留。

## 验证

| 检查 | 实际结果 | 证据 |
|---|---|---|
| 最终固定快照全仓Vitest | **2020通过、0失败、2项PG跳过**；102文件 | [完整报告](<full-regression-complete-batch.json>) |
| 独立复核问题修后联合回归 | 158/158通过 | [报告](<review-fix-retest.json>) |
| 最后scanner/weekly联合回归 | 89/89通过（集合与全仓重叠，以JSON为准） | [报告](<service-final-tests.json>) |
| 全仓TypeScript | exit0 | [机器记录](<batch-01-status.json>) |
| 13个新增/核心测试roots严格source-alias noEmit | 494个transitive源码、0diagnostics | [检查脚本](<../../../scripts/check-current-repair-types.mjs>) |
| console、ops、site生产构建 | 三项exit0；依赖PURE注释产生非阻断Rollup提示 | [机器记录](<batch-01-status.json>) |
| compiled export/API smoke | PASS；内存合成启动，无监听socket/外部服务 | [机器记录](<batch-01-status.json>) |
| boundary/AST/patch | 416边界文件、347语法文件无finding；diff-check0 | [机器记录](<batch-01-status.json>) |

测试集合重叠，且少量旧fixture导入基础测试，不能相加或视为独立需求数。真实PG两项仍跳过；原生日志扫描完成不是完整attempt或扣费凭证。

## 独立复核与纠正

[服务复核](<service-review.md>)指出旧session发布fallback和空事务revision churn；[财务复核](<finance-review.md>)指出失败/排除零收益退款重算，以及退款先于收益时的旧基数问题。都已定点修复并加实际回归，见[修正证据](<review-fixes.md>)。复核报告保留修前source-only结论，不冒称真实现金或PG攻击。

本轮发生过测试fixture字段、时间、命名、严格类型差异及资源声明提取错误，已修正且未放宽生产门禁；中间失败report保留。原生成测试JS/声明由一次rootDir失败造成，已核对精确路径后清理，生产构建明确排除synthetic fixtures。

## 运行接线与剩余

[运行配置说明](<runtime-config.md>)记录独立scanner来源凭据、verifier启动probe、开户批准进程身份及每目的命令。没有默认凭据或自动批准。

下一批：独立原Key创建capture及正式caller、持久化单次secret交付/恢复、轮换补偿；held/乱序事件补全重演及已核扣费投影；完整inboxnamespace/冲突隔离；bonus/subsidy生命周期；native风险/退款stopdrain/subtract；六类pending配置执行/回退；依赖探针/统一告警受理；审计字段/拒绝/终局覆盖与供应链/灾备/部署验收。

[当前台账](<../current-progress.json>)已更新。历史[v0.5源码包](<../../../releases/AnyGrok-source-v0.5.0.zip>)重新核对SHA256未变，仍不包含后续工作树，不冒充新版；全目标闭合后再生成新版源码交付。所有自启后台任务、子agent结果已收集，目标保持active。
