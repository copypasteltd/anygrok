import { readFile, writeFile, mkdir, rename, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseLock, verifyLock } from './verify-lock.mjs';

export const DEFAULT_EVIDENCE_ROOT = 'docs/remediation/continue-2026-12-03/dependency-provenance';
const REGISTRY = 'https://registry.npmjs.org';
const OSV = 'https://api.osv.dev/v1';
const sha256 = value => createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const slash = value => value.replaceAll('\\', '/');
const scalar = value => value.startsWith("'") && value.endsWith("'") ? value.slice(1, -1).replaceAll("''", "'") : value.startsWith('"') ? JSON.parse(value) : value;
const keyFor = item => sha256(item.id + '\n' + item.integrity);
const fingerprint = item => ({ id: item.id, name: item.name, version: item.version, integrity: item.integrity });

export function safeUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const prefix = value.startsWith('git+') ? 'git+' : '';
    const url = new URL(prefix ? value.slice(4) : value);
    if (!['https:', 'http:', 'git:', 'ssh:'].includes(url.protocol)) return null;
    url.username = ''; url.password = ''; url.search = ''; url.hash = '';
    return prefix + url.href;
  } catch { return null; }
}
export function sanitizeText(value) {
  return String(value).replace(/(?:git\+)?(?:https?|ssh|git):\/\/[^\s<>"']+/g, url => safeUrl(url) ?? '[URL_REDACTED]').replace(/(?:Bearer\s+|(?:password|token|api[_-]?key|secret)\s*[=:]\s*)[^\s,;]+/gi, '[CREDENTIAL_REDACTED]');
}
function safeError(error) {
  return { name: ['Error', 'TypeError', 'SyntaxError', 'TimeoutError', 'AbortError'].includes(error?.name) ? error.name : 'Error', code: /^[A-Z0-9_]+$/.test(error?.code ?? '') ? error.code : 'REQUEST_OR_VALIDATION_FAILED', message: sanitizeText(error?.message ?? 'Unknown failure').slice(0, 1000) };
}
function cleanRepository(repository) {
  const value = typeof repository === 'string' ? repository : repository?.url;
  const url = safeUrl(value);
  return url ? { type: typeof repository?.type === 'string' ? sanitizeText(repository.type) : null, url, directory: typeof repository?.directory === 'string' ? sanitizeText(repository.directory) : null } : null;
}
export function registryUrl(item) {
  if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(item.name) || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(item.version)) throw new Error('Unsupported exact npm identity');
  return REGISTRY + '/' + encodeURIComponent(item.name) + '/' + encodeURIComponent(item.version);
}
export function validateRegistryMetadata(meta, item) {
  registryUrl(item);
  if (meta?.name !== item.name || meta?.version !== item.version) throw new Error('Registry exact name/version mismatch');
  if (!item.integrity || meta.dist?.integrity !== item.integrity) throw new Error('Registry/lock integrity mismatch');
  const expected = REGISTRY + '/' + item.name + '/-/' + item.name.split('/').at(-1) + '-' + item.version + '.tgz';
  if (meta.dist?.tarball !== expected) throw new Error('Registry resolved tarball origin/path mismatch');
  const license = typeof meta.license === 'string' ? sanitizeText(meta.license) : typeof meta.license?.type === 'string' ? sanitizeText(meta.license.type) : null;
  const declaredLegacy = meta.licenses ?? meta.legacyLicenses;
  const legacyLicenses = Array.isArray(declaredLegacy) ? declaredLegacy.map(value => typeof value === 'string' ? sanitizeText(value) : typeof value?.type === 'string' ? sanitizeText(value.type) : null).filter(Boolean) : [];
  return { name: item.name, version: item.version, dist: { integrity: item.integrity, tarball: expected }, license, legacyLicenses, repository: cleanRepository(meta.repository), deprecated: typeof meta.deprecated === 'string' ? sanitizeText(meta.deprecated) : null };
}
async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return fallback; throw error; }
}
async function assertDirectory(dir) {
  const absolute = path.resolve(dir), parsed = path.parse(absolute); let cursor = parsed.root;
  for (const part of absolute.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    cursor = path.join(cursor, part);
    try { const stat = await lstat(cursor); if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Evidence path component is not a real directory'); } catch (error) { if (error.code !== 'ENOENT') throw error; await mkdir(cursor, { recursive: true }); if ((await lstat(cursor)).isSymbolicLink()) throw new Error('Evidence directory symlink refused'); }
  }
}
async function saveJson(file, value) {
  await assertDirectory(path.dirname(file));
  const temporary = file + '.pending';
  for (const candidate of [file, temporary]) { try { if ((await lstat(candidate)).isSymbolicLink()) throw new Error('Evidence file symlink refused'); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
  await writeFile(temporary, json(value), { flag: 'w' }); await rename(temporary, file);
}
export async function storeEvidence(evidenceDir, data) {
  const bytes = Buffer.from(json(data)), hash = sha256(bytes), relative = 'evidence/' + hash + '.json', file = path.join(evidenceDir, relative);
  await assertDirectory(path.dirname(file));
  try { await writeFile(file, bytes, { flag: 'wx' }); } catch (error) { if (error.code !== 'EEXIST') throw error; if (!(await readFile(file)).equals(bytes)) throw new Error('Immutable evidence path contains different bytes'); }
  return { file: relative, sha256: hash };
}
export async function readEvidence(evidenceDir, reference) {
  if (!/^evidence\/[0-9a-f]{64}\.json$/.test(reference?.file ?? '') || reference.sha256 !== reference.file.slice(9, -5)) throw new Error('Invalid evidence reference');
  const file = path.join(evidenceDir, reference.file);
  if (!(await lstat(file)).isFile() || (await lstat(file)).isSymbolicLink()) throw new Error('Evidence must be a regular file');
  const bytes = await readFile(file); if (sha256(bytes) !== reference.sha256) throw new Error('Evidence digest mismatch');
  return JSON.parse(bytes);
}
async function requestJson(url, { method = 'GET', body, fetchImpl = fetch, timeoutMs = 15000, maxBytes = 8 * 1024 * 1024 } = {}) {
  if (![REGISTRY, 'https://api.osv.dev'].includes(new URL(url).origin)) throw new Error('Unapproved public metadata origin');
  const response = await fetchImpl(url, { method, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (response.url && response.url !== url) throw new Error('Metadata redirect or resolved URL mismatch');
  if (!response.ok) { const error = new Error('Public metadata HTTP ' + response.status + ' at ' + safeUrl(url)); error.code = 'HTTP_' + response.status; throw error; }
  const parts = []; let size = 0;
  for await (const part of response.body) { size += part.length; if (size > maxBytes) throw new Error('Metadata response exceeds byte bound'); parts.push(Buffer.from(part)); }
  const bytes = Buffer.concat(parts), data = JSON.parse(bytes.toString('utf8'));
  return { data, responseSha256: sha256(bytes), responseBytes: bytes.length, responseDate: response.headers.get('date') };
}
async function chunksMap(items, concurrency, callback, persist) {
  const result = [];
  for (let offset = 0; offset < items.length; offset += concurrency) { result.push(...await Promise.all(items.slice(offset, offset + concurrency).map(callback))); if (persist) await persist(result.length); }
  return result;
}

// Independent, content-addressed projections supplement local metadata. No node_modules writes.
export async function collectRegistryMetadata(packages, { evidenceDir, concurrency = 6, timeoutMs = 15000, offline = false, refresh = false, fetchImpl = fetch, now = () => new Date().toISOString(), onProgress } = {}) {
  if (!Number.isInteger(concurrency) || concurrency < 4 || concurrency > 8) throw new Error('Concurrency must be 4..8');
  if (timeoutMs !== 15000) throw new Error('Reviewed request timeout is 15000ms');
  await assertDirectory(evidenceDir);
  const cacheFile = path.join(evidenceDir, 'registry-cache.json'), prior = await readJson(cacheFile, {});
  const cache = { schemaVersion: 'anygrok.registry-cache.v1', records: prior.schemaVersion === 'anygrok.registry-cache.v1' && prior.records && typeof prior.records === 'object' ? prior.records : {} };
  const outcomes = await chunksMap(packages, concurrency, async item => {
    const key = keyFor(item), previous = cache.records[key]; let cacheFailure = null;
    if (previous?.status === 'VERIFIED' && !refresh) {
      try {
        const evidence = await readEvidence(evidenceDir, previous.evidence);
        if (evidence.schemaVersion !== 'anygrok.registry-evidence.v1' || evidence.sourceUrl !== registryUrl(item) || JSON.stringify(evidence.lockIdentity) !== JSON.stringify(fingerprint(item))) throw new Error('Cached registry identity mismatch');
        const metadata = validateRegistryMetadata(evidence.record, item);
        return { ...fingerprint(item), status: 'VERIFIED', metadata, evidence: previous.evidence, fetchedAt: evidence.fetchedAt, cache: 'REUSED_VALIDATED' };
      } catch (error) { cacheFailure = safeError(error); }
    }
    if (offline) return { ...fingerprint(item), status: 'UNKNOWN_OFFLINE_NO_VALID_EVIDENCE', cacheFailure };
    let outcome;
    try {
      const sourceUrl = registryUrl(item), response = await requestJson(sourceUrl, { fetchImpl, timeoutMs });
      const record = validateRegistryMetadata(response.data, item), fetchedAt = now();
      const evidence = await storeEvidence(evidenceDir, { schemaVersion: 'anygrok.registry-evidence.v1', fetchedAt, sourceUrl, responseDate: response.responseDate, responseSha256: response.responseSha256, responseBytes: response.responseBytes, lockIdentity: fingerprint(item), validation: 'Exact name/version, dist.integrity equality and official npm tarball origin/path. Lock v9 inventory contains no resolved URL; no tarball downloaded or independent publisher-signature validation.', record });
      outcome = { ...fingerprint(item), status: 'VERIFIED', metadata: record, evidence, fetchedAt, cache: cacheFailure ? 'REPLACED_BAD_REFERENCE_ONLY' : 'FETCHED', ...(cacheFailure ? { cacheFailure } : {}) };
    } catch (error) { outcome = { ...fingerprint(item), status: 'UNKNOWN_FETCH_OR_VALIDATION_FAILED', error: safeError(error), ...(cacheFailure ? { cacheFailure } : {}) }; }
    cache.records[key] = { ...fingerprint(item), status: outcome.status, evidence: outcome.evidence ?? null, fetchedAt: outcome.fetchedAt ?? now(), error: outcome.error ?? null };
    return outcome;
  }, async done => { await saveJson(cacheFile, cache); onProgress?.({ phase: 'registry', done, total: packages.length }); });
  return outcomes;
}

export function parseLockGraph(text, parsed = parseLock(text)) {
  const identities = new Set(parsed.packages.map(item => item.id)), nodes = new Map(), edges = [], unresolved = [];
  let active = false, current = null, kind = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^[A-Za-z]/.test(line)) { active = line === 'snapshots:'; continue; }
    if (!active || !line.trim()) continue;
    const header = /^  ([^ ].*):(?: \{\})?$/.exec(line);
    if (header) {
      const id = scalar(header[1]), packageId = id.split('(')[0];
      if (!identities.has(packageId) || nodes.has(id)) throw new Error('Snapshot identity not in lock or duplicate');
      current = id; kind = null; nodes.set(id, { id, packageId }); continue;
    }
    const section = /^    ([A-Za-z]+):(?: true)?$/.exec(line);
    if (section) { kind = section[1]; if (!['dependencies', 'optionalDependencies', 'transitivePeerDependencies', 'optional'].includes(kind)) unresolved.push({ snapshot: current, reason: 'UNREVIEWED_SNAPSHOT_FIELD', field: kind }); continue; }
    if (kind === 'transitivePeerDependencies' && /^      - /.test(line)) continue;
    if (['dependencies', 'optionalDependencies'].includes(kind)) {
      const dep = /^      (.+?): (.+)$/.exec(line);
      if (dep) {
        const name = scalar(dep[1]), version = scalar(dep[2]), target = name + '@' + version, packageId = target.split('(')[0];
        if (identities.has(packageId)) edges.push({ from: current, fromPackage: nodes.get(current).packageId, to: target, toPackage: packageId, kind });
        else unresolved.push({ snapshot: current, name, reason: 'UNRESOLVED_LOCK_EDGE' });
        continue;
      }
    }
    unresolved.push({ snapshot: current, reason: 'UNPARSED_SNAPSHOT_LINE' });
  }
  const directByPackage = new Map(), importerEdges = [];
  for (const [importer, sections] of parsed.importers) for (const [dependencyKind, dependencies] of Object.entries(sections)) for (const [name, value] of Object.entries(dependencies)) {
    if (value.version.startsWith('link:')) { importerEdges.push({ from: importer, name, workspaceLink: value.version, kind: dependencyKind }); continue; }
    const to = name + '@' + value.version, packageId = to.split('(')[0];
    if (!identities.has(packageId)) { unresolved.push({ importer, name, reason: 'UNRESOLVED_IMPORTER_EDGE' }); continue; }
    importerEdges.push({ from: importer, to, toPackage: packageId, kind: dependencyKind });
    const direct = directByPackage.get(packageId) ?? []; direct.push({ importer, kind: dependencyKind }); directByPackage.set(packageId, direct);
  }
  for (const edge of [...edges, ...importerEdges]) if (edge.to && !nodes.has(edge.to)) unresolved.push({ from: edge.from, to: edge.to, reason: 'TARGET_SNAPSHOT_UNRESOLVED' });
  return { schemaVersion: 'anygrok.lock-graph.v1', source: 'Actual pnpm v9 lock snapshots and importers; exact peer-context node identities preserved; not runtime reachability or installed completeness', nodes: [...nodes.values()], edges, importerEdges, unresolved, directByPackage };
}
function safeChildEnv() {
  return Object.fromEntries(['SystemRoot', 'WINDIR', 'PATH'].filter(name => process.env[name]).map(name => [name, process.env[name]]));
}
function captureGit(root) {
  const head = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 15000, env: safeChildEnv() });
  const remotes = spawnSync('git', ['remote'], { cwd: root, encoding: 'utf8', timeout: 15000, env: safeChildEnv() });
  const configured = remotes.status === 0 ? remotes.stdout.trim().split(/\r?\n/).filter(Boolean) : null;
  return { status: head.status !== 0 || configured?.length === 0 ? 'NOT_CONFIGURED' : 'NOT_RUN', head: { exitCode: head.status, commit: /^[0-9a-f]{40,64}$/.test(head.stdout?.trim()) ? head.stdout.trim() : null, diagnostic: sanitizeText(head.stderr ?? '').trim() }, remotes: { exitCode: remotes.status, count: configured?.length ?? null, names: configured }, remoteCi: 'NOT_RUN; no local commit and/or remote is configured. No remote write, push or CI action attempted.' };
}
async function captureInstalledGraph(root, evidenceDir) {
  const command = ['scripts/pnpm.mjs', 'list', '--recursive', '--json', '--depth', 'Infinity'];
  const result = spawnSync(process.execPath, command, { cwd: root, encoding: 'utf8', env: { ...safeChildEnv(), COREPACK_ENABLE_NETWORK: '0', npm_config_manage_package_manager_versions: 'false' }, timeout: 60000, maxBuffer: 16 * 1024 * 1024 });
  if (result.status !== 0 || result.error) return { status: 'UNAVAILABLE', command: 'node ' + command.join(' '), exitCode: result.status, error: result.error ? safeError(result.error) : null, diagnostic: sanitizeText(result.stderr ?? '').slice(0, 2000) };
  try {
    const tree = JSON.parse(result.stdout), nodes = new Map(), edges = []; let unknownNodes = 0;
    function visit(node, parent, kind) {
      if (!node || typeof node !== 'object') return;
      const id = typeof node.name === 'string' && typeof node.version === 'string' ? node.name + '@' + node.version : null;
      if (id) { nodes.set(id, { id, name: node.name, version: node.version }); if (parent) edges.push({ from: parent, to: id, kind }); } else unknownNodes++;
      for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) for (const [name, child] of Object.entries(node[section] ?? {})) visit({ ...child, name: child.name ?? name }, id ?? parent, section);
    }
    for (const project of tree) visit(project, null, null);
    const data = { schemaVersion: 'anygrok.installed-pnpm-graph.v1', command: 'node ' + command.join(' '), capturedAt: new Date().toISOString(), exitCode: 0, nodes: [...nodes.values()], edges, unknownNodes, scope: 'Actual local pnpm list; public package identities/edges only, paths and resolved URLs excluded. Not all-platform lock coverage.' };
    return { status: 'READ', nodes: nodes.size, edges: edges.length, unknownNodes, evidence: await storeEvidence(evidenceDir, data) };
  } catch (error) { return { status: 'UNAVAILABLE_INVALID_JSON', command: 'node ' + command.join(' '), exitCode: result.status, error: safeError(error) }; }
}

