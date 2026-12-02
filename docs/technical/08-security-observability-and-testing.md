# 08 安全、可观测性与测试实施规范

> draft v0.3 · 技术设计与测试计划，待评审；**TC-001～TC-047 全部 NOT_RUN**。本章不表示安全审计通过、许可获批、真实OAuth/支付/出款或部署完成。本轮不运行浏览器、虚拟化、真实资源实验或业务测试。

## 1. 基线与威胁边界

以[技术基线](<00-stack-and-architecture.md>)、[原生锁定契约](<01-native-sub2api-contracts.md>)为事实边界；需求范围为[功能需求](<../requirements/01-functional-requirements.md>)、[页面与旅程](<../requirements/02-pages-and-user-journeys.md>)、[质量验收](<../requirements/06-quality-and-acceptance.md>)。数据库/算法/协议分别见[03数据模型](<03-data-model-and-ledgers.md>)、[05业务算法](<05-business-algorithms-and-workers.md>)、[06 API契约](<06-api-and-adapter-contracts.md>)；本章不是替代账本/状态机的第二套定义。

| 边界/威胁 | 防护与可验证结果 | 未解决时 |
|---|---|---|
| 浏览器/XSS/跨站写 | HttpOnly opaque session、CSRF、CSP、schema、无token持久化、一次secret交付 | 敏感写不开；不把UI隐藏当安全 |
| 身份与对象越权 | 稳定X subject、可信subject context、RBAC/ABAC、分层DTO、任务/下载重鉴权 | 跨租户/跨角色缺陷阻断相关gate |
| 公网与native管理面 | Caddy精确模型路径allowlist；native私网、DB/Redis不公开，无通用proxy | public UI/auth/admin/JWT可达则关闭数据面放行 |
| 控制面与模型计费 | Caddy→原生唯一路径；Nest/worker不二扣、不实时代理 | 重复计费或双入口禁止上线 |
| privileged native凭证被盗 | 独立worker进程/profile、任务/路由/egress allowlist、秘密隔离、step-up审批/审计 | full_access blast radius不能被“薄adapter”消除；缺隔离停相关建户/授权能力 |
| 第三方供给隐私/额外收费 | 许可/套餐/现金隔离/原上游历史文件人工验证，scope变更失效 | included池/真实跨用户供给保持关闭 |
| native负余额/fail-open预占 | 明确兼容报告、执行边界故障/并发测试、硬限制能力开关 | 不承诺零超扣；硬边界未过即不开相关真实能力 |
| usage best-effort/分页缺口 | 只读HTTP摄取、覆盖/来源标识、独立扣款验证、差异case | auto consumption-post/earning-release关闭，来源账单不冒充原子流水 |
| 金融重放/unknown | 永久业务唯一键、事务/inbox/outbox、原引用查询/占款、不换key重发 | manual_hold/冲突隔离，不强制余额抹平 |

不 fork、不改schema、不写native DB、不CDC、不内核outbox、不注入hook；安全缺口不能通过“最小补丁”在本文偷偷解除。软件能力、正确性、运行授权、商业许可、上游内容隐私是五项不同证据。

## 2. 身份、cookie、CSRF 与认证恢复

### 2.1 X 登录与 Grok 授权分离

- X登录只取得稳定subject与批准的最小资料；Grok供给是独立purpose、client、scope、redirect、PKCE、state与一次性session，不因登录自动创建上游account或代表商业供给许可。
- 服务端生成高熵state/PKCE verifier，固定批准redirect，保存purpose、audience、发起会话绑定、创建/过期、return target白名单与code消费状态；数据库CAS声明交换权，多实例只能消费一次。return target为允许站内相对路径，拒绝协议相对URL、编码绕行、外站和javascript。
- code交换/身份读取在后端，敏感query不进访问日志/trace；callback完成303到无code/token的结果页。交换成功后回执丢失保留unknown，不能重用已消费code。手工回传若批准，仅解析规定格式，不抓取任意URL，不索取密码/Cookie/验证码。
- jose6只用于协议确实返回JWT/JWK的验证：固定issuer/audience/算法、适用nonce/exp/iat、可信JWKS与轮换缓存；不把opaque access token当JWT、不只decode不验签，不为X OAuth假设必有OIDC ID token。SSRF/任意issuer/JWKS URL不可由客户端配置。

### 2.2 平台 opaque session 与cookie

以下是待实现的安全配置，不是当前服务观测。cookie名称与[04身份规范](<04-identity-keys-and-authorization.md>)一致；04列出的登录事务10分钟、闲置30分钟、绝对24小时、step-up/Key交付各5分钟只是工程候选，必须部署审批且不超过provider要求，不是SLA。具体TTL/恢复/等待policy未批准或未配置则敏感能力不ready，不能把候选数值自动启用为生产政策。

| 用途 | cookie策略 | 服务端验证 |
|---|---|---|
| app session | `__Host-anygrok_session`；Secure、HttpOnly、Path=/、无Domain、SameSite=Lax | 随机opaque值；仅存hash/HMAC、主体、audience=app、auth_time、session_version、失效/到期 |
| ops session | `__Host-anygrok_ops_session`；Secure、HttpOnly、Path=/、无Domain、SameSite=Strict | 独立origin/audience=ops、获批人员/角色、强因子；app值不可复用 |
| OAuth preauth事务 | 与登录/供给purpose和origin绑定的短期`__Host-`事务cookie，HttpOnly/Secure/Lax | callback单次state/PKCE、关联browser事务；不依赖Strict主cookie跨站回调一定可达 |
| CSRF | 不用持久化bearer cookie代token；token由同源认证bootstrap取并仅在内存使用 | token绑定当前session/audience/nonce；轮换/撤销后失效 |

