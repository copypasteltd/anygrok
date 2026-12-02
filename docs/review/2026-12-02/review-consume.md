# 消费需求独立符合性复核（review-consume）

不是100%完全满足：8项均未完整满足。7项partial，1项contradicted；demo可用、fail-closed正确均不等于生产功能完成。

- 范围：FR-CONS-001～008；[01-functional-requirements.md:82–159](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L82-L159>)。
- 方法：只读规格、业务源码及历史测试证据；SDK独立分发等价审阅，未运行官方slash checker。
- 本轮没有修改源码、安装、测试/build、服务、浏览器、联网、真实secret读取或Docker/WSL。仅写本报告和配套JSON。
- 判定：code_missing为代码缺失；wiring_missing为调用/入口缺接；verification_missing为尚缺执行证明；external_approval为外部审批；native_limitation为固定native profile不能保证。

## 逐项编号表

| 编号 | 需求 | 判定 | 是否完全满足 | 主要缺口 |
|---|---|---|---|---|
| FR-CONS-001 | 消费总览、模型能力与价格 | partial | 否 | CONS001-CATALOG：native模型/价格目录无发布读取实现；CONS001-MONEY：余额币种配置仅外部标记，未有金额政策绑定/标签链；CONS001-VERIFY：未有真实源断开及独立模块新旧时间验收 |
| FR-CONS-002 | 创建 API Key 与首次明文交付 | partial | 否 | CONS002-NATIVE-UI：native配置后仍不能创建或领取Key；CONS002-UNKNOWN：结果未知的创建缺查回/受控撤销恢复链；CONS002-SECRET-TTL：过期但未领取的服务端明文缺到期清理；CONS002-DELEGATION：真实Key委托/数量与错误边界未验证 |
| FR-CONS-003 | Key 查询、停用、撤销与轮换 | partial | 否 | CONS003-ROTATE：native轮换端到端缺失；CONS003-REVOKE：停用与终局撤销语义混同；CONS003-READBACK：仅接受写响应，不独立验证失效/传播；CONS003-METADATA：Key详情生命周期/权限字段不足；CONS003-NATIVE-UI：native停用/撤销入口同样被demo门禁锁死 |
| FR-CONS-004 | Key 模型、有效期和预算/访问限制 | partial | 否 | CONS004-SUBSET：当前只实现分组访问配置，非完整限制集合；CONS004-HARD-BUDGET：native profile不能直接承诺硬预算/零超扣；CONS004-VERIFY：限制执行与版本冲突缺真实验收 |
| FR-CONS-005 | API 接入、调用生命周期与错误说明 | partial | 否 | CONS005-DATAPLANE：正式模型及SSE数据面未交付；CONS005-EXAMPLES：实际协议/错误/重试与SSE文档未完整提供；CONS005-APPROVAL：真实模型/许可/分组隔离及协议尚无批准证据；CONS005-LIFECYCLE：断流/取消/尝试及可信逐笔扣费覆盖不足 |
| FR-CONS-006 | 本人调用日志、详情与扣费凭证 | partial | 否 | CONS006-FILTER-DETAIL：服务端筛选与完整详情缺失；CONS006-CURSOR：分页默认窗口漂移且UI误读分页字段；CONS006-POLLER：持久周期摄取/成熟窗复扫未接入；CONS006-RECEIPT：无法实现已确认消费凭证全部口径；CONS006-COVERAGE-UI：覆盖水位展示字段未与DTO对齐 |
| FR-CONS-007 | 用量聚合、筛选与受控导出 | contradicted | 否 | CONS007-SUMMARY：native摘要可把未知金额变0并贴演示币种；CONS007-EXPORT-FORMAT：已接受csv/jsonl实际生成JSON数组且标CSV；CONS007-EXPORT-SCOPE：导出范围/过滤声明与文件不一致；CONS007-NATIVE-WORKER-UI：native导出仅受理无执行器，控制台无任务/下载入口；CONS007-AUTHZ-TEST：导出生命周期授权及公式防护尚未有历史验收 |
| FR-CONS-008 | 充值入口、订单状态与财务服务入口 | partial | 否 | CONS008-PAYMENT-CHAIN：生产报价/托管支付/原生入额未接通；CONS008-CONFIG：正式金额/币种/费用/地区方案未从批准规则服务读取；CONS008-UI：native充值及退款UI被demo硬条件锁死；CONS008-APPROVAL：渠道/资金政策与原生入额契约缺外部批准及目标证据 |

## 历史测试口径

