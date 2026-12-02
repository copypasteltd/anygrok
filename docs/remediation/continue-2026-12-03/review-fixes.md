# 本批独立复核问题与修正

[服务复核](<service-review.md>)和[财务复核](<finance-review.md>)均保留修前source-only证据；没有把未执行PG或真实现金当已部署结果。Root针对确认问题补执行回归并修复：

| 问题 | 实际修正 | 执行证据 |
|---|---|---|
| settlement_publish普通会话选择旧分支 | 服务命令一律严格weekly replay，普通app session即使active也不可绕原操作/来源/当前权限 | local-task-runtime.test.ts actualdispatcher ordinarysession负例；合法服务发布正例保持 |
| 无变化scanner事务推进全局revision | PostgresStore在callback+invariants后比较完整canonical payload，相同则detach返回，无prepare/commit lock/UPDATE | postgres-noop.test.ts17项真实Store+fakePrisma；实变、错误、超时、CAS仍受检 |
| excluded/failed原收益0被退款重算为正 | 退款保持原excluded0，linked delta为no_effect；不出现正常应付journal | refund-interaction-before.json原8失败/1通过；review-fix-retest.json修后158通过 |
| 退款先于首次/补全收益仍使用旧paid基数 | 新收益读取consumed_paid_reversal；paid_base和原mirror保留，net/amount用未冲回部分；旧收益仍保留并经additive调整 | refund-revenue-interaction.test.ts paid6/refund2/share0.5新收益2，旧收益3+负调整1，实际normalized来源验证 |

退款交互修复前的实际9项用例有8项失败；最终修后连同原退款、履约门禁及周结共158项通过。本地fakeSQL只证明调用与校验边界，不证明真实PostgreSQL事务/并发/角色或实际渠道现金效果。

Root在提取资源fixture时曾漏拷声明，随后恢复完整可信经济身份及原政策前提，没有放宽生产不变量；相关失败保留于中间report，最终固定快照全仓通过。
