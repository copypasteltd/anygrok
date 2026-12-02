# AnyGrok quick guides

[简体中文](<README.md>) · [Documentation](<../README.en.md>) · [Project overview](<../../README.en.md>)

These guides start from actual source entry points for product evaluators, integration developers and operators. They are neither a new requirements draft nor a production approval.

| Guide | Questions it answers |
| --- | --- |
| [Architecture and lifecycles](<architecture.en.md>) | Why native-first? Who debits? How are original receipts, secrets, rotation, refunds and bonuses/subsidies isolated? |
| [Usage](<usage.en.md>) | How do I validate tools, run a demo, distinguish App/Admin, use the API and handle unknown effects? |
| [Deployment and security boundaries](<deployment.en.md>) | How are env/credentials scoped? What are the identity, PG-role, evidence, financial and recovery gates? |
| [Branches and directories](<branch-layout.en.md>) | How do main/docs/app/admin/plugins retain a full monorepo and use separate worktrees? |

## Five conventions

1. **App means Web; Admin means separate Ops origin; plugins means server integrations.** There is no native App installer or browser-extension UI.
2. **Unmodified Sub2API is the sole model-debit authority.** Business ledgers record cash, obligations and source mirrors, not a second execution balance.
3. **Implementation, demo, target acceptance and human approval are separate.** Every PASS needs exact scope. Synthetic success does not remove production HOLD.
4. **Unknown effects retain the original operation.** A timeout is not proof of no execution. Never replace the idempotency key or use a balance difference/desired after-image as authority.
5. **Secrets do not belong in public docs.** Examples contain variable names or invalid placeholders, not live tokens, private keys, customer data, internal addresses or authorized URLs.

## Maintenance

Update both languages with each feature, preserve source/contract links and update the [changelog](<../releases/CHANGELOG.en.md>). Evidence states version, time, command, exit code, runner/scope, fixtures and untested external dependencies. Embed media only after real files and provenance exist; distinguish static integration explainers from UI recordings. These guides do not automatically download, start, deploy or schedule anything.
