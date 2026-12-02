# AnyGrok 交互逻辑图（Archify）

版本：v0.2 需求评审草案。所有图描述拟建方案，不是生产部署或财务测试结果。

| 图 | 交互 HTML | 可编辑语义源 | 阅读重点 |
|---|---|---|---|
| A1 总体职责与调用通路 | [打开架构图](<architecture-20261202-042029/anygrok-architecture.html>) | [JSON](<architecture-20261202-042029/candidate.json>) | React/TS 业务控制面与 Sub2API 数据面分开，内核只执行一次扣费 |
| A2 资金证据流 | [打开资金流图](<funds-20261202-042029/anygrok-funds.html>) | [JSON](<funds-20261202-042029/candidate.json>) | 充值本金、用量证据、请求规则快照共同支撑分润；消费余额不是收益钱包 |
| A3 提现生命周期 | [打开状态图](<payout-20261202-042029/anygrok-payout.html>) | [JSON](<payout-20261202-042029/candidate.json>) | 占款、审核、支付和结果未知分开；unknown 不解冻重付 |

## 验证边界

三图均通过 Archify 的 validate、deliver 与严格 provenance check。官方 browser-check 因 Windows DevTools pipe 启动/重启问题未完成，保留原始失败回执，**不宣称完整自动门禁通过**。随后使用独立 profile 的 headless Edge 生成截图并实际视觉审阅：总体图/资金图主图在截图中可读、无明显节点和关系重叠；它们下方说明卡需页面纵向滚动；提现图在截图中完整显示。此项独立审阅不能替代官方四视口、明暗主题和运行态检查。

预览：[总体图截图](<../../qa/archify-browser-fallback/architecture.png>)、[资金图截图](<../../qa/archify-browser-fallback/funds.png>)、[提现图截图](<../../qa/archify-browser-fallback/payout.png>)。

图内的状态展示是主路径摘要；完整守卫和多维状态以[领域状态规范](<../../requirements/04-domain-and-state-machines.md>)为准。图形所用费率、币种、渠道与准入限制不构成已批准商业参数。
