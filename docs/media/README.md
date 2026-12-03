# 实际页面媒体与来源

[English](<README.en.md>) · [项目首页](<../../README.md>) · [媒体清单与SHA-256](<manifest.json>) · [脱敏响应](<responses/README.md>)

## 采集方式与范围

2026-12-03 Asia/Taipei，在原生Windows浏览器的任务专用页面上操作本地AnyGrok。API使用独立内存演示、随机进程会话密钥和合成身份；无真实X/OIDC、Grok资源、支付、银行或资金。APP与Admin分别使用5174和5175 origin；开发者契约页使用5173。没有借用用户个人业务会话。

MP4是BrowserSkill记录的真实页面操作，无音轨。GIF由实际PNG截图按顺序组成，是便于README预览的截图序列，并非连续视频。没有生成或拼接虚构UI。录制中的等待、页面未发布和安全关闭状态均保留其含义；不把演示当作生产能力证明。

| 界面 | 实际截图 | GIF概览 | 操作MP4 |
| --- | --- | --- | --- |
| APP | [总览](<screenshots/app-overview.png>) · [Key策略](<screenshots/app-key-policy.png>) · [用量](<screenshots/app-usage.png>) | [APP](<gif/app-flow.gif>) | [录屏](<video/app-flow.mp4>) |
| Admin | [运营总览](<screenshots/admin-overview.png>) · [配置](<screenshots/admin-config.png>) | [Admin](<gif/admin-flow.gif>) | [录屏](<video/admin-flow.mp4>) |
| 集成 | [契约页面](<screenshots/integrations.png>) · [复制只读示例](<screenshots/integrations-copy.png>) | [集成](<gif/integrations-flow.gif>) | [录屏](<video/integrations-flow.mp4>) |

集成图展示当前实际开发者页面；plugins分支是服务端adapter/connector源码，不是一个已经实现的浏览器扩展。未获批准的模型路由不补造示例。Key策略演示填写后取消，不展示或交付明文Key；录制不执行付费请求。

## 响应与隐私

响应文件来自浏览器观察到的已完成真实HTTP响应，仅保留method/path/status和经过字段过滤的JSON。Cookie、会话/CSRF令牌、Authorization、秘密、完整Key、签名原文和请求头不公开。没有提交原始认证HAR。二进制媒体按哈希登记，文本扫描无法证明图像中的秘密不存在，因此采集时主动避免敏感屏幕并进行人工视觉核对。

本轮新增供给容量响应来自真实Nest/Fastify路由注入、已认证合成supplier会话与严格DTO校验：[权益未核实](<responses/supply-capacity-unknown-entitlement.json>)、[源过期](<responses/supply-capacity-stale-source.json>)、[来源失败](<responses/supply-capacity-held-source.json>)。它们验证合成源观测的API公开响应，不是浏览器新录屏、实时native刷新或生产验收；既有页面组件未变，旧截图不改称新能力证明。

## 更新

界面改变时重采受影响截图/视频，运行原生Python+Pillow脚本 `scripts/render-publication-gifs.py` 更新预览，再更新本目录清单和双语README。清单绑定采集相关源码哈希；Git提交为最终版本绑定，生产验收另行记录。所有任务页与服务在采集完成后关闭。
