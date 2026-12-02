import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { constants, type Dirent, type Stats } from 'node:fs';
import { lstat, mkdir, open, opendir, realpath, rename, statfs, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';

export interface NativeKeyCaptureIdentity {
  operationId: string; keyRefId: string; userId: string; consumerId: string; sessionId: string;
  environment: string; instance: string; epoch: string; credentialVersionRef: string;
  contractDigest: string; intentDigest: string; commandDigest: string; nativeUserId: string;
  nativeName: string; groupId: string; requestedAt: string;
}
export interface NativeKeyCapture {
  nativeKeyId: string; prefix: string; rawResponseDigest: string; secretExpiresAt: string;
  rawReceiptBase64: string; signature: string;
}
export interface NativeKeyCaptureRegistration { evidenceId: string; payloadDigest: string }
export interface NativeKeyCaptureRecord {
  identity: NativeKeyCaptureIdentity; reservedAt: string; capture?: NativeKeyCapture;
  registered?: NativeKeyCaptureRegistration; deliveredAt?: string; expiredAt?: string;
}
export interface NativeKeyCaptureJournal {
  reserve(identity: NativeKeyCaptureIdentity): Promise<'reserved' | 'duplicate' | 'conflict'>;
  load(operationId: string): Promise<NativeKeyCaptureRecord | undefined>;
  commit(operationId: string, capture: NativeKeyCapture & { secret: string }): Promise<void>;
  markRegistered(operationId: string, registration: NativeKeyCaptureRegistration): Promise<void>;
  take(operationId: string, binding: { userId: string; sessionId: string; keyRefId: string }): Promise<string | undefined>;
  close(): void;
}
export interface FileNativeKeyCaptureJournalOptions {
  directory: string; encryptionKey: Uint8Array; now?: () => string; lockTimeoutMs?: number;
}

const SCHEMA = 'anygrok.native-key-capture-journal.v1';
const MAX_RECEIPT = 1024 * 1024;
const MAX_FILE = 2 * 1024 * 1024;
const MAX_RECORDS = 10_000;
const MAX_LIFETIME_MS = 300_000;
const LOCK = '.native-key-capture.lock';
const uuid = z.string().uuid().regex(/^[a-f0-9-]{36}$/);
const sha = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const int64 = z.string().regex(/^[1-9][0-9]{0,18}$/).refine(value => BigInt(value) <= 9223372036854775807n);
const ref = z.string().min(1).max(200).refine(value => !/[\x00-\x1f\x7f]/.test(value));
const time = z.string().datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value)));
const secretSchema = z.string().min(1).max(16_384).refine(value => !/[\x00-\x1f\x7f]/.test(value));
function canonicalBase64(value: string, max: number, encoding: 'base64' | 'base64url', length?: number): boolean {
  if (value.length > Math.ceil(max / 3) * 4 || !value.length) return false;
  const bytes = Buffer.from(value, encoding);
  return bytes.length > 0 && bytes.length <= max && (length === undefined || bytes.length === length) && bytes.toString(encoding) === value;
}
const identitySchema = z.object({
  operationId: uuid, keyRefId: uuid, userId: uuid, consumerId: uuid, sessionId: uuid,
  environment: ref, instance: ref, epoch: ref, credentialVersionRef: ref,
  contractDigest: sha, intentDigest: sha, commandDigest: sha, nativeUserId: int64,
  nativeName: z.string().max(36), groupId: int64, requestedAt: time,
}).strict().refine(value => value.nativeName === 'agk_' + value.operationId.replaceAll('-', ''));
const captureSchema = z.object({
  nativeKeyId: int64,
  prefix: z.string().refine(value => value === '[redacted]' || value.length === 8 && value.endsWith('…') && !/[\r\n]/.test(value)),
  rawResponseDigest: sha, secretExpiresAt: time,
  rawReceiptBase64: z.string().refine(value => canonicalBase64(value, MAX_RECEIPT, 'base64')),
  signature: z.string().refine(value => canonicalBase64(value, 64, 'base64url', 64)),
}).strict();
const registrationSchema = z.object({ evidenceId: uuid, payloadDigest: sha }).strict();
const receiptSchema = z.object({
  schema_version: z.literal('anygrok.evidence-receipt.v1'), event_id: ref, key_id: ref,
  kind: z.literal('native_key_create_receipt'), subject_id: uuid, target_digest: sha,
  payload: z.object({ operation_id: uuid, consumer_id: uuid, native_user_id: int64,
    native_key_id: int64, group_id: int64, marker: z.string().max(36), command_digest: sha, dispatch_id: uuid }).strict(),
  environment: ref, instance: ref, epoch: ref, issued_at: time, expires_at: time,
  source_ref: z.string().regex(/^native-response-sha256:[a-f0-9]{64}$/), simulation: z.literal(false),
}).strict();
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const record = value as Record<string, unknown>;
  return '{' + Object.keys(record).sort().map(key => JSON.stringify(key) + ':' + canonical(record[key])).join(',') + '}';
}
function receipt(capture: NativeKeyCapture) {
  try { return checked(receiptSchema, JSON.parse(Buffer.from(capture.rawReceiptBase64, 'base64').toString('utf8')) as unknown); }
  catch { fail('KEY_JOURNAL_RECEIPT_REJECTED'); }
}
function captureMatches(identity: NativeKeyCaptureIdentity, capture: NativeKeyCapture): boolean {
  try {
    const original = receipt(capture), payload = original.payload;
    return original.subject_id === identity.operationId && original.target_digest === identity.intentDigest
      && original.environment === identity.environment && original.instance === identity.instance && original.epoch === identity.epoch
      && original.source_ref === 'native-response-sha256:' + capture.rawResponseDigest.slice(7)
      && payload.operation_id === identity.operationId && payload.dispatch_id === identity.operationId
      && payload.consumer_id === identity.consumerId && payload.native_user_id === identity.nativeUserId
      && payload.native_key_id === capture.nativeKeyId && payload.group_id === identity.groupId
      && payload.marker === identity.nativeName && payload.command_digest === identity.commandDigest
      && Date.parse(original.issued_at) >= Date.parse(identity.requestedAt)
      && Date.parse(original.expires_at) > Date.parse(original.issued_at)
      && Date.parse(capture.secretExpiresAt) > Date.parse(original.issued_at)
      && Date.parse(capture.secretExpiresAt) <= Date.parse(original.issued_at) + MAX_LIFETIME_MS;
  } catch { return false; }
}
const recordSchema = z.object({
  identity: identitySchema, reservedAt: time, capture: captureSchema.optional(),
  registered: registrationSchema.optional(), deliveredAt: time.optional(), expiredAt: time.optional(),
}).strict();
const storedSchema = z.object({
  schema: z.literal(SCHEMA), operationId: uuid, record: recordSchema,
  secret: secretSchema.optional(), secretDigest: sha.optional(),
}).strict().superRefine((value, context) => {
  const record = value.record;
  const bad = () => context.addIssue({ code: 'custom', message: 'Invalid journal state' });
  if (value.operationId !== record.identity.operationId || Date.parse(record.identity.requestedAt) > Date.parse(record.reservedAt)) bad();
  if (!record.capture) {
    if (record.registered || record.deliveredAt || record.expiredAt || value.secret || value.secretDigest) bad();
    return;
  }
  const expiry = Date.parse(record.capture.secretExpiresAt);
  if (!captureMatches(record.identity, record.capture) || !value.secretDigest) bad();
  const issued = Date.parse(receipt(record.capture).issued_at);
  if (issued < Date.parse(record.reservedAt) || issued > Date.parse(record.reservedAt) + 600_000) bad();
  if (record.registered && record.registered.payloadDigest !== digest(canonical(receipt(record.capture).payload))) bad();
  if (record.deliveredAt && record.expiredAt) bad();
  if (record.deliveredAt && Date.parse(record.deliveredAt) >= expiry) bad();
  if (record.expiredAt && Date.parse(record.expiredAt) < expiry) bad();
  if (record.deliveredAt || record.expiredAt) { if (value.secret !== undefined) bad(); }
  else if (value.secret === undefined || digest(value.secret) !== value.secretDigest) bad();
});
type Stored = z.infer<typeof storedSchema>;
const envelopeSchema = z.object({
  schema: z.literal(SCHEMA), operationId: uuid,
  iv: z.string().refine(value => canonicalBase64(value, 12, 'base64', 12)),
  tag: z.string().refine(value => canonicalBase64(value, 16, 'base64', 16)),
  ciphertext: z.string().refine(value => canonicalBase64(value, MAX_FILE, 'base64')),
}).strict();

