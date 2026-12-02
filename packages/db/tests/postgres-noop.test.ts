import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {createInitialState, type PlatformState} from '@anygrok/domain';
import {canonicalJson, type StateEnvelope} from '../src/json.js';
import {createNormalizedStoreUnit} from '../src/normalized-plan.js';
import {normalizedDigest} from '../src/normalized-validation.js';
import type {PostgresStoreOptions} from '../src/store.js';
import type {RelationalTransaction} from '../src/relational.js';
import type {PreparedUnitRequest} from '../src/prepared-unit-port.js';
import * as invariants from '../src/invariants.js';

// Mock only the existing generated-client import. All store, validation, mapping and JSON code is real.
// Unregistered URLs fail before any client can be created; no Prisma engine or network is used.
const prisma = vi.hoisted(() => ({factories: new Map<string, () => object>(), constructed: [] as string[]}));
vi.mock('../generated/client/index.js', () => ({
    PrismaClient: class {
        constructor(options: {datasourceUrl: string; log: never[]}) {
            const factory = prisma.factories.get(options.datasourceUrl);
            if (!factory) throw new Error('Unregistered fake PostgreSQL URL');
            prisma.constructed.push(options.datasourceUrl);
            return factory();
        }
    }
}));
import {PostgresStore} from '../src/postgres-store.js';

const now = '2026-12-03T00:00:00.000Z';
const userId = '10000000-0000-4000-8000-000000000001';
const sessionId = '10000000-0000-4000-8000-000000000002';
const policyId = '10000000-0000-4000-8000-000000000003';
const approvalId = '10000000-0000-4000-8000-000000000004';
const tokenHash = 'a'.repeat(64);
const environment = 'synthetic-noop';
const unitOptions = {environment, expectedRevision: '0', issuedAt: now, expiresAt: '2026-12-03T00:00:30.000Z'};
const stores: PostgresStore[] = [];

