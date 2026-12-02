import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { rotationFixture } from '../../db/tests/fixtures/key-rotation-fixture.js';
import { beginKeyRotation, advanceKeyRotation, holdKeyRotation, keyRotationChildAuthorization, requestKeyRotationCompensation } from './key-rotation.js';
import { claimNativeKeyOperation, claimNativeKeyRotationChild, holdNativeKeyOperation, nativeKeyDispatchPlan } from './native-key-transitions.js';
import { digest } from './utils.js';
const unchanged = (f: ReturnType<typeof rotationFixture>, run: () => unknown) => { const before = structuredClone(f.state); expect(run).toThrow(); expect(f.state).toEqual(before); };
describe('U05 frozen source-backed key rotation', () => {
    it('freezes original ownership, policies, child IDs and one real consumed rotate grant', () => {
        const f = rotationFixture(), old = structuredClone(f.state.keys[f.kid]); f.claim();
        const op = f.state.operations[f.parentId]!, i = op.intent as Record<string, unknown>;
        expect(op).toMatchObject({ kind: 'rotate_key', stage: 'create_required', status: 'running', remote_effect: 'none', claim_fence: '1' });
        expect(i).toMatchObject({ old_key_ref_id: f.kid, old_native_key_id: '88', new_key_ref_id: f.newKeyId, old_policy: old!.policy, new_policy: old!.policy, child_operation_ids: f.childIds });
        expect(op.intent_digest).toBe(digest(i)); expect(f.state.keys[f.kid]).toEqual(old);
        expect(f.state.stepUps[f.input.headers['x-step-up-id']!]!.consumed_at).toBe(f.now()); expect(f.state.outbox).toEqual({});
    });
    it('keeps permanent duplicate operation and rejects changed intent', () => {
        const f = rotationFixture(), first = f.claim(), before = structuredClone(f.state);
        expect(f.claim()).toEqual({ ...first, fresh: false }); expect(f.state).toEqual(before);
        unchanged(f, () => beginKeyRotation(f.state, f.deps, f.actor, { ...f.request, input: { ...f.input, body: { overlap_policy: 'approved_overlap', overlap_policy_version_id: randomUUID() } } }));
    });
    it('rejects stale IfMatch or missing real stepup without consuming authority', () => {
        for (const patch of [{ 'if-match': '1' }, { 'x-step-up-id': randomUUID() }]) { const f = rotationFixture(); f.input.headers = { ...f.input.headers, ...patch }; unchanged(f, () => f.claim()); }
    });
    it('checks revoked session, current permission and old-key ownership before every claim', () => {
        for (const mutation of ['session', 'permission', 'owner']) { const f = rotationFixture(); if (mutation === 'session') Object.values(f.state.sessions)[0]!.revokedAt = f.now(); if (mutation === 'permission') f.state.users[f.actor.userId]!.roles = ['registered']; if (mutation === 'owner') f.state.keys[f.kid]!.user_id = randomUUID(); unchanged(f, () => f.claim()); }
    });
    it('derives child create only from parent and never synthesizes a child stepup', () => {
        const f = rotationFixture(); f.claim(); const steps = structuredClone(f.state.stepUps);
        const authorized = keyRotationChildAuthorization(f.state, f.deps, f.parentId, 'create');
        expect(authorized.request.input.headers['x-step-up-id']).toBeUndefined();
        unchanged(f, () => claimNativeKeyOperation(f.state, f.deps, f.actor, authorized.request));
        const child = claimNativeKeyRotationChild(f.state, f.deps, f.parentId, 'create'), op = f.state.operations[child.operationId]!;
        expect(op).toMatchObject({ rotation_parent_operation_id: f.parentId, rotation_stage: 'create', send_fence: '1' });
        expect(op.intent).toMatchObject({ rotation_parent_operation_id: f.parentId, rotation_stage: 'create' }); expect(f.state.stepUps).toEqual(steps);
    });
    it('requires independent consumption before any old-key revoke', () => {
        const f = rotationFixture(); f.claim(); f.finishChild('create'); advanceKeyRotation(f.state, f.deps, f.parentId);
        expect(f.state.operations[f.parentId]!.stage).toBe('consumption_required');
        unchanged(f, () => keyRotationChildAuthorization(f.state, f.deps, f.parentId, 'revoke_old')); unchanged(f, () => advanceKeyRotation(f.state, f.deps, f.parentId));
        f.consume(); advanceKeyRotation(f.state, f.deps, f.parentId); f.finishChild('revoke_old'); advanceKeyRotation(f.state, f.deps, f.parentId);
        expect(f.state.operations[f.parentId]).toMatchObject({ status: 'succeeded', stage: 'complete' });
        expect(f.state.keys[f.kid]!.state).toBe('revoked'); expect(f.state.keys[f.newKeyId]!.state).toBe('active');
        expect(f.state.operations[f.parentId]!.browser_received_at).toBeUndefined();
    });
    it('never repeats unknown create and retains fixed child IDs and fences', () => {
        const f = rotationFixture(); f.claim(); const first = claimNativeKeyRotationChild(f.state, f.deps, f.parentId, 'create');
        holdNativeKeyOperation(f.state, f.deps, first.operationId, { sendFence: '1', reasonCode: 'LOST_ACK' }); holdKeyRotation(f.state, f.deps, f.parentId, { reasonCode: 'LOST_ACK' });
        expect(claimNativeKeyRotationChild(f.state, f.deps, f.parentId, 'create')).toEqual({ ...first, fresh: false });
        expect(() => nativeKeyDispatchPlan(f.state, f.deps, first.operationId)).toThrow();
        unchanged(f, () => requestKeyRotationCompensation(f.state, f.deps, f.parentId));
        expect((f.state.operations[f.parentId]!.intent as Record<string, unknown>).child_operation_ids).toEqual(f.childIds);
    });
    it('holds approved nonzero overlap without verified native expiry before create', () => {
        const f = rotationFixture({ overlap: true }); f.claim(); expect(f.state.operations[f.parentId]!.stage).toBe('expiry_required');
        unchanged(f, () => keyRotationChildAuthorization(f.state, f.deps, f.parentId, 'expire_old')); unchanged(f, () => claimNativeKeyRotationChild(f.state, f.deps, f.parentId, 'create'));
        expect(f.state.operations[f.childIds.create]).toBeUndefined();
    });
    it('enforces and independently reads native old expiry FIRST for approved overlap', () => {
        const f = rotationFixture({ overlap: true, expiryCapability: true }); f.claim();
        unchanged(f, () => claimNativeKeyRotationChild(f.state, f.deps, f.parentId, 'create'));
        f.finishChild('expire_old'); expect(f.state.keys[f.kid]!.native_expires_at).toBe('2026-12-02T12:01:00.000Z');
        advanceKeyRotation(f.state, f.deps, f.parentId); f.finishChild('create'); advanceKeyRotation(f.state, f.deps, f.parentId);
        expect(f.state.operations[f.parentId]!.stage).toBe('consumption_required');
    });
    it('rejects child metadata substitution, old/new owner changes and revoked parent grant', () => {
        for (const corruption of ['metadata', 'old-owner', 'new-owner', 'grant']) {
            const f = rotationFixture(); f.claim(); f.finishChild('create'); advanceKeyRotation(f.state, f.deps, f.parentId);
            if (corruption === 'metadata') f.state.operations[f.childIds.create]!.rotation_parent_operation_id = randomUUID();
            if (corruption === 'old-owner') f.state.keys[f.kid]!.consumer_id = randomUUID();
            if (corruption === 'new-owner') f.state.keys[f.newKeyId]!.user_id = randomUUID();
            if (corruption === 'grant') f.state.stepUps[f.input.headers['x-step-up-id']!]!.revoked_at = f.now();
            unchanged(f, () => { keyRotationChildAuthorization(f.state, f.deps, f.parentId, 'create'); });
        }
    });
    it('retains revoke uncertainty rather than pretending rotation completed', () => {
        const f = rotationFixture(); f.claim(); f.finishChild('create'); advanceKeyRotation(f.state, f.deps, f.parentId); f.consume(); advanceKeyRotation(f.state, f.deps, f.parentId);
        const child = claimNativeKeyRotationChild(f.state, f.deps, f.parentId, 'revoke_old'); holdNativeKeyOperation(f.state, f.deps, child.operationId, { sendFence: '1', reasonCode: 'REVOKE_UNKNOWN' });
        unchanged(f, () => advanceKeyRotation(f.state, f.deps, f.parentId)); holdKeyRotation(f.state, f.deps, f.parentId, { reasonCode: 'REVOKE_UNKNOWN' });
        expect(f.state.operations[f.parentId]).toMatchObject({ status: 'result_unknown', stage: 'revoke_required', manual_hold: true }); expect(f.state.keys[f.newKeyId]!.state).toBe('active');
    });
    it('compensates only confirmed never-consumed new key using fixed original revoke ID', () => {
        const f = rotationFixture(); f.claim(); f.finishChild('create'); advanceKeyRotation(f.state, f.deps, f.parentId); f.ready();
        f.advance('2026-12-02T12:02:01.000Z'); requestKeyRotationCompensation(f.state, f.deps, f.parentId); f.finishChild('revoke_new'); advanceKeyRotation(f.state, f.deps, f.parentId);
        expect(f.state.operations[f.parentId]!.stage).toBe('compensated'); expect(f.state.keys[f.newKeyId]!.state).toBe('revoked'); expect(f.state.keys[f.kid]!.state).toBe('active');
        expect(f.state.operations[f.childIds.revoke_new]!.send_fence).toBe('1'); expect(f.state.operations[f.childIds.revoke_old]).toBeUndefined();
    });
});
