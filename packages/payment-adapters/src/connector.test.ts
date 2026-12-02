import { describe, it, expect, vi } from 'vitest';
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { createPaymentConnector, connectorPolicySchema, connectorPolicyDigest, connectorDigest, connectorCanonical, type ConnectorCommand, type ConnectorEnvelope, type ConnectorPolicy, type SignedConnectorReceipt } from './connector.js';

const now = '2026-12-02T08:00:00.000Z', later = '2027-01-01T00:00:00.000Z';
function fixture() {
  const requestKeys = generateKeyPairSync('ed25519'), providerKeys = generateKeyPairSync('ed25519');
  const policy = connectorPolicySchema.parse({ schema_version: 'anygrok.connector.v1', enabled: true, config_id: 'fixture_connector', version: 'v1', environment: 'fixture', instance: 'fixture_instance', epoch: '1', provider_id: 'fixture_provider', merchant_id: 'fixture_merchant', channel_config_id: 'fixture_channel', currency_code: 'XTS', currency_config_id: 'fixture_currency', monetary_scale_version_id: 'fixture_scale', base_url: 'https://connector.fixture.invalid', checkout_origins: ['https://checkout.fixture.invalid'], request_key_id: 'fixture_request_key', receipt_authorities: [{ key_id: 'fixture_receipt_key', authority_id: 'fixture_provider', public_key: providerKeys.publicKey.export({ format: 'pem', type: 'spki' }).toString(), valid_until: later }], approval_ids: ['fixture_approval'], expires_at: later });
  const money = (amount = '10') => ({ amount, currency_config_id: 'fixture_currency', monetary_scale_version_id: 'fixture_scale' });
  const command = (kind: ConnectorCommand['operation_kind'] = 'create_payment'): ConnectorCommand => {
    const intent = kind === 'create_payment' ? { order_id: 'fixture_order', quote_id: 'fixture_quote', quote_digest: connectorDigest('quote'), policy_id: 'fixture_policy', merchant_id: policy.merchant_id, channel_config_id: policy.channel_config_id, amount: money(), environment: policy.environment } : kind === 'payout' ? { payout_id: 'fixture_payout', merchant_payout_ref: 'payout/fixture_payout', destination_id: 'fixture_destination', destination_version: 'v1', gross: money(), fee: money('1'), tax: money('1'), net: money('8'), policy_id: 'fixture_policy', merchant_id: policy.merchant_id, channel_config_id: policy.channel_config_id, currency_code: policy.currency_code, environment: policy.environment } : { refund_id: 'fixture_refund', order_id: 'fixture_order', original_transaction_id: 'fixture_original_tx', merchant_ref: 'refund/fixture_refund', amount: money(), policy_id: 'fixture_policy', merchant_id: policy.merchant_id, environment: policy.environment };
    return { operation_id: 'fixture_op', operation_kind: kind, subject_id: kind === 'create_payment' ? 'fixture_order' : kind === 'payout' ? 'fixture_payout' : 'fixture_refund', intent_digest: connectorDigest(intent), intent, send_fence: '1', merchant_ref: kind === 'create_payment' ? 'payment/fixture_order' : kind === 'payout' ? 'payout/fixture_payout' : 'refund/fixture_refund' };
  };
  const envelope = (cmd: ConnectorCommand, kind = cmd.operation_kind === 'create_payment' ? 'checkout_session' : cmd.operation_kind === 'payout' ? 'payout_receipt' : 'refund_receipt'): ConnectorEnvelope => {
    const common = { provider: policy.provider_id, merchant_id: policy.merchant_id, channel_config_id: policy.channel_config_id, currency_code: policy.currency_code, environment: policy.environment, operation_id: cmd.operation_id, intent_digest: cmd.intent_digest, merchant_ref: cmd.merchant_ref };
    const payload = kind === 'connector_status' ? { ...common, original_action: cmd.operation_kind, status: 'not_found' } : kind === 'checkout_session' ? { ...common, order_id: cmd.subject_id, amount: cmd.intent.amount, checkout_url: 'https://checkout.fixture.invalid/session/fixture', conclusion: 'created' } : kind === 'payment_receipt' ? { ...common, order_id: cmd.subject_id, amount: cmd.intent.amount, transaction_id: 'fixture_cash_tx', event_id: 'fixture_event', occurred_at: now, conclusion: 'received' } : kind === 'payout_receipt' ? { ...common, ...Object.fromEntries(['payout_id','merchant_payout_ref','destination_id','destination_version','gross','fee','tax','net'].map(key => [key, cmd.intent[key]])), transaction_id: 'fixture_cash_tx', event_id: 'fixture_event', conclusion: 'paid' } : { ...common, ...Object.fromEntries(['refund_id','order_id','original_transaction_id','amount'].map(key => [key, cmd.intent[key]])), transaction_id: 'fixture_cash_tx', event_id: 'fixture_event', conclusion: 'refunded' };
    return { schema_version: 'anygrok.evidence-receipt.v1', event_id: 'fixture_event', key_id: 'fixture_receipt_key', kind, subject_id: cmd.operation_kind === 'create_payment' ? cmd.subject_id : cmd.operation_id, target_digest: cmd.intent_digest, payload, environment: policy.environment, instance: policy.instance, epoch: policy.epoch, issued_at: now, expires_at: later, source_ref: 'fixture_receipt/source_1' };
  };
  const signed = (e: ConnectorEnvelope, raw = JSON.stringify(e)): SignedConnectorReceipt => ({ raw_body_base64: Buffer.from(raw).toString('base64'), signature: sign(null, Buffer.from(raw), providerKeys.privateKey).toString('base64url') });
  const response = (e: ConnectorEnvelope): Response => { const result = signed(e); return new Response(Buffer.from(result.raw_body_base64, 'base64'), { status: 200, headers: { 'content-type': 'application/json', 'x-anygrok-signature': result.signature } }); };
  const adapter = (fetch?: typeof globalThis.fetch, override: Partial<ConnectorPolicy> = {}) => createPaymentConnector({ ...policy, ...override }, { request_private_key: requestKeys.privateKey, now: () => now, ...(fetch ? { fetch } : {}) })!;
  return { policy, command, envelope, signed, response, adapter, requestKeys, providerKeys, money };
}