function seed(): PlatformState {
    return createInitialState({demo: false, now});
}
function authSeed(): PlatformState {
    const state = seed();
    state.users[userId] = {id: userId, userId, subject: 'synthetic-noop', name: 'Synthetic', roles: ['registered'], status: 'active', consumerId: null, supplierId: null, createdAt: now, revision: '0', locale: 'en', timezone: 'UTC'};
    state.sessions[tokenHash] = {sessionId, userId, audience: 'app', authStrength: 'x_oauth', createdAt: now, expiresAt: '2026-12-04T00:00:00.000Z', revokedAt: null};
    return state;
}
function addFinancialPolicy(state: PlatformState): void {
    const payload = {currency_code: 'SYNTHETIC', native_unit: 'SYNTHETIC_CREDIT', native_to_money: '2', ledger_scale: 12, native_scale: 8, channel_scale: 2, calculation_scale: 18, rounding_mode: 'down'};
    state.approvals[approvalId] = {approval_id: approvalId, status: 'approved', target_digest: normalizedDigest(payload), approved_by: [userId], decided_at: now, evidence_refs: []};
    state.financialPolicies[policyId] = {policy_id: policyId, version: '1', payload, payload_digest: normalizedDigest(payload), state: 'active', approval_ids: [approvalId], effective_at: now};
}
function emptyUnit(before: PlatformState, mutate: (state: PlatformState) => void): void {
    const after = structuredClone(before);
    mutate(after);
    expect(createNormalizedStoreUnit(before, after, unitOptions)).toMatchObject({changes: [], supplemental: []});
    expect(canonicalJson(after)).not.toBe(canonicalJson(before));
}
interface Call {kind: 'query' | 'execute'; sql: string; values: unknown[];}
/** Intentionally small SQL contract fake: atomic transaction publication and shared revision CAS only, not PostgreSQL. */
class FakeDatabase {
    envelope: StateEnvelope | undefined;
    readonly calls: Call[] = [];
    readonly transactionOptions: unknown[] = [];
    readonly prepared = new Map<string, string>();
    private tail: Promise<void> = Promise.resolve();
    transactions = 0;
    disconnects = 0;
    roleSafe = true;
    failSnapshots = false;
    failUpdate = false;
    zeroCas = false;
    resetCalls(): void {this.calls.length = 0; this.transactionOptions.length = 0; this.transactions = 0;}
    get snapshots(): Call[] {return this.calls.filter(c => c.kind === 'query' && c.sql.includes('FROM "anygrok_business"."runtime_state"'));}
    get writes(): Call[] {return this.calls.filter(c => c.kind === 'execute');}
    get updates(): Call[] {return this.writes.filter(c => /^UPDATE /.test(c.sql));}
    async transaction<T>(fn: (tx: RelationalTransaction) => Promise<T>, options: unknown): Promise<T> {
        const predecessor = this.tail;
        let release!: () => void;
        this.tail = new Promise<void>(resolve => {release = resolve;});
        await predecessor;
        this.transactions++;
        this.transactionOptions.push(options);
        let pending = this.envelope ? structuredClone(this.envelope) : undefined;
        const tx: RelationalTransaction = {
            $queryRaw: async <R>(query: TemplateStringsArray, ...values: unknown[]): Promise<R> => {
                const sql = query.join('?').replace(/\s+/g, ' ').trim();
                this.calls.push({kind: 'query', sql, values});
                let rows: unknown;
                if (sql.includes('set_config(')) rows = [];
                else if (sql.includes('FROM pg_roles')) rows = [{safe: this.roleSafe}];
                else if (sql.includes('FROM "anygrok_business"."runtime_state"')) {
                    if (this.failSnapshots) throw new Error('synthetic snapshot failure');
                    rows = pending ? [{version: pending.version, revision: pending.revision, digest: pending.digest, payload: structuredClone(pending.payload)}] : [];
                } else if (sql.includes('FROM anygrok_business.normalized_prepared_units')) {
                    const digest = this.prepared.get(String(values[0]));
                    rows = digest ? [{unit_digest: digest}] : [];
                } else if (sql.startsWith('SELECT anygrok_business.apply_prepared_unit_')) rows = [];
                else throw new Error('Unmodelled fake query: ' + sql);
                return rows as R;
            },
            $executeRaw: async (query, ...values) => {
                const sql = query.join('?').replace(/\s+/g, ' ').trim();
                this.calls.push({kind: 'execute', sql, values});
                if (sql.startsWith('INSERT INTO "anygrok_business"."runtime_state"')) {
                    if (!pending) pending = {format: 'anygrok-runtime-state', version: Number(values[0]) as 1, revision: '0', digest: String(values[1]), payload: JSON.parse(String(values[2])) as PlatformState};
                } else if (sql.startsWith('UPDATE "anygrok_business"."runtime_state"') || sql.startsWith('UPDATE anygrok_business.runtime_state')) {
                    if (this.failUpdate) throw new Error('synthetic update failure');
                    if (this.zeroCas || pending?.revision !== values[4]) return 0;
                    pending = {format: 'anygrok-runtime-state', version: Number(values[1]) as 1, revision: String(values[0]), digest: String(values[2]), payload: JSON.parse(String(values[3])) as PlatformState};
                } else if (!sql.startsWith('INSERT INTO anygrok_business.platform_users') && !sql.startsWith('INSERT INTO anygrok_business.auth_sessions')) {
                    throw new Error('Unmodelled fake execute: ' + sql);
                }
                return 1;
            }
        };
        try {
            const result = await fn(tx);
            this.envelope = pending;
            return result;
        } finally {release();}
    }
    connection() {
        return {
            $queryRaw: async (): Promise<never> => {throw new Error('Direct fake reads are forbidden');},
            $executeRaw: async (): Promise<never> => {throw new Error('Direct fake writes are forbidden');},
            $transaction: <T>(fn: (tx: RelationalTransaction) => Promise<T>, options: unknown) => this.transaction(fn, options),
            $disconnect: async () => {this.disconnects++;}
        };
    }
}
async function open(db: FakeDatabase, initial = seed(), options: Partial<PostgresStoreOptions> = {}): Promise<PostgresStore> {
    const databaseUrl = 'postgresql://fake-pg.invalid/anygrok_noop_business';
    const validated = new URL(databaseUrl);
    validated.searchParams.set('schema', 'anygrok_business');
    prisma.factories.set(validated.href, () => db.connection());
    const store = await PostgresStore.open({databaseUrl, nativeDatabaseUrl: 'postgresql://fake-pg.invalid/anygrok_noop_native', environment, seed: initial, demo: false, ...options});
    stores.push(store);
    expect(prisma.constructed.at(-1)).toBe(validated.href);
    return store;
}
function expectOnlySnapshot(db: FakeDatabase): void {
    expect(db.transactions).toBe(1);
    expect(db.snapshots).toHaveLength(1);
    expect(db.snapshots[0]!.sql).not.toContain('FOR UPDATE');
    expect(db.writes).toHaveLength(0);
    expect(db.calls).toHaveLength(3); // two local timeout settings plus the initial snapshot
}
function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>(done => {resolve = done;});
    return {promise, resolve};
}
beforeEach(() => {prisma.factories.clear(); prisma.constructed.length = 0;});
afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await Promise.all(stores.splice(0).map(store => store.close()));
    prisma.factories.clear();
});

