# AnyGrok 业务算法、后台 Worker 与故障恢复

> **draft v0.3｜开发设计，待评审｜未实现、未部署、未执行真实支付或 DDL。** 技术固定 Node.js 24 / pnpm 10 / TS 5.9 / NestJS 11 + Fastify 5 / Prisma 6 / PG 17 / Redis 7.4 + BullMQ 5 / decimal.js 10。原生 Sub2API HTTP-only、无 fork；平台不在模型请求热路径锁钱、预扣或再扣一次。

依据：已完整分段阅读[资金规则](<../requirements/03-financial-rules.md>)、[领域状态机](<../requirements/04-domain-and-state-machines.md>)与[最新架构](<00-stack-and-architecture.md>)。数据/锁序以[03 数据与账本](<03-data-model-and-ledgers.md>)及[SQL 建议稿](<contracts/platform-schema.sql>)为准；原生端点/字段由[01 契约](<01-native-sub2api-contracts.md>)核实。本页只引用adapter方法，不猜原生endpoint。

## 1. 实现边界与上线分层

### 1.1 不可突破的边界

- Sub2API 唯一消费扣款执行者。正常消费镜像 post 是客户预付负债核销，不向原生再发 subtract；subtract 只用于批准的退款额度回收等非消费调整。
- Apply 的实际扣费事务与随后 best-effort usage log 不是同一事务；有usage不证明commit，无usage/actual_cost=0不证明无消费。原生金额口径 Quantize8(Cost.ActualCost)；total_cost/account_stats_cost不作实收或收益基数。[静态证据](<evidence/native-billing-audit.md>)不是生产装配验收。
- 原生可能透支，在途预留可fail-open。严格零透支、完整失败attempt、accepted时价格/所有权快照在HTTP profile可能缺失；保持需求差异，不从最终account反推全部attempt，不伪造native事件。
- 不读写内核DB、不加CDC/trigger/hook/native outbox，不默认新增原生query/receipt能力。平台outbox/inbox只是AnyGrok库事务恢复。
- 首版bonus/活动赠金/混合资金来源feature off；只有paid来源。币种/执行单位/税费/分润/准备金/退款等待期全部TBD；首版批准的单币1:1是收款商品报价到native服务购买力映射，**不是原生钱包可任意法币**。native名义单位遵循固定版本契约（含USD credit语义）；不预置USD/CNY作为平台收款默认。若1:1不成立须另批换算策略，不改变native计费权威。
- 当前纯HTTP默认关闭自动消费金融post、自动收益/结算释放。G1消费可使用原生余额和标注source-only账单；G2资金履约和G3供给结算分别通过证据门禁，不要求为未知供应收益强行补账，也不让整个G1消费系统停摆。

### 1.2 显式门禁

| gate（平台语义名，不是native开关） | 开启前条件 | 默认 |
|---|---|---|
| native_credit_write | 实际coordinator装配、require key、observe_only=false、原actor固定、TTL存储和金额兼容已验证 | off |
| supply_binding | 合同/授权/隐私/paid隔离 + ungrouped窗口全路由隔离 + consumer关联官方组已核验 | off |
| bonus_funding | 活动/顺序/资金时序及原生兼容分配已批准并测试 | off |
| automatic_consumption_post | 可证明逐笔原生commit映射、counter/覆盖、精度与来源，不仅usage/aggregate相等 | off |
| automatic_earning_settlement | 前述证据+实际贡献/immutable epoch+净实付/风险政策+渠道资金可付 | off |
| payout_real_provider / refund_real_provider | 商务/区域/身份/通道/幂等/原单查询/合规已批准 | off |

审批可以确认**已有事实**或批准缩小业务范围，不能把“没有证据”签成“原生已扣”。人工证据bundle仍缺逐笔映射时保持held，不自动post。功能gate缺行、批准过期或native contract digest改变均fail closed到该范围。

## 2. 通用执行协议

### 2.1 Adapter 的能力判别，不幻想原生查询

下面是平台适配层语义，真实HTTP参数由01映射；unsupported是合法结果，不是TODO空实现成功：

~~~ts
interface NativeAdapter {
  capabilities(contractDigest: string): VerifiedCapabilities;
  createConsumer(input: FrozenNativeIntent): Promise<RemoteOutcome>;
  createConsumerKey(input: FrozenNativeIntent): Promise<RemoteOutcome>;
  exchangeSupplyAuthorization(input: SecretScopedExchange): Promise<RemoteOutcome>;
  createAccountInQuarantine(input: FrozenNativeIntent): Promise<RemoteOutcome>;
  setSchedulable(input: FrozenNativeIntent): Promise<RemoteOutcome>;
  stopConsumer(input: FrozenNativeIntent): Promise<RemoteOutcome>;
  setConsumerGroups(input: FrozenNativeIntent): Promise<RemoteOutcome>;
  addBalance(input: FrozenNativeIntent): Promise<RemoteOutcome>;
  subtractBalance(input: FrozenNativeIntent): Promise<RemoteOutcome>;
  listUsagePage(input: NativePageFilter): Promise<RawEvidencePage>;
  readBalanceAndCounters(input: NativeConsumerRef): Promise<RawSnapshot>;
  inspectOriginalOperationIntent(input: QueryIntent): Promise<
    | { kind: 'supported'; evidence: VerifiedEvidence }
    | { kind: 'unsupported'; reason: string }
  >;
}
~~~

inspectOriginalOperationIntent 是**平台query intent分派器**，只能使用已经核实的只读入口或受控人工证据流程；不是调用一个名为queryCreditOperation的原生API。当前原余额幂等键/原dedup记录只读HTTP能力未被证实，返回unsupported→processing_disposition=manual_hold+case，原state=result_unknown不改成failed。可查balance history作为辅助正证据，但一次not_found/缺history/余额差均非原单未发生证明。

### 2.2 Remote side-effect 和本地事务重试必须分开

- CreditOperation经济六态：queued / submitting / applied / result_unknown / definitively_not_applied / conflict_quarantined。manual_hold放processing_disposition/risk case，不是第七个经济状态。
- 内部remote_effect：not_sent / may_have_sent / verified；公开effect_state：none / confirmed / unknown，结合最终证据映射。verified也可能明确未应用，不能映成已成功。
- **所有native非安全写默认single dispatch**，包括开户、建Key、建account、加减额度；出款/退款默认同样。strict幂等+相同key并不能消除“副作用commit后，MarkSucceeded前”crash gap；TTL内不自动盲重放，TTL外更不重放旧add。
- 执行外部写前，本地事务先从queued/not_sent认领为submitting/may_have_sent并冻结原actor/key/body digest、send_fence/lease token，commit后才HTTP。崩溃在marker之后、实际发送之前也可能被保守held，这是允许的可用性损失，不能靠猜测跳过。
- fetch AbortController超时只取消本地等待，不证明服务器未处理。lease过期只是本地执行权失联；重领者只做query/resolution，不再次send。旧worker返回时用lease_token/revision条件写回，防过期进程覆盖新状态；fence不能撤销已发现金请求。
- 40P01/40001/本地lock超时可以按03锁序重试整个**纯DB事务**，最多3次。外部send不在这个retry closure里面。DB提交结果也不明时先按业务唯一键读回，不重发外部动作。

