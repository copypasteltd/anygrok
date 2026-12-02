# K3-1 执行核实与修复边界

状态：**原代码授权时序缺陷已通过确定性用例复现，修复后的实际runtime用例通过18/18**。更广回归的最终结果以[本轮进度](<goal-round4-progress.json>)为准。未执行真实PG并发或真实native请求，不宣称已部署环境可被利用。

## 精确主张与信任边界

最初有效且持有正确cookie、CSRF、Origin和step-up的用户提交自己的Key更新，claim已提交且coordinator检查通过后，在发送登记读取当前状态前发生合法会话撤销或consumer屏障。原登记事务只验证幂等记录；它读到新权限状态也仍允许发送一次PUT。后续独立回读或apply拒绝不能阻止已发出的写请求。

用户控制合法请求及提交时机，**不控制**可信政策、撤销/风险决定、签名或别人的映射；测试hook模拟合法已提交状态，不授予用户数据库写权限。关闭和manifest过期是同一等待边界的运行生命周期问题，独立于会话/屏障的授权缺陷。

## 前后对照

[原代码报告](<goal-round4-dispatch-race-before.json>)：18声明、4运行失败、14过滤跳过；会话撤销、consumer屏障、runtime关闭、manifest过期四例都预期PUT=0而实际PUT=1。这里的失败是修前复现成功，不能计为业务测试通过。

[修后实际调用报告](<goal-round4-dispatch-race-after.json>)：18/18通过。包含正常更新/撤销成功、重复请求不重发、缺失/错误证明拒绝、独立服务不可用、真实HTTP路由以及四种延迟登记时序。实际NativeClient、runtime工厂、facade、独立attestor、Ed25519原字节和normalized verifier重演都参与；nativeHTTP和DB transaction是合成注入，非实库执行。

伪代码：

```text
submit(valid Key update with current session and step-up)
commit typed original claim
validate coordinator snapshot
commit legitimate session revocation / consumer barrier
reserve(original operation) using newer snapshot
BEFORE: check only duplicate/conflict -> reserved -> native PUT
AFTER: recheck original dispatch plan/current session/owner/policy/revision -> reject -> no PUT
```

原顺序可为 t_check < t_revoke_commit < t_reserve_load <= t_reserve_commit < t_fetch。FIFO只保护单次store调用；独立事务之间可以存在已提交写入。PostgresStore callback-once与最终revision CAS能挡初始load之后的并发修改，不能挡load之前已经包含在snapshot中的撤销。没有无限重试或虚构丢锁。

## 修复

[实际BFF发送登记](<../../apps/api/src/native-runtime.ts#L26>)在永久记录写入前核对runtime关闭/能力过期，以及真实`nativeKeyDispatchPlan`当前会话、用户、屏障、映射、原意图/计划/政策、Key修订、原发送时间、actor、幂等键和实例世代。对同一操作的重复/冲突仍保持永久幂等。

[传输层](<../../packages/sub2api-adapter/src/http.ts#L87>)在await reserve之后再次检查closed/generation/manifest expiry，send入口也拒绝关闭/过期状态。未发生fetch时取消不会释放永久登记，重建客户端也不得重发同一操作。[独立传输测试](<../../packages/sub2api-adapter/src/dispatch-cancellation.test.ts>)有正常发送一次、关闭/过期零fetch、保留永久记录和重建不重发等用例。

授权以本次发送登记事务为检查点：登记之后才提交的撤销不承诺追溯取消已经授权/已经发出的请求；不构造跨DB和网络的分布式原子事务。读取到已撤销权限的登记事务必须拒绝，此次修复覆盖的正是该边界。

## 对抗式复核与六门结论

| 门 | 核实证据与限制 |
|---|---|
| Process | 原数据流review、API合同、同步分析、可执行前后对照和负例均已完成；独立[复核记录](<goal-round4-dispatch-race-review.md>)未修改源码或重复执行测试。 |
| Reachability | 使用实际runtime工厂，在claim成功后、reserve初始load前注入合法撤销；原代码实际到达native PUT。不是初始无授权请求。 |
| Real impact | 仅确认一次原本应被当前授权拒绝的自有Key更新；无跨用户、提权、资金或凭据泄露结论。关闭/过期本身只归运行正确性。 |
| PoC | 修前四例各一PUT；修后同例零PUT且正常路径通过。fake native模型/DB只证明代码路径，不证明部署效果。 |
| Bounds | 使用显式async顺序而非概率时间窗口；原permanent fence限制至多一发，不声称可扩大为任意重发。 |
| Environment | FIFO/CAS不防已在reserve load前提交的变化；真实原生端若独立撤销token可以阻止部署效果，该行为未验。 |

结论：**1项有界代码级授权TOCTOU为TRUE POSITIVE；4种时序不是4个漏洞。** 正常路径、缺失初始证明、重复请求和更早撤销的负对照说明并非把所有请求拒绝后误判修复。没有将scope扩大为已部署漏洞认证；本轮全局生产状态仍HOLD。