test('production open uses the real isolation/role checks and actual no-op callback returns undefined without a second transaction', async () => {
    const db = new FakeDatabase(), prepare = vi.fn(async () => {}), store = await open(db, seed(), {preparedUnitPort: {prepare}});
    expect(db.calls.some(c => c.sql.includes('FROM pg_roles'))).toBe(true);
    expect(db.snapshots[0]!.sql).toContain('FOR UPDATE');
    const before = structuredClone(db.envelope);
    db.resetCalls();
    const callback = vi.fn(() => undefined);
    await expect(store.transaction(callback)).resolves.toBeUndefined();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(prepare).not.toHaveBeenCalled();
    expectOnlySnapshot(db);
    expect(db.envelope).toEqual(before);
    expect(db.transactionOptions).toEqual([{isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 15000}]);
});

test('no-op result is detached from the callback draft, the caller and the committed snapshot', async () => {
    const db = new FakeDatabase(), store = await open(db, authSeed());
    let draft!: PlatformState;
    db.resetCalls();
    const result = await store.transaction(state => {draft = state; return {session: state.sessions[tokenHash]!, nested: {values: ['original']}};});
    expectOnlySnapshot(db);
    expect(result.session).not.toBe(draft.sessions[tokenHash]);
    result.session.revokedAt = now;
    result.nested.values.push('caller');
    draft.users[userId]!.name = 'retained callback mutation';
    expect(db.envelope!.payload.users[userId]!.name).toBe('Synthetic');
    expect(db.envelope!.payload.sessions[tokenHash]!.revokedAt).toBeNull();
    expect((await store.read()).sessions[tokenHash]!.revokedAt).toBeNull();
});

test('canonical equality ignores dictionary insertion order and a mutation restored before return', async () => {
    const db = new FakeDatabase(), initial = seed();
    initial.gates.worker = {kind: 'worker_readiness', status: 'ready', observed_at: now};
    const store = await open(db, initial), before = canonicalJson(db.envelope);
    db.resetCalls();
    await store.transaction(state => {
        state.gates.worker!.status = 'temporary';
        state.gates.worker = {observed_at: now, status: 'ready', kind: 'worker_readiness'};
        state.revision = '1';
        state.revision = '0';
    });
    expectOnlySnapshot(db);
    expect(canonicalJson(db.envelope)).toBe(before);
});

test('unchanged data still executes state protections before equality', async () => {
    const db = new FakeDatabase(), store = await open(db), order: string[] = [];
    const real = invariants.assertStateTransition;
    const check = vi.spyOn(invariants, 'assertStateTransition');
    check.mockImplementation((before, after) => {order.push('invariant'); return real(before, after);});
    db.resetCalls();
    await store.transaction(() => {order.push('callback');});
    expect(order).toEqual(['invariant', 'callback', 'invariant']);
    expect(check).toHaveBeenCalledTimes(2);
    expectOnlySnapshot(db);
});

test('no-op uncloneable results retain INVALID_RESULT rejection without writes', async () => {
    const db = new FakeDatabase(), store = await open(db);
    db.resetCalls();
    await expect(store.transaction(() => ({bad: () => true}))).rejects.toMatchObject({code: 'INVALID_RESULT'});
    expectOnlySnapshot(db);
    expect(db.envelope!.revision).toBe('0');
});

test('callback failures after an unchanged or changed draft propagate exactly once and never commit', async () => {
    const db = new FakeDatabase(), store = await open(db), failure = new Error('synthetic domain rollback');
    for (const asynchronous of [false, true]) {
        db.resetCalls();
        const callback = vi.fn((state: PlatformState) => {
            if (asynchronous) {state.gates.worker = {kind: 'worker_readiness', status: 'failed'}; return Promise.reject(failure);}
            throw failure;
        });
        await expect(store.transaction(callback)).rejects.toBe(failure);
        expect(callback).toHaveBeenCalledTimes(1);
        expectOnlySnapshot(db);
        expect(db.envelope!.revision).toBe('0');
        expect(db.envelope!.payload.gates).toEqual({});
    }
});

