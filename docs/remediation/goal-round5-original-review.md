# Round 5 original-create bounded source review

One actionable finding was identified within the ten-minute cap. The parent received it before this report and is implementing the fix and regression evidence. This report records reviewed **pre-fix source**, not a verdict on subsequent concurrent edits. The reviewer performed source inspection only and changed only this report and its JSON counterpart. No tests, builds, network, DB, installs, browsers, virtualization, source edits, or test edits were performed.

## R5-ORIGINAL-01 — mapping-only proof can contradict the original create identity

**Priority: medium. Confidence: high from source. Runtime reproduction: delegated to parent.**

A create receipt for native key `88` does not prevent a later independently registered mapping for native key `89` from binding the same platform key. The mismatch survives the mapping proposal replay and can feed controlled revoke. Preconditions include a valid independently registered complete mapping proof for the original operation, same owner/native user/marker/command/dispatch, with no collision; unsigned request facts alone are insufficient. This is an identity-integrity defect in the domain/source boundary. The key stays `result_unknown`; the finding does not claim fake activation or a public authentication bypass.

In [native-key-transitions.ts](../../packages/domain/src/native-key-transitions.ts#L369), `applyNativeKeyReadback` delegates mapping at line 369, before the original receipt comparison at lines 371–374. [recordNativeKeyMapping](../../packages/domain/src/native-key-transitions.ts#L428) checks marker and an already bound native ID at lines 435–436, but never consults `native_create_receipt_evidence_id`. [recordNativeKeyCreateReceipt](../../packages/domain/src/native-key-transitions.ts#L418) records only operation metadata, leaving `key.native_id` unset, so the mapping guard admits `89`. The mapping writes it at line 439. [Controlled revoke admission](../../packages/domain/src/native-key-transitions.ts#L267) accepts that independently mapped `result_unknown` key at lines 267–272.

The same root cause exists in the inverse order. Once mapping `89` is recorded, [original receipt recording](../../packages/domain/src/native-key-transitions.ts#L410) accepts original `88`: lines 415–416 allow the held operation/revision, and line 417 excludes the current key reference from collision detection. No comparison requires the original ID to equal the already mapped ID.

[Source validation](../../packages/db/src/native-key-source-validation.ts#L23) compares the original proof only for succeeded readback at line 23; mapping takes lines 24–27 without that check. The [mapping proposal replay](../../packages/db/src/normalized-verifier-service.ts#L32) independently authenticates the mapping source and calls the same unchecked mapping transition at lines 32–33. The current [attestor](../../apps/worker/src/native-key-source.ts#L111) already matches original ID for `native_key_readback` at lines 111–116 and does not issue mapping receipts; this bounds the finding to consumption of an existing independently registered mapping source.

Minimal regression sketch using the existing helpers in [native-key-original-replay.test.ts](../../packages/db/tests/native-key-original-replay.test.ts#L12), without changing the test file in this review:

```ts
const f = fixture(), pending = f.claim();
f.advance();
capture(f, pending.operationId, original(f, pending.operationId).proof); // native88
f.advance();
const mapping = f.readback(pending.operationId, {native_key_id: '89'}, 'native_key_mapping');
f.register(mapping);
const before = structuredClone(f.state);
expect(() => applyNativeKeyReadback(f.state, f.deps, pending.operationId, mapping.evidence.id))
  .toThrow('NATIVE_KEY_ORIGINAL_CREATE_MISMATCH');
expect(f.state).toEqual(before);
```

The reviewed implementation instead accepts and binds `89`. Repeat with `f.apply(...mapping89)` first and then `capture(...original88)` to cover the inverse order. These are source-derived reproductions, not reviewer-run results.

The smallest fix is a shared original-receipt binding check on both readback and mapping before mutation, plus a matching check when original receipt is recorded after a prior mapping. Compare native ID, group, marker/name, command and dispatch. Independent mapping source validation must resolve/authenticate any recorded original proof and reject disagreement. Both ordering regressions must preserve the full state on failure. The parent acknowledged this issue and owns source/test changes and execution.

## Source checks and exclusions

The [executor](../../apps/worker/src/native-key-original-executor.ts#L129) reserves before native create, keeps duplicate-without-capture unknown permanently, and calls only its supplied real client's create path. At lines 150–163, a confirmed response must match user/group/marker/status and provide a transient secret before it signs the eight metadata fields. The secret goes only into the encrypted commit at line 165; registry submission follows at line 193. Public verification derives the evidence ID and payload digest, verifies ACK equality, and rechecks validity after the await at lines 185–197. Constructor clones policy/binding at lines 55–57; independent policy checks and frozen intent comparisons prevent caller mutation of those values.

The [journal](../../apps/worker/src/native-key-capture-journal.ts#L84) currently anchors five-minute secret expiry to signed original `issued_at`, with the reserve-to-issue bound checked separately. The earlier reserve-based TTL mismatch is **excluded as already corrected**. Current source enforces strict identity/receipt/AES encodings, a 2 MiB envelope bound, 10,000 record bound, 64 MiB cumulative record scan bound, local fixed root checks, AES256GCM with operation ID AAD, atomic temp-to-record rename and sync. At lines 434–447, take requires original user/session/keyRef and registry acknowledgement, deletes the secret, persists a tombstone, checks closure, then returns plaintext. These checks were read in source; failure injection/crash durability was not executed here. Trusted direct file writes were outside scope.

The [domain original receipt transition](../../packages/domain/src/native-key-transitions.ts#L403) records original provenance on the operation and does not mark the key active, bind group IDs, complete the operation, or advertise secret delivery. The finding above concerns disagreement between that provenance and the separate mapping transition.

The [documented client dispatch-store gap](goal-round5-key-original.md#L19) remains the **known release gate**, not a new authentication finding: the owned production factory must check current authorization within the client's asynchronous reserve/actual dispatch path. That factory is not configured; the root creation API remains closed and no CLI user-delivery workflow is advertised.

The parent reported two new integration tests passing in 297 ms and 26 original replay tests passing. This reviewer did not execute or independently inspect those results; the parent retains final integration and remediation evidence. This bounded source-only report provides no blanket security certification.
