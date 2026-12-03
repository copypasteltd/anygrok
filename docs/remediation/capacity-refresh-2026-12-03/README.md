# U-12原生Grok快照刷新与权威持久化

[English](<README.en.md>) · [状态](<status.json>) · [部署指南](<../../guides/supply-observation.md>) · [固定版本来源](<upstream-contract.md>)

## 本轮完成

固定Sub2API提交f53641e53c8da5efd959595c1eac696bdc0a3a57的账户用量GET已接入。运行配置必须显式允许native.supply.observation并绑定准确配置与快照年龄；只对固定账户请求source=active，不使用force，不改内核或直接访问内核DB。这个GET可能探测上游billing或更新原生缓存，不能冒称完全无副作用。

worker与独立来源方使用分离凭据。独立来源前后核对原命令、owner、resource、binding、namespace、批准与期限，并自行重读原生；capacity_observation和外层native_supply_refresh按原始签名字节进入registry，规范化verifier再查当前原始凭证、重演before-state并应用。实际capacity_observations表映射已复用。

原生request/token计数严格保留字符串，仅作为上游快照。未核实included权益，included_remaining与unit仍为null。未知错误保留固定标记、raw错误文字不公开；新probe不能把旧header续成健康。刷新不自动解除人工暂停、风险屏障或启动共享。

## 实际验证

| 验证 | 结果 | 证据 |
| --- | --- | --- |
| 最终相关回归 | 15文件、182/182通过，无跳过 | [报告](<final-related-regression.json>) |
| 当前源码闭包严格测试类型 | 190源码文件，零诊断；noEmit | [报告](<strict-source-tests.json>) |
| 真实ESLint | 27个变更源码/测试文件，0错误0警告 | [报告](<eslint-final.json>) |
| 全仓服务构建 | tsc -b --force exit0 | [状态](<status.json>) |
| 真实API响应 | 2项测试及3份脱敏状态响应 | [采集报告](<capacity-response-capture.json>) · [响应索引](<../../media/responses/README.md>) |

定向验证包含真实HTTP适配器、独立Ed25519签名、原始签名验证、两份精确凭证、调用方与权威重演一致，以及PreparedUnitHttpPort→authoritative verifier→VerifierPersistencePort（仅fake SQL）的完整连接。native读取均为注入的合成HTTP，真实PG、native及金融服务没有调用；没有本地Docker/WSL/容器/VM。不同重叠报告的测试数不相加成独立需求数。

## 发现并修复的问题

- 刷新失败原来缺少规范化提案上下文，无法走权威持久化；新增严格supply_hold，绑定原命令digest/fence/lease。
- 原来当前政策撤权或门禁停止会同时拦住失败hold；现在固定命令的失败可以记录，成功路径继续要求当前授权。实际执行中撤销gate/policy/approval/evidence的四种场景及重演已通过。
- 丢弃未知错误码可能把异常快照变健康；现在未知错误与非空错误文本只留下固定存在标记，正向health被阻止。
- 更新probe时间不能续期旧响应头；未来时间戳、超龄、错binding或owner、撤销的registry原凭证和虚构included数量拒绝。
- Supply公开policy原样透出内部sharing_rule_version_id，严格DTO产生500；现在公开字段白名单过滤，内部政策和审计源数据不删。真实API返回200且不泄漏native ID/原始快照。

## 失败记录

[首次整合](<refresh-integration-initial.json>)保留了夹具错误混用billing凭据的拒绝；[ACK诊断](<refresh-chain-diagnostic.json>)保留了回执夹具返回raw摘要而非payload摘要的拒绝；[policy/projection初测](<refresh-policy-projection-regression.json>)保留了发现的scope允许表和legacy字段兼容问题；[API初测](<capacity-http-initial.json>)、[严格DTO诊断](<capacity-http-diagnostic.json>)保留了内部policy投影500及夹具UUID问题；[严格类型初测](<strict-source-tests-initial.json>)保留了测试诊断字段错误。修复后结果另存，没有将原失败文件改写为PASS。独立采集脚本的简化夹具被拒绝，最终只发布通过同一实际API测试路由的响应。

[来源说明](<source-notes.md>)和[重演接线分析](<replay-seams.md>)是当时的源码笔记，后续具体实现以最终源码/报告为准；笔记不是额外验收通过。

发布检查核对746个本地文档链接无缺失，2526个源码文件无未处理秘密命中。首次扫描将租约比较表达式识别为token赋值；[原报告](<publication-scan-initial.json>)保留，只调整比较空格后扫描通过，未改检测规则，8项来源测试再次通过。

## 剩余与源码包

U-12从“刷新直接hold”推进为原生快照、独立来源与权威持久化代码已实现。本轮没有具备真实权威的included额度／权益提供者，真实native目标scope执行、PG迁移/角色/并发、商业/隐私/财务批准仍未完成，生产保持HOLD。

前一bca938d候选与13步独立重建证明仍有效，但只绑定那个固定提交，不包含本轮新增实现。本轮候选已生成：candidate-20261203-315ed85，源提交315ed8597711f1a373dd2cdd3c76474d65fc58ab，26,062,654字节，SHA-256为6c041e816e25d92612d3ead35a6eae4563fe1477580e6e02f226ab512a8984f6。[13步独立重建全部通过](<archive/clean-rebuild.json>)，[13个旧文件不变](<archive/preservation.json>)，[精确源码清单](<archive/archive-manifest.json>)与[归档校验](<archive/archive-validation.json>)分别保留。170个测试文件、1870个声明是静态清单，不是执行通过数。后续证据文档提交不回写固定候选ZIP。公开日志将本机路径和换行标准化，原始日志哈希与公开版本哈希分开。
