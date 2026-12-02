import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { digest } from '@anygrok/domain';
import { createOriginalReceiptHttpLookup, parseOriginalReceiptRecoveryConfig, type OriginalReceiptHttpOptions } from './original-receipt-http.js';
import { verifyRawEvidenceReceipt, type RawReceiptAuthority } from './normalized-source-port.js';

const issued = '2026-12-02T08:00:00.000Z', at = '2026-12-03T08:00:00.000Z', expires = '2027-02-01T00:00:00.000Z';
function fixture() {
  const keys = generateKeyPairSync('ed25519'); let clock = at;
  const authority: RawReceiptAuthority = { keyId: 'offline-recovery-key', issuer: 'offline-independent-receipt-registry', environment: 'synthetic', publicKey: keys.publicKey, method: 'native_http_verifier', allowedKinds: ['attempt_receipt'], validUntil: expires };
  const payload = { attempt_id: 'original-attempt', outcome: 'succeeded' }, receipt = { schema_version: 'anygrok.evidence-receipt.v1', key_id: authority.keyId, event_id: 'original-event', kind: 'attempt_receipt', subject_id: 'original-request', target_digest: digest(payload), payload, environment: 'synthetic', instance: 'native-A', epoch: '1', issued_at: issued, expires_at: expires, source_ref: 'not-a-fetch-target', simulation: false };
  function envelope(changes: Record<string, unknown> = {}) { const raw = Buffer.from(JSON.stringify({ ...receipt, ...changes })); return { raw_body_base64: raw.toString('base64'), signature: sign(null, raw, keys.privateKey).toString('base64url'), registered_at: issued }; }
  const proof = verifyRawEvidenceReceipt(Buffer.from(JSON.stringify(receipt)), envelope().signature, 'synthetic', [authority], issued);
  const responses: Response[] = [], calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetcher: typeof fetch = async (url, init) => { calls.push({ url: String(url), init }); const next = responses.shift(); if (!next) throw Error('UNEXPECTED_FETCH'); return next; };
  const options: OriginalReceiptHttpOptions = { endpoint: 'https://registry.example.test/source-evidence', environment: 'synthetic', token: 'SYNTHETIC_ONLY_NOT_VALID_502DF9EFAFF9', authorities: [authority], now: () => clock, fetch: fetcher };
  const port = createOriginalReceiptHttpLookup(options);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  async function ready(body: unknown = { environment: 'synthetic', capability_kinds: ['attempt_receipt'], database: 'registry-readable', cash_effect: 'none' }) { responses.push(json(body)); await port.ready(); }
  return { authority, keys, receipt, envelope, proof, port, options, calls, responses, json, ready, clock: (value: string) => { clock = value; } };
}