describe('anygrok.connector.v1 local signed HTTP contract, not a named channel sandbox', () => {
  it('is absent by default and explicit enabled is not a verified approval substitute', () => {
    const f = fixture(); expect(createPaymentConnector(undefined)).toBeUndefined(); const { enabled: _enabled, ...off } = f.policy; expect(createPaymentConnector(off)).toBeUndefined(); expect(createPaymentConnector({ ...f.policy, enabled: false })).toBeUndefined(); expect(() => createPaymentConnector(f.policy)).toThrow('CONNECTOR_REQUEST_KEY_REQUIRED');
    expect(connectorPolicyDigest(f.policy)).toBe(connectorPolicyDigest({ ...f.policy, approval_ids: ['different_reference'] })); expect(connectorPolicyDigest(f.policy)).not.toBe(connectorPolicyDigest({ ...f.policy, merchant_id: 'other' }));
  });
  it('refuses unsafe operator URLs before any HTTP request', () => {
    const f = fixture(); for (const base_url of ['http://connector.fixture.invalid', 'https://127.0.0.1', 'https://[::1]', 'https://localhost', 'https://host.local', 'https://connector.fixture.invalid/v1', 'https://user:pw@connector.fixture.invalid', 'https://connector.fixture.invalid?target=x', 'https://connector.fixture.invalid#fragment']) expect(() => f.adapter(undefined, { base_url })).toThrow();
    expect(() => f.adapter(undefined, { checkout_origins: ['https://checkout.fixture.invalid/path'] })).toThrow();
  });
  it('signs exact outbound raw bytes and fixes paths, merchant namespace, original operation and no redirect', async () => {
    const f = fixture(), cmd = f.command(); const transport = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
      expect(String(url)).toBe('https://connector.fixture.invalid/v1/payments'); expect(init?.method).toBe('POST'); expect(init?.redirect).toBe('error'); expect(init?.credentials).toBe('omit');
      const headers = new Headers(init?.headers), bytes = Buffer.from(String(init?.body)); expect(verify(null, bytes, f.requestKeys.publicKey, Buffer.from(headers.get('x-anygrok-signature')!, 'base64url'))).toBe(true);
      const body = JSON.parse(bytes.toString()); expect(body.schema_version).toBe('anygrok.connector.v1'); expect(body.operation_id).toBe(cmd.operation_id); expect(body.merchant_ref).toBe(cmd.merchant_ref); expect(headers.get('idempotency-key')).toBe(cmd.operation_id); return f.response(f.envelope(cmd));
    });
    const result = await f.adapter(transport).execute(cmd, 'send_once'); expect(result.kind).toBe('receipt'); expect(transport).toHaveBeenCalledTimes(1);
  });
  it('query uses distinct read-only original-action endpoint, never resends create', async () => {
    const f = fixture(); for (const kind of ['create_payment', 'payout', 'refund'] as const) {
      const cmd = f.command(kind), transport = vi.fn<typeof fetch>().mockImplementation(async (url, init) => { expect(String(url)).toBe('https://connector.fixture.invalid/v1/' + (kind === 'create_payment' ? 'payments' : kind === 'payout' ? 'payouts' : 'refunds') + '/query'); expect(JSON.parse(String(init?.body)).action).toBe('query_' + kind); return f.response(f.envelope(cmd, 'connector_status')); });
      expect((await f.adapter(transport).execute(cmd, 'query_original')).kind).toBe('receipt'); expect(transport).toHaveBeenCalledTimes(1);
    }
  });
  it('valid provider evidence is bound to the complete immutable receipt, not a boolean', () => {
    const f = fixture(), cmd = f.command(), e = f.envelope(cmd), signed = f.signed(e), adapter = f.adapter(); const checked = adapter.validateReceipt(signed, cmd); expect(checked.envelope).toEqual(e);
    expect(() => adapter.validateReceipt(f.signed({ ...e, payload: { ...e.payload, checkout_url: 'https://checkout.fixture.invalid/pay?session=fixture-opaque' } }), cmd)).not.toThrow();
    const normalized = { kind: e.kind, subject_id: e.subject_id, target_digest: e.target_digest, payload: e.payload, payload_digest: connectorDigest(e.payload), environment: e.environment, instance: e.instance, epoch: e.epoch, issued_at: e.issued_at, expires_at: e.expires_at, source_ref: e.source_ref, simulation: false };
    expect(adapter.verifyEvidence(signed, cmd, normalized)).toBe(true); expect(adapter.verifyEvidence(signed, cmd, { ...normalized, payload: { ...e.payload, checkout_url: 'https://evil.fixture.invalid' } })).toBe(false);
    expect(() => adapter.validateReceipt(f.signed({ ...e, verified: true } as ConnectorEnvelope), cmd)).toThrow();
  });
  it('tampered or unsigned raw bytes and changed key id are rejected, including whitespace reserialization', () => {
    const f = fixture(), cmd = f.command(), e = f.envelope(cmd), signed = f.signed(e), adapter = f.adapter();
    expect(() => adapter.validateReceipt({ ...signed, raw_body_base64: Buffer.from(JSON.stringify(e, null, 2)).toString('base64') }, cmd)).toThrow('CONNECTOR_SIGNATURE_INVALID');
    expect(() => adapter.validateReceipt({ ...signed, signature: '' }, cmd)).toThrow(); expect(() => adapter.validateReceipt(f.signed({ ...e, key_id: 'unknown' }), cmd)).toThrow();
  });
  it('valid signatures cannot bypass time, environment, instance, epoch, subject or intent digest', () => {
    const f = fixture(), cmd = f.command(), e = f.envelope(cmd), adapter = f.adapter();
    for (const patch of [{ environment: 'production' }, { instance: 'other' }, { epoch: '2' }, { simulation: true }, { subject_id: 'other_order' }, { target_digest: connectorDigest('other') }, { issued_at: '2026-12-02T08:00:01.000Z' }, { issued_at: '2026-12-02T07:00:00.000Z' }, { expires_at: now }]) expect(() => adapter.validateReceipt(f.signed({ ...e, ...patch }), cmd)).toThrow();
    const offset = { ...e, issued_at: '2026-12-02T16:00:00.000+08:00', expires_at: '2026-12-03T16:00:00.000+08:00' }; expect(() => adapter.validateReceipt(f.signed(offset), cmd)).not.toThrow();
  });
  it('rejects correct signatures with mismatched merchant, amount, currency, scale or hosted origin', () => {
    const f = fixture(), cmd = f.command(), e = f.envelope(cmd), adapter = f.adapter();
    for (const patch of [{ merchant_id: 'other_merchant' }, { merchant_ref: 'payment/other' }, { channel_config_id: 'other' }, { provider: 'other' }, { amount: f.money('11') }, { amount: { ...f.money(), currency_config_id: 'other' } }, { amount: { ...f.money(), monetary_scale_version_id: 'other' } }, { checkout_url: 'https://evil.fixture.invalid/pay' }, { checkout_url: 'https://checkout.fixture.invalid.evil.invalid/pay?token=x' }]) expect(() => adapter.validateReceipt(f.signed({ ...e, payload: { ...e.payload, ...patch } }), cmd)).toThrow();
  });
  it('payout signed cash facts must match destination version, all amount partitions and original reference', () => {
    const f = fixture(), cmd = f.command('payout'), e = f.envelope(cmd), adapter = f.adapter(); expect(() => adapter.validateReceipt(f.signed(e), cmd)).not.toThrow();
    for (const patch of [{ destination_id: 'attacker' }, { destination_version: 'v2' }, { net: f.money('9') }, { fee: f.money('2') }, { tax: f.money('2') }, { gross: f.money('12') }, { merchant_payout_ref: 'payout/other' }]) expect(() => adapter.validateReceipt(f.signed({ ...e, payload: { ...e.payload, ...patch } }), cmd)).toThrow();
    expect(() => adapter.validateReceipt(f.signed({ ...e, payload: { ...e.payload, conclusion: 'definitively_not_paid' } }), cmd)).toThrow('CONNECTOR_UNPAID_FINALITY_REQUIRED'); expect(() => adapter.validateReceipt(f.signed({ ...e, payload: { ...e.payload, conclusion: 'definitively_not_paid', finality: 'cannot_pay_later', original_submission_closed: true } }), cmd)).not.toThrow();
  });
  it('refund receipt must match original charge, amount and refund intent without a new reference', () => {
    const f = fixture(), cmd = f.command('refund'), e = f.envelope(cmd), adapter = f.adapter(); expect(() => adapter.validateReceipt(f.signed(e), cmd)).not.toThrow();
    for (const patch of [{ original_transaction_id: 'other' }, { order_id: 'other' }, { refund_id: 'other' }, { merchant_ref: 'refund/other' }, { amount: f.money('11') }]) expect(() => adapter.validateReceipt(f.signed({ ...e, payload: { ...e.payload, ...patch } }), cmd)).toThrow();
  });
  it('input intent mutation, cross-merchant input and zero amount make no transport call', async () => {
    const f = fixture(), cmd = f.command(), transport = vi.fn<typeof fetch>(); const adapter = f.adapter(transport);
    for (const changed of [{ ...cmd, intent_digest: connectorDigest('other') }, { ...cmd, merchant_ref: 'payment/other' }, { ...cmd, intent: { ...cmd.intent, merchant_id: 'other' } }, { ...cmd, intent: { ...cmd.intent, password: 'SYNTHETIC_ONLY_NOT_VALID_568FADBEE87E' } }]) await expect(adapter.execute(changed, 'send_once')).rejects.toThrow();
    const intent = { ...cmd.intent, amount: f.money('0') }; await expect(adapter.execute({ ...cmd, intent, intent_digest: connectorDigest(intent) }, 'send_once')).rejects.toThrow('CONNECTOR_ZERO_AMOUNT'); expect(transport).not.toHaveBeenCalled();
  });
  it('network failure, HTTP failure, malformed/oversized body and bad signatures remain unknown with no retry', async () => {
    const f = fixture(), cmd = f.command();
    for (const response of [() => Promise.reject(new Error('fixture timeout')), () => Promise.resolve(new Response('{}', { status: 404 })), () => Promise.resolve(new Response('{}', { status: 503 })), () => Promise.resolve(new Response('{}', { headers: { 'content-type': 'text/html' } })), () => Promise.resolve(new Response('not-json', { headers: { 'content-type': 'application/json' } })), () => Promise.resolve(new Response('x'.repeat(262145), { headers: { 'content-type': 'application/json' } }))]) {
      const transport = vi.fn<typeof fetch>().mockImplementation(response); expect((await f.adapter(transport).execute(cmd, 'send_once')).kind).toBe('unknown'); expect(transport).toHaveBeenCalledTimes(1);
    }
  });
  it('timeout covers stalled fetch and stalled body with one dispatch and abort signal', async () => {
    const f = fixture(), cmd = f.command();
    const neverFetch = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => { await new Promise<void>(resolve => init?.signal?.addEventListener('abort', () => resolve(), { once: true })); return new Response('{}'); });
    expect(await f.adapter(neverFetch, { timeout_ms: 100 }).execute(cmd, 'send_once')).toEqual({ kind: 'unknown', reason: 'CONNECTOR_TIMEOUT_UNKNOWN' }); expect(neverFetch).toHaveBeenCalledTimes(1);
    const neverBody = vi.fn<typeof fetch>().mockResolvedValue(new Response(new ReadableStream({ start() { /* synthetic open stream until abort */ } }), { headers: { 'content-type': 'application/json' } }));
    expect(await f.adapter(neverBody, { timeout_ms: 100 }).execute(cmd, 'send_once')).toEqual({ kind: 'unknown', reason: 'CONNECTOR_TIMEOUT_UNKNOWN' }); expect(neverBody).toHaveBeenCalledTimes(1);
  });
  it('request and receipt keys are Ed25519 only; expired authority cannot bless any receipt', () => {
    const f = fixture(), cmd = f.command(), e = f.envelope(cmd); const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }); expect(() => createPaymentConnector(f.policy, { request_private_key: rsa.privateKey })).toThrow('CONNECTOR_REQUEST_KEY_INVALID'); expect(() => f.adapter(undefined, { receipt_authorities: [...f.policy.receipt_authorities, ...f.policy.receipt_authorities] })).toThrow('CONNECTOR_DUPLICATE_KEY_ID'); expect(() => f.adapter(undefined, { receipt_authorities: [{ ...f.policy.receipt_authorities[0]!, valid_until: now }] }).validateReceipt(f.signed(e), cmd)).toThrow();
  });
});
