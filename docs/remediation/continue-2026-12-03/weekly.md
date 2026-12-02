# W44/W55 weekly local proposal wrapping — 2026-12-03

## Implemented scope

- [Local task planner and command runner](../../../apps/worker/src/local-tasks.ts): bounded identifier discovery and one-purpose commands; legacy pure `runLocalWorkerTasks` remains for domain callers. Already-expired cleanup rows and unchanged held periods do not generate filler writes. New independent coverage can make a previously held period eligible again.
- [Local task runtime](../../../apps/worker/src/local-task-runtime.ts): `runLocalTaskRuntimeOnce(store, deps)` executes each command in its own store transaction. A financial callback does not also build exports, expire callback secrets, or remove query snapshots. The frozen timestamp and every domain-generated ID are captured through `withNormalizedProposalContext` / `captureNormalizedId`. Store/verifier errors propagate; only domain publication precondition failures are counted as held.
- [Pure weekly transitions](../../../packages/domain/src/weekly-transitions.ts): schedule/policy approval and digest checks, current service identity plus explicit current target-scoped grant, exact Taipei weekly wait calculation, coverage/mapping checks, deterministic ID-sourced outbox records, and a separate original-operation-bound publication transition.
- [Independent weekly replay](../../../packages/db/src/weekly-replay.ts): reconstructs from authoritative before state, checks current verifier time and original time, independently looks up signed registry evidence, and rejects caller-supplied authority or after-state effects.
- [Focused regression suite](../../../apps/worker/src/local-task-runtime.test.ts): source-backed policy/schedule/mapping/coverage/review fixtures, actual domain transitions, actual normalized store units, actual authoritative replay dispatcher, and real prepared-unit source validation with an explicitly mocked SQL sink.

The delegated author did **not** modify shared runtime entry points, shared verifier dispatch, domain/DB indexes, or shared mapper roots. Those integrations were sent precisely to and applied by the root owner.

## Stable integration contracts

```ts
runLocalTaskRuntimeOnce(store: PlatformStore, deps: EngineDependencies): Promise<LocalTaskResult>

replayWeeklyProposal(
  before: PlatformState,
  after: PlatformState,
  deps: EngineDependencies,
  proposal: WeeklyReplayProposal,
  lookup: TrustedEvidenceLookup,
  currentNow: string,
): Promise<void>
```

The runtime calls the DB store with one financial context surrounding one transaction, not a transaction surrounding the whole tick. The replay hook starts with equal before/after snapshots. Proposal scope has no actor claims, no session, no evidence import list, and no arbitrary operation name.

### Prepare proposal

```ts
{
  kind: 'weekly_prepare',
  subjectId: scheduleId,
  actorSessionId: null,
  operationId: null,
  evidenceId: null,
  evidenceIds: [],
  input: {params: {}, query: {}, headers: {}, body: {schedule_id: scheduleId}},
  generatedIds: capturedDomainIds,
  occurredAt: frozenNow,
}
```

Only the current approved schedule determines the service user, explicit grant, financial policy, namespace, and optional coverage selection. Stored service user roles are not worker input; the explicit grant must itself be active, unrevoked, unexpired and policy-scoped. The independent verifier repeats authorization against its current snapshot/time.

Prepare calls the existing weekly domain preparation and produces only `ready_for_review` / `blocked` candidates or a held alert. It creates no settlement transfer journal, publication approval, payout, or native action. Outbox IDs come from the captured domain generator; immutable business keys deduplicate periods. Aggregate types are explicit `settlement` and `settlement_schedule`.

### Publication proposal

```ts
{
  kind: 'settlement_publish',
  subjectId: settlementId,
  actorSessionId: null,
  operationId: null,
  evidenceId: null,
  evidenceIds: [],
  input: {
    params: {}, query: {}, headers: {},
    body: {
      operation_id: originalPublishOperationId,
      manifest_digest: originalManifestDigest,
      evidence_watermark: originalCoverageWatermark,
    },
  },
  generatedIds: capturedDomainIds,
  occurredAt: frozenNow,
}
```