test('an unchanged callback timeout remains a rollback and a late callback cannot mutate state', async () => {
    const db = new FakeDatabase(), store = await open(db, seed(), {transactionTimeoutMs: 5}), started = deferred(), finish = deferred();
    vi.useFakeTimers();
    db.resetCalls();
    const callback = vi.fn(async (state: PlatformState) => {started.resolve(); await finish.promise; state.gates.late = {kind: 'worker_readiness'};});
    const transaction = store.transaction(callback);
    const rejected = expect(transaction).rejects.toMatchObject({code: 'TRANSACTION_TIMEOUT'});
    await started.promise;
    await vi.advanceTimersByTimeAsync(6);
    await rejected;
    finish.resolve();
    await Promise.resolve();
    expect(callback).toHaveBeenCalledTimes(1);
    expectOnlySnapshot(db);
    expect(db.envelope!.payload.gates).toEqual({});
    expect(db.envelope!.revision).toBe('0');
});

test('identity/history protections and exact JSON rejection cannot be bypassed by empty normalized changes', async () => {
    const db = new FakeDatabase(), store = await open(db, authSeed());
    const mutations: ((state: PlatformState) => void)[] = [
        state => {state.demo = true;},
        state => {state.users[userId]!.subject = 'replacement';},
        state => {state.preferences.invalid = {value: undefined as never};}
    ];
    for (const mutate of mutations) {
        db.resetCalls();
        await expect(store.transaction(mutate)).rejects.toMatchObject({code: 'INVALID_STATE'});
        expectOnlySnapshot(db);
        expect(db.envelope!.revision).toBe('0');
    }
});

test('auth session revocation still writes a typed row and revision with an empty economic unit', async () => {
    const db = new FakeDatabase(), initial = authSeed(), mutate = (state: PlatformState) => {state.sessions[tokenHash]!.revokedAt = now;};
    emptyUnit(initial, mutate);
    const prepare = vi.fn(async () => {}), store = await open(db, initial, {preparedUnitPort: {prepare}});
    db.resetCalls();
    await store.transaction(mutate);
    expect(prepare).not.toHaveBeenCalled();
    expect(db.transactions).toBe(2);
    expect(db.snapshots).toHaveLength(2);
    expect(db.snapshots[1]!.sql).toContain('FOR UPDATE');
    expect(db.writes.some(c => c.sql.startsWith('INSERT INTO anygrok_business.auth_sessions'))).toBe(true);
    expect(db.updates).toHaveLength(1);
    expect(db.envelope!.revision).toBe('1');
    expect(db.envelope!.payload.sessions[tokenHash]!.revokedAt).toBe(now);
});

test('operational observation mutations still commit even though their economic unit is empty', async () => {
    const db = new FakeDatabase(), initial = seed(), mutate = (state: PlatformState) => {state.gates.worker = {kind: 'worker_readiness', status: 'healthy', observed_at: now};};
    emptyUnit(initial, mutate);
    const store = await open(db, initial);
    db.resetCalls();
    await store.transaction(mutate);
    expect(db.transactions).toBe(2);
    expect(db.updates).toHaveLength(1);
    expect(db.envelope!.revision).toBe('1');
    expect(db.envelope!.payload.gates.worker).toMatchObject({status: 'healthy'});
});

test('meaningful financial changes still require the prepared port and never silently become no-ops', async () => {
    const db = new FakeDatabase(), initial = authSeed(), store = await open(db, initial), after = structuredClone(initial);
    addFinancialPolicy(after);
    expect(createNormalizedStoreUnit(initial, after, unitOptions).changes.map(c => c.table)).toContain('currency_policies');
    db.resetCalls();
    await expect(store.transaction(addFinancialPolicy)).rejects.toMatchObject({code: 'INVALID_CONFIG', message: expect.stringContaining('PREPARED_UNIT_PORT_REQUIRED:')});
    expectOnlySnapshot(db);
    expect(db.envelope!.payload.financialPolicies).toEqual({});
});

test('changed financial unit still fails closed when prepare did not persist a normalized record', async () => {
    const db = new FakeDatabase(), prepare = vi.fn(async () => {}), store = await open(db, authSeed(), {preparedUnitPort: {prepare}});
    db.resetCalls();
    await expect(store.transaction(addFinancialPolicy)).rejects.toMatchObject({code: 'INVALID_STATE', message: expect.stringContaining('SOURCE_UNIT_NOT_PERSISTED:')});
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(db.transactions).toBe(2);
    expect(db.calls.some(c => c.sql.includes('FROM anygrok_business.normalized_prepared_units'))).toBe(true);
    expect(db.updates).toHaveLength(0);
    expect(db.envelope!.revision).toBe('0');
});

