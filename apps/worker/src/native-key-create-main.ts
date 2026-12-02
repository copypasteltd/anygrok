/** Isolated entry: node --import tsx apps/worker/src/native-key-create-main.ts --check-config|--serve <absolute-config>. */
import {createDecipheriv, createHash, createPrivateKey, createPublicKey, hkdfSync} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat, open, realpath} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {z} from 'zod';
import {canonicalJson, createSourceEvidenceHttpPort, databaseTrustedEvidenceLookup, openReadOnlyBusinessDatabase, parseEnvelope, parseNativeKeyVerifierPolicy} from '@anygrok/db';
import {canonicalNativeJSON, FileKeySecretStore, loadNativeRuntimePolicy, nativeConfigDigest, readBoundedNativeJSON} from '@anygrok/sub2api-adapter';
import {verifyNativeSourceDatabaseRole} from './native-source-attestor.js';
import {createNativeKeyCreateServer, FileNativeKeyCreateReceiptStore, NativeKeyCreateExecutor, type NativeKeyCreateDelegation} from './native-key-create-executor.js';

const configSchema = z.object({schema_version: z.literal('anygrok.native-key-create.v1'), host: z.literal('127.0.0.1'), port: z.number().int().min(1024).max(65535),
    native_runtime_policy_path: z.string().min(1), key_policy: z.unknown(), key_id: z.string().min(1).max(100), issuer: z.string().min(1).max(200), private_key_path: z.string().min(1),
    registry_endpoint: z.string().url(), secret_store_directory: z.string().min(1), receipt_store_directory: z.string().min(1), delegation_secret_directory: z.string().min(1),
    secret_delivery: z.object({enabled: z.literal(true)}).strict().optional(),
    delegation_probe: z.object({consumer_id: z.string().uuid(), native_user_id: z.string().regex(/^[1-9][0-9]{0,18}$/)}).strict()}).strict();
