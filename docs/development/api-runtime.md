# API runtime v0.4

NestJS11/Fastify5控制面注册共享OpenAPI派生的100项操作目录，严格Zod入参、session/CSRF/Origin/ops独立origin、幂等/If-Match/stepup验证；领域引擎再执行对象与财务守卫。

开发扩展仅demo模式开放：auth/demo-login、me/step-up/demo、payments/orders/:id/demo-confirm。GET payments/orders提供本人订单列表。所有demo功能都不进入native真实资源。

X OAuth实现正式PKCE/code/state/稳定subject，只有运营显式配置approved后可启用；未在本轮接入真实X账户。WebAuthn服务用真实密码学验证与UV/counter，首次enrollment需要先有独立bootstrap审批；默认无审批、不会把X登录当作财务高保证。

native webhook/provider/service-ingest未配置时503，不让任意浏览器标paid。原生适配器独立封装，不修改内核；多数真实财务自动动作因来源证据/渠道缺配置保持关闭。

本地ops必须独立http://127.0.0.1:5175，普通控制台5174，网站5173；内核地址不返回前端。
