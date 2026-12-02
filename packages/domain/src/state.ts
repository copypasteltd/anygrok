import { randomUUID } from 'node:crypto';
import type { DemoUserInput, DomainRecord, PlatformState, User } from './types.js';
import { DEMO_IDS } from './money.js';
import { digest, text, utc } from './utils.js';
import { PlatformError } from './types.js';
import {demoStaffPermissions} from './access-control.js';
export function createInitialState(options: {
    demo: boolean;
    now?: string;
}): PlatformState {
    const now = utc(options.now ?? new Date().toISOString());
    const state: PlatformState = { schemaVersion: 1, demo: options.demo, revision: '0', createdAt: now, users: {}, identities: {}, consumers: {}, suppliers: {}, sessions: {}, authenticators: {}, authCeremonies: {}, preferences: {}, agreements: {}, stepUps: {}, keys: {}, quotes: {}, payments: {}, paymentReceipts: {}, creditOperations: {}, operations: {}, outbox: {}, idempotency: {}, fundingLots: {}, ledgerAccounts: {}, journals: {}, allocations: {}, supplyApplications: {}, supplyAuthorizations: {}, supplies: {}, bindingEpochs: {}, usage: {}, billingMirrors: {}, earnings: {}, settlements: {}, settlementLines: {}, reserveHolds: {}, payoutAccounts: {}, payouts: {}, refunds: {}, risks: {}, reconciliationCases: {}, configs: {}, gates: {}, supportTickets: {}, supportMessages: {}, adjustments: {}, exports: {}, audit: [], evidenceRecords: {}, approvals: {}, roleGrants: {}, recoveryCases: {}, contactChannels: {}, notificationOutbox: {}, scanRuns: {}, scanPages: {}, incidents: {}, configArtifacts: {}, querySnapshots: {}, serviceInbox: {}, paymentAttempts: {}, payoutAttempts: {}, chargebacks: {}, reconciliationRuns: {}, financialPolicies: {}, logicalRequests: {}, attempts: {}, billingItems: {}, roundingAccruals: {}, roundingReleases: {}, allocationProposals: {}, cashReturns: {}, bonusGrants: {}, bonusCommands: {}, subsidyBudgets: {}, subsidyExpenses: {}, bonusSubsidyEvents: {} };
    if (options.demo) {
        const payload: DomainRecord = { currency: 'DEMO_CREDIT', native_unit: 'SIMULATED_CREDIT', native_to_money: '1', ledger_scale: 12, native_scale: 8, channel_scale: 2, calculation_scale: 18, simulation: true, real_value: false };
        state.configs[DEMO_IDS.currency] = { config_id: DEMO_IDS.currency, kind: 'currency', schema_version: 'simulation.v1', payload, payload_digest: digest(payload), effective_at: now, state: 'active', revision: '1', approval_ids: [], blocking_reasons: ['SIMULATION_ONLY_NO_REAL_VALUE'], created_by: 'simulation', simulation: true };
    }
    return state;
}
/** Trusted authentication bootstrap, not a public domain operation. Stable subject is unique. */
export function createDemoUser(state: PlatformState, input: DemoUserInput, now: string): User {
    if (!state.demo)
        throw new PlatformError('SIMULATION_DISABLED', 503);
    const subject = text(input.subject, 200);
    const key = JSON.stringify(['simulation', subject]);
    const old = state.identities[key];
    if (old)
        return state.users[old.userId]!;
    const role = input.role ?? 'consumer';
    if (!['consumer', 'supplier', 'operator'].includes(role))
        throw new PlatformError('INVALID_ROLE', 422);
    const id = randomUUID();
    const consumerId = role === 'operator' ? null : randomUUID();
    const supplierId = role === 'supplier' ? randomUUID() : null;
    const user: User = { id, userId: id, subject, name: text(input.name, 80), roles: role === 'operator' ? ['operator',...demoStaffPermissions] : [role], status: 'active', consumerId, supplierId, createdAt: utc(now), revision: '1', locale: 'zh-CN', timezone: 'UTC' };
    state.users[id] = user;
    state.identities[key] = { userId: id, provider: 'simulation', subject };
    if (consumerId)
        state.consumers[consumerId] = { consumer_id: consumerId, user_id: id, status: 'ready', currency_policy_id: DEMO_IDS.currency, execution_balance: '0', simulation: true, barrier: false, official_only: role === 'supplier', revision: '1', created_at: utc(now) };
    if (supplierId)
        state.suppliers[supplierId] = { supplier_id: supplierId, user_id: id, status: 'active', simulation: true, revision: '1' };
    return user;
}

