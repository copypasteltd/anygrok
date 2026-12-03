# Git 发布分支与工作树同步

[English](git-sync.en.md)

## 一个仓库，五个完整工作区

唯一 GitHub 仓库是 **git@github.com:copypasteltd/anygrok.git**。main 是完整 monorepo 的唯一规范来源；docs、app、admin、plugins 是面向不同读者的发布入口，不是裁剪后的源码仓库，也不是互不相关的独立仓库。

所有分支保留 main 的完整文件树，只把根目录 README.md / README.en.md 替换成 **main 已提交**的 docs/branches/<分支>/README.md / README.en.md。未提交的模板不会被读取。改源码与模板请回到 main；发布分支上的独立提交会保存在祖先历史中，但下一代文件树仍以 main 为准。

Git worktree 共享对象数据库、引用与历史；每个 checkout 有独立目录、HEAD 与 index。因此可以同时打开四个入口，不必复制整个 Git 仓库，也不能在多个 worktree 同时检出同一分支。

默认布局：

~~~text
copypaste/
  anygrok/                    # main，完整 monorepo
  anygrok-worktrees/
    docs/                     # docs，完整 monorepo + 文档首页
    app/                      # app，完整 monorepo + 应用首页
    admin/                    # admin，完整 monorepo + 管理端首页
    plugins/                  # plugins，完整 monorepo + 插件首页
~~~

## 预览、应用、发布

在 main 的仓库目录运行。先把应发布的 main 内容提交并完成本地验证；脚本不会替你暂存、提交或拉取 main。

~~~sh
node scripts/sync-publication-branches.mjs
node scripts/sync-publication-branches.mjs --apply
node scripts/sync-publication-branches.mjs --apply --push
~~~

- 默认 **dry-run**：只检查并打印计划，不创建对象、引用、目录或 worktree，不改 index，不联网。
- **--apply**：只进行本地同步；新分支以 main 为父提交，后续生成同时以旧分支 tip 和 main 为父提交。使用 AnyGrok Automation / noreply@anygrok.invalid，不冒用个人身份。
- **--apply --push**：本地同步后，用 origin 原子推送 main/docs/app/admin/plugins **恰好五个完整引用**。不会强推、隐式推标签、镜像推送或推其他分支。--push 单独使用会拒绝。

origin 的 fetch URL 与 push URL 都必须只有一个且精确等于上面的 SSH 地址；不接受 URL 改写后的其他目标。main 必须是当前 checkout 且干净。远端不支持原子推送、存在非快进更新或网络失败时，发布失败并保留已经完成的本地同步，不回退为逐个推送、不 force。请自行检查历史，必要时先在 main 合并正确远端历史；脚本不 fetch、不安装工具。

## 安全边界与历史

脚本固定允许 main、docs、app、admin、plugins 与 origin，不能通过参数指定任意分支、地址或目录。

1. 在任何写操作前检查所有分支模板、共同祖先与专用 worktree。缺失/非普通 README、无关历史、其他位置检出的分支、已存在的未拥有目录、锁定/失效 worktree 均拒绝。
2. 已有 worktree 必须路径精确匹配、共享同一 Git common-dir、检出正确分支，并完全干净（含 untracked/ignored）。稀疏检出与隐藏 index 标记也拒绝。脏工作树请自行提交、stash 或清理；脚本绝不自动删除它们。
3. 通过临时 GIT_INDEX_FILE 执行 read-tree main，替换两个 README blob，再 write-tree / commit-tree；不会占用 main 的 index 或 checkout。
4. 引用通过 update-ref compare-and-swap 事务更新，同时验证 main 未变化。旧分支作为父提交保留，绝不 orphan、重写或丢弃历史。已同步的同一个 main 不制造重复提交。
5. 只有显式 --apply 才可能 reset --hard，而且仅限预检证明干净、归本仓库且路径正确的专用 worktree；在 reset 前再次检查旧树/index 与新出现文件。不得与其他编辑者/同步进程同时操作这些 worktree。
6. 推送只使用已存在的原生 Windows OpenSSH（优先 Windows 系统版，其次 Git for Windows 版），BatchMode=yes、StrictHostKeyChecking=yes。已有 SSH key、agent 与 known_hosts 由你配置；脚本不生成、不读取、不打印 key，也不降低主机校验或交互索取密码。首次主机确认请由维护者自行安全完成。

对象与引用更新是不同阶段。CAS 拒绝可能留下无引用对象；worktree 创建/reset 或 push 失败也可能发生在本地引用已更新之后。错误时先检查 git status、git log --graph --all 和 git worktree list；不要用清理/强推来“修复”。已知仍干净的目录可重新运行预览再应用。

## 有界超时与完成证据

普通元数据命令限时60秒；worktree/reset/read-tree/push使用有限10分钟预算，适应本机已测的Windows文件展开。命令超时不表示其子进程或部分效果已消失；先检查进程、引用和工作目录，不能立即删除锁或重复提交。2026-12-03首轮发布已核对五个GitHub引用且四个本地worktree均干净，见[发布回执](<../releases/publication.md>)。

## 只在临时仓库运行回归测试

~~~sh
node --test scripts/tests/publication-branches.test.mjs
~~~

测试使用临时本地 Git 仓库，不访问 GitHub、不调用 SSH、不触碰当前项目的 Git 引用。覆盖 dry-run 无副作用、两代历史与完整树、幂等、缺模板、脏 worktree、无关历史、错误 remote、推送前置条件、精确无 force 原子命令及未拥有目录保护。