describe('independent signed original receipt HTTP lookup', () => {
  it('authenticates original byte signatures at historical registered_at, with current freshness and fixed read-only target', async () => {
    const f = fixture(); await f.ready(); f.responses.push(f.json(f.envelope()));
    const proof = await f.port.lookup(f.proof.id); expect(proof).toEqual(f.proof); expect(f.calls).toHaveLength(2);
    expect(f.calls.map(c => c.url)).toEqual(['https://registry.example.test/source-evidence/ready', 'https://registry.example.test/source-evidence/' + f.proof.id]);
    expect(f.calls.every(c => c.init?.method === 'GET' && c.init.redirect === 'error' && c.init.cache === 'no-store')).toBe(true);
    expect(f.calls[1]!.init!.headers).toEqual({ authorization: 'Bearer SYNTHETIC_ONLY_NOT_VALID_502DF9EFAFF9', accept: 'application/json' });
    expect(f.calls[1]!.url).not.toContain(f.receipt.source_ref);
  });

  it('requires startup registry-readable environment and every configured kind before lookup', async () => {
    const f = fixture(); await expect(f.port.lookup(f.proof.id)).rejects.toThrow('ORIGINAL_RECEIPT_REGISTRY_NOT_READY'); expect(f.calls).toHaveLength(0);
    for (const body of [{ environment: 'other', capability_kinds: ['attempt_receipt'], database: 'registry-readable' }, { environment: 'synthetic', capability_kinds: [], database: 'registry-readable' }, { environment: 'synthetic', capability_kinds: ['attempt_receipt'], database: 'unavailable' }]) {
      await expect(f.ready(body)).rejects.toThrow(); await expect(f.port.lookup(f.proof.id)).rejects.toThrow('ORIGINAL_RECEIPT_REGISTRY_NOT_READY');
    }
    await f.ready(); f.responses.push(f.json(f.envelope())); expect((await f.port.lookup(f.proof.id))!.id).toBe(f.proof.id);
  });

  it('missing or revoked registry IDs remain absent, and never synthesize cached proof', async () => {
    const f = fixture(); await f.ready(); for (const status of [404, 410]) { f.responses.push(new Response(null, { status })); expect(await f.port.lookup(f.proof.id)).toBeUndefined(); }
    f.responses.push(new Response(null, { status: 503 })); await expect(f.port.lookup(f.proof.id)).rejects.toThrow('ORIGINAL_RECEIPT_LOOKUP_UNAVAILABLE');
  });

  it('rejects bad signatures and namespace/event substitution, preserving distinct signed payload raw identity', async () => {
    const f = fixture(); await f.ready();
    for (const body of [{ ...f.envelope(), signature: sign(null, Buffer.from('other'), f.keys.privateKey).toString('base64url') }, f.envelope({ epoch: '2' }), f.envelope({ instance: 'other' }), f.envelope({ event_id: 'replacement-event' })]) {
      f.responses.push(f.json(body)); await expect(f.port.lookup(f.proof.id)).rejects.toThrow();
    }
    // A legitimately re-signed payload for the same issuer/event ID has DIFFERENT raw proof; runtime must compare inbox.raw_digest.
    f.responses.push(f.json(f.envelope({ payload: { outcome: 'failed' } })));
    expect((await f.port.lookup(f.proof.id))!.rawDigest).not.toBe(f.proof.rawDigest);
  });

  it('rejects expired receipts/current authorities, future registration and stale historical admission', async () => {
    for (const reason of ['expired_receipt', 'expired_authority', 'future_registry_time', 'historical_too_late']) {
      const f = fixture(); await f.ready(); let body = f.envelope();
      if (reason === 'expired_receipt') body = f.envelope({ expires_at: '2026-12-03T00:00:00.000Z' });
      if (reason === 'expired_authority') f.clock(expires);
      if (reason === 'future_registry_time') body.registered_at = '2026-12-04T00:00:00.000Z';
      if (reason === 'historical_too_late') body.registered_at = '2026-12-02T08:05:00.001Z';
      f.responses.push(f.json(body)); await expect(f.port.lookup(f.proof.id)).rejects.toThrow();
    }
  });

  it('requires exact UUIDs and fixed HTTPS base, no redirects, caller URL injection, tokens in URLs or private signing keys', async () => {
    const f = fixture();
    for (const endpoint of ['http://registry.example.test/source-evidence', 'https://user:pass@registry.example.test/source-evidence', 'https://registry.example.test/other', 'https://registry.example.test/source-evidence?q=token', 'https://registry.example.test/source-evidence#fragment'])
      expect(() => createOriginalReceiptHttpLookup({ ...f.options, endpoint })).toThrow('ORIGINAL_RECEIPT_ENDPOINT_REQUIRED');
    for (const token of ['', 'header' + String.fromCharCode(13, 10) + 'injection']) expect(() => createOriginalReceiptHttpLookup({ ...f.options, token })).toThrow('ORIGINAL_RECEIPT_AUTHORITY_CONFIG_REQUIRED');
    expect(() => createOriginalReceiptHttpLookup({ ...f.options, authorities: [{ ...f.authority, publicKey: f.keys.privateKey }] })).toThrow('ORIGINAL_RECEIPT_PUBLIC_KEY_REQUIRED');
    await f.ready(); for (const id of ['../ready', 'https://other.example.test', 'not-uuid', '00000000-0000-0000-0000-000000000000']) await expect(f.port.lookup(id)).rejects.toThrow('ORIGINAL_RECEIPT_ID_REQUIRED');
    expect(f.calls).toHaveLength(1); f.responses.push(new Response(null, { status: 302, headers: { location: 'https://other.example.test' } })); await expect(f.port.lookup(f.proof.id)).rejects.toThrow('ORIGINAL_RECEIPT_LOOKUP_UNAVAILABLE');
  });

  it('bounds response bytes, validates strict encoding and never accepts a forged normalized-evidence object', async () => {
    const f = fixture(); await f.ready();
    for (const response of [new Response('{}', { headers: { 'content-length': '2097153' } }), new Response('x'.repeat(2097153)), f.json(f.proof), f.json({ ...f.envelope(), raw_body_base64: f.envelope().raw_body_base64 + '\n' }), new Response('not-json')]) {
      f.responses.push(response); await expect(f.port.lookup(f.proof.id)).rejects.toThrow();
    }
  });

  it('public artifact config is strict, environment bound and contains only public key material', () => {
    const f = fixture(), config = { schema_version: 1, endpoint: f.options.endpoint, environment: 'synthetic', authorities: [{ ...f.authority, publicKey: f.keys.publicKey.export({ type: 'spki', format: 'pem' }).toString() }] };
    expect(parseOriginalReceiptRecoveryConfig(config, 'synthetic')).toEqual(config);
    expect(() => parseOriginalReceiptRecoveryConfig(config, 'other')).toThrow('ORIGINAL_RECEIPT_CONFIG_ENVIRONMENT_MISMATCH');
    expect(() => parseOriginalReceiptRecoveryConfig({ ...config, force: true }, 'synthetic')).toThrow();
    expect(() => parseOriginalReceiptRecoveryConfig({ ...config, authorities: [{ ...config.authorities[0], publicKey: f.keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() }] }, 'synthetic')).toThrow();
    expect(() => createOriginalReceiptHttpLookup({ ...f.options, authorities: [f.authority, f.authority] })).toThrow('ORIGINAL_RECEIPT_AUTHORITY_CONFIG_REQUIRED');
  });

  it('keeps original response bytes detached and cannot be changed by caller mutation', async () => {
    const f = fixture(); await f.ready(); f.responses.push(f.json(f.envelope()), f.json(f.envelope()));
    const first = await f.port.lookup(f.proof.id); first!.payload.outcome = 'forged'; expect(await f.port.lookup(f.proof.id)).toEqual(f.proof);
  });

  it('failed readiness revokes previous startup admission and cannot retain stale ready state', async () => {
    const f = fixture(); await f.ready(); f.responses.push(new Response(null, { status: 503 }));
    await expect(f.port.ready()).rejects.toThrow('ORIGINAL_RECEIPT_REGISTRY_NOT_READY'); await expect(f.port.lookup(f.proof.id)).rejects.toThrow('ORIGINAL_RECEIPT_REGISTRY_NOT_READY');
    expect(f.calls).toHaveLength(2);
  });
});
