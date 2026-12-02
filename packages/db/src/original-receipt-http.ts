import { createPublicKey, KeyObject } from 'node:crypto';
import { z } from 'zod';
import { StoreError } from './errors.js';
import { verifyRawEvidenceReceipt, type RawReceiptAuthority } from './normalized-source-port.js';
import type { TrustedEvidenceLookup } from './normalized-source-validation.js';

const instant = z.iso.datetime({ offset: true });
const label = z.string().min(1).max(200);
const authoritySchema = z.object({
  keyId: z.string().min(1).max(100), issuer: label, environment: z.string().min(1).max(100),
  publicKey: z.string().min(1).max(16384).regex(/^-----BEGIN PUBLIC KEY-----[\s\S]+-----END PUBLIC KEY-----\s*$/),
  method: z.enum(['provider_signature', 'native_http_verifier', 'independent_reconciliation']),
  allowedKinds: z.array(z.string().min(1).max(100)).min(1).max(100), validUntil: instant,
}).strict();
export const originalReceiptRecoveryConfigSchema = z.object({
  schema_version: z.literal(1), endpoint: z.url(), environment: z.string().regex(/^[a-z][a-z0-9_-]{1,63}$/),
  authorities: z.array(authoritySchema).min(1).max(32),
}).strict();
export type OriginalReceiptRecoveryConfig = z.infer<typeof originalReceiptRecoveryConfigSchema>;
export function parseOriginalReceiptRecoveryConfig(input: unknown, environment: string): OriginalReceiptRecoveryConfig {
  const config = originalReceiptRecoveryConfigSchema.parse(input);
  if (config.environment !== environment || config.authorities.some(a => a.environment !== environment))
    throw new StoreError('INVALID_CONFIG', 'ORIGINAL_RECEIPT_CONFIG_ENVIRONMENT_MISMATCH');
  return config;
}
export interface OriginalReceiptHttpOptions {
  /** Fixed approved HTTPS /source-evidence base. Never derived from receipt source_ref or payload. */
  endpoint: string;
  environment: string;
  token: string;
  authorities: readonly RawReceiptAuthority[];
  now?: () => string;
  fetch?: typeof fetch;
}
export interface OriginalReceiptHttpPort {
  readonly environment: string;
  readonly lookup: TrustedEvidenceLookup;
  /** Startup must prove the independent registry is readable for all configured receipt kinds. */
  ready(): Promise<void>;
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const envelopeSchema = z.object({
  raw_body_base64: z.string().min(4).max(1398104), signature: z.string().min(1).max(1024), registered_at: instant,
}).strict();
const readySchema = z.object({
  environment: z.string(), capability_kinds: z.array(z.string()).max(100), database: z.literal('registry-readable'),
}).passthrough();
function fail(code: string, config = false): never { throw new StoreError(config ? 'INVALID_CONFIG' : 'INVALID_STATE', code); }
async function boundedJson(response: Response, maximum: number): Promise<unknown> {
  const length = response.headers.get('content-length');
  if (length !== null && (!/^[0-9]+$/.test(length) || Number(length) > maximum)) fail('ORIGINAL_RECEIPT_RESPONSE_TOO_LARGE');
  if (!response.body) fail('ORIGINAL_RECEIPT_RESPONSE_INVALID');
  const reader = response.body.getReader(), chunks: Uint8Array[] = []; let bytes = 0;
  try {
    for (;;) {
      const next = await reader.read(); if (next.done) break; bytes += next.value.byteLength;
      if (bytes > maximum) { await reader.cancel(); fail('ORIGINAL_RECEIPT_RESPONSE_TOO_LARGE'); }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return fail('ORIGINAL_RECEIPT_RESPONSE_INVALID'); }
}
/** Read-only original registry port. It cannot persist, dispatch, or trust aggregate cached evidence. */
export function createOriginalReceiptHttpLookup(options: OriginalReceiptHttpOptions): OriginalReceiptHttpPort {
  let base: URL;
  try { base = new URL(options.endpoint); } catch { return fail('ORIGINAL_RECEIPT_ENDPOINT_REQUIRED', true); }
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash ||
      !['/source-evidence', '/source-evidence/'].includes(base.pathname)) fail('ORIGINAL_RECEIPT_ENDPOINT_REQUIRED', true);
  base.pathname = '/source-evidence/';
  if (!options.environment || !options.token || /[\r\n]/.test(options.token) ||
      options.authorities.length < 1 || options.authorities.length > 32) fail('ORIGINAL_RECEIPT_AUTHORITY_CONFIG_REQUIRED', true);
  const authorities: RawReceiptAuthority[] = [], keyIds = new Set<string>();
  for (const configured of options.authorities) {
    if (!configured.keyId || !configured.issuer || configured.environment !== options.environment || keyIds.has(configured.keyId) ||
        !['provider_signature', 'native_http_verifier', 'independent_reconciliation'].includes(configured.method) ||
        !configured.allowedKinds.length || !Number.isFinite(Date.parse(configured.validUntil))) fail('ORIGINAL_RECEIPT_AUTHORITY_CONFIG_REQUIRED', true);
    let publicKey: KeyObject;
    try {
      if (typeof configured.publicKey === 'string' && configured.publicKey.includes('PRIVATE KEY')) return fail('ORIGINAL_RECEIPT_PUBLIC_KEY_REQUIRED', true);
      publicKey = configured.publicKey instanceof KeyObject ? configured.publicKey : createPublicKey(configured.publicKey);
      if (publicKey.type !== 'public' || publicKey.asymmetricKeyType !== 'ed25519') return fail('ORIGINAL_RECEIPT_PUBLIC_KEY_REQUIRED', true);
    } catch { return fail('ORIGINAL_RECEIPT_PUBLIC_KEY_REQUIRED', true); }
    keyIds.add(configured.keyId);
    authorities.push({ ...configured, publicKey, allowedKinds: [...configured.allowedKinds], validUntil: new Date(configured.validUntil).toISOString() });
  }
  const environment = options.environment, token = options.token, now = options.now ?? (() => new Date().toISOString()), fetcher = options.fetch ?? fetch;
  let admitted = false;
  function liveAuthorities(at: string): RawReceiptAuthority[] {
    if (!Number.isFinite(Date.parse(at))) return fail('ORIGINAL_RECEIPT_CURRENT_TIME_INVALID');
    return authorities.filter(a => Date.parse(a.validUntil) > Date.parse(at));
  }
  async function get(suffix: string): Promise<Response> {
    return fetcher(new URL(suffix, base), { method: 'GET', redirect: 'error', cache: 'no-store', headers: { authorization: 'Bearer ' + token, accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  }
  return {
    environment,
    async ready() {
      admitted = false; const live = liveAuthorities(now());
      if (!live.length) fail('ORIGINAL_RECEIPT_CURRENT_AUTHORITY_REQUIRED', true);
      const response = await get('ready'); if (response.status !== 200) fail('ORIGINAL_RECEIPT_REGISTRY_NOT_READY');
      const r = readySchema.parse(await boundedJson(response, 65536));
      const kinds = [...new Set(live.flatMap(a => a.allowedKinds))];
      if (r.environment !== environment || kinds.some(kind => !r.capability_kinds.includes(kind))) fail('ORIGINAL_RECEIPT_REGISTRY_NOT_READY');
      admitted = true;
    },
    async lookup(id) {
      if (!admitted) fail('ORIGINAL_RECEIPT_REGISTRY_NOT_READY');
      if (!uuid.test(id)) fail('ORIGINAL_RECEIPT_ID_REQUIRED');
      const response = await get(id); if (response.status === 404 || response.status === 410) return undefined;
      if (response.status !== 200) fail('ORIGINAL_RECEIPT_LOOKUP_UNAVAILABLE');
      const envelope = envelopeSchema.parse(await boundedJson(response, 2097152)), raw = Buffer.from(envelope.raw_body_base64, 'base64');
      if (raw.toString('base64') !== envelope.raw_body_base64) fail('ORIGINAL_RECEIPT_RAW_ENCODING_REJECTED');
      const at = now(), registered = new Date(envelope.registered_at).toISOString(), live = liveAuthorities(at);
      if (Date.parse(registered) > Date.parse(at) || !live.length) fail('ORIGINAL_RECEIPT_CURRENT_AUTHORITY_REQUIRED');
      // Preserve historical admission: original bytes were authenticated within five minutes of issuance.
      // Current authority lifetime, expiry and revocation-filtered registry response remain mandatory NOW.
      const e = verifyRawEvidenceReceipt(raw, envelope.signature, environment, live, registered);
      if (e.id !== id || e.environment !== environment || e.revokedAt !== null ||
          Date.parse(e.issuedAt) > Date.parse(at) || Date.parse(e.expiresAt) <= Date.parse(at) ||
          Date.parse(e.issuedAt) >= Date.parse(e.expiresAt) ||
          (e.instance === null) !== (e.epoch === null) || e.instance === '' || e.epoch === '' || !e.rawDigest || !e.eventId || !e.targetDigest)
        fail('ORIGINAL_RECEIPT_CURRENT_SCOPE_REJECTED');
      return structuredClone(e);
    },
  };
}