async function cachedRequest(evidenceDir, cache, key, url, body, options) {
  const previous = cache.records[key];
  if (!options.refreshAdvisories && previous?.status === 'FETCHED') {
    try {
      const evidence = await readEvidence(evidenceDir, previous.evidence);
      const age = Date.now() - Date.parse(evidence.fetchedAt);
      if (evidence.schemaVersion !== 'anygrok.osv-evidence.v1' || evidence.sourceUrl !== url || JSON.stringify(evidence.request) !== JSON.stringify(body ?? null) || !(age >= 0 && age < 86400000)) throw new Error('Advisory cache stale or identity mismatch');
      return { ...previous, cache: 'REUSED_UNDER_24H', data: evidence.response };
    } catch { /* Invalid and stale records alone are retried; immutable evidence is preserved. */ }
  }
  if (options.offline) return { status: 'UNKNOWN_OFFLINE_NO_CURRENT_EVIDENCE' };
  try {
    const response = await requestJson(url, { method: body ? 'POST' : 'GET', body, timeoutMs: 15000, fetchImpl: options.fetchImpl ?? fetch });
    const fetchedAt = new Date().toISOString(), evidence = await storeEvidence(evidenceDir, { schemaVersion: 'anygrok.osv-evidence.v1', fetchedAt, sourceUrl: url, request: body ?? null, responseDate: response.responseDate, responseSha256: response.responseSha256, responseBytes: response.responseBytes, response: response.data });
    const outcome = { status: 'FETCHED', evidence, fetchedAt }; cache.records[key] = outcome;
    return { ...outcome, cache: 'FETCHED', data: response.data };
  } catch (error) { const outcome = { status: 'UNKNOWN_REQUEST_FAILED', error: safeError(error) }; cache.records[key] = outcome; return outcome; }
}
export async function collectAdvisories(packages, graph, lockSha256, evidenceDir, options = {}) {
  const prior = await readJson(path.join(evidenceDir, 'osv-cache.json'), {}), cache = { schemaVersion: 'anygrok.osv-cache.v1', records: prior.schemaVersion === 'anygrok.osv-cache.v1' ? prior.records ?? {} : {} };
  const batches = []; for (let i = 0; i < packages.length; i += 100) batches.push(packages.slice(i, i + 100));
  const queries = [], matches = new Map(), failures = [];
  await chunksMap(batches, 6, async batch => {
    const body = { queries: batch.map(item => ({ package: { ecosystem: 'npm', name: item.name }, version: item.version })) };
    const outcome = await cachedRequest(evidenceDir, cache, sha256(JSON.stringify(body)), OSV + '/querybatch', body, options);
    const { data, ...summary } = outcome; queries.push({ packages: batch.map(item => item.id), ...summary });
    if (outcome.status !== 'FETCHED' || !Array.isArray(data?.results) || data.results.length !== batch.length) { failures.push({ packages: batch.map(item => item.id), reason: 'MISSING_OR_INVALID_QUERY_BATCH', ...summary }); return; }
    for (let i = 0; i < batch.length; i++) {
      const result = data.results[i];
      if (!result || typeof result !== 'object' || (result.vulns !== undefined && !Array.isArray(result.vulns))) { failures.push({ id: batch[i].id, reason: 'INVALID_OSV_RESULT' }); continue; }
      if (result.next_page_token) failures.push({ id: batch[i].id, reason: 'OSV_PAGINATION_NOT_EXHAUSTED' });
      for (const vuln of result.vulns ?? []) {
        if (typeof vuln.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]+$/.test(vuln.id)) { failures.push({ id: batch[i].id, reason: 'INVALID_ADVISORY_ID' }); continue; }
        const records = matches.get(vuln.id) ?? []; records.push({ item: batch[i], queryEvidence: outcome.evidence }); matches.set(vuln.id, records);
      }
    }
  }, async () => saveJson(path.join(evidenceDir, 'osv-cache.json'), cache));
  const findings = [], advisorySources = [];
  await chunksMap([...matches.keys()].sort(), 6, async id => {
    const url = OSV + '/vulns/' + encodeURIComponent(id), outcome = await cachedRequest(evidenceDir, cache, sha256(url), url, null, options);
    const { data, ...summary } = outcome; advisorySources.push({ id, ...summary });
    if (outcome.status !== 'FETCHED' || data?.id !== id || !Array.isArray(data?.affected)) { failures.push({ advisoryId: id, reason: 'MISSING_OR_INVALID_CURRENT_ADVISORY', ...summary }); }
    for (const { item, queryEvidence } of matches.get(id)) {
      const affected = Array.isArray(data?.affected) ? data.affected.filter(entry => entry.package?.ecosystem === 'npm' && entry.package?.name === item.name) : [];
      const directScopes = graph.directByPackage.get(item.id) ?? [];
      findings.push({ advisoryId: id, aliases: Array.isArray(data?.aliases) ? data.aliases : [], packageId: item.id, name: item.name, version: item.version, lockSha256, severity: typeof data?.database_specific?.severity === 'string' ? data.database_specific.severity : affected.find(entry => entry.ecosystem_specific?.severity)?.ecosystem_specific.severity ?? 'UNKNOWN', severityEvidence: data?.severity ?? [], dependencyRelation: directScopes.length ? 'DIRECT' : 'TRANSITIVE', directScopes, summary: typeof data?.summary === 'string' ? sanitizeText(data.summary) : null, withdrawn: data?.withdrawn ?? null, published: data?.published ?? null, modified: data?.modified ?? null, affectedVersion: item.version, matchBasis: 'OSV exact ecosystem/name/version query; not independent semver evaluation or runtime exploitability validation', affected: affected.map(entry => ({ package: entry.package, ranges: entry.ranges ?? [], versions: entry.versions ?? [], databaseSpecific: entry.database_specific ?? null })), sourceDeclaredFixVersions: [...new Set(affected.flatMap(entry => (entry.ranges ?? []).flatMap(range => (range.events ?? []).filter(event => event.fixed).map(event => event.fixed))))], fixCaveat: 'Branch-specific source-declared fixes only; no mass upgrade, update, audit fix or compatibility approval performed.', sourceUrl: 'https://osv.dev/vulnerability/' + encodeURIComponent(id), references: (data?.references ?? []).map(ref => ({ type: ref.type, url: safeUrl(ref.url) })).filter(ref => ref.url), advisoryEvidence: outcome.evidence ?? null, queryEvidence, triage: { status: 'OPEN_HUMAN_REVIEW_REQUIRED', owner: null, riskAcceptance: null, exceptionExpiry: null } });
    }
  }, async () => saveJson(path.join(evidenceDir, 'osv-cache.json'), cache));
  return { schemaVersion: 'anygrok.advisory-review.v1', reviewedAt: new Date().toISOString(), lockSha256, source: 'Public OSV API exact npm package/version querybatch plus current full advisory records; no credentials, npm config, audit fix or package installation', packagesQueried: packages.length - failures.filter(item => item.packages).reduce((sum, item) => sum + item.packages.length, 0), totalLockedPackages: packages.length, status: failures.length ? 'PARTIAL_CURRENT_ADVISORY_REVIEW' : findings.length ? 'CURRENT_ADVISORIES_REQUIRE_HUMAN_TRIAGE' : 'NO_KNOWN_MATCH_RETURNED_NOT_SECURITY_APPROVED', queries, advisorySources, findings: findings.sort((a, b) => (a.packageId + a.advisoryId).localeCompare(b.packageId + b.advisoryId, 'en')), failures, limits: ['Advisory database coverage and publication lag are unknown; absence of a match does not establish security.', 'Development, production, optional, all-platform and transitive lock pins are queried; installed/running exploitability is not asserted.', 'OSV cache reuses only digest-validated exact request evidence younger than 24h; --refresh-advisories makes a new observation.'] };
}

