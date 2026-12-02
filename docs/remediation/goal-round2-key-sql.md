# Goal round 2 — Key pending binding / immutable policy SQL

## Scope and status

This is a **source-reviewed migration artifact with static/fake-transaction tests**, not a PostgreSQL migration execution result. No PostgreSQL connection, real native write, install, Docker, WSL, virtualization, full-repository build, or production browser operation was used.

Owned changes:

- [Migration 013](<../../packages/db/prisma/migrations/202612020013_native_key_pending_binding/migration.sql>) — schema, restricted Key helper, immutable snapshots, bounded historical function upgrade.
- [Static SQL and fake transaction tests](<../../packages/db/tests/native-key-pending-sql.test.ts>) — the test names explicitly distinguish source contracts from SQL execution.
- [Normalized schema](<../../packages/db/src/normalized-schema.ts>) — **only** the api_key_refs row type and its normalizedColumns entry.

Domain transitions, root mapper, source validation, runtime adapter, indexes/exports and the other 65 CASE branches are root-owned. The historical [migration 007](<../../packages/db/prisma/migrations/202612020007_prepared_normalized_units/migration.sql>) was read, not edited.

## Agreed minimal schema

No new snapshot table or policy-version counter column. api_key_refs gains four columns:

| Column | Storage | Legacy meaning |
| --- | --- | --- |
| operation_id | nullable UUID, deferred native_operations FK | NULL = original operation not reconstructed |
| revision | bigint NOT NULL DEFAULT 0 | 0 = unknown migration baseline, **not** an observed native revision |
| policy_evidence_ref | nullable text | NULL = no reconstructed independent policy authority |
| binding_evidence_ref | nullable text | NULL = no reconstructed independent native binding authority |

external_key_id, prefix and native_group_ref are nullable together only for creating/result_unknown. A new pending create stores three real NULLs, never empty strings or marker native IDs. New bound writes require all three values. Native IDs use positive canonical signed-64-bit-range decimal strings, keeping IDs above JavaScript's safe integer limit lossless.

New shape/value CHECK constraints are **NOT VALID** deliberately: no legacy row is rewritten or falsely attested. They constrain new writes but do not establish that historical rows already satisfy the new invariants. Legacy exact no-op replays remain legal; provenance-free mutations fail closed rather than inventing an approval. Existing rows require separately authorized reconciliation before constraint validation.

The original native_operations kind check is replaced with the complete original enumeration plus update_key/revoke_key; neither operation is mislabeled create_key.

## Policy history is data, not manual approval

Each operation retains a policy_versions row of kind native_key_policy_snapshot:

- id = stableUuid('native-key-policy-snapshot/v1', operationId).
- scope_key = native-key/<key-ref UUID>.
- version = integer intent.key_revision, subject to the existing positive integer bound.
- payload contains exactly key_ref_id, operation_id, key_revision (decimal string), expected_policy, expected_group, policy_evidence_id and policy_digest.
- status=draft, approved_by=NULL, approved_at=NULL, valid_to=NULL. A trigger rejects **all** later UPDATE/DELETE, including a draft-to-approved change.
- Independent native_key_policy registry evidence is the authority; a derived draft snapshot is not evidence of human approval. Current snapshot linkage and the immutable historical row are distinct.

The snapshot trigger verifies the same SHA-256/NUL/stable-UUID projection as application code without installing a database extension. The prepared helper additionally checks the complete snapshot payload against the original operation intent and separately registered policy proof.

## Prepared-unit-only mutation

The only intended runtime route remains apply_prepared_unit_root. Its api_key_refs branch delegates to apply_prepared_key_row(unitId, row, sourceEvidenceIds).

The helper is **SECURITY INVOKER**, has no PUBLIC/runtime/verifier EXECUTE grant, and does not register evidence, create prepared units, perform HTTP, or update native_operations itself. Runtime table DML is revoked. The Key identity trigger authorizes only the exact owner OID of the fixed prepared-root function, rather than using pg_has_role membership (which can conflate superusers with runtime). Database-owner direct access remains trusted DBA authority, not runtime capability. Root owns the separate dispatch-trigger owner fix following migration 013.

For a real mutation the helper checks:

1. DB-persisted, unexpired prepared unit; exact current-unit Key row and per-row sourceEvidenceIds; single table/id occurrence; source IDs included in the unit.
2. Registered evidence expiry, environment, revocation records, native verifier method, source raw digest, exact operation/intent target, native namespace and full readback coverage.
3. Immutable owner consumer/mapping/created/secret identity and write-once native key ID. Cross-consumer reverse bindings in one native namespace are serialized with a transaction advisory lock and rejected on collision.
4. Original native operation already in the DB for any binding; matching operation row in the current unit; original immutable intent and operation stage/revision CAS. An applied operation inserted together with an invented first binding is rejected.
5. Exact native owner, key, prefix, group, original command digest, dispatch ID and observation window; full source-pages sequence; current policy snapshot linkage and policy authority.
6. Strict Key revision increments and state/operation CAS at UPDATE. A revoked row permits only an exact no-op, never revival or rebinding.

