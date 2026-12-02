# Native remediation phase 2 — Key saga / actual supply executor

日期：2026-12-02。此页追加，不覆盖[阶段一记录](<native-phase1.md>)或任何历史 review。所有执行均本地合成；没有真实 native/上游/支付/凭据，未 install、未 Docker/WSL、未访问内核 DB。

## 最终验证

- **11 个测试文件，135/135 PASS，exit 0**，maxWorkers=1/minWorkers=1，含实际 NativeSub2ApiClient + injected fetch、事务外网络、独立 Node 子进程、重建 runtime/restart fixture。
- 完整结果：[native-phase2-tests.json](<native-phase2-tests.json>)；W18 独立子集：[native-key-phase2-tests.json](<native-key-phase2-tests.json>)，4 文件 93 PASS。
- 两个 scoped source no-emit typecheck 均 exit 0：[Key 配置](<native-key-typecheck.json>)、[供给配置](<native-supply-typecheck.json>)。未运行全仓 build/formatter；不以旧 dist 代替源码。
- 135 是当前冻结组合测试总数，**不是新增 135 项**；阶段二新增 Key 12、actual isolation HTTP 4、abort executor 3。
- 外部未测不能写 PASS。真实 native DTO/缓存传播/在途 drain/disabled-user 委托认证/scoped-admin 准入仍须批准隔离实例验收。

## W18 原生字段事实与支持子集

先读固定提交 f53641e53c8da5efd959595c1eac696bdc0a3a57 的本地已归档源码证据，不访问网络：

