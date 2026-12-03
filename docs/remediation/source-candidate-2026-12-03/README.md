# 不可变源码候选与独立重建实证

[English](<README.en.md>) · [状态摘要](<status.json>) · [逐步执行结果](<clean-rebuild.json>) · [尝试记录](<attempts.json>) · [使用指南](<../../guides/source-reconstruction.md>)

## 固定的候选

- 源提交：bca938d9d3fff5ab31ed148d5ba65f2a626fe772。
- 文件名：AnyGrok-source-v0.5.0-candidate-20261203-bca938d.zip。
- 大小：25,729,021字节。
- SHA-256：610afd2730cf1273592a786a8592d1bc55becb273a28e02a9fc057b8de82d724。
- 精确成员：2449个源码文件及1个嵌入manifest，共2450项。
- [源码清单](<archive-manifest.json>)与[归档验证](<archive-validation.json>)分别记录每个文件哈希、CRC、精确成员和静态声明清单。

164个测试文件、1830个AST声明调用只是静态清单，不是执行通过数；分组/辅助调用不计为测试，参数化/循环展开不推算。归档验证显式使用TypeScript5.9.3外部解析器执行解包后的脚本；真正独立构建在另一个新目录完成锁定安装，不借用宿主node_modules。

## 实际独立重建

2026-12-03 08:55:08—09:04:28（Asia/Taipei），原生Windows/Node24.21.0/Python3，13步全部exit0：

1. 外部精确成员、路径、CRC、哈希检查并解包到新目录。
2. 从官方npm下载并按固定SRI核验pnpm10.34.9。
3. 使用新依赖store、copy导入、frozen-lockfile和ignore-scripts安装。
4. 核对清单和锁定494个依赖。
5. 解包目录自身校验源码，解析器位于其新node_modules内。
6. TypeScript服务端全构建。
7. 官网Vite构建。
8. APP Vite构建。
9. 独立Admin Vite构建。
10. 源码内存烟测。
11. production导出条件的编译产物内存烟测。
12. 前端包边界扫描：检查构建时随机合成标记及raw/base64/hex/URL编码形态未进入产物。
13. 解包目录运行13项归档回归测试，13/13通过。

起始目录无node_modules、.tools、dist和生成客户端；依赖来自独立安装。环境不继承数据库、native、支付、会话、NODE_OPTIONS或NODE_PATH；HOME、npm配置和缓存为独立目录。包与锁文件的原始哈希在结束后再次一致。无业务数据库、native/支付/身份服务请求或HTTP监听器。

[逐步日志与哈希](<clean-rebuild.json>)包含真实exit、时长、原日志哈希及公开版本哈希。公开日志进行了本机路径标准化与秘密内容过滤，不能把公开日志哈希误认为原日志字节哈希。

## 保留的失败尝试

- 62d1b47候选静态检查完成并产生不可变文件后，Python默认终端编码无法输出中文路径JSON，命令失败；该候选保留但不作为最终通过候选。
- 1f3af5d候选独立安装、所有构建和两种烟测通过，后因runner缺少检查器必需的合成标记而停止；未降低检查器要求，修复runner后以新提交完整重建。
- 最终bca938d候选13步全部通过。见[尝试记录](<attempts.json>)，没有将失败记录回填成PASS。

[旧文件不变证明](<old-artifact-preservation.json>)核对10个历史ZIP/manifest/validation/指针；旧AnyGrok-source-v0.5.0.zip仍为16,893,279字节、哈希1a39be6abfa821bd2321f570a1b83704c1b5a7ad8461cb8ca95661462af34986。

## 交付与边界

ZIP保存在本地根releases目录并作为独立交付附件；GitHub源码分支包含固定提交源码、指南与本证据，Git忽略ZIP不表示可覆盖旧包。不要把仓库后来新增的证据文档说成已经包含在bca938d源码包中；包内sourceCommit是唯一版本绑定。

本报告只证明固定源提交可以独立安装和构建、通过所列合成烟测及归档回归。不是全量产品测试、真实PG迁移/角色/并发、Prisma生成、Redis故障、native完整能力、真实IdP/收付、备份恢复、Linux目标或商业/财务/法律批准。生产仍HOLD。
