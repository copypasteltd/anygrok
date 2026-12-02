import {randomUUID} from 'node:crypto';
import {expect, test} from 'vitest';
import {
  applyProvisioningReceipt, claimApprovedNativeDispatch, holdNativeProvisioning,
  requestConsumerProvisioning, type ConsumerProvisioningInput, type DomainRecord, type PlatformState,
} from '@anygrok/domain';
import type {NormalizedUnit} from '../src/normalized-unit.js';
import {normalizedDigest} from '../src/normalized-validation.js';
import {replayAuthoritativeProposal, type VerifiedCommandProposal} from '../src/normalized-verifier-service.js';
import {nativeRecord} from './fixtures/native-key-normalized-fixture.js';
import {provisioningProducerFixture as fixture, type ProvisioningProducerFixture} from './fixtures/provisioning-producer.js';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function row(unit: NormalizedUnit, table: string, id?: string): DomainRecord {
  const change = unit.changes.find(c => c.table === table && (id === undefined || nativeRecord(c.row).id === id));
  expect(change, table + '/' + (id ?? '*') + ' must derive from the real producer').toBeDefined();
  return nativeRecord(change!.row);
}
function unchanged(state: PlatformState, run: () => unknown, error?: RegExp) {
  const before = structuredClone(state);
  if (error) expect(run).toThrow(error); else expect(run).toThrow();
  expect(state).toEqual(before);
}
const config = (f: ProvisioningProducerFixture) => f.state.configs[f.ids.integrationPolicy]!;
const payload = (f: ProvisioningProducerFixture) => structuredClone(nativeRecord(config(f).payload));
function sent(f: ProvisioningProducerFixture) {
  const requested = f.request(); f.advance(); const claimed = f.claim(requested.operationId);
  f.freezeOriginalPlan(requested.operationId);
  return {requested, claimed};
}
const proposalBody = (p: VerifiedCommandProposal) => nativeRecord(p.input!.body);

test('actual request produces UUID pending consumer, operation and outbox rows without a fabricated native mapping', () => {
  const f = fixture(), requested = f.request(), unit = f.unit(requested);
  expect(requested.generatedIds).toHaveLength(3);
  expect(new Set(requested.generatedIds).size).toBe(3);
  requested.generatedIds.forEach(id => expect(id).toMatch(uuid));
  expect(requested.consumerId).not.toBe(f.ids.consumer);
  expect(row(unit, 'consumer_accounts', requested.consumerId)).toMatchObject({
    user_id: f.ids.user, currency_policy_id: f.ids.currencyPolicy, status: 'provisioning', revision: '1',
  });
  expect(row(unit, 'native_operations', requested.operationId)).toMatchObject({kind: 'provision_user',
    consumer_id: requested.consumerId, state: 'queued', remote_effect: 'not_sent', result_evidence_ref: null,
    native_idempotency_key: 'provision:' + requested.operationId, actor_scope_ref: 'native-provision:' + f.instance,
    credential_version_ref: f.ids.provisioningCredential, route_contract_ref: f.namespace.contract_digest});
  expect(row(unit, 'outbox_events')).toMatchObject({topic: 'provision', aggregate_id: requested.consumerId});
  expect(unit.changes.filter(c => c.table === 'gateway_mappings')).toHaveLength(0);
  expect(requested.after.consumers[requested.consumerId]!.native_user_id).toBeUndefined();
  expect(f.state.journals).toEqual({}); expect(f.state.paymentReceipts).toEqual({});
});

test('producer freezes the whole approved namespace including preapproved extras while process identity stays separate', () => {
  const f = fixture(), p = payload(f);
  const prior: DomainRecord = {...nativeRecord(p.native_namespace), preapproved_extra: {scope: 'global'}};
  p.native_namespace = prior; f.configure(p);
  const t = f.request(), intent = nativeRecord(t.after.operations[t.operationId]!.intent);
  expect(intent.native_namespace).toEqual(prior);
  expect(t.after.consumers[t.consumerId]!.native_namespace).toEqual(prior);
  expect(intent).toMatchObject({integration_policy_id: f.ids.integrationPolicy,
    integration_policy_digest: config(f).payload_digest, native_actor_ref: 'native-provision:' + f.instance,
    credential_version_ref: f.ids.provisioningCredential, native_contract_digest: prior.contract_digest,
    native_instance: f.instance, native_epoch: f.epoch, environment: f.environment, initial_balance: '0'});
  expect(nativeRecord(intent.native_namespace).actor_scope_ref).toBe(f.namespace.actor_scope_ref);
  expect(nativeRecord(intent.native_namespace).credential_version_ref).toBe(f.namespace.credential_version_ref);
  expect(intent.native_actor_ref).not.toBe(nativeRecord(intent.native_namespace).actor_scope_ref);
  expect(f.unit(t).changes.some(c => c.table === 'native_operations')).toBe(true);
});

