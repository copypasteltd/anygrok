import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRANCHES, README_FILES, REMOTE, buildPushArgs, publicationGitTimeout, planPublication, relocateMarkdownLinks, syncPublication } from '../sync-publication-branches.mjs';

const script = fileURLToPath(new URL('../sync-publication-branches.mjs', import.meta.url));
const silent = () => {};
function git(repo, args, input) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  const result = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', input, windowsHide: true,
    env: { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      GIT_AUTHOR_NAME: 'AnyGrok Automation', GIT_AUTHOR_EMAIL: 'noreply@anygrok.invalid',
      GIT_COMMITTER_NAME: 'AnyGrok Automation', GIT_COMMITTER_EMAIL: 'noreply@anygrok.invalid' } });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout.trimEnd();
}
function put(repo, file, text) { mkdirSync(path.dirname(path.join(repo, file)), { recursive: true }); writeFileSync(path.join(repo, file), text); }
function commit(repo, text = 'Canonical workspace') { git(repo, ['add', '.']); git(repo, ['commit', '-m', text]); return git(repo, ['rev-parse', 'HEAD']); }
function fixture(t) {
  const base = mkdtempSync(path.join(tmpdir(), 'anygrok-publication-test-'));
  const repo = path.join(base, 'anygrok'); mkdirSync(repo);
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }));
  git(repo, ['init', '-b', 'main']); git(repo, ['config', 'core.autocrlf', 'false']);
  put(repo, '.gitignore', 'ignored.tmp\n');
  put(repo, 'README.md', '# Main\n'); put(repo, 'README.en.md', '# Main English\n');
  for (const file of ['apps/app/main.txt', 'apps/admin/main.txt', 'packages/plugins/main.txt', 'workspace.txt']) put(repo, file, 'full workspace\n');
  for (const branch of BRANCHES) for (const file of README_FILES) put(repo, 'docs/branches/' + branch + '/' + file, branch + ' ' + file + '\n');
  const main = commit(repo);
  return { base, repo, main };
}
function snapshot(directory) {
  const result = {};
  function walk(current) {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) walk(file);
      else result[path.relative(directory, file)] = createHash('sha256').update(readFileSync(file)).digest('hex');
    }
  }
  walk(directory); return result;
}
function verifyTree(repo, branch) {
  const changed = git(repo, ['diff-tree', '--no-commit-id', '--name-only', '-r', 'refs/heads/main', 'refs/heads/' + branch, '--']).split(/\r?\n/).filter(Boolean).sort();
  assert.deepEqual(changed, [...README_FILES].sort());
  for (const file of README_FILES) assert.equal(git(repo, ['rev-parse', branch + ':' + file]), git(repo, ['rev-parse', 'main:docs/branches/' + branch + '/' + file]));
  assert.equal(git(repo, ['show', branch + ':apps/admin/main.txt']), 'full workspace');
  assert.equal(git(repo, ['show', '-s', '--format=%an <%ae>|%cn <%ce>', 'refs/heads/' + branch, '--']), 'AnyGrok Automation <noreply@anygrok.invalid>|AnyGrok Automation <noreply@anygrok.invalid>');
}