- 登录/权限提升/恢复时rotate session，防固定会话；logout/撤销先服务端失效再同属性清cookie。安全页列本人脱敏设备/最近活动，不含session秘密。Web退出不默认撤销所有生产消费Key，额外动作需明确确认。
- 会话鉴权使用服务器状态与当前角色/账户限制；不能只信长期缓存或cookie里自报角色。DB/必要鉴权依赖不可用时对受保护写fail-closed；不降为“临时已登录”。
- ops是独立origin/session，不设父域Domain共享cookie；Caddy在各origin反代对应API，不开放credentialed wildcard CORS。ops高权限不由公开注册/单纯X登录自动获得。
- 私有API、OAuth结果、secret交付：Cache-Control no-store；页面/ServiceWorker/CDN均不得缓存私有数据。401/换主体清Query/mutation cache和secret，见[前端实施](<07-frontend-implementation.md>)。

### 2.3 CSRF：SameSite只是纵深防御

1. 所有基于cookie的POST/PUT/PATCH/DELETE，包括logout、session撤销、step-up、quote接受、Key/收付/审核写，验证**服务端同步CSRF token**、精确Origin与audience。token用安全等值比较、绑定会话；不接受URL传token。
2. Fetch-Metadata辅助拒绝不可信cross-site写；无Origin的cookie写默认拒绝，若需兼容客户端必须单独批准具体例外，不能回退任意Referer允许。preauth OAuth session创建也有同源、防登录CSRF和速率限制。
3. 正式OAuth callback由state/PKCE/事务cookie/单次性验证，不强加外部提供方拿不到的普通CSRF头；webhook用raw-body验签与事件身份，不使用用户session豁免。两类例外在路由白名单里显式声明。
4. cookie路径/host/audience冲突、跨origin重放、token轮换与多标签同时操作都需测试；CORS不是CSRF替代。GET不得触发付款/加额/新授权等金融副作用，OAuth callback仅执行其协议受控转换。

### 2.4 WebAuthn13 step-up 与恢复

平台用户不用X/Grok密码。SimpleWebAuthn server/browser13验证WebAuthn登记与assertion：server生成一次challenge并绑定current user/session/audience/purpose/待确认对象及规范化intent digest；验证expectedOrigin、RP ID、challenge、UV required、credential归属、公钥签名和规定算法。challenge原子消费，错误/过期不迁移业务；签名计数器异常进入风险处理，不能把支持同步passkey的0计数一概当克隆，也不能忽略正计数回退。

- 首次登记在近期有效X登录、明确同意与绑定确认下进行，但**新因子不自动授予提现/改收款/高风险ops权限**。登记/新增/删除因子均有当前会话、CSRF、必要既有因子与通知，不能攻击者登录一次就替换全部因子。初次敏感授权的恢复/等待/复核policy未批准时高风险资金功能关闭。
- step-up成功保存服务端短期grant，绑定actor/session/subject/action/object/revision/quote digest与audience，敏感动作一次消费并重新鉴权/验证版本。不能给A grant用于B、Key创建grant用于出款，或把一次UV当永久管理员提升。新鲜度与允许动作由批准policy，不由浏览器`verified=true`决定。
- Key创建/轮换/撤销、Grok撤销、因子变更、收款资料、提现/取消敏感动作、运营配置/冻结/解除/调账按批准矩阵要求step-up；是否每次强因子由风险矩阵冻结，不以文档省略。
- 正常恢复优先已有另一WebAuthn因子；若批准一次性恢复码，则高熵只展示一次、服务端hash+逐码CAS消费、速率限制、使用后全量重发/旧码作废策略明确。恢复码不等于免风控的资金授权。
- 无可用因子进RecoveryCase：pending→证据补充/核验→经办/独立复核→批准或拒绝；证据来自已批准标准，不凭昵称、公开资料、未验证邮箱、客服口头判断。新的联系地址不能同时证明自己有权恢复。
- 恢复成功撤销风险session/step-up grant、旧恢复材料、通知已验证渠道并审计；必要资金/收款变更等待与复核按policy执行。TTL/冷却/可用证据未批准时，恢复不自动放敏感写。X不可用不改变资金归属，不把账户恢复等于能读取上游token。

## 3. 原生委托、权限、密钥与数据保护

### 3.1 native 凭证分域和 full_access 残余风险

| profile | native凭证/能力 | 运行边界 |
|---|---|---|
| read worker | 经01确认的scoped `users.read` / `usage.read` 等 | 只读轮询/余额投影，独立secret与egress白名单 |
| credit worker | 经01确认的scoped `users.balance.write` | 仅批准CreditOperation/原键actor/digest，拒绝任意set/他人主体 |
| privileged adapter worker | users.create/update、Grok授权/账号等若无细粒度scope，需原生full_access或legacy admin | 同worker代码的**独立进程/profile**，只领取批准任务类型；网络目标/路径/方法/字段allowlist；单独秘密与审计，非API通用转发 |
| delegated native user | 平台生成的内部native user密码/短期native JWT | 只代表映射user的Key流程；server-only，不接受用户提交的user ID/密码 |
| model consumer | 原生消费Key | 客户自己SDK经Caddy；不交给console做常规模型请求 |

01锁定scope目录没有就不声称存在。privileged凭证本身可能拥有全实例权限，应用allowlist只是纵深控制，不能缩小凭证被盗后的原生权限；威胁模型保留full_access blast radius、轮换/吊销、告警、专用进程/网络与人工break-glass需求。缺隔离/审核/秘密访问控制时相关建户/Grok能力不启用；不把所有请求笼统写“细粒度admin scope已限制”。

内部native user凭证是平台托管技术身份，**不是X登录密码、不是Grok用户密码**。平台不索取/保存用户密码、Cookie或验证码。原生JWT不交浏览器；原生backend_mode关闭仅为这些受控服务端路由可用，对外隐藏由私网与Caddy完成。

