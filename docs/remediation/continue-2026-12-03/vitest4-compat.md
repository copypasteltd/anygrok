# Vitest 4 compatibility: native Key executor tests

Final status recorded: 2026-12-03 07:32 +08:00. Scoped patch written at
2026-12-03 07:09:46 +08:00. The four focused regressions passed. The one
complete-file attempt reached 48 passing tests, then hit its explicit
600-second process deadline (exit 124). The remaining two cases subsequently
passed in a separately authorized filtered run (exit 0). **Combined coverage
is all 50 cases; there is no single-run 50-case or repository-wide PASS.**

## Confirmed logical failure (fixed before considering timeout changes)

The delayed registry-ACK test in
[native-key-create-executor.test.ts](../../../apps/worker/src/native-key-create-executor.test.ts)
captured `f.persistence.persistOriginalReceipt.bind(f.persistence)` before
`vi.spyOn(...).mockImplementation(...)`. That property was already a `vi.fn`.
Vitest 4.1.12 returns the same mock from `spyOn(existingMock)`, so invoking the
bound captured mock re-entered its new implementation recursively. Binding a
mock does **not** freeze its implementation. This is a deterministic mock
compatibility bug, not a filesystem flake.

The installed spy implementation and a local Node-only identity reproduction
verified that `getMockImplementation()` returns the raw function in this
fixture, whereas `spyOn(existingMock)` reuses the original mock identity. The
bound-mock reproduction raised `RangeError` after 2,125 calls; switching to the
nonmock raw callable completed with one call. The reproduction exited 0. No
network, DB, VM, Docker, credentials, or dependency changes were used.

## Test-only correction

- Keep a typed raw `persistOriginalReceipt` function separate from its
  `vi.fn` wrapper in `deliveryFixture()`.
- Pass that raw nonmock callable to the delayed-ACK interceptor, asserting it
  is not a mock and that the registry persistence/ready receipt happen once.
- Preserve the awaited persistence, 121-second synthetic clock advance,
  expired-ready hold assertion, unchanged original metadata, and actual
  durable-store receipt load/expiry assertion.
- Leave the other `consume` and `saveSecretEvidence` interceptors bound to
  their real class methods before spy installation; they are not already
  mocked adapter properties.
- No production guards, package manifests, lockfiles, global timeouts, fake
  timers, disabled tests, or non-durable replacement stores are changed.

## Verification progress

The earlier root full-suite job `bash-73f0bb2517ed4aa8` was terminated by the
parent and its output collected. Its observed failures and termination are
retained; it is not called PASS.

The first focused run selects exactly four existing regression cases with the
repository's unchanged 20,000 ms test limit:

```sh
node scripts/pnpm.mjs exec vitest run apps/worker/src/native-key-create-executor.test.ts --maxWorkers=1 --reporter=verbose -t 'ready registry ACK arriving after original expiry|fresh authorization inside consume|capture-save failure after tombstone|concurrent sources and restart'
```

Started 2026-12-03 07:10:12 +08:00, job `bash-01e82e860d66448c`. The pinned pnpm distribution verifier took several minutes before Vitest began. At the unchanged 20,000 ms limit, `concurrent sources and restart` timed out at 20,014 ms and `capture-save failure after tombstone` timed out at 20,010 ms; `fresh authorization inside consume` passed in 17,898 ms. Before the delayed-ACK case completed, the parent requested switching to the already installed Vitest entrypoint. The entire wrapper process tree was killed and output collected at 07:15:09 +08:00 (Windows bare exit 1 termination, **not PASS**).

A nonoverlapping direct run of the same four cases (`bash-415f61ae598a432f`) started at 07:15:29 +08:00 using the already installed entrypoint and only that targeted invocation's `--testTimeout=60000`:

```sh
node node_modules/vitest/vitest.mjs run apps/worker/src/native-key-create-executor.test.ts --maxWorkers=1 --reporter=verbose --testTimeout=60000 -t 'ready registry ACK arriving after original expiry|fresh authorization inside consume|capture-save failure after tombstone|concurrent sources and restart'
```

Completed 07:16:51 +08:00, **exit 0, 4 passed / 46 not selected**, 81.19 s total (77.41 s tests), Node v24.21.0 / Windows x64 / Vitest 4.1.12:

| Selected regression | Actual duration | Outcome |
| --- | ---: | --- |
| Concurrent sources and restart cannot return secret twice | 22,314 ms | PASS |
| Fresh authorization inside consume catches new barrier | 17,927 ms | PASS |
| Capture-save failure after tombstone cannot restore secret | 23,194 ms | PASS |
| Registry ACK after original expiry cannot renew metadata | 13,969 ms | PASS, including nonmock and single-call assertions |

The first and third cases actually complete beyond the old 20-second budget after the recursion fix. These measurements justify a finite integration-only budget; they do not establish a generic flake diagnosis.

