import {randomUUID} from 'node:crypto';
import {expect, test} from 'vitest';
import {applyNativeKeyReadback, claimNativeKeyOperation, type PlatformState} from '@anygrok/domain';
import {createNormalizedStoreUnit} from '../src/normalized-plan.js';
import type {NormalizedChange, NormalizedRows, NormalizedTable} from '../src/normalized-schema.js';
import type {NormalizedUnit} from '../src/normalized-unit.js';
import {normalizedDigest} from '../src/normalized-validation.js';
import {stableUuid} from '../src/relational.js';
import {
  nativeKeyNormalizedFixture as fixture, nativeRecord,
  type NativeKeyProducerTransition,
} from './fixtures/native-key-normalized-fixture.js';

function change<T extends NormalizedTable>(unit: NormalizedUnit, table: T, id: string): NormalizedChange & {row: NormalizedRows[T]} {
  const found = unit.changes.find(c => c.table === table && 'id' in c.row && c.row.id === id);
  expect(found, table + '/' + id + ' must be produced from the actual transition').toBeDefined();
  return found as NormalizedChange & {row: NormalizedRows[T]};
}
const snapshotId = (opid: string) => stableUuid('native-key-policy-snapshot/v1', opid);
const options = (t: NativeKeyProducerTransition) => ({environment: 'synthetic', expectedRevision: '0',
  issuedAt: t.at, expiresAt: new Date(Date.parse(t.at) + 30000).toISOString()});
function expectNoNativeSideEffects(state: PlatformState) {
  expect(state.outbox).toEqual({}); expect(state.journals).toEqual({}); expect(state.paymentReceipts).toEqual({});
}

test('actual create claim persists an unbound key with numeric nulls, never placeholders or wanted-group-as-observed', () => {
  const f = fixture(), pending = f.claim(), unit = f.unit(pending);
  expect(pending.after.keys[f.ids.key]!.native_id).toBeUndefined();
  expect(pending.after.keys[f.ids.key]!.native_group_ref).toBeUndefined();
  expect(nativeRecord(pending.after.operations[pending.operationId]!.intent).expected_group).toBe('101');
  expect(change(unit, 'api_key_refs', f.ids.key).row).toMatchObject({
    consumer_id: f.ids.consumer, external_key_id: null, prefix: null, native_group_ref: null,
    state: 'creating', operation_id: pending.operationId, revision: '1', policy_id: snapshotId(pending.operationId),
    policy_evidence_ref: f.ids.nativePolicy, binding_evidence_ref: null, secret_ref_id: null, revoked_at: null,
  });
  expectNoNativeSideEffects(f.state);
});

test('actual claim preserves complete native intent namespace and delegated actor, credential and fixed command identity', () => {
  const f = fixture(), t = f.claim(), unit = f.unit(t), op = t.after.operations[t.operationId]!, intent = nativeRecord(op.intent);
  expect(intent.native_namespace).toEqual(f.nativeNamespace);
  expect(change(unit, 'native_operations', t.operationId).row).toMatchObject({
    kind: 'create_key', actor_scope_ref: 'user:12', credential_version_ref: f.ids.credentialVersion,
    native_idempotency_key: 'native-control:' + t.operationId, route_contract_ref: f.policy.writeIdentity.contractDigest,
    payload_redacted: intent, payload_digest: normalizedDigest(intent).slice(7),
    state: 'submitting', remote_effect: 'may_have_sent', result_evidence_ref: null,
    first_send_at: t.at, replay_deadline: null,
  });
  expect(change(unit, 'native_operations', t.operationId).sourceEvidenceIds).toEqual([f.ids.nativePolicy]);
});

