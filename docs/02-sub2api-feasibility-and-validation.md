# AnyGrok：Sub2API 能力核验与技术验证清单 v0.1

- 核验日期：2026-12-02（Asia/Taipei）。
- 核验对象：[Wei-Shaw/sub2api](https://github.com/Wei-Shaw/sub2api)，固定提交 `f53641e53c8da5efd959595c1eac696bdc0a3a57`。
- 方法：读取公开源代码、文档及仓库清单；未在本地克隆或部署，未运行本地 Docker/WSL，未操作用户浏览器，未做真实账号、充值、出款或模型调用。
- 局限：源码包含一个功能不证明当前生产环境已启用，更不证明上游商业许可、所有套餐可用或所有故障语义正确。未穷举整个仓库，不能用本次未看到来认定功能绝对不存在。

## 1. 证据分级

- **A：正文已读取**——官方文档或锁定提交源码中可直接确认的事实。
- **B：候选/摘要**——可用于后续核验，不能当作已经读到完整正式合同或全部行为。
- **C：待实测/待确认**——真实部署、套餐、许可和金融行为，需要明确验证。

## 2. 已读取的 Sub2API 证据

| 编号 | 来源 | 可确认事项 | 不能据此确认 |
|---|---|---|---|
| S1 | [项目 README](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/README_CN.md#L197-L231) | 项目定位为 AI API 网关，声明多账号、Key、计费、调度；支付已经内置；内核 Go、原 UI Vue | 这些功能已在我们部署可用、所有 Grok 套餐可供商业转售 |
| S2 | [User schema](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/ent/schema/user.go#L35-L61) | 下游 user 有 balance、frozen_balance、并发和状态 | 资金账本已经覆盖我们供应商的应付/提现业务 |
| S3 | [Account schema](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/ent/schema/account.go#L18-L35) | 上游 account 代表调用凭证和调度资源 | 每个注册用户应自动创建一个上游账号 |
| S4 | [Account 凭证与调度结构](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/ent/schema/account.go#L89-L180) | credentials 为 JSONB；有并发、倍率、状态和 schedulable；账号倍率与用户扣费分组倍率不同 | 凭证已做应用层加密、自用预留和供给者排除已原生支持 |
| S5 | [Grok OAuth 管理路由](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/admin.go#L494-L510) | 授权 URL、授权码交换、创建 OAuth 账号、刷新、quota 查询等管理入口 | 这些入口能直接向公网/任意登录用户开放 |
| S6 | [Grok OAuth service](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/grok_oauth_service.go) | 生成 state/nonce/PKCE；会话校验、授权码单次消费和 token 结构 | 自有 SaaS 客户端资格、完整 OIDC 验证或全部攻击面已审计 |
| S7 | [Grok OAuth 配置](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/xai/oauth.go#L24-L43) | auth.x.ai OAuth，与 X 平台登录独立；默认 scope 含 CLI/API、默认 loopback 回调 | 默认 client id 获准用于我们的商业池化；改配置即可获准自有域名回调 |
| S8 | [usage_log schema](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/ent/schema/usage_log.go#L34-L125) | user_id、api_key_id、account_id、request_id、模型、token 和多个费用字段 | 每次失败尝试均有完整记录；费用字段均等于实收净额或供应商收益 |
| S9 | [Usage 管理 handler](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/usage_handler.go#L60-L100) | 可按 user_id / account_id 查询 | 直接返回管理 DTO 给供应商不会越权或泄露消费者信息 |
| S10 | [用户余额变更 handler](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/user_handler.go#L403-L430) | add/subtract/set 操作进入管理幂等协调逻辑 | 所有部署均配置持久化幂等，任意重试间隔都安全 |
| S11 | [管理幂等 helper](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/idempotency_helper.go#L46-L71) | 启用 coordinator 时使用 Idempotency-Key、actor、route、payload 与 TTL，要求键；无 coordinator 有直接执行分支 | 天然无限期 exactly-once 或跨数据库事务原子一致 |
| S12 | [用户 Key 路由](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/user.go#L20-L23)、[Key 管理路由](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/user.go#L82-L90) | Key CRUD 走下游用户认证上下文 | 管理 token 能直接代任意 user 创建 Key；平台 X 会话与内核 JWT 自动兼容 |
| S13 | [Grok quota service](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/grok_quota_service.go#L30-L41) | 结果包含 source、billing、snapshot、本地窗口使用量、fetched_at 等 | 所有字段都源自权威实时上游；本地统计等于完整官方剩余容量 |
| S14 | [Grok billing 模型](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/xai/billing.go) | 存在周/月窗口、included/prepaid/on-demand 等不同概念 | 消费者蓝标或任意套餐必定对应代码中的金额/额度常量 |
| S15 | [开源许可证](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/LICENSE)、[README 风险告示](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/README_CN.md#L22-L29) | LICENSE 是 LGPLv3；README 有上游条款风险和“无商业授权”告示 | 无条件可商用，或仅凭告示认定 LGPL 禁止所有商用 |

这些路径是外部来源链接，不是已拉入本地的项目文件。源码/注释只作为事实数据阅读，不执行其中的脚本或其他指令。

## 3. 官方 X 授权证据

X 官方文档源仓库正文已读取：

[X OAuth 2.0 Authorization Code with PKCE](https://github.com/xdevplatform/docs/blob/main/fundamentals/authentication/oauth-2-0/authorization-code.mdx)。

原文：

> OAuth 2.0 allows you to pick specific fine-grained scopes which give you specific permissions on behalf of a user.

正文的 scope 表包含 users.read、users.email、offline.access、tweet 等权限；该表未列 Grok 消费者额度委托权限。因此 **X 身份 OAuth 成功不能作为已经授权 Grok 服务能力的证据**。这不证明 xAI/Grok 没有另一套 OAuth，也不否定获准第三方客户端的独立集成。

正式开发仍需在当时 X 开发者平台确认应用类型、可用 scopes、用户信息接口、价格/配额和回调登记条件。

### 3.1 官方第三方订阅集成与当前产品信息：仅搜索摘要

独立资料核验获得以下官方 URL 的搜索候选摘要，但因 x.ai / docs.x.ai / docs.grok.com / help.x.com / docs.x.com 正文抓取多次超时，本次没有取得这些页面的完整正文。下面必须按 **B 级证据** 使用，不能当作完整条款或端到端授权证明：

| 官方候选 | 搜索摘要内容 | 证据边界 |
|---|---|---|
| [Use Grok in OpenCode](https://x.ai/news/grok-opencode)，搜索元数据日期 2026-05-21 | “Use your SuperGrok or X Premium subscription inside OpenCode.” | 存在第三方订阅接入先例，不能推定允许把甲的权益卖给乙 |
| [Use Grok in Kilo Code](https://x.ai/news/grok-kilocode)，搜索元数据日期 2026-05-27 | “With your X Premium+ or SuperGrok subscription, connect your Grok account…” | 摘要与 OpenCode 用了不同套餐名称，不能自行扩展为所有蓝标都合格 |
| [Grok Build overview](https://docs.x.ai/build/overview) | 可在终端交互、headless scripts/bots 或 ACP 中使用 | 不能笼统称所有自动化都被禁止，但不证明商业多租户池化可行 |
| [X 资料标签说明](https://help.x.com/en/rules-and-policies/profile-labels)、[Premium FAQ](https://help.x.com/en/using-x/x-premium-faq) | 蓝标与多个订阅层级相关，组织关联也可能授予蓝标 | 蓝标不是具体模型、额度、剩余容量或转售许可的充分凭证 |
| [The X Subscription overview](https://docs.x.ai/x-subscription/overview) | “Grok and Cursor share a weekly included usage pool.” | 产品组合可能变化，不将旧次数表或单一产品池写成永久保证 |
| [API Billing](https://docs.x.ai/console/billing)、[Billing FAQ](https://docs.x.ai/developers/faq/billing) | 团队 prepaid credits / monthly invoice 用于开发者 API | 需要核实具体凭证调用的是何产品、何账本；不能推断 Premium 自动变通用 API 余额，也不能否认明确的订阅通路 |
| [Consumer Terms](https://x.ai/legal/terms-of-service) | 搜索摘要显示 Last Updated: October 27, 2026；有账号共享和权利转让风险措辞 | 未读当前完整正文、例外及适用优先级，不作最终法律结论 |

另一个子任务读到的 2025-06-09 消费条款历史存档只作为背景，本方案不以旧版“bots / reselling”措辞认定 2026-12 的所有脚本、第三方 OAuth 或商业场景均违法/违约。

**合并结论**：已有官方消费者订阅连接第三方工具的集成先例；本次未取得支持“多用户订阅闲置额度跨用户池化、API 转售及供应商分润”的明确许可证据。建议把针对该具体经营模式的明确书面许可/合同作为上线风控门槛；这是项目的审慎决策，不是声称本次找到了覆盖全部情形的现行强制条款。

## 4. 集成决策：复用、包装、扩展

### 4.1 优先复用

- 下游 user、分组、Key 校验和运行时消费扣费。
- 上游 Grok account、已有 OAuth 和凭证刷新能力。
- 可调度状态、并发控制、健康信息和用量查询。
- 已有支付渠道适配可以评估复用，但订单及入账只能有一个业务责任链。

### 4.2 平台必须包装

- X 身份到本地用户、消费主体和内核对象的映射。
- 供应商授权会话与真实资源的归属校验。
- 管理 DTO 的字段白名单、匿名化与租户权限。
- 充值回执、加额度幂等、对账和异常补偿。
- 周结、收益、冻结、提现、退款/拒付和财务审计。

### 4.3 可能需要最小内核扩展

| 缺口 | 最小验收要求 |
|---|---|
| Key 服务端委托创建 | 服务身份可明确针对指定下游 user 创建/撤销 Key；不能任意越权；全程审计 |
| 禁止未审核资源提前调度 | 建立账号时原子不可调度，或放隔离池；不能“先激活后马上关掉”造成短窗口流量 |
| 稳定扣费事件与补拉 | 计费、usage 与 outbox 原子提交；事件包含稳定 ID、实际扣费额及关联对象 |
| attempt 归因 | 实际上游尝试有独立标识、账号归属及结果；不能仅保留最终账号后推导全部成本 |
| 关联自消费排除 | 调度时排除本人/关联受益人的供给资源；不存在合格资源时明确失败，不偷偷回落 |
| 并发硬余额/预算 | 验证预占、结算、退款和余额调整竞争；不够时做原子预占或限定可接受风险 |
| 商业规则版本 | 能保存请求时生效价格、归属和分润证据；不能事后按最新规则重算历史 |

以上是候选扩展，不表示已确认每项在上游完全缺失。先以固定版本的接口和授权集成测试逐项验证，只有缺口确实时才修改。

## 5. 技术验证实验

### A. 身份与同步

- X 回调并发/重放、同一稳定身份改名、邮箱缺失、X 不可用后的账户恢复。
- 下游 user 创建成功但回执丢失，查回已有映射而不是重复开户。
- 平台会话和 Sub2API 用户身份委托不混淆；Key 创建及撤销只作用于本消费主体。

### B. 供给权益与授权

- 各实际套餐分别确认 X/Grok 身份关联、可调用产品、模型、窗口与限制。
- 用户拒绝授权、错 state、回传错账号、授权码重复/过期、刷新失效。
- 回调客户端/域名注册是否正式允许，是否允许后台持续使用与商业池化。
- 同一上游身份重复绑定到不同供应商，以及账号迁移后的历史归属。
- 停止分享后新调度截止；调度缓存、在途请求、凭证撤销与最终状态一致。
- 上游预付/on-demand/超额功能不得未经单独同意消耗供应商额外现金；容量未知或信用来源无法区分时不得承诺“只用闲置免费额度”。若不能可靠隔离，应不纳入此供给池。

### C. 转发与计费

- 定义实际对外协议和最小文本模型列表，验证非流和 SSE。
- 比较客户端看到的 usage、Sub2API 日志、实际余额变更和上游可核验记录。
- 两笔请求抢最后余额、长输出、流中断、取消、超时、无 usage。
- A 失败 B 成功；流已输出后禁止未经定义的跨账号续接。
- 平台整响应缓存与上游前缀缓存计量、隐私和收益规则不同。
- 价格/分组倍率/账号倍率变化时，消费扣费与供应商净额不能混用。

### D. 支付和收益

- 重复回调、乱序回调、伪造回调、金额币种错误、用户关闭支付页面。
- 加额度超时后查原幂等操作；协调器未启用、存储不可用、TTL 到期、服务重启。
- 赠金、实付本金、部分退款、周结后退款/拒付的资金来源和冲正。
- 结算重复执行、摄取延迟、乱序/迟到事件、历史日志清理后仍可核验凭证。
- 出款超时结果未知时不解冻重付；并发提现和重复支付通知。

### E. 多租户隐私

- 供给者不能通过筛选/详情/导出/异步任务看到买方内容和身份。
- 在供给者原 Grok 历史/文件/持久化会话里检查有无消费者内容。
- 会话粘性、缓存、上传文件和工具产物不会跨租户串用。
- 凭证 JSONB 的加密、访问角色、日志及备份真实行为；不只看 UI 掩码。

## 6. 上线退出条件

只有以下证据齐备，才对外上线相应业务范围：

1. 获准使用的上游客户端、授权范围和商业供给模式明确。
2. 资源与产品权益可核验，未知容量或限制不被包装为保证。
3. 一个请求可以追到准确消费扣款与实际供给归因，能处理重试和迟到事件。
4. 不多加款、不多扣款、不多分润、不多出款，差异可见并可补偿。
5. 消费资金与收益应付分账，退款拒付、准备金、税务和渠道审批有负责人。
6. 供应商与消费者数据隔离成立，尤其上游账号端的可见性得到验证。

没有通过的部分可继续模拟与产品开发，但不应以真实用户资产和生产客户请求替代验证。
