import {createHash, createHmac, generateKeyPairSync, randomUUID} from 'node:crypto';
import {
  applyProvisioningReceipt, claimApprovedNativeDispatch, commandDigest, decideApproval,
  holdNativeProvisioning, PlatformEngine, requestApproval, requestConsumerProvisioning,
  type ConsumerProvisioningInput, type DomainRecord, type EngineInput, type PlatformState,
} from '@anygrok/domain';
import {canonicalJson} from '../../src/json.js';
import {createNormalizedStoreUnit} from '../../src/normalized-plan.js';
import {admitSessionProposal} from '../../src/normalized-session-admission.js';
import {normalizedDigest} from '../../src/normalized-validation.js';
import {
  replayAuthoritativeProposal, type VerifiedCommandProposal, type VerifierServiceOptions,
} from '../../src/normalized-verifier-service.js';
import {
  nativeKeyNormalizedFixture, nativeRecord, type SignedNativeKeyFixtureSource, type NativeKeyNormalizedFixtureOptions,
} from './native-key-normalized-fixture.js';

export interface ProvisioningProducerTransition {
  before: PlatformState;
  after: PlatformState;
  at: string;
  consumerId: string;
  operationId: string;
  generatedIds: string[];
  evidenceId?: string;
  input?: EngineInput;
}