### 2.3 Outbox、BullMQ 与 inbox

~~~text
业务事务：domain rows + journal/projection + outbox + audit + idem result 一起COMMIT
relay短事务：FOR UPDATE SKIP LOCKED 领取到期outbox，写lease_token/lease_until
事务外：BullMQ.add(topic, {outbox_id,...}, jobId=sha256(topic+'|'+outbox_id))
relay回写：同lease_token才可notified；redis失败留DB可恢复
handler：从DB重读domain revision/digest/状态；幂等处理，再标done
watchdog：notified但未done重新通知同job或移除已完成通知后重新add；DB唯一效果仍兜底
~~~

jobId仅队列去重，长期金融正确性来自订单/经济键/journal业务唯一。completed job被清理后允许再次通知；handler必须安全。outbox lease尽量小批、不能持DB锁等Redis。收webhook先保留经认证证据和inbox，事件ID去重与transaction去重分开；同event异digest保留冲突审计，不覆盖。响应渠道成功仅表示平台持久接收，不表示业务资金已confirmed。

### 2.4 Worker job注册表（开发配置建议，不是实测SLA）

全部payload只含UUID、版本、水位和digest；不含密码、完整Key、OAuth code/token、Prompt或收款正文。统一envelope：schema_version=1、job_id、correlation_id、outbox_id?、instance_id?、aggregate_revision、payload_digest。handler必须重新鉴权scope/主体关系，不能直接信payload金额。

| 队列/job | 额外payload | 并发/分区 | 重试与超时建议 | 永久业务幂等键 |
|---|---|---|---|---|
| platform-outbox.relay | {lease_batch_id} | 全局2；SKIP LOCKED每批50 | Redis通知最多8次指数1s起至60s+jitter；单次10s | outbox.business_key |
| identity.provision | {consumer_id,operation_id} | 总4；每consumer1 | 任务通知8次；native写仅1次；HTTP10s/任务30s | provision:consumer_id:instance generation |
| supply.bind | {authorization_session_id,resource_id?,binding_epoch,operation_id} | 总2；每resource1 | 每阶段once；query可重试；exchange 15s/单阶段任务30s | session UUID与原operation key |
| supply.barrier | {barrier_id,resource_id?,consumer_id?,operation_id} | 总4；每scope1 | 停用once，read重试5次；任务30s | barrier.business_key |
| payment.verify | {inbox_event_id,attempt_id} | 总8；每payment1 | 只读查询5次，2s起至30s；HTTP10s/任务30s | instance+merchant+transaction |
| credit.dispatch | {operation_id,consumer_id} | 总4；每consumer1 | 通知8次≠add8次；write once；HTTP10s/任务30s | 固定CreditOperation business_key |
| native.query-intent | {operation_id,query_reason,expected_revision} | 总4；每operation1 | 仅已证实read最多5次；unsupported立即case；HTTP10s | operation_id+query证据版本 |
| usage.scan | {cursor_id,scan_run_id,day_bucket,page_number} | 每instance最多2；每cursor1 | 只读5次；HTTP10s/每页任务30s | instance+row.id+digest |
| usage.verify | {consumer_id,window_ref,verification_batch_ref} | 总4；每consumer1 | 纯DB/只读5次；任务30s，证据缺口不靠重试消失 | instance+economic debit key |
| funding.allocate | {consumer_id,mirror_id,rule_id} | 总8；每consumer1 | DB死锁3次；任务20s | mirror+lot+allocation version |
| earning.qualify | {mirror_id,attribution_id,supplier_id} | 总8；每supplier/mirror1 | DB3次；任务20s；gate off则held | mirror+contribution+supplier |
| settlement.prepare | {batch_id,supplier_id,coverage_digest} | 总4；每batch/supplier1 | read/本地重算5次；任务60s分块 | batch period+supplier+currency |
| settlement.confirm | {statement_id,approval_ref,snapshot_digest} | 总2；每statement1 | DB3次；任务30s | earning或adjustment唯一有效line |
| reserve.release | {hold_id,release_business_key,approval_ref} | 总4；每supplier1 | DB3次；任务20s | release_business_key |
| payout.dispatch | {withdrawal_id,attempt_id,send_fence} | 总2；每withdrawal1 | 默认send once；通知可8次只进恢复；HTTP15s/任务30s | 原merchant_payout_ref |
| payout.resolve | {attempt_id,inbox_event_id?,query_reason} | 总4；每withdrawal1 | 只读5次，通道不支持则人工；HTTP10s | instance+merchant+tx+result_kind |
| refund.progress | {refund_case_id,barrier_id?,operation_id?} | 总2；每consumer1 | 每外部阶段once；query恢复5次；HTTP15s | 原refund business key/merchant ref |
| reconcile.window | {run_id,scope_key,from_at,to_at} | 总2；每scope1 | 只读5次；每分块任务60s | run+source范围；差异key永久 |

工程默认：BullMQ lockDuration=60s、续租目标15s；DB lease=60s、每15s续约；HTTP预算短于lease，worker stop先停领取并等已在执行阶段。超过时长未完成不是失败证明。超长全分页/周结分拆page或supplier任务，持续存checkpoint，不靠加长锁保活。

usage近实时轮询可从30s、同桶重叠2个UTC日、单页100起步，任务上限按原生契约裁定；成熟观察目标至少复扫两次且间隔60s。**这些只是工程起点/容量保护，不是实测，不构成商业等待期、源完整性或drain证明。** 源保留期、财务成熟等待期、重扫跨度与费用SLA仍TBD，不能等60s就release。不得在文档开发阶段创建真实调度任务。

## 3. A01—A02：身份开户与供给隔离

### A01｜X 登录 → 唯一消费主体 → 原生开户映射

映射 FR-ID-001～005、FR-BILL-003/007。前置正式X client/scope已获准，平台opaque session，Native用户开户/Key委托能力已核验。

