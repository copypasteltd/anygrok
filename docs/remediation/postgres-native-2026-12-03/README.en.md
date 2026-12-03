# Actual native PostgreSQL acceptance and repairs

[简体中文](<README.md>) · [Status](<status.json>) · [Operator guide](<../../guides/postgres-native-acceptance.en.md>) · [Final execution](<run-17/status.json>) · [23business checks](<run-17/acceptance.json>)

## Outcome and scope

On2026-12-03,native Windows x64/PostgreSQL17.12 and locked Prisma6.19.3 executed21migrations and23business checks successfully. Engine restart and native pg_dump/pg_restore passed. No Docker,WSL,container,VM or Windows service was used. Every attempt used new task data,random SCRAM credentials and127.0.0.1. No existing/native Sub2API database was contacted. Final cleanup confirms stopped engine,no listener/postmaster.pid,and deleted private connection/password files.

[Tool provenance](<verified-tool.json>) matches official EDB HTTPS listing/checksum/download:386,262,342bytes,SHA-256520c8c6f19abb3b31fa83ec5e486e2f769eedd7593d94e60a7cda8a5bfb4df91. Tools remain under local .tools and outside source delivery. No separate Authenticode verification is claimed.

## Actual execution evidence

| Check | Result | Evidence |
| --- | --- | --- |
| Pristine business migrations | 21/21,individual hashes retained | [Run](<run-17/status.json>) |
| Separate login roles | Runtime/verifier/source isolated; financial DML,DDL,privileged helpers and role escalation denied | [Checks](<run-17/acceptance.json>) |
| Numeric/FK/unique/locks/rollback | Excess precision and nonfinite values reject; actual constraints/lock timeout/rollback pass | [Checks](<run-17/acceptance.json>) |
| Concurrency/CAS | 20cross-connection increments; production CAS conflict executes each callback once; connection reopen passes | [Checks](<run-17/acceptance.json>) |
| Originals and bonus unit | 21actual test Ed25519originals; reserve/duplicate denial/apply/revocation/formal store reopen pass | [Nested steps](<run-17/acceptance.json>) |
| Aggregate tampering | Changed lines,mapped aliases and invented journals reject without commit | [Checks](<run-17/acceptance.json>) |
| Engine restart | Fresh connections retain exact committed counter/decimal | [Run](<run-17/status.json>) |
| Native dump/restore | Custom dump→new database restore→exact counter/decimal equality; private dump deleted | [Run](<run-17/status.json>) |

The23checks include bonus substeps; do not sum them. Runs13/14/15are intermediate source snapshots;run17adds formal store reopen. Administrator privileges only provision DDL/synthetic before-state. Application changes use real low-privilege runtime,independent verifier and read-only source connections. Test signatures,policies,budgets and HTTP acknowledgements are synthetic business data,not production permission or actual upstream effects.

## Concrete fixes

- Direct postgres startup rejects administrative Windows tokens. Official pg_ctl uses a restricted token; its descendant output must not inherit blocking parent pipes. Failed startup processes/listeners were confirmed stopped.
- [Migration007](<../../../packages/db/prisma/migrations/202612020007_prepared_normalized_units/migration.sql>) used the same name for a loop record and pg_constraint alias. Distinct names/qualified catalogs preserve foreign-key behavior.
- [Migration013](<../../../packages/db/prisma/migrations/202612020013_native_key_pending_binding/migration.sql>) needed CASE-expression parentheses to create its Key function on PG. Authority/binding checks remain.
- Runtime role validation now rejects BYPASSRLS after the actual negative login exposed the omission. Source/native-business identity isolation was also exercised.
- Original receipt advisory locks returned void,which Prisma could not deserialize. Text scalar returns preserve transaction locking.
- [Forward006](<../../../packages/db/prisma/migrations/202612030006_bonus_jsonb_subtraction/migration.sql>) repairs JSONB subtraction precedence and an unused source_id variable collision through exact reversible function replacement,retaining original-source/single-admission checks.
- [Forward007](<../../../packages/db/prisma/migrations/202612030007_runtime_journal_mapping/migration.sql>) unifies aggregate/normalized journal,policy and owner identity mapping. It checks posted state,original digest,currency,ordered lines and duplicate aliases. TypeScript uses the same owner mapping,including uppercase UUID/legacy opaque-owner regressions.

Two old syntax fixes enable pristine installation that had never succeeded in this session. A target with recorded old checksums requires DBA schema/Prisma-history review; migration history is never silently changed. New006/007are forward repairs.

## Source validation

[Related regression](<final-related-regression.json>):9files92/92. [Strict types](<strict-source-types.json>):126current-source closure,zero diagnostics,noEmit. [Actual ESLint](<eslint-final.json>):10changed source/test files,no errors/warnings. Full tsc -b --force exited0. Native-runner explicit-start node:test passed. Generated Prisma stays in packages/db/generated/client,never beside TS source.

## Preserved failures

[Migration probe](<migration-probes/pg-migration-probe-anygrok-pg17-AzC9o6.json>) retains the first real SQL failure. Runs01–12retain actual BYPASSRLS,Prisma void,fixture approval/namespace/clock,JSONB precedence,variable and identifier rejection evidence. Run16retains a duplicate variable in acceptance-test code. Passing runs are separate; failures were not overwritten. All instances stopped. Initial cleanup fields remain historical; later no-PID/listener confirmation is recorded in [cleanup verification](<cleanup-verification.json>).

## Remaining work

This establishes local real PG migrations and the listed role/atomic financial paths. It does not accept every Key,scan,weekly or refund transition on PG. Production deployment,remote TLS,Linux/HA,crash/power-loss recovery,actual upstream/identity/payment/treasury,commercial/privacy/financial approvals and offsite encrypted backup/key custody remain outstanding. Production stays HOLD. UI components did not change; existing screenshots/recordings are not relabeled as real PG execution proof. This round’s evidence is database execution output.

## Source candidate

Final candidate`candidate-20261203-b528c64` binds source commit`b528c6488bc182346622f79281b4e239d72fb9df`:26,738,971bytes,SHA-256`2304ceafb94ac6209503e20687a0e46232673aa106f36997b49fef6b190590e3`. [All13independent reconstruction steps passed](<archive/clean-rebuild.json>); [22older archive/evidence files remain unchanged](<archive/preservation.json>). [Source manifest](<archive/archive-manifest.json>) and [archive verification](<archive/archive-validation.json>) remain separate. The177test files/1910declarations are static inventory,not executed passes. Actual PG acceptance is separately recorded in run17; reconstruction does not restart PG. Published logs normalize private paths/newlines and scrub secret content,with original/published hashes kept separate. Later evidence commits do not rewrite the fixed ZIP.
