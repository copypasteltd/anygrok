import { describe, it, expect, vi } from 'vitest';
import { generateKeyPairSync, randomUUID, sign, verify, createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInitialState, createDemoUser, requestApproval, decideApproval, registerEvidence, financialPolicy, financeReviewDigest, accountBalance, exportService, signedReceiptEvidenceId, type DomainRecord, type PlatformState, type Actor, type EngineDependencies } from '@anygrok/domain';
import { verifyRawEvidenceReceipt, type PlatformStore, type SourceEvidencePersistencePort } from '@anygrok/db';
import { connectorPolicySchema, connectorPolicyDigest, connectorDigest, createPaymentConnector, type ConnectorCommand, type ConnectorEnvelope, type PaymentConnector } from '@anygrok/payment-adapters';
import { Context } from '../../../packages/domain/src/context.js';
import { canonical, digest } from '../../../packages/domain/src/utils.js';
import { createServiceRuntime } from './service-runtime.js';
import { alertDeliveryConfigDigest } from './alert-delivery.js';
import type { WorkerTelemetryPort } from './telemetry-runtime.js';

const now = new Date().toISOString(), later = '2027-01-01T00:00:00.000Z';
/** Synthetic serial clone store: does not claim real DB locking/durability. Snapshot transfer simulates restart. */
class FixtureStore implements PlatformStore {
  state: PlatformState; inTransaction = false; transactions = 0; failOn = 0; private pending: Promise<unknown> = Promise.resolve();
  constructor(state: PlatformState) { this.state = structuredClone(state); }
  async read() { await this.pending; return structuredClone(this.state); }
  transaction<T>(fn: (state: PlatformState) => T | Promise<T>): Promise<T> {
    const result = this.pending.then(async () => { this.transactions++; if (this.failOn === this.transactions) throw new Error('fixture commit unavailable'); const draft = structuredClone(this.state); this.inTransaction = true; try { const value = await fn(draft); this.state = draft; return structuredClone(value); } finally { this.inTransaction = false; } }); this.pending = result.catch(() => undefined); return result;
  }
  async close() { await this.pending; }
}
function setup(kind: ConnectorCommand['operation_kind'] = 'create_payment') {
  const state = createInitialState({ demo: true, now }), requester = createDemoUser(state, { name: 'Fixture payer', subject: randomUUID(), role: kind === 'payout' ? 'supplier' : 'consumer' }, now), reviewer = createDemoUser(state, { name: 'Fixture security reviewer', subject: randomUUID(), role: 'operator' }, now); reviewer.roles = ['security_admin','finance_reviewer']; state.demo = false;
  for (const row of [...Object.values(state.consumers), ...Object.values(state.suppliers)]) row.simulation = false;
  const deps: EngineDependencies = { demo: false, now: () => now, id: randomUUID, environment: 'fixture' }, actor = (userId: string, roles: string[]): Actor => ({ userId, roles, audience: 'ops' });
  const approve = (action: string, subject: string, target: string) => { const a = requestApproval(state, actor(requester.id, requester.roles), { action, subject_id: subject, target_digest: target, expires_at: later, evidence_refs: [] }, deps); return String(decideApproval(state, actor(reviewer.id, reviewer.roles), String(a.approval_id), { decision: 'approve', expected_digest: target, reason_code: 'fixture_review' }, deps).approval_id); };
  const requestKeys = generateKeyPairSync('ed25519'), providerKeys = generateKeyPairSync('ed25519');
  let policy = connectorPolicySchema.parse({ schema_version: 'anygrok.connector.v1', enabled: true, config_id: 'fixture_connector', version: 'v1', environment: 'fixture', instance: 'fixture_instance', epoch: '1', provider_id: 'fixture_provider', merchant_id: 'fixture_merchant', channel_config_id: 'fixture_channel', currency_code: 'XTS', currency_config_id: 'fixture_currency', monetary_scale_version_id: 'fixture_scale', base_url: 'https://connector.fixture.invalid', checkout_origins: ['https://checkout.fixture.invalid'], request_key_id: 'fixture_request_key', receipt_authorities: [{ key_id: 'fixture_receipt_key', authority_id: 'fixture_provider', public_key: providerKeys.publicKey.export({ format: 'pem', type: 'spki' }).toString(), valid_until: later }], approval_ids: ['not_a_boolean_approval'], expires_at: later });
  const connectorApproval = approve('payment_connector', policy.config_id, connectorPolicyDigest(policy)); policy = { ...policy, approval_ids: [connectorApproval] };
  const payload: DomainRecord = { currency_config_id: 'fixture_currency', currency_code: 'XTS', provider: policy.provider_id, monetary_scale_version_id: 'fixture_scale', native_unit: 'FIXTURE_NATIVE', native_to_money: '1', ledger_scale: 12, native_scale: 8, channel_scale: 2, calculation_scale: 18, rounding_mode: 'down', fee_fraction: '0', tax_fraction: '0', sharing_fraction: '0.5', reserve_fraction: '0.1', allocation_order: 'fifo', merchant_id: policy.merchant_id, channel_config_id: policy.channel_config_id, checkout_origins: [...policy.checkout_origins] };
  const policyId = 'fixture_financial_policy', financialApproval = approve('financial_policy', policyId, connectorDigest(payload)); state.financialPolicies[policyId] = { policy_id: policyId, version: '1', state: 'active', payload, payload_digest: connectorDigest(payload), environment: 'fixture', effective_at: '2026-11-01T00:00:00.000Z', expires_at: later, revoked_at: null, approval_ids: [financialApproval], simulation: false }; const p = financialPolicy(state, deps, policyId);
  const money = (amount = '10'): DomainRecord => ({ amount, currency_config_id: p.currency, monetary_scale_version_id: p.scaleVersion });
  const subjectId = kind === 'create_payment' ? 'fixture_order' : kind === 'payout' ? 'fixture_payout' : 'fixture_refund', operationId = 'fixture_operation';
  const intent: DomainRecord = kind === 'create_payment' ? { order_id: subjectId, quote_id: 'fixture_quote', quote_digest: connectorDigest('quote'), policy_id: p.id, merchant_id: policy.merchant_id, channel_config_id: policy.channel_config_id, amount: money(), environment: 'fixture' } : kind === 'payout' ? { payout_id: subjectId, merchant_payout_ref: 'payout/' + subjectId, quote_digest: connectorDigest('quote'), destination_id: 'fixture_destination', destination_version: 'v1', gross: money(), fee: money('0'), tax: money('0'), net: money(), policy_id: p.id, policy_digest: p.digest, merchant_id: policy.merchant_id, channel_config_id: policy.channel_config_id, environment: 'fixture' } : { refund_id: subjectId, order_id: 'fixture_order', consumer_id: requester.consumerId!, original_transaction_id: 'fixture_original_tx', provider: policy.provider_id, merchant_ref: 'refund/' + subjectId, merchant_id: policy.merchant_id, amount: money(), policy_id: p.id, policy_digest: p.digest, environment: 'fixture', reclaim_evidence_id: 'fixture_reclaim' };
  const operation: DomainRecord = { operation_id: operationId, kind, subject_type: kind === 'create_payment' ? 'payment' : kind, subject_id: subjectId, user_id: requester.id, status: 'queued', effect_state: 'none', remote_effect: 'not_sent', intent, intent_digest: connectorDigest(intent), send_fence: '0', revision: '1', created_at: now, updated_at: now, simulation: false }; state.operations[operationId] = operation;
  state.outbox.fixture_outbox = { outbox_id: 'fixture_outbox', operation_id: operationId, topic: kind, state: 'ready' };
  const proof = (eKind: string, subject: string, fact: DomainRecord, target: string) => {
    const input = { kind: eKind, subject_id: subject, payload: fact, target_digest: target, environment: 'fixture', instance: policy.instance, epoch: policy.epoch, issued_at: now, expires_at: later, source_ref: randomUUID(), simulation: false };
    // Locally generated Ed25519 fact authority; no credentials, real resource or verified flag.
    const frozen = { ...input, payload_digest: connectorDigest(fact) }, signature = sign(null, Buffer.from(JSON.stringify(frozen)), providerKeys.privateKey);
    return String(registerEvidence(state, input, deps, { authorityId: 'fixture_provider', method: 'provider_signature', environment: 'fixture', allowedKinds: [eKind], verify: row => connectorDigest(row) === connectorDigest(frozen) && verify(null, Buffer.from(JSON.stringify(frozen)), providerKeys.publicKey, signature) }).evidence_id);
  };
  if (kind === 'create_payment') {
    const con = state.consumers[requester.consumerId!]!; Object.assign(con, { currency_policy_id: p.id, native_user_ref: 'fixture_native_user', native_user_id: 'fixture_native_user', native_instance: 'fixture_instance', native_epoch: '1' });
    state.quotes.fixture_quote = { quote_id: 'fixture_quote', expires_at: later, state: 'linked', terms: { gross: money(), fee: money('0'), tax: money('0'), net: money(), execution_credit: money(), native_credit: { native_unit: p.nativeUnit, native_amount: '10' }, policy_id: p.id, merchant_id: policy.merchant_id, channel_config_id: policy.channel_config_id } };
    Object.assign(payload, { native_actor_ref: 'fixture_native_actor', native_contract_digest: connectorDigest('fixture_contract') }); state.financialPolicies[p.id]!.payload_digest = connectorDigest(payload); const renewed = approve('financial_policy', p.id, connectorDigest(payload)); state.financialPolicies[p.id]!.approval_ids = [renewed];
    state.payments[subjectId] = { order_id: subjectId, consumer_id: requester.consumerId!, user_id: requester.id, quote_id: 'fixture_quote', policy_id: p.id, gross: money(), receipt_status: 'created', fulfillment_status: 'not_started', checkout_url: null, revision: '1', simulation: false, operation_id: operationId, intent_digest: operation.intent_digest! };
    state.paymentAttempts.fixture_attempt = { attempt_id: 'fixture_attempt', order_id: subjectId, operation_id: operationId, merchant_ref: 'payment/' + subjectId, intent_digest: operation.intent_digest!, state: 'prepared', remote_effect: 'not_sent' };
  } else if (kind === 'payout') {
    const row: DomainRecord = { payout_id: subjectId, supplier_id: requester.supplierId!, user_id: requester.id, payout_account_id: 'fixture_destination', destination_version: 'v1', policy_id: p.id, gross: money(), fee: money('0'), tax: money('0'), net: money(), funds_position: 'withdrawal_reserved', status: 'approved', revision: '1', operation_id: operationId, intent_digest: operation.intent_digest!, simulation: false };
    state.payoutAccounts.fixture_destination = { payout_account_id: 'fixture_destination', user_id: requester.id, supplier_id: requester.supplierId!, destination_version: 'v1', verification_status: 'verified' };
    const scope = financeReviewDigest(row), approval = approve('payout_review', subjectId, scope), evidenceId = proof('risk_clearance', requester.supplierId!, { risk_status: 'clear', cash_available: '10' }, scope); Object.assign(row, { approval_ids: [approval], approval_snapshot_digest: scope, approval_revision: '1', approval_evidence_id: evidenceId }); state.payouts[subjectId] = row;
    state.ledgerAccounts[JSON.stringify([requester.supplierId, 'payable_withdrawal_reserved', p.currency])] = { account_id: 'fixture_reserved', owner: requester.supplierId!, code: 'payable_withdrawal_reserved', currency: p.currency, normal_side: 'credit', nonnegative_required: true, balance: '10', revision: '1' };
  } else {
    const row: DomainRecord = { refund_id: subjectId, order_id: 'fixture_order', user_id: requester.id, consumer_id: requester.consumerId!, policy_id: p.id, requested_amount: money(), status: 'verifying', stage: 'cash_refund_queued', revision: '1', reservations: [{ lot_id: 'fixture_lot', amount: '10' }], operation_id: operationId, simulation: false };
    const scope = financeReviewDigest(row), approval = approve('refund_review', subjectId, scope); Object.assign(row, { approval_ids: [approval], approval_snapshot_digest: scope, approval_revision: '1' }); state.refunds[subjectId] = row;
    state.ledgerAccounts[JSON.stringify([requester.consumerId, 'refund_payable', p.currency])] = { account_id: 'fixture_refund', owner: requester.consumerId!, code: 'refund_payable', currency: p.currency, normal_side: 'credit', nonnegative_required: true, balance: '10', revision: '1' };
    state.fundingLots.fixture_lot = { initial: '10', remaining: '0', refund_reserved: '10', refunded: '0', consumed: '0', expired: '0' };
  }
  const store = new FixtureStore(state);
  let event = 0;
  const envelope = (cmd: ConnectorCommand, eKind: string, extra: Record<string, unknown> = {}): ConnectorEnvelope => {
    const eventId = 'fixture_event_' + String(++event), common = { provider: policy.provider_id, merchant_id: policy.merchant_id, channel_config_id: policy.channel_config_id, currency_code: policy.currency_code, environment: policy.environment, operation_id: cmd.operation_id, intent_digest: cmd.intent_digest, merchant_ref: cmd.merchant_ref };
    const fact = eKind === 'checkout_session' ? { ...common, order_id: cmd.subject_id, amount: cmd.intent.amount, checkout_url: 'https://checkout.fixture.invalid/session/fixture', conclusion: 'created' } : eKind === 'payment_receipt' ? { ...common, order_id: cmd.subject_id, amount: cmd.intent.amount, transaction_id: 'fixture_paid_tx', event_id: eventId, occurred_at: now, conclusion: 'received' } : eKind === 'payout_receipt' ? { ...common, ...Object.fromEntries(['payout_id','merchant_payout_ref','destination_id','destination_version','gross','fee','tax','net'].map(key => [key, cmd.intent[key]])), transaction_id: 'fixture_payout_tx', event_id: eventId, conclusion: 'paid' } : eKind === 'refund_receipt' ? { ...common, ...Object.fromEntries(['refund_id','order_id','original_transaction_id','amount'].map(key => [key, cmd.intent[key]])), transaction_id: 'fixture_refund_tx', event_id: eventId, conclusion: 'refunded' } : { ...common, original_action: cmd.operation_kind, status: 'not_found' };
    return { schema_version: 'anygrok.evidence-receipt.v1', event_id: eventId, key_id: 'fixture_receipt_key', kind: eKind, subject_id: cmd.operation_kind === 'create_payment' ? cmd.subject_id : cmd.operation_id, target_digest: cmd.intent_digest, payload: { ...fact, ...extra }, environment: policy.environment, instance: policy.instance, epoch: policy.epoch, issued_at: now, expires_at: later, source_ref: 'fixture_receipt/' + eventId };
  };
  const response = (e: ConnectorEnvelope) => { const raw = Buffer.from(JSON.stringify(e)), signature = sign(null, raw, providerKeys.privateKey).toString('base64url'); return new Response(raw, { status: 200, headers: { 'content-type': 'application/json', 'x-anygrok-signature': signature } }); };
  const adapter = (transport: typeof fetch) => createPaymentConnector(policy, { request_private_key: requestKeys.privateKey, now: deps.now, fetch: transport })!;
  return { store, deps, policy, operationId, subjectId, requester, reviewer, p, money, envelope, response, adapter, connectorApproval, state, providerKeys, requestKeys };
}

