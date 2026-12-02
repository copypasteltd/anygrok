# AnyGrok · Documentation and solution branch

[简体中文](<README.md>) · [Platform overview](<../../../README.en.md>) · [Documentation](<../../README.en.md>) · [Usage](<../../guides/usage.en.md>)

This branch serves readers exploring the solution, operating logic, integration, privilege separation and acceptance evidence. **It retains the full monorepo**, not an unbuildable documentation-only copy. main is canonical source integration; this branch's front door emphasizes readable documentation.

## From solution to usage

| Topic | Entry |
| --- | --- |
| Current solution | [Architecture/data flow/Key and financial lifecycles](<../../guides/architecture.en.md>) |
| Product exploration | [Node24/pnpm10.34.9, local demo and App/Ops/API flows](<../../guides/usage.en.md>) |
| Formal integration | [Scoped credentials, X/OIDC/WebAuthn, independent source and PG gates](<../../guides/deployment.en.md>) |
| Branch maintenance | [main/docs/app/admin/plugins and worktrees](<../../guides/branch-layout.en.md>) |
| Detailed history | [Requirements](<../../requirements/00-scope-and-decisions.md>), [technical manual](<../../technical/README.md>), [implementation](<../../development/README.md>) |
| Changes/exclusions | [Changelog](<../../releases/CHANGELOG.en.md>), [current ledger](<../../remediation/current-progress.json>) |

~~~mermaid
flowchart LR
  Scope[Scope / requirements] --> Guide[Current bilingual guides]
  Source[Actual source / contracts] --> Guide
  Guide --> Demo[Explicit local demo]
  Evidence[Versioned independent evidence] --> Review[Review and human approval]
  Demo --> Media[Real screenshots / GIFs / video and provenance]
  Media --> Guide
  Review --> Gate[Target acceptance and release gates]
~~~

## Invariant boundaries

- The user App is Web, not a native installer. Admin is the same console's separate Ops audience/origin/dist-ops.
- Plugins means server-side Sub2API/payment adapter SDKs, not an existing browser-extension UI.
- Unmodified Sub2API alone debits model execution. Platform access is HTTP-only with no kernel DB or second debit.
- Original receipts, secret delivery, rotation, refund stop/drain/subtract and bonus/subsidy have independent lifecycles/evidence. Source mechanisms do not certify real providers/native/database acceptance.
- Production remains HOLD. Commercial/privacy/OAuth/financial/release approvals are separate. Test signatures, approved=true and demo identities grant none.

## Local exploration commands

~~~sh
node scripts/bootstrap.mjs --check
node scripts/verify-lock.mjs
node scripts/pnpm.mjs dev
~~~

Run at repository root under native Node24; the wrapper validates exact pnpm10.34.9. dev explicitly launches simulated API and three Web entries, not real upstream/payment connections. Fresh-machine downloads/install need separate permission; see [full usage](<../../guides/usage.en.md>). No local Docker/WSL/containers/VMs. This document starts no services.

## Screenshots, GIFs, video and evidence

Actual media is captured and hash-inventoried: [provenance and manifest](<../../media/README.en.md>), [redacted responses](<../../media/responses/README.en.md>). MP4 files are actual interaction recordings; GIFs are actual screenshot sequences. All use the local synthetic environment, not real upstream, payment or PostgreSQL acceptance.

![Actual APP preview](<../../media/gif/app-flow.gif>)

![Actual Admin interface](<../../media/screenshots/admin-overview.png>)

[APP recording](<../../media/video/app-flow.mp4>) · [Admin recording](<../../media/video/admin-flow.mp4>) · [Integration recording](<../../media/video/integrations-flow.mp4>) · [Verification](<../../releases/verification.en.md>)

## Every update

Maintain both complete languages, actual source commands/links, current limits, real media and [changelog](<../../releases/CHANGELOG.en.md>). Preserve old requirements/failure reports and append new facts. Git push publishes source, not production deployment. Regenerate focused root READMEs from this entry with rebased links; synchronize without force-push or scheduled jobs. No project license is declared at root: do not invent MIT/Apache permission; upstream/dependency/CVE/legal reviews remain separate.
