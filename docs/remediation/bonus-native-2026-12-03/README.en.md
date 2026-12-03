# U-18 newly approved bonus issue: independent originals and single dispatch

[简体中文](<README.md>) · [Status](<status.json>) · [Deployment](<../../guides/bonus-issue.en.md>) · [Pinned contract](<upstream-contract.md>)

## Implemented scope

Only newly approved positive native balance additions are implemented, against Sub2API commit f53641e53c8da5efd959595c1eac696bdc0a3a57, without kernel changes/native DB access. Generic addition may invoke the affiliate hook and returns neither a native bonus bucket nor native transaction ID. An independent policy contract must explicitly approve shared_execution_balance and reviewed affiliate effects. Existing policies lacking the protocol remain unchanged.

- Original policy and two independent reviewers approve an intent carrying original_http_single_dispatch_v1. New commands have available admission. Historical claimed/held commands may already have sent; they cannot gain send permission here.
- The private HMAC journal permanently reserves command,actor/idempotency,random admission and exact request. bonus_dispatch_reserve event/admission commit atomically through normalized persistence. Only this invocation’s fresh reservation and unambiguous commit ACK permits sending.
- Dedicated bonus_issue allows only fixed POST add, refusing subtract/native reads/general admin. After the transport fence/lock/fsync wait, fresh business state/time/original registry checks revalidate policy,reviewers,owner and risk immediately before HTTP.
- Exact HTTP200response bytes remain private and bind the original request/target/amount/admission. No before/after balance delta is used as effect proof.
- The independent source rebuilds from its read-only business source,journal and current original registry. Separate Ed25519 signing/registry verification precedes existing bonus_apply authoritative replay and atomic nonrefundable/non-earning provenance plus balanced journal.
- native_operation_ref explicitly identifies a captured HTTP operation, not an upstream-issued transaction ID. Consumer execution_balance remains native authority; no second model debit is introduced.

## Executed validation

| Check | Result | Evidence |
| --- | --- | --- |
| Final related regressions | 15files,140/140 passed | [Report](<final-exact-request-regression.json>) |
| Strict current-source test closure | 161source files,zero diagnostics,noEmit | [Report](<strict-source-tests.json>) |
| Actual ESLint | 33changed source/test files,no errors/warnings | [Report](<eslint-final.json>) |
| Full service build | tsc -b --force exit0 | [Status](<status.json>) |
| Prepared-unit/independent verifier integration | Original reserve/apply through actual HTTP port,authoritative replay and VerifierPersistence with fake SQL only | [Integration](<prepared-policy-mapping-recheck.json>) |

Journal cases use real native Windows private files,fsync/rename,reopen,corruption,read-only access and junction rejection. HTTP is injected synthetic transport; signatures use separate test keys. No real native addition,bank/payment,PostgreSQL migration,container/WSL/VM was used. Overlapping test reports are not summed as unique requirements.

## Concrete reviewed fixes

1. Authorization could expire while waiting for journal lock/fsync. Current business authorization is now rechecked after the permanent transport fence and immediately before HTTP; expiry/close sends nothing.
2. The earliest uncertain original blocked later independent commands. Bounded rotation now skips unavailable recovery work while preserving permanent no-resend fences.
3. Single-command recovery could scan/hold unrelated work. Exact commandIds scope confines dedicated writer recovery to its own original.
4. The normalized verifier compared a mapped policy UUID directly with an opaque original ID. It now uses the existing mappedId relationship for an exact one-to-one original policy match and validates the original approval subject/digest. No new aliases or authority bypass.
5. Ordinary BFF/worker/generic source entries explicitly reject the new privileged bonus credential domain.

## Retained failures and limits

[Initial integration](<issue-integration-initial.json>) retains the incompatible note marker rejection before dispatch; the supported bonus-issue:UUID marker passed. [Prepared initial](<prepared-unit-integration.json>), [namespace recheck](<prepared-namespace-recheck.json>) and [approval/policy recheck](<prepared-complete-recheck.json>) retain fixture environment/decided_at gaps and the discovered policy-mapping issue. [Strict types initial](<strict-source-tests-initial.json>) retains fixture type diagnostics; corrected results are separate. [Boundary regressions](<dispatch-boundary-recheck.json>) exercise actual expiration/queue-progress fixes. Failures were not rewritten into PASS.

[Migration005](<../../../packages/db/prisma/migrations/202612030005_bonus_dispatch_admission/migration.sql>) narrowly extends exact available→reserved capsules/events under existing prepared-unit checks and direct-DML denial. It was inspected statically, not executed on PostgreSQL. Private original HTTP journals may contain PII and are never published; public facts contain digests and explicit authority scope.

## Remaining work and delivery

U-18 now has issue sender code,deployment entries and independent original-capture verification. Actual treasury budget,two-person review,native addition/affiliate side effects,target migration/roles/concurrency and production deployment are not accepted. Bonus subtraction from mixed balance and native conversion are unproven; this writer sends neither. Existing external original-receipt processing remains. Expired originals do not renew and uncertain commands never resend. Production remains HOLD and the overall goal stays active.

The existing315ed85archive binds the prior round only. A distinct post-verification candidate will bind this source commit without changing older ZIP/manifest/validation bytes. Later evidence documentation does not rewrite immutable archives. UI components did not change and existing media is not relabeled as live bonus execution proof.

Final dispatch admission also checks operation ID,actor/idempotency,actual HTTP method/account path and original request body. A changed target,amount or note rejects before HTTP even with a legitimate operation ID. [Exact-request regressions](<exact-request-boundary.json>) passed9/9 and [final related regressions](<final-exact-request-regression.json>) passed140/140. The intermediate a17b4f2candidate remains unchanged; final delivery binds the subsequent corrected source commit.

Final delivered candidate:`candidate-20261203-720bb37`, source commit`720bb37aa93b6b548b8b6cc6eaf02d2088237441`,26,379,683bytes, SHA-256`123953a1fdaa9b215bfb9eb3494c84359cef0368f5117fda37a5a76c123d9b13`. [All13independent reconstruction steps passed](<archive/clean-rebuild.json>); [19older files remain unchanged](<archive/preservation.json>). [Exact source manifest](<archive/archive-manifest.json>) and [archive validation](<archive/archive-validation.json>) remain separate. The176test files/1907declarations are static inventory, not execution passes. Published logs normalize machine paths/newlines with original/published hashes kept separate; later evidence commits do not rewrite the fixed ZIP.
