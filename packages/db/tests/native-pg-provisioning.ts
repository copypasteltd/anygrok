import assert from 'node:assert/strict';
import {createHash, createHmac, randomUUID} from 'node:crypto';
import {applyProvisioningReceipt, claimApprovedNativeDispatch, commandDigest, holdNativeProvisioning, PlatformEngine,
  type Actor, type DomainRecord, type EngineInput, type PlatformState} from '@anygrok/domain';
import {captureNormalizedId, withNormalizedProposalContext, type NormalizedProposalContext} from '../src/normalized-proposal-context.js';
import {admitSessionProposal} from '../src/normalized-session-admission.js';
import {normalizedDigest} from '../src/normalized-validation.js';
import {PostgresStore} from '../src/postgres-store.js';
import {provisioningProducerFixture} from './fixtures/provisioning-producer.js';
import {createNativePgHarness, createPgOriginalSource, type NativePgPorts} from './fixtures/native-pg-support.js';

const record = (value: unknown): DomainRecord => value as DomainRecord;
const sessionKey = 'synthetic-fixture-session-index';
const origin = 'https://app.example.invalid';

/** Native PG17 acceptance with synthetic signed upstream originals; never performs an upstream effect. */
export async function runNativePgProvisioningAcceptance(ports: NativePgPorts) {
  const steps: Array<{step: string; status: 'PASS'; [key: string]: unknown}> = [];
  let stage = 'seed';
  let h: Awaited<ReturnType<typeof createNativePgHarness>> | undefined;
  let reopened: PostgresStore | undefined;
  try {
    const source = createPgOriginalSource({environment: 'synthetic', instance: 'native-key-normalized-fixture', epoch: '1', now: ports.now});
    const f = provisioningProducerFixture({now: ports.now, originalSigner: source});
    const seed = f.state;
    const secondUser = randomUUID(), secondSession = randomUUID(), secondAuthenticator = randomUUID();
    seed.users[secondUser] = {...structuredClone(seed.users[f.ids.user]!), id: secondUser, userId: secondUser,
      subject: 'synthetic/' + secondUser, consumerId: null};
    const firstHash = createHmac('sha256', sessionKey).update(f.ids.session).digest('hex');
    const secondHash = createHmac('sha256', sessionKey).update(secondSession).digest('hex');
    seed.sessions[secondHash] = {...structuredClone(seed.sessions[firstHash]!), sessionId: secondSession, userId: secondUser};
    seed.authenticators[secondAuthenticator] = {...structuredClone(seed.authenticators[f.ids.authenticator]!),
      credential_id: secondAuthenticator, user_id: secondUser};
    const actors: Actor[] = [f.actor, {userId: secondUser, sessionId: secondSession, audience: 'app', roles: ['consumer']}];
    const inputs = actors.map((actor, index): EngineInput => {
      const grantId = randomUUID();
      const input: EngineInput = {params: {}, query: {}, headers: {'idempotency-key': randomUUID(), 'x-step-up-id': grantId},
        body: {currency_policy_id: f.ids.currencyPolicy, access_profile_id: f.ids.officialProfile}};
      seed.stepUps[grantId] = {ceremony_id: grantId, user_id: actor.userId, session_id: actor.sessionId!, audience: 'app',
        credential_id: index === 0 ? f.ids.authenticator : secondAuthenticator, action: 'requestConsumerProvisioning', target_id: null,
        intent_digest: commandDigest('requestConsumerProvisioning', input), challenge_hash: normalizedDigest('synthetic-pg-provision/' + grantId),
        verified_at: ports.now(), expires_at: seed.sessions[firstHash]!.expiresAt!, verified: true, simulation: false,
        consumed_at: null, revoked_at: null, policy_version: f.ids.integrationPolicy};
      return input;
    });
    h = await createNativePgHarness({ports, environment: f.environment, seed, originals: source.originals.values(),
      verifierOptions: {sessionHmacKey: sessionKey, allowedSessionOrigins: {app: origin, ops: 'https://ops.example.invalid'}},
      admitProposal: (proposal, before, options) => proposal.kind === 'engine'
        ? admitSessionProposal(before, proposal, {token: proposal.actorSessionId!, csrfToken: 'synthetic-provisioning-csrf', origin}, options, ports.now())
        : proposal});
    // Replay authority is now exclusively the persisted original registry joined through the read-only port.
    f.rows.clear(); f.originals.clear(); source.originals.clear();
    assert.equal((await h.readSnapshot()).revision, '1');
    steps.push({step: 'production_postgres_store_open_and_ed25519_original_seed', status: 'PASS'});
    const context = (kind: NormalizedProposalContext['kind'], subjectId: string, at: string,
      extra: Partial<NormalizedProposalContext> = {}): NormalizedProposalContext => ({kind, subjectId, actorSessionId: null,
      operationId: null, input: null, evidenceId: null, evidenceIds: [], generatedIds: [], occurredAt: at, ...extra});
    const deps = (at: string) => ({now: () => at, id: () => captureNormalizedId(randomUUID()), environment: f.environment, demo: false});
    const requested: Array<{consumerId: string; operationId: string}> = [];
    for (let i = 0; i < actors.length; i++) {
      stage = i === 0 ? 'authenticated_request' : 'unknown_authenticated_request';
      const actor = actors[i]!, input = inputs[i]!, at = ports.now();
      const proposal = context('engine', actor.userId, at, {actorSessionId: actor.sessionId!, operationId: 'requestConsumerProvisioning', input});
      await withNormalizedProposalContext(proposal, () => h!.store.transaction(state => {
        const response = new PlatformEngine(state, deps(at)).execute('requestConsumerProvisioning', actor, input);
        assert.equal(response.status, 200, JSON.stringify(response));
      }));
      assert(proposal.generatedIds.length >= 3, 'Actual engine IDs must be captured for independent replay');
      const state: PlatformState = (await h.readSnapshot()).state, consumerId = state.users[actor.userId]!.consumerId!;
      const operationId = String(state.consumers[consumerId]!.operation_id);
      assert.equal(state.consumers[consumerId]!.status, 'provisioning');
      assert.equal(state.consumers[consumerId]!.native_user_id, undefined);
      requested.push({consumerId, operationId});
    }
    steps.push({step: 'authenticated_engine_requests_committed_through_actual_replay', status: 'PASS', consumers: requested.length});
    const plans = new Map<string, DomainRecord>();
    for (const request of requested) {
      stage = 'claim_once'; const at = ports.now();
      await withNormalizedProposalContext(context('native_claim', request.operationId, at), () => h!.store.transaction(state => {
        claimApprovedNativeDispatch(state, deps(at), request.operationId);
      }));
      const claimed: DomainRecord = (await h.readSnapshot()).state.operations[request.operationId]!;
      assert.equal(claimed.remote_effect, 'may_have_sent'); assert.equal(claimed.send_fence, '1');
      // This is the same local non-secret frozen-plan transaction used by NativeRunner before its one dispatch.
      await h.store.transaction(state => {
        const op = state.operations[request.operationId]!, intent = record(op.intent);
        const command: DomainRecord = {kind: 'provision', operation: {operationId: request.operationId,
          idempotencyKey: String(intent.idempotency_key), actor: String(intent.native_actor_ref)},
          input: {alias: 'ag_' + request.consumerId.replaceAll('-', '').toLowerCase() + '@accounts.anygrok.invalid',
            marker: 'consumer:' + request.consumerId, groups: [String(intent.group_profile)], supplier: state.consumers[request.consumerId]!.official_only === true},
          passwordSecretRef: 'native-password:' + request.consumerId};
        const key = 'native-plan/' + request.operationId;
        assert.equal(state.idempotency[key], undefined);
        state.idempotency[key] = {namespace: 'native-plan', operation_id: request.operationId,
          fingerprint: createHash('sha256').update(JSON.stringify(command)).digest('hex'), actor: String(intent.native_actor_ref),
          idempotency_key: String(intent.idempotency_key), created_at: ports.now(), command, permanent: true};
        plans.set(request.operationId, structuredClone(command));
      });
    }
    steps.push({step: 'approved_claim_once_and_frozen_original_dispatch_plan', status: 'PASS'});
    const positive = requested[0]!, unknown = requested[1]!;
    stage = 'apply_original';
    const current = (await h.readSnapshot()).state, intent = record(current.operations[positive.operationId]!.intent);
    const plan = plans.get(positive.operationId)!;
    const original = source.issue({kind: 'native_user_provision', subjectId: positive.consumerId, method: 'native_http_verifier',
      targetDigest: normalizedDigest(intent), payload: {operation_id: positive.operationId, consumer_id: positive.consumerId,
        user_id: f.ids.user, native_user_id: '123', role: 'user', status: 'active', balance: '0', restrict_public_groups: true,
        allowed_group_ids: structuredClone(intent.allowed_group_ids!), alias: record(plan.input).alias!}});
    await h.persistOriginals([original]); source.originals.clear();
    const applyAt = ports.now();
    await withNormalizedProposalContext(context('native_provision', positive.operationId, applyAt, {evidenceId: original.evidence.id,
      evidenceIds: [original.evidence.id], input: {params: {}, query: {}, headers: {}, body: {send_fence: '1', password_secret_ref: plan.passwordSecretRef!}}}),
      () => h!.store.transaction(state => {
        source.register(state, original, applyAt);
        applyProvisioningReceipt(state, positive.operationId, {evidenceId: original.evidence.id, nativeUserId: '123',
          alias: String(record(plan.input).alias), passwordSecretRef: String(plan.passwordSecretRef), instance: f.instance,
          epoch: f.epoch, environment: f.environment}, deps(applyAt));
      }));
    const applied = (await h.readSnapshot()).state;
    assert.equal(applied.consumers[positive.consumerId]!.status, 'ready');
    assert.equal(applied.consumers[positive.consumerId]!.native_user_id, '123');
    assert.equal(applied.operations[positive.operationId]!.status, 'succeeded');
    assert.equal(applied.evidenceRecords[original.evidence.id]!.source_raw_digest, original.evidence.rawDigest);
    const sql = await ports.source.$queryRaw`SELECT c.status, m.external_id, o.state, o.remote_effect, o.result_evidence_ref::text AS evidence_id
      FROM anygrok_business.consumer_accounts c JOIN anygrok_business.gateway_mappings m ON m.consumer_id=c.id AND m.object_type='user'
      JOIN anygrok_business.native_operations o ON o.consumer_id=c.id
      WHERE c.id=${positive.consumerId}::uuid AND o.id=${positive.operationId}::uuid`;
    assert.equal(sql.length, 1);
    assert.equal(sql[0].status, 'ready'); assert.equal(sql[0].external_id, '123');
    assert.equal(sql[0].state, 'applied'); assert.equal(sql[0].remote_effect, 'verified');
    assert.equal(sql[0].evidence_id, original.evidence.id);
    steps.push({step: 'original_native_user_receipt_ready_mapping_and_sql_operation', status: 'PASS', evidenceId: original.evidence.id});
    stage = 'hold_unknown'; const heldAt = ports.now();
    await withNormalizedProposalContext(context('native_hold', unknown.operationId, heldAt, {input: {params: {}, query: {}, headers: {},
      body: {send_fence: '1', reason_code: 'ORIGINAL_RESULT_UNKNOWN'}}}), () => h!.store.transaction(state => {
      holdNativeProvisioning(state, deps(heldAt), unknown.operationId, {sendFence: '1', reasonCode: 'ORIGINAL_RESULT_UNKNOWN'});
    }));
    await h.close();
    stage = 'reopen_unknown';
    reopened = await PostgresStore.open({demo: false, environment: f.environment, seed, databaseUrl: ports.runtimeUrl,
      nativeDatabaseUrl: ports.nativeIdentity, preparedUnitPort: h.preparedUnitPort, transactionTimeoutMs: 20000, lockTimeoutMs: 5000});
    const before = await reopened.read();
    assert.equal(before.operations[unknown.operationId]!.status, 'result_unknown');
    assert.equal(before.operations[unknown.operationId]!.remote_effect, 'may_have_sent');
    assert.equal(before.operations[unknown.operationId]!.manual_hold, true);
    await assert.rejects(() => reopened!.transaction(state => claimApprovedNativeDispatch(state, deps(ports.now()), unknown.operationId)),
      /NATIVE_OPERATION_ALREADY_SENT/);
    assert.deepEqual(await reopened.read(), before);
    assert.equal(before.consumers[unknown.consumerId]!.native_user_id, undefined);
    assert.deepEqual(before.journals, {}); assert.deepEqual(before.paymentReceipts, {});
    steps.push({step: 'unknown_hold_survives_reopen_and_rejects_resend', status: 'PASS'});
    return {steps};
  } catch (error) {
    throw Object.assign(error instanceof Error ? error : new Error(String(error)), {stage, completedSteps: steps,
      nativePgCoreStage: stage, nativePgCoreSteps: steps, verifierError: h?.lastSqlError});
  } finally {
    await reopened?.close();
    await h?.close();
  }
}