/** Test-only source foundation: real approval transitions and an independent signed-original Map. */
export function provisioningProducerFixture(options: NativeKeyNormalizedFixtureOptions = {}) {
  const f = nativeKeyNormalizedFixture(options);
  const state = f.state, approvedAt = String(state.configs[f.ids.integrationPolicy]!.approved_at);
  const expiresAt = String(state.configs[f.ids.integrationPolicy]!.expires_at);
  // Remove the old ready consumer: the tested producer, not the fixture, must create this mapping.
  state.users[f.ids.user]!.consumerId = null;
  delete state.consumers[f.ids.consumer];
  const actor = {...f.actor}; delete actor.consumerId;
  const ids = {...f.ids, provisioningCredential: randomUUID(), scaleVersion: randomUUID(), quarantineProfile: randomUUID()};
  const namespace = structuredClone(f.nativeNamespace);
  const identity: DomainRecord = {actor_scope_ref: 'native-provision:' + f.instance,
    credential_version_ref: ids.provisioningCredential, contract_digest: namespace.contract_digest!};
  let capturedIds: string[] = [];
  const deps = {...f.deps, demo: false, id: () => {const id = randomUUID(); capturedIds.push(id); return id;}};
  const sessionKey = 'synthetic-fixture-session-index', csrf = 'synthetic-provisioning-csrf';
  state.sessions[createHmac('sha256', sessionKey).update(ids.session).digest('hex')]!.csrfToken = csrf;

  function approve(id: string, action: string, payload: DomainRecord): string {
    const approvalId = randomUUID(), target = normalizedDigest(payload);
    requestApproval(state, f.preparer, {action, subject_id: id, target_digest: target,
      target_revision: '1', target_type: 'config', expires_at: expiresAt, evidence_refs: []},
    {now: () => approvedAt, id: () => approvalId});
    decideApproval(state, f.reviewer, approvalId, {decision: 'approve', expected_digest: target,
      reason_code: 'SYNTHETIC_INDEPENDENT_REVIEW', permission: 'config:approve'}, {now: () => approvedAt});
    const source = f.signSource('policy_approval', id, target, {policy_id: id, approval_id: approvalId,
      policy_version: '1', target_digest: target, requested_by: ids.preparer,
      reviewers: [ids.reviewer], approved_at: approvedAt}, 'human_attestation');
    f.register(source);
    state.approvals[approvalId]!.evidence_refs = [source.evidence.id];
    return approvalId;
  }

  // financialPolicy() validates these monetary facts; the mapper also needs complete approval metadata.
  const currency = state.financialPolicies[ids.currencyPolicy]!;
  const currencyPayload: DomainRecord = {...nativeRecord(currency.payload), monetary_scale_version_id: ids.scaleVersion,
    fee_fraction: '0', tax_fraction: '0', sharing_fraction: '0', reserve_fraction: '0', allocation_order: 'fifo'};
  const currencyApproval = approve(ids.currencyPolicy, 'financial_policy', currencyPayload);
  Object.assign(currency, {payload: currencyPayload, payload_digest: normalizedDigest(currencyPayload),
    approval_ids: [currencyApproval], environment: f.environment, created_by: ids.preparer, revoked_at: null});

  function configure(payload: DomainRecord): string {
    const config = state.configs[ids.integrationPolicy]!, approvalId = approve(ids.integrationPolicy, 'activateConfig', payload);
    Object.assign(config, {payload: structuredClone(payload), payload_digest: normalizedDigest(payload),
      approval_ids: [approvalId], created_by: ids.preparer, environment: f.environment, revoked_at: null});
    const groups = f.signSource('standard_groups', ids.integrationPolicy, String(config.payload_digest), {
      groups: structuredClone(payload.groups!), restrict_public_groups: true, no_ungrouped_keys: true,
    });
    const delegation = f.signSource('native_user_delegation', ids.integrationPolicy, String(config.payload_digest), {
      provisioning_identity: structuredClone(payload.provisioning_identity ?? {}), role: 'user', initial_balance: '0',
      native_namespace: structuredClone(payload.native_namespace!),
    });
    f.register(groups); f.register(delegation);
    config.evidence_refs = [groups.evidence.id, delegation.evidence.id];
    return approvalId;
  }
  const integrationPayload: DomainRecord = {...nativeRecord(state.configs[ids.integrationPolicy]!.payload),
    native_namespace: namespace, provisioning_identity: identity,
    groups: {official: '101', market: '201', quarantine: '301'},
    access_profiles: {[ids.officialProfile]: {group: 'official'}, [ids.marketProfile]: {group: 'market'},
      [ids.quarantineProfile]: {group: 'quarantine'}},
  };
  const integrationApproval = configure(integrationPayload);

  const input = (overrides: Partial<ConsumerProvisioningInput> = {}): ConsumerProvisioningInput => ({
    currencyPolicyId: ids.currencyPolicy, accessProfileId: ids.officialProfile, ...overrides,
  });
  function transition(before: PlatformState, consumerId: string, operationId: string,
    extra: Pick<ProvisioningProducerTransition, 'input' | 'evidenceId'> = {}): ProvisioningProducerTransition {
    return {before, after: structuredClone(state), at: f.now(), consumerId, operationId, generatedIds: [...capturedIds], ...extra};
  }
  function request(requestInput = input()): ProvisioningProducerTransition {
    const before = structuredClone(state); capturedIds = [];
    const consumer = requestConsumerProvisioning(state, ids.user, requestInput, deps);
    return transition(before, String(consumer.consumer_id), String(consumer.operation_id));
  }
  function claim(operationId: string): ProvisioningProducerTransition {
    const before = structuredClone(state); capturedIds = [];
    claimApprovedNativeDispatch(state, deps, operationId);
    return transition(before, String(state.operations[operationId]!.consumer_id), operationId);
  }
  /** Worker-side original non-secret plan, frozen only after actual producer + approved claim. */
  function freezeOriginalPlan(operationId: string): DomainRecord {
    const op = state.operations[operationId]!, intent = nativeRecord(op.intent), consumerId = String(intent.consumer_id);
    if (op.remote_effect !== 'may_have_sent') throw Error('Actual approved claim required before fixture original plan');
    const key = 'native-plan/' + operationId;
    if (state.idempotency[key]) return nativeRecord(state.idempotency[key]!.command);
    const consumer = state.consumers[consumerId]!;
    const command: DomainRecord = {kind: 'provision', operation: {operationId,
      idempotencyKey: String(intent.idempotency_key), actor: String(intent.native_actor_ref)},
    input: {alias: 'ag_' + consumerId.replaceAll('-', '').toLowerCase() + '@accounts.anygrok.invalid',
      marker: 'consumer:' + consumerId, groups: [String(intent.group_profile)], supplier: consumer.official_only === true},
    passwordSecretRef: 'native-password:' + consumerId};
    state.idempotency[key] = {namespace: 'native-plan', operation_id: operationId,
      fingerprint: createHash('sha256').update(JSON.stringify(command)).digest('hex'),
      actor: String(intent.native_actor_ref), idempotency_key: String(intent.idempotency_key), created_at: f.now(),
      command: structuredClone(command), permanent: true};
    return command;
  }
  function readback(operationId: string, overrides: DomainRecord = {}): SignedNativeKeyFixtureSource {
    const op = state.operations[operationId]!, intent = nativeRecord(op.intent), plan = freezeOriginalPlan(operationId);
    const payload: DomainRecord = {operation_id: operationId, consumer_id: intent.consumer_id!, user_id: ids.user,
      native_user_id: '123', role: 'user', status: 'active', balance: '0', restrict_public_groups: true,
      allowed_group_ids: structuredClone(intent.allowed_group_ids!), alias: nativeRecord(plan.input).alias!, ...overrides};
    return f.signSource('native_user_provision', String(intent.consumer_id), normalizedDigest(intent), payload);
  }
  function receiptInput(operationId: string, source: SignedNativeKeyFixtureSource) {
    const payload = source.evidence.payload, plan = nativeRecord(state.idempotency['native-plan/' + operationId]!.command);
    return {evidenceId: source.evidence.id, nativeUserId: String(payload.native_user_id), alias: String(payload.alias),
      passwordSecretRef: String(plan.passwordSecretRef), instance: String(source.evidence.instance),
      epoch: String(source.evidence.epoch), environment: source.evidence.environment};
  }
  function apply(operationId: string, source = readback(operationId)): ProvisioningProducerTransition {
    const before = structuredClone(state); capturedIds = [];
    f.register(source); applyProvisioningReceipt(state, operationId, receiptInput(operationId, source), deps);
    return transition(before, String(state.operations[operationId]!.consumer_id), operationId, {evidenceId: source.evidence.id});
  }
  function hold(operationId: string, sendFence = '1', reasonCode = 'ORIGINAL_RESULT_UNKNOWN'): ProvisioningProducerTransition {
    const before = structuredClone(state); capturedIds = [];
    holdNativeProvisioning(state, deps, operationId, {sendFence, reasonCode});
    return transition(before, String(state.operations[operationId]!.consumer_id), operationId);
  }
  function unit(t: ProvisioningProducerTransition) {
    return createNormalizedStoreUnit(t.before, t.after, {environment: f.environment, expectedRevision: '0',
      issuedAt: t.at, expiresAt: new Date(Date.parse(t.at) + 30000).toISOString()});
  }
  function engineRequest(): ProvisioningProducerTransition {
    const grantId = randomUUID(), engineInput: EngineInput = {params: {}, query: {},
      headers: {'idempotency-key': randomUUID(), 'x-step-up-id': grantId},
      body: {currency_policy_id: ids.currencyPolicy, access_profile_id: ids.officialProfile}};
    state.stepUps[grantId] = {ceremony_id: grantId, user_id: ids.user, session_id: ids.session, audience: 'app',
      credential_id: ids.authenticator, action: 'requestConsumerProvisioning', target_id: null,
      intent_digest: commandDigest('requestConsumerProvisioning', engineInput),
      challenge_hash: normalizedDigest('synthetic-provisioning-challenge/' + grantId), verified_at: f.now(),
      expires_at: expiresAt, verified: true, simulation: false, consumed_at: null, revoked_at: null,
      policy_version: ids.integrationPolicy};
    const before = structuredClone(state); capturedIds = [];
    const response = new PlatformEngine(state, deps).execute('requestConsumerProvisioning', actor, engineInput);
    if (response.status !== 200) throw Error('Actual public provisioning request failed');
    const consumerId = state.users[ids.user]!.consumerId!;
    return transition(before, consumerId, String(state.consumers[consumerId]!.operation_id), {input: engineInput});
  }
  function replaySetup(t: ProvisioningProducerTransition, kind: VerifiedCommandProposal['kind']) {
    const u = unit(t), keys = generateKeyPairSync('ed25519');
    let proposal: VerifiedCommandProposal = {id: u.id, environment: f.environment, expectedRevision: '0',
      expectedStateDigest: u.stateDigest, kind, subjectId: t.operationId, evidenceId: t.evidenceId ?? null,
      evidenceIds: t.evidenceId ? [t.evidenceId] : [], actorSessionId: kind === 'engine' ? ids.session : null,
      operationId: kind === 'engine' ? 'requestConsumerProvisioning' : null,
      input: kind === 'engine' ? t.input! : kind === 'native_claim' ? null : {params: {}, query: {}, headers: {},
        body: kind === 'native_provision' ? {send_fence: '1', password_secret_ref: 'native-password:' + t.consumerId}
          : {send_fence: '1', reason_code: 'ORIGINAL_RESULT_UNKNOWN'}},
      generatedIds: [...t.generatedIds], occurredAt: t.at, expiresAt: u.expiresAt};
    const options: VerifierServiceOptions = {environment: f.environment, serviceToken: 'synthetic-local-verifier',
      sessionHmacKey: sessionKey, allowedSessionOrigins: {app: 'https://app.example.invalid', ops: 'https://ops.example.invalid'},
      signer: {issuer: 'synthetic-provisioning-verifier', keyId: 'synthetic-unit-key', ...keys},
      trustedSourceIssuers: [], trustedCommandIssuers: [],
      transaction: async () => {throw Error('No database or network in producer replay tests');},
      readSnapshot: async () => ({state: structuredClone(t.before), revision: '0'}),
      lookup: async id => {const source = f.rows.get(id); return source ? structuredClone(source) : undefined;},
      loadProposal: async () => structuredClone(proposal), persistProposal: async () => {throw Error('No HTTP in producer tests');},
      now: () => t.at};
    if (kind === 'engine') proposal = admitSessionProposal(t.before, proposal,
      {token: ids.session, csrfToken: csrf, origin: 'https://app.example.invalid'}, options, t.at);
    return {unit: u, options, getProposal: () => proposal,
      setProposal: (next: VerifiedCommandProposal) => {proposal = structuredClone(next);}};
  }
  async function replay(t: ProvisioningProducerTransition, kind: VerifiedCommandProposal['kind']) {
    const setup = replaySetup(t, kind), result = await replayAuthoritativeProposal(setup.options, setup.unit);
    if (canonicalJson(result.after) !== canonicalJson(t.after)) throw Error('Authoritative aggregate mismatch');
    const rebuilt = createNormalizedStoreUnit(result.before, result.after, {environment: f.environment, expectedRevision: '0',
      issuedAt: setup.unit.issuedAt, expiresAt: setup.unit.expiresAt});
    if (canonicalJson(rebuilt) !== canonicalJson(setup.unit)) throw Error('Authoritative complete unit mismatch');
    return {...setup, ...result};
  }
  return {...f, ids, actor, deps, namespace, identity, currencyApproval, integrationApproval,
    input, configure, request, claim, freezeOriginalPlan, readback, receiptInput, apply, hold, unit, engineRequest, replaySetup, replay};
}
export type ProvisioningProducerFixture = ReturnType<typeof provisioningProducerFixture>;
