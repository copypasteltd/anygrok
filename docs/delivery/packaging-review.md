# 源码包边界只读复核

- 复核时间：2026-12-02，按 lead 请求有界只读审查；唯一新增文件为本报告，未修改打包脚本、源码或部署模板，未执行打包、安装、浏览器、服务、DB 或虚拟化命令。
- 已读取：[source packager](<../../scripts/package-source.mjs>)、[ZIP writer](<../../scripts/zip-source.py>)、[交付记录](<source-delivery.md>)、[native readiness](<native-readiness.md>)及 [Caddy](<../../deploy/Caddyfile.production.example>) / [env](<../../deploy/env.production.example>) / [原生 unit](<../../deploy/systemd/sub2api.service>) / [PM2](<../../deploy/pm2/ecosystem.config.cjs>)。
- 本次目录观察时仓库根 releases 尚不存在：**未看到实际 source ZIP / source manifest / package-validation，最终 ZIP 验证 NOT_RUN**。以下明确区分源码问题和已存在路径，不把静态审查说成成包通过。

## 1. 必须修复的实际问题

### P1：独立 ops 构建目录未排除，会进入源码包

[packager:4–6](<../../scripts/package-source.mjs#L4-L6>)只按 basename 排除 dist，**没有 dist-ops**。本次直接目录枚举确认 apps/console 下 dist 与 dist-ops 都存在；前者排除，后者仍会递归收集。和“node_modules/generated/dist 全部构建物排除”的目标不符，且构建产物可能包含已替换的 VITE 配置。需要增加 dist-ops 排除，并在 ZIP 最终成员检查中拒绝它；本次未改脚本。

### P1：package-validation 中 secret/cache 未包含的断言没有验证支持

[ZIP writer:18](<../../scripts/zip-source.py#L18>)固定写 secretAndRuntimeCachesIncluded=false，而脚本实际只做 CRC 与 manifest 条目 SHA；没有 ZIP 成员敏感路径扫描、secret 内容检测或完整 allowlist。因此这个 false 不能当安全验收结论。建议改为 not_scanned/unknown，或真实执行排包规则后报告具体规则、命中与覆盖。**目前不能据该字段断言“包中无 secret / cache”。**

### P2：排除规则只覆盖 .env 前缀，不覆盖其他秘密/缓存文件

[packager:4–6](<../../scripts/package-source.mjs#L4-L6>)会排除 .env、.env.local 等并仅放行 .env.example，也排除 .runtime、.tools、.pnpm-store 等；但没有对 api.env、worker.env、config.local.json、credentials、私钥、*.log、*.sqlite、.cache、.vite 等建立明确拒绝。不是说本次发现这些真实 secret，而是**尚无规则/检查证明它们不存在或不进包**。需要按源码 allowlist 或显式敏感路径 denylist 封口，再核最终 ZIP；不要读取/发布本机真实 secret。

## 2. 本次已核对的正确排包点

- [packager:4–6](<../../scripts/package-source.mjs#L4-L6>)在任意深度跳过 node_modules、generated、dist、.git、.runtime、.tools、coverage、test-results、playwright-report、__pycache__，并排除 *.tsbuildinfo / *.pyc 与 symlink。**这仍不覆盖上一节的 dist-ops。**
- 实际存在的七个 docs/qa/roadmap-edge-profile-* 目录（124384、132160、137832、141564、142092、144292、89376）均被现有 roadmap-edge-profile- basename prefix 排除。glob 观察还看到其中 LevelDB *.log，说明不能打包整个 docs/qa 不筛选；当前该特定前缀有效。
- 另外 profile-* prefix 被排除，但其他命名的浏览器 profile 未建立通用规则。docs/qa 中 archify-browser-fallback 是审查证据目录，不能仅因 browser 字样就当真实 profile；应人工区别可交付截图/报告与 Cookies/Local State/History/Preferences/缓存目录，最终 ZIP denylist 至少核这些特征。
- 两个已存在历史归档 [需求旧 ZIP](<../releases/AnyGrok-requirements-v0.2.zip>)、[技术旧 ZIP](<../technical/releases/AnyGrok-technical-development-v0.3.zip>)位于 basename 为 releases 的目录，因 walker 在目录层面直接跳过，当前不会进入包；根 releases 也跳过，避免把旧交付/自身再套进去。
- 文件级 rel.startsWith('docs/releases') 在 Windows 的反斜杠相对路径上不匹配，但**当前 basename releases 已经先跳过，因此不是当前旧 ZIP 泄入原因**。建议以后统一 slash，不能把该文件级判断当跨平台保障。

## 3. ZIP manifest 验证：已有与缺失

[ZIP writer:8–17](<../../scripts/zip-source.py#L8-L17>)已有 workspace containment、读入字节 SHA 与 manifest 对照、ZIP CRC，以及逐 manifest 记录回读 SHA；这些是实际实现，不是发布者签名，也不证明制品真实性。

仍缺：

1. 检查 ZIP 成员集合 **精确等于** manifest 路径集合加 manifest 本身；拒绝重复成员/重复 manifest path、绝对路径、反斜杠、空段、. / .. 和规范化名称碰撞。resolve containment 只约束源文件，不校验传给 writestr 的原始成员名。正常 Node walker 产物相对安全，但 Python writer 可单独接外部 manifest，输入不应被无条件信任。
2. manifest bytes 字段没有复核；只比 SHA。ZIP 内 manifest 也未解析回读与外部 manifest 原始字节/条目集合做一致性验证，存在写入过程中清单被替换时报告仍只基于内存旧对象的审计缺口。
3. 没有最终 ZIP 的 forbidden-path 测试（node_modules/generated/dist/dist-ops、浏览器 profile、真实 env、旧 archives、runtime/cache）。这应是交付验收，不只是打包前 walker 规则。
4. 直接写最终 ZIP，失败可能留下部分/旧 validation。宜 temp ZIP + 校验成功后原子 publish；失败明确清理临时并避免旧 PASS 误归属新包。没有实际成包，所以本次不认领 CRC/hash/manifest PASS。

## 4. 部署模板与文档准确边界

- [Caddy:17–44](<../../deploy/Caddyfile.production.example#L17-L44>)默认 api host 所有 native 路由 404；唯一 exact POST 模型原生 reverse_proxy 整段注释。UI/auth/admin/setup 不通过公网开放，app/site/ops 的 /api/v1 指向平台 Nest，ops 独立 host；无伪造 Caddy 内置 rate limit。**未执行 Caddy parser/TLS/公网验证。**
- [env 示例](<../../deploy/env.production.example>) secret 留空、危险生产能力 false；[原生 unit](<../../deploy/systemd/sub2api.service>) release 只读、DATA_DIR 独立、Restart=no；[PM2](<../../deploy/pm2/ecosystem.config.cjs>)为可选原生监督示意，不与 systemd 并跑、不接管 Sub2API。均不是已部署或已验生产声明。
- [source-delivery:25](<source-delivery.md#L25>)仍写“其他等待根依赖链接完成”。lead 本轮消息已报告 backend 类型、354 tests PASS + 1 PG skip、site/console build、Prisma validate/generate PASS（不连接）等，**本次没有重跑或独立收取这些日志**。最终交付页应由 lead 用真实结果更新，保留 PG skip / browser QA 整合中 / 生产未验证，避免旧“验证中”文字和最终结果互相冲突。
- 当前[升级范围](<source-delivery.md#L19-L21>)准确：controller 为 stage/check/plan；apply manual_operator_action_required / exit3，不实际服务重启、不改生产 DB。继续维持 Native-first、no fork/no DB read-write/no hook，真实商业/支付/计费门禁不由打包通过替代。

## 5. 给集成者的最终交付检查

先修 dist-ops 与不实 secret/cache 断言；冻结源码与 QA 变更后再生成 ZIP。对实际 ZIP 执行 CRC、所有文件 size/SHA、成员集合与内嵌 manifest 一致性、重复/穿越成员、敏感/profile/cache/generated/dist-ops/旧 archives 拒绝检查；把 archive SHA、条目数、覆盖与 NOT_RUN 明确记录。产物存在并验证后才称“源码包已验证”，不称“生产已上线/已升级”。

## 6. 修复复核与 resolution（2026-12-02 后续只读）

重新读取修正后的 [Node packager](<../../scripts/package-source.mjs>)与 [Python writer](<../../scripts/zip-source.py>)，未执行打包、未修改脚本：

- **RESOLVED（源码确认）**：explicit roots/root metadata allowlist；dist-ops、cache、已知 profile、env/key/log/archive 拒绝规则；所选 text 的 private-key/GitHub/AWS signature scan，并明确“非全面 secret 审计”；删除原无依据 secretAndRuntimeCachesIncluded=false 断言。
- **RESOLVED（源码确认）**：manifest safe/unique path；源与 ZIP 内逐文件 size/SHA；ZIP exact unique member set、CRC、内嵌 manifest 原始字节相等；partial ZIP 校验后 os.replace，Python 阶段先移除旧 validation，失败清理 partial。此前第 1 节 dist-ops 与不实 false 问题及第 3 节主要完整性缺项不再是当前版本结论。
- **仍需注意的确切细节**：[Python:24–25](<../../scripts/zip-source.py#L24-L25>)先 resolve 再 is_symlink，后者已针对解析后的目标，不能识别原 path/祖先为 symlink。Node walker 正常路径会跳 symlink，workspace containment 仍拒 workspace 外目标，故不是已证实本轮漏包；但独立 Python 输入/并发替换成 workspace 内 symlink 能绕“拒绝所有 symlink”语义。若保留此保证，应先检查未解析 path 和祖先，或说明只覆盖 Node 正常扫描时静态 symlink。
- **仍需注意的确切细节**：旧 validation 在 [Python:10](<../../scripts/zip-source.py#L10>)清除，但 [Node:12–13](<../../scripts/package-source.mjs#L12-L13>)signature scan 若先失败，Python 不会运行，上一轮 validation/ZIP 仍在。调用方必须以本次 exit code 和 manifest/archive digest 认定成功，不能仅看到旧 PASS 文件便发布；建议在 Node 尝试开始时使旧 validation 无效。
- **残余验收而非声称失败**：Python ZIP 回读目前不独立再执行 forbidden-path policy，而是依赖 Node 已筛选的 manifest；exact set/size/hash/CRC 实现已到位，最终成包仍需检查成员中无 profile/cache/dist-ops/旧 archives 等。所选 signature 扫描并非所有 secret 格式，不能扩大其声明。

lead 本轮消息另报告 memory API 浏览器 8 checks PASS、file 单独 regression PASS、live 仍 off；这里仅归属该消息，不重跑、不转写为生产验收。**本次仍是脚本静态修复确认，不是最终 ZIP 已生成/已验证。** 生产 Caddy/systemd/原生计费/真实 DB/迁移/支付等 NOT_RUN 边界不变。

