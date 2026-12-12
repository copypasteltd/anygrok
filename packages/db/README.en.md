# @anygrok/db

[简体中文](<README.md>) · [Acceptance guide](<../../docs/guides/postgres-native-acceptance.en.md>) · [Actual PG evidence](<../../docs/remediation/postgres-native-2026-12-03/README.en.md>)

Independent AnyGrok business storage. No Sub2API DB connection,CDC or native-table trigger. Workspace exports default to src; production node --conditions=production selects dist.

PostgresStore uses pinned Prisma6.19.3,single-aggregate revision/CAS and restricted normalized financial roots. Runtime,independent verifier,original registry/read-only source and migration owner remain separate. Runtime lacks direct financial DML/privileged builder execution; startup rejects superuser,CREATEROLE/CREATEDB,BYPASSRLS and business-object ownership.

The previous native PG17.12 round executed21migrations and23actual role/transaction/financial checks. Original test signatures,bonus reserve/apply/duplicate/revocation denial,formal store reopen,journal tamper rejection,engine restart and pg_dump/pg_restore passed. Synthetic business data/signatures establish the technical path,not treasury approval or live native effects. Production targets/unexercised transitions remain separate acceptance.

~~~sh
node scripts/pnpm.mjs db:generate
node scripts/native-postgres-acceptance.mjs --bin D:/operator/pgsql/bin --output docs/remediation/new-pg-run --run
~~~

Prisma generation does not connect a database. generated/client is excluded from source delivery. Acceptance creates only new task-owned native Windows PG17instances,accepts no existing database URL,registers no service,and confirms shutdown/removes private connection/password files. Official download/checksum steps are in the guide; database binaries are not bundled.

Migrations use one owner and explicitly provisioned public.btree_gist in order,never db push. Early syntax fixes cover pristine installs that never succeeded; targets with recorded old checksums require DBA review of actual schema/Prisma history,never automatic history rewriting.006/007are forward SQL repairs retaining permission/source constraints.

Memory/FileStore,fake SQL and actual PG evidence are distinct. Consult [actual execution](<../../docs/remediation/postgres-native-2026-12-03/run-17/status.json>),not merely DDL presence.

Latest [core evidence](<../../docs/remediation/core-pg-2026-12-03/README.en.md>) extends to23migrations/26checks:formal onboarding,scanner and empty-earning weekly prepare/authenticated review/publication. Forward008exactly renames the lock scope variable;009permits guarded review/publish revision＋1 while freezing original fields. Positive flows,persistent revocation and revision/watermark/coverage substitution rejection passed. Actual upstream,nonzero settlement and production remain unaccepted.
