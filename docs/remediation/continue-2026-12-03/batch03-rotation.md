# Batch 03 — U05 key rotation

## Implemented boundary

- [Pure rotation lifecycle](../../../packages/domain/src/key-rotation.ts) authorizes a real `rotateKey` request using the current owner, active session, `key:rotate`, `If-Match`, permanent idempotency and a real intent-bound WebAuthn step-up. It consumes that parent grant once.
- [Native child transitions](../../../packages/domain/src/native-key-transitions.ts) retain the public step-up requirement. Only the narrowly named `claimNativeKeyRotationChild` derives a fixed child request from the already approved parent; its private core rechecks that authorization inside the atomic draft. No synthetic user step-up, public bypass argument or generalized internal authorization switch exists. Parent ID/stage are in both child operation and child intent digest.
- [Rotation coordinator](../../../apps/api/src/key-rotation-coordinator.ts) requires a configured captured-create-capable native coordinator. [Native coordinator](../../../apps/api/src/native-key-coordinator.ts) shares the original first-send/capture/readback/secret-readiness dispatcher for normal and rotation children. There is no alternate BFF native-create path.
- [Typed proposal replay and source validation](../../../packages/db/src/key-rotation-replay.ts) replay from authoritative before-state, independently resolving the original policy, old key readback, original child create capture, independent readback and secret consumption. No stage/result/desired-after body is accepted. Root verifier supplies current signed session admission for the parent claim.
- [Native protected-row validation](../../../packages/db/src/native-key-source-validation.ts) replays new parent-derived child claims exactly and checks immutable parent metadata; [key mapping](../../../packages/db/src/normalized-key-mapper.ts) keeps the parent local and maps the actual native child writes normally.

## Frozen model

The local parent is `operations[kind=rotate_key]` with `remote_effect=none`, `claim_fence=1`, no native `fixed_plan` and no native `send_fence`. The immutable intent binds:

- Original owner/consumer/session, request digest/body, parent step-up ID, permanent idempotency index, original `If-Match`.
- Old key reference, lossless native ID, original revision, source operation/evidence, name and policy.
- New key reference, new name/policy frozen from the original approved old-key policy.
- Approved native policy snapshot/evidence/namespace and fixed child operation IDs: `expire_old`, `create`, `revoke_old`, `revoke_new`.
- Requested overlap mode, current approved configuration version/evidence, seconds, native-expiry capability evidence, and fixed old-key expiry deadline.

Children derive only those IDs, policies, subjects and server-authored reasons. Native dispatch/readback recheck the parent linkage and current continued-session authorization. A correctly bound already-claimed historical child can be queried without spawning a new child or consuming a second grant.

## Stages and failure behavior

| Stage | Required independent fact / action | Next stage |
|---|---|---|
| `expiry_required` | Approved nonzero overlap: native old-key expiry update **first**, independently read back with the exact fixed deadline | `create_required` |
| `create_required` | One isolated captured create with original response receipt plus independent full key readback | `consumption_required` |
| `consumption_required` | Existing one-time delivery operation has exact independent secret-store consumption receipt | `revoke_required` |
| `revoke_required` | Fixed original old-key revoke confirmed by independent readback | `complete` |
| `compensation_required` | Only confirmed never-consumed new key with expired readiness; fixed `revoke_new` confirmed by independent readback | `compensated` |

The consumption fact is **not proof that the browser received the secret**. Neither the parent nor the key is stamped with a browser-receipt fact. With zero requested overlap, old revoke becomes possible only after that independent consumption.

An approved nonzero overlap is not implemented by a timer or local deadline assertion: native expiry capability must be independently verified, the update must occur before create, and readback must prove the exact native-enforced old expiry. Without all of these the parent holds before creating a new key. Production composition currently supplies no approved nonzero-overlap authority by default. It never promises a bounded window merely because a policy has a number.

Unknown create, child failure, lost create ACK, unknown secret consumption, and unknown old revoke retain the original parent/child IDs and fences. Recovery invokes only original capture lookup and readback for existing uncertain children; it does not call captured create again. A parent interrupted before a child is durably claimed is conservatively held rather than creating a replacement during restart recovery. No automatic compensation follows an unknown create or consumption.

## Bounded evidence

New tests (22 total):

- [Domain tests](../../../packages/domain/src/key-rotation.test.ts): 12 real fixture transitions: freeze/real grant, permanent duplicate, stale revision/step-up, session/permission/owner, narrow child authorization, independent consumption, unknown create/fences, missing native expiry capability, verified expiry-first overlap, parent/child owner substitution, revoke uncertainty and safe compensation.
- [DB replay tests](../../../packages/db/src/key-rotation-replay.test.ts): 4 cases including actual `admitSessionProposal` → `replayAuthoritativeProposal` → signed normalized `VerifierPersistencePort`; source deletion; desired-stage injection; fixed metadata; exact parent grant/index/fence/key protection and child typed replay.
- [Coordinator tests](../../../apps/api/src/key-rotation-coordinator.test.ts): 4 cases using the actual `NativeKeyCoordinator` shared dispatcher with isolated source/inventory fixture ports. They prove one native-create execution, lost-ACK original query only, no replacement after child failure, one old revoke write under unknown result, absent-port closure, and no create for unverified nonzero expiry. External `fetch` is forbidden in these tests.
- [Isolated source tests](../../../apps/worker/src/native-key-rotation-source.test.ts): 2 bounded cases exercise both actual isolated source executors with a valid preflight and actual fixed parent-derived child, then reject revoked parent grants and intent-stage substitution with zero native POSTs and zero receipt persistence. Both source contexts now invoke the parent authorization helper directly, not just a BFF assertion.
- [Reusable source-backed fixture](../../../packages/db/tests/fixtures/key-rotation-fixture.ts) uses the existing real captured-create/readback and one-time delivery domain transitions; it never constructs a desired succeeded operation.

Executed focused regression: **183 passed, 9 files**, 13.58 seconds. Included the 20 new tests, 97 original native-key transition tests, 18 native coordinator tests, 10 original create coordinator tests, 20 native normalized producer tests, 14 key-delivery domain tests, and 4 key-delivery replay tests. All background test jobs were collected.

The 2 isolated source tests additionally passed in 4.47 seconds. [Scoped no-emit checker](batch03-rotation-typecheck.mjs) completed with **13 roots, 516 source files, zero diagnostics**, using source aliases and `noEmit`; no full build or distribution generation is needed.

## Integration ownership / constraints

Root owns shared export/type/verifier/factory wiring. The rotation subagent changed only its new files plus explicitly delegated native transition/coordinator/source-validation/key-mapper and isolated-source context hooks. Tests are synthetic/in-memory and source-backed; they do not certify a production native-expiry capability or perform a live rotation. No install, full build, distribution output, real database, network, cash movement, virtualization or kernel edits were used.
