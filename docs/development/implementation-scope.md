# v0.4 源码实现边界

本轮按 Native-first 开始源码实现。生产依赖与商务前提未配置时 fail-closed；默认 demo 为本地可运行模拟闭环，不涉及真实资金或上游资源。

## 持久化裁定 ADR-IMPL-001

首版业务运行引擎采用 JSON 可序列化聚合快照，通过 MemoryStore（测试）、FileStore（本地演示）和 PostgreSQL/Prisma singleton行锁事务存储统一保证本地操作原子性。PostgreSQL用于native/production，FileStore禁止生产。66张规范化表保留为拆分设计参考，不宣称每张表已有生产repository；演进应做受控迁移，而不是两套业务数据同时可写。

运行时来源只能是AnyGrok业务库，不连接Sub2API内部数据库。平台只用原生HTTP适配；无完整扣费证据不自动确认供应应付。

## 验证等级

单元/合成集成/本地浏览器通过仅证明该配置与数据范围。真实X授权、Grok许可/隔离、支付出款、PG/Redis部署、内核兼容及自动升级必须另有实际环境验证，不能把demo写成生产接通。
