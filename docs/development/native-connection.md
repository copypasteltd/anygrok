# 原生 Sub2API 接线（v0.5 当前源码）

当前操作入口见 [v0.5 运行手册](<../remediation/v05-runbook.md>)；无 fork、无内核 DB、无本地 Docker/WSL。**本文件同步源码，不报告真实实例已接通。**

## BFF / API

[API factory](<../../apps/api/src/native-runtime.ts>) 仅在 native mode、NATIVE_RUNTIME_CONFIG、固定 NATIVE_CAPABILITY_PUBLIC_KEYS 与匹配 binding/签名 capability 生效时构造。凭据为 SUB2API_READ_KEY、独立 NATIVE_SECRET_ENCRYPTION_KEY 与（需要时）NATIVE_KEY_DELIVERY_ENCRYPTION_KEY；拒绝注入 SUB2API_ADMIN_KEY/BILLING_KEY 或 provision/supply/credit worker key。Native 用户委托密码只读受保护 secret directory，原 JWT/admin secret 不进浏览器。

API 低权业务 PG 的 NORMALIZED_VERIFIER_ENDPOINT / NORMALIZED_VERIFIER_SERVICE_TOKEN 接独立 authoritative prepared-unit replay；真实收据接 SOURCE_EVIDENCE_ENDPOINT / SOURCE_EVIDENCE_SERVICE_TOKEN 与 TRUSTED_RECEIPT_AUTHORITIES_JSON。不能靠环境 approved=true、aggregate JSON 或余额差直接批准资金事实。

## Native worker

[worker factory](<../../apps/worker/src/native-runtime.ts>) 每进程选一个 NATIVE_WORKER_PROFILE：read / provision / supply / credit，对应仅 NATIVE_<PROFILE>_CONFIG、KEY 与其独有 store/callback 配置；不再使用混合 ADMIN/BILLING/READ 旧变量组。原生能力 policy 绑定 environment/instance/epoch、commit/artifact、adapter/config、scope/expiry；静态示例/boolean verified 不代签。

生产 provision/supply/credit 还要求独立 [native evidence port](<../../apps/worker/src/native-evidence-runtime.ts>) 的 NATIVE_EVIDENCE_RUNTIME_CONFIG、ATTESTOR_TOKEN、REGISTRY_TOKEN，受信 attestor 以自己的只读身份回查固定 native source，原始签名回执持库后才进入业务 apply。配置缺失/签名过期/命名空间不符 fail-closed；unknown 只查原操作，不换 key 重 POST 或凭余额差定成功。只读 usage 仍是 source observation，不证明完整原子扣款/attempt，不直接释放收益。

payment/notification/observability/local/reconciliation 是 [service runtime](<../../apps/worker/src/service-runtime.ts>) 的互斥 profile；不能与 native profile 合并凭据。独立模板及 compiled entry 前置见 [运行手册](<../remediation/v05-runbook.md>)。

## 边缘与升级

[Caddy 模板](<../../deploy/Caddyfile.production.example>)仅固定文本 POST /v1/responses，通过私有 global stop authorize 门后才转 native；平台不开管理/auth/UI/internal，不二次模型扣费。[Release controller](<../../scripts/release-controller.mjs>)/[executor](<../../scripts/release-executor.mjs>)保持固定候选与签名批准，默认 dry-run，显式 execute 才可 source orchestration；DB 改变回退须 restore proof，不是只换 binary。

## 尚未取得的实环境证据

真实 PG/Redis、source registry/verifier/attestor、原生 Sub2API、Linux/systemd/Caddy/TLS、OAuth/隐私/上游商业许可、命名渠道/现金/KYC 均需对应批准与独立验收。源码及合成 tests 不转为这些项目的 PASS。