1. 建一次性OAuth state/PKCE并绑定app audience、回调白名单；callback校验state、过期、发起人用途和正式token协议，不从X handle建立身份。身份与Grok授权分离。
2. 事务按稳定(provider,subject)唯一性取/建user。并发callback同subject碰唯一键后读回，不另建用户；一个个人user只有一个consumer。
3. 若currency policy仍TBD，先仅创建平台身份/session，不创建consumer、native开户或真实付款；展示“消费开户未开放”。批准currency policy后首次开户事务才创建consumer=provisioning（currency_policy_id非空）、消费gate受控、无资金；同事务建native_operations(provision_user)、outbox、audit。内部native凭据由受限secret-store产生/引用，不是X/Grok密码。
4. worker从DB读冻结intent，single dispatch createConsumer。可验证成功后核对外部user、环境/世代、主体映射唯一、初始化余额来源、允许组权限，才能gateway mapping active、consumer ready。
5. 若已可能开户而回执丢失：result_unknown，query intent。只支持按原引用正向确认或明确终局未建；未支持查询保持manual_hold，不新建第二user。不开放未就绪充值履约/Key。
6. Key管理采用已验证原生受限委托，native backend_mode必须兼容用户Key/refresh路由；若需关闭该模式，仍由网络白名单隐藏所有native UI/auth/admin入口。前端不见nativeJWT/admin key。建Key同样once，未知不重复造Key。

~~~ts
async function loginCallback(verifiedX: StableIdentity) {
  const result = await localTxn(async tx => {
    const user = await tx.getOrCreateIdentityUnique(verifiedX.provider, verifiedX.subject);
    const policy = await tx.findApprovedCurrencyPolicy();
    if (!policy) return {user,consumer:null}; // 注册成功但消费开户未开放
    const consumer = await tx.getOrCreatePersonalConsumer(user.id, policy.id);
    await tx.ensureIntent('provision', consumer.id, frozenNativeScope());
    return {user,consumer};
  });
  return platformSessionFor(result.user); // 不把native JWT返回浏览器
}
~~~

验收：并发十次callback只一个consumer+意图；create成功丢响应无第二user；改nickname不变身份；未ready不能派发credit；Key权限/组变更不能绕角色。

### A02｜供给隔离建号与 immutable binding epoch

映射 FR-SUP-002/003/005～008、FR-SET-001/005。此处落实[00 架构](<00-stack-and-architecture.md>)的无改核隔离裁定，不把quarantine误称原子。

1. **在exchange和任何account创建前**建立供给隔离证据：所有有效消费Key显式绑定受控standard group；拒绝group-less、simple、subscription、composite、fallback等可能选到ungrouped资源的路径；管理面禁止绕流程建Key/改组。预建无任何生产Key可达的quarantine group，排除默认组/回落/混合池。
2. 固定源码create可能先写active/schedulable=true，之后BindGroups，存在短暂ungrouped。必须在首次可见这个窗口证明数据面无路由可达。不能靠“body里传schedulable=false”、create-from-oauth或“稍后立即停用”自称atomic。隔离证明缺失即supply_binding off，不调用创建。
3. 对新供给者及已识别关联消费主体：先持久barrier、原生停消费、排空，迁移其全部Key到非市场独立官方组，限制user不得自助回市场。没有合格官方组或强制group权限则不开放该主体消费；不以事后held替代调度隔离。
4. 用一次性授权session原子claim，正式scope exchange。token只在受限进程内短暂中转到native，不进outbox。超时结果未知不复用code；通过安全新授权/受控恢复处理，不捏造原token未发。
5. generic create显式仅quarantine组，成功后调用setSchedulable(false)并回读；任一阶段unknown保持barrier和case。原生create/组绑定不是本地事务，即使本地rollback也不能假装account不存在。
6. 核验稳定经济资源/team/product、paid来源隔离、授权/商业许可/隐私、重复受益人。取得事实后本地同事务插resource+binding_epoch+epoch_lifecycle+mapping+credential ref，current_epoch延迟FK在commit满足。
7. owner、share_rule、consent/share policy在同epoch不可变；审核激活前冻结摘要。仅所有状态轴合格并原生enable回读才显示enabled；native能够调度不等于收益证据已完整。
8. 变更owner/rule/价格语义需stop→drain→关闭旧区间→新epoch→重新核验→enable，不能在线UPDATE。token刷新只新增credential版本，不新建经济资源或重发收益。

~~~text
assert allRoutesExcludeUngrouped && allProductionKeysHaveApprovedStandardGroup
assert quarantineNotReachable && paidIsolationProved && supplierConsumerIsolationProved
claim authorization_session
exchange → create only quarantine → setSchedulable(false) → readback
if any possible effect unknown: preserve barrier + original references + manual_hold
if review passes: freeze epoch snapshot → explicit enable intent → native readback
~~~

验收：人为延迟BindGroups时production Key仍选不到ungrouped；quarantine本身未绑完成仍不能可达；撤销与create竞争保持blocked；旧epoch迟到不能归现owner；同epoch改rule API被拒；缺paid/隐私证据不上池。

## 4. A03—A04：支付确认与 native add 履约

### A03｜批准 quote → 支付尝试 → 服务端实收确认

映射 FR-BILL-001/002/003/006。渠道默认mock，无正式商务/密钥/币种政策不创建可付款quote。

1. 服务端读取历史批准currency/fee/tax/退款/商品规则，以Decimal构造gross=net+fee+tax、execution_amount等；首版批准执行单位1:1，但现金gross与净服务额度可因批准费用不同而不同。用户只能选批准选项，不自行指定商户/净额。
2. quote冻结quote_id/version/digest/expires_at、consumer、币种、规则、商户及额度；API confirmation核对主体、期限、摘要。金融Idempotency-Key按03规范永久作用域唯一。
3. 本地建payment order（receipt/fulfillment双轴）和attempt固定merchant ref，冻结payload。外部创建支付也按single dispatch与unknown协议，不能浏览器成功页直接加额度。
4. webhook raw-body验签/认证、重放时窗、商户/订单/transaction/金额/币种/状态核对；缺可信字段先query原交易。恶意event不作为资金事实，保留脱敏安全审计。
5. 本地事务：inbox认领→consumer/payment根锁→insert唯一payment_receipt→post Dr清算/Cr预付→paid funding lot(pending_credit)→唯一CreditOperation(queued)→order receipt confirmed/fulfillment credit_queued→outbox/audit。所有本地事实一起commit。
6. 多event同transaction只一receipt；两个成功transaction不可忽略第二个。第二笔/过期/已取消的迟到收款记录unapplied现金负债+case，不按旧bonus或新价自动重复履约。pending/failed不能回退confirmed。

