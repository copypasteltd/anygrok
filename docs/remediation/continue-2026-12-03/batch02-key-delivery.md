# Batch 02: original-session Key secret delivery

Implemented a separate, typed, one-time source-consumption operation. A native create readback still never enables delivery by setting an aggregate boolean. The app projects availability only from a current independently signed secret-store readiness receipt and the original create session or its strictly verified server-owned step-up rotation continuation.

## Public implementation surfaces

- [Pure transitions and readiness](../../../packages/domain/src/key-delivery.ts): `beginKeySecretDelivery(state, deps, actor, { input, operationUuid, readyEvidenceId })`, `applyKeySecretDelivery(state, deps, deliveryId, evidenceId)`, `holdKeySecretDelivery(state, deps, deliveryId, { reasonCode })`.
- The same module exports `keySecretDeliveryReadiness(state, deps, actor, keyId)`, returning `{ evidenceId, expiresAt } | undefined` without mutation or grant consumption; `keySecretDeliveryDispatch(state, deps, deliveryId)` admits the first source consumption from the source's own durable snapshot.
- [Independent source replay](../../../packages/db/src/key-delivery-replay.ts): `replayKeyDeliveryProposal(state, proposal, deps, actor, lookup, currentTime)`, `requireKeySecretReadySource`, `requireKeySecretConsumptionSource`, and `validateKeyDeliverySources`.
- [Coordinator](../../../apps/api/src/key-delivery-coordinator.ts): `KeySecretDeliveryCoordinator` requires a `KeySecretDeliverySourcePort`, pinned public receipt authorities, a production store and environment. Its `execute('deliverKeySecret', actor, input, sessionProof)` uses the existing reason body, path key ID, permanent idempotency, If-Match and exact `commandDigest`-bound step-up contract.

The independent source port accepts only `deliver({ delivery_operation_id })`, plus a preflight and signed-receipt persistence port. The source reads the delivery operation and original create from its own database, rechecks authorization, consumes the durable secret store and returns `{ secret, receipt: { raw_body_base64, signature } }`. The coordinator independently verifies the signed bytes against pinned public authorities; the registry persists those exact signed bytes before aggregate apply. The coordinator has no secret-store handle, native-create caller, caller-provided scope or source signing key.

## Receipt contracts

Readiness is `native_key_secret_ready`, subject = original create operation ID, target = original create intent digest. Its exact payload is:

```ts
{
  create_operation_id, key_ref_id, user_id, consumer_id, session_id,
  native_user_id, native_key_id,
  native_namespace: { environment, instance, epoch },
  expires_at
}
```

Its source reference is `native-key-secret-store-sha256:<64 lowercase hex>`. Payload expiry equals envelope expiry and remains within the original durable store's 120-second lifetime, bounded by the independently captured original create receipt time. Retries do not renew that lifetime.

Consumption is `native_key_secret_consumption`, subject = delivery operation ID, target = delivery intent digest. Its exact eleven-field payload is:

```ts
{
  create_operation_id, delivery_operation_id, key_ref_id, user_id,
  consumer_id, session_id, native_user_id, native_key_id,
  native_namespace: { environment, instance, epoch },
  intent_digest, consumed_at
}
```

Its source reference is `native-key-secret-consumption-sha256:<64 lowercase hex>`. `intent_digest` binds the delivery operation; consumption must be at or after claim, no later than verifier time, and before original secret expiry. The event proves source consumption. It never proves that the browser received the response.

Both receipt kinds require current independent `native_http_verifier` registry authority with matching issuer, subject, target, namespace, raw digest and complete immutable aggregate projection. Claim also requires the original native-create response, full readback and approved native Key policy from the independent registry.

## Durable ordering and failures

1. Check current active exact owner, session, permission, native mapping and original succeeded verified typed create. Require the original create session or a strictly verified rotation chain, current key revision, exact unconsumed current-session step-up and ready receipt. The frozen secret scope and both source receipt payloads retain the original session ID; the operation request session and `intent.current_session_id` bind the active rotated session.
2. Commit `key_delivery_claim` with the real session token proof, CSRF and origin admission. The operation kind is `key_secret_delivery`, with `remote_effect: 'none'`, no native write plan and no outbox dispatch. The create receives a permanent single delivery-operation link. The key stays unavailable in aggregate state.
3. After that commit, run source preflight and recheck dispatch admission, then make one IDs-only source request. A concurrent request or restarted coordinator sees the original claim and does not consume again.
4. Verify and preview exact typed consumption locally, persist the independently verified signed consumption receipt, then commit `key_delivery_apply` and reread its durable result. Only this original request can return plaintext with `Cache-Control: no-store`.
5. Any unknown source outcome, bad receipt/ACK, revoked current authority or failed durable apply discards plaintext and attempts `key_delivery_hold`. The original committed claim remains a permanent fence even if recording hold fails. A later POST returns operation status or an authorization error and never a secret. The coordinator also fences further source POSTs after an unknown result.