/** Validation reason codes contain no keys, receipts, identities, or filesystem paths. */
export class NativeKeyCaptureJournalError extends Error {
  constructor(readonly code: string) { super(code); this.name = 'NativeKeyCaptureJournalError'; }
}
function fail(code: string): never { throw new NativeKeyCaptureJournalError(code); }
function checked<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) fail('KEY_JOURNAL_SCHEMA_REJECTED');
  return parsed.data;
}
function errorCode(error: unknown): string | undefined {
  return error !== null && typeof error === 'object' && 'code' in error ? String(error.code) : undefined;
}
function digest(secret: string): string { return 'sha256:' + createHash('sha256').update(secret).digest('hex'); }
function same(a: unknown, b: unknown): boolean { return JSON.stringify(a) === JSON.stringify(b); }
function sameFile(a: Stats, b: Stats): boolean { return a.dev === b.dev && a.ino === b.ino; }
function safeOwner(stats: Stats, directory: boolean): void {
  if (stats.isSymbolicLink() || (directory ? !stats.isDirectory() : !stats.isFile() || stats.nlink !== 1)) fail('KEY_JOURNAL_UNSAFE_PATH');
  if (process.platform !== 'win32') {
    if (typeof process.getuid === 'function' && stats.uid !== process.getuid()) fail('KEY_JOURNAL_UNSAFE_OWNER');
    if ((stats.mode & 0o077) !== 0) fail('KEY_JOURNAL_UNSAFE_MODE');
  }
}
function aad(operationId: string): Buffer { return Buffer.from(JSON.stringify([SCHEMA, operationId])); }

