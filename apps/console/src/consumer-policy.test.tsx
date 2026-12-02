import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { schemas } from '../../../packages/contracts/src/index';
import { actionCapability } from './capabilities';
import { KeyFacts, KeyPolicyInputs, Keys, canEditKeyPolicy, keyCreateRequest, keyPolicyDraft, keyPolicyEditDraft, keyPolicyFeatures, keyPolicyUpdateRequest, keyRevokeBody } from './consumer';

const fixture = vi.hoisted(() => ({ context: {} as Record<string, unknown>, key: {} as Record<string, unknown>, access: '00000000-0000-4000-8000-000000000011' }));
vi.mock('./session', () => ({
    audience: 'app', siteOrigin: '',
    useSession: () => ({ context: fixture.context, demo: false, can: (id: string) => actionCapability(fixture.context, id).enabled, reason: (id: string) => actionCapability(fixture.context, id).reason }),
    useCatalog: () => ({ data: { options: { access_profile_id: fixture.access } } }),
    useApi: (path: string) => ({ data: path === '/me/provisioning' ? { status: 'ready' } : { items: [fixture.key], page: { next_cursor: null, has_more: false, snapshot_at: '2026-12-03T00:00:00Z' } }, isSuccess: true, isPending: false, error: null, isFetching: false, refetch: vi.fn() })
}));
const keyId = '00000000-0000-4000-8000-000000000012';
const profileId = fixture.access;
const fields = (values: unknown = ['expiry', 'ip_allowlist'], enabled = true) => ({ mode: 'native', options: { native_key_fields: values }, capabilities: { actions: { createKey: { enabled }, updateKey: { enabled }, revokeKey: { enabled } } } });
const original = () => ({ key_ref_id: keyId, name: 'Fixture application', state: 'active', revision: '9007199254740993', policy: { access_profile_id: profileId, expires_at: '2030-01-01T00:00:00Z', budget: null, ip_allowlist: ['192.0.2.1'] } });
const draft = { expiresAt: '2030-01-01T00:00:00+08:00', ipAllowlist: ' 192.0.2.1, 2001:db8::1\n198.51.100.0/24\n' };
beforeEach(() => { fixture.context = fields(); fixture.key = original(); });

