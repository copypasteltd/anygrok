import { execFile } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import { lstat, mkdir, open, opendir, realpath, rename, unlink, type FileHandle } from 'node:fs/promises';
import { hostname } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

/** Trusted executor configuration, never an inferred browser-request namespace. */
export interface KeySecretNamespace { environment: string; instance: string; epoch: string }
export interface KeySecretScope {
    operationId: string;
    keyRefId: string;
    userId: string;
    consumerId: string;
    sessionId: string;
    namespace: KeySecretNamespace;
    /** Canonical positive signed-int64 decimal, never a JavaScript number. */
    nativeKeyId: string;
}
export interface KeySecretMetadata extends KeySecretScope {
    createdAt: string;
    expiresAt: string;
    state: 'available' | 'consumed' | 'expired';
}
export interface KeySecretPut extends KeySecretScope { secret: string; createdAt?: string; expiresAt?: string }
export interface FileKeySecretStoreOptions {
    now?: () => number;
    /** Default/maximum window for this store: 120s by default, never above 300s. */
    ttlMs?: number;
    lockTimeoutMs?: number;
}
export type KeySecretAuthorizer = (metadata: Readonly<KeySecretMetadata>) => Promise<boolean>;
export type KeySecretReservation = 'reserved' | 'duplicate' | 'conflict';
export type KeySecretStoreErrorCode = 'CONFIGURATION' | 'INPUT' | 'CLOSED' | 'UNSAFE_PATH' | 'UNSAFE_PERMISSIONS' | 'LIMIT' | 'INTEGRITY' | 'CONFLICT' | 'LOCK_TIMEOUT' | 'LOCK_LOST' | 'IO';
export class KeySecretStoreError extends Error {
    constructor(readonly code: KeySecretStoreErrorCode) { super('Key secret store rejected (' + code + ').'); this.name = 'KeySecretStoreError'; }
}

const DEFAULT_TTL_MS = 120_000, MAX_TTL_MS = 300_000;
const MAX_SECRET_BYTES = 16_384, MAX_RECORD_BYTES = 32_768, MAX_DIRECTORY_ENTRIES = 8_192;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HEX_256 = /^[0-9a-f]{64}$/;
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const FILE_NAME = /^(?:store[.]identity[.]json|store[.]lock(?:[.]reap)?|key-[a-f0-9]{64}[.]secret[.]json|operation-[a-f0-9]{64}[.]fence[.]json|txn-[0-9a-f-]{36}[.]tmp)$/;
const execute = promisify(execFile);
function fail(code: KeySecretStoreErrorCode): never { throw new KeySecretStoreError(code); }
const hasCode = (e: unknown, code: string): boolean => typeof e === 'object' && e !== null && 'code' in e && e.code === code;
const identity = (a: Stats, b: Stats): boolean => a.dev === b.dev && a.ino === b.ino;
const unchanged = (a: Stats, b: Stats): boolean => identity(a, b) && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const keys = (value: Record<string, unknown>, expected: string[]): boolean => Object.keys(value).sort().join(',') === expected.slice().sort().join(',');
const hash = (value: string): string => createHash('sha256').update(value).digest('hex');

