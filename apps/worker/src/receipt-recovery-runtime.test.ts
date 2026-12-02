import { createHmac, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createNormalizedStoreUnit, currentNormalizedProposalContext,
  type NormalizedProposalContext, type PlatformStore, type TrustedEvidenceLookup, type TrustedNormalizedEvidence,
} from '@anygrok/db';
import {
  accountBalance, applyTrustedReceiptTransition, assertLedgerInvariant, createInitialState, digest,
  receiptInboxKey, replayHeldReceipt, signedReceiptEvidenceId,
  type DomainRecord, type EngineDependencies, type EvidenceAuthority, type EvidenceInput, type PlatformState,
} from '@anygrok/domain';
import { canonical } from '../../../packages/domain/src/utils.js';
import { receiptRecoveryFixture } from '../../../packages/domain/src/fixtures/receipt-recovery.js';
import { runReceiptRecoveryOnce, type ReceiptRecoveryOptions } from './receipt-recovery-runtime.js';

const proofKinds = ['native_debit_receipt', 'attempt_receipt', 'revenue_basis', 'attempt_metering', 'supply_eligibility', 'related_party_clearance'];
function immutable(e: TrustedNormalizedEvidence): DomainRecord {
  return { kind: e.kind, subject_id: e.subjectId, target_digest: e.targetDigest!, payload: e.payload, payload_digest: e.payloadDigest, environment: e.environment, instance: e.instance, epoch: e.epoch, issued_at: e.issuedAt, expires_at: e.expiresAt, source_ref: e.sourceRef, simulation: false };
}
interface TransactionCall { before: PlatformState; after: PlatformState; context: NormalizedProposalContext | undefined; }
function fakeStore(state: PlatformState) {
  const calls: TransactionCall[] = [];
  let inCallback = false, reads = 0;
  const hooks: { beforeTransaction?: () => void; error?: Error } = {};
  const store: PlatformStore = {
    async read() { reads++; return structuredClone(state); },
    async transaction(fn) {
      hooks.beforeTransaction?.();
      if (hooks.error) throw hooks.error;
      const before = structuredClone(state), after = structuredClone(before);
      inCallback = true;
      try {
        const result = fn(after);
        expect(result).not.toBeInstanceOf(Promise);
        calls.push({ before, after: structuredClone(after), context: currentNormalizedProposalContext() });
        Object.assign(state, structuredClone(after));
        return structuredClone(result);
      } finally { inCallback = false; }
    },
    async close() {},
  };
  return { store, calls, hooks, inCallback: () => inCallback, reads: () => reads };
}
function fixture(options: Parameters<typeof receiptRecoveryFixture>[0] = {}) {
  const f = receiptRecoveryFixture(options), registry = new Map<string, TrustedNormalizedEvidence>();
  // Resolve issued originals BEFORE any aggregate receipt arrives, using the fixture's real offline verifier.
  for (const kind of proofKinds) {
    const p = f.proof(kind), r = p.evidence;
    const e: TrustedNormalizedEvidence = { id: r.evidence_id!, kind: r.kind, subjectId: r.subject_id, targetDigest: r.target_digest, payload: structuredClone(r.payload), payloadDigest: digest(r.payload), issuer: f.authority.authorityId, method: f.authority.method, environment: r.environment, instance: r.instance ?? null, epoch: r.epoch ?? null, sourceRef: r.source_ref, issuedAt: r.issued_at, expiresAt: r.expires_at, revokedAt: null, rawDigest: p.rawDigest, eventId: p.eventId };
    expect(f.authority.verify(immutable(e))).toBe(true);
    registry.set(e.id, structuredClone(e));
  }
  const memory = fakeStore(f.state), lookedUp: string[] = [];
  const lookup: TrustedEvidenceLookup = async id => {
    expect(memory.inCallback()).toBe(false);
    lookedUp.push(id);
    return registry.has(id) ? structuredClone(registry.get(id)!) : undefined;
  };
  const ready = () => { f.support(); f.apply('attempt_receipt'); f.apply('native_debit_receipt'); };
  const source = (kind = 'attempt_receipt') => registry.get(f.proof(kind).evidence.evidence_id!)!;
  return { ...f, ...memory, registry, lookedUp, lookup, ready, source, run: (options: Partial<ReceiptRecoveryOptions> = {}) => runReceiptRecoveryOnce(memory.store, f.deps, { lookup, ...options }) };
}
function journals(state: PlatformState, kind: string) { return Object.values(state.journals).filter(j => j.kind === kind); }
function sourceAuthority(e: TrustedNormalizedEvidence): EvidenceAuthority {
  return { authorityId: e.issuer, environment: e.environment, method: e.method, allowedKinds: [e.kind], ...(e.instance ? { instance: e.instance } : {}), ...(e.epoch ? { epoch: e.epoch } : {}), verify: r => digest(r) === digest(immutable(e)) };
}
function sourceInput(e: TrustedNormalizedEvidence): EvidenceInput {
  return { evidence_id: e.id, kind: e.kind, subject_id: e.subjectId, target_digest: e.targetDigest!, payload: structuredClone(e.payload), environment: e.environment, ...(e.instance ? { instance: e.instance } : {}), ...(e.epoch ? { epoch: e.epoch } : {}), issued_at: e.issuedAt, expires_at: e.expiresAt, source_ref: e.sourceRef, simulation: false };
}

