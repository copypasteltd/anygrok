# v0.5 storage first stable checkpoint

## 范围与事实边界

负责 W-32 / W-54 / W-55 / W-59 的存储部分；依据历史 review workPackages、原需求财务不变量和 66 表技术 SQL。历史 review 和 spec 没有改。未安装依赖、未使用凭据/支付/真实资源、未调度 Docker/WSL、未连接或迁移任何 PostgreSQL。所有新增说明在本目录。

**不是 66 个 repository 全部完成，不是已可直接上线，也不是 PG 集成 PASS。** 逐表状态在 [checked coverage](<storage-checked-coverage.json>)。

## 实际可执行源码接线

- MemoryStore / FileStore / PostgresStore 在 commit 边界（含绕开 domain 的调用）检查 audit 历史前缀、permanent journal/receipt/allocation/settlement-line、冻结 quote 条款、epoch 归属、永久业务键、引用关系、精确金额/借贷平衡/余额投影/lot 守恒。FileStore 原有跨进程锁、超时与 crash/recovery 不被替换。合法 quote 状态/accept/link、lot 分区、earnings 状态可变；证据 facts 不可变，仅允许同事务带目标审计的一次 verified→revoked。
- v1 snapshot 先按原 payload 验 digest，再调用 domain upgradePlatformState 补新字典；旧摘要不被新字段误判。下一次真实 commit 才写新字段和新摘要。
- PostgresStore 非 demo 要求 environment + nativeDatabaseUrl。预连接拒绝 business/native 同库，生产会验证真实运行角色不是 owner/superuser/DDL/financial/verifier 混权角色。Memory/File 仍仅 demo。
- PostgresStore.open / transaction **实际双写** platform_users、external_identities、audit_events，不只是写 DDL。身份约束为 environment/provider/stable_subject；审计独立 INSERT 与同事务 content-hash readback。另有 mappingVersion=1 的三张列式 compatibility claim 表，实际存 native namespace、native object→platform owner、稳定经济身份，永久 unique/FK，不能把它们算成 66 个金融 repository。
- 有结构化参数化 RelationalUnitOfWork / RelationalRepositories，以及严格独立 financial provisioner / command / verified fact repositories。它们写真实业务列而非 generic JSON table。各方法缺少 policy/instance/order/evidence 时拒绝，不用 simulation 或布尔 verified 填事实。
- SQL restricted post_cash_receipt / post_consumption_mirror 只接收源 ID 与固定账户 ID，自己读原单、quote、原 transaction、verification、金额、币种和主体，生成双分录并调用私有 post_journal。普通 runtime 没有金融表 DML 或这些函数 EXECUTE；verifier 也不是 runtime。发布的公共输入端不会接受任意 journal lines。
- 新生产 journal 进入兼容 aggregate 前，必须已由 normalized source builder post，并且每一行 owner/account/side/normal/amount 对应；只写 JSON 不会获得金融通过。其余 earning/settlement/payout/refund source-specific normalized builder 和真实 HTTP/worker 配线尚需继续，不能删除该门禁假装完成。

## 迁移与权限设计

新增有序 002–006 migration（每份显式 BEGIN/COMMIT 原子边界，尚未对 PG 执行）：完整 66 表、amount/precision domain、永久经济 unique、FK/RESTRICT、所有权区间 EXCLUDE、审计/历史 append-only、posted journal 和 line 不可后加、versioned namespace claims，以及独立 NOLOGIN 组角色。003/005 是平台业务 schema 内防御 trigger，**不进入原生 DB**。历史 spec 写无 trigger 的前提是严格 builder-only；本实现为 singleton 逐步拆分增加平台内 history guard，属于明确记录的强化而非偷偷改变 native。

DDL 的 btree_gist **不自动安装**；要求 DBA 先获批置于 public，用显式 opclass，不让 runtime CREATE EXTENSION。角色创建也仅发生授权 migration，而非服务启动。新增角色不是凭据；部署要给彼此独立的 LOGIN 最小成员权限，禁止多个金融职责集合并到 HTTP runtime。不可用 db push 抹掉 domain/EXCLUDE/grants。

原始 66 表设计中需要可控 builder 才能保证的跨表聚合与真实外部证据，没有因为 DDL 存在就升级成已验事实。Prisma 只映射实际 identity/audit/aggregate 模型，更多业务列由 typed SQL 操作。

## 备份与恢复库（没有真 restore）

backup library 提供 AES-256-GCM（随机 nonce、AAD、keyRef、tag）、含 LSN/snapshot/hash/config/secret version/独立故障域/分权责任人的版本 manifest，以及只读 restore plan verifier。校验实际读取 artifact 字节重算的 SHA-256/size 与指定 snapshot/LSN/version、责任快照、账本不变量；auditArchiveAnchor 对每条事件重算递归归档链，不信任末条自报摘要，缺任一项即 held。成功也只返回 ready_for_authorized_drill，并明确保留 native/渠道/独立归档/RPO/RTO 外部检查，不返回 restoration PASS。业务库 never 读取 native DB；原生 snapshot 必须另由获准工具产生。

## 本轮本地证据

- package-only Vitest maxWorkers=1/minWorkers=1 最终全域复验：64 passed、2 PostgreSQL skipped，含原有 36 个锁/timeout/cross-process 用例、一次证据撤销与真实 backup bytes/全事件归档链负向校验；[最终全域报告](<storage-final-checkpoint-tests.json>)。
- 最终冻结局部复验（含 audited revoke、实际字节与全归档链）：25 passed、1 PostgreSQL skipped；[冻结复验报告](<storage-freeze-tests.json>)。两次数字重叠，不可相加成新总数。
- 只读 noEmit storage TypeScript exit 0。Prisma 6.19.3 validate、generate、generated import smoke exit 0；没有 connect/query/migrate。
- 早期失败如测试文件名缺 runtimestate 扩展已修并复验；pnpm wrapper 缺 pinned tinyglobby 时改用已安装 runner，未 install。
- 所有后台 job 已逐项收集；最终收尾前若出现新诊断须追加而非覆写历史 review。

## 仍需明确授权/开发，不能全记已闭

1. disposable PG17 + 独立 owner/runtime/verifier/provisioner/command/builder LOGIN 授权后执行 migrations 和真实 role/lock/unique/FK/immutable negative tests；没 URL 的 integration test 明确 skip。
2. 66 表剩余实体的 repository 与 domain/worker transaction typed normalization 继续拆分，尤其 funding/attribution/earning/settlement/withdrawal/refund；当前 ledger 只承诺明确列举的源专用 builder。
3. 稳定 supply subject 的可信上游证据、正式商户/原生 namespace 映射、政策与职责批准、DBA extension/角色/备份归档授权；不能用 receipt helper 或任意 approval 替代真实验证。
4. 两库/secret/config/evidence 真一致备份、独立故障域复制、托管 key custody、留存删除控制、恢复后的渠道逐单责任核对和测量 RPO/RTO 演练。
5. 完整业务 audit 钩子（登录、拒绝、读、下载、高风险终态）由 root/auth/projection scope 接线；本 scope 保证其存储不可改，不声称事件全集已完整。

结论：本轮关闭了可本地复验的源码安全缺口，显著改善 W-32/54/55/59；这些 workPackage 含外部验收义务，**fullyClosedGapIds 留空**，不把未测 SQL/恢复/真实金融写成 PASS。
