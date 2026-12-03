# U-18新批准赠金发放：独立原始回执与单次执行

[English](<README.en.md>) · [状态](<status.json>) · [部署指南](<../../guides/bonus-issue.md>) · [固定原生契约](<upstream-contract.md>)

## 实现

本轮只补齐新批准的原生正向加额发放，固定Sub2API提交f53641e53c8da5efd959595c1eac696bdc0a3a57，不修改内核或连接原生DB。通用原生加额可能触发推荐返利hook，且没有专用赠金bucket／原生交易ID，因此需独立政策契约显式批准shared_execution_balance与affiliate_side_effects=reviewed；原政策没有新协议时行为不变。

- 原始政策与两名审核者批准的intent带original_http_single_dispatch_v1；新命令有available准入。历史claimed/held可能已发送，没有该准入，不能补发。
- 私有HMAC日志永久预留command、actor/idempotency、随机admission和精确请求；规范化bonus_dispatch_reserve事件与准入原子提交。只有本次赢得新预留且提交ACK明确成功，才继续。
- 专用bonus_issue profile只允许固定POST add，拒绝subtract／原生读／通用admin。transport永久栅栏完成后，用最新时钟、当前业务状态和独立registry重新核验批准、政策、owner与风险。
- 原始HTTP200响应字节只进入私有日志，原请求／目标／金额／nonce均精确绑定。余额不比较前后差值，不据此推断效果。
- 独立来源用只读业务source、只读原始日志和当前原始registry重建候选；独立Ed25519 signer与registry保存原文后，既有bonus_apply权威重演原子生成nonrefundable／non-earning账批及配平journal。
- native_operation_ref明确是capture-derived HTTP操作引用，不冒充上游交易ID。平台不写consumer execution_balance，不进行第二次模型扣费。

## 实际验证

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 最终相关回归 | 15文件，140/140通过 | [报告](<final-exact-request-regression.json>) |
| 当前源码闭包严格测试类型 | 161源码文件，零诊断，noEmit | [报告](<strict-source-tests.json>) |
| 真实ESLint | 33变更源码／测试文件，零错误、零警告 | [报告](<eslint-final.json>) |
| 全仓服务构建 | tsc -b --force exit0 | [状态](<status.json>) |
| 准备单元／独立verifier整合 | 原始reserve与apply均经真实HTTP port、权威重演和VerifierPersistence（fake SQL） | [整合](<prepared-policy-mapping-recheck.json>) |

本机日志测试真实使用Windows私有文件、fsync／rename、重启、损坏状态、只读访问与junction拒绝。网络为注入合成HTTP，原始签名由测试独立密钥验证；没有真实原生加额、银行／支付、PG迁移、容器／WSL／VM。重叠报告测试数不相加为独立需求总数。

## 审查中修复

1. 日志锁／fsync等待期间赠金或批准过期，原先仍可能POST。现在在transport永久预留之后、HTTP之前重新核验最新业务授权；过期／关闭时不发出请求。
2. 最早未知发送原单会挡住后续独立命令。现在有界轮转跳过缺原始回执或无法恢复的原单，保持原栅栏并继续处理后续批准命令。
3. 单笔原始恢复原先可能扫描并hold其他待处理赠金。新增精确commandIds范围，专用writer只恢复自身原单。
4. 独立verifier对规范化政策UUID直接查原始政策标识，导致合法原单被拒。现在使用既有mappedId精确一对一匹配原政策，再核对原始批准subject与摘要，没有新别名或绕过来源。
5. 新赠金凭据域被普通BFF／worker和通用source入口显式拒绝；不会误混写入、签名与普通读取秘密。

## 保留的失败与限制

[首次整合](<issue-integration-initial.json>)保留不兼容notes格式及发送前拒绝；格式改为既有marker允许的bonus-issue:UUID后通过。[准备单元初测](<prepared-unit-integration.json>)、[命名空间复验](<prepared-namespace-recheck.json>)、[批准／政策映射复验](<prepared-complete-recheck.json>)保留夹具缺少environment／decided_at和发现的政策映射接线问题。[严格类型初测](<strict-source-tests-initial.json>)保留夹具类型问题，修复结果另存。审查发现的真实等待过期与队首阻塞问题有[专门回归](<dispatch-boundary-recheck.json>)。没有将失败报告改写为PASS。

[迁移005](<../../../packages/db/prisma/migrations/202612030005_bonus_dispatch_admission/migration.sql>)只扩展prepared-unit中的精确available→reserved转移与不可变事件，保留旧分支、禁止runtime直接DML；只静态检查，尚无真实PG执行证明。原始私有HTTP日志可能含个人字段，不公开、不提交仓库；公开事实仅包含摘要和来源范围。

## 剩余与交付

U-18发放sender代码、部署入口和独立原始回执核验已实现；真实推广预算、两人独立批准、原生加额与推荐返利副作用、目标迁移／权限／并发、生产部署仍未验收。混合余额上的赠金扣回及原生换币能力未证明，本writer不启用subtract或convert，原始外部收据处理仍保留。过期原始回执不续期，未知原单不重发。生产状态HOLD，整体目标继续active。

现有315ed85源码包只绑定前轮提交。本轮验证后将生成独立名称、完整Git提交绑定的新候选，保留旧ZIP／manifest／validation字节。后续证据文档提交不回写固定源码包。界面未变，既有媒体不改称真实赠金运行证明。

最终发送回调同时核验操作ID、actor/idempotency、实际HTTP方法、账户路径与原始请求体。错目标、错金额或换notes即使复用了合法操作ID，也在HTTP前拒绝；[精确请求回归](<exact-request-boundary.json>)9/9通过，[最终相关回归](<final-exact-request-regression.json>)140/140通过。中间a17b4f2候选原样保留，最终交付绑定之后的修正提交，不把中间验证冒称最终源码。

最终交付候选已验证：`candidate-20261203-720bb37`，源提交`720bb37aa93b6b548b8b6cc6eaf02d2088237441`，26,379,683字节，SHA-256为`123953a1fdaa9b215bfb9eb3494c84359cef0368f5117fda37a5a76c123d9b13`。[13步独立重建全部通过](<archive/clean-rebuild.json>)，[19个旧文件哈希未变](<archive/preservation.json>)，[精确源码manifest](<archive/archive-manifest.json>)和[归档验证](<archive/archive-validation.json>)分别保留。176个测试文件、1907个声明只是静态清单，不是执行通过数。公开日志标准化本机路径与换行，原始与公开版本哈希分开；后续证据提交不回写固定ZIP。
