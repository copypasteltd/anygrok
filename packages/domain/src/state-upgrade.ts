import type {DomainRecord,PlatformState} from './types.js';
/** Hydrate new empty collections on old v1 snapshots without altering historical records. */
const added=['evidenceRecords','approvals','roleGrants','recoveryCases','contactChannels','notificationOutbox','scanRuns','scanPages','incidents','configArtifacts','querySnapshots','serviceInbox','paymentAttempts','payoutAttempts','chargebacks','reconciliationRuns','financialPolicies','logicalRequests','attempts','billingItems','roundingAccruals','roundingReleases','allocationProposals','cashReturns','bonusGrants','bonusCommands','subsidyBudgets','subsidyExpenses','bonusSubsidyEvents'] as const;
export function upgradePlatformState(state:PlatformState):PlatformState {
 for(const name of added){const current=state[name];if(current===undefined)state[name]={};else if(current===null||typeof current!=='object'||Array.isArray(current))throw new Error('Invalid persisted collection: '+name);}
 return state;
}
export const additionalCollections:readonly string[]=added;
