# 续开发第1轮：Key独立来源与确定性重演

> **目标仍进行中，生产放行HOLD。** 本轮补了Key纯核心、独立回读校验与verifier重演；没有把正式API解除关闭，未执行真实PG/native/现金或外部身份测试。

## 已实现

- [Key纯状态转移](<../../packages/domain/src/native-key-transitions.ts>)：原子claim/hold/apply/mapping-only；严格owner/epoch/session/step-up/CAS、原发送fence与政策来源。
- [独立只读来源](<../../apps/worker/src/native-key-source.ts>)：固定真实client GET全页、rawresponse哈希、独立政策/原创建证据、精确native字段；完全不信worker rawFacts。
- [认证重演入口](<../../packages/db/src/normalized-verifier-service.ts>)与[独立registry核验](<../../packages/db/src/native-key-replay.ts>)：Key claim需要会话证明与完整签名admission，apply需要独立原证据，按当前时间复验再确定性重演。
- [跨层验证](<../../apps/worker/src/native-key-integration.test.ts>)：实际领域claim→注入HTTP的独立native GET→证据应用，不伪造secret可交付。

## 实际验证

| 检查 | 结果 | 证据 |
|---|---|---|
| 本轮全仓Vitest | 1411通过、0失败、2项PG跳过；75文件 | [全报告](<goal-round1-full-regression.json>) |
| 10文件联合Key/旧native回归 | 182通过 | [联合报告](<goal-round1-key-validation-tests.json>) |
| 最后当前时效与真实HTTP admission再验 | 9通过 | [最后定向报告](<goal-round1-key-final-proof-tests.json>) |
| 全仓TypeScript | exit0 | [机器进度](<goal-round1-progress.json>) |
| 边界/patch | 359文件无finding；diff-check exit0 | [机器进度](<goal-round1-progress.json>) |

计数重叠，不能相加；fixture引入的基础case不代表独立需求。最后apply当前时效保护是在全仓测试启动后补的，已由9项定向回归及最后typecheck单独覆盖，不冒称全仓在该补丁之后重跑。

## 下一轮具体开发

1. **真实pending Key规范化记录**：不能捏造native ID；补严格一次NULL→原native绑定、不可变身份/原mapping与版本化政策，并用真实领域producer生成normalized unit验证。
2. **正式caller与政策bootstrap**：使用纯helper、真实session proof、独立政策配置；不能由浏览器提交政策解除关闭。
3. **独立attestor/CLI接线与创建原响应capture**：本轮helper还未挂入已运行入口；marker或BFF raw创建结果不能证明原执行。
4. **独立秘密存储/一次性交付/重启恢复，再接rotation补偿**：readback不产生可交付秘密。
5. **时效政策与实库验收**：source核心当前固定30分钟idle，需要对齐批准domainTTL；真实PG角色/事务/并发和native行为仍未验。

## 快照关系

已交付的[v0.5源码候选包](<../../releases/AnyGrok-source-v0.5.0.zip>)与[当时65项结论](<final-status.md>)保持原历史快照。本轮修改仅在工作树及本轮证据中，**没有悄悄重打包或修改旧SHA256声明**。当前工作继续以[本轮机器进度](<goal-round1-progress.json>)为依据。

所有本轮后台任务及子agent结果均已收集；未用本地Docker/WSL/虚拟化，不改Sub2API内核，不接内核库、不用真实凭据/现金/资源；本轮未启浏览器。
