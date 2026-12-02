import type { Actor, DemoOutcome, DomainRecord, EngineDependencies, EngineInput, EngineResult, PlatformState } from './types.js';
import { PlatformError } from './types.js';
import {readSecretContentAudit} from './secret-content.js';
import { Context, commandDigest } from './context.js';
import { operationRegistry } from './registry.js';
import { personal } from './personal.js';
import { commerce } from './commerce.js';
import { supply } from './supply.js';
import { operations } from './ops.js';
import { advanceOperation } from './worker.js';
import { revalidateReplayScope } from './replay.js';
import { checkConcurrency } from './concurrency.js';
import {assertOperationAccess} from './access-control.js';
import {remediationOperationRegistry} from './remediation-operations.js';
import {upgradePlatformState} from './state-upgrade.js';
import {queryProjections} from './query-projections.js';
import {exportService} from './export-service.js';
import {governance} from './governance.js';
import {riskService} from './risk-service.js';
import {payoutAccountService} from './payout-account-service.js';
import {supportService} from './support-service.js';
import {handleFinancialOperation} from './financial-jobs.js';
import { assert, canonical, digest, object, required, str } from './utils.js';
import { appendAuditEvent, attachDeniedAuditIntent, auditEventFacts, captureAuditSnapshot, commandAuditTarget, readDeniedAuditIntent, successfulAuditOutcome } from './audit-service.js';
export { commandDigest } from './context.js';
export class PlatformEngine {
    constructor(readonly state: PlatformState, readonly deps: EngineDependencies) { }
    execute(operationId: string, actor: Actor | null, input: EngineInput): EngineResult {
        upgradePlatformState(this.state);
        const mutationBegin = captureAuditSnapshot(this.state, actor, input, operationId);
        const now = this.deps.now();
        try {
        const def = [...operationRegistry,...remediationOperationRegistry].find(o => o.id === operationId);
        const special = operationId === 'demoConfirmPayment' || operationId === 'listPaymentOrders';
        assert(def || special, 'OPERATION_NOT_FOUND', 404);
        const isPublic = def?.path.startsWith('/public/') ?? false;
        if (!isPublic) {
            assert(actor, 'UNAUTHENTICATED', 401);
            const user = required(this.state.users[actor.userId], 'UNAUTHENTICATED');
            assert(!actor.consumerId || actor.consumerId === user.consumerId, 'ACTOR_SCOPE_MISMATCH', 403);
            assert(!actor.supplierId || actor.supplierId === user.supplierId, 'ACTOR_SCOPE_MISMATCH', 403);
            if (def) assertOperationAccess(this.state,actor,{...def,...(operationId==='acknowledgeIncident'&&input.params.id?{targetId:input.params.id}:{})},now);
            else assert(user.status === 'active','ACCOUNT_RESTRICTED',403);
        }
        canonical(input.body ?? null);
        const original = this.state;
        const next = structuredClone(original);
        const c = new Context(next, { ...this.deps, now: () => now }, actor, input, mutationBegin);
        const mutating = operationId === 'listPaymentOrders' ? false : def?.method !== 'get';
        const mode = def?.idempotency.mode;
        const needsIdem = mode === 'required_header' || operationId === 'demoConfirmPayment';
        let idemKey: string | null = null;
        let hash = '';
        if (needsIdem) {
            const header = input.headers['idempotency-key'] ?? input.headers['Idempotency-Key'];
            assert(typeof header === 'string' && header.length >= 8 && header.length <= 200, 'IDEMPOTENCY_KEY_REQUIRED', 422);
            idemKey = JSON.stringify([operationId, actor?.userId ?? 'public', input.params.id ?? '', header]);
            hash = commandDigest(operationId, input);
            const previous = next.idempotency[idemKey];
            if (previous) {
                assert(previous.digest === hash, 'IDEMPOTENCY_CONFLICT');
                revalidateReplayScope(c, operationId, object(previous.result));
                assert(previous.state===undefined||previous.state==='applied','IDEMPOTENCY_RESULT_PENDING',409);
                return structuredClone(object(previous.result)) as unknown as EngineResult;
            }
            next.idempotency[idemKey]={idempotency_id:this.deps.id(),digest:hash,operation:operationId,actor_id:actor?.userId??null,user_id:actor?.userId??null,audience:actor?.audience??'public',subject_id:input.params.id??null,key:header,state:'in_progress',environment:this.deps.environment??(this.state.demo?'simulation':null),created_at:c.now,permanent:true};
        }
        checkConcurrency(c, operationId);
        if (operationId === 'deliverKeySecret') {
            const row = c.owned(next.keys);
            assert(row.secret_delivery_available === true, 'SECRET_ALREADY_DELIVERED');
        }
        if (mutating && def?.stepup)
            c.stepUp(operationId);
        const result = governance(c,operationId) ?? (!next.demo?riskService(c,operationId):undefined) ?? payoutAccountService(c,operationId) ?? supportService(c,operationId) ?? handleFinancialOperation(c,operationId) ?? queryProjections(c,operationId) ?? exportService(c,operationId) ?? personal(c, operationId) ?? commerce(c, operationId) ?? supply(c, operationId) ?? operations(c, operationId);
        if (!result)
            throw new PlatformError('CAPABILITY_UNAVAILABLE', 503, 'This capability is not configured; no external effect occurred.');
        if (mutating) {
            const target = commandAuditTarget(operationId, actor, input, result);
            c.audit(operationId, target.type, target.id, {}, successfulAuditOutcome(result));
            next.revision = (BigInt(next.revision) + 1n).toString();
            if (idemKey)
                next.idempotency[idemKey] = { ...next.idempotency[idemKey]!,state:'applied',digest:hash,result:structuredClone(result) as unknown as DomainRecord,applied_at:c.now };
            canonical(next);
            Object.assign(original, next);
        } else if (canonical(original.querySnapshots) !== canonical(next.querySnapshots) || canonical(original.exports) !== canonical(next.exports) || original.audit.length !== next.audit.length) {
            // Read projections may persist a bounded snapshot or an authorized download audit, never financial effects.
            original.querySnapshots = next.querySnapshots; original.exports = next.exports; original.audit = next.audit;
        }
        return structuredClone(result);
        } catch (error) {
            if (error instanceof PlatformError) {
                const facts = auditEventFacts(this.state, mutationBegin, actor, input, now, operationId, commandAuditTarget(operationId, actor, input), { reason_code: error.code,...readSecretContentAudit(error) }, { outcome: 'denied', code: error.code, effectState: 'none' });
                attachDeniedAuditIntent(error, { operation_id: operationId, reason_code: error.code, http_status: error.httpStatus, occurred_at: now, facts });
            }
            throw error;
        }
    }
    confirmDemoPayment(orderId: string, actor: Actor, idempotencyKey = 'simulation-confirm-' + orderId): EngineResult { return this.execute('demoConfirmPayment', actor, { params: { id: orderId }, query: {}, body: {}, headers: { 'idempotency-key': idempotencyKey } }); }
    advanceDemoOperation(opId: string, outcome: DemoOutcome = 'succeeded'): DomainRecord {
        assert(this.state.demo && this.deps.demo, 'SIMULATION_DISABLED', 503);
        const next = structuredClone(this.state), input: EngineInput = {params:{id:opId},query:{},body:{},headers:{}};
        const snapshot = captureAuditSnapshot(next, null, input, 'demo.worker.outcome'), beforeStatus = next.operations[opId]?.status;
        const result = advanceOperation(next, this.deps, opId, outcome);
        if (beforeStatus !== result.status) appendAuditEvent(next, this.deps, auditEventFacts(next, snapshot, null, input, this.deps.now(), 'simulation.worker.outcome', {type:'operation',id:opId}, {}, {outcome:result.status==='succeeded'?'succeeded':result.status==='definitively_not_applied'?'definitively_not_applied':'held',code:result.status==='succeeded'?'SIMULATED_OPERATION_SUCCEEDED':result.status==='definitively_not_applied'?'SIMULATED_DEFINITIVELY_NOT_APPLIED':'SIMULATED_RESULT_UNKNOWN',effectState:result.effect_state==='confirmed'?'confirmed':result.effect_state==='none'?'none':'unknown'}, 'service:demo-worker'));
        canonical(next); Object.assign(this.state, next); return structuredClone(result);
    }
}
/** Independently re-execute the original denied command; commit only the reproduced audit fact, never its discarded draft. */
export function appendDeniedCommandAudit(state: PlatformState, deps: EngineDependencies, actor: Actor | null, operationId: string, input: EngineInput, expectedCode: string): DomainRecord {
    const replica = structuredClone(state);
    let denied;
    try { new PlatformEngine(replica, deps).execute(operationId, actor, input); }
    catch (error) { if (!(error instanceof PlatformError)) throw error; denied = readDeniedAuditIntent(error); }
    assert(denied && denied.operation_id === operationId && denied.reason_code === expectedCode, 'AUDIT_DENIAL_NOT_REPRODUCED', 409);
    assert(denied.facts.before_digest === denied.facts.after_digest, 'AUDIT_DENIAL_MUTATED_TARGET', 500);
    return appendAuditEvent(state, deps, { ...denied.facts });
}
export function processPendingDemo(state: PlatformState, deps: EngineDependencies): {
    processed: number;
    held: number;
} {
    assert(state.demo && deps.demo, 'SIMULATION_DISABLED', 503);
    let processed = 0, held = 0;
    const ids = Object.values(state.operations).filter(o => o.status === 'queued').map(o => str(o, 'operation_id'));
    const engine = new PlatformEngine(state, deps);
    for (const id of ids) {
        const op = state.operations[id]!;
        if (op.kind === 'payout' && state.payouts[str(op, 'subject_id')]?.status !== 'approved')
            continue;
        try {
            engine.advanceDemoOperation(id);
            processed++;
        }
        catch (error) {
            if (!(error instanceof PlatformError))
                throw error;
            const current = state.operations[id]!;
            current.processing_disposition = 'manual_hold';
            current.manual_hold = true;
            current.error = { code: error.code };
            held++;
        }
    }
    return { processed, held };
}
export function workerTick(state: PlatformState, deps: {
    now: () => string;
    id: () => string;
    mode: 'demo' | 'native';
}): {
    processed: number;
    held: number;
} { return deps.mode === 'demo' ? processPendingDemo(state, { ...deps, demo: true }) : { processed: 0, held: Object.values(state.operations).filter(o => o.status === 'result_unknown' || o.manual_hold === true).length }; }
/** Claim BEFORE external HTTP in its own committed transaction. An expired marker is never a new send permit. */
export function claimPendingNative(state: PlatformState, deps: Omit<EngineDependencies, 'demo'>): DomainRecord[] {
    const intents: DomainRecord[] = [];
    for (const op of Object.values(state.operations)) {
        if (op.simulation === true || op.status !== 'queued' || op.remote_effect !== 'not_sent')
            continue;
        const gate = state.gates[str(op, 'kind')];
        if (gate?.enabled !== true || gate.verified !== true) {
            op.processing_disposition = 'blocked';
            op.manual_hold = true;
            continue;
        }
        op.status = 'running';
        op.remote_effect = 'may_have_sent';
        op.effect_state = 'unknown';
        op.first_send_at = deps.now();
        op.send_fence = (BigInt(str(op, 'send_fence')) + 1n).toString();
        intents.push({ operation_id: op.operation_id!, kind: op.kind!, subject_id: op.subject_id!, user_id: op.user_id!, intent: op.intent!, send_fence: op.send_fence });
    }
    return intents;
}
/** Native success is retained as evidence only until a capability-specific verifier applies its mapped domain outcome. */
export function applyNativeOutcome(state: PlatformState, opId: string, outcome: {
    effectState: 'none' | 'confirmed' | 'unknown';
    data?: unknown;
    error?: string;
}, deps?: Omit<EngineDependencies, 'demo'>): void {
    const input: EngineInput = {params:{id:opId},query:{},body:{},headers:{}};
    const snapshot = deps ? captureAuditSnapshot(state, null, input, 'native.outcome') : undefined;
    const op = required(state.operations[opId]);
    assert(op.simulation !== true, 'WRONG_EXECUTION_MODE');
    assert(op.remote_effect === 'may_have_sent', 'OPERATION_NOT_CLAIMED');
    assert(['running', 'result_unknown'].includes(str(op, 'status')), 'OPERATION_TERMINAL');
    op.status = outcome.effectState === 'none' ? 'definitively_not_applied' : 'result_unknown';
    op.effect_state = outcome.effectState === 'none' ? 'none' : 'unknown';
    op.processing_disposition = 'manual_hold';
    op.manual_hold = true;
    op.outcome_digest = digest({ effectState: outcome.effectState, error: outcome.error ?? null, data: outcome.data ?? null });
    op.error = { code: outcome.effectState === 'confirmed' ? 'CAPABILITY_VERIFICATION_REQUIRED' : outcome.error ?? 'REMOTE_RESULT_UNKNOWN' };
    if (deps && snapshot) {
        const code = outcome.effectState === 'none' ? 'NATIVE_DEFINITIVELY_NOT_APPLIED' : outcome.effectState === 'confirmed' ? 'CAPABILITY_VERIFICATION_REQUIRED' : 'NATIVE_RESULT_UNKNOWN';
        appendAuditEvent(state, deps, auditEventFacts(state, snapshot, null, input, deps.now(), 'native.operation.outcome', {type:'operation',id:opId}, {reason_code:code}, {outcome:outcome.effectState==='none'?'definitively_not_applied':'held',code,effectState:outcome.effectState==='none'?'none':'unknown'}, 'service:native-worker'));
    }
}

