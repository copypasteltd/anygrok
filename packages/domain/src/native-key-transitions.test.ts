import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Actor, DomainRecord, EngineInput } from './types.js';
import { createInitialState } from './state.js';
import { commandDigest } from './context.js';
import { registerEvidence, type EvidenceMethod } from './evidence-registry.js';
import { digest, object } from './utils.js';
import { applyNativeKeyReadback, claimNativeKeyOperation, holdNativeKeyOperation, recordNativeKeyMapping, type NativeKeyClaimInput, type NativeKeyOperationId, type NativeKeyPolicy } from './native-key-transitions.js';

const start = '2026-12-02T00:00:00.000Z';
const profile = '10000000-0000-4000-8000-000000000004';
const marketProfile = '10000000-0000-4000-8000-000000000005';
const uid = '10000000-0000-4000-8000-000000000001';
const cid = '10000000-0000-4000-8000-000000000002';
const sid = '10000000-0000-4000-8000-000000000003';
const actor: Actor = { userId: uid, consumerId: cid, sessionId: sid, audience: 'app', roles: ['consumer'] };
const requestedPolicy = () => ({ access_profile_id: profile, expires_at: null, budget: null, ip_allowlist: [] });
function fixture() {
    let clock = start;
    const now = () => clock, state = createInitialState({ demo: false, now: start });
    const deps = { now, environment: 'synthetic', sessionIdleTtlMs: 1800000 };
    const policy: NativeKeyPolicy = { writeIdentity: { environment: 'synthetic', instance: 'instance', epoch: 'epoch', credentialVersionRef: 'credential-version-1', contractDigest: digest('native-contract-fixture'), approvedAt: start }, evidenceRef: randomUUID(), groups: { official: '101', market: '201' }, accessProfiles: { [profile]: { group: 'official' }, [marketProfile]: { group: 'market' } }, keyFields: ['expiry', 'ip_allowlist'] };
    state.users[uid] = { id: uid, userId: uid, subject: 'synthetic', name: 'test', roles: ['consumer'], status: 'active', consumerId: cid, supplierId: null, createdAt: start, revision: '1', locale: 'en', timezone: 'UTC' };
    state.consumers[cid] = { consumer_id: cid, user_id: uid, status: 'ready', simulation: false, native_user_id: '12', native_instance: 'instance', native_epoch: 'epoch', environment: 'synthetic', official_only: false };
    state.sessions['a'.repeat(64)] = { sessionId: sid, userId: uid, audience: 'app', createdAt: start, expiresAt: '2026-12-03T00:00:00.000Z', revokedAt: null, lastSeenAt: start, simulation: false };
    state.authenticators.factor = { credential_id: 'factor', user_id: uid, audience: 'app', status: 'active', simulation: false };
    function evidence(kind: string, subject: string, target: string, payload: DomainRecord, overrides: DomainRecord = {}, method: EvidenceMethod = 'native_http_verifier', evidenceId: string = randomUUID()) {
        const environment = String(overrides.environment ?? 'synthetic'), instance = String(overrides.instance ?? 'instance'), epoch = String(overrides.epoch ?? 'epoch');
        return registerEvidence(state, { evidence_id: evidenceId, kind, subject_id: subject, target_digest: target, payload, environment, instance, epoch, issued_at: now(), expires_at: '2026-12-03T00:00:00.000Z', source_ref: 'synthetic/' + randomUUID(), ...overrides }, { now, id: randomUUID }, { authorityId: 'synthetic-independent-verifier', method, environment, instance, epoch, allowedKinds: [kind], verify: receipt => digest(receipt.payload) === digest(payload) });
    }
    const policySnapshot: DomainRecord = { write_identity: { ...policy.writeIdentity }, groups: { ...policy.groups }, access_profiles: { ...policy.accessProfiles }, key_fields: [...policy.keyFields!] };
    evidence('native_key_policy', 'instance', digest(policySnapshot), policySnapshot, {}, 'native_http_verifier', policy.evidenceRef);
    function request(action: NativeKeyOperationId = 'createKey', body: unknown = { name: 'display name', policy: requestedPolicy() }, keyId?: string, idempotencyKey: string = randomUUID()): { -readonly [K in keyof NativeKeyClaimInput]: NativeKeyClaimInput[K] } {
        const input: EngineInput = { params: keyId ? { id: keyId } : {}, query: {}, body, headers: { 'idempotency-key': idempotencyKey } };
        if (keyId) input.headers['if-match'] = '"' + String(state.keys[keyId]!.revision) + '"';
        const grant = randomUUID(); input.headers['x-step-up-id'] = grant;
        state.stepUps[grant] = { ceremony_id: grant, user_id: uid, session_id: sid, audience: 'app', credential_id: 'factor', action, target_id: keyId ?? null, intent_digest: commandDigest(action, input), expires_at: '2026-12-02T00:05:00.000Z', verified_at: now(), challenge_hash: digest('synthetic-challenge'), verified: true, consumed_at: null, simulation: false, policy_version: 'identity-v1' };
        return { ...policy, operationId: action, input, operationUuid: randomUUID(), keyRefUuid: keyId ?? randomUUID() };
    }
    function claim(req = request()) { return claimNativeKeyOperation(state, deps, actor, req); }
    function readback(opId: string, over: DomainRecord = {}, envelope: DomainRecord = {}, kind = 'native_key_readback', method: EvidenceMethod = 'native_http_verifier') {
        const op = state.operations[opId]!, plan = object(op.fixed_plan), intent = object(op.intent), keyPolicy = object(intent.expected_policy);
        const body = object(plan.body);
        const payload: DomainRecord = { operation_id: opId, consumer_id: cid, native_user_id: '12', native_key_id: plan.native_key_id ?? '88', group_id: plan.expected_group!, name: body.name && op.kind !== 'create_key' ? body.name : plan.native_name!, prefix: 'synthetic-prefix…', status: intent.expected_native_status!, expires_at: keyPolicy.expires_at!, ip_allowlist: keyPolicy.ip_allowlist!, command_digest: digest(plan), dispatch_id: opId, observed_at: now(), coverage: 'complete', source_pages: [{ page: 1, pages: 1, total: 1, response_digest: digest('raw-response-fixture') }], ...over };
        return String(evidence(kind, opId, String(op.intent_digest), payload, envelope, method).evidence_id);
    }
    function create() { const req = request(), result = claim(req), ev = readback(result.operationId); applyNativeKeyReadback(state, deps, result.operationId, ev); return { req, ...result, evidenceId: ev }; }
    return { state, deps, policy, policySnapshot, now, actor: structuredClone(actor), request, claim, evidence, readback, create, advance(time: string, refreshSession = false) { clock = time; if (refreshSession) state.sessions['a'.repeat(64)]!.lastSeenAt = time; } };
}
function rollback(f: ReturnType<typeof fixture>, run: () => unknown, message?: string) {
    const before = structuredClone(f.state);
    if (message) expect(run).toThrow(message); else expect(run).toThrow();
    expect(f.state).toEqual(before);
}

