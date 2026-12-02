# AnyGrok v0.5 原生运行、部署与证据手册

> 这是当前源码的操作契约与部署前检查，不是上线许可或实环境通过报告。约束始终是 Native-first / HTTP-only、无 fork、无内核 DB、无本地 Docker/WSL/容器/VM。所有真实 OAuth、资源、商户、银行、数据库与原生宿主操作均需另行授权；本轮未执行。

## 1. 工具链、源码与编译产物

- 根版本来自 [package.json](<../../package.json>)，pnpm 精确 10.34.9 / Node24，依赖已安装，**不要重复 install**。[bootstrap](<../../scripts/bootstrap.mjs>) 默认只校验 pin、固定 SRI 与现存发行成员，不下载/安装。[pnpm wrapper](<../../scripts/pnpm.mjs>) 拒绝未核验 PATH 版本；root 已从既有精确 SRI cache 离线修复本机工具，本文件不将早先缺文件诊断写成当前永久故障，也不伪称干净机器已验证。
- 只读核验：node scripts/bootstrap.mjs --check；node scripts/verify-lock.mjs。只有获得新机器安装授权时才显式 --download / --download-replace / --install-dependencies；修复保留旧工具备份，不能默认覆盖真实工具。
- [根 env 索引](<../../.env.example>) 所有值留空，只列变量名；不要整体 source。它包含互斥 profile 名称，复制全部即可能因凭据域混入而拒绝启动。
- 默认 workspace export 指向 src，源码命令采用 node --import tsx；生产命令必须 node --conditions=production，选择 workspace dist。NODE_ENV=production **不会**自动选择条件导出。
- 编译前确认业务 Prisma client 已生成。仅明确获批时运行 node scripts/pnpm.mjs db:generate，再 node scripts/pnpm.mjs build。生成 client 不是迁移；db:migrate 会连接业务 DB，不能对内核 DB 执行，也不得当应用启动步骤偷偷运行。本次文档同步不 build、不 migrate。
- 源码 synthetic smoke：node --import tsx scripts/tests/runtime-smoke.mjs source；编译后 synthetic smoke：node --conditions=production scripts/tests/runtime-smoke.mjs compiled。它们是无监听 memory inject，不证明真实 PG/Redis/native 或生产启动。

## 2. 独立服务与权限域

[worker main](<../../apps/worker/src/main.ts>) 显式选择 [service runtime](<../../apps/worker/src/service-runtime.ts>) 或 [native runtime](<../../apps/worker/src/native-runtime.ts>)，不会从 native 失败回落 demo。production 要求 native、业务 PG、显式 environment 与 Redis URL；Redis 仅唤醒，outbox/financial correctness 在业务 DB。队列故障不等于可以重放外部资金。

| 进程 | 固定选择 | 可注入的唯一外部凭据域 / 模板 |
|---|---|---|
| BFF/API | 不使用 worker profile | [API env](<../../deploy/env.production.example>) / [API unit](<../../deploy/systemd/anygrok-api.service>)；会话、identity/OIDC、受限 native read/delegation。不得有 provision/supply/credit/admin/billing/payment signing/release 权限。 |
| local worker | WORKER_SERVICE_PROFILE=local | [env](<../../deploy/env.worker-local.example>) / [unit](<../../deploy/systemd/anygrok-worker.service>)；本地业务任务，无外部写凭据。该 env 装为 /etc/anygrok/worker.env。 |
| payment | WORKER_SERVICE_PROFILE=payment | [env](<../../deploy/env.worker-payment.example>) / [unit](<../../deploy/systemd/anygrok-worker-payment.service>)；PAYMENT_CONNECTOR_POLICY、专属请求签名私钥、SOURCE_EVIDENCE port，不能有任意 native profile key。 |
| notification | WORKER_SERVICE_PROFILE=notification | [env](<../../deploy/env.worker-notification.example>) / [unit](<../../deploy/systemd/anygrok-worker-notification.service>)；身份通知策略、联系人只读 secret reader、通知专用签名 key；无支付/native key。 |
| observability | WORKER_SERVICE_PROFILE=observability | [env](<../../deploy/env.worker-observability.example>) / [unit](<../../deploy/systemd/anygrok-worker-observability.service>)；ALERT_DELIVERY_CONFIG_FILE 指定批准告警路由/收据公钥；当前客户端没有独立 token env，不虚构 ALERT_DELIVERY_TOKEN。未知观测不当健康。 |
| reconciliation | WORKER_SERVICE_PROFILE=reconciliation | [env](<../../deploy/env.worker-reconciliation.example>) / [unit](<../../deploy/systemd/anygrok-worker-reconciliation.service>)；固定端点只读渠道/native reconciliation token，不是发送资金身份。 |
| native read | WORKER_SERVICE_PROFILE=native + NATIVE_WORKER_PROFILE=read | [env](<../../deploy/env.worker-read.example>) / [unit](<../../deploy/systemd/anygrok-worker-read.service>)；仅 NATIVE_READ_CONFIG/KEY。 |
| native provision | 同上，provision | [env](<../../deploy/env.worker-provision.example>) / [unit](<../../deploy/systemd/anygrok-worker-provision.service>)；仅 provision 密钥、私有 credential store、独立 native evidence attestor/registry。 |
| native supply | 同上，supply | [env](<../../deploy/env.worker-supply.example>) / [unit](<../../deploy/systemd/anygrok-worker-supply.service>)；仅 supply profile、callback private key、隔离 secret store 与独立 source evidence。 |
| native credit | 同上，credit | [env](<../../deploy/env.worker-credit.example>) / [unit](<../../deploy/systemd/anygrok-worker-credit.service>)；仅 credit profile，原操作 unknown 不重 add，缺权威原单证据则 hold。 |