Only after this proof, the `independent one-time Key secret source` describe received `{timeout: 60_000}`. All 28 original-create cases and the repository-wide 20,000 ms default remain unchanged. No hooks, production retry/ACL timeouts, locks, or security checks changed.

The complete executor file was run exactly once as job `bash-f1d6062073e84e5a`, started 07:17:46 +08:00, with no CLI test-timeout override and a 600-second process deadline:

```sh
timeout --signal=TERM --kill-after=5s 600s node node_modules/vitest/vitest.mjs run apps/worker/src/native-key-create-executor.test.ts --maxWorkers=1 --reporter=verbose
```

The process ended at 07:27:46 +08:00 with **exit 124 (600-second deadline)** after **48 actual PASS results**, no observed assertion failure or stack overflow, and no final Vitest success summary. All 28 original-create tests passed at their unchanged 20-second budget; 20 delivery-source tests passed. The final two cases (`a denied fresh authorization permanently fences...` and `no secret reaches logs state registry receipts or disk...`) had not reported completion. This bounded attempt is retained as incomplete, not called flaky or PASS. No duplicate full-file retry was started.

The parent then approved running **only the final two uncompleted cases**, with no complete-file retry and no source edits. Job `bash-8e62efb05dee4e20` ran 07:29:34–07:32:22 +08:00 (167.5 s wall time including loaded runner startup, within the 180-second process limit):

```sh
timeout --signal=TERM --kill-after=5s 180s node node_modules/vitest/vitest.mjs run apps/worker/src/native-key-create-executor.test.ts --maxWorkers=1 --reporter=verbose -t 'a denied fresh authorization permanently fences|no secret reaches logs state registry receipts or disk'
```

**Exit 0: 2 passed / 48 not selected**, Vitest runner duration 111.48 s, tests 59.98 s:

- Denied fresh authorization permanently fences delivery: **28,620 ms, PASS**.
- No secret reaches logs/state/registry receipts/disk: **31,356 ms, PASS**.

The same source was used, including the already verified 60-second describe-only budget; no further timeout override was necessary. Combined evidence is **48 completed passes before the 600-second controlled termination + 2 separately completed passes**, not a single successful 50-case execution. All task-owned runner jobs were collected; no duplicate full suite was started.

The same file passed real ESLint after the final mock/budget changes (`node node_modules/eslint/bin/eslint.js apps/worker/src/native-key-create-executor.test.ts`, exit 0). Because the worker build excludes test files, an additional exact-file TypeScript check was run without emission and passed (exit 0):

```sh
node node_modules/typescript/bin/tsc --noEmit --target es2023 --module NodeNext --moduleResolution NodeNext --skipLibCheck --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --esModuleInterop --resolveJsonModule --experimentalDecorators --emitDecoratorMetadata apps/worker/src/native-key-create-executor.test.ts
```

Root-wide type checks and other suites remain the parent integrator's gates; no repository-wide PASS is inferred.

## Separate Windows integration budget assessment

These fixtures intentionally open and await real encrypted
`FileKeySecretStore` and `FileNativeKeyCreateReceiptStore` objects. On Windows,
every required private-ACL check can spawn a fixed PowerShell program, and
file fsync/atomic publication remain enabled. Tests that open/reopen stores,
read metadata repeatedly, create ready/consumption evidence, or exercise
concurrent sources therefore do substantial real I/O. Windows directory fsync
is explicitly unavailable in the production implementation; no new power-loss
claim is made. This cost is distinct from the confirmed recursive mock.

The 60,000 ms test budget is limited to the 22 real-filesystem delivery-source
cases after the focused execution above. It does not mask the recursive mock:
that was corrected first and the expiry regression now verifies one registry
call. No fake timers, bypassed durable writes, or skipped assertions were
introduced.

## 中文摘要

根因是 Vitest 4 对已存在的 `vi.fn` 执行 `spyOn` 时复用同一个 mock；
先对 mock 做 `bind` 并不能固定其旧实现，延迟 ACK 测试因而递归。现将原始
持久化回调与 mock 包装分离，并验证非 mock 原函数和单次调用；原有真实落盘、
过期不续期、消费后不恢复明文等断言保留。四个定向回归已通过，其中两个真实
Windows ACL/文件持久化场景实测耗时 22.314 秒与 23.194 秒，因此只对后半
22 个文件系统集成测试使用 60 秒有限预算；不是全仓超时放宽或“偶发失败”
解释。先前失败/中止记录保留。完整文件只运行一次，在 600 秒上限时已见
48 例通过、无新断言失败或栈溢出，退出码 124，末两例未见完成；不将该
不完整运行。经负责人批准后，只单跑末两例，分别以 28.620 秒与 31.356 秒
通过，退出码 0；组合证据覆盖全部 50 例，但不是单次完整 50 例通过，亦不
冒充全仓、真实数据库或上游验收。源码已冻结，所有本任务测试作业输出均
已收集。
