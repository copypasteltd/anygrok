import { z } from 'zod';
import { nativeInteger } from './safety.js';
import type { NativeId, NumericString } from './types.js';

/** Pinned Sub2API f53641e: counters are observations, never included allowance. */
const integer = nativeInteger.pipe(z.string().max(19).refine(value => value.length <= 19 && BigInt(value) <= 9223372036854775807n));
const timestamp = z.string().max(40).datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value)));
export const grokQuotaWindowSchema = z.object({
    limit: integer.optional(),
    remaining: integer.optional(),
    reset_unix: integer.optional(),
    reset_at: timestamp.optional(),
});

export interface NativeGrokQuotaWindow {
    limit?: NumericString;
    remaining?: NumericString;
    reset_unix?: NumericString;
    reset_at?: string;
}
export type NativeGrokQuotaSnapshotState = 'billing_observed' | 'observed' | 'no_headers' | 'unknown_until_first_response';
export interface NativeGrokUsageSnapshot {
    source?: 'active' | 'passive';
    updated_at?: string;
    grok_request_quota?: NativeGrokQuotaWindow;
    grok_token_quota?: NativeGrokQuotaWindow;
    grok_retry_after_seconds?: NumericString;
    /** Only the literal emitted by the pinned source is retained; this is not a grant. */
    grok_entitlement_status?: 'forbidden';
    grok_quota_snapshot_state?: NativeGrokQuotaSnapshotState;
    grok_last_quota_probe_at?: string;
    grok_last_headers_seen_at?: string;
    grok_last_status_code?: NumericString;
    needs_reauth?: boolean;
    is_forbidden?: boolean;
    error_code?: 'quota_unknown' | 'unauthenticated' | 'forbidden' | 'rate_limited' | 'spending_limit' | 'unrecognized';
    upstream_error_present?: true;
}
export interface NativeGrokUsageObservation {
    requestedAccountId: NativeId;
    source: 'native_http_observation';
    classification: 'upstream_snapshot_only';
    includedRemaining: null;
    entitlementVerified: false;
    snapshot: NativeGrokUsageSnapshot;
    sourceUpdatedAt?: string;
    sourceUpdatedAtKind?: 'last_headers_seen_at' | 'last_quota_probe_at';
}

// Every object strips extras, including nested billing, credentials, error text and PII.
export const grokUsageSnapshotSchema = z.object({
    source: z.enum(['active', 'passive']).optional(),
    updated_at: timestamp.optional(),
    grok_request_quota: grokQuotaWindowSchema.optional(),
    grok_token_quota: grokQuotaWindowSchema.optional(),
    grok_retry_after_seconds: integer.optional(),
    grok_entitlement_status: z.preprocess(value => value === 'forbidden' ? value : undefined, z.literal('forbidden').optional()),
    grok_quota_snapshot_state: z.enum(['billing_observed', 'observed', 'no_headers', 'unknown_until_first_response']).optional(),
    grok_last_quota_probe_at: timestamp.optional(),
    grok_last_headers_seen_at: timestamp.optional(),
    grok_last_status_code: integer.optional(),
    needs_reauth: z.boolean().optional(),
    is_forbidden: z.boolean().optional(),
    error_code: z.preprocess(value => value === undefined || value === '' ? undefined : typeof value === 'string' && ['quota_unknown', 'unauthenticated', 'forbidden', 'rate_limited', 'spending_limit'].includes(value) ? value : 'unrecognized', z.enum(['quota_unknown', 'unauthenticated', 'forbidden', 'rate_limited', 'spending_limit', 'unrecognized']).optional()),
    error: z.unknown().optional(),
}).transform((value): NativeGrokUsageSnapshot => {
    // Zod optional outputs may contain explicit undefined; retain omission semantics.
    const {error,...safe}=value;
    return {...Object.fromEntries(Object.entries(safe).filter(([, field]) => field !== undefined)),...(error!==undefined&&error!==null&&error!==''?{upstream_error_present:true as const}:{})} as NativeGrokUsageSnapshot;
});

/** UsageInfo has no account ID: bind only the ID used for the fixed native request. */
export function grokUsageObservation(requestedAccountId: NativeId, snapshot: NativeGrokUsageSnapshot): NativeGrokUsageObservation {
    const observation: NativeGrokUsageObservation = {
        requestedAccountId, source: 'native_http_observation', classification: 'upstream_snapshot_only',
        includedRemaining: null, entitlementVerified: false, snapshot,
    };
    // updated_at can be fallback construction time. It never establishes source freshness.
    if (snapshot.grok_quota_snapshot_state && snapshot.grok_quota_snapshot_state !== 'unknown_until_first_response') {
        const headers = snapshot.grok_last_headers_seen_at, probe = snapshot.grok_last_quota_probe_at;
        if (headers && (!probe || Date.parse(headers) >= Date.parse(probe))) {
            observation.sourceUpdatedAt = headers;
            observation.sourceUpdatedAtKind = 'last_headers_seen_at';
        } else if (probe) {
            observation.sourceUpdatedAt = probe;
            observation.sourceUpdatedAtKind = 'last_quota_probe_at';
        }
    }
    return observation;
}
