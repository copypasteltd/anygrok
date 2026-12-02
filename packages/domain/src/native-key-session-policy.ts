import type {DomainRecord, PlatformState} from './types.js';
import {PlatformError} from './types.js';
import {approvedIdentityPolicy} from './config-runtime.js';
import {commandDigest} from './context.js';

const text = (value: unknown): string => typeof value === 'string' ? value : '';
const object = (value: unknown): DomainRecord => value && typeof value === 'object' && !Array.isArray(value) ? value as DomainRecord : {};
function requirePolicy(ok: unknown): asserts ok {if (!ok) throw new PlatformError('NATIVE_KEY_IDENTITY_POLICY_UNAVAILABLE', 503);}
function field(row: DomainRecord, camel: string, snake: string): unknown {
    requirePolicy(row[camel] === undefined || row[snake] === undefined || row[camel] === row[snake]); return row[camel] ?? row[snake];
}
export interface NativeKeySessionPolicyInput {environment: string; now: string; expectedIdleTtlMs?: number; sessionId?: string;}
/** Server-owned state authority only. A deployment expectation never overrides approved policy or revives an invalid managed policy. */
export function nativeKeySessionPolicy(state: PlatformState, input: NativeKeySessionPolicyInput): {idleTtlMs: number; managed: boolean} {
    const at = Date.parse(input.now); requirePolicy(Number.isFinite(at));
    if (input.expectedIdleTtlMs !== undefined) requirePolicy(Number.isSafeInteger(input.expectedIdleTtlMs) && input.expectedIdleTtlMs >= 60000 && input.expectedIdleTtlMs <= 1800000);
    const managed = Boolean(state.gates['config_runtime/identity_policy']) || Object.values(state.configs).some(row => row.kind === 'identity_policy' && ['active', 'retired'].includes(text(row.state)));
    if (!managed) {requirePolicy(input.expectedIdleTtlMs === undefined || input.expectedIdleTtlMs === 1800000); return {idleTtlMs: 1800000, managed: false};}
    let policy: DomainRecord | undefined;
    try {policy = approvedIdentityPolicy(state, {now: () => input.now, id: () => {throw Error('NATIVE_KEY_IDENTITY_POLICY_READ_ONLY');}, demo: state.demo, environment: input.environment});}
    catch {throw new PlatformError('NATIVE_KEY_IDENTITY_POLICY_UNAVAILABLE', 503);}
    requirePolicy(policy && policy.environment === input.environment);
    const sessionPolicy = object(policy.session), idle = sessionPolicy.idle_ttl_ms, absolute = sessionPolicy.absolute_ttl_ms;
    requirePolicy(typeof idle === 'number' && Number.isSafeInteger(idle) && idle >= 60000 && idle <= 1800000 && typeof absolute === 'number' && Number.isSafeInteger(absolute) && absolute >= 60000 && absolute <= 86400000);
    requirePolicy(input.expectedIdleTtlMs === undefined || input.expectedIdleTtlMs === idle);
    if (input.sessionId !== undefined) {
        const matches = Object.values(state.sessions).filter(row => field(row, 'sessionId', 'session_id') === input.sessionId); requirePolicy(matches.length === 1);
        const row = matches[0]!, {approval_id: _approvalId, ...payload} = policy;
        requirePolicy(field(row, 'policyVersion', 'policy_version') === policy.version && field(row, 'keyVersion', 'key_version') === sessionPolicy.key_version &&
            field(row, 'policyDigest', 'policy_digest') === commandDigest('identityPolicy', {params: {}, body: payload}));
        const created = Date.parse(text(field(row, 'createdAt', 'created_at'))), last = Date.parse(text(row.lastSeenAt ?? row.lastSeen ?? row.last_seen_at ?? field(row, 'createdAt', 'created_at'))), expires = Date.parse(text(field(row, 'expiresAt', 'expires_at')));
        requirePolicy(Number.isFinite(created) && Number.isFinite(last) && Number.isFinite(expires) && created <= last && last <= at && created + absolute > at && last + idle > at && expires > at);
    }
    return {idleTtlMs: idle, managed: true};
}
