# Actual PostgreSQL onboarding, scan and weekly lifecycle acceptance

[简体中文](<README.md>) · [Status](<status.json>) · [Final run](<run-10/status.json>) · [Business checks](<run-10/acceptance.json>) · [Native PG guide](<../../guides/postgres-native-acceptance.en.md>)

On2026-12-03,native Windows PostgreSQL17.12 executed23migrations and26business checks successfully. Three new checks contain5onboarding,5scan and11weekly substeps. These21substeps are inside26checks,not47independent checks. After native engine restart,fresh connections verify ready/unknown-hold onboarding,scan checkpoint and closed weekly state. Native pg_dump/pg_restore still exercises the synthetic counter database only,not all three business databases or production backup.

## Actual execution and synthetic data

All connections target new task-owned native PG17business databases. Runtime,verifier and read-only source use distinct real logins. An administrator provisions complete synthetic before-state only at fixture initialization. Business calls use formal PostgresStore.open,prepared units,independent current DB snapshots and original registry replay. Initial approvals,staff/user sessions,step-ups and original test Ed25519signatures are synthetic prerequisites,not real identity/human/commercial approval. No Sub2API database,native HTTP write or real payment is contacted.

| Lifecycle | Actual exercised path | Excluded scope |
| --- | --- | --- |
| Onboarding | Authenticated PlatformEngine request/current session admission→approved claim→original fixed dispatch plan→independent original receipt→atomic ready consumer/gateway mapping/native operation; second unknown consumer holds across reopen and cannot resend | Real native creation,encrypted password delivery,upstream recovery/crash/concurrent requests |
| Usage scan | Actual NativeUsageScanner page→PG checkpoint→formal reopen→next page; exact int64/decimal raw values;same-period no extra request/revision;no journal,billing mirror or debit verification | Client and independent raw-page port use bounded synthetic bytes; no live coverage,complete attempts/atomic debit or Redis/cleanup failure acceptance |
| Weekly | Actual local worker prepare→formal reopen/dedup→authenticated requestApproval/decideApproval/publication review→worker atomically publishes original settlement_publish operation→formal reopen/same-period dedup | Empty-earning batch; no nonzero earning/statement/reserve/adjustment,real payout or actual human approval |

Initial absent/revoked-source negatives substitute verifier lookup responses,exercising actual prepared-unit rejection and unchanged DB snapshots. **They do not write registry revocation rows.** A separate step actually inserts normalized_evidence_revocations,observes unavailability through the read-only original DB lookup,and rejects captured original publish replay under current revocation without changing aggregate state. Original issuance times are not renewed.

Direct SQL negatives insert intentionally invalid prepared fixtures with the verifier test identity solely to exercise guards,not application authorization. Revision rewind,reopening closed batches,coverage substitution and watermark substitution reject without batch/aggregate mutation or applied-unit rows.

## Two production SQL repairs

- [Forward008](<../../../packages/db/prisma/migrations/202612030008_prepared_scope_collision/migration.sql>): actual API-idempotency insert exposed a collision between its scope column and PLpgSQL loop variable. Rename the variable/loop references to locked_scope while preserving ordered rootKey locks,lock scope and source checks. Exact original declaration/loop mismatch rejects migration. Locks are not removed.
- [Forward009](<../../../packages/db/prisma/migrations/202612030009_settlement_review_revision/migration.sql>): real review increments batch revision,which the old immutable branch rejected. The new branch permits exactly＋1 and ready_for_review→validating→closed,requires first reviewer/final publish time,preserves reviewer and freezes period,currency,policy,watermark/coverage. Closed rewrites reject.

Earlier migrations are unchanged;no db push or Prisma-history edits. Production upgrades require DBA review of actual schema/checksums and consistent owner. Local acceptance does not perform a production upgrade.

## Source validation and preserved failures

[133related tests/7files](<related-regression.json>) passed. [Strict current-source noEmit types](<strict-source-types.json>) cover148files with zero diagnostics. [Actual ESLint](<eslint-final.json>) covers9changed files with no errors. Full tsc -b --force passed. Existing fixture defaults retain their HMAC/fixed-clock behavior; optional real-PG fixtures use current UTC/original Ed25519bytes.

| Run | Actual result/cause |
| --- | --- |
|01|Fixture review-role denial; onboarding was an incomplete empty result,retained but never counted as accepted. Later runner requires at least3executed PASS steps.|
|02|Fixture integration digest mismatch;actual idempotency scope collision;weekly prepare passed.|
|03|Initial scope fix incorrectly removed a lock variable;migration refused. Repaired by exact variable/loop rename preserving locks.|
|04|Onboarding/scan passed;weekly review exposed batch-revision immutability conflict.|
|05|All positive core paths/publication passed.|
|06|Revocation negative expected an object with revokedAt;lookup correctly hides revoked rows. Assertion corrected.|
|07|Core paths and persistent revocation passed.|
|08|Invalid-unit fixtures reused a digest;unique constraint rejected. Each fixture now has a distinct digest.|
|09|Core paths and four direct SQL negatives passed.|
|10|Final current source passed,including restart reads of three core databases and counter-database restore.|

[Cleanup](<cleanup.json>) confirms all10task instances stopped,listeners/postmaster.pid absent,no remaining owned PG process,and deleted private connection/password files. Redacted task SQL logs show errors/parameter placeholders,not dumps,secrets or local credentials. Failures remain scoped to their snapshots.

## Source delivery

The [candidate](<archive/status.json>) contains 2,811 source files from commit `c4630e6a99d901379e1c01b82f099a5aac7732c5`. The ZIP is 27,103,034 bytes. SHA-256 is `ed5eb8b88ff9f8d009ff520d1c5724863b2d92c684833f0c3904c46f165594d9`.

All [13 reconstruction steps](<archive/clean-rebuild.json>) passed in a clean directory. They cover a frozen install, the service and web builds, in-memory smoke checks and archive tests. [Run 10](<run-10/status.json>) records PostgreSQL separately. The [manifest](<archive/archive-manifest.json>) and [archive verification](<archive/archive-validation.json>) list 1,910 static test declarations. Execution counts come from the test reports. [25 previous artifacts](<archive/preservation.json>) retained their original hashes. Later evidence commits leave the archive unchanged.

## Remaining work

Nonzero weekly/reserve/adjustment/refund paths,Key create/delivery PG transitions,supply-refresh-specific PG,real upstream/IdP/payment/treasury/human approval,production TLS/Linux/HA,power-loss recovery and encrypted offsite backup remain separate acceptance. All65packages are not complete;production remains HOLD. No UI/browser flow changed this round;existing media is not relabeled as PG execution proof.
