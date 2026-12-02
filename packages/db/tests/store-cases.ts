import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { chmod, link, mkdir, mkdtemp, readFile, readdir, rm, symlink, unlink, utimes, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { upgradePlatformState, type PlatformState } from '@anygrok/domain';
import { createStore, FileStore, MemoryStore, validateBusinessDatabaseUrl } from '../src/index.js';
import { canonicalJson, makeEnvelope, parseEnvelope } from '../src/json.js';
export function seed(): PlatformState {
    const names = ['users', 'identities', 'consumers', 'suppliers', 'sessions', 'preferences', 'agreements', 'stepUps', 'keys', 'quotes', 'payments', 'paymentReceipts', 'creditOperations', 'operations', 'outbox', 'idempotency', 'fundingLots', 'ledgerAccounts', 'journals', 'allocations', 'supplyApplications', 'supplyAuthorizations', 'supplies', 'bindingEpochs', 'usage', 'billingMirrors', 'earnings', 'settlements', 'settlementLines', 'reserveHolds', 'payoutAccounts', 'payouts', 'refunds', 'risks', 'reconciliationCases', 'configs', 'gates', 'supportTickets', 'supportMessages', 'adjustments', 'exports'];
    const state = Object.fromEntries(names.map(name => [name, {}]));
    return upgradePlatformState({ ...state, schemaVersion: 1, demo: true, revision: '0', createdAt: '2026-12-01T00:00:00.000Z', audit: [] } as unknown as PlatformState);
}
const roots: string[] = [];
async function location(): Promise<string> {
    const root = await mkdtemp(path.join(tmpdir(), 'anygrok-db-'));
    await chmod(root, 0o700);
    roots.push(root);
    return path.join(root, 'platform.runtimestate');
}
export async function cleanupStoreTests(): Promise<void> {
    await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
}
function owner(pid: number, host = hostname()) { return { version: 1, host, pid, nonce: randomUUID(), createdAt: Date.now() - 10000, leaseMs: 100 }; }
async function oldLock(file: string, payload: unknown): Promise<void> {
    await writeFile(file + '.lock', JSON.stringify(payload), { mode: 0o600 });
    await utimes(file + '.lock', new Date(Date.now() - 10000), new Date(Date.now() - 10000));
}
async function child(file: string, mode: string, count = 1): Promise<{
    code: number | null;
    stdout: string;
    stderr: string;
}> {
    const directory = path.dirname(fileURLToPath(import.meta.url));
    const args = ['--experimental-transform-types', '--import', pathToFileURL(path.join(directory, 'source-loader.mjs')).href, path.join(directory, 'process-writer.ts'), file, mode, String(count)];
    return new Promise((resolve, reject) => {
        const proc = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'test' }, windowsHide: true });
        let stdout = '';
        let stderr = '';
        proc.stdout.on('data', data => { stdout += String(data); });
        proc.stderr.on('data', data => { stderr += String(data); });
        proc.once('error', reject);
        proc.once('exit', code => resolve({ code, stdout, stderr }));
    });
}
export function registerStoreTests(test: (name: string, fn: () => void | Promise<void>) => void): void {
    test('memory commits and preserves exact decimal strings and int64 IDs', async () => {
        const store = new MemoryStore({ seed: seed(), demo: true });
        await store.transaction(state => { state.configs.sample = { amount: '999999999999999999.123456789012', nativeId: '9223372036854775807' }; });
        assert.deepEqual((await store.read()).configs.sample, { amount: '999999999999999999.123456789012', nativeId: '9223372036854775807' });
        await store.close();
    });
    test('memory rolls back synchronous failures without poisoning its queue', async () => {
        const store = new MemoryStore({ seed: seed(), demo: true });
        await assert.rejects(store.transaction(state => { state.revision = '1'; throw new Error('domain rejected'); }), /domain rejected/);
        assert.equal((await store.read()).revision, '0');
        await store.transaction(state => { state.revision = '2'; });
        assert.equal((await store.read()).revision, '2');
        await store.close();
    });
    test('memory rolls back asynchronous failures', async () => {
        const store = new MemoryStore({ seed: seed(), demo: true });
        await assert.rejects(store.transaction(async (state) => { state.revision = '7'; await Promise.resolve(); throw new Error('async failure'); }), /async failure/);
        assert.equal((await store.read()).revision, '0');
        await store.close();
    });
    test('memory serializes 60 concurrent read-modify-write callbacks', async () => {
        const store = new MemoryStore({ seed: seed(), demo: true });
        await Promise.all(Array.from({ length: 60 }, () => store.transaction(async (state) => { const before = state.revision; await Promise.resolve(); state.revision = (BigInt(before) + 1n).toString(); })));
        assert.equal((await store.read()).revision, '60');
        await store.close();
    });
    test('memory seed and read snapshots cannot mutate committed state', async () => {
        const initial = seed();
        const store = new MemoryStore({ seed: initial, demo: true });
        initial.revision = 'bad';
        const read = await store.read();
        read.revision = 'bad';
        assert.equal((await store.read()).revision, '0');
        await store.close();
    });
    test('memory callback draft and return references cannot escape commit', async () => {
        const store = new MemoryStore({ seed: seed(), demo: true });
        let retained!: PlatformState;
        const result = await store.transaction(state => { retained = state; state.configs.sample = { value: 'ok' }; return state.configs.sample; });
        retained.configs.sample!.value = 'retained mutation';
        result!.value = 'return mutation';
        assert.equal((await store.read()).configs.sample!.value, 'ok');
        await store.close();
    });
    test('invalid JSON state rolls back rather than silently losing undefined', async () => {
        const store = new MemoryStore({ seed: seed(), demo: true });
        await assert.rejects(store.transaction(state => { (state as unknown as Record<string, unknown>).bad = undefined; }), { code: 'INVALID_STATE' });
        assert.equal('bad' in (await store.read()), false);
        await store.close();
    });
    test('uncloneable transaction results also roll back', async () => {
        const store = new MemoryStore({ seed: seed(), demo: true });
        await assert.rejects(store.transaction(state => { state.revision = '1'; return () => undefined; }), { code: 'INVALID_RESULT' });
        assert.equal((await store.read()).revision, '0');
        await store.close();
    });
    test('timeout detaches late callback mutations and releases serial queue', async () => {
        const store = new MemoryStore({ seed: seed(), demo: true, transactionTimeoutMs: 20 });
        let finish!: () => void;
        const blocked = new Promise<void>(resolve => { finish = resolve; });
        await assert.rejects(store.transaction(async (state) => { state.revision = '1'; await blocked; state.revision = '99'; }), { code: 'TRANSACTION_TIMEOUT' });
        await store.transaction(state => { state.revision = '2'; });
        finish();
        await Promise.resolve();
        assert.equal((await store.read()).revision, '2');
        await store.close();
    });
    test('nested store calls reject immediately rather than deadlocking', async () => {
        const store = new MemoryStore({ seed: seed(), demo: true });
        await assert.rejects(store.transaction(async () => store.read()), { code: 'STORE_REENTRANT' });
        assert.equal((await store.read()).revision, '0');
        await store.close();
    });
    test('close waits for queued work and rejects new work idempotently', async () => {
        const store = new MemoryStore({ seed: seed(), demo: true });
        const operation = store.transaction(state => { state.revision = '1'; });
        const closed = store.close();
        await operation;
        await closed;
        await store.close();
        await assert.rejects(store.read(), { code: 'STORE_CLOSED' });
    });
    test('memory and file both require explicit demo opt-in', async () => {
        assert.throws(() => new MemoryStore({ seed: seed(), demo: false }), { code: 'DEMO_ONLY' });
        await assert.rejects(FileStore.open({ seed: seed(), demo: false, filePath: 'no-write.runtimestate' }), { code: 'DEMO_ONLY' });
    });
    test('production refuses demo storage even when demo=true', async () => {
        const prior = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';
        try {
            await assert.rejects(createStore({ driver: 'memory', seed: seed(), demo: true }), { code: 'DEMO_ONLY' });
        }
        finally {
            if (prior === undefined)
                delete process.env.NODE_ENV;
            else
                process.env.NODE_ENV = prior;
        }
    });
    test('file persists commits across restart and does not overwrite from a new seed', async () => {
        const filePath = await location();
        const first = await FileStore.open({ seed: seed(), demo: true, filePath });
        await first.transaction(state => { state.revision = '12'; });
        await first.close();
        const fresh = seed();
        fresh.revision = '999';
        const second = await FileStore.open({ seed: fresh, demo: true, filePath });
        assert.equal((await second.read()).revision, '12');
        await second.close();
    });
    test('file rollback leaves original bytes and revision untouched', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        const before = await readFile(filePath, 'utf8');
        await assert.rejects(store.transaction(state => { state.revision = '5'; throw new Error('rollback'); }), /rollback/);
        assert.equal(await readFile(filePath, 'utf8'), before);
        await store.close();
    });
    test('file callback timeout rolls back and read does not change storage revision', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath, transactionTimeoutMs: 20 });
        let finish!: () => void;
        const pending = new Promise<void>(resolve => { finish = resolve; });
        const before = await readFile(filePath, 'utf8');
        try {
            await assert.rejects(store.transaction(async (state) => { state.revision = 'timed-out'; await pending; state.revision = 'late'; }), { code: 'TRANSACTION_TIMEOUT' });
            finish();
            await Promise.resolve();
            assert.equal((await store.read()).revision, '0');
            assert.equal(await readFile(filePath, 'utf8'), before);
            await store.transaction(state => { state.revision = '1'; });
            assert.equal((await store.read()).revision, '1');
        }
        finally {
            finish();
            await store.close();
        }
    });
    test('file callback return and read snapshots do not leak mutable references', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        let retained!: PlatformState;
        const returned = await store.transaction(state => { retained = state; state.configs.sample = { amount: '0.30' }; return state; });
        retained.configs.sample!.amount = '3';
        returned.configs.sample!.amount = '4';
        const read = await store.read();
        read.configs.sample!.amount = '5';
        assert.equal((await store.read()).configs.sample!.amount, '0.30');
        await store.close();
    });
    test('two FileStore instances serialize 16 concurrent increments', async () => {
        const filePath = await location();
        const a = await FileStore.open({ seed: seed(), demo: true, filePath });
        const b = await FileStore.open({ seed: seed(), demo: true, filePath });
        await Promise.all(Array.from({ length: 16 }, (_, index) => (index % 2 ? a : b).transaction(async (state) => { await Promise.resolve(); state.revision = (BigInt(state.revision) + 1n).toString(); })));
        assert.equal((await a.read()).revision, '16');
        assert.equal((await b.read()).revision, '16');
        await a.close();
        await b.close();
    });
    test('independent Node processes share the same file transaction lock', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        const results = await Promise.all([child(filePath, 'increment', 4), child(filePath, 'increment', 4), child(filePath, 'increment', 4)]);
        for (const result of results)
            assert.equal(result.code, 0, result.stderr);
        assert.equal((await store.read()).revision, '12');
        await store.close();
    });
    test('snapshot digest detects tampering and never silently reseeds', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        await store.close();
        const envelope = JSON.parse(await readFile(filePath, 'utf8'));
        envelope.payload.revision = 'tampered';
        const tampered = JSON.stringify(envelope);
        await writeFile(filePath, tampered);
        await assert.rejects(FileStore.open({ seed: seed(), demo: true, filePath }), { code: 'STATE_CORRUPT' });
        assert.equal(await readFile(filePath, 'utf8'), tampered);
    });
    test('snapshot envelope rejects unknown versions and truncation', () => {
        const envelope = makeEnvelope(seed(), '0');
        assert.throws(() => parseEnvelope(JSON.stringify({ ...envelope, version: 2 })), { code: 'STATE_CORRUPT' });
        assert.throws(() => parseEnvelope('{'), { code: 'STATE_CORRUPT' });
    });
    test('dead stale same-host lock is recovered, but valid state is preserved', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        await store.close();
        // This child has a real observed process lifetime, so its exited PID is not a guessed dead PID.
        const exited = await child(filePath, 'pid');
        assert.equal(exited.code, 0, exited.stderr);
        const pid = Number(exited.stdout.trim());
        await oldLock(filePath, owner(pid));
        const reopened = await FileStore.open({ seed: seed(), demo: true, filePath, lockTimeoutMs: 1000 });
        assert.equal((await reopened.read()).revision, '0');
        await reopened.close();
    });
    test('expired lease of a live process must never be stolen', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        await store.close();
        const live = owner(process.pid);
        await oldLock(filePath, live);
        await assert.rejects(FileStore.open({ seed: seed(), demo: true, filePath, lockTimeoutMs: 80 }), { code: 'LOCK_TIMEOUT' });
        assert.equal(JSON.parse(await readFile(filePath + '.lock', 'utf8')).nonce, live.nonce);
    });
    test('foreign-host and malformed locks fail closed without deletion', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        await store.close();
        await oldLock(filePath, owner(process.pid, 'not-this-host'));
        await assert.rejects(FileStore.open({ seed: seed(), demo: true, filePath, lockTimeoutMs: 50 }), { code: 'LOCK_TIMEOUT' });
        await writeFile(filePath + '.lock', 'broken lock');
        await assert.rejects(FileStore.open({ seed: seed(), demo: true, filePath, lockTimeoutMs: 50 }), { code: 'LOCK_TIMEOUT' });
        assert.equal(await readFile(filePath + '.lock', 'utf8'), 'broken lock');
    });
    test('crashed callback rolls back and stale lock recovers after its lease', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        await store.close();
        const crashed = await child(filePath, 'crash');
        assert.equal(crashed.code, 31, crashed.stderr);
        await delay(140);
        const reopened = await FileStore.open({ seed: seed(), demo: true, filePath, lockTimeoutMs: 1500 });
        assert.equal((await reopened.read()).revision, '0');
        await reopened.close();
    });
    test('valid uncommitted temp is never replayed after restart', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        await store.close();
        const stale = seed();
        stale.revision = 'uncommitted';
        const temporary = filePath + '.tmp.' + randomUUID();
        await writeFile(temporary, canonicalJson(makeEnvelope(stale, '1')), { mode: 0o600 });
        const reopened = await FileStore.open({ seed: seed(), demo: true, filePath });
        assert.equal((await reopened.read()).revision, '0');
        assert.equal((await readdir(path.dirname(filePath))).some(name => name.includes('.tmp.')), false);
        await reopened.close();
    });
    test('atomic replacement exposes only complete old or new valid envelopes', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        let done = false;
        let observed = 0;
        // A non-Store reader releases its handle between samples; continuous Win32
        // delete-sharing denial is an availability case, not a torn-write oracle.
        const observer = (async () => { while (!done) {
            parseEnvelope(await readFile(filePath, 'utf8'));
            observed++;
            await delay(5);
        } })();
        try {
            for (let i = 0; i < 6; i++)
                await store.transaction(state => { state.revision = String(i + 1); state.configs.large = { text: 'a'.repeat(10000) }; });
        }
        finally {
            done = true;
            await observer;
            await store.close();
        }
        assert.ok(observed > 0);
    });
    test('path traversal and node_modules destinations are rejected before write', async () => {
        const filePath = await location();
        await assert.rejects(FileStore.open({ seed: seed(), demo: true, filePath: path.dirname(filePath) + '/unsafe/../escape.runtimestate' }), { code: 'UNSAFE_PATH' });
        await assert.rejects(FileStore.open({ seed: seed(), demo: true, filePath: path.join(path.dirname(filePath), 'node_modules', 'state.runtimestate') }), { code: 'UNSAFE_PATH' });
        await assert.rejects(FileStore.open({ seed: seed(), demo: true, filePath, rootPath: path.join(path.dirname(filePath), 'another-root') }), { code: 'UNSAFE_PATH' });
    });
    test('hardlinked snapshot and junction runtime root are rejected', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        await store.close();
        await link(filePath, filePath + '.extra');
        await assert.rejects(FileStore.open({ seed: seed(), demo: true, filePath }), { code: 'UNSAFE_PATH' });
        await unlink(filePath + '.extra');
        const alias = path.join(path.dirname(filePath), 'alias');
        const target = path.join(path.dirname(filePath), 'real');
        await mkdir(target, { mode: 0o700 });
        await symlink(target, alias, process.platform === 'win32' ? 'junction' : 'dir');
        await assert.rejects(FileStore.open({ seed: seed(), demo: true, filePath: path.join(alias, 'state.runtimestate') }), { code: 'UNSAFE_PATH' });
    });
    test('deleted initialized snapshot fails rather than reseeding an open store', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath });
        await unlink(filePath);
        await assert.rejects(store.read(), { code: 'STATE_CORRUPT' });
        await store.close();
    });
    test('canonical JSON rejects floating money unsafe integers cycles and non-JSON classes', () => {
        for (const value of [0.1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, -0, 1n, new Date(), { key: undefined }])
            assert.throws(() => canonicalJson(value), { code: 'INVALID_STATE' });
        const cyclic: Record<string, unknown> = {};
        cyclic.self = cyclic;
        assert.throws(() => canonicalJson(cyclic), { code: 'INVALID_STATE' });
        const getter = { get value() { throw new Error('getter must not run'); } };
        assert.throws(() => canonicalJson(getter), { code: 'INVALID_STATE' });
    });
    test('canonical digest ignores key insertion order but binds revision and payload', () => {
        assert.equal(canonicalJson({ z: 1, a: 'x' }), canonicalJson({ a: 'x', z: 1 }));
        const first = makeEnvelope(seed(), '0');
        const second = makeEnvelope(seed(), '1');
        assert.notEqual(first.digest, second.digest);
        assert.equal(parseEnvelope(canonicalJson(first)).revision, '0');
    });
    test('reaper guard and replaced lock nonce fail closed without deleting a foreign lock', async () => {
        const filePath = await location();
        const store = await FileStore.open({ seed: seed(), demo: true, filePath, lockTimeoutMs: 100 });
        const guard = filePath + '.lock.reap';
        await writeFile(guard, 'uncertain reaper', { mode: 0o600 });
        await assert.rejects(store.read(), { code: 'LOCK_TIMEOUT' });
        await unlink(guard);
        const replacement = owner(process.pid);
        await assert.rejects(store.transaction(async (state) => {
            state.revision = 'not committed';
            await writeFile(filePath + '.lock', JSON.stringify(replacement), { mode: 0o600 });
        }), { code: 'LOCK_LOST' });
        assert.equal(JSON.parse(await readFile(filePath + '.lock', 'utf8')).nonce, replacement.nonce);
        await unlink(filePath + '.lock');
        assert.equal((await store.read()).revision, '0');
        await store.close();
    });
    test('state byte limit rolls back oversize mutations and portable strings reject NUL/surrogates', async () => {
        const store = new MemoryStore({ seed: seed(), demo: true, maxStateBytes: 3000 });
        await assert.rejects(store.transaction(state => { state.configs.large = { text: 'x'.repeat(4000) }; }), { code: 'STATE_TOO_LARGE' });
        assert.equal((await store.read()).configs.large, undefined);
        await store.close();
        for (const text of [String.fromCharCode(0), String.fromCharCode(0xd800), String.fromCharCode(0xdc00)])
            assert.throws(() => canonicalJson(text), { code: 'INVALID_STATE' });
    });
    test('runtime directory permissions refuse broad OS access', async () => {
        const filePath = await location();
        if (process.platform === 'win32') {
            const encodedPath = Buffer.from(path.dirname(filePath), 'utf8').toString('base64');
            const script = "$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + encodedPath + "'));$a=Get-Acl -LiteralPath $p;$s=New-Object Security.Principal.SecurityIdentifier('S-1-1-0');$r=New-Object Security.AccessControl.FileSystemAccessRule($s,'ReadAndExecute','ContainerInherit,ObjectInherit','None','Allow');$a.AddAccessRule($r);Set-Acl -LiteralPath $p -AclObject $a";
            await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true });
        }
        else {
            await chmod(path.dirname(filePath), 0o755);
        }
        await assert.rejects(FileStore.open({ seed: seed(), demo: true, filePath }), { code: 'UNSAFE_PERMISSIONS' });
    });
    test('database URL identity ignores credentials and schema to forbid native alias reuse', () => {
        assert.throws(() => validateBusinessDatabaseUrl('postgresql://business:private@localhost/a?schema=anygrok_business', 'postgres://native:other@127.0.0.1:5432/a?schema=native'), { code: 'INVALID_CONFIG' });
        assert.throws(() => validateBusinessDatabaseUrl('postgres://u:p@localhost/postgres'), { code: 'INVALID_CONFIG' });
        assert.throws(() => validateBusinessDatabaseUrl('postgres://u:p@localhost/business?schema=native'), { code: 'INVALID_CONFIG' });
        assert.equal(new URL(validateBusinessDatabaseUrl('postgres://u:p@localhost/business')).searchParams.get('schema'), 'anygrok_business');
    });
}

