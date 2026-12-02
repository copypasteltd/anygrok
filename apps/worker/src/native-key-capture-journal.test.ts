import { afterEach, describe, expect, it } from 'vitest';
import { createDecipheriv, createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { chmod, copyFile, link, lstat, mkdir, mkdtemp, open, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { FileNativeKeyCaptureJournal, type NativeKeyCapture, type NativeKeyCaptureIdentity } from './native-key-capture-journal.js';

const NOW = '2026-12-02T12:00:00.000Z';
const SCHEMA = 'anygrok.native-key-capture-journal.v1';
const secret = 'sk_synthetic_invalid_012a0c84ce037c91aea98065be95d1a1';
const roots: string[] = [];
const journals: FileNativeKeyCaptureJournal[] = [];
const { privateKey } = generateKeyPairSync('ed25519');
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const object = value as Record<string, unknown>;
  return '{' + Object.keys(object).sort().map(key => JSON.stringify(key) + ':' + canonical(object[key])).join(',') + '}';
}
const hash = (value: string) => 'sha256:' + createHash('sha256').update(value).digest('hex');
function identity(): NativeKeyCaptureIdentity {
  const operationId = randomUUID();
  return { operationId, keyRefId: randomUUID(), userId: randomUUID(), consumerId: randomUUID(), sessionId: randomUUID(),
    environment: 'synthetic', instance: 'round5-local', epoch: 'e1', credentialVersionRef: 'approved-delegation-v1',
    contractDigest: hash('contract'), intentDigest: hash('intent'), commandDigest: hash('command'),
    nativeUserId: '9223372036854775807', nativeName: 'agk_' + operationId.replaceAll('-', ''), groupId: '101', requestedAt: NOW };
}
function capture(id: NativeKeyCaptureIdentity, issued = NOW) {
  const rawResponseDigest = hash('native-response');
  const payload = { operation_id: id.operationId, consumer_id: id.consumerId, native_user_id: id.nativeUserId,
    native_key_id: '9007199254740993', group_id: id.groupId, marker: id.nativeName, command_digest: id.commandDigest, dispatch_id: id.operationId };
  const receipt = { schema_version: 'anygrok.evidence-receipt.v1', event_id: hash(canonical([id.operationId, rawResponseDigest])), key_id: 'synthetic-ed25519',
    kind: 'native_key_create_receipt', subject_id: id.operationId, target_digest: id.intentDigest, payload,
    environment: id.environment, instance: id.instance, epoch: id.epoch, issued_at: issued,
    expires_at: new Date(Date.parse(issued) + 86400000).toISOString(), source_ref: 'native-response-sha256:' + rawResponseDigest.slice(7), simulation: false };
  const raw = Buffer.from(canonical(receipt));
  const value: NativeKeyCapture & { secret: string } = { nativeKeyId: payload.native_key_id, prefix: secret.slice(0, 7) + '…', rawResponseDigest,
    secretExpiresAt: new Date(Date.parse(issued) + 300000).toISOString(), rawReceiptBase64: raw.toString('base64'), signature: sign(null, raw, privateKey).toString('base64url'), secret };
  return { value, registration: { evidenceId: randomUUID(), payloadDigest: hash(canonical(payload)) }, receipt };
}
async function fixture() {
  const base = await mkdtemp(path.join(os.tmpdir(), 'anygrok-key-journal-')); roots.push(base);
  const directory = path.join(base, 'journal'), key = randomBytes(32), id = identity();
  let now = NOW;
  const connect = async (options: { key?: Uint8Array; timeout?: number } = {}) => {
    const journal = await FileNativeKeyCaptureJournal.open({ directory, encryptionKey: options.key ?? key, now: () => now, lockTimeoutMs: options.timeout ?? 2000 });
    journals.push(journal); return journal;
  };
  const journal = await connect();
  return { base, directory, key, id, journal, connect, setNow: (value: string) => { now = value; },
    filename: path.join(directory, id.operationId + '.json'), binding: { userId: id.userId, sessionId: id.sessionId, keyRefId: id.keyRefId },
    original: capture(id) };
}
async function committed(f: Awaited<ReturnType<typeof fixture>>, register = true) {
  await f.journal.reserve(f.id); await f.journal.commit(f.id.operationId, f.original.value);
  if (register) await f.journal.markRegistered(f.id.operationId, f.original.registration);
}
async function decrypted(f: Awaited<ReturnType<typeof fixture>>) {
  const envelope = JSON.parse(await readFile(f.filename, 'utf8')) as { iv: string; tag: string; ciphertext: string };
  const decipher = createDecipheriv('aes-256-gcm', f.key, Buffer.from(envelope.iv, 'base64'));
  decipher.setAAD(Buffer.from(JSON.stringify([SCHEMA, f.id.operationId]))); decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]).toString('utf8')) as Record<string, unknown>;
}
function child(f: Awaited<ReturnType<typeof fixture>>, action: 'reserve' | 'take'): Promise<string> {
  const moduleUrl = pathToFileURL(path.resolve('apps/worker/src/native-key-capture-journal.ts')).href;
  const script = 'import {FileNativeKeyCaptureJournal} from ' + JSON.stringify(moduleUrl) + ';' +
    'const j=await FileNativeKeyCaptureJournal.open({directory:process.env.JOURNAL_TEST_ROOT,encryptionKey:Buffer.from(process.env.JOURNAL_TEST_KEY,"hex"),now:()=>"' + NOW + '",lockTimeoutMs:5000});' +
    'try{const id=JSON.parse(process.env.JOURNAL_TEST_ID);const r=await j.' + (action === 'reserve' ? 'reserve(id)' : 'take(id.operationId,{userId:id.userId,sessionId:id.sessionId,keyRefId:id.keyRefId})') + ';process.stdout.write(JSON.stringify(' + (action === 'take' ? 'r===undefined?"none":"winner"' : 'r') + '));}finally{j.close();}';
  return new Promise((resolve, reject) => {
    const processChild = spawn(process.execPath, ['--experimental-transform-types', '--input-type=module', '--eval', script], {
      cwd: path.resolve('.'), env: { ...process.env, JOURNAL_TEST_ROOT: f.directory, JOURNAL_TEST_KEY: f.key.toString('hex'), JOURNAL_TEST_ID: JSON.stringify(f.id) }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', errors = '';
    const timer = setTimeout(() => { processChild.kill(); reject(new Error('child timeout')); }, 15_000);
    processChild.stdout.on('data', value => { output += String(value); }); processChild.stderr.on('data', value => { errors += String(value); });
    processChild.once('error', error => { clearTimeout(timer); reject(error); });
    processChild.once('close', code => { clearTimeout(timer); code === 0 ? resolve(JSON.parse(output) as string) : reject(new Error('child failed: ' + errors)); });
  });
}
afterEach(async () => { for (const journal of journals.splice(0)) journal.close(); for (const base of roots.splice(0)) await rm(base, { recursive: true, force: true }); });

describe('FileNativeKeyCaptureJournal actual local files', () => {
  it('keeps unknown and permanently reserved operations distinct after reopen', async () => {
    const f = await fixture(); expect(await f.journal.load(randomUUID())).toBeUndefined(); expect(await f.journal.reserve(f.id)).toBe('reserved');
    f.journal.close(); f.setNow('2036-12-02T12:00:00.000Z'); const next = await f.connect();
    expect(await next.reserve(f.id)).toBe('duplicate'); expect(await next.load(f.id.operationId)).toEqual({ identity: f.id, reservedAt: NOW });
    expect(await next.take(f.id.operationId, f.binding)).toBeUndefined();
  });
  it('makes every immutable identity change a conflict and keeps reserved bytes unchanged', async () => {
    const f = await fixture(); await f.journal.reserve(f.id); const original = await readFile(f.filename);
    const changes: Partial<NativeKeyCaptureIdentity>[] = [ { keyRefId: randomUUID() }, { userId: randomUUID() }, { consumerId: randomUUID() }, { sessionId: randomUUID() },
      { environment: 'other' }, { instance: 'other' }, { epoch: 'e2' }, { credentialVersionRef: 'rotated' }, { contractDigest: hash('other') },
      { intentDigest: hash('other') }, { commandDigest: hash('other') }, { nativeUserId: '4' }, { groupId: '201' }, { requestedAt: '2026-12-02T11:59:59.000Z' } ];
    for (const change of changes) expect(await f.journal.reserve({ ...f.id, ...change })).toBe('conflict');
    expect(await readFile(f.filename)).toEqual(original);
  });
  it('serializes concurrent same-operation reserves across instances', async () => {
    const f = await fixture(), second = await f.connect(); const results = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? second : f.journal).reserve(f.id)));
    expect(results.filter(value => value === 'reserved')).toHaveLength(1); expect(results.filter(value => value === 'duplicate')).toHaveLength(11);
  });
  it('serializes different operations sharing a key reference', async () => {
    const f = await fixture(), second = await f.connect(), other = { ...identity(), keyRefId: f.id.keyRefId };
    expect((await Promise.all([f.journal.reserve(f.id), second.reserve(other)])).sort()).toEqual(['conflict', 'reserved']);
    expect((await readdir(f.directory)).filter(name => name.endsWith('.json'))).toHaveLength(1);
  });
  it('writes the entire sensitive payload with AES256GCM and returns metadata only', async () => {
    const f = await fixture(); await committed(f); const bytes = await readFile(f.filename, 'utf8');
    for (const value of [secret, f.id.userId, f.id.sessionId, f.id.commandDigest, f.original.value.rawReceiptBase64, f.original.value.signature, f.original.value.nativeKeyId]) expect(bytes).not.toContain(value);
    expect((await decrypted(f)).secret).toBe(secret);
    // Reopen discards an encrypted uncommitted crash temp, retaining the proof.
    const orphan = path.join(f.directory, '.tmp-' + randomUUID()); await copyFile(f.filename, orphan);
    await f.connect(); expect((await readdir(f.directory)).some(name => name.startsWith('.tmp-'))).toBe(false);
    const loaded = await f.journal.load(f.id.operationId);
    expect(loaded?.capture).toEqual((({ secret: _secret, ...proof }) => proof)(f.original.value)); expect(JSON.stringify(loaded)).not.toContain(secret);
    loaded!.identity.userId = randomUUID(); expect((await f.journal.load(f.id.operationId))?.identity).toEqual(f.id);
  });
  it('restores an undelivered secret on restart before original expiry', async () => {
    const f = await fixture(); await committed(f); f.journal.close(); f.setNow('2026-12-02T12:04:59.999Z');
    const next = await f.connect(); expect(await next.take(f.id.operationId, f.binding)).toBe(secret); expect(await next.take(f.id.operationId, f.binding)).toBeUndefined();
  });
  it('returns exactly one secret from concurrent instances and persists tombstone first', async () => {
    const f = await fixture(); await committed(f); const second = await f.connect();
    const values = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? second : f.journal).take(f.id.operationId, f.binding)));
    expect(values.filter(value => value === secret)).toHaveLength(1); expect(values.filter(value => value === undefined)).toHaveLength(9);
    const stored = await decrypted(f); expect(stored).not.toHaveProperty('secret'); expect((stored.record as Record<string, unknown>).deliveredAt).toBe(NOW);
    f.journal.close(); second.close(); const next = await f.connect(); expect(await next.take(f.id.operationId, f.binding)).toBeUndefined();
  });
  it('does not consume for a different original user, session or key reference', async () => {
    const f = await fixture(); await committed(f);
    for (const field of ['userId', 'sessionId', 'keyRefId'] as const) expect(await f.journal.take(f.id.operationId, { ...f.binding, [field]: randomUUID() })).toBeUndefined();
    expect((await f.journal.load(f.id.operationId))?.deliveredAt).toBeUndefined(); expect(await f.journal.take(f.id.operationId, f.binding)).toBe(secret);
  });
  it('requires capture and original registration before delivery', async () => {
    const f = await fixture(); await f.journal.reserve(f.id);
    await expect(f.journal.markRegistered(f.id.operationId, f.original.registration)).rejects.toThrow('KEY_JOURNAL_CAPTURE_REQUIRED');
    await f.journal.commit(f.id.operationId, f.original.value); expect(await f.journal.take(f.id.operationId, f.binding)).toBeUndefined();
    await f.journal.markRegistered(f.id.operationId, f.original.registration); expect(await f.journal.take(f.id.operationId, f.binding)).toBe(secret);
  });
  it('expires at the exact five minute boundary and retains proof on reopen', async () => {
    const f = await fixture(); await committed(f); f.journal.close(); f.setNow('2026-12-02T12:05:00.000Z');
    const next = await f.connect(); const record = await next.load(f.id.operationId);
    expect(record?.expiredAt).toBe('2026-12-02T12:05:00.000Z'); expect(record?.capture).toBeDefined(); expect(record?.registered).toEqual(f.original.registration);
    expect(await next.take(f.id.operationId, f.binding)).toBeUndefined(); expect(await decrypted(f)).not.toHaveProperty('secret'); expect(await next.reserve(f.id)).toBe('duplicate');
  });
  it('commit retries are byte-for-byte noops even after delivery and never restore secret', async () => {
    const f = await fixture(); await committed(f); const initial = await readFile(f.filename); f.setNow('2026-12-02T12:01:00.000Z');
    await f.journal.commit(f.id.operationId, f.original.value); expect(await readFile(f.filename)).toEqual(initial);
    await f.journal.take(f.id.operationId, f.binding); const delivered = await readFile(f.filename);
    await f.journal.commit(f.id.operationId, f.original.value); expect(await readFile(f.filename)).toEqual(delivered); expect(await f.journal.take(f.id.operationId, f.binding)).toBeUndefined();
  });
  it('rejects changed original capture or secret including retimed expiry', async () => {
    const f = await fixture(); await committed(f); const bytes = await readFile(f.filename);
    for (const change of [{ secret: secret + '-other' }, { nativeKeyId: '7' }, { rawResponseDigest: hash('other') }, { prefix: '[redacted]' },
      { secretExpiresAt: '2026-12-02T12:04:00.000Z' }, { signature: randomBytes(64).toString('base64url') }]) await expect(f.journal.commit(f.id.operationId, { ...f.original.value, ...change })).rejects.toThrow('KEY_JOURNAL_CAPTURE_CONFLICT');
    expect(await readFile(f.filename)).toEqual(bytes);
  });
  it('anchors TTL to original issued_at after a slow POST and bounds reservation delay', async () => {
    const f = await fixture(); await f.journal.reserve(f.id); const slow = capture(f.id, '2026-12-02T12:00:02.000Z'); f.setNow('2026-12-02T12:00:02.000Z');
    await f.journal.commit(f.id.operationId, slow.value); await f.journal.markRegistered(f.id.operationId, slow.registration);
    expect((await f.journal.load(f.id.operationId))?.capture?.secretExpiresAt).toBe('2026-12-02T12:05:02.000Z');
    const late = await fixture(); await late.journal.reserve(late.id); late.setNow('2026-12-02T12:10:00.001Z');
    await expect(late.journal.commit(late.id.operationId, capture(late.id, '2026-12-02T12:10:00.001Z').value)).rejects.toThrow('KEY_JOURNAL_TIME_REJECTED');
  });
  it('does not renew expiry by replaying a matching commit after expiration', async () => {
    const f = await fixture(); await committed(f); f.setNow('2026-12-02T12:06:00.000Z'); await f.journal.commit(f.id.operationId, f.original.value);
    const bytes = await readFile(f.filename); await f.journal.commit(f.id.operationId, f.original.value); expect(await readFile(f.filename)).toEqual(bytes);
    expect((await f.journal.load(f.id.operationId))?.expiredAt).toBe('2026-12-02T12:06:00.000Z'); expect(await f.journal.take(f.id.operationId, f.binding)).toBeUndefined();
  });
  it('rejects fake digest acknowledgements and conflicting registration', async () => {
    const f = await fixture(); await committed(f, false);
    await expect(f.journal.markRegistered(f.id.operationId, { ...f.original.registration, payloadDigest: hash('fake') })).rejects.toThrow('KEY_JOURNAL_ACK_REJECTED');
    await f.journal.markRegistered(f.id.operationId, f.original.registration); const bytes = await readFile(f.filename);
    await f.journal.markRegistered(f.id.operationId, f.original.registration); expect(await readFile(f.filename)).toEqual(bytes);
    await expect(f.journal.markRegistered(f.id.operationId, { ...f.original.registration, evidenceId: randomUUID() })).rejects.toThrow('KEY_JOURNAL_REGISTRATION_CONFLICT');
  });
  it('rejects malformed identities, noncanonical IDs, overflow and unknown fields', async () => {
    const f = await fixture();
    for (const patch of [{ operationId: '../escape' }, { operationId: f.id.operationId.toUpperCase() }, { nativeUserId: '01' }, { groupId: '9223372036854775808' },
      { commandDigest: 'a'.repeat(64) }, { nativeName: 'agk_' + f.id.operationId }, { requestedAt: 'invalid' }, { extra: 'no' }]) await expect(f.journal.reserve({ ...f.id, ...patch })).rejects.toThrow('KEY_JOURNAL_SCHEMA_REJECTED');
    expect((await readdir(f.directory))).toEqual([]);
  });
  it('requires reservation and strict bounded capture encoding', async () => {
    const f = await fixture(); await expect(f.journal.commit(f.id.operationId, f.original.value)).rejects.toThrow('KEY_JOURNAL_RESERVATION_REQUIRED'); await f.journal.reserve(f.id);
    for (const patch of [{ signature: f.original.value.signature + '=' }, { signature: randomBytes(63).toString('base64url') },
      { rawReceiptBase64: f.original.value.rawReceiptBase64 + '\n' }, { rawReceiptBase64: Buffer.alloc(1048577).toString('base64') }, { secret: '' }, { extra: 'no' }]) await expect(f.journal.commit(f.id.operationId, { ...f.original.value, ...patch })).rejects.toThrow('KEY_JOURNAL_SCHEMA_REJECTED');
    await expect(f.journal.commit(f.id.operationId, { ...f.original.value, secretExpiresAt: '2026-12-02T12:05:00.001Z' })).rejects.toThrow('KEY_JOURNAL_RECEIPT_REJECTED');
    expect((await f.journal.load(f.id.operationId))?.capture).toBeUndefined();
  });
  it('rejects AES ciphertext, tag and schema tampering without returning secret', async () => {
    const f = await fixture(); await committed(f); const bytes = await readFile(f.filename, 'utf8');
    for (const field of ['ciphertext', 'tag', 'schema']) {
      const envelope = JSON.parse(bytes) as Record<string, string>;
      if (field === 'schema') envelope.schema = SCHEMA + '-changed'; else { const data = Buffer.from(envelope[field]!, 'base64'); data[0] = data[0]! ^ 1; envelope[field] = data.toString('base64'); }
      await writeFile(f.filename, JSON.stringify(envelope)); await expect(f.journal.take(f.id.operationId, f.binding)).rejects.toThrow();
    }
    await writeFile(f.filename, bytes); expect(await f.journal.take(f.id.operationId, f.binding)).toBe(secret);
  });
  it('authenticates operationId in GCM AAD and rejects a different master key', async () => {
    const f = await fixture(); await committed(f); const envelope = JSON.parse(await readFile(f.filename, 'utf8')) as Record<string, string>;
    const other = randomUUID(); envelope.operationId = other; const otherPath = path.join(f.directory, other + '.json'); await writeFile(otherPath, JSON.stringify(envelope), { mode: 0o600 });
    await expect(f.journal.load(other)).rejects.toThrow('KEY_JOURNAL_AUTHENTICATION_FAILED'); await rm(otherPath);
    await expect(f.connect({ key: randomBytes(32) })).rejects.toThrow('KEY_JOURNAL_AUTHENTICATION_FAILED'); expect(await f.journal.take(f.id.operationId, f.binding)).toBe(secret);
  });
  it('uses wx locking across processes for reserve and exactly one take winner', async () => {
    const f = await fixture(); expect((await Promise.all([child(f, 'reserve'), child(f, 'reserve')])).sort()).toEqual(['duplicate', 'reserved']);
    await f.journal.commit(f.id.operationId, f.original.value); await f.journal.markRegistered(f.id.operationId, f.original.registration);
    expect((await Promise.all([child(f, 'take'), child(f, 'take')])).sort()).toEqual(['none', 'winner']); expect(await f.journal.take(f.id.operationId, f.binding)).toBeUndefined();
  });
  it('never takes over an old root lock or removes it on close', async () => {
    const f = await fixture(); const lockPath = path.join(f.directory, '.native-key-capture.lock'); const lock = await open(lockPath, 'wx', 0o600); await lock.close();
    await expect(f.connect({ timeout: 30 })).rejects.toThrow('KEY_JOURNAL_LOCK_TIMEOUT'); f.journal.close(); expect((await lstat(lockPath)).isFile()).toBe(true);
    expect(await readdir(f.directory)).toEqual(['.native-key-capture.lock']);
  });
  it('rejects relative and network roots, invalid keys and unsafe path replacement', async () => {
    const f = await fixture();
    for (const directory of ['relative', '//server/share/journal', String.fromCharCode(92, 92) + 'server' + String.fromCharCode(92) + 'share']) await expect(FileNativeKeyCaptureJournal.open({ directory, encryptionKey: f.key })).rejects.toThrow('KEY_JOURNAL_ROOT_REJECTED');
    await expect(FileNativeKeyCaptureJournal.open({ directory: f.directory, encryptionKey: randomBytes(31) })).rejects.toThrow('KEY_JOURNAL_KEY_REJECTED');
    await rename(f.directory, f.directory + '-original'); await mkdir(f.directory, { mode: 0o700 });
    await expect(f.journal.reserve(f.id)).rejects.toThrow('KEY_JOURNAL_UNSAFE_PATH');
  });
  it('rejects symlink or Windows junction roots and symlink ancestors', async () => {
    const f = await fixture(), junction = path.join(f.base, 'linked'); await symlink(f.directory, junction, process.platform === 'win32' ? 'junction' : 'dir');
    for (const directory of [junction, path.join(junction, 'child')]) await expect(FileNativeKeyCaptureJournal.open({ directory, encryptionKey: f.key })).rejects.toThrow('KEY_JOURNAL_UNSAFE_PATH');
    expect(await readdir(f.directory)).toEqual([]);
  });
  it('rejects hardlinked record and lock files, preserving original bytes', async () => {
    const f = await fixture(); await committed(f); const external = path.join(f.base, 'hardlink'); await link(f.filename, external); const bytes = await readFile(external);
    await expect(f.journal.load(f.id.operationId)).rejects.toThrow('KEY_JOURNAL_UNSAFE_PATH'); expect(await readFile(external)).toEqual(bytes);
    await rm(external); const lockPath = path.join(f.directory, '.native-key-capture.lock'); await writeFile(external, '', { mode: 0o600 }); await link(external, lockPath);
    await expect(f.journal.load(f.id.operationId)).rejects.toThrow('KEY_JOURNAL_UNSAFE_PATH');
  });
  it('copies and zeroes only its owned master key; close preserves records and enforces private modes', async () => {
    const f = await fixture(); const keyCopy = Buffer.from(f.key); await committed(f); f.journal.close(); f.journal.close();
    expect(f.key).toEqual(keyCopy); await expect(f.journal.load(f.id.operationId)).rejects.toThrow('KEY_JOURNAL_CLOSED'); expect((await lstat(f.filename)).isFile()).toBe(true);
    if (process.platform !== 'win32') { expect((await lstat(f.filename)).mode & 0o077).toBe(0); await chmod(f.filename, 0o644); await expect(f.connect()).rejects.toThrow('KEY_JOURNAL_UNSAFE_MODE'); }
    else { const next = await f.connect(); expect(await next.take(f.id.operationId, f.binding)).toBe(secret); }
  });
});
