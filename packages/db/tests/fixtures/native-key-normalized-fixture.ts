import {createHmac, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {
  applyNativeKeyReadback, claimNativeKeyOperation, commandDigest, createInitialState,
  decideApproval, holdNativeKeyOperation, recordNativeKeyMapping, registerEvidence, requestApproval,
  type Actor, type DomainRecord, type EngineInput, type NativeKeyClaimInput,
  type NativeKeyOperationId, type NativeKeyPolicy, type PlatformState,
} from '@anygrok/domain';
import {canonicalJson} from '../../src/json.js';
import {createNormalizedStoreUnit} from '../../src/normalized-plan.js';
import type {TrustedNormalizedEvidence} from '../../src/normalized-source-validation.js';
import {normalizedDigest} from '../../src/normalized-validation.js';
import type {createPgOriginalSource, OriginalFixture} from './native-pg-support.js';

export interface NativeKeyNormalizedFixtureOptions {
  contractDigest?: string;
  now?: () => string;
  originalSigner?: ReturnType<typeof createPgOriginalSource>;
}

/** Only synthetic original receipts: no HTTP, native connector, SQL, or test registration on import. */
export const NATIVE_KEY_NORMALIZED_START = '2026-12-02T12:00:00.000Z';
export const nativeRecord = (value: unknown): DomainRecord => value as DomainRecord;
export interface NativeKeyProducerTransition {
  before: PlatformState;
  after: PlatformState;
  at: string;
  operationId: string;
  keyRefId: string;
  request?: NativeKeyClaimInput;
  evidenceId?: string;
}
export interface SignedNativeKeyFixtureSource {
  evidence: TrustedNormalizedEvidence;
  originalReceipt: DomainRecord;
  signature: string;
}
export function nativeKeyNormalizedFixture(options: NativeKeyNormalizedFixtureOptions = {}) {
  let clock = options.now?.() ?? NATIVE_KEY_NORMALIZED_START;
  const approvedAt = options.now ? new Date(Date.parse(clock) - 5000).toISOString() : '2026-12-02T11:59:55.000Z';
  const expiresAt = options.now ? new Date(Date.parse(clock) + 1200000).toISOString() : '2026-12-02T12:20:00.000Z';
  const now = () => options.now?.() ?? clock;
  const state = createInitialState({demo: false, now: approvedAt});
  const ids = {
    user: randomUUID(), consumer: randomUUID(), session: randomUUID(), authenticator: randomUUID(),
    preparer: randomUUID(), reviewer: randomUUID(), currencyPolicy: randomUUID(), currencyConfig: randomUUID(),
    integrationPolicy: randomUUID(), credentialVersion: randomUUID(), credentialSecret: randomUUID(),
    officialProfile: randomUUID(), marketProfile: randomUUID(), nativePolicy: randomUUID(), key: randomUUID(),
  };
  const environment = 'synthetic', instance = 'native-key-normalized-fixture', epoch = '1';
  const actor: Actor = {userId: ids.user, consumerId: ids.consumer, sessionId: ids.session, audience: 'app', roles: ['consumer']};
  const preparer: Actor = {userId: ids.preparer, audience: 'ops', roles: ['config_preparer']};
  const reviewer: Actor = {userId: ids.reviewer, audience: 'ops', roles: ['config_reviewer']};
  for (const a of [actor, preparer, reviewer]) state.users[a.userId] = {
    id: a.userId, userId: a.userId, subject: 'synthetic/' + a.userId, name: 'Synthetic fixture user',
    status: 'active', roles: [...a.roles], consumerId: a.consumerId ?? null, supplierId: null,
    createdAt: approvedAt, revision: '1', locale: 'en', timezone: 'UTC',
  };
  const deps = {now, environment, sessionIdleTtlMs: 1800000};
  // A separate in-memory original-source authority holds the signing key, never the aggregate.
  const originalSourceKey = randomBytes(32), rows = new Map<string, TrustedNormalizedEvidence>();
  const originals = new Map<string, SignedNativeKeyFixtureSource>();
  const mac = (id: string, receipt: DomainRecord) => createHmac('sha256', originalSourceKey)
    .update(canonicalJson({evidence_id: id, original_receipt: receipt})).digest('hex');
  function signSource(kind: string, subjectId: string, targetDigest: string, payload: DomainRecord,
    method: TrustedNormalizedEvidence['method'] = 'native_http_verifier', id: string = randomUUID()): SignedNativeKeyFixtureSource {
    if (options.originalSigner) {
      const original = options.originalSigner.issue({kind, subjectId, targetDigest, payload, method});
      const e = original.evidence;
      const source = {...original, originalReceipt: {kind, subject_id: subjectId, target_digest: targetDigest,
        payload: structuredClone(payload), payload_digest: e.payloadDigest, environment: e.environment,
        instance: e.instance!, epoch: e.epoch!, issued_at: e.issuedAt, expires_at: e.expiresAt,
        source_ref: e.sourceRef, simulation: false}};
      originals.set(e.id, source);
      return source;
    }
    const originalReceipt: DomainRecord = {
      kind, subject_id: subjectId, target_digest: targetDigest, payload: structuredClone(payload),
      payload_digest: normalizedDigest(payload), environment, instance, epoch, issued_at: clock,
      expires_at: expiresAt, source_ref: 'synthetic-signed-original/' + id, simulation: false,
    };
    const signature = mac(id, originalReceipt);
    const evidence: TrustedNormalizedEvidence = {
      id, kind, subjectId, environment, instance, epoch, issuer: 'synthetic-independent-original-source',
      method, sourceRef: String(originalReceipt.source_ref), payload: structuredClone(payload),
      payloadDigest: normalizedDigest(payload), targetDigest, issuedAt: clock, expiresAt, revokedAt: null,
      rawDigest: normalizedDigest({evidence_id: id, original_receipt: originalReceipt, signature}),
    };
    const source = {evidence, originalReceipt, signature};
    originals.set(id, structuredClone(source));
    return source;
  }
  function register(source: SignedNativeKeyFixtureSource, into: PlatformState = state): DomainRecord {
    const e = source.evidence;
    if (options.originalSigner) {
      const original = options.originalSigner.originals.get(e.id);
      if (!original) throw Error('ORIGINAL_ED25519_RECEIPT_REQUIRED');
      options.originalSigner.register(into, original as OriginalFixture, now());
      rows.set(e.id, structuredClone(e));
      return into.evidenceRecords[e.id]!;
    }
    const signature = /^[a-f0-9]{64}$/.test(source.signature) ? Buffer.from(source.signature, 'hex') : Buffer.alloc(0);
    const expected = Buffer.from(mac(e.id, source.originalReceipt), 'hex');
    const immutableOriginal = originals.get(e.id);
    const originalMatches = immutableOriginal && canonicalJson(immutableOriginal) === canonicalJson(source);
    const receipt = registerEvidence(into, {
      evidence_id: e.id, kind: e.kind, subject_id: e.subjectId, target_digest: e.targetDigest!, payload: e.payload,
      environment: e.environment, instance: e.instance!, epoch: e.epoch!, issued_at: e.issuedAt,
      expires_at: e.expiresAt, source_ref: e.sourceRef, simulation: false,
    }, {now: () => clock, id: () => {throw Error('Fixture evidence ID must already be a UUID');}}, {
      authorityId: e.issuer, method: e.method, environment, instance, epoch, allowedKinds: [e.kind],
      verify: observed => Boolean(originalMatches) && signature.length === expected.length &&
        timingSafeEqual(signature, expected) && canonicalJson(observed) === canonicalJson(source.originalReceipt),
    });
    into.evidenceRecords[e.id]!.source_raw_digest = e.rawDigest!;
    rows.set(e.id, structuredClone(e));
    return receipt;
  }
  function approvePolicy(id: string, action: string, payload: DomainRecord): string {
    const approvalId = randomUUID(), target = normalizedDigest(payload);
    requestApproval(state, preparer, {
      action, subject_id: id, target_digest: target, target_revision: '1', target_type: 'config',
      expires_at: expiresAt, evidence_refs: [],
    }, {now: () => approvedAt, id: () => approvalId});
    decideApproval(state, reviewer, approvalId, {
      decision: 'approve', reason_code: 'SYNTHETIC_INDEPENDENT_REVIEW', expected_digest: target, permission: 'config:approve',
    }, {now: () => approvedAt});
    const proof = signSource('policy_approval', id, target, {
      policy_id: id, approval_id: approvalId, policy_version: '1', target_digest: target,
      requested_by: ids.preparer, reviewers: [ids.reviewer], approved_at: approvedAt,
    }, 'human_attestation');
    register(proof);
    state.approvals[approvalId]!.evidence_refs = [proof.evidence.id];
    return approvalId;
  }
  const contractDigest = options.contractDigest ?? normalizedDigest('synthetic-reviewed-native-key-contract/v1');
  const nativeNamespace: DomainRecord = {
    environment, instance, epoch, created_at: approvedAt, contract_digest: contractDigest,
    actor_scope_ref: 'user:12', credential_version_ref: ids.credentialVersion,
  };
  const currencyPayload: DomainRecord = {
    currency_code: 'SYNTHETIC', currency_config_id: ids.currencyConfig, native_unit: 'SYNTHETIC_CREDIT',
    native_to_money: '1', ledger_scale: 12, native_scale: 8, channel_scale: 2, calculation_scale: 18,
    rounding_mode: 'down', native_contract_digest: contractDigest,
  };
  const currencyApproval = approvePolicy(ids.currencyPolicy, 'financial_policy', currencyPayload);
  state.financialPolicies[ids.currencyPolicy] = {
    policy_id: ids.currencyPolicy, kind: 'financial_policy', version: '1', revision: '1', payload: currencyPayload,
    payload_digest: normalizedDigest(currencyPayload), state: 'active', approval_ids: [currencyApproval],
    effective_at: approvedAt, approved_at: approvedAt, created_at: approvedAt, expires_at: expiresAt, simulation: false,
  };
  const integrationPayload: DomainRecord = {
    native_namespace: nativeNamespace, contract_digest: contractDigest, generation: epoch,
    groups: {official: '101', market: '201'},
    delegated_credential: {
      credential_version_ref: ids.credentialVersion, actor_scope_ref: 'user:12', approved_at: approvedAt,
      secret_ref: {id: ids.credentialSecret, store: 'synthetic-test-vault', locator: 'delegated-credential/' + ids.credentialSecret,
        version: '1', access_domain: 'native-control-only'},
    },
  };
  const integrationApproval = approvePolicy(ids.integrationPolicy, 'integration_policy', integrationPayload);
  state.configs[ids.integrationPolicy] = {
    config_id: ids.integrationPolicy, kind: 'integration_policy', state: 'active', version: '1', revision: '1',
    payload: integrationPayload, payload_digest: normalizedDigest(integrationPayload), approval_ids: [integrationApproval],
    effective_at: approvedAt, approved_at: approvedAt, created_at: approvedAt, expires_at: expiresAt, simulation: false,
  };
  state.consumers[ids.consumer] = {
    consumer_id: ids.consumer, user_id: ids.user, currency_policy_id: ids.currencyPolicy, status: 'ready',
    native_user_id: '12', environment, native_instance: instance, native_epoch: epoch,
    native_namespace: structuredClone(nativeNamespace), official_only: false, barrier: false,
    consumption_gate: 'open', allocation_state: 'held', simulation: false, revision: '1', created_at: approvedAt,
  };
  const sessionHash = createHmac('sha256', 'synthetic-fixture-session-index').update(ids.session).digest('hex');
  state.sessions[sessionHash] = {
    sessionId: ids.session, userId: ids.user, audience: 'app', authStrength: 'passkey',
    createdAt: approvedAt, lastSeenAt: approvedAt, expiresAt, revokedAt: null, simulation: false,
  };
  state.authenticators[ids.authenticator] = {
    credential_id: ids.authenticator, user_id: ids.user, audience: 'app', status: 'active',
    created_at: approvedAt, revoked_at: null, simulation: false,
  };
  let policy: NativeKeyPolicy = {
    writeIdentity: {environment, instance, epoch, credentialVersionRef: ids.credentialVersion, contractDigest, approvedAt},
    evidenceRef: ids.nativePolicy, groups: {official: '101', market: '201'},
    accessProfiles: {[ids.officialProfile]: {group: 'official'}, [ids.marketProfile]: {group: 'market'}},
    keyFields: ['expiry', 'ip_allowlist'],
  };
  const policySnapshot: DomainRecord = {
    write_identity: {...policy.writeIdentity}, groups: {...policy.groups},
    access_profiles: structuredClone(policy.accessProfiles), key_fields: [...policy.keyFields!],
  };
  const policySource = signSource('native_key_policy', instance, normalizedDigest(policySnapshot), policySnapshot,
    'native_http_verifier', ids.nativePolicy);
  if (options.originalSigner) {
    ids.nativePolicy = policySource.evidence.id as typeof ids.nativePolicy;
    policy = {...policy, evidenceRef: ids.nativePolicy};
  }
  register(policySource);
  function advance(seconds = 1): void {clock = new Date(Date.parse(clock) + seconds * 1000).toISOString();}
  function requestedPolicy(group: 'official' | 'market' = 'official'): DomainRecord {
    return {access_profile_id: group === 'official' ? ids.officialProfile : ids.marketProfile,
      expires_at: null, budget: null, ip_allowlist: []};
  }
  function request(action: NativeKeyOperationId = 'createKey', body: unknown = action === 'createKey'
    ? {name: 'Synthetic normalized key', policy: requestedPolicy()}
    : action === 'updateKey' ? {policy: requestedPolicy('market')} : {reason_code: 'customer_request'}): NativeKeyClaimInput {
    const grantId = randomUUID();
    const input: EngineInput = {
      params: action === 'createKey' ? {} : {id: ids.key}, query: {}, body,
      headers: {'idempotency-key': randomUUID(), 'x-step-up-id': grantId},
    };
    if (action !== 'createKey') input.headers['if-match'] = '"' + String(state.keys[ids.key]!.revision) + '"';
    state.stepUps[grantId] = {
      ceremony_id: grantId, user_id: ids.user, session_id: ids.session, audience: 'app',
      credential_id: ids.authenticator, action, target_id: action === 'createKey' ? null : ids.key,
      intent_digest: commandDigest(action, input), challenge_hash: normalizedDigest('synthetic-passkey-challenge/' + grantId),
      verified_at: clock, expires_at: expiresAt, verified: true, simulation: false, consumed_at: null,
      revoked_at: null, policy_version: ids.integrationPolicy,
    };
    return {...policy, operationId: action, input, operationUuid: randomUUID(), keyRefUuid: ids.key};
  }
  function claim(req: NativeKeyClaimInput = request()): NativeKeyProducerTransition {
    const before = structuredClone(state);
    const result = claimNativeKeyOperation(state, deps, actor, req);
    return {before, after: structuredClone(state), at: clock, operationId: result.operationId,
      keyRefId: result.keyRefId, request: req};
  }
  function hold(operationId: string): NativeKeyProducerTransition {
    const before = structuredClone(state);
    holdNativeKeyOperation(state, deps, operationId, {sendFence: '1', reasonCode: 'ORIGINAL_RESULT_UNKNOWN'});
    return {before, after: structuredClone(state), at: clock, operationId, keyRefId: ids.key};
  }
  function readback(operationId: string, overrides: DomainRecord = {}, kind = 'native_key_readback'): SignedNativeKeyFixtureSource {
    const op = state.operations[operationId]!, plan = nativeRecord(op.fixed_plan), intent = nativeRecord(op.intent);
    const expected = nativeRecord(intent.expected_policy), body = nativeRecord(plan.body);
    const payload: DomainRecord = {
      operation_id: operationId, consumer_id: ids.consumer, native_user_id: '12',
      native_key_id: plan.native_key_id ?? '88', group_id: intent.expected_group!,
      name: op.kind === 'create_key' ? plan.native_name! : body.name ?? plan.native_name!,
      prefix: 'synthetic-prefix-88', status: intent.expected_native_status!, expires_at: expected.expires_at!,
      ip_allowlist: structuredClone(expected.ip_allowlist!), command_digest: normalizedDigest(plan), dispatch_id: operationId,
      observed_at: clock, coverage: 'complete',
      source_pages: [{page: 1, pages: 1, total: 1, response_digest: normalizedDigest({fixture: 'original-native-page', native_key_id: '88'})}],
      ...overrides,
    };
    return signSource(kind, operationId, String(op.intent_digest), payload);
  }
  function apply(operationId: string, source: SignedNativeKeyFixtureSource = readback(operationId)): NativeKeyProducerTransition {
    const before = structuredClone(state);
    register(source);
    if (source.evidence.kind === 'native_key_mapping') recordNativeKeyMapping(state, deps, operationId, source.evidence.id);
    else applyNativeKeyReadback(state, deps, operationId, source.evidence.id);
    return {before, after: structuredClone(state), at: clock, operationId, keyRefId: ids.key, evidenceId: source.evidence.id};
  }
  function createBound() {const pending = claim(); advance(); const bound = apply(pending.operationId); return {pending, bound};}
  function unit(t: NativeKeyProducerTransition) {
    return createNormalizedStoreUnit(t.before, t.after, {environment, expectedRevision: '0', issuedAt: t.at,
      expiresAt: new Date(Date.parse(t.at) + 30000).toISOString()});
  }
  return {state, ids, actor, reviewer, preparer, deps, environment, instance, epoch, rows, originals,
    nativeNamespace, policy, policySnapshot, policySource, currencyApproval, integrationApproval,
    now, advance, requestedPolicy, request, claim, hold, readback, signSource, register, apply, createBound, unit};
}
export type NativeKeyNormalizedFixture = ReturnType<typeof nativeKeyNormalizedFixture>;