test('a prepared financial unit still applies through the normalized boundary before revision publication', async () => {
    const db = new FakeDatabase(), prepare = vi.fn(async ({unit}: PreparedUnitRequest) => {db.prepared.set(unit.id, unit.digest.slice(7));}), store = await open(db, authSeed(), {preparedUnitPort: {prepare}});
    db.resetCalls();
    await store.transaction(addFinancialPolicy);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(db.calls.filter(c => c.sql.startsWith('SELECT anygrok_business.apply_prepared_unit_'))).toHaveLength(2);
    expect(db.updates).toHaveLength(1);
    expect(db.envelope!.revision).toBe('1');
    expect(db.envelope!.payload.financialPolicies[policyId]).toMatchObject({state: 'active'});
});

test('concurrent no-op scans cannot invalidate an ordinary writer waiting after its initial snapshot', async () => {
    const db = new FakeDatabase(), writer = await open(db), scanner = await open(db), started = deferred(), release = deferred();
    db.resetCalls();
    const callback = vi.fn(async (state: PlatformState) => {started.resolve(); await release.promise; state.gates.worker = {kind: 'worker_readiness', status: 'healthy'}; return 'committed';});
    const writing = writer.transaction(callback);
    await started.promise;
    for (let index = 0; index < 8; index++) await scanner.transaction(() => undefined);
    expect(db.envelope!.revision).toBe('0');
    expect(db.updates).toHaveLength(0);
    release.resolve();
    await expect(writing).resolves.toBe('committed');
    expect(callback).toHaveBeenCalledTimes(1);
    expect(db.transactions).toBe(10); // writer snapshot + eight scan snapshots + writer commit
    expect(db.snapshots.filter(c => c.sql.includes('FOR UPDATE'))).toHaveLength(1);
    expect(db.updates).toHaveLength(1);
    expect(db.envelope!.revision).toBe('1');
});

test('a genuine concurrent writer still causes a CAS conflict without rerunning either callback', async () => {
    const db = new FakeDatabase(), stale = await open(db), fresh = await open(db), started = deferred(), release = deferred();
    const staleCallback = vi.fn(async (state: PlatformState) => {started.resolve(); await release.promise; state.gates.stale = {kind: 'worker_readiness'};});
    db.resetCalls();
    const pending = stale.transaction(staleCallback);
    const rejected = expect(pending).rejects.toMatchObject({code: 'INVALID_STATE', message: expect.stringContaining('CONCURRENT_REVISION_CHANGED')});
    await started.promise;
    const freshCallback = vi.fn((state: PlatformState) => {state.gates.fresh = {kind: 'worker_readiness'};});
    await fresh.transaction(freshCallback);
    release.resolve();
    await rejected;
    expect(staleCallback).toHaveBeenCalledTimes(1);
    expect(freshCallback).toHaveBeenCalledTimes(1);
    expect(db.updates).toHaveLength(1);
    expect(db.envelope!.revision).toBe('1');
    expect(db.envelope!.payload.gates).toEqual({fresh: {kind: 'worker_readiness'}});
});

test('snapshot/changed-write failures and failed CAS preserve errors, rollback and callback-once behavior', async () => {
    const db = new FakeDatabase(), store = await open(db), callback = vi.fn(() => undefined);
    db.resetCalls();
    db.failSnapshots = true;
    await expect(store.transaction(callback)).rejects.toMatchObject({code: 'DATABASE_ERROR'});
    expect(callback).not.toHaveBeenCalled();
    db.failSnapshots = false;
    const mutate = vi.fn((state: PlatformState) => {state.gates.worker = {kind: 'worker_readiness'};});
    for (const mode of ['error', 'zero'] as const) {
        db.resetCalls();
        db.failUpdate = mode === 'error';
        db.zeroCas = mode === 'zero';
        await expect(store.transaction(mutate)).rejects.toMatchObject({code: mode === 'error' ? 'DATABASE_ERROR' : 'STATE_CORRUPT'});
        expect(db.updates).toHaveLength(1);
        expect(db.envelope!.revision).toBe('0');
        expect(db.envelope!.payload.gates).toEqual({});
    }
    expect(mutate).toHaveBeenCalledTimes(2);
});

test('production startup still rejects mismatched database identity and unsafe runtime roles', async () => {
    const db = new FakeDatabase();
    await expect(open(db, seed(), {nativeDatabaseUrl: 'postgresql://fake-pg.invalid/anygrok_noop_business'})).rejects.toMatchObject({code: 'INVALID_CONFIG'});
    expect(prisma.constructed).toHaveLength(0);
    db.roleSafe = false;
    await expect(open(db)).rejects.toMatchObject({code: 'INVALID_CONFIG'});
    expect(db.disconnects).toBe(1);
    expect(db.envelope).toBeUndefined();
});
