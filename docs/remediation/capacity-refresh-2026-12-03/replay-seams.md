# U12 capacity refresh replay seams (read-only design, 2026-12-03)

Inspection only: no network, build, tests, packages, VM, credentials or git operations. This note does not assert a deployed upstream capacity capability. Native Sub2API remains the execution/debit authority; no native database access or permission changes are needed.

## Five bounded findings

1. **The refresh worker is unsupported in dispatch and has no resolve branch.** `apps/worker/src/supply-executor.ts:61` holds `CAPACITY_AUTHORITY_UNAVAILABLE`; after dispatch handling the facts chain only handles auth/exchange/account stages. Add a dedicated read-only refresh path for BOTH dispatch and resolve. Its source adapter must distinguish capacity, health and entitlement and perform its own fixed native GETs; an account status or decoded token hint cannot attest either of the other facts. `#hold` at line 25 lacks `withNativeNormalizedProposal`; use a narrow `supply_hold` proposal, exact saved command/fence/mode/outcome/reason, then replay `applySupplyJobOutcome`.

2. **Facts and source receipts need separate identities and exact scope.** `packages/domain/src/supply-jobs.ts:37` has one flattened refresh fact, no nested source evidence IDs. Lines 240-243 already bind the outer `native_supply_refresh` receipt to the immutable command and observation; lines 360-366 validate decimal/time/account and update observations without activation. Add capacityEvidenceIds, healthEvidenceIds, entitlementEvidenceIds (or an equally explicit discriminated source structure). For every supplied source require exact environment/instance/epoch, resource UUID as subject, commandDigest target, operation/dispatch/user/resource/binding/native-account identity in its payload, current observation >= stage_sent_at, no future or expired/revoked/simulated receipt, and a signed raw digest. Absent capacity remains quantity/includedRemaining=null and unknown; do not synthesize healthy/eligible or require fictional positive entitlement merely to preserve an unknown capacity observation. A healthy refresh must never clear a reauth/user/risk barrier.

3. **The normalized verifier needs exact original-receipt comparison, not new after-state metadata.** `packages/db/src/normalized-verifier-service.ts:66-67` replays `supply_stage` from saved before-state command, outer receipt and send fence. Add an exactProof-style source check for the outer and each nested receipt using the trusted lookup EVEN when its evidence ID already exists in snapshot (the import loop at line 41 skips existing rows). Compare ID/kind/subject/namespace/issuer/method/sourceRef/targetDigest/payloadDigest+actual payload/issuedAt/expiresAt/revocation/simulation/rawDigest. `native-key-source-validation.ts:12` provides the comparison pattern. `normalized-source-validation.ts` exports TrustedNormalizedEvidence at line 6, but its validator at line 11 is financial-only; do not make receipt validity depend on financial journal effects. `NormalizedProposalContext.kind` derives from VerifiedCommandProposal, so new supply_hold needs the proposal union, request allowlist and replay case; no separate context union is necessary.

4. **Use the existing capacity receipt persistence shape and narrow readiness allowlists.** `packages/db/src/normalized-evidence-mapper.ts:10` already maps `capacity_observation` to `capacity_observations` (schema lines 225-236) using `{classification,measurement_kind,quantity,unit,observed_at,coverage}` and subject_id=resource UUID. Translate quantity explicitly to refresh includedRemaining. A new source_observation kind would miss this mapping. Health and entitlement receipts can remain in the existing immutable evidence registry unless a distinct projection is required. `apps/worker/src/native-evidence.ts:25-28` already checks authority/port/registry kinds. `native-source-attestor.ts:11,53-60` and `native-runtime.ts:36` currently omit refresh. Admit `native_supply_refresh` plus actual source receipt kinds ONLY when their concrete independent port exists; signed readiness must bind profile/namespace/strategy/registry/kinds/challenge/expiry and registry readability. Neither service-token possession nor whole-write DB credentials establishes a new target capability. Preserve existing read-only DB-role verification (`native-source-attestor.ts:25-35`); do not grant roles, switch roles, or add native DB access.

5. **The UI already separates query time and observations, but refresh request omits its own last-operation link.** `packages/domain/src/supply-lifecycle.ts:330-332` creates the refresh operation without setting `resource.last_operation_id`, while capacityView line 323 reads that field for unknown_reason. Set the link (and normal resource revision if the mutation contract requires it), including deduped prior operation when appropriate. Preserve old observation on held refresh and mark stale through capacity_refresh_failed; never advance observed_at on acceptance/query. `apps/console/src/supply.tsx:33-38,63` already uses POST request vs query reread and shows source/observed/source-updated/as_of/stale. No UI rewrite is required for the existing projection. Refresh must not write sharing, lifecycle activation, policy, activation_evidence_refs or effectiveShared.

## Minimal command envelope, decided from before-state

```ts
// Existing generic proposal fields remain: id/environment/expectedRevision/
// expectedStateDigest/subjectId/generatedIds/occurredAt/expiresAt.
{
  kind: 'supply_stage',
  subjectId: before.operations[opId].operation_id,
  actorSessionId: null, operationId: null,
  evidenceId: outerNativeSupplyRefreshReceiptId,
  evidenceIds: [outerId, ...capacityIds, ...healthIds, ...entitlementIds],
  input: {params:{},query:{},headers:{},body:{send_fence: savedCommand.sendFence, mode}},
}
// Hold: same revision/digest/subject base, kind:'supply_hold', no evidence,
// body:{command: exactSavedCommand, mode, outcome_kind:'unknown'|'unsupported', reason_code}.
// Check exact allowed body keys/types. No requested after-state or arbitrary patch.
```

Keep saved command semantics: operationId/stage/dispatchId/userId/authorizationId/resourceId/bindingEpoch/namespace/nativeAccountId/payload/commandDigest plus current leaseToken/sendFence (`supply-jobs.ts:158-170`). The digest excludes only leaseToken/sendFence/commandDigest; verify it against before-state. For resolve, retain original dispatch and digest and only read source facts; never resend exchange/create or enable.

## Minimal implementation surfaces

- Worker executor and isolated native source adapter/attestor; native runtime evidence-kind readiness list. Reuse NativeEvidencePersistence + SourceEvidencePersistencePort.persistOriginalReceipt.
- Domain supply-jobs refresh facts/assertions, supply-lifecycle request operation link. Optional pure helper if it reduces duplicated receipt checks.
- DB normalized-verifier-service proposal union/allowlist/replay and exact receipt check; existing normalized-proposal-context derives the union.
- Existing normalized-evidence-mapper requires no change IF the signed capacity payload keeps its current shape. Existing console capacity view requires no change IF the contract projection keeps its current shape.

Source-kind decision must be explicit: `capacity_observation` already has persistence semantics; activation separately requires `supply_entitlement` scoped to activation_digest (`supply-lifecycle.ts:217-224`). A refresh entitlement receipt scoped to commandDigest cannot be silently reused as activation evidence. Do not add unsupported kind aliases merely to make readiness pass.

## Agreed integration boundary from lead (design only)

The source adapter may use an explicitly configured `readGrokUsage` native GET under the exact `native.supply.observation` scope, admitted only for the supply/source-verifier profiles. This scope is an integration requirement, not a claim that the target already exposes or grants that capability. Native health/quota observation comes first with included allowance unknown; only an optional independent capacity receipt can establish includedRemaining. A native quota counter does not establish an included allowance guarantee. Keep independent health and entitlement validation, nested receipt exact-proof checks in normalized replay, and activation/effectiveShared guards. No UI type or behavior was execution-verified during this read-only review.
