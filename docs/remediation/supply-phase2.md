# AnyGrok v0.5 supply remediation — phase 2

## Implemented scope

This phase modifies only [supply lifecycle](<../../packages/domain/src/supply-lifecycle.ts>), [supply jobs](<../../packages/domain/src/supply-jobs.ts>) and [the scoped tests](<../../packages/domain/src/supply-lifecycle.test.ts>). The API/worker, root governance/types/exports and storage remain their respective owners' scope. No real resource, credential, payment, native DB, Docker/WSL, install or broad formatter was used.

### Related consumer / legacy-key migration (W-34)

Added prepareSupplierConsumerIsolation and requestSupplierConsumerIsolation. The fixed local saga is:

1. Freeze a reviewed economic-subject relationship graph, explicit user/provider identities, consumer IDs, native user IDs, namespace, official group and excluded market groups.
2. Persist barriers for **all reviewed consumers**, not only the supplier's own user. This is pending state, not proof native traffic has stopped.
3. supply_consumer_stop: prove native user inactive **and separate stop/drain/cache evidence**.
4. supply_consumer_inventory: enumerate all native Key pages; validate contiguous page numbers, consistent totals, unique exact Key IDs and proof per page. Every platform-known Key must occur.
5. supply_consumer_groups: prove official-only allowed groups and restricted public-group binding while still inactive.
6. supply_legacy_key_migrate: single-dispatch each exact Key to the official group and inactive status. Merely changing platform official_only never completes this stage.
7. supply_isolation_readback: prove the exact complete Key set is still inactive and official-only, user restrictions match, and independent group-enforcement/cache-propagation evidence binds the complete scope.
8. Mark an immutable plan/result snapshot verified. Consumers **remain inactive and locally barred**. This does not claim official capacity is available or reopen consumer traffic. Resource activation separately validates this snapshot, all authorities and the current identity/Key set.

Each migration command reuses the existing proof envelope: exact supplier owner, resource/epoch, target consumer owner/consumer/native-user, namespace, frozen digest and worker fence. Unknown/unsupported remains result_unknown + barriers. Duplicate user/native-user mappings, changed identity graph, extra market Key, missing page/Key, mismatched subject, expired/revoked evidence or plan mismatch cannot mark migration verified. The reviewed graph must be explicit and non-empty; no blanket assertion that all accounts sharing one user ID are all possible related beneficiaries is made. Source-wide beneficiary discovery remains the external authority's responsibility.

### Approved windows / no fictional hard reservation (W-35/W-36)

Added assertSharePolicyEnforceable. Arbitrary window IDs still fail. A non-null window needs an active approved supply_window config listed in the approved supply policy, exact UTC absolute starts/ends and a bounded duration, native_hard_window enforcement mode, approved access profile/namespace and independent supply_window_enforcement evidence. A periodic platform worker is **not** a native hard window. Activation before start/at or after end is rejected. Effective policy must retain the immutable window snapshot; policy readback additionally proves the specific window digest. Existing unsupported native profiles therefore remain off rather than accepting a fake promise.

Hard self-reservation fields/refs/percentages remain rejected as SELF_RESERVATION_UNPROVEN; a body boolean never creates support.

### Abort compensation / reauthorization / binding provenance (W-30/W-32/W-37)

Added requestSupplyAuthorizationAbort. It fences the original exchange/create chain and schedules **new cleanup only**, never replays the original action. A successful original remains successful; an uncertain original remains uncertain.

- supply_abort_resolve requires independent proof of the **original** dispatch/digest/authorization/user and that its execution chain is closed. A missing account response is not no_account_created proof.
- If an account is found, supply_abort_stop requires exact account false/quarantine membership before cleanup.
- supply_abort_credentials distinguishes deleting a local encrypted handle from deleting the native account/credential. Local deletion alone after native creation remains native_credential_destruction_pending and off. Unsupported cleanup remains held. Official upstream revocation is never inferred.
- Cross-owner abort calls require actual supply:review permission, not merely an ops audience string. Isolation migration requires a distinct authorized reviewer and formal plan approval.
- Same-owner reauthorization appends a new policy/epoch, resets sharing false and drops the old window; historical owner/account/policy remain immutable.
- Binding snapshots now retain available authentic policy IDs, consent record/digest/agreement versions and qualification/activation reference arrays. Pending-review epochs do not manufacture activation approvers; empty/unknown references remain explicit.

### Authorization target metadata

Before verified URL completion, authorization_url and authorization_origin are null, including demo. After strict HTTPS URL/client/redirect/scope/state validation, authorization_origin is copied from the approved callback config, not guessed from a provider hostname. Frontend must additionally require awaiting_authorization and unexpired state. Shared public projection/schema exposure was coordinated with root.

## Root integration contracts

- Isolation preview: prepareSupplierConsumerIsolation(c, resource, relatednessEvidenceIds), plan digest = digest(plan).
- Isolation write: requestSupplierConsumerIsolation(c, resource, {relatednessEvidenceIds, approvalIds}) returns an Operation. Formal action supply_isolate_consumers, subject resource ID, target digest(plan). API must enforce ops supply:review, step-up, If-Match and exact binding_epoch, then c.accepted(op).
- Abort write: requestSupplyAuthorizationAbort(c, auth, reason_code). Owner supply authorization permission; cross-owner requires supply:review. Active resources use revoke, not authorization abort.
- Configuration fields added by root: economic_product_scopes, official_group_id, official_access_profile_id, window_policy_ids, max_window_ms; supply_agreement and supply_window schemas were reread and confirmed in [root governance](<../../packages/domain/src/governance.ts>).
- Native executor implementation is a separate owner. The domain ports are executable with injected local proofs; deployed support cannot be inferred from port presence.

Exact stage interfaces and local injected fixtures are in [the proof union and saga implementation](<../../packages/domain/src/supply-jobs.ts>) and [nativeSetup/startIsolation/finishIsolation tests](<../../packages/domain/src/supply-lifecycle.test.ts>).

## Validation / honest closure

Final scoped local run: **48/48 tests passed**, maxWorkers=1, minWorkers=1, exit 0. Domain no-emit TypeScript also exited 0. All started jobs were collected. Evidence is in [phase-two validation JSON](<supply-phase2-validation.json>). A transient new authorization-origin projection test exposed a missing shared public field; the owner was notified, and the scoped test checks the owned stored row while root validates HTTP projection.

This phase closes the **domain orchestration** gap for W-34/GAP-003, GAP-175, GAP-209, GAP-210 beyond a boolean flag, and adds explicit proof-bound cleanup and window contracts for W-30/W-35/W-37. It does **not** mark their complete live acceptance PASS. The earlier [phase-one closure boundaries](<supply-phase1.md>) remain applicable.

External authorization/evidence still required: native user-stop/delegated-Key accessibility after disable, all routes/fallback/cache/drain enforcement, complete reviewed beneficiary relationships, actual Key migration/enforcement under restart/concurrency, live official OAuth/client/paid/privacy entitlement, native hard-window support, authoritative capacity, native credential destruction and official grant revocation. W-39 receipt/attempt completeness remains independently required; no financial fact was created by this phase.