function scopeOf(value: unknown): KeySecretScope {
    if (!object(value) || !['operationId', 'keyRefId', 'userId', 'consumerId', 'sessionId'].every(k => typeof value[k] === 'string' && UUID.test(value[k] as string))) fail('INPUT');
    if (!object(value.namespace) || !keys(value.namespace, ['environment', 'instance', 'epoch']) || !Object.values(value.namespace).every(v => typeof v === 'string' && TOKEN.test(v))) fail('INPUT');
    if (typeof value.nativeKeyId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(value.nativeKeyId) || BigInt(value.nativeKeyId) > 9223372036854775807n) fail('INPUT');
    return {
        operationId: value.operationId as string, keyRefId: value.keyRefId as string,
        userId: value.userId as string, consumerId: value.consumerId as string, sessionId: value.sessionId as string,
        namespace: { environment: value.namespace.environment as string, instance: value.namespace.instance as string, epoch: value.namespace.epoch as string },
        nativeKeyId: value.nativeKeyId,
    };
}
function timestamp(value: unknown): number {
    if (typeof value !== 'string') fail('INPUT');
    const ms = Date.parse(value);
    if (!Number.isSafeInteger(ms) || ms < 0 || new Date(ms).toISOString() !== value) fail('INPUT');
    return ms;
}
function safeStat(stat: Stats, directory = false): void {
    if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)) fail('UNSAFE_PATH');
    if (process.platform !== 'win32' && ((typeof process.getuid === 'function' && stat.uid !== process.getuid()) || (stat.mode & 0o077) !== 0)) fail('UNSAFE_PERMISSIONS');
}
/** Same native ACL policy as db/safe-files. chmod is NOT Windows ACL enforcement. */
async function privateAcl(paths: string[], secureNewDirectory = false): Promise<void> {
    if (process.platform !== 'win32' || !paths.length) return;
    const encoded = Buffer.from(JSON.stringify(paths), 'utf8').toString('base64');
    const script = [
        "$ErrorActionPreference = 'Stop'",
        "$paths = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('INPUT')) | ConvertFrom-Json",
        '$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User',
        "$trusted = @($user.Value, 'S-1-5-18', 'S-1-5-32-544')",
        'foreach ($target in $paths) {',
        '  if (SECURE) {',
        '    $acl = New-Object System.Security.AccessControl.DirectorySecurity',
        '    $acl.SetOwner($user)',
        '    $acl.SetAccessRuleProtection($true, $false)',
        '    foreach ($sid in $trusted) {',
        '      $id = New-Object System.Security.Principal.SecurityIdentifier($sid)',
        "      $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($id, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')",
        '      $acl.AddAccessRule($rule)',
        '    }',
        '    Set-Acl -LiteralPath $target -AclObject $acl',
        '  }',
        '  $acl = Get-Acl -LiteralPath $target',
        '  $owner = $acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value',
        "  if ($trusted -notcontains $owner) { throw 'Unsafe owner' }",
        '  foreach ($rule in $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])) {',
        "    if ($rule.AccessControlType -eq 'Allow' -and $trusted -notcontains $rule.IdentityReference.Value -and ([int]$rule.FileSystemRights -band 2097151) -ne 0) { throw 'Untrusted access' }",
        '  }',
        '}',
        "[Console]::Write('PRIVATE')",
    ].join('\n').replace('INPUT', encoded).replace('SECURE', secureNewDirectory ? '$true' : '$false');
    // Only base64 paths enter this fixed program, never credentials or shell input.
    try {
        const result = await execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: 10_000, maxBuffer: 8_192 });
        if (result.stdout.trim() !== 'PRIVATE') fail('UNSAFE_PERMISSIONS');
    } catch { fail('UNSAFE_PERMISSIONS'); }
}
async function syncDirectory(directory: string): Promise<void> {
    // Node/Windows cannot fsync directories. No power-loss directory-metadata claim there.
    if (process.platform === 'win32') return;
    const handle = await open(directory, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try { await handle.sync(); } finally { await handle.close(); }
}
function normalizeRoot(raw: string): string {
    if (typeof raw !== 'string' || !path.isAbsolute(raw) || raw.includes('\0') || /^[\\/]{2}/.test(raw) || raw.split(/[\\/]/).includes('..')) fail('CONFIGURATION');
    const root = path.resolve(raw), components = root.slice(path.parse(root).root.length).split(path.sep);
    if (root === path.parse(root).root || components.some(p => /[:\x00-\x1f]/.test(p) || /[. ]$/.test(p) || p.toLowerCase() === 'node_modules' || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p))) fail('CONFIGURATION');
    return root;
}
async function walkRoot(root: string, create: boolean): Promise<Stats> {
    let current = path.parse(root).root;
    for (const component of root.slice(current.length).split(path.sep).filter(Boolean)) {
        current = path.join(current, component);
        let stat: Stats;
        try { stat = await lstat(current); }
        catch (e) {
            if (!create || !hasCode(e, 'ENOENT')) throw e;
            try { await mkdir(current, { mode: 0o700 }); await privateAcl([current], true); }
            catch (mkdirError) { if (!hasCode(mkdirError, 'EEXIST')) throw mkdirError; }
            stat = await lstat(current);
        }
        if (stat.isSymbolicLink() || !stat.isDirectory()) fail('UNSAFE_PATH');
    }
    const resolved = path.resolve(await realpath(root));
    if (process.platform === 'win32' ? resolved.toLowerCase() !== root.toLowerCase() : resolved !== root) fail('UNSAFE_PATH');
    const stat = await lstat(root); safeStat(stat, true); return stat;
}
interface ReadFile { text: string; stat: Stats }
interface LockOwner { v: 1; host: string; pid: number; nonce: string; createdAt: number }
interface OwnedLock { owner: LockOwner; stat: Stats; handle: FileHandle }
interface Ciphertext { iv: string; tag: string; data: string }
interface SecretBody { v: 1; kind: 'key-secret'; metadata: KeySecretMetadata; fingerprint: string; cipher?: Ciphertext }
interface FenceBody { v: 1; kind: 'operation'; operationId: string; fingerprint: string; createdAt: string }
interface Stored<T> { body: T; mac: string; stat: Stats }
function ownerOf(text: string): LockOwner | undefined {
    try {
        const v: unknown = JSON.parse(text);
        if (object(v) && keys(v, ['v', 'host', 'pid', 'nonce', 'createdAt']) && v.v === 1 && typeof v.host === 'string' && v.host.length <= 256 && Number.isSafeInteger(v.pid) && (v.pid as number) > 0 && typeof v.nonce === 'string' && UUID.test(v.nonce) && Number.isSafeInteger(v.createdAt) && (v.createdAt as number) >= 0) return v as unknown as LockOwner;
    } catch { /* A malformed/uncertain lock is never stolen. */ }
    return undefined;
}
function definitelyDead(owner: LockOwner): boolean {
    if (owner.host !== hostname()) return false;
    try { process.kill(owner.pid, 0); return false; } catch (e) { return hasCode(e, 'ESRCH'); }
}

