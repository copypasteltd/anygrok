# 一个仓库的五条分支与路径约定

[English](<branch-layout.en.md>) · [指南索引](<README.md>) · [项目首页](<../../README.md>)

## 分支不是五个独立产品

唯一目标仓库是 **copypasteltd/anygrok**，remote 使用 git@github.com:copypasteltd/anygrok.git。main 是规范集成基线；docs、app、admin、plugins 是同版本完整 monorepo 的专注入口，不裁剪成无法构建的互不兼容子树，也不是四个新 GitHub 仓库。

| 分支 | 首屏重点 | 主要路径 | 必须保留的上下文 |
| --- | --- | --- | --- |
| main | 全产品、方案、快速体验、边界和导航 | [根 README](<../../README.md>)、全 workspace | 所有应用/包、工具链、部署/测试/文档 |
| docs | 中英文方案、指南、历史、证据和媒体 | [文档中心](<../README.md>)、[分支入口](<../branches/docs/README.md>) | 全源码使命令/链接/证据可复核 |
| app | 浏览器用户消费/供给工作台 | [console app routes](<../../apps/console/src/App.tsx>)、[site](<../../apps/site/package.json>)、[ui](<../../packages/ui/package.json>) | API/contracts/domain/db；不是原生 App 安装包 |
| admin | 独立 Ops audience/origin 与治理 | [Ops 页面](<../../apps/console/src/ops.tsx>)、[ops identity](<../../apps/console/src/ops-identity.tsx>)、[ops build](<../../apps/console/vite.config.ts>) | 同一 console 项目及后端当前权限；不是单独默认管理员系统 |
| plugins | 服务端集成/SDK与契约 | [sub2api-adapter](<../../packages/sub2api-adapter/src/index.ts>)、[payment-adapters](<../../packages/payment-adapters/src/connector.ts>)、[contracts](<../../packages/contracts/package.json>) | worker/API/db与独立证据边界；没有浏览器扩展 UI |

根 README.md / README.en.md 在每个分支可以有不同阅读重点。分支专用入口保存在 docs/branches/<branch>/README.md 与 README.en.md；集成者据此生成根入口时须把相对链接重定位到**仓库根**。禁止直接复制深层 README 后留下失效 ../../ 链接。文档本身写工作流不证明远端分支已经推送；实际 Git 状态由本次 Git 操作结果记录。

## worktree 模型

本次约定的主工作区为当前 anygrok checkout；兄弟目录 anygrok-worktrees 下各用 docs/app/admin/plugins 子目录。实际绝对宿主路径是本地运维选择，不进入通用产品配置。命令示意从主 checkout 根执行，具体分支是否存在先只读核查：

~~~sh
git status --short
git branch --all
git worktree list

# 仅在分支不存在且工作树规划已批准时
git worktree add -b docs ../anygrok-worktrees/docs main
git worktree add -b app ../anygrok-worktrees/app main
git worktree add -b admin ../anygrok-worktrees/admin main
git worktree add -b plugins ../anygrok-worktrees/plugins main
~~~

每个 worktree 保留完整目录树、独立 index/checkout；.git 是指向共享 object store 的链接文件，不是重新初始化的孤立仓库。同一分支不能同时 checkout 在两个 worktree。不要以复制 .git、删工作目录或强制 checkout 覆盖未提交修改来解决占用。

## 集成与同步

1. 在 main 审查源码与实际需求差异，冻结提交与适用证据；不把 unresolved、held 或目标 NOT_RUN 写成完成。
2. 共享 domain/contracts/db/API 变更优先进入 main；专注分支的功能修改通过审查提交回 main，避免分支 API/数据库协议漂移。
3. 在各 worktree 先检查干净度/未提交更改与分支身份，再取/合并经审查的 main。可快进时快进；已有专用根 README 提交时不能假称永远 --ff-only，需正常审查合并并解决根入口冲突，或按明确授权重建入口提交。
4. 恢复/重新生成相应中英文根入口，保留完整 monorepo；校验相对链接、入口 audience、实际命令、media 标识和最新证据范围。
5. 运行获授权且适用的检查，审查最终 diff。只提交本范围文件，不顺带收录 secrets、runtime、node_modules、dist、工具 cache、临时浏览器 profile、旧归档或他人未完成编辑。
6. 只对用户授权的目标分支做普通 push；不 force-push、不自动改默认分支/保护规则、不把 push 当 tag/release 或生产 deploy。远端冲突先调查，不覆盖。

本指南不注册定时同步，也不在工作区之外自动写 host instructions。后续每次提交/push 按当前请求与权限处理。

## 路径与命名

- apps/ 存实际运行应用，packages/ 存共享包；Admin 不复制一份 app 业务源码，plugins 不新造浏览器 manifest。
- docs/guides/ 是面向读者的当前双语说明；requirements/technical/development/review/remediation 保留来源和时间范围；docs/releases/ 是变更记录与历史发布材料。
- 同主题中文为 .md、完整英文为 .en.md；语言切换与正文链接按**当前文件位置**解析，保留大小写与真实文件名。
- 项目文档用相对 GitHub 文件路径，跨远端分支导航可使用明确 GitHub tree URL。不要嵌入维护者机器绝对路径、私有主机/网段或真实 secret。
- docs/media/screenshots/、docs/media/gif/、docs/media/video/ 是稳定媒体分类目标。只有真实文件存在后才链接；未采集的目标仅作计划。视频文件、GIF帧和静态图注明来源、demo/静态说明、commit、剪辑与未测范围。

## 每次功能提交的文档闭环

对齐方案/使用逻辑 → 更新两种语言 → 更新对应 branch entry → 记录新增/改变/限制 → 链接实际证据 → 校验所有相对链接 → 按批准提交/push。

[变更记录](<../releases/CHANGELOG.md>)使用未发布条目记录当前增量，不因为 package.version 没变就伪造新 tag，也不覆盖旧包/旧审查。“已推源码”“已打 tag/release”“业务外部已批准”“生产已 promote”四件事分别记录。