test('claim derives an immutable per-operation policy snapshot without inventing an access-profile configuration approval', () => {
  const f = fixture(), t = f.claim(), unit = f.unit(t), intent = nativeRecord(t.after.operations[t.operationId]!.intent);
  expect(f.state.configs[f.ids.officialProfile]).toBeUndefined();
  const policy = change(unit, 'policy_versions', snapshotId(t.operationId));
  const payload = {key_ref_id: f.ids.key, operation_id: t.operationId, key_revision: intent.key_revision,
    expected_policy: intent.expected_policy, expected_group: intent.expected_group,
    policy_evidence_id: f.ids.nativePolicy, policy_digest: intent.native_key_policy_digest};
  expect(policy.row).toEqual({id: snapshotId(t.operationId), kind: 'native_key_policy_snapshot',
    scope_key: 'native-key/' + f.ids.key, version: Number(intent.key_revision), status: 'draft', payload,
    payload_digest: normalizedDigest(payload).slice(7), approved_by: null, approved_at: null,
    valid_from: t.at, valid_to: null});
  expect(policy.sourceEvidenceIds).toEqual([f.ids.nativePolicy]);
});

test('actual hold after unknown create still persists unbound null identity and manual-hold operation', () => {
  const f = fixture(), pending = f.claim(); f.advance(); const held = f.hold(pending.operationId), unit = f.unit(held);
  expect(change(unit, 'api_key_refs', f.ids.key).row).toMatchObject({state: 'result_unknown',
    external_key_id: null, prefix: null, native_group_ref: null, binding_evidence_ref: null,
    operation_id: pending.operationId, revision: '2', policy_id: snapshotId(pending.operationId)});
  expect(change(unit, 'native_operations', pending.operationId).row).toMatchObject({state: 'result_unknown',
    processing_disposition: 'manual_hold', remote_effect: 'may_have_sent', result_evidence_ref: null});
  expectNoNativeSideEffects(f.state);
});

test('independently signed complete readback performs NULL to 88 binding with exact registry references', () => {
  const f = fixture(), pending = f.claim(), pendingUnit = f.unit(pending); f.advance();
  const applied = f.apply(pending.operationId), unit = f.unit(applied), row = change(unit, 'api_key_refs', f.ids.key);
  expect(row.row).toMatchObject({id: f.ids.key, external_key_id: '88', prefix: 'synthetic-prefix-88', native_group_ref: '101',
    state: 'active', revision: '2', policy_id: snapshotId(pending.operationId), operation_id: pending.operationId,
    policy_evidence_ref: f.ids.nativePolicy, binding_evidence_ref: applied.evidenceId, secret_ref_id: null});
  expect(row.row.mapping_id).toBe(change(pendingUnit, 'api_key_refs', f.ids.key).row.mapping_id);
  expect(row.sourceEvidenceIds).toEqual([f.ids.nativePolicy, applied.evidenceId]);
  expect(change(unit, 'native_operations', applied.operationId).row).toMatchObject({state: 'applied',
    remote_effect: 'verified', result_evidence_ref: applied.evidenceId});
  expect(f.state.keys[f.ids.key]!.secret_delivery_available).toBe(false);
  expectNoNativeSideEffects(f.state);
});

test('fixture approvals have distinct actual reviewers, approved timestamps and UUID original receipts for every unit source ID', () => {
  const f = fixture(), {pending, bound} = f.createBound(), units = [f.unit(pending), f.unit(bound)];
  const approval = f.state.approvals[f.currencyApproval]!;
  expect(approval).toMatchObject({requested_by: f.ids.preparer, approved_by: [f.ids.reviewer], status: 'approved',
    decided_at: f.policy.writeIdentity.approvedAt, target_digest: f.state.financialPolicies[f.ids.currencyPolicy]!.payload_digest});
  expect(approval.requested_by).not.toBe(f.ids.reviewer);
  expect(approval.evidence_refs).toHaveLength(1);
  for (const unit of units) for (const id of unit.evidenceIds) {
    expect(id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i);
    const source = f.rows.get(id)!, record = f.state.evidenceRecords[id]!;
    expect(source, 'separate original source registry').toBeDefined();
    expect(record).toMatchObject({evidence_id: id, source_ref: source.sourceRef, payload_digest: source.payloadDigest,
      target_digest: source.targetDigest, verification_method: source.method, issuer_id: source.issuer,
      source_raw_digest: source.rawDigest, simulation: false, revoked_at: null});
    expect(record.receipt_digest).toBe(normalizedDigest(f.originals.get(id)!.originalReceipt));
  }
  const currency = change(units[0]!, 'policy_versions', f.ids.currencyPolicy);
  expect(currency.row).toMatchObject({approved_by: f.ids.reviewer, approved_at: f.policy.writeIdentity.approvedAt});
  expect(currency.sourceEvidenceIds).toEqual(approval.evidence_refs);
});