/**
 * Local, private-directory journal. All record I/O is serialized under the exclusive
 * root lock. A leftover lock is never stolen. No method invokes a remote service.
 * load returns proof metadata only; take is the sole plaintext read API.
 */
export class FileNativeKeyCaptureJournal implements NativeKeyCaptureJournal {
  #key: Buffer;
  #closed = false;
  #queue: Promise<void> = Promise.resolve();
  readonly #directory: string;
  readonly #rootIdentity: Stats;
  readonly #now: () => string;
  readonly #lockTimeoutMs: number;

  private constructor(directory: string, rootIdentity: Stats, options: FileNativeKeyCaptureJournalOptions) {
    this.#directory = directory;
    this.#rootIdentity = rootIdentity;
    this.#key = Buffer.from(options.encryptionKey);
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#lockTimeoutMs = options.lockTimeoutMs ?? 5000;
  }

  static async open(options: FileNativeKeyCaptureJournalOptions): Promise<FileNativeKeyCaptureJournal> {
    if (!options || !(options.encryptionKey instanceof Uint8Array) || options.encryptionKey.byteLength !== 32) fail('KEY_JOURNAL_KEY_REJECTED');
    if (typeof options.directory !== 'string' || !path.isAbsolute(options.directory) || (options.directory.startsWith(String.fromCharCode(92, 92)) || options.directory.startsWith('//')) || options.directory.includes('\0')) fail('KEY_JOURNAL_ROOT_REJECTED');
    if (options.lockTimeoutMs !== undefined && (!Number.isSafeInteger(options.lockTimeoutMs) || options.lockTimeoutMs < 1 || options.lockTimeoutMs > 30_000)) fail('KEY_JOURNAL_LOCK_TIMEOUT_REJECTED');
    const directory = path.resolve(options.directory);
    // Every existing ancestor is inspected before creating only the absent tail.
    const parsed = path.parse(directory);
    let cursor = parsed.root;
    for (const part of path.relative(parsed.root, directory).split(path.sep).filter(Boolean)) {
      cursor = path.join(cursor, part);
      let stats: Stats;
      try { stats = await lstat(cursor); }
      catch (error) {
        if (errorCode(error) !== 'ENOENT') throw error;
        try { await mkdir(cursor, { mode: 0o700 }); } catch (created) { if (errorCode(created) !== 'EEXIST') throw created; }
        stats = await lstat(cursor);
      }
      if (stats.isSymbolicLink() || !stats.isDirectory()) fail('KEY_JOURNAL_UNSAFE_PATH');
    }
    if (path.resolve(await realpath(directory)) !== directory) fail('KEY_JOURNAL_UNSAFE_PATH');
    const rootIdentity = await lstat(directory);
    safeOwner(rootIdentity, true);
    const filesystem = await statfs(directory);
    // NFS, SMB/CIFS, SMB2, CODA and 9P cannot provide this local journal contract.
    if ([0x6969, 0xff534d42, 0xfe534d42, 0x517b, 0x01021997].includes(filesystem.type >>> 0)) fail('KEY_JOURNAL_LOCAL_FILESYSTEM_REQUIRED');
    const journal = new FileNativeKeyCaptureJournal(directory, rootIdentity, options);
    try {
      await journal.#locked(async () => { await journal.#all(); });
      return journal;
    } catch (error) { journal.close(); throw error; }
  }

