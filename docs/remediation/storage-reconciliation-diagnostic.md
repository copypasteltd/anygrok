# W42 三方扫描诊断存储收尾

仅针对 actual reconciliation-runtime source 的 scope_kind=three_way_scan_proposal。本轮增加列式 reconciliation_scan_proposals：proposal_digest、environment/instance_ref/epoch、consumer_id、period_from/to、source_evidence_ids、totals、status、created_at；append-only、同 namespace/consumer/period/digest 永久 unique、consumer FK。通过 PostgresStore 同事务 syncReconciliationDiagnostics 实际调用，而不是未接线 DDL。

该记录是只读 connector 扫描的报告，不是financial_boundary、verified receipt 或现金证明。mapper 检查原 bound consumer namespace、明确无 individual_debit_proof、requires_independent_verifier、proposal digest、精确十进制诊断 totals。没有 evidence_id 不阻诊断报告；其他财务边界仍需独立证据，不因这里跳过。

只有新 held diagnostic report 对其原 consumer 增加 barrier/held，及该 consumer 镜像关联 earnings/supplier 增加 manual_hold:true 才走安全降权 lane；状态升级 eligible、改金额/owner/native映射、解除旧hold、伪造 verified 标志或影响其他主体均不走此 lane。scan 对应提案 outbox 不会被当金融 outbox intent。SQL runtime 仅可 INSERT 诊断表；窄 apply_reconciliation_diagnostic_hold 函数再次验证consumer已绑定namespace，只能设置manual_hold，不能释放或入账。earning/supplier 兼容状态中的手动hold仍原子保存，未将其说成新增应付或独立原生证明。

迁移仅新增平台业务schema，无nativeDB依赖，未连接或执行PG。没有grant任何amount/journal/verified字段权限，没有默认true proof。相关 [诊断测试报告](<storage-reconciliation-diagnostic-tests.json>) 和 [冻结复验](<storage-reconciliation-diagnostic-final-tests.json>) 为本地合成 mapper/SQL-call boundary 检查，不是PGintegration PASS。
