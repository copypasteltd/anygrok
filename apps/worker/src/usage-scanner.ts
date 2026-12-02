import { randomUUID } from 'node:crypto';
import { assertUsageScanPolicy, usageScanNamespace, usageScanStart, usageScanClaim, usageScanApply, usageScanFail, usageScanRequest, type DomainRecord, type UsageScanPolicy, type UsageScanKind, type UsageScanFailureCode } from '@anygrok/domain';
import { readUsageScanPage, captureNormalizedId, withNormalizedProposalContext, type PlatformStore, type UsageScanReceiptPort, type NormalizedProposalContext } from '@anygrok/db';
import { nativeConfigDigest, type NativeSub2Api, type RuntimeBinding } from '@anygrok/sub2api-adapter';
const text = (value: unknown): string => typeof value === 'string' ? value : '';
export interface UsageScannerOptions {
    store: PlatformStore; client: NativeSub2Api; binding: RuntimeBinding; receipts?: UsageScanReceiptPort;
    policy?: UsageScanPolicy; pageSize?: number; maxPagesPerTick?: number; overlapMs?: number; matureDays?: number;
    now?: () => string; id?: () => string;
}
export function createUsageScanPolicy(binding: RuntimeBinding, options: Pick<UsageScannerOptions, 'pageSize' | 'overlapMs' | 'matureDays'> = {}): UsageScanPolicy {
    const { environment, instance, epoch, native_commit, native_artifact_sha256, adapter_version, schema_version } = binding;
    const policy = { namespace: usageScanNamespace({ environment, instance, epoch, native_commit, native_artifact_sha256, adapter_version, schema_version }), pageSize: options.pageSize ?? 100, overlapMs: options.overlapMs ?? 172800000, matureDays: options.matureDays ?? 7, leaseMs: 30000, minIntervalMs: 60000 };
    assertUsageScanPolicy(policy); return policy;
}
/** Every state change is a typed proposal. Completion covers fetched pages only, never debits or all attempts. */
export class NativeUsageScanner {
    #options: UsageScannerOptions; #policy: UsageScanPolicy; #busy = false;
    constructor(options: UsageScannerOptions) {
        if (!options.receipts) throw new Error('INDEPENDENT_USAGE_SCAN_SOURCE_NOT_READY');
        const bound = createUsageScanPolicy(options.binding, options), policy = options.policy ?? bound;
        assertUsageScanPolicy(policy);
        if (nativeConfigDigest(policy.namespace) !== nativeConfigDigest(bound.namespace) || !Number.isSafeInteger(options.maxPagesPerTick ?? 4) || (options.maxPagesPerTick ?? 4) < 1 || (options.maxPagesPerTick ?? 4) > 100) throw new Error('Usage scan bounds or namespace rejected');
        this.#options = options; this.#policy = structuredClone(policy);
    }
    #now(): string { return this.#options.now?.() ?? new Date().toISOString(); }
    #id(): string { return this.#options.id?.() ?? randomUUID(); }
    async assertReady(): Promise<void> { if (!this.#options.receipts || !await this.#options.receipts.ready(this.#policy.namespace)) throw new Error('INDEPENDENT_USAGE_SCAN_SOURCE_NOT_READY'); }
    #propose<T>(kind: UsageScanKind, runId: string, body: DomainRecord, at: string, run: (deps: { now: () => string; id: () => string }) => T): T {
        const context: NormalizedProposalContext = { kind, subjectId: runId, actorSessionId: null, operationId: null, input: { params: {}, query: {}, headers: {}, body }, evidenceId: null, evidenceIds: [], generatedIds: [], occurredAt: at };
        return withNormalizedProposalContext(context, () => run({ now: () => at, id: () => captureNormalizedId(this.#id()) }));
    }
    async #fail(runId: string, token: string, page: number, code: UsageScanFailureCode): Promise<void> {
        await this.#propose('usage_scan_fail', runId, { lease_token: token, page, code }, this.#now(), deps => this.#options.store.transaction(state => usageScanFail(state, deps, this.#policy, runId, { lease_token: token, page }, code)));
    }
    async runOnce(): Promise<{ pages: number; rows: number }> {
        if (this.#busy) return { pages: 0, rows: 0 };
        this.#busy = true; let pages = 0, rows = 0;
        try {
            await this.assertReady();
            const proposedRunId = this.#id();
            const run = await this.#propose('usage_scan_start', proposedRunId, {}, this.#now(), deps => this.#options.store.transaction(state => usageScanStart(state, deps, this.#policy, proposedRunId)));
            if (!run) return { pages, rows };
            const runId = text(run.scan_run_id);
            for (let index = 0; index < (this.#options.maxPagesPerTick ?? 4); index++) {
                const token = this.#id(), claim = await this.#propose('usage_scan_claim', runId, { lease_token: token }, this.#now(), deps => this.#options.store.transaction(state => usageScanClaim(state, deps, this.#policy, runId, token)));
                if (!claim) break;
                const request = usageScanRequest(claim), page = Number(claim.next_page), query = request.query;
                let result;
                try { result = await this.#options.client.listUsagePage({ page, pageSize: Number(query.page_size), startDate: query.start_date, endDate: query.end_date, timezone: query.timezone, sortOrder: query.sort_order }); }
                catch { await this.#fail(runId, token, page, 'USAGE_PAGE_UNCONFIRMED'); break; }
                const sourceRef = result.evidenceRef;
                if (!result.data || !sourceRef || !/^native-response-sha256:[a-f0-9]{64}$/.test(sourceRef)) { await this.#fail(runId, token, page, 'USAGE_PAGE_UNCONFIRMED'); break; }
                const rawDigest = 'sha256:' + sourceRef.slice('native-response-sha256:'.length);
                let original;
                try {
                    const observedAt = this.#now();
                    original = await readUsageScanPage(this.#options.receipts, { namespace: this.#policy.namespace, request, sourceRef, rawDigest, occurredAt: observedAt, verificationNow: () => this.#now(), claimedAt: text(claim.claimed_at) });
                    if (nativeConfigDigest(original.data) !== nativeConfigDigest(result.data)) throw new Error('ORIGINAL_USAGE_PAGE_PROJECTION_SUBSTITUTED');
                } catch { await this.#fail(runId, token, page, 'ORIGINAL_USAGE_PAGE_REJECTED'); break; }
                const observedAt = this.#now(), projected = { ...original, observedAt };
                const processed = await this.#propose('usage_scan_apply', runId, { lease_token: token, page, source_ref: sourceRef, raw_digest: rawDigest }, observedAt,
                    deps => this.#options.store.transaction(state => usageScanApply(state, deps, this.#policy, runId, { lease_token: token, page, source_ref: sourceRef, raw_digest: rawDigest }, projected)));
                pages++; rows += processed.count; if (processed.stop) break;
            }
            return { pages, rows };
        } finally { this.#busy = false; }
    }
}
