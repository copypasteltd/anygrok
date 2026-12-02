# Batch 02 — legacy receipt fixture alignment

Status: completed and source-frozen. This delegated continuation changes only the two assigned test files plus this report; no production file was edited.

## Changes

- [API receipt ingress tests](<D:/dev/copypaste/anygrok/apps/api/src/receipt-ingress.test.ts#L48-L57>): replace the hard-coded legacy v2 evidence UUID calculation with public `signedReceiptEvidenceId`, passing the actual receipt instance and epoch. Same-event/different-raw now expects two independent persistence attempts (original plus conflict quarantine), while retaining the permanent conflict error and unchanged journals. Extra assertions retain the accepted aggregate evidence unchanged and keep payment receipt/credit intent counts at one.
- [Worker service runtime tests](<D:/dev/copypaste/anygrok/apps/worker/src/service-runtime.test.ts#L165-L170>): retain actual raw-signature verification in the source persistence helper and assert the signed payment evidence ID through the public full-namespace helper. Do not hard-code an identity namespace version.
- [Observability fixture approval clock](<D:/dev/copypaste/anygrok/apps/worker/src/service-runtime.test.ts#L86-L111>): optional explicit clock in the local approval helper; observability config and alert-delivery approvals now use the same fixed clock as their runtime. Other payment setup clocks and production future-approval checks are unchanged.

## Guards retained

Wrong merchant/provider/channel/currency, outer environment, instance/epoch, money/scale, human authority, bad signature, stale/expired new receipt and substituted persistence acknowledgement remain rejecting with their original zero-persistence/no-cash assertions. Accepted exact-raw replay after expiry still returns the original acknowledgement with one persistence and no extra credit or payment receipt. No negative case was removed to obtain passing tests.

## Actual verification

Command (single worker, only the assigned two test entrypoints):

```sh
node node_modules/vitest/vitest.mjs run --maxWorkers=1 --minWorkers=1 --reporter=dot apps/api/src/receipt-ingress.test.ts apps/worker/src/service-runtime.test.ts
```

| Run | Actual exit | Observed result |
| --- | --- | --- |
| Before edits, initial baseline | 1 | Receipt ingress had two assertion failures; service runtime passed |
| Before edits, concise baseline | 1 | 2 files: 114 passed, 2 failed, 116 registered tests |
| After edits, final scoped run | 0 | 2 files passed; all 116 registered tests passed; duration 5.34 s |
| Strict source-aliased TypeScript noEmit, these two roots | 0 | ownedFiles=2, ownedDiagnostics=0, otherDiagnostics=0 |

Baseline failure evidence: the exact-payment acknowledgement expected legacy ID `ac3d0022-3ee0-59f4-af50-1811bbd9a986` but actual full-namespace ID was `d74bb8f3-ba8c-5eae-abb6-7b6421bf95ae`; conflict persistence expected 1 request but correctly observed 2. Baseline job IDs: `bash-bbaabf07a9c743f5`, `bash-0f7453f40d944939`. Final jobs: `bash-a638c1abcb2c4491` (tests) and `bash-2d93f9d5578a49f0` (noEmit), both collected with exit 0.

Counting note: the receipt ingress test file imports an existing financial baseline test module, which registers transitive financial cases. Therefore 116 is the actual scoped runner registration count, not 116 new tests or an additive count against the repository-wide suite. The pre-existing import structure was not changed.

## Limits

Synthetic local stores and injected transports only. No actual database/PostgreSQL acceptance, external/native network, virtualization, install, full build or dist output. TypeScript used noEmit with source aliases and a temporary checker outside the repository. Root owns production changes, combined full-suite acceptance and subsequent source freeze.
