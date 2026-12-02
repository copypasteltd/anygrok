# Five branches and directory conventions in one repository

[简体中文](<branch-layout.md>) · [Guide index](<README.en.md>) · [Project overview](<../../README.en.md>)

## Branches are not five independent products

The single target is **copypasteltd/anygrok**, using git@github.com:copypasteltd/anygrok.git. main is canonical integration. docs, app, admin and plugins are focused entry points retaining the full monorepo at the same source baseline, not incompatible stripped trees or four new GitHub repositories.

| Branch | Front-door focus | Main paths | Context retained |
| --- | --- | --- | --- |
| main | Entire product, solution, quick start, boundaries and navigation | [Root README](<../../README.en.md>), complete workspace | All apps/packages, tools, deployment, tests and documentation |
| docs | Bilingual solution, guides, history, evidence and media | [Documentation](<../README.en.md>), [branch entry](<../branches/docs/README.en.md>) | Source for reproducible commands/links/evidence |
| app | Browser consumer/supplier workspace | [Console routes](<../../apps/console/src/App.tsx>), [site](<../../apps/site/package.json>), [UI](<../../packages/ui/package.json>) | API/contracts/domain/db; not a native App installer |
| admin | Separate Ops audience/origin and governance | [Ops pages](<../../apps/console/src/ops.tsx>), [Ops identity](<../../apps/console/src/ops-identity.tsx>), [Ops build](<../../apps/console/vite.config.ts>) | Same console and current backend permission; not a separate default-admin system |
| plugins | Server integration SDKs and contracts | [Sub2API adapter](<../../packages/sub2api-adapter/src/index.ts>), [payment adapters](<../../packages/payment-adapters/src/connector.ts>), [contracts](<../../packages/contracts/package.json>) | Worker/API/db and independent evidence boundaries; no browser-extension UI |

Root README.md/README.en.md can emphasize each branch's audience. Branch source entries live at docs/branches/<branch>/README.md and README.en.md. Generation must rebase relative links to the **repository root** rather than copy invalid ../../ links. Documenting this workflow is not proof that remote branches have been pushed; actual Git results establish publication state.

## Worktree model

The main work area is the current anygrok checkout. Sibling anygrok-worktrees contains docs/app/admin/plugins worktrees. Absolute host paths are local operational choices, not portable product configuration. From the main checkout, inspect existing branches first:

~~~sh
git status --short
git branch --all
git worktree list

# Only if absent and the worktree plan is authorized
git worktree add -b docs ../anygrok-worktrees/docs main
git worktree add -b app ../anygrok-worktrees/app main
git worktree add -b admin ../anygrok-worktrees/admin main
git worktree add -b plugins ../anygrok-worktrees/plugins main
~~~

Each worktree retains the complete tree and separate index/checkout. Its .git pointer links the shared object store; it is not an independently initialized repository. One branch cannot be checked out in two worktrees simultaneously. Do not copy .git, delete directories or force checkout over uncommitted edits to bypass occupancy.

## Integration and synchronization

1. Review source against requirements on main, pin the commit and applicable evidence. Unresolved/held/target-NOT_RUN does not become complete.
2. Integrate shared domain/contracts/db/API changes into main first. Review focused-branch changes back into main to avoid divergent wire/database protocols.
3. Inspect cleanliness, uncommitted work and branch identity before fetching/merging reviewed main in each worktree. Fast-forward when possible. A branch with a dedicated root-README commit is already divergent: do not promise perpetual --ff-only. Review a normal merge/root conflict or explicitly authorize regenerating the entry commit.
4. Restore/regenerate both focused root READMEs while preserving the complete workspace. Check relative links, audience, commands, media labels and current evidence scope.
5. Run authorized applicable checks and review the final diff. Commit scoped files only, excluding secrets, runtime, node_modules, dist, tool cache, temporary browser profiles, old archives and others' unfinished edits.
6. Ordinary-push only branches authorized by the user. No force push or automatic default-branch/protection changes. Push is neither tag/release nor production deployment. Investigate remote conflicts instead of overwriting.

This guide registers no scheduled synchronization and does not automatically write host instructions outside the workspace. Later commits/pushes follow the current request and authority.

## Paths and naming

- apps/ holds executable applications; packages/ holds shared libraries. Do not duplicate App business source into Admin or invent a browser manifest under plugins.
- docs/guides/ is the current reader-oriented bilingual layer. requirements/technical/development/review/remediation preserve provenance/time scope; docs/releases/ records changes and historical release material.
- Chinese uses .md; full English uses .en.md. Language switches/body links resolve from the **current file's directory**, preserving case and real names.
- Project docs use relative GitHub paths; explicit GitHub tree URLs may navigate remote branches. Do not embed maintainer machine paths, private hosts/networks or live secrets.
- docs/media/screenshots/, docs/media/gif/ and docs/media/video/ are stable target categories. Link only real files; uncaptured targets remain plans. Identify provenance, demo/static-explainer status, commit, edits and exclusions for videos, GIFs and stills.

## Per-feature documentation closure

Align solution/usage → update both languages → update the focused branch entry → record additions/changes/limits → link actual evidence → validate relative links → commit/push within authorization.

The [changelog](<../releases/CHANGELOG.en.md>) uses an Unreleased entry for current increments. Do not invent a tag because package.version is unchanged, overwrite old archives or rewrite old reviews. Record source publication, tag/release creation, external business approval and production promotion separately.