### Authority states

- **Pending create:** revision 1, creating, three native NULLs, policy evidence, current create operation in submitting/may_have_sent. No binding evidence is claimed.
- **Conservative hold:** only state, operation controller and revision may change. All binding and current-policy facts remain unchanged. It does not promote authority.
- **Mapping-only:** independent native_key_mapping evidence may establish the first identity only while operation and Key remain result_unknown/may_have_sent. It cannot mark active/disabled/revoked. The special creating-to-mapping transition reflects the domain's two actual Key bumps; other transitions remain fenced.
- **Verified apply:** native_key_readback is required and the original operation's current-unit row must become applied/verified. Active/disabled/revoked are selected from that exact result. Update/revoke apply requires the new original operation, intent revision and frozen snapshot. A mapping-only identity can be promoted only for its same original operation/readback and same native identity.

The root function processes an explicit fixed table order in [migration 007](<../../packages/db/prisma/migrations/202612020007_prepared_normalized_units/migration.sql#L24-L26>): instance/policy/user/consumer/mapping precede Key. Therefore the helper intentionally uses strict DB reads for those dependencies. Native operations follow Key, so only that later row is selected from the exact authorized current-unit change; its before-state/CAS still comes from the DB. Alphabetical unit JSON ordering is not SQL execution order.

## Historical upgrade approach

Migration 013 does not rewrite prior migration files, rename/wrap the root function, accept caller SQL, or duplicate 66 CASE branches. Its migration-only DO block:

1. Resolves the fixed fully qualified root regprocedure and verifies SECURITY DEFINER / PL/pgSQL identity.
2. Obtains its catalog definition.
3. Requires exactly one complete **literal known old Key branch**, exactly one adjacent supply_authorization_sessions marker, and zero existing Key delegates.
4. Replaces that one exact branch with a fixed literal helper call, verifies reversible replacement and exactly one delegate, then executes only that trusted catalog-derived DDL.

Any differing/deployed custom branch fails the migration transaction with NATIVE_KEY_ROOT_BRANCH_UPGRADE_MISMATCH for DBA review. This is intentionally narrower than a best-effort patcher. The static test proves replacement over the checked-in old definition, not that pg_get_functiondef formatting/permissions on a live deployment were exercised.

## Actual local validation

All commands used the existing bundled Node executable; no package installation.

1. Initial new-test invocation: **exit 1**, test collection failed with an unterminated string caused by test-generation escaping. Corrected the new test, did not treat the failure as success.
2. Corrected first scoped test invocation: **exit 0**, 9/9 tests.
3. Added fixed-order source test: **exit 0**, 10/10 tests.
4. Final owner-guard/scoped invocation (2026-12-02 20:46:36 Asia/Taipei): **exit 0**, **11/11 tests**, one worker, 10.20 s wall time.

~~~text
node node_modules/vitest/vitest.mjs run packages/db/tests/native-key-pending-sql.test.ts --maxWorkers=1 --minWorkers=1
~~~

5. Scoped no-emit TypeScript check: **exit 0**, no stdout/stderr. This includes the new test and schema and their imported dependency types; it is not a full-repository build.

~~~text
node node_modules/typescript/bin/tsc --noEmit --incremental false --target ES2023 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --skipLibCheck packages/db/src/normalized-schema.ts packages/db/tests/native-key-pending-sql.test.ts
~~~

Tests cover source-clause removal mutations, immutable draft shape/stable ID projection, exact historical branch replacement and malformed predecessor refusals, fixed dependency order, authority phase separation, exact-owner source guards, normalized NULL/string typing, permission source checks, and the existing runtime adapter through an injected fake transaction. Fake transactions prove parameterized call routing and missing/substituted unit refusal only; they do **not** emulate PostgreSQL constraints, roles or PL/pgSQL execution.

## Explicit limitations / next verification

- **PostgreSQL migration application, parser/type resolution, trigger/role semantics, constraint enforcement, concurrency/advisory-lock behavior, rollback and historical upgrade: NOT RUN.** No real DB was available/authorized in this round.
- Global prepared-unit evidence expiry still applies. A historical proof retained in a hold may expire and conservatively stop progress; this round does not relax that global policy or fabricate fresh evidence.
- Historical provenance and malformed rows are not repaired automatically. NOT VALID checks require an explicit reviewed backfill/validation plan.
- Runtime-only native readback/name/plan integrity is also checked by the root-owned verifier/domain. These static SQL tests are not a native API or end-to-end success claim.
- Database prepared-root ownership must remain separate from runtime credentials; changing that owner to runtime defeats the separation by deployment configuration. Root dispatch-guard changes require their own scoped checks.

The correct result label is **static SQL contract + scoped TypeScript PASS; real PostgreSQL migration NOT_RUN**, not migration PASS or production-ready.