~~~ts
await localTxn(async tx => {
  await tx.claimInbox(verifiedEvent);
  await tx.lockConsumerThenPayment(order);
  const receipt = await tx.insertReceiptByProviderTransaction(verifiedFact);
  if (receipt.existed) return tx.returnOriginalEffect();
  if (!isExpectedFirstValidReceipt(order, receipt)) {
    await tx.postUnappliedCashAndCase(receipt); return;
  }
  await tx.postCashReceipt(receipt); // 可信收款事实即可记现金，不等native add
  await tx.createPendingPaidLotAndCreditIntent(receipt, frozenQuote);
  await tx.enqueueOutbox('credit.dispatch', receipt.creditOperationId);
});
~~~

验收：伪签名/错金额不post；客户端“确认成功”无服务端证据只pending；响应丢失/重复事件只有一收款+一credit intent；迟到/重复实收保留真实现金而不重复入额度。

### A04｜CreditOperation 单次 dispatch、TTL unknown 与 query intent

映射 FR-BILL-003/007。**关键故障窗**：原生余额变更后，GetUser/history/MarkSucceeded可能失败，故返回5xx并不证明未加款；TTL内换成同key也可能再执行。

1. 开启native_credit_write前核验实际coordinator、严格key模式、observe_only=false、原actor/route/HTTP method/body指纹、TTL、存储和金额兼容。只传Idempotency-Key不够。冻结contract_digest和credential version。
2. 消费主体ready、receipt verified、金额与quote/lot/currency一致。业务key只由原receipt生成，如credit.add/receiptUUID；notes只含非秘密业务引用。不set余额。
3. 短事务锁consumer→native op：若applied返回；若submitting/result_unknown或may_have_sent转query intent；只有queued/not_sent且未有first_send_at可认领。写first_send_at/replay_deadline、state=submitting、remote_effect=may_have_sent、lease_token后commit。
4. 事务外单次adapter.addBalance。可信成功/可信原成功回放核对原主体、金额、指纹后，短事务按token收敛applied，lot active、order credited，audit+outbox；不再记第二份现金。
5. 网络/5xx/超时/进程重启/回执不可验证：state=result_unknown，保留原key/actor/payload，fulfillment credit_unknown，processing_disposition=manual_hold，写query intent。绝不自动queued→重发；job retry只是到此判断。
6. query intent通过已核实能力或证据包确认原效果。unsupported保持manual_hold；history/余额变化只辅助，不凭absence/单次not_found当未加。TTL已过进入更强人工门禁，不能换key/actor重放。
7. 有可信终局definitively_not_applied且原执行链已关闭、旧worker不可能继续发、操作权限与审批齐备，才可在同原业务责任链批准恢复；原native key若已过有效语义不能自动复用，需单独受控补偿计划和唯一补偿引用，不能通过删旧记录“重试”。

~~~ts
const claim = await claimNativeDispatchOnce(operationId); // marker事务
if (claim.kind !== 'send_once') return progressQueryOrHold(claim.operation);
let outcome: RemoteOutcome;
try { outcome = await adapter.addBalance(claim.frozenIntent); }
catch { outcome = {kind:'unknown'}; }
if (isVerifiedOriginalSuccess(outcome)) await confirmAppliedWithLeaseToken(claim, outcome);
else if (isProvedNoEffect(outcome)) await recordDefinitivelyNotApplied(claim, outcome);
else await recordUnknownAndQueryIntent(claim, outcome); // 不调用第二次add
~~~

验收：原生加完而MarkSucceeded失败，不重复add；TTL后unknown无重发；admin actor权限变化不换身份重放；worker崩溃在发送marker后但未HTTP也保持保守待核实；query unsupported不调用虚构API；applied只激活对应lot。

## 5. A05—A07：轮询、扣费证据、货币镜像和资金批次

### A05｜原生 HTTP 全分页轮询、稳定 source 与候选经济去重

映射 FR-BILL-005/006/007。当前原生usage是page/page_size、日期桶+IANA timezone、排序的offset分页；不假装存在id游标/CDC。

1. 按instance generation、usage stream和分区领cursor lease；本地scan run冻结请求范围/上界/排序、源保留水位，记录每页。日期end语义由01准确映射，不将日期字段误作任意timestamp cursor。
2. 只读页采用raw lexeme无损解析。row.id/user_id/api_key_id/account_id/request_id保存原text，金额actual/total分别raw，不JSON.parse→Number。白名单计量字段和时间/合同摘要入不可变source。
3. (instance,source_row_key,digest)去重；同row key不同digest不覆盖，开conflict case并hold相关consumer。原生DO NOTHING不保证后续补全更新row，不能期待新event自动修复旧计量。
4. 经济候选键按固定版本(request_id,api_key_id)+instance generation，不能仅request_id，也不能按row.id每次产生财务效果。source与economic key一对多冲突需核验，不静默选最后一个。
5. 能证明consumer/native Key归属才建logical request；只有真实稳定attempt ID和开始/实际资源证据时建attempt evidence。只有最终account_id时仅候选source_account，**不虚构A失败/B成功的attempt链**。
6. 每页source+checkpoint提交后才推进本地observed position。还有continuation/offset页未完就是partial。排序漂移、迟到插入、源清理用重叠窗、成熟桶复扫和周期全补扫发现；扫完只scan_complete，不是金融完整。
7. 多轮无新增只是观察稳定；成熟时间/等待政策不能代替日志非原子缺口。source状态source_only→provisional→reconciled或held，不触发ledger post/earning。

~~~text
claim cursor lease
for each native page in frozen date bucket/order:
  fetch raw via HTTP → validate namespaced IDs, lexemes and limits
  transaction: append source if unseen; detect key/digest conflict; checkpoint page
  if page incomplete: remain partial
mark scan_complete only after observed pages exhausted
schedule overlap rescan, retain retention gaps; enqueue usage.verify, never debit directly
~~~

验收：同request不同Key合法保留；重复页无重复经济效果；native源清理/漏页不complete；usage actual_cost=0/无日志不宣称免费；source row可靠不升级原子receipt。

### A06｜原扣费证据核验、成熟边界对账与货币镜像 post 门禁

映射 FR-BILL-005/006/007、FR-SET-001/002。聚合对账是必要非充分；此算法默认产candidate/held。

