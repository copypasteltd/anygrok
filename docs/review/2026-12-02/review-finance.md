# review-finance 独立资金需求符合性复核

**结论：不是100%完全满足原需求。** 20FR均逐项复核，62AC均单列；{"requirements":{"partial":19,"absent":1},"acceptanceVerdicts":{"partial":40,"absent":14,"implemented":5,"undecidable":1,"contradicted":2},"acceptanceCoverage":{"不完全":56,"覆盖":5,"未知":1}}。真实金融链大部分仍是demo或关闭；正确拒绝不等于功能实现。

本轮只读规范、业务实现、调用路径及历史证据；不改源码、不安装、不运行测试/build/服务/browser、不联网、不读真实secret、无Docker/WSL。仅写本报告及[review-finance.json](<../../../docs/review/2026-12-02/review-finance.json>)。未声称运行官方slash插件。

## 历史证据（不是本轮执行）

[verified-regressions.stdout.txt:24–41](<../../../docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)显示domain58/payment34/native-runner19、整体357PASS/1SKIP；[verified-regressions.json:11–15](<../../../docs/delivery/validation/verified-regressions.json#L11-L15>)记录exit0。PGintegration是SKIP。测试源码断言范围已逐条引用于JSON，不把文件存在当已执行。

## 20FR总表

|编号|标题|判定|主要缺口|代码证据|
|---|---|---|---|---|
|FR-BILL-001|支付订单与 quote 快照|partial|FIN-REAL-WIRING、FIN-PAYMENT-EXCEPTION|[commerce.ts:13–64](<../../../packages/domain/src/commerce.ts#L13-L64>)；[commerce.ts:218–240](<../../../packages/domain/src/commerce.ts#L218-L240>)；[index.ts:97–122](<../../../packages/payment-adapters/src/index.ts#L97-L122>)|
|FR-BILL-002|支付服务端确认与重复通知|partial|FIN-REAL-WIRING、FIN-PAYMENT-EXCEPTION|[commerce.ts:218–240](<../../../packages/domain/src/commerce.ts#L218-L240>)；[app.ts:78–112](<../../../apps/api/src/app.ts#L78-L112>)；[index.ts:159–192](<../../../packages/payment-adapters/src/index.ts#L159-L192>)|
|FR-BILL-003|充值入额度、outbox 与跨系统幂等|partial|FIN-CREDIT-VERIFY、FIN-HISTORICAL-TEST|[commerce.ts:218–240](<../../../packages/domain/src/commerce.ts#L218-L240>)；[worker.ts:24–115](<../../../packages/domain/src/worker.ts#L24-L115>)；[engine.ts:49–85](<../../../packages/domain/src/engine.ts#L49-L85>)|
|FR-BILL-004|实付、赠金与 bonus provenance|partial|FIN-FUNDING-ALLOCATION、FIN-NATIVE-LIMIT|[commerce.ts:229–233](<../../../packages/domain/src/commerce.ts#L229-L233>)；[journal.ts:20–67](<../../../packages/domain/src/journal.ts#L20-L67>)；[worker.ts:302–339](<../../../packages/domain/src/worker.ts#L302-L339>)|
|FR-BILL-005|计费镜像、logical request 与 attempt|partial|FIN-DEBIT-ATTRIBUTION、FIN-NATIVE-LIMIT、FIN-HISTORICAL-TEST|[native-control.ts:177–215](<../../../apps/api/src/native-control.ts#L177-L215>)；[worker.ts:341–386](<../../../packages/domain/src/worker.ts#L341-L386>)；[10-implementation-and-traceability.md:14–24](<../../../docs/technical/10-implementation-and-traceability.md#L14-L24>)|
|FR-BILL-006|金额、费率、quote 精度与舍入|partial|FIN-ROUNDING、FIN-HISTORICAL-TEST|[money.ts:3–32](<../../../packages/domain/src/money.ts#L3-L32>)；[journal.ts:20–67](<../../../packages/domain/src/journal.ts#L20-L67>)；[commerce.ts:13–64](<../../../packages/domain/src/commerce.ts#L13-L64>)|
|FR-BILL-007|三方对账、差异与补偿|partial|FIN-RECON、FIN-CREDIT-VERIFY|[native-control.ts:177–215](<../../../apps/api/src/native-control.ts#L177-L215>)；[context.ts:31–47](<../../../packages/domain/src/context.ts#L31-L47>)；[engine.ts:149–165](<../../../packages/domain/src/engine.ts#L149-L165>)|
|FR-BILL-008|退款、拒付与已消费资金追溯|partial|FIN-REFUND、FIN-FUNDING-ALLOCATION、FIN-ADJUSTMENT、FIN-NATIVE-LIMIT|[commerce.ts:130–143](<../../../packages/domain/src/commerce.ts#L130-L143>)；[worker.ts:302–339](<../../../packages/domain/src/worker.ts#L302-L339>)；[worker.ts:8–85](<../../../packages/domain/src/worker.ts#L8-L85>)|
|FR-SET-001|实际供给归因与历史所有权|partial|FIN-EPOCH-LATE、FIN-DEBIT-ATTRIBUTION、FIN-NATIVE-LIMIT|[supply.ts:127–143](<../../../packages/domain/src/supply.ts#L127-L143>)；[worker.ts:214–220](<../../../packages/domain/src/worker.ts#L214-L220>)；[worker.ts:341–386](<../../../packages/domain/src/worker.ts#L341-L386>)|
|FR-SET-002|净实付分润、缓存与专项补贴|absent|FIN-NET-EARNINGS、FIN-FUNDING-ALLOCATION、FIN-NATIVE-LIMIT|[worker.ts:341–386](<../../../packages/domain/src/worker.ts#L341-L386>)；[commerce.ts:229–233](<../../../packages/domain/src/commerce.ts#L229-L233>)；[native-control.ts:177–215](<../../../apps/api/src/native-control.ts#L177-L215>)|
|FR-SET-003|周结周期、关账与重复执行|partial|FIN-WEEK-SCHEDULE、FIN-CLOSED-DIGEST、FIN-RESERVE、FIN-APPROVAL、FIN-HISTORICAL-TEST|[ops.ts:77–106](<../../../packages/domain/src/ops.ts#L77-L106>)；[worker.ts:249–276](<../../../packages/domain/src/worker.ts#L249-L276>)；[queue.ts:12–18](<../../../apps/worker/src/queue.ts#L12-L18>)|
|FR-SET-004|迟到记录、退款与结算调整|partial|FIN-ADJUSTMENT、FIN-CLOSED-DIGEST|[ops.ts:212–231](<../../../packages/domain/src/ops.ts#L212-L231>)；[worker.ts:249–276](<../../../packages/domain/src/worker.ts#L249-L276>)；[supply.ts:127–143](<../../../packages/domain/src/supply.ts#L127-L143>)|
|FR-SET-005|风险保留、自买自卖与释放|partial|FIN-RESERVE、FIN-APPROVAL、FIN-DEBIT-ATTRIBUTION、FIN-NATIVE-LIMIT|[ops.ts:108–115](<../../../packages/domain/src/ops.ts#L108-L115>)；[worker.ts:249–276](<../../../packages/domain/src/worker.ts#L249-L276>)；[ops.ts:28–50](<../../../packages/domain/src/ops.ts#L28-L50>)|
|FR-SET-006|账单、结算报表与隐私|partial|FIN-EXPORT、FIN-CLOSED-DIGEST、FIN-DEBIT-ATTRIBUTION|[supply.ts:106–125](<../../../packages/domain/src/supply.ts#L106-L125>)；[settlement-view.ts:6–17](<../../../packages/domain/src/settlement-view.ts#L6-L17>)；[ops.ts:232–244](<../../../packages/domain/src/ops.ts#L232-L244>)|
|FR-PAY-001|提现资格、收款主体与 quote|partial|FIN-REAL-WIRING、FIN-APPROVAL、FIN-HISTORICAL-TEST|[commerce.ts:13–64](<../../../packages/domain/src/commerce.ts#L13-L64>)；[commerce.ts:166–208](<../../../packages/domain/src/commerce.ts#L166-L208>)；[ops.ts:28–50](<../../../packages/domain/src/ops.ts#L28-L50>)|
|FR-PAY-002|提现占款与并发控制|partial|FIN-REAL-WIRING、FIN-HISTORICAL-TEST、FIN-ROUNDING|[commerce.ts:166–208](<../../../packages/domain/src/commerce.ts#L166-L208>)；[engine.ts:49–85](<../../../packages/domain/src/engine.ts#L49-L85>)；[journal.ts:20–67](<../../../packages/domain/src/journal.ts#L20-L67>)|
|FR-PAY-003|提现审核与受控提交|partial|FIN-APPROVAL、FIN-PAYOUT-RESULT、FIN-HISTORICAL-TEST|[ops.ts:28–50](<../../../packages/domain/src/ops.ts#L28-L50>)；[ops.ts:249](<../../../packages/domain/src/ops.ts#L249>)；[worker.ts:19–23](<../../../packages/domain/src/worker.ts#L19-L23>)|
|FR-PAY-004|出款结果未知与防止重复打款|partial|FIN-PAYOUT-RESULT、FIN-HISTORICAL-TEST|[worker.ts:8–85](<../../../packages/domain/src/worker.ts#L8-L85>)；[commerce.ts:166–208](<../../../packages/domain/src/commerce.ts#L166-L208>)；[index.ts:97–122](<../../../packages/payment-adapters/src/index.ts#L97-L122>)|
|FR-PAY-005|出款回调、最终结果与乱序冲突|partial|FIN-PAYOUT-RESULT、FIN-HISTORICAL-TEST|[worker.ts:228–242](<../../../packages/domain/src/worker.ts#L228-L242>)；[worker.ts:8–85](<../../../packages/domain/src/worker.ts#L8-L85>)；[app.ts:78–112](<../../../apps/api/src/app.ts#L78-L112>)|
|FR-PAY-006|撤销、取消与释放占款|partial|FIN-PAYOUT-RESULT、FIN-HISTORICAL-TEST|[commerce.ts:166–208](<../../../packages/domain/src/commerce.ts#L166-L208>)；[worker.ts:8–85](<../../../packages/domain/src/worker.ts#L8-L85>)；[worker.ts:228–242](<../../../packages/domain/src/worker.ts#L228-L242>)|

## 62AC覆盖表

“覆盖”仅指该AC的Then边界；模拟/阻断不能推广为生产功能PASS。“不完全”包含目标能力不存在；“未知”不猜测。

|编号|覆盖|判定|说明|规范|
|---|---|---|---|---|
|AC-BILL-001-A|不完全|partial|demo冻结摘要/主体已守卫，生产quote不存在。|[03-financial-rules.md:94](<../../../docs/requirements/03-financial-rules.md#L94>)|
|AC-BILL-001-B|不完全|absent|无过期实收/第二成功交易异常认领分录链。|[03-financial-rules.md:95](<../../../docs/requirements/03-financial-rules.md#L95>)|
|AC-BILL-001-C|覆盖|implemented|非demo c.demo拒绝quote，demo明确simulation；只覆盖TBD阻断，不等于收款已实现。|[03-financial-rules.md:96](<../../../docs/requirements/03-financial-rules.md#L96>)|
|AC-BILL-002-A|覆盖|implemented|正式webhook/资金确认路径503，浏览器不能在native加款；demo确认显式simulation。|[03-financial-rules.md:112](<../../../docs/requirements/03-financial-rules.md#L112>)|
|AC-BILL-002-B|不完全|partial|demo单order固定tx去重；Mock event去重，但真实交易inbox并发链未接。|[03-financial-rules.md:113](<../../../docs/requirements/03-financial-rules.md#L113>)|
|AC-BILL-002-C|不完全|partial|Mock拒错签名/金额；真实旧failed冲突审计与原交易核查未接。|[03-financial-rules.md:114](<../../../docs/requirements/03-financial-rules.md#L114>)|
|AC-BILL-003-A|不完全|partial|aggregate持久outbox有，demo恢复可推进；native worker不领取金融链。|[03-financial-rules.md:131](<../../../docs/requirements/03-financial-rules.md#L131>)|
|AC-BILL-003-B|不完全|partial|禁止重发正确；query unsupported且confirmed仍hold，未完成原结果确认。|[03-financial-rules.md:132](<../../../docs/requirements/03-financial-rules.md#L132>)|
|AC-BILL-003-C|不完全|partial|single dispatch保守，TTL/coordinator真实部署未核验，缺原单差异恢复。|[03-financial-rules.md:133](<../../../docs/requirements/03-financial-rules.md#L133>)|
|AC-BILL-004-A|不完全|absent|无消费分配和混合paid/bonus收益算法。|[03-financial-rules.md:150](<../../../docs/requirements/03-financial-rules.md#L150>)|
|AC-BILL-004-B|不完全|absent|无历史funding rule/迟到allocation adjustment。|[03-financial-rules.md:151](<../../../docs/requirements/03-financial-rules.md#L151>)|
|AC-BILL-004-C|不完全|partial|所有usage held保护；没有来源合计核实/告警执行器，不能算完整实现。|[03-financial-rules.md:152](<../../../docs/requirements/03-financial-rules.md#L152>)|
|AC-BILL-005-A|不完全|partial|source不触发二扣且去重；有效posted镜像不存在。|[03-financial-rules.md:171](<../../../docs/requirements/03-financial-rules.md#L171>)|
|AC-BILL-005-B|不完全|absent|无真实attempt链/最终计费归并。|[03-financial-rules.md:172](<../../../docs/requirements/03-financial-rules.md#L172>)|
|AC-BILL-005-C|不完全|partial|held/metering partial诚实；缺真实SSE最终结果关联和独立扣费核实。|[03-financial-rules.md:173](<../../../docs/requirements/03-financial-rules.md#L173>)|
|AC-BILL-005-D|未知|undecidable|金融侧可见native paid限制及门禁；未核验所有实际included路由，上游硬隔离没有本轮运行证据。|[03-financial-rules.md:174](<../../../docs/requirements/03-financial-rules.md#L174>)|
|AC-BILL-005-E|不完全|partial|不post避免重核销，但无已知扣费镜像+新event补证经济去重builder。|[03-financial-rules.md:175](<../../../docs/requirements/03-financial-rules.md#L175>)|
|AC-BILL-006-A|覆盖|implemented|Decimal精确加法，规范值0.3与0.30经济相等，不因无尾零误报。|[03-financial-rules.md:191](<../../../docs/requirements/03-financial-rules.md#L191>)|
|AC-BILL-006-B|不完全|absent|无按批准多层精度累积/出款量化余差链。|[03-financial-rules.md:192](<../../../docs/requirements/03-financial-rules.md#L192>)|
|AC-BILL-006-C|不完全|partial|词法与quote期限已拒绝；生产多层精度quote/外发未接。|[03-financial-rules.md:193](<../../../docs/requirements/03-financial-rules.md#L193>)|
|AC-BILL-007-A|不完全|partial|native usage声明partial/coverage gaps，但没有三方reconcile run。|[03-financial-rules.md:210](<../../../docs/requirements/03-financial-rules.md#L210>)|
|AC-BILL-007-B|不完全|partial|不盲add正确；无充分原证据补确认/修复记录闭环。|[03-financial-rules.md:211](<../../../docs/requirements/03-financial-rules.md#L211>)|
|AC-BILL-007-C|不完全|partial|恒held保护，无差异公式、影响scope追踪/修复执行。|[03-financial-rules.md:212](<../../../docs/requirements/03-financial-rules.md#L212>)|
|AC-BILL-008-A|不完全|partial|demo未消费lot与barrier检查，缺真实停止/drain/消费分配竞争证据。|[03-financial-rules.md:229](<../../../docs/requirements/03-financial-rules.md#L229>)|
|AC-BILL-008-B|不完全|absent|已消费退款/拒付调整及已出款损失追索无实现。|[03-financial-rules.md:230](<../../../docs/requirements/03-financial-rules.md#L230>)|
|AC-BILL-008-C|不完全|partial|demo unknown保barrier，无真实refund attempt/现金预留/原单查询。|[03-financial-rules.md:231](<../../../docs/requirements/03-financial-rules.md#L231>)|
|AC-SET-001-A|不完全|contradicted|有历史epoch表但入口只认current epoch，换epoch后旧观察被拒，不能归原甲。|[03-financial-rules.md:249](<../../../docs/requirements/03-financial-rules.md#L249>)|
|AC-SET-001-B|不完全|absent|未建真实失败/成功attempt与贡献权重。|[03-financial-rules.md:250](<../../../docs/requirements/03-financial-rules.md#L250>)|
|AC-SET-001-C|不完全|partial|usage始终held不猜可提；真实归因核实链仍缺。|[03-financial-rules.md:251](<../../../docs/requirements/03-financial-rules.md#L251>)|
|AC-SET-002-A|不完全|absent|无mixed funding净额/补贴支出链。|[03-financial-rules.md:268](<../../../docs/requirements/03-financial-rules.md#L268>)|
|AC-SET-002-B|不完全|partial|usage不自动收益安全；没有缓存类型→合格净额计算路径。|[03-financial-rules.md:269](<../../../docs/requirements/03-financial-rules.md#L269>)|
|AC-SET-002-C|不完全|partial|生产全关，但sum权重/历史分润规则校验器缺；不是以off代替算法。|[03-financial-rules.md:270](<../../../docs/requirements/03-financial-rules.md#L270>)|
|AC-SET-003-A|不完全|partial|手工from<=occurred<to半开过滤有；无批准周一Asia/Taipei自动周期生成。|[03-financial-rules.md:286](<../../../docs/requirements/03-financial-rules.md#L286>)|
|AC-SET-003-B|不完全|partial|synthetic earning引用唯一和store串行；无全manifest并发/崩溃checkpoint验收。|[03-financial-rules.md:287](<../../../docs/requirements/03-financial-rules.md#L287>)|
|AC-SET-003-C|不完全|partial|账户分区有；结算直接全转available且无hold创建路径，未形成真实保留。|[03-financial-rules.md:288](<../../../docs/requirements/03-financial-rules.md#L288>)|
|AC-SET-004-A|不完全|absent|postAdjustment固定503，无晚到旧期新调整生成器。|[03-financial-rules.md:304](<../../../docs/requirements/03-financial-rules.md#L304>)|
|AC-SET-004-B|不完全|partial|调整draft reason唯一；无posting/重复冲正闭环。|[03-financial-rules.md:305](<../../../docs/requirements/03-financial-rules.md#L305>)|
|AC-SET-004-C|不完全|absent|原paid不可取消，但无合同追索/平台损失调整builder。|[03-financial-rules.md:306](<../../../docs/requirements/03-financial-rules.md#L306>)|
|AC-SET-005-A|不完全|partial|本人official_only只本地demo/Key约束；关联受益人事实/迁组/收益排除未接。|[03-financial-rules.md:323](<../../../docs/requirements/03-financial-rules.md#L323>)|
|AC-SET-005-B|不完全|partial|未实现自动到期释放所以不会自然七天解锁，但无真实reserve policy/hold流程。|[03-financial-rules.md:324](<../../../docs/requirements/03-financial-rules.md#L324>)|
|AC-SET-005-C|不完全|partial|release bool防重复，但忽略批准部分金额/真实审批及新增风险，无hold创建。|[03-financial-rules.md:325](<../../../docs/requirements/03-financial-rules.md#L325>)|
|AC-SET-006-A|不完全|contradicted|owner字段脱敏有；export忽略周期/statement filter且JSON伪CSV，单周总额可能含其他周。|[03-financial-rules.md:341](<../../../docs/requirements/03-financial-rules.md#L341>)|
|AC-SET-006-B|覆盖|implemented|结算读/line/export下载均校验user/supplier和audience，历史跨供应者负测。|[03-financial-rules.md:342](<../../../docs/requirements/03-financial-rules.md#L342>)|
|AC-SET-006-C|不完全|partial|余额分区/estimated null/partial可见；未决出款只有模拟，结算held字段固定0。|[03-financial-rules.md:343](<../../../docs/requirements/03-financial-rules.md#L343>)|
|AC-PAY-001-A|不完全|partial|demo available→reserved非负拒绝有；没有真实获准可用资金/提现链。|[03-financial-rules.md:361](<../../../docs/requirements/03-financial-rules.md#L361>)|
|AC-PAY-001-B|不完全|partial|收款版本变动会拒绝且quote digest冻结；生产策略/费税版本未接。|[03-financial-rules.md:362](<../../../docs/requirements/03-financial-rules.md#L362>)|
|AC-PAY-001-C|覆盖|implemented|真实提现必须c.demo故TBD时503，不猜0费率生产配置。|[03-financial-rules.md:363](<../../../docs/requirements/03-financial-rules.md#L363>)|
|AC-PAY-002-A|不完全|partial|store串行+非负投影具本地基础；未有两笔PG并发及真实资金验证。|[03-financial-rules.md:379](<../../../docs/requirements/03-financial-rules.md#L379>)|
|AC-PAY-002-B|不完全|partial|平台同key同payload回原结果且不双占；无生产提现/持久故障集成验收。|[03-financial-rules.md:380](<../../../docs/requirements/03-financial-rules.md#L380>)|
|AC-PAY-002-C|不完全|partial|demo terminal和journal key一次释放；无实际拒绝事件inbox路径。|[03-financial-rules.md:381](<../../../docs/requirements/03-financial-rules.md#L381>)|
|AC-PAY-003-A|不完全|partial|demo worker不审不发；真实provider worker未接，审查证据未验证。|[03-financial-rules.md:397](<../../../docs/requirements/03-financial-rules.md#L397>)|
|AC-PAY-003-B|不完全|partial|平台idem/copy和单op有，但无真实稳定商户attempt/outbox链。|[03-financial-rules.md:398](<../../../docs/requirements/03-financial-rules.md#L398>)|
|AC-PAY-003-C|不完全|partial|noSelf拒绝本人；缺真实所需复核阶段/approval实体校验，任意非空引用可过demo。|[03-financial-rules.md:399](<../../../docs/requirements/03-financial-rules.md#L399>)|
|AC-PAY-004-A|不完全|partial|demo unknown保reserved且不重发；真实原ref/attempt/query未接。|[03-financial-rules.md:416](<../../../docs/requirements/03-financial-rules.md#L416>)|
|AC-PAY-004-B|不完全|absent|真实query-resolve/首次not_found的业务归并未实现。|[03-financial-rules.md:417](<../../../docs/requirements/03-financial-rules.md#L417>)|
|AC-PAY-004-C|不完全|absent|原unknown后有效成功回调不能摄取，入口503。|[03-financial-rules.md:418](<../../../docs/requirements/03-financial-rules.md#L418>)|
|AC-PAY-005-A|不完全|absent|无真实出款成功transaction/event分层去重归并。|[03-financial-rules.md:434](<../../../docs/requirements/03-financial-rules.md#L434>)|
|AC-PAY-005-B|不完全|partial|demo terminal不回退；旧渠道通知未接。|[03-financial-rules.md:435](<../../../docs/requirements/03-financial-rules.md#L435>)|
|AC-PAY-005-C|不完全|partial|Mock支付字段比对有，但payout callback/收款人核实/异常查询未接。|[03-financial-rules.md:436](<../../../docs/requirements/03-financial-rules.md#L436>)|
|AC-PAY-006-A|不完全|partial|demo not_sent取消一次释放并终结op；真实send/cancel锁竞争未验。|[03-financial-rules.md:452](<../../../docs/requirements/03-financial-rules.md#L452>)|
|AC-PAY-006-B|不完全|partial|unknown取消仅cancel_requested保reserved；真实处理中/解绑/过期联动未接。|[03-financial-rules.md:453](<../../../docs/requirements/03-financial-rules.md#L453>)|
|AC-PAY-006-C|不完全|absent|缺取消期间成功原结果业务合并；正常advance拒unknown且callback503。|[03-financial-rules.md:454](<../../../docs/requirements/03-financial-rules.md#L454>)|

## 缺口、条件与验收

### FIN-REAL-WIRING 真实收付/信用履约链未接通

- **P0 / wiring_missing**：native mode不能形成真实可支付quote、收款确认、额度到账、出款或退款闭环；安全503不是功能实现。
- 修复：选定获准provider后接入server raw-body验证/inbox、交易唯一、receipt/lot/credit，装配native runner及独立outcome verifier；不得仅移除demo守卫。
- 验收：获准沙箱原单付款→重复乱序回调→单收款单加额；崩溃恢复；原ref出款/退款回调→一次现金核销。

### FIN-PAYMENT-EXCEPTION 多成功交易/过期实收无受控现金异常链

- **P0 / code_missing**：demo transaction固定按order且confirmed直接return，不能处理真实第二笔或过期实收；现API拒接所有真实通知，未证明现金丢单已发生。
- 修复：建每次payment attempt、独立event/transaction唯一和unapplied receipt责任/case；冻结商户/费用税费/FX及资格。
- 验收：同order两个成功transaction、过期及取消迟到实收都留现金事实，仅首份有效履约，其余认领或退款。

### FIN-CREDIT-VERIFY native信用结果核实与原单补偿未完成

- **P0 / wiring_missing**：runner class有add但worker main未装配；confirmed仍manual_hold，query unsupported；永久不重发保护有、到账证明无。
- 修复：实现冻结主体/actor/金额/route/contract的resolver与核实映射、query/人工充分证据闭环，并持久化outbox恢复。
- 验收：原add已执行回执丢失、TTL过期/actor变化均不二加；可信原结果后只激活同lot并补原确认。

### FIN-FUNDING-ALLOCATION 来源分配/赠金provenance未实现

- **P0 / code_missing**：只有paid lot生成和模拟退款计数，无消费allocation写路径；不能拆混合来源或保证已消费余额的现金资格。
- 修复：实现已核实mirror→冻结规则FIFO/同consumer来源守恒、迟到allocation adjustment；bonus经另批证据才开。
- 验收：paid+bonus混用准确分配、旧活动迟到沿原规则、缺批次/合计不等阻断、赠金不能退现或扩大收益。

### FIN-DEBIT-ATTRIBUTION logical request/attempt/debit proof及收益核实缺失

- **P0 / code_missing**：usage仅held来源观察，不能满足完整失败attempt、最终经济扣费结论或实际供应收益；不应为通过验收伪造证据。
- 修复：补独立逐笔扣费核实与请求/真实attempt/冻结价及owner关系；能力不足保持阻塞并取得需求收窄批准。
- 验收：A失败B成功/usage缺行/新event补全均保留真实链、经济核销一次，token未齐时已知现金事实和待核实清楚分开。

### FIN-NATIVE-LIMIT 固定native HTTP证据能力不足

- **P0 / native_limitation**：完整attempt/原子扣费收据、精确drain、paid硬隔离等不能从usage/余额等式推出；属于native限制不是平台签字能修复。
- 修复：取得固定版本可验证能力或正式批准受限业务范围；无证据继续关闭相关自动资金释放。
- 验收：固定版本真实契约/故障证据证明声明范围；NG004/005/006/009/010/011仍逐项可追踪。

### FIN-ROUNDING 生产多层精度/量化/余差策略执行缺失

- **P0 / code_missing**：Decimal加减和词法正确不代表模型/ledger/native/channel多精度费率结算正确；无小额累计/余差journal。
- 修复：政策批准后配置独立scale、量化时点方向、费用/税/分成/余差builder；保留原raw。
- 验收：大量展示位以下费用按原精度累积，出款量化后借贷/余差守恒，无静默用户欠款。

### FIN-RECON 三方对账执行器与差异修复缺失

- **P0 / code_missing**：只有unknown case和retain_hold路径，没有冻结范围、分页水位、opening/add/subtract/consumption/closing比较或可验证修复。
- 修复：实现渠道/平台lot-ledger/native同边界扫描及永久difference key、影响域冻结、原操作补证修复。
- 验收：continuation/源缺口→partial；非零未解释差异阻断释放；已add缺回执仅补确认，不set/add掩平。

### FIN-REFUND 退款/已消费退款/chargeback现金闭环缺失

- **P0 / code_missing**：仅未消费demo一次性模拟stop/drain/reclaim/refund；没有真实barrier/drain证明/subtract确认/退款query、已花分配及拒付调整。
- 修复：按A13先实际停止所有入口并证drain，锁paid lots→固定subtract核实→原退款；已消费及拒付单独关联原allocation/earning/statement/paid。
- 验收：消费与退款竞争不超lot；subtract/退款unknown不重发不放预留；已出款后拒付保留原paid并新增合法损失/追索。

### FIN-EPOCH-LATE 迟到摄取拒绝历史epoch

- **P0 / code_missing**：当policy变更创建新epoch后，ingestGatewayObservation仍只认resource当前epoch，合法旧期观察会被拒绝，历史归因无法进入后续核验。当前service API503，影响限域入口/未来接线。
- 修复：按resource+epoch查询不可变bindingEpoch并校验历史ownership/发生范围；不改取当前owner，不凭最终account补造attempt。
- 验收：创建epoch1→epoch2后摄取epoch1旧观察：保存原归属/不重奖励；不存在epoch或冲突证据拒绝。

### FIN-NET-EARNINGS 真实净实付分润计算器不存在

- **P0 / code_missing**：eligible金额仅seed fixture输入，无paid allocations→扣除净额→ratio/weight、合计约束、缓存/探测/补贴预算资格路径。
- 修复：实现来源/授权/归因/关联排除/历史规则的合格净基数计算与独立补贴链，不能复用synthetic seed。
- 验收：混合来源只取paid，sum weights≤1/收益≤net；非法比例拒绝；全响应缓存/探测不发正常分享收益。

### FIN-WEEK-SCHEDULE 自动周结scheduler和周期政策未落地

- **P1 / wiring_missing**：仅手动preview任意from/to+每秒唤醒，不会按批准Asia/Taipei周界自动prepare/review/confirm。
- 修复：批准周结时区/归期/水位/等待期后装配业务周期scheduler、checkpoint和重启幂等。
- 验收：边界左闭右开；重复调度/崩溃重跑不双结，按批准时点产生待审批次而非直接释放。

### FIN-CLOSED-DIGEST 关账manifest/最终digest与迟到处理不完整

- **P0 / code_missing**：preview后新合格项未重新纳入核验即可按旧id列表closed；evidence_digest仅候选简表且supplier读取因earning.status变化重算，非冻结已发布单据摘要。
- 修复：发布前核对全部已批准manifest/coverage与revision；冻结每supplier final statement/lines/digest；关账后增量走Adjustment。
- 验收：preview→新earning→publish不能静默关完；closed重复读digest稳定；原单不变且迟到产生关联adjustment。

### FIN-ADJUSTMENT 调整仅草稿复核，posting恒503

- **P0 / code_missing**：迟到/退款/拒付/归因纠错不能形成差额账，缺原earning/周期/paid关联、签名差额及合法追索/损失凭证。
- 修复：按来源类型实现approved adjustment builder和reason唯一冲正链，保留原单和原历史规则，不挪无关余额。
- 验收：已关账晚到、重复退款事件、已paid负向调整均一次增量效果，原period/paid不被改写。

### FIN-RESERVE 风险准备金创建/审批核实/部分释放缺失

- **P0 / code_missing**：未发现reserveHolds创建写路径；release仅conditions_verified布尔，全额initial-released转available，不重新核对risk/supplier资格/现金/真实审批。不能视为生产可利用，金融仅demo。
- 修复：建立真实reserve hold分区及冻结政策，release解析实际approval/evidence并查当前风险/主体/剩余金额，支持批准部分额度。
- 验收：审批未知/失效/新风险/账户受限均阻断；部分金额及重复释放不超hold；到周结不自然释放。

### FIN-APPROVAL 审核引用只检查非空而未验证事实/批准对象

- **P0 / code_missing**：publish只要求approval_ids长度>0；noSelf只要求evidence_refs非空。随机UUID已有demo测试可通过，不证明真实原事实或阶段复核完成。
- 修复：建立持久approval/evidence类型、主体、scope、digest、有效期和reviewer阶段校验；不能以批准签字创造缺失扣费事实。
- 验收：随机/他人scope/过期/变更snapshot的approval/evidence均拒绝；申请人自审及缺第二阶段无发送/释放。

### FIN-EXPORT 结算导出忽略请求范围且返回JSON伪CSV

- **P1 / code_missing**：worker按owner选所有settlementLines，未应用filter.settlement_id/window；download固定text/csv但内容为JSON.stringify。不会越过owner边界，但单周报与单据不一致。
- 修复：在生成任务时重读owner/audience及目标statement，应用窗口与settlement filter，按请求format真正编码。
- 验收：同一供应商两周数据导出一周只含该周，金额与分录一致；CSV可解析、JSON正确content-type；他人owner仍拒绝。

### FIN-PAYOUT-RESULT 出款原ref查询/回调/最终事实归并未接通

- **P0 / wiring_missing**：demo outcome控制paid/failed，没有真实payout attempt/result/transaction inbox、not_found继续unknown的resolve闭环或退汇独立事实。
- 修复：接入获准PayoutProvider并冻结商户、destination/金额/费税原ref；以可信查询/回调合并现金事实，终局未付才release。
- 验收：unknown→首次not_found保持reserved；新event同tx一次核销；paid后旧failed不退；错金额/主体开case；退汇另记。

### FIN-HISTORICAL-TEST 真实金融故障与并发验收缺证

- **P0 / verification_missing**：已存日志只证明demo/Mock/单次派发边界，PGintegration显式SKIP；本轮未执行任何目标测试。
- 修复：获准环境补针对各AC的持久化并发/崩溃/乱序/渠道/原生合同负测，逐AC链接实际执行证据。
- 验收：62AC均有适用范围、真实/模拟标记与执行结果，SKIP/blocked不计PASS。

## 决策前提（不当作缺少具体费率的缺陷）

- 生产币种/汇率/scale/费税/分成/赠金/准备金/退款/KYC/渠道/周期政策：规范30-43明确TBD并要求版本、生效、批准人与范围；尚未批准某具体费率不是代码缺陷。获批也不能补上缺失builder/wiring/native事实。 [03-financial-rules.md:34](<../../../docs/requirements/03-financial-rules.md#L34>)
- 商业许可、上游paid/隐私、支付出款合规及native风险接受：未读取真实runtime secret/审批文件；本轮不判真实外部许可已获得或未获得，前提状态未知。 [03-financial-rules.md:13](<../../../docs/requirements/03-financial-rules.md#L13>)

## Absent搜索与范围

净实付分润FR-SET-002的absent限于[app.ts:78–112](<../../../apps/api/src/app.ts#L78-L112>)→[engine.ts:76–78](<../../../packages/domain/src/engine.ts#L76-L78>)→[supply.ts:106–143](<../../../packages/domain/src/supply.ts#L106-L143>)、[worker.ts:341–386](<../../../packages/domain/src/worker.ts#L341-L386>)及[main.ts:16–29](<../../../apps/worker/src/main.ts#L16-L29>)；搜索 `logical_request|request_attempt|debit_verification|chargeback|dispute|financial_adjustment|allocation_adjustment` 于 `packages/domain/src` 返回0；`fundingLots|allocations|billingMirrors` 未发现消费allocation/mirror写入。全62AC逐项含searched及entryPaths于JSON。

## notChecked / 局限

- 真实付款/提现/退款及X/Grok/上游account行为；未联网、未运行target、未读.runtime及真实secret。
- 实际PG17/Redis/隔离权限部署与崩溃恢复，历史PGintegration是SKIP；未重跑。
- 全部前端页面、生产Caddy/数据面全路由、已识别关联主体迁组、upstream paid硬边界；由其他分工负责，本报告AC005-D未知。
- native原仓完整源码未重新获取；native_limitation依据已读固定提交静态证据及平台实际held逻辑，不把文档自报当部署验收。
- 未穷尽所有非金融功能/全部TC47/ND14；本分配仅20FR+62AC，跨条使用已存日志而不冒称完整新验收。

- 具体demo缺陷按可读控制流条件确认，未进行运行复现，也不声称生产可利用或真实资金损失。
- 对某个完全未存在实现的absent判断限定已记录入口及搜索路径，不扩展到未读外部系统。
