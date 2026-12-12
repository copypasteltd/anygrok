# 原生Windows PostgreSQL业务库验收

[English](<postgres-native-acceptance.en.md>) · [部署](<deployment.md>) · [实际结果](<../remediation/postgres-native-2026-12-03/README.md>)

## 已验证范围

本机已使用官方EDB便携二进制运行真实PostgreSQL17.12，无Docker、WSL、容器或VM。每次使用新的临时数据目录、随机SCRAM口令和127.0.0.1随机端口，不注册Windows服务、不连接已有数据库或Sub2API库。正式生产数据库、远端TLS、Linux宿主、真实身份／收付／上游效果仍需单独验收。

真实PG覆盖21份迁移、23项业务检查及其赠金子步骤：分离登录角色、财务DML与DDL拒绝、BYPASSRLS拒绝、金额精度与非有限数拒绝、唯一与外键约束、行锁、回滚、20次跨连接写入、生产模式CAS冲突且不重跑回调、prepared-unit原子提交、原始Ed25519凭证、赠金单次准入／入账、重复预留与来源撤销拒绝、入账后正式存储入口重开、聚合journal篡改拒绝。另有进程重启和pg_dump／pg_restore实际恢复。子步骤属于23项检查内，不相加成独立总数。

业务前提由管理员在临时库植入完整合成fixture；实际应用使用低权runtime与独立verifier／只读source连接。测试签名不代表真实预算或商业批准，合成HTTP ACK不代表已操作真实上游。

## 准备原生工具

操作者可以选用自己已核验的原生PG17目录。本次来源为[EDB官方列表](https://www.enterprisedb.com/download-postgresql-binaries)中的[Windows17.12下载入口](https://sbp.enterprisedb.com/getfile.jsp?fileid=1260728)，实际跳转到官方get.enterprisedb.com归档。

[官方SHA-256](https://get.enterprisedb.com/postgresql/postgresql-17.12-2-windows-x64-binaries.zip.sha256)：

~~~text
520c8c6f19abb3b31fa83ec5e486e2f769eedd7593d94e60a7cda8a5bfb4df91
~~~

本次ZIP为386,262,342字节；先下载并计算摘要，完全相等后才解包运行。只提取pgsql/bin、lib、share；实际工具与库均不进入源码包。只证明官方HTTPS发布摘要与下载字节一致，不声称额外AuthentiCode签名已验证。官方页面变化或摘要不符时停止，不猜镜像或改用其他主版本。

项目需先按锁文件安装依赖，并显式生成Prisma6.19.3客户端，生成不执行迁移：

~~~sh
node scripts/pnpm.mjs db:generate
~~~

生成目录为packages/db/generated/client，不在TypeScript源码旁生成JS。

## 显式运行

~~~sh
node scripts/native-postgres-acceptance.mjs --bin D:/operator/pgsql/bin --output docs/remediation/my-new-pg-run --run
~~~

--bin必须是操作者选定的绝对路径，包含postgres、pg_ctl、initdb、psql、pg_dump、pg_restore。--output必须是仓库内尚不存在的新目录，失败结果不覆盖。没有--run则不启动。仅Windows原生路径受当前脚本验证；不能把这个入口用于已有数据库。脚本没有连接目标URL参数。

当前Windows会话若使用管理员令牌，直接启动postgres会被引擎拒绝。入口使用官方pg_ctl创建受限进程，输出不继承会阻塞父进程的管道；不创建本机账户或服务。引擎设置保留fsync默认值。

## 迁移与角色

入口先在自建库安装public.btree_gist，再按目录顺序执行原始SQL，不使用db push。所有迁移保持同一owner，以维持SECURITY DEFINER与invoker helper所有权校验。runtime、verifier、只读source、ledger和负向BYPASSRLS身份使用分开的登录与随机口令；PUBLIC的数据库CREATE／TEMP和schema CREATE被撤销。BYPASSRLS只用于证明runtime启动检查会拒绝。

两个历史迁移此前从未在本会话真实执行成功，已修正阻止全新安装的PL/pgSQL变量／CASE语法问题。006、007是向前修复迁移，分别修复JSONB提取后的字段剔除、未使用变量冲突，以及聚合／规范化journal标识对应。**若目标已记录旧迁移摘要，必须由DBA核对实际schema和Prisma迁移历史后制定升级，不能静默改写_migrations或自动标记已应用。**

runtime不直接写journal／balance／原始registry，不直接调用高权helper；verifier不能执行应用root函数；source不能更新聚合。SQL映射函数只转换既有确定性标识，既不授予权限，也不构造证据。聚合journal须匹配posted行、原摘要、币种和每条分录；同一规范化ID的别名副本被拒绝。

## 结果与清理

每个阶段记录真实退出码、迁移SHA-256与脱敏结果；私有数据目录与连接口令不公开。失败时finally停止本次PG，检查监听与postmaster.pid均消失；私有连接和口令文件删除。转储文件只在任务临时目录恢复到新库后删除，不作为公开附件。原始临时数据目录可能保留合成数据库以便诊断，但没有运行服务。

本次最终[run-17](<../remediation/postgres-native-2026-12-03/run-17/status.json>)的状态为NATIVE_POSTGRES_ACCEPTANCE_PASS，23项检查、重启、恢复均通过，cleanup确认停止且监听消失。之前失败与中间通过报告按各自快照保留。完整生产备份仍需独立加密、异地存储、密钥保管与目标恢复演练；本机pg_dump恢复不替代它们。

## 开户、扫描与周结扩展

最新[核心PG运行](<../remediation/core-pg-2026-12-03/run-10/status.json>)执行23份迁移、26项业务检查。开户5步、扫描5步、周结11步均属于新增的3项检查内，不独立相加。正式认证请求、独立原始registry、当前DB重演、prepared-unit和正式store重开均在低权登录下运行；引擎重启后三库状态一致。

向前008保留原rootKey锁次序，仅重命名变量消除API幂等scope字段冲突；009允许两步周结原审核／发布各revision＋1，其周期、政策、币种、覆盖和水位仍不可变。实际SQL负测拒绝版本回退、closed重开和覆盖／水位替换。生产目标不能静默修改Prisma历史。

测试初始权限／会话／step-up和独立签名为合成前提；scanner client与raw原文provider也为合成来源。周结只验空收益批次，不涵盖非零statement、储备、调整或支付。前置覆盖缺失／撤销通过lookup响应注入负测；另有真实数据库revocation表写入，旧发布提案在只读原始查询不可用后重演被拒。转储恢复仍仅针对合成计数库。详情及失败记录见[本轮双语报告](<../remediation/core-pg-2026-12-03/README.md>)。