// Import-only SBOM hook. This function does not fetch, install, change package/lock files or grant licenses.
export async function loadVerifiedMetadata(root = path.resolve('.'), outputDir = path.join(root, DEFAULT_EVIDENCE_ROOT)) {
  const lockBytes = await readFile(path.join(root, 'pnpm-lock.yaml')), lock = parseLock(lockBytes.toString('utf8')), lockSha256 = sha256(lockBytes);
  const index = await readJson(path.join(outputDir, 'registry-index.json'), null), metadata = new Map(), missingMetadata = [];
  if (index?.lockSha256 !== lockSha256) return { status: 'UNKNOWN_MISSING_OR_STALE_INDEX', lockSha256, generatedAt: index?.generatedAt ?? null, metadata, missingMetadata: lock.packages.map(item => item.id) };
  const byId = new Map((index.packages ?? []).map(item => [item.id, item]));
  for (const item of lock.packages) {
    try {
      const entry = byId.get(item.id); if (entry?.status !== 'VERIFIED') throw new Error('No verified record');
      const evidence = await readEvidence(outputDir, entry.evidence);
      if (evidence.schemaVersion !== 'anygrok.registry-evidence.v1' || evidence.sourceUrl !== registryUrl(item) || JSON.stringify(evidence.lockIdentity) !== JSON.stringify(fingerprint(item))) throw new Error('Registry evidence identity mismatch');
      const record = validateRegistryMetadata(evidence.record, item);
      metadata.set(item.id, { license: record.license, legacyLicenses: record.legacyLicenses, repository: record.repository, deprecated: record.deprecated, integrity: item.integrity, metadataSha256: entry.evidence.sha256, source: slash(path.relative(root, path.join(outputDir, entry.evidence.file))), fetchedAt: evidence.fetchedAt, status: 'DECLARED_REGISTRY_METADATA_EXACT_LOCK_IDENTITY_SRI' });
    } catch { missingMetadata.push(item.id); }
  }
  return { status: missingMetadata.length ? 'PARTIAL_VERIFIED_REGISTRY_METADATA' : 'VERIFIED_REGISTRY_DECLARATIONS_NOT_LEGAL_APPROVAL', lockSha256, generatedAt: index.generatedAt, metadata, missingMetadata };
}