describe('pure single native Key claim / hold / independent apply', () => {
    it('claims only a fenced intent and creating local reference, then applies independent create evidence', () => {
        const f = fixture(), req = f.request(), result = f.claim(req), op = f.state.operations[result.operationId]!;
        expect(result).toEqual({ fresh: true, operationId: req.operationUuid, keyRefId: req.keyRefUuid });
        expect(op).toMatchObject({ kind: 'create_key', status: 'running', effect_state: 'unknown', remote_effect: 'may_have_sent', send_fence: '1', first_send_at: start, request_session_id: sid, native_key_policy_evidence_id: f.policy.evidenceRef, native_key_policy_digest: digest(f.policySnapshot) });
        expect(op.fixed_plan_digest).toBe(digest(op.fixed_plan).slice(7));
        expect(op.intent_digest).toBe(digest(op.intent));
        expect(f.state.keys[result.keyRefId]).toMatchObject({ state: 'creating', revision: '1', secret_delivery_available: false });
        expect(f.state.keys[result.keyRefId]!.native_id).toBeUndefined();
        expect(f.state.keys[result.keyRefId]!.native_group_ref).toBeUndefined();
        expect(f.state.stepUps[req.input.headers['x-step-up-id']!]!.consumed_at).toBe(start);
        const ev = f.readback(result.operationId);
        const final = applyNativeKeyReadback(f.state, f.deps, result.operationId, ev);
        expect(final).toMatchObject({ status: 'succeeded', effect_state: 'confirmed', remote_effect: 'verified', evidence_id: ev, native_evidence_ref: ev, manual_hold: false });
        expect(f.state.keys[result.keyRefId]).toMatchObject({ native_id: '88', native_group_id: '101', native_group_ref: '101', native_name: object(op.fixed_plan).native_name, name: 'display name', state: 'active', revision: '2', secret_delivery_available: false, native_observation_meta: { evidence_id: ev, coverage: 'complete' } });
        const snapshot = structuredClone(f.state);
        expect(applyNativeKeyReadback(f.state, f.deps, result.operationId, ev)).toEqual(final);
        expect(f.state).toEqual(snapshot);
        final.status = 'caller-mutated'; expect(f.state.operations[result.operationId]!.status).toBe('succeeded');
        expect(f.state.outbox).toEqual({}); expect(f.state.journals).toEqual({});
    });
    it('keeps mutable key policy and observation arrays detached from frozen intent and immutable evidence', () => {
        const f = fixture(), req = f.request('createKey', { name: 'x', policy: { ...requestedPolicy(), ip_allowlist: ['203.0.113.1'] } }), first = f.claim(req);
        const intentBefore = structuredClone(f.state.operations[first.operationId]!.intent);
        object(f.state.keys[first.keyRefId]!.policy).ip_allowlist = [];
        expect(f.state.operations[first.operationId]!.intent).toEqual(intentBefore);
        const ev = f.readback(first.operationId);
        applyNativeKeyReadback(f.state, f.deps, first.operationId, ev);
        const proofBefore = structuredClone(f.state.evidenceRecords[ev]);
        (f.state.keys[first.keyRefId]!.native_ip_allowlist as string[]).push('198.51.100.1');
        expect(f.state.evidenceRecords[ev]).toEqual(proofBefore);
        expect(f.state.operations[first.operationId]!.intent).toEqual(intentBefore);
    });
    it('updates and revokes with CAS and exact field readback; original immutable operation remains intact', () => {
        const f = fixture(), created = f.create(), original = structuredClone(f.state.operations[created.operationId]);
        const policy = { ...requestedPolicy(), expires_at: '2026-12-02T01:00:00.000Z', ip_allowlist: ['203.0.113.1', '2001:db8::1', '192.0.2.0/24'] };
        f.advance('2026-12-02T00:00:01.000Z');
        const update = f.claim(f.request('updateKey', { name: 'renamed', enabled: false, policy }, created.keyRefId));
        f.advance('2026-12-02T00:00:02.000Z');
        applyNativeKeyReadback(f.state, f.deps, update.operationId, f.readback(update.operationId, { ip_allowlist: [...policy.ip_allowlist].reverse() }));
        expect(f.state.keys[created.keyRefId]).toMatchObject({ state: 'disabled', name: 'renamed', revision: '3', native_expires_at: policy.expires_at, policy });
        expect(f.state.operations[created.operationId]).toEqual(original);
        f.advance('2026-12-02T00:00:03.000Z');
        const revoke = f.claim(f.request('revokeKey', { reason_code: 'customer_request' }, created.keyRefId));
        f.advance('2026-12-02T00:00:04.000Z');
        const revokeProof = f.readback(revoke.operationId);
        applyNativeKeyReadback(f.state, f.deps, revoke.operationId, revokeProof);
        expect(f.state.keys[created.keyRefId]).toMatchObject({ state: 'revoked', revision: '4', revoked_at: '2026-12-02T00:00:04.000Z', secret_delivery_available: false });
        const final = structuredClone(f.state);
        applyNativeKeyReadback(f.state, f.deps, revoke.operationId, revokeProof);
        expect(f.state).toEqual(final);
        const enable = f.request('updateKey', { enabled: true }, created.keyRefId);
        rollback(f, () => f.claim(enable), 'KEY_REVOKED');
    });
    it('permanent idempotency returns original IDs before CAS/step-up without consuming a second grant', () => {
        const f = fixture(), req = f.request(), first = f.claim(req), unused = f.request();
        const replay = { ...unused, input: { ...req.input, headers: { ...req.input.headers, 'x-step-up-id': unused.input.headers['x-step-up-id'] } } };
        expect(f.claim(replay)).toEqual({ ...first, fresh: false });
        expect(f.state.stepUps[unused.input.headers['x-step-up-id']!]!.consumed_at).toBeNull();
        expect(f.state.keys[unused.keyRefUuid]).toBeUndefined();
        const record = Object.values(f.state.idempotency)[0]!; expect(record.permanent).toBe(true);
        const before = structuredClone(f.state); expect(f.claim(req)).toEqual({ ...first, fresh: false }); expect(f.state).toEqual(before);
        const changed = { ...req, input: { ...req.input, body: { name: 'different', policy: requestedPolicy() } } };
        rollback(f, () => f.claim(changed), 'IDEMPOTENCY_CONFLICT');
    });
    it('update idem replay skips stale revision and spent grant, and repeated revoke points to original revoke', () => {
        const f = fixture(), created = f.create(), req = f.request('updateKey', { name: 'new' }, created.keyRefId), update = f.claim(req);
        applyNativeKeyReadback(f.state, f.deps, update.operationId, f.readback(update.operationId));
        expect(f.claim(req)).toEqual({ ...update, fresh: false });
        const revoked = f.claim(f.request('revokeKey', { reason_code: 'customer_request' }, created.keyRefId));
        applyNativeKeyReadback(f.state, f.deps, revoked.operationId, f.readback(revoked.operationId));
        const repeat = f.request('revokeKey', { reason_code: 'customer_request' }, created.keyRefId);
        expect(f.claim(repeat)).toEqual({ ...revoked, fresh: false });
        expect(f.state.stepUps[repeat.input.headers['x-step-up-id']!]!.consumed_at).toBeNull();
    });
    it('unknown original create blocks new intents and accepts fresh independent recovery without another claim', () => {
        const f = fixture(), req = f.request(), first = f.claim(req), frozen = structuredClone(f.state.operations[first.operationId]!.intent);
        holdNativeKeyOperation(f.state, f.deps, first.operationId, { sendFence: '1', reasonCode: 'NATIVE_RESULT_UNKNOWN' });
        expect(f.state.keys[first.keyRefId]!.state).toBe('result_unknown');
        const next = f.request(); rollback(f, () => f.claim(next), 'OPERATION_IN_PROGRESS');
        expect(f.claim(req)).toEqual({ ...first, fresh: false });
        applyNativeKeyReadback(f.state, f.deps, first.operationId, f.readback(first.operationId));
        expect(f.state.operations[first.operationId]!.intent).toEqual(frozen);
        expect(f.state.keys[first.keyRefId]).toMatchObject({ state: 'active', secret_delivery_available: false });
    });
    it('a hold cannot claim confirmed/no-effect and stale fences cannot change anything', () => {
        const f = fixture(), op = f.claim();
        rollback(f, () => holdNativeKeyOperation(f.state, f.deps, op.operationId, { sendFence: '0', reasonCode: 'NATIVE_NOT_APPLIED' }), 'STALE_SEND_FENCE');
        const held = holdNativeKeyOperation(f.state, f.deps, op.operationId, { sendFence: '1', reasonCode: 'NATIVE_NOT_APPLIED' });
        expect(held).toMatchObject({ status: 'result_unknown', effect_state: 'unknown', remote_effect: 'may_have_sent', manual_hold: true });
        applyNativeKeyReadback(f.state, f.deps, op.operationId, f.readback(op.operationId));
        rollback(f, () => holdNativeKeyOperation(f.state, f.deps, op.operationId, { sendFence: '1', reasonCode: 'NATIVE_RESULT_UNKNOWN' }), 'KEY_OPERATION_NOT_PENDING');
    });
    it('independent mapping-only evidence permits controlled revoke of wrong-policy unknown create, never activation', () => {
        const f = fixture(), first = f.claim();
        holdNativeKeyOperation(f.state, f.deps, first.operationId, { sendFence: '1', reasonCode: 'NATIVE_RESULT_UNKNOWN' });
        const proof = f.readback(first.operationId, { group_id: '201', expires_at: '2026-12-02T01:00:00.000Z' }, {}, 'native_key_mapping');
        const original = recordNativeKeyMapping(f.state, f.deps, first.operationId, proof);
        expect(original).toMatchObject({ status: 'result_unknown', effect_state: 'unknown', remote_effect: 'may_have_sent', native_key_mapping_evidence_id: proof });
        expect(f.state.keys[first.keyRefId]).toMatchObject({ native_id: '88', native_group_ref: '201', state: 'result_unknown', secret_delivery_available: false });
        const wrongReadback = f.readback(first.operationId, { group_id: '201', expires_at: '2026-12-02T01:00:00.000Z' });
        rollback(f, () => applyNativeKeyReadback(f.state, f.deps, first.operationId, wrongReadback), 'KEY_POLICY_MISMATCH');
        const update = f.request('updateKey', { enabled: true }, first.keyRefId); rollback(f, () => f.claim(update), 'STATE_UNMAPPED');
        const revoke = f.claim(f.request('revokeKey', { reason_code: 'wrong_policy_cleanup' }, first.keyRefId));
        applyNativeKeyReadback(f.state, f.deps, revoke.operationId, f.readback(revoke.operationId));
        expect(f.state.keys[first.keyRefId]!.state).toBe('revoked');
        expect(f.state.operations[first.operationId]).toEqual(original);
        const stale = f.readback(first.operationId);
        rollback(f, () => applyNativeKeyReadback(f.state, f.deps, first.operationId, stale), 'REVISION_CONFLICT');
    });
    it('even correct-policy mapping evidence maps only held uncertainty, not active or a verified effect', () => {
        const f = fixture(), first = f.claim(), proof = f.readback(first.operationId, {}, {}, 'native_key_mapping');
        const held = applyNativeKeyReadback(f.state, f.deps, first.operationId, proof);
        expect(held).toMatchObject({ status: 'result_unknown', effect_state: 'unknown', remote_effect: 'may_have_sent', manual_hold: true });
        expect(f.state.keys[first.keyRefId]).toMatchObject({ state: 'result_unknown', native_id: '88', secret_delivery_available: false });
    });
    it('name-only update of an inactive key cannot enable it by accepting an unrelated native active observation', () => {
        const f = fixture(), first = f.create();
        const disable = f.claim(f.request('updateKey', { enabled: false }, first.keyRefId));
        applyNativeKeyReadback(f.state, f.deps, disable.operationId, f.readback(disable.operationId));
        const rename = f.claim(f.request('updateKey', { name: 'still disabled' }, first.keyRefId));
        const activeProof = f.readback(rename.operationId, { status: 'active' });
        rollback(f, () => applyNativeKeyReadback(f.state, f.deps, rename.operationId, activeProof), 'NATIVE_KEY_READBACK_MISMATCH');
        applyNativeKeyReadback(f.state, f.deps, rename.operationId, f.readback(rename.operationId));
        expect(f.state.keys[first.keyRefId]!.state).toBe('disabled');
    });
    it('a forged mapping boolean or write DTO cannot authorize unknown-key mutation', () => {
        const f = fixture(), first = f.claim();
        holdNativeKeyOperation(f.state, f.deps, first.operationId, { sendFence: '1', reasonCode: 'NATIVE_RESULT_UNKNOWN' });
        Object.assign(f.state.keys[first.keyRefId]!, { native_id: '88', mapping_authority_verified: true });
        f.state.operations[first.operationId]!.native_create_receipt = { native_id: '88', group_id: '101', user_id: '12' };
        const req = f.request('revokeKey', { reason_code: 'cleanup' }, first.keyRefId);
        rollback(f, () => f.claim(req));
    });
});

