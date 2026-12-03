import { readdir, readFile, mkdir, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL,fileURLToPath } from 'node:url';
import {scanSecretFiles} from './secret-content-scan.mjs';
import {inspectSecretContent,SECRET_CONTENT_MAX_BYTES} from '../packages/domain/src/secret-content.ts';
import { REQUIRED_TESTS, sha256, safeRelative, readRegular, testInventory,parserEvidence } from './tests/delivery-support.mjs';

const ROOTS = new Set(['apps', 'packages', 'scripts', 'config', 'deploy', 'docs', 'tests', '.github']);
const ROOT_FILES = new Set(['eslint.config.mjs', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json', 'tsconfig.base.json', 'vitest.config.ts', 'playwright.config.ts', '.env.example', '.gitignore', 'README.md', 'README.en.md', 'AGENTS.md', '.gitattributes', 'LICENSE']);
const SKIP = new Set(['.git', 'node_modules', '.runtime', 'runtime', '.tools', '.pnpm-store', '.cache', '.vite', 'coverage', 'test-results', 'playwright-report', 'generated', 'dist', 'dist-ops', 'build', 'artifacts', 'reviewtmp', '.reviewtmp', '__pycache__']);
export function forbidden(relative) {
  const parts = relative.replaceAll('\\', '/').split('/');
  const base = parts.at(-1).toLowerCase();
  return parts[0] === 'releases' || parts.some(part => SKIP.has(part.toLowerCase()) || /^(?:profile-|roadmap-edge-profile-|chrome-debug-profile|review[-_]?tmp)/i.test(part)) || /(?:\.tsbuildinfo|\.pyc|\.log|\.zip|\.tgz|\.tar|\.gz|\.runtimestate|\.lock|\.pem|\.key|\.pfx|\.p12|\.env)$/i.test(base) || (base.startsWith('.env') && base !== '.env.example') || /^(?:credentials|secrets|cookies|login data|web data)(?:[._-]|$)/i.test(base) || base === 'failure.png' || base.endsWith('-dom.html');
}
export async function selectSource(root) {
  const files = [], excluded = [];
  async function walk(relative) {
    for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
      const name = relative ? relative + '/' + entry.name : entry.name;
      if (forbidden(name) || entry.isSymbolicLink()) { excluded.push(name); continue; }
      safeRelative(name);
      if (entry.isDirectory()) await walk(name);
      else if (entry.isFile()) files.push(name);
    }
  }
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) { excluded.push(entry.name); continue; }
    if (entry.isDirectory() && ROOTS.has(entry.name)) await walk(entry.name);
    else if (entry.isFile() && ROOT_FILES.has(entry.name)) files.push(entry.name);
  }
  files.sort();
  for (const required of [...REQUIRED_TESTS, 'package.json', 'pnpm-lock.yaml', 'vitest.config.ts', 'playwright.config.ts', 'scripts/package-source.mjs', 'scripts/zip-source.py', 'scripts/tests/delivery-support.mjs', '.github/workflows/native-validation.yml']) if (!files.includes(required)) throw new Error('Required source member missing: ' + required);
  return { files, excluded: excluded.sort() };
}
/** Compatibility point only; packageSource always awaits the full streaming exact-file scan first. */
export function scanCredentialPatterns(file, bytes) {
  if(bytes.length>SECRET_CONTENT_MAX_BYTES)return; // Large files require the mandatory streaming scan, never a false oversized-content finding.
  let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return;}if(text.includes('\0'))return;
  const result=inspectSecretContent(text),synthetic=new Set(result.syntheticFindings.map(row=>row.line+':'+row.rule+':'+row.digest));
  const findings=result.findings.filter(row=>!synthetic.has(row.line+':'+row.rule+':'+row.digest)).map(row=>({path:file,line:row.line,rule:row.rule,digest:row.digest}));
  if(result.findingsTruncated)findings.push({path:file,line:1,rule:'finding_limit',digest:result.digest});
  if(findings.length)throw new Error('Credential-pattern scan refused source file: '+JSON.stringify(findings));
}
export async function verifyExtracted(root) {
  const embedded = JSON.parse(await readFile(path.join(root, 'releases/source-manifest.json'), 'utf8'));
  const selection = await selectSource(root);
  if (JSON.stringify(selection.files) !== JSON.stringify(embedded.files.map(file => file.path))) throw new Error('Extracted source selection differs from manifest exact set');
  for (const item of embedded.files) {
    const bytes = await readRegular(root, item.path);
    if (bytes.length !== item.bytes || sha256(bytes) !== item.sha256) throw new Error('Extracted hash/size mismatch: ' + item.path);
  }
  const inventory = await testInventory(root, selection.files);
  if (JSON.stringify(inventory) !== JSON.stringify(embedded.testInventory)) throw new Error('Extracted test declaration inventory mismatch');
  return { status: 'PASS', sourceFiles: selection.files.length, testFiles: inventory.fileCount, declaredCases: inventory.declaredCases, testExecution: 'NOT_RUN; static inventory only', verificationScope:'exact selected source set; excluded runtime/dependency/tool directories are not assessed by this command', parser:parserEvidence };
}
export function archiveIdentity(version, candidate) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error('Invalid package version');
  if (candidate !== undefined && (typeof candidate !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(candidate))) throw new Error('Invalid candidate label');
  const stem = 'AnyGrok-source-v' + version + (candidate ? '-' + candidate : '');
  return { archive: stem + '.zip', validation: stem + '.validation.json', manifest: stem + '.manifest.json' };
}
function verifyCommittedSource(root, sourceCommit, files) {
  if (!/^[a-f0-9]{40}$/.test(sourceCommit)) throw new Error('Source commit must be a full Git SHA-1');
  const git = args => { const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024 }); if (r.error || r.status !== 0) throw new Error('Source commit verification failed'); return r.stdout; };
  if (path.resolve(git(['rev-parse', '--show-toplevel']).trim()).toLowerCase() !== path.resolve(root).toLowerCase() || git(['rev-parse', 'HEAD']).trim() !== sourceCommit || git(['status', '--porcelain']).trim()) throw new Error('Source commit requires an exact clean canonical checkout');
  const tracked = git(['ls-files', '-z']).split('\0').filter(Boolean).sort();
  if (JSON.stringify(tracked) !== JSON.stringify(files)) throw new Error('Committed source must equal the exact selected member set');
}
export async function packageSource(root = path.resolve('.'), env = process.env, options = {}) {
  if (Object.keys(options).some(key => !['candidate', 'sourceCommit'].includes(key))) throw new Error('Unknown archive option');
  const out = path.join(root, 'releases');
  await mkdir(out, { recursive: true });
  const validation = path.join(out, 'package-validation.json');
  if (options.candidate === undefined) await unlink(validation).catch(error => { if (error.code !== 'ENOENT') throw error; });
  const temporary = path.join(out, 'source-manifest.' + randomUUID() + '.partial');
  try {
    const selection = await selectSource(root);
    if (options.sourceCommit !== undefined) verifyCommittedSource(root, options.sourceCommit, selection.files);
    const contentScan=await scanSecretFiles({root,files:selection.files});if(!contentScan.ok)throw new Error("Source secret-content scan refused candidate: "+JSON.stringify(contentScan.findings));
    const pkg = JSON.parse((await readRegular(root, 'package.json')).toString('utf8'));
    const identity = archiveIdentity(pkg.version, options.candidate);
    const files = [];
    for (const file of selection.files) {
      const bytes = await readRegular(root, file);
      scanCredentialPatterns(file, bytes);
      files.push({ path: file, bytes: bytes.length, sha256: sha256(bytes) });
    }
    const manifest = { schemaVersion: 'anygrok.source.v2', version: pkg.version, ...(options.candidate !== undefined ? { candidate: options.candidate } : {}), ...(options.sourceCommit !== undefined ? { sourceCommit: options.sourceCommit } : {}), archiveIdentity: identity, scope: 'source only; external production integrations remain unverified; see docs/remediation/delivery.md', validation: { pathPolicy: 'explicit source roots including root tests and CI; symlinks/runtime/reviewtmp/secrets/build/artifacts/archives excluded', credentialPatternScan: 'exact UTF-8 members streamed for Cookie/OAuth/token/PEM patterns; explicit synthetic values remain unsafe at runtime; binary/media are SHA-256 inventoried, not text-scanned; not a complete secret audit', nonTextFiles: contentScan.nonTextFiles }, testInventory: await testInventory(root, selection.files), files };
    if (options.sourceCommit !== undefined) verifyCommittedSource(root, options.sourceCommit, selection.files);
    await writeFile(temporary, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
    const python = env.PYTHON_EXECUTABLE || (process.platform === 'win32' ? 'python' : 'python3');
    const result = spawnSync(python, [path.join(root, 'scripts/zip-source.py'), temporary, '--node', process.execPath, '--typescript', fileURLToPath(import.meta.resolve('typescript'))], { encoding: 'utf8', cwd: root, env, maxBuffer: 4 * 1024 * 1024, timeout: 600000, windowsHide: true });
    if (result.error) throw new Error('Python 3 is required on PATH or via PYTHON_EXECUTABLE: ' + result.error.message);
    if (result.status !== 0) throw new Error('Source archive verification failed: ' + (result.stderr || result.stdout));
    return JSON.parse(result.stdout);
  } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args[0] === '--verify-extracted' && args.length === 2) console.log(JSON.stringify(await verifyExtracted(path.resolve(args[1]))));
    else if (!args.length) console.log(JSON.stringify(await packageSource()));
    else if (args.length === 4 && args[0] === '--candidate' && args[2] === '--source-commit') console.log(JSON.stringify(await packageSource(path.resolve('.'), process.env, { candidate: args[1], sourceCommit: args[3] })));
    else throw new Error('Usage: node scripts/package-source.mjs [--verify-extracted directory | --candidate label --source-commit full-sha]');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
