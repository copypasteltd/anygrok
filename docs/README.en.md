# AnyGrok documentation

[简体中文](<README.md>) · [Project overview](<../README.en.md>) · [Guides](<guides/README.en.md>) · [Changelog](<releases/CHANGELOG.en.md>)

This documentation separates **current source behavior**, **historical design decisions**, and **what a particular validation actually exercised**. A design is not implemented behavior, synthetic tests are not production acceptance, and commit/push are not release approval.

## Choose a reading path

| Goal | Start here | Continue with |
| --- | --- | --- |
| Explore the product | [Usage](<guides/usage.en.md>) | [Source map](<development/source-map.md>) |
| Understand the solution | [Architecture and lifecycles](<guides/architecture.en.md>) | [Original proposal](<01-product-and-architecture.md>), [scope decisions](<requirements/00-scope-and-decisions.md>) |
| Prepare deployment | [Deployment and isolation](<guides/deployment.en.md>) | [Runtime contract](<remediation/v05-runbook.md>), [upgrades and recovery](<development/deployment-and-upgrade.md>) |
| Locate code or branches | [Branch/directory conventions](<guides/branch-layout.en.md>) | [Implementation map](<development/source-map.md>), [technical manual](<technical/README.md>) |
| Assess readiness | [Evidence rules](<guides/deployment.en.md#acceptance-evidence-does-not-replace-approval>) | [Current ledger](<remediation/current-progress.json>), [later implementation batches](<remediation/continue-2026-12-03/batch-01.md>) |

## Current boundaries

- The user App is a Web application. Admin is the same console's separate Ops audience, origin and build. Plugins refers to server-side HTTP adapters and connector SDKs, not an existing browser-extension UI.
- Native-first: unmodified Sub2API is the sole authority for model debit and execution balance. AnyGrok neither forks the kernel, accesses its database nor performs a second model debit.
- Later source notes cover [Key creation](<remediation/continue-2026-12-03/batch02-key-caller.md>), [one-time delivery](<remediation/continue-2026-12-03/batch02-key-delivery.md>), [rotation](<remediation/continue-2026-12-03/batch03-rotation.md>), [refund control](<remediation/continue-2026-12-03/batch03-refund.md>) and [bonus/subsidy](<remediation/continue-2026-12-03/batch03-bonus.md>). A historical “not implemented” statement is scoped to its timestamp/commit; later implementation does not erase earlier failures or imply complete acceptance.
- Real PG/Redis, independent source services, native behavior, OAuth/IdP/hardware factors, named payment/bank providers, Linux/TLS, backup/restore and commercial release need matching target evidence. Production remains HOLD. Explicit gaps such as the bonus native sender are not completed by configuration alone.
- Reports cover their own runners and scopes. Do not add counts across batches, repeated fixture cases and Node/Vitest/browser runners. This documentation update does not re-run historical totals.

## Documentation layout

| Area | Purpose |
| --- | --- |
| [guides](<guides/README.en.md>) | Current bilingual product, architecture, usage, deployment and branch guides |
| [requirements](<requirements/00-scope-and-decisions.md>) | v0.2 baseline, FR/IR/AC/TC traceability and pending decisions |
| [technical](<technical/README.md>) | v0.3 detailed design and native audits; retain version/source limits |
| [development](<development/README.md>) | Modules, contracts, implementation and runtime notes |
| [review](<review/2026-12-02/review-delivery.md>) / [remediation](<remediation/final-status.md>) | Historical reviews, fixes, refutations, later batches and machine-readable evidence |
| [releases](<releases/CHANGELOG.en.md>) | Changes; archived packages retain historical identity and need not contain later worktree changes |
| [Editable atlas](<diagrams/drawio/README.md>) / [interactive diagrams](<diagrams/archify/README.md>) | Design views, not production-deployment proof |

The existing detailed requirements and technical history are primarily Chinese. The English guides explain current operating boundaries; they do not imply that every historical source document has been translated.

## Historical baseline and visual material

The [Chinese index](<README.md>) preserves the original v0.2 navigation and its historical draft qualifications. Entry points include the [offline requirements workbook](<index.html>), [technical workbook](<technical/index.html>), [requirements traceability](<requirements/07-traceability.md>), [editable draw.io atlas](<diagrams/drawio/anygrok-logic-atlas.drawio>), [roadmap assumptions](<roadmap/roadmap.md>) and [documentation validation](<qa/documentation-validation.md>).

The roadmap is a dependency scenario, not a staffing, delivery-date or launch commitment. A calendar file is only an importable artifact; it does not register reminders or scheduled jobs. Original scope/financial decisions and external permissions remain separately reviewable.

## Media and maintenance

Use the stable screenshot/GIF/video targets listed in the project overview. Link assets only after actual files are committed, recording demo/static-explainer status, commit, capture/editing method, coverage and redaction. Do not label architecture animation as nonexistent browser-plugin UI or substitute generated UI for observed software.

Update paired .md / .en.md files, [changelog](<releases/CHANGELOG.en.md>) and relative links with code changes. Preserve requirement/review history and append new facts with precise evidence instead of rewriting it as “never failed.” Feature commits, Git pushes and production releases are separately authorized; do not create automatic schedules.
