# AnyGrok 文档与图表交付检查

状态：文档静态完整性检查通过（0错误），图表/阅读器已完成下列范围内检查，Archify官方浏览器门禁存在明确限制。最终静态结果见[JSON报告](<documentation-static.json>)。业务测试全部 NOT_RUN，没有批准任何生产门禁。

## 实际验证边界

- 静态检查确认：8章、50条FR、12条IR、21条NFR、62个AC、47个TC、22个DEC；ID完整唯一、追踪引用有效、3个JSON样例可解析且UTC/epoch一致，需求与主入口202个Markdown引用、阅读器本地链接检查通过。检查的是文件和规划，不是业务实现。
- [阅读器检查](<reader/report.json>)包含8章导航/检索和1600/768/390视口；使用独立Edge注入完整本地HTML，不依赖用户浏览器或任何登录状态。
- Archify三图 validate/deliver/严格provenance check通过；官方browser-check受Windows DevTools pipe重启问题影响未完成，不能标为全流程通过。独立截图已read_image视觉审阅，不能替代官方四视口/双主题/runtime检查。
- Draw.io原生CLI与Graphviz不可用，使用技能允许的viewer后备真实渲染，保留9页可编辑XML。结构0错误/0警告，对象断言42/42、DOM边路径86/86；9页由制作者实际看图，集成人另抽查概念ER、充值时序、提现3页。详见[图册说明](<../diagrams/drawio/README.md>)；这不证明真实OAuth/支付或生产安全。
- [甘特验证](<roadmap-validation.md>)387/387通过：检查单源、CPM依赖、真实Mermaid渲染日期与ICS一致性。48项中44项排期、4项G4另列；2026-12-07至2027-02-11是条件情景，不是实际开发工期或GA。外部审批10工作日仅图面占位。

## 产物与来源

- [需求索引](<../README.md>) / [离线工作册](<../index.html>) / [追踪CSV](<../requirements/07-traceability.csv>)。
- [原总体方案](<../01-product-and-architecture.md>)与[原能力核验](<../02-sub2api-feasibility-and-validation.md>)保留；本轮未重新验证上游许可及真实接口。
- 所有示例费率、金额、币种引用只作结构/演算；商业参数以DEC审批为准。

## 不得外推

静态通过、图表能渲染、阅读器操作通过，不证明真实OAuth授权、商业转售资格、Grok套餐权益、付费来源隔离、上游隐私、真实支付出款、并发账本正确性或SLA。业务TC仍待实现后逐项执行和人工签认。

## 资源与清理

- 使用宿主机原生Node/Python与独立headless Edge，未启动Docker/WSL/虚拟化，未读改用户登录浏览器。
- [阅读器清理](<reader/report.json>)、[路线图清理](<roadmap-cleanup.json>)及[Draw.io清理](<drawio-profile-cleanup.json>)记录target、端口/临时服务或profile的关闭与删除。
- [Archify独立profile清理](<archify-profile-cleanup.json>)已确认无对应活动浏览器再删除精确profile路径；标准browser-check失败回执原样保留。
- 最终按精确anygrok/archify命令行标记检查自建浏览器进程为0；不关闭与任务无关的用户tab。

## 集成修订摘要

统一CreditOperation领域状态；补充首次授权申请权限SA、不可变quote契约和过期处理、gateway_epoch、billing_item级经济去重、价格/attempt不同冻结时点、conflicting计量状态和paid来源硬阻断。相应补充TC-037~047及追踪表，避免跨文档矛盾。