function persistence(f: ReturnType<typeof setup>): SourceEvidencePersistencePort & { calls: unknown[] } {
  const calls: unknown[] = [];
  return { calls, environment: f.policy.environment, capabilityKinds: ['checkout_session','payment_receipt','payout_receipt','refund_receipt'], async persistOriginalReceipt(input) {
    expect(f.store.inTransaction).toBe(false); calls.push({ raw: Buffer.from(input.rawBody).toString('base64'), signature: input.signature });
    const checked = verifyRawEvidenceReceipt(input.rawBody, input.signature, f.policy.environment, [{ keyId: 'fixture_receipt_key', issuer: 'fixture_provider', environment: f.policy.environment, publicKey: f.providerKeys.publicKey, method: 'provider_signature', allowedKinds: this.capabilityKinds, validUntil: later }], now);
    return { evidenceId: checked.id, digest: checked.payloadDigest };
  } };
}

const telemetryPort = (): WorkerTelemetryPort => ({ businessGauge: vi.fn(), log: vi.fn(), flush: async () => {}, close: vi.fn(async () => {}), exportStats: () => ({ queued: 0, dropped: 0, failures: 0, accepted: 0, enabled: false }) });
function approve(state: PlatformState, action: string, subject: string, target: string, current = new Date().toISOString()) {
    const requester = Object.values(state.users)[0]!, reviewer = Object.values(state.users)[1]!;
    reviewer.roles = ['security_admin','finance_reviewer'];
    const actor = (user: typeof requester): Actor => ({ userId: user.id, roles: [...user.roles], audience: 'ops' });
    const deps = { now: () => current, id: randomUUID };
    const request = requestApproval(state, actor(requester), { action, subject_id: subject, target_digest: target, expires_at: later, evidence_refs: [] }, deps);
    return String(decideApproval(state, actor(reviewer), String(request.approval_id), { decision: 'approve', reason_code: 'LOCAL_COMPOSITION_FIXTURE', expected_digest: target }, deps).approval_id);
}
function base() { const f = setup(); f.store.state.operations = {}; f.store.state.outbox = {}; return f; }
async function artifacts() { const root = await mkdtemp(join(tmpdir(), 'anygrok-service-runtime-')); return { root, write: async (name: string, value: unknown) => { const file = join(root, name); await writeFile(file, JSON.stringify(value)); return file; }, close: () => rm(root, { recursive: true, force: true }) }; }
async function paymentComposition() {
    const f = setup(), files = await artifacts(), file = await files.write('connector.json', f.policy);
    const env = { WORKER_SERVICE_PROFILE: 'payment', ANYGROK_ENVIRONMENT: 'fixture', PAYMENT_CONNECTOR_POLICY: file, PAYMENT_REQUEST_PRIVATE_KEY: f.requestKeys.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString() };
    const port = persistence(f); return { ...f, files, file, env, port };
}
async function observabilityComposition(delivery = true) {
    const f = base(), files = await artifacts(), state = f.store.state, owner = f.reviewer; owner.roles = ['security_admin', 'risk_reviewer'];
    const policyId = randomUUID(), channel = randomUUID(), current = new Date().toISOString(), runbook = 'docs/remediation/observability/runbook.md';
    const payload: DomainRecord = { environment: 'fixture', expires_at: later, heartbeat_stale_ms: 5000, sources: ['business_store', 'native_read', 'queue'], rules: [{ id: 'unknown', metric: 'unknown_backlog', threshold: 0, comparison: 'gt', severity: 'high', owner_id: owner.id, channel_ref: channel, runbook_ref: runbook, for_ms: 0, resolve_after_ms: 1000 }] };
    const approval = approve(state, 'activateConfig', policyId, digest(payload), current);
    state.configs[policyId] = { config_id: policyId, state: 'active', environment: 'fixture', kind: 'observability_policy', payload, payload_digest: digest(payload), approval_ids: [approval] };
    state.gates.observability_policy = { policy_ref: policyId, expires_at: later };
    state.operations[randomUUID()] = { kind: 'credit', status: 'result_unknown', created_at: new Date(Date.parse(current) - 10001).toISOString() };
    let clock = current, calls = 0; const keys = generateKeyPairSync('ed25519'), configId = randomUUID();
    const core = { schema_version: 'anygrok.alert-delivery.v1' as const, enabled: true, config_id: configId, environment: 'fixture', expires_at: later, origin: 'https://alerts.fixture.invalid', path: '/v1/alerts' as const, receipt_key_id: 'fixture-alert-key', receipt_public_key: keys.publicKey.export({ format: 'pem', type: 'spki' }).toString(), receipt_valid_until: later, max_receipt_age_ms: 60000, timeout_ms: 1000, max_receipt_bytes: 8192, routes: [{ owner_id: owner.id, channel_ref: channel, runbook_refs: [runbook] }] };
    const approved_digest = alertDeliveryConfigDigest(core), deliveryApproval = approve(state, 'activateAlertDelivery', configId, approved_digest, current);
    const file = await files.write('alert.json', { ...core, approved_digest, approval_ids: [deliveryApproval] });
    const fetcher: typeof fetch = async (_url, init) => { expect(f.store.inTransaction).toBe(false); calls++; const command = JSON.parse(String(init?.body)); const issued = new Date().toISOString(); const raw = Buffer.from(JSON.stringify({ ...command, schema_version: 'anygrok.alert-delivery-receipt.v1', key_id: core.receipt_key_id, request_digest: 'sha256:' + createHash('sha256').update(String(init?.body)).digest('hex'), delivery_ref: 'synthetic-composition-delivery', status: 'accepted', issued_at: issued, expires_at: new Date(Date.now() + 30000).toISOString() })); return new Response(raw, { status: 200, headers: { 'content-type': 'application/json', 'x-alert-delivery-signature': sign(null, raw, keys.privateKey).toString('base64url') } }); };
    const env = { WORKER_SERVICE_PROFILE: 'observability', ANYGROK_ENVIRONMENT: 'fixture', ...(delivery ? { ALERT_DELIVERY_CONFIG_FILE: file } : {}) };
    const telemetry = telemetryPort(); return { ...f, files, file, env, telemetry, fetcher, calls: () => calls, now: () => clock, clock: (value: string) => { clock = value; }, payload, policyId };
}