1. 为consumer冻结核验窗口、原生版本、价格/组/模式政策。只纳入已支持的标准钱包billing_type，不把原生订阅套餐与上游Grok订阅混用。所有native credits/subtract/affiliate/兑换/赠金/其他调整入口必须关闭或全部可证实并纳入边界；未知入口使覆盖held。
2. 核对原始actual_cost与native Quantize8实际扣费口径。保存raw 10位投影、候选8位值与rounding规则证据；float64序列化边界差异不自行“按Decimal再算同价”判客户应补金额。
3. 同consumer核验期初/期末snapshot，live异步读跨时点不可直接减；需要停消费/边界drain证明、原credit无unknown、固定价/倍率/组、源扫描完整范围、已知counter变化及允许透支说明。
4. 必要等式：closing = opening + verified_add − verified_subtract − verified_consumption + approved_other_adjustments。candidate consumption总量可参与差异比较，但不能反向由余额差**分摊或猜造**每笔amount/account/beneficiary。
5. 原生消费超过实付本金时，不能把超出额伪成paid allocation/供应净额，不能负lot；保持差异held。如需合法客户应收，先批准合同、科目与receivable政策，本稿不自行确认债权。若总额不符、source/counter不可用、native负余额未批准、发生时间跨epoch不明：consumer allocation_state held，相关candidate/收益held，创建difference/risk case；不set余额、不BFF补扣、不编缺失usage。
6. 即使总额相等，仍检查逐笔原dedup/commit效果可证明映射、计费明细完整、同Key关联、source coverage与scope、实际扣款主体。只靠usage+balance等式不能排除抵消缺口，debit_verification authority=aggregate_reconciliation只能reconciled/candidate。
7. 只有逐笔事实链充分，verifier产生不可变verified判定（金额/货币政策/mapping/counter/coverage proofs），并经允许post gate或受控人工审批；人工不能补猜事实。token尚缺但扣款有独立充分证据时可以确认客户扣款、metering partial；供给归因继续held。
8. 按A07在consumer锁内分配来源；单币paid首版source完整才同事务post预付负债核销，billing_mirror posted、journal/projection/outbox一致。此处**不调用native消费subtract**。

~~~ts
const facts = await collectReadOnlyEvidence(consumerId, windowRef);
const necessary = verifyFrozenBoundaryTotalsAndCounters(facts);
if (!necessary.ok) return holdConsumerAndOpenDifference(facts);
const individual = verifyCommittedDebitMappingAndCoverage(facts);
if (!individual.proven) return retainReconciledCandidatesWithHold(facts);
await controlledVerificationApprove(individual); // 不允许单靠签名变事实
await allocateAndPostMirrorAtomically(individual); // A07; no native debit call
~~~

验收：aggregate相等但两笔相抵缺口仍held；native已扣无row不伪造row；扣款已核实token未齐客户可见已知金额/计量partial；纯HTTP未有逐笔证明时auto post/auto earning gate保持off，不显示“已结算”。

### A07｜CreditLot 确定性分配、迟到和来源守恒

映射 FR-BILL-004/008、FR-SET-002。首版active来源仅paid，bonus/compensation/subsidy/conversion保留结构但业务不开。

1. 已核实native add后lot才能active。核实mirror金额、consumer/货币政策/发生时间/order_key、冻结funding rule和窗口完整性；candidate不可消费lot。
2. 事务先consumer→mirror，再按lot.id排序锁全部候选lot；**选择优先级**按冻结FIFO(available_from,id)，与锁顺序分开。只有生效时可用且非held/过期/退款占用的余额参与。
3. 顺序remaining=max需求减，取min(need,lot.remaining)，写唯一allocation，原子remaining−x/consumed+x，CHECK恒等式。合计必须等于mirror amount；不够rollback并held，不把缺额默认为赠金/实付或负lot。
4. 同事务插draft journal/lines并post一次；更新allocation_state=allocated、mirror posted、outbox。相同mirror再执行读原合计/摘要返回，不以新allocation_version重发全额。
5. 迟到顺序可能影响旧来源时，不在线删除allocation重排。锁consumer设held，计算旧规则下差额proposal，经核实审批追加funding_allocation_adjustment和必要financial_adjustment；已发布/已出款仍保留历史，追索政策另审。
6. bonus将来启用必须另过原生执行顺序/确定发生序/到期/退款/补贴兼容测试，且“不退现金”“不自动分润”独立资格。未证明原生时序不能只按摄取时间混合消耗。

~~~ts
await localTxn(async tx => {
  await tx.lockConsumerThenMirror(consumerId, mirrorId);
  const lots = await tx.lockEligibleLotsById();
  const plan = fifoFrozenRule(lots, verifiedAmount, occurredAt);
  assert(plan.complete && sumDecimal(plan.parts).eq(verifiedAmount)); // Decimal.eq，不比较对象引用
  for (const part of plan.parts) await tx.allocateOnceAndMoveLot(part);
  await tx.postConsumptionMirrorOnce();
  await tx.assertLotAndMirrorConservation();
});
~~~

验收：消费/退款并发不超同lot；pending_credit无效；多条小额保留原精度累计；同mirror重复通知无二次核销；原生透支资金不足只held而非负lot或自动从他人本金补齐。

## 6. A08—A10：净额分润、周结与保留释放

### A08｜按已核实净实付计算供应应付

映射 FR-SET-001/002/004/005。无native完整attempt时不伪造。候选source.account_id不能自带原子扣费与实际贡献证明。

1. 前置mirror posted、资金分配完整、实际服务贡献可证明、resource历史epoch明确、合同/consent/paid隔离有效、原价/分润规则冻结、非本人及已知关联。缺任一保持evidence_pending/risk_held，仅备忘不post应付。
2. 同consumer的所有已识别供给者/关联者必须通过官方组强隔离；发现漏网关联，持有相关收益并case，不宣称所有未知关联已被识别。只事后不发收益不能代替调度前排除要求。
3. 以allocation的eligible paid部分为P；批准扣除费用/税费/退款调整为D；N=P−D。D缺依据、D>P或规则未批准则held，不自动截为0“看起来合理”。负向差额另走Adjustment。
4. 每实际贡献i取历史rule ratio r_i与weight w_i；sum(w_i)≤1，raw_i=N*r_i*w_i，按批准量化点得E_i；总E≤N。余差留批准科目/累计，不多发；split规则不允许一失败一成功各拿完整N。
5. 精确零消费/零净额/零分润要保留真实计量和资格记录，但不创建金额为0的journal line，不调用要求balance>0的native加减款；无现金效果的步骤以可审计no-op完成，不能为满足双分录而伪造最小金额。平台整响应缓存无新上游供给，探测/备用官方供给/订阅名义quota不产生分享用户正常收益；上游前缀缓存依冻结计价，不把total_cost乘供应rate当客户净额。
6. 正常应付业务唯一=(mirror,contribution_key,supplier)。rule/ownership版本作为证据，不放入防重键绕过重发；修正新financial_adjustment关联原earning。
7. 本地事务consumer→supplier→mirror/earning根，校验所有权重/金额合计，insert earning+Dr供应成本/Cr pending，post+outbox。资格eligible与accrual journal一致；证据held不假记成payable_hold。

