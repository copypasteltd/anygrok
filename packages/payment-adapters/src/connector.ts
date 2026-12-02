import { createHash, createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { isIP } from 'node:net';
import { z } from 'zod';

const label = z.string().min(1).max(200).regex(/^[A-Za-z0-9_:/.-]+$/);
const sha = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const instant = z.iso.datetime({ offset: true });
const decimal = z.string().max(80).regex(/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,12})?$/);
export const connectorMoneySchema = z.object({ amount: decimal, currency_config_id: label, monetary_scale_version_id: label }).strict();
export type ConnectorMoney = z.infer<typeof connectorMoneySchema>;
export const connectorPolicySchema = z.object({
  schema_version: z.literal('anygrok.connector.v1'), enabled: z.boolean().default(false), config_id: label, version: label,
  environment: label, instance: label, epoch: label, provider_id: label, merchant_id: label, channel_config_id: label,
  currency_code: z.string().regex(/^[A-Z][A-Z0-9_]{2,11}$/), currency_config_id: label, monetary_scale_version_id: label,
  base_url: z.url(), checkout_origins: z.array(z.url()).max(20), request_key_id: label,
  receipt_authorities: z.array(z.object({ key_id: label, authority_id: label, public_key: z.string().min(100).max(4096), valid_until: instant }).strict()).min(1).max(20),
  approval_ids: z.array(label).min(1).max(20), expires_at: instant,
  timeout_ms: z.number().int().min(100).max(30000).default(10000), max_response_bytes: z.number().int().min(512).max(1048576).default(262144),
  max_receipt_age_ms: z.number().int().min(1000).max(300000).default(300000),
}).strict();
export type ConnectorPolicy = z.infer<typeof connectorPolicySchema>;
export const connectorIntentSchemas = Object.freeze({
  create_payment: z.object({ order_id: label, quote_id: label, quote_digest: sha, policy_id: label, policy_digest: sha.optional(), merchant_order_ref: label.optional(), provider: label.optional(), merchant_id: label, channel_config_id: label, amount: connectorMoneySchema, environment: label }).strict(),
  payout: z.object({ payout_id: label, merchant_payout_ref: label, quote_digest: sha.optional(), destination_id: label, destination_version: label, gross: connectorMoneySchema, fee: connectorMoneySchema, tax: connectorMoneySchema, net: connectorMoneySchema, merchant_id: label, channel_config_id: label, currency_code: label.optional(), policy_id: label, policy_digest: sha.optional(), environment: label }).strict(),
  refund: z.object({ refund_id: label, order_id: label, consumer_id: label.optional(), original_transaction_id: label, merchant_ref: label, merchant_id: label, provider: label.optional(), channel_config_id: label.optional(), amount: connectorMoneySchema, policy_id: label, policy_digest: sha.optional(), environment: label, reclaim_evidence_id: label.optional() }).strict(),
});
export const connectorCommandSchema = z.object({
  operation_id: label, operation_kind: z.enum(['create_payment', 'payout', 'refund']), subject_id: label,
  intent_digest: sha, intent: z.record(z.string(), z.unknown()), send_fence: z.string().regex(/^[1-9][0-9]*$/), merchant_ref: label,
}).strict();
export type ConnectorCommand = z.infer<typeof connectorCommandSchema>;
export const connectorRequestSchema = connectorCommandSchema.extend({
  schema_version: z.literal('anygrok.connector.v1'), action: z.enum(['create_payment', 'payout', 'refund', 'query_create_payment', 'query_payout', 'query_refund']),
  config_id: label, config_version: label, environment: label, instance: label, epoch: label, provider: label, merchant_id: label, channel_config_id: label, currency_code: label, issued_at: instant,
}).strict();
export type ConnectorRequest = z.infer<typeof connectorRequestSchema>;
/** Same raw-byte Ed25519 envelope as the API trusted receipt ingress. No verified flag is accepted. */
export const connectorReceiptSchema = z.object({
  schema_version: z.literal('anygrok.evidence-receipt.v1'), event_id: z.string().min(1).max(200), key_id: z.string().min(1).max(100),
  kind: z.string().min(1).max(100), subject_id: z.string().min(1).max(200), target_digest: sha,
  payload: z.record(z.string(), z.unknown()), environment: z.string().min(1).max(100), instance: z.string().max(100).optional(), epoch: z.string().max(100).optional(),
  issued_at: instant, expires_at: instant, source_ref: z.string().min(1).max(500), simulation: z.boolean().optional(),
}).strict();
export type ConnectorEnvelope = z.infer<typeof connectorReceiptSchema>;
const common = { provider: label, merchant_id: label, channel_config_id: label, currency_code: label, environment: label, operation_id: label, intent_digest: sha, merchant_ref: label };
const checkout = z.object({ ...common, order_id: label, amount: connectorMoneySchema, checkout_url: z.url(), conclusion: z.literal('created') }).strict();
const payment = z.object({ ...common, order_id: label, amount: connectorMoneySchema, transaction_id: label, event_id: label, occurred_at: instant, conclusion: z.literal('received') }).strict();
const payout = z.object({ ...common, payout_id: label, merchant_payout_ref: label, destination_id: label, destination_version: label, gross: connectorMoneySchema, fee: connectorMoneySchema, tax: connectorMoneySchema, net: connectorMoneySchema, transaction_id: label, event_id: label, conclusion: z.enum(['paid', 'definitively_not_paid']), finality: z.literal('cannot_pay_later').optional(), original_submission_closed: z.boolean().optional() }).strict();
const refund = z.object({ ...common, refund_id: label, order_id: label, original_transaction_id: label, amount: connectorMoneySchema, transaction_id: label, event_id: label, conclusion: z.literal('refunded') }).strict();
const status = z.object({ ...common, status: z.enum(['pending', 'not_found']), original_action: z.enum(['create_payment', 'payout', 'refund']) }).strict();
export const connectorPayloadSchemas = Object.freeze({ checkout_session: checkout, payment_receipt: payment, payout_receipt: payout, refund_receipt: refund, connector_status: status });
export interface SignedConnectorReceipt { readonly raw_body_base64: string; readonly signature: string; }
export type ConnectorResult = { kind: 'receipt'; receipt: SignedConnectorReceipt } | { kind: 'unknown'; reason: string };
export interface ValidatedConnectorReceipt { envelope: ConnectorEnvelope; authority_id: string; raw_digest: string; }
export interface PaymentConnector {
  readonly policy: Readonly<ConnectorPolicy>;
  preflight(command: ConnectorCommand): void;
  execute(command: ConnectorCommand, mode: 'send_once' | 'query_original'): Promise<ConnectorResult>;
  validateReceipt(receipt: SignedConnectorReceipt, command: ConnectorCommand): ValidatedConnectorReceipt;
  verifyEvidence(receipt: SignedConnectorReceipt, command: ConnectorCommand, evidence: Readonly<Record<string, unknown>>): boolean;
}
export interface ConnectorOptions { request_private_key: string | KeyObject; fetch?: typeof fetch; now?: () => string; }
export class ConnectorError extends Error { constructor(readonly code: string) { super(code); this.name = 'ConnectorError'; } }
function fail(code: string): never { throw new ConnectorError(code); }
export function connectorCanonical(value: unknown, depth = 0): string {
  if (depth > 32) return fail('CONNECTOR_JSON_DEPTH');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isSafeInteger(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(item => connectorCanonical(item, depth + 1)).join(',') + ']';
  if (value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + connectorCanonical((value as Record<string, unknown>)[key], depth + 1)).join(',') + '}';
  return fail('CONNECTOR_NON_JSON_VALUE');
}
export function connectorDigest(value: unknown): string { return 'sha256:' + createHash('sha256').update(connectorCanonical(value)).digest('hex'); }
/** Approval targets canonical policy contents, excluding the circular list of approval references. */
export function connectorPolicyDigest(input: unknown): string { const { approval_ids: _ids, ...payload } = connectorPolicySchema.parse(input); return connectorDigest(payload); }
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('CONNECTOR_INTENT_INVALID'); return value as Record<string, unknown>; }
function same(a: unknown, b: unknown): boolean { return connectorCanonical(a) === connectorCanonical(b); }
function fixedURL(value: string, originOnly = false, allowCheckoutQuery = false): URL {
  const url = new URL(value), host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || !allowCheckoutQuery && url.search || url.hash || isIP(host.replace(/^\[|\]$/g, '')) || !host.includes('.') || /(?:^|\.)(?:localhost|local|internal)$/.test(host) || host.endsWith('.') || (originOnly && url.pathname !== '/')) return fail('CONNECTOR_URL_NOT_APPROVED');
  return url;
}
function frozenPolicy(policy: ConnectorPolicy): Readonly<ConnectorPolicy> {
  Object.freeze(policy.checkout_origins); Object.freeze(policy.approval_ids); for (const key of policy.receipt_authorities) Object.freeze(key); Object.freeze(policy.receipt_authorities); return Object.freeze(policy);
}
const endpoints = Object.freeze({ create_payment: ['/v1/payments', '/v1/payments/query'], payout: ['/v1/payouts', '/v1/payouts/query'], refund: ['/v1/refunds', '/v1/refunds/query'] } as const);
class ControlledPaymentConnector implements PaymentConnector {
  readonly policy: Readonly<ConnectorPolicy>;
  private readonly requestKey: KeyObject;
  private readonly keys = new Map<string, { publicKey: KeyObject; authority_id: string; valid_until: string }>();
  private readonly now: () => string;
  private readonly transport: typeof fetch;
  constructor(policy: ConnectorPolicy, options: ConnectorOptions) {
    fixedURL(policy.base_url, true); for (const origin of policy.checkout_origins) if (fixedURL(origin, true).origin !== origin) fail('CONNECTOR_CHECKOUT_ORIGIN_INVALID');
    this.policy = frozenPolicy(policy); this.now = options.now ?? (() => new Date().toISOString()); this.transport = options.fetch ?? fetch;
    this.requestKey = typeof options.request_private_key === 'string' ? createPrivateKey(options.request_private_key) : options.request_private_key;
    if (this.requestKey.type !== 'private' || this.requestKey.asymmetricKeyType !== 'ed25519') fail('CONNECTOR_REQUEST_KEY_INVALID');
    for (const authority of policy.receipt_authorities) {
      if (this.keys.has(authority.key_id)) fail('CONNECTOR_DUPLICATE_KEY_ID');
      const publicKey = createPublicKey(authority.public_key); if (publicKey.asymmetricKeyType !== 'ed25519') fail('CONNECTOR_RECEIPT_KEY_INVALID');
      this.keys.set(authority.key_id, { publicKey, authority_id: authority.authority_id, valid_until: authority.valid_until });
    }
  }
  preflight(input: ConnectorCommand): void {
    const command = connectorCommandSchema.parse(input), p = this.policy, intent = command.intent;
    connectorIntentSchemas[command.operation_kind].parse(intent);
    if (intent.provider !== undefined && intent.provider !== p.provider_id || intent.merchant_order_ref !== undefined && intent.merchant_order_ref !== command.merchant_ref || intent.currency_code !== undefined && intent.currency_code !== p.currency_code) fail('CONNECTOR_ORIGINAL_PROVIDER_MISMATCH');
    if (!p.enabled || Date.parse(p.expires_at) <= Date.parse(this.now())) fail('CONNECTOR_DISABLED_OR_EXPIRED');
    if (connectorDigest(intent) !== command.intent_digest || intent.environment !== p.environment || intent.merchant_id !== p.merchant_id || (intent.channel_config_id !== undefined && intent.channel_config_id !== p.channel_config_id)) fail('CONNECTOR_INTENT_NAMESPACE_MISMATCH');
    if (command.operation_kind === 'create_payment') { if (intent.order_id !== command.subject_id || command.merchant_ref !== 'payment/' + command.subject_id) fail('CONNECTOR_PAYMENT_BINDING'); connectorMoneySchema.parse(intent.amount); }
    if (command.operation_kind === 'payout') { if (intent.payout_id !== command.subject_id || intent.merchant_payout_ref !== command.merchant_ref || !intent.destination_id || !intent.destination_version) fail('CONNECTOR_PAYOUT_BINDING'); for (const key of ['gross', 'fee', 'tax', 'net']) connectorMoneySchema.parse(intent[key]); }
    if (command.operation_kind === 'refund') { if (intent.refund_id !== command.subject_id || intent.merchant_ref !== command.merchant_ref || !intent.original_transaction_id || !intent.order_id) fail('CONNECTOR_REFUND_BINDING'); connectorMoneySchema.parse(intent.amount); }
    for (const name of command.operation_kind === 'payout' ? ['gross', 'fee', 'tax', 'net'] : ['amount']) { const money = connectorMoneySchema.parse(intent[name]); if (money.currency_config_id !== p.currency_config_id || money.monetary_scale_version_id !== p.monetary_scale_version_id) fail('CONNECTOR_CURRENCY_NAMESPACE_MISMATCH'); }
    const amount = object(command.operation_kind === 'payout' ? intent.net : intent.amount).amount;
    if (typeof amount !== 'string' || !/[1-9]/.test(amount)) fail('CONNECTOR_ZERO_AMOUNT');
    if (Buffer.byteLength(connectorCanonical(command)) > 65536) fail('CONNECTOR_REQUEST_TOO_LARGE');
  }
  async execute(input: ConnectorCommand, mode: 'send_once' | 'query_original'): Promise<ConnectorResult> {
    const command = structuredClone(connectorCommandSchema.parse(input)); this.preflight(command);
    if (!['send_once', 'query_original'].includes(mode)) fail('CONNECTOR_MODE_INVALID');
    const p = this.policy, endpoint = endpoints[command.operation_kind][mode === 'send_once' ? 0 : 1];
    const url = new URL(endpoint, p.base_url).toString();
    const body = connectorCanonical(connectorRequestSchema.parse({ schema_version: 'anygrok.connector.v1', action: mode === 'send_once' ? command.operation_kind : 'query_' + command.operation_kind, config_id: p.config_id, config_version: p.version, environment: p.environment, instance: p.instance, epoch: p.epoch, provider: p.provider_id, merchant_id: p.merchant_id, channel_config_id: p.channel_config_id, currency_code: p.currency_code, issued_at: this.now(), ...command }));
    const signature = sign(null, Buffer.from(body), this.requestKey).toString('base64url');
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new ConnectorError('CONNECTOR_TIMEOUT_UNKNOWN')); }, p.timeout_ms); });
    const bounded = <T>(work: Promise<T>): Promise<T> => Promise.race([work, timeout]);
    try {
      const response = await bounded(this.transport(url, { method: 'POST', body, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: controller.signal, headers: { 'content-type': 'application/json', accept: 'application/json', 'x-anygrok-signature': signature, 'x-anygrok-key-id': p.request_key_id, 'idempotency-key': command.operation_id, 'x-anygrok-protocol': 'anygrok.connector.v1' } }));
      if (![200, 201].includes(response.status) || !response.headers.get('content-type')?.split(';')[0]?.trim().endsWith('/json') || response.redirected || response.url && response.url !== url) return { kind: 'unknown', reason: 'CONNECTOR_HTTP_UNCONFIRMED' };
      const reader = response.body?.getReader(); if (!reader) return { kind: 'unknown', reason: 'CONNECTOR_EMPTY_RESPONSE' };
      const chunks: Uint8Array[] = []; let size = 0;
      for (;;) { const next = await bounded(reader.read()); if (next.done) break; size += next.value.byteLength; if (size > p.max_response_bytes) { void reader.cancel(); return { kind: 'unknown', reason: 'CONNECTOR_RESPONSE_TOO_LARGE' }; } chunks.push(next.value); }
      const raw = Buffer.concat(chunks), receipt = { raw_body_base64: raw.toString('base64'), signature: response.headers.get('x-anygrok-signature') ?? '' };
      this.validateReceipt(receipt, command); return { kind: 'receipt', receipt };
    } catch (error) { return { kind: 'unknown', reason: error instanceof ConnectorError ? error.code : 'CONNECTOR_TRANSPORT_OR_RECEIPT_UNCONFIRMED' }; } finally { if (timer) clearTimeout(timer); controller.abort(); }
  }
  validateReceipt(signed: SignedConnectorReceipt, input: ConnectorCommand): ValidatedConnectorReceipt {
    const command = connectorCommandSchema.parse(input); this.preflight(command);
    const raw = Buffer.from(signed.raw_body_base64, 'base64'); if (raw.toString('base64') !== signed.raw_body_base64 || !raw.length || raw.length > this.policy.max_response_bytes || signed.signature.length > 200) fail('CONNECTOR_RECEIPT_ENCODING');
    const envelope = connectorReceiptSchema.parse(JSON.parse(raw.toString('utf8'))), authority = this.keys.get(envelope.key_id), now = this.now();
    const signature = Buffer.from(signed.signature, 'base64url');
    if (!authority || Date.parse(authority.valid_until) <= Date.parse(now) || signature.toString('base64url') !== signed.signature || signature.length !== 64 || !verify(null, raw, authority.publicKey, signature)) fail('CONNECTOR_SIGNATURE_INVALID');
    if (envelope.environment !== this.policy.environment || envelope.instance !== this.policy.instance || envelope.epoch !== this.policy.epoch || envelope.simulation === true || envelope.target_digest !== command.intent_digest) fail('CONNECTOR_RECEIPT_NAMESPACE');
    if (Date.parse(envelope.issued_at) > Date.parse(now) || Date.parse(now) - Date.parse(envelope.issued_at) > this.policy.max_receipt_age_ms || Date.parse(envelope.expires_at) <= Date.parse(now) || Date.parse(envelope.expires_at) <= Date.parse(envelope.issued_at)) fail('CONNECTOR_RECEIPT_TIME');
    const subject = command.operation_kind === 'create_payment' ? command.subject_id : command.operation_id;
    if (envelope.subject_id !== subject) fail('CONNECTOR_RECEIPT_SUBJECT');
    const schema = connectorPayloadSchemas[envelope.kind as keyof typeof connectorPayloadSchemas]; if (!schema) fail('CONNECTOR_RECEIPT_KIND');
    const payload = object(schema.parse(envelope.payload)); const intent = command.intent;
    for (const [key, value] of Object.entries({ provider: this.policy.provider_id, merchant_id: this.policy.merchant_id, channel_config_id: this.policy.channel_config_id, currency_code: this.policy.currency_code, environment: this.policy.environment, operation_id: command.operation_id, intent_digest: command.intent_digest, merchant_ref: command.merchant_ref })) if (payload[key] !== value) fail('CONNECTOR_RECEIPT_BINDING');
    if (envelope.kind === 'connector_status') { if (payload.original_action !== command.operation_kind) fail('CONNECTOR_RECEIPT_BINDING'); }
    else if (command.operation_kind === 'create_payment' && ['checkout_session', 'payment_receipt'].includes(envelope.kind)) {
      if (payload.order_id !== command.subject_id || !same(payload.amount, intent.amount)) fail('CONNECTOR_PAYMENT_AMOUNT_MISMATCH');
      if (envelope.kind === 'checkout_session') { const checkoutURL = fixedURL(String(payload.checkout_url), false, true); if (!this.policy.checkout_origins.includes(checkoutURL.origin)) fail('CONNECTOR_CHECKOUT_NOT_APPROVED'); }
    } else if (command.operation_kind === 'payout' && envelope.kind === 'payout_receipt') {
      for (const key of ['payout_id', 'merchant_payout_ref', 'destination_id', 'destination_version', 'gross', 'fee', 'tax', 'net']) if (!same(payload[key], intent[key])) fail('CONNECTOR_PAYOUT_AMOUNT_DESTINATION_MISMATCH');
      if (payload.conclusion === 'definitively_not_paid' && (payload.finality !== 'cannot_pay_later' || payload.original_submission_closed !== true)) fail('CONNECTOR_UNPAID_FINALITY_REQUIRED');
    } else if (command.operation_kind === 'refund' && envelope.kind === 'refund_receipt') {
      for (const key of ['refund_id', 'order_id', 'original_transaction_id', 'amount']) if (!same(payload[key], intent[key])) fail('CONNECTOR_REFUND_ORIGINAL_MISMATCH');
    } else fail('CONNECTOR_RECEIPT_KIND');
    if (payload.event_id !== undefined && payload.event_id !== envelope.event_id) fail('CONNECTOR_RECEIPT_EVENT');
    return { envelope, authority_id: authority.authority_id, raw_digest: 'sha256:' + createHash('sha256').update(raw).digest('hex') };
  }
  verifyEvidence(receipt: SignedConnectorReceipt, command: ConnectorCommand, evidence: Readonly<Record<string, unknown>>): boolean {
    try { const { envelope } = this.validateReceipt(receipt, command); const normalized = { kind: envelope.kind, subject_id: envelope.subject_id, target_digest: envelope.target_digest, payload: envelope.payload, payload_digest: connectorDigest(envelope.payload), environment: envelope.environment, instance: envelope.instance ?? null, epoch: envelope.epoch ?? null, issued_at: new Date(envelope.issued_at).toISOString(), expires_at: new Date(envelope.expires_at).toISOString(), source_ref: envelope.source_ref, simulation: false }; return same(evidence, normalized); } catch { return false; }
  }
}
/** A generic operator-controlled protocol, not implementation/certification of any named processor. */
export function createPaymentConnector(input: unknown, options?: ConnectorOptions): PaymentConnector | undefined {
  if (typeof window !== 'undefined') fail('CONNECTOR_SERVER_ONLY');
  if (input === undefined || input === null) return undefined;
  const policy = connectorPolicySchema.parse(input); if (!policy.enabled) return undefined;
  if (!options) fail('CONNECTOR_REQUEST_KEY_REQUIRED');
  return new ControlledPaymentConnector(policy, options);
}
