# 原生 Sub2API 计费与账务语义核验

- 对象：Wei-Shaw/sub2api，固定提交 `f53641e53c8da5efd959595c1eac696bdc0a3a57`。
- 状态：静态源码证据；未运行目标代码、未做真实充值/调用、未访问浏览器、未使用 Docker/WSL。
- 范围：Native / HTTP-only / no-fork profile，不设计 BFF 二次计费或默认内核补丁。
- 输入：[资金规则](<../../requirements/03-financial-rules.md>)、[领域状态](<../../requirements/04-domain-and-state-machines.md>)、[API契约](<../../requirements/05-system-and-api-contracts.md>)。
- 留存：[十个核心源文件范围摘录](<native-billing-source-excerpts.json>)，含源URL、SHA256、行数和选定内容；附加HTTP投影及handler分支的引用见下文。

## 1. 给主技术方案的结论

**原生内核可继续作为唯一转发与运行时消费计费权威；但单靠 HTTP usage 日志轮询不能证明每一笔已提交扣款，也不能实现完整 attempt 金融归因或零透支保证。**

- 原生标准钱包扣款金额来源为 `Cost.ActualCost → UsageBillingCommand.BalanceCost → QuantizeUsageBillingAmount(8位) → DB balance - amount`。
- `total_cost`、客户 `actual_cost`、账号统计/限额金额及供应商收益分属不同口径。
- production Apply 对原生去重键和余额/配额副作用做同一事务；usage 日志随后另行 best-effort 写入，不属于该事务。
- Native纯HTTP先把usage存为**候选调用/计费投影**，不自动把所有行升级成不可逆消费posted分录。不完整逐笔证据下，自动收益必须held/evidence_pending。
- 成熟窗口总额对账为**必要非充分**条件。总额相等无法排除相抵缺口、错误账号或遗漏attempt。
- 当前原生余额策略允许负数；完整attempt和零超扣等原需求在此profile应标阻塞/待人类批准收窄，不能换说法就称满足。
- 已读管理路由未见按原Idempotency-Key查询余额操作或读取usage_billing_dedup的只读HTTP API；不据此声称全仓库或未来版本绝无。

## 2. 金额字段的准确含义

| 字段 | 已读语义 | 不得外推 |
|---|---|---|
| CostBreakdown.TotalCost / total_cost | 未应用下游用户/分组倍率的基准费用，仍可能已包含价卡、上下文/工具等规则 | 不是用户实收，不是采购现金 |
| CostBreakdown.ActualCost | 应用下游倍率后的客户应计费用 | 不等于供应商净收益 |
| UsageBillingCommand.BalanceCost | 钱包模式取ActualCost并量化8位后提交SQL | 只有真实提交效果才是金融事实 |
| usage_log.actual_cost | 日志投影保留cost.ActualCost；billingErr分支会置0 | 不是独立committed receipt；0不证明绝无扣款 |
| account_rate_multiplier | 账号统计/限额倍率；account quota用TotalCost×该倍率 | 不得乘到客户扣款，也不是分润率 |
| account_stats_cost | 账号统计专用预计算值；为空时统计可回落total_cost×账号倍率 | 不是实际供应商应付/上游现金成本 |
| billing_type | 原生0=钱包，1=内核下游订阅套餐 | 不能与Grok消费者订阅套餐混为一谈 |