export type NativeKeyCreateConfig = z.infer<typeof configSchema>;
export function parseNativeKeyCreateConfig(value: unknown): NativeKeyCreateConfig {
    const config = configSchema.parse(value);
    for (const file of [config.native_runtime_policy_path, config.private_key_path, config.secret_store_directory, config.receipt_store_directory, config.delegation_secret_directory]) {
        if (!path.isAbsolute(file)) throw new Error('KEY_CREATE_ABSOLUTE_PRIVATE_PATH_REQUIRED');
    }
    if (new Set([config.secret_store_directory, config.receipt_store_directory, config.delegation_secret_directory].map(p => path.resolve(p).toLowerCase())).size !== 3) throw new Error('KEY_CREATE_PRIVATE_STORES_MUST_BE_SEPARATE');
    const registry = new URL(config.registry_endpoint);
    if (registry.protocol !== 'https:' || registry.username || registry.password || registry.search || registry.hash || registry.pathname !== '/evidence-receipt') throw new Error('KEY_CREATE_FIXED_REGISTRY_ENDPOINT_REQUIRED');
    return config;
}
function credentialDomains(env: NodeJS.ProcessEnv) {
    const forbidden = /^(?:SUB2API_(?:ADMIN|BILLING|READ)_KEY|NATIVE_(?:ADMIN|BILLING|PROVISION|SUPPLY|CREDIT|READ|BFF|SOURCE)_(?:KEY|DATABASE_URL|PRIVATE_KEY|SECRET_ENCRYPTION_KEY))$/;
    if (Object.keys(env).some(k => forbidden.test(k))) throw new Error('KEY_CREATE_CREDENTIAL_DOMAIN_REJECTED');
}
async function boundedFile(file: string, max: number): Promise<Buffer> {
    const info = await lstat(file); if (!info.isFile() || info.isSymbolicLink() || info.size > max) throw new Error('KEY_CREATE_PRIVATE_FILE_REJECTED');
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {const actual = await handle.stat(); if (actual.dev !== info.dev || actual.ino !== info.ino || actual.size > max) throw new Error('KEY_CREATE_PRIVATE_FILE_REJECTED'); return await handle.readFile();}
    finally {await handle.close();}
}
export async function runNativeKeyCreateCLI(args: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
    const [mode, file, extra] = args;
    if (!file || extra || !['--check-config', '--serve'].includes(mode ?? '')) throw new Error('KEY_CREATE_USAGE: --check-config|--serve <absolute-config>');
    credentialDomains(env);
    const config = parseNativeKeyCreateConfig(await readBoundedNativeJSON(file));
    const now = () => new Date().toISOString();
    const loaded = await loadNativeRuntimePolicy(config.native_runtime_policy_path, 'bff', JSON.parse(env.NATIVE_KEY_CREATE_CAPABILITY_PUBLIC_KEYS ?? '{}'), {now: now()});
    const policy = parseNativeKeyVerifierPolicy(config.key_policy, loaded.binding.environment);
    if (!policy || loaded.policy.allow_private_http || loaded.capabilities.scopes.some(s => !['native.user.delegate', 'native.key.write', 'native.key.expiry', 'native.key.ip_allowlist'].includes(s))
        || !loaded.capabilities.scopes.includes('native.user.delegate') || !loaded.capabilities.scopes.includes('native.key.write')
        || policy.writeIdentity.instance !== loaded.binding.instance || policy.writeIdentity.epoch !== loaded.binding.epoch
        || policy.writeIdentity.contractDigest !== 'sha256:' + loaded.binding.native_artifact_sha256) throw new Error('KEY_CREATE_POLICY_BINDING_REJECTED');
    const privateKey = createPrivateKey(await boundedFile(config.private_key_path, 65536));
    if (createPublicKey(privateKey).asymmetricKeyType !== 'ed25519') throw new Error('KEY_CREATE_SIGNER_REJECTED');
    if (mode === '--check-config') {
        console.log(JSON.stringify({status: 'configuration-parsed-not-ready', listen: config.host + ':' + config.port, profile: 'bff', database: 'not-connected',
            native: 'not-contacted', registry: 'not-contacted', stores: 'not-opened', original_capture: 'configuration-only', delivery: config.secret_delivery ? 'configuration-only-not-ready' : 'disabled'}));
        return;
    }
    const businessURL = env.NATIVE_KEY_CREATE_DATABASE_URL, nativeDB = env.NATIVE_DATABASE_URL, registryToken = env.NATIVE_KEY_CREATE_REGISTRY_TOKEN,
        serviceToken = env.NATIVE_KEY_CREATE_SERVICE_TOKEN, encryptionKey = env.NATIVE_KEY_CREATE_SECRET_ENCRYPTION_KEY, delegationKey = env.NATIVE_KEY_CREATE_DELEGATION_DECRYPTION_KEY;
    if (!businessURL || !nativeDB || !registryToken || !serviceToken || !encryptionKey || !/^[a-f0-9]{64}$/.test(encryptionKey) || !delegationKey || !/^[a-f0-9]{64}$/.test(delegationKey)) throw new Error('KEY_CREATE_ISOLATED_PRIVATE_ENV_REQUIRED');
    const db = await openReadOnlyBusinessDatabase(businessURL, nativeDB);
    let secrets: FileKeySecretStore | undefined, receipts: FileNativeKeyCreateReceiptStore | undefined, executor: NativeKeyCreateExecutor | undefined;
    try {
        await verifyNativeSourceDatabaseRole(db);
        const trusted = databaseTrustedEvidenceLookup({$queryRaw: db.$queryRaw.bind(db), $executeRaw: async () => {throw new Error('KEY_CREATE_REGISTRY_READ_ONLY');}});
        const lookupEvidence = async (evidenceId: string) => {
            const e = await trusted(evidenceId), binding = loaded.binding;
            if (!e || e.revokedAt) return undefined;
            const digest = (value: unknown) => 'sha256:' + nativeConfigDigest(value);
            if (e.id !== evidenceId || !['native_key_policy', 'native_key_create_receipt', 'native_key_readback', 'native_key_mapping', 'native_key_secret_ready', 'native_key_secret_consumption'].includes(e.kind)
                || e.method !== 'native_http_verifier' || !e.issuer || !e.sourceRef || e.environment !== binding.environment || e.instance !== binding.instance || e.epoch !== binding.epoch
                || !/^sha256:[a-f0-9]{64}$/.test(e.rawDigest ?? '') || !/^sha256:[a-f0-9]{64}$/.test(e.targetDigest ?? '') || e.payloadDigest !== digest(e.payload)
                || e.issuedAt > now() || e.expiresAt <= now()) throw new Error('KEY_CREATE_CURRENT_REGISTRY_AUTHORITY_REJECTED');
            const receipt = {kind: e.kind, subject_id: e.subjectId, target_digest: e.targetDigest!, payload: structuredClone(e.payload), payload_digest: e.payloadDigest,
                environment: e.environment, instance: e.instance, epoch: e.epoch, issued_at: e.issuedAt, expires_at: e.expiresAt, source_ref: e.sourceRef, simulation: false};
            canonicalNativeJSON(receipt);
            return {evidence_id: e.id, ...receipt, status: 'verified', verification_method: e.method, issuer_id: e.issuer, verified_by: e.issuer,
                verified_at: e.issuedAt, revoked_at: null, receipt_digest: digest(receipt), source_raw_digest: e.rawDigest!};
        };
        const readSnapshot = async () => {
            const rows = await db.$queryRaw<{version: number; revision: string; digest: string; payload: unknown}[]>`SELECT version,revision::text,digest,payload FROM anygrok_business.runtime_state WHERE id='platform'`;
            if (rows.length !== 1) throw new Error('KEY_CREATE_AUTHORITATIVE_BEFORE_STATE_REQUIRED');
            const row = rows[0]!; return parseEnvelope(canonicalJson({format: 'anygrok-runtime-state', version: row.version, revision: row.revision, digest: row.digest, payload: row.payload})).payload;
        };
        const delegation: NativeKeyCreateDelegation = {
            async readCredential(consumerId, nativeUserId) {
                const state = await readSnapshot(), consumer = state.consumers[consumerId];
                if (!consumer || consumer.native_user_id !== nativeUserId || consumer.environment !== loaded.binding.environment || consumer.native_instance !== loaded.binding.instance
                    || consumer.native_epoch !== loaded.binding.epoch || typeof consumer.native_alias !== 'string' || typeof consumer.native_password_ref !== 'string') return undefined;
                const root = path.resolve(config.delegation_secret_directory), info = await lstat(root);
                if (!info.isDirectory() || info.isSymbolicLink() || await realpath(root) !== root) throw new Error('KEY_CREATE_DELEGATION_ROOT_REJECTED');
                const bytes = await boundedFile(path.join(root, createHash('sha256').update(consumer.native_password_ref).digest('hex') + '.secret'), 131072);
                const blob = z.object({v: z.literal(1), iv: z.string().regex(/^[a-f0-9]{24}$/), tag: z.string().regex(/^[a-f0-9]{32}$/), data: z.string().max(160000)}).strict().parse(JSON.parse(bytes.toString('utf8')));
                const cipher = createDecipheriv('aes-256-gcm', Buffer.from(delegationKey, 'hex'), Buffer.from(blob.iv, 'hex'));
                cipher.setAAD(Buffer.from(consumer.native_password_ref)); cipher.setAuthTag(Buffer.from(blob.tag, 'hex'));
                const decrypted = Buffer.concat([cipher.update(Buffer.from(blob.data, 'base64')), cipher.final()]);
                try {
                    let password = decrypted.toString('utf8');
                    if (password.startsWith('{')) {
                        const value = z.object({schema: z.literal('anygrok.secret.v2'), value: z.string().min(1), expires_at: z.string().datetime({offset: true}).nullable().optional()}).strict().parse(JSON.parse(password));
                        if (value.expires_at && value.expires_at <= now()) return undefined; password = value.value;
                    }
                    if (!password || password.length > 16384 || /[\r\n]/.test(password)) throw new Error('KEY_CREATE_DELEGATION_REJECTED');
                    return {alias: consumer.native_alias, password};
                } finally {decrypted.fill(0);}
            },
            async ready() {try {const credential = await this.readCredential(config.delegation_probe.consumer_id, config.delegation_probe.native_user_id); if (!credential) return false; credential.password = ''; return true;} catch {return false;}}
        };
        const registryEndpoint = new URL(config.registry_endpoint);
        const probeRegistry = async () => {
            const response = await fetch(new URL('/source-evidence/ready', registryEndpoint), {headers: {authorization: 'Bearer ' + registryToken}, redirect: 'error', signal: AbortSignal.timeout(10000)});
            if (!response.ok) throw new Error('KEY_CREATE_REGISTRY_NOT_READY');
            const reply = await response.json() as {environment?: string; capability_kinds?: unknown};
            if (reply.environment !== loaded.binding.environment || !Array.isArray(reply.capability_kinds) || !['native_key_create_receipt', ...(config.secret_delivery ? ['native_key_secret_ready', 'native_key_secret_consumption'] : [])].every(kind => (reply.capability_kinds as unknown[]).includes(kind))) throw new Error('KEY_CREATE_REGISTRY_SCOPE_REJECTED');
        };
        secrets = await FileKeySecretStore.open(config.secret_store_directory, Buffer.from(encryptionKey, 'hex'), {ttlMs: 120000});
        const integrityKey = Buffer.from(hkdfSync('sha256', Buffer.from(encryptionKey, 'hex'), Buffer.from('anygrok-key-create'), Buffer.from('nonsecret-receipt-integrity-v1'), 32));
        try {receipts = await FileNativeKeyCreateReceiptStore.open(config.receipt_store_directory, integrityKey);} finally {integrityKey.fill(0);}
        executor = new NativeKeyCreateExecutor({binding: loaded.binding, capabilities: loaded.capabilities, policy, nativeBaseURL: loaded.policy.base_url,
            quarantineGroupId: loaded.policy.groups.quarantine, secretStore: secrets, receipts, readSnapshot, lookupEvidence, delegation,
            ...(config.secret_delivery ? {secretDelivery: config.secret_delivery} : {}), signer: {issuer: config.issuer, keyId: config.key_id, privateKey}, registryEndpoint: registryEndpoint.href,
            persistence: createSourceEvidenceHttpPort({endpoint: registryEndpoint.href, environment: loaded.binding.environment, capabilityKinds: ['native_key_create_receipt', ...(config.secret_delivery ? ['native_key_secret_ready', 'native_key_secret_consumption'] : [])], authorization: async () => registryToken}), probeRegistry, now});
        await executor.preflight();
        const server = createNativeKeyCreateServer({executor, serviceToken});
        await new Promise<void>((resolve, reject) => {server.once('error', reject); server.listen(config.port, config.host, resolve);});
        console.log(JSON.stringify({status: 'listening-loopback', listen: config.host + ':' + config.port, profile: 'isolated-user-delegated-key-create',
            original_capture: 'ready', delivery: config.secret_delivery ? 'configuration-only-not-ready' : 'disabled', warning: 'Requires private authenticated TLS/mTLS ingress; no admin/billing/native DB access'}));
        for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => {executor?.close(); secrets?.close(); receipts?.close(); void db.$disconnect();}));
    } catch {executor?.close(); secrets?.close(); receipts?.close(); await db.$disconnect(); throw new Error('KEY_CREATE_STARTUP_REJECTED');}
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    runNativeKeyCreateCLI(process.argv.slice(2)).catch(() => {console.error('KEY_CREATE_CONFIGURATION_OR_STARTUP_REJECTED'); process.exitCode = 1;});
}