所有 unit 是 **未安装模板**：专用非 root 用户/组、独立 env 文件/ACL、单实例、固定 compiled entry；必须由 operator 预建账号/目录、校验 Node 路径、文件所有者、业务 DB runtime role、专属 egress method/path。模板不是网络沙箱，不替代 egress enforcement。高权 worker 默认 Restart=no，不能用进程重启绕过未知外部效果。

业务 DATABASE_URL 不得与原生库同身份/同数据库，不给平台服务内核 DB 权限。不要继承统一“大 env”。secret/private key 不进版本化 policy、日志、浏览器、命令行参数或源码包。联系人 store 的 API writer/notification reader 所有者与 ACL 拓扑须按实际 owner 校验逻辑单独验证；不能仅给两个服务相同目录就声称分权可运行。

## 3. PG prepared-unit 与独立 source evidence

- [API composition](<../../apps/api/src/app.ts>) 和 worker 接 NORMALIZED_VERIFIER_ENDPOINT + NORMALIZED_VERIFIER_SERVICE_TOKEN，两者成对。Postgres 非 demo 的 normalized units 必须经独立 verifier authoritative proposal replay/预持久化，再由低权 runtime 事务原子 apply；BFF 不能拿 ledger_builder/evidence_verifier/private signing 权限代替。
- [prepared port](<../../packages/db/src/prepared-unit-port.ts>) 使用固定 HTTPS、scoped authorization；HTTP ack 不是实际 DB 生效证明，真实 registry/unit 状态仍在业务 PG 核查。不可提交“可信 after JSON”或 verified=true 来跳过服务端重演。
- [source receipt port](<../../packages/db/src/normalized-source-port.ts>) 收原始签名字节，独立验证并持久化。payment worker 必须在 claim/send 前检查 port namespace/capability；回执先本地 exact intent 验证，再事务外存原 raw/signature，核 ack payload digest 和 deterministic evidence UUID，之后注册/应用。失败保留 unknown/责任，不二次发送。connector_status 非最终资金事实仍验签，不释放占款。
- native provision/supply/credit 还需 NATIVE_EVIDENCE_RUNTIME_CONFIG、NATIVE_EVIDENCE_ATTESTOR_TOKEN、NATIVE_EVIDENCE_REGISTRY_TOKEN。[native evidence runtime](<../../apps/worker/src/native-evidence-runtime.ts>) 固定 /native-evidence/capabilities、/native-evidence/readback、/evidence-receipt，challenge/namespace/profile/kinds/expiry 签名核验；独立 attestor 以自己的受限身份回读原生，不把 caller rawFacts 当 authority。签名私钥留 attestor，不放 native worker。
- **独立 verifier / attestor / registry 的目标宿主部署、真实 PG role/RLS、并发/重启事务、迁移与资金事实核验本轮 NOT_RUN**。配置 URL 不等于服务已部署或门禁通过。

## 4. 首个运营身份：离线两人签名 bootstrap

[bootstrap-operations](<../../scripts/bootstrap-operations.ts>) 已有可执行 CLI，默认 dry-run：

~~~bash
node --import tsx scripts/bootstrap-operations.ts --artifact /private/approved-bootstrap.json
~~~

准备独立受控本地 trust 文件与准确 OPERATIONS_BOOTSTRAP_TRUST_FILE / OPERATIONS_BOOTSTRAP_TRUST_SHA256，deployment binding 使用 ANYGROK_ENVIRONMENT、DATABASE_URL、APP_ORIGIN、OPS_ORIGIN。dry-run 校验本地 trust pin、两个独立 person/key 签名、OIDC/identity/权限 ceiling、时效和 digest，**不连接 DB、不建会话/消费者或凭据**。

真正 --apply 需要另行授权、空 native domain、ANYGROK_MODE=native、STORE_DRIVER=postgres、ANYGROK_OPERATIONS_BOOTSTRAP=allow-empty-domain、准确 artifact 文件 SHA 与 payload digest 两个 pin，以及与 artifact 完全一致的 IDENTITY_POLICY_JSON/OPS_OIDC_CONFIG_JSON。CLI 用已核验签名生成原始批准/人员 grant/evidence/audit，不是手工把 staff boolean 打开。生产应用只允许一次空域初始化；已有域/错签名/串号/过期均拒。实际空业务 PG 与真实身份 IdP 应用/恢复演练仍需人类批准，不能从合成 CLI 单测外推。

