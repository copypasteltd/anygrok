# 运营与运维需求独立符合性复核

复核者：review-ops；日期：2026-12-02。

**结论：不是100%满足；0 implemented、8 partial、2 contradicted。** fail-closed是安全正确的边界，不把demo、DTO、manual plan或关闭能力记作生产功能完成。

本轮仅静态读规范/业务源码/历史证据；未安装，未运行target测试/build/服务/browser，未联网、未读真实secret、未使用Docker/WSL。仅写此文与[review-ops.json](<D:/dev/copypaste/anygrok/docs/review/2026-12-02/review-ops.json>)。已加载符合性及上下文skill；lead使用SDK subagent等价分发本范围，没有官方slash checker运行或额外反驳代理。

## 全部分配ID编号表

| 序号 | ID | 标题 | 判定 | 完全满足 | 缺口 |
|---:|---|---|---|---|---|
| 1 | FR-OPS-001 | 运营入口、职责授权与最小数据访问 | contradicted | 否 | OPS001-LOGIN 真实运营登录未接通；OPS001-ROLE operator全通，专责角色被阻；OPS001-PROOF 审批与证据ID只校形状/非空；OPS001-TEST 缺逐职责及高风险拒绝审计验收 |
| 2 | FR-OPS-002 | 资格审核、风险暂停及受控解除 | partial | 否 | OPS002-NATIVE 审核暂停解除缺真实执行闭环；OPS002-REVIEW 证据版本原因与恢复条件不足；OPS002-POLICY 正式许可隐私及paid隔离待证明 |
| 3 | FR-OPS-003 | 用户工单、计费争议与申诉升级 | partial | 否 | OPS003-REF 本人凭证关联静默忽略；OPS003-FLOW 用户读回复与客服处理闭环不足；OPS003-SECRET 秘密粘贴没有服务端受控处理；OPS003-SLA 响应渠道时限与升级政策待批准 |
| 4 | FR-OPS-004 | 模型、价格、分润及业务规则版本管理 | partial | 否 | OPS004-SCHEMA 强类型工件和审批证据未加载验证；OPS004-ACTIVATE active标签没有运行配置效果；OPS004-UI 差异影响审批与回退交互未接通；OPS004-POLICY 正式财务政策与审批权待有效批准 |
| 5 | FR-OPS-005 | 告警、故障态与紧急控制 | contradicted | 否 | OPS005-CONTROL 执行层未阻断却确认紧急控制成功；OPS005-ALERT 故障告警责任链缺失；OPS005-VERIFY 没有执行面关停和告警送达演练 |
| 6 | FR-OPS-006 | 管理审计、查询与受控导出 | partial | 否 | OPS006-AUDIT 审计字段和访问拒绝终局覆盖不全；OPS006-IMMUTABLE hash链不是数据库不可删改；OPS006-EXPORT 筛选格式及生产导出生成链缺失；OPS006-REVOKE 下载没有按原审计职责撤权 |
| 7 | NFR-OPS-001 | 结构日志、指标、trace与告警责任 | partial | 否 | NOPS001-TELEMETRY OTel/Pino及业务关联未落地；NOPS001-ALERT 告警owner送达受理未接线；NOPS001-TEST 缺遥测脱敏和故障演练证据 |
| 8 | NFR-OPS-002 | 加密分权备份、留存归档与资金授权恢复 | partial | 否 | NOPS002-BACKUP 完整备份与归档执行尚缺；NOPS002-RESTORE 没有完整恢复与责任核对实证；NOPS002-POLICY 财务法务留存归档分权待批准 |
| 9 | NFR-OPS-003 | 固定版本、变更审批、迁移回退与能力关停 | partial | 否 | NOPS003-APPLY 自动晋级执行器未接线；NOPS003-SWITCH 运行开关与发布维护屏障未协调；NOPS003-TEST 缺实际迁移前滚回退和资金补齐演练；NOPS003-POLICY 生产及无人值守晋级待人类授权 |
| 10 | NFR-OPS-004 | 原生Windows开发隔离测试可复现及禁虚拟化 | partial | 否 | NOPS004-INTEGRATION 完整原生依赖集成可复现缺证；NOPS004-POLICY 人类许可与操作批准缺可验证台账 |

## 历史已执行证据（不是本轮）

