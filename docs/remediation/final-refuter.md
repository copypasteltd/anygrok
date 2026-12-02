# v0.5 最终独立反驳核验（有界源码）

**3条P1 confirmed_source；无已确认P0、重复cash或远程权限绕过。** 三条均是生产PG+默认独立verifier真实caller的可推导integration死路，不是把“PG未验收”泛报为缺陷。未运行target、tests、build、browser、真实服务、网络或虚拟化；未读运行时secret。只写指定两份报告。

> 并行修复提示：lead已接手credit typed financial_claim，亦收到Key/余额链问题。以下结论针对读取的源码快照，不宣称补后仍存在；验收前需回读补丁及其最小回归。

| ID | 优先级 | 判定 | 当前具体缺陷 |
|---|---|---|---|
| FINAL-REFUTER-01 | P1 | confirmed_source | credit worker claim 缺少独立 normalized proposal，生产PG在加款前拒绝提交 |
| FINAL-REFUTER-02 | P1 | confirmed_source | native Key claim 写fixed_plan却不写mapper要求的intent，生产PG在native Key创建前即失败 |
| FINAL-REFUTER-03 | P1 | confirmed_source | native余额GET为记录观察而改consumer，触发经济unit但无proposal，导致合法余额查询失败 |

## FINAL-REFUTER-01 — credit worker claim 缺少独立 normalized proposal，生产PG在加款前拒绝提交

**影响：** 真实已收款订单不能由现有生产worker自动送出native额度同步。不是重复加款；恰好安全失败在外写之前。内存/文件测试不经过这一独立PG verifier链，可能全部通过仍漏掉。

**证明场景（静态，不执行）：**
1. 使用标准native credit profile与已批准policy、可信consumer和排队credit。
2. tick→runner.runOnce→裸transaction→claimFinancialJob改creditOperations。
3. mapper生成非空unit；PreparedUnitHttpPort没有proposal可登记，verifier拒绝prepare，业务事务不commit。
4. NativeRunner在获取claims之前抛出，addBalance尚未调用；下个tick仍queued并重遇相同阻断。

**反证：** operations本身有isDispatchOnlyChange豁免，但creditOperations的changed映射没有相同豁免，仍产生unit。provision已使用withNativeNormalizedProposal，不能据此认为credit自动继承。正常payment_claim已有context，只保护payment worker，不包credit profile。

**最小修复：** 为credit增加窄化financial_claim typed proposal context，verifier用原operation+financialPolicy+claimFinancialJob复演；复用现有helper捕获固定now/id，禁止通过放宽全局normalized gate修复。claim完成和后续unknown/receipt也分别核对context。

**安全回归建议：** 受控测试让标准createNativeWorkerRuntime使用真实PreparedUnitHttpPort协议的内存verifier桩或隔离PG store，排队credit后必须先prepare成功才出现唯一addBalance；故障重启仍仅query_original。此次未执行。