## 5. 数据平面、支付与目标能力

[Caddy 模板](<../../deploy/Caddyfile.production.example>) 仅精确 POST /v1/responses；forward_auth 固定服务 Bearer 访问私有全局 stop 门，caller Key 不进 control，control token 不进 native；其余原生 UI/auth/admin/system/setup/internal 不公开。token 缺失/服务不可达/stop 则不转模型。仅 native 对客户 Key/group/扣费有权威。Caddy adapt/TLS/SSE/真实 stop propagation **未测**；不能以静态配置称已部署。

支付/出款是 anygrok.connector.v1 通用受控协议，不是某命名厂商已接入。批准 policy、商户/namespace/币种、独立原始回执持久化、hosted checkout、受益人 provider proof 与 server cooldown 是源码前置；真实商业/地区/KYC/银行/支付沙箱均另批。unknown 原引用查询而非重发，paid/principal/earnings 分域不因启用 worker 消失。

## 6. 外置 release：默认 dry-run，明确批准才执行

[controller](<../../scripts/release-controller.mjs>) 的 discover/stage/check/approve 默认只计划；显式 --write 加 ANYGROK_RELEASE_WRITE=stage-and-record 才网络/记录。固定原仓库/tag/commit/asset/SHA，不追 latest、不改内核；SHA 是字节 pin，不是上游发布者签名。

[executor](<../../scripts/release-executor.mjs>) 有实际 fixed-argv 原生执行源。可信独立 policy + signed bundle 默认仍 dry-run；--execute / --approval-id 及 exact environment policy/candidate/approval 门全部满足才维护→排空→停止→备份→迁移/恢复→固定 binary current 原子切换→canary→限量 resume。任何结果未知保 journal/lock/maintenance，不盲 replay。DB改变 rollback 需要独立 restore proof，不只换 binary。**本轮没有运行真实 systemctl、helper、DB restore 或生产部署**。执行器固定 worker 单元名为 anygrok-worker.service；新增分域单元不会自动被该名字停止。实际排空/维护 helper 与签名 drain proof 必须覆盖所有启用的 profile/发送者及 callback 责任，未覆盖不得把该模板直接用作完整发布自动化；本次不擅自扩展协议或命令集。

## 7. 分 runner 测试与源码包

~~~bash
# Vitest；不包含 scripts 下 Node test runner
node node_modules/vitest/vitest.mjs run --maxWorkers=1 --minWorkers=1 <explicit-scope>
# 工具/发布/边缘是另一个 runner，必须显式运行
node --test --test-concurrency=1 scripts/release-controller.test.ts scripts/release-executor.test.mjs scripts/tests/caddy-contract.test.mjs
node --test --test-concurrency=1 scripts/tests/packaging.test.mjs scripts/tests/toolchain.test.mjs
# identity bootstrap 是 TypeScript Node test runner
node --import tsx --test --test-concurrency=1 scripts/bootstrap-operations.test.ts
# 只读约束与离线供应链
node scripts/verify-lock.mjs --source-check
node scripts/verify-lock.mjs --supply-chain releases/supply-chain-v0.5.0
~~~

不要把多次重复执行、Node 与 Vitest 的重叠 scope、静态 AST 声明数简单相加成“独立 unit 总数”。浏览器入口为 [browser-v05-qa](<../../scripts/browser-v05-qa.mjs>)，需要已获准的 loopback demo API/构建预览，使用独立 owned browser/profile并清理；不是生产 OAuth/真实渠道证明。这里仅对 root 建议脚本指向，不修改根 scripts。

所有 owner freeze 后 node scripts/package-source.mjs；Python3 默认 PATH 或显式 PYTHON_EXECUTABLE（Windows native路径，不是 /c/...）。包根含 apps/packages/scripts/config/deploy/docs/tests/.github 及元数据；根 integration/e2e 和 scripts Node tests 都须包含。排除 runtime/reviewtmp/secrets/build/artifacts/依赖/旧包；manifest exact set/hash/size/CRC、clean extracted sandbox 静态套件声明复核。抽取 verifier 使用宿主 TypeScript，不在 sandbox install 或假称运行全套 app tests。新 archive 名称从 root version 导出、原子发布，历史 review/旧包不覆盖。

## 8. 放行账单

工具 pin、源码本地模拟、文档/模板/static checks 可以有局部 PASS。**PG17/Redis7.4、独立 verifier/attestor、原生 Sub2API、Caddy/Linux/systemd、真实 IdP/OAuth、上游许可/隐私、命名支付/银行、生产性能/恢复/外网安全仍不得写 PASS，缺实证是 NOT_RUN/BLOCKED**。CVE/许可证尚未人类审查则 NOT_RUN；SBOM/精确 lock 不证明无漏洞。部署前按需求 TC/AC/ND 逐项版本化证据与授权复核，不用配置存在性替代实际运行。