test('update claim appends a new immutable policy history row and does not rewrite the bound key prematurely', () => {
  const f = fixture(), {pending, bound} = f.createBound(), createUnit = f.unit(pending), boundUnit = f.unit(bound);
  const old = structuredClone(change(createUnit, 'policy_versions', snapshotId(pending.operationId)).row);
  const keyBefore = structuredClone(f.state.keys[f.ids.key]); f.advance();
  const update = f.claim(f.request('updateKey')), unit = f.unit(update);
  expect(update.after.keys[f.ids.key]).toEqual(keyBefore);
  expect(unit.changes.filter(c => c.table === 'api_key_refs')).toEqual([]);
  expect(change(unit, 'native_operations', update.operationId).row.kind).toBe('update_key');
  const next = change(unit, 'policy_versions', snapshotId(update.operationId));
  expect(next.row).toMatchObject({kind: 'native_key_policy_snapshot', scope_key: old.scope_key, version: 2,
    payload: {expected_group: '201', expected_policy: f.requestedPolicy('market')}});
  expect(next.row.id).not.toBe(old.id);
  const persisted = new Map<string, unknown>();
  for (const u of [createUnit, boundUnit, unit]) for (const c of u.changes.filter(c => c.table === 'policy_versions')) {
    if (persisted.has(c.row.id)) expect(c.row).toEqual(persisted.get(c.row.id));
    persisted.set(c.row.id, structuredClone(c.row));
  }
  expect(persisted.get(old.id)).toEqual(old);
  expect(persisted.has(next.row.id)).toBe(true);
});

test('unknown update retains old observed group, old applied policy and binding evidence despite a desired new group', () => {
  const f = fixture(), {pending, bound} = f.createBound(); f.advance(); const update = f.claim(f.request('updateKey'));
  f.advance(); const held = f.hold(update.operationId), unit = f.unit(held);
  expect(nativeRecord(held.after.operations[update.operationId]!.intent).expected_group).toBe('201');
  expect(change(unit, 'api_key_refs', f.ids.key).row).toMatchObject({external_key_id: '88', native_group_ref: '101',
    state: 'result_unknown', policy_id: snapshotId(pending.operationId), binding_evidence_ref: bound.evidenceId,
    policy_evidence_ref: f.ids.nativePolicy, operation_id: update.operationId, revision: '3'});
  expect(held.after.keys[f.ids.key]!.operation_id).toBe(pending.operationId);
});

test('only full update proof changes applied policy ID and observed group while preserving native ID and mapping', () => {
  const f = fixture(), {pending, bound} = f.createBound(), boundRow = change(f.unit(bound), 'api_key_refs', f.ids.key).row;
  const originalOp = structuredClone(f.state.operations[pending.operationId]); f.advance();
  const update = f.claim(f.request('updateKey')); f.advance(); const applied = f.apply(update.operationId), unit = f.unit(applied);
  expect(change(unit, 'api_key_refs', f.ids.key).row).toMatchObject({external_key_id: '88', mapping_id: boundRow.mapping_id,
    native_group_ref: '201', policy_id: snapshotId(update.operationId), operation_id: update.operationId,
    binding_evidence_ref: applied.evidenceId, policy_evidence_ref: f.ids.nativePolicy, state: 'active', revision: '3'});
  expect(f.state.operations[pending.operationId]).toEqual(originalOp);
});

