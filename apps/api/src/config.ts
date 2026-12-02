import { randomBytes, createHash } from 'node:crypto';
import { validateBusinessDatabaseUrl } from '@anygrok/db';
import { z } from 'zod';
const identifier = z.string().min(1).max(120).regex(/^[A-Za-z0-9:_-]+$/);
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const timestamp = z.iso.datetime();
const safePath = z.string().min(1).max(256).regex(/^\/[a-zA-Z0-9/_-]*$/);
/** Deployment files select exact versioned policy. Approval references are checked against authoritative business state, not booleans. */
export const identityPolicySchema = z.object({
    schema_version: z.literal(1), version: identifier, environment: identifier, approval_id: z.uuid(), valid_from: timestamp, expires_at: timestamp,
    session: z.object({ key_version: identifier, absolute_ttl_ms: z.number().int().min(60000).max(86400000), idle_ttl_ms: z.number().int().min(60000).max(1800000), activity_interval_ms: z.number().int().min(1000).max(60000), oauth_ttl_ms: z.number().int().min(30000).max(600000), ceremony_ttl_ms: z.number().int().min(30000).max(300000), step_up_ttl_ms: z.number().int().min(10000).max(300000), auth_freshness_ms: z.number().int().min(30000).max(600000), rotate_on_step_up: z.literal(true) }).strict(),
    x: z.object({ config_version: identifier, client_id: identifier, redirect_uri: z.url(), scopes: z.tuple([z.literal('tweet.read'), z.literal('users.read')]) }).strict().optional(),
    agreement: z.object({ agreement_version_id: z.uuid(), digest, text: z.string().min(1).max(50000), url: safePath.refine(v => v.startsWith('/legal/')) }).strict().refine(a => a.digest === 'sha256:' + createHash('sha256').update(a.text, 'utf8').digest('hex'), 'Agreement digest must match exact published text').optional(),
    notification: z.object({ provider_id: identifier, endpoint_origin: z.url(), receipt_public_key: z.object({ kty: z.literal('OKP'), crv: z.literal('Ed25519'), x: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict(), verification_ttl_ms: z.number().int().min(60000).max(3600000), contact_ttl_ms: z.number().int().min(86400000).max(31536000000), max_contact_channels: z.number().int().min(1).max(5), request_timeout_ms: z.number().int().min(100).max(15000) }).strict().refine(n => { const u = new URL(n.endpoint_origin); return u.protocol === 'https:' && u.origin === n.endpoint_origin; }, 'Fixed HTTPS notification origin required').optional(),
    webauthn: z.object({ bootstrap_ttl_ms: z.number().int().min(30000).max(3600000), recovery_ttl_ms: z.number().int().min(60000).max(604800000), recovery_cooldown_ms: z.number().int().min(0).max(604800000), minimum_recovery_evidence: z.number().int().min(2).max(10), allowed_step_up_actions: z.array(identifier).min(1).max(100), recovery_evidence_kinds: z.array(identifier).min(1).max(20) }).strict().optional()
}).strict().refine(p => p.expires_at > p.valid_from, 'Policy validity interval');
export type IdentityPolicy = z.infer<typeof identityPolicySchema>;
export const opsOidcConfigSchema = z.object({
    schema_version: z.literal(1), version: identifier, environment: identifier, approval_id: z.uuid(), issuer: z.url(), client_id: identifier, redirect_uri: z.url(),
    authorization_endpoint: z.url(), token_endpoint: z.url(), jwks_uri: z.url(), algorithms: z.array(z.enum(['RS256', 'ES256'])).min(1).max(2),
    required_acr: identifier, required_amr: z.array(identifier).min(1).max(10)
}).strict();
export type OpsOidcConfig = z.infer<typeof opsOidcConfigSchema>;
export interface RuntimeConfig {
    mode: 'demo' | 'native';
    nodeEnv: string;
    environment: string;
    host: string;
    port: number;
    appOrigin: string;
    opsOrigin: string;
    cookieSecure: boolean;
    sessionKey: string;
    webhookSecret: string;
    demoAllowed: boolean;
    storeDriver: 'memory' | 'file' | 'postgres';
    stateFile: string;
    databaseUrl: string | undefined;
    nativeDatabaseUrl: string | undefined;
    nativeBaseUrl: string | undefined;
    xClientId: string | undefined;
    xClientSecret: string | undefined;
    xRedirectUri: string | undefined;
    xApproved: boolean;
    identityPolicy?: IdentityPolicy;
    opsOidc?: OpsOidcConfig;
}
export function loadConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
    if (env['ANYGROK_MODE'] && !['demo', 'native'].includes(env['ANYGROK_MODE']))
        throw new Error('ANYGROK_MODE must be demo or native');
    const mode = env['ANYGROK_MODE'] === 'native' ? 'native' : 'demo';
    const nodeEnv = env['NODE_ENV'] ?? 'development';
    const environment = env['ANYGROK_ENVIRONMENT'] ?? (mode === 'demo' ? 'simulation' : '');
    if (!/^[a-z][a-z0-9_-]{1,63}$/.test(environment)) throw new Error('ANYGROK_ENVIRONMENT is required for native mode');
    const prod = nodeEnv === 'production';
    const host = env['HOST'] ?? '127.0.0.1';
    const port = Number(env['PORT'] ?? '4100');
    if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
        throw new Error('Invalid PORT');
    const appOrigin = env['APP_ORIGIN'] ?? 'http://127.0.0.1:5174';
    const opsOrigin = env['OPS_ORIGIN'] ?? 'http://127.0.0.1:5175';
    for (const origin of [appOrigin, opsOrigin]) {
        const u = new URL(origin);
        if (u.origin !== origin || !['https:', 'http:'].includes(u.protocol))
            throw new Error('Exact origin required');
        if (prod && u.protocol !== 'https:')
            throw new Error('Production origins require HTTPS');
    }
    const storeDriver = env['STORE_DRIVER'] ?? (mode === 'demo' ? 'file' : 'postgres');
    if (!['memory', 'file', 'postgres'].includes(storeDriver))
        throw new Error('Invalid STORE_DRIVER');
    if (prod && (mode === 'demo' || storeDriver !== 'postgres'))
        throw new Error('Production requires native mode and PostgreSQL');
    if (mode === 'native' && storeDriver !== 'postgres')
        throw new Error('Native mode requires PostgreSQL');
    const sessionKey = env['SESSION_HMAC_KEY'] ?? (prod ? '' : randomBytes(32).toString('hex'));
    if (sessionKey.length < 32)
        throw new Error('SESSION_HMAC_KEY must contain at least 32 characters');
    const webhookSecret = env['MOCK_WEBHOOK_SECRET'] ?? (mode === 'demo' ? randomBytes(32).toString('hex') : '');
    const databaseUrl = env['DATABASE_URL'];
    if (storeDriver === 'postgres' && !databaseUrl)
        throw new Error('DATABASE_URL required');
    if (databaseUrl)
        validateBusinessDatabaseUrl(databaseUrl, env['NATIVE_DATABASE_URL']);
    const identityPolicy = env['IDENTITY_POLICY_JSON'] ? identityPolicySchema.parse(JSON.parse(env['IDENTITY_POLICY_JSON'])) : undefined;
    const opsOidc = env['OPS_OIDC_CONFIG_JSON'] ? opsOidcConfigSchema.parse(JSON.parse(env['OPS_OIDC_CONFIG_JSON'])) : undefined;
    if (identityPolicy && identityPolicy.environment !== environment || opsOidc && opsOidc.environment !== environment) throw new Error('Identity policy environment mismatch');
    if (identityPolicy?.x) {
        const callback = new URL(identityPolicy.x.redirect_uri);
        if (callback.origin !== appOrigin || callback.pathname !== '/api/v1/auth/x/callback' || callback.search || callback.hash || callback.username || callback.password) throw new Error('Unapproved X callback');
        if (env['X_CLIENT_ID'] && env['X_CLIENT_ID'] !== identityPolicy.x.client_id || env['X_REDIRECT_URI'] && env['X_REDIRECT_URI'] !== identityPolicy.x.redirect_uri) throw new Error('X policy/config mismatch');
    }
    if (opsOidc) {
        const issuer = new URL(opsOidc.issuer);
        if (issuer.protocol !== 'https:' || issuer.username || issuer.password || issuer.search || issuer.hash) throw new Error('Fixed HTTPS OIDC issuer required');
        for (const endpoint of [opsOidc.authorization_endpoint, opsOidc.token_endpoint, opsOidc.jwks_uri]) { const u = new URL(endpoint); if (u.origin !== issuer.origin || u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) throw new Error('OIDC endpoints must use fixed issuer origin'); }
        const callback = new URL(opsOidc.redirect_uri);
        if (callback.origin !== opsOrigin || callback.pathname !== '/api/v1/auth/ops/callback' || callback.search || callback.hash || callback.username || callback.password) throw new Error('Unapproved OIDC callback');
    }
    return { ...(identityPolicy ? { identityPolicy } : {}), ...(opsOidc ? { opsOidc } : {}), mode, nodeEnv, environment, host, port, appOrigin, opsOrigin, cookieSecure: prod || appOrigin.startsWith('https:'), sessionKey, webhookSecret, demoAllowed: mode === 'demo' && !prod, storeDriver: storeDriver as RuntimeConfig['storeDriver'], stateFile: env['STATE_FILE'] ?? '.runtime/state/platform.runtimestate', databaseUrl, nativeDatabaseUrl: env['NATIVE_DATABASE_URL'], nativeBaseUrl: env['SUB2API_BASE_URL'], xClientId: env['X_CLIENT_ID'], xClientSecret: env['X_CLIENT_SECRET'], xRedirectUri: env['X_REDIRECT_URI'], xApproved: env['X_OAUTH_APPROVED'] === 'true' };
}

