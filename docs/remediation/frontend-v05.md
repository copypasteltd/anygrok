# AnyGrok v0.5 前端整改交接（apps/site、apps/console、packages/ui）

## 证据口径与边界

- 以[历史合并审查](<../review/2026-12-02/consolidated-review.json>)、[身份审查](<../review/2026-12-02/review-identity.md>)、[消费审查](<../review/2026-12-02/review-consume.md>)、[运营审查](<../review/2026-12-02/review-ops.md>)及原需求/技术文档为起点；未修改任何历史review文件。
- 仅修改独占前端源码及本目录前端报告。未改根package或lock，未install，未接真实凭据/资源/支付，未使用Docker/WSL，未启动替代服务器。
- 本报告的“软件接线已完成”只指源码和本地合成单元/transport测试，不等于原始gap全部验收，更不代表真实X、生产WebAuthn、供给、支付、通知渠道或G1–G3通过。
- 后续经root明确追加授权，本子代理新增[隔离浏览器验收脚本](<../../scripts/browser-v05-qa.mjs>)，在root管理的memory API与preview上以owned Edge profile执行九流程、320/768/1440、键盘与双标签退出。初始失败及修复均保留；[最终浏览器报告](<browser-v05/report.json>)仅本地合成范围passed，HTTP错误/pageerror/外链请求均0，tabs/CDP/进程/profile清理全部核实。多页fixture不足时明确未实测，不写多页PASS。

## 软件接线与gap映射

