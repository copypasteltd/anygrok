import { createHash } from 'node:crypto';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspectSecretContentRanges, SECRET_CONTENT_MAX_BYTES, SECRET_CONTENT_MAX_FINDINGS } from '../packages/domain/src/secret-content.ts';

export const SECRET_SCAN_MAX_FILES = 20000;
export const SECRET_SCAN_WINDOW = 65536;
export const SECRET_SCAN_OVERLAP = 8192;
const digest = value => 'sha256:' + createHash('sha256').update(value).digest('hex');
const usage = 'Usage: node scripts/secret-content-scan.mjs [--root directory] [--files-from exact-files.json] [--] file...';
function fail(code) { throw new Error(code); }
function relativeFile(value) {
  if (typeof value !== 'string' || !value || value.length > 1024 || /[\x00-\x1f\x7f:*?<>|]/.test(value)) fail('INVALID_SECRET_SCAN_FILE');
  const file = value.replaceAll('\\', '/');
  if (file.startsWith('/') || /^[A-Za-z]:/.test(file) || file.split('/').some(part => !part || part === '.' || part === '..')) fail('INVALID_SECRET_SCAN_FILE');
  return file;
}
/** No implicit recursion, glob expansion, directory exemptions, or supplied ignore patterns. */
export function parseSecretScanArguments(args) {
  let root = process.cwd(), filesFrom, sawRoot = false, literal = false; const files = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!literal && arg === '--') { literal = true; continue; }
    if (!literal && (arg === '--root' || arg === '--files-from')) {
      const value = args[++i]; if (!value || value.startsWith('--')) fail('INVALID_SECRET_SCAN_ARGUMENTS');
      if (arg === '--root') { if (sawRoot) fail('INVALID_SECRET_SCAN_ARGUMENTS'); root = path.resolve(value); sawRoot = true; }
      else { if (filesFrom !== undefined) fail('INVALID_SECRET_SCAN_ARGUMENTS'); filesFrom = path.resolve(value); }
    } else if (!literal && arg.startsWith('-')) fail('INVALID_SECRET_SCAN_ARGUMENTS');
    else files.push(relativeFile(arg));
  }
  if (!files.length && filesFrom === undefined) fail('EXACT_SECRET_SCAN_FILE_LIST_REQUIRED');
  return { root: path.resolve(root), files, ...(filesFrom === undefined ? {} : { filesFrom }) };
}
async function readBounded(file) {
  const link = await lstat(file); if (!link.isFile() || link.isSymbolicLink()) fail('SECRET_SCAN_REGULAR_FILE_REQUIRED');
  const handle = await open(file, 'r');
  try {
    const stat = await handle.stat(); if (!stat.isFile()) fail('SECRET_SCAN_REGULAR_FILE_REQUIRED');
    const bytes = Buffer.alloc(SECRET_CONTENT_MAX_BYTES + 1); let size = 0;
    while (size < bytes.length) { const result = await handle.read(bytes, size, bytes.length - size, size); if (!result.bytesRead) break; size += result.bytesRead; }
    return { bytes: bytes.subarray(0, size), declaredSize: stat.size };
  } finally { await handle.close(); }
}
async function checkedFile(root, file) {
  const target = path.resolve(root, file), relative = path.relative(root, target);
  if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) fail('SECRET_SCAN_PATH_ESCAPE');
  let current = root;
  for (const component of file.split('/')) { current = path.join(current, component); const stat = await lstat(current); if (stat.isSymbolicLink()) fail('SECRET_SCAN_SYMLINK_REFUSED'); }
  const actual = await realpath(target), actualRelative = path.relative(root, actual);
  if (!actualRelative || actualRelative.startsWith('..' + path.sep) || path.isAbsolute(actualRelative)) fail('SECRET_SCAN_PATH_ESCAPE');
  return target;
}
async function scanFile(file) {
  const handle = await open(file, 'r'), wholeFile = createHash('sha256'), decoder = new TextDecoder('utf-8', { fatal: true });
  const rows = [], seen = new Set(); let carry = '', baseLine = 1, baseOffset = 0, binary = false, truncated = false, bytesRead = 0;
  const newlines = value => { let count = 0; for (let i = 0; i < value.length; i++) if (value[i] === '\n') count++; return count; };
  function consume(final = false) {
    while (carry.length >= SECRET_SCAN_WINDOW + SECRET_SCAN_OVERLAP || final && carry.length) {
      const primary = final ? Math.min(SECRET_SCAN_WINDOW, carry.length) : SECRET_SCAN_WINDOW;
      const window = carry.slice(0, primary + SECRET_SCAN_OVERLAP), result = inspectSecretContentRanges(window);
      let rowLine = baseLine, cursor = 0;
      for (const range of result.ranges) {
        if (range.start >= primary) continue;
        rowLine += newlines(window.slice(cursor, range.start)); cursor = range.start;
        const identity = (baseOffset + range.start) + ':' + range.rule; if (seen.has(identity)) continue;
        if (rows.length >= SECRET_CONTENT_MAX_FINDINGS) { truncated = true; break; }
        seen.add(identity); rows.push({ line: rowLine, rule: range.rule, synthetic: range.synthetic });
      }
      if (result.inspection.findingsTruncated) truncated = true;
      const advance = final && carry.length <= SECRET_SCAN_WINDOW ? carry.length : primary - SECRET_SCAN_OVERLAP;
      baseLine += newlines(carry.slice(0, advance)); baseOffset += advance; carry = carry.slice(advance);
    }
  }
  try {
    const before = await handle.stat(); if (!before.isFile()) fail('SECRET_SCAN_REGULAR_FILE_REQUIRED');
    const buffer = Buffer.alloc(SECRET_SCAN_WINDOW);
    while (bytesRead < before.size) {
      const read = await handle.read(buffer, 0, Math.min(buffer.length, before.size - bytesRead), null); if (!read.bytesRead) break;
      const bytes = buffer.subarray(0, read.bytesRead); bytesRead += bytes.length; wholeFile.update(bytes);
      if (!binary) {
        try { const text = decoder.decode(bytes, { stream: true }); if (text.includes('\0')) binary = true; else { carry += text; consume(); } } catch { binary = true; }
      }
    }
    if (!binary) { try { carry += decoder.decode(); consume(true); } catch { binary = true; } }
    const after = await handle.stat(), changed = before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs || bytesRead !== after.size;
    return { digest: 'sha256:' + wholeFile.digest('hex'), rows: binary ? [] : rows, binary, truncated, changed };
  } finally { await handle.close(); }
}
/** Every diagnostic has exactly path/line/rule/digest; digests commit the whole file, never a snippet. */
export async function scanSecretFiles({ root = process.cwd(), files }) {
  if (!Array.isArray(files) || !files.length || files.length > SECRET_SCAN_MAX_FILES) fail('EXACT_SECRET_SCAN_FILE_LIST_REQUIRED');
  const selected = [...new Set(files.map(relativeFile))].sort();
  let canonicalRoot; try { canonicalRoot = await realpath(path.resolve(root)); } catch { fail('INVALID_SECRET_SCAN_ROOT'); }
  const findings = [], syntheticFindings = [], nonTextFiles = [];
  for (const file of selected) {
    let result;
    try { result = await scanFile(await checkedFile(canonicalRoot, file)); }
    catch { findings.push({ path: file, line: 1, rule: 'file_unreadable', digest: digest('unreadable:' + file) }); continue; }
    if (result.changed) { findings.push({ path: file, line: 1, rule: 'file_changed', digest: result.digest }); continue; }
    if (result.binary) { nonTextFiles.push({ path: file, line: 1, rule: 'binary_not_scanned', digest: result.digest }); continue; }
    for (const item of result.rows) {
      const row = { path: file, line: item.line, rule: item.rule, digest: result.digest };
      if (item.synthetic) syntheticFindings.push(row); else findings.push(row);
    }
    if (result.truncated) findings.push({ path: file, line: 1, rule: 'finding_limit', digest: result.digest });
  }
  return { ok: findings.length === 0, filesScanned: selected.length, findings, syntheticFindings, nonTextFiles };
}
export async function secretContentScanMain(args) {
  const parsed = parseSecretScanArguments(args); let files = parsed.files;
  if (parsed.filesFrom !== undefined) {
    let list; try { const read = await readBounded(parsed.filesFrom); if (read.bytes.length > SECRET_CONTENT_MAX_BYTES || read.declaredSize > SECRET_CONTENT_MAX_BYTES) fail('INVALID_SECRET_SCAN_MANIFEST'); list = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(read.bytes)); } catch { fail('INVALID_SECRET_SCAN_MANIFEST'); }
    if (!Array.isArray(list) || list.some(item => typeof item !== 'string')) fail('INVALID_SECRET_SCAN_MANIFEST');
    files = [...list, ...files];
  }
  return scanSecretFiles({ root: parsed.root, files });
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.length === 3 && process.argv[2] === '--help') console.log(usage);
  else {
    try { const report = await secretContentScanMain(process.argv.slice(2)); console.log(JSON.stringify(report)); if (!report.ok) process.exitCode = 1; }
    catch { console.error('SECRET_SCAN_INPUT_REJECTED'); process.exitCode = 2; }
  }
}
