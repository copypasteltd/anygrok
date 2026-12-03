import type { Actor, DomainRecord, EngineDependencies, EngineInput, EngineResult, JsonValue, PlatformState, User } from './types.js';
import { PlatformError } from './types.js';
import { after, assert, bump, digest, fields, object, required, str, text } from './utils.js';
import { DEMO_IDS, validateMoney } from './money.js';
import { publicFields } from './public-fields.js';
import { snapshotPage } from './pagination.js';
import {supplyDisplayFields} from './supply-public.js';
import { appendAuditEvent, auditEventFacts, captureAuditSnapshot, type AuditOutcome, type AuditSnapshot } from './audit-service.js';
export class Context {
    readonly now: string;
    readonly body: DomainRecord;
    readonly auditSnapshot: AuditSnapshot;
    constructor(readonly state: PlatformState, readonly deps: EngineDependencies, readonly actor: Actor | null, readonly input: EngineInput, auditSnapshot?: AuditSnapshot) { this.now = deps.now(); this.auditSnapshot = auditSnapshot ?? captureAuditSnapshot(state, actor, input); this.body = input.body == null ? {} : object(structuredClone(input.body)); }
    get user(): User { return required(this.actor && this.state.users[this.actor.userId], 'UNAUTHENTICATED'); }
    id(): string { return this.deps.id(); }
    demo(): void { assert(this.deps.demo && this.state.demo, 'CAPABILITY_UNAVAILABLE', 503); }
    consumer(): DomainRecord { const user = this.user; assert(user.consumerId && (!this.actor?.consumerId || this.actor.consumerId === user.consumerId), 'CONSUMER_NOT_READY', 503); const consumer = required(this.state.consumers[user.consumerId]); assert(consumer.user_id === user.id, 'CONSUMER_NOT_READY', 503); return consumer; }
    supplier(create = false): DomainRecord { const u = this.user; if (!u.supplierId && create) {
        this.demo();
        u.supplierId = this.id();
        this.state.suppliers[u.supplierId] = { supplier_id: u.supplierId, user_id: u.id, status: 'active', simulation: true, revision: '1' };
        const consumer = u.consumerId && this.state.consumers[u.consumerId];
        if (consumer)
            consumer.official_only = true;
        if (!u.roles.includes('supplier'))
            u.roles.push('supplier');
    } assert(u.supplierId && (!this.actor?.supplierId || this.actor.supplierId === u.supplierId), 'SUPPLIER_REQUIRED', 403); const supplier = required(this.state.suppliers[u.supplierId]); assert(supplier.user_id === u.id, 'SUPPLIER_REQUIRED', 403); return supplier; }
    owned(table: Record<string, DomainRecord>, id = this.input.params.id ?? '', allowOps = false): DomainRecord { const row = required(table[id]); assert(row.user_id === this.user.id || allowOps && this.actor?.audience === 'ops', 'NOT_FOUND', 404); return row; }
    project(schema: string, row: DomainRecord): DomainRecord { const projected = fields(schema==='Supply'?{...row,...supplyDisplayFields(this.state,row,this.now)}:row, publicFields[schema] ?? []);if(schema==='Supply'&&projected.policy)projected.policy=fields(object(projected.policy),publicFields.SupplyPolicy??[]); if (schema === 'Operation' && projected.error !== null && projected.error !== undefined) {
        const error = object(projected.error);
        if (!error.error)
            projected.error = { error: { code: String(error.code ?? 'OPERATION_HELD'), message: 'Operation requires evidence review', request_id: String(row.operation_id), operation_id: row.operation_id ?? null, effect_state: row.effect_state ?? 'unknown', retry: 'query_original_operation', details: [] } };
    } return projected; }
    ok(schema: string, row: DomainRecord, status = 200): EngineResult { return { status, body: this.project(schema, row) }; }
    money(value: unknown, positive = false): DomainRecord { this.demo(); const m = validateMoney(value, positive); assert(m.currency_config_id === DEMO_IDS.currency && m.monetary_scale_version_id === DEMO_IDS.scale, 'CURRENCY_POLICY_MISMATCH', 422); return { ...m }; }
    readyConsumer(): DomainRecord { const consumer = this.consumer(); assert(consumer.status === 'ready' && consumer.barrier !== true, 'CONSUMER_RESTRICTED', 409); return consumer; }
    operation(kind: string, subjectType: string, subjectId: string, intent: DomainRecord = {}, ownerId = this.user.id): DomainRecord {
        const id = this.id();
        const u = this.state.users[ownerId];
        const row: DomainRecord = { operation_id: id, kind, status: 'queued', effect_state: 'none', credit_state: kind === 'credit' ? 'queued' : null, manual_hold: false, handling_case_id: null, subject_type: subjectType, subject_id: subjectId, consumer_id: u?.consumerId ?? null, resource_id: subjectType === 'supply' ? subjectId : null, binding_epoch: null, revision: '1', created_at: this.now, updated_at: this.now, status_url: '/api/v1/operations/' + id, result_ref: { type: subjectType, id: subjectId }, error: null, processing_disposition: 'normal', user_id: ownerId, simulation: this.state.demo, remote_effect: 'not_sent', intent, send_fence: '0' };
        this.state.operations[id] = row;
        const outId = this.id();
        this.state.outbox[outId] = { outbox_id: outId, business_key: 'operation/' + id, operation_id: id, topic: kind, aggregate_id: subjectId, revision: '1', state: 'ready', created_at: this.now, simulation: this.state.demo };
        return row;
    }
    accepted(op: DomainRecord): EngineResult { return { status: 202, body: { operation: this.project('Operation', op) } }; }
    done(op: DomainRecord): void { op.status = 'succeeded'; op.effect_state = 'confirmed'; op.remote_effect = 'verified'; op.updated_at = this.now; bump(op); this.finishOutbox(op); }
    finishOutbox(op: DomainRecord): void { for (const e of Object.values(this.state.outbox))
        if (e.operation_id === op.operation_id)
            e.state = 'done'; }
    audit(action: string, targetType: string, targetId: string, extra: DomainRecord = {}, outcome?: AuditOutcome): void { appendAuditEvent(this.state, this.deps, auditEventFacts(this.state, this.auditSnapshot, this.actor, this.input, this.now, action, { type: targetType, id: targetId }, extra, outcome, action.startsWith('simulation.worker.') ? 'service:demo-worker' : undefined)); }
    page(schema: string, items: DomainRecord[]): EngineResult {
        assert(this.actor, 'UNAUTHENTICATED', 401);
        const result = snapshotPage({ state: this.state, deps: this.deps, actor: this.actor,
            input: this.input, schema, rows: items.map(item => this.project(schema, item)) });
        return { status: 200, body: { items: result.rows, page: result.page }, headers: result.headers };
    }
    stepUp(operationId: string): void {
        const key = this.input.headers['x-step-up-id'] ?? this.input.headers['X-Step-Up-Id'];
        assert(key, 'STEP_UP_REQUIRED', 403);
        const receipt = required(this.state.stepUps[key], 'STEP_UP_REQUIRED');
        assert(receipt.user_id === this.user.id && receipt.session_id === (this.actor?.sessionId ?? null) && receipt.verified === true && receipt.consumed_at === null && str(receipt, 'expires_at') > this.now, 'STEP_UP_REQUIRED', 403);
        assert(receipt.action === operationId && receipt.target_id === (this.input.params.id ?? null) && receipt.intent_digest === commandDigest(operationId, this.input), 'STEP_UP_INTENT_MISMATCH', 403);
        receipt.consumed_at = this.now;
    }
}
export function commandDigest(operationId: string, input: Pick<EngineInput, 'params' | 'body'>): string { return digest({ operationId, params: input.params, body: input.body ?? null }); }
export function coverage(now: string, start = now, end = now): DomainRecord { return { as_of: now, source_watermark: null, window_start: start, window_end: end, complete_for_declared_window: false, attempt_coverage: 'not_complete', debit_receipt_coverage: 'none', gaps: ['NATIVE_USAGE_IS_NOT_DEBIT_RECEIPT', 'ATTEMPT_COVERAGE_UNAVAILABLE'] }; }
export function permissions(user: User, audience: 'app' | 'ops'): string[] { return user.roles.includes('operator') && audience === 'ops' ? ['ops:*'] : ['self:*', 'consumer:*', 'key:*', 'usage:*', 'quote:*', 'payment:*', 'refund:*', 'supply:*', 'earnings:*', 'settlement:*', 'payout-account:*', 'payout:*', 'support:*', 'operation:*', 'export:*', 'stepup:*', 'authenticator:*', 'session:*', 'recovery:*']; }

