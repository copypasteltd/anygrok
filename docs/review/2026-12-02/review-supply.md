# 供给需求符合性独立复核（review-supply）

**不是100%满足：FR-SUP-001～010全部partial，0项可判完全实现。** 已有demo领域、白名单、step-up/If-Match/幂等和mock原语，不能替代真实OAuth、身份绑定、official-only迁组、paid保护、暂停撤销和实际盈利来源。真实关闭是正确fail-closed，不算功能完成。

## 方法与限制

仅只读源码/已有历史测试。未安装、未运行target测试/build/服务/browser，未联网、未读runtime真实secret、未用Docker/WSL。仅写本报告与 [review-supply.json](<D:/dev/copypaste/anygrok/docs/review/2026-12-02/review-supply.json>)。先读指定功能/技术规范，再沿调用链核验；SDK独立复核，不声称官方slash checker执行。

## 全部10FR矩阵

|编号|ID|需求|判定|完全满足|缺口|
|---|---|---|---|---|---|
|1|FR-SUP-001|供给申请、资格与协议同意|partial|否|SUP-001-A 真实申请资格与协议接线未实现（wiring_missing）<br>SUP-001-B 重复申请只同key幂等（code_missing）<br>SUP-001-C 商业、地区、隐私及协议批准未核验（external_approval）|
|2|FR-SUP-002|生成独立Grok授权会话与链接|partial|否|SUP-002-A 正式OAuth业务链未接线（wiring_missing）<br>SUP-002-B TTL过期后原申请不能重新授权（code_missing）<br>SUP-002-C 正式client/scope/redirect资格未验（external_approval）|
|3|FR-SUP-003|授权结果校验、身份去重与绑定|partial|否|SUP-003-A 稳定经济身份跨owner去重缺失（code_missing）<br>SUP-003-B exchange到隔离映射saga未接线（wiring_missing）<br>SUP-003-C ungrouped/quarantine全路径未实证（verification_missing）|
|4|FR-SUP-004|资源列表、生命周期与健康/容量快照|partial|否|SUP-004-A 实际健康权益容量刷新缺接线（wiring_missing）<br>SUP-004-B 查询时间冒充容量观测时间且元数据不足（code_missing）<br>SUP-004-C 精准剩余与外部自用观察未确证（native_limitation）|
|5|FR-SUP-005|权益审核、明确激活与调度资格|partial|否|SUP-005-A 真实probe/审核/激活确认未接线（wiring_missing）<br>SUP-005-B official-only旧Key及关联主体stop/drain迁组缺失（code_missing）<br>SUP-005-C 商业隐私paid许可未核验（external_approval）|
|6|FR-SUP-006|分享范围、并发/用量限制与现金保护|partial|否|SUP-006-A 分享限制无执行层接线（wiring_missing）<br>SUP-006-B 窗口批准与策略版本处理不足（code_missing）<br>SUP-006-C paid硬边界与精细自用预留未证（native_limitation）|
|7|FR-SUP-007|暂停分享、恢复与操作进度|partial|否|SUP-007-A 真实暂停/恢复传播与drain缺接线（wiring_missing）<br>SUP-007-B 不同key重复暂停及恢复条件不足（code_missing）<br>SUP-007-C 真实缓存与在途界限未验（verification_missing）|
|8|FR-SUP-008|撤销、解绑、重新授权与历史归属|partial|否|SUP-008-A 停止不等于撤权/凭证销毁（wiring_missing）<br>SUP-008-B 同主体重授权和旧epoch迟到缺失（code_missing）<br>SUP-008-C 秘密TTL清理与删除保留语义未验（verification_missing）|
|9|FR-SUP-009|本人资源用量、匿名请求记录与争议引用|partial|否|SUP-009-A 真实供给归因摄取链缺失（wiring_missing）<br>SUP-009-B 过滤与贡献明细信息不足（code_missing）<br>SUP-009-C 完整attempt/扣费证据不可由usage推断（native_limitation）|
|10|FR-SUP-010|收益概览、周结记录与提现进度入口|partial|否|SUP-010-A 真实盈利来源与资金服务未接线（wiring_missing）<br>SUP-010-B 未发布预览误标已释放/未知hold置0（code_missing）<br>SUP-010-C 币种分润等待期及渠道资格未核验（external_approval）|

