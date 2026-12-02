# Admin 分支 — 独立运营、财务与治理入口

[English](<README.en.md>) · [共享 Console](<../../../apps/console/README.md>) · [用户 APP](<../app/README.md>) · [集成 SDK](<../plugins/README.md>)

Admin 与 APP 共享 apps/console 源码，但采用独立 origin、ops audience、会话、OIDC MFA 和人员权限。不把普通客户升级为管理员，不以菜单显示或角色名称代替服务端授权。它不是 Grok 原生管理 UI，也没有浏览器扩展。

## 分支与工作目录

保留完整 monorepo：Admin 构建依赖共享 UI、契约、API 与服务包，不通过删目录获得隔离。main 先接收规范合并，再传播到组件分支；分支首页聚焦本组件。独立 workdir 不自动隔离端口、数据库或 secret files，不能让两个 dev launcher 同时占用同一组默认端口。

## 运行与生产选择

从工作区根目录，Node.js 24、pnpm 10.34.9 与依赖已安装：

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs dev
# 单独 Admin，API 需另行启动
node scripts/pnpm.mjs --filter @anygrok/console dev:ops
node scripts/pnpm.mjs --filter @anygrok/console build:ops
~~~

Admin http://127.0.0.1:5175/ops，APP http://127.0.0.1:5174/app，官网 5173，API 4100。ops mode 明确 VITE_AUDIENCE=ops，输出 dist-ops；开发 session 还识别固定 5175 端口。自定义部署不得依赖端口猜测，需显式 ops audience 和独立批准 HTTPS OPS_ORIGIN。当前 dev 为合成模拟，不代表真实操作员/渠道权限。

## 导航与操作逻辑

| 页面 | 读取与决策 |
| --- | --- |
| /ops | 按本人有效 operation permission 聚合审核、财务、风险与支持待办 |
| /ops/supply | 审核资格、协议、授权和资源隔离/健康，不将授权按钮当作商业许可 |
| /ops/payouts、/ops/refunds | 核对原始意图、金额、目标/版本、独立批准与原操作状态；未知不可复发 |
| /ops/settlements | 读取结算证据和释放条件；预计收益不是现金 |
| /ops/reconciliation | 差异、原始收据/责任与恢复；查无记录不自动证明未付 |
| /ops/risk | 风险案件与冻结/阻断；风控结论不能代替渠道/原生事实 |
| /ops/config | 版本化配置、目标摘要、有效期和发布前置，不是任意服务端执行面板 |
| /ops/governance | 工件、证据与独立审批；审批必须匹配当前对象和当前策略 |
| /ops/identity | 人员授权、bootstrap/恢复审核，非创建默认万能管理员 |
| /ops/audit、/ops/support | 审计关联、支持与升级；秘密/买方正文不进入记录 |

告警/incident 与观测、风险、财务和审计关联；当前没有单独 /ops/alerts 页面。告警发送不证明人已收到或问题已解决；需明确 ack/处置权限和当前证据。

## 正式身份与 bootstrap

真实 OIDC MFA、有效人员 grant 和需要时的 WebAuthn step-up 均独立于 APP。路由由 [operation 元数据](<../../../apps/console/src/route-meta.ts>)与当前服务端 capabilities 裁剪，后端仍逐条授权。涉及资金/敏感配置时核对独立批准、CSRF、幂等、If-Match/CAS、目标摘要和有效期；不能一人自报 verified 来获得权限。

首名人员入口参见 [双人签名初始化](<../../remediation/operations-bootstrap.md>)，源码真实命令为：

~~~bash
node --import tsx scripts/bootstrap-operations.ts --artifact /absolute/local/operator-approved-artifact.json
~~~

默认 dry-run 不连接 DB；--apply 只在另行授权、固定 trust/部署绑定和空域校验后使用。脚本不创建会话、认证器、资金或 native mapping，后续仍需真实登录/认证器登记。没有默认管理员密码。

## 配置与恢复

| 名称 | 边界 |
| --- | --- |
| VITE_AUDIENCE、VITE_OPS_ORIGIN、VITE_APP_ORIGIN、VITE_SITE_ORIGIN | 公开构建值，禁止秘密 |
| OPS_ORIGIN、OPS_OIDC_CONFIG_JSON、IDENTITY_POLICY_JSON | API 端独立 origin、IdP 与身份策略，见 [API 专用模板](<../../../deploy/env.production.example>) |
| OPERATIONS_BOOTSTRAP_* | 离线操作者域，不属于普通前端/API 运行配置 |

[根变量表](<../../../.env.example>)不能整份 source，API/worker/native/payment/signer 凭据必须分进程。不确定操作只查原引用，不能更换 idempotency key 重发出款/退款/加额。证据 expiry/revocation、当前 gate 和 CAS 冲突必须重新读取与判断，不用过时审批继续 apply。

## 实际页面媒体与边界

![独立 Admin 工作空间](<../../media/screenshots/admin-overview.png>)
![Admin 演示流程](<../../media/gif/admin-flow.gif>)

媒体为统一真实页面采集位置，缺失时不是已录制证据；演示资金和人员均合成。响应式/键盘导航能力见 [Console 文档](<../../../apps/console/README.md>)，并不等于完成全部无障碍验收。

[Admin 实现](<../../../apps/console/src/ops.tsx>) · [治理](<../../../apps/console/src/governance.tsx>) · [身份审核](<../../../apps/console/src/ops-identity.tsx>) · [运行手册](<../../remediation/v05-runbook.md>)。

本次未运行真实 PG/Redis、IdP、支付/现金/KYC 或 native 测试（NOT_RUN）。上游商业许可、市场共享合法性、隐私/现金隔离需独立验收；页面、源代码和 mock 不能证明原生扣费、真实出款或正式法律文本已获批准。