test('real approved claim preserves frozen intent and replays authoritatively with no generated IDs', async () => {
  const f = fixture(), t = f.request(), frozen = structuredClone(f.state.operations[t.operationId]!.intent);
  f.advance(); const claimed = f.claim(t.operationId);
  expect(claimed.generatedIds).toEqual([]);
  expect(claimed.after.operations[t.operationId]).toMatchObject({status: 'running', remote_effect: 'may_have_sent',
    effect_state: 'unknown', send_fence: '1', first_send_at: claimed.at, intent: frozen});
  await f.replay(claimed, 'native_claim');
  unchanged(f.state, () => claimApprovedNativeDispatch(f.state, f.deps, t.operationId), /NATIVE_OPERATION_ALREADY_SENT/);
});

test('same-epoch newly approved artifact contract cannot replace the request frozen namespace at claim', () => {
  const f = fixture(), t = f.request(), p = payload(f), ns = nativeRecord(p.native_namespace), identity = nativeRecord(p.provisioning_identity);
  ns.contract_digest = normalizedDigest('other-reviewed-artifact'); identity.contract_digest = ns.contract_digest;
  f.configure(p);
  expect(nativeRecord(p.native_namespace).epoch).toBe(f.epoch);
  unchanged(f.state, () => f.claim(t.operationId), /NATIVE_NAMESPACE_CHANGED|EVIDENCE_DIGEST_MISMATCH/);
  expect(f.state.operations[t.operationId]!.remote_effect).toBe('not_sent');
});

test('absent provisioning identity, wrong process actor, non-UUID credential and incomplete namespace reject before mutation', () => {
  for (const mode of ['absent', 'actor', 'credential', 'contract', 'created_at'] as const) {
    const f = fixture(), p = payload(f);
    if (mode === 'absent') delete p.provisioning_identity;
    if (mode === 'actor') nativeRecord(p.provisioning_identity).actor_scope_ref = 'user:12';
    if (mode === 'credential') nativeRecord(p.provisioning_identity).credential_version_ref = 'hardcoded-credential';
    if (mode === 'contract') delete nativeRecord(p.native_namespace).contract_digest;
    if (mode === 'created_at') delete nativeRecord(p.native_namespace).created_at;
    f.configure(p);
    unchanged(f.state, () => f.request());
  }
});

test('revoked actual activation approval and missing config creator reject request or claim without changing send state', () => {
  for (const mode of ['revoked_request', 'revoked_claim', 'missing_creator'] as const) {
    const f = fixture(), requested = mode === 'revoked_claim' ? f.request() : undefined;
    if (mode === 'missing_creator') delete config(f).created_by;
    else f.state.approvals[f.integrationApproval]!.revoked_at = f.now();
    unchanged(f.state, () => requested ? f.claim(requested.operationId) : f.request());
  }
});

test('native group and delegation facts both require original kind, exact policy scope and native HTTP authority', () => {
  for (const mode of ['only_groups', 'only_delegation', 'double_groups', 'approval_instead', 'human', 'wrong_scope'] as const) {
    const f = fixture(), refs = config(f).evidence_refs as string[];
    if (mode === 'only_groups') config(f).evidence_refs = [refs[0]!];
    if (mode === 'only_delegation') config(f).evidence_refs = [refs[1]!];
    if (mode === 'double_groups') config(f).evidence_refs = [refs[0]!, refs[0]!];
    if (mode === 'approval_instead') config(f).evidence_refs = [...f.state.approvals[f.integrationApproval]!.evidence_refs as string[]];
    if (mode === 'human') f.state.evidenceRecords[refs[1]!]!.verification_method = 'human_attestation';
    if (mode === 'wrong_scope') f.state.evidenceRecords[refs[1]!]!.subject_id = randomUUID();
    unchanged(f.state, () => f.request());
  }
});

