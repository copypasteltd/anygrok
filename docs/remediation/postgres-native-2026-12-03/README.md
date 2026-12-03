# 本机真实原生PostgreSQL验收与修复

[English](<README.en.md>) · [状态摘要](<status.json>) · [操作指南](<../../guides/postgres-native-acceptance.md>) · [最终真实运行](<run-17/status.json>) · [23项业务检查](<run-17/acceptance.json>)

## 结果与范围

2026-12-03在本机原生Windows x64、PostgreSQL17.12与项目锁定Prisma6.19.3上，21份迁移及23项实际业务库检查通过；原生进程重启与pg_dump／pg_restore恢复通过。无Docker、WSL、容器、VM或Windows服务。每次使用新的任务数据目录、随机SCRAM口令与127.0.0.1端口，未连接已有数据库或Sub2API库。最终cleanup确认任务服务停止、监听与postmaster.pid消失，私有连接／口令文件删除。

[官方工具证明](<verified-tool.json>)核对EDB官方HTTPS列表、发布校验文件与下载ZIP的SHA-256一致：386,262,342字节，520c8c6f19abb3b31fa83ec5e486e2f769eedd7593d94e60a7cda8a5bfb4df91。工具只在本地.tools目录，未进入源码或交付包；不声称单独验证AuthentiCode签名。

## 实际执行证据

| 验证 | 实际结果 | 证据 |
| --- | --- | --- |
| 全新业务库迁移 | 21/21通过，逐份SHA-256记录 | [最终运行](<run-17/status.json>) |
| 实际不同登录角色 | runtime、verifier、source分离；财务DML、DDL、高权函数、角色切换均拒绝 | [检查](<run-17/acceptance.json>) |
| 精度、唯一／外键、锁和回滚 | 超精度不自动舍入；NaN／Infinity拒绝；FK／唯一／锁超时、回滚通过 | [检查](<run-17/acceptance.json>) |
| 事务并发与CAS | 20次跨连接累加；生产CAS失败回调只执行一次；重开连接通过 | [检查](<run-17/acceptance.json>) |
| 原始凭证与赠金单元 | 21份真实Ed25519测试原文入库，准入／重复拒绝／入账／撤销拒绝／正式store重开通过 | [赠金子步骤](<run-17/acceptance.json>) |
| 财务聚合篡改 | 改分录、同journal映射别名、伪造journal均被真实SQL拒绝，状态未提交 | [检查](<run-17/acceptance.json>) |
| 数据库进程重启 | 新连接读取提交计数与高精度数值保持 | [最终运行](<run-17/status.json>) |
| 原生备份恢复 | pg_dump custom→新库pg_restore→精确计数和金额字符串一致；私有dump删除 | [最终运行](<run-17/status.json>) |

23项检查包含赠金子步骤，不与子步骤相加；run-13／14／15为当时源码的中间通过快照，run-17是包含正式store重开的最终本轮实证。管理员仅用于DDL与合成before-state前置种植，真正应用通过低权runtime、独立verifier和只读source连接执行。测试签名、政策、预算和HTTP ACK均为合成业务数据，不是生产许可或真实上游效果。

## 发现并修复

- 初次直接postgres启动被管理员令牌拒绝，改用官方pg_ctl受限令牌；其子进程输出必须不继承父进程管道，避免启动命令等待。所有失败启动均确认进程和监听结束。
- [迁移007](<../../../packages/db/prisma/migrations/202612020007_prepared_normalized_units/migration.sql>)的外键循环变量c遮蔽pg_constraint别名；使用独立变量与限定系统表修复。
- [迁移013](<../../../packages/db/prisma/migrations/202612020013_native_key_pending_binding/migration.sql>)条件内CASE缺括号，真实PG无法创建函数；补括号不改变Key来源／绑定条件。
- runtime启动检查此前遗漏BYPASSRLS，真实负向登录证实后补齐；source身份和业务／原生数据库隔离也实际核验。
- 原始凭证advisory事务锁返回void，Prisma无法读取；转text返回，锁与事务范围保留。
- [向前迁移006](<../../../packages/db/prisma/migrations/202612030006_bonus_jsonb_subtraction/migration.sql>)修复赠金JSONB运算优先级和prepared-root未使用source_id变量与字段冲突；精确前后函数匹配，保留原始来源与单次准入限制。
- [向前迁移007](<../../../packages/db/prisma/migrations/202612030007_runtime_journal_mapping/migration.sql>)统一聚合／规范化journal、policy和owner的确定性标识映射；核对posted状态、原摘要、币种及每条分录，拒绝别名重复。TypeScript核验也使用同一映射，包含大写UUID和旧opaque owner回归。

两个早期迁移的语法修复用于此前未成功执行的全新安装；任何已记录旧摘要的目标需DBA核对schema与Prisma历史后制定升级，不静默修改迁移记录。新006／007是向前迁移。

## 源码验证

[相关回归](<final-related-regression.json>)9文件92/92通过；[严格类型](<strict-source-types.json>)126当前源码闭包零诊断、noEmit；[真实ESLint](<eslint-final.json>)10个变更源码／测试文件0错误0警告；全仓tsc -b --force exit0；验收入口node:test显式启动检查通过。生成客户端只在packages/db/generated/client，未写源码旁。

## 保留的失败

[migration-probes](<migration-probes/pg-migration-probe-anygrok-pg17-AzC9o6.json>)保留初始迁移错误；run-01至run-12保留BYPASSRLS遗漏、Prisma void、夹具缺审核／namespace／时间、JSONB优先级、变量冲突和标识映射等实际拒绝。run-16保留验收模块重名变量的测试代码错误。通过结果另存，没有覆盖旧失败。所有这些实例均已停止；早期启动探测的原始cleanup字段保留，后续确认无监听与PID见[清理核对](<cleanup-verification.json>)。

## 尚未完成

本轮补齐本机真实PG迁移、所列角色和原子财务路径的证据，不能自动宣布所有Key、扫描、周结、退款状态已在PG验收。生产部署／远端TLS／Linux／HA、崩溃或断电恢复、真实上游／身份／收付／推广预算与商业／隐私／财务批准、异地加密备份和密钥保管仍未完成，生产状态HOLD。界面未变，不把已有截图／录屏改称真实PG运行证明；本轮结果是数据库执行报告。

## 本轮源码候选

最终候选`candidate-20261203-b528c64`绑定源提交`b528c6488bc182346622f79281b4e239d72fb9df`，26,738,971字节，SHA-256为`2304ceafb94ac6209503e20687a0e46232673aa106f36997b49fef6b190590e3`。[13步独立干净重建全部通过](<archive/clean-rebuild.json>)，[22个旧归档／证据哈希不变](<archive/preservation.json>)，[源码manifest](<archive/archive-manifest.json>)与[归档验证](<archive/archive-validation.json>)分别保留。177个测试文件和1910个声明只是静态清单，不是执行通过数。真实PG验收在run-17单独记录，重建不重复启动数据库。公开日志标准化本机路径／换行并过滤秘密内容，原始日志与公开版本哈希分别记录；后续证据提交不回写固定ZIP。
