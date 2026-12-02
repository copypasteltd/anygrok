import { createHash } from 'node:crypto';
import { assertUsageScanPolicy, usageScanStart, usageScanClaim, usageScanApply, usageScanFail, usageScanRequest, type DomainRecord, type PlatformState, type UsageScanNamespace, type UsageScanPolicy, type UsageScanRequest, type UsageScanPageOutcome, type UsageScanDependencies, type UsageScanItem, type UsageScanKind, type UsageScanFailureCode } from '@anygrok/domain';
import { StoreError } from './errors.js';
import { normalizedDigest } from './normalized-validation.js';

/** Injected in the independent verifier, outside the runtime DB transaction. Never accepts parsed desired facts. */
export interface UsageScanRawReceipt {
    namespace: UsageScanNamespace; request: UsageScanRequest; sourceRef: string; rawDigest: string;
    status: number; rawBody: string; observedAt: string;
}
export interface UsageScanReceiptLookup { namespace: UsageScanNamespace; request: UsageScanRequest; sourceRef: string; rawDigest: string }
export interface UsageScanReceiptPort {
    ready(namespace: UsageScanNamespace): Promise<boolean>;
    lookup(input: UsageScanReceiptLookup): Promise<UsageScanRawReceipt | undefined>;
}
export interface UsageScanReplayOptions { policy: UsageScanPolicy; receipts?: UsageScanReceiptPort; now?: () => string }
/** Structurally compatible with the shared proposal; closed fields are checked again here. */
export interface UsageScanProposal {
    kind: UsageScanKind; subjectId: string; actorSessionId: string | null; operationId: string | null;
    evidenceId: string | null; evidenceIds: string[]; input: { params: Record<string, string>; query: Record<string, unknown>; headers: Record<string, string | undefined>; body: unknown } | null;
}
function reject(code: string): never { throw new StoreError('INVALID_STATE', code); }
function record(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) reject('ORIGINAL_USAGE_PAGE_REJECTED'); return value as Record<string, unknown>; }
function exact(value: unknown, keys: readonly string[]): Record<string, unknown> { const row = record(value); if (Object.keys(row).length !== keys.length || keys.some(k => !Object.hasOwn(row, k))) reject('USAGE_SCAN_PROPOSAL_FIELDS_REJECTED'); return row; }
class NativeNumeric { constructor(readonly lexeme: string) {} }
function number(row: Record<string, unknown>, key: string, kind: 'id' | 'integer' | 'decimal'): string {
    const v = row[key]; if (!(v instanceof NativeNumeric)) reject('ORIGINAL_USAGE_NUMERIC_LEXEME_REQUIRED');
    const value = v.lexeme, rule = kind === 'id' ? /^[1-9][0-9]{0,18}$/ : kind === 'integer' ? /^(?:0|[1-9][0-9]{0,29})$/ : /^-?(?:0|[1-9][0-9]*)(?:[.][0-9]+)?(?:[eE][+-]?[0-9]{1,3})?$/;
    if (value.length > 128 || !rule.test(value) || kind === 'id' && BigInt(value) > 9223372036854775807n) reject('ORIGINAL_USAGE_NUMERIC_VALUE_REJECTED'); return value;
}
function text(row: Record<string, unknown>, key: string, max: number): string { const value = row[key]; if (typeof value !== 'string' || value.length > max) reject('ORIGINAL_USAGE_TEXT_REJECTED'); return value; }
function instant(value: string): number { const ms = Date.parse(value); if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) || !Number.isFinite(ms) || new Date(ms).toISOString() !== value) reject('ORIGINAL_USAGE_TIMESTAMP_REJECTED'); return ms; }
function parseItem(value: unknown): UsageScanItem {
    const row = record(value), createdAt = text(row, 'created_at', 40);
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(createdAt);
    if (!match || Number(match[2]) < 1 || Number(match[2]) > 12 || Number(match[3]) < 1 || Number(match[3]) > new Date(Date.UTC(Number(match[1]), Number(match[2]), 0)).getUTCDate() || Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6]) > 59 || Number(match[7] ?? 0) > 23 || Number(match[8] ?? 0) > 59 || !Number.isFinite(Date.parse(createdAt))) reject('ORIGINAL_USAGE_ROW_TIMESTAMP_REJECTED');
    return { id: number(row, 'id', 'id'), userId: number(row, 'user_id', 'id'), apiKeyId: number(row, 'api_key_id', 'id'), accountId: row.account_id === null ? null : number(row, 'account_id', 'id'), requestId: text(row, 'request_id', 4096), model: text(row, 'model', 512), inputTokens: number(row, 'input_tokens', 'integer'), outputTokens: number(row, 'output_tokens', 'integer'), totalCost: number(row, 'total_cost', 'decimal'), actualCost: number(row, 'actual_cost', 'decimal'), createdAt, billingType: number(row, 'billing_type', 'integer'), source: 'native_http_observation', debitReceipt: false };
}
/** Parser only accepts numeric wire values from the native contract; JS-rounded IDs never cross this boundary. */
export function parseUsageScanRawPage(rawBody: string, expected: UsageScanRequest): UsageScanPageOutcome['data'] {
    if (typeof rawBody !== 'string' || Buffer.byteLength(rawBody) > 1048576) reject('ORIGINAL_USAGE_PAGE_SIZE_REJECTED');
    let value: unknown;
    try { value = JSON.parse(rawBody, (_key: string, item: unknown, context?: { source?: string }) => typeof item === 'number' ? new NativeNumeric(context?.source ?? '') : item); } catch { reject('ORIGINAL_USAGE_PAGE_JSON_REJECTED'); }
    const envelope = record(value); if (number(envelope, 'code', 'integer') !== '0') reject('ORIGINAL_USAGE_PAGE_CODE_REJECTED');
    const row = record(envelope.data); if (!Array.isArray(row.items) || row.items.length > Number(expected.query.page_size)) reject('ORIGINAL_USAGE_PAGE_ITEMS_REJECTED');
    const page = number(row, 'page', 'integer'), pageSize = number(row, 'page_size', 'integer'), total = number(row, 'total', 'integer'), pages = number(row, 'pages', 'integer');
    if (page !== expected.query.page || pageSize !== expected.query.page_size || BigInt(page) < 1n || BigInt(pages) < BigInt(page) || BigInt(pages) > 2147483646n) reject('ORIGINAL_USAGE_PAGE_RANGE_REJECTED');
    return { items: row.items.map(parseItem), page, pageSize, total, pages, source: 'native_http_observation', debitReceipt: false };
}
/** Validate an independently obtained original response, never the worker's self-asserted projection. */
export async function readUsageScanPage(receipts: UsageScanReceiptPort | undefined, input: UsageScanReceiptLookup & { occurredAt: string; verificationNow: string | (() => string); claimedAt: string }): Promise<UsageScanPageOutcome> {
    if (!receipts || !await receipts.ready(input.namespace)) reject('INDEPENDENT_USAGE_SCAN_SOURCE_NOT_READY');
    if (!/^sha256:[a-f0-9]{64}$/.test(input.rawDigest) || input.sourceRef !== 'native-response-sha256:' + input.rawDigest.slice(7)) reject('ORIGINAL_USAGE_SOURCE_REFERENCE_REJECTED');
    const receipt = await receipts.lookup({ namespace: input.namespace, request: input.request, sourceRef: input.sourceRef, rawDigest: input.rawDigest });
    if (!receipt) reject('ORIGINAL_USAGE_PAGE_UNAVAILABLE');
    if (receipt.sourceRef !== input.sourceRef || receipt.rawDigest !== input.rawDigest || normalizedDigest(receipt.namespace) !== normalizedDigest(input.namespace) || normalizedDigest(receipt.request) !== normalizedDigest(input.request) || receipt.status < 200 || receipt.status >= 300 || typeof receipt.rawBody !== 'string' || 'sha256:' + createHash('sha256').update(receipt.rawBody).digest('hex') !== input.rawDigest) reject('ORIGINAL_USAGE_PAGE_SUBSTITUTED');
    const fetched = instant(receipt.observedAt), current = instant(typeof input.verificationNow === 'function' ? input.verificationNow() : input.verificationNow), proposed = instant(input.occurredAt), claimed = instant(input.claimedAt);
    if (fetched < claimed || fetched > current || current - fetched > 300000 || proposed < claimed || proposed > current || current - proposed > 300000) reject('ORIGINAL_USAGE_PAGE_TIME_REJECTED');
    return { request: structuredClone(input.request), sourceRef: receipt.sourceRef, rawDigest: receipt.rawDigest, observedAt: input.occurredAt, data: parseUsageScanRawPage(receipt.rawBody, input.request) };
}
/** The shared service owns fresh DB snapshot, fixed clock, generated-ID sequence, final state/unit digest checks. */
export async function replayUsageScanProposal(after: PlatformState, proposal: UsageScanProposal, deps: UsageScanDependencies, options: UsageScanReplayOptions): Promise<void> {
    assertUsageScanPolicy(options.policy);
    if (!options.receipts || !await options.receipts.ready(options.policy.namespace)) reject('INDEPENDENT_USAGE_SCAN_SOURCE_NOT_READY');
    if (proposal.actorSessionId !== null || proposal.operationId !== null || proposal.evidenceId !== null || proposal.evidenceIds.length !== 0 || !proposal.input || Object.keys(proposal.input.params).length || Object.keys(proposal.input.query).length || Object.keys(proposal.input.headers).length) reject('USAGE_SCAN_PROPOSAL_SCOPE_REJECTED');
    switch (proposal.kind) {
        case 'usage_scan_start': exact(proposal.input.body, []); usageScanStart(after, deps, options.policy, proposal.subjectId); break;
        case 'usage_scan_claim': { const body = exact(proposal.input.body, ['lease_token']); if (typeof body.lease_token !== 'string') reject('USAGE_SCAN_PROPOSAL_LEASE_REQUIRED'); usageScanClaim(after, deps, options.policy, proposal.subjectId, body.lease_token); break; }
        case 'usage_scan_fail': { const body = exact(proposal.input.body, ['lease_token', 'page', 'code']); if (typeof body.lease_token !== 'string' || !Number.isSafeInteger(body.page) || typeof body.code !== 'string') reject('USAGE_SCAN_PROPOSAL_FAILURE_REQUIRED'); usageScanFail(after, deps, options.policy, proposal.subjectId, { lease_token: body.lease_token, page: body.page as number }, body.code as UsageScanFailureCode); break; }
        case 'usage_scan_apply': {
            const body = exact(proposal.input.body, ['lease_token', 'page', 'source_ref', 'raw_digest']);
            if (typeof body.lease_token !== 'string' || !Number.isSafeInteger(body.page) || typeof body.source_ref !== 'string' || typeof body.raw_digest !== 'string') reject('USAGE_SCAN_PROPOSAL_PAGE_REQUIRED');
            const run = after.scanRuns[proposal.subjectId]; if (!run || run.lease_token !== body.lease_token || run.next_page !== body.page || run.status !== 'running') reject('USAGE_SCAN_PROPOSAL_CLAIM_CHANGED');
            const verifierNow = options.now ?? deps.now;
            if (instant(String(run.lease_until)) <= instant(verifierNow())) reject('USAGE_SCAN_PROPOSAL_LEASE_EXPIRED');
            const page = await readUsageScanPage(options.receipts, { namespace: options.policy.namespace, request: usageScanRequest(run), sourceRef: body.source_ref, rawDigest: body.raw_digest, occurredAt: deps.now(), verificationNow: verifierNow, claimedAt: String(run.claimed_at) });
            if (instant(String(run.lease_until)) <= instant(verifierNow())) reject('USAGE_SCAN_PROPOSAL_LEASE_EXPIRED');
            usageScanApply(after, deps, options.policy, proposal.subjectId, { lease_token: body.lease_token, page: body.page as number, source_ref: body.source_ref, raw_digest: body.raw_digest }, page); break;
        }
        default: reject('USAGE_SCAN_TRANSITION_NOT_ALLOWED');
    }
}
