import {createHash, createHmac, randomUUID, timingSafeEqual} from 'node:crypto';
import {constants, type Stats} from 'node:fs';
import {lstat, open, realpath, rename} from 'node:fs/promises';
import path from 'node:path';
import {SafeFiles, FileLock, fsyncDirectory} from '@anygrok/db';
import {canonicalNativeJSON, type SingleDispatchStore} from '@anygrok/sub2api-adapter';
import {validateBonusIssuePlan, validateBonusIssueCapture, type BonusIssuePlan, type BonusIssueCapture, type BonusIssueJournal} from './bonus-issue-types.js';

const MAX_BYTES = 8 * 1024 * 1024;
const MARKER = 'permanent-original-bonus-issue-journal-v1';
interface JournalState {
 version: 1;
 plans: Record<string, BonusIssuePlan>;
 identities: Record<string, string>;
 dispatches: Record<string, string>;
 captures: Record<string, BonusIssueCapture>;
}
interface JournalFiles {readonly filePath: string; read(target: string, maxBytes: number): Promise<{text: string} | undefined>;}
const emptyJournal = (): JournalState => ({version: 1, plans: {}, identities: {}, dispatches: {}, captures: {}});
function check(ok: unknown, code: string): asserts ok {if (!ok) throw Error(code);}
function hash(value: unknown): string {return createHash('sha256').update(canonicalNativeJSON(value)).digest('hex');}
function sameFile(a: Stats, b: Stats): boolean {return a.dev === b.dev && a.ino === b.ino;}
function privateStat(stat: Stats, directory: boolean): void {
 check(!stat.isSymbolicLink() && (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1), 'BONUS_JOURNAL_UNSAFE_PATH');
 if (process.platform !== 'win32') check((typeof process.getuid !== 'function' || stat.uid === process.getuid()) && (stat.mode & 0o077) === 0, 'BONUS_JOURNAL_UNSAFE_PERMISSIONS');
}
/** SafeFiles.prepare creates missing directories. This read-only lane never calls it,
 * creates files, acquires locks, or changes ACLs. The launcher supplies a read-only ACL. */
class ReadOnlyFiles implements JournalFiles {
 private constructor(readonly filePath: string, private readonly rootPath: string) {}
 static async prepare(filePath: string, rootPath?: string): Promise<ReadOnlyFiles> {
  for (const p of [filePath, rootPath ?? path.dirname(filePath)]) check(p && path.isAbsolute(p) && !p.includes('\0') && !/^[\\/]{2}/.test(p) && !p.split(/[\\/]/).some(v => v === '..'), 'BONUS_JOURNAL_UNSAFE_PATH');
  const target = path.resolve(filePath), root = path.resolve(rootPath ?? path.dirname(target));
  for (const part of target.slice(path.parse(target).root.length).split(path.sep)) check(!/[:\x00-\x1f]/.test(part) && !/[. ]$/.test(part) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part) && part.toLowerCase() !== 'node_modules', 'BONUS_JOURNAL_UNSAFE_PATH');
  const relative = path.relative(root, target);
  check(relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative) && root !== path.parse(root).root && target.endsWith('.runtimestate'), 'BONUS_JOURNAL_UNSAFE_PATH');
  const files = new ReadOnlyFiles(target, root); await files.verify(); return files;
 }
 private async verify(): Promise<void> {
  const directory = path.dirname(this.filePath); let current = path.parse(directory).root;
  for (const part of directory.slice(current.length).split(path.sep).filter(Boolean)) {current = path.join(current, part); const s = await lstat(current); check(!s.isSymbolicLink() && s.isDirectory(), 'BONUS_JOURNAL_UNSAFE_PATH');}
  check(path.resolve(await realpath(directory)).toLowerCase() === directory.toLowerCase(), 'BONUS_JOURNAL_UNSAFE_PATH');
  privateStat(await lstat(this.rootPath), true); privateStat(await lstat(directory), true);
 }
 async read(target: string, maxBytes: number): Promise<{text: string}> {
  check(path.dirname(target) === path.dirname(this.filePath) && path.basename(target).startsWith(path.basename(this.filePath)), 'BONUS_JOURNAL_UNSAFE_PATH');
  await this.verify(); const before = await lstat(target); privateStat(before, false); check(before.size <= maxBytes, 'BONUS_JOURNAL_FULL');
  const h = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
   const opened = await h.stat(); privateStat(opened, false); check(sameFile(before, opened), 'BONUS_JOURNAL_UNSAFE_PATH');
   const bytes = Buffer.alloc(maxBytes + 1); let size = 0;
   while (size < bytes.length) {const r = await h.read(bytes, size, bytes.length - size, size); if (!r.bytesRead) break; size += r.bytesRead;}
   check(size <= maxBytes, 'BONUS_JOURNAL_FULL'); await this.verify(); const after = await lstat(target); privateStat(after, false);
   check(sameFile(opened, after) && opened.size === after.size && size === after.size, 'BONUS_JOURNAL_UNSAFE_PATH');
   return {text: new TextDecoder('utf-8', {fatal: true}).decode(bytes.subarray(0, size))};
  } finally {await h.close();}
 }
}