/**
 * Private local-filesystem mechanism, not a distributed lock, sandbox, or backup-rollback defense.
 * One original operation owns one secret record forever. No delete/release/renew API exists.
 * All writers sharing a directory must use this protocol; protect permanent fences and backups.
 */
export class FileKeySecretStore {
    #key: Buffer;
    #authKey: Buffer;
    #closed = false;
    #root: string;
    #rootStat: Stats;
    #now: () => number;
    #ttlMs: number;
    #lockTimeoutMs: number;
    private constructor(root: string, rootStat: Stats, key: Uint8Array, options: FileKeySecretStoreOptions) {
        this.#root = root; this.#rootStat = rootStat; this.#key = Buffer.from(key);
        this.#authKey = createHmac('sha256', this.#key).update('anygrok.key-secret.auth.v1').digest();
        this.#now = options.now ?? Date.now; this.#ttlMs = options.ttlMs ?? DEFAULT_TTL_MS; this.#lockTimeoutMs = options.lockTimeoutMs ?? 5_000;
    }
    static async open(directory: string, encryptionKey: Uint8Array, options: FileKeySecretStoreOptions = {}): Promise<FileKeySecretStore> {
        if (!(encryptionKey instanceof Uint8Array) || encryptionKey.byteLength !== 32 || (options.now !== undefined && typeof options.now !== 'function') || !Number.isSafeInteger(options.ttlMs ?? DEFAULT_TTL_MS) || (options.ttlMs ?? DEFAULT_TTL_MS) <= 0 || (options.ttlMs ?? DEFAULT_TTL_MS) > MAX_TTL_MS || !Number.isSafeInteger(options.lockTimeoutMs ?? 5_000) || (options.lockTimeoutMs ?? 5_000) <= 0 || (options.lockTimeoutMs ?? 5_000) > 30_000) fail('CONFIGURATION');
        let store: FileKeySecretStore | undefined;
        try {
            const root = normalizeRoot(directory), rootStat = await walkRoot(root, true);
            await privateAcl([root]);
            store = new FileKeySecretStore(root, rootStat, encryptionKey, options);
            const opened = store;
            await opened.#withLock(async lock => {
                const marker = await opened.#readSigned('store.identity.json');
                if (marker) {
                    if (!object(marker.body) || !keys(marker.body, ['v', 'kind', 'nonce']) || marker.body.v !== 1 || marker.body.kind !== 'key-secret-store' || typeof marker.body.nonce !== 'string' || !UUID.test(marker.body.nonce)) fail('INTEGRITY');
                } else {
                    // Never bind a new key to remnants of a lost/different store identity.
                    const names = await opened.#inventory();
                    if (names.some(n => n !== 'store.lock')) fail('INTEGRITY');
                    await opened.#writeSigned('store.identity.json', { v: 1, kind: 'key-secret-store', nonce: randomUUID() }, undefined, lock);
                }
            });
            return opened;
        } catch (e) { store?.close(); if (e instanceof KeySecretStoreError) throw e; fail('IO'); }
    }
    #assertOpen(): void { if (this.#closed) fail('CLOSED'); }
    #time(): number { const ms = this.#now(); if (!Number.isSafeInteger(ms) || ms < 0) fail('INPUT'); return ms; }
    #file(name: string): string { if (!FILE_NAME.test(name)) fail('UNSAFE_PATH'); return path.join(this.#root, name); }
    async #rootCheck(): Promise<void> { const current = await walkRoot(this.#root, false); if (!identity(current, this.#rootStat)) fail('UNSAFE_PATH'); }
    async #check(name: string, missing = false): Promise<Stats | undefined> {
        await this.#rootCheck();
        try { const stat = await lstat(this.#file(name)); safeStat(stat); return stat; }
        catch (e) { if (missing && hasCode(e, 'ENOENT')) return undefined; throw e; }
    }
    async #inventory(): Promise<string[]> {
        await this.#rootCheck();
        const names: string[] = [], paths = [this.#root];
        const directory = await opendir(this.#root);
        for await (const entry of directory) {
            if (!FILE_NAME.test(entry.name)) fail('UNSAFE_PATH');
            if (names.length >= MAX_DIRECTORY_ENTRIES) fail('LIMIT');
            const stat = await this.#check(entry.name); if (!stat) fail('UNSAFE_PATH');
            names.push(entry.name); paths.push(this.#file(entry.name));
        }
        await privateAcl(paths); return names;
    }
    async #read(name: string, maxBytes = MAX_RECORD_BYTES): Promise<ReadFile | undefined> {
        const before = await this.#check(name, true); if (!before) return undefined;
        if (before.size > maxBytes) fail('LIMIT');
        const handle = await open(this.#file(name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        const buffer = Buffer.alloc(maxBytes + 1);
        try {
            const opened = await handle.stat(); safeStat(opened); if (!unchanged(before, opened)) fail('UNSAFE_PATH');
            let length = 0;
            while (length < buffer.length) { const part = await handle.read(buffer, length, buffer.length - length, length); if (!part.bytesRead) break; length += part.bytesRead; }
            if (length > maxBytes) fail('LIMIT');
            const after = await this.#check(name); if (!after || !unchanged(opened, after)) fail('UNSAFE_PATH');
            return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, length)), stat: after };
        } finally { buffer.fill(0); await handle.close(); }
    }
    async #create(name: string): Promise<FileHandle> {
        await this.#check(name, true);
        const handle = await open(this.#file(name), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600);
        try { safeStat(await handle.stat()); return handle; } catch (e) { await handle.close(); throw e; }
    }
    async #removeOwned(name: string, expected: Stats): Promise<void> {
        const current = await this.#check(name, true); if (!current) return;
        if (!identity(current, expected)) fail('LOCK_LOST');
        await unlink(this.#file(name)); await syncDirectory(this.#root);
    }
    async #acquire(): Promise<OwnedLock> {
        const start = performance.now();
        while (true) {
            if (!(await this.#check('store.lock.reap', true))) {
                let handle: FileHandle | undefined;
                try { handle = await this.#create('store.lock'); } catch (e) { if (!hasCode(e, 'EEXIST')) throw e; }
                if (handle) {
                    const stat = await handle.stat(), owner: LockOwner = { v: 1, host: hostname(), pid: process.pid, nonce: randomUUID(), createdAt: Date.now() };
                    try {
                        await handle.writeFile(JSON.stringify(owner), 'utf8'); await handle.sync();
                        if (!(await this.#check('store.lock.reap', true))) return { owner, stat, handle };
                        await handle.close(); await this.#removeOwned('store.lock', stat);
                    } catch (e) { await handle.close().catch(() => undefined); await this.#removeOwned('store.lock', stat).catch(() => undefined); throw e; }
                } else { await this.#reapDeadOwner(); }
            }
            if (performance.now() - start >= this.#lockTimeoutMs) fail('LOCK_TIMEOUT');
            await delay(Math.min(20, Math.max(1, this.#lockTimeoutMs - (performance.now() - start))));
            this.#assertOpen();
        }
    }
    async #reapDeadOwner(): Promise<void> {
        const first = await this.#check('store.lock', true);
        if (!first || Date.now() - first.mtimeMs < 1_000) return;
        let candidate: ReadFile | undefined;
        try { candidate = await this.#read('store.lock', 4_096); }
        catch (e) { if (hasCode(e, 'ENOENT')) return; throw e; }
        if (!candidate) return;
        const owner = ownerOf(candidate.text);
        if (!owner || Date.now() - candidate.stat.mtimeMs < 1_000 || !definitelyDead(owner)) return;
        let guard: FileHandle;
        try { guard = await this.#create('store.lock.reap'); } catch (e) { if (hasCode(e, 'EEXIST')) return; throw e; }
        const guardStat = await guard.stat();
        try {
            await guard.writeFile(JSON.stringify({ nonce: randomUUID() })); await guard.sync();
            const current = await this.#read('store.lock', 4_096), parsed = current && ownerOf(current.text);
            if (current && parsed && identity(candidate.stat, current.stat) && parsed.nonce === owner.nonce && parsed.host === owner.host && parsed.pid === owner.pid && Date.now() - current.stat.mtimeMs >= 1_000 && definitelyDead(parsed)) await this.#removeOwned('store.lock', current.stat);
        } finally { await guard.close(); await this.#removeOwned('store.lock.reap', guardStat); }
        // A crash leaving the guard is fail-closed; only a stopped-writers operator may recover it.
    }
    async #assertLock(lock: OwnedLock): Promise<void> {
        const current = await this.#read('store.lock', 4_096), owner = current && ownerOf(current.text);
        if (!current || !owner || !identity(current.stat, lock.stat) || owner.nonce !== lock.owner.nonce || owner.pid !== lock.owner.pid || owner.host !== lock.owner.host) fail('LOCK_LOST');
    }
    async #withLock<T>(work: (lock: OwnedLock) => Promise<T>): Promise<T> {
        this.#assertOpen();
        let lock: OwnedLock | undefined;
        try {
            await this.#rootCheck(); await privateAcl([this.#root]);
            lock = await this.#acquire(); await this.#inventory(); this.#assertOpen();
            const result = await work(lock);
            this.#assertOpen(); await this.#assertLock(lock);
            return result;
        } catch (e) { if (e instanceof KeySecretStoreError) throw e; throw new KeySecretStoreError('IO'); }
        finally { if (lock) { try { await this.#assertLock(lock); await lock.handle.close(); await this.#removeOwned('store.lock', lock.stat); } finally { await lock.handle.close().catch(() => undefined); } } }
    }
    #mac(name: string, body: unknown): string { this.#assertOpen(); return createHmac('sha256', this.#authKey).update('anygrok.key-secret.record.v1\0').update(name).update('\0').update(JSON.stringify(body)).digest('hex'); }
    async #readSigned(name: string): Promise<Stored<unknown> | undefined> {
        const stored = await this.#read(name); if (!stored) return undefined;
        let envelope: unknown; try { envelope = JSON.parse(stored.text); } catch { fail('INTEGRITY'); }
        if (!object(envelope) || !keys(envelope, ['body', 'mac']) || !object(envelope.body) || typeof envelope.mac !== 'string' || !HEX_256.test(envelope.mac)) fail('INTEGRITY');
        if (!timingSafeEqual(Buffer.from(envelope.mac, 'hex'), Buffer.from(this.#mac(name, envelope.body), 'hex'))) fail('INTEGRITY');
        return { body: envelope.body, mac: envelope.mac, stat: stored.stat };
    }
    async #writeSigned(name: string, body: unknown, expected: Stats | undefined, lock: OwnedLock): Promise<void> {
        this.#assertOpen();
        const text = JSON.stringify({ body, mac: this.#mac(name, body) });
        if (Buffer.byteLength(text, 'utf8') > MAX_RECORD_BYTES) fail('LIMIT');
        const temp = 'txn-' + randomUUID() + '.tmp';
        let handle: FileHandle | undefined, tempStat: Stats | undefined, moved = false;
        try {
            handle = await this.#create(temp); tempStat = await handle.stat();
            await privateAcl([this.#root, this.#file(temp), ...(expected ? [this.#file(name)] : [])]);
            await handle.writeFile(text, 'utf8'); await handle.sync(); await handle.close(); handle = undefined;
            this.#assertOpen(); await this.#assertLock(lock);
            const current = await this.#check(name, true);
            if (expected ? !current || !unchanged(current, expected) : current !== undefined) fail('CONFLICT');
            const written = await this.#check(temp); if (!written || !identity(written, tempStat)) fail('UNSAFE_PATH');
            await rename(this.#file(temp), this.#file(name)); moved = true; await syncDirectory(this.#root);
        } finally { await handle?.close().catch(() => undefined); if (!moved && tempStat) await this.#removeOwned(temp, tempStat); }
    }
    async #secret(operationId: string): Promise<Stored<SecretBody> | undefined> {
        const found = await this.#readSigned('key-' + hash(operationId) + '.secret.json'); if (!found) return undefined;
        const b = found.body;
        try {
            if (!object(b) || !keys(b, ['v', 'kind', 'metadata', 'fingerprint', ...(b.cipher === undefined ? [] : ['cipher'])]) || b.v !== 1 || b.kind !== 'key-secret' || !object(b.metadata) || !keys(b.metadata, ['operationId', 'keyRefId', 'userId', 'consumerId', 'sessionId', 'namespace', 'nativeKeyId', 'createdAt', 'expiresAt', 'state']) || typeof b.fingerprint !== 'string' || !HEX_256.test(b.fingerprint)) fail('INTEGRITY');
            const scope = scopeOf(b.metadata), created = timestamp(b.metadata.createdAt), expires = timestamp(b.metadata.expiresAt);
            if (scope.operationId !== operationId || expires <= created || expires - created > MAX_TTL_MS || !['available', 'consumed', 'expired'].includes(b.metadata.state as string)) fail('INTEGRITY');
            if (b.metadata.state === 'available') {
                if (!object(b.cipher) || !keys(b.cipher, ['iv', 'tag', 'data']) || typeof b.cipher.iv !== 'string' || !/^[a-f0-9]{24}$/.test(b.cipher.iv) || typeof b.cipher.tag !== 'string' || !/^[a-f0-9]{32}$/.test(b.cipher.tag) || typeof b.cipher.data !== 'string' || b.cipher.data.length > Math.ceil(MAX_SECRET_BYTES / 3) * 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(b.cipher.data) || Buffer.from(b.cipher.data, 'base64').length < 1) fail('INTEGRITY');
            } else if (b.cipher !== undefined) fail('INTEGRITY');
            return found as Stored<SecretBody>;
        } catch { fail('INTEGRITY'); }
    }
    #metadata(metadata: KeySecretMetadata): KeySecretMetadata { return { ...scopeOf(metadata), createdAt: metadata.createdAt, expiresAt: metadata.expiresAt, state: metadata.state }; }
    #fingerprint(scope: KeySecretScope, secret: Buffer): string { this.#assertOpen(); return createHmac('sha256', this.#authKey).update('anygrok.key-secret.value.v1\0').update(JSON.stringify(scope)).update('\0').update(secret).digest('hex'); }
    async #expire(stored: Stored<SecretBody>, lock: OwnedLock): Promise<boolean> {
        if (stored.body.metadata.state !== 'available' || timestamp(stored.body.metadata.expiresAt) > this.#time()) return false;
        const body: SecretBody = { v: 1, kind: 'key-secret', metadata: { ...stored.body.metadata, state: 'expired' }, fingerprint: stored.body.fingerprint };
        await this.#writeSigned('key-' + hash(body.metadata.operationId) + '.secret.json', body, stored.stat, lock); return true;
    }
    /** Checks actual directory/key/lock readiness. Failure throws a nonsecret typed error. */
    async ready(): Promise<boolean> { return this.#withLock(async () => { if (!(await this.#readSigned('store.identity.json'))) fail('INTEGRITY'); return true; }); }
    /** Nonsecret exact-scope observation under the same integrity/lock checks. Never decrypts or renews TTL. */
    async metadata(requestedScope: KeySecretScope): Promise<KeySecretMetadata | undefined> {
        this.#assertOpen(); const scope = scopeOf(requestedScope);
        return this.#withLock(async () => {
            const stored = await this.#secret(scope.operationId); if (!stored) return undefined;
            if (JSON.stringify(scopeOf(stored.body.metadata)) !== JSON.stringify(scope)) return undefined;
            return this.#metadata(stored.body.metadata);
        });
    }
    /** Call BEFORE native dispatch. Duplicate/unknown reservations never authorize redispatch. */
    async reserve(operationId: string, fingerprint: string): Promise<KeySecretReservation> {
        this.#assertOpen(); if (!UUID.test(operationId) || !HEX_256.test(fingerprint)) fail('INPUT');
        return this.#withLock(async lock => {
            const name = 'operation-' + hash(operationId) + '.fence.json', stored = await this.#readSigned(name);
            if (stored) {
                const b = stored.body;
                if (!object(b) || !keys(b, ['v', 'kind', 'operationId', 'fingerprint', 'createdAt']) || b.v !== 1 || b.kind !== 'operation' || b.operationId !== operationId || typeof b.fingerprint !== 'string' || !HEX_256.test(b.fingerprint)) fail('INTEGRITY');
                timestamp(b.createdAt); return b.fingerprint === fingerprint ? 'duplicate' : 'conflict';
            }
            const body: FenceBody = { v: 1, kind: 'operation', operationId, fingerprint, createdAt: new Date(this.#time()).toISOString() };
            await this.#writeSigned(name, body, undefined, lock); return 'reserved';
        });
    }
    /** Same identity+secret returns ORIGINAL metadata, including expiry/state. Never renews. */
    async putOnce(input: KeySecretPut): Promise<KeySecretMetadata> {
        this.#assertOpen(); const scope = scopeOf(input);
        if (typeof input.secret !== 'string' || input.secret.length === 0 || Buffer.byteLength(input.secret, 'utf8') > MAX_SECRET_BYTES) fail('INPUT');
        const secret = Buffer.from(input.secret, 'utf8'), createdAt = input.createdAt, expiresAt = input.expiresAt;
        try {
            const fingerprint = this.#fingerprint(scope, secret);
            return await this.#withLock(async lock => {
                const previous = await this.#secret(scope.operationId);
                if (previous) {
                    if (previous.body.fingerprint !== fingerprint || JSON.stringify(scopeOf(previous.body.metadata)) !== JSON.stringify(scope)) fail('CONFLICT');
                    const expired = await this.#expire(previous, lock);
                    return this.#metadata({ ...previous.body.metadata, ...(expired ? { state: 'expired' as const } : {}) });
                }
                const now = this.#time(), created = createdAt === undefined ? now : timestamp(createdAt), expires = expiresAt === undefined ? created + this.#ttlMs : timestamp(expiresAt);
                if (created > now || expires <= now || expires <= created || expires - created > this.#ttlMs) fail('INPUT');
                const metadata: KeySecretMetadata = { ...scope, createdAt: new Date(created).toISOString(), expiresAt: new Date(expires).toISOString(), state: 'available' };
                const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.#key, iv); cipher.setAAD(Buffer.from(JSON.stringify(metadata), 'utf8'));
                const encrypted = Buffer.concat([cipher.update(secret), cipher.final()]);
                const body: SecretBody = { v: 1, kind: 'key-secret', metadata, fingerprint, cipher: { iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: encrypted.toString('base64') } };
                await this.#writeSigned('key-' + hash(scope.operationId) + '.secret.json', body, undefined, lock);
                return this.#metadata(metadata);
            });
        } finally { secret.fill(0); }
    }
    /**
     * Trusted executor MUST recheck current DB original-operation/evidence/native-ID/session authority.
     * Denied/mismatched requests return undefined. Callback throws are sanitized, never consent.
     * Authorized consumption saves a permanent ciphertext-free tombstone BEFORE decrypting/returning.
     * A decrypt, close, I/O or delivery crash after that boundary burns delivery; never retry it.
     */
    async consume(requestedScope: KeySecretScope, authorize: KeySecretAuthorizer): Promise<string | undefined> {
        this.#assertOpen(); const scope = scopeOf(requestedScope); if (typeof authorize !== 'function') fail('INPUT');
        return this.#withLock(async lock => {
            const stored = await this.#secret(scope.operationId); if (!stored) return undefined;
            if (JSON.stringify(scopeOf(stored.body.metadata)) !== JSON.stringify(scope)) return undefined;
            if (await this.#expire(stored, lock)) return undefined;
            if (stored.body.metadata.state !== 'available') return undefined;
            const metadata = this.#metadata(stored.body.metadata); Object.freeze(metadata.namespace); Object.freeze(metadata);
            if ((await authorize(metadata)) !== true) return undefined;
            this.#assertOpen(); if (await this.#expire(stored, lock)) return undefined;
            const cipher = stored.body.cipher; if (!cipher) fail('INTEGRITY');
            const tombstone: SecretBody = { v: 1, kind: 'key-secret', metadata: { ...stored.body.metadata, state: 'consumed' }, fingerprint: stored.body.fingerprint };
            await this.#writeSigned('key-' + hash(scope.operationId) + '.secret.json', tombstone, stored.stat, lock);
            this.#assertOpen();
            let plaintext: Buffer | undefined, partial: Buffer | undefined;
            try {
                const decipher = createDecipheriv('aes-256-gcm', this.#key, Buffer.from(cipher.iv, 'hex'));
                decipher.setAAD(Buffer.from(JSON.stringify(stored.body.metadata), 'utf8')); decipher.setAuthTag(Buffer.from(cipher.tag, 'hex'));
                partial = decipher.update(Buffer.from(cipher.data, 'base64')); plaintext = Buffer.concat([partial, decipher.final()]);
                if (plaintext.length < 1 || plaintext.length > MAX_SECRET_BYTES || this.#fingerprint(scope, plaintext) !== stored.body.fingerprint) fail('INTEGRITY');
                const value = new TextDecoder('utf-8', { fatal: true }).decode(plaintext); this.#assertOpen(); return value;
            } catch { fail('INTEGRITY'); } finally { partial?.fill(0); plaintext?.fill(0); }
        });
    }
    /** Scrubs ciphertext, never identities or dispatch fences; bounded directory traversal. */
    async expire(): Promise<number> {
        return this.#withLock(async lock => {
            let count = 0;
            for (const name of await this.#inventory()) {
                if (!/^key-[a-f0-9]{64}[.]secret[.]json$/.test(name)) continue;
                const raw = await this.#readSigned(name);
                if (!raw || !object(raw.body) || !object(raw.body.metadata) || typeof raw.body.metadata.operationId !== 'string' || 'key-' + hash(raw.body.metadata.operationId) + '.secret.json' !== name) fail('INTEGRITY');
                const stored = await this.#secret(raw.body.metadata.operationId); if (!stored) fail('INTEGRITY');
                if (await this.#expire(stored, lock)) count++;
            }
            return count;
        });
    }
    /** Zero both owned key Buffers immediately; caller still owns its original key material. */
    close(): void { this.#closed = true; this.#key.fill(0); this.#authKey.fill(0); }
}
