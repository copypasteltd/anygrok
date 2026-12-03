# GitHub源码与文档发布回执

[English](<publication.en.md>) · [项目首页](<../../README.md>) · [变更记录](<CHANGELOG.md>) · [同步指南](<../guides/git-sync.md>)

## 已实际完成

目标仓库：https://github.com/copypasteltd/anygrok ，SSH：git@github.com:copypasteltd/anygrok.git。2026-12-03 Asia/Taipei完成普通原子推送，未强推、未隐式推tag，推送后用ls-remote逐一核对五个引用。完整原始提交记录见[初次发布JSON](<publication-initial.json>)。

| 分支 | 初次已核对提交 | 主要入口 |
| --- | --- | --- |
| main |372061a5ef4345c2fad1f504b404b9dc64fea1c3 |完整平台与共享源码 |
| docs |2e595195dcfd9e2a85eece6d6e11af960c90124d |双语文档与方案 |
| app |5a4598c80703288a6755b6e91289aa8498da1a28 |用户和供给者Web APP |
| admin |14d25c076282f10f064c9e6cbc36ef7254db99a8 |独立运营入口 |
| plugins |27f7f90f01e10954411d57f21953c22ea75664f9 |服务端Sub2API/支付adapter，不是浏览器扩展 |

这是首轮交付的不可变记录。后续维护提交会推进分支，完整历史与上述回执保留。每个分支保留可构建的完整monorepo，仅根README配对入口不同；相对链接在生成时重定位。

本地main保留当前anygrok目录；兄弟anygrok-worktrees目录下docs/app/admin/plugins分别有独立HEAD、index、checkout，共享Git对象库。四个目录各2441文件，初次展开全部验证干净。没有重新初始化四个无关仓库。

## 文档与媒体

完整中英双语README、架构/使用/部署/分支/同步指南、组件手册与变更记录已提交。[媒体目录](<../media/README.md>)包括8张实际PNG截图、3个实际截图序列GIF、6段静音实际录屏、5份脱敏HTTP响应；[哈希清单](<../media/manifest.json>)记录字节与源码绑定。视频是浏览器实际操作，GIF是截图序列概览，二者不混称。集成页不是不存在的浏览器插件产品。

## 验证边界

详见[验证记录](<verification.md>)：源码构建、APP/Admin/官网构建、真实ESLint和边界检查、文档链接及文本秘密扫描已执行。整仓核心2468项中2465通过、1项HTTP20秒超时、2项PG跳过；该HTTP文件单独3/3通过。秘密存储28/28通过，创建交付50场景为48通过后总预算退出加剩余2项单独通过，不声称单次50通过。

实际审计HTTP契约错误在浏览器发现后已修复，并于重启后实际GET返回200。先前失败与未完成尝试保留。媒体只用本地内存合成身份，无真实上游、支付、银行或资金；任务浏览器和服务已关闭。

## 后续更新

每次受用户委托修改，同步中英README/指南、对应变更说明与受影响的实际媒体，验证后提交main，再按[同步脚本](<../../scripts/sync-publication-branches.mjs>)预览、显式应用并普通原子推送。规则已保存在[AGENTS.md](<../../AGENTS.md>)，不创建无人授权的定时推送。

源码推送不是生产部署。真实PG/Redis、上游能力、X/OIDC/硬件因子、具名收付、Linux/TLS/egress、备份恢复及商业/隐私/财务批准仍需对应目标独立验收；项目根许可证未声明，不自行授予MIT/Apache或商业许可。
