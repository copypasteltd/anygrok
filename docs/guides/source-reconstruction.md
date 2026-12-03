# 不可变源码候选与干净重建

[English](<source-reconstruction.en.md>) · [部署](<deployment.md>) · [验证](<../releases/verification.md>)

## 两层证据，不混称

源码ZIP的CRC、精确成员、SHA-256和AST声明清单只是静态检查，不是依赖安装、测试执行或可部署证明。打包器先在宿主校验归档数据，再在系统临时目录调用归档中的检查入口；仅该静态阶段显式提供宿主TypeScript5.9.3解析器，并记录external_parser来源。它不是对任意不可信归档的安全沙箱。

真正干净重建使用新的解包目录、独立依赖store和安装，起始不含node_modules、工具缓存、dist或generated client。环境清单排除数据库、native、支付、会话、NODE_PATH和NODE_OPTIONS；用户npm配置与HOME/临时路径替换为独立目录。继承代理仅用于官方依赖下载，不回显代理值。

## 从固定提交生成候选

在规范main工作目录先完成检查并提交。工作树必须干净，Git跟踪文件必须与源码选择器完全一致。候选标签只接受小写字母、数字和连字符；提交必须是完整40位哈希。

~~~sh
node scripts/package-source.mjs --candidate candidate-20261203 --source-commit FULL_COMMIT_SHA
~~~

设置PYTHON_EXECUTABLE可选定本机已有Python3解释器。生成名为AnyGrok-source-vVERSION-LABEL.zip及同stem的.manifest.json/.validation.json；三个目标均不可覆盖，重复标签拒绝，不把新源码写进旧ZIP。未指定候选的旧命令也拒绝覆盖同版本ZIP；新候选不修改旧package-validation.json或source-manifest.json。

打包过滤运行态、凭据、.tools、node_modules、生成物及旧归档；文本秘密扫描与二进制哈希清单分开。生成器在读文件前后核对当前提交，逐文件校验避免构建中漂移。

## 显式独立重建

以下参数均使用操作者选定的绝对路径；报告不能覆盖原始归档。只在明确允许下载依赖时加最后的标志。

~~~sh
node scripts/clean-rebuild.mjs --archive ABSOLUTE_ZIP --validation ABSOLUTE_VALIDATION_JSON --python ABSOLUTE_PYTHON --report ABSOLUTE_REPORT_JSON --install-dependencies
~~~

流水线：外部精确解包校验 → 官方精确pnpm10.34.9归档核验 → frozen-lockfile/ignore-scripts独立依赖安装 → 锁定依赖校验 → 解包目录自身源码校验 → TypeScript服务构建 → 官网/APP/Admin构建 → 源码烟测 → production条件的编译产物烟测 → 前端包边界检查 → 归档回归测试。依赖安装不执行任意postinstall脚本，不连接业务或native数据库，不启动HTTP监听器。每步有限时，记录exit、时长和日志哈希，首个失败即停止，保留工作目录供检查。

对当前源码的重建通过不意味着所有测试、所有平台或真实数据库已验收；Prisma客户端生成、迁移及生产角色/并发应作为明确额外步骤，不能从内存烟测推断。不得调度本地Docker/WSL/容器/VM。

## 检查命令

~~~sh
node --test --test-concurrency=1 scripts/tests/packaging.test.mjs scripts/tests/clean-rebuild.test.mjs
~~~

已执行结果：[candidate-20261203-bca938d完整实证](<../remediation/source-candidate-2026-12-03/README.md>)，13步exit0；失败尝试及旧包不变证明分别保留。候选的实际哈希、源提交、旧包不变证明和干净重建结果在发布记录中另行写入，不提前填写PASS。后续更新同步维护本指南双语、变更记录并推送各发布分支。
