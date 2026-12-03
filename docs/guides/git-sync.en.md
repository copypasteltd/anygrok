# Synchronizing publication branches and worktrees

[中文](git-sync.md)

## One repository, five complete workspaces

The single GitHub repository is **git@github.com:copypasteltd/anygrok.git**. main is the canonical full monorepo. docs, app, admin, and plugins are audience-specific publication entry points, not reduced source exports or unrelated repositories.

Every publication branch retains the complete main file tree. Only the root README.md / README.en.md pair is replaced with the pair **committed on main** under docs/branches/<branch>/. Uncommitted templates are never used. Edit source and templates on main. Independent publication-branch commits remain in ancestry, but the next generated tree still derives from main.

Git worktrees share the object database, refs, and history while keeping an independent checkout, HEAD, and index for each directory. You can open all four entry points simultaneously without copying the repository. A branch cannot be checked out in two worktrees at once.

Default sibling layout:

~~~text
copypaste/
  anygrok/                    # main: complete monorepo
  anygrok-worktrees/
    docs/                     # complete monorepo + docs landing README pair
    app/                      # complete monorepo + app landing README pair
    admin/                    # complete monorepo + admin landing README pair
    plugins/                  # complete monorepo + plugins landing README pair
~~~

## Preview, apply, publish

Run from the main repository checkout. Commit and locally verify the intended main content first. The script never stages, commits, or pulls main for you.

~~~sh
node scripts/sync-publication-branches.mjs
node scripts/sync-publication-branches.mjs --apply
node scripts/sync-publication-branches.mjs --apply --push
~~~

- Default **dry-run** validates and prints the plan without creating objects, refs, directories, worktrees, or index changes. It uses no network.
- **--apply** synchronizes locally only. The first generation has main as parent; subsequent generations retain both the existing branch tip and main as parents. Generated commits identify AnyGrok Automation / noreply@anygrok.invalid, never an invented person.
- **--apply --push** synchronizes locally and atomically pushes **exactly five full refs**, main/docs/app/admin/plugins, to origin. It never forces, follows tags, mirrors, or publishes other branches. --push without --apply is rejected.

Both origin fetch and push URLs must have exactly one value, matching the SSH address above, including after Git URL rewriting. Push requires an unchanged, clean main checkout. Unsupported atomic push, non-fast-forward updates, or transport failures leave the completed local synchronization in place: there is no sequential-push or force fallback. Inspect history and merge the correct remote history on main yourself when needed. The script does not fetch or install tools.

## Safety and history

The branch names, origin, remote URL, and sibling directory names are fixed allowlists, not arbitrary command-line inputs.

1. All README templates, common ancestry, and dedicated worktrees are validated before any write. Missing/nonregular README blobs, unrelated history, branches checked out elsewhere, occupied unowned directories, and locked/prunable worktrees are rejected.
2. Existing worktrees must have the exact dedicated path, the same Git common directory, the expected checked-out branch, and no tracked, untracked, or ignored changes. Sparse checkout and hidden index flags are rejected as well. Commit, stash, or clean your own changes; the script never discards dirty worktrees.
3. A temporary GIT_INDEX_FILE receives read-tree main, two README blob replacements, write-tree, and commit-tree. The canonical checkout and index are not used for generation.
4. An update-ref compare-and-swap transaction moves publication refs while verifying main has not changed. Existing branch tips remain parents; no orphaning, history rewrite, or force replacement occurs. The same already-synchronized main is idempotent.
5. Only explicit --apply can reset --hard, and only in an owned, exact-path dedicated worktree proven clean. Its old checkout/index and newly appearing files are checked again before resetting. Do not edit or concurrently synchronize these dedicated worktrees during application.
6. Push uses existing native Windows OpenSSH (Windows system installation first, Git for Windows second), with BatchMode=yes and StrictHostKeyChecking=yes. Configure your existing SSH key/agent and known_hosts yourself. The script never generates, reads, or logs keys, weakens host verification, or prompts for a password. Maintainers must safely verify a new host beforehand.

Object creation and ref updates are separate phases. A rejected CAS may leave unreachable objects; worktree creation/reset or push may fail after local refs have advanced. Inspect git status, git log --graph --all, and git worktree list before recovery. Do not “repair” by deleting work or forcing a push. Preview and reapply only after confirming all dedicated directories remain clean.

## Bounded deadlines and completion evidence

Metadata commands retain a60-second bound; worktree/reset/read-tree/push receive a finite10-minute budget for measured Windows checkout costs. A timeout does not establish that child work or partial effects disappeared. Inspect processes, refs and checkout state before lock cleanup or any retry. The2026-12-03 initial delivery verified all five GitHub refs and four clean local worktrees: [publication receipt](<../releases/publication.en.md>).

## Local regression tests only

~~~sh
node --test scripts/tests/publication-branches.test.mjs
~~~

Tests create temporary local Git repositories only: no GitHub, SSH, or current-project ref mutations. They cover effect-free dry-run, two-generation history/full-tree parity, idempotence, missing templates, dirty worktrees, unrelated history, unexpected remotes, push prerequisites, exact atomic/no-force arguments, and unowned-directory protection.
