# AnyGrok 可编辑逻辑图册 · draft v0.2

## 入口

- [九页可编辑源](<anygrok-logic-atlas.drawio>)
- [离线审阅图册](<atlas-review.html>)
- [Manifest](<manifest.json>)

## 页面与流程

| 页 | PNG 草稿 | 对应流程 | 状态 |
|---|---|---|---|
| p01 | [01 系统与信任边界](<01-p01.draft.png>) | architecture / control vs data plane | 已渲染 / 已read_image / 引用通过 |
| p02 | [02 身份与资源映射 · 概念 ER](<02-p02.draft.png>) | conceptual ER, NOT physical schema | 已渲染 / 已read_image / 引用通过 |
| p03 | [03 Grok 授权与隔离入池](<03-p03.draft.png>) | supply OAuth onboarding | 已渲染 / 已read_image / 引用通过 |
| p04 | [04 审核、调度与撤销生命周期](<04-p04.draft.png>) | supply review and revocation | 已渲染 / 已read_image / 引用通过 |
| p05 | [05 充值到账时序](<05-p05.draft.png>) | payment confirmed -> ledger/outbox -> idempotent credit -> receipt | 已渲染 / 已read_image / 引用通过 |
| p06 | [06 调用、重试与唯一执行扣费](<06-p06.draft.png>) | request / attempt / debit | 已渲染 / 已read_image / 引用通过 |
| p07 | [07 计费证据到供给收益归因](<07-p07.draft.png>) | billing evidence / attribution / earning | 已渲染 / 已read_image / 引用通过 |
| p08 | [08 周结、风险保留与调整](<08-p08.draft.png>) | weekly close -> conditional release | 已渲染 / 已read_image / 引用通过 |
| p09 | [09 提现与 result_unknown 处理](<09-p09.draft.png>) | earnings payout lifecycle | 已渲染 / 已read_image / 引用通过 |

## 验证

- bundled Python 3.12.14 + diagramctl doctor：draw.io CLI / Graphviz missing。未安装、更新依赖或启动虚拟化。
- 隔离 headless Edge viewer DOM 后备：C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe；未使用用户浏览器、登录态或用户 tabs。
- [结构分数](<../../qa/drawio-validate-score.txt>)：0 errors / 0 warnings / score 0。
- [对象报告](<../../qa/drawio-object-reference-report.json>)：42/42，覆盖父子、边端点、归属、来源行及资金/授权分支。
- [DOM 路径报告](<../../qa/drawio-dom-verification.json>)：86/86实际viewer路径匹配；未发现检测范围内边穿无关节点。
- [视觉记录](<../../qa/drawio-visual-review.json>)：9页均通过read_image实际查看；最多2轮自动视觉修复。
- 第05页用bundled seqlayout.py自动几何；其他视图8–12业务节点；没有手工15+业务节点大图。

## 限制

1. 拟建逻辑，不是部署状态；不证明OAuth、支付、商业授权或生产安全通过。
2. 原生draw.io CLI缺失；交付是真实viewer DOM后备PNG，不称原生CLI导出。
3. Edge新profile初始化超时；预热隔离profile顺序渲染成功。p03最终输出已取得且检查，但进程在输出后需限时清理，exit1是终止而非自然完成。
4. p05仅渲染后修正message data-owner元数据；可见标签、样式与几何未变。
5. DOM端口检查为坐标关联；正交段不覆盖全部圆角；保留SVG路径和文字锚点，不宣称数学证明所有字形不碰撞。
6. 概念ER不是物理schema；OAuth客户端/商业供给许可、金额费率、KYC与支付渠道待确认。
7. 不含真实Prompt、凭证、卡号；充值本金不进提现，result_unknown不可解冻重付。
8. 需要原生CLI正式导出时由用户提供可用draw.io桌面/CLI，本次不为看PNG要求安装。

## 工具

[生成器](<../../tools/drawio-build-atlas.py>)、[环境检查](<../../tools/drawio-environment.py>)、[后备渲染器](<../../tools/drawio-render-atlas.py>)、[对象QA](<../../tools/drawio-check-atlas.py>)、[DOMQA](<../../tools/drawio-dom-verify.py>)均为本任务docs下独立工具；不修改原需求文档。