describe('actual auxiliary worker service composition: explicit profiles and safe constructors', () => {
    it('unset/native profile delegates without constructing or sending auxiliary work', async () => { const f = base(), transport = vi.fn<typeof fetch>(); expect(await createServiceRuntime(f.store, {}, { fetcher: transport })).toBeUndefined(); expect(await createServiceRuntime(f.store, { WORKER_SERVICE_PROFILE: 'native' }, { fetcher: transport })).toBeUndefined(); expect(transport).not.toHaveBeenCalled(); });
    it.each(['unknown', 'Native', 'payment,notification', ''])('rejects illegal profile %j without network', async profile => { const f = base(), transport = vi.fn<typeof fetch>(); if (!profile) { expect(await createServiceRuntime(f.store, { WORKER_SERVICE_PROFILE: profile }, { fetcher: transport })).toBeUndefined(); } else await expect(createServiceRuntime(f.store, { WORKER_SERVICE_PROFILE: profile }, { fetcher: transport })).rejects.toThrow('Unknown worker service profile'); expect(transport).not.toHaveBeenCalled(); });
    it.each(['NATIVE_READ_KEY', 'NATIVE_PROVISION_CONFIG', 'NATIVE_SUPPLY_SECRET_ENCRYPTION_KEY', 'NATIVE_WORKER_PROFILE'])('rejects native domain credential %s from auxiliary profile', async field => { const f = base(); await expect(createServiceRuntime(f.store, { WORKER_SERVICE_PROFILE: 'local', ANYGROK_ENVIRONMENT: 'fixture', [field]: 'SYNTHETIC_CANARY' })).rejects.toThrow('Auxiliary worker cannot carry native credentials'); });
    it.each(['PAYMENT_REQUEST_PRIVATE_KEY', 'PAYMENT_CONNECTOR_POLICY', 'CONTACT_SECRET_KEY_BASE64', 'NOTIFICATION_REQUEST_SIGNING_KEY_BASE64'])('rejects other service credential %s before constructor network', async field => { const f = base(), transport = vi.fn<typeof fetch>(); await expect(createServiceRuntime(f.store, { WORKER_SERVICE_PROFILE: 'observability', ANYGROK_ENVIRONMENT: 'fixture', [field]: 'SYNTHETIC_CANARY' }, { fetcher: transport })).rejects.toThrow(); expect(transport).not.toHaveBeenCalled(); });
    it.each(['local', 'observability', 'notification'])('rejects source evidence service credential in %s worker', async profile => { const f = base(), transport = vi.fn<typeof fetch>(); await expect(createServiceRuntime(f.store, { WORKER_SERVICE_PROFILE: profile, ANYGROK_ENVIRONMENT: 'fixture', SOURCE_EVIDENCE_SERVICE_TOKEN: 'SYNTHETIC_DOMAIN_CANARY' }, { fetcher: transport, telemetry: telemetryPort() })).rejects.toThrow('Source evidence credentials crossed worker profile'); expect(transport).not.toHaveBeenCalled(); });
    it.each(['local', 'payment', 'observability', 'notification'])('requires environment for %s', async profile => { const f = base(); await expect(createServiceRuntime(f.store, { WORKER_SERVICE_PROFILE: profile })).rejects.toThrow('Worker service requires explicit environment'); });
    it('notification missing policy/contact/signing config is not a delivered provider', async () => { const f = base(), transport = vi.fn<typeof fetch>(); await expect(createServiceRuntime(f.store, { WORKER_SERVICE_PROFILE: 'notification', ANYGROK_ENVIRONMENT: 'fixture' }, { fetcher: transport })).rejects.toThrow('Independent notification policy'); expect(transport).not.toHaveBeenCalled(); });
});