~~~text
P = sum(eligible paid FundingAllocation)
D = approved traceable deductions
if missing proof or D>P: evidence_pending/held
N = P-D
for each verified contribution: raw=N*historical_ratio*weight
assert sum(weights)<=1 && sum(quantized earnings)<=N
create one effective earning per contribution+beneficiary; atomically post pending payable
~~~

验收：bonus不扩大P；total_cost/account_stats_cost不进入收益；换绑定/新event不再发；缺attempt/历史资源事实held；ratio/weight不合法拒绝而非静默截值；正常收益不超净实付。

### A09｜周结水位、held项、唯一确认与关账后调整

映射 FR-SET-003/004/006。建议Asia/Taipei周一00:00至下周一00:00左闭右开，**最终时区/归期/等待期/出账日全部按批准policy**；文档建议不是默认生产时间。

1. 生成batch冻结UTC period_from/to、timezone、currency、policy、revision和coverage digest，归期用批准发生时间，不用摄取时间偷移周；跨边界无可靠时间进入held清单。
2. 收集原生扫描水位、credit/subtract/payout未决、资金对账、原计费证据、收益/关联风险、源保留范围。page exhausted/两轮稳定只是source observation，不替代逐笔证据；没有记录不当0。
3. 按supplier构建manifest：eligible已post pending项、证据held备忘、已确认风险hold金额、缺口原因、原周期调整。批次ready_for_review需要覆盖与政策允许；未知不强塞本周总额。真实合格部分能否部分发布仍受批准政策，默认不绕过相关消费者差异。
4. preview不插有效settlement_lines、不占永久唯一引用。金额manifest校验gross=held+releasable，pending转hold/available的分区政策、现金可付、风险/准备金批准；政策TBD则不释放。
5. 审核通过后，supplier级事务预收齐earning/hold/batch/statement，按03全局锁序锁；比对coverage/snapshot/revision；INSERT唯一earning或adjustment settlement line，post pending→hold+available；冻结statement digest和published_at+outbox。
6. worker崩溃重跑相同引用无第二行；并发不同batch version也受earning唯一约束，不得通过改revision双结。batch全局closed前验证所有supplier分块manifest已确认或明确held/blocked，不能部分失败还显示全批成功。
7. 已关账出现旧期合格行/退款/拒付/归因纠错：新financial_adjustment引用原周期、earning/statement和reason key，按原规则计算差额；不改旧statement、原paid或当前owner。追索/实际现金追回独立，权限与合同TBD时不从无关余额扣。

~~~ts
const manifest = await collectAndValidateSettlementFacts(batchId);
if (!manifest.sufficient) return blockBatchWithHeldSchedule(manifest);
await reviewedSnapshot(manifest.digest);
for (const supplierPart of manifest.approvedParts) {
  await localTxn(tx => confirmSupplierPartOnce(tx, supplierPart));
}
await closeBatchOnlyIfManifestAccountedFor(batchId);
~~~

验收：周一边界只新周期；同earning并发重结只一有效line；源分页未完无“已全对平”；证据候选held与已确认风险hold分别列；七天到期不自动可提；关账后晚到新调整不改原单。

### A10｜风险保留的复核与部分释放

映射 FR-SET-005、FR-PAY-001/002。保留比例/期限/追索政策TBD，不设“七天自然释放”。

1. release任务只带hold_id、固定release_business_key和approval ref；DB重读原hold/currency、剩余未释放额、conditions、当前supplier/风险资格。
2. 时间满足仅是一个条件；核对未决拒付/退款/对账/关联风险、现金可付性及复核职责分离。没有政策不释放。
3. 锁supplier→hold→journal；校验amount≤initial−released，post Dr hold/Cr available，写reserve_release并增released计数；同事务audit/outbox。
4. 同key重放读原release返回；不同key也受剩余额限制。被驳回不删原hold，hold不是任意没收权。

验收：重复复核仅一次金额转移；部分释放不超过原hold；hold到期但新风险继续阻断；unknown出款不借此释放。

## 7. A11—A12：提现占款、单次发送、unknown与取消

### A11｜有效quote + step-up → 原子提现占款

映射 FR-PAY-001/002/003。首版人工审核；收款主体/渠道/地区/最低额/费用税费/复核阈值均TBD。

1. 校验supplier及受益人资料合格、step-up action digest、quote目的/版本/期限/币种/destination版本和gross=fee+tax+net。收款资料变动必须新quote重确认，不后台暗换。
2. 事务claim平台idempotency→supplier根锁→锁stepup并检查consumer/session主体关联→读取available投影和posted事实→验证gross可覆盖。
3. 同事务新withdrawal/reservation journal，将gross从available转reserved，stepup consumed、outbox审核意图、audit与idem原单结果一起commit。quote本身没有锁钱；不能先返回接受再异步抢占available。
4. 非可提pending/hold/客户本金/bonus不可凑gross。两个并发申请等待同supplier/account锁，第二个看到新available；不负可用。
5. 审核者不能申请人自审；审批绑定quote/destination/来源/风险snapshot digest、当前revision和所需复核阶段。只有原占款仍足额且证据未失效才能approved；新增风险在send前可阻断。

~~~text
BEGIN
 idem claim → supplier lock → quote+stepup+scope checks
 draft journal [Dr available gross, Cr withdrawal_reserved gross]
 post journal (negative available rejected atomically)
 insert withdrawal(reserved/review_required) + consume stepup + audit + outbox
COMMIT
~~~

验收：并发抢同available不双占；response丢失同key回原withdrawal；同key异destination冲突；pending/hold不能提现；金额/主体/手续费TBD时不执行。

### A12｜Payout single dispatch、结果归并和 send/cancel 竞争

映射 FR-PAY-003/004/005/006。真实Provider未选定时不假成功；所有现金调用默认单次。

