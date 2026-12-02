import type { DomainRecord } from './types.js';
import { Context } from './context.js';
import {assertPermission} from './access-control.js';
import {assertConfigActivationReplay} from './config-runtime.js';
import { assert, object } from './utils.js';
/** Permanent dedup is not a bearer grant: owner and audience are checked before replay. */
export function revalidateReplayScope(c: Context, operationId: string, result: DomainRecord): void {
    if(operationId==='decideConfig'||operationId==='activateConfig')assertConfigActivationReplay(c,operationId);
    if(operationId==='executeBonusSubsidyCommand'){assert(c.actor?.audience==='ops','AUDIENCE_MISMATCH',403);const k=String(c.body.kind);assertPermission(c.state,c.actor,['bonus_request','subsidy_budget_request','subsidy_expense_request'].includes(k)?'adjustment:prepare':'adjustment:post',c.now);}
    const user = c.user;
    assert(user.status === 'active', 'ACCOUNT_RESTRICTED', 403);
    const body = object(result.body);
    const directId = body.quote_id ?? body.order_id ?? body.payout_id ?? body.refund_id ?? body.key_ref_id ?? body.authorization_id ?? body.application_id ?? body.export_id ?? body.ticket_id;
    if (body.operation) {
        const operation = object(body.operation), id = String(operation.operation_id);
        const current = c.state.operations[id];
        assert(current && current.user_id === user.id || c.actor?.audience === 'ops', 'NOT_FOUND', 404);
    }
    if (typeof directId === 'string') {
        const entities = [c.state.quotes, c.state.payments, c.state.payouts, c.state.refunds, c.state.keys, c.state.supplyAuthorizations, c.state.supplyApplications, c.state.exports, c.state.supportTickets];
        const row = entities.map(t => t[directId]).find(Boolean);
        if (row && row.user_id !== undefined)
            assert(row.user_id === user.id || c.actor?.audience === 'ops', 'NOT_FOUND', 404);
    }
    void operationId;
}