- [verified-regressions.stdout.txt:22–43](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22-L43>)：357 PASS / 1 SKIP；真实PG17集成SKIP。[verified-regressions.json:2–15](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.json#L2-L15>)记录exit0。
- [final-api-regression.stdout.txt:4–10](<D:/dev/copypaste/anygrok/docs/delivery/validation/final-api-regression.stdout.txt#L4-L10>)：局部42 PASS，非生产完整权限/执行层验收。
- [release-final.stdout.txt:1–43](<D:/dev/copypaste/anygrok/docs/delivery/validation/release-final.stdout.txt#L1-L43>)：35 PASS，manual-only apply本身是测试的正确边界，不是实际升级成功。
- [final-types.json:2–15](<D:/dev/copypaste/anygrok/docs/delivery/validation/final-types.json#L2-L15>)与[worker-final-type.json:2–16](<D:/dev/copypaste/anygrok/docs/delivery/validation/worker-final-type.json#L2-L16>)：历史typecheck exit0。

## FR-OPS-001 运营入口、职责授权与最小数据访问

**判定：contradicted；不完全满足。**

规范 [01-functional-requirements.md:266](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L266>)：运营登录独立管理入口，后端按动作、对象、敏感级别和职责判断；仅显示允许模块/字段；高风险操作要求验证、理由及按政策分离复核

### 实现证据与调用链
- [auth-service.ts:13–54](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L13-L54>)：独立ops cookie/origin及当前角色读取存在；ops仅operator/admin准入，ops会话只有demoLogin可发。
- [auth-service.ts:64–66](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L64-L66>)：真实X发起拒绝ops。
- [auth-service.ts:98–110](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L98-L110>)：X回调只创建consumer并固定发app会话。
- [engine.ts:21–46](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L21-L46>)：operator绕过所有ops动作permission；未实施职责及对象授权范围。
- [context.ts:64–75](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L64-L75>)：stepup绑定人/会话/动作/目标/intent是正面；operator投影ops:*。
- [app.ts:75–76](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L75-L76>)：ops工单列表仅检查operator并返回全部概要，无分派范围。
- [App.tsx:33–39](<D:/dev/copypaste/anygrok/apps/console/src/App.tsx#L33-L39>)：ops导航按audience显示全部模块，不按职责裁剪。

### 全部已识别缺口

| 缺口 | 优先级/类别 | 具体条件与影响 | 修复 | 验收 |
|---|---|---|---|---|
| OPS001-LOGIN 真实运营登录未接通 | P1 / wiring_missing | native/production关闭demo后，仓库无真实ops发会话入口，独立演示登录不能代替正式运营。 | 实现独立ops IdP/MFA准入和可信职责绑定/撤销。 | native隔离环境获准人员能登录，app会话、撤权、过期职责均拒绝，发会话有审计。 |
| OPS001-ROLE operator全通，专责角色被阻 | P0 / code_missing | operator绕过finance/config/risk/audit权限；纯finance/reviewer/auditor被actor拒绝。当前真实ops入口未连，不声称已生产可利用。 | 移除默认operator全通，实现动作/对象/分派/敏感级别职责矩阵并统一下载鉴权。 | 客服不能财务写，审计只读，经办复核分离，专责可执行获权动作，撤权旧页拒绝。 |
| OPS001-PROOF 审批与证据ID只校形状/非空 | P1 / code_missing | noSelf检查对象user_id和非空evidence_refs，approval_ids不查审批实体；随机UUID在demo测试即可使用。 | 建立Evidence/Approval对象，校目标/版本/digest/职责/有效期/撤销及独立经办复核，保存理由。 | 伪造/他对象/旧版本/过期/撤销证据均拒绝，审核到执行间变更重审。 |
| OPS001-TEST 缺逐职责及高风险拒绝审计验收 | P1 / verification_missing | 现有mock/origin测试不足以证明要求的逐角色列表/详情/导出/写权限。 | 补角色/对象/撤权/下载正负矩阵与拒绝审计。 | 提供适当层级实测及每类入口结果，不只隐藏页面。 |

### 搜索及未知
- 搜索模式：`issueSession|demoLogin|beginX|audience`；范围：[auth-service.ts](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts>)、[app.ts](<D:/dev/copypaste/anygrok/apps/api/src/app.ts>)；结果：ops仅demoLogin可发；X拒ops且回调发app。
- 搜索模式：`operator|permissions|supportTickets`；范围：[engine.ts](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts>)、[context.ts](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts>)、[app.ts](<D:/dev/copypaste/anygrok/apps/api/src/app.ts>)；结果：operator通配及全量工单概要已逐行确认。
- 未知：未检查仓库外VPN/SSO网关；模板注释不证明已部署。
- 未知：正式职责/有效期/break-glass政策未提供，不能由代理批准。

## FR-OPS-002 资格审核、风险暂停及受控解除

**判定：partial；不完全满足。**

规范 [01-functional-requirements.md:275](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L275>)：运营查看必要脱敏资格/权益证据，批准、驳回、要求补充或受控暂停用户/资源；保存理由和证据版本；解除限制须复查条件并确认执行层生效

### 实现证据与调用链
- [ops.ts:10–25](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L10-L25>)：供给审核demo-only，校epoch/lifecycle/in-flight和paid isolation，排模拟激活操作。
- [ops.ts:130–155](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L130-L155>)：风险创建只写本地barrier/blocked；decideRisk只改case状态，不恢复目标/核验执行。
- [concurrency.ts:6–26](<D:/dev/copypaste/anygrok/packages/domain/src/concurrency.ts#L6-L26>)：If-Match在聚合事务检查。
- [worker.ts:166–224](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L166-L224>)：供给审核暂停/恢复仅修改simulation状态。
- [supply.ts:55–91](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L55-L91>)：用户普通resume检查risk_eligibility allowed，不能普通恢复已suspended资源。
- [main.ts:16–29](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L16-L29>)：native mode不运行workerTick或NativeRunner。

### 全部已识别缺口

| 缺口 | 优先级/类别 | 具体条件与影响 | 修复 | 验收 |
|---|---|---|---|---|
| OPS002-NATIVE 审核暂停解除缺真实执行闭环 | P0 / wiring_missing | decideSupply受demo保护；native风险创建仅写DB，已有Key的Caddy直连native不读取本地blocked。默认edge全拒降低当前风险，不等于已开放后的风险控制。 | 接线原生stop/drain/readback/cache证据任务及真实worker，未知保留stop_pending。 | 暂停阻新调度，在途可解释，未知不得显示恢复，拒绝资源无流量。 |
| OPS002-REVIEW 证据版本原因与恢复条件不足 | P1 / code_missing | noSelf不验证证据对象；review intent不保存reason/evidence/approval；risk approve标resolved却不清consumer barrier/resource suspended，不是可用恢复。 | 保存目标证据版本/理由/范围，恢复复核并协调执行面，提供公开原因和申诉。 | 同版本并发第二笔冲突，旧证据拒绝，核验失败仍blocked，审计可重建限制与解除。 |
| OPS002-POLICY 正式许可隐私及paid隔离待证明 | P1 / external_approval | 真实供给关闭安全正确，不等资格审核与保护已生产实现。 | 取得范围化人类许可/隐私/paid隔离证据并绑定版本门禁。 | 开放范围均有有效批准及执行证明，无法证明继续关闭。 |

### 搜索及未知
- 搜索模式：`decideSupply|createRiskCase|decideRisk`；范围：[ops.ts](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts>)；结果：仅模拟审核和本地风险标志。
- 搜索模式：`gate|risk|decideSupply`；范围：[native-control.ts](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts>)；结果：未找到ops风险/审核处理，facade是消费者读/Key窄桥。
- 搜索模式：`NativeRunner|mode`；范围：[main.ts](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts>)、[native-runner.ts](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts>)；结果：Runner存在但main未实例化。
- 未知：未访问真实内核/做调度故障注入，缓存与在途停止未知。
- 未知：审核证据过期标准和恢复政策需批准。

## FR-OPS-003 用户工单、计费争议与申诉升级

**判定：partial；不完全满足。**

规范 [01-functional-requirements.md:284](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L284>)：用户选择分类、关联本人凭证、填写说明，提交唯一工单；本人查询状态和回复；客服分派、请求补充、升级给财务/风控/技术并关闭或重开，保留内部与用户可见消息的区分

### 实现证据与调用链
- [personal.ts:71–82](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L71-L82>)：有创建/本人列表详情/追加请求人消息；recovery只建identity普通工单。
- [personal.ts:100](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L100>)：createTicket不读不保存references，消息原文直存。
- [openapi.generated.ts:13826–13976](<D:/dev/copypaste/anygrok/packages/contracts/src/openapi.generated.ts#L13826-L13976>)：schema纯文本/引用格式，附件默认无入口，SupportTicket不包含messages。
- [ops.ts:204–210](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L204-L210>)：升级只设escalated并完成本地操作。
- [app.ts:75–76](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L75-L76>)：ops只有全量概要，无客服分派回复结案重开。
- [settings.tsx:41–49](<D:/dev/copypaste/anygrok/apps/console/src/settings.tsx#L41-L49>)：UI提交references且期待messages，实际详情无消息列表。
- [ops.tsx:27](<D:/dev/copypaste/anygrok/apps/console/src/ops.tsx#L27>)：运营支持仅只读列表。

### 全部已识别缺口

| 缺口 | 优先级/类别 | 具体条件与影响 | 修复 | 验收 |
|---|---|---|---|---|
| OPS003-REF 本人凭证关联静默忽略 | P1 / code_missing | A提交B合法UUID不按要求拒绝，也未形成关联；引用被丢弃，未据此读取B数据，不能夸大为越权泄露。 | 按类型查归属，保存脱敏引用/快照和稳定业务键去重。 | A关联B订单拒绝；本人引用可追原单；同业务不同传输键不造两单。 |
| OPS003-FLOW 用户读回复与客服处理闭环不足 | P1 / code_missing | 仅requester消息写和escalated，无support回复/内部备注/分派/待补充/关闭重开；RecoveryCase被普通工单替代。 | 实现范围化客服消息/内部备注投影、分派升级/补充/结论状态机及独立恢复核验。 | 用户能读可见回复/结论，内部备注不外泄，客服只见必要字段，恢复独立证据复核。 |
| OPS003-SECRET 秘密粘贴没有服务端受控处理 | P1 / code_missing | UI警告不等防护；create/append原样存明文。未见通知重发路径，不声称发生通知泄露。 | 服务端拒绝或脱敏可识别secret；维持纯文本与大小约束；附件批准前关闭，批准后受限类型与隔离策略。 | 合成Key/Cookie/code触发拒绝/脱敏，不进入工单/审计/通知；未批附件拒绝。 |
| OPS003-SLA 响应渠道时限与升级政策待批准 | P2 / external_approval | DEC-021待定，不可发明SLA；代码无时限/责任升级。 | 批准渠道/分类/目标后接线责任队列与到期升级。 | 有批准版本及超时/升级记录，不把计划当已达SLA。 |

### 搜索及未知
- 搜索模式：`support|references|messages|requestRecovery`；范围：[personal.ts](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts>)、[ops.ts](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts>)、[app.ts](<D:/dev/copypaste/anygrok/apps/api/src/app.ts>)、[settings.tsx](<D:/dev/copypaste/anygrok/apps/console/src/settings.tsx>)、[ops.tsx](<D:/dev/copypaste/anygrok/apps/console/src/ops.tsx>)；结果：所有工单入口已跟读；references只在schema/UI，服务层忽略；仅请求人追加/概要/升级。
- 未知：附件默认关闭是安全收窄，不是附件功能实现；策略尚需批准。
- 未知：历史总测试数不能当TC-042工单隐私全场景通过。

## FR-OPS-004 模型、价格、分润及业务规则版本管理

**判定：partial；不完全满足。**

规范 [01-functional-requirements.md:293](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L293>)：授权人员创建草稿，查看差异、受影响模型/用户/分享协议和生效范围；经应有复核后发布不可变版本；下游展示当前及历史适用版本；回退通过发布新版本而非抹掉原版本

### 实现证据与调用链
- [ops.ts:157–190](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L157-L190>)：草稿/digest/有效时间/非本人审核存在；schema_version仅存，approve仅非空证据，激活demo-only。
- [openapi.generated.ts:13601–13661](<D:/dev/copypaste/anygrok/packages/contracts/src/openapi.generated.ts#L13601-L13661>)：payload只接受source_config_ref/source_digest/review_manifest_ref，须强类型工件；服务端不解析引用。
- [worker.ts:278–283](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L278-L283>)：激活仅改active，不应用payload。
- [personal.ts:8–9](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L8-L9>)：目录固定DEMO_IDS，不读active configs。
- [native-runtime.ts:9–23](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L9-L23>)：启动operator native policy有schema，但与业务版本注册表独立。
- [ops.tsx:20–25](<D:/dev/copypaste/anygrok/apps/console/src/ops.tsx#L20-L25>)：UI仅版本列表与模拟激活，无草稿差异影响审批回退全旅程。

### 全部已识别缺口

| 缺口 | 优先级/类别 | 具体条件与影响 | 修复 | 验收 |
|---|---|---|---|---|
| OPS004-SCHEMA 强类型工件和审批证据未加载验证 | P1 / code_missing | 可存任意schema_version及不存在的引用；形状白名单不是目标schema/模型价格币种分享规则批准。 | 按kind/version解析工件并校digest、范围/模型/财务值、审批、有效期和冲突，未锁schema阻断。 | 未知schema、伪引用、异digest、未批/过期工件拒绝，不借demo填正式值。 |
| OPS004-ACTIVATE active标签没有运行配置效果 | P1 / wiring_missing | worker只改状态；catalog/quote等固定DEMO_IDS，native runtime独立文件。wire不允许currency/feature实际字段，不能据demo active声称业务生效。 | 实现下游配置消费者及内核维护窗同步/回读、执行状态；未知待确认，失败留旧版。 | 新请求按适用版本，历史冻结；发布/回退有diff、责任人、审批和执行回执。 |
| OPS004-UI 差异影响审批与回退交互未接通 | P2 / wiring_missing | 现UI不能完整完成主路径。 | 接草稿、diff/影响、职责审批、生效范围/执行结果和回退新版本。 | 操作者完成规范全旅程，普通用户不把草稿当现行。 |
| OPS004-POLICY 正式财务政策与审批权待有效批准 | P1 / external_approval | 默认关真实能力正确，但不是版本管理完整交付。 | 财务/产品/安全批准正式价格币种分润及矩阵。 | 有范围/版本/批准人/有效期，示例70%不进真实收益。 |

### 搜索及未知
- 搜索模式：`source_config_ref|review_manifest_ref|approval_ids`；范围：[src](<D:/dev/copypaste/anygrok/apps/api/src>)、[src](<D:/dev/copypaste/anygrok/apps/worker/src>)、[src](<D:/dev/copypaste/anygrok/packages/domain/src>)；结果：前两无命中；domain只有数组非空和存储，无工件解析或approval实体。
- 搜索模式：`config_activate|configs|schema_version`；范围：[ops.ts](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts>)、[worker.ts](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts>)、[personal.ts](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts>)；结果：激活只改状态，目录固定模拟。
- 未知：未读取runtime policy/secret或仓库外批准工件，不知道外部是否批准；仓库代码无加载验证链。

## FR-OPS-005 告警、故障态与紧急控制

**判定：contradicted；不完全满足。**

规范 [01-functional-requirements.md:304](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L304>)：监控本身无数据不能显示正常；重复告警可关联合并但不丢事件；控制结果未知持续显示并升级；不以暂停界面替代执行层阻断

### 实现证据与调用链
- [app.ts:36](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L36>)：Fastify logger关闭。
- [app.ts:67–68](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L67-L68>)：health固定ok，metrics只up/mode两常数，不查依赖。
- [ops.ts:193–202](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L193-L202>)：紧急开关仅写state.gates并立即done，结果confirmed，resume仅demo。
- [engine.ts:129–145](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L129-L145>)：native claim按operation.kind读enabled/verified，不读对应scope stopped。
- [worker.ts:19–25](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L19-L25>)：demo payout/credit读取stopped。
- [Caddyfile.production.example:17–45](<D:/dev/copypaste/anygrok/deploy/Caddyfile.production.example#L17-L45>)：data plane默认注释全拒，开放后直连native，无DB开关联动。
- [personal.ts:10](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L10>)：public status诚实unknown是正面。

### 全部已识别缺口

| 缺口 | 优先级/类别 | 具体条件与影响 | 修复 | 验收 |
|---|---|---|---|---|
| OPS005-CONTROL 执行层未阻断却确认紧急控制成功 | P0 / wiring_missing | model_data_plane/earnings_release无读取者；setEmergencyControl立即confirmed。未来开放反代后不受DB开关控制；当前全拒不能证明开关有效，也不声称已有真实流量越过。 | 统一各scope API/worker/edge/native屏障、排空/回读回执；未知保持pending/unknown。 | 各scope真实停止新风险动作，合法历史查询/申诉继续；在途不丢，恢复不重放未知资金。 |
| OPS005-ALERT 故障告警责任链缺失 | P1 / code_missing | 缺授权失效/摄取差异/签名存储/unknown/停止传播信号的告警实体、归并、ack、owner、送达；health仅进程不等业务健康。 | 实现源指标/heartbeat、告警生命周期/范围/责任人/case/runbook/通知，区分liveness/readiness/business health。 | 注入规范故障产生稳定ID并送达受理，监控失流标unknown。 |
| OPS005-VERIFY 没有执行面关停和告警送达演练 | P1 / verification_missing | 已有mock安全测试不能覆盖TC-033执行面、通知责任链。 | 获准独立native环境记录暂停恢复/unknown和telemetry故障演练。 | 用接口和来源时间证明效果，不只UI截图。 |

### 搜索及未知
- 搜索模式：`model_data_plane|earnings_release`；范围：[src](<D:/dev/copypaste/anygrok/apps/api/src>)、[src](<D:/dev/copypaste/anygrok/apps/worker/src>)、[src](<D:/dev/copypaste/anygrok/packages/domain/src>)；结果：API/worker无命中；domain只有scope枚举，没有执行读取。
- 搜索模式：`opentelemetry|pino|trace_id|prom-client|alertmanager|alert`；范围：[src](<D:/dev/copypaste/anygrok/apps/api/src>)、[src](<D:/dev/copypaste/anygrok/apps/worker/src>)、[src](<D:/dev/copypaste/anygrok/packages/domain/src>)；结果：三个源码目录均无命中；已逐读logger/health/metrics入口。
- 未知：仓库外监控/WAF/告警平台未检查；模板不证明已部署。
- 未知：正式阈值/渠道/恢复政策待人类批准。

## FR-OPS-006 管理审计、查询与受控导出

**判定：partial；不完全满足。**

规范 [01-functional-requirements.md:313](<D:/dev/copypaste/anygrok/docs/requirements/01-functional-requirements.md#L313>)：记录登录、角色/配置变更、开户同步、审核、暂停/撤销、充值同步、财务调整与出款相关操作的操作者角色、对象、时间、动作、请求引用、原因、结果及必要差异；授权审计人员按范围查询/导出并追到相应版本和状态

### 实现证据与调用链
- [context.ts:47](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L47>)：audit数组push；outcome恒accepted、evidence_refs空，缺角色/request/reason/对象差异，摘要为action/targetId/extra/previous。
- [engine.ts:74–85](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L74-L85>)：仅成功mutating末尾审计；拒绝/失败无记录，GET不审计。
- [auth-service.ts:47–57](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L47-L57>)：登录发会话/logout直接写session无审计。
- [exception-filter.ts:7–22](<D:/dev/copypaste/anygrok/apps/api/src/exception-filter.ts#L7-L22>)：异常只返DTO，无拒绝审计。
- [postgres-store.ts:152–176](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L152-L176>)：整行JSONB可更新，无audit旧前缀不可变校验。
- [migration.sql:7–26](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612010001_runtime_aggregate/migration.sql#L7-L26>)：运行DDL只有singleton，未落独立append-only audit ACL约束。
- [worker.ts:285–294](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L285-L294>)：导出仅demo；无window/settlement过滤，csv名下实际JSON。
- [personal.ts:86–95](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts#L86-L95>)：下载有owner/audience/到期，无当前audit职责复查/访问审计。
- [registry.ts:406–427](<D:/dev/copypaste/anygrok/packages/domain/src/registry.ts#L406-L427>)：导出下载普通export:read/download；非ops路径未实施原audit权限。

### 全部已识别缺口

| 缺口 | 优先级/类别 | 具体条件与影响 | 修复 | 验收 |
|---|---|---|---|---|
| OPS006-AUDIT 审计字段和访问拒绝终局覆盖不全 | P1 / code_missing | 成功command同事务简化审计存在；登录/logout/拒绝/读/下载不留，理由证据审批不保存，最终未知/失败并非完整。 | 统一durable业务审计钩子，角色/目标版本/request/理由/证据/审批/diff/结果完整，缺口告警。 | 任意高风险发起/拒绝/终局可追，查询导出下载也审计；高风险审计写失败不执行。 |
| OPS006-IMMUTABLE hash链不是数据库不可删改 | P1 / code_missing | 无公开删除接口是正面；runtime可更新整条含audit JSONB，存储不验历史前缀，普通SHA可重算。不是已证明远程利用。 | 独立append-only audit表/权限或等强存储，归档独立锚定并保留历史。 | 实际runtime角色更新/删除旧审计失败，删业务对象不删历史，恢复后链可验证。 |
| OPS006-EXPORT 筛选格式及生产导出生成链缺失 | P1 / wiring_missing | demo忽略window/settlement filter且JSON.stringify配CSV头；native创建queued后主worker不生成。 | 接snapshot/范围化导出worker、真实CSV/JSON格式、受控存储/过期销毁。 | 筛选与查询一致、格式可解析、native导出完成含digest/范围/到期。 |
| OPS006-REVOKE 下载没有按原审计职责撤权 | P1 / code_missing | owner/audience仍有效且保留ops准入时，撤audit:export不能使旧导出失效；完全移除operator/admin则会拒绝，不等按职责撤权。 | 每次下载重验原业务权限/范围/敏感级别并记访问审计。 | 仅撤审计职责即旧下载失败，其他授权不受影响；到期拒绝可追。 |

### 搜索及未知
- 搜索模式：`audit|exportAudit|downloadExport|permissions`；范围：[context.ts](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts>)、[engine.ts](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts>)、[ops.ts](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts>)、[personal.ts](<D:/dev/copypaste/anygrok/packages/domain/src/personal.ts>)、[worker.ts](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts>)、[auth-service.ts](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts>)；结果：跟读发起/执行/下载/异常，仅简化成功push，无统一访问/拒绝链。
- 搜索模式：`runtime_state|UPDATE|append`；范围：[postgres-store.ts](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts>)、[migration.sql](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612010001_runtime_aggregate/migration.sql>)、[json.ts](<D:/dev/copypaste/anygrok/packages/db/src/json.ts>)；结果：整行重写，只验证JSON/digest/mode，不检查审计历史不可变。
- 未知：未检查外部审计归档/实际DB角色ACL；设计SQL和注释不是运行约束。

## NFR-OPS-001 结构日志、指标、trace与告警责任

**判定：partial；不完全满足。**

规范 [06-quality-and-acceptance.md:60](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L60>)：脱敏结构日志、指标和 trace 贯穿请求/attempt/订单/credit/事件/结算/提现；展示 observed_at、pending/unknown 和对账差异；告警有责任人与处理手册

### 实现证据与调用链
- [app.ts:36–68](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L36-L68>)：logger关闭、request-id未贯穿operation、metrics仅两常数。
- [main.ts:28–29](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L28-L29>)：只有最小JSON错误/启动日志，无OTel/Pino spans或业务指标。
- [context.ts:33–47](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L33-L47>)：operation/unknown及简化audit存在，无trace关联。
- [09-deployment-upgrade-and-runbooks.md:286–326](<D:/dev/copypaste/anygrok/docs/technical/09-deployment-upgrade-and-runbooks.md#L286-L326>)：runbooks存在但属于计划。
- [package.json:47](<D:/dev/copypaste/anygrok/package.json#L47>)：pino列依赖不等实际采用。

### 全部已识别缺口

| 缺口 | 优先级/类别 | 具体条件与影响 | 修复 | 验收 |
|---|---|---|---|---|
| NOPS001-TELEMETRY OTel/Pino及业务关联未落地 | P1 / code_missing | 缺HTTP/DB/queue spans、低基数metrics、结构日志白名单与心跳；request-id和unknown DTO不是全链可观测。 | 落地OTel/Pino脱敏白名单，关联请求/操作/事件；原生不可得明确unavailable不伪造attempt。 | 合成订单credit/event/结算/提现可关联，secret/body canary不进遥测，metric标签低基数。 |
| NOPS001-ALERT 告警owner送达受理未接线 | P1 / wiring_missing | runbook不等实际告警；与FR-OPS-005同一实现缺口，NFR须独立验收。 | 连接批准阈值/渠道/轮值/case/ack恢复与监控自身心跳。 | 注入lag/unknown/验签存储/凭证/出款异常送达并受理。 |
| NOPS001-TEST 缺遥测脱敏和故障演练证据 | P1 / verification_missing | 历史套件没有真实遥测告警送达证明。 | 在获准环境记录源时间、传输、责任人及canary检查。 | TC-027/033证据明确层级/范围，不把未知计正常。 |

### 搜索及未知
- 搜索模式：`opentelemetry|pino|trace_id|prom-client|alertmanager|alert`；范围：[src](<D:/dev/copypaste/anygrok/apps/api/src>)、[src](<D:/dev/copypaste/anygrok/apps/worker/src>)、[src](<D:/dev/copypaste/anygrok/packages/domain/src>)；结果：全部无命中，主入口logger/metrics已逐读。
- 未知：仓库外监控未检查，仅认定仓库实现/验收证据不足。

## NFR-OPS-002 加密分权备份、留存归档与资金授权恢复

**判定：partial；不完全满足。**

规范 [06-quality-and-acceptance.md:61](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L61>)：数据库、证据、配置和必要秘密备份分权加密；版本化保留、删除与归档策略由财务/法务批准；恢复后核对资金及授权状态

### 实现证据与调用链
- [release-controller.mjs:144–164](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L144-L164>)：仅验证operator提供backup refs/flags/hash，不实际备份。
- [release-controller.mjs:305–310](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L305-L310>)：rollback明确execute:false/database_restore_automated:false。
- [native-runner.ts:47–60](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L47-L60>)：有独立key的AES-GCM秘密存储，不是完整加密备份/恢复。
- [file-store.ts:23–51](<D:/dev/copypaste/anygrok/packages/db/src/file-store.ts#L23-L51>)：FileStore是demo原子持久化，不是版本灾备。
- [09-deployment-upgrade-and-runbooks.md:239–259](<D:/dev/copypaste/anygrok/docs/technical/09-deployment-upgrade-and-runbooks.md#L239-L259>)：完整两库/秘密/配置/redis/外部责任快照是设计要求。
- [09-deployment-upgrade-and-runbooks.md:324–326](<D:/dev/copypaste/anygrok/docs/technical/09-deployment-upgrade-and-runbooks.md#L324-L326>)：恢复runbook不是实测。

### 全部已识别缺口

| 缺口 | 优先级/类别 | 具体条件与影响 | 修复 | 验收 |
|---|---|---|---|---|
| NOPS002-BACKUP 完整备份与归档执行尚缺 | P1 / wiring_missing | 仅备份证据声明和secret存储模块；未发现两库/证据/配置/秘密一致加密版本备份/独立故障域/留存删除控制。 | 实现或接线获准托管备份，密钥分权、版本索引、批准留存归档责任。 | 最小身份生成含LSN/快照/hash/config/secret版本独立副本，恢复/删除权限受审。 |
| NOPS002-RESTORE 没有完整恢复与责任核对实证 | P1 / verification_missing | manual plan不恢复数据，不证明撤销不复活或unknown不重付；RPO/RTO未测。 | 获准隔离环境完成全链恢复，补窗口渠道/内核事实、冻结缺口、量测RPO/RTO。 | 映射/永久业务键/账本/epoch/撤销状态核对，清日志后仍解释结算，不丢已确认资金。 |
| NOPS002-POLICY 财务法务留存归档分权待批准 | P1 / external_approval | 不能由开发者默认期限代签。 | 批准保留/删除/归档、密钥托管及恢复分权版本。 | 范围/版本/批准人/有效期明确，操作审计符合policy。 |

### 搜索及未知
- 搜索模式：`backup|restore|pg_dump|pg_restore|retention|archive`；范围：[scripts](<D:/dev/copypaste/anygrok/scripts>)、[src](<D:/dev/copypaste/anygrok/packages/db/src>)、[integration](<D:/dev/copypaste/anygrok/tests/integration>)；结果：DB源码及集成无命中；scripts仅release证据/plan/fixtures、source zip和工具下载，未有实际灾备执行器。
- 未知：仓库外托管备份/加密/ACL未检查，不断言宿主完全无备份。

## NFR-OPS-003 固定版本、变更审批、迁移回退与能力关停

**判定：partial；不完全满足。**

规范 [06-quality-and-acceptance.md:62](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L62>)：固定版本、变更审批、迁移/前滚/回退、能力开关和紧急停机；升级不默默扩大模型、scope、地区、支付或供给范围

### 实现证据与调用链
- [release-controller.mjs:55–83](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L55-L83>)：固定repo/tag/commit/OS/asset/SHA，禁latest，不把checksum称签名。
- [release-controller.mjs:132–205](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L132-L205>)：合规/备份/批准绑定candidate/hash/到期及CAS状态机/manual receipts。
- [release-controller.mjs:256–303](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L256-L303>)：下载验证ELF/hash/size/原子manifest已实现。
- [release-controller.mjs:305–343](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L305-L343>)：apply/promotion/rollback始终execute:false，只给manual plan，无实际切换/迁移。
- [sub2api.service:17–45](<D:/dev/copypaste/anygrok/deploy/systemd/sub2api.service#L17-L45>)：只读release/单writer/不自动重试迁移模板，非部署证据。
- [ecosystem.config.cjs:1–20](<D:/dev/copypaste/anygrok/deploy/pm2/ecosystem.config.cjs#L1-L20>)：可选PM2只API/worker，release不操作PM2。
- [ops.ts:193–202](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L193-L202>)：state开关立即done非执行关停。

### 全部已识别缺口

| 缺口 | 优先级/类别 | 具体条件与影响 | 修复 | 验收 |
|---|---|---|---|---|
| NOPS003-APPLY 自动晋级执行器未接线 | P1 / wiring_missing | 固定候选下载/状态机确实存在，不应判完全缺失；apply退出3/manual，不自动维护排空备份切换迁移canary恢复。安全收窄不等自动升级目标完成。 | 独立身份下接批准执行器、维护/排空、实际hash/schema/canary回读，未授权无人值守继续manual。 | 测A后上游发B仍装A；故障保最后证实状态，不靠旧binary回退冒恢复。 |
| NOPS003-SWITCH 运行开关与发布维护屏障未协调 | P0 / wiring_missing | FR-OPS-005同一缺口；maintenance/drain布尔声明不产生执行面效果。 | 统一edge/native/API/worker gate及范围变更失效验证。 | 各开关确阻新调度/放款，新scope/模型/地区无批准保持关，不删历史。 |
| NOPS003-TEST 缺实际迁移前滚回退和资金补齐演练 | P1 / verification_missing | release35 PASS只工具边界，native migration/backup/单writer/Caddy是模板或声明。 | 获准Linux原生隔离宿主完成普通/notx失败恢复、范围不扩张及资金追补验收。 | 有digest/schema/config/排空/备份/原单责任/canary和审批完整证据。 |
| NOPS003-POLICY 生产及无人值守晋级待人类授权 | P1 / external_approval | 操作员JSON不是批准真实性，SHA不代签名或兼容实证。 | 首次生产人工批准；后续限定版本/窗口/门禁/恢复策略，独立证据。 | 批准绑定精确candidate及证据版本，有到期撤销。 |

### 搜索及未知
- 搜索模式：`apply|execute|systemctl|rollbackPlan|promotionPlan`；范围：[release-controller.mjs](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs>)；结果：执行边界始终manual-only，production_promoted:false。
- 搜索模式：`gates|model_data_plane|NativeRunner`；范围：[ops.ts](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts>)、[engine.ts](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts>)、[main.ts](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts>)、[Caddyfile.production.example](<D:/dev/copypaste/anygrok/deploy/Caddyfile.production.example>)；结果：state到data plane未接；默认关闭安全正确。
- 未知：没有运行Linux服务/查已部署systemd/Caddy/PM2，实际升级兼容未知。
- 未知：原生计量/paid/隔离限制可能仍需收窄范围，审批不能创造缺失事实。

## NFR-OPS-004 原生Windows开发隔离测试可复现及禁虚拟化

**判定：partial；不完全满足。**

规范 [06-quality-and-acceptance.md:63](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L63>)：原生 Windows 开发和隔离测试可复现；禁止本地 Docker/WSL/其他虚拟化；构建/测试依赖和配置可审查，许可与操作人工审批可追踪

### 实现证据与调用链
- [package.json:6–27](<D:/dev/copypaste/anygrok/package.json#L6-L27>)：Node24、pnpm10.34.9及build/test入口固定，依赖精确版本。
- [bootstrap.mjs:4–14](<D:/dev/copypaste/anygrok/scripts/bootstrap.mjs#L4-L14>)：原生工具下载校验SHA512，frozen-lockfile/ignore-scripts，无需虚拟化。
- [doctor.mjs:5–28](<D:/dev/copypaste/anygrok/scripts/doctor.mjs#L5-L28>)：offline只读，仅报告env存在性，不开真实.env不启服务。
- [check-boundaries.mjs:61–85](<D:/dev/copypaste/anygrok/scripts/check-boundaries.mjs#L61-L85>)：词法拒虚拟化/内核越界规则存在，非整个宿主证明。
- [postgres.integration.test.ts:5–7](<D:/dev/copypaste/anygrok/packages/db/tests/postgres.integration.test.ts#L5-L7>)：无显式获准PG17配置skip，不用Docker绕过。
- [env.production.example:1–30](<D:/dev/copypaste/anygrok/deploy/env.production.example#L1-L30>)：空secret示例及边界，不是有效配置/审批。

### 全部已识别缺口

| 缺口 | 优先级/类别 | 具体条件与影响 | 修复 | 验收 |
|---|---|---|---|---|
| NOPS004-INTEGRATION 完整原生依赖集成可复现缺证 | P1 / verification_missing | 历史357PASS/1SKIP中真实PG跳过，memory/File/mock不证明PG17锁/Redis/native；模板不是完整Windows服务证据。 | 准备获准原生/托管隔离依赖，固定宿主/数据/配置摘要/命令，把缺依赖标BLOCKED继续守禁虚拟化。 | 同版本数据集在原生Windows或获准服务重建，留实际依赖/命令结果，无擅自安装服务。 |
| NOPS004-POLICY 人类许可与操作批准缺可验证台账 | P2 / external_approval | env布尔或operator声明不证明许可与操作对象真实性。 | 统一批准对象范围/版本/有效期/独立复核及撤销，部署流程留审计。 | 每项真实操作对应有效批准，可从调用追到证据，过期撤销不开放。 |

### 搜索及未知
- 搜索模式：`LOCAL_VIRTUALIZATION_COMMAND|docker|wsl`；范围：[check-boundaries.mjs](<D:/dev/copypaste/anygrok/scripts/check-boundaries.mjs>)、[release-controller.test.ts](<D:/dev/copypaste/anygrok/scripts/release-controller.test.ts>)；结果：静态禁止与历史release测试33有覆盖，本轮未用虚拟化或运行target。
- 搜索模式：`authorized|test.skip`；范围：[postgres.integration.test.ts](<D:/dev/copypaste/anygrok/packages/db/tests/postgres.integration.test.ts>)；结果：真实PG显式授权存在；历史日志确认SKIP。
- 未知：本轮未查宿主安装/服务/进程，不宣称当前全环境可复现。
- 未知：没有读取.runtime/真实secret。

## notChecked

- 非分配身份/消费/供给/财务FR、其他NFR与TC/ND逐ID由其他审阅者负责；交界调用链引用不代表全面覆盖。
- 未运行target测试/build/服务/browser/联网，无真实调度/告警送达/备份恢复/升级验收。
- 未读取.runtime、真实.env、NATIVE_RUNTIME_CONFIG/secret、已部署Caddy/systemd/PM2或云控制面。
- 未逐行审完native-control消费者Key全部分支、native-runner全部dispatch、全部生成contract/测试；结论限文内已跟读路径。
- 历史运行记录未绑定当前源码commit/hash，不保证当前每个字节等于历史测试版本。

## 限制与分类

- 无公开audit delete API是正面，但不等DB append-only；普通hash/verified布尔/UUID不是外部事实证明。
- 未证明生产部署或远程可利用性，影响严格区分demo/native。
- 本轮只读shell用pwd/ls定位；一次过宽md glob超时后收窄源码路径，未继续递归node_modules；无target执行。

code_missing是规则/功能不足；wiring_missing是API/worker/执行面未连；verification_missing是缺合适层级实测；external_approval须人类/外部批准；native_limitation须有已核原生事实，本报告不以未实测限制替代代码缺口。完整结构化证据见[review-ops.json](<D:/dev/copypaste/anygrok/docs/review/2026-12-02/review-ops.json>)。
