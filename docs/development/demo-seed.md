# 本地 Demo Seed：用法、边界与复验

## 执行方式

从项目根目录运行 [演示初始化脚本](<../../scripts/seed-demo.ts>)：

~~~bash
node node_modules/tsx/dist/cli.mjs scripts/seed-demo.ts
~~~

默认仅写私有本地 [demo 状态快照](<../../.runtime/state/platform.runtimestate>)。可通过环境变量 STATE_FILE 指定另一份私有、以 .runtimestate 结尾的本地快照；路径、ACL、事务锁、原子替换及摘要由既有 [FileStore](<../../packages/db/src/file-store.ts>) 校验，脚本不自行覆盖 JSON。

- NODE_ENV=production：打开存储之前拒绝。
- ANYGROK_MODE=native 或任何非 demo 的显式模式：打开存储之前拒绝。
- 已有非 demo aggregate：拒绝，不降级、不重置。
- 不访问浏览器、网络、真实账户、原生模型或现金通道；不启动 Docker/WSL。

## 实际构造的数据

| 项目 | 首次创建时的效果 |
|---|---|
| 平台身份 | 按稳定 subject 建立/复用 consumer、supplier、operator、reviewer 四个不同身份；既有受限身份不重新激活或提升角色 |
| 充值演示 | DEMO_CREDIT 120 报价 → 接受 → 订单 → 假收款确认 → 信用履约 applied |
| Key | 一个 DEMO_ONLY_NOT_VALID 前缀的无效演示 Key；脚本不 claim secret、不打印完整 Key |
| 供给 | 假授权 → 隔离待审 → 独立 operator 审查 → active；没有真实 OAuth token |
| Usage | 0.012 的演示观察，state=held、financial_posted=false，不二次扣款 |
| 收益 | 独立 synthetic 25 DEMO_CREDIT 的 eligible fixture，显式 SIMULATION_SYNTHETIC_ELIGIBLE_NO_REAL_VALUE；不是将 held usage 变为已验证真实收益 |

DEMO_CREDIT 不表示 USD/CNY 或任何真实资产。合成收益没有因 seeding 自动结算、提现或出款。结果 JSON 明确 simulation=true、real_assets=false，列出 fixture ID、状态和 warnings。

## 幂等、CAS 与保留原则

- [领域并发守卫](<../../packages/domain/src/concurrency.ts>) 仍生效。脚本 helper 读取当前目标 revision，发送带双引号的 If-Match；接受报价使用 immutable quote_version=1，不跳过 CAS。
- 每个 fixture 命令有固定 seed:anygrok:v1: 幂等键；同键 replay 在领域中先于旧 CAS / 已消费 MFA 检查，脚本不会为回放重新发起动作。
- 每次运行、每个 actor 使用独立 UUID session binder，并在 beginStepUp / verifyStepUp / 受保护命令间保持相同绑定。这不是浏览器 session、cookie 或登录授权；不会写 state.sessions。只有明确 demo assertion 被使用。
- 不使用全局 processPendingDemo。只推进本次脚本新建的 queued / not_sent / simulation 操作；held、unknown、sent 或终态不可被 seed 自动重发。
- 已有订单、Key 和供给资源不会重建、撤销、激活或重置；已有 source-only / synthetic fixture 保持原状态。已有 supply 不 active/allowed/enabled 时，不借 seed 绕过审核或补收益，输出 warning。
- 保留旧 fixture businessKey（demo-usage-1 / synthetic-revenue-1）以免脚本升级时重复记账；冲突既有 fixture 拒绝覆盖。
- 完整 fixture 的重复运行先在 detached read 副本做本地预检；若没有变化，不打开写事务，因此连存储 envelope revision、mtime 和内容摘要也不变化。首次有缺项时仍在 FileStore 事务锁内重新计算并一次提交，失败回滚。日志在成功 commit 后输出。

## 本轮实际验证（2026-12-02）

1. 修复前实际命令 exit 1，定位接受报价的 PRECONDITION_REQUIRED；未绕过领域规则。
2. 修复后相同命令 **exit 0**；首次 changed=true，得到 1 个订单、1 个 Key、active supply、held usage 和独立 synthetic 25。
3. 再次运行相同命令 **exit 0 / changed=false**；fixture IDs、数量、状态不变。
4. 重复运行前后默认状态快照 SHA-256 相同：

~~~text
b5417f663cabe0dca42b6f4189ed3c710ba9a789a6e664c1744324728ab812b6
~~~

5. 该脚本单独以 TypeScript 5.9 strict / NodeNext / exactOptionalPropertyTypes / noUncheckedIndexedAccess 执行 noEmit 检查，**exit 0**。
6. NODE_ENV=production 与 ANYGROK_MODE=native 均在打开 store 前按预期拒绝；之后默认状态快照摘要仍相同。

本轮修改范围仅 [脚本](<../../scripts/seed-demo.ts>) 和本文；未修改领域核心、API、DB 或 root workspace 配置。没有真实上游或真实资金验收声明。现有业务 case 的各种未知/撤销分支本轮未另造交易逐一复测，不以本地 seed 成功替代领域及全仓已有测试。