test('duplicate approved groups, quarantine profile and browser-chosen native fields cannot produce a provisioning task', () => {
  const duplicate = fixture(), p = payload(duplicate); nativeRecord(p.groups).market = nativeRecord(p.groups).official!;
  duplicate.configure(p); unchanged(duplicate.state, () => duplicate.request(), /GROUP_POLICY_INVALID/);
  const quarantine = fixture();
  unchanged(quarantine.state, () => quarantine.request(quarantine.input({accessProfileId: quarantine.ids.quarantineProfile})), /ACCESS_PROFILE_UNAPPROVED/);
  for (const extra of [{native_user_id: '999'}, {native_actor_ref: 'admin'}, {initial_balance: '99'},
    {allowed_group_ids: ['301']}, {role: 'admin'}]) {
    const f = fixture(), input = {...f.input(), ...extra} as ConsumerProvisioningInput;
    unchanged(f.state, () => requestConsumerProvisioning(f.state, f.ids.user, input, f.deps));
  }
});

test('same user request reuses the original consumer and queued task before and after verified completion', () => {
  const f = fixture(), t = f.request(), first = structuredClone(f.state), replay = f.request();
  expect(replay.consumerId).toBe(t.consumerId); expect(replay.operationId).toBe(t.operationId);
  expect(replay.generatedIds).toEqual([]); expect(f.state).toEqual(first);
  f.claim(t.operationId); f.advance(); const applied = f.apply(t.operationId), ready = structuredClone(f.state);
  const again = f.request(); expect(again.consumerId).toBe(t.consumerId); expect(again.generatedIds).toEqual([]);
  expect(f.state).toEqual(ready); expect(applied.after.consumers[t.consumerId]!.status).toBe('ready');
  expect(Object.keys(f.state.operations)).toHaveLength(1); expect(Object.keys(f.state.outbox)).toHaveLength(1);
});

test('independent signed original readback completes actual producer and claim, maps native user, and replays full normalized unit', async () => {
  const f = fixture(), {requested} = sent(f); f.advance();
  const original = f.readback(requested.operationId), applied = f.apply(requested.operationId, original), unit = f.unit(applied);
  expect(f.originals.get(original.evidence.id)?.signature).toBe(original.signature);
  expect(f.rows.get(original.evidence.id)).not.toBe(f.state.evidenceRecords[original.evidence.id]);
  expect(row(unit, 'consumer_accounts', requested.consumerId)).toMatchObject({status: 'ready'});
  expect(row(unit, 'gateway_mappings')).toMatchObject({object_type: 'user', external_id: '123', consumer_id: requested.consumerId, active: true});
  expect(row(unit, 'native_operations', requested.operationId)).toMatchObject({state: 'applied', remote_effect: 'verified', result_evidence_ref: original.evidence.id});
  expect(row(unit, 'outbox_events')).toMatchObject({state: 'done'});
  expect(applied.after.evidenceRecords[original.evidence.id]!.source_raw_digest).toBe(original.evidence.rawDigest);
  for (const id of unit.evidenceIds) {expect(id).toMatch(uuid); expect(f.rows.has(id)).toBe(true); expect(f.originals.has(id)).toBe(true);}
  expect(f.state.journals).toEqual({}); await f.replay(applied, 'native_provision');
});

test('real hold persists conservative unknown/manual-hold, no native mapping or new case, and authoritative native_hold replay', async () => {
  const f = fixture(), {requested} = sent(f); f.advance(); const held = f.hold(requested.operationId), unit = f.unit(held);
  expect(held.generatedIds).toEqual([]);
  expect(held.after.operations[requested.operationId]).toMatchObject({status: 'result_unknown', manual_hold: true,
    effect_state: 'unknown', remote_effect: 'may_have_sent', send_fence: '1', error: {code: 'ORIGINAL_RESULT_UNKNOWN'}});
  expect(held.after.consumers[requested.consumerId]!.status).toBe('provisioning');
  expect(row(unit, 'native_operations', requested.operationId)).toMatchObject({state: 'result_unknown',
    processing_disposition: 'manual_hold', remote_effect: 'may_have_sent', result_evidence_ref: null});
  expect(unit.changes.some(c => c.table === 'gateway_mappings')).toBe(false);
  for (const collection of ['reconciliationCases', 'recoveryCases', 'risks', 'incidents'] as const)
    expect(held.after[collection]).toEqual(held.before[collection]);
  await f.replay(held, 'native_hold');
});

