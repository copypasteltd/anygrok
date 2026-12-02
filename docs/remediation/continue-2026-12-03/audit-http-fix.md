# Audit HTTP publication fix / 审计 HTTP 发布修复

## Root cause / 根因

Actual browser Admin reported GET /api/v1/ops/audit as HTTP 500 after demo consumer then ops login. The HTTP send boundary parses the candidate using parseOperationResponse; it intentionally converts parser failures to a safe RESPONSE_CONTRACT_VIOLATION 500 instead of exposing the candidate or exception.

The legacy session.issued audit source produced by real demo login lacks before_digest, after_digest and evidence_refs. Those fields were required by the old generated AuditRecord schema, including the nullable digests. The former generic field picker copied missing fields as missing, so even a fresh login broke publication. New immutable anygrok.audit.v2 business facts also contain service/opaque references and explicit actor roles, request ID, audience and simulation facts that do not fit that older UUID-only DTO.

真实演示登录生成的 session.issued 审计记录没有 before_digest、after_digest、evidence_refs；旧 DTO 中这些字段为必填（可空不代表可省略）。原字段摘取器未补齐“未知”，导致严格响应校验失败并安全返回 500。业务 v2 记录另有服务/opaque 引用和角色、请求、模拟字段，不能简单按旧 UUID-only 结构发布。

## Narrow fix / 定点修复

- [Audit-only domain projection](<../../../packages/domain/src/query-projections.ts#L362-L388>): listAudit uses a detached allowlist before the existing authorized snapshot pager. Missing digests become null, missing evidence becomes [], unavailable facts remain unknown/null; recognized v2 role/request/time/simulation facts are preserved. Unknown legacy roles are filtered rather than granting authority; unknown outcomes are never called succeeded. The existing paired UTC query window is applied before publication.
- [Exact audit runtime contract](<../../../packages/contracts/src/extended.ts#L102-L105>): all published properties are required with exact enums, bounded syntax and .strict() at both record/page levels. Arbitrary source properties, request bodies and made-up outcomes are rejected. No generic-schema relaxation, no change to any other response, and no app error-handler changes.
- No source audit mutation, migration, rewriting, rehashing or normalization in place. Tests compare the retained audit array before/after reads and verify v2 event_digest over unchanged source facts.

只新增审计查询投影和严格审计响应契约；未放宽通用响应校验。缺失事实保持未知，原始不可变审计不修改，不重写哈希链。正文、Cookie、CSRF、会话密钥不进入响应或诊断。

## Four actual HTTP cases / 四项真实 HTTP 层回归

[Regression source](<../../../apps/api/src/audit-publication.test.ts>) calls real buildApp in demo/memory mode with Fastify.inject, obtains real HttpOnly preauth/session cookies and server-issued CSRF, and uses the actual browser-context/login/consumer mutation/ops audit routes. External fetch is forbidden; every app closes in finally.

1. Authenticated ops: genuine empty past UTC window returns 200 with the complete strict empty page, not a fake empty store or discarded audit.
2. Consumer login → PATCH profile body → ops login → audit GET: 200; whole response re-parses exactly; session records have explicit null/[] unknowns; v2 role/request/time/simulation facts survive. Private body, cookies, CSRF and session key are absent. Stored audit and v2 hashes remain unchanged. The test also proves the actual login source fails the old generated AuditRecord parser at the missing required fields.
3. Unknown legacy actor kinds/audiences/roles/outcomes/time/digests: safe known/unknown/null projection, never fabricated success; service/opaque references preserved; arbitrary body properties and made-up enum values rejected by strict response parser; originals unchanged.
4. Anonymous and consumer-only sessions remain 401 for ops audit, never green empty history.

### Commands and observed results / 命令与结果


a) Focused only:

```
node node_modules/vitest/vitest.mjs run apps/api/src/audit-publication.test.ts --maxWorkers=1
```

Collected job bash-ac72d9c0be39499f: **1 file, 4/4 PASS, exit 0**, 6.53 s (tests 355 ms), started 2026-12-03 07:17:11 Asia/Taipei. Final freeze rerun bash-a5cd2f07c4d84e76: **4/4 PASS, exit 0**, including impossible February-30 legacy time projected as unknown/null instead of failing the response contract.

Earlier failed runs are retained as job evidence: bash-dd8384309a8b4d25 (test setup attempted append-only audit removal and assumed a nonexistent registered demo role) and bash-316a79ce3db14c1e (single window endpoint correctly rejected at request validation). Both were test corrections; no append-only/schema guard was relaxed.

b) Strict source-alias noEmit: roots are the domain projector, exact contracts file and new HTTP test; strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes, source aliases for all workspace packages; no build/dist output. Collected job bash-45da470b9a124d5d: **3 roots, 1089 transitive source files, 0 diagnostics, exit 0**. An initial temporary-checker invocation failed on a Windows ESM path syntax and was corrected to a file URL; it did not execute a compile or change source. Scoped real ESLint over the three owned TypeScript files: collected job bash-7114b26093544540, **exit 0**, no diagnostics. All jobs started by this slice have been collected.

## Scope / 验收边界

Synthetic local HTTP proof is not live PostgreSQL, native execution, real upstream, payment, cash or legal acceptance. No database/native/cash network calls, Docker/WSL/virtualization, install, full suite, package/source publication, Git or media operations ran in this slice.

Root owns the existing tsx server restart (it has no automatic source reloader) and fresh current-demo browser/network screenshot evidence. This slice does **not** claim a restarted live browser 200 based on an injected HTTP test. UI/media/publication work stays with root.
