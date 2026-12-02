# Native 最终 normalized replay caller 接线（phase 4）

2026-12-02，18:11 冻结记录。此页更新 [phase3 当时记录的 replay 缺口](<native-evidence-phase3.md#L66-L70>)，不覆盖其历史时点，也不把纯合成执行当真实 PG。

## 已完成源码集成

storage/root已提供 native_claim、supply_claim、native_provision、supply_stage 专属 authoritative replay；worker已实际接 caller，不复用金融receipt的任意after-state helper。

- NativeRunner新增async claimBatch seam；provision按单个op、最多10个，withNormalizedProposalContext(kind=native_claim,subjectId=原op,input=null)调用纯 domain claimApprovedNativeDispatch。当前integration policy摘要/审批/namespace重验与原sendfence仍由同一domain函数校验，不是布尔gate。
- supply runOnce在原stage proof profile preflight后，kind=supply_claim、subjectId=原op、input=null，捕获claimSupplyJob生成的lease IDs。
- provision已签实际source receipt并独立registry持久化后，kind=native_provision；evidenceId/evidenceIds严格原persisted UUID；body仅 send_fence 和 password_secret_ref。独立verifier从before原native-plan取真实secret ref再核body、从DB proof取source nativeUser/alias/namespace，不能接受caller after-state或任意consumer映射。
- supply typedapply事务kind=supply_stage；body仅 send_fence/mode；主proof、每页inventory、drain、propagation、policy enforcement与原来源依赖ID全部传递。verifier从before.op.stage_command和独立DB e.payload.facts/observed_at重建原outcome，不信调用方JSON facts。
- 新withNativeNormalizedProposal固定occurredAt，deps.id经captureNormalizedId精确记录。registerEvidence使用固定独立persisted UUID不消费随机ID；source_raw_digest与独立DB rawDigest一致，避免重放后状态摘要漂移。
- 页面来源proof的单独aggregate register仅保存真实已独立登记证据，不产生经济效果；后续stage必须独立DBlookup这些ID，不升级为financial truth。

## 验证

[最终局部测试报告](<native-phase4-tests.json>)：**6 文件26/26 PASS、exit0、maxWorkers1/minWorkers1**，包含factory8、evidence persistence8、supply isolation4、abort3、子进程1、context2。context测试核fixed fence/ref/body、全部依赖ID、captureleaseID与无after-state；其余fixture继续真实adapter injectedHTTP/独立签发registry先提交顺序。

source no-emit typecheck exit0：[供给/原生配置](<native-supply-typecheck.json>)。这不是真实PG部署/role/DDL/完整normalized表投影验收，也不声称跨native/registry/aggregate原子事务。

## 未改变的安全边界

- 缺真实source证据、kind/namespace/target/fence错误、原secretplan不符或过期审批必须reject/held，不能为使replay通过而宽松接受任意state。
- Native auth-url/exchange/create的独立原transport capture仍不是普通GET可证明，本CLI无capture时不advertise，stage发送前关闭；不能一份配置把此来源事实变成已实现。
- 真实native/支付/凭据/PG17/migrations/TLSmTLS/网络ACL没有本轮运行。现有148组合测试是phase3时点结果；本phase新增2 context测试，此phase局部26不是另新增26。
- unknown结果/held保守回写若对应生产normalized纯transition未获专属授权，仍允许gate拒绝而保留原send责任；不能借主confirmed helper把unknown当成功。