The aggregate, audit and idempotency records contain no plaintext secret, secret hash or ciphertext. The frozen intent stores only scope, readiness, expiry, key revision, command digest and safe grant/idempotency references. The public request reason/comment is not copied into the aggregate. Consumption stores `source_consumed_at` / `secret_consumed_at`; it does not store `delivered_at` or a browser-received flag. A trusted later consumption receipt may resolve an unknown operation while still producing no repeated plaintext response.

## Normalized persistence

[Native Key mapping](../../../packages/db/src/normalized-key-mapper.ts) retains the original native create/readback as the Key binding controller and adds readiness/consumption evidence references to the Key row. The local delivery operation is never inserted as a native write operation.

[Native Key source validation](../../../packages/db/src/native-key-source-validation.ts) invokes exact delivery replay before handling native transitions. It exempts only the create/key records whose complete after-images match the pure delivery transition, including the consumed grant and permanent idempotency entry. It rejects arbitrary additional Key/create/claim changes and removal or rewrite of a permanent delivery fence. An existing succeeded create is not falsely re-applied as another native operation.

The root agent owns package exports, verifier/session proposal routing, native source factory/facade composition, readiness publication and query projection. These additive surfaces use `key_delivery_claim`, `key_delivery_apply` and `key_delivery_hold` typed contexts; no alternate server or database was used here.

## Bounded validation

Twenty-six delivery tests pass:

- [Domain transitions](../../../packages/domain/src/key-delivery.test.ts): 14 tests for original-session ownership, current authority, independent readiness, real grant binding, permanent duplicates, exact consumption and held restart behavior. Existing cases also check the read-only readiness projection and post-claim unavailability. Two additional cases verify valid server-owned step-up rotation while retaining the original secret scope and reject forged backlinks, logout ancestors and altered absolute expiry.
- [Independent normalized replay](../../../packages/db/tests/key-delivery-replay.test.ts): 4 tests using the approved native Key fixture, complete normalized units, real session admission and verifier persistence. They cover claim/apply/hold, missing proof, independent original sources and forged after-images.
- [Coordinator](../../../apps/api/src/key-delivery-coordinator.test.ts): 8 tests with an independently reading signed source and a serialized fake store that uses actual typed proposal contexts, real token-HMAC/CSRF/origin admission, complete unit reconstruction and independent source validation. They cover concurrent duplicate/restart, mandatory source, missing/invalid proof, wrong session, revocation, unknown consumption, bad source/ACK and failed durable apply.

[Shared delivery fixture](../../../packages/db/tests/fixtures/key-delivery-fixture.ts) builds through the real pure native create/original-receipt/readback transitions. [Normalized signed fixture](../../../packages/db/tests/fixtures/key-delivery-normalized-fixture.ts) extends the existing approved normalized Key fixture and generates actual Ed25519 signed consumption receipts.

The final bounded regression command is:

```sh
node node_modules/vitest/vitest.mjs run packages/domain/src/key-delivery.test.ts packages/db/tests/key-delivery-replay.test.ts apps/api/src/key-delivery-coordinator.test.ts packages/db/tests/native-key-complete-replay.test.ts packages/db/tests/native-key-normalized-producer.test.ts --maxWorkers=1 --minWorkers=1
```

Validation evidence: the bounded five-file regression run passed 49 tests, covering the original 24 delivery cases and 25 existing complete-normalization regressions. After the session-continuation change, the final three-file delivery run passed all 26 cases, including both new rotation cases. A strict source-alias typecheck of the implementation, tests and fixtures using [the no-emit check configuration](../../../packages/db/tests/fixtures/key-delivery-sourcecheck.json) also passed. All tests run in the native local Node runtime, with no full build, dist emission, install, real database, network, Docker, WSL or other virtualization.