  close(): void { this.#closed = true; this.#key.fill(0); }
  #assertOpen(): void { if (this.#closed) fail('KEY_JOURNAL_CLOSED'); }
  #clock(): string { return checked(time, this.#now()); }
  async #checkRoot(): Promise<void> {
    const current = await lstat(this.#directory);
    safeOwner(current, true);
    if (!sameFile(current, this.#rootIdentity) || path.resolve(await realpath(this.#directory)) !== this.#directory) fail('KEY_JOURNAL_UNSAFE_PATH');
    let cursor = this.#directory;
    while (path.dirname(cursor) !== cursor) {
      if ((await lstat(cursor)).isSymbolicLink()) fail('KEY_JOURNAL_UNSAFE_PATH');
      cursor = path.dirname(cursor);
    }
  }
  async #syncDirectory(): Promise<void> {
    let handle: FileHandle | undefined;
    try { handle = await open(this.#directory, constants.O_RDONLY); await handle.sync(); }
    catch (error) {
      // Node/Windows does not expose durable directory handles. Never unlink/replace
      // an old record as a fallback when rename or fsync fails.
      if (process.platform !== 'win32' || !['EPERM', 'EISDIR', 'EINVAL', 'ENOTSUP', 'EACCES'].includes(errorCode(error) ?? '')) throw error;
    } finally { await handle?.close(); }
  }
  async #acquire(): Promise<FileHandle> {
    const lockPath = path.join(this.#directory, LOCK);
    const deadline = Date.now() + this.#lockTimeoutMs;
    for (;;) {
      this.#assertOpen();
      await this.#checkRoot();
      try {
        const handle = await open(lockPath, 'wx', 0o600);
        try { safeOwner(await handle.stat(), false); await handle.sync(); await this.#syncDirectory(); }
        catch (error) { await handle.close(); throw error; }
        return handle;
      } catch (error) {
        if (errorCode(error) !== 'EEXIST') throw error;
        try { safeOwner(await lstat(lockPath), false); } catch (observed) { if (errorCode(observed) === 'ENOENT') continue; throw observed; }
        if (Date.now() >= deadline) fail('KEY_JOURNAL_LOCK_TIMEOUT');
        await delay(Math.min(10, Math.max(1, deadline - Date.now())));
      }
    }
  }
  async #locked<T>(run: () => Promise<T>): Promise<T> {
    this.#assertOpen();
    const previous = this.#queue;
    let release!: () => void;
    this.#queue = new Promise<void>(resolve => { release = resolve; });
    await previous;
    let lock: FileHandle | undefined;
    try {
      this.#assertOpen();
      lock = await this.#acquire();
      await this.#checkRoot();
      return await run();
    } finally {
      try {
        if (lock) {
          const current = await lstat(path.join(this.#directory, LOCK));
          safeOwner(current, false);
          if (!sameFile(current, await lock.stat())) fail('KEY_JOURNAL_LOCK_REPLACED');
          await lock.close();
          lock = undefined;
          await unlink(path.join(this.#directory, LOCK));
          await this.#syncDirectory();
        }
      } finally { await lock?.close(); release(); }
    }
  }
  async #read(operationId: string): Promise<Stored | undefined> {
    const filename = path.join(this.#directory, operationId + '.json');
    let before: Stats;
    try { before = await lstat(filename); } catch (error) { if (errorCode(error) === 'ENOENT') return undefined; throw error; }
    safeOwner(before, false);
    if (before.size < 1 || before.size > MAX_FILE) fail('KEY_JOURNAL_FILE_SIZE_REJECTED');
    const handle = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    let bytes: Buffer | undefined;
    let plain: Buffer | undefined;
    try {
      const opened = await handle.stat(); safeOwner(opened, false);
      if (!sameFile(before, opened) || opened.size !== before.size || opened.size < 1 || opened.size > MAX_FILE) fail('KEY_JOURNAL_UNSAFE_PATH');
      bytes = Buffer.alloc(opened.size + 1);
      let offset = 0;
      while (offset < bytes.length) {
        const result = await handle.read(bytes, offset, bytes.length - offset, offset);
        if (!result.bytesRead) break;
        offset += result.bytesRead;
      }
      if (offset !== opened.size || !sameFile(opened, await lstat(filename))) fail('KEY_JOURNAL_FILE_CHANGED');
      const envelope = checked(envelopeSchema, JSON.parse(bytes.subarray(0, offset).toString('utf8')) as unknown);
      if (envelope.operationId !== operationId) fail('KEY_JOURNAL_AUTHENTICATION_FAILED');
      this.#assertOpen();
      const decipher = createDecipheriv('aes-256-gcm', this.#key, Buffer.from(envelope.iv, 'base64'));
      decipher.setAAD(aad(operationId)); decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
      plain = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]);
      const stored = checked(storedSchema, JSON.parse(plain.toString('utf8')) as unknown);
      if (stored.operationId !== operationId) fail('KEY_JOURNAL_AUTHENTICATION_FAILED');
      return stored;
    } catch (error) {
      if (error instanceof NativeKeyCaptureJournalError) throw error;
      fail('KEY_JOURNAL_AUTHENTICATION_FAILED');
    } finally { bytes?.fill(0); plain?.fill(0); await handle.close(); }
  }
  async #write(stored: Stored): Promise<void> {
    checked(storedSchema, stored);
    this.#assertOpen();
    const plain = Buffer.from(JSON.stringify(stored));
    let encrypted: Buffer;
    const iv = randomBytes(12);
    try {
      const cipher = createCipheriv('aes-256-gcm', this.#key, iv); cipher.setAAD(aad(stored.operationId));
      const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
      encrypted = Buffer.from(JSON.stringify({ schema: SCHEMA, operationId: stored.operationId, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') }));
    } finally { plain.fill(0); }
    if (encrypted.length > MAX_FILE) fail('KEY_JOURNAL_FILE_SIZE_REJECTED');
    await this.#checkRoot();
    const destination = path.join(this.#directory, stored.operationId + '.json');
    try { safeOwner(await lstat(destination), false); } catch (error) { if (errorCode(error) !== 'ENOENT') throw error; }
    const temporary = path.join(this.#directory, '.tmp-' + randomUUID());
    const handle = await open(temporary, 'wx', 0o600);
    try { safeOwner(await handle.stat(), false); await handle.writeFile(encrypted); await handle.sync(); }
    finally { encrypted.fill(0); await handle.close(); }
    this.#assertOpen();
    await this.#checkRoot();
    // Atomic replacement only. In particular no unlink-old fallback on Windows.
    await rename(temporary, destination);
    await this.#syncDirectory();
  }
  async #all(): Promise<NativeKeyCaptureIdentity[]> {
    const records: NativeKeyCaptureIdentity[] = [];
    const keys = new Set<string>();
    let bytes = 0, cleaned = false;
    const entries: Dirent[] = [];
    // Finish bounded enumeration before expiry renames or temp cleanup change
    // the directory, so a newly renamed tombstone cannot appear twice.
    for await (const entry of await opendir(this.#directory)) {
      if (entries.length >= MAX_RECORDS * 2 + 1) fail('KEY_JOURNAL_CAPACITY_REJECTED');
      entries.push(entry);
    }
    for (const entry of entries) {
      const filename = path.join(this.#directory, entry.name);
      if (entry.name === LOCK) continue;
      if (/^\.tmp-[a-f0-9-]{36}$/.test(entry.name)) {
        // Only uncommitted encrypted temps may be removed. Never promote them:
        // the permanent reservation still forbids replay after a partial commit.
        safeOwner(await lstat(filename), false); await unlink(filename); cleaned = true; continue;
      }
      const id = entry.name.endsWith('.json') ? entry.name.slice(0, -5) : '';
      if (!uuid.safeParse(id).success || !entry.isFile()) fail('KEY_JOURNAL_UNSAFE_PATH');
      bytes += (await lstat(filename)).size;
      if (bytes > 64 * 1024 * 1024) fail('KEY_JOURNAL_CAPACITY_REJECTED');
      const stored = await this.#read(id);
      if (!stored || keys.has(stored.record.identity.keyRefId)) fail('KEY_JOURNAL_KEY_REF_CONFLICT');
      await this.#expire(stored);
      keys.add(stored.record.identity.keyRefId); records.push(stored.record.identity);
      if (records.length > MAX_RECORDS) fail('KEY_JOURNAL_CAPACITY_REJECTED');
    }
    if (cleaned) await this.#syncDirectory();
    return records;
  }
  async #expire(stored: Stored): Promise<void> {
    const now = this.#clock();
    if (stored.secret !== undefined && stored.record.capture && Date.parse(now) >= Date.parse(stored.record.capture.secretExpiresAt)) {
      delete stored.secret; stored.record.expiredAt = now; await this.#write(stored);
    }
  }
  async reserve(identity: NativeKeyCaptureIdentity): Promise<'reserved' | 'duplicate' | 'conflict'> {
    const parsed = checked(identitySchema, identity);
    return this.#locked(async () => {
      const records = await this.#all();
      const previous = records.find(value => value.operationId === parsed.operationId);
      if (previous) return same(previous, parsed) ? 'duplicate' : 'conflict';
      if (records.some(value => value.keyRefId === parsed.keyRefId)) return 'conflict';
      if (records.length >= MAX_RECORDS) fail('KEY_JOURNAL_CAPACITY_REJECTED');
      const reservedAt = this.#clock();
      if (Date.parse(parsed.requestedAt) > Date.parse(reservedAt)) fail('KEY_JOURNAL_TIME_REJECTED');
      await this.#write({ schema: SCHEMA, operationId: parsed.operationId, record: { identity: parsed, reservedAt } });
      return 'reserved';
    });
  }
  async load(operationId: string): Promise<NativeKeyCaptureRecord | undefined> {
    const id = checked(uuid, operationId);
    return this.#locked(async () => {
      const stored = await this.#read(id);
      if (!stored) return undefined;
      await this.#expire(stored);
      const record = stored.record;
      return { identity: structuredClone(record.identity), reservedAt: record.reservedAt,
        ...(record.capture ? { capture: structuredClone(record.capture) } : {}),
        ...(record.registered ? { registered: structuredClone(record.registered) } : {}),
        ...(record.deliveredAt ? { deliveredAt: record.deliveredAt } : {}),
        ...(record.expiredAt ? { expiredAt: record.expiredAt } : {}) };
    });
  }
  async commit(operationId: string, input: NativeKeyCapture & { secret: string }): Promise<void> {
    const id = checked(uuid, operationId);
    const { secret, ...captureInput } = checked(captureSchema.extend({ secret: secretSchema }).strict(), input);
    const capture = checked(captureSchema, captureInput);
    return this.#locked(async () => {
      const stored = await this.#read(id);
      if (!stored) fail('KEY_JOURNAL_RESERVATION_REQUIRED');
      if (stored.record.capture) {
        const a = Buffer.from(stored.secretDigest ?? ''), b = Buffer.from(digest(secret));
        if (!same(stored.record.capture, capture) || a.length !== b.length || !timingSafeEqual(a, b)) fail('KEY_JOURNAL_CAPTURE_CONFLICT');
        await this.#expire(stored); return;
      }
      const now = Date.parse(this.#clock()), expiry = Date.parse(capture.secretExpiresAt);
      if (!captureMatches(stored.record.identity, capture)) fail('KEY_JOURNAL_RECEIPT_REJECTED');
      const issued = Date.parse(receipt(capture).issued_at);
      if (expiry <= now || issued > now || issued < Date.parse(stored.record.reservedAt) || issued > Date.parse(stored.record.reservedAt) + 600_000) fail('KEY_JOURNAL_TIME_REJECTED');
      if (capture.prefix !== '[redacted]' && capture.prefix !== secret.slice(0, 7) + '…') fail('KEY_JOURNAL_PREFIX_REJECTED');
      stored.record.capture = capture; stored.secret = secret; stored.secretDigest = digest(secret);
      await this.#write(stored);
    });
  }
  async markRegistered(operationId: string, registration: NativeKeyCaptureRegistration): Promise<void> {
    const id = checked(uuid, operationId), parsed = checked(registrationSchema, registration);
    return this.#locked(async () => {
      const stored = await this.#read(id);
      if (!stored?.record.capture) fail('KEY_JOURNAL_CAPTURE_REQUIRED');
      if (parsed.payloadDigest !== digest(canonical(receipt(stored.record.capture).payload))) fail('KEY_JOURNAL_ACK_REJECTED');
      if (stored.record.registered) {
        if (!same(stored.record.registered, parsed)) fail('KEY_JOURNAL_REGISTRATION_CONFLICT');
        await this.#expire(stored); return;
      }
      await this.#expire(stored);
      stored.record.registered = parsed; await this.#write(stored);
    });
  }
  async take(operationId: string, binding: { userId: string; sessionId: string; keyRefId: string }): Promise<string | undefined> {
    const id = checked(uuid, operationId);
    const parsed = checked(z.object({ userId: uuid, sessionId: uuid, keyRefId: uuid }).strict(), binding);
    return this.#locked(async () => {
      const stored = await this.#read(id);
      if (!stored) return undefined;
      await this.#expire(stored);
      const identity = stored.record.identity;
      if (identity.userId !== parsed.userId || identity.sessionId !== parsed.sessionId || identity.keyRefId !== parsed.keyRefId || !stored.record.registered || stored.secret === undefined) return undefined;
      const secret = stored.secret;
      stored.record.deliveredAt = this.#clock(); delete stored.secret;
      await this.#write(stored);
      this.#assertOpen();
      return secret;
    });
  }
}
