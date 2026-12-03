/** Independent read-only original-capture signer; never a native writer or native HTTP reader. */
import {createPrivateKey, type KeyObject} from 'node:crypto';
import {constants, type Stats} from 'node:fs';
import {lstat, open, realpath} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {z} from 'zod';
import {canonicalJson, databaseTrustedEvidenceLookup, openReadOnlyBusinessDatabase, parseEnvelope, windowsPermissions, type TrustedEvidenceLookup} from '@anygrok/db';
import type {PlatformState} from '@anygrok/domain';
import {canonicalNativeJSON, loadNativeRuntimePolicy, NativeSub2ApiClient, readBoundedNativeJSON, runtimeBindingSchema} from '@anygrok/sub2api-adapter';
import {BonusIssueSource} from './bonus-issue-source.js';
import {FileBonusIssueJournal} from './bonus-issue-journal.js';
import type {BonusIssueBinding, BonusIssueJournal} from './bonus-issue-types.js';
import {createNativeSourceAttestorServer, verifyNativeSourceDatabaseRole} from './native-source-attestor.js';

const kind = 'native_bonus_credit_receipt';
const ref = z.string().min(1).max(200).regex(/^[A-Za-z0-9_.:/@-]+$/);
function safePath(value: string): boolean {
 if (!path.isAbsolute(value) || /^[\\/]{2}/.test(value) || value.includes('\0') || value.split(/[\\/]/).some(p => p === '..')) return false;
 const parts = value.slice(path.parse(value).root.length).split(/[\\/]/);
 return parts.length > 1 && parts.every(p => p && p !== '.' && !/[:\x00-\x1f]/.test(p) && !/[. ]$/.test(p) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p) && p.toLowerCase() !== 'node_modules');
}
const absolutePath = z.string().min(1).max(4096).refine(safePath, 'Absolute private local operator path required');
function httpsEndpoint(value: string, pathname: string): boolean {
 try {const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password && u.pathname === pathname && !u.search && !u.hash;} catch {return false;}
}
export const bonusIssueSourceConfigSchema = z.object({
 schema_version: z.literal('anygrok.bonus-issue-source.v1'),
 binding: runtimeBindingSchema.extend({profile: z.literal('bonus_issue')}).strict(),
 issuer: ref, key_id: ref, private_key_path: absolutePath,
 host: z.literal('127.0.0.1'), port: z.number().int().min(1024).max(65535),
 native_base_url: z.string().url().refine(v => httpsEndpoint(v, '/')),
 registry_endpoint: z.string().url().refine(v => httpsEndpoint(v, '/evidence-receipt')),
 runtime_policy_path: absolutePath,
 journal_path: absolutePath.refine(v => v.endsWith('.runtimestate')),
 actor: ref, contract_digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
 credential_version_ref: ref, writer_instance_id: z.uuid(),
 max_capture_age_ms: z.number().int().min(1000).max(300000),
}).strict();
export type BonusIssueSourceConfig = z.infer<typeof bonusIssueSourceConfigSchema>;
const allowedEnvironment = new Set(['NATIVE_SOURCE_DATABASE_URL', 'NATIVE_DATABASE_URL', 'NATIVE_SOURCE_SERVICE_TOKEN', 'NATIVE_SOURCE_REGISTRY_TOKEN', 'NATIVE_SOURCE_BONUS_JOURNAL_HMAC_KEY', 'NATIVE_SOURCE_BONUS_CAPABILITY_PUBLIC_KEYS']);
/** Enumerate names only: check-config never reads a credential value or loads authority files. */
export function parseBonusIssueSourceConfig(input: unknown, env: NodeJS.ProcessEnv = process.env): BonusIssueSourceConfig {
 if (Object.keys(env).some(name => /^(?:NATIVE_|SUB2API_|BONUS_|REFUND_|PAYMENT_)/i.test(name) && !allowedEnvironment.has(name))) throw Error('BONUS_SOURCE_CREDENTIAL_DOMAIN_REJECTED');
 const c = bonusIssueSourceConfigSchema.parse(input);
 if (new Set([c.private_key_path, c.runtime_policy_path, c.journal_path].map(p => path.resolve(p).toLowerCase())).size !== 3) throw Error('BONUS_SOURCE_PATH_ALIAS_REJECTED');
 return Object.freeze({...c, binding: Object.freeze(c.binding)});
}
export interface BonusIssueSourceDependencies {
 readSnapshot(): Promise<PlatformState>;
 lookup: TrustedEvidenceLookup;
 journal: Pick<BonusIssueJournal, 'loadPlan' | 'loadCapture'>;
 publicKeys: Readonly<Record<string, string>>;
 now?: () => string;
 loadPolicy?: typeof loadNativeRuntimePolicy;
}
function issueBinding(c: BonusIssueSourceConfig): BonusIssueBinding {
 return {environment: c.binding.environment, instance: c.binding.instance, epoch: c.binding.epoch, actor: c.actor, contractDigest: c.contract_digest, credentialVersionRef: c.credential_version_ref, writerInstanceId: c.writer_instance_id};
}
/** Reload the signed operator manifest on EVERY authoritative read, including post-proof reads. */
export async function buildBonusIssueSource(config: BonusIssueSourceConfig, deps: BonusIssueSourceDependencies): Promise<BonusIssueSource> {
 const c = parseBonusIssueSourceConfig(config, {}), now = deps.now ?? (() => new Date().toISOString()), load = deps.loadPolicy ?? loadNativeRuntimePolicy;
 let originalManifest: string | undefined;
 const recheck = async () => {
  const loaded = await load(c.runtime_policy_path, 'bonus_issue', deps.publicKeys, {now: now()});
  if (canonicalNativeJSON(loaded.binding) !== canonicalNativeJSON(c.binding) || loaded.policy.base_url !== c.native_base_url || loaded.policy.credential_version_ref !== c.credential_version_ref || loaded.capabilities.scopes.length !== 1 || loaded.capabilities.scopes[0] !== 'native.bonus.issue' || loaded.capabilities.expiresAt <= now() || originalManifest !== undefined && loaded.capabilities.manifestDigest !== originalManifest) throw Error('BONUS_SOURCE_CURRENT_CAPABILITY_REJECTED');
  originalManifest = loaded.capabilities.manifestDigest;
 };
 await recheck();
 return new BonusIssueSource({binding: issueBinding(c), maxCaptureAgeMs: c.max_capture_age_ms, now, lookup: deps.lookup, journal: deps.journal, readSnapshot: async () => {await recheck(); return deps.readSnapshot();}});
}
function sameFile(a: Stats, b: Stats): boolean {return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;}
function privateStat(s: Stats, directory = false): void {
 if (s.isSymbolicLink() || (directory ? !s.isDirectory() : !s.isFile() || s.nlink !== 1 || s.size < 1 || s.size > 65536)) throw Error('BONUS_SOURCE_PRIVATE_KEY_PATH_REJECTED');
 if (process.platform !== 'win32' && ((s.mode & 0o077) !== 0 || typeof process.getuid === 'function' && s.uid !== process.getuid())) throw Error('BONUS_SOURCE_PRIVATE_KEY_PERMISSIONS_REJECTED');
}
async function checkKeyDirectory(file: string): Promise<void> {
 const dir = path.dirname(file); let current = path.parse(dir).root;
 for (const component of dir.slice(current.length).split(path.sep).filter(Boolean)) {current = path.join(current, component); const s = await lstat(current); if (!s.isDirectory() || s.isSymbolicLink()) throw Error('BONUS_SOURCE_PRIVATE_KEY_PATH_REJECTED');}
 if (path.resolve(await realpath(dir)).toLowerCase() !== dir.toLowerCase()) throw Error('BONUS_SOURCE_PRIVATE_KEY_PATH_REJECTED');
 privateStat(await lstat(dir), true);
}
async function readSigningKey(file: string): Promise<KeyObject> {
 await checkKeyDirectory(file);
 const before = await lstat(file); privateStat(before);
 if (process.platform === 'win32') await windowsPermissions([path.dirname(file), file]);
 const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
 const bytes = Buffer.alloc(65537);
 try {
  const opened = await handle.stat(); privateStat(opened);
  if (!sameFile(before, opened)) throw Error('BONUS_SOURCE_PRIVATE_KEY_CHANGED');
  let size = 0;
  while (size < bytes.length) {const result = await handle.read(bytes, size, bytes.length - size, size); if (!result.bytesRead) break; size += result.bytesRead;}
  await checkKeyDirectory(file);
  const after = await lstat(file); privateStat(after);
  if (size !== opened.size || !sameFile(opened, after) || !sameFile(opened, await handle.stat())) throw Error('BONUS_SOURCE_PRIVATE_KEY_CHANGED');
  const key = createPrivateKey(bytes.subarray(0, size));
  if (key.asymmetricKeyType !== 'ed25519') throw Error('BONUS_SOURCE_SIGNING_KEY_TYPE_REJECTED');
  return key;
 } finally {bytes.fill(0); await handle.close();}
}
function required(env: NodeJS.ProcessEnv, key: string): string {
 const value = env[key]; if (!value || value.length > 65536 || /[\r\n\0]/.test(value)) throw Error('BONUS_SOURCE_REQUIRED_CREDENTIAL_MISSING'); return value;
}
export interface BonusIssueSourceService {close(): Promise<void>;}
/** Native URL is approved binding data only. The placeholder has no credentials and cannot fetch. */
export async function serveBonusIssueSource(config: BonusIssueSourceConfig, env: NodeJS.ProcessEnv = process.env, log: (value: unknown) => void = value => console.log(JSON.stringify(value))): Promise<BonusIssueSourceService> {
 const c = parseBonusIssueSourceConfig(config, env);
 const databaseURL = required(env, 'NATIVE_SOURCE_DATABASE_URL'), nativeIdentity = required(env, 'NATIVE_DATABASE_URL');
 const serviceToken = required(env, 'NATIVE_SOURCE_SERVICE_TOKEN'), registryToken = required(env, 'NATIVE_SOURCE_REGISTRY_TOKEN');
 const integrity = required(env, 'NATIVE_SOURCE_BONUS_JOURNAL_HMAC_KEY');
 if (!/^[a-f0-9]{64}$/.test(integrity)) throw Error('BONUS_SOURCE_JOURNAL_KEY_REJECTED');
 const publicKeys = z.record(ref, z.string().min(1).max(16384)).parse(JSON.parse(required(env, 'NATIVE_SOURCE_BONUS_CAPABILITY_PUBLIC_KEYS')));
 if (!Object.keys(publicKeys).length) throw Error('BONUS_SOURCE_CAPABILITY_KEYS_REQUIRED');
 const now = () => new Date().toISOString();
 let db: Awaited<ReturnType<typeof openReadOnlyBusinessDatabase>> | undefined;
 let journal: FileBonusIssueJournal | undefined;
 let client: NativeSub2ApiClient | undefined;
 let server: ReturnType<typeof createNativeSourceAttestorServer> | undefined;
 let closing: Promise<void> | undefined;
 const shutdown = () => {void close().catch(() => {process.exitCode = 1;});};
 const close = (): Promise<void> => closing ??= (async () => {
  process.off('SIGINT', shutdown); process.off('SIGTERM', shutdown);
  try {if (server?.listening) await new Promise<void>((resolve, reject) => {server!.close(e => e ? reject(e) : resolve()); server!.closeIdleConnections();});}
  finally {journal?.close(); client?.close(); await db?.$disconnect();}
 })();
 try {
  const privateKey = await readSigningKey(c.private_key_path);
  db = await openReadOnlyBusinessDatabase(databaseURL, nativeIdentity); // Native identity is compared; never connected.
  await verifyNativeSourceDatabaseRole(db);
  const connection = db;
  const readSnapshot = async (): Promise<PlatformState> => {
   await verifyNativeSourceDatabaseRole(connection);
   const rows = await connection.$queryRaw<Array<{version: number; revision: string; digest: string; payload: unknown}>>`SELECT version,revision::text,digest,payload FROM anygrok_business.runtime_state WHERE id='platform'`;
   if (rows.length !== 1) throw Error('BONUS_SOURCE_AUTHORITATIVE_SNAPSHOT_REQUIRED');
   const r = rows[0]!;
   return parseEnvelope(canonicalJson({format: 'anygrok-runtime-state', version: r.version, revision: r.revision, digest: r.digest, payload: r.payload})).payload;
  };
  if (process.platform === 'win32') await windowsPermissions([path.dirname(c.journal_path), c.journal_path, c.journal_path + '.initialized']);
  const integrityKey = Buffer.from(integrity, 'hex');
  try {journal = await FileBonusIssueJournal.open({filePath: c.journal_path, integrityKey, readOnly: true});} finally {integrityKey.fill(0);}
  const lookup = databaseTrustedEvidenceLookup({$queryRaw: connection.$queryRaw.bind(connection), $executeRaw: async () => {throw Error('BONUS_SOURCE_DATABASE_READ_ONLY');}});
  const source = await buildBonusIssueSource(c, {readSnapshot, lookup, journal, publicKeys, now});
  client = new NativeSub2ApiClient({baseURL: c.native_base_url, profile: 'source-verifier', credentials: {}, operatorNetwork: {allowPrivateNetwork: true, allowInsecureHttp: false}}, async () => {throw Error('BONUS_SOURCE_NATIVE_HTTP_FORBIDDEN');});
  const registryURL = new URL(c.registry_endpoint);
  const probeRegistry = async (kinds: readonly string[]) => {
   if (kinds.length !== 1 || kinds[0] !== kind) throw Error('BONUS_SOURCE_REGISTRY_KIND_REJECTED');
   const response = await fetch(new URL('/source-evidence/ready', registryURL), {method: 'GET', headers: {authorization: 'Bearer ' + registryToken}, redirect: 'error', signal: AbortSignal.timeout(10000)});
   try {
    if (!response.ok) throw Error('BONUS_SOURCE_REGISTRY_UNAVAILABLE');
    const body = z.object({environment: z.string(), capability_kinds: z.array(z.string())}).passthrough().parse(await response.json());
    if (body.environment !== c.binding.environment || !body.capability_kinds.includes(kind)) throw Error('BONUS_SOURCE_REGISTRY_SCOPE_REJECTED');
   } finally {await response.body?.cancel().catch(() => undefined);}
  };
  await source.preflight([kind]); await probeRegistry([kind]);
  server = createNativeSourceAttestorServer({binding: c.binding, allowedKinds: [kind], issuer: c.issuer, keyId: c.key_id, privateKey, serviceToken, registryEndpoint: c.registry_endpoint, now, readSnapshot, client, probeRegistry, bonusIssueSource: source});
  server.requestTimeout = 15000; server.headersTimeout = 10000; server.keepAliveTimeout = 1000;
  await new Promise<void>((resolve, reject) => {server!.once('error', reject); server!.listen(c.port, c.host, () => {server!.off('error', reject); resolve();});});
  process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
  log({status: 'listening-loopback', listen: c.host + ':' + c.port, profile: c.binding.profile, kind, native: 'not-contacted', journal: 'read-only-original-capture'});
  return {close};
 } catch {await close(); throw Error('BONUS_SOURCE_STARTUP_REJECTED');}
}
export interface BonusIssueSourceCLIOptions {
 readJSON?: (file: string) => Promise<unknown>;
 serve?: (config: BonusIssueSourceConfig, env: NodeJS.ProcessEnv, log: (value: unknown) => void) => Promise<BonusIssueSourceService | void>;
 log?: (value: unknown) => void;
}
/** Importing this module starts nothing. Check mode reads only the public configuration JSON. */
export async function runBonusIssueSourceCLI(argv: readonly string[], options: BonusIssueSourceCLIOptions = {}, env: NodeJS.ProcessEnv = process.env): Promise<void> {
 const [mode, file] = argv;
 if (argv.length !== 2 || !['--check-config', '--serve'].includes(mode ?? '') || !file || !safePath(file)) throw Error('Usage: --check-config|--serve <absolute bonus source config>');
 // Reject credential domains before invoking even the public JSON reader.
 if (Object.keys(env).some(name => /^(?:NATIVE_|SUB2API_|BONUS_|REFUND_|PAYMENT_)/i.test(name) && !allowedEnvironment.has(name))) throw Error('BONUS_SOURCE_CREDENTIAL_DOMAIN_REJECTED');
 const config = parseBonusIssueSourceConfig(await (options.readJSON ?? readBoundedNativeJSON)(file), env);
 const log = options.log ?? (value => console.log(JSON.stringify(value)));
 if (mode === '--check-config') {log({status: 'configuration-parsed', ready: false, profile: config.binding.profile, listen: config.host + ':' + config.port, database: 'not-connected', native: 'not-contacted', journal: 'not-opened', signing_key: 'not-read', runtime_policy: 'not-loaded'}); return;}
 await (options.serve ?? serveBonusIssueSource)(config, env, log);
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
 void runBonusIssueSourceCLI(process.argv.slice(2)).catch(() => {console.error('BONUS_SOURCE_CLI_REJECTED'); process.exitCode = 1;});
}
