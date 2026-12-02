import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { currentNormalizedProposalContext, verifyRawEvidenceReceipt, type PlatformStore, type NormalizedProposalContext } from '@anygrok/db';
import { applyTrustedReceiptTransition, digest, type DomainRecord, type PlatformState } from '@anygrok/domain';
import { receiptRecoveryFixture } from '../../../packages/domain/src/fixtures/receipt-recovery.js';
import { createReceiptRecoveryRuntime, createServiceRuntime } from './service-runtime.js';

async function fixture() {
  const f = receiptRecoveryFixture(), key = generateKeyPairSync('ed25519'), p = f.proof('attempt_receipt'), evidence = p.evidence;
  const authority = { keyId: 'receipt-composition-key', issuer: f.authority.authorityId, environment: f.scope.environment, publicKey: key.publicKey, method: 'native_http_verifier' as const, allowedKinds: ['attempt_receipt'], validUntil: evidence.expires_at };
  const raw = Buffer.from(JSON.stringify({ schema_version: 'anygrok.evidence-receipt.v1', key_id: authority.keyId, event_id: p.eventId, ...evidence, evidence_id: undefined })), signature = sign(null, raw, key.privateKey).toString('base64url');
  const source = verifyRawEvidenceReceipt(raw, signature, f.scope.environment, [authority], f.deps.now());
  f.support(); applyTrustedReceiptTransition(f.state, f.deps, { evidence, eventId: source.eventId!, rawDigest: source.rawDigest!, authority: { ...f.authority, verify: receipt => digest(receipt.payload) === source.payloadDigest } }); f.apply('native_debit_receipt');
  let inTransaction = false; const proposals: (NormalizedProposalContext | undefined)[] = [], calls: string[] = [];
  const store: PlatformStore = { async read() { return structuredClone(f.state); }, async transaction(fn) { inTransaction = true; try { const draft = structuredClone(f.state), value = fn(draft); expect(value).not.toBeInstanceOf(Promise); proposals.push(currentNormalizedProposalContext()); Object.assign(f.state, draft); return structuredClone(value); } finally { inTransaction = false; } }, async close() {} };
  const fetcher: typeof fetch = async (url, init) => { expect(inTransaction).toBe(false); expect(init!.method).toBe('GET'); calls.push(String(url)); return new Response(JSON.stringify(String(url).endsWith('/ready') ? { environment: f.scope.environment, capability_kinds: ['attempt_receipt'], database: 'registry-readable' } : { raw_body_base64: raw.toString('base64'), signature, registered_at: f.deps.now() }), { headers: { 'content-type': 'application/json' } }); };
  const root = await mkdtemp(join(tmpdir(), 'anygrok-receipt-composition-')), file = join(root, 'approved-recovery.json');
  await writeFile(file, JSON.stringify({ schema_version: 1, endpoint: 'https://registry.example.test/source-evidence', environment: f.scope.environment, authorities: [{ ...authority, publicKey: key.publicKey.export({ type: 'spki', format: 'pem' }).toString() }] }));
  const env = { ANYGROK_ENVIRONMENT: f.scope.environment, RECOVERY_RECEIPT_CONFIG: file, RECOVERY_RECEIPT_TOKEN: 'SYNTHETIC_ONLY_NOT_VALID_06E976FE8B8A' };
  return { ...f, env, file, root, store, proposals, calls, fetcher, cleanup: () => rm(root, { recursive: true, force: true }) };
}

describe('actual receipt recovery startup composition', () => {
  it('missing config explicitly disables recovery without a lookup, state mutation or readiness claim', async () => {
    const f = await fixture(); try { const runtime = await createReceiptRecoveryRuntime(f.store, {}, { fetcher: f.fetcher }); expect(runtime.status).toBe('disabled'); await runtime.tick(); runtime.close(); expect(f.calls).toEqual([]); expect(f.proposals).toEqual([]); expect(f.state.attempts[f.attemptId]).toBeUndefined(); } finally { await f.cleanup(); }
  });
  it('partial or relative config fails closed before source fetch', async () => {
    const f = await fixture(); try { for (const env of [{ ANYGROK_ENVIRONMENT: f.scope.environment, RECOVERY_RECEIPT_CONFIG: f.file }, { ANYGROK_ENVIRONMENT: f.scope.environment, RECOVERY_RECEIPT_TOKEN: 'offline' }, { ...f.env, RECOVERY_RECEIPT_CONFIG: 'relative.json' }]) await expect(createReceiptRecoveryRuntime(f.store, env, { fetcher: f.fetcher })).rejects.toThrow(); expect(f.calls).toEqual([]); expect(f.proposals).toEqual([]); } finally { await f.cleanup(); }
  });
  it('awaits independent readiness before returning configured and executes one real original replay context', async () => {
    const f = await fixture(); try { const runtime = await createReceiptRecoveryRuntime(f.store, f.env, { now: f.deps.now, fetcher: f.fetcher }); expect(runtime.status).toBe('configured'); expect(f.calls).toEqual(['https://registry.example.test/source-evidence/ready']); expect(f.proposals).toEqual([]); expect(await runtime.tick()).toMatchObject({ accepted: 1, replayed: 1 }); expect(f.state.attempts[f.attemptId]!.evidence_id).toBe(f.proof('attempt_receipt').evidence.evidence_id); expect(f.proposals).toHaveLength(1); expect(f.proposals[0]!.kind).toBe('receipt_replay'); expect(f.proposals[0]!.input!.body).toEqual({ inbox_key: f.key('attempt_receipt') }); expect(await runtime.tick()).toMatchObject({ selected: 0 }); runtime.close(); await runtime.tick(); expect(f.calls).toHaveLength(2); } finally { await f.cleanup(); }
  });
  it('unreadable independent registry prevents startup even with complete public config', async () => {
    const f = await fixture(); try { await expect(createReceiptRecoveryRuntime(f.store, f.env, { now: f.deps.now, fetcher: async () => new Response(null, { status: 503 }) })).rejects.toThrow('ORIGINAL_RECEIPT_REGISTRY_NOT_READY'); expect(f.proposals).toEqual([]); expect(f.state.attempts[f.attemptId]).toBeUndefined(); } finally { await f.cleanup(); }
  });
  it('recovery credentials cannot cross into payment/notification/reconciliation service profiles', async () => {
    const f = await fixture(); try { for (const profile of ['payment', 'notification', 'reconciliation', 'observability']) await expect(createServiceRuntime(f.store, { ...f.env, WORKER_SERVICE_PROFILE: profile }, { fetcher: f.fetcher })).rejects.toThrow('Recovery credentials require local or native-read profile'); expect(f.calls).toEqual([]); } finally { await f.cleanup(); }
  });
});