describe('actual observability profile tick and signed delivery composition', () => {
    it('constructor does not send; tick persists canonical business health, queued alert and verified signed delivery outside transaction', async () => {
        const f = await observabilityComposition(); try { const runtime = await createServiceRuntime(f.store, f.env, { now: f.now, fetcher: f.fetcher, telemetry: f.telemetry }); expect(f.calls()).toBe(0); expect(Object.values(f.store.state.incidents)).toHaveLength(0);
            const result = await runtime!.tick(); expect(result).toMatchObject({ state: 'unknown', policy_status: 'approved' }); expect(f.calls()).toBe(1); const notification = Object.values(f.store.state.notificationOutbox)[0]!; expect(notification.state).toBe('delivered'); expect(notification.delivery_ref).toBe('synthetic-composition-delivery');
            const snapshot = f.store.state.gates.business_health_snapshot!; expect(() => canonical(snapshot)).not.toThrow(); expect(snapshot.source_observed_at).toBeNull(); expect((snapshot.sources as DomainRecord).native_read).toMatchObject({ state: 'unknown', observed_at: null }); expect((snapshot.sources as DomainRecord).queue).toMatchObject({ state: 'unknown', observed_at: null });
            expect(Object.values(f.store.state.operations)[0]!.status).toBe('result_unknown'); expect((f.store.state.gates.observability_sources!.sources as DomainRecord).native_read).toBeUndefined(); expect((f.store.state.gates.observability_sources!.sources as DomainRecord).queue).toBeUndefined();
            const before = f.store.transactions; await runtime!.close(); await runtime!.tick(); expect(f.calls()).toBe(1); expect(f.store.transactions).toBe(before);
        } finally { await f.files.close(); }
    });
    it('unconfigured alert provider leaves queued, missing observability policy remains unknown not green', async () => {
        const f = await observabilityComposition(false); try { const runtime = await createServiceRuntime(f.store, f.env, { now: f.now, fetcher: f.fetcher, telemetry: f.telemetry }); await runtime!.tick(); expect(f.calls()).toBe(0); expect(Object.values(f.store.state.notificationOutbox)[0]!.state).toBe('queued'); delete f.store.state.gates.observability_policy; const result = await runtime!.tick(); expect(result).toMatchObject({ state: 'unknown', policy_status: 'unavailable' }); expect(f.calls()).toBe(0); await runtime!.close(); } finally { await f.files.close(); }
    });
    it('HTTP success without signed alert receipt remains unconfirmed and closed ticks cannot resend', async () => {
        const f = await observabilityComposition(); let sends = 0;
        try {
            const runtime = await createServiceRuntime(f.store, f.env, { now: f.now, telemetry: f.telemetry, fetcher: async () => { expect(f.store.inTransaction).toBe(false); sends++; return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); } });
            await runtime!.tick(); const notification = Object.values(f.store.state.notificationOutbox)[0]!; expect(sends).toBe(1); expect(notification.state).toBe('retry'); expect(notification.delivered_at).toBeNull(); expect(notification.delivery_ref).toBeNull();
            expect(notification.error_code).toBe('ALERT_DELIVERY_UNCONFIRMED'); await runtime!.close(); await runtime!.tick(); expect(sends).toBe(1);
        } finally { await f.files.close(); }
    });
    it('stale independently stored source heartbeat is not refreshed by successful business-store sampling', async () => {
        const f = await observabilityComposition(false); try { f.store.state.gates.observability_sources = { kind: 'observability_sources', sources: { native_read: { state: 'healthy', observed_at: f.now(), environment: 'fixture' } } }; f.clock(new Date(Date.parse(f.now()) + 6000).toISOString()); const runtime = await createServiceRuntime(f.store, f.env, { now: f.now, telemetry: f.telemetry }); const result = await runtime!.tick(); expect(result).toMatchObject({ state: 'unknown' }); const sources = f.store.state.gates.business_health_snapshot!.sources as DomainRecord; expect(sources.native_read).toMatchObject({ state: 'unknown' }); expect((sources.native_read as DomainRecord).observed_at).not.toBe(f.now()); await runtime!.close(); } finally { await f.files.close(); }
    });
});

