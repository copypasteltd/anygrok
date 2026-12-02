import {
  captureNormalizedId, withNormalizedProposalContext,
  type NormalizedProposalContext, type PlatformStore,
  type TrustedEvidenceLookup, type TrustedNormalizedEvidence,
} from '@anygrok/db';
import {
  digest, listHeldReceiptKeys, PlatformError, receiptInboxKey, replayHeldReceipt,
  type DomainRecord, type EngineDependencies, type EvidenceAuthority, type HeldReceiptScope,
  type IndependentlyResolvedReceipt, type PlatformState,
} from '@anygrok/domain';

export interface ReceiptRecoveryOptions {
  /** Mandatory independent, authenticated original-receipt registry. Never resolve from the aggregate. */
  lookup: TrustedEvidenceLookup;
  limit?: number;
}
export interface ReceiptRecoveryResult {
  selected: number;
  replayed: number;
  accepted: number;
  held: number;
  blocked: number;
  skipped: number;
}
const maximum = 20;
const sha = /^sha256:[a-f0-9]{64}$/;
const methods = new Set(['provider_signature', 'native_http_verifier', 'independent_reconciliation']);
const immutableFields = ['kind', 'subject_id', 'target_digest', 'payload', 'payload_digest', 'environment', 'instance', 'epoch', 'issued_at', 'expires_at', 'source_ref', 'simulation'] as const;

/** Scope is derived from the original record, never worker options or a replacement event. */
function originalScope(state: PlatformState, key: string, environment: string): HeldReceiptScope | undefined {
  const row = state.serviceInbox[key];
  if (!key.startsWith('signed-receipt/') || row?.status !== 'held' || typeof row.receipt_id !== 'string') return;
  const original = state.evidenceRecords[row.receipt_id];
  if (!original || original.evidence_id !== row.receipt_id || original.environment !== environment ||
      typeof original.issuer_id !== 'string' || !original.issuer_id || original.issuer_id !== row.authority_id ||
      typeof original.kind !== 'string' || typeof original.subject_id !== 'string' ||
      typeof original.target_digest !== 'string' || typeof original.issued_at !== 'string' ||
      typeof original.expires_at !== 'string' || typeof original.source_ref !== 'string' ||
      !original.payload || typeof original.payload !== 'object' || Array.isArray(original.payload)) return;
  const instance = original.instance ?? null, epoch = original.epoch ?? null;
  if (instance === null && epoch === null) return { authorityId: original.issuer_id, environment };
  if (typeof instance !== 'string' || !instance || typeof epoch !== 'string' || !epoch) return;
  return { authorityId: original.issuer_id, environment, instance, epoch };
}
function selected(state: PlatformState, key: string, environment: string): boolean {
  const scope = originalScope(state, key, environment);
  return !!scope && listHeldReceiptKeys(state, scope, maximum).includes(key);
}
function candidates(state: PlatformState, environment: string, limit: number): string[] {
  const scopes = new Map<string, HeldReceiptScope>();
  for (const key of Object.keys(state.serviceInbox)) {
    const scope = originalScope(state, key, environment);
    if (scope) scopes.set(JSON.stringify([scope.authorityId, scope.environment, scope.instance ?? null, scope.epoch ?? null]), scope);
  }
  const keys = new Set<string>();
  for (const scope of scopes.values()) for (const key of listHeldReceiptKeys(state, scope, maximum)) keys.add(key);
  return [...keys].sort().slice(0, limit);
}
function immutableSource(source: TrustedNormalizedEvidence): DomainRecord {
  return {
    kind: source.kind, subject_id: source.subjectId, target_digest: source.targetDigest!,
    payload: structuredClone(source.payload), payload_digest: source.payloadDigest,
    environment: source.environment, instance: source.instance, epoch: source.epoch,
    issued_at: new Date(source.issuedAt).toISOString(), expires_at: new Date(source.expiresAt).toISOString(),
    source_ref: source.sourceRef, simulation: false,
  };
}
/** The aggregate is a comparison target, not proof. Every authority fact comes from this tick's lookup. */
function originalMatches(state: PlatformState, key: string, source: TrustedNormalizedEvidence, environment: string, at: string): boolean {
  try {
    const row = state.serviceInbox[key], original = row && typeof row.receipt_id === 'string' ? state.evidenceRecords[row.receipt_id] : undefined;
    const now = Date.parse(at), issued = Date.parse(source.issuedAt), expires = Date.parse(source.expiresAt);
    if (!row || !original || row.status !== 'held' || source.id !== row.receipt_id || original.evidence_id !== source.id ||
        source.environment !== environment || !methods.has(source.method) || source.revokedAt !== null ||
        !Number.isFinite(now) || !Number.isFinite(issued) || !Number.isFinite(expires) || issued > now || expires <= now || issued >= expires ||
        !sha.test(source.rawDigest ?? '') || !sha.test(source.targetDigest ?? '') || !sha.test(source.payloadDigest) ||
        !source.eventId || source.eventId.length > 200 || row.event_id !== source.eventId || row.raw_digest !== source.rawDigest ||
        row.authority_id !== source.issuer || original.issuer_id !== source.issuer || original.verification_method !== source.method ||
        original.status !== 'verified' || original.revoked_at !== null || original.simulation !== false ||
        row.simulation === true || digest(source.payload) !== source.payloadDigest ||
        original.source_raw_digest !== undefined && original.source_raw_digest !== source.rawDigest) return false;
    const ns: { instance?: string; epoch?: string } | undefined = source.instance === null && source.epoch === null ? {} :
      typeof source.instance === 'string' && source.instance && typeof source.epoch === 'string' && source.epoch ? { instance: source.instance, epoch: source.epoch } : undefined;
    if (!ns) return false;
    const full = receiptInboxKey(source.issuer, environment, source.eventId, ns.instance, ns.epoch);
    const legacy = receiptInboxKey(source.issuer, environment, source.eventId);
    if (key !== full && key !== legacy) return false;
    const immutable = immutableSource(source), stored: DomainRecord = {};
    for (const field of immutableFields) stored[field] = original[field] ?? null;
    const fingerprint = digest(immutable);
    if (digest(stored) !== fingerprint || original.receipt_digest !== fingerprint ||
        row.receipt_digest !== undefined && row.receipt_digest !== fingerprint) return false;
    // Legacy inbox rows may omit denormalized metadata; present metadata must still match the original.
    for (const field of ['environment', 'instance', 'epoch', 'subject_id', 'kind', 'target_digest'] as const) {
      if (row[field] !== undefined && row[field] !== immutable[field]) return false;
    }
    return true;
  } catch { return false; }
}
function resolvedSource(source: TrustedNormalizedEvidence): { proof: IndependentlyResolvedReceipt; authority: EvidenceAuthority } {
  const expected = immutableSource(source), fingerprint = digest(expected);
  return {
    proof: {
      evidence: {
        evidence_id: source.id, kind: source.kind, subject_id: source.subjectId, target_digest: source.targetDigest!,
        payload: structuredClone(source.payload), environment: source.environment,
        ...(source.instance === null ? {} : { instance: source.instance }),
        ...(source.epoch === null ? {} : { epoch: source.epoch }),
        issued_at: source.issuedAt, expires_at: source.expiresAt, source_ref: source.sourceRef, simulation: false,
      },
      eventId: source.eventId!, rawDigest: source.rawDigest!,
    },
    authority: {
      authorityId: source.issuer, method: source.method, environment: source.environment, allowedKinds: [source.kind],
      ...(source.instance === null ? {} : { instance: source.instance }),
      ...(source.epoch === null ? {} : { epoch: source.epoch }),
      verify: receipt => digest(receipt) === fingerprint,
    },
  };
}