### 3.2 隔离创建、调度与数据面

- 原生account创建先insert active/schedulable=true再BindGroups，不能用不支持的create字段宣称原子false。创建前就要证明ungrouped无法被任何数据面选择；所有Key显式standard group、strict allowed groups，禁group-less/simple/subscription/复合/fallback/unrestricted。quarantine组无消费Key；standard CanBindGroup不外推subscription。
- 全路径等效隔离通过后才exchange→通用创建只绑quarantine→setSchedulable(false)→回读。任何默认路由/自动绑定/缓存/回落有漏洞，绑定与激活feature关闭，不能先放生产池再停用。
- 消费者市场standard组与供给者/已识别关联主体的官方standard组隔离；供给准入前冻结native消费、排空、迁移所有Key，验证原生allowed groups/runtime拒绝后恢复。无独立合格官方组则供给者消费关闭；不假称识别全部未知关联人。
- 暂停/撤销必须有真实native新调度阻断与缓存/在途证据。平台DB标记不在模型数据路径，不能独自阻断；200、worker成功、UI关闭不等于全局停止。未知保持disabling/revoking与告警，不能回active。
- 模型方法/路径白名单只来自已验证协议，禁通配`/v1/*`扩大；禁止边缘自动重试有副作用POST、流后跨账号透明续接、发两份真实模型请求做影子比较。

### 3.3 业务DB权限与静态保护

1. AnyGrok业务库与native库独立数据库/角色/迁移身份。Prisma6只能连接业务库，运行角色无native连接凭证/ACL；不授cross-DB、superuser、DDL或bypass审计权限，不以“只读”例外引入CDC。
2. 业务migration角色独立、只在获准迁移执行；API/worker runtime只获所需表/动作。journal/audit正式记录append-only、禁止常规UPDATE/DELETE；改账用关联Adjustment/反向分录。投影可重建但财务来源不能任意覆盖。
3. Repo统一subject/object predicate与参数化SQL；必要金额竞争行锁/serializable事务/CAS，不读后set；SQL标识符不可用户拼接。若采用RLS是额外防线并单独验证连接池tenant上下文，不拿未配置RLS当已有保障。
4. 传输TLS与server认证，备份加密/分权；收款目的敏感字段采用受审计的AEAD信封加密，独立DEK/KEK，AAD绑定环境/主体/字段/版本；KMS/原生SecretStore供应商待批准。不手写加密算法、复用nonce或把密钥与密文同库裸存。
5. native JSON/JSONB包含token不代表静态加密。核验原生实际写入/日志/备份/解密角色；无法满足批准凭证安全要求时供给关闭，而非UI星号掩盖。上游token尽量只存native与secret ref；exchange→create短暂中转不进平台队列/工单/日志。
6. retain/delete/归档由法务财务批准，原始body最小化。删普通日志不能破坏金融/归属/同意/去重证据；恢复不能复活已撤销供给或重用旧epoch ID。

### 3.4 输入、秘密与内容隐私

- 所有入站/出站DTO白名单，unknown enum金融fail-closed；请求大小/复杂度/页大小/时间范围限制。React文本转义，用户HTML默认不支持；富文本若另批需消毒且CSP不默认unsafe-inline/unsafe-eval。
- CSP设计：default-src self、base-uri none、object-src none、frame-ancestors none、script-src self、connect-src self与明确获准目标、form-action仅所需目标；静态构建的hash/样式需求以实测收窄，不直接放开unsafe。OAuth链接noopener/noreferrer/Referrer-Policy no-referrer；callback不记录query。
- CORS精确origin，不反射任意Origin；credentials不可与星号组合。trust proxy仅明确Caddy地址/跳数，去除用户伪造forwarded headers，Host/Origin/回调绝不由不可信头动态拼接。
- egress仅native、已批准身份/支付provider、指定观测/存储；DNS/redirect/metadata/loopback私网SSRF测试包括编码/重定向链，不接受用户自选upstream/JWKS/支付URL。
- secret canary覆盖build、bundle、日志、错误、trace、导出、备份、工单与队列；单靠Pino redact不够，源头不记录。一次Key明文交付见07；Native JWT/API secret、X/Grok code/token、cookie、PKCE、完整卡/收款资料、Prompt/output不得进入telemetry。
- 默认不保留模型正文/文件/线程；supplier响应不含买方ID、Key、IP、可关联requestRef/正文。其原上游历史/文件可见性需人类授权实测，平台端DTO脱敏不能证明上游私密。未知/泄露则停止相关供给范围。
- 工单只允许最小材料、受控附件type/size/私有下载，默认不开放任意附件上传；粘贴secret提示与安全处理，通知不转发原secret，普通回复不得改账。

## 4. Webhook、金额与异步可靠性

### 4.1 raw-body webhook 验签与业务绑定

Nest11/Fastify5为明确webhook路由保留有上限的**原始字节**，在JSON重序列化前按provider正式规范验证签名/时间戳/kid或证书；Node crypto/jose使用受审计算法和安全比较，不从未知kid自动拉任意URL。允许key轮换窗口由provider配置批准，过期密钥拒绝；IP allowlist是附加，不替代签名。

验签后解析schema，核对environment/provider/merchant/原order/transaction/金额Decimal string/币种/目的，合法签名但不匹配也隔离；`(source namespace,event_id)`+payload digest持久防重。同ID异payload进conflict case，不最后写覆盖。inbox、订单、资金事实/必要outbox同业务事务提交；未durable不能200假确认。响应/重试按provider合同，无存储时5xx/显式拒绝让合法重试，不能丢消息“保可用”。原始证据仅必要受控加密归档，不进普通日志。