describe('claim fail-closed authorization, validation and time boundaries', () => {
    it.each(['owner', 'role', 'actor-role', 'suspended', 'consumer-owner', 'barrier', 'status', 'epoch', 'environment', 'session-owner', 'session-revoked', 'session-absent', 'session-idle', 'session-expired'] as const)('rolls back changed %s before consuming the grant', change => {
        const f = fixture(), req = f.request();
        if (change === 'owner') f.actor.userId = randomUUID();
        if (change === 'role') f.state.users[uid]!.roles = ['operator'];
        if (change === 'actor-role') f.actor.roles = ['operator'];
        if (change === 'suspended') f.state.users[uid]!.status = 'suspended';
        if (change === 'consumer-owner') f.state.consumers[cid]!.user_id = randomUUID();
        if (change === 'barrier') f.state.consumers[cid]!.barrier = true;
        if (change === 'status') f.state.consumers[cid]!.status = 'provisioning';
        if (change === 'epoch') f.state.consumers[cid]!.native_epoch = 'epoch-stale';
        if (change === 'environment') f.state.consumers[cid]!.environment = 'other';
        if (change === 'session-owner') f.state.sessions['a'.repeat(64)]!.userId = randomUUID();
        if (change === 'session-revoked') f.state.sessions['a'.repeat(64)]!.revokedAt = start;
        if (change === 'session-absent') f.state.sessions = {};
        if (change === 'session-idle') f.advance('2026-12-02T00:30:00.000Z');
        if (change === 'session-expired') f.state.sessions['a'.repeat(64)]!.expiresAt = start;
        rollback(f, () => claimNativeKeyOperation(f.state, f.deps, f.actor, req));
        expect(f.state.stepUps[req.input.headers['x-step-up-id']!]!.consumed_at).toBeNull();
    });
    it.each(['action', 'target', 'intent', 'future', 'expired', 'unverified', 'simulation', 'factor', 'challenge', 'consumed'] as const)('requires a real current WebAuthn grant bound to exact %s', change => {
        const f = fixture(), req = f.request(), grant = f.state.stepUps[req.input.headers['x-step-up-id']!]!;
        if (change === 'action') grant.action = 'updateKey';
        if (change === 'target') grant.target_id = randomUUID();
        if (change === 'intent') grant.intent_digest = digest('different');
        if (change === 'future') grant.verified_at = '2026-12-02T00:00:01.000Z';
        if (change === 'expired') grant.expires_at = start;
        if (change === 'unverified') grant.verified = false;
        if (change === 'simulation') grant.simulation = true;
        if (change === 'factor') f.state.authenticators.factor!.status = 'revoked';
        if (change === 'challenge') delete grant.challenge_hash;
        if (change === 'consumed') grant.consumed_at = start;
        rollback(f, () => f.claim(req));
    });
    it.each(['policy-ref', 'policy-snapshot', 'future-approval', 'approval-flag', 'policy-time', 'id-collision'] as const)('rejects %s without partial operation or consumed grant', change => {
        const f = fixture(), req = f.request();
        if (change === 'policy-ref') req.evidenceRef = 'caller-names-are-not-facts';
        if (change === 'policy-snapshot') req.groups = { ...req.groups, official: '102' };
        if (change === 'future-approval') req.writeIdentity = { ...req.writeIdentity, approvedAt: '2026-12-02T00:00:01.000Z' };
        if (change === 'approval-flag') f.state.evidenceRecords[f.policy.evidenceRef] = { evidence_id: f.policy.evidenceRef, verified: true, approved: true, status: 'verified' };
        if (change === 'policy-time') f.state.evidenceRecords[f.policy.evidenceRef]!.expires_at = start;
        if (change === 'id-collision') req.operationUuid = req.keyRefUuid;
        rollback(f, () => f.claim(req));
    });
    it.each([
        { native_user_id: '12', name: 'x', policy: requestedPolicy() },
        { name: '', policy: requestedPolicy() },
        { name: 'x', policy: { ...requestedPolicy(), native_group_id: '101' } },
        { name: 'x', policy: { access_profile_id: profile, expires_at: null, budget: null } },
        { name: 'x', policy: { ...requestedPolicy(), budget: { amount: '1' } } },
        { name: 'x', policy: { ...requestedPolicy(), expires_at: '2026-12-02T00:00:01.000Z' } },
        { name: 'x', policy: { ...requestedPolicy(), expires_at: '2026-12-02T01:00:00' } },
        { name: 'x', policy: { ...requestedPolicy(), expires_at: '2026-02-30T01:00:00Z' } },
        { name: 'x', policy: { ...requestedPolicy(), expires_at: '2040-12-02T01:00:00Z' } },
        { name: 'x', policy: { ...requestedPolicy(), ip_allowlist: ['host.invalid'] } },
        { name: 'x', policy: { ...requestedPolicy(), ip_allowlist: ['999.1.2.3/24'] } },
        { name: 'x', policy: { ...requestedPolicy(), ip_allowlist: ['192.0.2.1', '192.0.2.1'] } },
        { name: 'x', policy: { ...requestedPolicy(), ip_allowlist: ['2001:db8::/64'] } }
    ])('strictly rejects unsupported or malformed body %j', body => {
        const f = fixture(), req = f.request('createKey', body); rollback(f, () => f.claim(req));
    });
    it('rejects unsupported expiry/IP features, supplier market access and empty update before claim', () => {
        const f = fixture(), base = f.request();
        const limited: NativeKeyPolicy = { ...f.policy, keyFields: [], evidenceRef: randomUUID() };
        const snapshot: DomainRecord = { ...f.policySnapshot, key_fields: [] };
        f.evidence('native_key_policy', 'instance', digest(snapshot), snapshot, {}, 'native_http_verifier', limited.evidenceRef);
        const expiry = f.request('createKey', { name: 'x', policy: { ...requestedPolicy(), expires_at: '2026-12-02T01:00:00Z' } });
        rollback(f, () => f.claim({ ...expiry, ...limited }), 'KEY_EXPIRY_UNSUPPORTED');
        const ip = f.request('createKey', { name: 'x', policy: { ...requestedPolicy(), ip_allowlist: ['203.0.113.1'] } });
        rollback(f, () => f.claim({ ...ip, ...limited }), 'KEY_IP_PATTERN_UNSUPPORTED');
        f.state.consumers[cid]!.official_only = true;
        const market = f.request('createKey', { name: 'x', policy: { ...requestedPolicy(), access_profile_id: marketProfile } });
        rollback(f, () => f.claim(market), 'KEY_POLICY_RESTRICTED');
        const first = f.claim(base); applyNativeKeyReadback(f.state, f.deps, first.operationId, f.readback(first.operationId));
        const empty = f.request('updateKey', {}, first.keyRefId); rollback(f, () => f.claim(empty), 'INVALID_REQUEST');
    });
    it('cannot silently clear existing expiry or IP restrictions when field support is removed', () => {
        const f = fixture(), restricted = f.request('createKey', { name: 'x', policy: { ...requestedPolicy(), expires_at: '2026-12-02T01:00:00Z', ip_allowlist: ['203.0.113.1'] } }), first = f.claim(restricted);
        applyNativeKeyReadback(f.state, f.deps, first.operationId, f.readback(first.operationId));
        const limited: NativeKeyPolicy = { ...f.policy, keyFields: [], evidenceRef: randomUUID() };
        const snapshot: DomainRecord = { ...f.policySnapshot, key_fields: [] };
        f.evidence('native_key_policy', 'instance', digest(snapshot), snapshot, {}, 'native_http_verifier', limited.evidenceRef);
        const clear = f.request('updateKey', { policy: requestedPolicy() }, first.keyRefId);
        rollback(f, () => f.claim({ ...clear, ...limited }), 'KEY_EXPIRY_UNSUPPORTED');
        const ipLimited: NativeKeyPolicy = { ...f.policy, keyFields: ['expiry'], evidenceRef: randomUUID() };
        const ipSnapshot: DomainRecord = { ...f.policySnapshot, key_fields: ['expiry'] };
        f.evidence('native_key_policy', 'instance', digest(ipSnapshot), ipSnapshot, {}, 'native_http_verifier', ipLimited.evidenceRef);
        const clearIp = f.request('updateKey', { policy: { ...requestedPolicy(), expires_at: '2026-12-02T01:00:00Z' } }, first.keyRefId);
        rollback(f, () => f.claim({ ...clearIp, ...ipLimited }), 'KEY_IP_PATTERN_UNSUPPORTED');
    });
    it('CAS, key owner and local unknown enums are revalidated against draft state', () => {
        const f = fixture(), created = f.create();
        const stale = f.request('updateKey', { enabled: false }, created.keyRefId); stale.input.headers['if-match'] = '1';
        rollback(f, () => f.claim(stale), 'REVISION_CONFLICT');
        const owner = f.request('revokeKey', { reason_code: 'customer_request' }, created.keyRefId); f.state.keys[created.keyRefId]!.user_id = randomUUID();
        rollback(f, () => f.claim(owner), 'NOT_FOUND');
        f.state.keys[created.keyRefId]!.user_id = uid; f.state.keys[created.keyRefId]!.state = 'future_enum';
        const unknown = f.request('updateKey', { enabled: true }, created.keyRefId); rollback(f, () => f.claim(unknown), 'STATE_UNMAPPED');
    });
});

