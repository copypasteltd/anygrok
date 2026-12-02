# AnyGrok v0.5 缺口补齐计划

基线为[只读复核台账](<../review/2026-12-02/consolidated-review.json>)，65工作包、281条逐项观察；观察中含重复、验证缺证及外部审批，不等同281个独立漏洞。历史v0.4与报告保留不回改。

## 本次授权

用户要求按缺口系统补齐开发。允许本地合成测试、构建和隔离浏览器；不授权真实OAuth、付费推理、现金收付、生产数据库写入、无人值守生产晋级。禁本地Docker/WSL/虚拟化，不修改原生Sub2API内核。

## 修改所有权

| 负责人 | 独占路径 | 工作包 |
|---|---|---|
| lead | API composition/routes/contracts overlay、domain shared types/state/access/governance/catalog/provisioning、ops/personal/engine接线、paymentprovider集成 | 权限、审批、配置、集成与最终验证 |
| fix-auth | API auth/security/webauthn/config及新identity服务 | W02~15 |
| fix-projections | domain context/query/export/pagination及tests | W20~25 |
| fix-supply | domain supply/lifecycle/jobs及tests | W29~39 |
| fix-finance | domain commerce/journal/money/worker/settlement及新financial模块 | W26~49 |
| fix-native-runtime | worker全部、API native-control/runtime、native adapter | 原生执行/摄取/秘密分域 |
| fix-storage | db schema/store/repository/migrations/tests | 数据约束、不可变审计与迁移 |
| fix-delivery | 打包/bootstrap/CI与专用tests | 交付完整性与工程门禁 |
| fix-frontend | site/console/ui | 正式能力驱动与真实WebAuthn交互 |

不并发全仓格式化、依赖安装或同一源文件；新接口先同步，局部测试单worker；集成者最后审diff及全量回归。

## 闭环状态

每个W项按planned → implementing → implemented_source → tested_local → verified_target记录；外部批准缺失记external_pending，原生不能提供的强保证记native_blocked。不能把c.demo删除、approved布尔或mock成功当生产完成。

最终将生成v0.5源码包/必需文件断言与逐项closure表，未实测PG/Redis/原生/渠道仍明确标未验收。
