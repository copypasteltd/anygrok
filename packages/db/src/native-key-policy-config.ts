import type {DomainRecord, NativeKeyPolicy, PlatformState} from '@anygrok/domain';
import {StoreError} from './errors.js';
import {requireNativeKeyPolicy} from './native-key-replay.js';
import {normalizedDigest} from './normalized-validation.js';
import type {TrustedEvidenceLookup} from './normalized-source-validation.js';

const sha = /^sha256:[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const maxProfiles = 256;
function configCheck(ok: unknown): asserts ok {
    if (!ok) throw new StoreError('INVALID_CONFIG', 'NATIVE_KEY_VERIFIER_POLICY_CONFIG_INVALID');
}
function proofCheck(ok: unknown): asserts ok {
    if (!ok) throw new StoreError('INVALID_STATE', 'INDEPENDENT_NATIVE_KEY_POLICY_BOOTSTRAP_REQUIRED');
}
/** Inspect only own data properties; neither inherited fields nor getters are configuration. */
function record(value: unknown, allowed?: readonly string[], required = allowed): Record<string, unknown> {
    configCheck(value !== null && typeof value === 'object' && !Array.isArray(value));
    const prototype = Object.getPrototypeOf(value);
    configCheck(prototype === Object.prototype || prototype === null);
    const keys = Reflect.ownKeys(value);
    configCheck(keys.length <= (allowed?.length ?? maxProfiles));
    for (const key of keys) {
        configCheck(typeof key === 'string' && (!allowed || allowed.includes(key)));
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        configCheck(descriptor && 'value' in descriptor && descriptor.enumerable);
    }
    configCheck(!required || required.every(key => Object.hasOwn(value, key)));
    return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
    configCheck(typeof value === 'string' && value.length > 0 && value.length <= max && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value));
    return value;
}
/** Reject Date.parse rollover, local times and leap seconds without changing fingerprint bytes. */
function instant(value: unknown): number {
    configCheck(typeof value === 'string' && value.length <= 35);
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-](\d{2}):(\d{2}))$/.exec(value);
    configCheck(match);
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    configCheck(year >= 1000 && month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(year, month, 0)).getUTCDate()
        && Number(match[4]) < 24 && Number(match[5]) < 60 && Number(match[6]) < 60
        && Number(match[7] ?? 0) < 24 && Number(match[8] ?? 0) < 60 && Number.isFinite(Date.parse(value)));
    return Date.parse(value);
}
function nativeId(value: unknown): string {
    configCheck(typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n);
    return value;
}
function fields(value: unknown): NonNullable<NativeKeyPolicy['keyFields']> {
    configCheck(Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype && value.length <= 2);
    const keys = Reflect.ownKeys(value);
    configCheck(keys.length === value.length + 1);
    const result: ('expiry' | 'ip_allowlist')[] = [];
    for (let index = 0; index < value.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        configCheck(descriptor && 'value' in descriptor && descriptor.enumerable);
        const field: unknown = descriptor.value;
        configCheck(field === 'expiry' || field === 'ip_allowlist');
        configCheck(!result.includes(field));
        result.push(field);
    }
    return Object.freeze(result);
}

/**
 * Optional server-owned configuration, not evidence. Absence is supported and keeps Key replay closed.
 * No defaults for identity/groups/profiles and no API verified flag. The returned clone is deeply frozen.
 */
