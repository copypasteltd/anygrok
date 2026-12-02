# review-platform 独立需求符合性复核

**结论：不是100%完全满足。** 已逐项覆盖12条IR与14条NFR（26行）；22条partial、4条undecidable、0条可按全部子要求认定implemented。

## 方法与边界

- 日期：2026-12-02；仅静态业务源码及已有测试证据。未修改业务源码、未安装、未运行target测试/build/服务/browser、未联网、未读runtime真实secret，未使用Docker/WSL。
- 只写本报告及[review-platform.json](<D:/dev/copypaste/anygrok/docs/review/2026-12-02/review-platform.json>)；采用SDK独立复核，不声称官方slash checker运行。
- Native-first新约束覆盖旧hook/内核outbox/CDC候选；不能据此要求fork。fail-closed正确不等于功能已实现；demo可用不等于生产闭环。
- 性能是待批准/待测试建议，不是已承诺SLA，本报告不判SLA违约。

## 历史执行证据（不是本轮）

- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：357 PASS / 1 SKIP；以合成/mock/FileStore为主，真实PG integration显式跳过。
- [release-final.stdout.txt:1](<D:/dev/copypaste/anygrok/docs/delivery/validation/release-final.stdout.txt#L1>)：35 PASS，合成制品和注入证据；不能替代真实升级/灾备。
- Prisma validate/generate/import smoke仅见实施记录，不能当真实PG权限/rowlock/迁移验收。

## 逐项编号表

| 编号 | 要求 | 结论 | 完全满足 | 主要缺口 |
|---|---|---|---|---|
| IR-001 | 身份、资源与数据所有权命名空间 | partial | 否 | 映射命名空间与反向唯一约束未完整落地（code_missing）；真实供给归属冻结链未接通（wiring_missing） |
| IR-002 | 技术栈与原生Windows开发边界 | partial | 否 | 66表设计改为单aggregate缺用户批准证据（external_approval）；真实PG17/Redis7.4尚无验收证据（verification_missing） |
| IR-003 | 能力声明、adapter契约与不可用行为 | partial | 否 | 真实能力证据与运行门禁未贯通（wiring_missing）；方法实现并非全部领域流程接线（wiring_missing） |
| IR-004 | OAuth与供给生命周期 | partial | 否 | 真实供给授权及生命周期未接（wiring_missing）；正式client、商业、paid与隐私许可尚待人类签认（external_approval）；本地schedulable不等于上游grant撤销或在途结束（native_limitation） |
| IR-005 | 公共API契约、权限、幂等和错误 | partial | 否 | 输出schema未在所有API出口统一执行（wiring_missing）；分页不是设计的签名opaque快照游标（code_missing） |
| IR-006 | Webhook验签来源绑定与重放 | partial | 否 | 正式Webhook入口没有接验签/持久inbox/事务ACK（wiring_missing）；签名协议商户与密钥轮换尚未批准（external_approval） |
| IR-007 | 归一化用量事件、时间与未知值 | partial | 否 | 运行观察元信息/稳定命名空间不完整（code_missing）；原生日志不能满足原子扣款/全attempt完整度（native_limitation） |
| IR-008 | Outbox、Inbox及回补对账 | partial | 否 | 生产poller/回补/持久水位未接（wiring_missing）；内部消息认证与namespace inbox未实施（wiring_missing） |
| IR-009 | Credit原操作查询与不确定效果 | partial | 否 | 真实credit受理/派发/核验闭环未接（wiring_missing）；原生原操作权威查询未证明（native_limitation） |
| IR-010 | 跨系统唯一扣费及财务事实 | partial | 否 | 真实现金/消费凭证镜像/应付链只在demo（wiring_missing）；生产模型数据面尚未开放/验证（wiring_missing） |
| IR-011 | 密钥管理、隔离与最小权限 | partial | 否 | 配置native runtime时BFF同持三域凭证（code_missing）；内核凭证/备份实际加密、最小角色、保留与许可缺实证（verification_missing） |
| IR-012 | 升级与兼容性门禁 | partial | 否 | 版本证据门禁与实际native/dataPlane未完整整合（wiring_missing）；原生未知Key状态被普通disabled折叠（code_missing）；自动测试/升级执行未实现为生产自动化（wiring_missing） |
| NFR-SEC-004 | 输入输出schema及边缘防护 | partial | 否 | 所有输出/跨字段与unknown状态校验未闭环（wiring_missing）；生产CSP/WAF/限流及SSRF真实环境未验（verification_missing） |
| NFR-SEC-005 | Webhook原字节验签与持久重放防护 | partial | 否 | 只有mock验签没有正式HTTP金融接线（wiring_missing）；渠道正式协议及轮换审批未齐（external_approval） |
| NFR-SEC-006 | 内容最小化与多租户隐私 | partial | 否 | 真实上游历史/文件/线程可见性和分层canary缺实证（verification_missing）；数据处理责任与例外告知需人类批准（external_approval） |
| NFR-SEC-007 | 永久金融唯一、不可改账及反滥用 | partial | 否 | 金融约束/不可变审计没有数据库独立强制（code_missing）；已识别关联主体与既有Key迁组未接（wiring_missing）；真实费率币种分润/反滥用规则需批准（external_approval） |
| NFR-SEC-008 | 供应链与服务边界安全及人类许可 | partial | 否 | CI/lint/SBOM/漏洞及license复核未落地（code_missing）；服务最小权限与公开面实证不足（verification_missing）；商业/支付/隐私/客户端许可未有可验证签认（external_approval） |
| NFR-REL-001 | 本地一次业务效果与唯一扣款权威 | partial | 否 | 数据库未实现业务unique/FK/不可改账约束（code_missing）；无真实PG/内核/渠道并发效果验证（verification_missing） |
| NFR-REL-002 | Inbox/Outbox恢复重放与回补 | partial | 否 | 真实投递/摄取恢复及冲突隔离未完整实现（wiring_missing） |
| NFR-REL-003 | 未知外部效果与原操作查询 | partial | 否 | unknown安全保持但缺生产查询/核验完成通路（wiring_missing） |
| NFR-REL-004 | 来源计量、历史冻结及迟到调整 | partial | 否 | 真实发生时价格/归属/资金来源冻结与修正链未接（wiring_missing）；原生缺全attempt/逐笔冻结收据（native_limitation） |
| NFR-REL-005 | 故障恢复与灾备不丢财务责任 | partial | 否 | 真实备份/PITR/恢复/渠道重放演练缺失（verification_missing）；恢复自动核对/补齐工作流未完整接线（wiring_missing） |
| NFR-PERF-001 | 控制面候选延迟 | undecidable | 否（未批准/未实测） | 性能目标未冻结与未实测（verification_missing） |
| NFR-PERF-002 | 模型首字节/SSE附加延迟 | undecidable | 否（未批准/未实测） | 性能目标未冻结与未实测（verification_missing）；度量所需真实执行链不完整（wiring_missing） |
| NFR-PERF-003 | 计费事实到可见延迟与积压恢复 | undecidable | 否（未批准/未实测） | 性能目标未冻结与未实测（verification_missing）；度量所需真实执行链不完整（wiring_missing） |
| NFR-PERF-004 | 明细导出及周期结算容量 | undecidable | 否（未批准/未实测） | 性能目标未冻结与未实测（verification_missing）；度量所需真实执行链不完整（wiring_missing） |

## 重点差距摘要

1. **数据库模型偏离不能算已获用户批准**：[schema.prisma:13](<D:/dev/copypaste/anygrok/packages/db/prisma/schema.prisma#L13>)和[migration.sql:7](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612010001_runtime_aggregate/migration.sql#L7>)只有singleton JSONB，不是66表FK/金融unique/独立append-only权限；[postgres-store.ts:135](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L135>)只有platform行锁，所有写串行、全state clone/重写。它能为遵守Store的代码提供本地原子性，但不能概括成规范化金融约束已实现；容量只列风险待测。
2. **BullMQ已存在，但未接生产runner/poller**：[main.ts:18](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L18>)只demo tick，[queue.ts:14](<D:/dev/copypaste/anygrok/apps/worker/src/queue.ts#L14>)只唤醒；真实NativeRunner、credit完成核验、摄取/回补水位未从main装配。
3. **通知与内部消息未接**：[app.ts:89](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L89>)所有WH/service直接503；raw字节保留和generic mock HMAC只证明组件，不是正式provider验签、mTLS/Bearer、durable inbox+账本ACK。
4. **API输出契约不统一**：[catalog.ts:230](<D:/dev/copypaste/anygrok/packages/contracts/src/catalog.ts#L230>)有输出parser，但[app.ts:111](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L111>)普通结果直接send；领域没有调用输出schema。[context.ts:48](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L48>)cursor仅offset、无签名scope/snapshot，不能称快照分页；仍有owner过滤，不推断跨租户越权。
5. **凭证进程分离违背配置路径设计**：[native-runtime.ts:42](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L42>)在BFF同client装配read/admin/billing；应迁往独立profile。未读取真实env，未声称已实际泄露。
6. **数据面与完整元信息集成不足**：[Caddyfile.production.example:17](<D:/dev/copypaste/anygrok/deploy/Caddyfile.production.example#L17>)默认全404；native runtime没有完整commit/artifact/config/adapter/schema/审批有效期绑定。[release-controller.mjs:312](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L312>)只给manual plan，apply exit3，不是自动promote执行/真实契约验收。
7. **证据不能由布尔与签字创造**：未知/partial/held、usage非receipt、auto financial/release off是正确安全默认；真实逐笔证据、隐私/paid边界、人类合法性审批、PG/Redis故障恢复、正式provider均仍需完成。

## IR-001 身份、资源与数据所有权命名空间

**结论：partial；不完全满足。**

规范：[05-system-and-api-contracts.md:17](<D:/dev/copypaste/anygrok/docs/requirements/05-system-and-api-contracts.md#L17>) — “内核映射键至少包含 environment、gateway_instance_id、gateway_epoch、object_type、external_id；反向唯一约束防重复归属。”

代码证据：
- [auth-service.ts:94](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L94>)–107：使用稳定X subject创建UUID；identityKey=x:subject，不以邮箱昵称绑定；消费开户保持null。
- [native-control.ts:64](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L64>)–82：映射校验consumer归属、native user/instance/epoch；没有environment/object_type统一ExternalRef和反向唯一索引。
- [native-control.ts:193](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L193>)–209：usage native_source_key=hash(instance,epoch,row.id)，未含environment；归属/price缺证据保持null/held。
- [migration.sql:1](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612010001_runtime_aggregate/migration.sql#L1>)–26：仅创建runtime_state singleton；CHECK仅包络版本、摘要格式、JSON对象；未落地66表业务FK/永久经济键/金额domain/独立append-only授权。

缺口：
- **namespace-storage / 映射命名空间与反向唯一约束未完整落地** — P1 · code_missing；影响：源环境/对象类型约束只靠约定与应用字典；若导入多实例/重建状态，缺DB层冲突保护；未声称当前发生串账。 修复：按批准ExternalRef模型落地environment+instance+epoch+type+id及反向唯一；恢复显式新epoch，历史只追加。 验收：跨环境同ID、同native对象双归属、重建ID复用均拒绝或保留正确历史。
- **ownership-real / 真实供给归属冻结链未接通** — P1 · wiring_missing；影响：demo binding epoch不能证明真实交易受益版本冻结。 修复：接真实映射/不可变epoch/逐笔证据后再开放；不能以当前owner回填旧交易。 验收：迟到记录、换绑、跨epoch测试及独立证据证明旧收益不转新owner。

搜索范围：
- `native_instance/native_epoch/native_source_key` @ `apps/api/src/native-control.ts`：已读64-82、193-209；有instance/epoch，未见统一全维ExternalRef。
- `model RuntimeState/CREATE TABLE` @ `packages/db/prisma`：只一个模型和一份singleton migration。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：真实部署是否严格一环境一业务库未读取；未读取生产数据或secret。

## IR-002 技术栈与原生Windows开发边界

**结论：partial；不完全满足。**

规范：[00-stack-and-architecture.md:25](<D:/dev/copypaste/anygrok/docs/technical/00-stack-and-architecture.md#L25>) — “Prisma 6 + PostgreSQL 17 | 业务库；原子账本和锁用参数化SQL事务，Decimal不转Number”

代码证据：
- [package.json:1](<D:/dev/copypaste/anygrok/package.json#L1>)–75：Node24/pnpm10.34.9与TS5.9/Nest11/Fastify5/React19/Vite7/Decimal/lossless/BullMQ精确依赖；主脚本具typecheck/test/build。
- [tsconfig.base.json:3](<D:/dev/copypaste/anygrok/tsconfig.base.json#L3>)–21：strict/noUncheckedIndexedAccess/exactOptionalPropertyTypes开启；共享配置同时含DOM，未按设计分离纯服务端全局。
- [postgres-store.ts:135](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L135>)–178：读写整个PlatformState；写锁定唯一platform行FOR UPDATE，clone/本地callback/JSON校验后整行JSONB更新+revision CAS。
- [migration.sql:1](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612010001_runtime_aggregate/migration.sql#L1>)–26：仅创建runtime_state singleton；CHECK仅包络版本、摘要格式、JSON对象；未落地66表业务FK/永久经济键/金额domain/独立append-only授权。
- [queue.ts:3](<D:/dev/copypaste/anygrok/apps/worker/src/queue.ts#L3>)–18：BullMQ实际有唤醒队列，Redis不是金融权威。

缺口：
- **aggregate-unapproved / 66表设计改为单aggregate缺用户批准证据** — P1 · external_approval；影响：不是完全符合原定规范化约束/权限分层；实施文档的“lead批准”不能替代用户批准。singleton可串行但不等于业务级永久unique/FK/append-only。 修复：取得用户对v0.4偏离的明确批准，逐项列等价性/未实现约束；否则按原规范化设计实现。 验收：审批绑定迁移/风险/数据增长范围；金融约束和权限negative tests覆盖设计差异。
- **pg-redis-proof / 真实PG17/Redis7.4尚无验收证据** — P1 · verification_missing；影响：Prisma validate/generate/FileStore通过不证明真实数据库锁/权限/队列恢复。 修复：在获准原生/托管隔离环境完成连接、迁移、并发、故障、TLS/角色及Redis兼容验证。 验收：保留真实版本/namespace/命令/DB效果；BLOCKED/SKIP不计PASS。

搜索范围：
- `Postgres integration` @ `packages/db/tests/postgres.integration.test.ts`：5-7要求显式授权；历史38行SKIP。
- `NativeRunner` @ `apps/worker/src`：只有runner实现及测试引用，实际main未用。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- [verified-regressions.stdout.txt:38](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L38>)：真实PG integration历史跳过；仅有File/Memory及合成/mock执行结果。（historical_not_this_review）
- 未知：本轮未启动任何工具链/服务；不能独立证明历史全部进程环境。

## IR-003 能力声明、adapter契约与不可用行为

**结论：partial；不完全满足。**

规范：[05-system-and-api-contracts.md:67](<D:/dev/copypaste/anygrok/docs/requirements/05-system-and-api-contracts.md#L67>) — “每项能力需绑定 source commit、adapter version、认证路径、权限范围、验证状态和证据引用；源码存在不能直接标为集成验证通过。”

代码证据：
- [http.ts:8](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts#L8>)–84：固定认证域method/path白名单、durable reservation、严格write gate、single-dispatch。
- [client.ts:231](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L231>)–245：queryCreditOperation显式unsupported；用量只GET固定管理API。
- [client.ts:346](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L346>)–353：getCapabilities为Grok密码开关投影，liveVerified=false；无伪造运行成功。
- [native-runtime.ts:9](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L9>)–23：runtime policy为布尔verified和非空evidence_ref；不绑定固定native commit/adapter/config hash/有效期，也不核验引用内容。
- [native-control.ts:119](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L119>)–141：真实facade仅接balance/keys/usage八项；其他流程fallback领域，多数真实业务由demo gate拒绝。

缺口：
- **capability-runtime-manifest / 真实能力证据与运行门禁未贯通** — P1 · wiring_missing；影响：source-only文档与操作员布尔policy之间没有机器可核验版本/范围/过期关联；配置为true不是integration evidence。 修复：统一runtime capability manifest，绑定native commit/artifact/config、adapter/schema、认证profile、证据/审批有效期，变更失效。 验收：错误commit/过期证据/不匹配scope/unknown状态导致关闭对应能力；记录实际契约结果。
- **adapter-not-whole-flow / 方法实现并非全部领域流程接线** — P1 · wiring_missing；影响：开户、供给、credit、capacity等client/runner方法存在，但生产入口没有完整编排和验证完成者。 修复：实现批准流程的持久意图→独立worker→回读验证→领域投影；其余继续明确unavailable。 验收：真实合成隔离实例走完整正负流程，不能仅fixture方法PASS。

搜索范围：
- `getCapabilities/queryCreditOperation` @ `packages/sub2api-adapter/src/client.ts`：已读231-245和346-353。
- `NativeRunner` @ `apps/worker/src`：实现/测试存在，main未构造。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：正式原生接口/认证配置本轮未调用。

## IR-004 OAuth与供给生命周期

**结论：partial；不完全满足。**

规范：[05-system-and-api-contracts.md:88](<D:/dev/copypaste/anygrok/docs/requirements/05-system-and-api-contracts.md#L88>) — “授权会话须支持多实例原子占用，不依赖单进程内存实现生产单次性。”

代码证据：
- [auth-service.ts:64](<D:/dev/copypaste/anygrok/apps/api/src/auth-service.ts#L64>)–110：X PKCE/state/browser绑定和持久transaction单次claim有实现，真实外部未验证。
- [supply.ts:10](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L10>)–45：供给申请/发起/完成都是c.demo()；仅demo-code模拟。
- [supply.ts:55](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L55>)–91：pause/resume/revoke/policy也demo-only，状态分轴并保留operation。
- [client.ts:248](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L248>)–334：低层Grok交换/隔离建号与开关候选实现，不伪造schedulable=false创建；token handle为进程内Map。
- [main.ts:5](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L5>)–36：实际worker入口构造Store/BullMQ；tick只在mode=demo时workerTick；native没有构造NativeRunner/轮询器/查询恢复/分profile执行。

缺口：
- **supply-lifecycle-wiring / 真实供给授权及生命周期未接** — P1 · wiring_missing；影响：不是只缺上游许可；API/worker缺Grok持久授权/临时加密handle恢复/建号→false→回读/停止撤权完整编排。 修复：实现独立供给worker与持久单次会话、隔离证明和恢复；先保持真实供给关闭。 验收：exchange成功丢回执/多实例claim/新建窗口/缓存停止/撤权未知有真实NC证据。
- **oauth-legal-proof / 正式client、商业、paid与隐私许可尚待人类签认** — P1 · external_approval；影响：用户普通OAuth同意/源码接口/蓝标不能授权跨用户供给。 修复：按具体client/scope/redirect/套餐/地区取得负责人证据，绑定gate失效规则。 验收：缺任一许可/隐私/paid硬边界不发真实授权、不入共享池。
- **native-stop-limit / 本地schedulable不等于上游grant撤销或在途结束** — P1 · native_limitation；影响：Native-first下不能声称全局即时停止/已正式撤权。 修复：明确stop与upstream revoke分轴，采用获准官方撤权/保守排空与证据；不默认fork。 验收：未证实停止时始终disabling/revoking，历史责任保留。

搜索范围：
- `c.demo()` @ `packages/domain/src/supply.ts`：11/25/37/59覆盖全部供给写入口。
- `supported native operations` @ `apps/api/src/native-control.ts`：119-122无supply；native-runtime47未装配grok/quarantine。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：本轮不验证真实X/Grok协议、用户上游内容可见性。

## IR-005 公共API契约、权限、幂等和错误

**结论：partial；不完全满足。**

规范：[06-api-and-adapter-contracts.md:73](<D:/dev/copypaste/anygrok/docs/technical/06-api-and-adapter-contracts.md#L73>) — “平台列表使用opaque cursor；游标签名绑定actor/tenant/filter/snapshot/sort。”

代码证据：
- [catalog.ts:83](<D:/dev/copypaste/anygrok/packages/contracts/src/catalog.ts#L83>)–155：100操作由OpenAPI生成strict输入与响应schema、认证/CSRF/header metadata。
- [catalog.ts:223](<D:/dev/copypaste/anygrok/packages/contracts/src/catalog.ts#L223>)–235：提供parseRequest与parseOperationResponse。
- [engine.ts:16](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L16>)–87：身份对象检查、永久idem+digest+replay鉴权/本地提交；返回未调用输出schema。
- [context.ts:48](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L48>)–62：cursor是v1:offset无签名/actor/filter/snapshot绑定；排序备用Object.values(a)[0]非明确id。
- [app.ts:69](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L69>)–116：多处custom handler直接return/send，普通engine结果直接send；native facade局部才验证响应。

缺口：
- **output-schemas / 输出schema未在所有API出口统一执行** — P1 · wiring_missing；影响：contract测试只证明schema可用；custom身份/补充路由/engine返回可漂移或遗漏字段白名单，不能称全部输出已验证。 修复：统一按operationId/status验证或序列化所有成功/错误出口；明确非JSON与demo专属schema。 验收：每操作HTTP请求/响应roundtrip及未知字段/非法enum/精度输出负测；生成无漂移。
- **cursor-snapshot / 分页不是设计的签名opaque快照游标** — P1 · code_missing；影响：变化列表/重用不同筛选游标可能漏行/重复/页漂移；仍有owner filter，未据此证明跨租户绕权。 修复：cursor签名绑定actor/tenant/filter/sort/固定snapshot，稳定created_at+显式id排序；真实源OFFSET声明coverage。 验收：插入/删除/换筛选/换主体/篡改游标均按契约拒绝或维持同snapshot全集。

搜索范围：
- `parseOperationResponse|responseSchema` @ `packages/domain/src`：0匹配；Context.ok/page只project。
- `parseOperationResponse` @ `apps/api/src`：native-control90-91局部执行；app普通出口未执行。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：API verifyStepUp先于engine idem（app96-98）可能导致已消费/过期grant重放被403；未运行，仅留需要验证，不能推断重复金融效果。

## IR-006 Webhook验签来源绑定与重放

**结论：partial；不完全满足。**

规范：[05-system-and-api-contracts.md:178](<D:/dev/copypaste/anygrok/docs/requirements/05-system-and-api-contracts.md#L178>) — “验签前保留原始请求字节，按渠道正式协议验证签名、签名版本、key id和必要时间戳/nonce。”

代码证据：
- [app.ts:36](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L36>)–49：Fastify以buffer保存原rawBody，有1MiB限制；随后JSON.parse。
- [app.ts:78](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L78>)–116：目录路由生成后，webhook-signature或service全部先返回503；常规结果直接send，未统一调用输出schema。
- [index.ts:97](<D:/dev/copypaste/anygrok/packages/payment-adapters/src/index.ts#L97>)–123：真实provider disabled；mock replay为内存。
- [index.ts:132](<D:/dev/copypaste/anygrok/packages/payment-adapters/src/index.ts#L132>)–180：明确generic MOCK HMAC原字节验证，非正式渠道；业务expectation与后续去重候选。

缺口：
- **webhook-live-ingress / 正式Webhook入口没有接验签/持久inbox/事务ACK** — P1 · wiring_missing；影响：所有WH路由503；raw-body保留和mock单测不等于正式收付通知可用。 修复：获准provider后按正式raw-byte协议装配verifier、namespace inbox/交易唯一性和状态同事务；成功持久后ACK。 验收：HTTP入口篡改/旧kid/环境商户金额不符/重复冲突/存储故障均验证数据库最终效果。
- **webhook-provider-approval / 签名协议商户与密钥轮换尚未批准** — P1 · external_approval；影响：不能擅定HMAC头或把mock当Stripe/微信等。 修复：固定厂商正式协议、商户范围、kid有效期/轮换和保留策略，经人类批准。 验收：真实获准沙箱验签及交易核对；沙箱不替商业资质。

搜索范围：
- `webhook-signature/service` @ `apps/api/src/app.ts`：89-90全部503。
- `verifyWebhook/MockWebhookVerifier/ReplayStore` @ `packages/payment-adapters/src/index.ts`：独立mock组件，默认disabled；API未导入。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- [payment.test.ts:35](<D:/dev/copypaste/anygrok/packages/payment-adapters/src/payment.test.ts#L35>)：测试源码范围；历史执行由verified-regressions32行34 tests证明。此源码本身不是本轮执行结果。（historical_not_this_review）
- 未知：未选择正式渠道；未读取任何真实签名secret。

## IR-007 归一化用量事件、时间与未知值

**结论：partial；不完全满足。**

规范：[05-system-and-api-contracts.md:197](<D:/dev/copypaste/anygrok/docs/requirements/05-system-and-api-contracts.md#L197>) — “source.environment / gateway_instance_id / gateway_epoch / gateway_commit隔离环境、实例及数据重建世代。”

代码证据：
- [schemas.ts:19](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/schemas.ts#L19>)–24：lossless来源usage保存row/request/key/account和raw costs，明确debitReceipt=false。
- [native-control.ts:176](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L176>)–215：按需GET单页写本地观察；native_source_key仅instance/epoch/id；价格/attempt/receipt未知，held且financial_posted=false。
- [supply.ts:127](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L127>)–143：内部观察处理保留transport_source/economic_candidate/held；去重只用event_id及来方payload_digest。

缺口：
- **normalized-provenance / 运行观察元信息/稳定命名空间不完整** — P1 · code_missing；影响：nativeControl落库不保存source commit/adapter version/environment和可导出的完整source身份；内部domain未重算payload digest、同ID冲突仅throw。 修复：统一按批准schema归一化并保存完整版本/namespace、白名单digest重算和不可变冲突证据；不编造attempt/receipt。 验收：同row不同环境/epoch、同ID异payload、更正新event且同economic item均正确隔离去重。
- **native-usage-limit / 原生日志不能满足原子扣款/全attempt完整度** — P1 · native_limitation；影响：缺逐笔事实/冻结归因，当前只能观察账单；安全held不是完整收益/金融实现。 修复：保持auto financial-post/release关闭，获准独立证据核验或等待上游原生能力；范围收窄须产品批准，不强求旧hook。 验收：真实缺usage/迟到/部分SSE/多attempt/多item覆盖可解释且缺证收益不释放。

搜索范围：
- `native_source_key/native_actual_cost_raw` @ `apps/api/src/native-control.ts`：193-215已读；缺上述完整provenance字段。
- `event_id/payload_digest` @ `packages/domain/src/supply.ts`：127-143已读；global event_id字典，不是namespace inbox。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：真实原生日志和完整authority本轮不访问。

## IR-008 Outbox、Inbox及回补对账

**结论：partial；不完全满足。**

规范：[05-system-and-api-contracts.md:311](<D:/dev/copypaste/anygrok/docs/requirements/05-system-and-api-contracts.md#L311>) — “轮询备选必须有持久化cursor、重叠时间窗、稳定ID去重、全页遍历、迟到回补和覆盖水位。”

代码证据：
- [context.ts:33](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L33>)–47：operation与outbox同aggregate创建；本地持久提交可能原子，不是远端事务。
- [main.ts:5](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L5>)–36：实际worker入口构造Store/BullMQ；tick只在mode=demo时workerTick；native没有构造NativeRunner/轮询器/查询恢复/分profile执行。
- [queue.ts:3](<D:/dev/copypaste/anygrok/apps/worker/src/queue.ts#L3>)–18：BullMQ只定时唤醒tick；不是持久回补器。
- [supply.ts:127](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L127>)–143：domain摄取去重与held片段存在；未接服务认证HTTP。
- [native-control.ts:176](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L176>)–215：请求驱动单页查询，coverage诚实不完整，但无持久ScanRun/cursor/复扫。

缺口：
- **poller-backfill / 生产poller/回补/持久水位未接** — P1 · wiring_missing；影响：没有后台持续摄取、全页重叠窗、迟到成熟日复扫或断点续跑；用户翻页不能替代。 修复：装配read-profile轮询器和持久scan/cursor/coverage；有界重试、恢复租约、冲突quarantine与case。 验收：翻页间插删/重启/Redis丢通知/迟到/源清理记录的预期全集及缺口均可追踪。
- **internal-auth-inbox / 内部消息认证与namespace inbox未实施** — P1 · wiring_missing；影响：app89-90 service503；Actor仅app/ops，缺mTLS+服务Bearer受信实例绑定；domain事件ID全局去重且冲突不落隔离。 修复：固定内部私网mTLS+服务身份/权限/namespace，持久inbox+冲突隔离/本地状态同事务；不引入native outbox。 验收：伪造source、跨epoch重放、同ID异payload、commit/ack故障均保持无重经济效果且证据可恢复。

搜索范围：
- `pollUsage|listUsagePage|ingestion_cursors|source_scan_runs|backfill|lease_token|SKIP LOCKED` @ `apps/worker/src`：0匹配（runner只dispatch动作）。
- `NativeRunner` @ `apps/worker/src`：仅实现/测试；main不装配。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：Native-first已覆盖旧“内核outbox/最小扩展”路线，未将无hook记为缺陷或要求fork。

## IR-009 Credit原操作查询与不确定效果

**结论：partial；不完全满足。**

规范：[05-system-and-api-contracts.md:332](<D:/dev/copypaste/anygrok/docs/requirements/05-system-and-api-contracts.md#L332>) — “查询不支持或无充分证据返回evidence_unavailable/manual_hold，不能捏造not_applied。”

代码证据：
- [http.ts:58](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts#L58>)–84：永久reservation注入后单发；重复/冲突为unknown而非再POST。
- [http.ts:101](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts#L101>)–158：写HTTP错误/timeout/异常均unknown且无自动重发。
- [client.ts:220](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L220>)–233：add/subtract无set；原credit query明确unsupported无HTTP。
- [engine.ts:128](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L128>)–165：claim先may_have_sent；confirmed也需capability verifier，未验证保持unknown/manual_hold。
- [main.ts:5](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L5>)–36：实际worker入口构造Store/BullMQ；tick只在mode=demo时workerTick；native没有构造NativeRunner/轮询器/查询恢复/分profile执行。

缺口：
- **credit-live-chain / 真实credit受理/派发/核验闭环未接** — P1 · wiring_missing；影响：main worker不装配runner/resolver；confirmed结果也无capability-specific verifier将credit领域/来源lot更新，不能完成充值履约。 修复：在获准provider/币种/原生契约前提下装配credit专用worker与来源验证者，保留原ID/key/actor及所有责任。 验收：已加丢回执、404/TTL过期、凭证换版和进程崩溃都只核验原单；不凭余额差或新key加款。
- **credit-query-native / 原生原操作权威查询未证明** — P1 · native_limitation；影响：当前unsupported是正确安全行为但不等于查询恢复功能完成。 修复：批准可核验证据流程或等待上游正式原单能力；无事实继续hold，不fork/直查native DB。 验收：原查询不产生效果，证据不足保持unknown，人工签字不能创造事实。

搜索范围：
- `queryCreditOperation` @ `packages/sub2api-adapter/src/client.ts`：231-233明确unsupported；对应历史mock测试不发HTTP。
- `NativeRunner/credit` @ `apps/worker/src/main.ts`：无装配/credit处理；仅demo tick。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：真实native strict/coordinator/actor/TTL未验证。

## IR-010 跨系统唯一扣费及财务事实

**结论：partial；不完全满足。**

规范：[05-system-and-api-contracts.md:342](<D:/dev/copypaste/anygrok/docs/requirements/05-system-and-api-contracts.md#L342>) — “Sub2API是模型消费的唯一运行时扣款执行者；AnyGrok不能对同一调用二次扣执行余额。”

代码证据：
- [Caddyfile.production.example:17](<D:/dev/copypaste/anygrok/deploy/Caddyfile.production.example#L17>)–44：数据面默认404；唯一参考路由直接native、不经BFF、不自动POST重试。
- [journal.ts:22](<D:/dev/copypaste/anygrok/packages/domain/src/journal.ts#L22>)–52：账本builder只允许demo，借贷平衡/业务digest/非负分区守卫。
- [commerce.ts:218](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts#L218>)–240：demo收款→唯一模拟交易→预付/lot/credit outbox；不是实时消费扣费。
- [native-control.ts:132](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L132>)–138：原生余额观察显示overdraft_possible及financial_posting_enabled=false。

缺口：
- **finance-production / 真实现金/消费凭证镜像/应付链只在demo** — P1 · wiring_missing；影响：正确不二扣/关闭auto不表示实际充值消费收益结算财务责任已实现。 修复：按独立获准范围实现provider事实→不可变平台账→核实native操作/逐笔来源/应付；不重建第二消费网关。 验收：实付赠金收益分域、同economic item唯一、退款调整/unknown占款真实PG及渠道核对。
- **data-plane-off / 生产模型数据面尚未开放/验证** — P1 · wiring_missing；影响：Caddy只有注释示例，demo API可用不等于可转发Grok的生产服务。 修复：审批精确协议/模型/account/group/billing/privacy后装配真实边缘；维持no retry/no duplicate debit。 验收：真实获准流量+负向admin/UI/auth拒绝、SSE断连/回压和计费证据验收。

搜索范围：
- `model route/reverse_proxy` @ `deploy/Caddyfile.production.example`：17-44全404且仅注释reference；未将default deny当安全缺陷。
- `postJournal` @ `packages/domain/src/journal.ts`：23仅demo；真实生产金融未开放。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：原生负余额/预占fail-open是native limitation，不能承诺硬零超扣。

## IR-011 密钥管理、隔离与最小权限

**结论：partial；不完全满足。**

规范：[01-native-sub2api-contracts.md:97](<D:/dev/copypaste/anygrok/docs/technical/01-native-sub2api-contracts.md#L97>) — “开户/Grok/分组变更专用full_access通路不在BFF通用请求线程持有；网络/进程隔离。”

代码证据：
- [app.ts:50](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L50>)–51：API启动直接创建native runtime。
- [native-runtime.ts:24](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L24>)–47：API进程持加密主密钥并同时装载read/admin/billing凭据到同一client；不符合独立privileged/credit worker要求。
- [native-runner.ts:47](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L47>)–131：独立AEAD file secret组件存在，但main未装配；AAD只ref，生命周期/轮换待完善。
- [anygrok-worker.service:39](<D:/dev/copypaste/anygrok/deploy/systemd/anygrok-worker.service#L39>)–41：模板明确普通worker不是privileged worker；没有对应单独高权限service。
- [postgres-store.ts:34](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L34>)–59：参数化仅业务库和同库配置拒绝，URL比较不证明DNS别名/ACL隔离。

缺口：
- **credentials-process-isolation / 配置native runtime时BFF同持三域凭证** — P1 · code_missing；影响：应用层path白名单不能替代credential进程隔离；条件性全权blast radius扩大，未证明实际部署注入或发生泄露。 修复：把read/credit/privileged分独立进程和秘密域，API只发限定领域任务；配置启动验证禁止高权admin进入BFF。 验收：API环境/进程无admin/billing secret访问；服务间越权负测和egress实际拒绝、轮换吊销留证。
- **at-rest-secret-proof / 内核凭证/备份实际加密、最小角色、保留与许可缺实证** — P1 · verification_missing；影响：本地AEAD组件/UI掩码不能证明native JSONB和备份加密。 修复：获准环境核验native写入/解密/日志/备份角色与分权，正式批准许可/隐私/地区并绑定失效。 验收：canary扫描全构建/日志/错误/备份，旧secret撤销、环境误连拒绝。

搜索范围：
- `SUB2API_READ_KEY/SUB2API_ADMIN_KEY/SUB2API_BILLING_KEY` @ `apps/api/src/native-runtime.ts`：42-47同进程装配；没有声称读取真实env。
- `privileged worker` @ `deploy/systemd/anygrok-worker.service`：40-41明确不是privileged profile。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：SEC003编号由review-identity独占，此条只给交叉证据；未读取任何runtime env/secret。

## IR-012 升级与兼容性门禁

**结论：partial；不完全满足。**

规范：[05-system-and-api-contracts.md:370](<D:/dev/copypaste/anygrok/docs/requirements/05-system-and-api-contracts.md#L370>) — “维护Sub2API commit、adapter、schema、API/OpenAPI、迁移、签名协议、能力矩阵及许可证审查版本清单。”

代码证据：
- [release-controller.mjs:55](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L55>)–83：pin限定官方repo/tag/commit/SHA/raw binary，不选latest；明确hash非发行者认证。
- [release-controller.mjs:126](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L126>)–205：检查operator-supplied合规/backup/approval/compatibility/maintenance/drain及绑定hash/有效期。
- [release-controller.mjs:312](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L312>)–342：promotion只manual plan/execute:false；不做自动迁移、服务或放量。
- [native-runtime.ts:9](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L9>)–23：runtime policy未绑定source commit/adapter/schema/config/version evidence；release gate未接API readiness。
- [schemas.ts:6](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/schemas.ts#L6>)–11：consumer/key原生status为任意label；native-control107/303非active都映射disabled，不是unknown state隔离。

缺口：
- **upgrade-runtime-integration / 版本证据门禁与实际native/dataPlane未完整整合** — P1 · wiring_missing；影响：controller验证输入文件形状/hash而不运行契约/恢复；API/worker/边缘不消费同一批准artifact/契约元信息，不能证明promote后范围不变。 修复：统一版本manifest和readiness/feature/edge白名单，实际测试生成有独立来源证据；无证据不升级。 验收：换commit/config/schema/组权限/模型范围立即失效；真实NC/回放/恢复灰度记录。
- **unknown-status / 原生未知Key状态被普通disabled折叠** — P1 · code_missing；影响：未来不认识的原生status能通过parser；写回读在未要求enabled时仍可能succeeded，不符合未知状态隔离约定。未证明资金损失或越权。 修复：原生commit绑定enum显式映射，未知返回STATE_UNMAPPED/held并关闭受影响写，不用二值兜底。 验收：inject未知状态时无confirmed成功、无默认active/disabled，保留原责任与安全错误。
- **release-automation-scope / 自动测试/升级执行未实现为生产自动化** — P2 · wiring_missing；影响：当前apply exit3/manual是诚实边界；若原需求包含自动升级仍有功能缺口。 修复：明确批准人工首版偏离，或在单独授权后实现隔离测试与受控执行器；不因此默认启动服务。 验收：独立受控演练记录固定候选、单writer、迁移前滚/回退及不双发真实业务。

搜索范围：
- `productionReady/NativeComplianceReport` @ `scripts/release-controller.mjs`：132-164仅验证外供证据结构；312-342明确manual no execute。
- `dataPlane/source_commit/adapter_version` @ `apps/api/src/native-runtime.ts`：已读policy/runtime装配，缺统一artifact/contract/meta integration。

历史测试：
- [release-final.stdout.txt:1](<D:/dev/copypaste/anygrok/docs/delivery/validation/release-final.stdout.txt#L1>)：历史35 PASS；合成制品、注入fetch/证据文件与离线边界检查，不是真实promote/迁移/灾备。（historical_not_this_review）
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：Native-first新约束覆盖旧最小扩展/CDC优先序，不把未fork作为不符合。

## NFR-SEC-004 输入输出schema及边缘防护

**结论：partial；不完全满足。**

规范：[06-quality-and-acceptance.md:27](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L27>) — “输入和输出按schema白名单验证，参数化数据库查询、CSP、CORS、请求大小/速率限制；URL不产生SSRF。”

代码证据：
- [app.ts:36](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L36>)–64：bodyLimit/Helmet/rateLimit/trustProxy=false/精确CORS；raw-buffer parser。
- [catalog.ts:53](<D:/dev/copypaste/anygrok/packages/contracts/src/catalog.ts#L53>)–66：strict path/query shape，只限次转换有界query整数。
- [postgres-store.ts:118](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L118>)–174：数据库值使用tagged参数化SQL。
- [http.ts:8](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts#L8>)–57：固定egress路径与目的地；redirect:error。
- [app.ts:83](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L83>)–116：custom/ordinary engine成功出口未统一response validation。

缺口：
- **schema-egress / 所有输出/跨字段与unknown状态校验未闭环** — P1 · wiring_missing；影响：安全组件存在但不能概括所有API完成schema输出；补充路由还绕普通contract metadata。 修复：统一HTTP出站schema，完整跨字段refinements与unknown状态拒绝；别把strict compiler本身当接线。 验收：HTTP每操作输出白名单/invalid enum/恶意JSON/超长输入及URL负向矩阵。
- **edge-security-proof / 生产CSP/WAF/限流及SSRF真实环境未验** — P1 · verification_missing；影响：只有API Helmet和模板，未证明静态页面/公开模型面及DNS/redirect全链防护。 修复：在获准环境验证原生边缘路由/WAF/受信代理/egress和页面CSP，不放开任意URL。 验收：原始URI/encoded路径、private/metadata跳转、跨域及超成本流量不产生未授权外送或金融副作用。

搜索范围：
- `parseOperationResponse|responseSchema` @ `packages/domain/src`：0结果；API常规出口send。
- `bodyLimit/helmet/rateLimit/trustProxy` @ `apps/api/src/app.ts`：36-40有实际实现；不报全缺。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：未进行渗透/SSRF利用验证；只判符合性缺口。

## NFR-SEC-005 Webhook原字节验签与持久重放防护

**结论：partial；不完全满足。**

规范：[06-quality-and-acceptance.md:28](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L28>) — “Webhook以原始字节按渠道正式协议验签，绑定环境、收款主体、订单、金额与币种，持久化防重放。”

代码证据：
- [app.ts:78](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L78>)–116：目录路由生成后，webhook-signature或service全部先返回503；常规结果直接send，未统一调用输出schema。
- [app.ts:41](<D:/dev/copypaste/anygrok/apps/api/src/app.ts#L41>)–49：rawBody保存但WH路由未使用它验签。
- [index.ts:118](<D:/dev/copypaste/anygrok/packages/payment-adapters/src/index.ts#L118>)–180：mock verifier与MemoryReplayStore存在；明确非正式provider。

缺口：
- **sec-webhook-live / 只有mock验签没有正式HTTP金融接线** — P1 · wiring_missing；影响：不能以34条mock PASS称真实通知认证/入账防重已实现。 修复：同IR006：正式verifier、命名空间永久inbox/交易约束、业务绑定与状态同事务后ACK。 验收：有效签名但错商户/环境/金额币种拒绝；重放冲突/存储故障不丢事实/多入账。
- **sec-provider-approved / 渠道正式协议及轮换审批未齐** — P1 · external_approval；影响：未选择真实provider；不应该擅自开放。 修复：锁定获准商户/环境/签名kid/窗口与正式协议。 验收：正式获准沙箱证据+商业许可分开登记。

搜索范围：
- `definition.security` @ `apps/api/src/app.ts`：89-90全部外部/内部503，安全但功能未接。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：本轮无真实secret、无正式provider操作。

## NFR-SEC-006 内容最小化与多租户隐私

**结论：partial；不完全满足。**

规范：[06-quality-and-acceptance.md:29](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L29>) — “默认不保留请求正文，分层视图隔离；上游自有账号可见性经人类验证，不能仅凭平台脱敏宣称私密。”

代码证据：
- [supply.ts:102](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L102>)–104：本人resource归属校验，供应投影匿名contribution且无consumer/key/IP/正文。
- [schemas.ts:19](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/schemas.ts#L19>)–20：usage只白名单计量与源引用，不采prompt/output。
- [Caddyfile.production.example:17](<D:/dev/copypaste/anygrok/deploy/Caddyfile.production.example#L17>)–44：真实模型数据面默认关闭，无平台正文存储代理。
- [supply.ts:11](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L11>)–45：真实共享池未接，demo-only不是上游隐私实测。

缺口：
- **privacy-real-evidence / 真实上游历史/文件/线程可见性和分层canary缺实证** — P1 · verification_missing；影响：本地DTO脱敏不能证明供给者在官方账号不可看买方内容；当前closed避免暴露但不是隐私需求已验收。 修复：经授权合成canary，分别验证平台日志/缓存/导出及上游历史/文件/线程，记录具体产品套餐client边界。 验收：人类签认适用范围/例外/留存删除；未知或泄露范围保持停用。
- **privacy-approval / 数据处理责任与例外告知需人类批准** — P1 · external_approval；影响：不能由自动测试或普通资源同意代签。 修复：明确控制者/处理者、上游可见性和保留告知及同意版本，变更失效。 验收：scope/套餐/client变化重开隐私gate，无批准不入真实跨用户池。

搜索范围：
- `listSupplyUsage` @ `packages/domain/src/supply.ts`：102-104有匿名owner投影。
- `supported supply/native` @ `apps/api/src/native-control.ts`：119-122无supply；真实隐私验证未产生于此链。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：未读取客户内容/浏览器状态；cache/files隔离未完整动态检验。

## NFR-SEC-007 永久金融唯一、不可改账及反滥用

**结论：partial；不完全满足。**

规范：[06-quality-and-acceptance.md:30](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L30>) — “金融及反滥用覆盖永久业务唯一性、不可改账、资金分域、自关联消费、恶意重试和提现占款；正式规则需批准版本。”

代码证据：
- [engine.ts:57](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L57>)–85：永久同key digest查重/不同payload冲突并scope重鉴权。
- [journal.ts:22](<D:/dev/copypaste/anygrok/packages/domain/src/journal.ts#L22>)–52：demo journal平衡/永久businessKey与非负守卫，生产直接拒绝。
- [migration.sql:1](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612010001_runtime_aggregate/migration.sql#L1>)–26：仅创建runtime_state singleton；CHECK仅包络版本、摘要格式、JSON对象；未落地66表业务FK/永久经济键/金额domain/独立append-only授权。
- [context.ts:14](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L14>)–23：demo新supplier仅置consumer.official_only；不是原生停消费/排空/旧Key/关联主体迁组。
- [native-control.ts:108](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L108>)–117：限制official_only的新policy不入market；没有既有Key全量迁移闭环。

缺口：
- **financial-db-invariants / 金融约束/不可变审计没有数据库独立强制** — P1 · code_missing；影响：只有singleton JSON UPDATE；持有runtime写权限可改整体历史，不等同normalized金融unique/FK/受限builder/append-only角色。未声称普通HTTP可改任意账。 修复：按原设计实现或批准等价存储/权限模型，独立append-only金融/审计、不可绕builder、永久经济唯一。 验收：实际PG运行角色不能UPDATE/DELETE posted/伪造verified；并发/重建证明不多分不多付。
- **anti-selftrade-live / 已识别关联主体与既有Key迁组未接** — P1 · wiring_missing；影响：只设本地official_only不能阻止既有market Key直接数据面消费。当前真实供给关闭，不能据此称当前可刷真实收益。 修复：供给准入前native停消费/排空/枚举迁Key/回读cache，关联受益关系持久受审；缺official供给则该consumer关闭。 验收：真实旧Key/关联A-B/fallback负测均拒入market，不以事后扣收益替代。
- **financial-policy-human / 真实费率币种分润/反滥用规则需批准** — P1 · external_approval；影响：fixture常量不构成商业政策。 修复：冻结有效policy版本/批准范围、金额scale、来源及准备金。 验收：缺审批真实金融继续关闭；不能把demo PASS视为生产完成。

搜索范围：
- `official_only/configureUserGroups` @ `packages/domain/src/context.ts; apps/api/src/native-control.ts; packages/sub2api-adapter/src/client.ts`：已读本地flag和user allowed_groups操作；不包含完整drain+all Key migration。
- `postJournal/CREATE TABLE` @ `packages/domain/src/journal.ts; packages/db/prisma`：demo-only与singleton已确认。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- [verified-regressions.stdout.txt:38](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L38>)：真实PG integration历史跳过；仅有File/Memory及合成/mock执行结果。（historical_not_this_review）
- 未知：finance子审对准备金部分释放/迟到调整另有细分记录；本条不覆盖其全部AC。

## NFR-SEC-008 供应链与服务边界安全及人类许可

**结论：partial；不完全满足。**

规范：[06-quality-and-acceptance.md:31](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L31>) — “依赖/构建清单和漏洞复核、外网暴露检查、服务最小权限测试、许可审批记录；缺许可不开真实业务。”

代码证据：
- [package.json:6](<D:/dev/copypaste/anygrok/package.json#L6>)–75：固定pnpm与精确依赖，脚本有verify/build/test/boundaries；无lint/SBOM/audit/license流程。
- [release-controller.mjs:55](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L55>)–83：固定制品来源/digest并明确hash不是publisher authenticity。
- [native-runtime.ts:42](<D:/dev/copypaste/anygrok/apps/api/src/native-runtime.ts#L42>)–47：同API进程可能同时持admin/read/billing，未按独立privileged profile。
- [Caddyfile.production.example:17](<D:/dev/copypaste/anygrok/deploy/Caddyfile.production.example#L17>)–44：管理/模型default deny，正式WAF为另行批准；不是生产外网实测。

缺口：
- **supply-chain-pipeline / CI/lint/SBOM/漏洞及license复核未落地** — P1 · code_missing；影响：锁版本与轻量boundary扫描不能替代依赖供应链持续审查；未发现不代表无漏洞，不引用未经联网核验CVE。 修复：补原生host CI、lint/import规则、SBOM/许可证清单及漏洞分诊审批例外，完整release版本manifest。 验收：frozen-lock、SBOM及license/漏洞复核artifact绑定构建hash，失败/未跑明确阻断而非默绿。
- **service-isolation / 服务最小权限与公开面实证不足** — P1 · verification_missing；影响：同IR011条件性BFF高权凭据；Caddy模板拒绝不等于外网/网络ACL真实隔离。 修复：分profile部署并检验进程/secret/network ACL与外网精确暴露，仅批准能力开放。 验收：实际native auth/admin/UI/DB/Redis不可公网到达，API不持full_access，越权任务拒绝。
- **legal-approval-scope / 商业/支付/隐私/客户端许可未有可验证签认** — P1 · external_approval；影响：default disabled符合安全默认，但功能与经营未实现完整放行。 修复：独立人类许可台账绑定范围/有效期/变更失效，不用布尔verified代签。 验收：每真实能力可追批准人/证据/过期策略；未批不开。

搜索范围：
- `glob *` @ `.github/workflows`：目录不存在；非仅未看到workflow文件。
- `SBOM|license|licence|audit|eslint|lint` @ `scripts/*.mjs + package.json`：只有说明/轻量扫描字样，未发现执行管线；root scripts清单已读。

历史测试：
- [release-final.stdout.txt:1](<D:/dev/copypaste/anygrok/docs/delivery/validation/release-final.stdout.txt#L1>)：历史35 PASS；合成制品、注入fetch/证据文件与离线边界检查，不是真实promote/迁移/灾备。（historical_not_this_review）
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：不读取网络依赖漏洞数据库，license具体义务未逐个审；列notChecked。

## NFR-REL-001 本地一次业务效果与唯一扣款权威

**结论：partial；不完全满足。**

规范：[06-quality-and-acceptance.md:37](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L37>) — “单次业务效果由数据库唯一约束和事务保证；同键异载荷冲突。”

代码证据：
- [postgres-store.ts:135](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L135>)–178：读写整个PlatformState；写锁定唯一platform行FOR UPDATE，clone/本地callback/JSON校验后整行JSONB更新+revision CAS。
- [migration.sql:1](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612010001_runtime_aggregate/migration.sql#L1>)–26：仅创建runtime_state singleton；CHECK仅包络版本、摘要格式、JSON对象；未落地66表业务FK/永久经济键/金额domain/独立append-only授权。
- [engine.ts:57](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L57>)–85：应用层唯一性/复制后提交有实现。
- [commerce.ts:218](<D:/dev/copypaste/anygrok/packages/domain/src/commerce.ts#L218>)–240：demo收款原子加入receipt、journal、lot、credit与outbox。

缺口：
- **db-business-unique / 数据库未实现业务unique/FK/不可改账约束** — P1 · code_missing；影响：singleton事务可防遵守Store的并发丢更新，但JSON字典应用检查不是要求中的永久DB经济唯一；所有历史可被同UPDATE权限覆盖。 修复：按设计拆分或正式批准等价约束，数据库独立防重复/关系错配与append-only。 验收：实际PG负向SQL、并发支付/同经济item补全/同key异载荷均证明无多效果。
- **financial-integration-proof / 无真实PG/内核/渠道并发效果验证** — P1 · verification_missing；影响：已有357合成pass不能证明生产金融全链。 修复：获准PG/native/provider实际核对订单/原生操作/镜像/收益/出款逐项。 验收：断连/重复回调及重启后同永久键无新增效果；保留DB核对证据。

搜索范围：
- `FOR UPDATE/runtime_state` @ `packages/db/src/postgres-store.ts`：135-178只有singleton行。
- `postgres skip` @ `docs/delivery/validation/verified-regressions.stdout.txt`：38明确1 SKIP。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- [verified-regressions.stdout.txt:38](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L38>)：真实PG integration历史跳过；仅有File/Memory及合成/mock执行结果。（historical_not_this_review）
- 未知：未观察真实重复金融效果；不把设计风险写为可利用。

## NFR-REL-002 Inbox/Outbox恢复重放与回补

**结论：partial；不完全满足。**

规范：[06-quality-and-acceptance.md:38](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L38>) — “Outbox/inbox可重放、恢复、去重且带证据；乱序迟到分页回补水位不丢记录。”

代码证据：
- [context.ts:33](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L33>)–46：本地outbox意图有持久字典；无lease/attempt/next_retry完整状态。
- [main.ts:5](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L5>)–36：实际worker入口构造Store/BullMQ；tick只在mode=demo时workerTick；native没有构造NativeRunner/轮询器/查询恢复/分profile执行。
- [native-runner.ts:193](<D:/dev/copypaste/anygrok/apps/worker/src/native-runner.ts#L193>)–240：可注入runner claim fenced但未main装配；无过期任务恢复/原单查询后完成链。
- [supply.ts:127](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L127>)–143：同event ID相异digest只异常，不持久quarantine；没有namespace inbox。

缺口：
- **reliable-delivery / 真实投递/摄取恢复及冲突隔离未完整实现** — P1 · wiring_missing；影响：BullMQ定时触发demo，不等于inbox/outbox可靠处理；缺persist cursor/retry/lease/死信/告警。 修复：装配DB权威relay/consumer、持久租约/因果与namespace冲突case和有界退避；Redis只提示。 验收：在事务/发送/远端成功/ack/租约各边界中断恢复比预期全集，同ID异payload隔离不覆盖。

搜索范围：
- `pollUsage|listUsagePage|backfill|lease_token|SKIP LOCKED` @ `apps/worker/src`：0匹配，已读实际main与runner。
- `ingestGatewayObservation` @ `apps/api/src/app.ts; packages/domain/src/supply.ts`：HTTP服务认证全部503；纯领域handler存在不等接线。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：原生无atomic usage+debit不能承诺源事件全集，必须继续保留原生缺口而非造outbox。

## NFR-REL-003 未知外部效果与原操作查询

**结论：partial；不完全满足。**

规范：[06-quality-and-acceptance.md:39](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L39>) — “超时故障保留unknown；原credit/payout查询不触发新效果；无权威查询人工核验，不按余额差推断。”

代码证据：
- [http.ts:58](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts#L58>)–84：持久reservation阻重复外写。
- [http.ts:101](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/http.ts#L101>)–158：写失败/timeout返回unknown，无自动retry。
- [worker.ts:31](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L31>)–64：demo credit/payout/refund unknown保留manual_hold，不能再当queued发送。
- [client.ts:231](<D:/dev/copypaste/anygrok/packages/sub2api-adapter/src/client.ts#L231>)–233：原credit query unsupported；无伪造not_applied。
- [main.ts:5](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L5>)–36：实际worker入口构造Store/BullMQ；tick只在mode=demo时workerTick；native没有构造NativeRunner/轮询器/查询恢复/分profile执行。

缺口：
- **unknown-resolution-flow / unknown安全保持但缺生产查询/核验完成通路** — P1 · wiring_missing；影响：拒绝重发是正确，但不是已实现原credit/payout查询恢复；main无真实provider或resolver，confirmed也hold。 修复：接独立受控query/resolution流程，决定性证据核对原ID/作用域/终局，缺证据hold。 验收：成功后丢回执、404、TTL、旋转actor后不新发/不解占款；已证实终局后可经批准完成原责任链。

搜索范围：
- `queryCreditOperation` @ `packages/sub2api-adapter/src/client.ts`：明确unsupported且测试noHTTP。
- `worker native path` @ `apps/worker/src/main.ts`：18-29不执行native；default no native writes。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：权威原单能力是native/provider限制，不能用余额差/人工按钮假补。

## NFR-REL-004 来源计量、历史冻结及迟到调整

**结论：partial；不完全满足。**

规范：[06-quality-and-acceptance.md:40](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L40>) — “用量来源和known/partial/estimated/unknown明确；历史规则冻结；迟到退款关联调整，不静默改已关账周期。”

代码证据：
- [native-control.ts:193](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L193>)–215：native usage诚实partial/held/null冻结版本，不自动posted或release。
- [supply.ts:148](<D:/dev/copypaste/anygrok/packages/domain/src/supply.ts#L148>)–149：binding epoch仅demo初始版本。
- [ops.ts:212](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L212>)–231：调整申请/审核仅demo账；postAdjustment无builder直接503。
- [worker.ts:8](<D:/dev/copypaste/anygrok/packages/domain/src/worker.ts#L8>)–13：worker只demo；终局/unknown不盲重放。

缺口：
- **historical-real-proof / 真实发生时价格/归属/资金来源冻结与修正链未接** — P1 · wiring_missing；影响：以null/held保守显示不等同能按发生时版本结算；调整post builder关闭。 修复：实现immutable epoch、维护窗价格证据、来源分配及迟到关联adjustment；缺原事实继续held，不按现价补。 验收：跨周期/换绑/补全多item/退款拒付不改旧分录、不重发收益，真实覆盖与receipt证明。
- **attempt-freeze-native / 原生缺全attempt/逐笔冻结收据** — P1 · native_limitation；影响：不能从最终usage account推导完整归因或用总额相等冒充逐笔。 修复：经产品/财务批准收窄承诺或等待上游正式原生能力；不要求默认fork/hook。 验收：报告scope/partial coverage与null事实，未证实收益不可释放。

搜索范围：
- `bindingEpochs/financial_posted/pricing_version_id` @ `packages/domain/src/supply.ts; apps/api/src/native-control.ts`：demo epoch与held观察已读。
- `postAdjustment` @ `packages/domain/src/ops.ts`：231明确builder unavailable。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- 未知：不对finance子审的62 AC做替代结论。

## NFR-REL-005 故障恢复与灾备不丢财务责任

**结论：partial；不完全满足。**

规范：[06-quality-and-acceptance.md:41](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L41>) — “故障降级恢复灾备不得丢财务责任；备份恢复和受控演练；RPO/RTO是待确认建议。”

代码证据：
- [file-store.ts:89](<D:/dev/copypaste/anygrok/packages/db/src/file-store.ts#L89>)–150：demo原子快照/锁/超时回滚明确，非生产灾备。
- [postgres-store.ts:118](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L118>)–133：DB异常脱敏且承认commit ACK unknown，未自动fallback或盲重试。
- [release-controller.mjs:144](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L144>)–164：备份/恢复证据flag/ref门禁存在，但不执行备份/恢复。
- [release-controller.mjs:305](<D:/dev/copypaste/anygrok/scripts/release-controller.mjs#L305>)–342：manual recovery plan保持maintenance，不自动旧binary/DB恢复。

缺口：
- **disaster-rehearsal / 真实备份/PITR/恢复/渠道重放演练缺失** — P1 · verification_missing；影响：FileStore崩溃恢复不证明生产PG/native/Redis/外部资金恢复；门禁引用不是恢复成功。 修复：完成获准加密分权备份、跨系统一致恢复与渠道/日志责任补齐演练。 验收：旧epoch/撤销资源不复活，unknown不重付；记录实测RPO/RTO和故障窗口全责任核对。
- **disaster-runtime / 恢复自动核对/补齐工作流未完整接线** — P1 · wiring_missing；影响：main无真实回补/渠道查询，恢复后靠manual hold不等于业务恢复完成。 修复：增加持久责任/恢复状态与受控reconcile重放工具，证据未齐停放款。 验收：宕机期间支付/用量/提现事件逐项归账无遗漏，演练结果可追溯。

搜索范围：
- `restore/backup refs` @ `scripts/release-controller.mjs`：144-164、305-342只证据验证/人工plan。
- `PG historical test` @ `docs/delivery/validation/verified-regressions.stdout.txt`：真实PG SKIP，不可据此报恢复PASS。

历史测试：
- [verified-regressions.stdout.txt:22](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L22>)：历史357 PASS/1 SKIP；API19、domain58、adapter46、contracts52、native-control18、runner19等为合成/mock/FileStore测试；PG integration明确SKIP，不证明生产集成。（historical_not_this_review）
- [verified-regressions.stdout.txt:38](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L38>)：真实PG integration历史跳过；仅有File/Memory及合成/mock执行结果。（historical_not_this_review）
- [release-final.stdout.txt:1](<D:/dev/copypaste/anygrok/docs/delivery/validation/release-final.stdout.txt#L1>)：历史35 PASS；合成制品、注入fetch/证据文件与离线边界检查，不是真实promote/迁移/灾备。（historical_not_this_review）
- 未知：不判RPO≤5/RTO≤60违反SLA；目标尚未批准/压测。

## NFR-PERF-001 控制面候选延迟

**结论：undecidable；不完全满足。**

规范：[06-quality-and-acceptance.md:49](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L49>) — “普通查询与本地受理P95≤500ms、P99≤1500ms为候选目标。”

代码证据：
- [postgres-store.ts:135](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L135>)–178：读写整个PlatformState；写锁定唯一platform行FOR UPDATE，clone/本地callback/JSON校验后整行JSONB更新+revision CAS。
- [serial.ts:5](<D:/dev/copypaste/anygrok/packages/db/src/serial.ts#L5>)–21：包括read在同Store FIFO串行；全state clone/load和singleton全局写竞争是需测风险。

缺口：
- **nfr-perf-001-measurement / 性能目标未冻结与未实测** — P2 · verification_missing；影响：全量JSONB重读/重写与单锁可能影响控制面，但没有批准负载或测量不能断言目标失败。 修复：获准候选profile下测端到端及分段P95/P99、错误率、冷/热缓存和真实durable受理；必要时拆分聚合/索引。 验收：有批准负载/环境/版本/数据集、原始分布/错误率/内存/coverage报告，按批准目标评价；不能把建议当SLA违约。

搜索范围：
- `test/performance suite` @ `tests 与 package.json`：已枚举tests仅integration/webauthn、api与e2e/console；root无performance脚本；历史已读结果无PERF负载报告。

历史测试：
- [verified-regressions.stdout.txt:38](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L38>)：真实PG integration历史跳过；仅有File/Memory及合成/mock执行结果。（historical_not_this_review）
- 未知：未执行任何压测；只有建议值，未声称违反已批准SLA。

## NFR-PERF-002 模型首字节/SSE附加延迟

**结论：undecidable；不完全满足。**

规范：[06-quality-and-acceptance.md:50](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L50>) — “固定模拟上游时额外TTFB/SSE帧延迟P95≤100ms为候选，非Grok TTFT。”

代码证据：
- [Caddyfile.production.example:17](<D:/dev/copypaste/anygrok/deploy/Caddyfile.production.example#L17>)–44：实际default404，流式反代只注释flush_interval=-1/no retry示例。

缺口：
- **nfr-perf-002-measurement / 性能目标未冻结与未实测** — P2 · verification_missing；影响：模型数据面未接，无法测量协议/断连回压/内存，不能用API mock吞吐代替。 修复：获准精确模型路线与固定模拟上游对照，测SSE增量帧/TTFB/取消/回压与内存，不发真实付费双流量。 验收：有批准负载/环境/版本/数据集、原始分布/错误率/内存/coverage报告，按批准目标评价；不能把建议当SLA违约。
- **nfr-perf-002-live-wiring / 度量所需真实执行链不完整** — P1 · wiring_missing；影响：demo或查询片段不等于生产该功能可用；功能缺口另见IR008/010。 修复：先完成对应真实数据面/worker/导出/摄取装配并维持安全门禁，再测性能。 验收：获准隔离环境完整正负链路可执行，失败不会丢事实/削弱鉴权。

搜索范围：
- `test/performance suite` @ `tests 与 package.json`：已枚举tests仅integration/webauthn、api与e2e/console；root无performance脚本；历史已读结果无PERF负载报告。

历史测试：
- [verified-regressions.stdout.txt:38](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L38>)：真实PG integration历史跳过；仅有File/Memory及合成/mock执行结果。（historical_not_this_review）
- 未知：未执行任何压测；只有建议值，未声称违反已批准SLA。

## NFR-PERF-003 计费事实到可见延迟与积压恢复

**结论：undecidable；不完全满足。**

规范：[06-quality-and-acceptance.md:51](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L51>) — “持久计费事实到Dashboard P95≤60秒、恢复2倍速率是候选。”

代码证据：
- [main.ts:5](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L5>)–36：实际worker入口构造Store/BullMQ；tick只在mode=demo时workerTick；native没有构造NativeRunner/轮询器/查询恢复/分profile执行。
- [native-control.ts:176](<D:/dev/copypaste/anygrok/apps/api/src/native-control.ts#L176>)–215：按需单页usage观察，无后台持续摄取时间水位/visible时点。

缺口：
- **nfr-perf-003-measurement / 性能目标未冻结与未实测** — P2 · verification_missing；影响：持续poller/backfill未接，缺persisted/ingested/visible分段和持续输入积压证据；无源事实不能当摄取快。 修复：先装配持久摄取/回补，记录event/persisted/ingested/visible及coverage，再获准持续输入与积压profile测试。 验收：有批准负载/环境/版本/数据集、原始分布/错误率/内存/coverage报告，按批准目标评价；不能把建议当SLA违约。
- **nfr-perf-003-live-wiring / 度量所需真实执行链不完整** — P1 · wiring_missing；影响：demo或查询片段不等于生产该功能可用；功能缺口另见IR008/010。 修复：先完成对应真实数据面/worker/导出/摄取装配并维持安全门禁，再测性能。 验收：获准隔离环境完整正负链路可执行，失败不会丢事实/削弱鉴权。

搜索范围：
- `test/performance suite` @ `tests 与 package.json`：已枚举tests仅integration/webauthn、api与e2e/console；root无performance脚本；历史已读结果无PERF负载报告。

历史测试：
- [verified-regressions.stdout.txt:38](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L38>)：真实PG integration历史跳过；仅有File/Memory及合成/mock执行结果。（historical_not_this_review）
- 未知：未执行任何压测；只有建议值，未声称违反已批准SLA。

## NFR-PERF-004 明细导出及周期结算容量

**结论：undecidable；不完全满足。**

规范：[06-quality-and-acceptance.md:52](<D:/dev/copypaste/anygrok/docs/requirements/06-quality-and-acceptance.md#L52>) — “单页P95≤1秒、导出受理≤500ms、批次≤30分钟均为候选。”

代码证据：
- [postgres-store.ts:135](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L135>)–178：读写整个PlatformState；写锁定唯一platform行FOR UPDATE，clone/本地callback/JSON校验后整行JSONB更新+revision CAS。
- [json.ts:4](<D:/dev/copypaste/anygrok/packages/db/src/json.ts#L4>)–5：默认全状态32MiB；byte budget不是容量规划。
- [context.ts:48](<D:/dev/copypaste/anygrok/packages/domain/src/context.ts#L48>)–62：全数组内存排序分页；无业务索引分页。
- [ops.ts:232](<D:/dev/copypaste/anygrok/packages/domain/src/ops.ts#L232>)–244：导出受理只排operation；真实worker未接构建。

缺口：
- **nfr-perf-004-measurement / 性能目标未冻结与未实测** — P2 · verification_missing；影响：没有100000记录/大导出/结算批准负载证据；全快照排序/写放大与全局锁是结构风险而非已测超标。 修复：获准数据量/规则/硬件下测页查询、导出受理/完成、批次及对回调/模型面影响，核对完整性和账本。 验收：有批准负载/环境/版本/数据集、原始分布/错误率/内存/coverage报告，按批准目标评价；不能把建议当SLA违约。
- **nfr-perf-004-live-wiring / 度量所需真实执行链不完整** — P1 · wiring_missing；影响：demo或查询片段不等于生产该功能可用；功能缺口另见IR008/010。 修复：先完成对应真实数据面/worker/导出/摄取装配并维持安全门禁，再测性能。 验收：获准隔离环境完整正负链路可执行，失败不会丢事实/削弱鉴权。

搜索范围：
- `test/performance suite` @ `tests 与 package.json`：已枚举tests仅integration/webauthn、api与e2e/console；root无performance脚本；历史已读结果无PERF负载报告。

历史测试：
- [verified-regressions.stdout.txt:38](<D:/dev/copypaste/anygrok/docs/delivery/validation/verified-regressions.stdout.txt#L38>)：真实PG integration历史跳过；仅有File/Memory及合成/mock执行结果。（historical_not_this_review）
- 未知：未执行任何压测；只有建议值，未声称违反已批准SLA。

## notChecked / 不外推范围

- NFR-SEC-001~003与NFR-OPS-001~004编号由其他独立复核者负责；本报告仅提供必要交叉代码证据。
- 未逐条审核全部FR/AC/TC/ND（由其他复核者覆盖），未将100个capability自报当功能实现。
- 未读真实.runtime/env/secret/用户数据/生产数据库/浏览器，不核实实际部署是否注入高权凭证。
- 未读取/重新联网核验原生Sub2API仓库代码；native事实采用指定固定提交规范及现有adapter实现，不冒充真实native contract PASS。
- 未逐依赖license/CVE/SBOM审查；无联网、无安装/审计命令。
- 未做完整静态页面a11y/CSP/缓存线程文件逐路径动态审查、全量导出/finance AC审查。
- 未查真实WAF/Caddy/systemd/TLS/ACL/PG17/Redis7.4运行状态，未测试灾备/性能/沙箱渠道。
- technical06完整endpoint逐项细粒度正负实现不全枚举；本报告聚焦26项平台约束，未审部分不能据此判implemented。

## 剩余不确定性

- 历史日志是已有执行证据，非本轮复跑；真实PG历史skip、Redis/native/provider生产验收未证实。
- 当前无可见用户审批记录可把66表→aggregate偏离认定为已获批准；实施文档中的lead批准不是用户批准。
- 操作员verified布尔与非空evidence_ref不是来源真实性/许可有效性证明。
- 报告指出条件性风险/符合性差距，不声称已存在现实可利用攻击或资金损失。

完整机器记录见[review-platform.json](<D:/dev/copypaste/anygrok/docs/review/2026-12-02/review-platform.json>)。