export async function runProvenance(root = path.resolve('.'), options = {}) {
  root = path.resolve(root);
  const startedAt = new Date().toISOString();
  const defaultDir = path.join(root, DEFAULT_EVIDENCE_ROOT);
  const remediationDir = path.join(root, 'docs/remediation/continue-2026-12-03/dependency-remediation/provenance');
  const outputDir = options.outputDir === undefined ? defaultDir : path.resolve(root, options.outputDir);
  if (outputDir !== defaultDir && outputDir !== remediationDir) throw new Error('Unapproved dependency provenance output directory');
  const checked = await verifyLock(root); if (checked.findings.length) throw new Error('Manifest/lock mismatch prevents provenance publication');
  const lockText = await readFile(path.join(root, 'pnpm-lock.yaml'), 'utf8'), graph = parseLockGraph(lockText, checked.lock);
  const registry = await collectRegistryMetadata(checked.lock.packages, { ...options, evidenceDir: outputDir });
  const index = { schemaVersion: 'anygrok.registry-index.v1', generatedAt: new Date().toISOString(), lockSha256: checked.lockSha256, packages: registry };
  await saveJson(path.join(outputDir, 'registry-index.json'), index);
  const licenses = { schemaVersion: 'anygrok.license-declarations.v1', generatedAt: index.generatedAt, lockSha256: checked.lockSha256, source: 'Supplemental official registry declaration projections verified by exact name/version/SRI and canonical tarball URL. Not installed metadata, SPDX expression validation, full license texts, publisher authentication, or legal approval.', licenseApproval: 'HUMAN_EXTERNAL_APPROVAL_REQUIRED_NOT_GRANTED', packages: registry.map(item => ({ id: item.id, name: item.name, version: item.version, integrity: item.integrity, license: item.metadata?.license ?? null, legacyLicenses: item.metadata?.legacyLicenses ?? [], repository: item.metadata?.repository ?? null, deprecated: item.metadata?.deprecated ?? null, status: item.status !== 'VERIFIED' ? 'UNKNOWN_NO_VERIFIED_REGISTRY_METADATA' : item.metadata.license || item.metadata.legacyLicenses.length ? 'DECLARED_REGISTRY_METADATA_NOT_APPROVED' : 'UNKNOWN_UNDECLARED', fetchedAt: item.fetchedAt ?? null, evidence: item.evidence ?? null })), unknown: registry.filter(item => item.status !== 'VERIFIED' || (!item.metadata?.license && !item.metadata?.legacyLicenses?.length)).map(item => item.id) };
  await saveJson(path.join(outputDir, 'license-declarations.json'), licenses);
  const { directByPackage, ...graphReport } = graph;
  await saveJson(path.join(outputDir, 'dependency-graph.json'), { ...graphReport, lockSha256: checked.lockSha256, generatedAt: index.generatedAt, directPackages: [...directByPackage].map(([id, scopes]) => ({ id, scopes })) });
  const installedGraph = await captureInstalledGraph(root, outputDir), remoteCi = captureGit(root);
  await saveJson(path.join(outputDir, 'remote-ci.json'), { schemaVersion: 'anygrok.remote-ci-evidence.v1', capturedAt: new Date().toISOString(), lockSha256: checked.lockSha256, ...remoteCi });
  const advisory = await collectAdvisories(checked.lock.packages, graph, checked.lockSha256, outputDir, options);
  await saveJson(path.join(outputDir, 'advisory-review.json'), advisory);
  if (sha256(await readFile(path.join(root, 'pnpm-lock.yaml'))) !== checked.lockSha256) throw new Error('Lock changed during provenance collection; outputs are not current');
  const report = { schemaVersion: 'anygrok.dependency-provenance.v1', status: 'EVIDENCE_GENERATED_REQUIRES_HUMAN_REVIEW', startedAt, completedAt: new Date().toISOString(), hostTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, lockSha256: checked.lockSha256, manifests: checked.manifests, lockedPackages: registry.length, registryVerified: registry.filter(item => item.status === 'VERIFIED').length, registryUnknown: registry.filter(item => item.status !== 'VERIFIED').map(item => ({ id: item.id, error: item.error ?? null })), unknownLicenseDeclarations: licenses.unknown, deprecatedPackages: licenses.packages.filter(item => item.deprecated).map(item => ({ id: item.id, deprecated: item.deprecated })), graph: { snapshotNodes: graph.nodes.length, snapshotEdges: graph.edges.length, importerEdges: graph.importerEdges.length, unresolved: graph.unresolved.length, installedGraph }, advisory: { status: advisory.status, packagesQueried: advisory.packagesQueried, findings: advisory.findings.length, advisoryIds: [...new Set(advisory.findings.map(item => item.advisoryId))], failures: advisory.failures.length }, licenseApproval: licenses.licenseApproval, remoteCi: remoteCi.status, network: { methods: ['GET official registry exact-version metadata', 'POST public OSV querybatch (read-only query)', 'GET public OSV advisory records'], concurrency: 6, timeoutMs: 15000, credentials: 'None; browser/vault/npm auth not read', cache: 'Immutable content-addressed evidence plus resumable validated indexes; no automatic process retry' }, mutationScope: 'This command writes only dependency-provenance documentation/JSON evidence. No package/lock updates, installs, audit fix, virtual environments, Docker/WSL/native DB, cash activity, builds/dist or remote writes.', limits: ['Metadata dist.integrity equality is not tarball byte verification or independent publisher authentication; tarballs are not downloaded.', 'All declarations are evidence, not license approval. Advisory triage, exception acceptance, compatibility changes and risk review remain human/external.', 'The repository has no configured executable remote CI at observation time; no push or remote action was attempted.'] };
  await saveJson(path.join(outputDir, 'status.json'), report);
  return report;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2); if (args.some(arg => !['--offline', '--refresh-registry', '--refresh-advisories'].includes(arg))) throw new Error('Usage: dependency-provenance.mjs [--offline] [--refresh-registry] [--refresh-advisories]');
    const report = await runProvenance(path.resolve('.'), { offline: args.includes('--offline'), refresh: args.includes('--refresh-registry'), refreshAdvisories: args.includes('--refresh-advisories'), onProgress: progress => console.error(JSON.stringify(progress)) });
    console.log(JSON.stringify(report)); if (report.registryUnknown.length || report.advisory.failures) process.exitCode = 2;
  } catch (error) { console.error(JSON.stringify(safeError(error))); process.exitCode = 1; }
}