test('wrong send fence and invalid hold body reject atomically and held operations never resend', () => {
  const f = fixture(), {requested} = sent(f);
  unchanged(f.state, () => f.hold(requested.operationId, '2'), /PROVISION_HOLD_ORIGINAL_REQUIRED/);
  unchanged(f.state, () => f.hold(requested.operationId, '1', 'not-a-code'), /PROVISION_HOLD_INVALID/);
  const extra = {sendFence: '1', reasonCode: 'ORIGINAL_RESULT_UNKNOWN', success: true};
  unchanged(f.state, () => holdNativeProvisioning(f.state, f.deps, requested.operationId, extra), /PROVISION_HOLD_INVALID/);
  f.hold(requested.operationId);
  unchanged(f.state, () => f.claim(requested.operationId), /NATIVE_OPERATION_ALREADY_SENT/);
});

test('a held real operation becomes ready only after the exact independent zero-balance readback', async () => {
  const f = fixture(), {requested} = sent(f); f.hold(requested.operationId); f.advance();
  const applied = f.apply(requested.operationId); await f.replay(applied, 'native_provision');
  expect(applied.after.operations[requested.operationId]).toMatchObject({status: 'succeeded', remote_effect: 'verified',
    manual_hold: false, native_evidence_ref: applied.evidenceId, send_fence: '1'});
  expect(applied.after.consumers[requested.consumerId]).toMatchObject({status: 'ready', native_user_id: '123',
    native_password_ref: 'native-password:' + requested.consumerId});
});

test('readback rejects other operation, namespace, target, consumer, user, balance, alias, role and duplicate or quarantine groups', () => {
  const f = fixture(), {requested} = sent(f), valid = f.readback(requested.operationId);
  const badPayloads: DomainRecord[] = [{operation_id: randomUUID()}, {consumer_id: randomUUID()}, {user_id: randomUUID()},
    {balance: '0.01'}, {alias: 'ag_other@accounts.anygrok.invalid'}, {role: 'admin'},
    {allowed_group_ids: ['101', '101']}, {allowed_group_ids: ['301']}];
  for (const overrides of badPayloads) {
    const source = f.readback(requested.operationId, overrides); f.register(source);
    unchanged(f.state, () => applyProvisioningReceipt(f.state, requested.operationId, f.receiptInput(requested.operationId, source), f.deps));
  }
  f.register(valid);
  unchanged(f.state, () => applyProvisioningReceipt(f.state, requested.operationId,
    {...f.receiptInput(requested.operationId, valid), epoch: '2'}, f.deps), /PROVISIONING_SCOPE_MISMATCH/);
  const wrongTarget = f.signSource('native_user_provision', requested.consumerId, normalizedDigest('another-intent'), valid.evidence.payload);
  f.register(wrongTarget);
  unchanged(f.state, () => applyProvisioningReceipt(f.state, requested.operationId,
    f.receiptInput(requested.operationId, wrongTarget), f.deps), /EVIDENCE_DIGEST_MISMATCH/);
});

test('authoritative completion requires a live independent original and rejects missing, revoked or changed original readback', async () => {
  const f = fixture(), {requested} = sent(f); f.advance(); const applied = f.apply(requested.operationId);
  const a = f.replaySetup(applied, 'native_provision'), original = f.rows.get(applied.evidenceId!)!;
  for (const mode of ['missing', 'revoked', 'changed', 'human'] as const) {
    if (mode === 'missing') f.rows.delete(original.id);
    else f.rows.set(original.id, {...structuredClone(original), ...(mode === 'revoked' ? {revokedAt: f.now()}
      : mode === 'human' ? {method: 'human_attestation' as const}
        : {payload: {...original.payload, native_user_id: '999'}})});
    await expect(replayAuthoritativeProposal(a.options, a.unit)).rejects.toThrow();
    f.rows.set(original.id, structuredClone(original));
  }
  await f.replay(applied, 'native_provision');
});