浏览器支付返回只触发查原单，绝不入账。paid后乱序失败不回退；真实退汇新Return/Adjustment。未知渠道结果保留原merchant ref和占款，不换引用重付。

### 4.2 Decimal、幂等与扣费证据

- 金额/比率/大ID wire为字符串；Decimal10/PG NUMERIC按批准scale量化，拒绝NaN/Infinity/浮点污染/隐式指数/精度越界。原生数字由lossless-json4从原字节保留，禁止JSON.parse→Number再转string。
- API同actor/subject/action/key规范化payload digest：同键同载荷同操作、异载荷409；永久业务ID/账本唯一性不依赖响应缓存TTL。任何缓存命中都重新鉴权。
- 所有原生写默认single dispatch + 查回/人工核验：固定actor/key/payload、strict、TTL和wrapper都不能证明副作用与MarkSucceeded同事务；commit后标记失败/401/5xx/网络丢回执仍可能已生效，不自动重发create/add。原查询不支持/404/超时/TTL到期不等definitively_not_applied，余额差不作逐单证据。平台同幂等键只恢复原责任链，不重新dispatch原生。CreditOperation严格六态，manual_hold是处理flag。
- transport event去重与经济明细去重分开：environment+instance+epoch+event_id vs debit_operation_id+billing_item_id；同operation两个合法item都保留，新event补全不重posted。
- native balance/debit dedup事务不包含best-effort usage_log。source_only/provisional/reconciled/held只是候选等级，独立verification=verified且逐笔映射/覆盖足够才posted；known计量不是complete覆盖，aggregate balance对平不证明逐笔。纯HTTP欠证据模式**auto consumption-post与auto earning-release关闭**。
- 消费执行只在native，平台不二扣；实付、赠金、上游quota、供应应付分域。无强预占/负余额/fail-open时不能承诺硬零透支；用户硬要求未满足则不放行相关能力，不用异步平台余额补偿冒充。

### 4.3 outbox lease 与未知外部效果

以[05队列协议](<05-business-algorithms-and-workers.md>)为唯一算法来源，安全要求：

1. 本地金融状态/journal/审计/outbox同事务；网络发送在事务提交后，不持DB锁等远端。worker以PG `FOR UPDATE SKIP LOCKED`短事务领取、`lease_token`/lease_until与revision防旧持有者写回；DB时钟与限时续租。
2. BullMQ5/Redis7.4仅唤醒/协调，持久正确性在PG；jobId采用SHA256(topic,outbox_id)等无冒号稳定值。丢队列通知仍可扫DB，重复job不能重复经济效果。
3. lease过期只能允许重新接管**本地任务**，不证明远端未发送。外部可能成功后丢回执/进程崩溃，先标unknown并查原操作；旧worker的迟到回执按token/revision与证据规则处理，不能覆盖新终局。
4. 发送权需与提现取消在同一可信状态CAS竞争；cancel_requested只是意图，未证实原链不会付款不释放。quote过期不能解除may-have-sent占款。
5. 本地领取/只读查询重试有界退避。原生写single dispatch，不能凭同actor/key/payload和安全窗口推导MarkSucceeded原子性；未知只query/recover/hold。其他provider仅在其正式幂等与终局契约确证并批准后才允许同原引用安全重放；不能因lease/TTL/retry耗尽换key再发。dead-letter/quarantined不是经济失败，必须有owner/告警/修复runbook。
6. inbox与经济镜像/状态同事务，冲突payload隔离；轮询管理HTTP全分页、稳定排序/重叠窗/持久cursor/迟到回补/覆盖水位；无native日志行完整性保证就保留缺口，不编造源outbox。

## 5. 可观测性：来源、指标与责任

### 5.1 OTel 与 Pino 的数据合同

- API/worker采用OpenTelemetry SDK的HTTP/DB/queue span，Prometheus格式metrics，Pino结构化JSON。库版本在工程创建时锁patch；不因“自动instrumentation”自动采集URL query、请求体、SQL参数、headers/secret。
- request_id/trace_id/operation_id/correlation_id连接控制面、业务操作、平台投递与渠道查询；原生若没有可验证trace传播，只存明确的源引用/关系，**不伪造内部attempt span或全链路trace**。traceparent不作为业务身份，过滤baggage，无任意客户字段传播。
- 日志白名单：service/env/instance/build、route template、action、subject伪名或受控引用、结果/effect/安全error code、duration、source版本/as_of、operation/event/case引用。未知与拒绝也记录；不采集完整URL、cookie/Authorization、password、code/token、明文Key、Webhook secret/原payload、Prompt/output/支付个人资料。
- metric label仅低基数service/route/provider/环境/能力/结果；user/resource/order/event/Key/trace ID只在受控日志或exemplar，不能做Prometheus label。告警链接走授权后台，不附secret query。
- 不高采样丢关键金融审计；audit是独立durable业务记录，不依赖trace sample或普通日志保留。高风险动作审计写失败fail-closed；只读查询可降级但标明观测缺口，不冒充完整。

### 5.2 指标/告警责任表

