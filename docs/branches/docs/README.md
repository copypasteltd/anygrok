# AnyGrok · 文档与方案分支

[English](<README.en.md>) · [全平台总览](<../../../README.md>) · [文档中心](<../../README.md>) · [使用指南](<../../guides/usage.md>)

本分支面向需要理解方案、运行逻辑、接入步骤、权限隔离和验收证据的读者。**完整 monorepo 保留在本分支**，不是不能构建的纯文档副本。main 是规范源码集成基线；docs 根入口强调可读文档。

## 从方案到使用

| 阅读主题 | 入口 |
| --- | --- |
| 当前解决方案 | [架构/数据流/Key与资金生命周期](<../../guides/architecture.md>) |
| 实际体验 | [Node24/pnpm10.34.9、本地demo、App/Ops/API流程](<../../guides/usage.md>) |
| 正式集成 | [凭据分域、X/OIDC/WebAuthn、独立来源与PG门禁](<../../guides/deployment.md>) |
| 分支与维护 | [main/docs/app/admin/plugins及worktree](<../../guides/branch-layout.md>) |
| 历史深度 | [需求](<../../requirements/00-scope-and-decisions.md>)、[技术手册](<../../technical/README.md>)、[实现](<../../development/README.md>) |
| 增量与未测 | [CHANGELOG](<../../releases/CHANGELOG.md>)、[当前进度入口](<../../remediation/current-progress.json>) |

~~~mermaid
flowchart LR
  Scope[范围/需求] --> Guide[双语当前指南]
  Source[真实源码/契约] --> Guide
  Guide --> Demo[显式本地演示]
  Evidence[版本化独立证据] --> Review[逐项评审与人类批准]
  Demo --> Media[真实截图/GIF/视频与来源]
  Media --> Guide
  Review --> Gate[目标验收与发布门禁]
~~~

## 不变边界

- 用户 App 是 Web，不是原生安装包；Admin 是同一 console 的独立 ops audience/origin/dist-ops。
- plugins 是服务端 Sub2API/payment adapters SDK，当前没有浏览器扩展 UI。
- 未修改的 Sub2API 唯一模型扣费；平台 HTTP-only、无内核 DB、无二次 debit。
- 原收据、秘密交付、轮换、退款 stop/drain/subtract、赠金/补贴各有独立生命周期与证据。当前源码机制不意味着真实渠道/原生/实库已验收。
- 生产仍 HOLD；商业/隐私/OAuth/财务与 release 批准分别取得。测试签名/approved=true/演示不是批准。

## 本地文档与产品体验命令

~~~sh
node scripts/bootstrap.mjs --check
node scripts/verify-lock.mjs
node scripts/pnpm.mjs dev
~~~

在仓库根使用原生 Node24，wrapper 核验精确 pnpm10.34.9。dev 明确启动模拟 API 与三个 Web入口，不连接真实上游/支付；新机器下载/依赖安装必须另获允许，见 [完整使用步骤](<../../guides/usage.md>)。无本地 Docker/WSL/容器/VM；本文未启动任何服务。

## 截图、GIF、视频与证据

实际媒体已采集并按哈希登记，见[媒体来源与清单](<../../media/README.md>)、[脱敏响应](<../../media/responses/README.md>)。MP4为实际操作录屏，GIF为实际截图序列；均为本地合成环境，不代表真实上游、支付或PG验收。

![APP实际演示](<../../media/gif/app-flow.gif>)

![Admin实际界面](<../../media/screenshots/admin-overview.png>)

[APP录屏](<../../media/video/app-flow.mp4>) · [Admin录屏](<../../media/video/admin-flow.mp4>) · [集成录屏](<../../media/video/integrations-flow.mp4>) · [验证记录](<../../releases/verification.md>)

## 每次更新

同时维护中文/完整英文、源码命令/链接、当前限制、真实媒体和 [变更记录](<../../releases/CHANGELOG.md>)；保留旧需求/失败报告并追加新事实。Git push 只说明源码发布，不是生产部署。分支根README由此入口重定位链接后生成；分支同步不用 force-push、不注册定时任务。项目根许可未声明，不自行标 MIT/Apache；上游/依赖/CVE/法律审查另行记录。