| Work package / gapId | 前端实现及本地证据 | 关闭口径 / 剩余范围 |
|---|---|---|
| W02 / GAP-079（及W02协作部分GAP-082） | [登录页](<../../apps/console/src/settings.tsx>)读取服务端action、必要协议正文/版本/摘要；不预勾。POST真实X会话后仅跳HTTPS x.com /i/oauth2/authorize；ops使用独立提供方和批准origin。 | 原“真实按钮恒disabled、只有demo入口”软件缺口已补。X应用批准、真实回调/scope/取消与受控实测仍属外部验收；return_to后端责任不由本UI断言通过。 |
| W07 / GAP-015、GAP-019、GAP-043、GAP-094、GAP-095（前端部分） | [通用命令与step-up](<../../apps/console/src/api.ts>)按operationId enabled/reason missing-off；native使用[已安装SimpleWebAuthn桥](<../../apps/console/src/passkeys.ts>)取得assertion/attestation，将签名字节提交正式begin/verify。校验原动作/目标/摘要/时效并续接新CSRF。bootstrap申请、列表、登记、因子撤销、恢复申请和[运营分权审核](<../../apps/console/src/ops-identity.tsx>)已有UI。 | 原“全s.demo写总闸、native仍走demoStepUp”软件缺口已补；不是仅删除disabled。未生成verified布尔。硬件、HTTPS RP、独立审批真实证据和新部署会话轮换仍需root/外部受控验收。 |
| W09 / GAP-090、GAP-091、GAP-092（前端部分） | [会话提供方](<../../apps/console/src/session.tsx>)统一取消私有查询、清缓存、跨标签广播、pagehide/pageshow复核、失效隐藏；安全页可确认撤单条或其他会话；退出回执不明可GET原退出状态。 | 单条撤销及跨标签清理软件入口补齐；脱敏设备/活动/过期时间为后端事实，不前端伪造。双标签与后退缓存需浏览器验收。 |
| W15 / GAP-105、GAP-107、GAP-108、GAP-109（前端部分） | 个人资料显示identity_profile来源/观测/最近登录与协议历史；导航新增通知偏好；[联系渠道](<../../apps/console/src/contacts.tsx>)只显示脱敏信息，创建后立即清目的地输入，验证只接provider签名receipt，不把queued/delivered当verified。 | GAP-109通知导航不可发现的软件缺口已关闭；资料与渠道UI已接。真实投递、退订执行、签名provider批准/密钥/渠道和隐私告知仍需外部授权；未称消息已送达。 |
| W17 / GAP-011、GAP-012、GAP-041（前端部分） | 目录与报价仍读取后端批准版本/单位；无未批准默认真实币种。 | 正式目录发布、资金政策和模型源需要root后端与批准证据，UI不生成这些事实。 |
| W18 / GAP-017、GAP-018、GAP-021、GAP-022、GAP-024（前端部分） | [Key页面](<../../apps/console/src/consumer.tsx>)独立GET详情、嵌套游标续页、pending/unknown原样显示、可恢复停用与终局撤销分开；已撤销不复活；native创建/交付按action能力；一次明文仅当前内存，60秒清除、离开/失效清除、主动复制且不自动重领。权限版本/创建/到期/最近使用显示实际字段。 | UI接线补齐。expiry/IP/budget没有获准执行子集时不显示可保存控件；native轮换持久saga、独立回读及未知查回需相应owner提供后端闭环，不能从按钮推断支持。 |
| W19 / GAP-028（前端部分） | [官网示例](<../../apps/site/src/developer-contract.ts>)只从有效期内deployment.api_routes与证据生成准确method/path/Base URL；缺失不凭openai字符串猜chat或responses。SSE/取消/重试说明不代发模型调用。 | 猜测路径示例的软件缺口已补。真实边缘、SSE、计费/断流语义需外部集成验证。 |
| W20/W21 / GAP-030、GAP-031、GAP-032、GAP-222（前端部分） | [查询范围](<../../apps/console/src/query-state.ts>)和[查询组件](<../../apps/console/src/query-ui.tsx>)发送服务器精确筛选；读page.next_cursor，继续保存后端window；改筛选清游标；用响应快照header绑定摘要/导出；Coverage显示as_of、source_watermark、window、gaps等实际字段；详情独立GET非当前页过滤。匿名供给查询不返回买方信息。 | 错读分页/覆盖与首个API页本地过滤软件缺口已补；真实源数据准确、全量摄取和签名快照安全性由后端测试负责。 |
| W22/W23/W24/W25 / GAP-033、GAP-039、GAP-036、GAP-037、GAP-038、GAP-061、GAP-171、GAP-173（前端部分） | 摘要逐币种/精度/计量桶显示，不相加未知或补0。导出create→原任务→状态/到期→同源下载，保留完整筛选/快照；[下载器](<../../apps/console/src/downloads.ts>)校验CSV/JSONL MIME，使用blob非response.json；拒绝HTML/JSON数组伪CSV。 | 导出UI缺失的软件部分已补；真实文件生成/CSV注入防护、全量worker、撤权下载审计由query/worker owner验收。 |
| W29/W33 / GAP-197、GAP-198、GAP-206、GAP-207（前端部分） | [供给页面](<../../apps/console/src/supply.tsx>)按动作能力、原申请/原操作推进，不前端active；真实授权仅awaiting_authorization+有效URL/批准origin；容量区分observed/source_updated/as_of/stale，不把查询时钟当探测。 | 原申请规则、协议全文、上游地址origin投影、隐私/隔离和真实观察源为后端及外部证据责任。缺失origin仍不外跳，不猜Grok域。 |
| W46 / GAP-225（前端防误展示） | 结算preview/ready_for_review不渲染已释放available；[资金展示辅助](<../../apps/console/src/query-state.ts>)只显示明确发布状态下的权威available，未知null不补0，不从gross推released。 | 前端预览误标已释放的软件路径已补；资金位置/账本正确需finance owner证据。 |
| W50 / GAP-159、GAP-160、GAP-161（前端部分） | 工单引用、独立可见消息读取、客服public/internal回复、分派与状态决定按细分action gate；关联用量可带非秘密引用；不把普通工单当账户恢复。 | UI能力补齐；跨主体归属、可识别秘密拒绝/脱敏与通知不泄露由后端负向测试确认，不由警告文案推定。 |
| W51 / GAP-163、GAP-165、GAP-166（前端部分） | [治理页](<../../apps/console/src/governance.tsx>)登记强类型工件→精确原引用新草稿；只读证据scope、申请/独立批准；[运营配置页](<../../apps/console/src/ops.tsx>)差异/影响/原因/批准引用/发布请求；回退需新版本不抹历史。界面只显示后端状态，validated/approved/backend_pending不被前端强算active。 | 原UI仅模拟激活的软件路径补齐；每kind真实运行消费者、生效回读和真实证据批准仍须root后端闭环。 |

## 权限、秘密与打包约束