export function parseNativeKeyVerifierPolicy(value: unknown, environment: string): NativeKeyPolicy | undefined {
    text(environment, 100);
    if (value === undefined) return undefined;
    const row = record(value, ['writeIdentity', 'evidenceRef', 'groups', 'accessProfiles', 'keyFields'], ['writeIdentity', 'evidenceRef', 'groups', 'accessProfiles']);
    const identity = record(row.writeIdentity, ['environment', 'instance', 'epoch', 'credentialVersionRef', 'contractDigest', 'approvedAt']);
    const writeIdentity = Object.freeze({
        environment: text(identity.environment, 100), instance: text(identity.instance, 200), epoch: text(identity.epoch, 200),
        credentialVersionRef: text(identity.credentialVersionRef, 200), contractDigest: text(identity.contractDigest, 71), approvedAt: text(identity.approvedAt, 35),
    });
    configCheck(writeIdentity.environment === environment && sha.test(writeIdentity.contractDigest));
    instant(writeIdentity.approvedAt);
    const evidenceRef = text(row.evidenceRef, 36);
    configCheck(uuid.test(evidenceRef));
    const groupRow = record(row.groups, ['official', 'market']);
    const groups = Object.freeze({official: nativeId(groupRow.official), market: nativeId(groupRow.market)});
    configCheck(groups.official !== groups.market);
    const profiles = record(row.accessProfiles);
    configCheck(Object.keys(profiles).length > 0);
    const accessProfiles: Record<string, {readonly group: 'official' | 'market'}> = {};
    for (const id of Object.keys(profiles)) {
        configCheck(uuid.test(id));
        const profile = record(profiles[id], ['group']);
        configCheck(profile.group === 'official' || profile.group === 'market');
        accessProfiles[id] = Object.freeze({group: profile.group});
    }
    return Object.freeze({writeIdentity, evidenceRef, groups, accessProfiles: Object.freeze(accessProfiles),
        ...(Object.hasOwn(row, 'keyFields') ? {keyFields: fields(row.keyFields)} : {})});
}

/**
 * Before listening, require both the current independent registry and the authoritative aggregate receipt.
 * The injected lookup MUST be a registry read port, never an aggregate fallback. No evidence is registered
 * or renewed here. Replay still invokes requireNativeKeyPolicy against the live lookup on each operation.
 */
export async function requireNativeKeyVerifierPolicyBootstrap(
    state: PlatformState, policy: NativeKeyPolicy, environment: string, now: string, lookup: TrustedEvidenceLookup,
): Promise<NativeKeyPolicy> {
    // Clone and freeze before the first await, so a retained caller reference cannot race the proof check.
    const immutable = parseNativeKeyVerifierPolicy(policy, environment);
    configCheck(immutable);
    const at = instant(now), approved = instant(immutable.writeIdentity.approvedAt);
    proofCheck(approved <= at && state.demo === false);
    const proof = await requireNativeKeyPolicy(state, immutable, environment, now, lookup);
    const row = state.evidenceRecords[immutable.evidenceRef];
    // Same Round 1 snapshot/fingerprint. contractDigest remains the artifact-bound reference inside it.
    const snapshot = {write_identity: immutable.writeIdentity, groups: immutable.groups,
        access_profiles: immutable.accessProfiles, key_fields: [...(immutable.keyFields ?? [])]};
    const target = normalizedDigest(snapshot);
    const issued = instant(proof.issuedAt), expires = instant(proof.expiresAt);
    proofCheck(approved <= issued && issued <= at && issued < expires && expires > at
        && typeof proof.rawDigest === 'string' && sha.test(proof.rawDigest)
        && typeof proof.issuer === 'string' && proof.issuer.length > 0 && proof.issuer.length <= 200 && proof.issuer.trim() === proof.issuer && !/[\u0000-\u001f\u007f]/.test(proof.issuer)
        && typeof proof.sourceRef === 'string' && proof.sourceRef.length > 0 && proof.sourceRef.length <= 500 && proof.sourceRef.trim() === proof.sourceRef && !/[\u0000-\u001f\u007f]/.test(proof.sourceRef)
        && proof.revokedAt === null && proof.targetDigest === target && proof.payloadDigest === target
        && normalizedDigest(proof.payload) === target
        && row && row.evidence_id === proof.id && row.kind === proof.kind && row.subject_id === proof.subjectId
        && row.environment === proof.environment && row.instance === proof.instance && row.epoch === proof.epoch
        && row.verification_method === proof.method && row.issuer_id === proof.issuer && row.verified_by === proof.issuer
        && row.source_ref === proof.sourceRef && row.simulation === false && row.revoked_at === null
        && (row.source_raw_digest === undefined || row.source_raw_digest === proof.rawDigest));
    const verified = instant(row.verified_at);
    proofCheck(issued <= verified && verified <= at);
    const receipt: DomainRecord = {kind: row.kind!, subject_id: row.subject_id!, target_digest: row.target_digest!,
        payload: row.payload!, payload_digest: row.payload_digest!, environment: row.environment!, instance: row.instance!, epoch: row.epoch!,
        issued_at: row.issued_at!, expires_at: row.expires_at!, source_ref: row.source_ref!, simulation: row.simulation!};
    proofCheck(row.receipt_digest === normalizedDigest(receipt));
    return immutable;
}