test('revoke keeps immutable original operations and becomes final only with independent inactive full readback', () => {
  const f = fixture(), {pending} = f.createBound(); f.advance(); const update = f.claim(f.request('updateKey'));
  f.advance(); f.apply(update.operationId);
  const originals = [pending.operationId, update.operationId].map(id => structuredClone(f.state.operations[id]));
  f.advance(); const revoke = f.claim(f.request('revokeKey')), claimUnit = f.unit(revoke);
  expect(change(claimUnit, 'native_operations', revoke.operationId).row).toMatchObject({kind: 'revoke_key', remote_effect: 'may_have_sent'});
  expect(claimUnit.changes.filter(c => c.table === 'api_key_refs')).toEqual([]);
  f.advance(); const final = f.apply(revoke.operationId), unit = f.unit(final);
  expect(change(unit, 'api_key_refs', f.ids.key).row).toMatchObject({external_key_id: '88', native_group_ref: '201',
    state: 'revoked', revoked_at: final.at, policy_id: snapshotId(revoke.operationId), operation_id: revoke.operationId,
    binding_evidence_ref: final.evidenceId, revision: '4'});
  expect(change(unit, 'native_operations', revoke.operationId).row).toMatchObject({kind: 'revoke_key', state: 'applied', remote_effect: 'verified'});
  expect([f.state.operations[pending.operationId], f.state.operations[update.operationId]]).toEqual(originals);
  expect(f.state.keys[f.ids.key]!.secret_delivery_available).toBe(false);
});

test('mapping-only original source may bind 88 but remains result_unknown until a later full readback', () => {
  const f = fixture(), pending = f.claim(); f.advance();
  const mapping = f.apply(pending.operationId, f.readback(pending.operationId, {}, 'native_key_mapping')), unit = f.unit(mapping);
  expect(change(unit, 'api_key_refs', f.ids.key).row).toMatchObject({external_key_id: '88', native_group_ref: '101',
    state: 'result_unknown', binding_evidence_ref: mapping.evidenceId});
  expect(change(unit, 'native_operations', pending.operationId).row).toMatchObject({state: 'result_unknown', remote_effect: 'may_have_sent'});
  f.advance(); const full = f.apply(pending.operationId);
  expect(change(f.unit(full), 'api_key_refs', f.ids.key).row).toMatchObject({state: 'active', binding_evidence_ref: full.evidenceId});
});

test('mapper rejects a fabricated native ID on an otherwise genuine pending producer state without manufacturing a binding source', () => {
  const f = fixture(), t = f.claim(), idsBefore = [...f.rows.keys()];
  t.after.keys[f.ids.key]!.native_id = 'key-pending-placeholder';
  const corrupt = structuredClone(t.after);
  expect(() => f.unit(t)).toThrow();
  expect(t.after).toEqual(corrupt); expect([...f.rows.keys()]).toEqual(idsBefore);
});

test('mapper rejects same-key native identity replacement even when the real update readback operation succeeded', () => {
  const f = fixture(); f.createBound(); f.advance(); const update = f.claim(f.request('updateKey'));
  f.advance(); const applied = f.apply(update.operationId);
  expect(applied.before.keys[f.ids.key]!.native_id).toBe('88');
  applied.after.keys[f.ids.key]!.native_id = '89';
  const idsBefore = [...f.rows.keys()], corrupt = structuredClone(applied.after);
  expect(() => f.unit(applied)).toThrow(/immutable-native-id/);
  expect(applied.after).toEqual(corrupt); expect([...f.rows.keys()]).toEqual(idsBefore);
});

test('mapper rejects changed consumer ownership rather than silently generating a new key/consumer mapping', () => {
  const f = fixture(), foreignUser = randomUUID(), foreignConsumer = randomUUID();
  f.state.users[foreignUser] = {...f.state.users[f.ids.user]!, id: foreignUser, userId: foreignUser,
    subject: 'synthetic/foreign', consumerId: foreignConsumer};
  f.state.consumers[foreignConsumer] = {...structuredClone(f.state.consumers[f.ids.consumer]!),
    consumer_id: foreignConsumer, user_id: foreignUser, native_user_id: '13'};
  const {bound} = f.createBound();
  bound.after.keys[f.ids.key]!.consumer_id = foreignConsumer;
  const idsBefore = [...f.rows.keys()], corrupt = structuredClone(bound.after);
  expect(() => f.unit(bound)).toThrow();
  expect(bound.after).toEqual(corrupt); expect([...f.rows.keys()]).toEqual(idsBefore);
});

