import { Context, coverage } from './context.js';
import {requestSupplyActivation} from './supply-lifecycle.js';
import { D, DEMO_IDS, add, demoMoney } from './money.js';
import { accountBalance, postJournal } from './journal.js';
import { releasePayout } from './commerce.js';
import { after, assert, bump, digest, object, required, str, strings, text, utc } from './utils.js';
import type { DomainRecord, EngineResult } from './types.js';
import {PlatformError} from './types.js';
export function operations(c: Context, op: string): EngineResult | undefined {
    const s = c.state, b = c.body;
    switch (op) {
        case 'listSupplyReviewQueue': return c.page('OpsQueueItem', Object.values(s.supplies).map(r => ({ target_type: 'supply', target_id: r.resource_id!, state: r.lifecycle!, revision: r.revision!, reason_codes: r.blocking_reasons!, binding_epoch: r.binding_epoch!, ownership_version_id: r.ownership_version_id! })));
        case 'decideSupply': {
            if(!s.demo)return requestSupplyActivation(c,required(s.supplies[c.input.params.id??'']),text(b.decision));
            c.demo();
            const row = required(s.supplies[c.input.params.id ?? '']);
            noSelf(c, row);
            assert(row.binding_epoch === b.binding_epoch, 'BINDING_EPOCH_MISMATCH');
            assert(['pending_review', 'active'].includes(str(row, 'lifecycle')), 'SUPPLY_STATE_CONFLICT');
            assert(!Object.values(s.operations).some(o => o.subject_id === row.resource_id && ['queued', 'running', 'result_unknown'].includes(str(o, 'status'))), 'OPERATION_IN_PROGRESS');
            const decision = text(b.decision);
            assert(['approve', 'reject', 'request_changes', 'suspend', 'resume'].includes(decision), 'INVALID_DECISION', 422);
            if (['approve', 'resume'].includes(decision))
                assert(row.paid_isolation === 'included_only_verified' && s.gates.new_supply?.stopped !== true, 'SUPPLY_ISOLATION_UNVERIFIED');
            const oper = c.operation('supply_activate', 'supply', str(row, 'resource_id'), { resource_id: row.resource_id!,binding_epoch:row.binding_epoch!, decision, reviewer: c.user.id }, str(row, 'user_id'));
            row.approved_by = c.user.id;
            row.last_operation_id = oper.operation_id!;
            return c.accepted(oper);
        }
        case 'listOpsPayouts': return c.page('Payout', Object.values(s.payouts));
        case 'decidePayout': {
            c.demo();
            const row = required(s.payouts[c.input.params.id ?? '']);
            noSelf(c, row);
            assert(row.status === 'review_required' && row.remote_effect === 'not_sent', 'PAYOUT_NOT_REVIEWABLE');
            const oper = required(s.operations[str(row, 'operation_id')]);
            if (b.decision === 'approve') {
                assert(s.gates.payout_submission?.stopped !== true, 'PAYOUTS_STOPPED', 503);
                const destination = required(s.payoutAccounts[str(row, 'payout_account_id')]);
                assert(destination.destination_version === row.destination_version && destination.verification_status === 'verified', 'DESTINATION_VERSION_MISMATCH');
                row.status = 'approved';
                row.approved_by = c.user.id;
                row.approval_digest = digest({ quote_digest: row.quote_digest, destination_version: row.destination_version, gross: row.gross });
            }
            else {
                assert(['reject', 'request_changes'].includes(text(b.decision)), 'INVALID_DECISION', 422);
                releasePayout(c, row);
                row.status = 'rejected';
                oper.status = 'definitively_not_applied';
                oper.effect_state = 'none';
                c.finishOutbox(oper);
            }
            bump(row);
            return c.accepted(oper);
        }
        case 'listOpsRefunds': return c.page('Refund', Object.values(s.refunds));
        case 'decideRefund': {
            c.demo();
            const row = required(s.refunds[c.input.params.id ?? '']);
            noSelf(c, row);
            assert(row.status === 'requested', 'REFUND_NOT_REVIEWABLE');
            if (b.decision === 'approve') {
                const oper = c.operation('refund', 'refund', str(row, 'refund_id'), { refund_id: row.refund_id!, stage: 'stop_and_drain', reviewer: c.user.id }, str(row, 'user_id'));
                row.operation_id = oper.operation_id!;
                row.status = 'verifying';
                row.approved_by = c.user.id;
                bump(row);
                return c.accepted(oper);
            }
            assert(['reject', 'request_changes'].includes(text(b.decision)), 'INVALID_DECISION', 422);
            row.status = 'rejected';
            row.manual_hold = false;
            required(s.consumers[str(row, 'consumer_id')]).barrier = false;
            bump(row);
            const oper = c.operation('refund', 'refund', str(row, 'refund_id'), {}, str(row, 'user_id'));
            oper.status = 'definitively_not_applied';
            c.finishOutbox(oper);
            return c.accepted(oper);
        }
        case 'previewSettlement': {
            c.demo();
            const from = utc(b.period_start), to = utc(b.period_end);
            assert(from < to, 'INVALID_PERIOD', 422);
            assert(b.currency_config_id === DEMO_IDS.currency && b.timezone_config_id === DEMO_IDS.timezone && b.sharing_rule_version_id === DEMO_IDS.sharing, 'SETTLEMENT_POLICY_UNAPPROVED', 503);
            assert(!Object.values(s.settlements).some(r => r.period_start === from && r.period_end === to && r.currency_config_id === b.currency_config_id), 'SETTLEMENT_PERIOD_EXISTS');
            const candidates = Object.values(s.earnings).filter(e => str(e, 'occurred_at') >= from && str(e, 'occurred_at') < to && e.settlement_id === null);
            const eligible = candidates.filter(e => e.status === 'eligible');
            const held = candidates.filter(e => e.status === 'evidence_pending');
            const suppliers = [...new Set(candidates.map(e => str(e, 'supplier_id')))];
            const id = c.id();
            const totals = { gross: { ...demoMoney(add(...eligible.map(e => str(object(e.amount), 'amount')))) }, adjustments: { ...demoMoney('0') }, held: { ...demoMoney('0') }, available: { ...demoMoney(add(...eligible.map(e => str(object(e.amount), 'amount')))) } };
            const row: DomainRecord = { settlement_id: id, status: held.length ? 'blocked' : 'ready_for_review', period_start: from, period_end: to, timezone_config_id: b.timezone_config_id!, sharing_rule_version_id: b.sharing_rule_version_id!, currency_config_id: b.currency_config_id!, evidence_watermark: text(b.evidence_watermark), evidence_digest: digest({ candidates: candidates.map(e => ({ id: e.earning_id, status: e.status, amount: e.amount })), from, to }), totals, revision: '1', published_at: null, blocking_reasons: held.length ? ['UNVERIFIED_USAGE_CANDIDATES_HELD', 'SIMULATION_ONLY'] : ['SIMULATION_ONLY'], supplier_ids: suppliers, earning_ids: eligible.map(e => e.earning_id!), held_candidate_ids: held.map(e => e.earning_id!), created_by: c.user.id, user_id: c.user.id, simulation: true };
            s.settlements[id] = row;
            const oper = c.operation('settlement_preview', 'settlement', id, { settlement_id: id });
            c.done(oper);
            return c.accepted(oper);
        }
        case 'getOpsSettlement': return c.ok('Settlement', required(s.settlements[c.input.params.id ?? '']));
        case 'publishSettlement': {
            c.demo();
            const row = required(s.settlements[c.input.params.id ?? '']);
            assert(row.created_by !== c.user.id, 'SELF_APPROVAL_FORBIDDEN', 403);
            assert(row.status === 'ready_for_review' && row.revision === b.revision && row.evidence_digest === b.evidence_digest && row.evidence_watermark === b.evidence_watermark, 'SETTLEMENT_SNAPSHOT_CONFLICT');
            assert(strings(b.approval_ids).length > 0, 'APPROVAL_REQUIRED', 403);
            const oper = c.operation('settlement_publish', 'settlement', str(row, 'settlement_id'), { settlement_id: row.settlement_id!, reviewer: c.user.id });
            row.approved_by = c.user.id;
            row.status = 'validating';
            bump(row);
            return c.accepted(oper);
        }
        case 'releaseReserve': {
            c.demo();
            const hold = required(s.reserveHolds[c.input.params.id ?? '']);
            noSelf(c, hold);
            assert(hold.release_approved !== true, 'HOLD_ALREADY_RELEASED');
            assert(hold.conditions_verified === true, 'HOLD_CONDITIONS_UNVERIFIED');
            const oper = c.operation('reserve_release', 'reserve_hold', c.input.params.id!, { hold_id: c.input.params.id!, reviewer: c.user.id }, str(hold, 'user_id'));
            return c.accepted(oper);
        }
        case 'listReconciliationCases': return c.page('ReconciliationCase', Object.values(s.reconciliationCases));
        case 'resolveReconciliationCase': {
            const row = required(s.reconciliationCases[c.input.params.id ?? '']);
            const original = required(s.operations[text(b.original_operation_id)]);
            assert(original.subject_id === row.subject_id, 'ORIGINAL_OPERATION_MISMATCH');
            assert(b.resolution === 'retain_hold', 'INDEPENDENT_ORIGINAL_EVIDENCE_REQUIRED', 503);
            row.status = 'investigating';
            row.manual_hold = true;
            bump(row);
            const oper = c.operation('reconciliation', 'case', str(row, 'case_id'));
            c.done(oper);
            return c.accepted(oper);
        }
        case 'listRiskCases': return c.page('RiskCase', Object.values(s.risks));
        case 'createRiskCase': {
            const type = text(b.target_type), id = text(b.target_id);
            const target = type === 'consumer' ? s.consumers[id] : type === 'resource' ? s.supplies[id] : type === 'beneficiary' ? s.suppliers[id] : type === 'payout' ? s.payouts[id] : null;
            assert(target, 'NOT_FOUND', 404);
            const rid = c.id();
            const row: DomainRecord = { risk_case_id: rid, target_type: type, target_id: id, status: 'held', barriers: ['FINANCIAL_RELEASE_BLOCKED'], reason_codes: [text(b.reason_code)], evidence_refs: strings(b.evidence_refs), revision: '1', created_by: c.user.id, user_id: target.user_id ?? null, created_at: c.now };
            s.risks[rid] = row;
            if (type === 'consumer')
                target.barrier = true;
            if (type === 'resource') {
                target.risk_eligibility = 'suspended';
                target.effective_schedulability = 'blocked';
            }
            return c.ok('RiskCase', row, 201);
        }
        case 'decideRisk': {
            c.demo();
            const row = required(s.risks[c.input.params.id ?? '']);
            assert(row.created_by !== c.user.id, 'SELF_APPROVAL_FORBIDDEN', 403);
            assert(strings(b.evidence_refs).length > 0, 'EVIDENCE_REQUIRED', 422);
            row.status = b.decision === 'approve' ? 'resolved' : 'held';
            bump(row);
            const oper = c.operation('risk_decision', 'risk', str(row, 'risk_case_id'));
            c.done(oper);
            return c.accepted(oper);
        }
        case 'listConfigVersions': return c.page('ConfigVersion', Object.values(s.configs));
        case 'createConfigDraft': {
            const payload = object(b.payload);
            assert(!containsSecret(payload), 'SECRET_IN_CONFIG_FORBIDDEN', 422);
            const id = c.id();
            const row: DomainRecord = { config_id: id, kind: text(b.kind), revision: '1', state: 'draft', payload_digest: digest(payload), effective_at: utc(b.effective_at), approval_ids: [], blocking_reasons: s.demo ? ['SIMULATION_ONLY'] : ['CAPABILITY_EVIDENCE_REQUIRED'], created_by: c.user.id, user_id: c.user.id, payload, schema_version: text(b.schema_version), simulation: s.demo };
            s.configs[id] = row;
            return c.ok('ConfigVersion', row, 201);
        }
        case 'decideConfig': {
            const row = required(s.configs[c.input.params.id ?? '']);
            assert(row.created_by !== c.user.id, 'SELF_APPROVAL_FORBIDDEN', 403);
            assert(row.state === 'draft' || row.state === 'review_required', 'CONFIG_IMMUTABLE');
            assert(strings(b.evidence_refs).length > 0, 'EVIDENCE_REQUIRED', 422);
            row.state = b.decision === 'approve' ? 'approved' : 'rejected';
            row.approved_by = c.user.id;
            row.approval_ids = strings(b.approval_ids);
            bump(row);
            return c.ok('ConfigVersion', row);
        }
        case 'activateConfig': {
            c.demo();
            const row = required(s.configs[c.input.params.id ?? '']);
            assert(row.state === 'approved' && row.payload_digest === b.expected_digest, 'CONFIG_SNAPSHOT_CONFLICT');
            assert(str(row, 'effective_at') <= c.now, 'CONFIG_NOT_EFFECTIVE');
            const payload = object(row.payload);
            if (row.kind === 'currency')
                assert(payload.currency === 'DEMO_CREDIT' && payload.simulation === true, 'REAL_CURRENCY_POLICY_UNAPPROVED', 503);
            if (row.kind === 'feature_flag')
                assert(payload.enabled !== true, 'REAL_GATE_CANNOT_BE_ENABLED_BY_DEMO', 503);
            const oper = c.operation('config_activate', 'config', str(row, 'config_id'), { config_id: row.config_id! });
            row.state = 'scheduled';
            bump(row);
            return c.accepted(oper);
        }
        case 'listAudit': return c.page('AuditRecord', s.audit);
        case 'setEmergencyControl': {
            const scope = text(b.scope);
            assert(['model_data_plane', 'new_supply', 'credit_submission', 'earnings_release', 'payout_submission', 'payments'].includes(scope), 'INVALID_CONTROL_SCOPE', 422);
            if (b.action === 'resume')
                c.demo();
            assert(b.action === 'stop' || b.action === 'resume', 'INVALID_CONTROL_ACTION', 422);
            s.gates[scope] = { stopped: b.action === 'stop', enabled: false, verified: false, incident_id: text(b.incident_id), updated_by: c.user.id, updated_at: c.now };
            const oper = c.operation('emergency_control', 'control', c.id(), { scope, action: b.action! });
            c.done(oper);
            return c.accepted(oper);
        }
        case 'escalateSupport': {
            const ticket = required(s.supportTickets[c.input.params.id ?? '']);
            ticket.status = 'escalated';
            bump(ticket);
            const oper = c.operation('support_escalation', 'support', str(ticket, 'ticket_id'), {}, str(ticket, 'user_id'));
            c.done(oper);
            return c.accepted(oper);
        }
        case 'createAdjustment': {
            c.demo();
            const original = required(s.journals[text(b.original_transaction_id)]);
            assert(!Object.values(s.adjustments).some(a => a.reason_event_id === b.reason_event_id), 'ADJUSTMENT_REASON_EXISTS');
            const amount = c.money(b.amount, true);
            const id = c.id();
            const row: DomainRecord = { adjustment_id: id, original_transaction_id: b.original_transaction_id!, reason_event_id: text(b.reason_event_id), status: 'proposed', amount, revision: '1', created_by: c.user.id, user_id: c.user.id, evidence_refs: strings(b.evidence_refs), original_digest: original.digest! };
            s.adjustments[id] = row;
            return c.ok('Adjustment', row, 201);
        }
        case 'decideAdjustment': {
            const row = required(s.adjustments[c.input.params.id ?? '']);
            assert(row.created_by !== c.user.id, 'SELF_APPROVAL_FORBIDDEN', 403);
            assert(row.status === 'proposed', 'ADJUSTMENT_STATE_CONFLICT');
            row.status = b.decision === 'approve' ? 'approved' : 'rejected';
            row.approved_by = c.user.id;
            bump(row);
            return c.ok('Adjustment', row);
        }
        case 'postAdjustment': throw new PlatformError('CAPABILITY_ADJUSTMENT_BUILDER_UNAVAILABLE',503);
        case 'createUsageExport':
        case 'exportSettlement':
        case 'exportAudit': {
            const projection = op === 'createUsageExport' ? 'consumer_usage' : op === 'exportSettlement' ? 'supplier_statement' : 'ops_audit';
            if (op === 'exportSettlement') {
                const set = required(s.settlements[c.input.params.id ?? '']);
                assert(Array.isArray(set.supplier_ids) && set.supplier_ids.includes(c.supplier().supplier_id!), 'NOT_FOUND', 404);
            }
            const id = c.id();
            const oper = c.operation('export', 'export', id, { export_id: id });
            const row: DomainRecord = { export_id: id, state: 'queued', operation_id: oper.operation_id!, projection, coverage: coverage(c.now, utc(b.window_start), utc(b.window_end)), expires_at: after(c.now, 3600000), content_digest: null, download_path: null, revision: '1', user_id: c.user.id, audience: c.actor!.audience, format: b.format ?? 'csv', filter: { window_start: b.window_start!, window_end: b.window_end!, settlement_id: c.input.params.id ?? null }, simulation: s.demo };
            s.exports[id] = row;
            return c.accepted(oper);
        }
    }
    return undefined;
}
function noSelf(c: Context, row: DomainRecord): void { assert(row.user_id !== c.user.id, 'SELF_APPROVAL_FORBIDDEN', 403); assert(strings(c.body.evidence_refs).length > 0, 'EVIDENCE_REQUIRED', 422); }
function containsSecret(value: unknown): boolean { return !!value && typeof value === 'object' && Object.entries(value).some(([k, v]) => /secret|password|token|private.?key|authorization.?code/i.test(k) || containsSecret(v)); }

