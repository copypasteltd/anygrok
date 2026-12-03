# Immutable source candidates and clean reconstruction

[简体中文](<source-reconstruction.md>) · [Deployment](<deployment.en.md>) · [Verification](<../releases/verification.en.md>)

## Two distinct evidence layers

ZIP CRC, exact members, SHA-256 and an AST declaration inventory are static checks, not dependency installation, executed tests or deployability. Packaging checks archive data externally before running the archived verifier in a system temporary directory. Only this static stage receives an explicit external TypeScript5.9.3 parser, whose provenance is reported. It is not a sandbox for arbitrary untrusted archives.

An actual clean reconstruction uses new extraction, dependency-store and installation directories. It begins without node_modules, tool caches, dist or generated clients. An environment allowlist excludes database/native/payment/session variables, NODE_PATH and NODE_OPTIONS. User package configuration, home and temporary paths are replaced with isolated locations. Proxy settings may be inherited solely for official dependency downloads; their values are not printed.

## Package a fixed commit

Validate and commit the canonical main checkout first. Its worktree must be clean and tracked files must equal the exact source selection. Candidate labels permit lowercase letters, digits and hyphens only; the source commit is a complete40-character hash.

~~~sh
node scripts/package-source.mjs --candidate candidate-20261203 --source-commit FULL_COMMIT_SHA
~~~

PYTHON_EXECUTABLE may select an existing native Python3. Output is AnyGrok-source-vVERSION-LABEL.zip with same-stem .manifest.json and .validation.json files. All three destinations are immutable: duplicate labels fail instead of replacing old bytes. The legacy no-label command also refuses an existing version ZIP. Named candidates do not modify legacy package-validation.json/source-manifest.json pointers.

Runtime state, credentials, .tools, node_modules, generated artifacts and old archives are excluded. Text secret scanning is distinct from binary hash inventory. The generator rechecks commit identity before/after source collection and verifies every member against its frozen hash.

## Explicit independent reconstruction

Use operator-selected absolute paths. Only opt into the final flag when downloading dependencies is authorized. Do not write a report over an original archive.

~~~sh
node scripts/clean-rebuild.mjs --archive ABSOLUTE_ZIP --validation ABSOLUTE_VALIDATION_JSON --python ABSOLUTE_PYTHON --report ABSOLUTE_REPORT_JSON --install-dependencies
~~~

Pipeline: external exact extraction → official pinned pnpm10.34.9 byte/SRI verification → independent frozen-lockfile/ignore-scripts dependency installation → lock validation → extracted-source verifier → TypeScript service builds → site/APP/Admin builds → source smoke → compiled smoke with production exports → frontend bundle boundary checks → archive regressions. Dependency installation does not run arbitrary postinstall scripts. No business/native database or HTTP listener is used. Each bounded step records its exit, duration and log hashes; the first failure stops execution and retains the directory.

Reconstruction success does not imply all tests, platforms or real databases are accepted. Prisma generation, migrations and real roles/concurrency require explicit additional steps, not inference from memory smoke. No local Docker, WSL, containers or virtual machines are used.

## Regression commands

~~~sh
node --test --test-concurrency=1 scripts/tests/packaging.test.mjs scripts/tests/clean-rebuild.test.mjs
~~~

Executed result: [candidate-20261203-bca938d evidence](<../remediation/source-candidate-2026-12-03/README.en.md>), all13 steps exited0. Failed attempts and unchanged-old-byte proof remain separate.

Actual candidate hashes, source commit, unchanged-old-archive proof and reconstruction results are recorded separately after execution, never prefilled as PASS. Maintain both guide languages, changelog and publication branches in subsequent requested updates.