证据：[构建金额命令](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/gateway_usage_billing.go#L290-L354)、[金额量化](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/usage_billing.go#L52-L107)、[账号统计字段](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/usage_log.go#L167-L178)、[OpenAI日志与计费](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/openai_gateway_usage.go#L429-L542)。

多个原生Go/JSON字段为float64/number。AnyGrok应保留raw响应及数字lexeme，使用无损JSON+Decimal，不先经JS Number；不能擅自给原生balance接口发string金额。执行余额8位与usage成本10位、half-away-from-zero量化必须做兼容测试。不能按自己费率重算客户金额再扣一次。

## 3. 原生去重和usage日志不是一条事务

### 3.1 生产计费事务

Apply在同一DB事务内Normalize、claim `usage_billing_dedup(request_id,api_key_id,request_fingerprint)`、核验已有或archive指纹、更新余额/订阅/Key/账号配额，然后Commit。冲突键是 `(request_id,api_key_id)`；不是只有request_id。

证据：[Apply/claim](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/usage_billing_repo.go#L22-L110)、[effects](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/usage_billing_repo.go#L174-L214)。

### 3.2 usage row 的重复行为

usage插入使用 `ON CONFLICT(request_id,api_key_id) DO NOTHING`；重复后查原 `id,created_at`，不覆盖成新行。

- 平台摄取用environment+instance+gateway_epoch+row.id唯一；校验原request_id/APIKey关联。
- 不按request_id全局丢掉其他Key的合法记录。
- 同键后来出现不同内容不等于新增扣款；记录冲突待核验。
- 不假设新补全内容会覆盖原row；原生DO NOTHING不提供“更新原计量”的保证。
- forcedRequestID可用于独立工具/媒体费用；首版锁定文本范围，不自己吞并合法分项。

证据：[usage插入](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/usage_log_repo_insert.go#L298-L319)、[RequestID选择](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/gateway_usage_billing.go#L218-L246)。

### 3.3 日志与扣费的差距

Gateway/OpenAI RecordUsage先applyUsageBilling，再writeUsageLogBestEffort；billingErr时写ActualCost=0并返回错误。best-effort写在context取消时可返回dropped。

证据：[Gateway顺序](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/gateway_usage_billing.go#L862-L902)、[OpenAI顺序](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/openai_gateway_usage.go#L506-L542)、[日志队列取消](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/usage_log_repo_insert.go#L171-L215)。

因此存在“已扣费但usage缺失”窗口；提交响应丢失也可能效果未知。Native轮询不能把日志0、失败或缺行理解为一定未扣。也不能BFF补扣“修复缺口”。无需因为原生独立日志设计就fork，但必须承认自动金融功能的证据门禁。

## 4. 余额并发与透支边界

原生deductUsageBillingBalance先用balance>=amount更新；未命中后第二条不带余额充分条件的UPDATE仍减，并返回BalanceOverdrafted。该路径保留已发生费用债务，允许负余额。

证据：[原生扣减SQL](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/usage_billing_repo.go#L245-L274)。

Inflight预留是估算+缓存+TTL控制：开关关/简单/订阅/估值<=0/缓存不支持/余额读失败/Redis失败等显式fail-open；MaxReservationUSD可截估值。文档说明某类拒绝只在已有在途时生效；续期也有失败边界。batch-image专用frozen_balance不能推广为全部文本请求硬冻结。

证据：[可选缓存与fail-open](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/billing_inflight_reservation.go#L18-L42)、[预留实现](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/billing_inflight_reservation.go#L248-L348)。

可配置原生并发、Key预算、最大输出、模型价格白名单等降风险，但不能宣称绝不透支。硬性零超扣需求Native profile阻塞；人类可批准明确收窄/风险政策，不能平台二扣或默认补丁伪装满足。

## 5. 充值加额度和幂等

### 5.1 原生操作

`POST /api/v1/admin/users/:id/balance`，body为balance:number>0、operation:set/add/subtract、notes。平台只使用受控add及批准subtract，不set平账。

UpdateUserBalance使用原子AdjustBalance(balance+delta且结果>=0)，避免先读后覆盖并发消费。管理subtract非负守卫与消费最终扣款允许债务是两条路径。

证据：[handler](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/user_handler.go#L403-L430)、[服务顺序](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/admin_user.go#L531-L599)、[原子管理余额](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/user_repo.go#L953-L975)。

### 5.2 幂等的具体范围

- scope=admin.users.balance.update；payload含目标UserID和body。
- coordinator存在时RequireKey；绑定actor/method/route/payload。restricted admin actor含KeyID+policy hash，改密钥/权限会改变actor。
- 默认write TTL24h、processing锁30s、失败backoff5s，可配置，部署需核验。
- 成功窗口内缓存回放；**过期可reclaim重执行**，TTL不是永久业务唯一。
- coordinator=nil时helper直接execute，不能仅发header就认定幂等已启用。

证据：[helper和actor](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/idempotency_helper.go#L46-L85)、[默认](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/idempotency.go#L70-L78)、[过期reclaim和回放](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/idempotency.go#L299-L353)。

### 5.3 add超时不能安全盲重试

顺序是余额更新→GetByID→附属逻辑→best-effort历史→返回；coordinator随后另行MarkSucceeded。余额、历史、幂等成功记录不是同事务的已读证据。余额更新后GetByID或MarkSucceeded失败仍可能返回错误；幂等失败重试路径也不能证明副作用未发生。

证据：[UpdateUserBalance](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/admin_user.go#L531-L599)、[execute后MarkSucceeded](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/idempotency.go#L413-L455)。

**Native安全默认：平台CreditOperation只自动发送一次**；可信success/replay后确认。断网/超时/5xx/不明状态保持result_unknown/manual_hold。保留原actor、key、payload、raw回执和notes业务引用；未证明安全重放前不自动同键再发，TTL过后绝不重发旧add。明确终局未应用证据后才审批原责任链恢复。

### 5.4 balance-history不是强原单查询

GET /api/v1/admin/users/:id/balance-history返回分页RedeemCode/affiliate等变更列表。admin_balance记录在余额变化后生成；code或Create失败只记日志，可以仍返回成功。

因此notes精确匹配金额/主体/时间只能作辅助正证据；**缺失不能证明未加款**。余额差也无法排除同时消费/退款/其他调整。已读完整admin路由清单未见按原Idempotency-Key或usage_billing_dedup查询原操作的HTTP API；query intent应可unsupported，不捏造端点。

证据：[历史best-effort写入](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/admin_user.go#L575-L595)、[历史读取](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/admin_user.go#L714-L744)、[原生用户路由](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/admin.go#L302-L323)。

## 6. HTTP轮询与对账方案

受限管理员usage投影已公开id/user_id/api_key_id/account_id/request_id/model/tokens/total_cost/actual_cost/rate_multiplier/billing_type等，不只是service结构推测。

证据：[HTTP投影](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/scoped_admin_usage_response.go#L10-L61)。

GET /api/v1/admin/usage使用page/page_size、对象筛选、request_id、start_date/end_date(YYYY-MM-DD)、timezone和sort。end_date转次日零点半开上界；SQL为LIMIT/OFFSET，created_at排序附加id次序。本次未见cursor/id>watermark筛选证据。

证据：[HTTP查询](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/usage_handler.go#L162-L216)、[分页SQL](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/usage_log_repo_query.go#L185-L243)。

Native建议算法：

1. 平台ScanRun、本地cursor和水位自建，不冒充原生cursor。
2. 按IANA日桶、明确排序、完整分页扫，滚动重叠窗补拉，并对成熟日稳定复扫。
3. source namespace+epoch+row.id保存raw不变快照；request_id/APIKey仅辅助一致性与原生语义校验。
4. offset受并发/迟到/清理漂移；复扫无新增/变化仅证明观测稳定，不证明无限迟到或源永久缺日志不存在。
5. 每消费主体核对期初余额+已核实credit/adjust-subtract-期末余额与候选usage的8位执行口径；纳入所有启用原生调整、赠金、affiliate、订阅/冻结路径，否则等式不完整。
6. 差异case阻断相关收益释放，禁止set掩平、伪造缺失usage或BFF补扣。
7. 总额相等也不能证明逐笔完整/供给正确；**候选不自动post，auto earning held**，需补齐可信逐笔证据或人类批准收窄方案。
8. 清理保留期覆盖补扫窗口；被清理未确认区间记coverage_gap，不静默变完整。

## 7. SSE与attempt覆盖

OpenAI兼容handler明确：err携带partial result时仍提交已观测usage；failover错误result=nil，不为每个失败attempt都提交正常消费行。没有result不能证明没有上游成本；少量特殊cyber错误日志不代表普遍错误覆盖。

证据：[handler部分结果与提交](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/openai_gateway_handler.go#L810-L945)、[特殊cyber路径](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/openai_gateway_handler.go#L4490-L4494)。

本次未完整追所有SSE parser、端点、媒体、provider。不能说所有无usage都免费/都估算/都计费。最终usage.account_id也不是完整attempt链。请求/attempt开始冻结所有权如果没有原生HTTP证据入口，仍是Native profile阻塞，不能在日志晚到时填当前所有者伪造快照。

## 8. Native可承诺边界

| 可用设计基础（仍需契约测试） | 本次不能承诺 |
|---|---|
| 原生唯一转发、定价、执行扣款 | 零透支、任何故障下硬预算 |
| 已落usage分页查询和row去重 | 日志可见等于逐笔committed流水 |
| 固定actor/key/payload的add，可信成功确认 | 未知add盲重试、TTL后无限幂等 |
| balance-history作辅助 | history缺失即未执行、余额差即该单效果 |
| 已落account_id匿名候选统计 | 全部失败attempt成本与冻结归属 |
| 平台应付/风险状态和manual hold | aggregate相等足以auto earning release |

坚持不fork时，能力不足可以关闭对应功能或提交人类批准收窄，不默认补丁、不直写内核DB、不BFF二扣。

## 9. 覆盖和局限

精读核心十个源文件及OpenAI兼容handler/HTTP投影，所有为固定源码；未证明运行部署装配production repo/coordinator。GitHub API tree403后通过目录页定位实际路径；若干猜测404不作为缺失证据。未穷尽provider/媒体/日志重试/dedup归档策略，未执行测试和数据库查询。升级需重新审查变化并契约回归。
