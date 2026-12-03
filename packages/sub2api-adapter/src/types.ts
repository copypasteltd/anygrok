/** Server-only native boundary. IDs and monetary lexemes never become JS numbers. */
export type NativeId = string;
export type NumericString = string;
export type RemoteEffectState = 'none' | 'confirmed' | 'unknown';
export interface RemoteError {
    code: 'invalid_input' | 'disabled' | 'precondition' | 'unauthorized' | 'remote_rejected' | 'transport' | 'timeout' | 'response_limit' | 'invalid_response' | 'operation_conflict' | 'dispatch_store' | 'unsupported';
    message: string;
}
export interface RemoteOutcome<T = unknown> {
    effectState: RemoteEffectState;
    evidenceRef?: string;
    data?: T;
    error?: RemoteError;
}
export interface WriteOperation {
    readonly operationId: string;
    readonly idempotencyKey: string;
    readonly actor: string;
}
export interface FrozenDispatch extends WriteOperation {
    readonly fingerprint: string;
}
/** Must atomically reserve BOTH operationId and actor+idempotencyKey. Never expire unknown reservations. */
export interface SingleDispatchStore {
    reserve(operation: FrozenDispatch): Promise<'reserved' | 'duplicate' | 'conflict'>;
}
export interface NativeCredential {
    readonly apiKey: string;
    readonly actor: string;
}
export interface NativeGroupsConfig {
    readonly official: NativeId;
    readonly market: NativeId;
    readonly quarantine: NativeId;
    readonly standardGroupsVerified: boolean;
    readonly restrictPublicGroups: boolean;
    readonly noUngroupedKeys: boolean;
    readonly noCrossGroupFallback: boolean;
    readonly supplierOfficialOnly: boolean;
    readonly evidenceRef: string;
}
export interface QuarantinePrecondition {
    readonly verified: 'passed' | 'not_run';
    readonly evidenceRef: string;
    readonly saasMode: boolean;
    readonly ungroupedIsolation: boolean;
    readonly allEntrypointsGroupBound: boolean;
    readonly noSubscriptionOrComposite: boolean;
    readonly quarantineExclusive: boolean;
    readonly noConsumerQuarantineAccess: boolean;
}
export interface NativeClientConfig {
    /** Operator configuration, fixed at construction. No method accepts a destination URL. */
    readonly baseURL: string;
    /** Exact process profile; production factories always set it. */
    readonly profile?: 'bff' | 'read' | 'provision' | 'supply' | 'credit' | 'refund_control' | 'bonus_issue' | 'source-verifier';
    readonly secretTTLms?: number;
    readonly capabilityExpiresAt?: string;
    readonly capabilityScopes?: readonly string[];
    readonly now?: () => number;
    readonly operatorNetwork?: {
        readonly allowPrivateNetwork: boolean;
        readonly allowInsecureHttp: boolean;
    };
    readonly credentials?: {
        readonly admin?: NativeCredential;
        readonly read?: NativeCredential;
        readonly billing?: NativeCredential;
    };
    readonly timeoutMs?: number;
    readonly maxResponseBytes?: number;
    readonly maxAliasPages?: number;
    /** Explicit opt-in: active native Grok GET may probe upstream billing and reuse old snapshots. */
    readonly grokUsageReadback?: { readonly enabled: boolean };
    readonly writeSafety?: {
        readonly enabled: boolean;
        readonly observe_only: boolean;
        readonly verified: 'passed' | 'not_run';
        readonly evidenceRef: string;
    };
    readonly dispatchStore?: SingleDispatchStore;
    /** Revalidate exact original admission after the permanent transport fence, before HTTP. */
    readonly bonusIssueBeforeDispatch?: (request:Readonly<{operation:WriteOperation;method:'POST';path:string;requestBody:string}>)=>Promise<void>;
    /** Private original HTTP capture. Only bonus_issue accepts it; never returned in public DTOs. */
    readonly bonusIssueCapture?: (capture:Readonly<{operation:WriteOperation;method:'POST';path:string;requestBody:string;responseBodyBase64:string;httpStatus:200;sourceRef:string}>)=>Promise<void>;
    readonly groups?: NativeGroupsConfig;
    readonly quarantine?: QuarantinePrecondition;
    /** Fixed registered callback/proxy; methods cannot override either. */
    readonly grok?: {
        readonly redirectURI: string;
        readonly authorizationOrigins: readonly string[];
        readonly proxyId?: NativeId;
    };
}
export type NativeFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export interface Consumer {
    id: NativeId;
    email: string;
    username: string;
    role: 'user';
    status: string;
    balance: NumericString;
    allowedGroups: NativeId[];
    restrictPublicGroups: boolean;
}
export interface CreateConsumerInput {
    alias: string;
    password: string;
    marker: string;
    groups: Array<'official' | 'market'>;
    supplier?: boolean;
    concurrency?: number;
    rpmLimit?: number;
}
export interface PageInput {
    page?: number;
    pageSize?: number;
}
export interface NativePage<T> {
    items: T[];
    total: string;
    page: string;
    pageSize: string;
    pages: string;
    source: 'native_http_observation';
    debitReceipt: false;
}
export interface AliasLookup {
    consumer?: Consumer;
    coverage: 'complete' | 'partial';
    ambiguous: boolean;
}
export interface UserSession {
    sessionRef: string;
    userId: NativeId;
    expiresAt?: string;
}
export interface LoginUserInput {
    alias: string;
    password: string;
    userId: NativeId;
}
export interface NativeKey {
    id: NativeId;
    userId: NativeId;
    name: string;
    groupId: NativeId | null;
    status: string;
    prefix: string;
    quota?: NumericString;
    quotaUsed?: NumericString;
    expiresAt?:string|null;
    lastUsedAt?:string|null;
    createdAt?:string;
    ipAllowlist?:string[];
}
export interface CreatedNativeKey extends NativeKey {
    keyRef: string;
    demoKey: boolean;
}
export interface KeyInput {
    name: string;
    group: 'official' | 'market';
    supplier?: boolean;
    quota?: NumericString;
    expiresInDays?: number;
    ipAllowlist?:string[];
}
export interface KeyUpdateInput {
    name?: string;
    group?: 'official' | 'market';
    supplier?: boolean;
    status?: 'active' | 'inactive';
    quota?: NumericString;
    expiresAt?:string|null;
    ipAllowlist?:string[];
}
export interface BalanceInput {
    userId: NativeId;
    amount: NumericString;
    notes: string;
}
export interface UsageQuery extends PageInput {
    userId?: NativeId;
    apiKeyId?: NativeId;
    accountId?: NativeId;
    requestId?: string;
    startDate: string;
    endDate: string;
    timezone: string;
    sortOrder?: 'asc' | 'desc';
}
export interface UsageObservation {
    id: NativeId;
    userId: NativeId;
    apiKeyId: NativeId;
    accountId: NativeId | null;
    requestId: string;
    model: string;
    inputTokens: NumericString;
    outputTokens: NumericString;
    totalCost: NumericString;
    actualCost: NumericString;
    createdAt: string;
    billingType: NumericString;
    source: 'native_http_observation';
    debitReceipt: false;
}
export interface GrokAuthorization {
    authUrl: string;
    sessionId: string;
    state: string;
}
export interface GrokExchangeInput {
    sessionId: string;
    code: string;
    state: string;
}
export interface GrokCredentialHandle {
    credentialRef: string;
    expiresAt: string;
    subject?: string;
    teamId?: string;
}
export interface AccountObservation {
    id: NativeId;
    name: string;
    platform: string;
    type: string;
    status: string;
    schedulable: boolean;
    groupIds: NativeId[];
    concurrencyLimit?: number;
}
export interface QuarantinedAccountInput {
    name: string;
    credentialRef: string;
    concurrency?: number;
    priority?: number;
}
export interface UserGroupsInput {
    userId: NativeId;
    groups: Array<'official' | 'market'>;
    supplier?: boolean;
}
export interface NativeCapabilities {
    passwordAuthEnabled: boolean;
    creditOperationQuery: 'unsupported';
    usageDebitReceipts: false;
    liveVerified: false;
}
export interface NativeSub2Api {
    createConsumer(input: CreateConsumerInput, operation: WriteOperation): Promise<RemoteOutcome<Consumer>>;
    getConsumer(id: NativeId): Promise<RemoteOutcome<Consumer>>;
    findConsumerByAlias(alias: string): Promise<RemoteOutcome<AliasLookup>>;
    loginUser(input: LoginUserInput, operation: WriteOperation): Promise<RemoteOutcome<UserSession>>;
    refreshUser(sessionRef: string, operation: WriteOperation): Promise<RemoteOutcome<UserSession>>;
    listKeys(sessionRef: string, page?: PageInput): Promise<RemoteOutcome<NativePage<NativeKey>>>;
    createKey(sessionRef: string, input: KeyInput, operation: WriteOperation): Promise<RemoteOutcome<CreatedNativeKey>>;
    updateKey(sessionRef: string, id: NativeId, input: KeyUpdateInput, operation: WriteOperation): Promise<RemoteOutcome<NativeKey>>;
    revokeKey(sessionRef: string, id: NativeId, operation: WriteOperation): Promise<RemoteOutcome<NativeKey>>;
    addBalance(input: BalanceInput, operation: WriteOperation): Promise<RemoteOutcome<Consumer>>;
    subtractBalance(input: BalanceInput, operation: WriteOperation): Promise<RemoteOutcome<Consumer>>;
    queryCreditOperation(operationId: string): Promise<RemoteOutcome<{
        supported: false;
    }>>;
    listUsagePage(input: UsageQuery): Promise<RemoteOutcome<NativePage<UsageObservation>>>;
    generateGrokAuthUrl(operation: WriteOperation): Promise<RemoteOutcome<GrokAuthorization>>;
    exchangeGrokCode(input: GrokExchangeInput, operation: WriteOperation): Promise<RemoteOutcome<GrokCredentialHandle>>;
    createQuarantinedAccount(input: QuarantinedAccountInput, operation: WriteOperation): Promise<RemoteOutcome<AccountObservation>>;
    setSchedulable(id: NativeId, value: boolean, operation: WriteOperation): Promise<RemoteOutcome<AccountObservation>>;
    configureAccount?(id:NativeId,input:{groupIds:NativeId[];concurrencyLimit:number},operation:WriteOperation):Promise<RemoteOutcome<AccountObservation>>;
    readGrokUsage?(id: NativeId): Promise<RemoteOutcome<import('./grok-usage.js').NativeGrokUsageObservation>>;
    readAccount(id: NativeId): Promise<RemoteOutcome<AccountObservation>>;
    listAccounts(page?: PageInput): Promise<RemoteOutcome<NativePage<AccountObservation>>>;
    configureUserGroups(input: UserGroupsInput, operation: WriteOperation): Promise<RemoteOutcome<Consumer>>;
    stopConsumer?(id:NativeId,operation:WriteOperation):Promise<RemoteOutcome<Consumer>>;
    getCapabilities(): Promise<RemoteOutcome<NativeCapabilities>>;
}

