# AnyGrok v0.4 源码运行入口

> 交付的是可构建、可测试的业务源码与本地模拟闭环，不是已接通真实渠道的生产平台。真实 X/Grok、商业供给许可、支付、出款、生产 PostgreSQL/Redis 与内核兼容仍须目标环境验收。

## 1. 环境与安装

- 原生 Node.js 24 LTS，固定 pnpm 10.34.9；不使用 Docker、WSL 或虚拟机。
- 在项目根运行 `node scripts/bootstrap.mjs`：下载并校验固定 pnpm，使用 frozen lock 安装，默认忽略第三方生命周期脚本。
- 后续命令统一通过 `node scripts/pnpm.mjs …`，或自行安装的匹配 pnpm 10。
- 所有源码与文档都在当前工程；不需要 DSH 实现仓库、全局密钥或本机绝对路径才能启动。

## 2. 推荐：构建后本地演示

```text
node scripts/pnpm.mjs build
node scripts/bundle-demo.mjs
```

两个终端分别执行：

```text
node .runtime/bundles/api-demo.cjs
node scripts/preview.mjs
```

这会使用私有本地文件模拟存储。若仅做快速无持久化 UI 演练，在第一个终端设置 `STORE_DRIVER=memory` 后启动（Bash：`STORE_DRIVER=memory node .runtime/bundles/api-demo.cjs`；Windows cmd：先 `set STORE_DRIVER=memory`）。进程退出后内存数据丢失，不可用于真实资金。

- 官网 http://127.0.0.1:5173
- 应用 http://127.0.0.1:5174/login
- 独立运营 http://127.0.0.1:5175/login
- 平台 API http://127.0.0.1:4100/health

供给者/消费者由明确标记的演示登录选择；运营仅使用独立 origin。模拟金额为 DEMO_CREDIT，无实际价值；模型与支付不会产生真实外部请求。一次性交付 Key 带 DEMO_ONLY_NOT_VALID，不能调用真实上游。

[本地 bundle](<../../scripts/bundle-demo.mjs>)仅为演示构建；启动代码在 native 或 production 下拒绝。它不替代生产 PostgreSQL client 生成或真实服务构建。普通编译运行入口为 `node --conditions=production apps/api/dist/main.js`，worker 为 `node --conditions=production apps/worker/dist/main.js`。这里的 production condition 只选构建后的包，不等同 NODE_ENV=production。

## 3. 热更新开发

`node scripts/pnpm.mjs dev` 启动 API watch、site Vite、console Vite 和独立 ops Vite；不重启或替换 DSH GUI。端口已占用时先停止自己的旧进程。生产发布使用独立 ops 构建目录，不复用普通 app 包。

开发会话密钥默认每次启动随机生成；重启后旧会话失效。文件状态为 [.runtime/state/platform.runtimestate](<../../.runtime/state/platform.runtimestate>)，不进入交付包。FileStore 严格 ACL/事务锁/原子替换，面向演示而非高吞吐生产。Windows 冷读依赖与 ACL 子进程在本机可能明显较慢；不要通过削弱权限/抢锁来加速。

可选 `node scripts/pnpm.mjs seed:demo`，详见[演示种子](<demo-seed.md>)：仅创建合成数据，重复运行 no-op；usage held 与独立 synthetic earning 严格分开。

## 4. 检查与打包

```text
node scripts/pnpm.mjs typecheck
node scripts/pnpm.mjs test
node scripts/pnpm.mjs build
node scripts/check-boundaries.mjs
node scripts/verify-lock.mjs
node --test scripts/release-controller.test.ts
node scripts/browser-qa.mjs
node scripts/package-source.mjs
```

浏览器 QA 需上述 preview/API 正在运行；仅启动隔离 Edge profile，不读取用户浏览器。该宿主原生 Edge 直连 loopback 导航不稳定，QA 显式通过 Node 转发同源实际 HTTP 响应，报告不称为生产网络验收。截图不记录一次性明文。结束关闭所有自建标签、浏览器和服务。

打包需要 Python 3，默认 PATH 上的 python/python3；也可用 PYTHON_EXECUTABLE 指定路径。输出在 releases。ZIP 内含逐文件 size/SHA 清单，打包后检查 CRC、路径集合、唯一成员与内嵌 manifest。签名扫描只覆盖有限 credential 格式，不是完整密钥审计。

## 5. 原生与生产

先阅读[原生接线](<native-connection.md>)、[上线门禁](<../delivery/native-readiness.md>)、[部署与升级](<deployment-and-upgrade.md>)。真实模式须独立业务 PostgreSQL；禁止把迁移用在内核 DB。`node scripts/pnpm.mjs db:generate` 只生成 Prisma client；`db:migrate` 才应用迁移，执行前必须核对目标、备份和权限。

生产环境变量与私密配置单独注入，示例全部默认关闭。内核保持上游不修改；管理 UI/auth/admin/setup 不公开。usage 不冒充原生逐笔扣款凭证，未知外写不重发、未知出款不释放占款。

本源码采用业务 aggregate + 行锁存储；[66 表设计](<../technical/contracts/platform-schema.sql>)仅为后续拆分参考，不声称 66 个规范化 repository 均已实现。

## 6. 交付结果

以[源码交付报告](<../delivery/source-delivery.md>)、[验证记录](<../delivery/validation/>)与[浏览器报告](<../delivery/browser/report.json>)为准。测试与构建通过不代表第三方许可、生产兼容、性能指标或真实资金业务已获准。