[verified-regressions.json:2–15](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.json#L2-L15>)记录历史Vitest exit0；[verified-regressions.stdout.txt:22–43](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22-L43>)记录357通过/1跳过，包含native facade18、adapter46、frontend26。[final-api-regression.stdout.txt:4–12](<D:/dev/copypaste/anygrok/docs/delivery/validation/final-api-regression.stdout.txt#L4-L12>)另为42通过（非额外生产验证）。[report.json:1–31](<D:/dev/copypaste/anygrok/docs/delivery/browser/report.json#L1-L31>)为历史demo+memory API+HTTP bridge九项路径，不连接真钱/上游。本轮未重跑。

## 逐条证据与修复验收

### FR-CONS-001 — 消费总览、模型能力与价格：partial

**规格**：[01-functional-requirements.md:86](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L86>)：“客户查看当前可调用余额、同步时间、计费中的待核实状态、本人用量摘要和 Key 状态；模型目录列出可调用模型、支持协议、流式能力、计量单位、价格版本与生效时间”。

**实现/调用证据**：
- [app.ts:105–112](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L105-L112>)：native facade无支持项回落PlatformEngine。
- [native-control.ts:77–78](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L77-L78>)：金额只有money.verified=true才投影Money，否则null。
- [native-control.ts:132–138](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L132-L138>)：余额读真实HTTP，内部保存原始字符串，不二扣；缺币种审批输出null及阻断原因。
- [personal.ts:8–10](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L8-L10>)：native目录items恒为空且版本仍取DEMO_IDS，未从批准配置读取。
- [consumer.tsx:12–15](<D:/dev/copypaste/anygrok/apps/console/src/consumer.tsx#L12-L15>)：消费余额与平台责任分开；目录UI有字段占位，单位标签来自demo-only options。

| 缺口 | 优先级/类别 | 条件与影响 | 建议修复 | 验收 |
|---|---|---|---|---|
| CONS001-CATALOG native模型/价格目录无发布读取实现 | P0 / code_missing | 即使native读取和访问配置已批准，公开/本人目录仍为空，不能提供可调用模型、SSE、价格版本与适用价 | 接入已批准的版本化目录与本人权限/适用价投影，不从DEMO常量或原生DTO直出 | native模式发布两版目录后能读本人允许模型/协议/流式/单位/生效时间，旧消费保留原价格版本 |
| CONS001-MONEY 余额币种配置仅外部标记，未有金额政策绑定/标签链 | P1 / wiring_missing | 有money节点可展示真实来源金额，缺节点诚实显示未知；但UI无正式币种标签来源，未核验批准policy与单位/scale的一致性 | 用已批准不可变币种/单位政策绑定native amount，并向UI提供相应标签/版本 | 同一个native值在批准/未批准政策下分别显示正确币种金额/未知，不串用演示币种 |
| CONS001-VERIFY 未有真实源断开及独立模块新旧时间验收 | P0 / verification_missing | 历史测试未验证真实余额故障、目录发布、本人适用价及独立时间卡片 | 批准后补离线故障注入及目标环境只读契约验收 | 断开余额源不显示0，其他模块不冒充整体最新；权限目录无越界 |

**搜索与入口范围**：
- 模式 `getPublicCatalog|getConsumerCatalog`；范围 [personal.ts](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts>)；结果：唯一本次已读目录处理8-9行：native items=[]。
- 模式 `supported =`；范围 [native-control.ts](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts>)；结果：120行仅8项，不含catalog。

**历史断言**：
- [verified-regressions.stdout.txt:24–31](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L31>)：领域58、adapter46、native-control18、frontend26、runtime4历史通过。只证明这些既有合成fixture/注入transport断言历史通过，不等于生产端到端验收。
  - [native-control.test.ts:66–68](<D:/dev/copypaste/anygrok/apps/api/src/native-control.test.ts#L66-L68>)：验证native余额无currency approval时null、无journal、归属校验。
  - [frontend.test.ts:8–13](<D:/dev/copypaste/anygrok/apps/console/src/frontend.test.ts#L8-L13>)：未知/显式0及金额字符串格式。

**未决**：真实native实例/批准价格与币种未读未测；未把缺政策当零余额。

### FR-CONS-002 — 创建 API Key 与首次明文交付：partial

**规格**：[01-functional-requirements.md:96](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L96>)：“后端验证并幂等创建 Key；仅在创建成功的安全交付环节展示明文与复制动作；关闭后普通列表只保留前缀/末尾与标识”。

**实现/调用证据**：
- [native-control.ts:64–86](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L64-L86>)：当前本人映射、ready/barrier与intent-bound step-up检查。
- [native-control.ts:238–280](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L238-L280>)：永久幂等本地意图和may_have_sent先持久化，事务外仅一次create。
- [native-control.ts:315–347](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L315-L347>)：未知manual_hold不自动重POST；交付绑定本人session、五分钟、持久delivered_at。
- [client.ts:187–205](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L187-L205>)：native key明文单独Map，list/update只前缀。
- [consumer.tsx:33–55](<D:/dev/copypaste/anygrok/apps/console/src/consumer.tsx#L33-L55>)：create硬依赖s.demo，secret claim始终走demoStepUp。
- [api.ts:100–138](<D:/dev/copypaste/anygrok/apps/console/src/api.ts#L100-L138>)：native中demoStepUp直接503，所有需step-up的useCommand只能走此函数。

| 缺口 | 优先级/类别 | 条件与影响 | 建议修复 | 验收 |
|---|---|---|---|---|
| CONS002-NATIVE-UI native配置后仍不能创建或领取Key | P0 / wiring_missing | s.demo=false时按钮恒禁；即使手动进入秘密交付，也由demoStepUp拒绝；配置verified不能修复此接线 | 以服务端细粒度已批准动作能力代替demo硬条件，接入真实WebAuthn challenge/verify再执行原意图 | 在已批准native fixture+真实step-up边界下完成create→原操作→一次交付；未批准仍关闭，不能仅删disabled |
| CONS002-UNKNOWN 结果未知的创建缺查回/受控撤销恢复链 | P0 / code_missing | 创建无native_id的result_unknown行被listKeys中native匹配过滤掉；新意图被持续阻塞，只能查原Operation，未实现原Key精确证据查回/受控撤销或安全重建 | 保留可见pending/unknown本地行；按原owner/group/marker及明确证据核验，歧义人工处理，绝不盲重POST | 模拟远端已建回执丢失后列表能找到原意图并完成经核验撤销/恢复，不生成第二把不明Key |
| CONS002-SECRET-TTL 过期但未领取的服务端明文缺到期清理 | P1 / code_missing | facade只在claim检查expiry，adapter明文Map只在take或clearSecrets删除；未见运行时定时过期清理，过期secret可超出五分钟驻留（不代表浏览器可读取） | 为明文信封实现TTL清理与close调用clearSecrets，并保留不可恢复交付后的受控撤销流程 | 推进时钟/关闭runtime后Map不再保留到期明文；普通读/导出仍不返回 |
| CONS002-DELEGATION 真实Key委托/数量与错误边界未验证 | P0 / verification_missing | 本次历史均fake/mock，未证明backend_mode、native幂等配置、数量上限与用户JWT边界在部署有效 | 获得许可与目标环境契约证据后开放该能力 | 同主体双击只一次，跨主体拒绝、失效/数量上限有安全错误，列表无明文 |

**搜索与入口范围**：
- 模式 `rotateKey|createKey|deliverKeySecret`；范围 [native-control.ts](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts>)；结果：120/224/279/335：创建与交付实际存在，非缺实现；尚无未知查回分支。
- 模式 `takeKeySecret|clearSecrets|expires`；范围 [client.ts](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts>)；结果：明文只在take(204)/clearSecrets(353)清理，无key TTL清理。
- 模式 `s.demo|demoStepUp`；范围 [consumer.tsx](<D:/dev/copypaste/anygrok/apps/console/src/consumer.tsx>)；结果：33/39/42/54硬绑定演示模式。

**历史断言**：
- [verified-regressions.stdout.txt:23–29](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L23-L29>)：创建/幂等/secret fixture及demo HTTP历史通过。只证明这些既有合成fixture/注入transport断言历史通过，不等于生产端到端验收。
  - [native-control.test.ts:69–80](<D:/dev/copypaste/anygrok/apps/api/src/native-control.test.ts#L69-L80>)：创建一次、并发同意图、未知不重发、session绑定一次交付。
  - [api.test.ts:17–20](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts#L17-L20>)：实际HTTP测试使用demo+memory，仅合成Key。
- [report.json:1–19](<D:/dev/copypaste/anygrok/docs/delivery/browser/report.json#L1-L19>)：历史browser：built local demo+memory API+HTTP bridge；Key交付和报价流程。不是本轮浏览器；不是native真实Key生产UI。

**未决**：native写handlerwrapper不等于副作用与成功标记原子；现有single-dispatch是正确安全边界，不算功能完整。

### FR-CONS-003 — Key 查询、停用、撤销与轮换：partial

**规格**：[01-functional-requirements.md:106](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L106>)：“列表/详情显示名称、前缀、权限、创建/到期/最近使用和状态；用户确认停用或撤销，后端记录操作并等待内核确认；轮换明确建立新 Key 与旧 Key 失效顺序”。

**实现/调用证据**：
- [native-control.ts:107–170](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L107-L170>)：仅本地已映射Key匹配native，非active统一disabled；无最近使用/到期投影。
- [native-control.ts:120–122](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L120-L122>)：native支持列表无rotateKey。
- [native-control.ts:281–313](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L281-L313>)：revoke映射inactive，成功本地状态disabled；update仍可enabled=true。
- [client.ts:206–219](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L206-L219>)：PUT更新/停用即revoke，无独立GET回读。
- [commerce.ts:89–116](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts#L89-L116>)：rotate仅demo路径。
- [native-runner.ts:183–184](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L183-L184>)：runner明确rotate unsupported，映射表也无rotate。
- [consumer.tsx:39–46](<D:/dev/copypaste/anygrok/apps/console/src/consumer.tsx#L39-L46>)：轮换/停用仅demo可点；没有独立撤销UI。

| 缺口 | 优先级/类别 | 条件与影响 | 建议修复 | 验收 |
|---|---|---|---|---|
| CONS003-ROTATE native轮换端到端缺失 | P0 / code_missing | POST rotate落回c.demo()返回503，runner无对应命令；不是等待配置即可启用 | 实现持久新旧Key双引用、交付与失效顺序、失败补偿/未知处理，无默认无限重叠 | 新Key已展示且旧Key在批准窗口失效；失败不遗留未交付活动Key，保留旧映射和usage |
| CONS003-REVOKE 停用与终局撤销语义混同 | P1 / code_missing | 经revoke确认的Key仍记disabled，可通过update enabled=true恢复；未建立revoked不可恢复状态，和需求状态机的disabled/revoked分轴不符 | 区分可恢复停用与不可恢复撤销；原生可用inactive实现执行侧停用，但本地撤销须终局阻止重启 | 撤销后update enabled=true拒绝；重复撤销返回原结果，历史仍可读 |
| CONS003-READBACK 仅接受写响应，不独立验证失效/传播 | P0 / verification_missing | PUT回包字段匹配即succeeded；没有再次读回与实际新调用失效传播验收，不能证明缓存已传播 | 按批准传播契约独立回读并负向验证，未知保留pending | 内核超时不标失效；明确确认后旧Key不能新调用，在途语义有批准证据 |
| CONS003-METADATA Key详情生命周期/权限字段不足 | P1 / code_missing | native DTO只留name/status/prefix/quota；到期、最近使用、有效权限版本不完整，UI详情仍是当前页过滤且无翻页 | 补已核字段映射、详情按ID读取、权限版本与分页UI，未知明确标记 | 超过一页和直接深链均可读本人Key，展示创建/到期/最近使用/已生效范围 |
| CONS003-NATIVE-UI native停用/撤销入口同样被demo门禁锁死 | P0 / wiring_missing | 即使native facade已批准支持revoke/update，控制台不可操作 | 复用CONS002-NATIVE-UI真实step-up和服务端动作投影 | native批准模式下可停用/撤销，缺证据不能操作 |

**搜索与入口范围**：
- 模式 `rotate_key|rotateKey`；范围 [native-control.ts](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts>)、[native-runner.ts](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts>)、[commerce.ts](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts>)；结果：入口app.ts105→facade supported(120)无rotate→engine commerce92 c.demo；runner183/184无实现；demo worker119/132只合成轮换。
- 模式 `last_used|expires|status`；范围 [types.ts](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/types.ts>)、[schemas.ts](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/schemas.ts>)；结果：NativeKey131-140/schema8-9无到期/最近使用，非对全仓库声称不存在。

**历史断言**：
- [verified-regressions.stdout.txt:24–29](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L29>)：停用/更新fixture历史通过，未测原生轮换/失效传播。只证明这些既有合成fixture/注入transport断言历史通过，不等于生产端到端验收。
  - [native-control.test.ts:79–80](<D:/dev/copypaste/anygrok/apps/api/src/native-control.test.ts#L79-L80>)：断言revoke后为disabled；fixture无真实传播。
  - [client.test.ts:39–41](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.test.ts#L39-L41>)：mock CRUD和401写不重放。

**未决**：原生PUT inactive实际缓存传播上限未测；撤销可否恢复应由正式业务政策确认，当前状态机明确区分。

### FR-CONS-004 — Key 模型、有效期和预算/访问限制：partial

**规格**：[01-functional-requirements.md:115](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L115>)：“用户设置允许模型、有效期及实际支持的预算/IP/并发/速率限制；提交前展示规则摘要与生效范围；后端校验后传给执行层并确认”。

**实现/调用证据**：
- [native-control.ts:108–117](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L108-L117>)：仅accessProfile→group，拒绝任何expiry、预算或非空IP，且供应者official-only。
- [native-runtime.ts:10](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L10>)：access_profiles结构只定义official/market组，无模型/限制版本事实。
- [types.ts:145–158](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/types.ts#L145-L158>)：低层create支持quota/expiresInDays，但update不支持expiry/IP。
- [client.ts:187–200](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L187-L200>)：低层可发quota及expires_in_days，但facade未传且不核对回包限制。
- [consumer.tsx:33–41](<D:/dev/copypaste/anygrok/apps/console/src/consumer.tsx#L33-L41>)：UI仅名称，所有限制固定null/空且声明不提供未证实硬限制。
- [01-native-sub2api-contracts.md:140–164](<D:/dev/copypaste/anygrok/docs/technical/01-native-sub2api-contracts.md#L140-L164>)：锁定原生有IP/quota/expiry字段；不是所有限制已运行验证。
- [native-billing-audit.md:65–75](<D:/dev/copypaste/anygrok/docs/technical/evidence/native-billing-audit.md#L65-L75>)：原生预算/余额防透支非硬保证。

| 缺口 | 优先级/类别 | 条件与影响 | 建议修复 | 验收 |
|---|---|---|---|---|
| CONS004-SUBSET 当前只实现分组访问配置，非完整限制集合 | P1 / code_missing | 高级限制关闭是正确的，不算绕过；但有效期等native source已支持字段未接入，模型范围/单位/版本未投影为可确认规则 | 逐项批准限制子集并完成schema→facade→native→回读→UI，不能把group布尔当逐模型执行证据 | 直接请求禁用模型、过期Key、不允许IP在真实执行层按批准子集拒绝，未支持明确不可选 |
| CONS004-HARD-BUDGET native profile不能直接承诺硬预算/零超扣 | P0 / native_limitation | 原生最终扣款可透支；无需把缺硬限额称可利用bug，也不能把安全关闭视为已实现硬限额 | 维持关闭或由人类正式批准收窄风险政策；不得业务层二扣/默认fork伪装实现 | 并发预算验收达到获批约束，否则公开文案明确非硬保证且无硬预算控件 |
| CONS004-VERIFY 限制执行与版本冲突缺真实验收 | P0 / verification_missing | 仅mock/group检查不能证明模型/IP/expiry/预算在执行层有效；无批准在途降低上限语义 | 补负向执行与并发/传播/在途测试并绑定证据版本 | 保存后已生效版本可回读，pending保旧值，非法0等含义清楚 |

**搜索与入口范围**：
- 模式 `expires_at|budget|ip_allowlist`；范围 [native-control.ts](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts>)；结果：115行一律拒绝非空；不是假装支持。
- 模式 `quota|expiresInDays|IP`；范围 [types.ts](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/types.ts>)、[client.ts](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts>)；结果：create低层已有quota/expiry，facade调用280未传；公开模型/API限制未接线。

**历史断言**：
- [verified-regressions.stdout.txt:26–29](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L26-L29>)：限制关闭与分组隔离历史fixture通过。只证明这些既有合成fixture/注入transport断言历史通过，不等于生产端到端验收。
  - [native-control.test.ts:73–74](<D:/dev/copypaste/anygrok/apps/api/src/native-control.test.ts#L73-L74>)：所谓budget测试实际构造非空IP拒绝；没有expiry/quota生效并发覆盖。
  - [client.test.ts:44–45](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.test.ts#L44-L45>)：supplier market拒绝、未验证group拒绝。

**未决**：FR只要求实际支持且经批准子集；未开放IP/预算本身不构成安全缺陷。本判定不强迫开放未验证能力。

### FR-CONS-005 — API 接入、调用生命周期与错误说明：partial

**规格**：[01-functional-requirements.md:124](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L124>)：“接入文档展示实际 API Base URL、认证方式、可用模型、非流和 SSE 示例；客户调用经过内核鉴权/调度，返回请求引用与结果；确认用量后执行一次扣费，平台读取证据展示”。

**实现/调用证据**：
- [Caddyfile.production.example:17–43](<D:/dev/copypaste/anygrok/deploy/Caddyfile.production.example#L17-L43>)：api host所有native路由默认404，唯一responses代理示例整段注释。
- [main.tsx:33–34](<D:/dev/copypaste/anygrok/apps/site/src/main.tsx#L33-L34>)：指南只读目录可用；模型样例在approved openai后才展示，非流chat示例，非真实已发布URL/SSE。
- [personal.ts:8–9](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L8-L9>)：native没有approved目录。
- [native-control.ts:208–215](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L208-L215>)：usage仅候选held，不创建journal，保持不二扣。
- [http.ts:8–13](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts#L8-L13>)：adapter仅控制面固定白名单，不是数据面转发器。

| 缺口 | 优先级/类别 | 条件与影响 | 建议修复 | 验收 |
|---|---|---|---|---|
| CONS005-DATAPLANE 正式模型及SSE数据面未交付 | P0 / wiring_missing | 所有模型路由注释，运行示例Caddy配置对模型一律404；不能把有curl片段或native底层能力视为可接入 | 审批后交付准确method/path白名单、认证、超时/flush/no-retry及已发布Base URL；未审核仍拒绝 | 经边缘真实非流/SSE路径、无合格供给、取消/断流/重试都有请求状态和计费解释；管理面不暴露 |
| CONS005-EXAMPLES 实际协议/错误/重试与SSE文档未完整提供 | P1 / code_missing | 只有占位chat非流示例且Caddy参考为responses，两者未由同一批准契约生成；不宜称已兼容 | 从获批目录与路由契约生成真实URL和非流/SSE/错误/重试说明 | 每个公开示例对应实际已验收路径，未知端点不展示 |
| CONS005-APPROVAL 真实模型/许可/分组隔离及协议尚无批准证据 | P0 / external_approval | 源事实不能证明当前部署合法合格或全部错误行为有效 | 取得合法来源/许可与DEC对应批准及部署验证，不擅自解除门禁 | 批准材料绑定native版本/配置/公开路由/供给与模型范围 |
| CONS005-LIFECYCLE 断流/取消/尝试及可信逐笔扣费覆盖不足 | P0 / native_limitation | HTTP usage不等于原子扣费receipt，完整失败attempt不由该profile提供 | 保留pending/held并明确范围；如需求坚持完整逐笔证据需另行批准可验证方案或收窄 | 不将失败/0日志解释免费，不自动跨账号接流，不BFF二扣 |

**搜索与入口范围**：
- 模式 `approved_model|reverse_proxy|respond`；范围 [Caddyfile.production.example](<D:/dev/copypaste/anygrok/deploy/Caddyfile.production.example>)；结果：17-43所有模型proxy注释，active handle404；已读完整Caddy文件。
- 模式 `SSE|responses|chat/completions|curl`；范围 [main.tsx](<D:/dev/copypaste/anygrok/apps/site/src/main.tsx>)、[app.ts](<D:/dev/copypaste/anygrok/apps/api/src/app.ts>)、[http.ts](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts>)；结果：site33-34仅条件占位chat示例；app路由仅控制面；adapter白名单无模型数据面，未声称上游代码不存在。

**历史断言**：
- [verified-regressions.stdout.txt:24–29](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L29>)：历史支持不二扣与白名单fixture，并未真实模型调用。只证明这些既有合成fixture/注入transport断言历史通过，不等于生产端到端验收。
  - [domain.test.ts:85–86](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L85-L86>)：候选usage不二扣且不释放收益。
  - [native-control.test.ts:81–82](<D:/dev/copypaste/anygrok/apps/api/src/native-control.test.ts#L81-L82>)：来源日志去重held，无journal。
- [report.json:1–3](<D:/dev/copypaste/anygrok/docs/delivery/browser/report.json#L1-L3>)：历史browser明确no real funds or upstream resources。不证明非流或SSE通过。

**未决**：本轮未检查运行Caddy实例，不推断部署端口/实际联网可达；结论针对交付源码/模板。

### FR-CONS-006 — 本人调用日志、详情与扣费凭证：partial

**规格**：[01-functional-requirements.md:134](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L134>)：“按时间、Key 别名、模型、调用/计费状态筛选分页；详情展示请求引用、时间/时区、请求与实际模型（适用时）、输入/输出/缓存计量、计量来源/可信度、费用/规则版本、耗时与必要失败类别”。

**实现/调用证据**：
- [operation-types.generated.ts:33–34](<D:/dev/copypaste/anygrok/packages/contracts/src/operation-types.generated.ts#L33-L34>)：usage query只含cursor/limit/window；无Key/model/state过滤。
- [native-control.ts:176–215](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L176-L215>)：按需HTTP usage分页摄取与row hash去重，owner过滤；model_id/request_ref/version为null，缓存计量null。
- [schemas.ts:19–20](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/schemas.ts#L19-L20>)：native model与requestId可读，但facade未作安全平台映射。
- [consumer.tsx:75–82](<D:/dev/copypaste/anygrok/apps/console/src/consumer.tsx#L75-L82>)：仅当前页model/state本地过滤，无Key/日期/时区/翻页控件，详情取当前页内存行。
- [main.ts:16–29](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L16-L29>)：worker只有demo tick，无native定期轮询。
- [app.ts:89–90](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L89-L90>)：internal摄取在API默认503。

| 缺口 | 优先级/类别 | 条件与影响 | 建议修复 | 验收 |
|---|---|---|---|---|
| CONS006-FILTER-DETAIL 服务端筛选与完整详情缺失 | P0 / code_missing | 客户端只滤首个API页；native模型/请求引用被丢为null，缺缓存、耗时、失败类、价格/扣费凭证映射；无法按原引用完整争议 | 增批准的owner-scoped过滤/独立详情及native模型→平台模型/请求引用安全映射；未知字段明确说明 | 跨页按时间/Key别名/model/执行和计费状态可复现，A不得看B；金额关联原证据而非当前价重算 |
| CONS006-CURSOR 分页默认窗口漂移且UI误读分页字段 | P1 / code_missing | 未显式window时每次now重算start/end，第二次用原cursor会scope不匹配422；UI读取d.next_cursor而响应在d.page.next_cursor，且没有下一页动作 | 冻结查询窗口/快照并绑定游标，UI保存同查询参数且正确读取page.next_cursor | 两次不同时间请求同一默认查询cursor可继续；超过一页数据可读且不冒充完整 |
| CONS006-POLLER 持久周期摄取/成熟窗复扫未接入 | P0 / wiring_missing | 仅用户GET listUsage抓一页；worker无ScanRun/重叠窗/成熟日复扫/迟到清理缺口记录，摘要/历史取决于曾翻页 | 实现有界持久轮询、去重冲突、水位与迟到/清理coverage；不宣称日志完整 | worker重启/迟到/源offset漂移可补拉，缺口不变成完整，重复不生新扣费 |
| CONS006-RECEIPT 无法实现已确认消费凭证全部口径 | P0 / native_limitation | 当前profile日志best-effort，facade诚实debit_receipt=null/financial_posted=false，但P0本人财务凭证尚未完成 | 维持不二扣与held，另获批可证明的逐笔receipt来源/方案或正式收窄承诺 | 对每条需确认记录能证明映射与receipt，缺证据独立标billing_pending且不能当免费 |
| CONS006-COVERAGE-UI 覆盖水位展示字段未与DTO对齐 | P1 / wiring_missing | UI取coverage.status/watermark，但wire是as_of/source_watermark/gaps，无法呈现真实水位/窗口/缺口 | 按Coverage schema渲染as_of、source_watermark、窗口及gap列表 | partial/缺口/未知在日志与详情明显可见，刷新不会制造新鲜完整错觉 |

**搜索与入口范围**：
- 模式 `ScanRun|scan_run|listUsagePage|source_watermark|poll`；范围 [src](<D:/dev/copypaste/anygrok/apps/worker/src>)；结果：grep无结果；已读main.ts1-37及native-runner140-266：启动入口无native usage任务。
- 模式 `listUsage|getUsageSummary`；范围 [supply.ts](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts>)；结果：93-100仅本人本地全量列表/汇总，无window过滤。
- 模式 `query`；范围 [operation-types.generated.ts](<D:/dev/copypaste/anygrok/packages/contracts/src/operation-types.generated.ts>)；结果：33-34仅cursor/limit/window范围；非完整过滤契约。

**历史断言**：
- [verified-regressions.stdout.txt:24–33](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L33>)：来源去重/隐私fixture历史通过，未验证完整日志链。只证明这些既有合成fixture/注入transport断言历史通过，不等于生产端到端验收。
  - [native-control.test.ts:49](<D:/dev/copypaste/anygrok/apps/api/src/native-control.test.ts#L49>)：fixture有native model/requestId。
  - [native-control.test.ts:81–82](<D:/dev/copypaste/anygrok/apps/api/src/native-control.test.ts#L81-L82>)：验证raw fee私有、持有、不重复摄取，无完整详情/分页窗口验收。

**未决**：日志保留/法律保留策略与真实源清理未查证，不能保证财务凭证保留；未把target缺日志宣称为上游完全不存在attempt。

### FR-CONS-007 — 用量聚合、筛选与受控导出：contradicted

**规格**：[01-functional-requirements.md:144](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L144>)：“按明确时间范围/时区查看本人模型、Key、成功/失败与已确认金额聚合；展示未知/待核实数量、摄取水位和数据更新时间；在批准范围生成异步导出并查看任务状态，从受控入口下载”。

**实现/调用证据**：
- [supply.ts:97–100](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L97-L100>)：summary忽略query窗口，对本地全部行相加，null cost以0参与，始终demoMoney币种。
- [native-control.ts:120–122](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L120-L122>)：native facade不处理summary/export，回落领域。
- [ops.ts:232–244](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L232-L244>)：导出创建保存window但不保存model_ids/state_filter，未校验有界跨度。
- [worker.ts:285–293](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L285-L293>)：只按owner取全部usage，忽略window/filter/format；JSON.stringify数组。
- [personal.ts:86–95](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L86-L95>)：状态/下载按owner和audience、ready/expiry检查，但content一律text/csv。
- [main.ts:16–29](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L16-L29>)：native无导出执行入口。
- [openapi.generated.ts:11401–11457](<D:/dev/copypaste/anygrok/packages/contracts/src/openapi.generated.ts#L11401-L11457>)：要求csv或jsonl、半开范围、过滤与公式防护。
- [consumer.tsx:72–82](<D:/dev/copypaste/anygrok/apps/console/src/consumer.tsx#L72-L82>)：分析只复用当前页日志+summary，无导出任务/下载交互。

| 缺口 | 优先级/类别 | 条件与影响 | 建议修复 | 验收 |
|---|---|---|---|---|
| CONS007-SUMMARY native摘要可把未知金额变0并贴演示币种 | P0 / code_missing | 条件：native listUsage已持久化至少一行且money未批准时source_cost=null；summary rows.length>0仍demoMoney(sum 0)，输出显式0。money批准则真实金额合计仍换成DEMO_IDS。任意window均被忽略；没有财务实际扣款由此发生 | 按同范围/时区/水位/币种聚合；未知行独立计数，不以0抵充，原币种/scale版本保持；禁止native回落demoMoney | 两币种、null+known、全null、不同窗口反例均正确；总额可由同水位明细重建，unknown不可造0 |
| CONS007-EXPORT-FORMAT 已接受csv/jsonl实际生成JSON数组且标CSV | P1 / code_missing | 条件：demo导出完成后，无论format=csv/jsonl均JSON.stringify数组，下载Content-Type=text/csv；并非合规CSV或逐行JSONL | 实现明确列白名单CSV/JSONL各自编码、正确content-type/disposition与文本公式安全 | 解析CSV/JSONL均成功；=,+,-,@及制表/换行前导文本不成公式；格式与请求一致 |
| CONS007-EXPORT-SCOPE 导出范围/过滤声明与文件不一致 | P1 / code_missing | 任务coverage写入请求window，但worker取该owner全部usage，model/state也未冻结，能导出本人范围外数据；未证明跨用户泄漏，不作可利用性结论 | 冻结筛选、时区、水位/快照并在worker应用；限制范围/条数/大小，文件附范围/不完整标记 | 同owner窗外/其他model/state记录不入文件；文件条数/范围与任务一致，过大范围明确拒绝/分段 |
| CONS007-NATIVE-WORKER-UI native导出仅受理无执行器，控制台无任务/下载入口 | P1 / wiring_missing | API可创建queued任务，但worker native不处理，不能靠填runtime配置完成导出；UI也无create/status/download流程 | 实现授权受控导出worker与任务UI、过期重建、同owner再次下载；不能拿合成任务当生产完成 | native fixture下导出从queued到ready/failed可跟踪；退出/禁权后未完成任务不再泄结果 |
| CONS007-AUTHZ-TEST 导出生命周期授权及公式防护尚未有历史验收 | P1 / verification_missing | 已读路径owner/audience和账户active检查存在，未发现匿名下载；但没有创建/状态/下载/重下跨主体及权限撤销后任务停止测试 | 补授权矩阵/禁权任务/过期/范围/格式与公式反例，不仅测schema | A不能读B任务及文件，账号/角色撤销即时阻断，过期可按原规则重建 |

**搜索与入口范围**：
- 模式 `createUsageExport|export|csv`；范围 [ops.ts](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts>)、[worker.ts](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts>)、[personal.ts](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts>)；结果：创建232-244→worker285-293→download91-95完整路径已读；無CSV编码/公式清洗，现为JSON数组。
- 模式 `usage-exports|/exports/|jsonl|download`；范围 [consumer.tsx](<D:/dev/copypaste/anygrok/apps/console/src/consumer.tsx>)、[finance.tsx](<D:/dev/copypaste/anygrok/apps/console/src/finance.tsx>)、[api.ts](<D:/dev/copypaste/anygrok/apps/console/src/api.ts>)；结果：已读完整三个文件，无消费导出UI和下载分支；api.ts55统一response.json不能下载真正CSV。
- 模式 `ScanRun|listUsagePage|poll`；范围 [src](<D:/dev/copypaste/anygrok/apps/worker/src>)；结果：无轮询/导出native消费执行器；main19仅demo tick。

**历史断言**：
- [verified-regressions.stdout.txt:24–33](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L33>)：历史领域/native/UI/runner通过并不覆盖以下反例。只证明这些既有合成fixture/注入transport断言历史通过，不等于生产端到端验收。
  - [domain.test.ts:77–85](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L77-L85>)：相关断言只Key一次交付及来源持有；文件已全文读，未见summary/window/export格式/下载安全测试。
  - [native-control.test.ts:81](<D:/dev/copypaste/anygrok/apps/api/src/native-control.test.ts#L81>)：只验证来源摄取held与去重，未断言summary。

**未决**：当前返回JSON数组而非真正表格，不能从缺CSV转义直接推出当前已存在公式执行攻击；问题是格式/验收承诺不符。

### FR-CONS-008 — 充值入口、订单状态与财务服务入口：partial

**规格**：[01-functional-requirements.md:153](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L153>)：“展示可选充值方案或允许金额、明确币种/入额度/费用等服务端确认信息；用户确认后创建唯一订单，跳转受控托管支付；返回后查订单服务端状态；支付确认但加额度未确认时显示“额度到账中””。

**实现/调用证据**：
- [commerce.ts:13–29](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts#L13-L29>)：createQuote仅demo，固定DEMO金额/零费用/同额credit非正式规则。
- [commerce.ts:45–74](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts#L45-L74>)：订单c.demo；quote唯一链接及本人order读取存在，checkout_url=null。
- [commerce.ts:218–240](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts#L218-L240>)：合成确认付款与credit分轴，永久业务唯一并保留原单。
- [app.ts:72–74](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L72-L74>)：demo-confirm独立门禁，非真实provider回调。
- [app.ts:89–90](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L89-L90>)：webhook入口未配置一律503。
- [finance.tsx:26–51](<D:/dev/copypaste/anygrok/apps/console/src/finance.tsx#L26-L51>)：native报价按钮恒禁；按服务端快照显示，原单轮询/退款为demo，无托管跳转链。
- [native-control.ts:51](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L51>)：原生facade明确不提供真实payment/quote/financial posting。

| 缺口 | 优先级/类别 | 条件与影响 | 建议修复 | 验收 |
|---|---|---|---|---|
| CONS008-PAYMENT-CHAIN 生产报价/托管支付/原生入额未接通 | P0 / wiring_missing | 不是只缺渠道配置：domain createQuote/createPaymentOrder/requestRefund要求demo；订单checkout_url恒null，API webhook503，worker native不执行 | 实现获批支付provider、正式政策quote与托管URL、回调持久验证、single-dispatch credit及原单只读恢复 | 正式sandbox端到端报价→托管→回调→credit确认，回跳success不能入额，重复通知不重建/加额 |
| CONS008-CONFIG 正式金额/币种/费用/地区方案未从批准规则服务读取 | P0 / code_missing | 现有金额例仅demo同额/零费用，不能代表业务真实兑换政策；native money节点只用于余额观测，不给quote接线 | 读取不可变批准资金政策、限额、地区/渠道/商户与入额换算快照，不硬编码默认真实值 | 变更规则后新报价正确、旧订单保持原币/入额/费用；无政策/未ready不生成支付入口 |
| CONS008-UI native充值及退款UI被demo硬条件锁死 | P0 / wiring_missing | 即使后端provider将来可配置，当前s.demo固定条件和demoStepUp仍使真实UI不可用 | 按已批准动作/状态接真实step-up，展示取消/失败/过期/未知/回调延迟分轴及正确退款/工单链接 | native批准后能受控支付/查原单/发退款工单；回执丢失保留引用，不重复支付 |
| CONS008-APPROVAL 渠道/资金政策与原生入额契约缺外部批准及目标证据 | P0 / external_approval | 历史演示不能证明正式商户、地区/币种或原生幂等结果查询可用 | 由人类批准DEC资金规则/渠道与目标native证据，未知入额保持hold | 授权sandbox与故障矩阵证据绑定版本，支付已确认但credit未知不标可用 |

**搜索与入口范围**：
- 模式 `createQuote|createPaymentOrder|checkout_url|requestRefund`；范围 [commerce.ts](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts>)；结果：14/46/131均c.demo；59 checkout_url=null。
- 模式 `FinancialQuote|configured|demoStepUp`；范围 [finance.tsx](<D:/dev/copypaste/anygrok/apps/console/src/finance.tsx>)、[api.ts](<D:/dev/copypaste/anygrok/apps/console/src/api.ts>)；结果：26依赖s.demo；api137只接demoStepUp。
- 模式 `webhook|tick`；范围 [app.ts](<D:/dev/copypaste/anygrok/apps/api/src/app.ts>)、[main.ts](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts>)；结果：89-90外部未配503；native worker19无处理。

**历史断言**：
- [verified-regressions.stdout.txt:22–32](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22-L32>)：历史合成财务状态与API安全通过。只证明这些既有合成fixture/注入transport断言历史通过，不等于生产端到端验收。
  - [domain.test.ts:68–73](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L68-L73>)：quote不动款、receipt/credit分轴、重复确认、unknown不重发、过期quote拒绝。
  - [api.test.ts:34](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts#L34>)：无provider webhook503。
- [report.json:1–19](<D:/dev/copypaste/anygrok/docs/delivery/browser/report.json#L1-L19>)：演示UI报价接受/确认付款/额度履约的历史路径。不是真钱、不连接正式渠道、未验证native credit。

**未决**：详细金融20FR由其他独占复核者负责，本条只核消费入口和其调用路径，未替代财务账本全面复核。

## notChecked（不可将本报告扩称全仓库100%复核）

- FR-ID/FR-SUP/FR-OPS及详细金融/AC独占分工不在本报告判定范围
- 真实native服务/源码执行、实际API/SSE/Caddy/Linux行为与缓存传播；本轮禁止联网和运行
- 业务PostgreSQL/Redis/渠道目标环境集成与生产性能、真实权限网关
- 运行时secret及部署私有配置、.runtime内容完全未读
- 真实模型/价格/商业许可审批材料及法律/合同财务保留策略
- 未做完整安全漏洞审计或对目标内核每个分支穷尽；native事实仅据仓内锁定commit静态摘录/审计。

## 结论使用边界

- 历史Vitest357pass1skip和API42pass提供合成边界回归，不是8FR生产验收；数据库真实集成被skip。
- 技术规格中的高级Key限制以批准/验证子集为前提；关闭这些未证能力是安全正确行为，功能覆盖结论仍partial。
- Caddy审阅针对交付模板；没有检查/改变当前运行服务，不能推断公网实际暴露。

配套结构化记录：[review-consume.json](<D:/dev/copypaste/anygrok/docs/review/2026-12-02/review-consume.json>)。