1. approved时本地原子建唯一prepared attempt、原merchant_payout_ref、冻结payload/destination和send_fence、outbox。unresolved attempt partial唯一约束阻止第二条责任链；旧attempt终局未付且可证明不会付款后才审批新attempt。
2. worker短事务锁supplier→withdrawal→attempt，核对审批/风险/原reserved、quote、contract和send_fence。prepared/not_sent且order未取消才可submitting/may_have_sent；commit后单次Provider.submit。
3. 取消与发送竞争：若取消事务先锁到且attempt not_sent，撤销发送权(send_fence++)、outbox失效、attempt cancelled并post一次reserved→available；worker后续fence不符不发。若send marker已commit，取消只能cancel_requested，继续reserved，并做受控query/cancel请求；不能因为“HTTP还没返回”强解冻。
4. 受理accepted/processing不是成功。超时、5xx、进程中断、响应缺可信字段→result_unknown保留占款/原ref，enqueue resolve。只读query/有效callback/渠道结算证据核对同原ref、商户、收款版本、currency、net、fee等；单次not_found仍unknown。
5. default不再次submit。只有渠道已证实同key/同payload具有覆盖完整副作用窗口的幂等协议且有效期内，由明确policy批准同引用恢复时才可重发；native余额write不能借用这一渠道规则。审批旧worker未停或外部责任不明时仍hold。
6. 成功事实：inbox事件去重，payout_result transaction唯一；事务锁原order/attempt，核对已占款与净额上限，post Dr reserved / Cr现金、费用税款，order paid、attempt succeeded、resolution journal+audit+outbox。重复/旧failed不得回退或release。
7. 明确终局未付/不会再付的失败或取消证据才释放reserved一次；不以队列重试耗尽、TTL、quote过期或用户关闭代替。已paid后退汇是独立returned资金事实+adjustment，不能把旧paid改failed再立刻重打。
8. 真实渠道超额/冲突成功也必须保留现金事实，开case和单独异常分录，不简单因本地订单已paid丢弃第二笔；不得再次核销同占款制造负应付。

~~~ts
const permit = await claimPayoutOnceWithOrderFence(attemptId);
if (!permit.send) return resolveOrHoldOriginalAttempt(permit.original);
try { await channel.submitFrozen(permit.intent); }
catch { await markUnknownKeepReserved(permit); }
// 收到可信receipt后单独调用mergeVerifiedPayoutResult；不是fetch完成即paid
~~~

验收：send/cancel任何交错没有paid+release双效果；unknown不解冻/新ref重付；旧failed不回退paid；同tx不同event只核销一次；首次not_found继续占款；destination错配既不确认也不释放。

## 8. A13—A14：退款回收、拒付与三方对账

### A13｜冻结消费 → drain → 原生subtract回收 → 原路退款

映射 FR-BILL-008、FR-SET-004、FR-PAY-004语义。首版仅有资格的未消费实付本金原路退款；服务退款/赔偿/拒付另立事实，不混供应商提现。

1. 创建唯一refund case关联原payment/receipt/lot/消费者/规则，校验退款资格期限、原成功收款和已退款/争议总量，防主动退款与chargeback双赔。政策TBD不发现金。
2. 持久consumer control barrier，禁止新充值履约/Key变更干扰窗口；用已核验native stopConsumer/禁Key等能力停止**实际所有入口**的新消费，回读和路由测试。只设本地consumer字段不会阻止直反代，不能视为freeze完成。
3. 等待/核验在途drain、usage补拉、原生counter/余额边界和全部credit/subtract意图终局。原生没有精确在途证明时，“等N秒”只是等待目标不是证明；无法证明安全即manual_hold，保持限制，不先退现金。
4. 在consumer根锁内，按lot.id锁符合资格的paid来源，核实未消费金额/来源链/发生序；写refund_lot_reservation，将remaining转refund_reserved。消费分配/另退款竞争同锁；sum不能超initial。
5. 用固定CreditOperation direction=subtract建立回收意图，金额/原consumer/native actor/key/notes冻结；事务外single dispatch原生增量subtract。管理subtract的非负守卫不是跨服务freeze原子证明；仍必须有步骤2/3。禁止set余额回收。
6. subtract结果未知：case result_unknown/manual_hold保留lot预留和消费屏障，走原query intent；不发现金、不盲重subtract。因原生余额不足明确拒绝也不随意减退款额或猜欠款，重新核验差异。
7. 核实原subtract已执行且来源金额守恒后，funds_controlled；同本地事务Dr consumer prepaid / Cr refund_payable，冻结退款merchant ref与原支付渠道，创建refund_attempt和outbox。
8. 渠道退款默认once，成功证据核对原交易/currency/amount后post退款应付核销、lot refund_reserved→refunded、case confirmed。unknown保持退款应付/原ref，不换key再退。
9. 如果额度已回收但退款确定失败/用户取消，不能只解lot预留让平台与内核错位。按批准选择继续原退款责任，或创建**独立受控恢复额度补偿**（引用原subtract、唯一补偿链、single-dispatch），核实补回前不恢复可消费。不存在“把本地remaining改回去就等于native已加回”。
10. 解除barrier仅当相关native控制/资金责任/来源和风险全部核实；退款未决保持有解释的限制。已消费退款/拒付关联原allocations/earning/statement/paid，按批准合同新增调整、合法追索或平台损失，不挪用其他客户本金，不删已paid。

~~~text
refund requested
 → persistent consumer barrier → native stop confirmed → proved drain + boundary recon
 → reserve paid lots (local atomic)
 → fixed subtract intent → single dispatch
   unknown => hold, NO cash refund
   verified applied => refund_payable + stable channel refund intent
 → channel once → verified cash refund => consume reservation to refunded
failure after reclaim => retain liability OR explicit verified recredit compensation, never local-only release
~~~

验收：消费与退款并发不超lot；本地freeze但native仍可调用则阻断退款；drain无证据不因60秒到期放行；subtract unknown不退钱/不重subtract；通道unknown不重退；已回收却取消不可直接恢复local lot；周结后拒付保留历史paid及合法调整链。

### A14｜渠道—平台账本/批次—原生执行额度三方对账与调整

映射 FR-BILL-007/008、FR-SET-004/006、FR-PAY-004/005/006。

1. 冻结run scope/time/currency与各源as_of、page/range、源保留边界、contract版本。分别采渠道收款/退款/出款结算证据，平台posted journal/lot/allocation/应付位置，原生余额/counters/source扫描；不能比较跨时点就断言现金短缺。
2. 平台内部不变量：每journal借贷相等；balance=posted lines重建；lot守恒；mirror allocations合计=verified amount；earnings≤合格net且权重≤1；settlement line唯一；pending+hold+available+reserved与未核销应付一致；已paid不能仍在reserved。
3. 收款侧确认transaction唯一与实际现金：渠道实收−实际退款/拒付/费用/在途=平台清算/现金与责任；重复/迟到实收在unapplied列表。出款侧核对reserved、attempt原ref、实际success/return和现金凭证，unknown不作已付或失败。
4. native侧必要式按A06比较同边界opening + verified add − verified subtract − verified consumption + approved other = closing；native负余额、source日志漏/0、dedup不可见、精度误差分别列差异，不直接由balance差生成某笔消费或供应收益。
5. 无continuation且本次读取已完才能source scan_complete；源不可用/发生缺口/清理/异步在途就run partial。即使总额相等仍列逐笔/attempt覆盖局限，不能对外发布“所有账务绝对完整”。
6. 为未解释非零差异创建永久difference_key+case，标影响consumer/supplier/mirror/statement/withdrawal、原证据与owner，相关释放/退款/出款阻断；不默认金额容差，不set余额掩盖。
7. 修复先核查原操作链：若native已add平台缺确认只补原确认；遗漏本地source补证不再加/扣；已posted错误新adjustment/reversal，唯一reason key保留原单。恢复外部副作用需可信未发生证明和批准，禁止“为对平先发一次看看”。
8. 核实修复后新run/证据指向原difference，状态resolved需resolution proof；人工审批并不使未知自动归零。已出款追索/未收现金与账务差额分开。