- [动作门禁](<../../apps/console/src/capabilities.ts>)只接受actions[operationId].enabled===true；缺失、字符串true、角色operator/admin、其他动作enabled均不授予写许可。每个写前重新校验；未知路径拒绝。ops导航、路由、查询和按钮分别受控，不存在operator通配。
- [路由元数据](<../../apps/console/src/route-meta.ts>)提供typed navigation及精确职责映射；[应用路由](<../../apps/console/src/App.tsx>)按业务模块lazy载入。
- 不暗中发模型请求。API只同源受控路径；拒绝外站、dot-segment、编码斜线、反斜线/fragment。
- 一次Key、联系目的地和签名receipt不进入URL或持久缓存；待核实命令只保留意图SHA-256与原幂等key，不保留敏感body字符串。
- [Vite配置](<../../apps/console/vite.config.ts>)按React DOM、router、query、forms、schema、Radix、passkey及wire-contracts拆块；没有提高默认chunkSizeWarningLimit。第一阶段最大约273.96kB（wire contracts），不是原853kB单块。最终证据以下方最后构建结果为准。

## 实际执行证据

- [第一阶段测试JSON](<frontend-v05-tests.json>)：93项passed，0 failed。
- [第二阶段测试JSON](<frontend-v05-phase2-tests.json>)：130项passed，0 failed。构成：26既有格式/请求边界 +47能力/原意图签名/分页/下载 +9SimpleWebAuthn适配边界 +37工件/证据/独立审核/checkout +11官网路径契约。
- 测试均使用本地合成fixture/mock传输或签名适配边界，不是硬件签名、真实X、生产资源/款项/provider验收。maxWorkers=1/minWorkers=1。
- [第一阶段构建日志](<frontend-v05-build-phase1.log>)：app/ops exit0，无超过默认500kB的chunk；已收集后台job。
- [最终单批次验证日志](<frontend-v05-final-validation.log>)及[最终验证JSON](<frontend-v05-final-validation.json>)由[局部验证脚本](<../../apps/console/scripts/validate-remediation.mjs>)顺序执行console/site noEmit→130tests→app→ops→site。已实际收集：最终JSON.passed=true，六个步骤exitCode均0；最终app/ops最大块wire-contracts为278.65kB（gzip37.48kB），ReactDOM221.30kB，业务route约7.44–30.33kB，site主块329.66kB。无默认500kB超限警告，未提高阈值。源码及产物在本次验证完成后冻结。
- 两个旧phase2 Vite进程按root要求在metadata更新期间主动取消，属于中断（Windows exit1），不是完成，也没有用这些残留产物作为最终证据。第一轮final单批次中console Vite在240秒deadline时被SIGTERM终止（exitCode=null、ETIMEDOUT），noEmit×2与130tests此前已exit0；[超时JSON](<frontend-v05-validation-timeout.json>)及[超时日志](<frontend-v05-validation-timeout.log>)完整保留。后只把局部验证脚本的单命令deadline改为600秒重跑，没有提高chunk阈值或放宽测试；最终结果仍以最后验证JSON为准。所有已启动后台job均已跟踪并收集，最终job列表无running。另通过仓库路径限定的Windows进程查询核对遗留Vite/esbuild/validation子进程，最终无匹配；[进程清理记录](<frontend-v05-process-cleanup.json>)保留结果。

## root后续集成与外部批准

1. 已获root授权完成的本地合成浏览器验证见[分轮验收与真实缺陷修复](<browser-v05/browser-remediation.md>)及[最终报告](<browser-v05/attempt4-report.json>)；覆盖范围：X未批准原因/真实入口契约、demo正常进出、Key创建→原操作→一次领取（含step-up旋转），双标签退出/后退清理，跨页筛选/摘要/导出，工单public/internal与分派，治理独立审批，恢复分阶段，320/768/1440及键盘焦点/弹窗回归。
2. 只有配置和有效审批就绪后才能进行真实X回调、HTTPS RP硬件WebAuthn、正式OIDC人员准入、通知provider投递/签名回执、供给Grok授权隐私/现金隔离、正式托管支付和SSE数据面。此轮未调用这些服务，不写PASS。
3. 服务端必须继续校验所有对象归属、职责/不可自审、原scope摘要、有效期、旧证据撤销、执行回读。前端disabled和提示不替代安全边界。
4. 尚无证据支持真实Key高级IP/expiry/hard-budget时维持关闭；不将bool verified或配置表单填写当能力验收。
