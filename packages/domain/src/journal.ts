import type { DomainRecord, EngineDependencies, PlatformState } from './types.js';
import { add, D, DEMO_IDS, decimal, positive } from './money.js';
import { assert, digest, str } from './utils.js';
import { financialPolicy } from './financial-policy.js';
import { assertEvidenceRecords } from './evidence-registry.js';
export interface JournalLine {
    account: string;
    owner: string;
    side: 'debit' | 'credit';
    normal: 'debit' | 'credit';
    amount: string;
    nonnegative?: boolean;
}
export interface JournalCommand {
    businessKey: string;
    kind: string;
    currency: string;
    sourceId: string;
    lines: JournalLine[];
    simulation: boolean;
    policyId?: string;
    evidenceIds?: string[];
    approvalIds?: string[];
}
export function accountBalance(state: PlatformState, owner: string, code: string, currency: string): string { return String(state.ledgerAccounts[JSON.stringify([owner, code, currency])]?.balance ?? '0'); }
/** Trusted local builder. No client command exposes journals, account ids or partitions. */
export function postJournal(state: PlatformState, command: JournalCommand, deps: EngineDependencies): DomainRecord {
    const fixture = state.demo && deps.demo && command.simulation && command.currency === DEMO_IDS.currency && !command.policyId;
    const policy = fixture ? null : financialPolicy(state, deps, command.policyId ?? '');
    assert(fixture || policy && command.simulation === state.demo && command.currency === policy.currency, 'LEDGER_PRODUCTION_POLICY_UNAPPROVED', 503);
    if (!fixture) {
        assert(command.evidenceIds && command.evidenceIds.length > 0, 'JOURNAL_EVIDENCE_REQUIRED', 503);
        for (const id of command.evidenceIds) {
            const evidence = state.evidenceRecords[id];
            assert(evidence && evidence.kind !== 'usage_observation' && evidence.kind !== 'manual_approval' && evidence.kind !== 'aggregate_reconciliation', 'JOURNAL_FACT_REQUIRED', 503);
            assertEvidenceRecords(state, { ids: [id], kind: str(evidence, 'kind'), subjectId: str(evidence, 'subject_id'), now: deps.now(), ...(deps.environment ? {environment: deps.environment} : {}), allowSimulation: state.demo, methods: ['provider_signature','native_http_verifier','independent_reconciliation'] });
        }
    }
    assert(command.lines.length >= 2, 'UNBALANCED_JOURNAL', 422);
    const frozen = { ...command, lines: command.lines.map(l => ({ ...l, amount: positive(l.amount, policy?.ledgerScale ?? 12) })) };
    const hash = digest(frozen);
    const existing = Object.values(state.journals).find(j => j.business_key === command.businessKey);
    if (existing) {
        assert(existing.digest === hash, 'IDEMPOTENCY_CONFLICT');
        return existing;
    }
    const debits = add(...frozen.lines.filter(l => l.side === 'debit').map(l => l.amount));
    const credits = add(...frozen.lines.filter(l => l.side === 'credit').map(l => l.amount));
    assert(new D(debits).eq(credits) && new D(debits).gt(0), 'UNBALANCED_JOURNAL', 422);
    const projections = new Map<string, DomainRecord>();
    for (const line of frozen.lines) {
        const key = JSON.stringify([line.owner, line.account, command.currency]);
        const current = projections.get(key) ?? structuredClone(state.ledgerAccounts[key] ?? { account_id: deps.id(), owner: line.owner, code: line.account, currency: command.currency, normal_side: line.normal, nonnegative_required: line.nonnegative ?? false, balance: '0', revision: '0' });
        assert(current.normal_side === line.normal && (!Object.hasOwn(state.ledgerAccounts, key) || current.nonnegative_required === (line.nonnegative ?? false)), 'ACCOUNT_POLICY_MISMATCH', 422);
        current.balance = decimal(new D(str(current, 'balance')).plus(line.side === line.normal ? line.amount : '-' + line.amount).toFixed(), 12, true);
        current.revision = (BigInt(str(current, 'revision')) + 1n).toString();
        projections.set(key, current);
    }
    for (const current of projections.values())
        assert(current.nonnegative_required !== true || new D(str(current, 'balance')).gte(0), 'INSUFFICIENT_FUNDS', 422);
    const id = deps.id();
    const record: DomainRecord = { journal_id: id, business_key: command.businessKey, digest: hash, kind: command.kind, currency: command.currency, source_id: command.sourceId, lines: frozen.lines.map(l => ({ ...l })), status: 'posted', posted_at: deps.now(), simulation: command.simulation, policy_id: command.policyId ?? null, evidence_ids: command.evidenceIds ?? [], approval_ids: command.approvalIds ?? [] };
    for (const [key, projection] of projections)
        state.ledgerAccounts[key] = projection;
    state.journals[id] = record;
    return record;
}
export function assertLedgerInvariant(state: PlatformState): void {
    const sums = new Map<string, string>();
    for (const j of Object.values(state.journals)) {
        const lines = j.lines as unknown as JournalLine[];
        assert(new D(add(...lines.filter(l => l.side === 'debit').map(l => l.amount))).eq(add(...lines.filter(l => l.side === 'credit').map(l => l.amount))), 'UNBALANCED_JOURNAL');
        for (const l of lines) {
            const key = JSON.stringify([l.owner, l.account, j.currency]);
            sums.set(key, add(sums.get(key) ?? '0', l.side === l.normal ? l.amount : '-' + l.amount));
        }
    }
    for (const key of sums.keys()) assert(state.ledgerAccounts[key], 'LEDGER_PROJECTION_MISSING');
    for (const [key, a] of Object.entries(state.ledgerAccounts))
        assert(new D(str(a, 'balance')).eq(sums.get(key) ?? '0'), 'LEDGER_PROJECTION_MISMATCH');
    for (const lot of Object.values(state.fundingLots))
        assert(new D(str(lot, 'initial')).eq(add(...['consumed', 'refund_reserved', 'refunded', 'expired', 'remaining'].map(k => str(lot, k)))), 'FUNDING_LOT_CONSERVATION');
}

