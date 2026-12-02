# AnyGrok v0.5 — Supply domain remediation, phase 1

## Scope and evidence level

Date: 2026-12-02. This record covers the supply agent's exclusive changes to [supply.ts](<../../packages/domain/src/supply.ts>), [supply-lifecycle.ts](<../../packages/domain/src/supply-lifecycle.ts>), [supply-jobs.ts](<../../packages/domain/src/supply-jobs.ts>) and [the local regression suite](<../../packages/domain/src/supply-lifecycle.test.ts>). Historical review originals were read, not changed. The reviewed baseline is [the consolidated review](<../review/2026-12-02/consolidated-review.json>), work packages W-29 through W-39, plus [functional supply requirements](<../requirements/01-functional-requirements.md#fr-sup-001--供给申请资格与协议同意>), [native authorization design](<../technical/04-identity-keys-and-authorization.md>) and [A02 workers](<../technical/05-business-algorithms-and-workers.md>).

**Only local synthetic source behavior is validated. No real resource, payment, credential, upstream authorization, native deployment, Docker or WSL was used.** Existing dependencies were reused; no install, root manifest/lock change or global formatter was run. Network remains outside the domain package. Shared root files were not edited by the supply agent.

## Validation

The final frozen phase-one run executed 33 tests with exactly one Vitest worker, exit code 0. Domain TypeScript no-emit checking also exited 0. Commands, job IDs and captured results are in [the validation record](<supply-phase1-validation.json>).


definition of PASS here: source behavior against explicitly constructed local synthetic fixtures. It is **not** proof of live native isolation, Grok entitlement, commercial permission or upstream revocation.

Earlier combined legacy-domain regression: 69 passed / 18 failed across 87 tests while root access-control changes were in progress. Those 18 failures were mostly FORBIDDEN permission mismatches, reported to root. This combined run is not reported as PASS and must be resolved by root integration. An earlier transient collection failure in the concurrently edited shared context was likewise reported, not silently ignored.

## Gap closure, narrowly stated

| Work package / gap IDs | Implemented and locally validated | Still not claimed |
|---|---|---|
| W-29 / GAP-197, GAP-198 | Real-mode application intents no longer permanently require demo. Active policy requires a current formal activateConfig approval and six registry-backed attestations. Region/product/agreement versions and consent digest are checked; immutable agreement contents are retained. Manual qualification returns submitted; qualified automatic mode needs registry evidence. Same owner/product/region/approved period returns the original application across different transport idempotency keys. | UI/catalog registration, real commercial documents, deployed eligibility and real approval authorities are root/external concerns. |
| W-30 / GAP-200, GAP-204, GAP-228 | Durable local authorization→URL→exchange→quarantine-create→false-readback→pending-review saga. HTTP resolver port accepts only encrypted short-lived code references bound to owner/callback/state/native session. Domain intents/outbox never contain the code. Every send stage is single-dispatch with frozen digest, lease fence and resolution-only reclaims. Unknown result never retries exchange/create. Worker integration was coordinated via typed ports. | Real NC tests, source-verified destruction/revoke/remaining-capacity endpoints, and operational staging evidence. Source wiring is not external validation. |
| W-31 / GAP-201 | TTL expires an old awaiting session and permits one fresh session; repeats return the original new session. Old codes cannot be consumed. A may-have-sent URL operation remains unknown rather than being falsely labeled not applied. | Multi-process behavior depends on the root/store transaction contract; local fixture uses serialized state operations. |
| W-32 / GAP-112, GAP-203 | Economic key is environment+issuer+subject+team+product, independent of credential/native generation. Empty/unknown identity is rejected, never replaced with CredentialRef/email/nickname. Verified subject is reserved before native account creation; cross-owner races are blocked. Exact native namespace/account reverse conflicts include historical epochs. Same-owner safe reauthorization reuses the resource and appends a new immutable epoch. | Cross-owner transfer is intentionally unsupported. The storage owner confirmed permanent economic/native uniqueness support; live DB/native verification belongs to root. |
| W-33 / GAP-206, GAP-207 | Explicit refresh intent and typed observation result; last observation time stays unchanged on failed refresh. Query as_of is separate from observed_at; unknown source_updated_at remains null; stale is explicit. Health refresh cannot re-enable sharing. | The current native executor honestly reports unsupported where no authoritative remaining-capacity source is available. No capacity figure is fabricated. |
| W-34 / GAP-003, GAP-175, GAP-209, GAP-210 | Activation requires immutable owner/epoch/policy digest, independent non-self approval, entitlement and supplier-consumer isolation records, disabled policy readback and separate propagation evidence. Activation never follows only a local UI toggle. Positive native stages recheck policy/gate/approval and registry validity; shutdown remains possible after permission revocation. | The domain does not itself migrate existing native Keys. It requires independently verified supplier-consumer isolation before activation. Real related-beneficiary/old-Key/fallback/cache tests remain external; these gap IDs are only partially remediated. |
| W-35 / GAP-212, GAP-213 | New complete immutable policy version; pending/effective separated. A conflicting duplicate policy request is rejected. Non-null unsupported window is rejected. Policy readback requires exact group/concurrency and an independent policy-enforcement record for model/access-profile scope; hashing desired input alone is not accepted as execution proof. | Actual native access-profile/model enforcement must be demonstrated by the authority producing the enforcement record. |
| W-36 / GAP-156, GAP-215, GAP-216 | Pause target dedup; readback(false) alone does not prove cache/drain. Missing separate evidence remains pause_requested/result_unknown. Resume requires sharing_enabled=true, healthy/valid authorization, allowed risk, live registry facts and the originally approved frozen binding. Stale worker fences cannot apply. | Real drain/cache bounds, inflight behavior and native restart/network fault campaigns are not tested. |
| W-37 / GAP-218, GAP-219 | Separate stop, credential destruction and upstream grant-revoke stages. Unsupported destruction is local_disabled + destruction_pending + upstream revocation pending, always off. Even successful local destruction is not official grant revocation. No final revoked state without exact separate proof. Histories are never deleted. | Current locked native source has no verified complete destroy/revoke path. Its executor returns unsupported. Official account action and authorized live verification remain necessary. |
| W-38 / GAP-060 | Ingest selects immutable resource/epoch/ownership snapshot, not current owner. Occurred-at must fit that epoch's interval; next epoch start is an exclusive bound. Missing timestamp with historical epochs is rejected/held rather than guessed. Late source usage retains original supplier and remains non-financial. | Full attempt/debit linkage and deployed source evidence remain separate. |
| W-39 / GAP-059, GAP-078, GAP-221 | Only historical attribution guard and repeat-conflict protection are covered in this scope. No new debit receipt, paid contribution, attempt coverage or supplier income is invented. | Full billing/attempt proof remains finance/native-runtime/root work and external evidence. These gaps are not declared closed here. |