test('mapper rejects changed original native-user mapping even if a replacement mapping could otherwise be derived', () => {
  const f = fixture(), {bound} = f.createBound();
  bound.after.consumers[f.ids.consumer]!.native_user_id = '13';
  const corrupt = structuredClone(bound.after), idsBefore = [...f.rows.keys()];
  expect(() => createNormalizedStoreUnit(bound.before, bound.after, options(bound))).toThrow();
  expect(bound.after).toEqual(corrupt); expect([...f.rows.keys()]).toEqual(idsBefore);
});

test('unsupported budget, unknown profile and unsupported expiry policy fail real claim atomically before native state exists', () => {
  for (const patch of [{budget: '10'}, {access_profile_id: randomUUID()}, {expires_at: 'not-an-instant'}]) {
    const f = fixture(), req = f.request('createKey', {name: 'Rejected', policy: {...f.requestedPolicy(), ...patch}});
    const before = structuredClone(f.state), idsBefore = [...f.rows.keys()];
    expect(() => claimNativeKeyOperation(f.state, f.deps, f.actor, req)).toThrow();
    expect(f.state).toEqual(before); expect([...f.rows.keys()]).toEqual(idsBefore);
    expect(f.state.keys).toEqual({}); expect(f.state.operations).toEqual({});
  }
});

test('fixture authority verifies the entire signed original receipt and never trusts network-style verified flags', () => {
  const f = fixture(), pending = f.claim(); f.advance(); const source = f.readback(pending.operationId);
  const before = structuredClone(f.state), idsBefore = [...f.rows.keys()];
  const forged = structuredClone(source); forged.evidence.payload.native_key_id = '89';
  forged.evidence.payloadDigest = normalizedDigest(forged.evidence.payload);
  expect(() => f.register(forged)).toThrow('EVIDENCE_VERIFICATION_FAILED');
  const unsigned = structuredClone(source); unsigned.signature = '0'.repeat(64);
  expect(() => f.register(unsigned)).toThrow('EVIDENCE_VERIFICATION_FAILED');
  expect(f.state).toEqual(before); expect([...f.rows.keys()]).toEqual(idsBefore);
});

test('independent but mismatched original consumer, wanted group or incomplete coverage cannot apply or fabricate a binding', () => {
  for (const patch of [{consumer_id: randomUUID()}, {group_id: '201'}, {coverage: 'partial'}]) {
    const f = fixture(), pending = f.claim(); f.advance(); const source = f.readback(pending.operationId, patch);
    f.register(source); const before = structuredClone(f.state);
    expect(() => applyNativeKeyReadback(f.state, f.deps, pending.operationId, source.evidence.id)).toThrow();
    expect(f.state).toEqual(before); expect(f.state.keys[f.ids.key]!.native_id).toBeUndefined();
    expect(f.state.keys[f.ids.key]!.native_group_ref).toBeUndefined();
    expectNoNativeSideEffects(f.state);
  }
});

test('an independently approved new Key contract cannot be used under an unchanged consumer generation',()=>{const f=fixture(),request=f.request(),identity={...request.writeIdentity,contractDigest:normalizedDigest('new-contract-same-generation')},snapshot={write_identity:identity,groups:request.groups,access_profiles:request.accessProfiles,key_fields:[...(request.keyFields??[])]};const source=f.signSource('native_key_policy',f.instance,normalizedDigest(snapshot),snapshot);f.register(source);const next={...request,writeIdentity:identity,evidenceRef:source.evidence.id};const before=structuredClone(f.state);expect(()=>f.claim(next)).toThrow('NATIVE_MAPPING_CONTRACT_CHANGED');expect(f.state).toEqual(before);expect(f.state.keys[f.ids.key]).toBeUndefined();});
test('normalization rejects a changed consumer contract instead of deferring that mismatch to SQL',()=>{const f=fixture(),pending=f.claim();nativeRecord(pending.after.consumers[f.ids.consumer]!.native_namespace).contract_digest=normalizedDigest('consumer-contract-drift');const before=structuredClone(pending.after);expect(()=>f.unit(pending)).toThrow(/native-contract-generation-mismatch/);expect(pending.after).toEqual(before);});