describe('independent readback cannot launder receipts, stale authority, or incomplete fields', () => {
    it.each(['environment', 'instance', 'epoch', 'subject', 'target', 'method', 'expired', 'payload-change', 'receipt-change'] as const)('rolls back %s evidence before native binding', change => {
        const f = fixture(), first = f.claim();
        const envelope: DomainRecord = {};
        if (change === 'environment') envelope.environment = 'other';
        if (change === 'instance') envelope.instance = 'other';
        if (change === 'epoch') envelope.epoch = 'other';
        if (change === 'subject') envelope.subject_id = randomUUID();
        if (change === 'target') envelope.target_digest = digest('wrong-target');
        const ev = f.readback(first.operationId, {}, envelope, 'native_key_readback', change === 'method' ? 'independent_reconciliation' : 'native_http_verifier');
        const row = f.state.evidenceRecords[ev]!;
        if (change === 'expired') row.expires_at = start;
        if (change === 'payload-change') object(row.payload).native_key_id = '99';
        if (change === 'receipt-change') row.receipt_digest = digest('not-the-immutable-receipt');
        rollback(f, () => applyNativeKeyReadback(f.state, f.deps, first.operationId, ev));
        expect(f.state.keys[first.keyRefId]!.native_id).toBeUndefined();
    });
    it.each([
        { native_user_id: '13' }, { consumer_id: sid }, { operation_id: sid }, { dispatch_id: sid },
        { native_key_id: '9223372036854775808' }, { group_id: '201' }, { name: 'mutable-marker-only' },
        { status: 'future_enum' }, { expires_at: '2026-12-02T01:00:00Z' }, { ip_allowlist: ['192.0.2.1'] },
        { command_digest: '0'.repeat(64) }, { coverage: 'partial' }, { observed_at: '2026-12-01T23:59:59.999Z' },
        { observed_at: '2026-12-02T00:00:00.001Z' }, { source_pages: [] },
        { source_pages: [{ page: 1, pages: 2, total: 101, response_digest: digest('raw') }] },
        { source_pages: [{ page: 1, pages: 1, total: 1, response_digest: 'native-response-sha256:' + '0'.repeat(64) }] },
        { key_secret: 'not-accepted-even-fixture' }
    ])('rejects invalid complete readback %j atomically', over => {
        const f = fixture(), first = f.claim(), ev = f.readback(first.operationId, over);
        rollback(f, () => applyNativeKeyReadback(f.state, f.deps, first.operationId, ev));
    });
    it('requires every declared payload field, including explicit null expiry and IP array', () => {
        for (const field of ['expires_at', 'ip_allowlist', 'prefix', 'source_pages', 'coverage', 'dispatch_id']) {
            const f = fixture(), first = f.claim(), ev = f.readback(first.operationId), e = f.state.evidenceRecords[ev]!, payload = structuredClone(object(e.payload));
            delete payload[field];
            const missing = String(f.evidence('native_key_readback', first.operationId, String(f.state.operations[first.operationId]!.intent_digest), payload).evidence_id);
            rollback(f, () => applyNativeKeyReadback(f.state, f.deps, first.operationId, missing), 'INVALID_REQUEST');
        }
    });
    it.each(['role', 'owner', 'epoch', 'barrier', 'session', 'policy', 'fence', 'plan', 'key-revision'] as const)('rechecks current %s after evidence issuance and cannot half-bind', change => {
        const f = fixture(), first = f.claim(), ev = f.readback(first.operationId);
        if (change === 'role') f.state.users[uid]!.roles = ['registered'];
        if (change === 'owner') f.state.consumers[cid]!.user_id = sid;
        if (change === 'epoch') f.state.consumers[cid]!.native_epoch = 'epoch2';
        if (change === 'barrier') f.state.consumers[cid]!.barrier = true;
        if (change === 'session') f.state.sessions['a'.repeat(64)]!.revokedAt = start;
        if (change === 'policy') f.state.evidenceRecords[f.policy.evidenceRef]!.revoked_at = start;
        if (change === 'fence') f.state.operations[first.operationId]!.send_fence = '2';
        if (change === 'plan') object(f.state.operations[first.operationId]!.fixed_plan).expected_group = '201';
        if (change === 'key-revision') f.state.keys[first.keyRefId]!.revision = '2';
        rollback(f, () => applyNativeKeyReadback(f.state, f.deps, first.operationId, ev));
    });
    it('does not treat remote replay deadline as permission to resend or discard original; fresh readback can resolve it', () => {
        const f = fixture(), first = f.claim();
        f.state.operations[first.operationId]!.replay_deadline = '2026-12-02T00:00:01.000Z';
        f.advance('2026-12-02T00:00:02.000Z');
        holdNativeKeyOperation(f.state, f.deps, first.operationId, { sendFence: '1', reasonCode: 'NATIVE_REPLAY_DEADLINE' });
        expect(f.state.operations[first.operationId]!.remote_effect).toBe('may_have_sent');
        applyNativeKeyReadback(f.state, f.deps, first.operationId, f.readback(first.operationId));
        expect(f.state.operations[first.operationId]!.status).toBe('succeeded');
    });
    it('expired proof or session at its exact deadline never confirms a native key', () => {
        const f = fixture(), first = f.claim();
        const ev = f.readback(first.operationId, {}, { expires_at: '2026-12-02T00:00:01.000Z' });
        f.advance('2026-12-02T00:00:01.000Z'); rollback(f, () => applyNativeKeyReadback(f.state, f.deps, first.operationId, ev), 'EVIDENCE_EXPIRED_OR_REVOKED');
        const fresh = f.readback(first.operationId); f.state.sessions['a'.repeat(64)]!.expiresAt = f.now();
        rollback(f, () => applyNativeKeyReadback(f.state, f.deps, first.operationId, fresh), 'NATIVE_SESSION_EXPIRED');
    });
    it('rejects duplicate external mapping and does not synthesize deliverable secrets', () => {
        const f = fixture(), first = f.claim(), ev = f.readback(first.operationId);
        f.state.keys[randomUUID()] = { native_instance: 'instance', native_epoch: 'epoch', native_id: '88' };
        rollback(f, () => applyNativeKeyReadback(f.state, f.deps, first.operationId, ev), 'NATIVE_KEY_MAPPING_CONFLICT');
        expect(f.state.keys[first.keyRefId]!.secret_delivery_available).toBe(false);
    });
});
