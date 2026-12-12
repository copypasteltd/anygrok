# @anygrok/db

[English](<README.en.md>) · [数据库验收指南](<../../docs/guides/postgres-native-acceptance.md>) · [最终真实PG证据](<../../docs/remediation/postgres-native-2026-12-03/README.md>)

AnyGrok独立业务存储，禁止Sub2API数据库连接、CDC或原生表trigger。源码默认指向src，生产node --conditions=production选择dist。

PostgresStore使用锁定Prisma6.19.3客户端、单聚合revision/CAS和受限规范化财务入口。runtime、独立verifier、原始来源registry／只读source和迁移owner分离；runtime无直接财务DML／高权builder权限，启动拒绝superuser、CREATEROLE／CREATEDB、BYPASSRLS及业务对象owner。

前轮原生PG17.12在本机真实执行21迁移、23项角色／事务／财务检查，赠金原始签名凭证、单次准入／入账／重复与撤销拒绝、正式store重开、journal篡改拒绝、进程重启和pg_dump／pg_restore通过。对应合成业务数据与测试签名只证明技术链路，不批准预算／真实native效果。生产目标与未覆盖业务转移单独验收。

~~~sh
node scripts/pnpm.mjs db:generate
node scripts/native-postgres-acceptance.mjs --bin D:/operator/pgsql/bin --output docs/remediation/new-pg-run --run
~~~

Prisma生成不连接数据库；生成物在generated/client并被源码交付排除。验收入口仅支持新任务临时原生Windows PG17实例，不接受已有库URL，不注册服务，结束确认停机并删除私有连接／口令文件。工具下载与官方校验见指南，不在源码包中捆绑数据库二进制。

迁移按顺序使用相同owner和事先批准的public.btree_gist，不使用db push。早期迁移语法修复适用于从未成功安装的全新库；已记录旧摘要的目标必须DBA核对实际schema与Prisma历史后升级，不自动改写迁移历史。006／007是保留权限／来源约束的向前SQL修复。

Memory/FileStore、fake SQL和真实PG证据范围不同，不能互相替代。看[实际运行](<../../docs/remediation/postgres-native-2026-12-03/run-17/status.json>)而非仅看DDL是否存在。

最新[核心主链证据](<../../docs/remediation/core-pg-2026-12-03/README.md>)扩展到23迁移、26检查，覆盖正式开户、scanner和空收益周结准备／认证审核／发布。向前008精确重命名scope锁变量，向前009允许受限审核／发布revision＋1并保持冻结字段。正向及持久撤销、批次回退／水位／覆盖替换拒绝通过；真实上游、非零结算和生产仍未验收。