Locally closed reproducible source defects: GAP-198, GAP-201, GAP-213, GAP-216 and GAP-060 (within the stated domain behavior). Other listed IDs are wiring/partial closures, not wholesale acceptance.

## Root policy / resolver contract

Native policy comes from an active configs record of kind supply_policy, with config_id, created_by, approval_ids, effective_at, payload_digest and payload. Its formal approval is action activateConfig, subject config_id, digest payload_digest. The approved payload contains:

- native_namespace: environment, instance_id, instance_epoch.
- region_config_ids, product_scope_ids, economic_product_scopes (platform product scope → approved stable actual product IDs).
- agreement_version_ids pointing to immutable supply_agreement payloads and consent_digest; application_period; qualification_mode (manual or automatic_evidence).
- callback_configs: configured authorization_origin, client_id, redirect_uri, scope, ttl_ms (positive and at most 600000). Arbitrary body redirects/client/scope are rejected.
- access_profile_ids, max_concurrency, quarantine_group_id, market_group_id, sharing_rule_version_id.
- evidence_refs for commercial_supply, oauth_client, upstream_privacy, paid_isolation, quarantine_isolation, standard_groups. Every reference binds config UUID, payload digest, environment, instance and epoch, with unexpired registry authority.

The optional server-only SupplyAuthorizationResolver is defined by root types. HTTP must encrypt and persist a short-lived code envelope, then resolve it locally. resolveCallback returns authorizationId, userId, callbackConfigId, stateDigest, codeHandleRef, handleDigest, expiresAt, nativeSessionRef. Domain validates every binding and code/result-handle exclusivity. No resolver means fail closed. Transport parsing, encryption, key custody and network are not implemented in the domain.

## Worker proof port

claimSupplyJob(state, deps, operationId) runs in a short local transaction and commits a send marker before HTTP. The returned mode is dispatch once, then resolve only. A command binds operationId/stage/dispatchId/user/authorization/resource/bindingEpoch/nativeAccountId/namespace/frozen payload digest. Lease token and fence prevent stale completion but are not substitutes for remote idempotency.

applySupplyJobOutcome requires a typed stage fact plus registry evidence kind native_ + stage, subject operationId, target commandDigest, exact environment/instance/epoch and exact supplyProofPayload. Bare confirmed or verified booleans are not proof.

Additional evidence is purpose-specific:

- Exchange: supply_entitlement, subject authorizationId, command digest; provider signature or independent reconciliation; exact user/native session/economic identity and valid/eligible facts.
- Policy: supply_policy_enforcement, subject resource, command digest; exact user/account/epoch/policy/access profile/groups/concurrency.
- Stop: supply_stop_drain, subject resource, command digest; exact user/account/epoch/dispatch and completed drain/cache deadlines. A native schedulable=false GET alone is insufficient.
- Enable: supply_activation_propagation, subject resource, command digest; exact mapping/dispatch and completed cache propagation.
- Credential destruction and official grant revoke have separate stage proof shapes. Stop proof can never be reused as either.

The companion worker owner implemented the network adapter in [the supply executor](<../../apps/worker/src/supply-executor.ts>), outside this agent's edit scope. Root must complete full API/governance/catalog/contract composition and its integration regressions; no runtime claim is made merely because this source exists.

## External authorization / unresolved deployment checklist

1. Independently approved commercial pooling/API sale/revenue share rights, official OAuth client/scope/callback and binding product/region qualification.
2. Upstream privacy/account-history/file/thread isolation and included-vs-paid hard boundary evidence.
3. Native ungrouped/quarantine all-route reachability negatives, related consumer/old-Key official-only migration, fallback/sticky/cache cases and concurrency controls.
4. Durable encryption key lifecycle, local secret expiry, worker crash/restart/multi-process claim tests on the chosen persistence backend.
5. Verified scheduling cache propagation/drain bound and source-authoritative entitlement/capacity facts; no request-now fake timestamps.
6. Official upstream revocation or a documented user official-account action plus operational case, and a verified account/credential destruction capability before claiming destruction.
7. Independent debit receipt and complete logical-request/attempt coverage for real supplier income; usage alone stays held and never posts cash.