| 信号（拟定名） | 来源/解释 | Owner与动作 |
|---|---|---|
| `control_http_duration_seconds` / error_total | API本地受理、外部等待分别度量；按route template | API值班：慢查询/故障，不提前202造低延迟 |
| `auth_denied_total` / `csrf_rejected_total` / `stepup_denied_total` | schema化原因不含code/token；异常速率 | 安全值班：限流/封禁、查固定引用，别把失败当绕过许可理由 |
| `native_contract_mismatch_total` / capability_ready | native版本/schema/模式/组权限/readiness | adapter owner：关闭受影响feature并升级case |
| `usage_poll_lag_seconds` / `usage_poll_pages_total` / coverage_status | 分event/observed/ingested/visible；page/水位/覆盖 | 数据owner：全页回补；无可观测源行的丢失不能靠lag=0称完整 |
| `billing_evidence_held_total` / `reconciliation_difference_total` | source_only/coverage缺口/逐笔争议，金额分币种 | 财务+数据：保持release关闭，逐单核验/调整，禁止set对平 |
| `credit_unknown_total` / oldest_unknown_age | 原credit责任链/幂等配置异常 | 财务+adapter：暂停盲重试、查原证据、manual_hold |
| `payout_unknown_total` / `reserved_amount` | 同币种分区、原merchant ref、未终局占款 | 财务出款owner：不解占款不换key，渠道核验 |
| `outbox_pending` / `oldest_pending_age` / `lease_takeover_total` | PG持久outbox/租约，不依赖Redis queue长度唯一判断 | worker owner：恢复投递、核验可能已发，不盲重放资金 |
| `webhook_rejected_total` / `inbox_conflict_total` | 签名/商户/金额/同ID异payload，明确存储故障 | 支付owner+安全：隔离冲突、确认渠道重试可达 |
| `supply_stop_pending` / credential_expiry / gate_invalidated | 原生生效/缓存/在途/许可证据到期 | 供给运维：保持blocked，必要数据面全池停，不能UI伪恢复 |
| edge reject、SSE连接/断连/回压/内存 | Caddy与native已提供的实际指标 | 网关owner：协议范围内排障，不采集正文/自动重试POST |
| telemetry heartbeat / audit_gap | 监控/审计本身是否可用 | 值班主管：无数据标unknown、必要高风险动作关闭 |

阈值/窗口/通知渠道/升级时间由批准policy给出，未批准不写既定SLA。每条告警需要severity、影响范围、首次/最后观测、owner、关联case、ack/恢复条件与runbook，ack不等于经济问题resolved。脱敏财务指标不替代账本，观测系统本身受最小权限/留存控制。

## 6. 安全硬约束与待批准SLO分层

### 6.1 不可用性能折抵的硬约束

不重复收/加/扣/分/付、不越权、不丢已确认财务责任、原账不可篡改、unknown不当失败/零、秘密/正文不泄露、许可不明feature关闭、native唯一路径、无内核改造/DB写/CDC、禁虚拟化。NFR-SEC-001～008、NFR-REL-001～005与关键OPS证据是放行条件，不可因吞吐快豁免；原生不能满足的范围保持关闭，不能在SLO表偷偷删硬约束。

### 6.2 候选目标，只是待压测/批准

| NFR | 候选值（未测试/未批准） | 度量限制 |
|---|---|---|
| PERF-001 | 本地普通查询/可靠受理P95≤500ms，P99≤1500ms | OAuth/渠道等待分列；202已durable；大导出不混普通查询 |
| PERF-002 | 固定模拟上游下边缘额外TTFB/SSE帧延迟P95≤100ms | 不是Grok真实TTFT；记录对照、断连回压/内存，不丢数据换速度 |
| PERF-003 | 已有持久化事实到UI可见P95≤60s；恢复处理速率候选≥持续输入2倍 | 无源事实/usage缺口不能算已完整；分别event/ingest/visible |
| PERF-004 | 明细单页P95≤1s、导出受理P95≤500ms、周期批次候选≤30min | 固定数据/规则/硬件/完整性，不声称任意规模 |
| REL-005 | 灾备演练候选RPO≤5min、RTO≤60min | 不是允许丢窗口内资金；必须渠道/归档补齐后才可放款 |

候选profile为50控制面并发会话、20模拟SSE、100000合成记录，来源于需求06，未执行也非业务容量。正式压测先批准环境、工具、负载、最大影响、支出上限、退出条件；本轮不调真实Grok/客户Key。耗尽硬约束失败立即停止，不通过降低正确性达标。

## 7. 测试工程、环境与证据层级

固定Vitest3 + Fastify inject（单元/API）、MSW2（HTTP mock）、fast-check4（领域性质）、Playwright1（另行获准E2E），Node24/pnpm10/TS5.9工具链，见[02工程规范](<02-repository-and-modules.md>)。不创建实际测试文件或安装依赖；以下suite名称是拟定实现位置/职责。

| 层码 | 方法/允许环境 | 能证明/不能证明 |
|---|---|---|
| U/P | Vitest领域/mapper、fake clock、fast-check生成模型 | 规则/精度/状态/重放性质；不证明native/渠道真实支持 |
| C-M | MSW合成/脱敏fixture的消费者契约 | adapter对固定schema解释；不等原生真实能力或许可 |
| I | Windows原生PG17/Redis7.4或预获准托管独立实例、Fastify inject | 实际事务/锁/唯一约束与平台HTTP；不能用in-memory替身冒充并发事务 |
| C-N | 经批准原生Sub2API专用测试机/隔离实例的contract | 当前commit/config/native行为；本机Linux二进制无Windows运行证据则BLOCKED |
| E | Playwright独立合成profile/测试origin；平台E2E+人工a11y | 路由/交互/实际后端权限；mock E2E不证明真实计费/隐私 |
| F | 经批准进程/HTTP故障代理/DB断点注入 | 提交/远端成功/ack/租约等恢复；不拿真实用户/资金做靶场 |
| G | 已固定旧/候选native+adapter契约、只读fixture重放 | 版本升级兼容与前滚/回退；不双发真实付费业务 |
| H | 人类许可/上游隐私/商户渠道批准与限范围实测 | 对应具体范围签认；源码/自动化不能代签 |

严禁Testcontainers、Docker/WSL/VM/容器runner、为跑Linux原生内核启动本地虚拟化。Windows没有获准Redis7.4原生发行时使用预获准托管隔离依赖，否则I标BLOCKED；没有native实例只跑C-M并标C-N BLOCKED，不编译fork/偷用生产。

