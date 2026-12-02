# AnyGrok repository rules

- Canonical source: main. Publication branches: docs, app, admin, plugins. Preview with node scripts/sync-publication-branches.mjs; use explicit --apply --push after verification. Never force-push or overwrite dirty worktrees. Target: git@github.com:copypasteltd/anygrok.git.
- Every requested update must maintain the relevant Chinese and English README/guide pairs and changelog. Refresh affected real screenshots, recordings, GIFs and docs/media/manifest.json. Synchronize the approved delivery and update notes to the target branches. No scheduled pushes are implied.
- Keep Sub2API unmodified and native-first: sole model-debit and execution-balance authority, no native database access and no second debit. Missing original evidence remains held; unknown operations must not be resent blindly.
- Never commit credentials, authenticated raw network archives, plaintext keys, browser profiles, runtime state, database dumps or local dependencies. Use the exact source selector and secret-content scanner before staging. Inspect staged names, sizes and hashes.
- Run relevant type checks, real ESLint, contracts and regression tests. Preserve failed-run evidence. Code, demo and synthetic proof are not real PostgreSQL, upstream, payment, legal or human acceptance.
- Do not use local Docker, WSL, containers or virtual machines. Close task-owned browser sessions and stop task-owned processes; do not touch unrelated user resources.
- Compile only into declared output directories. Do not leave generated JavaScript/declarations beside TypeScript sources.

## 中文

后续每次受用户委托的更新，必须同步维护相关中英双语文档、更新说明和受影响的截图、录屏及GIF。先验证和审查，再通过安全同步脚本更新main/docs/app/admin/plugins；不得强推、覆盖未提交修改或泄露秘密。源码推送不代表生产、商业或财务验收通过。