~~~ts
const coverage = await fetchAllSourcesReadOnly(runScope);
const internal = validateLedgerLotsAndPartitions(coverage.platform);
const necessaryExternal = compareChannelAndNativeBoundaries(coverage);
await persistRunAndDifferences(internal, necessaryExternal, coverage);
for (const difference of unresolvedImpactingFunds()) await holdAffectedReleaseScope(difference);
// 不存在 setNativeBalanceToExpected()、synthesizeUsage() 或按差额补扣消费者
~~~

验收：page仍有continuation不complete；平衡差额不同consumer不相抵；余额正好相等但逐笔缺口仍held；原add确认补回不再发送；调整引用原周期且reason重放不双补；拒付/退款/出款unknown不按日清零。

## 9. 故障注入与验收矩阵

以下是实现阶段测试要求，不是本轮执行结果。验收ID保持[财务需求](<../requirements/03-financial-rules.md>)原AC；新增行是技术故障场景，不另发一套FR。

| 故障点 | 恢复动作 | 禁止效果 | 关键验收 |
|---|---|---|---|
| 支付事务commit后relay宕机 | DB outbox恢复同operation | 新收款/新credit | AC-BILL-003-A |
| native add已改余额GetUser/MarkSucceeded失败 | 原op result_unknown，query/held | TTL内盲同keyadd/TTL后换key | AC-BILL-003-B/C |
| native coordinator nil/observe_only=true | write gate关闭 | 只凭header声称幂等 | AC-BILL-003-C |
| send marker后进程崩溃但其实未发 | 保守unknown待查 | 把lease超时当未发 | AC-PAY-004-A |
| usage有行但commit结果不明 | source/candidate，不post | 自动扣预付/分润 | AC-BILL-005-A/E |
| native已扣但日志缺行/置0 | difference+held范围 | 伪造usage/attempt/免费结论 | AC-BILL-005-C |
| aggregate相等但有抵消遗漏 | 核验逐笔coverage，不自动升verified | 余额差分摊给account | AC-BILL-007-C |
| offset分页漂移/源清理 | 重叠复扫/标gap | 一页空就全完整 | AC-BILL-007-A |
| FIFO选择与退款并发 | consumer/lot统一锁，守恒 | 负lot/重复退款 | AC-BILL-004-C/008-A |
| resource create在BindGroups前可见 | 全standard group路由隔离测试，不能证明则off | quarantine=atomic false | FR-SUP-003/005、AC-SET-001-C |
| owner/rule变更+旧usage迟到 | stop/drain新epoch，旧归属核验 | 读当前owner填历史 | AC-SET-001-A |
| bonus尚未验证混合顺序 | feature off，拒发可消费赠金 | bonus洗paid或提现 | AC-BILL-004-A/B |
| 周结并发、worker中断 | 唯一earning/adjustment line+supplier分块 | 重复结算/原地改旧单 | AC-SET-003-B/004-A |
| 风险准备金过了一个星期 | 全条件复核，不自然释放 | 七天替代拒付期 | AC-SET-005-B/C |
| 两笔提现竞争同available | 同supplier/account原子post | 负available/双占 | AC-PAY-002-A/B |
| payout send与cancel交错 | order fence+may_have_sent门禁 | paid且available恢复 | AC-PAY-006-A/C |
| 原出款unknown首次query not_found | 保原ref/原占款 | 新ref第二次打款 | AC-PAY-004-A/B/C |
| 旧failed晚于paid或金额主体不符 | 不回退/不释放，case | last notification wins | AC-PAY-005-A/B/C |
| refund subtract unknown/通道unknown | 控制lot/barrier/退款应付 | 先退现金/重复subtract或refund | AC-BILL-008-A/C |
| 退款失败但native已回收 | 明确责任或独立recredit补偿核实 | 只改local remaining | AC-BILL-008-A/C |
| 队列重复、Redis丢失、old worker晚写 | DB幂等+lease_token/revision检查 | 队列ID当永久金融幂等 | AC-BILL-003-A、AC-PAY-003-B |
| 篡改payload主体/导出owner | DB重读scope/权限拒绝 | 任务绕过页面权限 | AC-SET-006-A/B/C |
| Decimal超精度/nativefloat漂移 | 入站拒绝或evidence held | 展示round后静默抹差/客户欠款 | AC-BILL-006-A/B/C |

## 10. 交付范围、实现检查和跨文档对齐

本稿共 **14 条编号算法 A01—A14、18 类 job**，不把通用outbox协议额外计成一条金融算法。开发代码应分别落Identity/Supply/Payments/Credit/Usage/Funding/Ledger/Earnings/Settlement/Payout/Refund/Reconciliation模块，不新建“万能worker”直接操作所有表。

实现门槛：

1. 所有外部写经过统一FrozenIntent+single-dispatch状态机，不在通用BullMQ attempts配置里隐式重发。
2. localTxn只包本地SQL，post_journal最小权限、scope检查和不可变入口落实后才可生产；[SQL 建议稿](<contracts/platform-schema.sql>)本身不是runtime-ready migration。
3. Worker payload全部schema/版本验证；dead-letter/manually-held task保留原引用和恢复case，不自动清零unknown。
4. financial post与cash/provider outcome分别以真实证据确认；HTTP200、queue done、平台state成功均不能替代原交易。
5. [06 API契约](<06-api-and-adapter-contracts.md>)统一operation_id/quote_id/version/digest/expires_at/destination_version、公开effect_state；本稿内部remote_effect不混入公开枚举。
6. [03 数据设计](<03-data-model-and-ledgers.md>)统一consumer_id/resource_id/binding_epoch、实例generation、source_row/economic key、currency政策、幂等摘要、锁序和66表字段；业务算法不得另造一套余额或owner时间线。
7. [原生证据](<evidence/native-billing-audit.md>)中仍未证明逐笔HTTP收据/完整attempt；自动金融post和收益释放维持门禁，不能为了让demo显示收益就把source_only改eligible。需求完整attempt/零透支的差异由lead持续登记。
8. 工程poll/lease/retry目标不是财务等待期或实测吞吐；币种、scale、分润、准备金、手续费税费、最低额、归期/等待期、退款资格、源保留期和未知升级时限仍TBD。
