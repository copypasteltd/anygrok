import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { createStore } from '@anygrok/db';
import {
  createInitialState, createDemoUser, PlatformEngine, DEMO_IDS, commandDigest,
  seedDemoUsageObservation, seedSimulatedEarning,
  type Actor, type DomainRecord, type EngineInput, type PlatformState,
} from '@anygrok/domain';
import { Context } from '../packages/domain/src/context.js';
import { concurrencyRevision } from '../packages/domain/src/concurrency.js';
import { operationRegistry } from '../packages/domain/src/registry.js';

// This local fixture writer never contacts a native model or payment provider.
const mode = process.env['ANYGROK_MODE'];
if (process.env['NODE_ENV'] === 'production' || (mode !== undefined && mode !== 'demo')) {
  throw new Error('Demo seeding forbidden outside simulation');
}
const filePath = process.env['STATE_FILE'] ?? '.runtime/state/platform.runtimestate';
const fixturePrefix = 'seed:anygrok:v1:';
const fingerprint = (state: PlatformState): string => createHash('sha256').update(JSON.stringify(state)).digest('hex');
function record(value: unknown): DomainRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid seed fixture projection');
  return value as DomainRecord;
}
function field(row: DomainRecord, name: string): string {
  const value = row[name];
  if (typeof value !== 'string' || !value) throw new Error('Seed fixture missing ' + name);
  return value;
}