- [Key handler 原文摘录](<../technical/evidence/native-contracts-source-excerpts.json#L130-L164>)：Create 支持 name、group_id、ip_whitelist/ip_blacklist、quota（原生 USD 服务单位）、expires_in_days、原生窗口金额；Update 支持 status active/inactive、IP、quota、expires_at（RFC3339，空字符串清除）。
- [原生 Key 说明](<../technical/01-native-sub2api-contracts.md#L138-L164>)：普通用户 JWT owner 校验；name marker 不是唯一 proof；native wrapper 不能推出 crash 后安全重发。
- [平台轮换需求](<../technical/04-identity-keys-and-authorization.md#L68-L85>)：新旧引用并存、无默认无限 overlap、回读后才称失效。

实现的执行子集：

| 字段/能力 | 源码行为 | 保留限制 |
|---|---|---|
| expiry | signed scope native.key.expiry；创建用有界 expires_in_days，然后一次 PUT exact expires_at + 独立 readback；更新可 exact date/clear，非法/过去/过远日期拒绝 | 真实 expiry 执行边界/缓存仍未外测 |
| IP allowlist | signed scope native.key.ip_allowlist；最多32项、不重复；单IPv4/IPv6或IPv4 CIDR严格验证；create/update传原生 ip_whitelist 并 exact sorted readback | 不支持主机名/任意pattern；无 scope 明确拒绝，不静默丢字段 |
| expires_at / last_used_at DTO | 严格 optional RFC3339/null 映射；公开DTO显式 null 表示源未提供；manifest digest 作为 effective_policy_version_id | 现有归档没有完整 APIKey DTO 正文，因此不把“字段可能有”写为 source 已全核；生产必须相符 fixture/签名门禁 |
| quota / budget / 逐model | 未开放普通 KeyPolicy budget；access profile仍仅当前批准 standard group | 原生 quota 是 USD服务单位，不等于客户收款币种/硬并发预算；无每Key modelallowlist已核route，继续 unsupported，不能称完整支持 |
| approved_overlap | 显式 unavailable | 未实现批准的用户迁移窗口，不默认无限重叠 |

## Key 创建未知与原单恢复

- 首次创建前固定 platform operation、原 actor/idempotency、namespace、用户显示名、原生 name marker 与 plan digest。
- marker 为服务端 agk_<operation_uuid>；显示名仍单独保留。native name可变/非唯一，**绝不凭列表名字自动认领**。
- 收到原成功 write receipt 时只保留 non-secret native ID/owner/group/marker/source hash，并独立全页 readback；回读丢失可在重启后按原 ID 恢复，不重新 POST。
- 连原成功 receipt 都丢失时，需可信 registry evidence：kind=native_key_mapping、subject=原 operation_id、target=原 intent_digest、environment/instance/epoch exact，methods native_http_verifier 或 independent_reconciliation。payload 必须 exact：operation_id、native_user_id、native_key_id、group_id、marker、command_digest=固定plan摘要。之后再验证原 owner/group/marker/known status。
- 错 owner/namespace/marker/plan digest 或未获 proof 的唯一名字都继续 result_unknown。充分 mapping 但限制回读不符时只能受控 revoke，不允许 enable 或 secret delivery。
- 已可能发送的 update/revoke 只独立读回原对象，匹配原目标后完成原 operation，绝不重发旧 PUT。
- 原 secret 已由当前 actor 安全取得且尚在 TTL，使用独立 NATIVE_KEY_DELIVERY_ENCRYPTION_KEY 的 AES-GCM 密文持久化；AAD绑定 key/user/session/expiry。重启仍仅原 session、step-up、一消费交付；过期主动移除 ciphertext。普通列表、导出、operation不发 secret。
- 如果明文本身未收到，mapping proof不能制造明文；提供已核映射后的受控撤销，不开放长期历史秘密找回。

## rotateKey 持久双引用 saga

1. 校当前 consumer/supplier role、owner/namespace、If-Match、intent-bound step-up、固定 idempotency；保存 oldKey/newKey 双引用、每阶段固定 dispatch ID、原 session、plan digest、有限 deadline。
2. 新 Key single-dispatch 创建（固化最长一天原生expiry安全上界），独立 new owner/group/marker/status 回读；未交付的新 Key 不依赖前端刷新“完成”。
3. exact expiry配置再独立读回，然后旧 Key single-dispatch inactive，**再次独立读 old inactive/new active**。
4. 只有旧失效已观察后，新 Key 才在平台 active并可交付；Operation.result_ref指新 key，旧引用和历史永不覆盖。
5. 成功回执丢失/进程重建仅续原阶段或查询，不重POST/旧PUT；缺secret或deadline过期，对原已知新 Key另发一次补偿撤销，再读回。旧撤销尚不明确则保持人工责任，不假定旧仍可用。
6. 不能证明原创建时需上节 mapping proof；无 secret但原新对象已证实时先撤销新对象，不“安全重建”第二把。

**当前可用范围需明确给用户**：revoke_old_after_new 是服务端立即完成旧停用，不包含任意迁移重叠；替换 Key 到期为旧期限与创建时一天安全上界中更早者，无原期限时最多一天。公开 policy反映真实生效 expiry，而不是宣称无限沿用。只有 signed native.key.rotation + native.key.expiry + 配置独立deliverykey才开放；缺配置保持 off。真实原子无组/缓存/expiry行为尚待外验。

## 实际供给相关消费者隔离 executor（不是只定义domain module）

已接实际 NativeSupplyExecutor 与生产 resolver：

- supply_consumer_stop：stop前取得且绑定 exact related consumer/nativeUser/namespace 的委托会话；单次 PUT user inactive，GET证明flag；**另需独立 drain/cache证据**才可推进。
- supply_consumer_inventory：实际全页 GET /keys，每页 owner、total/pages/page连续、总数/key唯一性核验；每页注册绑定 commandDigest 的 supply_consumer_keys_page 证据。101 keys 合成测试读两页；offset totals漂移 quarantine。
- supply_consumer_groups：原 consumer allowed_groups=[official]、restrictPublicGroups=true，独立 user GET仍 inactive。
- supply_legacy_key_migrate：原 inventory每把 exactnativeID 单次 PUT official + inactive，独立完整 reread证明，绝不重新 enable。
- supply_isolation_readback：全 user/key 再读，完整集合一致；独立 group-enforcement/propagation 证据全部满足后调用 domain typedapply。最终 consumer/user/keys仍 disabled、barrier保留，不伪称能重新调用。
- relatedness来自领域冻结审批/经济主体图，不把“当前supplier角色”当所有关联人；合成测试真的迁移 owner和related Bob两主体。
- signed scope native.supply.isolation + native.user.delegate限制供给进程新增 userPUT与delegatedkeyGET/PUT，普通profile不能调用。
- **native user inactive可能令原JWT/登录/Key管理被拒**；实际401保持held（有负测），没有绕认证、伪造JWT、临时重新启用user。进程重启无法重取已禁用主体session时同样 held待权威恢复，不声称 native 满足此部署组合。

## 授权 abort 实际补偿

- supply_abort_resolve 只消费独立原 operation/dispatch/command/namespace、original_execution_closed 的终局 receipt；列表无候选/404不构成 no_account_created。
- 已知原account：另一次单发stop + GET owner/type/group/flag核实。
- local handle删除：实际秘密存储 delete + get absence；只注册 local_destroyed事实。若native account持有凭据，仍 native_credential_destruction_pending、result_unknown；不能把本地文件删除称上游grant撤销。
- 独立 no_account_created proof且无外部账号的中止可终局cancel，upstream revocation仍pending，不伪造revoke端点。

## gapId 更新（源码与外验分列）

| gapId | 本轮变化 | 仍保留事项 |
|---|---|---|
| GAP-017 | 创建未知原plan/marker/充分mappingproof→恢复原ID→可控revoke；原receipt+encryptedsecret可重启一次交付，绝不凭name猜 | 真实 original-operation provenance来源/操作者证据接入需外验 |
| GAP-018 | 深链本人详情+可选expires/last-used/生效manifest版本；source缺字段显式null | 完整原生DTO source/external fixture与真实最近使用刷新未验 |
| GAP-021/277 | 阶段一终局revoked/unknownenum/independentreadback保留并回归 | 真缓存/执行失效未验 |
| GAP-022 | 实际rotateKey双引用saga、deadline、encryptedone-time delivery、restart、lostreply、补偿，不再demo-only | approved_overlap未开放，当前缩小替换期限policy需部署批准；真实数据面未验 |
| GAP-024 | 经本地锁定原文支持的expiry/IP执行子集 + per-field signed门禁；budget/model无证继续unsupported | 硬budget/逐模型非本原生profile已证能力，不能标“全限制满足” |
| GAP-200/204/228 | actual abort执行和独立原单resolution闭环；不盲重exchange/create | native credential destruction/upstreamrevocation source能力仍缺，不假success |
| GAP-156/215/216 | 实际relatedconsumer stop/inventory/groups/legacykey migrate/fullreadback接线，不是只pureFSM | drain/cache/route隔离外证、inactiveJWT组合可能不支持；缺证据持续held |

W18当前**可编码的安全子集已落实**，不把原生局限包装为完整产品验收。所有真实环境测试/凭据/支付/资源仍未授权且未执行。