## 分项证据、修复和验收

### FR-SUP-001 供给申请、资格与协议同意

- **需求** [01-functional-requirements.md:165](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L165>)：“按要求提供必要资格资料并明确同意版本；创建申请后展示待补充/待审核/可继续授权的服务端状态。”
- **代码** [supply.ts:10–23](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L10-L23>)：仅demo，核对DEMO_IDS地区/产品/协议摘要；每次新申请且直接approved_to_authorize，留服务端同意时间。
- **代码** [engine.ts:54–66](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L54-L66>)：同一幂等key回原结果；不同key未按申请业务唯一键去重。
- **代码** [supply.tsx:10](<D:/dev/copypaste/anygrok/apps/console/src/supply.tsx#L10>)：说明/非预勾同意/版本引用存在；真实入口禁用。
- **代码** [personal.ts:52](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L52>)：本人历史同意分页存在。
- **历史测试** [domain.test.ts:33–35](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L33-L35>)：合成申请fixture；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。

|缺口|优先级/类型|影响|修复|验收|
|---|---|---|---|---|
|SUP-001-A 真实申请资格与协议接线未实现|P0 / wiring_missing|native所有供给写拒绝，不能只称等待批准。|接获批地区/资格/协议全文版本和资金规则。|缺同意/不支持地区拒绝，返回真实待补充/待审状态，历史文本可查。|
|SUP-001-B 重复申请只同key幂等|P1 / code_missing|同用户同产品换key仍新增申请，可进入多个演示授权；未证明真实重复奖励。|建立本人/范围/周期唯一申请键并查回进度。|不同key同业务申请返回原引用且不重复入池。|
|SUP-001-C 商业、地区、隐私及协议批准未核验|P0 / external_approval|真实池前置不能由demo通过替代。|取得有范围/版本/有效期的正式证据。|许可有效且绑定当前配置，失效关闭入口。|

**搜索**（有界范围，不声称全仓库穷尽）：
- `createSupplyApplication|consent`；[supply.ts](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts>)；实读仅DEMO_IDS及摘要/时间，无正式资格状态机。

**未知**：未读真实许可/runtime配置，缺证据不推定用户绝无许可。

### FR-SUP-002 生成独立Grok授权会话与链接

- **需求** [01-functional-requirements.md:175](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L175>)：“内部 Adapter 请求 Sub2API 生成授权链接；前端展示官方目标域、授权目的、过期/有效状态以及打开/复制授权链接动作。”
- **代码** [supply.ts:24–40](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L24-L40>)：仅生成simulation.invalid URL，固定callback；本人一次性会话，完成仅demo-code。
- **代码** [client.ts:248–268](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L248-L268>)：有auth-url/exchange底层HTTP原语和origin/redirect保护。
- **代码** [native-runtime.ts:10–47](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L10-L47>)：policy不含grok/quarantine且client构造未传；不是已接通正式OAuth。
- **代码** [native-control.ts:119–122](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L119-L122>)：live facade仅balance/keys/consumer usage。
- **代码** [supply.tsx:11–13](<D:/dev/copypaste/anygrok/apps/console/src/supply.tsx#L11-L13>)：demo组件state保存引用；明确不打开真实授权页。
- **历史测试** [client.test.ts:48–50](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.test.ts#L48-L50>)：mock交换和隔离前置；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。

|缺口|优先级/类型|影响|修复|验收|
|---|---|---|---|---|
|SUP-002-A 正式OAuth业务链未接线|P0 / wiring_missing|原语存在不等于用户能真实授权；刷新后原向导引用恢复未接。|接正式配置、平台owner/application与native session映射、恢复引用及UI。|正式本人链接、非法redirect/scope拒绝，刷新恢复原会话，未知不重复建会话。|
|SUP-002-B TTL过期后原申请不能重新授权|P1 / code_missing|awaiting超过expires_at后complete拒绝；begin按state检查仍AUTHORIZATION_ALREADY_EXISTS；无过期转态路径。当前demo可达。|按权威时间原子expired旧会话，允许新会话并冻结旧code。|fake clock过期后可新建，旧code不可消费，并发只一新会话。|
|SUP-002-C 正式client/scope/redirect资格未验|P0 / external_approval|native默认client不能冒充SaaS获准身份。|取得正式注册/许可及协议测试。|批准范围与当前服务配置一致。|

**搜索**（有界范围，不声称全仓库穷尽）：
- `supplyAuthorizations|expired`；[src](<D:/dev/copypaste/anygrok/packages/domain/src>)；仅supply.ts:29/31/35/39和worker:154-159；无时间驱动expired转态。
- `generateGrokAuthUrl|resolver`；[src](<D:/dev/copypaste/anygrok/apps/api/src>)、[src](<D:/dev/copypaste/anygrok/apps/worker/src>)；无供给API调用；runner unsupported，main无native装配。

**未知**：正式PKCE/native session共享及过期机制未实测。

### FR-SUP-003 授权结果校验、身份去重与绑定

- **需求** [01-functional-requirements.md:185](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L185>)：“核验实际上游稳定身份和权益；创建本地资源及不可调度内核 account 映射，进入验证/审核。”
- **代码** [supply.ts:36–45](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L36-L45>)：demo owner/state/code/callback/TTL校验及单次转exchanging。
- **代码** [worker.ts:153–164](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L153-L164>)：直接合成resource，无native映射。
- **代码** [supply.ts:148](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L148>)：未存上游稳定身份或凭证映射。
- **代码** [client.ts:278–323](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L278-L323>)：subject/team可选；credentialRef按operation生成；claim仅防同handle重建；account native创建仍schedulable=true。
- **代码** [native-runner.ts:183–209](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L183-L209>)：supply_authorize不支持，无生产resolver。
- **历史测试** [domain.test.ts:81–84](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L81-L84>)：demo待审和epoch拒绝；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。
- **历史测试** [client.test.ts:49–53](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.test.ts#L49-L53>)：mock同credentialRef并发与unknown保护；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。

|缺口|优先级/类型|影响|修复|验收|
|---|---|---|---|---|
|SUP-003-A 稳定经济身份跨owner去重缺失|P0 / code_missing|不同授权产生不同credentialRef时无法识别同subject/team/product；不宣称当前已发生重复真实分润。|强制可信稳定主体并唯一约束，异主冲突单独审核。|A/B同上游身份只一资源，无subject拒绝，不按邮箱认领。|
|SUP-003-B exchange到隔离映射saga未接线|P0 / wiring_missing|无逐阶段建号/停调度/回读/持久映射及未知恢复。|实现single-dispatch分阶段意图、短期加密秘密、binding marker查询和能力verifier。|任意点丢回执不重交换/重建，unknown保持barrier，确认后才待审。|
|SUP-003-C ungrouped/quarantine全路径未实证|P0 / verification_missing|config布尔assert不是原生数据面不可达证明。|固定版本测试全部model/alias/fallback/缓存/创建窗口。|延迟BindGroups时生产Key仍选不到ungrouped/quarantine，缺证据不创建。|

**搜索**（有界范围，不声称全仓库穷尽）：
- `upstream_subject|provider_subject|credential_ref|rebind`；[src](<D:/dev/copypaste/anygrok/packages/domain/src>)；未见资源稳定主体唯一映射；state.identities是登录，不是供给资源。
- `grokClaims|createQuarantinedAccount`；[client.ts](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts>)；读296-309只credential handle claim，不是subject去重。

**未知**：真实身份和权益响应未取得；可选sub不能当权威核验完成。

### FR-SUP-004 资源列表、生命周期与健康/容量快照

- **需求** [01-functional-requirements.md:195](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L195>)：“列出资源别名、脱敏身份、审核/授权/调度状态、允许能力、最近使用、授权/探测更新时间及必要原因。”
- **代码** [supply.ts:47–53](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L47-L53>)：本人scope和多轴状态；capacity unknown/null但observed_at每次为c.now，无probe。
- **代码** [public-fields.ts:461–480](<D:/dev/copypaste/anygrok/packages/domain/src/public-fields.ts#L461-L480>)：不泄team/token；也没有alias/脱敏身份/lastUsed。
- **代码** [supply.ts:148](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L148>)：合成health healthy、paid verified、native_sync observed为固定值。
- **代码** [supply.tsx:16–21](<D:/dev/copypaste/anygrok/apps/console/src/supply.tsx#L16-L21>)：页面分轴，本地状态刷新，不是native观察。
- **历史测试** [domain.test.ts:81–84](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L81-L84>)：仅demo资源状态；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。

|缺口|优先级/类型|影响|修复|验收|
|---|---|---|---|---|
|SUP-004-A 实际健康权益容量刷新缺接线|P1 / wiring_missing|不能观察429/耗尽/reauth/上游自用变化。|接权威观察/状态映射并保留旧值与stale。|失败不抹历史时间、不自动active，各原因分轴准确。|
|SUP-004-B 查询时间冒充容量观测时间且元数据不足|P1 / code_missing|没有探测却每次显示当前observed_at；缺必要资源字段。|区分as_of/source_observed_at，补必要安全元数据。|无新观察时间不变，未知source时间null，别名/身份/最近使用可查。|
|SUP-004-C 精准剩余与外部自用观察未确证|P1 / native_limitation|不可编0/100或恢复时间。|保留未知与来源覆盖，无法取得则显式产品差异。|实际来源/单位/时间可追溯，不承诺未经证实容量。|

**搜索**（有界范围，不声称全仓库穷尽）：
- `capacity|readAccount|health`；[supply.ts](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts>)、[native-control.ts](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts>)、[main.ts](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts>)；仅unknown/合成state，live入口无供给刷新。

**未知**：原生精准剩余/权益字段未实测。

### FR-SUP-005 权益审核、明确激活与调度资格

- **需求** [01-functional-requirements.md:205](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L205>)：“审核实际权益、供给归属、分享规则和额外现金保护；用户确认将其资源用于约定分享范围后，批准开启调度并确认内核生效。”
- **代码** [ops.ts:11–25](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L11-L25>)：仅demo审核；noSelf/epoch检查，approve仅查合成paid状态及new_supply stop。
- **代码** [worker.ts:174–195](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L174-L195>)：模拟批准直接active/enabled，无probe/readback。
- **代码** [context.ts:14–23](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L14-L23>)：新supplier仅置本地consumer.official_only。
- **代码** [client.ts:326–343](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L326-L343>)：只有schedulable/user allowed-groups单原语，无全Key迁组编排。
- **代码** [main.ts:18–29](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L18-L29>)：main只demo tick。
- **历史测试** [domain.test.ts:81–83](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L81-L83>)：demo批准后enabled，不是权益证据；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。

|缺口|优先级/类型|影响|修复|验收|
|---|---|---|---|---|
|SUP-005-A 真实probe/审核/激活确认未接线|P0 / wiring_missing|合成paid verified不能证明现金/隐私保护。|装配运维来源probe、权益证据、本人确认与market绑定/enable/readback。|缺证据不激活，probe不作付费贡献，unknown保持pending。|
|SUP-005-B official-only旧Key及关联主体stop/drain迁组缺失|P0 / code_missing|本地flag不迁移旧market Key，不处理已识别关联主体；真实pool关闭，未证明可利用自成交。|持久barrier→原生停user/Key→drain→旧Key official及权限回读→激活。|旧market缓存与新Key竞争均拒market；无官方资源保持消费关闭。|
|SUP-005-C 商业隐私paid许可未核验|P0 / external_approval|许可前置与软件缺口不能混为一个等待批准项。|取得有效许可和独立hard-boundary/隐私实证。|按contract/config版本有效，失效执行层拒调。|

**搜索**（有界范围，不声称全仓库穷尽）：
- `official_only|related|barrier`；[src](<D:/dev/copypaste/anygrok/packages/domain/src>)；仅context:20/state:37本地flag，无供给关联主体迁组工作流。
- `configureUserGroups|setSchedulable`；[client.ts](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts>)、[native-runner.ts](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts>)；单原语未装配，没有完整停止/排空/全Key迁移。

**未知**：所有native调度分支生产行为未实测。

### FR-SUP-006 分享范围、并发/用量限制与现金保护

- **需求** [01-functional-requirements.md:215](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L215>)：“后端确认执行层生效，失败时旧规则继续作为已生效值；额外现金默认不允许使用。”
- **代码** [supply.ts:55–91](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L55-L91>)：demo策略需paused/blocked/epoch；校验演示profile并发1-10，window UUID直接存。
- **代码** [worker.ts:214–225](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L214-L225>)：合成换policy/new epoch即native_sync observed，无执行层调用。
- **代码** [concurrency.ts:13–26](<D:/dev/copypaste/anygrok/packages/domain/src/concurrency.ts#L13-L26>)：If-Match防旧revision覆盖。
- **代码** [supply.tsx:27](<D:/dev/copypaste/anygrok/apps/console/src/supply.tsx#L27>)：明确演示范围，不提供硬预留。
- **代码** [types.ts:232–255](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/types.ts#L232-L255>)：无policy/窗口/paid保护命令。
- **历史测试** [domain.test.ts:84](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L84>)：epoch mismatch；没有限制执行测试；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。

|缺口|优先级/类型|影响|修复|验收|
|---|---|---|---|---|
|SUP-006-A 分享限制无执行层接线|P0 / wiring_missing|保存并发/开关不改变真实调度。|只开放有真实执行契约的模型/并发/平台用量限制，pending/effective分开。|超限新调度拒绝；失败保旧规则；未确认不observed。|
|SUP-006-B 窗口批准与策略版本处理不足|P1 / code_missing|任意window_policy_version_id被拷贝；changes保留旧policy_version_id后替换policy。|不支持则拒非null窗口；变更生成新完整政策快照。|任意窗口UUID拒绝，新版本可追溯，旧页面412。|
|SUP-006-C paid硬边界与精细自用预留未证|P0 / native_limitation|滞后本地quota不能代替上游收费源隔离。|证明上游hard boundary，否则不接纳该资源，不承诺硬预留。|外部自用/并发/耗尽不消耗额外现金，证据不足继续off。|

**搜索**（有界范围，不声称全仓库穷尽）：
- `supply_policy|window_policy_version_id`；[supply.ts](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts>)、[worker.ts](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts>)；仅保存与epoch更新。
- `supply_policy|supply_resume`；[native-runner.ts](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts>)；183 unsupported，dispatch无实现。

**未知**：上游paid硬阻断能力是否可合法取得未实测。

### FR-SUP-007 暂停分享、恢复与操作进度

- **需求** [01-functional-requirements.md:225](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L225>)：“平台先阻止新调度、提交内核开关并查询传播结果；确认后显示 paused。用户申请恢复时重新检查授权、权益、资格、限制和风控，成功才 active。”
- **代码** [supply.ts:58–91](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L58-L91>)：demo请求状态/epoch/并发操作守卫。
- **代码** [worker.ts:197–205](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L197-L205>)：模拟pause即simulated_drained；resume只查生命周期/risk。
- **代码** [native-runner.ts:259–262](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L259-L262>)：pause只有setSchedulable(false)，resume无命令。
- **代码** [engine.ts:149–165](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L149-L165>)：native confirmed也保持manual_hold，安全但未完成业务。
- **代码** [supply.tsx:21–26](<D:/dev/copypaste/anygrok/apps/console/src/supply.tsx#L21-L26>)：操作UI/native禁用。
- **历史测试** [domain.test.ts:84](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L84>)：错误epoch拒绝；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。
- **历史测试** [native-runner.test.ts:38–45](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.test.ts#L38-L45>)：合成unknown/confirmed held不自动重发；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。

|缺口|优先级/类型|影响|修复|验收|
|---|---|---|---|---|
|SUP-007-A 真实暂停/恢复传播与drain缺接线|P0 / wiring_missing|不能证实停止新调度和追踪在途。|装配executor/resolver，持久barrier、readback、缓存上界和drain。|超时pending告警，重启查原操作，所有资格重验后恢复。|
|SUP-007-B 不同key重复暂停及恢复条件不足|P1 / code_missing|已paused换key仍新operation；policy sharing_enabled=false亦可恢复enabled。均为demo范围。|按资源目标状态幂等，恢复检查policy/token/paid全部资格轴。|重复暂停一份业务操作，false策略/reauth/suspended不可恢复。|
|SUP-007-C 真实缓存与在途界限未验|P0 / verification_missing|mock不能证明实际停止时间。|固定native版本故障场景形成传播和保守排空证据。|批准上限后无新分配，无法证明则maintenance而非假paused。|

**搜索**（有界范围，不声称全仓库穷尽）：
- `supply_pause|supply_resume|simulated_drained_at`；[worker.ts](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts>)、[native-runner.ts](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts>)、[main.ts](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts>)；只有demo状态与未装配单原语。

**未知**：全attempt缺失时真实排空需保守策略，本轮未验。

### FR-SUP-008 撤销、解绑、重新授权与历史归属

- **需求** [01-functional-requirements.md:234](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L234>)：“先停止新调度、确认缓存/在途规则，再撤销上游授权或安全删除对应凭证；需重授权时重新创建独立会话，重新验证同一资源归属，保留旧周期计量/收益。”
- **代码** [supply.ts:61–87](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L61-L87>)：demo撤销请求进入revoking，epoch/terminal守卫。
- **代码** [worker.ts:207–220](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L207-L220>)：模拟直接revoked；新epoch只用于policy，不是重授权。
- **代码** [native-runner.ts:259–262](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L259-L262>)：revoke只有setSchedulable(false)，非销毁credential。
- **代码** [types.ts:248–255](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/types.ts#L248-L255>)：无供给account删除/credential销毁/上游revoke接口。
- **代码** [client.ts:299–320](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L299-L320>)：交换秘密只成功建号时删除，过期仅拒用；353是全量clearSecrets。
- **代码** [supply.ts:137–141](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L137-L141>)：摄取只接受当前epoch/ownership，旧epoch迟到无历史核验入口。
- **历史测试** [domain.test.ts:84](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L84>)：只错误epoch；无真实销毁/同主体重绑；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。

|缺口|优先级/类型|影响|修复|验收|
|---|---|---|---|---|
|SUP-008-A 停止不等于撤权/凭证销毁|P0 / wiring_missing|当前关闭未假报官方撤销，但缺完整最终状态条件。|stop/readback/drain后删凭证/account或正式revoke；未知提示官方撤权和工单。|最终凭证不可再用；未知仍revoking/barrier，不声称官方已撤销。|
|SUP-008-B 同主体重授权和旧epoch迟到缺失|P0 / code_missing|新会话仅新合成resource；旧epoch摄取被当前epoch拒绝。|稳定主体归并credential版本，immutable区间归属，迟到核验/held。|不重建历史收益；异身份新审；迟到仍归原受益人。|
|SUP-008-C 秘密TTL清理与删除保留语义未验|P1 / verification_missing|过期内存秘密无主动清理；native删account对usage影响未知。|实现短期秘密清理，验证删除语义并归档必要证据。|异常/到期秘密清理；撤销不删财务，不承诺私人内容全删除。|

**搜索**（有界范围，不声称全仓库穷尽）：
- `rebind|reauthor|credential_ref|upstream_subject`；[src](<D:/dev/copypaste/anygrok/packages/domain/src>)；无供给归并流程。
- `revoke|delete|clearSecrets`；[client.ts](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts>)、[native-runner.ts](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts>)；key revoke/缓存清理存在，supply只有停调度，无credential销毁。

**未知**：正式revoke能力、usage删除语义与保留政策未实测。

### FR-SUP-009 本人资源用量、匿名请求记录与争议引用

- **需求** [01-functional-requirements.md:244](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L244>)：“按资源、时间、模型、贡献/计量状态查询归属范围内记录；区分最终服务、失败尝试和平台探测，不把每次尝试当完整销售额。”
- **代码** [supply.ts:102–104](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L102-L104>)：本人resource匿名投影，无买方ID/Prompt/IP，未做时间/模型/状态过滤。
- **代码** [public-fields.ts:482–491](<D:/dev/copypaste/anygrok/packages/domain/src/public-fields.ts#L482-L491>)：匿名DTO白名单不含禁止客户标识。
- **代码** [supply.ts:127–143](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L127-L143>)：event_id+digest去重，source held且不post；仅当前epoch。
- **代码** [app.ts:89–90](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L89-L90>)：service/webhook入口503，无真实摄取身份装配。
- **代码** [worker.ts:379–384](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L379-L384>)：仅demo seed来源观察和待核验收益。
- **代码** [supply.tsx:28](<D:/dev/copypaste/anygrok/apps/console/src/supply.tsx#L28>)：匿名UI，只有资源选择，无时间/模型控件。
- **历史测试** [domain.test.ts:85–86](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L85-L86>)：source held不二扣/不伪造应付；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。
- **历史测试** [api.test.ts:35](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts#L35>)：浏览器内部摄取503；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。

|缺口|优先级/类型|影响|修复|验收|
|---|---|---|---|---|
|SUP-009-A 真实供给归因摄取链缺失|P0 / wiring_missing|consumer usage读取不是供给资源贡献流水。|装配可信服务/轮询、资源历史epoch、事件去重及probe/cache识别。|A失败B成功正确归因或held；重复乱序不重复收益；禁止字段原API/导出无泄漏。|
|SUP-009-B 过滤与贡献明细信息不足|P1 / code_missing|仅resource过滤+分页，缺模型/alias/attempt区分。|实现安全时间/模型/状态过滤与匿名争议引用。|查询范围断言通过，双身份不能反查买方。|
|SUP-009-C 完整attempt/扣费证据不可由usage推断|P0 / native_limitation|真实净实付/失败消耗覆盖不足，继续held合理但非完整功能。|保留NG-004/005差异，获取可信证据或批准缩小承诺。|不从最终成功account编前次失败，不把probe/cache当盈利。|

**搜索**（有界范围，不声称全仓库穷尽）：
- `listSupplyUsage|ingestGatewayObservation|attempt_coverage`；[supply.ts](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts>)；resource-only投影与held摄取。
- `service|gateway-events`；[app.ts](<D:/dev/copypaste/anygrok/apps/api/src/app.ts>)、[api.test.ts](<D:/dev/copypaste/anygrok/tests/integration/api.test.ts>)；入口统一关闭。

**未知**：匿名引用关联强度/全部导出未专项攻击验证。

### FR-SUP-010 收益概览、周结记录与提现进度入口

- **需求** [01-functional-requirements.md:254](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L254>)：“分别查看预计、待结算、风险冻结、可提现、提现中及已出款状态；进入本人结算单/调整凭证与提现入口；规则页显示实际适用版本。”
- **代码** [supply.ts:106–125](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L106-L125>)：六bucket/本人scope有；固定DEMO_IDS币种、自动释放false。
- **代码** [settlement-view.ts:6–17](<D:/dev/copypaste/anygrok/packages/domain/src/settlement-view.ts#L6-L17>)：本人聚合隔离，但未发布也gross填available，held/adjustments固定0。
- **代码** [worker.ts:342–361](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L342-L361>)：eligible来源是显式demo seed及simulation_supply_cost，不是真实盈利。
- **代码** [commerce.ts:166–185](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts#L166-L185>)：demo提现从payable_available占款，quote不可重复消费。
- **代码** [finance.tsx:53–60](<D:/dev/copypaste/anygrok/apps/console/src/finance.tsx#L53-L60>)：六分区/结算/提现UI；未发布available仍标已释放金额。
- **历史测试** [domain.test.ts:85–91](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L85-L91>)：合成收益/结算/占款/unknown；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。
- **历史测试** [domain.test.ts:106–109](<D:/dev/copypaste/anygrok/packages/domain/src/domain.test.ts#L106-L109>)：本人结算聚合明细隔离；[verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)列该文件通过。本轮未跑，仅demo/mock。

|缺口|优先级/类型|影响|修复|验收|
|---|---|---|---|---|
|SUP-010-A 真实盈利来源与资金服务未接线|P0 / wiring_missing|可见收益为合成fixture，不是净实付与贡献闭环。|接合格贡献/净付/owner规则证据及资金权威投影/provider。|预计不available，真实来源可追溯，更正独立凭证，unknown原单不重付。|
|SUP-010-B 未发布预览误标已释放/未知hold置0|P1 / code_missing|eligible进入未发布preview，view.available=gross，UI已释放；提现账本仍守卫，非已证明可提取漏洞。|按权威资金位置投影，未知用null，不从gross推出released。|未发布preview无已释放额，hold未知不置0；已发布与账本一致。|
|SUP-010-C 币种分润等待期及渠道资格未核验|P0 / external_approval|演示币种不能充正式规则。|取得正式资金政策/渠道/KYC批准并开发provider。|前端规则/报价/延期原因来自权威当前版本。|

**搜索**（有界范围，不声称全仓库穷尽）：
- `seedSimulatedEarning|evidence_pending|eligible`；[worker.ts](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts>)；eligible仅合成seed，source保持待核验。
- `supplierSettlement|available`；[settlement-view.ts](<D:/dev/copypaste/anygrok/packages/domain/src/settlement-view.ts>)、[finance.tsx](<D:/dev/copypaste/anygrok/apps/console/src/finance.tsx>)；本人scope正确；未发布available与已释放标注不符。

**未知**：资金20FR+62AC专项由其他复核者覆盖，未重复审全部算法。

## 历史执行证据

- [verified-regressions.stdout.txt:24–41](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L24-L41>)：既有357PASS/1PG SKIP；domain58/adapter46/runner19等文件曾通过；本轮不重跑，不代表真实native。
- [verified-regressions.json:2–15](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.json#L2-L15>)：既有命令exitCode0。
- [final-api-regression.json:2–17](<D:/dev/copypaste/anygrok/docs/delivery/validation/final-api-regression.json#L2-L17>)：既有API命令exitCode0，本轮未执行。

这些是历史命令记录；不把test源码或357PASS充作本轮执行、正式许可或生产native验收。

## 具体缺陷与风险口径

- TTL过期原会话没有转expired，原申请无法重新发起（SUP-002-B）。
- 分享恢复忽略policy.sharing_enabled=false，重复暂停不同key新operation（SUP-007-B）。当前均demo范围，不夸大为真实绕过。
- 未发布preview被标“已释放金额”（SUP-010-B）。提现仍按账本available占款，未证明可提未释放资金；与资金专项合并时请去重。
- 旧epoch迟到摄取拒绝，不能完成重授权历史归属（SUP-008-B）。

## notChecked

- 真实OAuth、runtime、许可、secret（按约束不访问）
- 固定native生产全model/alias/fallback/ungrouped/缓存/inflight/paid与隐私实测
- 真实PG/Redis/队列/灾难恢复部署，仅阅读历史日志
- 资金20FR+62AC、payment/KYC全算法与渠道专项（其他分工）
- native vendor源码全量审计
- console视觉/响应式/a11y浏览器验证；长JSX行有工具显示截断，结论限于已读动作和状态路径
- 本子代理未执行第二独立反驳，lead可复核所列路径/条件

本报告仅覆盖上述10FR，不声称整个产品完成全量审计。