数据集含消费者A/B、供应商A/B、双角色/关联受益人、客服/财务经办/独立复核/风控/审计/服务身份与无权身份；environment、instance、epoch、dataset/seed/版本固定。金钱都是合成currency policy/Decimal string，覆盖零/未知/边界精度/NaN/指数/极大数/负值、迟到/乱序/跨周期、假时钟/毫秒错配。与正式费率/币种批准无关。

每例记录TC/FR/IR/NFR、基线/commit/adapter/schema/config、宿主版本、fixture hash/seed/path、步骤/注入点、预期/实际、DB唯一键/分录/操作证据、日志/指标、执行/复核、缺陷/复测。结果仅NOT_RUN/PASS/FAIL/BLOCKED/经批准NOT_APPLICABLE；mock/沙箱/真实范围分列，BLOCKED/N/A不计PASS。

### 7.1 fast-check 可复现性质

- 金额codec：合法Decimal文本round-trip保持值/批准scale；unknown/null与0不可合并；禁止Number往返。生成器直接产生合法约束域，不靠过滤几乎全部输入取得空洞通过。
- 账本：按币种每次post借贷守恒、重复业务键不增经济效果、调整保留原单；随机动作序列含quote过期/unknown/取消竞争，reserved不因未知下降。
- 事件：对允许乱序/重复全集投递后经济结果一致；同operation不同item保留，新event补全同item不重复；冲突不吞掉合法行。
- 状态机：以独立reference model的允许迁移/不变量为oracle，不把实现函数调用两次当同义复算；固定回归边界样例、输出seed与shrink path保留最小反例。
- 分页/filter/time：全页提取在声明snapshot范围重建预期集合，URL filter encode/decode等价，UTC/业务时区边界可逆；动态源没有snapshot保证时断言缺口可见，不假设全序/完整性。

## 8. TC-001～047：具体实现与放行证据

