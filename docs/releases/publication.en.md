# GitHub source and documentation publication receipt

[简体中文](<publication.md>) · [Project overview](<../../README.en.md>) · [Changelog](<CHANGELOG.en.md>) · [Synchronization](<../guides/git-sync.en.md>)

## Actually completed

Repository: https://github.com/copypasteltd/anygrok ; SSH: git@github.com:copypasteltd/anygrok.git. An ordinary atomic push completed on2026-12-03 Asia/Taipei, without force or implicit tags. All five remote refs were checked with ls-remote. [Initial publication JSON](<publication-initial.json>) retains the original verified IDs.

| Branch | Initially verified commit | Focus |
| --- | --- | --- |
| main |372061a5ef4345c2fad1f504b404b9dc64fea1c3 |Canonical full platform |
| docs |2e595195dcfd9e2a85eece6d6e11af960c90124d |Bilingual documentation and architecture |
| app |5a4598c80703288a6755b6e91289aa8498da1a28 |User and supplier Web APP |
| admin |14d25c076282f10f064c9e6cbc36ef7254db99a8 |Independent operations audience |
| plugins |27f7f90f01e10954411d57f21953c22ea75664f9 |Server-side Sub2API/payment adapters, not a browser extension |

This is an immutable record of the first delivery; subsequent maintenance commits advance branches while preserving history. Every branch retains the buildable complete monorepo, with a focused root README pair and rebased relative links.

The main checkout remains in anygrok. Sibling anygrok-worktrees/docs,app,admin,plugins directories have separate HEAD/index/checkouts and share the Git object database. Each initial checkout contained2441 files and was verified clean. These are not four unrelated reinitialized repositories.

## Documentation and media

Paired Chinese/English product READMEs, architecture/usage/deployment/branch/sync guides, component manuals and changelogs are committed. [Media](<../media/README.en.md>) contains8 actual PNG screenshots,3 actual-screenshot-sequence GIFs,6 silent interaction recordings and5 redacted HTTP responses. The [manifest](<../media/manifest.json>) binds sizes, hashes and related source bytes. MP4 is actual browser operation; GIF is a screenshot overview. The integration page is not an unimplemented browser-extension product.

## Verification boundaries

See [verification](<verification.en.md>): service/app/admin/site builds, actual ESLint/boundary checks, local documentation links and textual secret scans ran. Core regression had2468 cases:2465 passed, one20-second HTTP timeout and2PG skips; the affected HTTP file then passed3/3 in isolation. Secret storage passed28/28. Create/delivery coverage combines48 passes before a process deadline and2 later passes, not a single50-case PASS.

The audit response-contract error observed in the browser was fixed and the restarted live demo returned200. Prior failures/incomplete attempts remain retained. Media uses isolated local synthetic identities with no real upstream, payment, bank or funds. Task-owned browser/pages/services were closed.

## Future updates

For every user-requested change, update relevant Chinese/English READMEs/guides, change notes and actual affected media. Validate and commit main, then preview and explicitly apply the [synchronization script](<../../scripts/sync-publication-branches.mjs>) with an ordinary atomic push. [AGENTS.md](<../../AGENTS.md>) preserves this convention. No unrequested scheduled push is created.

Source publication is not production deployment. Real PostgreSQL/Redis, upstream guarantees, X/OIDC/hardware factors, named payment/payout, Linux/TLS/egress, backup/restore and legal/privacy/financial approvals remain target-specific acceptance work. No root project license is declared; no MIT/Apache/commercial permission is invented.
