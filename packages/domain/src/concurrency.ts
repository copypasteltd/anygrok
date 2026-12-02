import { Context } from './context.js';
import { ifMatchOperations } from './registry.js';
import {remediationIfMatchOperations} from './remediation-operations.js';
import { assert, required } from './utils.js';
import type { DomainRecord } from './types.js';
/** Resolve optimistic targets inside the same aggregate transaction, after permanent idem replay. */
export function concurrencyRevision(c: Context, operationId: string): string | undefined {
    if (!ifMatchOperations.has(operationId) && !remediationIfMatchOperations.has(operationId))
        return undefined;
    if (operationId === 'updateProfile')
        return c.user.revision;
    if (operationId === 'updatePreferences')
        return String(c.state.preferences[c.user.id]?.revision ?? '1');
    if(remediationIfMatchOperations.has(operationId)){const table=operationId==='isolateSupplierConsumers'?c.state.supplies:operationId.includes('Approval')?c.state.approvals:operationId.includes('Personnel')?c.state.roleGrants:operationId==='decideSupplyApplication'?c.state.supplyApplications:operationId==='acknowledgeIncident'?c.state.incidents:c.state.supportTickets;const row=required(table[c.input.params.id??'']);if(c.actor?.audience!=='ops')assert(row.user_id===c.user.id,'NOT_FOUND',404);return String(row.revision??'1');}
    const table = operationId === 'acceptQuote' ? c.state.quotes : operationId === 'requestRefund' ? c.state.payments : ['updateKey', 'revokeKey', 'rotateKey'].includes(operationId) ? c.state.keys : ['updateSupplyPolicy', 'pauseSupply', 'resumeSupply', 'revokeSupply', 'decideSupply'].includes(operationId) ? c.state.supplies : ['updatePayoutAccount', 'disablePayoutAccount'].includes(operationId) ? c.state.payoutAccounts : ['cancelPayout', 'decidePayout'].includes(operationId) ? c.state.payouts : operationId === 'decideRefund' ? c.state.refunds : ['appendSupportMessage', 'escalateSupport'].includes(operationId) ? c.state.supportTickets : operationId === 'publishSettlement' ? c.state.settlements : operationId === 'releaseReserve' ? c.state.reserveHolds : operationId === 'resolveReconciliationCase' ? c.state.reconciliationCases : operationId === 'decideRisk' ? c.state.risks : ['decideConfig', 'activateConfig'].includes(operationId) ? c.state.configs : c.state.adjustments;
    const row = required(table[c.input.params.id ?? '']);
    if (c.actor?.audience !== 'ops')
        assert(row.user_id === c.user.id, 'NOT_FOUND', 404);
    return String(row.revision ?? row.quote_version ?? '1');
}
export function checkConcurrency(c: Context, operationId: string): void {
    const revision = concurrencyRevision(c, operationId);
    if (revision === undefined)
        return;
    const value = c.input.headers['if-match'] ?? c.input.headers['If-Match'];
    assert(value !== undefined, 'PRECONDITION_REQUIRED', 428);
    assert(/^"(0|[1-9][0-9]*)"$/.test(value), 'INVALID_IF_MATCH', 422);
    assert(value.slice(1, -1) === revision, 'PRECONDITION_FAILED', 412);
}

