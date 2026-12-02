# Goal round 1 — pure single-Key claim / hold / independent apply

## Boundary and release status

This round adds a **pure domain core**, not an enabled formal Key path. This worker does not change the production native-control hold, caller wiring, shared domain types, existing native-control implementation, DB schema/mapping, adapter networking or secret-delivery stages. Rotation and multi-step replacement/compensation chains remain out of scope.

Owned implementation: [native-key-transitions.ts](<../../packages/domain/src/native-key-transitions.ts>). Focused tests: [native-key-transitions.test.ts](<../../packages/domain/src/native-key-transitions.test.ts>).

All four exported transitions use financialAtomic (structured-clone draft then single aggregate assignment). A failed assertion leaves the original aggregate unchanged, including a grant that would otherwise have been consumed. No network calls, secret reads/writes, internally generated IDs, verified-outcome input or dispatch retry exists in the core. Returned records are cloned so caller mutation cannot alter the aggregate.

## Exact exported API

NativeKeyTransitionDependencies = Pick<EngineDependencies, 'now' | 'environment' | 'sessionIdleTtlMs'>.

NativeKeyOperationId = 'createKey' | 'updateKey' | 'revokeKey'.

NativeKeyPolicy has the following fields:

    writeIdentity: {
      environment: string;
      instance: string;
      epoch: string;
      credentialVersionRef: string;
      contractDigest: string; // sha256:<64 lowercase hex>
      approvedAt: string;    // RFC3339, not in the future
    };
    evidenceRef: string;
    groups: { official: string; market: string };
    accessProfiles: Readonly<Record<string, { group: 'official' | 'market' }>>;
    keyFields?: readonly ('expiry' | 'ip_allowlist')[];

Write-identity keys deliberately match the existing facade's camel-case policy shape. Group IDs are distinct, lossless positive int64 strings. Profile IDs are UUIDs. No arbitrary native group/user DTO or wildcard permission is accepted.

    claimNativeKeyOperation(state, deps, actor, {
      operationId, input: EngineInput, operationUuid, keyRefUuid,
      ...serverOwnedNativeKeyPolicy
    }): { fresh: boolean; operationId: string; keyRefId: string };

    holdNativeKeyOperation(state, deps, opId, {
      sendFence: string, reasonCode: string
    }): DomainRecord;

    applyNativeKeyReadback(state, deps, opId, evidenceId): DomainRecord;
    recordNativeKeyMapping(state, deps, opId, evidenceId): DomainRecord;

The module also exports NativeKeyWriteIdentity, NativeKeyClaimInput, NativeKeyClaimResult, NativeKeyHoldInput, NativeKeyReadbackPayload and NativeKeySourcePage. Barrel export/integration is a root-agent responsibility; this worker does not edit the domain barrel.

## Independent policy authority

A caller-supplied policy, approvedAt, manifest name or boolean is not evidence. evidenceRef must already name an immutable registry receipt with:

- kind native_key_policy;
- method native_http_verifier;
- subject exactly writeIdentity.instance;
- exact environment / instance / epoch;
- target digest and payload exactly the following snapshot, with no evidenceRef embedded:

    {
      write_identity: writeIdentity,
      groups,
      access_profiles: accessProfiles,
      key_fields: [...(keyFields ?? [])]
    }

Receipt payload digest and full immutable receipt digest are rechecked; issuer/verified-by identity, issued/verified/expiry timestamps, revocation and non-simulation are checked. Approval time may not exceed issuance time. The operation freezes native_key_policy, native_key_policy_digest, native_key_policy_evidence_id and matching digest/reference in its intent.

**Trust boundary:** these pure helpers consume an already trusted aggregate. They do not turn a hand-authored registry row into an independent fact. Root DB replay/source ports must independently reload and compare immutable policy/readback receipts and approved server policy. Accepting a caller's aggregate status:verified or subsequently inserted registry boolean as the source would violate this contract.

## Claim invariants

- Revalidate active current user, app audience, original current session (lookup by session ID, including hashed-key session maps), owner, expiry, revocation and idle TTL. Camel/snake aliases are supported only when unambiguous.
- Require current roles and requested roles to intersect consumer/supplier; call explicit granular key:create, key:update or key:revoke authorization.
- Revalidate consumer owner, ready/non-simulation status, barrier, lossless native-user ID and complete exact namespace; optional server environment must match.
- Manually validate exact request body/params/query and full policy keys. Reject unknown DTO fields, empty patch, unsupported budget, malformed/no-offset/calendar-rolled timestamps, past/too-distant expiry, unsupported expiry/IP restrictions, and restriction clearing when the relevant capability is absent. Supported IP subset is IP literals plus IPv4 CIDR, no duplicates and at most 32 entries. Supplier/official-only policy cannot create/update market keys.
- Preserve the original commandDigest(operationId, {params, body}) fingerprint. Permanent idempotency index remains native-control/ plus the bare canonical hash of [action, owner, consumer, keyIdOrEmpty, header]. Replays return original IDs before CAS or grant consumption. They still revalidate current owner/session/namespace/policy. Same-key differing command is a conflict.
- Proposed operation/key UUIDs are names, not facts. Collisions or a mutation target different from keyRefUuid fail closed. Create cannot replace an original pending/unknown create. Update/revoke require existing mutable keys plus exact revision CAS. Unknown keys permit only controlled revoke based on independent mapping evidence, never a mutable verification boolean. Revoked keys cannot update; repeated revoke returns the original revoke.
- First real claim consumes a current, owned, app WebAuthn grant bound to exact action, target and command digest in the same draft. Require non-simulation, unconsumed, nonfuture verified time, current expiry, challenge hash, policy version and a still-active owned authenticator.
- Claim writes complete intent plus existing facade-compatible fixed plan, running / unknown / may_have_sent, send fence 1, original session and first-send time. The plan hash is stored in legacy **bare 64-hex** fixed_plan_digest; intent and policy digests use sha256:. Immutable intent binds fixed plan digest, owner, session, first-send time, key revision, expected policy/group and expected native status. Initial create reference is creating, has no native ID/group mapping and cannot claim secret delivery.

