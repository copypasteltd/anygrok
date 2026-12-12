# 开户、扫描与周结的真实PG主链验收

[English](<README.en.md>) · [状态](<status.json>) · [最终执行](<run-10/status.json>) · [实际业务检查](<run-10/acceptance.json>) · [原生PG运行指南](<../../guides/postgres-native-acceptance.md>)

2026-12-03本机原生Windows PostgreSQL17.12真实执行23份迁移、26项业务检查，全部通过。三个新增主链检查内含开户5步、扫描5步、周结11步；这21个子步骤属于26项检查内，不能相加成47项独立检查。原生引擎重启后逐库验证开户ready／未知hold、扫描checkpoint和已关闭周结；pg_dump／pg_restore继续验证合成计数库，未扩大为三条业务库或生产备份恢复。

## 真实执行与业务数据边界

所有测试连接新建、任务自有临时PG17实例与业务库；runtime、verifier和只读source使用不同真实登录身份。管理员只在初始fixture阶段建立完整合成before-state。实际业务调用使用正式PostgresStore.open、prepared-unit、独立当前DB快照与原始registry重演。初始批准、staff／user会话、step-up及Ed25519原文签名是明确的合成数据，不代表真实身份、人工或商业批准。不存在Sub2API数据库连接、原生HTTP写入或真实支付。

| 主链 | 实际调用与断言 | 未覆盖范围 |
| --- | --- | --- |
| 开户 | PlatformEngine认证请求＋当前会话admission→approved claim→冻结原发送plan→独立Ed25519原始回执→consumer ready、gateway mapping和native operation同时提交；第二消费者未知hold重开后拒绝重发 | 真实native创建、实际加密密码交付、上游查回／崩溃／多开户竞争 |
| usage扫描 | 实际NativeUsageScanner分页入口→第一页PGcheckpoint→正式存储重开→下一页；int64行号与decimal原文保持；同周期无额外请求／revision；无journal、billing mirror或debit verification | native client与独立raw-page port为有界合成原文；未证明真实native覆盖、完整attempt／原子扣费、Redis故障／清理 |
| 周结 | 实际local worker准备→正式重开去重→认证requestApproval／decideApproval／publication review→原settlement_publish操作由worker原子发布→正式重开后同周期不重复 | 空收益批次，不包含非零earning、statement、reserve、adjustment、实际出款或真实审批 |

周结源的缺失／撤销输入负测通过替换verifier lookup返回值，验证实际prepared-unit拒绝及DB快照不变；**它们不代表写入数据库撤销表**。另有独立子步骤实际INSERT normalized_evidence_revocations，经只读原始DB查询得到不可用，捕获的原发布提案在当前撤销后重演被拒，聚合状态不变。原事实发行时间未更新。

批次SQL负测用verifier测试身份插入故意非法的prepared fixture，只检验SQL guard，并非应用授权：版本回退、closed重开、覆盖摘要替换和水位替换均实际拒绝；批次行与聚合不变，也无normalized_applied_units记录。

## 两处生产SQL修复

- [向前迁移008](<../../../packages/db/prisma/migrations/202612030008_prepared_scope_collision/migration.sql>)：实际开户API幂等写入发现scope字段被PL/pgSQL循环变量遮蔽。将局部变量与对应循环引用精确改为locked_scope，保持按序rootKey锁、锁范围和来源约束。旧函数文本及循环均严格匹配，否则迁移拒绝；未删除锁。
- [向前迁移009](<../../../packages/db/prisma/migrations/202612030009_settlement_review_revision/migration.sql>)：实际审核递增batch revision，被旧不可变分支拒绝。新分支只允许revision＋1和ready_for_review→validating→closed，要求首次审核人／最后发布时刻，保持原审核人及周期、币种、政策、水位、覆盖摘要不可变。closed后的改写拒绝。

未修改早期迁移，不执行db push或改写Prisma历史。目标升级仍需DBA核对实际schema／迁移摘要与一致owner；本地通过不等于生产升级已执行。

## 验证与失败记录

[7文件133项相关回归](<related-regression.json>)通过；[148当前源码闭包严格noEmit类型](<strict-source-types.json>)零诊断；[9个变更文件真实ESLint](<eslint-final.json>)零错误；全仓tsc -b --force通过。既有fixture默认HMAC／固定时钟行为保留，真实PG专用可选模式使用实际UTC和Ed25519原文。

| 运行 | 实际结果／原因 |
| --- | --- |
| run-01 | 夹具角色不足；开户空结果尚未完成，原报告保留，绝不计开户通过；后续入口强制至少3个实际PASS步骤 |
| run-02 | 集成契约摘要夹具不一致；实际API幂等scope字段冲突；周结准备通过 |
| run-03 | 首次scope修复错误删除锁变量，迁移本身拒绝；随后改为保留循环的精确重命名 |
| run-04 | 开户／扫描通过；周结审核暴露settlement revision不可变冲突 |
| run-05 | 三条正链与发布通过 |
| run-06 | 持久撤销测试误期待返回带revokedAt对象，实际lookup按设计隐藏；修正断言 |
| run-07 | 三链＋持久撤销通过 |
| run-08 | 直接SQL负测fixture复用unit_digest，被唯一约束拦住；改每单元独立摘要 |
| run-09 | 三链及四类SQL负测通过 |
| run-10 | 最终当前源码通过，含引擎重启后三业务库状态核对和计数库恢复 |

[清理记录](<cleanup.json>)确认10个任务PG实例均停止，监听／postmaster.pid消失，当前无任务PG进程；私有连接与随机口令文件已删除。脱敏SQL日志只含任务业务库错误和参数占位，不发布数据库dump、原文秘密或本机凭据。所有失败结果按各自快照保留。

## 源码交付

[本轮候选包](<archive/status.json>)绑定提交 `c4630e6a99d901379e1c01b82f099a5aac7732c5`，收录 2,811 个源码文件，共 27,103,034 字节。SHA-256 为 `ed5eb8b88ff9f8d009ff520d1c5724863b2d92c684833f0c3904c46f165594d9`。

[13 步独立重建](<archive/clean-rebuild.json>)全部通过，涵盖全新目录锁定安装、服务端与三端构建、内存烟测和归档回归。真实 PostgreSQL 验收另见[第 10 次运行](<run-10/status.json>)。[文件清单](<archive/archive-manifest.json>)和[归档验证](<archive/archive-validation.json>)记录 1,910 个静态测试声明，实际通过数以各测试报告为准。[25 个旧归档及验证文件](<archive/preservation.json>)的哈希保持不变。后续证据提交不回写候选包。

## 后续工作

未覆盖的非零周结／储备／调整／退款、Key创建／交付PG状态、供给刷新专用PG路径，真实upstream／IdP／payment／预算与人工批准，生产TLS／Linux／HA／断电故障恢复和异地加密备份仍需独立验收。总65工作包未全部完成，生产HOLD。UI与浏览器流程本轮未变，已有媒体不改称真实PG执行证明。
