import { describe, test, expect, vi } from 'vitest';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import type { PlatformState } from '@anygrok/domain';
import { NativeSub2ApiClient, type NativeSub2Api } from '@anygrok/sub2api-adapter';
import {createNativeUsageReadSource} from '@anygrok/sub2api-adapter';
import { createUsageScanSourceRuntime } from '../../../packages/db/src/usage-scan-source.js';
import { currentNormalizedProposalContext, type PlatformStore } from '@anygrok/db';
import { createNormalizedStoreUnit } from '../../../packages/db/src/normalized-plan.js';
import { replayAuthoritativeProposal, type VerifiedCommandProposal, type VerifierServiceOptions } from '../../../packages/db/src/normalized-verifier-service.js';
import { VerifierPersistencePort, signNormalizedUnit, type NormalizedUnit } from '../../../packages/db/src/normalized-unit.js';
import type { RelationalTransaction } from '../../../packages/db/src/relational.js';
import { SCAN_TIME, SCAN_BINDING, scanPolicy, scanState, rawUsagePage, rawReceipt, scanReceipts, projected } from '../../../packages/db/tests/fixtures/usage-scan.js';
import { NativeUsageScanner } from './usage-scanner.js';
/** The actual scanner callback must produce a unit accepted by the actual service replay before commit. */
class ReplayStore implements PlatformStore {
    state = scanState(); inside = false; units: NormalizedUnit[] = []; proposals: VerifiedCommandProposal[] = []; prepared = 0; #tail: Promise<unknown> = Promise.resolve();
    constructor(readonly receipts: ReturnType<typeof scanReceipts>, readonly now: () => string = () => SCAN_TIME) {}
    async read() { await this.#tail; return structuredClone(this.state); }
    async close() { await this.#tail; }
    transaction<T>(fn: (s: PlatformState) => T | Promise<T>): Promise<T> {
        const work = this.#tail.then(async () => {
            const before = structuredClone(this.state), after = structuredClone(before); this.inside = true; let result: T;
            try { result = await fn(after); } finally { this.inside = false; }
            const context = currentNormalizedProposalContext(); expect(context).toBeDefined();
            const unit = createNormalizedStoreUnit(before, after, { environment: 'synthetic', expectedRevision: before.revision, issuedAt: this.now(), expiresAt: new Date(Date.parse(this.now()) + 30000).toISOString() });
            if (unit.changes.length) {
                const proposal: VerifiedCommandProposal = { id: unit.id, environment: 'synthetic', expectedRevision: unit.expectedRevision, expectedStateDigest: unit.stateDigest, ...context!, expiresAt: unit.expiresAt };
                this.proposals.push(structuredClone(proposal));
                const keys = generateKeyPairSync('ed25519'), options: VerifierServiceOptions = { environment: 'synthetic', serviceToken: 'fixture-no-live-service', usageScan: { policy: scanPolicy(), receipts: this.receipts }, signer: { issuer: 'fixture-verifier', keyId: 'fixture-key', ...keys }, trustedCommandIssuers: [], trustedSourceIssuers: [], readSnapshot: async () => ({ state: structuredClone(before), revision: before.revision }), lookup: async () => undefined, loadProposal: async () => proposal, persistProposal: async () => { throw new Error('No real service write'); }, transaction: async () => { throw new Error('No real DB'); }, now: this.now };
                const replay = await replayAuthoritativeProposal(options, unit); expect(replay.after).toEqual(after);
                const tx: RelationalTransaction = { async $executeRaw(q: TemplateStringsArray) { expect(q.join('?')).toContain('normalized_prepared_units'); return 1; }, async $queryRaw<T>() { return [{ unit_digest: unit.digest.slice(7), state_digest: unit.stateDigest.slice(7) }] as T; } };
                await new VerifierPersistencePort(tx, [{ issuer: options.signer.issuer, keyId: options.signer.keyId, environment: 'synthetic', publicKey: keys.publicKey }], 'synthetic', options.lookup, u => replayAuthoritativeProposal(options, u)).persist(signNormalizedUnit(unit, options.signer)); this.prepared++; this.units.push(unit);
            }
            after.revision = (BigInt(before.revision) + 1n).toString(); this.state = structuredClone(after); return structuredClone(result);
        }); this.#tail = work.catch(() => {}); return work;
    }
}
function adapter(receipts: ReturnType<typeof scanReceipts>, store: ReplayStore, raw = (page: number) => rawUsagePage(page, { id: String(page) })) {
    const listUsagePage = vi.fn(async (q: { page: number; pageSize: number; startDate: string; endDate: string }) => {
        expect(store.inside).toBe(false); expect((q as Record<string, unknown>).userId).toBeUndefined();
        const request = { method: 'GET' as const, operation: 'native.usage.list' as const, query: { page: String(q.page), page_size: String(q.pageSize), start_date: q.startDate, end_date: q.endDate, timezone: 'UTC' as const, sort_order: 'asc' as const } };
        const receipt = rawReceipt(request, raw(q.page), store.now()); receipts.put(receipt); return projected(receipt);
    }); return { listUsagePage } as unknown as NativeSub2Api;
}
describe('actual usage scanner authoritative producer', () => {
    test('start/claim/fetch/apply resumes after reconstruction through typed unit replay and prepared persistence', async () => {
        const receipts = scanReceipts(), store = new ReplayStore(receipts), client = adapter(receipts, store), options = { store, client, binding: SCAN_BINDING, receipts, pageSize: 1, maxPagesPerTick: 1, now: () => SCAN_TIME };
        expect(await new NativeUsageScanner(options).runOnce()).toEqual({ pages: 1, rows: 1 }); expect(await new NativeUsageScanner(options).runOnce()).toEqual({ pages: 1, rows: 1 });
        const state = await store.read(), run = Object.values(state.scanRuns)[0]!;
        expect(store.proposals.map(p => p.kind)).toEqual(['usage_scan_start', 'usage_scan_claim', 'usage_scan_apply', 'usage_scan_claim', 'usage_scan_apply']); expect(store.prepared).toBe(5);
        expect(run).toMatchObject({ status: 'complete', page_count: 2, row_count: '2', partition_key: 'all_mapped_consumers', complete_for_declared_window: false, attempt_coverage: 'not_complete', debit_receipt_coverage: 'none' });
        expect(Object.keys(state.usage)).toHaveLength(2); expect(Object.values(state.usage).every(r => r.financial_posted === false && r.debit_receipt === null)).toBe(true); expect(state.journals).toEqual({}); expect(state.evidenceRecords).toEqual({});
        expect(store.units.every(u => u.evidenceIds.length === 0)).toBe(true); expect(store.units.some(u => u.changes.some(c => c.table === 'native_usage_sources'))).toBe(true); expect(store.proposals.flatMap(p => p.generatedIds)).toHaveLength(2);
    });
    test('actual native adapter plus independent GET port reaches the normalized replay seam using separate credentials', async () => {
        const calls: { domain: string; url: string }[] = [], receipts = scanReceipts(), store = new ReplayStore(receipts);
        const raw = rawUsagePage(1, { pages: 1, total: '1' });
        const adapterFetch = vi.fn(async (input: unknown, init?: RequestInit) => { expect(store.inside).toBe(false); expect(new Headers(init?.headers).get('x-api-key')).toBe('fixture-adapter-read'); calls.push({ domain: 'adapter', url: String(input) }); return new Response(raw); }) as typeof fetch;
        const independentFetch = vi.fn(async (input: unknown, init?: RequestInit) => { expect(store.inside).toBe(false); expect(new Headers(init?.headers).get('x-api-key')).toBe('fixture-independent-read'); calls.push({ domain: 'independent', url: String(input) }); return new Response(raw); }) as typeof fetch;
        const source = createUsageScanSourceRuntime({namespace:scanPolicy().namespace,now:()=>SCAN_TIME,transport:createNativeUsageReadSource({baseUrl:'https://native.fixture.invalid',readCredential:async()=> 'fixture-independent-read',now:()=>SCAN_TIME,fetcher:independentFetch})});
        receipts.ready = source.ready; receipts.lookup = source.lookup;
        const client = new NativeSub2ApiClient({ baseURL: 'https://native.fixture.invalid', profile: 'read', credentials: { read: { apiKey: 'fixture-adapter-read', actor: 'scanner-read-fixture' } }, capabilityScopes: ['native.read'], capabilityExpiresAt: '2026-12-03T00:00:00.000Z', now: () => Date.parse(SCAN_TIME) }, adapterFetch);
        try { expect(await new NativeUsageScanner({ store, client, binding: SCAN_BINDING, receipts, pageSize: 1, now: () => SCAN_TIME }).runOnce()).toEqual({ pages: 1, rows: 1 }); expect(store.prepared).toBe(3); expect(calls.filter(c => c.domain === 'adapter')).toHaveLength(1); expect(calls.filter(c => c.domain === 'independent').length).toBeGreaterThanOrEqual(4); expect(Object.values(store.state.usage)[0]?.native_row_id).toBe('9007199254740993'); expect(store.state.journals).toEqual({}); } finally { source.close(); client.close(); }
    });
    test('startup is closed with no independent receipt port or failed source probe', async () => { const receipts = scanReceipts(), store = new ReplayStore(receipts), client = adapter(receipts, store); expect(() => new NativeUsageScanner({ store, client, binding: SCAN_BINDING })).toThrow('INDEPENDENT_USAGE_SCAN_SOURCE_NOT_READY'); const scanner = new NativeUsageScanner({ store, client, binding: SCAN_BINDING, receipts: { ...receipts, ready: async () => false } }); await expect(scanner.runOnce()).rejects.toThrow('INDEPENDENT_USAGE_SCAN_SOURCE_NOT_READY'); expect(store.proposals).toEqual([]); expect(client.listUsagePage).not.toHaveBeenCalled(); });
    test('unverified adapter data creates only a replayed retry and no scan page or usage', async () => { const receipts = scanReceipts(), store = new ReplayStore(receipts), client = adapter(receipts, store); const original = client.listUsagePage; client.listUsagePage = vi.fn(async q => { const result = await original(q); receipts.rows.clear(); return result; }); const scanner = new NativeUsageScanner({ store, client, binding: SCAN_BINDING, receipts, pageSize: 1, now: () => SCAN_TIME }); expect(await scanner.runOnce()).toEqual({ pages: 0, rows: 0 }); expect(store.proposals.map(p => p.kind)).toEqual(['usage_scan_start', 'usage_scan_claim', 'usage_scan_fail']); expect(Object.values(store.state.scanRuns)[0]).toMatchObject({ page_count: 0, next_page: 1, failures: 1, lease_token: null, error: 'ORIGINAL_USAGE_PAGE_REJECTED' }); expect(store.state.scanPages).toEqual({}); expect(store.state.usage).toEqual({}); });
    test('changed row payload and OFFSET totals stay held and never overwrite immutable source rows', async () => { const receipts = scanReceipts(), store = new ReplayStore(receipts), client = adapter(receipts, store, p => rawUsagePage(p, { id: '1', cost: p === 1 ? '1' : '2', total: p === 1 ? '2' : '3' })); await new NativeUsageScanner({ store, client, binding: SCAN_BINDING, receipts, pageSize: 1, maxPagesPerTick: 2, now: () => SCAN_TIME }).runOnce(); expect(Object.keys(store.state.usage)).toHaveLength(1); expect(Object.values(store.state.usage)[0]).toMatchObject({ native_actual_cost_raw: '1', state: 'held' }); expect(Object.values(store.state.reconciliationCases)[0]).toMatchObject({ reason_code: 'SOURCE_ROW_CONFLICT' }); expect(Object.values(store.state.scanRuns)[0]?.gaps).toContain('SOURCE_OFFSET_DRIFT_OBSERVED'); expect(store.state.journals).toEqual({}); });
    test('empty fetched page is source-empty uncertainty and later mature-day scan remains incomplete', async () => { let now = SCAN_TIME; const receipts = scanReceipts(), store = new ReplayStore(receipts, () => now), client = adapter(receipts, store, p => rawUsagePage(p, { empty: true, total: '0', pages: 1 })), options = { store, client, binding: SCAN_BINDING, receipts, pageSize: 1, now: () => now }; await new NativeUsageScanner(options).runOnce(); now = '2026-12-02T00:02:00.000Z'; await new NativeUsageScanner(options).runOnce(); expect(Object.values(store.state.scanRuns).map(r => r.scan_mode)).toEqual(['overlap', 'mature_day']); expect(Object.values(store.state.scanRuns)[0]?.gaps).toContain('SOURCE_EMPTY_OR_CLEANED'); expect(store.units.every(u => u.evidenceIds.length === 0)).toBe(true); });
});
