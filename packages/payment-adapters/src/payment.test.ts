import { describe, it, expect, vi } from 'vitest';
import { MockProvider, MockWebhookVerifier, MemoryMockReplayStore, signMockWebhook, createDefaultPaymentProvider, createDefaultPayoutProvider } from './index.js';
import type { PaymentRequest, WebhookExpectation } from './index.js';
const secret = 'FAKE_MOCK_WEBHOOK_SECRET_AT_LEAST_32_CHARS';
const now = () => Date.UTC(2026, 11, 1);
const timestamp = String(Math.floor(now() / 1000));
const expected: WebhookExpectation = { merchantId: 'merchant-1', orderId: 'order-1', transactionId: 'mock-payment-1', amountMinor: '12345', currency: 'USD' };
const event = { ...expected, eventId: 'event-1', status: 'paid' as const, mock: true as const };
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const payment: PaymentRequest = { merchantId: 'merchant-1', orderId: 'order-1', operationId: 'pay-1', idempotencyKey: 'key-1', actor: 'worker', amountMinor: '12345', currency: 'USD' };
const config = () => ({ secret, merchantId: 'merchant-1', replayStore: new MemoryMockReplayStore(), now });
const signed = (body = bytes(event), time = timestamp) => ({ rawBody: body, signature: signMockWebhook(body, secret, time) });
describe('disabled real channels and synthetic mock only', () => {
    it('real default payment and payout are disabled', async () => { expect(createDefaultPaymentProvider().enabled).toBe(false); expect(createDefaultPayoutProvider().enabled).toBe(false); expect((await createDefaultPaymentProvider().createPayment(payment)).error?.code).toBe('disabled'); expect((await createDefaultPayoutProvider().sendPayout({ ...payment, payoutId: 'payout', recipientRef: 'recipient' })).effectState).toBe('none'); });
    it('mock never makes network calls', async () => { const f = vi.fn(); vi.stubGlobal('fetch', f); try {
        const p = new MockProvider({ merchantId: 'merchant-1' });
        expect((await p.createPayment(payment)).data?.mock).toBe(true);
        expect(f).not.toHaveBeenCalled();
    }
    finally {
        vi.unstubAllGlobals();
    } });
    it('payment idempotency reuses stable refs with no duplicate effect', async () => { const p = new MockProvider({ merchantId: 'merchant-1' }); const a = await p.createPayment(payment); const b = await p.createPayment(payment); expect(a).toEqual(b); expect(a.data?.providerRef).toMatch(/^mock_payment_/); });
    it('references are stable across independently constructed fixtures', async () => { const a = await new MockProvider({ merchantId: 'merchant-1' }).createPayment(payment); const b = await new MockProvider({ merchantId: 'merchant-1' }).createPayment(payment); expect(a.data?.providerRef).toBe(b.data?.providerRef); });
    it('rejects same operation with different amount', async () => { const p = new MockProvider({ merchantId: 'merchant-1' }); await p.createPayment(payment); expect((await p.createPayment({ ...payment, amountMinor: '12346' })).error?.code).toBe('conflict'); });
    it('rejects different operation with reused actor/key', async () => { const p = new MockProvider({ merchantId: 'merchant-1' }); await p.createPayment(payment); expect((await p.createPayment({ ...payment, operationId: 'different' })).error?.code).toBe('conflict'); });
    it('rejects wrong merchant and unapproved currency', async () => { const p = new MockProvider({ merchantId: 'merchant-1' }); expect((await p.createPayment({ ...payment, merchantId: 'wrong' })).effectState).toBe('none'); expect((await p.createPayment({ ...payment, currency: 'CNY' })).error?.code).toBe('invalid_input'); });
    it.each(['0', '1.1', '-100', '01', '1e5'])('rejects malformed amount %s', async (amountMinor) => { expect((await new MockProvider({ merchantId: 'merchant-1' }).createPayment({ ...payment, amountMinor })).error?.code).toBe('invalid_input'); });
    it('preserves huge minor-unit amounts without Number conversion', async () => { const amountMinor = '900719925474099312345'; expect((await new MockProvider({ merchantId: 'merchant-1' }).createPayment({ ...payment, amountMinor })).data?.amountMinor).toBe(amountMinor); });
    it('unknown before apply remains unknown when called again', async () => { const p = new MockProvider({ merchantId: 'merchant-1' }); p.simulateNext('payment', 'unknown_before_apply'); expect((await p.createPayment(payment)).effectState).toBe('unknown'); expect((await p.createPayment(payment)).effectState).toBe('unknown'); });
    it('unknown after apply can be queried but is never blindly resent', async () => { const p = new MockProvider({ merchantId: 'merchant-1' }); p.simulateNext('payment', 'unknown_after_apply'); const a = await p.createPayment(payment); expect(a.effectState).toBe('unknown'); expect((await p.queryPayment(a.data!.providerRef)).data?.status).toBe('pending'); expect(await p.createPayment(payment)).toEqual(a); });
    it('payout single effect, fixed reference and independent status', async () => { const p = new MockProvider({ merchantId: 'merchant-1' }); const request = { ...payment, payoutId: 'payout-1', recipientRef: 'recipient' }; delete (request as any).orderId; const a = await p.sendPayout(request); expect(a.effectState).toBe('confirmed'); expect(a.data?.status).toBe('paid'); expect(await p.sendPayout(request)).toEqual(a); expect((await p.queryPayout(a.data!.providerRef)).effectState).toBe('none'); });
    it('payout unknown does not thaw into failed/not-found', async () => { const p = new MockProvider({ merchantId: 'merchant-1' }); const { orderId, ...base } = payment; p.simulateNext('payout', 'unknown_after_apply'); const request = { ...base, payoutId: 'out-1', recipientRef: 'recipient' }; const a = await p.sendPayout(request); expect(a.effectState).toBe('unknown'); expect((await p.sendPayout(request)).effectState).toBe('unknown'); expect((await p.queryPayout(a.data!.providerRef)).data?.status).toBe('paid'); });
});
describe('generic MOCK raw body HMAC verifier (not a real provider)', () => {
    it('validates exact raw payload signature and evidence', async () => { const r = await new MockWebhookVerifier(config()).verify(signed(), expected); expect(r.effectState).toBe('none'); expect(r.data).toMatchObject({ ...event, duplicate: false }); expect(r.evidenceRef).toMatch(/^mock-webhook-sha256:/); });
    it('duplicate event safely deduplicates', async () => { const v = new MockWebhookVerifier(config()); await v.verify(signed(), expected); expect((await v.verify(signed(), expected)).data?.duplicate).toBe(true); });
    it('same event id with conflicting content rejects', async () => { const v = new MockWebhookVerifier(config()); await v.verify(signed(), expected); expect((await v.verify(signed(bytes({ ...event, status: 'failed' })), expected)).error?.code).toBe('conflict'); });
    it('raw-body whitespace changes break signature', async () => { const v = new MockWebhookVerifier(config()); const s = signed(); s.rawBody = new TextEncoder().encode(JSON.stringify(event, null, 2)); expect((await v.verify(s, expected)).error?.code).toBe('invalid_webhook'); });
    it('rejects invalid signature without echoing payload', async () => { const s = signed(); s.signature = s.signature.slice(0, -1) + (s.signature.endsWith('0') ? '1' : '0'); const r = await new MockWebhookVerifier(config()).verify(s, expected); expect(r.error?.code).toBe('invalid_webhook'); expect(JSON.stringify(r)).not.toContain(secret); });
    it.each([-301, 301])('rejects expired/future timestamp offset %s', async (offset) => { expect((await new MockWebhookVerifier(config()).verify(signed(bytes(event), String(BigInt(timestamp) + BigInt(offset))), expected)).error?.code).toBe('invalid_webhook'); });
    it('rejects duplicate signature headers and malformed hex', async () => { const v = new MockWebhookVerifier(config()); const s = signed(); expect((await v.verify({ ...s, signature: s.signature + ',v1=' + 'a'.repeat(64) }, expected)).error?.code).toBe('invalid_webhook'); expect((await v.verify({ ...s, signature: 't=' + timestamp + ',v1=zz' }, expected)).error?.code).toBe('invalid_webhook'); });
    it.each(['amountMinor', 'currency', 'merchantId', 'transactionId', 'orderId'] as const)('rejects mismatched %s', async (key) => { const changed = { ...event, [key]: key === 'amountMinor' ? '12346' : key === 'currency' ? 'CNY' : 'other' }; expect((await new MockWebhookVerifier(config()).verify(signed(bytes(changed)), expected)).error?.code).toBe('invalid_webhook'); });
    it('rejects numeric money, invalid transaction and non-mock payload', async () => { const v = new MockWebhookVerifier(config()); for (const value of [{ ...event, amountMinor: 12345 }, { ...event, transactionId: 'bad/path' }, { ...event, mock: false }])
        expect((await v.verify(signed(bytes(value)), expected)).error?.code).toBe('invalid_webhook'); });
    it('caps raw body before parsing or replay claim', async () => { const replay = { claim: vi.fn() }; const v = new MockWebhookVerifier({ ...config(), replayStore: replay, maxBodyBytes: 2 }); expect((await v.verify(signed(), expected)).error?.code).toBe('invalid_webhook'); expect(replay.claim).not.toHaveBeenCalled(); });
    it('replay storage failure fails closed without logging secrets', async () => { const v = new MockWebhookVerifier({ ...config(), replayStore: { claim: async () => { throw new Error(secret); } } }); const r = await v.verify(signed(), expected); expect(r.error?.code).toBe('replay_store'); expect(JSON.stringify(r)).not.toContain(secret); });
    it('unsigned fake payment notifications are disabled by default', async () => { expect((await new MockProvider({ merchantId: 'merchant-1' }).verifyWebhook(signed(), expected)).error?.code).toBe('disabled'); });
});