test('claim replay validates independent native policy originals even when aggregate evidence rows are already present', async () => {
  const f = fixture(), t = f.request(); const claimed = f.claim(t.operationId), a = f.replaySetup(claimed, 'native_claim');
  const refs = config(f).evidence_refs as string[], original = f.rows.get(refs[1]!)!;
  f.rows.delete(original.id); await expect(replayAuthoritativeProposal(a.options, a.unit)).rejects.toThrow();
  f.rows.set(original.id, {...original, payload: {...original.payload, role: 'admin'},
    payloadDigest: normalizedDigest({...original.payload, role: 'admin'})});
  await expect(replayAuthoritativeProposal(a.options, a.unit)).rejects.toThrow();
  f.rows.set(original.id, original); await f.replay(claimed, 'native_claim');
});

test('completion replay requires the frozen original password reference and exact original send fence', async () => {
  const f = fixture(), {requested} = sent(f); f.advance(); const applied = f.apply(requested.operationId), a = f.replaySetup(applied, 'native_provision');
  const pristine = structuredClone(a.getProposal());
  for (const bad of [{password_secret_ref: 'native-password:another'}, {send_fence: '9'}]) {
    const changed = structuredClone(pristine); Object.assign(proposalBody(changed), bad); a.setProposal(changed);
    await expect(replayAuthoritativeProposal(a.options, a.unit)).rejects.toThrow(/ORIGINAL_PROVISION_PLAN_PROOF/);
  }
  a.setProposal(pristine);
  const originalBefore = a.options.readSnapshot;
  a.options.readSnapshot = async () => {const snapshot = await originalBefore(); delete snapshot.state.idempotency['native-plan/' + requested.operationId]; return snapshot;};
  await expect(replayAuthoritativeProposal(a.options, a.unit)).rejects.toThrow(/ORIGINAL_PROVISION_PLAN_PROOF/);
});

test('native_hold replay rejects extra success body, stale send fence and unexpected generated IDs', async () => {
  const f = fixture(), {requested} = sent(f), held = f.hold(requested.operationId), a = f.replaySetup(held, 'native_hold');
  const pristine = structuredClone(a.getProposal());
  for (const bad of [{success: true}, {send_fence: '2'}, {reason_code: 'invalid-code'}]) {
    const changed = structuredClone(pristine); Object.assign(proposalBody(changed), bad); a.setProposal(changed);
    await expect(replayAuthoritativeProposal(a.options, a.unit)).rejects.toThrow();
  }
  a.setProposal({...pristine, generatedIds: [randomUUID()]});
  await expect(replayAuthoritativeProposal(a.options, a.unit)).rejects.toThrow();
  a.setProposal(pristine); await f.replay(held, 'native_hold');
});

test('caller-authored ready or verified outcome cannot replace a real held transition during authoritative replay', async () => {
  const f = fixture(), {requested} = sent(f), held = f.hold(requested.operationId), forged = structuredClone(held);
  forged.after.consumers[requested.consumerId]!.status = 'ready';
  forged.after.operations[requested.operationId]!.remote_effect = 'verified';
  forged.after.operations[requested.operationId]!.status = 'succeeded';
  const a = f.replaySetup(forged, 'native_hold');
  await expect(replayAuthoritativeProposal(a.options, a.unit)).rejects.toThrow(/AUTHORITATIVE_REPLAY_CONTENT_MISMATCH/);
});

test('authenticated public request replays actual producer with captured UUID sequence and full normalization', async () => {
  const f = fixture(), t = f.engineRequest();
  expect(t.consumerId).toMatch(uuid); expect(t.operationId).toMatch(uuid); expect(t.generatedIds.length).toBeGreaterThanOrEqual(3);
  const replay = await f.replay(t, 'engine');
  expect(replay.after.consumers[t.consumerId]).toMatchObject({status: 'provisioning', user_id: f.ids.user});
  expect(replay.unit.changes.some(c => c.table === 'gateway_mappings')).toBe(false);
});
