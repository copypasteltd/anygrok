#!/usr/bin/env node
// Local plumbing only, unless --apply --push is explicitly requested.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BRANCHES = Object.freeze(['docs', 'app', 'admin', 'plugins']);
export const REMOTE = 'git@github.com:copypasteltd/anygrok.git';
export const README_FILES = Object.freeze(['README.md', 'README.en.md']);
const MAIN = 'refs/heads/main';
const AUTOMATION = 'AnyGrok Automation';
const EMAIL = 'noreply@anygrok.invalid';
const fail = (message) => { throw new Error(message); };
const samePath = (a, b) => process.platform === 'win32'
  ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
  : path.resolve(a) === path.resolve(b);

/** Bounded native writes/checkouts may exceed one minute on a verified Windows workspace. */
export function publicationGitTimeout(args) {
  return args.some(arg => ['worktree', 'reset', 'read-tree', 'push'].includes(arg)) ? 600_000 : 60_000;
}
function git(repo, args, { input, env = {}, allowFailure = false } = {}) {
  const environment = { ...process.env };
  for (const key of Object.keys(environment)) {
    if (key.startsWith('GIT_')) delete environment[key];
  }
  const result = spawnSync('git', ['--no-optional-locks', '-C', repo, ...args], {
    encoding: 'utf8', windowsHide: true, timeout: publicationGitTimeout(args), maxBuffer: 32 * 1024 * 1024,
    env: { ...environment, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', ...env }, input,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure) {
    fail('Git ' + args[0] + ' failed: ' + (result.stderr.trim() || 'exit ' + result.status));
  }
  return { status: result.status, text: result.stdout.trimEnd(), raw: result.stdout };
}
const lines = (value) => value ? value.split(/\r?\n/).filter(Boolean) : [];
const ref = (branch) => 'refs/heads/' + branch;
const oid = (repo, name) => {
  const result = git(repo, ['rev-parse', '--verify', name + '^{commit}'], { allowFailure: true });
  return result.status === 0 ? result.text : null;
};
function commonDir(repo) {
  return realpathSync(git(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']).text);
}
function worktrees(repo) {
  return git(repo, ['worktree', 'list', '--porcelain', '-z']).raw.split('\0\0').filter(Boolean).map((block) => {
    const record = {};
    for (const field of block.split('\0').filter(Boolean)) {
      const space = field.indexOf(' ');
      record[space < 0 ? field : field.slice(0, space)] = space < 0 ? true : field.slice(space + 1);
    }
    return record;
  });
}
function regularBlob(repo, commit, file) {
  const row = git(repo, ['ls-tree', '-z', commit, '--', file]).raw;
  const match = /^(100644|100755) blob ([0-9a-f]+)	([^\0]+)\0$/.exec(row);
  if (!match || match[3] !== file) fail('Missing regular committed README: ' + file);
  return { mode: match[1], blob: match[2] };
}

// Rebase inline Markdown links/images when a branch landing page is copied to root.
// A small balanced scanner preserves labels, optional titles, code spans and fences.
export function relocateMarkdownLinks(markdown, sourcePath, validateTarget = () => {}) {
  const sourceDirectory = path.posix.dirname(sourcePath);
  function relocate(destination) {
    if (!destination || destination.startsWith('#') || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(destination)) return destination;
    const suffixAt = destination.search(/[?#]/);
    const local = suffixAt < 0 ? destination : destination.slice(0, suffixAt);
    const suffix = suffixAt < 0 ? '' : destination.slice(suffixAt);
    if (!local) return destination;
    let decoded;
    try { decoded = decodeURIComponent(local); } catch { fail('Invalid encoded Markdown destination in ' + sourcePath); }
    if (decoded.includes('\\') || decoded.includes('\0') || path.posix.isAbsolute(decoded)) fail('Unsafe Markdown destination in ' + sourcePath + ': ' + destination);
    const target = path.posix.normalize(path.posix.join(sourceDirectory, decoded));
    if (target === '..' || target.startsWith('../')) fail('Markdown destination escapes the repository: ' + destination);
    validateTarget(target);
    // The language pair is copied together; other same-directory files are not.
    const relocated = path.posix.dirname(target) === sourceDirectory && README_FILES.includes(path.posix.basename(target))
      ? path.posix.basename(target) : target;
    return relocated.split('/').map((segment) => encodeURI(segment).replaceAll('#', '%23').replaceAll('?', '%3F')).join('/') + suffix;
  }
  let output = ''; let index = 0; let fence = null;
  while (index < markdown.length) {
    if (index === 0 || markdown[index - 1] === '\n') {
      const lineEnd = markdown.indexOf('\n', index);
      const end = lineEnd < 0 ? markdown.length : lineEnd + 1;
      const line = markdown.slice(index, end);
      const marker = /^ {0,3}(\x60{3,}|~{3,})/.exec(line);
      if (marker || fence) {
        if (marker && !fence) fence = marker[1];
        else if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
        output += line; index = end; continue;
      }
    }
    if (markdown[index] === '\\') { output += markdown.slice(index, index + 2); index += 2; continue; }
    if (markdown[index] === '\x60') {
      let end = index; while (markdown[end] === '\x60') end++;
      const ticks = markdown.slice(index, end); const close = markdown.indexOf(ticks, end);
      if (close >= 0) { output += markdown.slice(index, close + ticks.length); index = close + ticks.length; continue; }
    }
    if (markdown[index] !== ']' || markdown[index + 1] !== '(') { output += markdown[index++]; continue; }
    const start = index + 2; let cursor = start;
    while (/\s/.test(markdown[cursor] ?? '') && cursor < markdown.length) cursor++;
    const angle = markdown[cursor] === '<'; const destinationStart = cursor + (angle ? 1 : 0);
    let destinationEnd = destinationStart; let depth = 0;
    for (; destinationEnd < markdown.length; destinationEnd++) {
      const char = markdown[destinationEnd];
      if (char === '\\') { destinationEnd++; continue; }
      if (angle ? char === '>' : depth === 0 && (char === ')' || /\s/.test(char))) break;
      if (!angle && char === '(') depth++;
      else if (!angle && char === ')') depth--;
    }
    if (destinationEnd >= markdown.length) { output += markdown[index++]; continue; }
    let close = destinationEnd + (angle ? 1 : 0);
    while (/\s/.test(markdown[close] ?? '') && close < markdown.length) close++;
    if (markdown[close] === '"' || markdown[close] === "'") {
      const quote = markdown[close++]; while (close < markdown.length && markdown[close] !== quote) { if (markdown[close] === '\\') close++; close++; }
      close++; while (/\s/.test(markdown[close] ?? '') && close < markdown.length) close++;
    }
    if (markdown[close] !== ')') { output += markdown[index++]; continue; }
    output += markdown.slice(index, destinationStart) + relocate(markdown.slice(destinationStart, destinationEnd)) + markdown.slice(destinationEnd, close + 1);
    index = close + 1;
  }
  return output;
}
function committedTargets(repo, commit) {
  const targets = new Map();
  for (const row of git(repo, ['ls-tree', '-r', '-t', '-z', commit]).raw.split('\0').filter(Boolean)) {
    const match = /^(\d+) (blob|tree|commit) ([0-9a-f]+)\t([\s\S]+)$/.exec(row);
    if (match) targets.set(match[4], { mode: match[1], type: match[2] });
  }
  return (target) => {
    const entry = targets.get(target);
    if (!entry || !(entry.type === 'tree' || entry.type === 'blob' && ['100644', '100755'].includes(entry.mode))) fail('Missing/nonregular committed Markdown target: ' + target);
  };
}
function publicationReadme(repo, commit, sourcePath, validateTarget) {
  const original = regularBlob(repo, commit, sourcePath);
  const content = relocateMarkdownLinks(git(repo, ['cat-file', 'blob', original.blob]).raw, sourcePath, validateTarget);
  // No -w: planning records the transformed root blob hash without writing objects.
  const blob = git(repo, ['hash-object', '--stdin'], { input: content }).text;
  return { mode: original.mode, sourceBlob: original.blob, blob, content };
}

function clean(repo, description) {
  const status = git(repo, ['-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none']).raw;
  if (status) fail('Dirty ' + description + '; commit/stash/remove changes yourself.');
}
function cleanOwned(repo, item, common) {
  if (!existsSync(item.directory) || lstatSync(item.directory).isSymbolicLink()) fail('Missing or symlink dedicated worktree: ' + item.branch);
  if (!samePath(realpathSync(item.directory), item.directory)) fail('Dedicated worktree resolves outside its owned path.');
  if (!samePath(commonDir(item.directory), common)) fail('Dedicated worktree belongs to another repository.');
  const selected = git(item.directory, ['symbolic-ref', '-q', 'HEAD'], { allowFailure: true });
  if (selected.text !== ref(item.branch)) fail('Dedicated worktree has the wrong branch.');
  if (git(item.directory, ['config', '--bool', '--get', 'core.sparseCheckout'], { allowFailure: true }).text === 'true') fail('Sparse dedicated worktrees are not supported.');
  if (git(item.directory, ['ls-files', '-v', '-z']).raw.split('\0').some((row) => /^[a-zS] /.test(row))) fail('Dedicated worktree has hidden index flags.');
  clean(item.directory, 'dedicated worktree ' + item.branch);
  if (git(item.directory, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z']).raw) fail('Dirty dedicated worktree ' + item.branch + ' contains ignored files.');
}
function validateRemote(repo) {
  for (const args of [['remote', 'get-url', '--all', 'origin'], ['remote', 'get-url', '--push', '--all', 'origin']]) {
    const result = git(repo, args, { allowFailure: true });
    const urls = lines(result.text);
    if (result.status !== 0 || urls.length !== 1 || urls[0] !== REMOTE) fail('Unexpected origin URL; only ' + REMOTE + ' is allowed.');
  }
}
function cleanMain(repo, main) {
  if (git(repo, ['symbolic-ref', '-q', 'HEAD'], { allowFailure: true }).text !== MAIN || oid(repo, MAIN) !== main) fail('Push requires the unchanged main checkout.');
  if (git(repo, ['ls-files', '-v', '-z']).raw.split('\0').some((row) => /^[a-zS] /.test(row))) fail('Main checkout has hidden index flags.');
  clean(repo, 'main checkout');
}

export function planPublication({ repo = process.cwd(), push = false } = {}) {
  const root = realpathSync(git(repo, ['rev-parse', '--show-toplevel']).text);
  const common = commonDir(root);
  const main = oid(root, MAIN);
  if (!main) fail('Canonical committed main is required.');
  if (push) { validateRemote(root); cleanMain(root, main); }
  const parent = path.join(path.dirname(root), 'anygrok-worktrees');
  if (existsSync(parent) && (lstatSync(parent).isSymbolicLink() || !lstatSync(parent).isDirectory() || !samePath(realpathSync(parent), parent))) fail('Worktree parent must be a real owned directory.');
  const registered = worktrees(root);
  const validateTarget = committedTargets(root, main);
  const items = BRANCHES.map((branch) => {
    const directory = path.join(parent, branch);
    if (git(root, ['symbolic-ref', '-q', ref(branch)], { allowFailure: true }).status === 0) fail('Symbolic publication refs are not allowed.');
    const old = oid(root, ref(branch));
    if (old && git(root, ['merge-base', main, old], { allowFailure: true }).status !== 0) fail('Unrelated history on ' + branch + '; refusing replacement.');
    const readmes = Object.fromEntries(README_FILES.map((file) => [file, publicationReadme(root, main, 'docs/branches/' + branch + '/' + file, validateTarget)]));
    const occupants = registered.filter((entry) => entry.branch === ref(branch) || samePath(entry.worktree, directory));
    if (occupants.length > 1 || occupants.some((entry) => entry.branch !== ref(branch) || !samePath(entry.worktree, directory) || entry.locked || entry.prunable)) fail('Branch/worktree is not exclusively at its dedicated path: ' + branch);
    const item = { branch, directory, old, readmes, owned: occupants.length === 1, changed: true };
    if (item.owned) cleanOwned(root, item, common);
    else if (existsSync(directory)) fail('Unowned dedicated worktree path exists: ' + directory);
    if (old && git(root, ['merge-base', '--is-ancestor', main, old], { allowFailure: true }).status === 0) {
      const changed = git(root, ['diff-tree', '--no-commit-id', '--name-only', '-r', '-z', main, old]).raw.split('\0').filter(Boolean);
      item.changed = changed.some((file) => !README_FILES.includes(file)) || README_FILES.some((file) => {
        const current = regularBlob(root, old, file);
        return current.blob !== readmes[file].blob || current.mode !== readmes[file].mode;
      });
    }
    return item;
  });
  return { root, common, main, parent, items, push };
}

export function nativeSshCommand() {
  if (process.platform !== 'win32') fail('Publication push requires the existing native Windows SSH installation.');
  const ssh = ['C:/Windows/System32/OpenSSH/ssh.exe', 'C:/Program Files/Git/usr/bin/ssh.exe'].find(existsSync);
  if (!ssh) fail('No existing native Windows SSH executable; install/configure it yourself.');
  return '"' + ssh + '" -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15';
}
export function buildPushArgs(sshCommand) {
  return ['-c', 'core.sshCommand=' + sshCommand, '-c', 'push.followTags=false', '-c', 'remote.origin.mirror=false',
    'push', '--atomic', '--no-follow-tags', '--recurse-submodules=no', 'origin',
    ...['main', ...BRANCHES].map((branch) => ref(branch) + ':' + ref(branch))];
}

export function syncPublication({ repo = process.cwd(), apply = false, push = false, log = console.log } = {}) {
  if (push && !apply) fail('--push requires --apply; no implicit local mutation.');
  const plan = planPublication({ repo, push });
  for (const item of plan.items) log((apply ? 'APPLY ' : 'DRY-RUN ') + item.branch + ': ' + (item.changed ? 'create history-preserving generation' : 'already current') + '; worktree ' + item.directory);
  if (!apply) return { ...plan, applied: false };
  // Resolve SSH before the first mutation, but never print credentials or key material.
  const ssh = push ? nativeSshCommand() : null;
  const scratch = mkdtempSync(path.join(tmpdir(), 'anygrok-publication-'));
  const hooks = path.join(scratch, 'no-hooks');
  mkdirSync(hooks);
  const mutate = (directory, args, options = {}) => git(directory, ['-c', 'core.hooksPath=' + hooks, '-c', 'submodule.recurse=false', ...args], options);
  try {
    for (const item of plan.items) {
      if (!item.changed) { item.next = item.old; continue; }
      const env = { GIT_INDEX_FILE: path.join(scratch, item.branch + '.index') };
      mutate(plan.root, ['read-tree', plan.main], { env });
      for (const file of README_FILES) {
        const { mode, blob, content } = item.readmes[file];
        if (mutate(plan.root, ['hash-object', '-w', '--stdin'], { input: content }).text !== blob) fail('Transformed README hash mismatch.');
        mutate(plan.root, ['update-index', '--add', '--cacheinfo', mode + ',' + blob + ',' + file], { env });
      }
      const tree = mutate(plan.root, ['write-tree'], { env }).text;
      const parents = [...new Set([item.old, plan.main].filter(Boolean))];
      item.next = mutate(plan.root, ['commit-tree', tree, ...parents.flatMap((parent) => ['-p', parent])], {
        input: 'Sync ' + item.branch + ' publication from main ' + plan.main + '\n',
        env: { GIT_AUTHOR_NAME: AUTOMATION, GIT_AUTHOR_EMAIL: EMAIL, GIT_COMMITTER_NAME: AUTOMATION, GIT_COMMITTER_EMAIL: EMAIL },
      }).text;
    }
    // Revalidate before the single CAS transaction; stale refs cannot be overwritten.
    for (const item of plan.items) if (item.owned) cleanOwned(plan.root, item, plan.common);
    const zero = '0'.repeat(plan.main.length);
    const transaction = ['start', 'option no-deref', 'verify ' + MAIN + ' ' + plan.main,
      ...plan.items.map((item) => item.changed ? 'update ' + ref(item.branch) + ' ' + item.next + ' ' + (item.old ?? zero) : 'verify ' + ref(item.branch) + ' ' + item.old), 'prepare', 'commit', ''].join('\n');
    mutate(plan.root, ['update-ref', '--stdin'], { input: transaction });
    mkdirSync(plan.parent, { recursive: true });
    for (const item of plan.items) {
      if (item.owned && item.changed) {
        // The ref moved, but the pre-existing index/checkout must still match its old commit.
        if (git(item.directory, ['diff', '--name-only', item.old, '--']).raw || git(item.directory, ['diff', '--cached', '--name-only', item.old, '--']).raw) fail('Dedicated worktree changed concurrently; refs preserved, refusing reset.');
        if (git(item.directory, ['ls-files', '--others', '--exclude-standard', '-z']).raw || git(item.directory, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z']).raw) fail('Dedicated worktree gained files concurrently; refusing reset.');
        mutate(item.directory, ['reset', '--hard', item.next]);
      } else if (!item.owned) mutate(plan.root, ['worktree', 'add', '--', item.directory, item.branch]);
    }
    if (push) {
      validateRemote(plan.root);
      cleanMain(plan.root, plan.main);
      for (const item of plan.items) {
        if (oid(plan.root, ref(item.branch)) !== item.next) fail('Publication ref changed before push.');
        cleanOwned(plan.root, item, plan.common);
      }
      // Explicit refspecs, atomic transaction, no force, no implicit tags or mirror refs.
      git(plan.root, buildPushArgs(ssh));
      log('Pushed exactly main/docs/app/admin/plugins atomically to origin (no force).');
    }
    return { ...plan, applied: true };
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

if (process.argv[1] && samePath(fileURLToPath(import.meta.url), process.argv[1])) {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('Usage: node scripts/sync-publication-branches.mjs [--apply [--push]]\nDefault: read-only dry-run. Fixed main/docs/app/admin/plugins; fixed origin allowlist.');
  } else {
    try {
      if (args.some((arg) => !['--apply', '--push'].includes(arg))) fail('Unknown option; use --help.');
      syncPublication({ apply: args.includes('--apply'), push: args.includes('--push') });
    } catch (error) { console.error(error.message); process.exitCode = 1; }
  }
}
