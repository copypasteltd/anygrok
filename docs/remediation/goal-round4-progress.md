# 续开发第4轮：Key正式变更接线与发送时序修复

> **总目标仍未完成，生产放行HOLD。** 本报告收集第3轮实际Key运行入口接线和第4轮发送时序修复的最终本地验证。配置齐全时仅支持更新/撤销，创建、轮换、一次性秘密交付仍关闭；真实PostgreSQL迁移、角色、触发器、并发、回滚及部署native行为未验。

## 实际变化

- [真实Key coordinator](<../../apps/api/src/native-key-coordinator.ts>)及[运行工厂](<../../apps/api/src/native-runtime.ts>)接入纯领域claim/hold/apply、真实cookie/CSRF/Origin证明、独立verifier admission与完整normalized重演。缺少签名能力、独立政策、来源服务或prepared-unit入口时拒绝启用。
- [实际HTTP路由](<../../apps/api/src/app.ts>)把会话证明传给[facade](<../../apps/api/src/native-control.ts>)的权威分支；旧inline recovery在权威模式下不能确认typed操作。
- [API原证据客户端](<../../apps/api/src/native-key-evidence-runtime.ts>)只读公钥，固定HTTPS、每次新challenge、原始Ed25519字节与事实逐项比对、原样registry持久化；[隔离attestor](<../../apps/worker/src/native-source-attestor.ts>)与[CLI](<../../apps/worker/src/native-source-attestor-main.ts>)执行独立GET和只读registry查询，不能由BFF自报verified代替。
- [verifier政策配置](<../../packages/db/src/native-key-policy-config.ts>)及[真实启动脚本](<../../scripts/normalized-verifier.mjs>)在服务listen前检查独立原政策和当前撤销；check-config明确未核数据库证据。
- [领域发送准入](<../../packages/domain/src/native-key-transitions.ts#L215>)再次核对当前会话/用户/权限/屏障/映射、政策、Key修订、原发送时间和固定计划。第4轮将该核对放进[永久发送登记事务](<../../apps/api/src/native-runtime.ts#L26>)，阻止登记已读到失效权限却仍发送。
- [NativeHttpTransport](<../../packages/sub2api-adapter/src/http.ts#L87>)在等待登记结束后检查关闭、generation和能力过期，send入口再次拒绝关闭/过期。取消不释放永久记录，重建客户端也不得重发原操作。

## K3-1可执行核实

[修前报告](<goal-round4-dispatch-race-before.json>)中的四例分别在coordinator检查后、登记读取当前状态前撤销会话、设置consumer屏障、关闭runtime或推进能力到过期；**每例都观察到1次PUT，预期0**。18项中只执行4例，14例按过滤器跳过；修前4失败不能记成业务测试通过。

[修后实际调用报告](<goal-round4-dispatch-race-after.json>)18/18通过。[独立复核](<goal-round4-dispatch-race-review.md>)确认before-load变更不会被FIFO或最终revision CAS自动阻止。[root核实与六门边界](<goal-round4-dispatch-race-verification.md>)给出伪代码、时间顺序、攻击者控制范围、负对照及限制。只有**1项P2代码级授权TOCTOU**；关闭/过期是相同边界的运行生命周期用例，不额外算漏洞。

已发请求不承诺追溯取消，授权检查点是此次永久发送登记事务；真实native若独立拒绝旧token可能阻止部署效果，此行为未验。没有跨用户、提权、资金或已部署漏洞认证结论。

## 最终验证

| 检查 | 实际结果 | 证据 |
|---|---|---|
| 最终全仓Vitest | **1623通过、0失败、2项PG跳过**；84文件 | [完整报告](<goal-round4-final-full-retest.json>) |
| coordinator + adapter联合复验 | **71/71通过**；3文件 | [联合报告](<goal-round4-dispatch-final-focused-retest.json>) |
| 实际runtime修后用例 | 18/18通过 | [前后对照后的报告](<goal-round4-dispatch-race-after.json>) |
| 全仓TypeScript | exit0 | [机器进度](<goal-round4-progress.json>) |
| 最终新增测试strict noEmit | exit0 | [机器进度](<goal-round4-progress.json>) |
| 源码边界、AST语法及patch | 376边界文件、308语法文件无finding；diff-check exit0 | [源码检查](<goal-round4-source-checks.json>) |

集合有重叠，不可相加或视为独立需求完成数。[七项取消/永久记录测试](<../../packages/sub2api-adapter/src/dispatch-cancellation.test.ts>)包含正常延迟发送一次、关闭/过期零fetch、取消后记录不释放、重建不重发及拒绝准入零fetch。实际NativeClient/HTTP/facade/runtime、独立attestor签名及完整normalized verifier都被调用，native fetch和数据库transaction为合成注入，**不是PG实库或真实native验收**。

## 保留的失败与诊断

[最初联合检查](<goal-round4-dispatch-focused.json>)70通过、1项完整HTTP启动超时；[60秒复验](<goal-round4-dispatch-final-focused.json>)仍同例超时；[首次全仓](<goal-round4-final-full-regression.json>)1622通过、同例超时、2项PG跳过。没有删除或跳过该用例，也没有放宽权限/事实断言。[阶段诊断](<goal-round4-http-diagnostic.json>)显示单独启动/请求/关闭正常完成，HTTP约327ms；联合71项中该例约213ms，最终全仓通过。只有测试的可选诊断计时新增，未据此宣称所有环境启动稳定性已被证明。

## 下一步仍须开发

1. 独立原Key创建响应capture和原dispatch身份绑定；不能从BFF响应、marker或同名查找推断执行成功。
2. 有界持久化加密秘密存储、原session绑定的一次性交付与重启恢复，和回读状态分离。
3. 创建闭环完成后再接轮换/补偿；对齐固定30分钟来源idle政策并处理真实历史binding证据过期。
4. 继续剩余65项的其他代码缺口：local weekly权威proposal、开户producer字段、风险/退款native stop/drain、容量来源等。
5. 在获授权环境完成真实PG/native及恢复验收；不用本地Docker/WSL/虚拟化，不把合成fixture当生产事实。

## 当前台账与交付快照

[当前台账](<current-progress.json>)与[本轮机器进度](<goal-round4-progress.json>)记录最新状态。[源码哈希清单](<goal-round4-source-manifest.json>)固定实际19个实现/测试文件。历史[v0.5交付包](<../../releases/AnyGrok-source-v0.5.0.zip>)SHA256重新核对不变，不包含后续第1至4轮工作树修改，未被覆盖或冒充新版。

全部自启后台任务及子agent结果已收集。没有真人凭据、真实现金或native资源调用，没有浏览器tab或本地虚拟化资源；Sub2API内核保持未改。总目标继续active。