test('default CLI dry-run changes no refs, index, objects, files, or worktrees', (t) => {
  const { base, repo } = fixture(t); const before = snapshot(base);
  const result = spawnSync(process.execPath, [script], { cwd: repo, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /DRY-RUN/);
  assert.deepEqual(snapshot(base), before);
  assert.equal(existsSync(path.join(base, 'anygrok-worktrees')), false);
});

test('two generations preserve branch/main parents and the complete canonical tree', (t) => {
  const { repo, main } = fixture(t);
  const first = syncPublication({ repo, apply: true, log: silent });
  for (const item of first.items) {
    verifyTree(repo, item.branch);
    assert.equal(git(repo, ['show', '-s', '--format=%P', 'refs/heads/' + item.branch, '--']), main);
    assert.equal(git(item.directory, ['status', '--porcelain']), '');
  }
  // Preserve actual publication-branch history, even while replacing its noncanonical tree.
  const docs = first.items.find((item) => item.branch === 'docs');
  put(docs.directory, 'branch-only.txt', 'retained in history, not next tree');
  const docsTip = commit(docs.directory, 'Publication-specific history');
  put(repo, 'workspace.txt', 'generation two\n'); const main2 = commit(repo, 'Canonical generation two');
  const second = syncPublication({ repo, apply: true, log: silent });
  for (const item of second.items) {
    verifyTree(repo, item.branch);
    const previous = item.branch === 'docs' ? docsTip : first.items.find((old) => old.branch === item.branch).next;
    assert.equal(git(repo, ['show', '-s', '--format=%P', 'refs/heads/' + item.branch, '--']), previous + ' ' + main2);
    assert.equal(git(item.directory, ['status', '--porcelain']), '');
  }
  assert.equal(existsSync(path.join(docs.directory, 'branch-only.txt')), false);
});

test('an unchanged main is idempotent', (t) => {
  const { repo } = fixture(t); syncPublication({ repo, apply: true, log: silent });
  const before = git(repo, ['show-ref']);
  const result = syncPublication({ repo, apply: true, log: silent });
  assert.ok(result.items.every((item) => !item.changed)); assert.equal(git(repo, ['show-ref']), before);
});

test('missing committed README rejects before mutation despite an uncommitted replacement', (t) => {
  const { base, repo } = fixture(t);
  const file = 'docs/branches/plugins/README.en.md'; rmSync(path.join(repo, file)); commit(repo, 'Missing branch README');
  put(repo, file, 'not committed'); const before = snapshot(base);
  assert.throws(() => syncPublication({ repo, apply: true, log: silent }), /Missing regular committed README/);
  assert.deepEqual(snapshot(base), before);
});

test('dirty dedicated worktree rejects all branch updates before mutation', (t) => {
  const { base, repo } = fixture(t); const first = syncPublication({ repo, apply: true, log: silent });
  put(repo, 'workspace.txt', 'new main'); commit(repo); put(first.items[3].directory, 'workspace.txt', 'local edit');
  const before = snapshot(base);
  assert.throws(() => syncPublication({ repo, apply: true, log: silent }), /Dirty dedicated worktree/);
  assert.deepEqual(snapshot(base), before);
});

test('unrelated branch history is rejected without replacing its ref', (t) => {
  const { base, repo, main } = fixture(t);
  const tree = git(repo, ['rev-parse', main + '^{tree}']);
  const orphan = git(repo, ['commit-tree', tree], 'Unrelated root\n'); git(repo, ['update-ref', 'refs/heads/docs', orphan]);
  const before = snapshot(base);
  assert.throws(() => syncPublication({ repo, apply: true, log: silent }), /Unrelated history/);
  assert.deepEqual(snapshot(base), before);
});

test('unexpected origin push URL rejects before objects, refs, or network activity', (t) => {
  const { base, repo } = fixture(t); git(repo, ['remote', 'add', 'origin', REMOTE]);
  git(repo, ['remote', 'set-url', '--push', 'origin', 'git@github.com:other/other.git']); const before = snapshot(base);
  assert.throws(() => syncPublication({ repo, apply: true, push: true, log: silent }), /Unexpected origin URL/);
  assert.deepEqual(snapshot(base), before);
});

test('push requires explicit apply and a clean main checkout', (t) => {
  const { base, repo } = fixture(t); git(repo, ['remote', 'add', 'origin', REMOTE]); put(repo, 'not-committed.txt', 'dirty');
  const before = snapshot(base);
  assert.throws(() => syncPublication({ repo, push: true, log: silent }), /requires --apply/);
  assert.throws(() => planPublication({ repo, push: true }), /Dirty main checkout/);
  assert.deepEqual(snapshot(base), before);
});

test('metadata commands stay bounded and native checkout/push receive a finite longer deadline', () => {
  assert.equal(publicationGitTimeout(['status', '--porcelain']), 60_000);
  assert.equal(publicationGitTimeout(['ls-tree', '-r', 'main']), 60_000);
  assert.equal(publicationGitTimeout(['worktree', 'add', 'owned', 'docs']), 600_000);
  assert.equal(publicationGitTimeout(['reset', '--hard', 'main']), 600_000);
  assert.equal(publicationGitTimeout(['push', '--atomic', 'origin']), 600_000);
});

test('push command is atomic, exact five full refspecs, strict SSH, and never force', () => {
  const ssh = '"C:/Windows/System32/OpenSSH/ssh.exe" -o BatchMode=yes -o StrictHostKeyChecking=yes';
  const args = buildPushArgs(ssh); const start = args.indexOf('origin');
  assert.ok(args.includes('--atomic')); assert.ok(args.includes('core.sshCommand=' + ssh));
  assert.deepEqual(args.slice(start + 1), ['main', ...BRANCHES].map((branch) => 'refs/heads/' + branch + ':refs/heads/' + branch));
  assert.ok(args.includes('push.followTags=false')); assert.ok(args.includes('remote.origin.mirror=false'));
  assert.ok(args.every((arg) => !arg.startsWith('+') && !/^--force/.test(arg) && arg !== '-f' && arg !== '--all' && arg !== '--mirror'));
});



test('root README links/images relocate from a nested committed template; language pair stays local', (t) => {
  const { base, repo } = fixture(t);
  put(repo, 'apps/console/README.md', '# Console\n');
  put(repo, 'docs/media/screenshots/app-overview.png', 'local image fixture');
  put(repo, 'docs/guides/path with spaces.md', '# Spaces\n');
  const template = [
    '[English](<README.en.md>) [Self](./README.md#local)',
    '[Console](<../../../apps/console/README.md#configuration>)',
    '[Admin](../admin/README.md#top)',
    '![Screenshot](<../../media/screenshots/app-overview.png>)',
    '[Guide](<../../guides/path%20with%20spaces.md#section>)',
    '[External](https://example.invalid/a#b) [Email](mailto:help@example.invalid) [Anchor](#local)',
    '\x60[Not a link](../../../../outside.md)\x60',
  ].join('\n');
  const expected = [
    '[English](<README.en.md>) [Self](README.md#local)',
    '[Console](<apps/console/README.md#configuration>)',
    '[Admin](docs/branches/admin/README.md#top)',
    '![Screenshot](<docs/media/screenshots/app-overview.png>)',
    '[Guide](<docs/guides/path%20with%20spaces.md#section>)',
    '[External](https://example.invalid/a#b) [Email](mailto:help@example.invalid) [Anchor](#local)',
    '\x60[Not a link](../../../../outside.md)\x60',
  ].join('\n');
  put(repo, 'docs/branches/app/README.md', template);
  put(repo, 'docs/branches/app/README.en.md', '[中文](README.md)\n');
  commit(repo, 'Commit nested Markdown links');
  const before = snapshot(base); const plan = planPublication({ repo });
  const readme = plan.items.find((item) => item.branch === 'app').readmes['README.md'];
  assert.equal(readme.content, expected); assert.notEqual(readme.blob, readme.sourceBlob);
  assert.deepEqual(snapshot(base), before, 'planning transformed hashes must not write objects');
  const applied = syncPublication({ repo, apply: true, log: silent });
  assert.equal(git(repo, ['show', 'refs/heads/app:README.md']), expected);
  assert.equal(git(repo, ['show', 'refs/heads/app:README.en.md']), '[中文](README.md)');
  assert.equal(git(repo, ['rev-parse', 'refs/heads/app:README.md']), readme.blob);
  assert.equal(git(repo, ['show', 'refs/heads/main:docs/branches/app/README.md']), template);
  assert.ok(syncPublication({ repo, apply: true, log: silent }).items.every((item) => !item.changed));
  assert.equal(git(applied.items.find((item) => item.branch === 'app').directory, ['status', '--porcelain']), '');
});

test('missing, symlink, and escaping Markdown targets reject before any mutation', (t) => {
  const { base, repo } = fixture(t);
  for (const destination of ['../../../missing.md', '../../../../outside.md', '%2e%2e/%2e%2e/%2e%2e/%2e%2e/outside.md']) {
    put(repo, 'docs/branches/app/README.md', '[Bad](' + destination + ')'); commit(repo, 'Invalid destination');
    const before = snapshot(base);
    assert.throws(() => syncPublication({ repo, apply: true, log: silent }), /committed Markdown target|escapes the repository/);
    assert.deepEqual(snapshot(base), before);
  }
  // A Git symlink blob must not be accepted as an ordinary destination file.
  put(repo, 'docs/branches/app/README.md', '[Bad](../../../symlink.md)');
  git(repo, ['add', 'docs/branches/app/README.md']);
  const linkBlob = git(repo, ['hash-object', '-w', '--stdin'], 'README.md');
  git(repo, ['update-index', '--add', '--cacheinfo', '120000,' + linkBlob + ',symlink.md']);
  git(repo, ['commit', '-m', 'Symlink target']);
  const before = snapshot(base);
  assert.throws(() => syncPublication({ repo, apply: true, log: silent }), /nonregular committed Markdown target/);
  assert.deepEqual(snapshot(base), before);
});

test('relocation handles balanced inline destinations, titles, code fences, and external links', () => {
  const source = 'docs/branches/app/README.md'; const validated = [];
  const text = '[API](../../../apps/a(b).md "Title")\n~~~md\n[Literal](../../../../outside)\n~~~\n![Image](<../../media/image.png#frame>)\n[External](//example.invalid/a)';
  const actual = relocateMarkdownLinks(text, source, (target) => validated.push(target));
  assert.equal(actual, '[API](apps/a(b).md "Title")\n~~~md\n[Literal](../../../../outside)\n~~~\n![Image](<docs/media/image.png#frame>)\n[External](//example.invalid/a)');
  assert.deepEqual(validated, ['apps/a(b).md', 'docs/media/image.png']);
});


test('unowned directory is never adopted or reset', (t) => {
  const { base, repo } = fixture(t); const directory = path.join(base, 'anygrok-worktrees', 'docs'); mkdirSync(directory, { recursive: true });
  put(directory, 'keep.txt', 'not ours'); const before = snapshot(base);
  assert.throws(() => syncPublication({ repo, apply: true, log: silent }), /Unowned dedicated worktree path/);
  assert.deepEqual(snapshot(base), before);
});
