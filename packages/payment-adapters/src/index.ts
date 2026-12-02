import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
export type EffectState = 'none' | 'confirmed' | 'unknown';
export interface ProviderOutcome<T = unknown> {
    effectState: EffectState;
    evidenceRef?: string;
    data?: T;
    error?: {
        code: 'disabled' | 'invalid_input' | 'conflict' | 'unknown' | 'not_found' | 'invalid_webhook' | 'replay_store';
        message: string;
    };
}
export interface ProviderOperation {
    operationId: string;
    idempotencyKey: string;
    actor: string;
}
export interface PaymentRequest extends ProviderOperation {
    merchantId: string;
    orderId: string;
    amountMinor: string;
    currency: string;
}
export interface PayoutRequest extends ProviderOperation {
    merchantId: string;
    payoutId: string;
    recipientRef: string;
    amountMinor: string;
    currency: string;
}
export interface PaymentRecord {
    providerRef: string;
    orderId: string;
    merchantId: string;
    amountMinor: string;
    currency: string;
    status: 'pending' | 'paid' | 'failed';
    mock: true;
}
export interface PayoutRecord {
    providerRef: string;
    payoutId: string;
    merchantId: string;
    amountMinor: string;
    currency: string;
    status: 'pending' | 'paid' | 'failed';
    mock: true;
}
export interface VerifiedWebhook {
    eventId: string;
    merchantId: string;
    orderId: string;
    transactionId: string;
    amountMinor: string;
    currency: string;
    status: 'paid' | 'failed';
    mock: true;
    duplicate: boolean;
}
export interface WebhookExpectation {
    merchantId: string;
    orderId: string;
    transactionId: string;
    amountMinor: string;
    currency: string;
}
export interface RawWebhook {
    rawBody: Uint8Array;
    signature: string;
}
export interface PaymentProvider {
    readonly name: string;
    readonly enabled: boolean;
    createPayment(input: PaymentRequest): Promise<ProviderOutcome<PaymentRecord>>;
    queryPayment(providerRef: string): Promise<ProviderOutcome<PaymentRecord>>;
    verifyWebhook(input: RawWebhook, expected: WebhookExpectation): Promise<ProviderOutcome<VerifiedWebhook>>;
}
export interface PayoutProvider {
    readonly name: string;
    readonly enabled: boolean;
    sendPayout(input: PayoutRequest): Promise<ProviderOutcome<PayoutRecord>>;
    queryPayout(providerRef: string): Promise<ProviderOutcome<PayoutRecord>>;
}
export type ProviderFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
const fail = <T>(code: NonNullable<ProviderOutcome['error']>['code'], effectState: EffectState = 'none'): ProviderOutcome<T> => ({ effectState, error: { code, message: 'Provider operation could not be confirmed.' } });
const hash = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex');
const identifier = z.string().min(1).max(128).regex(/^[A-Za-z0-9_.:-]+$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const amount = z.string().max(30).regex(/^[1-9][0-9]*$/);
const operation = { operationId: identifier, idempotencyKey: identifier, actor: identifier };
const paymentSchema = z.object({ ...operation, merchantId: identifier, orderId: identifier, amountMinor: amount, currency }).strict();
const payoutSchema = z.object({ ...operation, merchantId: identifier, payoutId: identifier, recipientRef: identifier, amountMinor: amount, currency }).strict();
const expectationSchema = z.object({ merchantId: identifier, orderId: identifier, transactionId: identifier, amountMinor: amount, currency }).strict();
const webhookSchema = z.object({ eventId: identifier, merchantId: identifier, orderId: identifier, transactionId: identifier, amountMinor: amount, currency, status: z.enum(['paid', 'failed']), mock: z.literal(true) }).strict();
function serverOnly(): void { if (typeof window !== 'undefined')
    throw new Error('Payment adapter is server-only.'); }
/** No real payment channel is enabled by default. */
export class DisabledPaymentProvider implements PaymentProvider {
    readonly name = 'disabled';
    readonly enabled = false;
    async createPayment(_input: PaymentRequest): Promise<ProviderOutcome<PaymentRecord>> { return fail('disabled'); }
    async queryPayment(_providerRef: string): Promise<ProviderOutcome<PaymentRecord>> { return fail('disabled'); }
    async verifyWebhook(_input: RawWebhook, _expected: WebhookExpectation): Promise<ProviderOutcome<VerifiedWebhook>> { return fail('disabled'); }
}
export class DisabledPayoutProvider implements PayoutProvider {
    readonly name = 'disabled';
    readonly enabled = false;
    async sendPayout(_input: PayoutRequest): Promise<ProviderOutcome<PayoutRecord>> { return fail('disabled'); }
    async queryPayout(_providerRef: string): Promise<ProviderOutcome<PayoutRecord>> { return fail('disabled'); }
}
export const createDefaultPaymentProvider = (): PaymentProvider => new DisabledPaymentProvider();
export const createDefaultPayoutProvider = (): PayoutProvider => new DisabledPayoutProvider();
export const disabledPaymentProvider: PaymentProvider = Object.freeze(new DisabledPaymentProvider());
export const disabledPayoutProvider: PayoutProvider = Object.freeze(new DisabledPayoutProvider());
export interface MockReplayStore {
    claim(eventId: string, fingerprint: string): Promise<'new' | 'duplicate' | 'conflict'>;
}
/** Demo only: production inbox replay protection needs durable atomic unique constraints. */
export class MemoryMockReplayStore implements MockReplayStore {
    #seen = new Map<string, string>();
    async claim(eventId: string, fingerprint: string): Promise<'new' | 'duplicate' | 'conflict'> { const prior = this.#seen.get(eventId); if (prior)
        return prior === fingerprint ? 'duplicate' : 'conflict'; this.#seen.set(eventId, fingerprint); return 'new'; }
}
export interface MockWebhookConfig {
    secret: string;
    merchantId: string;
    replayStore: MockReplayStore;
    now?: () => number;
    toleranceSeconds?: number;
    maxBodyBytes?: number;
}
/** Generic MOCK protocol only: NOT Stripe, WeChat, Alipay or another channel's signature. */
export function signMockWebhook(rawBody: Uint8Array, secret: string, timestampSeconds: string): string {
    serverOnly();
    if (!/^[0-9]{1,12}$/.test(timestampSeconds) || secret.length < 32)
        throw new Error('Invalid mock signing configuration.');
    return 't=' + timestampSeconds + ',v1=' + createHmac('sha256', secret).update(timestampSeconds + '.').update(rawBody).digest('hex');
}
export class MockWebhookVerifier {
    #secret: string;
    #merchantId: string;
    #replay: MockReplayStore;
    #now: () => number;
    #tolerance: number;
    #max: number;
    constructor(config: MockWebhookConfig) {
        serverOnly();
        if (config.secret.length < 32 || !identifier.safeParse(config.merchantId).success)
            throw new Error('Invalid mock webhook configuration.');
        this.#secret = config.secret;
        this.#merchantId = config.merchantId;
        this.#replay = config.replayStore;
        this.#now = config.now ?? (() => Date.now());
        this.#tolerance = config.toleranceSeconds ?? 300;
        this.#max = config.maxBodyBytes ?? 65536;
        if (!Number.isSafeInteger(this.#tolerance) || this.#tolerance < 1 || this.#tolerance > 3600 || !Number.isSafeInteger(this.#max) || this.#max < 1 || this.#max > 1048576)
            throw new Error('Invalid mock webhook limits.');
    }
    async verify(input: RawWebhook, expected: WebhookExpectation): Promise<ProviderOutcome<VerifiedWebhook>> {
        try {
            const e = expectationSchema.safeParse(expected);
            if (!e.success || !(input.rawBody instanceof Uint8Array) || input.rawBody.byteLength > this.#max || typeof input.signature !== 'string')
                return fail('invalid_webhook');
            const match = /^t=([0-9]{1,12}),v1=([a-f0-9]{64})$/.exec(input.signature);
            if (!match)
                return fail('invalid_webhook');
            const timestamp = BigInt(match[1]!);
            const now = BigInt(Math.floor(this.#now() / 1000));
            const age = now - timestamp;
            if (age > BigInt(this.#tolerance) || age < -BigInt(this.#tolerance))
                return fail('invalid_webhook');
            const signature = createHmac('sha256', this.#secret).update(match[1]! + '.').update(input.rawBody).digest();
            const provided = Buffer.from(match[2]!, 'hex');
            if (signature.length !== provided.length || !timingSafeEqual(signature, provided))
                return fail('invalid_webhook');
            const raw = new TextDecoder('utf-8', { fatal: true }).decode(input.rawBody);
            const parsed = webhookSchema.safeParse(JSON.parse(raw));
            if (!parsed.success)
                return fail('invalid_webhook');
            const p = parsed.data;
            if (p.merchantId !== this.#merchantId || p.merchantId !== e.data.merchantId || p.orderId !== e.data.orderId || p.transactionId !== e.data.transactionId || p.amountMinor !== e.data.amountMinor || p.currency !== e.data.currency)
                return fail('invalid_webhook');
            let disposition: 'new' | 'duplicate' | 'conflict';
            try {
                disposition = await this.#replay.claim(p.merchantId + ':' + p.eventId, hash(JSON.stringify(p)));
            }
            catch {
                return fail('replay_store');
            }
            if (disposition === 'conflict')
                return fail('conflict');
            return { effectState: 'none', evidenceRef: 'mock-webhook-sha256:' + hash(input.rawBody), data: { ...p, duplicate: disposition === 'duplicate' } };
        }
        catch {
            return fail('invalid_webhook');
        }
    }
}
export type MockUnknownMode = 'unknown_before_apply' | 'unknown_after_apply';
export interface MockProviderConfig {
    merchantId: string;
    currencies?: string[];
    webhook?: MockWebhookConfig;
}
/** Synthetic state only, stable references, no URLs and no network/fetch dispatch. */
export class MockProvider implements PaymentProvider, PayoutProvider {
    readonly name = 'generic-mock';
    readonly enabled = true;
    readonly mock = true;
    #merchantId: string;
    #currencies: Set<string>;
    #verifier: MockWebhookVerifier | undefined;
    #payments = new Map<string, PaymentRecord>();
    #payouts = new Map<string, PayoutRecord>();
    #operations = new Map<string, {
        fingerprint: string;
        outcome: ProviderOutcome<PaymentRecord | PayoutRecord>;
    }>();
    #keys = new Map<string, string>();
    #next = new Map<'payment' | 'payout', MockUnknownMode>();
    constructor(config: MockProviderConfig) {
        serverOnly();
        if (!identifier.safeParse(config.merchantId).success)
            throw new Error('Invalid mock merchant configuration.');
        this.#merchantId = config.merchantId;
        this.#currencies = new Set(config.currencies ?? ['USD']);
        if (!this.#currencies.size || [...this.#currencies].some(v => !currency.safeParse(v).success))
            throw new Error('Invalid mock currency configuration.');
        this.#verifier = config.webhook ? new MockWebhookVerifier(config.webhook) : undefined;
    }
    simulateNext(kind: 'payment' | 'payout', mode: MockUnknownMode): void { this.#next.set(kind, mode); }
    #execute<T extends PaymentRecord | PayoutRecord>(kind: 'payment' | 'payout', p: PaymentRequest | PayoutRequest, make: (providerRef: string) => T): ProviderOutcome<T> {
        if (p.merchantId !== this.#merchantId || !this.#currencies.has(p.currency))
            return fail('invalid_input');
        const fingerprint = hash(JSON.stringify([kind, p]));
        const operationKey = p.operationId;
        const prior = this.#operations.get(operationKey);
        if (prior)
            return prior.fingerprint === fingerprint ? structuredClone(prior.outcome) as ProviderOutcome<T> : fail('conflict', 'unknown');
        const key = JSON.stringify([p.actor, p.idempotencyKey]);
        if (this.#keys.has(key))
            return fail('conflict', 'unknown');
        const providerRef = 'mock_' + kind + '_' + hash(this.#merchantId + ':' + p.operationId).slice(0, 32);
        const record = make(providerRef);
        const mode = this.#next.get(kind);
        this.#next.delete(kind);
        let outcome: ProviderOutcome<T>;
        if (mode === 'unknown_before_apply')
            outcome = fail('unknown', 'unknown');
        else {
            if (kind === 'payment')
                this.#payments.set(providerRef, record as PaymentRecord);
            else
                this.#payouts.set(providerRef, record as PayoutRecord);
            outcome = mode === 'unknown_after_apply' ? { ...fail<T>('unknown', 'unknown'), data: record } : { effectState: 'confirmed', evidenceRef: 'mock-operation:' + providerRef, data: record };
        }
        this.#keys.set(key, p.operationId);
        this.#operations.set(operationKey, { fingerprint, outcome: structuredClone(outcome) });
        return structuredClone(outcome);
    }
    async createPayment(input: PaymentRequest): Promise<ProviderOutcome<PaymentRecord>> {
        const parsed = paymentSchema.safeParse(input);
        if (!parsed.success)
            return fail('invalid_input');
        const p = parsed.data;
        return this.#execute('payment', p, providerRef => ({ providerRef, orderId: p.orderId, merchantId: p.merchantId, amountMinor: p.amountMinor, currency: p.currency, status: 'pending', mock: true }));
    }
    async sendPayout(input: PayoutRequest): Promise<ProviderOutcome<PayoutRecord>> {
        const parsed = payoutSchema.safeParse(input);
        if (!parsed.success)
            return fail('invalid_input');
        const p = parsed.data;
        return this.#execute('payout', p, providerRef => ({ providerRef, payoutId: p.payoutId, merchantId: p.merchantId, amountMinor: p.amountMinor, currency: p.currency, status: 'paid', mock: true }));
    }
    async queryPayment(providerRef: string): Promise<ProviderOutcome<PaymentRecord>> { const p = this.#payments.get(providerRef); return p ? { effectState: 'none', data: structuredClone(p), evidenceRef: 'mock-query:' + providerRef } : fail('not_found'); }
    async queryPayout(providerRef: string): Promise<ProviderOutcome<PayoutRecord>> { const p = this.#payouts.get(providerRef); return p ? { effectState: 'none', data: structuredClone(p), evidenceRef: 'mock-query:' + providerRef } : fail('not_found'); }
    async verifyWebhook(input: RawWebhook, expected: WebhookExpectation): Promise<ProviderOutcome<VerifiedWebhook>> { return this.#verifier ? this.#verifier.verify(input, expected) : fail('disabled'); }
}
export * from './connector.js';