/** Purely local work; called on detached preflight state, then under the store lock only if needed. */
function populate(state: PlatformState) {
  if (!state.demo) throw new Error('Refusing to seed non-demo aggregate');
  const before = fingerprint(state);
  const timestamp = new Date().toISOString();
  const deps = { now: () => timestamp, id: randomUUID, demo: true };
  const buyer = createDemoUser(state, { name: '演示开发者', subject: 'demo:consumer', role: 'consumer' }, timestamp);
  const supplier = createDemoUser(state, { name: '演示供给者', subject: 'demo:supplier', role: 'supplier' }, timestamp);
  const operator = createDemoUser(state, { name: '演示运营员', subject: 'demo:operator', role: 'operator' }, timestamp);
  const reviewer = createDemoUser(state, { name: '演示复核员', subject: 'demo:reviewer', role: 'operator' }, timestamp);
  if (!buyer.consumerId || !supplier.supplierId || supplier.id === operator.id || operator.id === reviewer.id) {
    throw new Error('Existing fixture identity relationships are invalid; no identity is reset');
  }
  for (const [user, role] of [[buyer, 'consumer'], [supplier, 'supplier'], [operator, 'operator'], [reviewer, 'operator']] as const) {
    if (state.users[user.id]?.status !== 'active' || !state.users[user.id]?.roles.includes(role)) {
      throw new Error('Existing demo identity is restricted or changed; refusing to reset it');
    }
  }
  // UUID binders are local to this invocation. They are not stored browser sessions or login grants.
  const sessionIds = new Map<string, string>();
  function actor(userId: string, audience: 'app' | 'ops' = 'app'): Actor {
    const user = state.users[userId];
    if (!user) throw new Error('Missing seed actor');
    let sessionId = sessionIds.get(userId);
    if (!sessionId) { sessionId = randomUUID(); sessionIds.set(userId, sessionId); }
    return { userId, roles: [...user.roles], audience, sessionId,
      ...(user.consumerId ? { consumerId: user.consumerId } : {}),
      ...(user.supplierId ? { supplierId: user.supplierId } : {}),
    };
  }
  const engine = new PlatformEngine(state, deps);
  function exec(operationId: string, userId: string, fixture: string, body: unknown = {}, id?: string, audience: 'app' | 'ops' = 'app') {
    const currentActor = actor(userId, audience);
    const params = id ? { id } : {};
    const key = fixturePrefix + fixture;
    const headers: Record<string, string> = { 'idempotency-key': key };
    const input: EngineInput = { params, query: {}, body, headers };
    // Same-key replay is authoritative before stale CAS/consumed MFA. No new ceremony on replay.
    const idemScope = JSON.stringify([operationId, userId, id ?? '', key]);
    if (state.idempotency[idemScope]) return engine.execute(operationId, currentActor, input);
    const revision = concurrencyRevision(new Context(state, deps, currentActor, input), operationId);
    if (revision !== undefined) headers['if-match'] = '"' + revision + '"';
    const definition = operationRegistry.find(operation => operation.id === operationId);
    if (!definition) throw new Error('Unknown seed operation ' + operationId);
    if (definition.stepup) {
      const intentDigest = commandDigest(operationId, input);
      const options = record(engine.execute('beginStepUp', currentActor, {
        params: {}, query: {}, body: { action: operationId, target_type: 'seed_fixture', target_id: id ?? null, intent_digest: intentDigest },
        headers: { 'idempotency-key': key + ':step-options' },
      }).body);
      const receipt = record(engine.execute('verifyStepUp', currentActor, {
        params: {}, query: {}, body: { ceremony_id: options['ceremony_id'], credential_id: 'demo-credential', signature: 'demo-signature', client_data_json: 'demo', authenticator_data: 'demo', user_handle: null }, headers: {},
      }).body);
      headers['x-step-up-id'] = field(receipt, 'step_up_id');
    }
    return engine.execute(operationId, currentActor, input);
  }
  const acceptedId = (body: unknown): string => field(record(record(body)['operation']), 'operation_id');
  function advanceFixture(operationId: string): void {
    const operation = state.operations[operationId];
    if (!operation || operation.simulation !== true || operation.status !== 'queued' || operation.remote_effect !== 'not_sent' || operation.manual_hold === true) {
      throw new Error('Seed cannot replay sent, held, unknown or terminal operation ' + operationId);
    }
    engine.advanceDemoOperation(operationId);
  }

  // Preserve any existing orders/Keys, including user-driven cancelled, unknown and revoked cases.
  if (!Object.values(state.payments).some(order => order.user_id === buyer.id)) {
    const quote = record(exec('createQuote', buyer.id, 'topup-quote', {
      purpose: 'top_up', requested_amount: { amount: '120', currency_config_id: DEMO_IDS.currency, monetary_scale_version_id: DEMO_IDS.scale }, channel_config_id: DEMO_IDS.channel,
    }).body);
    const reference = { quote_id: quote['quote_id'], quote_version: quote['quote_version'], quote_digest: quote['quote_digest'] };
    exec('acceptQuote', buyer.id, 'accept-topup-quote', {
      quote_version: reference.quote_version, quote_digest: reference.quote_digest, legal_terms_version_id: DEMO_IDS.legal,
    }, String(reference.quote_id));
    const paymentOperation = acceptedId(exec('createPaymentOrder', buyer.id, 'payment-order', reference).body);
    advanceFixture(paymentOperation);
    const orderId = field(state.operations[paymentOperation]!, 'subject_id');
    engine.confirmDemoPayment(orderId, actor(buyer.id), fixturePrefix + 'confirm-payment');
    advanceFixture(field(state.payments[orderId]!, 'credit_operation_id'));
  }
  if (!Object.values(state.keys).some(key => key.user_id === buyer.id)) {
    const keyOperation = acceptedId(exec('createKey', buyer.id, 'consumer-key', {
      name: '本地演示集成 Key', policy: { access_profile_id: DEMO_IDS.access, expires_at: null, budget: null, ip_allowlist: [] },
    }).body);
    advanceFixture(keyOperation);
  }

  let resource = Object.values(state.supplies).find(row => row.user_id === supplier.id);
  if (!resource) {
    const catalog = record(engine.execute('getPublicCatalog', null, { params: {}, query: {}, body: null, headers: {} }).body);
    const options = record(catalog['options']);
    const application = record(exec('createSupplyApplication', supplier.id, 'supply-application', {
      region_config_id: DEMO_IDS.region, product_scope_id: DEMO_IDS.product, agreement_version_ids: [DEMO_IDS.agreement], consent_digest: options['consent_digest'],
    }).body);
    const authorization = record(exec('beginSupplyAuthorization', supplier.id, 'supply-authorization', {
      application_id: application['application_id'], callback_config_id: DEMO_IDS.callback,
    }).body);
    const authorizationId = field(authorization, 'authorization_id');
    advanceFixture(acceptedId(exec('completeSupplyAuthorization', supplier.id, 'complete-supply-authorization', {
      authorization_code: 'DEMO_ONLY_NOT_VALID_AUTHORIZATION_CODE', state: authorizationId, callback_config_id: DEMO_IDS.callback,
    }, authorizationId).body));
    const resourceId = field(state.supplyAuthorizations[authorizationId]!, 'resource_id');
    resource = state.supplies[resourceId]!;
    advanceFixture(acceptedId(exec('decideSupply', operator.id, 'approve-supply', {
      decision: 'approve', reason_code: 'SIMULATED_REVIEW', evidence_refs: [DEMO_IDS.agreement], approval_ids: [DEMO_IDS.agreement], binding_epoch: resource.binding_epoch,
    }, resourceId, 'ops').body));
    resource = state.supplies[resourceId]!;
  }

  const warnings: string[] = [];
  // Keep legacy fixture keys to avoid duplicating seeds created by an earlier script version.
  let observation = Object.values(state.usage).find(row => row.simulation_key === 'demo-usage-1');
  let earning = Object.values(state.earnings).find(row => row.simulation_key === 'synthetic-revenue-1');
  if (!observation || !earning) {
    if (resource.lifecycle === 'active' && resource.risk_eligibility === 'allowed' && resource.sharing === 'enabled') {
      const resourceId = field(resource, 'resource_id');
      observation ??= seedDemoUsageObservation(state, deps, { consumerId: buyer.consumerId, resourceId, amount: '0.012', businessKey: 'demo-usage-1' });
      earning ??= seedSimulatedEarning(state, deps, { supplierId: supplier.supplierId, resourceId, amount: '25', businessKey: 'synthetic-revenue-1' });
    } else {
      warnings.push('Existing supply state was preserved; no synthetic revenue was added to inactive or restricted supply.');
    }
  }
  if (observation && (observation.simulation !== true || observation.consumer_id !== buyer.consumerId)) throw new Error('Conflicting existing usage fixture; no overwrite');
  if (earning && (earning.simulation !== true || earning.supplier_id !== supplier.supplierId || record(earning.amount)['amount'] !== '25')) throw new Error('Conflicting existing earning fixture; no overwrite');
  return {
    simulation: true, real_assets: false, seeded: true, changed: before !== fingerprint(state),
    users: [buyer.id, supplier.id, operator.id, reviewer.id],
    fixtures: {
      payment_orders: Object.values(state.payments).filter(row => row.user_id === buyer.id).length,
      consumer_keys: Object.values(state.keys).filter(row => row.user_id === buyer.id).length,
      resource_id: resource.resource_id, resource_state: resource.lifecycle,
      usage_observation_id: observation?.observation_id ?? null,
      usage_state: observation?.state ?? null, financial_posted: observation?.financial_posted ?? false,
      synthetic_earning_id: earning?.earning_id ?? null, synthetic_amount: earning ? '25' : null,
      synthetic_earning_state: earning?.status ?? null, currency: 'DEMO_CREDIT',
    },
    warnings,
  };
}

const store = await createStore({ driver: 'file', filePath, demo: true, seed: createInitialState({ demo: true }) });
try {
  const preview = populate(await store.read());
  // True no-op reruns do not even increment the storage envelope revision.
  const report = preview.changed ? await store.transaction(populate) : preview;
  console.log(JSON.stringify({ ...report, state_file: path.resolve(filePath) }));
} finally {
  await store.close();
}
