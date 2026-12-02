# 最后定向修复：credit proposal caller / balance 只读 / Key release hold

2026-12-02 19:00。此页是最终独立 review 后的必要小修，不将此前阶段报告冒充最终状态。

## Credit claim 死路已补

- 原credit走普通store.transaction claimFinancialJob，生产normalized unit缺proposal。现在与provision一样改为claimBatch逐原op调用，但kind严格 financial_claim、subject原credit op、input=null/evidence=[]，调用同一纯领域claimFinancialJob重演原policy/owner/nativeintent。
- HTTP200/native余额仍不是original credit receipt。未知回写包kind financial_unknown，body仅原send_fence，领域applyFinancialOutcome保持unknown/manual_hold，不能升级现金或applied。
- 查到原独立native_credit_receipt后，回写包同名typedproposal，evidenceId/evidenceIds指原registrysource；独立DB重放核kind/subject/env/target/payload/原intent，不接受callerafterstate。
- 测试实际抓出第二个阻断：金融idempotency_key为credit/<UUID>，旧native transport/durable store仅接受不含slash的ref。已仅允许idempotencyKey的合法ASCII slash namespace；operationId、actor、method/path、CRLF与原permanentreservation约束不放宽，不换新key“重试”。
- 新positiveactualruntimefixture执行claim→仅一次HTTPadd→unknownhold→原receiptproof→原lotactive，捕获financial_claim/financial_unknown/native_credit_receipt三个context且无重复HTTP。

## Balance 是纯read-only

getBalance不再写consumer.native_balance_observation，不触发经济行normalized unit；实际GET只输出带source/time的观察DTO，重新读当前owner/mapping一致性，不将观察变现金证明。回归验证store.transaction调用为0、consumer无该写入、journal/op不变。

## Key 正式PG仍精准 release-held（不是完成）

完整signed/nativeHTTP scope不等于nativeKey pure authoritative replay。现有inline Key FSM尚无独立normalized key_claim/key_apply纯转移与DBsourceproof接口，因此生产BFF factory明确 keyWrites=false，keyReleaseStatus=NATIVE_KEY_REPLAY_UNAVAILABLE；所有create/update/revoke/rotate在派发前返回同名503，无native IO、无业务事务，不再先发后PGcommit失败。

固定Key intent支持由真实signedruntime提供credential_version_ref、manifest绑定contract/artifact digest、原native user actor/namespace/idempotencykey；不把缺字段默认为假credentialversion或fabricatedproof。该结构补字段不能替代typedreplay，生产release仍hold。direct syntheticfacade测试不等于正式PG Key能力。

这是尚需开发的精确集成残余，不是只缺外部配置；不能把W18整包closed，不能删除normalized validator以放行。真实native Key数据面、PG/mTLS/ACL/原receiptsource未本轮运行。

## 证据

[最终定向报告](<native-final-credit-tests.json>)：4files92/92 PASS、exit0、maxWorkers1/minWorkers1（credit1、facade26、adapter46、runner19）。native-key/source与native-supply/source noemit均exit0。未install、未真实支付/凭据/资源/DB/迁移/DockerWSL。所有后台job已收集。