## Hold / readback / mapping

A hold accepts only exact fence and reason fields; it can only retain result_unknown / unknown / may_have_sent / manual_hold. Even a reason named not-applied cannot assert no effect. A stale fence or terminal operation cannot be changed. A safe hold does not require a still-live session, so revoked sessions cannot prevent retaining uncertainty.

A terminal apply requires independent registry kind **native_key_readback**, method native_http_verifier, exact original op subject, original intent_digest target, exact namespace and unexpired immutable receipt. Exact payload:

    {
      operation_id, consumer_id, native_user_id, native_key_id, group_id,
      name, prefix,
      status: 'active' | 'inactive',
      expires_at: null | RFC3339,
      ip_allowlist: string[],
      command_digest: 'sha256:' + bareFixedPlanHash,
      dispatch_id: originalOperationId,
      observed_at: RFC3339,
      coverage: 'complete',
      source_pages: [{ page: number, pages: number, total: number,
                       response_digest: 'sha256:<raw response hash>' }]
    }

Every field is mandatory. Pages must be contiguous and complete for fixed page size 100 with stable counts and valid response digests. The pure core validates this transcript but does not fetch raw response bytes; the independent source verifier owns acquisition, raw digest checking, pagination completeness, duplicate-ID rejection and original create identity proof.

Apply revalidates original intent/plan/policy digests, current session/owner/roles/mapping/barrier/policy proof and send fence. It enforces native key identity, create marker, update name/body fields, exact group, expiry and IP set, and frozen expected native status. A name-only update of an inactive key cannot become active from an unrelated native observation; revoke always requires inactive. Stale key revisions, conflicting native mappings or successor operations fail with no half-binding.

Confirmation writes exact native_group_ref ID, native fields and observation metadata, key revision/status, and operation succeeded / confirmed / verified with evidence references. It never synthesizes secret availability. A separate trusted secret store/delivery stage is the only authority for availability; revoke clears it. Re-applying the same terminal receipt is a no-op, including a revoked key.

**Mapping-only remains held even when every observed field looks correct.** recordNativeKeyMapping or applyNativeKeyReadback with a full-shaped native_key_mapping receipt records the exact independently proved ID while retaining unknown/manual hold. A wrong-policy observation may be mapped solely to allow controlled revoke after fresh authorization and CAS. It cannot activate or enable a key, and cannot close the original create as verified. No raw write DTO or mutable marker-only lookup is accepted as proof.

A native replay deadline never grants permission to resend, discard or claim no effect. An expired readback or session cannot confirm; a new current independent readback can resolve the original unknown operation after its remote replay deadline without dispatching anything.

## Validation performed

Commands below are scoped, use existing local dependencies, emit no build artifacts and do not install or use Docker/WSL/real credentials/network resources:

    node node_modules/vitest/vitest.mjs run packages/domain/src/native-key-transitions.test.ts --maxWorkers=1 --minWorkers=1 --reporter=dot
    node node_modules/typescript/bin/tsc -p packages/domain/tsconfig.json --noEmit --incremental false --composite false --pretty false
    node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --target ES2023 --module NodeNext --moduleResolution NodeNext --esModuleInterop --skipLibCheck --noUncheckedIndexedAccess --exactOptionalPropertyTypes packages/domain/src/native-key-transitions.test.ts

Focused suite: **97/97 passed**, actual exit **0**. Scoped domain noEmit and strict standalone test noEmit: actual exit **0**. An initial suite run exposed two fixture assertion issues; an additional strict test compile exposed fixture readonly/default UUID typing issues. All were corrected before final verification, without loosening core guards.

Coverage includes positive create/update/revoke, terminal replay including revoke, immutable original operations, unconsumed replay grants, permanent idem conflict, stale epoch/owner/roles/session and CAS, full WebAuthn intent/time, forged approvals, unsupported/cleared restrictions, unknown recovery, mapping-only controlled revoke, wrong namespace/method/policy/fields, missing fields, incomplete pagination, stale/future readbacks, exact evidence/session deadlines, replay-deadline recovery disabled-name-only anti-enable, and detached mutable key arrays versus frozen intent/immutable evidence.

## Remaining integration work

1. Root independently reviews/exports the module, enforces server-only policy and independent DB evidence lookup, and tests normalized authoritative replay.
2. Before formal caller enablement, wire a capability-specific caller to claim once, perform one external dispatch outside the transaction, register source-verified facts, then replay/apply or hold. Preserve original IDs/fence/deadline and rollback boundaries. Required normalized pending-key persistence must not invent a native ID.
3. Implement a separately trusted secret-storage/delivery stage; never derive available secret from readback.
4. Rotation/replacement chains, compensation/deadline orchestration and production acceptance remain later rounds.

No formal Key-enabled claim is made by this document or by these pure tests.
