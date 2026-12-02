# 续开发第2轮：Key待创建记录、一次绑定与完整规范化重演

> **总目标未完成，生产放行仍为HOLD。** 本轮解决Key真实producer的待创建规范化记录、不可变政策历史、独立来源校验和完整写入单元重演。正式Key API没有解除关闭；SQL迁移、角色、触发器、并发与回滚未在真实PostgreSQL执行。

## 已补齐的实现

- [Key规范化映射](<../../packages/db/src/normalized-key-mapper.ts>)已接入[实际写入工厂](<../../packages/db/src/normalized-plan.ts>)。pending/unknown未绑定时 external_key_id、prefix、native_group_ref 均为NULL，不填假ID、不把期望group当已观察group。
- 每次原操作生成独立不可变 draft 政策快照，保存原policy/group/evidence/digest；不假造人工批准。update claim只新增历史，实际回读前保持旧生效政策和原native映射。
- [独立来源校验](<../../packages/db/src/native-key-source-validation.ts>)在没有现金journal时也强制验证Key政策、原始签名摘要及完整原回读，并用真实纯函数复核结果。
- [认证重演](<../../packages/db/src/normalized-verifier-service.ts>)区分 mapping-only 与成功回读；前者保持 result_unknown / may_have_sent，不能变成active或secret可交付。
- [迁移013](<../../packages/db/prisma/migrations/202612020013_native_key_pending_binding/migration.sql>)定义一次NULL→原native绑定、不可变owner/mapping/id、终局撤销、CAS、反向碰撞锁及政策历史约束。历史[迁移007](<../../packages/db/prisma/migrations/202612020007_prepared_normalized_units/migration.sql>)未改写；升级只匹配固定已知分支，不执行调用方SQL。
- [迁移014](<../../packages/db/prisma/migrations/202612020014_current_owner_dispatch_guard/migration.sql>)把verified写入的身份核验限定为prepared-root确切函数owner，不因超级角色的隐式membership误拒正常受控路径，原发送fence不变。

## 实际验证

| 检查 | 最终结果 | 证据 |
|---|---|---|
| 最终全仓Vitest | **1459通过、0失败、2项PG跳过**；79文件 | [全仓报告](<goal-round2-final-full-regression.json>) |
| 最后Key定向联合回归 | 155通过；8文件 | [定向报告](<goal-round2-key-final-tests.json>) |
| 文件原子替换及Key存储复验 | 84通过；5文件 | [存储复验](<goal-round2-final-storage-retest.json>) |
| 全仓TypeScript及新增测试独立strict noEmit | 均exit0 | [机器进度](<goal-round2-progress.json>) |
| 源码边界/语法/patch | 368边界文件无finding；300语法文件无finding；diff-check exit0 | [检查原文](<goal-round2-final-source-checks.json>) |

这些集合重叠，不能相加，也不能把测试数当需求完成数。[真实producer测试](<../../packages/db/tests/native-key-normalized-producer.test.ts>)、[独立持久化测试](<../../packages/db/tests/native-key-persistence.test.ts>)和[完整认证重演测试](<../../packages/db/tests/native-key-complete-replay.test.ts>)覆盖实际domain变化→完整typed unit→真实admission/replay→重新映射→verifier persistence边界。数据库transaction为注入fake，**不是执行SQL或PG验收**。

## 独立复核与修复记录

[独立source-only复核](<goal-round2-key-independent-review.md>)未发现高置信度授权绕过或具体P1，指出一个带配置前提的P2：同一世代的政策合同与consumer映射合同不一致会由SQL晚期拒绝。已在[领域政策检查](<../../packages/domain/src/native-key-transitions.ts#L111-L118>)及Key mapper前移精确合同校验，新增签名政策B/映射合同A拒绝用例，未放宽SQL；修后定向及最终全仓通过。复核者未独立复跑修后测试，测试证据由root持有。

中间失败没有视作成功：新增测试独立strict检查发现参数类型、union缩窄及market策略入参问题，均已修复并通过strict与最终全仓复验；原回读fixture补齐真实source_raw_digest；可选旧namespace误设为必填已修复。Windows一次原子rename返回EPERM，已读原有bounded retry/handle cleanup，没有删除旧文件/跳过断言或改FileStore；存储复验与最终全仓通过，但仍记录其有界可用性风险。隐私测试曾用999/1002字符串子串匹配随机UUID误报，已改为结构化金额/foreign supplier/user/earning/reason排除，并特意使公开settlement UUID包含这两个子串；[原失败证据](<goal-round2-attempts/privacy-substring-failure.json>)保留。

## 仍须继续的开发

1. **正式Key caller与verifier政策bootstrap**：把已验证纯转换接入正式facade、真实session proof与独立native_key_policy；不能只翻keyWrites开关。
2. **独立attestor/CLI及原创建响应capture**：来源helper尚未挂入完整运行入口；marker或BFF自报结果不构成原创建证明。
3. **持久化秘密存储、一次性交付与重启恢复**：与readback状态分离，绑定原session/operation/send fence，不伪造secret可交付。
4. **rotation/补偿与证据生命周期**：先完成单Key正式链路；对齐source idle TTL与批准domain政策，明确历史binding证据过期的安全可用性处理。
5. **真实PG/native验收**：在获授权环境执行迁移、角色、触发器、并发、回滚和实际原生接口测试；不使用本地Docker/WSL/虚拟化。
6. 完成其余65工作包尚未闭合项，再验证并打新版源码包。

## 当前状态与交付快照

[当前机器台账](<current-progress.json>)指向[本轮机器进度](<goal-round2-progress.json>)；[原65项状态](<final-status.json>)及[v0.5历史交付包](<../../releases/AnyGrok-source-v0.5.0.zip>)不改写。旧包SHA256本轮重新核对仍为原值，**不包含第1/2轮工作树修改**，没有用旧包冒充新代码。

本轮所有自启后台任务和子agent结果均已收集。未用浏览器、真人凭据、真实现金或native资源，不改Sub2API内核、不接原生库、不启本地虚拟化；总目标继续保持active。