describe('key policy requests use actual field and action contracts', () => {
    it.each([undefined, null, true, 'expiry', {}, ['expiry', false], ['expiry', 'budget'], ['expiry', 'expiry']].map(value => [value]))('fails closed for unpublished or malformed field facts %j', value => expect(keyPolicyFeatures({ options: { native_key_fields: value } })).toEqual({ expiry: false, ipAllowlist: false }));
    it('does not infer fields from catalog, global manifests, roles or demo mode', () => {
        expect(keyPolicyFeatures({ mode: 'demo', roles: ['admin'], native_key_fields: ['expiry'], capabilities: { native_key_expiry: true, options: { native_key_fields: ['expiry'] } } })).toEqual({ expiry: false, ipAllowlist: false });
        expect(keyPolicyFeatures(fields(['ip_allowlist']))).toEqual({ expiry: false, ipAllowlist: true });
    });
    it('keeps held create disabled even when policy fields are configured', () => {
        expect(() => keyCreateRequest(fields(['expiry', 'ip_allowlist'], false), true, profileId, { name: 'App', ...draft })).toThrow();
        expect(() => keyCreateRequest(fields(), false, profileId, { name: 'App', ...draft })).toThrow();
        expect(() => keyCreateRequest(fields(), true, 'unapproved-profile', { name: 'App', ...draft })).toThrow();
    });
    it('builds the exact contract request with strict strings, budget:null and no native selectors', () => {
        const request = keyCreateRequest(fields(), true, profileId, { name: ' App ', ...draft });
        expect(request).toEqual({ path: '/consumer/keys', body: { name: 'App', policy: { access_profile_id: profileId, expires_at: draft.expiresAt, budget: null, ip_allowlist: ['192.0.2.1', '2001:db8::1', '198.51.100.0/24'] } } });
        expect(schemas.KeyCreate.safeParse(request.body).success).toBe(true);
    });
    it.each(['2030-01-01', '2030-01-01T00:00:00', '2030-02-30T00:00:00Z', '2030-01-01T00:00Z', '2030-01-01T24:00:00Z', '2030-01-01T00:00:00.1234Z', '2030-01-01T00:00:00+25:00'])('rejects ambiguous or invalid expiry %s without Date rollover', expiresAt => {
        expect(() => keyCreateRequest(fields(), true, profileId, { name: 'App', expiresAt, ipAllowlist: '' })).toThrow();
    });
    it.each(['https://example.invalid', 'example.invalid', '192.0.2.999', '192.0.2.1/33', '2001:db8::/64', '192.0.2.1,,198.51.100.1', '192.0.2.1\n192.0.2.1'])('rejects unsupported address draft %s', ipAllowlist => {
        expect(() => keyCreateRequest(fields(), true, profileId, { name: 'App', expiresAt: '', ipAllowlist })).toThrow();
    });
    it('rejects oversized or silently unsupported restriction drafts', () => {
        expect(() => keyCreateRequest(fields(), true, profileId, { name: 'App', expiresAt: '', ipAllowlist: Array.from({ length: 33 }, (_, index) => '192.0.2.' + index).join('\n') })).toThrow();
        expect(() => keyCreateRequest(fields([]), true, profileId, { name: 'App', ...draft })).toThrow('未发布');
        expect(keyCreateRequest(fields([]), true, profileId, { name: 'App', expiresAt: '', ipAllowlist: '' }).body.policy).toEqual({ access_profile_id: profileId, expires_at: null, budget: null, ip_allowlist: [] });
    });
    it('updates the existing policy with original revision and preserves hidden restrictions', () => {
        const key = original(), request = keyPolicyUpdateRequest(fields(['ip_allowlist']), key, { ...keyPolicyDraft(key.policy), ipAllowlist: '198.51.100.8' });
        expect(request).toEqual({ path: '/consumer/keys/' + keyId, body: { policy: { ...key.policy, ip_allowlist: ['198.51.100.8'] } }, options: { method: 'PATCH', revision: '9007199254740993' } });
        expect(schemas.KeyPatch.safeParse(request.body).success).toBe(true);
        expect(() => keyPolicyUpdateRequest(fields(['ip_allowlist']), key, { expiresAt: '', ipAllowlist: '' })).toThrow('未发布');
        expect(key.policy.ip_allowlist).toEqual(['192.0.2.1']);
    });
    it('uses observed restrictions as edit defaults and preserves their hidden values', () => {
        const key = { ...original(), expires_at: '2031-01-01T00:00:00Z', expiry_observation_status: 'observed', ip_allowlist: ['203.0.113.9'] };
        expect(keyPolicyEditDraft(key)).toEqual({ expiresAt: key.expires_at, ipAllowlist: '203.0.113.9' });
        expect(keyPolicyUpdateRequest(fields(['expiry']), key, { ...keyPolicyEditDraft(key), expiresAt: '2032-01-01T00:00:00Z' }).body.policy.ip_allowlist).toEqual(['203.0.113.9']);
    });
    it('blocks unknown observed restrictions but accepts explicitly observed no-expiry', () => {
        expect(canEditKeyPolicy(fields(), { ...original(), expires_at: null })).toBe(false);
        expect(canEditKeyPolicy(fields(), { ...original(), expires_at: null, expiry_observation_status: 'unknown' })).toBe(false);
        expect(canEditKeyPolicy(fields(), { ...original(), ip_allowlist: null })).toBe(false);
        const observed = { ...original(), expires_at: null, expiry_observation_status: 'observed', ip_allowlist: [] };
        expect(canEditKeyPolicy(fields(), observed)).toBe(true);
        expect(keyPolicyEditDraft(observed)).toEqual({ expiresAt: '', ipAllowlist: '' });
        const known = renderToStaticMarkup(createElement(KeyFacts, { value: observed }));
        expect(known).toContain('服务端返回无到期限制');
        const unknown = renderToStaticMarkup(createElement(KeyFacts, { value: { ...observed, expiry_observation_status: 'unknown' } }));
        expect(unknown).not.toContain('服务端返回无到期限制');
    });
    it.each(['revoked', 'expired', 'result_unknown', 'creating'])('never edits a terminal or unconfirmed key %s', state => expect(canEditKeyPolicy(fields(), { ...original(), state })).toBe(false));
    it('does not fill unknown policy fields or grant unsupported budget editing', () => {
        expect(canEditKeyPolicy(fields([], true), original())).toBe(false);
        expect(canEditKeyPolicy(fields(['expiry'], false), original())).toBe(false);
        expect(canEditKeyPolicy(fields(), { ...original(), revision: 3 })).toBe(false);
        expect(canEditKeyPolicy(fields(), { ...original(), policy: { access_profile_id: profileId } })).toBe(false);
        expect(canEditKeyPolicy(fields(), { ...original(), policy: { ...original().policy, unknown_restriction: true } })).toBe(false);
        expect(canEditKeyPolicy(fields(), { ...original(), policy: { ...original().policy, budget: { amount: '1.00' } } })).toBe(false);
    });
    it('preserves optional user revoke reason without unknown request fields', () => {
        const comment = ' User-requested retirement after migration ', body = keyRevokeBody(comment);
        expect(body).toEqual({ reason_code: 'user_requested', comment });
        expect(schemas.Reason.safeParse(body).success).toBe(true);
        expect(schemas.Reason.safeParse({ ...body, native_key_id: 'forbidden' }).success).toBe(false);
        expect(keyRevokeBody('')).toEqual({ reason_code: 'user_requested' });
        expect(() => keyRevokeBody('x'.repeat(1001))).toThrow();
        expect(() => keyRevokeBody('line\ncontrol')).toThrow();
    });
});