以下逐项继承[需求06场景原文](<../requirements/06-quality-and-acceptance.md#6-验收场景目录>)的正负分支；`U/P/C/I/E/F/G/H`见第7节。suite名是将来测试职责，不是现存文件。所有行状态为**NOT_RUN**；本章只映射，不改原编号或缩水预期。

| TC | 拟定suite / 层级 | 具体断言与所需证据；原生缺口处理 |
|---|---|---|
| TC-001 | identity-provision U/I/C-N/E/F | 两个有效callback并发唯一X subject/consumer映射；native成功丢响应后查原映射不新建；昵称同名不合并、无邮箱不伪验证。DB唯一约束/Operation/raw脱敏回执。 |
| TC-002 | oauth-one-time U/I/C-M/C-N/E | 错state/过期/重放/串用户、适用JWT错误issuer/aud/nonce均无绑定，多实例CAS一次；无可调度account或secret日志。无正式client仅C-M，不计真实PASS。 |
| TC-003 | oauth-egress U/C-M/I/H | 未批client/scope/redirect拒绝；私网/loopback/重定向链/编码URL只拒绝不fetch；egress记录与配置签认。不借他人client。 |
| TC-004 | authorization-matrix I/C-N/E | A/B轮换Key/订单/资源/日志/export/task/download ID与服务委托主体；统一不可见、字段白名单；native/admin凭证不返bundle。每角色读/写/导出负矩阵。 |
| TC-005 | key-secret-once U/I/C-N/E/F | 创建成功丢回执只查原操作；一次claim丢响应不再显旧明文；轮换/撤销实际拒新调用；canary遍历cache/bundle/log/export/error。无安全委托/恢复证据Key feature关。 |
| TC-006 | receipt-confirmation I/C-M/C-N/F | 重复/乱序通知与伪造浏览器success后只一收款/一credit责任链；签名有效但merchant/金额/币种错无分录。cash/credit/journal/outbox核对，真实沙箱另批。 |
| TC-007 | webhook-raw I/C-M/F | 原字节签名对重新序列化/篡改/旧kid失败；合法重试去重；同event_id异digest隔离；验签/inbox不可写拒受理。保存脱敏fixture hash/事务证据。 |
| TC-008 | credit-unknown U/I/C-N/F | native已加丢响应+并发消费/404/超时/查询不支持仍原operation result_unknown/manual_hold；无余额差猜测、无新key add。原查询无法证明就BLOCKED且停自动恢复。 |
| TC-009 | idempotency-permanent P/I/C-N/F | 平台同键同载荷并发返回原操作、异载荷409；TTL/lease/coordinator故障不解除永久唯一键；native在commit后MarkSucceeded前故障不自动重POST，single dispatch转unknown查回/hold；wrapper失败不可算原生幂等PASS。 |
| TC-010 | native-balance-race I/C-N/F | add/refund回收与最后余额两消费竞争，不读后set/平台二扣；记录native负余额/fail-open实际边界。硬预占/零透支不能证明则相应生产gate FAIL/BLOCKED，不伪造通过。 |
| TC-011 | attempt-attribution U/P/C-M/C-N/F | A失败B成功的实际attempt/成本/归属与一次销售收入守恒；无法取得全attempt只标已观测覆盖，收益held；完整attempt硬要求未满足不能PASS。 |
| TC-012 | stream-interruption C-N/F/E | 合成SSE已输出后断流/取消/上游已处理丢结果/缺usage；不透明续接、已知扣款与计量unknown分列、不释放欠证收益。console不发真实模型请求。 |
| TC-013 | cache-isolation U/C-M/C-N/I/H | 平台整响应缓存（若未开放验证gate拒绝）与上游prefix缓存分别归类；无供给不发正常收益；跨租户文件/线程/正文canary不泄露。上游可见性另H签认。 |
| TC-014 | decimal-time-evidence P/U/C-M/I | null/0、known/partial/estimated/unknown、非法float/指数/NaN/秒毫秒错配；round-trip不损精度，已确认扣款不改0；unknown不成可提。 |
| TC-015 | polling-overlap P/I/C-M/C-N/F | 全分页时页间插入/迟到/重复/乱序与同ID异payload；event补全同经济item不二镜像；cursor/覆盖缺口可见。native best-effort不能声称无丢源记录。 |
| TC-016 | outbox-boundaries I/F | 提交前后、publish、远端成功、inbox/ack边界终止/lease接管；原业务ID恢复、不重复资金、旧lease token不可覆盖；远端unknown不等未发。 |
| TC-017 | account-quarantine I/C-N/F | 两人同上游identity冲突；在insert active未BindGroups窗口注入数据面请求；每Key standard/strict allowed groups，禁group-less/simple/subscription/fallback等，quarantine无Key。任一路可达则binding关闭。 |
| TC-018 | stop-revoke C-N/I/F/E | 缓存未失效/在途/撤权失败时显示stop_pending/revoking并blocked；实际确认后无新调度；上游失败非已撤权，历史/secret处置可追溯。不具全局证据不判停止完成。 |
| TC-019 | historical-ownership P/I/C-N | 重绑/解绑/价格规则变更与迟到事件按原ownership/price/rule版本；新owner不获旧收益；欠原时点证据held不按当前映射推。 |
| TC-020 | quota-paid-protection U/C-N/E/H | 平台外自用/未知quota/从included进入paid风险；UI显示source/as_of/unknown，paid隔离真实证据缺失即停止该供给，无N%硬自用预留宣称。 |
| TC-021 | anti-self-trade P/I/C-N/H | supplier/关联受益人market组请求被原生拒；无official独立合格standard组关闭其消费；赠金/探测/奖励不洗实付收益，没合格资源不回落。未发现关联风险另行保留。 |
| TC-022 | settlement-repeat P/I/F | 周结重跑不重复、摄取缺口阻发布/释放；迟到/退款/拒付新调整，旧单不可UPDATE；每币种分录与来源可重建。纯HTTP欠证据auto结算关。 |
| TC-023 | payout-reservation P/I/E | 两笔并发争可提余额只合法占款，pending/hold/reserved不可提；资格/step-up/独立复核缺失无发款outbox；UI与直接API一致。 |
| TC-024 | payout-unknown I/C-M/F | 渠道成功丢回执、重复/乱序success只核销一次，原merchant ref/占款保留不解冻再发；真实provider沙箱证据不能替代经营批准。 |
| TC-025 | finance-separation I/E/F | 收款变更step-up，自己的受益出款不能自审；客服/审计无调账删账；合法调整有reason/evidence/original link；审计不可写则高风险fail-closed。 |
| TC-026 | upstream-content-privacy C-N/H | 明确授权合成canary检查上游历史/文件/线程与平台多视图；人类记录套餐/client/地区适用结论。未知/泄露真实池关闭，自动DTO脱敏不计此项PASS。 |
| TC-027 | dependency-failure I/F/C-N | DB/Redis/native不可用、积压/磁盘满、outbox/inbox提交失败，停止风险写不假202；恢复扫DB/回补；控制/模型面实际隔离与告警证据。 |
| TC-028 | restore-reconcile I/F/G/H | 原生获准备份恢复后映射/epoch/永久业务键/账本/授权；重放故障窗口渠道事件补齐；撤销不复活、unknown不重付；RPO/RTO只报告实测。 |
| TC-029 | secret-rotation I/C-N/F/G | 分profile换密钥，旧secret失效；prod误连test epoch/merchant拒绝；canary不出build/log/backup；双key窗口/kid按批准配置。 |
| TC-030 | upgrade-compatibility G/C-N/I/F | 旧/候选schema主版本/未知enum/幂等与group权限变化阻promote；业务/原生迁移分离，不双发真实模型/credit/payout；不兼容DB按前滚/恢复方案验证。 |
| TC-031 | latency-sse-baseline I/C-N/F | 获准profile对照测本地受理P95/P99、SSE额外延迟/回压/内存与错误率，冷/热分列；仅候选SLO，不外推Grok TTFT或SLA。 |
| TC-032 | backlog-export-settlement I/F | 持续合成事件+积压/大查询/导出/结算，测persisted→visible、处理速率、覆盖、批次/控制面/回调干扰；不得丢行换吞吐。 |
| TC-033 | alerts-killswitch I/F/E | 计量冲突/unknown/签名存储故障/凭证失效逐个告警送owner；开关实际阻新风险写/native调度，不删除事实，ack不能伪resolved。 |
| TC-034 | input-edge-security U/I/C-M/E/F | SQL/HTML/URL/JSON/超大export、跨域/CSRF、高成本请求、伪forwarded头；schema/CSP/CORS/limits/参数化SQL/egress拒绝无金融效果，无原文secret透传。 |
| TC-035 | human-gate-negative U/I/E/H | 新client/模型/套餐/地区/渠道/隐私缺批准时服务端和UI gate关闭；G0模拟可继续但mock PASS不能签商业/隐私/商户许可。 |
| TC-036 | reproducibility-retention G/I/H | 版本/lock/config/seed/宿主可重建，仅Windows原生或获准服务；日志归档后仍解释账/去重，清合成数据不删必须证据，禁止容器/WSL/Testcontainers。 |
| TC-037 | sessions-cache U/I/E | 会话撤销/退出/到期/角色回收后旧页读写拒绝、cookie清、query/mutation/secret/cross-tab信号正确，A缓存不闪给B，不删账本归属。 |
| TC-038 | profile-notifications U/I/E | 只改本人允许字段，未验证联系非恢复权威、必要通知不可误关、consent版本不可改；昵称不改owner/subject。 |
| TC-039 | accessibility-responsive U/E/H | 键盘/读屏标签/错误摘要/焦点、320/768/1440/200%/低运动；unknown文本非色彩、表格局部滚动。自动检测+人工记录，不伪称整体WCAG通过。 |
| TC-040 | key-policy-runtime C-N/I/E/F | 每项模型/到期/IP/预算边界执行层验证，轮换窗口按批准、无隐形活动Key/不合格fallback；没证据字段禁用。native无硬预算保证则该硬限制gate不放行。 |
| TC-041 | catalog-pricing-evidence U/I/C-N/E/G | 发布/停用/陈旧cache只显示获准能力，维护窗排空/核实native价后发布；历史按旧价，余额未知非0，统计/明细/export同口径水位可解释。 |
| TC-042 | support-privacy I/E/F | 本人工单引用、恶意/secret材料、跨租户读取/导出、ops分派升级；内部备注不泄，回复不直接改账，supplier与consumer不可交叉拼接。 |
| TC-043 | config-review-controls I/C-N/E/G | 未批草稿/未来生效、经办自审/版本冲突、审核后policy变更都重校验；紧急关停执行层阻新动作、历史版本/审计保存，恢复不重放unknown资金。 |
| TC-044 | payout-cancel-race P/I/F | cancel CAS与worker发送竞态；unknown取消失败继续reserved；paid收到失败不回退/不解冻，真实退汇新Adjustment；查原链直到终局。 |
| TC-045 | quote-integrity P/I/E/F | 金额/币种/version/digest/destination篡改拒；接受后到期未发先撤销发送权再新quote确认；may-have-sent不释放；迟到实收cash不丢不旧价履约。 |
| TC-046 | economic-item-epoch P/I/C-M/G | 同operation两个item不吞，换event补全同item不重复；native重建外部ID复用按epoch隔离旧归属/账；缺真实经济ID不伪造verified。 |
| TC-047 | freeze-time-coverage P/I/C-N/G | request价与attempt权属/分享各自冻结时点，known但coverage不全仍held，多源conflicting隔离；已知debit诚实显示且收益不释放。原生无法证实时完整验收BLOCKED而非自动通过。 |

## 9. CI门禁与发布证据，不把mock当许可

顺序继承[02脚本规范](<02-repository-and-modules.md#9-将来的脚本与-ci-顺序>)：工具/env/禁虚拟化preflight → frozen lock与供应链/secret → format/lint/import → contract/OpenAPI生成与breaking diff → typecheck → U/P/C-M → 实际I/C-N/F → build/bundle扫描/E → G/安全/获准性能 → evidence bundle。无依赖/授权不能把相应job静默跳过计绿，job结果区分NOT_RUN/BLOCKED。

| gate | 自动证据能做什么 | 必须额外的人类/真实范围证据 |
|---|---|---|
| G0 | schema/边界/模拟错误/性质测试、缺口清单 | Native固定来源、许可/隐私/支付前提负责人；不能称市场可运营 |
| G1 | 平台身份/Key/充值/unknown/权限/对账回归 | 合格供给与收款路径、人类许可、native真实委托/协议/硬边界、无安全阻断缺陷 |
| G2 | 隔离建号/组权限/暂停撤销/匿名投影/自关联测试 | 跨用户池化/售卖/分润的具体商业与client许可、上游隐私与paid隔离实证；缺逐笔/attempt证据的承诺收窄需批准 |
| G3 | 账本/关账/释放/占款/unknown/复核/灾备 | 财务/法务/KYC税务/商户/渠道资质与正式规则；纯HTTP欠证据auto结算/释放仍关闭，已有应付不抹掉 |
| G4 | 压测/升级/告警与恢复报告 | 真实范围批准SLO和每个新增能力单独许可，不能从mock或小样本外推 |

CI artifact必须含baseline/commit/版本/环境/配置/fixture hash、逐TC层级结果、未执行原因、功能关闭范围、缺陷与审批引用；不得预填PASS或用覆盖率一个百分比代表安全。覆盖率阈值待工程批准，但47TC映射/关键负向分支不能因平均覆盖率达标略过。依赖漏洞需可利用性/修复/批准例外评审，不执行自动audit fix绕过lock。

**不可替代的批准**：自己的OAuth client/scope/redirect及代理保存范围；具体池化/转售/分润经营；上游内容可见性与留存；支付/出款资质、地区/币种/准备金/KYC税务。自动测试、开源源码、蓝标、用户点击同意、代理意见、另一产品先例都不能代签。任一改变到期/撤销使相关feature gate失效；安全/资金/隐私事件进入incident，停止相应新调度/新放款，不删除历史责任。

## 10. 实施退出清单与剩余冲突

- cookie/CSRF/step-up/recovery有执行配置与正负测试；恢复policy/TTL未批准就不开放敏感写，不能降到“客服确认昵称”。
- full_access privileged worker单独profile与blast radius留痕；scoped read/credit、delegated user、model Key不混凭证；native加密真实路径核验。
- 47TC分别有合适U/I/C/E/F/G/H证据，native best-effort/无强预占/全attempt缺口明确关闭相关功能；source_only不能被CI涂成verified。
- 指标来源/低基数/告警owner/观测缺口可解释；unknown不假失败、告警ack不假经济完成；未批准SLO不是SLA。
- 旧需求的内核最小扩展、CDC/内核outbox、全量attempt、零透支/原子usage假设按00/01收窄；不是本章已消除缺口。变更需同步[实施追踪](<10-implementation-and-traceability.md>)，运行处置见[部署升级与runbook](<09-deployment-upgrade-and-runbooks.md>)。
