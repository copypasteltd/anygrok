# 续开发第3轮：实际Key变更入口与独立来源接线

本轮已完成更新/撤销的实际运行入口，创建、轮换和一次性秘密交付仍保持关闭。第3轮结束前独立复核指出发送登记等待阶段的权限时序问题，修复及最终全仓证据由[第4轮报告](<goal-round4-progress.md>)统一记录；本文件不单独宣称第3轮完整放行。

## 实际接线

- [NativeKeyCoordinator](<../../apps/api/src/native-key-coordinator.ts>)使用真实纯领域claim/hold/apply，携带[HTTP路由](<../../apps/api/src/app.ts>)的cookie/CSRF/Origin证明，通过独立verifier admission及完整规范化重演；原操作提交后才发送一次native写请求。
- [运行工厂](<../../apps/api/src/native-runtime.ts>)仅在签名能力清单、独立政策、证据服务、prepared-unit入口和准确feature/profile/credential匹配时配置更新/撤销；缺失配置默认关闭。创建/轮换/交付不会由generic readback readiness自动开启。
- [API证据客户端](<../../apps/api/src/native-key-evidence-runtime.ts>)仅持公钥，读取固定HTTPS来源服务、校验原始Ed25519字节及每项事实，原样落独立registry；没有worker引用、签名私钥或aggregate写入。
- [隔离attestor](<../../apps/worker/src/native-source-attestor.ts>)与[CLI](<../../apps/worker/src/native-source-attestor-main.ts>)接入真正独立GET及registry只读lookup，无业务state证据回退。仅广告/输出native_key_readback，创建原响应capture仍unsupported。
- [verifier政策启动](<../../packages/db/src/native-key-policy-config.ts>)接入[实际脚本](<../../scripts/normalized-verifier.mjs>)，--serve在listen之前校验独立原政策及当前撤销状态；--check-config明确未连接数据库、不核证据。
- [facade](<../../apps/api/src/native-control.ts>)把更新/撤销路由到typed coordinator；权威模式下旧inline recovery不再处理typed操作。

## 分支验证与限制

[政策分支](<goal-round3-key-policy.md>)、[attestor分支](<goal-round3-key-attestor.md>)及[HTTP来源分支](<goal-round3-key-evidence-http.md>)保存各自实际定向验证，互有重叠不可相加。[调用链报告](<goal-round3-key-caller-tests.json>)来自真实NativeClient、facade/runtime、HTTP路由、独立attestor签名及规范化verifier重演，native fetch和DB transaction为合成注入；真实部署、PG、原native和外部身份未验。

原发送时序[P2复核](<goal-round3-key-live-review.md>)记录修前source证据；[第4轮可执行核实](<goal-round4-dispatch-race-verification.md>)记录4例实际复现及修复范围。不能把政策配置通过或局部case通过当作整个W-18/W-55或65项商业闭环完成。

总目标与生产放行状态均未完成；历史v0.5源码候选包不包含本轮工作树变化，没有被覆盖。