describe('real key UI rendering', () => {
    it('renders only published policy controls and no money input', () => {
        const html = renderToStaticMarkup(createElement(KeyPolicyInputs, { draft: { expiresAt: '', ipAllowlist: '' }, onChange: () => {}, features: { expiry: true, ipAllowlist: false }, prefix: 'create' }));
        expect(html).toContain('id="create-expiry"'); expect(html).not.toContain('id="create-ips"'); expect(html).not.toContain('type="number"'); expect(html).toContain('当前不支持 Key 硬预算或零透支保证');
    });
    it('renders returned actual IP and top-level expiry, not an invented unlimited value', () => {
        const html = renderToStaticMarkup(createElement(KeyFacts, { value: { ...original(), expires_at: '2031-01-01T00:00:00Z', ip_allowlist: ['203.0.113.10'] } }));
        expect(html).toContain('203.0.113.10'); expect(html).not.toContain('192.0.2.1'); expect(html).toContain('2031-01-01T00:00:00Z');
        const unknown = renderToStaticMarkup(createElement(KeyFacts, { value: { ...original(), expires_at: undefined, ip_allowlist: null } }));
        expect(unknown).toContain('未发布 / 待核实'); expect(unknown).not.toContain('不限制 IP'); expect(unknown).not.toContain('无到期限制');
    });
    it('shows held action reason and disables the real create/edit buttons', () => {
        fixture.context = fields(['expiry', 'ip_allowlist'], false);
        const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Keys)));
        expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*创建 Key<\/button>/);
        expect(html).toMatch(/<button[^>]*disabled=""[^>]*>修改限制<\/button>/);
        expect(html).toContain('创建能力未开放');
    });
});