/**
 * Bounded recovery of changed held ORIGINAL events. No synthetic/default lookup, callback I/O,
 * replacement receipt, force flag, financial dispatch, or second debit is available here.
 * The root verifier must independently repeat lookup/current-authority validation before persistence.
 */
export async function runReceiptRecoveryOnce(store: PlatformStore, deps: EngineDependencies, options: ReceiptRecoveryOptions): Promise<ReceiptRecoveryResult> {
  if (!options || typeof options.lookup !== 'function' || !deps.environment ||
      Object.keys(options).some(key => key !== 'lookup' && key !== 'limit')) throw new PlatformError('RECEIPT_REPLAY_CONFIG_REQUIRED', 503);
  const limit = options.limit ?? maximum;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > maximum) throw new PlatformError('RECEIPT_REPLAY_LIMIT_INVALID', 422);
  const environment = deps.environment, keys = candidates(await store.read(), environment, limit);
  const total: ReceiptRecoveryResult = { selected: keys.length, replayed: 0, accepted: 0, held: 0, blocked: 0, skipped: 0 };
  for (const key of keys) {
    const current = await store.read();
    if (!selected(current, key, environment)) { total.skipped++; continue; }
    const evidenceId = current.serviceInbox[key]!.receipt_id as string;
    let source: TrustedNormalizedEvidence | undefined;
    // Source registry I/O is outside every store callback, and its returned object is detached.
    try { source = structuredClone(await options.lookup(evidenceId)); } catch { total.blocked++; continue; }
    const occurredAt = deps.now();
    if (!source || !originalMatches(current, key, source, environment, occurredAt)) { total.blocked++; continue; }
    const { proof, authority } = resolvedSource(source);
    const context: NormalizedProposalContext = {
      kind: 'receipt_replay', subjectId: source.subjectId, actorSessionId: null, operationId: null,
      input: { params: {}, query: {}, headers: {}, body: { inbox_key: key } },
      evidenceId: source.id, evidenceIds: [source.id], generatedIds: [], occurredAt,
      receiptMetadata: { eventId: source.eventId!, rawDigest: source.rawDigest!, authorityId: source.issuer },
    };
    try {
      const outcome = await withNormalizedProposalContext(context, () => store.transaction(state => {
        if (!selected(state, key, environment)) return { status: 'skipped' };
        if (!originalMatches(state, key, source!, environment, deps.now())) return { status: 'blocked' };
        return replayHeldReceipt(state, { ...deps, now: () => occurredAt, id: () => captureNormalizedId(deps.id()) }, key, proof, authority);
      }));
      if (outcome.status === 'skipped') total.skipped++;
      else if (outcome.status === 'blocked') total.blocked++;
      else { total.replayed++; if (outcome.status === 'accepted') total.accepted++; else total.held++; }
    } catch (error) {
      if (!(error instanceof PlatformError)) throw error;
      total.blocked++;
    }
  }
  return total;
}
