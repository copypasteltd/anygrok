# 源码验证与证据口径

## 自动命令

1. pinned依赖frozen-lock完整安装（禁脚本默认，只对批准原生binary依赖单独rebuild）；核精确package版本。
2. tsc -b全后端/共享包 + site/console noEmit。
3. Vitest领域/契约/header/native/payments/runner/API/WebAuthn安全/前端格式与路由。
4. Node native FileStore跨进程崩溃/锁/ACL测试；Releasecontroller离线固定candidate/门禁测试。
5. Prisma validate/generate，不连接PG，不应用migration。真实PGintegration需显式授权URL，缺省记录SKIP不是PASS。
6. Vite生产build与可访问的本地页面；独立浏览器真实同源cookie/CSRF/表单/202poll/Keysecret/ops隔离。测试结束关闭自建浏览器与管理job。
7. 架构边界扫描、source覆盖、secret白名单排包、ZIP manifest/hash/CRC和解压文件一致性。

## 不等价

构建通过不等于真实X/Grok/支付/出款/内核、PG/Redis、生产Caddy/Linux服务或完整安全审计通过。来源日志候选不等于金融posted，demo合成金额不是真实现金。性能数字须目标环境压测，文件存储demo不宣传高吞吐生产。

最终source-delivery报告只填写实际运行成功的检查，保留失败与修复过程和未测范围。
