import { execFile } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, unlink, utimes, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileKeySecretStore, type FileKeySecretStoreOptions, type KeySecretMetadata, type KeySecretScope } from './key-secret-store.js';

const execute = promisify(execFile);
const digest = (value: string): string => createHash('sha256').update(value).digest('hex');
const keyName = (scope: KeySecretScope): string => 'key-' + digest(scope.operationId) + '.secret.json';
const allow = async (): Promise<boolean> => true;
const iso = (ms: number): string => new Date(ms).toISOString();

describe('FileKeySecretStore real private filesystem', () => {
    let parent: string, root: string, key: Buffer, now: number, scope: KeySecretScope, secret: string;
    let stores: FileKeySecretStore[];
    const opened = async (options: FileKeySecretStoreOptions = {}): Promise<FileKeySecretStore> => {
        const store = await FileKeySecretStore.open(root, key, { now: () => now, ...options }); stores.push(store); return store;
    };
    const blob = async (): Promise<any> => JSON.parse(await readFile(path.join(root, keyName(scope)), 'utf8'));
    const put = (store: FileKeySecretStore): Promise<KeySecretMetadata> => store.putOnce({ ...scope, secret });
    const rewrite = async (value: any, authenticate = false): Promise<void> => {
        if (authenticate) {
            const authKey = createHmac('sha256', key).update('anygrok.key-secret.auth.v1').digest();
            try { value.mac = createHmac('sha256', authKey).update('anygrok.key-secret.record.v1\0').update(keyName(scope)).update('\0').update(JSON.stringify(value.body)).digest('hex'); }
            finally { authKey.fill(0); }
        }
        await writeFile(path.join(root, keyName(scope)), JSON.stringify(value), { mode: 0o600 });
    };
    beforeEach(async () => {
        parent = await mkdtemp(path.join(tmpdir(), 'anygrok-key-secret-')); root = path.join(parent, 'private');
        key = randomBytes(32); secret = randomBytes(48).toString('base64url'); now = Date.parse('2026-12-03T00:00:00.000Z'); stores = [];
        scope = { operationId: randomUUID(), keyRefId: randomUUID(), userId: randomUUID(), consumerId: randomUUID(), sessionId: randomUUID(), namespace: { environment: 'test', instance: 'native-1', epoch: 'epoch-1' }, nativeKeyId: '9223372036854775807' };
    });
    afterEach(async () => {
        stores.forEach(s => s.close()); key.fill(0);
        // All paths are freshly-created test roots owned by this test, never caller input.
        await rm(parent, { recursive: true, force: true });
    });

    it('encrypts only secret bytes and returns safe default-120s metadata', async () => {
        const store = await opened(), metadata = await put(store);
        expect(metadata).toEqual({ ...scope, createdAt: iso(now), expiresAt: iso(now + 120_000), state: 'available' });
        expect('secret' in metadata || 'fingerprint' in metadata).toBe(false);
        for (const name of await readdir(root)) {
            const content = await readFile(path.join(root, name), 'utf8');
            expect(content.includes(secret) || content.includes(key.toString('hex'))).toBe(false);
            const stat = await lstat(path.join(root, name)); expect(stat.isFile() && stat.nlink === 1).toBe(true);
            if (process.platform !== 'win32') expect(stat.mode & 0o077).toBe(0);
        }
        expect(await store.ready()).toBe(true);
    });
    it('recovers with the same injected key after restart before expiry', async () => {
        const first = await opened(); await put(first); first.close(); now += 90_000;
        const second = await opened(); expect((await second.consume(scope, allow)) === secret).toBe(true);
    });
    it('writes a permanent cipher-free tombstone before successful delivery and simulated caller crash', async () => {
        const first = await opened(); await put(first);
        expect((await first.consume(scope, allow)) === secret).toBe(true);
        const persisted = await blob(); expect(persisted.body.metadata.state).toBe('consumed'); expect('cipher' in persisted.body).toBe(false);
        // Caller discards the response/crashes: no acknowledgement or release reopens delivery.
        first.close(); const second = await opened(); expect(await second.consume(scope, allow)).toBeUndefined();
        expect((await put(second)).state).toBe('consumed');
    });
    it('serializes two store instances so concurrent consume returns plaintext exactly once', async () => {
        const a = await opened(), b = await opened(); await put(a);
        let entered!: () => void, release!: () => void;
        const inside = new Promise<void>(r => { entered = r; }), gate = new Promise<void>(r => { release = r; });
        const authorize = vi.fn(async () => { entered(); await gate; return true; });
        const first = a.consume(scope, authorize); await inside;
        const second = b.consume(scope, authorize); release();
        const values = await Promise.all([first, second]);
        expect(values.filter(v => v === secret)).toHaveLength(1); expect(values.filter(v => v === undefined)).toHaveLength(1); expect(authorize).toHaveBeenCalledTimes(1);
    });
    it('duplicate put preserves original metadata and ciphertext without renewing timestamps', async () => {
        const store = await opened(), original = await put(store), bytes = await readFile(path.join(root, keyName(scope)), 'utf8'); now += 60_000;
        const duplicate = await store.putOnce({ ...scope, secret, createdAt: iso(now), expiresAt: iso(now + 120_000) });
        expect(duplicate).toEqual(original); expect(await readFile(path.join(root, keyName(scope)), 'utf8')).toBe(bytes);
    });
    it('rejects secret replacement and conflicting original identity, retaining the original secret', async () => {
        const store = await opened(); await put(store);
        await expect(store.putOnce({ ...scope, secret: secret + 'different' })).rejects.toMatchObject({ code: 'CONFLICT' });
        for (const replacement of [{ keyRefId: randomUUID() }, { sessionId: randomUUID() }, { userId: randomUUID() }, { consumerId: randomUUID() }, { nativeKeyId: '1' }, { namespace: { ...scope.namespace, epoch: 'epoch-2' } }]) {
            await expect(store.putOnce({ ...scope, ...replacement, secret })).rejects.toMatchObject({ code: 'CONFLICT' });
        }
        expect((await store.consume(scope, allow)) === secret).toBe(true);
    });
    it('mismatched UUID session, user, consumer, key-reference and native-key scopes never authorize', async () => {
        const store = await opened(); await put(store); const authorize = vi.fn(allow);
        for (const replacement of [{ operationId: randomUUID() }, { sessionId: randomUUID() }, { userId: randomUUID() }, { consumerId: randomUUID() }, { keyRefId: randomUUID() }, { nativeKeyId: '1' }]) expect(await store.consume({ ...scope, ...replacement }, authorize)).toBeUndefined();
        expect(authorize).not.toHaveBeenCalled(); expect((await store.consume(scope, authorize)) === secret).toBe(true);
    });
    it('environment, instance and epoch namespaces are all exact and independent', async () => {
        const store = await opened(); await put(store); const authorize = vi.fn(allow);
        for (const name of ['environment', 'instance', 'epoch'] as const) expect(await store.consume({ ...scope, namespace: { ...scope.namespace, [name]: 'other' } }, authorize)).toBeUndefined();
        expect(authorize).not.toHaveBeenCalled(); expect((await store.consume(scope, allow)) === secret).toBe(true);
    });
    it('requires true asynchronous authority, freezes detached safe metadata, and preserves denied delivery', async () => {
        const store = await opened(); const metadata = await put(store);
        await expect(store.consume(scope, async m => {
            expect(m).toEqual(metadata); expect(Object.isFrozen(m) && Object.isFrozen(m.namespace)).toBe(true);
            expect('secret' in m || 'fingerprint' in m).toBe(false); return false;
        })).resolves.toBeUndefined();
        expect((await store.consume(scope, allow)) === secret).toBe(true);
    });
    it('sanitizes thrown authorization errors and never mistakes them for consent', async () => {
        const store = await opened(); await put(store);
        let error: unknown; try { await store.consume(scope, async () => { throw new Error(secret); }); } catch (e) { error = e; }
        expect(error).toMatchObject({ code: 'IO' }); expect(String(error).includes(secret)).toBe(false);
        expect((await store.consume(scope, allow)) === secret).toBe(true);
    });
    it('rechecks expiry after awaited authority and scrubs before any plaintext can return', async () => {
        const store = await opened(); await put(store);
        expect(await store.consume(scope, async () => { now += 120_000; return true; })).toBeUndefined();
        expect((await blob()).body.metadata.state).toBe('expired'); expect('cipher' in (await blob()).body).toBe(false);
    });
    it('expires at the exact boundary and retains original identity forever across clock rollback/restart', async () => {
        const store = await opened(); const original = await put(store); now += 120_000;
        expect(await store.expire()).toBe(1); expect(await store.expire()).toBe(0); store.close();
        now -= 120_000; const second = await opened();
        expect(await second.consume(scope, allow)).toBeUndefined();
        expect(await put(second)).toEqual({ ...original, state: 'expired' });
        expect('cipher' in (await blob()).body).toBe(false);
    });
    it('expired duplicate cannot restore ciphertext or replace native identity', async () => {
        const store = await opened(); const original = await put(store); now += 120_001;
        expect(await put(store)).toEqual({ ...original, state: 'expired' });
        await expect(store.putOnce({ ...scope, secret, nativeKeyId: '1', createdAt: iso(now) })).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(await store.consume(scope, allow)).toBeUndefined();
    });
    it('has a configurable bounded TTL with 300 seconds as the hard maximum', async () => {
        const store = await opened({ ttlMs: 300_000 }); expect((await put(store)).expiresAt).toBe(iso(now + 300_000));
        await expect(store.putOnce({ ...scope, operationId: randomUUID(), secret, expiresAt: iso(now + 300_001) })).rejects.toMatchObject({ code: 'INPUT' });
        for (const ttlMs of [0, -1, 300_001, 1.5, NaN]) await expect(FileKeySecretStore.open(root, key, { ttlMs })).rejects.toMatchObject({ code: 'CONFIGURATION' });
    });
    it('rejects already expired, future-created, over-window and noncanonical timestamp inputs', async () => {
        const store = await opened();
        for (const times of [{ expiresAt: iso(now) }, { createdAt: iso(now + 1) }, { expiresAt: iso(now + 120_001) }, { createdAt: '2026-12-03T00:00:00Z' }, { expiresAt: 'not-a-time' }]) await expect(store.putOnce({ ...scope, secret, ...times })).rejects.toMatchObject({ code: 'INPUT' });
        expect(await store.consume(scope, allow)).toBeUndefined();
    });
    it('validates canonical exact UUIDs, positive int64 IDs and safe complete namespaces', async () => {
        const store = await opened();
        for (const invalid of [{ userId: 'user' }, { operationId: '../escape' }, { sessionId: scope.sessionId.toUpperCase() }, { nativeKeyId: '0' }, { nativeKeyId: '-1' }, { nativeKeyId: '01' }, { nativeKeyId: '9223372036854775808' }, { nativeKeyId: 1 }, { namespace: { ...scope.namespace, epoch: '../epoch' } }, { namespace: { environment: 'test', instance: 'x' } }]) await expect(store.putOnce({ ...scope, secret, ...invalid } as any)).rejects.toMatchObject({ code: 'INPUT' });
        expect(await store.consume(scope, allow)).toBeUndefined();
    });
    it('bounds UTF8 secret bytes without creating a plaintext/partial record', async () => {
        const store = await opened();
        for (const oversized of ['', 'x'.repeat(16_385), '界'.repeat(5_462)]) await expect(store.putOnce({ ...scope, secret: oversized })).rejects.toMatchObject({ code: 'INPUT' });
        expect((await readdir(root)).filter(n => n.startsWith('key-'))).toHaveLength(0);
        secret = '界'.repeat(5_461); await put(store); expect((await store.consume(scope, allow)) === secret).toBe(true);
    });
    it('persists dispatch reservations separately even without a captured secret and never releases', async () => {
        const first = await opened(), fp = digest(randomUUID());
        expect(await first.reserve(scope.operationId, fp)).toBe('reserved'); first.close(); now += 365 * 86_400_000;
        const second = await opened(); expect(await second.reserve(scope.operationId, fp)).toBe('duplicate'); expect(await second.reserve(scope.operationId, digest(randomUUID()))).toBe('conflict');
        expect(await second.expire()).toBe(0); expect(await second.reserve(scope.operationId, fp)).toBe('duplicate');
        await expect(second.reserve(scope.operationId, 'sha256:' + fp)).rejects.toMatchObject({ code: 'INPUT' });
        expect((await readdir(root)).filter(n => n.endsWith('.fence.json'))).toHaveLength(1);
    });
    it('serializes competing dispatch reservations across two independent store objects', async () => {
        const a = await opened(), b = await opened(), fp = digest(randomUUID());
        const results = await Promise.all([a.reserve(scope.operationId, fp), b.reserve(scope.operationId, fp)]);
        expect(results.sort()).toEqual(['duplicate', 'reserved']);
    });
    it('rejects a different master key before a restarted instance can reserve or consume', async () => {
        const store = await opened(); await put(store); const wrong = randomBytes(32);
        try { await expect(FileKeySecretStore.open(root, wrong)).rejects.toMatchObject({ code: 'INTEGRITY' }); } finally { wrong.fill(0); }
        expect((await store.consume(scope, allow)) === secret).toBe(true);
    });
    it('authenticates metadata/ciphertext, prevents tampering and file swaps without authorizing', async () => {
        const store = await opened(); await put(store); const original = await blob(), authorize = vi.fn(allow);
        const changed = structuredClone(original); changed.body.metadata.sessionId = randomUUID(); await rewrite(changed);
        await expect(store.consume(scope, authorize)).rejects.toMatchObject({ code: 'INTEGRITY' }); expect(authorize).not.toHaveBeenCalled();
        await rewrite(original); const modifiedCipher = structuredClone(original); modifiedCipher.body.cipher.tag = '0'.repeat(32); await rewrite(modifiedCipher);
        await expect(store.consume(scope, authorize)).rejects.toMatchObject({ code: 'INTEGRITY' }); expect(authorize).not.toHaveBeenCalled();
        await rewrite(original); expect((await store.consume(scope, allow)) === secret).toBe(true);
    });
    it('permanently burns a delivery BEFORE a GCM failure even if its envelope MAC is valid', async () => {
        const store = await opened(); await put(store); const invalidGcm = await blob(); invalidGcm.body.cipher.tag = '0'.repeat(32); await rewrite(invalidGcm, true);
        await expect(store.consume(scope, allow)).rejects.toMatchObject({ code: 'INTEGRITY' });
        expect((await blob()).body.metadata.state).toBe('consumed'); expect('cipher' in (await blob()).body).toBe(false);
        store.close(); expect(await (await opened()).consume(scope, allow)).toBeUndefined();
    });
    it('does not return plaintext if the tombstone target is replaced during authorization', async () => {
        const store = await opened(); await put(store); const original = await blob();
        await expect(store.consume(scope, async () => { await rewrite(original); return true; })).rejects.toMatchObject({ code: 'CONFLICT' });
        expect((await blob()).body.metadata.state).toBe('available');
    });
    it('refuses record symlinks and hardlinks instead of reading/replacing through them', async () => {
        const store = await opened(); await put(store); const file = path.join(root, keyName(scope)), outside = path.join(parent, 'outside');
        await rename(file, outside); await symlink(outside, file, 'file');
        await expect(store.consume(scope, allow)).rejects.toMatchObject({ code: 'UNSAFE_PATH' });
        await unlink(file); await link(outside, file); expect((await lstat(file)).nlink).toBe(2);
        await expect(store.consume(scope, allow)).rejects.toMatchObject({ code: 'UNSAFE_PATH' });
        await unlink(file); await rename(outside, file); expect((await store.consume(scope, allow)) === secret).toBe(true);
    });
    it('requires an absolute private root and rejects symlinked roots or ancestors', async () => {
        await expect(FileKeySecretStore.open('relative-private', key)).rejects.toMatchObject({ code: 'CONFIGURATION' });
        await expect(FileKeySecretStore.open(path.join(parent, '..', 'outside') + path.sep + '..' + path.sep + 'x', key)).rejects.toMatchObject({ code: 'CONFIGURATION' });
        const store = await opened(); store.close(); const alias = path.join(parent, 'alias'); await symlink(root, alias, process.platform === 'win32' ? 'junction' : 'dir');
        await expect(FileKeySecretStore.open(alias, key)).rejects.toMatchObject({ code: 'UNSAFE_PATH' });
        await expect(FileKeySecretStore.open(path.join(alias, 'nested'), key)).rejects.toMatchObject({ code: 'UNSAFE_PATH' });
    });
    it('rejects unsafe real ACL/mode changes without silently repairing an existing private root', async () => {
        const store = await opened(); await put(store);
        if (process.platform === 'win32') {
            const target = path.join(root, keyName(scope));
            const script = "$a=Get-Acl -LiteralPath '" + target.replaceAll("'", "''") + "';$sid=New-Object System.Security.Principal.SecurityIdentifier('S-1-1-0');$r=New-Object System.Security.AccessControl.FileSystemAccessRule($sid,'Read','Allow');$a.AddAccessRule($r);Set-Acl -LiteralPath '" + target.replaceAll("'", "''") + "' -AclObject $a";
            await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: 10_000, maxBuffer: 8_192 });
        } else await chmod(root, 0o755);
        await expect(store.consume(scope, allow)).rejects.toMatchObject({ code: 'UNSAFE_PERMISSIONS' });
        if (process.platform !== 'win32') await chmod(root, 0o700);
    });
    it('bounds malformed files, refuses uncertain stale locks, and never steals live ownership', async () => {
        const store = await opened({ lockTimeoutMs: 60 }); await put(store);
        await writeFile(path.join(root, keyName(scope)), 'x'.repeat(32_769));
        await expect(store.consume(scope, allow)).rejects.toMatchObject({ code: 'LIMIT' });
        const lock = path.join(root, 'store.lock');
        for (const body of ['{}', JSON.stringify({ v: 1, host: hostname(), pid: process.pid, nonce: randomUUID(), createdAt: Date.now() - 100_000 })]) {
            await writeFile(lock, body, { mode: 0o600 }); await utimes(lock, new Date(0), new Date(0));
            await expect(store.reserve(randomUUID(), digest(randomUUID()))).rejects.toMatchObject({ code: 'LOCK_TIMEOUT' });
            expect(await readFile(lock, 'utf8')).toBe(body); await unlink(lock);
        }
    });
    it('closed instances reject every method and closing during authority cannot leak plaintext', async () => {
        const store = await opened(); await put(store);
        await expect(store.consume(scope, async () => { store.close(); return true; })).rejects.toMatchObject({ code: 'CLOSED' });
        await expect(store.ready()).rejects.toMatchObject({ code: 'CLOSED' });
        await expect(store.reserve(scope.operationId, digest(randomUUID()))).rejects.toMatchObject({ code: 'CLOSED' });
        await expect(put(store)).rejects.toMatchObject({ code: 'CLOSED' }); await expect(store.expire()).rejects.toMatchObject({ code: 'CLOSED' });
        await expect(store.consume(scope, allow)).rejects.toMatchObject({ code: 'CLOSED' });
        store.close(); expect((await (await opened()).consume(scope, allow)) === secret).toBe(true);
    });
});