describe('independently verified bounded original receipt recovery runtime', () => {
  it('attempt before debit remains unchanged, then recovers the SAME signed attempt once after real debit arrival', async () => {
    const f = fixture(); f.support(); const first = f.apply('attempt_receipt');
    expect(first.status).toBe('held'); expect(f.state.attempts[f.attemptId]).toBeUndefined();
    expect(await f.run()).toMatchObject({ selected: 0, replayed: 0 }); expect(f.calls).toHaveLength(0); expect(f.lookedUp).toEqual([]);
    f.apply('native_debit_receipt'); const debitIds = journals(f.state, 'consumption_mirror').map(j => j.journal_id), caseIds = Object.keys(f.state.reconciliationCases);
    expect(await f.run()).toEqual({ selected: 1, replayed: 1, accepted: 1, held: 0, blocked: 0, skipped: 0 });
    expect(f.state.attempts[f.attemptId]!.evidence_id).toBe(first.receipt_id); expect(f.lookedUp).toEqual([first.receipt_id]);
    expect(journals(f.state, 'consumption_mirror').map(j => j.journal_id)).toEqual(debitIds);
    expect(Object.keys(f.state.reconciliationCases)).toEqual(caseIds); expect(f.state.reconciliationCases[caseIds[0]!]!.status).toBe('resolved');
    const after = canonical(f.state); expect(await f.run()).toMatchObject({ selected: 0 }); expect(canonical(f.state)).toBe(after); expect(f.calls).toHaveLength(1); assertLedgerInvariant(f.state);
  });

  it('a genuinely changed but still missing metering dependency reuses the held case and stops unchanged retries', async () => {
    const f = fixture(); f.apply('attempt_receipt'); const cases = Object.keys(f.state.reconciliationCases); f.apply('native_debit_receipt');
    expect(await f.run()).toMatchObject({ selected: 1, held: 1, replayed: 1 }); expect(f.state.attempts[f.attemptId]).toBeUndefined();
    expect(Object.keys(f.state.reconciliationCases)).toEqual(cases); expect(f.state.reconciliationCases[cases[0]!]!.failure_history).toHaveLength(2);
    const before = canonical(f.state); await f.run(); expect(canonical(f.state)).toBe(before); expect(f.calls).toHaveLength(1);
    f.support(); expect(await f.run()).toMatchObject({ accepted: 1 }); expect(f.calls).toHaveLength(2);
  });

  it('actual held revenue basis recovers original paid economics with exactly one earning and no second debit', async () => {
    const f = fixture(); f.support(); const original = f.apply('revenue_basis'); f.apply('native_debit_receipt'); f.apply('attempt_receipt');
    expect(original.status).toBe('held'); const debits = journals(f.state, 'consumption_mirror').map(j => j.journal_id);
    expect(await f.run()).toMatchObject({ accepted: 1 }); expect(journals(f.state, 'supply_earning')).toHaveLength(1); expect(Object.keys(f.state.earnings)).toHaveLength(1);
    expect(f.calls[0]!.context!.generatedIds.length).toBeGreaterThan(0);
    expect(accountBalance(f.state, f.supplier.supplierId!, 'payable_pending', f.policy.currency)).toBe('3');
    expect(journals(f.state, 'consumption_mirror').map(j => j.journal_id)).toEqual(debits); const after = canonical(f.state);
    await f.run(); expect(canonical(f.state)).toBe(after); expect(f.calls).toHaveLength(1); assertLedgerInvariant(f.state);
  });

  it('missing independent original stays blocked across ticks without a transaction, IDs, or new cases', async () => {
    const f = fixture(); f.ready(); f.registry.delete(f.source().id); const before = canonical(f.state), ids = f.counts().idCalls;
    for (let n = 0; n < 3; n++) expect(await f.run()).toMatchObject({ selected: 1, blocked: 1, replayed: 0 });
    expect(f.calls).toHaveLength(0); expect(canonical(f.state)).toBe(before); expect(f.counts().idCalls).toBe(ids);
  });

  it('lookup failure is blocked outside callbacks, while an unknown store persistence failure is not swallowed', async () => {
    const f = fixture(); f.ready(); const before = canonical(f.state);
    expect(await f.run({ lookup: async () => { expect(f.inCallback()).toBe(false); throw Error('OFFLINE_REGISTRY'); } })).toMatchObject({ blocked: 1 });
    expect(f.calls).toHaveLength(0); expect(canonical(f.state)).toBe(before); f.hooks.error = Error('PERSISTENCE_FAILURE');
    await expect(f.run()).rejects.toThrow('PERSISTENCE_FAILURE'); expect(canonical(f.state)).toBe(before);
  });

  it('rejects independent raw ID, issuer, namespace, event, payload, target, method, source and subject substitution', async () => {
    const changes: ((e: TrustedNormalizedEvidence) => void)[] = [
      e => { e.id = randomUUID(); }, e => { e.rawDigest = digest('other-raw'); }, e => { delete e.rawDigest; },
      e => { e.issuer = 'other-issuer'; }, e => { e.environment = 'other-env'; }, e => { e.instance = 'other-instance'; }, e => { e.epoch = '2'; },
      e => { e.instance = null; }, e => { e.eventId = 'other-event'; }, e => { delete e.eventId; }, e => { e.subjectId = 'other-subject'; },
      e => { e.kind = 'native_debit_receipt'; }, e => { e.payload.outcome = 'failed'; }, e => { e.payloadDigest = digest('other-payload'); },
      e => { e.targetDigest = digest('other-target'); }, e => { e.sourceRef = 'other-source'; }, e => { e.method = 'human_attestation'; },
    ];
    for (const change of changes) {
      const f = fixture(); f.ready(); change(f.source()); const before = canonical(f.state);
      expect(await f.run()).toMatchObject({ blocked: 1, replayed: 0 }); expect(f.calls).toHaveLength(0); expect(canonical(f.state)).toBe(before);
    }
  });

  it('rejects current expired, revoked, future-issued and invalid independent time evidence', async () => {
    for (const field of ['expired', 'revoked', 'future', 'invalid_issue', 'invalid_expiry']) {
      const f = fixture(); f.ready(); const source = f.source();
      if (field === 'expired') f.clock(source.expiresAt); if (field === 'revoked') source.revokedAt = f.deps.now();
      if (field === 'future') source.issuedAt = '2027-01-01T00:00:00.000Z'; if (field === 'invalid_issue') source.issuedAt = 'not-time'; if (field === 'invalid_expiry') source.expiresAt = 'not-time';
      const before = canonical(f.state); expect(await f.run()).toMatchObject({ blocked: 1 }); expect(f.calls).toHaveLength(0); expect(canonical(f.state)).toBe(before);
    }
  });

  it('cached verified flags cannot authorize altered original payload, raw digest, receipt digest or revocation', async () => {
    for (const field of ['payload', 'raw', 'receipt_digest', 'revoked', 'status', 'simulation']) {
      const f = fixture(); f.ready(); const original = f.state.evidenceRecords[f.source().id]!;
      if (field === 'payload') (original.payload as DomainRecord).outcome = 'failed'; if (field === 'raw') original.source_raw_digest = digest('other-raw');
      if (field === 'receipt_digest') original.receipt_digest = digest('other-receipt'); if (field === 'revoked') original.revoked_at = f.deps.now();
      if (field === 'status') original.status = 'revoked'; if (field === 'simulation') original.simulation = true;
      const before = canonical(f.state); expect(await f.run()).toMatchObject({ blocked: 1 }); expect(f.calls).toHaveLength(0); expect(canonical(f.state)).toBe(before);
    }
  });

  it('derives issuer/environment/full instance-epoch scopes per original event, including legacy null namespace', async () => {
    const state = createInitialState({ demo: false, now: '2026-12-02T08:00:00.000Z' }), deps: EngineDependencies = { environment: 'synthetic', demo: false, now: () => state.createdAt, id: randomUUID };
    const registry = new Map<string, TrustedNormalizedEvidence>(), key = Buffer.from('receipt-runtime-offline-scope-fixture-only');
    for (const [issuer, environment, instance, epoch] of [['issuer-A', 'synthetic', 'A', '1'], ['issuer-A', 'synthetic', 'A', '2'], ['issuer-A', 'synthetic', 'B', '1'], ['issuer-B', 'synthetic', null, null], ['issuer-A', 'other-env', 'A', '1']] as const) {
      const eventId = 'same-original-event', id = signedReceiptEvidenceId(issuer, environment, eventId, 'attempt_receipt', instance ?? undefined, epoch ?? undefined), input: EvidenceInput = { evidence_id: id, kind: 'attempt_receipt', subject_id: 'missing-request', target_digest: digest('target'), payload: { original: 'scope-fixture' }, environment, ...(instance ? { instance } : {}), ...(epoch ? { epoch } : {}), issued_at: state.createdAt, expires_at: '2027-02-01T00:00:00.000Z', source_ref: issuer + '/' + String(instance) + '/' + String(epoch), simulation: false };
      const proof: TrustedNormalizedEvidence = { id, kind: input.kind, subjectId: input.subject_id, targetDigest: input.target_digest, payload: input.payload, payloadDigest: digest(input.payload), issuer, environment, instance, epoch, method: 'native_http_verifier', sourceRef: input.source_ref, issuedAt: input.issued_at, expiresAt: input.expires_at, revokedAt: null, eventId, rawDigest: digest(input) };
      const bytes = canonical(immutable(proof)), signature = createHmac('sha256', key).update(bytes).digest('hex');
      applyTrustedReceiptTransition(state, deps, { evidence: input, eventId, rawDigest: proof.rawDigest!, authority: { ...sourceAuthority(proof), verify: r => createHmac('sha256', key).update(canonical(r)).digest('hex') === signature } });
      registry.set(id, structuredClone(proof));
    }
    state.logicalRequests['missing-request'] = { logical_request_id: 'missing-request', new_dependency: true };
    const f = fakeStore(state), calls: string[] = [];
    const result = await runReceiptRecoveryOnce(f.store, deps, { lookup: async id => { expect(f.inCallback()).toBe(false); calls.push(id); return structuredClone(registry.get(id)!); } });
    expect(result).toMatchObject({ selected: 4, replayed: 4, held: 4 }); expect(f.calls).toHaveLength(4); expect(new Set(calls).size).toBe(4);
    expect(calls.every(id => registry.get(id)!.environment === 'synthetic')).toBe(true); expect(new Set(f.calls.map(c => c.context!.receiptMetadata!.eventId))).toEqual(new Set(['same-original-event']));
    expect(Object.keys(state.attempts)).toHaveLength(0);
  });

  it('preserves an existing legacy inbox key while comparing its exact original nonlegacy namespace', async () => {
    const f = fixture(); f.support(); f.apply('attempt_receipt');
    const full = f.key('attempt_receipt'), legacy = receiptInboxKey(f.scope.authorityId, f.scope.environment, f.source().eventId!);
    f.state.serviceInbox[legacy] = { ...f.state.serviceInbox[full]!, inbox_id: legacy }; delete f.state.serviceInbox[full]; f.apply('native_debit_receipt');
    expect(await f.run()).toMatchObject({ accepted: 1 }); expect(f.state.serviceInbox[legacy]!.status).toBe('accepted'); expect(f.state.serviceInbox[full]).toBeUndefined();
    expect(f.calls[0]!.context!.input!.body).toEqual({ inbox_key: legacy });
  });

  it('accepted original receipts are not reselected even after relevant dependencies change', async () => {
    const f = fixture(); f.full(); f.state.logicalRequests[f.requestId]!.billing_status = 'changed';
    expect(await f.run()).toMatchObject({ selected: 0, replayed: 0 }); expect(f.lookedUp).toEqual([]); expect(f.calls).toHaveLength(0);
  });

  it('unrelated audit/case/clock metadata and other requests never schedule a transaction', async () => {
    const f = fixture(); f.apply('attempt_receipt'); f.state.revision = '99'; f.state.audit.push({ irrelevant: true }); f.state.logicalRequests.other = { consumer_id: 'other' };
    Object.values(f.state.reconciliationCases)[0]!.revision = '999'; f.state.evidenceRecords[f.source().id]!.verified_at = '2099-01-01T00:00:00.000Z';
    f.clock('2026-12-03T00:00:00.000Z'); const before = canonical(f.state);
    expect(await f.run()).toMatchObject({ selected: 0 }); expect(f.lookedUp).toEqual([]); expect(f.calls).toHaveLength(0); expect(canonical(f.state)).toBe(before);
  });

  it('obeys a deterministic explicit limit of one original event per transaction', async () => {
    const f = fixture(); f.apply('revenue_basis'); f.apply('attempt_receipt'); f.apply('native_debit_receipt');
    const result = await f.run({ limit: 1 }); expect(result.selected).toBe(1); expect(f.lookedUp).toHaveLength(1); expect(f.calls).toHaveLength(1);
    const changed = Object.entries(f.calls[0]!.after.serviceInbox).filter(([id, row]) => canonical(row) !== canonical(f.calls[0]!.before.serviceInbox[id]));
    expect(changed).toHaveLength(1); expect(f.calls[0]!.context!.input!.body).toEqual({ inbox_key: changed[0]![0] });
  });

  it('defaults to at most twenty independent lookups and twenty original-event transactions', async () => {
    const f = fixture(); f.ready(); const original = f.source(), evidence = sourceInput(original);
    for (let n = 0; n < 24; n++) {
      const eventId = 'bounded-event/' + String(n).padStart(2, '0'), id = signedReceiptEvidenceId(original.issuer, original.environment, eventId, original.kind, original.instance!, original.epoch!), source = { ...structuredClone(original), id, eventId, sourceRef: 'bounded-source/' + n, rawDigest: digest({ eventId }) };
      const input = { ...evidence, evidence_id: id, source_ref: source.sourceRef };
      // Same original missing request proof, each independently authenticated immutable envelope.
      input.subject_id = 'bounded-request/' + n; source.subjectId = input.subject_id;
      applyTrustedReceiptTransition(f.state, f.deps, { evidence: input, eventId, rawDigest: source.rawDigest, authority: sourceAuthority(source) });
      f.state.logicalRequests[input.subject_id] = { logical_request_id: input.subject_id, dependency_arrived: true }; f.registry.set(id, source);
    }
    const result = await f.run(); expect(result.selected).toBe(20); expect(f.lookedUp).toHaveLength(20); expect(f.calls).toHaveLength(20);
    expect(new Set(f.calls.map(c => (c.context!.input!.body as DomainRecord).inbox_key)).size).toBe(20);
  });

  it('requires independent lookup and rejects invalid/unbounded limits or caller-facts/force options before reading', async () => {
    const f = fixture();
    for (const options of [{}, { lookup: f.lookup, limit: 0 }, { lookup: f.lookup, limit: -1 }, { lookup: f.lookup, limit: 21 }, { lookup: f.lookup, limit: 1.5 }, { lookup: f.lookup, limit: Infinity }, { lookup: f.lookup, force: true }, { lookup: f.lookup, facts: {} }]) {
      await expect(runReceiptRecoveryOnce(f.store, f.deps, options as ReceiptRecoveryOptions)).rejects.toThrow(/RECEIPT_REPLAY_(CONFIG_REQUIRED|LIMIT_INVALID)/);
    }
    await expect(runReceiptRecoveryOnce(f.store, { ...f.deps, environment: '' }, { lookup: f.lookup })).rejects.toThrow('RECEIPT_REPLAY_CONFIG_REQUIRED');
    expect(f.reads()).toBe(0); expect(f.calls).toHaveLength(0);
  });

  it('captures a typed original proposal, frozen now and exact IDs that replay the real domain result and normalized unit', async () => {
    const f = fixture(); f.ready(); const at = f.deps.now(); await f.run(); const call = f.calls[0]!, p = call.context!, source = f.source();
    expect(p).toMatchObject({ kind: 'receipt_replay', subjectId: source.subjectId, actorSessionId: null, operationId: null, evidenceId: source.id, evidenceIds: [source.id], occurredAt: at, input: { params: {}, query: {}, headers: {}, body: { inbox_key: f.key('attempt_receipt') } }, receiptMetadata: { eventId: source.eventId, rawDigest: source.rawDigest, authorityId: source.issuer } });
    expect(p.generatedIds).toEqual([]); expect(Object.keys(p.input!.body as object)).toEqual(['inbox_key']);
    let cursor = 0; const after = structuredClone(call.before);
    replayHeldReceipt(after, { ...f.deps, now: () => p.occurredAt, id: () => p.generatedIds[cursor++]! }, f.key('attempt_receipt'), { evidence: sourceInput(source), eventId: source.eventId!, rawDigest: source.rawDigest! }, sourceAuthority(source));
    expect(cursor).toBe(p.generatedIds.length); expect(after).toEqual(call.after);
    const unit = createNormalizedStoreUnit(call.before, call.after, { environment: f.scope.environment, expectedRevision: call.before.revision, issuedAt: at, expiresAt: new Date(Date.parse(at) + 30000).toISOString() });
    expect(unit.changes.some(c => c.table === 'request_attempt_evidence')).toBe(true); expect(unit.changes.some(c => ['journals', 'journal_lines', 'billing_mirrors'].includes(c.table))).toBe(false);
    expect(unit).toEqual(createNormalizedStoreUnit(call.before, after, { environment: f.scope.environment, expectedRevision: call.before.revision, issuedAt: at, expiresAt: new Date(Date.parse(at) + 30000).toISOString() }));
  });

  it('rechecks aggregate revocation inside the synchronous transaction without creating a case', async () => {
    const f = fixture(); f.ready(); const cases = Object.keys(f.state.reconciliationCases);
    f.hooks.beforeTransaction = () => { f.state.evidenceRecords[f.source().id]!.revoked_at = f.deps.now(); };
    expect(await f.run()).toMatchObject({ blocked: 1, replayed: 0 }); expect(f.state.attempts[f.attemptId]).toBeUndefined(); expect(Object.keys(f.state.reconciliationCases)).toEqual(cases);
    expect(f.calls).toHaveLength(1); expect(f.calls[0]!.after).toEqual(f.calls[0]!.before); expect(f.calls[0]!.context!.generatedIds).toEqual([]);
  });

  it('captures now after lookup and blocks a receipt expiring during independent registry work', async () => {
    const f = fixture(); f.ready(); const lookup: TrustedEvidenceLookup = async id => { const e = await f.lookup(id); f.clock(e!.expiresAt); return e; };
    expect(await f.run({ lookup })).toMatchObject({ blocked: 1 }); expect(f.calls).toHaveLength(0); expect(f.state.attempts[f.attemptId]).toBeUndefined();
  });

  it('does not import evidence or replay when the store independently handled that event before the transaction', async () => {
    const f = fixture(); f.ready();
    f.hooks.beforeTransaction = () => { f.state.serviceInbox[f.key('attempt_receipt')]!.status = 'accepted'; };
    expect(await f.run()).toMatchObject({ skipped: 1, replayed: 0 }); expect(f.calls).toHaveLength(1); expect(f.calls[0]!.after).toEqual(f.calls[0]!.before);
    expect(f.calls[0]!.context!.generatedIds).toEqual([]);
  });

  it('legacy held rows get a single no-effect dependency baseline, not fabricated new economics', async () => {
    const f = fixture(); f.apply('attempt_receipt'); delete f.state.serviceInbox[f.key('attempt_receipt')]!.dependency_digest;
    const cases = Object.keys(f.state.reconciliationCases), ids = f.counts().idCalls;
    expect(await f.run()).toMatchObject({ selected: 1, replayed: 1, held: 1 }); expect(f.state.attempts[f.attemptId]).toBeUndefined();
    expect(Object.keys(f.state.reconciliationCases)).toEqual(cases); expect(f.counts().idCalls).toBe(ids); expect(f.calls[0]!.context!.generatedIds).toEqual([]);
    await f.run(); expect(f.calls).toHaveLength(1);
  });
});
