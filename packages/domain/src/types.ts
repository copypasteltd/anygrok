/** Stable, JSON-serializable aggregate. Persist only inside the caller's transaction. */
export type JsonValue = null | boolean | number | string | JsonValue[] | {
    [key: string]: JsonValue;
};
export type JsonObject = {
    [key: string]: JsonValue;
};
export type EffectState = 'none' | 'confirmed' | 'unknown';
export interface Actor {
    userId: string;
    consumerId?: string;
    supplierId?: string;
    roles: string[];
    audience: 'app' | 'ops';
    sessionId?: string;
}
export interface EngineInput {
    params: Record<string, string>;
    query: Record<string, unknown>;
    body: unknown;
    headers: Record<string, string | undefined>;
}
export interface EngineResult {
    status: number;
    body: unknown;
    headers?: Record<string, string>;
}
export interface SupplyAuthorizationResolution {authorizationId:string;userId:string;callbackConfigId:string;stateDigest:string;codeHandleRef:string;handleDigest:string;expiresAt:string;nativeSessionRef:string;}
export interface SupplyAuthorizationResolver {resolveCallback(input:{authorizationId:string;userId:string;callbackConfigId:string;state:string;authorizationCode?:string;resultHandle?:string}):SupplyAuthorizationResolution|undefined;}
export interface EngineDependencies {
    now: () => string;
    id: () => string;
    demo: boolean;
    /** Server-only signing key for actor/filter/snapshot-bound cursors. Never serialized. */
    cursorKey?: string;
    sessionIdleTtlMs?: number;
    /** Approved integration namespace, not chosen by a request body. */
    environment?: string;
    supplyAuthorizationResolver?: SupplyAuthorizationResolver;
}
export class PlatformError extends Error {
    constructor(public readonly code: string, public readonly httpStatus: number, message: string = code, public readonly effectState: EffectState = 'none') { super(message); this.name = 'PlatformError'; }
}
export interface User {
    id: string;
    userId: string;
    subject: string;
    name: string;
    roles: string[];
    status: 'active' | 'closed' | 'suspended';
    consumerId: string | null;
    supplierId: string | null;
    createdAt: string;
    revision: string;
    locale: string;
    timezone: string;
}
/** Entity records use explicit JSON fields, never Date, Decimal, bigint, Map, or provider secrets. */
export type DomainRecord = {
    [key: string]: JsonValue;
};
export interface PlatformState {
    schemaVersion: 1;
    demo: boolean;
    revision: string;
    createdAt: string;
    users: Record<string, User>;
    identities: Record<string, {
        userId: string;
        provider: string;
        subject: string;
    }>;
    consumers: Record<string, DomainRecord>;
    suppliers: Record<string, DomainRecord>;
    sessions: Record<string, DomainRecord>;
    authenticators: Record<string, DomainRecord>;
    authCeremonies: Record<string, DomainRecord>;
    preferences: Record<string, DomainRecord>;
    agreements: Record<string, DomainRecord>;
    stepUps: Record<string, DomainRecord>;
    keys: Record<string, DomainRecord>;
    quotes: Record<string, DomainRecord>;
    payments: Record<string, DomainRecord>;
    paymentReceipts: Record<string, DomainRecord>;
    creditOperations: Record<string, DomainRecord>;
    operations: Record<string, DomainRecord>;
    outbox: Record<string, DomainRecord>;
    idempotency: Record<string, DomainRecord>;
    fundingLots: Record<string, DomainRecord>;
    ledgerAccounts: Record<string, DomainRecord>;
    journals: Record<string, DomainRecord>;
    allocations: Record<string, DomainRecord>;
    supplyApplications: Record<string, DomainRecord>;
    supplyAuthorizations: Record<string, DomainRecord>;
    supplies: Record<string, DomainRecord>;
    bindingEpochs: Record<string, DomainRecord>;
    usage: Record<string, DomainRecord>;
    billingMirrors: Record<string, DomainRecord>;
    earnings: Record<string, DomainRecord>;
    settlements: Record<string, DomainRecord>;
    settlementLines: Record<string, DomainRecord>;
    reserveHolds: Record<string, DomainRecord>;
    payoutAccounts: Record<string, DomainRecord>;
    payouts: Record<string, DomainRecord>;
    refunds: Record<string, DomainRecord>;
    risks: Record<string, DomainRecord>;
    reconciliationCases: Record<string, DomainRecord>;
    configs: Record<string, DomainRecord>;
    gates: Record<string, DomainRecord>;
    supportTickets: Record<string, DomainRecord>;
    supportMessages: Record<string, DomainRecord>;
    adjustments: Record<string, DomainRecord>;
    exports: Record<string, DomainRecord>;
    audit: DomainRecord[];
    evidenceRecords: Record<string, DomainRecord>;
    approvals: Record<string, DomainRecord>;
    roleGrants: Record<string, DomainRecord>;
    recoveryCases: Record<string, DomainRecord>;
    contactChannels: Record<string, DomainRecord>;
    notificationOutbox: Record<string, DomainRecord>;
    scanRuns: Record<string, DomainRecord>;
    scanPages: Record<string, DomainRecord>;
    incidents: Record<string, DomainRecord>;
    configArtifacts: Record<string, DomainRecord>;
    querySnapshots: Record<string, DomainRecord>;
    serviceInbox: Record<string, DomainRecord>;
    paymentAttempts: Record<string, DomainRecord>;
    payoutAttempts: Record<string, DomainRecord>;
    chargebacks: Record<string, DomainRecord>;
    reconciliationRuns: Record<string, DomainRecord>;
    financialPolicies: Record<string, DomainRecord>;
    logicalRequests: Record<string, DomainRecord>;
    attempts: Record<string, DomainRecord>;
    billingItems: Record<string, DomainRecord>;
    roundingAccruals: Record<string, DomainRecord>;
    roundingReleases: Record<string, DomainRecord>;
    allocationProposals: Record<string, DomainRecord>;
    cashReturns: Record<string, DomainRecord>;
    bonusGrants: Record<string, DomainRecord>;
    bonusCommands: Record<string, DomainRecord>;
    subsidyBudgets: Record<string, DomainRecord>;
    subsidyExpenses: Record<string, DomainRecord>;
    bonusSubsidyEvents: Record<string, DomainRecord>;
}
export interface DemoUserInput {
    name: string;
    subject: string;
    role?: string;
}
export type DemoOutcome = 'succeeded' | 'result_unknown' | 'definitively_not_applied';