**独立来源：**
- [apps/worker/src/main.ts:15-23](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L15-L23>)：native生产入口使用PostgresStore，并调用factory返回的tick。
- [apps/worker/src/native-runtime.ts:77-79](<D:/dev/copypaste/anygrok/apps/worker/src/native-runtime.ts#L77-L79>)：claimBatch仅p===provision；credit使用裸claim回调。
- [apps/worker/src/native-runner.ts:214-218](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L214-L218>)：未配置claimBatch时调用普通store.transaction，无NormalizedProposalContext。
- [packages/domain/src/financial-jobs.ts:173-191](<D:/dev/copypaste/anygrok/packages/domain/src/financial-jobs.ts#L173-L191>)：credit claim改变creditOperations.status/remote_effect和operation发送状态。
- [packages/db/src/normalized-operational-mapper.ts:16](<D:/dev/copypaste/anygrok/packages/db/src/normalized-operational-mapper.ts#L16>)：对任何changed creditOperations均c.add credit_operations，并派生policy/consumer；不是dispatch-only豁免。
- [packages/db/src/postgres-store.ts:223-229](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L223-L229>)：产生非空unit必须prepare，并且仅带当前AsyncLocalStorage proposal。
- [packages/db/src/prepared-unit-port.ts:15-21](<D:/dev/copypaste/anygrok/packages/db/src/prepared-unit-port.ts#L15-L21>)：无proposal时不会POST/proposals，只POST/prepare-unit。
- [packages/db/src/normalized-verifier-service.ts:18-19](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L18-L19>)：没有同unit ID的已登记proposal即AUTHORITATIVE_PROPOSAL_REQUIRED_OR_STALE。

**并行修复状态：** lead已确认收到，并已指派native/storage补typed financial_claim；本项是补前源码快照，不作为补后仍存在的声明。

## FINAL-REFUTER-02 — native Key claim 写fixed_plan却不写mapper要求的intent，生产PG在native Key创建前即失败

**影响：** production PG无法通过现有facade创建Key；同样operation结构用于update/revoke导致相同映射缺字段。用户有合法原生访问能力也无法完成控制面动作。

**证明场景（静态，不执行）：**
1. active消费用户已有ready native映射、有效app session、已通过createKey step-up和native key写policy。
2. POST createKey进入facade.#write，先创建本地operation/key草稿。
3. PostgresStore派生native_operations时intent={}，f(intent,native_actor_ref)抛MAPPING_REQUIRED；若前置namespace不足可能更早拒绝，同样不会到native POST。
4. claim不commit，client.createKey不被调用；不是许可未通过或native端点unsupported。

**反证：** fixed_plan确实保存了user actor/native idempotency等部分事实，但mapper明确读取op.intent而非fixed_plan；没有fallback。新operation不存在before，因此dispatch-only豁免不能救场。内存store跳过normalized映射，不能反驳。

**最小修复：** 给facade写命令增加由可信mapping/runtime binding推导的正式intent映射（含真实credential version与contract digest，不能填占位值），并接窄typed key claim/result verifier proposal或复用已审engine语义。先补字段后仍须防止无proposal造成第二层阻断；不要只跳过native_operations mapper。

**安全回归建议：** 最小回归在业务callback后直接走createNormalizedStoreUnit确认claim所需列齐全，再走PreparedUnitHttpPort实际协议复演；prepare失败不得外写、成功最多一次。此次未执行。

**独立来源：**
- [apps/api/src/app.ts:64-79](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L64-L79>)：native facade经assertOperationAccess后先执行，发生在通用engine NormalizedProposalContext之外。
- [apps/api/src/native-control.ts:320-348](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L320-L348>)：claim transaction创建native create_key/update_key/revoke_key operation；只有fixed_plan与intent_digest，无intent。
- [apps/api/src/native-control.ts:340-346](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L340-L346>)：创建operation后没有intent.native_actor_ref/credential_version_ref/idempotency_key/native_contract_digest。
- [apps/api/src/native-control.ts:353-357](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L353-L357>)：只有上述transaction成功才调用client.createKey。
- [packages/db/src/normalized-operational-mapper.ts:15](<D:/dev/copypaste/anygrok/packages/db/src/normalized-operational-mapper.ts#L15>)：新create_key operation不属于existing dispatch-only，取intent=o(r.intent)并要求四个映射字段。
- [packages/db/src/normalized-mapper.ts:7-9](<D:/dev/copypaste/anygrok/packages/db/src/normalized-mapper.ts#L7-L9>)：undefined object变空对象，field为空即mappingRequired。
- [packages/db/src/postgres-store.ts:223-225](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L223-L225>)：business callback后在commit前createNormalizedStoreUnit。

**并行修复状态：** 已单独通知lead；未观察补后源码。

## FINAL-REFUTER-03 — native余额GET为记录观察而改consumer，触发经济unit但无proposal，导致合法余额查询失败

**影响：** 正常本人余额GET在生产PG依赖链下失败；不仅UI能力隐藏问题，也不是上游native不可用。实际金额仍未作为财务凭证入账，不产生cash损失。

**证明场景（静态，不执行）：**
1. 已有ready映射的合法用户请求consumer balance，native client成功返回本人余额。
2. 本次observed_at与上次不同或首次无native_balance_observation。
3. 写consumer observation生成unit，无可加载proposal；独立verifier拒绝，API无法到return余额。

**反证：** 观察字段不是经济事实，本意安全；但现有changed消费者映射按整个row触发，不能以类型语义声称没有unit。若完全相同observation且同now则可能无变更，但正常时间推进即触发。demo/memory不经过此门禁。

**最小修复：** 最窄修复是余额GET直接回传白名单native observation，不把此临时观察写入consumer经济aggregate；若需持久化，放入已明确分类为non-authorizing的观察记录并用独立诊断投影，或提供窄typed read-observation复演。不要伪造financial receipt或放宽source gate。

**安全回归建议：** 余额GET用生产store接口链，native返回200时即使无command proposal也能安全返回且不得产生经济unit/journal；若选择持久化则显式测试观察类型。此次未执行。

**独立来源：**
- [apps/api/src/app.ts:75-79](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L75-L79>)：native facade运行位于engine context之外。
- [apps/api/src/native-control.ts:197-203](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L197-L203>)：native GET成功后先transaction更新consumer.native_balance_observation，再return余额。
- [packages/db/src/normalized-finance-mapper.ts:11-13](<D:/dev/copypaste/anygrok/packages/db/src/normalized-finance-mapper.ts#L11-L13>)：任何changed consumers调用c.consumer，即使仅观察时间/余额字段变动。
- [packages/db/src/normalized-mapper.ts:19-30](<D:/dev/copypaste/anygrok/packages/db/src/normalized-mapper.ts#L19-L30>)：changed比较完整JSON；consumer派生policy_versions/currency_policies/consumer_accounts，故非空unit。
- [packages/db/src/postgres-store.ts:225-229](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L225-L229>)：非空unit要求independent prepare，当前facade无context。
- [packages/db/src/prepared-unit-port.ts:15-22](<D:/dev/copypaste/anygrok/packages/db/src/prepared-unit-port.ts#L15-L22>)：没有request.proposal不会先保存proposal。
- [packages/db/src/normalized-verifier-service.ts:18-19](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L18-L19>)：缺proposal拒绝prepare。

**并行修复状态：** 已通知lead，未观察补后源码。

## 未成立的严重候选

- **not_confirmed**：unknown重试会再次发送cash POST。未发现由timeout/404/unknown直接重置not_sent或换键重POST的可达路径。未穷举全项目。
  - [packages/domain/src/financial-jobs.ts:177-192](<D:/dev/copypaste/anygrok/packages/domain/src/financial-jobs.ts#L177-L192>)：first_send/remote_effect/status任一非初态仅query_original。
  - [apps/worker/src/payment-runtime.ts:63-73](<D:/dev/copypaste/anygrok/apps/worker/src/payment-runtime.ts#L63-L73>)：durable claim先commit后network，mode来自domain。
  - [packages/domain/src/financial-jobs.ts:195-200](<D:/dev/copypaste/anygrok/packages/domain/src/financial-jobs.ts#L195-L200>)：unknown不释放占款，终态不回退。

- **not_confirmed**：receipt ingress只校验自身verified布尔即可入账。已存在真实独立签名+lookup边界；仅签名与否不证明source事实，具体source adapter审查所读NativeSourceAttestor确做独立readback，不泛报自签。
  - [apps/api/src/receipt-ingress.ts:26-40](<D:/dev/copypaste/anygrok/apps/api/src/receipt-ingress.ts#L26-L40>)：原始bytes Ed25519、allow kinds/env/time、original persistence、固定证据ID+digest。
  - [packages/db/src/normalized-verifier-service.ts:31-32](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L31-L32>)：原receiptMetadata对独立lookup的rawDigest/issuer/event复核并纯域复演。
  - [packages/db/src/normalized-source-port.ts:11-15](<D:/dev/copypaste/anygrok/packages/db/src/normalized-source-port.ts#L11-L15>)：独立服务再次校验原始receipt。

- **not_confirmed**：旧native facade绕过角色校验仍然无条件存在。旧报告R8不能直接迁移到v0.5；未报告新权限旁路。
  - [apps/api/src/app.ts:62-75](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L62-L75>)：当前在facade前调用assertOperationAccess。

## 覆盖与限制

已追踪API原receipt→独立source persistence→domain共享transition→normalized verifier重放→PG prepared apply，以及payment/native runner claim→network→outcome。搜索记录与完整所读范围见[JSON](<D:/dev/copypaste/anygrok/docs/remediation/final-refuter.json>)。

- 未跑target/tests/build/browser/真实服务或PG；父代理正在跑的结果未冒充独立验证。
- 未审全体SQL security-definer、全部授权与付款provider adapter实现，不作全安全通过结论。
- 未复查并行修复后的源码；credit补丁已由lead接手，余额/UI/audit等也可能继续变化。
- 未验证生产凭据/env/issuer部署，不重复PGnotrun等外部门禁为新漏洞。

**本轮不是完整安全审计，也不表示65gap全关闭。** 保留unknown、门禁关闭和native unsupported仍是正确选择，未建议fake实现或绕过独立verifier。
