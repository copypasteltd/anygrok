import { createHash, createPublicKey, verify } from 'node:crypto';
import { z } from 'zod';

const sha = z.string().regex(/^[a-f0-9]{64}$/);
export const runtimeBindingSchema = z.object({
    environment: z.string().min(1).max(100), instance: z.string().min(1).max(100), epoch: z.string().min(1).max(100),
    native_commit: z.string().regex(/^[a-f0-9]{40}$/), native_artifact_sha256: sha, config_sha256: sha,
    adapter_version: z.literal('anygrok-sub2api-v0.5'), schema_version: z.literal('native-http-v1'),
    profile: z.enum(['bff', 'read', 'provision', 'supply', 'credit', 'refund_control', 'bonus_issue'])
}).strict();
export type RuntimeBinding = z.infer<typeof runtimeBindingSchema>;
const scopeSchema = z.enum(['native.read', 'native.user.delegate', 'native.key.write', 'native.key.expiry', 'native.key.ip_allowlist', 'native.key.rotation', 'native.supply.isolation', 'native.provision', 'native.supply', 'native.supply.observation', 'native.credit', 'native.refund_control', 'native.bonus.issue']);
export type NativeScope = z.infer<typeof scopeSchema>;
const manifestSchema = z.object({
    schema_version: z.literal('anygrok.capabilities.v1'), binding: runtimeBindingSchema,
    issued_at: z.string().datetime({ offset: true }), expires_at: z.string().datetime({ offset: true }),
    approval_id: z.string().min(1).max(200), signer_id: z.string().min(1).max(200),
    executions: z.array(z.object({ scope: scopeSchema, environment: z.enum(['synthetic', 'authorized_native']),
        result: z.literal('passed'), evidence_sha256: sha, executed_at: z.string().datetime({ offset: true })
    }).strict()).min(1).max(10), signature: z.string().min(1).max(1024)
}).strict();
export interface VerifiedNativeCapabilities {
    readonly binding: RuntimeBinding;
    readonly scopes: readonly NativeScope[];
    readonly manifestDigest: string;
    readonly expiresAt: string;
}
/** Sorted canonical JSON is the signed representation; secrets must never be part of a binding. */
export function canonicalNativeJSON(value: unknown): string {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonicalNativeJSON).join(',') + ']';
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonicalNativeJSON((value as Record<string, unknown>)[k])).join(',') + '}';
}
export function nativeConfigDigest(value: unknown): string { return createHash('sha256').update(canonicalNativeJSON(value)).digest('hex'); }
/** A signed attestation binds already executed evidence. It does NOT run native tests or turn source review into proof. */
export function verifyNativeCapabilityManifest(input: unknown, expected: RuntimeBinding, publicKeys: Readonly<Record<string, string>>, options: { now?: string; allowSynthetic?: boolean } = {}): VerifiedNativeCapabilities {
    const manifest = manifestSchema.parse(input), binding = runtimeBindingSchema.parse(expected);
    const { signature, ...payload } = manifest;
    const key = publicKeys[manifest.signer_id];
    const now = Date.parse(options.now ?? new Date().toISOString());
    if (!key || canonicalNativeJSON(manifest.binding) !== canonicalNativeJSON(binding) ||
        !Number.isFinite(now) || Date.parse(manifest.issued_at) > now || Date.parse(manifest.expires_at) <= now ||
        Date.parse(manifest.expires_at) <= Date.parse(manifest.issued_at) ||
        manifest.executions.some(e => Date.parse(e.executed_at) > now || Date.parse(e.executed_at) > Date.parse(manifest.issued_at) ||
            e.environment === 'synthetic' && options.allowSynthetic !== true) ||
        new Set(manifest.executions.map(e => e.scope)).size !== manifest.executions.length) throw new Error('Native capability evidence rejected');
    const signingKey = createPublicKey(key);
    if (signingKey.asymmetricKeyType !== 'ed25519' || !verify(null, Buffer.from(canonicalNativeJSON(payload)), signingKey, Buffer.from(signature, 'base64'))) throw new Error('Native capability signature rejected');
    const allowed: Record<RuntimeBinding['profile'], NativeScope[]> = { bff: ['native.read', 'native.user.delegate', 'native.key.write', 'native.key.expiry', 'native.key.ip_allowlist', 'native.key.rotation'], read: ['native.read'], provision: ['native.read', 'native.provision'], supply: ['native.read', 'native.supply', 'native.supply.observation', 'native.supply.isolation', 'native.user.delegate'], credit: ['native.credit'], refund_control: ['native.refund_control'],bonus_issue:['native.bonus.issue'] };
    if (manifest.executions.some(e => !allowed[binding.profile].includes(e.scope))) throw new Error('Native profile scope rejected');
    return Object.freeze({ binding: Object.freeze(binding), scopes: Object.freeze(manifest.executions.map(e => e.scope)), manifestDigest: nativeConfigDigest(manifest), expiresAt: manifest.expires_at });
}