describe('actual local profile source export execution', () => {
    it('processes queued native fixture export, no network; closed tick is inert', async () => {
        const f = base(), state = f.store.state, user = f.requester, current = new Date().toISOString(), pId = randomUUID();
        const payload: DomainRecord = { timezone: 'UTC', default_window_ms: 86400000, max_window_ms: 2678400000, snapshot_ttl_ms: 900000, max_export_rows: 10000, max_export_bytes: 8388608 };
        state.configs[pId] = { config_id: pId, kind: 'query_policy', state: 'active', payload, payload_digest: digest(payload), approval_ids: [approve(state, 'activateConfig', pId, digest(payload))] }; state.gates.query_policy = { policy_ref: pId, expires_at: later };
        const deps = { now: () => current, id: randomUUID, demo: false, environment: 'fixture', cursorKey: 'synthetic-local-export-key-at-least-32-bytes' }, actor: Actor = { userId: user.id, roles: user.roles, audience: 'app' };
        const accepted = exportService(new Context(state, deps, actor, { params: {}, query: {}, headers: {}, body: { format: 'csv', projection: 'consumer', window_start: new Date(Date.parse(current) - 3600000).toISOString(), window_end: current } }), 'createUsageExport')!;
        const transport = vi.fn<typeof fetch>(), runtime = await createServiceRuntime(f.store, { WORKER_SERVICE_PROFILE: 'local', ANYGROK_ENVIRONMENT: 'fixture', CURSOR_SIGNING_KEY: deps.cursorKey }, { now: () => current, fetcher: transport }); expect(Object.values(state.exports)[0]!.state).toBe('queued'); await runtime!.tick(); expect(Object.values(f.store.state.exports)[0]!.state).toBe('ready'); expect(String(Object.values(f.store.state.exports)[0]!.content)).toContain('"observation_id"'); expect(Object.values(f.store.state.exports)[0]!.content_digest).toMatch(/^sha256:[a-f0-9]{64}$/); expect(Object.values(f.store.state.operations).find(o => o.kind === 'export')!.remote_effect).toBe('not_sent'); expect(transport).not.toHaveBeenCalled(); const before = f.store.transactions; await runtime!.close(); await runtime!.tick(); expect(f.store.transactions).toBe(before);
    });
});

