import { readFile, readdir, lstat, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { inspectSource } from './check-boundaries.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const scalar = value => value.startsWith("'") && value.endsWith("'") ? value.slice(1, -1).replaceAll("''", "'") : value.startsWith('"') ? JSON.parse(value) : value;
export function parseLock(text) {
  if (!/^lockfileVersion: ['"]?9\.0['"]?\r?$/m.test(text)) throw new Error('Only reviewed pnpm lockfile v9 is supported');
  const packages = [], importers = new Map();
  let section = '', entry, importer, kind, dependency;
  for (const line of text.split(/\r?\n/)) {
    if (/^[a-zA-Z]/.test(line)) { section = line.split(':')[0]; entry = null; continue; }
    const header = /^  ([^ ].*):$/.exec(line);
    if (section === 'packages' && header) {
      const id = scalar(header[1]), split = id.lastIndexOf('@');
      if (split <= 0 || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(id.slice(split + 1))) throw new Error('Unsupported package resolution identity: ' + id);
      entry = { id, name: id.slice(0, split), version: id.slice(split + 1), integrity: null }; packages.push(entry);
    } else if (section === 'packages' && /^    resolution:/.test(line)) {
      const match = /^    resolution: \{integrity: (sha(?:256|384|512)-[A-Za-z0-9+/=]+)\}$/.exec(line);
      if (!entry || !match) throw new Error('Unreviewed dependency source/integrity syntax');
      entry.integrity = match[1];
    } else if (section === 'importers' && header) { importer = scalar(header[1]); if (importers.has(importer)) throw new Error('Duplicate importer'); importers.set(importer, {}); }
    else if (section === 'importers' && /^    (?:dependencies|devDependencies|optionalDependencies):$/.test(line)) { kind = line.trim().slice(0, -1); importers.get(importer)[kind] = {}; }
    else if (section === 'importers' && /^      .+:$/.test(line)) { dependency = scalar(line.trim().slice(0, -1)); importers.get(importer)[kind][dependency] = {}; }
    else if (section === 'importers' && /^        (?:specifier|version):/.test(line)) { const m = /^        (specifier|version): (.+)$/.exec(line); importers.get(importer)[kind][dependency][m[1]] = scalar(m[2]); }
  }
  if (!packages.length || packages.some(item => !item.integrity) || new Set(packages.map(item => item.id)).size !== packages.length) throw new Error('Incomplete or duplicate lock package inventory');
  return { packages: packages.sort((a, b) => a.id.localeCompare(b.id, 'en')), importers };
}
export async function workspaceManifests(root) {
  const files = ['package.json'];
  for (const base of ['apps', 'packages']) for (const item of await readdir(path.join(root, base), { withFileTypes: true })) {
    if (item.isSymbolicLink()) throw new Error('Workspace manifest symlink refused');
    if (!item.isDirectory()) continue;
    const name = base + '/' + item.name + '/package.json';
    try { if ((await lstat(path.join(root, name))).isFile()) files.push(name); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return Promise.all(files.sort().map(async file => { const bytes = await readFile(path.join(root, file)); return { file, sha256: digest(bytes), data: JSON.parse(bytes) }; }));
}
export async function verifyLock(root = path.resolve('.')) {
  const lockBytes = await readFile(path.join(root, 'pnpm-lock.yaml'));
  const lock = parseLock(lockBytes.toString('utf8')), manifests = await workspaceManifests(root), bad = [];
  const rootPkg = manifests.find(item => item.file === 'package.json').data;
  if (!/^pnpm@\d+\.\d+\.\d+$/.test(rootPkg.packageManager)) bad.push({ rule: 'PACKAGE_MANAGER_NOT_EXACT' });
  for (const item of manifests) {
    const importer = item.file === 'package.json' ? '.' : path.posix.dirname(item.file), declared = lock.importers.get(importer);
    const hasDependencies = ['dependencies', 'devDependencies', 'optionalDependencies'].some(section => Object.keys(item.data[section] ?? {}).length);
    if (!declared && hasDependencies) { bad.push({ file: item.file, rule: 'MISSING_LOCK_IMPORTER' }); continue; }
    for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      for (const [name, version] of Object.entries(item.data[section] ?? {})) {
        if (typeof version !== 'string' || (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version) && version !== 'workspace:*')) bad.push({ file: item.file, name, rule: 'FLOATING_DEPENDENCY' });
        const pinned = declared?.[section]?.[name];
        if (!pinned || pinned.specifier !== version || (version !== 'workspace:*' && pinned.version?.split('(')[0] !== version) || (version === 'workspace:*' && !pinned?.version?.startsWith('link:'))) bad.push({ file: item.file, name, rule: 'MANIFEST_LOCK_DRIFT' });
      }
      for (const name of Object.keys(declared?.[section] ?? {})) if (!(name in (item.data[section] ?? {}))) bad.push({ file: item.file, name, rule: 'STALE_LOCK_DEPENDENCY' });
    }
  }
  return { schemaVersion: 'anygrok.lock-check.v1', version: rootPkg.version, packageManager: rootPkg.packageManager, lockSha256: digest(lockBytes), manifests: manifests.map(({ file, sha256 }) => ({ file, sha256 })), lockedPackages: lock.packages.length, findings: bad, status: bad.length ? 'FAIL' : 'PASS', limits: ['Read-only manifest/importer comparison is not an install or vulnerability scan.'], lock, rootPkg };
}
async function localMetadata(root) {
  const byIdentity = new Map();
  let directories;
  try { directories = await readdir(path.join(root, 'node_modules/.pnpm'), { withFileTypes: true }); } catch (error) { if (error.code === 'ENOENT') return byIdentity; throw error; }
  for (const dir of directories.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    if (!dir.isDirectory() || dir.name === 'node_modules') continue;
    const modules = path.join(root, 'node_modules/.pnpm', dir.name, 'node_modules');
    let names; try { names = await readdir(modules, { withFileTypes: true }); } catch { continue; }
    for (const name of names.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      if (!name.isDirectory()) continue;
      const candidates = name.name.startsWith('@') ? (await readdir(path.join(modules, name.name), { withFileTypes: true })).filter(item => item.isDirectory()).map(item => path.join(modules, name.name, item.name, 'package.json')) : [path.join(modules, name.name, 'package.json')];
      for (const candidate of candidates) {
        try { const bytes = await readFile(candidate), data = JSON.parse(bytes); const id = data.name + '@' + data.version; const record = { license: typeof data.license === 'string' ? data.license : data.license?.type ?? null, metadataSha256: digest(bytes), source: path.relative(root, candidate).replaceAll('\\', '/') }; if (!byIdentity.has(id)) byIdentity.set(id, record); } catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
      }
    }
  }
  return byIdentity;
}
export async function supplyChain(root, output) {
  const checked = await verifyLock(root);
  if (checked.findings.length) throw new Error('Manifest/lock mismatch prevents SBOM publication');
  const metadata = await localMetadata(root);
  const rows = checked.lock.packages.map(item => ({ ...item, purl: 'pkg:npm/' + (item.name.startsWith('@') ? '%40' + item.name.slice(1) : item.name) + '@' + item.version, metadata: metadata.get(item.id) ?? null }));
  const licenses = { schemaVersion: 'anygrok.license-inventory.v1', version: checked.version, lockSha256: checked.lockSha256, source: 'local installed package.json only; not SPDX legal validation', packages: rows.map(item => ({ name: item.name, version: item.version, ...item.metadata, status: item.metadata?.license ? 'DECLARED_LOCAL_METADATA' : 'UNKNOWN_NOT_INSTALLED_OR_UNDECLARED' })), missingMetadata: rows.filter(item => !item.metadata).map(item => item.id), licenseReview: 'NOT_RUN', vulnerabilityReview: 'NOT_RUN; no network audit requested, no CVE safety claim' };
  const cdx = { bomFormat: 'CycloneDX', specVersion: '1.6', version: 1, metadata: { component: { type: 'application', name: checked.rootPkg.name, version: checked.version, 'bom-ref': 'anygrok@' + checked.version }, properties: [{ name: 'anygrok:lock:sha256', value: checked.lockSha256 }, { name: 'anygrok:scope', value: 'pnpm lock package inventory, all platforms; dependency edges and installed completeness not asserted' }] }, components: rows.map(item => ({ type: 'library', name: item.name, version: item.version, 'bom-ref': item.purl, purl: item.purl, hashes: [{ alg: 'SHA-' + item.integrity.split('-')[0].slice(3), content: Buffer.from(item.integrity.slice(item.integrity.indexOf('-') + 1), 'base64').toString('hex') }], ...(item.metadata?.license ? { licenses: [{ license: { name: item.metadata.license } }] } : {}) })) };
  const spdx = { spdxVersion: 'SPDX-2.3', dataLicense: 'CC0-1.0', SPDXID: 'SPDXRef-DOCUMENT', name: checked.rootPkg.name + '-source-dependencies-' + checked.version, documentNamespace: 'https://anygrok.example/sbom/' + checked.lockSha256, creationInfo: { created: '1970-01-01T00:00:00Z', creators: ['Tool: anygrok-offline-lock-inventory'] }, documentComment: 'Deterministic lockfile inventory; fixed timestamp is not an execution time. Local license declarations are not legal approval. CVE review NOT_RUN.', packages: rows.map((item, index) => ({ SPDXID: 'SPDXRef-Package-' + index, name: item.name, versionInfo: item.version, downloadLocation: 'NOASSERTION', filesAnalyzed: false, licenseConcluded: 'NOASSERTION', licenseDeclared: 'NOASSERTION', copyrightText: 'NOASSERTION', externalRefs: [{ referenceCategory: 'PACKAGE-MANAGER', referenceType: 'purl', referenceLocator: item.purl }], checksums: [{ algorithm: item.integrity.split('-')[0].toUpperCase(), checksumValue: Buffer.from(item.integrity.slice(item.integrity.indexOf('-') + 1), 'base64').toString('hex') }], ...(item.metadata?.license ? { comment: 'Local package metadata declares license: ' + item.metadata.license } : {}) })), relationships: rows.map((_, index) => ({ spdxElementId: 'SPDXRef-DOCUMENT', relationshipType: 'DESCRIBES', relatedSpdxElement: 'SPDXRef-Package-' + index })) };
  await mkdir(output, { recursive: true });
  for (const [name, data] of [['sbom.cyclonedx.json', cdx], ['sbom.spdx.json', spdx], ['dependency-licenses.json', licenses]]) await writeFile(path.join(output, name), JSON.stringify(data, null, 2) + '\n');
  const report = { status: 'GENERATED_OFFLINE_NOT_SECURITY_APPROVED', version: checked.version, lockSha256: checked.lockSha256, packages: rows.length, missingMetadata: licenses.missingMetadata.length, licenseReview: 'NOT_RUN', vulnerabilityReview: 'NOT_RUN', networkAudit: { status: 'MANUAL_AUTHORIZATION_REQUIRED', command: 'node scripts/pnpm.mjs audit --json', automaticExecution: false, instructions: 'After explicit network/quota approval, retain raw findings and bind triage owner/severity/expiry exceptions to this lock hash. Never audit fix automatically.' } };
  await writeFile(path.join(output, 'supply-chain-status.json'), JSON.stringify(report, null, 2) + '\n');
  return report;
}
export function sourceConstraints(file, source) {
  const findings = inspectSource(file, source);
  if (/^(?:<<<<<<<|=======|>>>>>>>) /m.test(source)) findings.push({ file, line: 1, rule: 'MERGE_CONFLICT' });
  if (source.charCodeAt(0) === 0xfeff) findings.push({ file, line: 1, rule: 'UTF8_BOM' });
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  for (const issue of parsed.parseDiagnostics) findings.push({ file, line: parsed.getLineAndCharacterOfPosition(issue.start ?? 0).line + 1, rule: 'SOURCE_SYNTAX', detail: ts.flattenDiagnosticMessageText(issue.messageText, ' ') });
  const walk = node => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'eval') findings.push({ file, line: parsed.getLineAndCharacterOfPosition(node.getStart()).line + 1, rule: 'EVAL_DENIED' });
    ts.forEachChild(node, walk);
  };
  walk(parsed);
  return findings;
}
export async function checkSources(root) {
  const findings = []; let files = 0;
  async function walk(relative) {
    for (const item of await readdir(path.join(root, relative), { withFileTypes: true })) {
      if (['node_modules', 'dist', 'dist-ops', 'generated', '.tools', '.runtime'].includes(item.name)) continue;
      const name = relative + '/' + item.name;
      if (item.isSymbolicLink()) { findings.push({ file: name, rule: 'SOURCE_SYMLINK' }); continue; }
      if (item.isDirectory()) await walk(name);
      else if (/\.[cm]?[jt]sx?$/.test(name)) { files++; findings.push(...sourceConstraints(name, await readFile(path.join(root, name), 'utf8'))); }
    }
  }
  for (const base of ['apps', 'packages', 'scripts']) await walk(base);
  return { status: findings.length ? 'FAIL' : 'PASS', files, findings, scope: 'read-only TypeScript AST syntax, eval, BOM, conflict and existing lexical import/source constraints; not full ESLint or a repository formatter' };
}
export async function checkBundles(root, canary = process.env.ANYGROK_BUNDLE_CANARY) {
  const roots = ['apps/site/dist', 'apps/console/dist', 'apps/console/dist-ops'], files = [], findings = [];
  if (!canary || canary.length < 24) throw new Error('Synthetic build canary (>=24 characters) required');
  const needles = [canary, Buffer.from(canary).toString('base64'), encodeURIComponent(canary), Buffer.from(canary).toString('hex')];
  async function walk(relative) { for (const item of await readdir(path.join(root, relative), { withFileTypes: true })) { if (item.isSymbolicLink()) throw new Error('Build symlink refused'); const name = relative + '/' + item.name; if (item.isDirectory()) await walk(name); else if (item.isFile()) { const bytes = await readFile(path.join(root, name)); files.push({ file: name, sha256: digest(bytes), bytes: bytes.length }); if (needles.some(needle => bytes.includes(Buffer.from(needle))) || /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{36,}\b/.test(bytes.toString('utf8'))) findings.push({ file: name, rule: 'BUNDLE_SECRET_PATTERN' }); } } }
  for (const dir of roots) await walk(dir);
  if (!files.length) throw new Error('Compiled bundles missing');
  return { status: findings.length ? 'FAIL' : 'PASS', canarySha256: digest(canary), files, findings, limits: ['Synthetic canary/pattern scan only; not a general data-leak audit or compressed-code semantic analysis.'] };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2), root = path.resolve('.'); let result;
    if (!args.length) { const { lock, rootPkg, ...report } = await verifyLock(root); result = report; }
    else if (args[0] === '--supply-chain' && args.length === 2) result = await supplyChain(root, path.resolve(args[1]));
    else if (args[0] === '--source-check' && args.length === 1) result = await checkSources(root);
    else if (args[0] === '--bundle-check' && args.length === 1) result = await checkBundles(root);
    else throw new Error('Usage: verify-lock.mjs [--supply-chain output|--source-check|--bundle-check]');
    console.log(JSON.stringify(result)); if (result.status === 'FAIL') process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