The settlement must be validating and unpublished; the original publication operation must be queued/not-sent and match the settlement's stored publish-operation reference, original approval IDs, reviewer, and manifest. Current reviewer permission, current approvals, policy, coverage and consumer mappings are rechecked. Closed status, stale watermark/manifest, another operation, revoked/expired approval, missing independent approval evidence, or closed reviewer fail before effects. Publication finishes only that original operation/outbox. It does not create or dispatch a payout.

The root owner fixed the shared null-session publication branch to **always** call the hook. Missing `operation_id` cannot fall through to legacy publication. Root subsequently removed the non-null-session legacy service fallback after independent review: every settlement_publish service proposal now uses this hook and rejects ordinary session selection. The human review API still creates the original queued publication operation through its separately authenticated engine path.

## Independent authority boundary

Registry source matching requires the same evidence ID, environment, kind, subject, namespace, target digest, payload digest, issuer, method, source reference, original raw digest, original time interval and current unrevoked state. Aggregate `verified` flags alone are not authority. Signed coverage must declare the exact period/policy, no gaps/continuation, individual debit receipts, matched cash reconciliation, declared consumers, and original mapping IDs; every declared consumer's current mapping proof is independently resolved.

Human attestation is allowed only when the caller explicitly requests the approval exception **and** every allowed kind is one of `config_review`, `policy_approval`, `settlement_review`, `settlement_approval`, or `manual_approval`. Coverage, debit, and native provisioning never accept that exception. Human approvals still need an original signed registry receipt and exact scope matching; they are not relabeled as native observations.

## Executed verification

Final command (local, one worker):

```sh
node node_modules/vitest/vitest.mjs run apps/worker/src/local-task-runtime.test.ts --maxWorkers=1 --minWorkers=1 --reporter=dot
```

**Result: exit 0, 1 file passed, 38 tests passed.** Final job `bash-e75e2cae81364848` was collected to completion. Prior expanded suite exits (28, 34, and 36 tests) were also collected; intermediate fixture failures were corrected without weakening source or invariant guards. All background jobs started by this delegated author were collected.

Coverage includes:

- valid approved service schedule and explicit scoped grant;
- real domain prepare, ready/blocked status and no publication/payment effect;
- exact Asia/Taipei Monday right-open boundary and approved wait, including verifier-time boundary crossing;
- signed independent coverage and per-consumer mappings, missing/substituted payload/source/raw digest failures;
- signed human policy/schedule/review approval success versus human coverage/provisioning rejection;
- same-period restart and generated-ID stability, no new ID for existing period;
- current revoked/wrong-scope/expired service grant, closed service/mapping;
- actual nonempty normalized settlement/outbox preparation, normalized publication lines;
- actual authoritative dispatcher prepare/publication, forged after-state / extra generated-ID rejection, stale revision rejection;
- actual signed normalized-unit rebuilding and source validation through `VerifierPersistencePort` before mock SQL insert;
- original queued publication operation, fresh independent approvals, stale/closed/wrong-operation/watermark negatives;
- one-purpose transaction separation, unchanged cleanup/held no-write discovery and later valid coverage retry;
- missing original publish-operation ID cannot use the shared legacy fallback.

An additional run of the pre-existing [local task suite](../../../apps/worker/src/local-tasks.test.ts) returned **80 passed / 1 failed**. Its sole failure is `ATTEMPT_TIME_INVALID` in the existing boundary fixture before the worker is called: the fixture supplies a Dec 6 attempt timestamp while retaining its Dec 2 clock. That existing test file was not edited. The new suite has a correctly clocked right-open boundary regression. The root owner was notified.

The root owner separately reported its source typecheck completed with exit 0 after the strict replay narrowing fix. No full build or emitted output was run by this delegated author.

## Explicit limits

This is executed local source/unit/replay validation, not proof of an installed scheduler or production readiness. No actual scheduler timing, PostgreSQL transaction/RLS execution, native gateway operation, provider callback, Docker/WSL environment, network request, dependency installation, production signing key, real money or real cash effect was exercised. Runtime/store orchestration tests use an explicit in-memory test store; prepared-unit persistence uses the real validation path with a mocked SQL sink. Deployment policy/grant issuance, registered signed coverage and approved schedules remain operational prerequisites.