/** Permanent original-response fence. Windows uses file fsync + atomic rename;
 * Node cannot promise power-loss durable directory metadata there. */
export class FileBonusIssueJournal implements BonusIssueJournal {
 #closed = false;
 #key: Buffer;
 private constructor(private readonly files: JournalFiles, key: Uint8Array, private readonly readOnly: boolean) {this.#key = Buffer.from(key);}
 static async open(o: {filePath: string; integrityKey: Uint8Array; readOnly?: boolean; rootPath?: string}): Promise<FileBonusIssueJournal> {
  check(path.isAbsolute(o.filePath) && o.integrityKey.byteLength === 32 && (o.rootPath === undefined || path.isAbsolute(o.rootPath)), 'BONUS_JOURNAL_CONFIG_REJECTED');
  const files = o.readOnly ? await ReadOnlyFiles.prepare(o.filePath, o.rootPath) : await SafeFiles.prepare(o.filePath, o.rootPath);
  const j = new FileBonusIssueJournal(files, o.integrityKey, o.readOnly === true);
  try {
   if (o.readOnly) await j.#read();
   else await j.#locked(async () => {
    const writable = j.#writable(), exists = await writable.check(files.filePath, true), marker = files.filePath + '.initialized';
    if (exists) {check(await writable.check(marker, true), 'BONUS_JOURNAL_INITIALIZATION_UNKNOWN'); await j.#read(); return;}
    check(!await writable.check(marker, true), 'BONUS_JOURNAL_MISSING_PERMANENT_STATE');
    const h = await writable.create(marker); try {await h.writeFile(MARKER); await h.sync();} finally {await h.close();}
    await fsyncDirectory(path.dirname(marker)); await j.#write(emptyJournal());
   });
   return j;
  } catch (e) {j.close(); throw e;}
 }
 #writable(): SafeFiles {check(!this.readOnly && this.files instanceof SafeFiles && !this.#closed, 'BONUS_JOURNAL_READ_ONLY'); return this.files;}
 #mac(state: JournalState): string {return createHmac('sha256', this.#key).update(canonicalNativeJSON(state)).digest('hex');}
 async #read(): Promise<JournalState> {
  check(!this.#closed, 'BONUS_JOURNAL_CLOSED');
  const marker = await this.files.read(this.files.filePath + '.initialized', 128); check(marker?.text === MARKER, 'BONUS_JOURNAL_INITIALIZATION_UNKNOWN');
  const file = await this.files.read(this.files.filePath, MAX_BYTES); check(file, 'BONUS_JOURNAL_MISSING_PERMANENT_STATE');
  const v = JSON.parse(file.text) as {payload: JournalState; mac: string};
  check(v && v.payload?.version === 1 && typeof v.mac === 'string' && /^[a-f0-9]{64}$/.test(v.mac) && timingSafeEqual(Buffer.from(this.#mac(v.payload), 'hex'), Buffer.from(v.mac, 'hex')), 'BONUS_JOURNAL_INTEGRITY_REJECTED');
  const s = v.payload;
  check(Object.keys(s).sort().join(',') === 'captures,dispatches,identities,plans,version', 'BONUS_JOURNAL_SHAPE_REJECTED');
  for (const key of ['plans', 'identities', 'dispatches', 'captures'] as const) check(s[key] && typeof s[key] === 'object' && !Array.isArray(s[key]), 'BONUS_JOURNAL_SHAPE_REJECTED');
  const identities: Record<string, string> = {};
  for (const [id, value] of Object.entries(s.plans)) {const p = validateBonusIssuePlan(value), identity = hash([p.actor, p.idempotencyKey]); check(id === p.commandId && !Object.hasOwn(identities, identity), 'BONUS_JOURNAL_PLAN_CONFLICT'); identities[identity] = id;}
  check(canonicalNativeJSON(identities) === canonicalNativeJSON(s.identities), 'BONUS_JOURNAL_IDENTITY_CONFLICT');
  for (const [id, value] of Object.entries(s.captures)) {const c = validateBonusIssueCapture(value); check(id === c.plan.commandId && s.plans[id] && hash(s.plans[id]) === hash(c.plan), 'BONUS_JOURNAL_CAPTURE_WITHOUT_RESERVATION');}
  for (const [id, value] of Object.entries(s.dispatches)) check(Object.hasOwn(s.plans, id) && typeof value === 'string' && /^[a-f0-9]{64}$/.test(value), 'BONUS_JOURNAL_DISPATCH_REJECTED');
  return s;
 }
 async #write(state: JournalState): Promise<void> {
  const files = this.#writable(), body = canonicalNativeJSON({payload: state, mac: this.#mac(state)}); check(Buffer.byteLength(body) <= MAX_BYTES, 'BONUS_JOURNAL_FULL');
  const tmp = files.filePath + '.tmp-' + randomUUID(), h = await files.create(tmp), info = await h.stat();
  try {await h.writeFile(body, 'utf8'); await h.sync(); await h.close(); await files.check(files.filePath, true); await rename(tmp, files.filePath); await fsyncDirectory(path.dirname(files.filePath));}
  catch (e) {await h.close().catch(() => {}); await files.removeOwned(tmp, info).catch(() => {}); throw e;}
 }
 async #locked<T>(fn: () => Promise<T>): Promise<T> {
  check(!this.#closed, 'BONUS_JOURNAL_CLOSED'); const lock = await FileLock.acquire(this.#writable(), 5000, 30000);
  try {await lock.assertOwned(); return await fn();} finally {await lock.release();}
 }
 async #mutate<T>(fn: (s: JournalState) => T): Promise<T> {
  this.#writable(); return this.#locked(async () => {const s = await this.#read(), before = hash(s), result = fn(s); if (hash(s) !== before) await this.#write(s); return result;});
 }
 async reservePlan(plan: Readonly<BonusIssuePlan>): Promise<'reserved' | 'duplicate' | 'conflict'> {
  this.#writable(); const p = validateBonusIssuePlan(plan);
  return this.#mutate(s => {const old = s.plans[p.commandId]; if (old) return hash(old) === hash(p) ? 'duplicate' : 'conflict'; const identity = hash([p.actor, p.idempotencyKey]); if (Object.hasOwn(s.identities, identity)) return 'conflict'; s.plans[p.commandId] = p; s.identities[identity] = p.commandId; return 'reserved';});
 }
 async loadPlan(commandId: string): Promise<BonusIssuePlan | undefined> {const s = await this.#read(); return Object.hasOwn(s.plans, commandId) ? structuredClone(s.plans[commandId]) : undefined;}
 async loadCapture(commandId: string): Promise<BonusIssueCapture | undefined> {const s = await this.#read(); return Object.hasOwn(s.captures, commandId) ? structuredClone(s.captures[commandId]) : undefined;}
 async saveCapture(capture: Readonly<BonusIssueCapture>): Promise<void> {
  this.#writable(); const c = validateBonusIssueCapture(capture);
  return this.#mutate(s => {const id = c.plan.commandId, old = s.captures[id]; check(s.plans[id] && hash(s.plans[id]) === hash(c.plan), 'BONUS_JOURNAL_CAPTURE_WITHOUT_RESERVATION'); if (old) {check(hash(old) === hash(c), 'BONUS_JOURNAL_CAPTURE_CONFLICT'); return;} s.captures[id] = c;});
 }
 readonly dispatchStore: SingleDispatchStore = {
  reserve: async op => {
   this.#writable(); const operation = structuredClone(op);
   return this.#mutate(s => {const p = Object.hasOwn(s.plans, operation.operationId) ? s.plans[operation.operationId] : undefined; if (!p || p.actor !== operation.actor || p.idempotencyKey !== operation.idempotencyKey || typeof operation.fingerprint !== 'string' || !operation.fingerprint.length || operation.fingerprint.length > 4096) return 'conflict'; const value = hash(operation), old = s.dispatches[p.commandId]; if (old) return old === value ? 'duplicate' : 'conflict'; s.dispatches[p.commandId] = value; return 'reserved';});
  },
 };
 close(): void {this.#closed = true; this.#key.fill(0);}
}