describe('actual payment profile constructor and signed-source execution', () => {
    it('constructs only with policy/signing key/source port, then performs signed request and persists verified original raw evidence out of transaction', async () => {
        const f = await paymentComposition(); let sends = 0; try {
            const fetcher: typeof fetch = async (_url, init) => { expect(f.store.inTransaction).toBe(false); sends++; const raw = String(init?.body), headers = new Headers(init?.headers); expect(verify(null, Buffer.from(raw), f.requestKeys.publicKey, Buffer.from(headers.get('x-anygrok-signature')!, 'base64url'))).toBe(true); return f.response(f.envelope(JSON.parse(raw), 'payment_receipt')); };
            const runtime = await createServiceRuntime(f.store, f.env, { now: f.deps.now, fetcher, evidencePersistence: f.port }); expect(sends).toBe(0); expect(f.port.calls).toHaveLength(0); expect(await runtime!.tick()).toMatchObject({ status: 'applied', action: 'send_once' }); expect(sends).toBe(1); expect(f.port.calls).toHaveLength(1); const expectedId=signedReceiptEvidenceId('fixture_provider',f.policy.environment,'fixture_event_1','payment_receipt',f.policy.instance,f.policy.epoch); expect(f.store.state.evidenceRecords[expectedId]).toMatchObject({kind:'payment_receipt',instance:f.policy.instance,epoch:f.policy.epoch}); expect(Object.keys(f.store.state.creditOperations)).toHaveLength(1); expect(f.store.state.operations[f.operationId]!.status).toBe('succeeded'); await runtime!.close(); const before = f.store.transactions; await runtime!.tick(); expect(sends).toBe(1); expect(f.store.transactions).toBe(before);
        } finally { await f.files.close(); }
    });
    it('missing signing key/source port and unsafe endpoint fail before any network', async () => {
        const f = await paymentComposition(), transport = vi.fn<typeof fetch>(); try {
            await expect(createServiceRuntime(f.store, { ...f.env, PAYMENT_REQUEST_PRIVATE_KEY: '' }, { fetcher: transport, evidencePersistence: f.port })).rejects.toThrow('Independent payment signing key');
            await expect(createServiceRuntime(f.store, f.env, { fetcher: transport })).rejects.toThrow('Payment original evidence persistence required');
            await f.files.write('unsafe.json', { ...f.policy, base_url: 'http://127.0.0.1' }); await expect(createServiceRuntime(f.store, { ...f.env, PAYMENT_CONNECTOR_POLICY: join(f.files.root, 'unsafe.json') }, { fetcher: transport, evidencePersistence: f.port })).rejects.toThrow(); expect(transport).not.toHaveBeenCalled();
        } finally { await f.files.close(); }
    });
    it('payment disabled policy, unpaired evidence endpoint and wrong persistence namespace never start network', async () => {
        const f = await paymentComposition(), transport = vi.fn<typeof fetch>(); try {
            const disabled = await f.files.write('disabled.json', { ...f.policy, enabled: false });
            await expect(createServiceRuntime(f.store, { ...f.env, PAYMENT_CONNECTOR_POLICY: disabled }, { fetcher: transport, evidencePersistence: f.port })).rejects.toThrow('Payment connector is disabled');
            await expect(createServiceRuntime(f.store, { ...f.env, SOURCE_EVIDENCE_ENDPOINT: 'https://evidence.fixture.invalid' }, { fetcher: transport })).rejects.toThrow('Payment original evidence persistence required');
            await expect(createServiceRuntime(f.store, f.env, { fetcher: transport, evidencePersistence: { ...f.port, environment: 'other' } })).rejects.toThrow('Payment original evidence persistence required');
            const runtime = await createServiceRuntime(f.store, f.env, { now: f.deps.now, fetcher: transport, evidencePersistence: { ...f.port, capabilityKinds: ['checkout_session'] } });
            expect(await runtime!.tick()).toMatchObject({ status: 'blocked', reason: 'PAYMENT_EVIDENCE_PERSISTENCE_KIND_UNAVAILABLE' }); await runtime!.close(); expect(transport).not.toHaveBeenCalled();
        } finally { await f.files.close(); }
    });
    it('revoked connector approval and missing receipt signature do not pretend provider success or replay money', async () => {
        const f = await paymentComposition(); let sends = 0; try {
            const runtime = await createServiceRuntime(f.store, f.env, { now: f.deps.now, evidencePersistence: f.port, fetcher: async () => { sends++; return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); } });
            f.store.state.approvals[f.connectorApproval]!.revoked_at = now; expect(await runtime!.tick()).toMatchObject({ status: 'blocked' }); expect(sends).toBe(0); f.store.state.approvals[f.connectorApproval]!.revoked_at = null;
            expect(await runtime!.tick()).toMatchObject({ status: 'unknown', action: 'send_once' }); expect(sends).toBe(1); expect(f.port.calls).toHaveLength(0); expect(Object.keys(f.store.state.journals)).toHaveLength(0); await runtime!.close();
        } finally { await f.files.close(); }
    });
});
