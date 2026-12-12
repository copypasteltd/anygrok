# Native Windows PostgreSQL business-database acceptance

[简体中文](<postgres-native-acceptance.md>) · [Deployment](<deployment.en.md>) · [Executed evidence](<../remediation/postgres-native-2026-12-03/README.en.md>)

## Verified scope

A real PostgreSQL17.12 engine from the official EDB portable archive ran locally without Docker,WSL,containers or VMs. Every attempt used new temporary data,random SCRAM passwords and a loopback-only random port. No Windows service,existing database or Sub2API database was used. Production storage,remote TLS,Linux hosts,real identity/payment/upstream effects remain separate acceptance work.

Actual PG coverage includes21migrations and23business checks with nested bonus steps: distinct login roles,financial DML/DDL denial,BYPASSRLS rejection,exact numeric/nonfinite validation,unique/FK constraints,row locks,rollback,20cross-connection writes,production CAS conflict without callback replay,prepared-unit atomicity,original Ed25519 receipts,bonus reserve/apply,duplicate/revoked-source rejection,formal store reopen after posting,and aggregate journal tamper denial. Engine restart and native pg_dump/pg_restore also ran. Nested steps are not added to23as separate unique checks.

An administrator seeds complete synthetic prerequisites in the disposable database; application changes use actual low-privilege runtime,independent verifier and read-only source logins. Test signatures are not real budget/commercial approval,and a synthetic HTTP acknowledgement is not a real upstream operation.

## Native tools

Operators may select an independently verified native PG17installation. This run used the [official EDB listing](https://www.enterprisedb.com/download-postgresql-binaries) and its [Windows17.12launcher](https://sbp.enterprisedb.com/getfile.jsp?fileid=1260728),redirecting to the official get.enterprisedb.com archive.

[Published SHA-256](https://get.enterprisedb.com/postgresql/postgresql-17.12-2-windows-x64-binaries.zip.sha256):

~~~text
520c8c6f19abb3b31fa83ec5e486e2f769eedd7593d94e60a7cda8a5bfb4df91
~~~

The ZIP had386,262,342bytes. Its computed digest matched before extraction/execution. Only pgsql/bin,lib,share were extracted; binaries/dependencies are excluded from source archives. This establishes equality with the published official HTTPS digest,not separate Authenticode signature verification. Stop on changed/missing metadata; do not guess a mirror or switch major versions.

Install the project’s frozen dependencies and explicitly generate the pinned Prisma6.19.3client; generation is not migration:

~~~sh
node scripts/pnpm.mjs db:generate
~~~

Output is packages/db/generated/client,never JS beside TypeScript sources.

## Explicit execution

~~~sh
node scripts/native-postgres-acceptance.mjs --bin D:/operator/pgsql/bin --output docs/remediation/my-new-pg-run --run
~~~

--bin must be an operator-selected absolute directory containing postgres,pg_ctl,initdb,psql,pg_dump,pg_restore. --output must be a new directory inside the checkout; failures are not replaced. No --run means no startup. The runner is validated for native Windows only and accepts no existing target database URL.

Direct postgres startup under an administrative Windows token is rejected by the engine. The runner uses official pg_ctl restricted-process startup without inherited pipes that would block its parent. It creates no local account/service and retains default fsync behavior.

## Migrations and roles

The runner explicitly installs public.btree_gist in its own database,then executes SQL in directory order,never db push. A consistent migration owner preserves SECURITY DEFINER/invoker-helper ownership checks. Runtime,verifier,source,ledger and negative BYPASSRLS logins have separate random credentials. PUBLIC database CREATE/TEMP and schema CREATE are revoked. The BYPASSRLS identity exists only to verify runtime rejection.

Two historical migrations had not successfully executed in this session; syntax repairs enable pristine installation. Forward migrations006/007repair JSONB subtraction,an unused variable collision and aggregate/normalized journal identity matching. **A target with recorded old migration checksums requires DBA review of actual schema and Prisma history. Never silently rewrite migration history or mark an upgrade applied.**

Runtime cannot directly write journals/balances/original registry or call privileged helpers. Verifier cannot run application root;source cannot mutate aggregate state. Identifier conversion grants no authority and fabricates no evidence. Aggregate journal proof checks posted state,original digest,currency and every ordered line; duplicate aliases of one normalized identity reject.

## Results and cleanup

Stages retain real exits,migration hashes and redacted facts. Private paths/passwords are excluded. Finally stops the task-owned PG and verifies listener/postmaster.pid absence; private connection/password files are removed. Dumps remain private,restore into a new database and are deleted after verification. Temporary data may retain synthetic diagnostics,but no service remains running.

Final [run-17](<../remediation/postgres-native-2026-12-03/run-17/status.json>) records NATIVE_POSTGRES_ACCEPTANCE_PASS:23checks,restart and restore passed,with stopped-server/listener-absence confirmation. Earlier failures/intermediate passes remain scoped to their own snapshots. Production backup still requires independent encryption,offsite storage,key custody and target recovery drills; local dump/restore does not replace them.

## Onboarding,scan and weekly extension

Latest [core run](<../remediation/core-pg-2026-12-03/run-10/status.json>) executes23migrations/26business checks. Five onboarding,five scan and11weekly substeps belong to three new checks;do not sum them independently. Formal authenticated requests,original registry,current DB replay,prepared units and formal store reopen use actual low-privilege logins. Engine restart retains all three core databases.

Forward008preserves ordered rootKey locks while renaming the scope loop variable;009permits the original weekly review/publication steps at exactlyrevision＋1. Period,policy,currency,coverage/watermark remain immutable. Actual SQL negatives reject rewind,closed reopen and coverage/watermark substitution. Production Prisma history is never silently rewritten.

Initial identity/stepup/approval/test-signature prerequisites are synthetic. Scanner client/raw provider are synthetic. Weekly exercises an empty-earning batch,not nonzero statements,reserves,adjustments or payouts. Early missing/revoked coverage negatives inject lookup responses;separate actual revocation-table insertion makes original readonly evidence unavailable and rejects captured old publish replay. Dump/restore still covers only the synthetic counter database. See [scope/failures](<../remediation/core-pg-2026-12-03/README.en.md>).
