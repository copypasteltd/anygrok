import { createHash } from 'node:crypto';
import type { DomainRecord, PlatformState } from '@anygrok/domain';
import { StoreError } from './errors.js';
import { canonicalJson } from './json.js';
import { exactAmount } from './invariants.js';

/** Structural SQL boundary. All identifiers below are source literals, all values parameters. */
export interface RelationalTransaction {
    $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
    $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<number>;
}
export interface RelationalConnection extends RelationalTransaction {
    $transaction<T>(fn: (tx: RelationalTransaction) => Promise<T>, options: { maxWait: number; timeout: number; isolationLevel: 'ReadCommitted' }): Promise<T>;
}
export const RELATIONAL_MAPPING_VERSION = 1;
export const NORMALIZED_CORE_TABLES = ['integration_instances','policy_versions','currency_policies','platform_users','external_identities','secret_refs','auth_sessions','step_up_evidence','consumer_accounts','supplier_profiles','related_beneficiary_links','feature_gates','supply_resources','binding_epochs','epoch_lifecycles','gateway_mappings','api_key_refs','supply_authorization_sessions','resource_credentials','capacity_observations','api_idempotency','financial_quotes','payment_orders','payment_attempts','payment_receipts','native_operations','credit_operations','funding_lots','ingestion_cursors','native_usage_sources','logical_requests','request_attempt_evidence','debit_verifications','billing_mirrors','funding_allocations','funding_allocation_adjustments','ledger_accounts','ledger_balances','journals','journal_lines','attributions','earning_lines','financial_adjustments','settlement_batches','settlement_statements','settlement_lines','reserve_holds','reserve_releases','payout_destination_versions','withdrawal_orders','withdrawal_approvals','payout_attempts','payout_results','refund_cases','refund_lot_reservations','refund_attempts','provider_disputes','inbox_events','outbox_events','audit_events','risk_cases','native_balance_snapshots','reconciliation_runs','reconciliation_differences','source_scan_runs','control_barriers'] as const;
export function stableUuid(namespace: string, key: string): string {
    const h = createHash('sha256').update(namespace + '\0' + key).digest('hex');
    return h.slice(0,8)+'-'+h.slice(8,12)+'-5'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);
}
function digest(value: unknown): string { return createHash('sha256').update(canonicalJson(value)).digest('hex'); }
function uuid(value: string): void { if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value)) throw new StoreError('INVALID_STATE','Relational identifier must be a UUID.'); }
function nonempty(value: string): void { if (!value || value.length>1024) throw new StoreError('INVALID_STATE','Relational text is missing or too long.'); }
function hash(value: string): string { const raw=value.startsWith('sha256:')?value.slice(7):value; if(!/^[a-f0-9]{64}$/.test(raw)) throw new StoreError('INVALID_STATE','A SHA-256 reference is required.'); return raw; }
function timestamp(value:string):void { if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[.]\d{1,6})?Z$/.test(value)||!Number.isFinite(Date.parse(value))) throw new StoreError('INVALID_STATE','UTC timestamp required.'); }

export interface IntegrationInstance { id:string; environment:string; kind:'native'|'payment'|'payout'; instanceKey:string; generation:string; contractDigest:string; status:'disabled'|'verified'|'degraded'; createdAt:string; }
export interface NativeSource { id:string; instanceId:string; rowKey:string; payloadDigest:string; evidenceRef:string; requestId:string|null; apiKeyId:string|null; userId:string|null; accountId:string|null; actualCost:string|null; totalCost:string|null; metering:DomainRecord; occurredAt:string|null; fetchedAt:string; contractDigest:string; observation:'source_only'|'provisional'|'reconciled'|'held'; }
export interface GatewayMapping { id:string; instanceId:string; externalId:string; objectType:'user'|'account'; consumerId:string|null; resourceId:string|null; bindingEpoch:string|null; createdAt:string; }
/** Typed repositories intentionally cover a subset. Tables are NOT marked implemented by presence. */
export class RelationalRepositories {
    constructor(readonly tx: RelationalTransaction) {}
    async registerInstance(row:IntegrationInstance):Promise<void> {
        uuid(row.id); nonempty(row.environment);nonempty(row.instanceKey);timestamp(row.createdAt);
        if(!/^[1-9][0-9]*$/.test(row.generation))throw new StoreError('INVALID_STATE','Generation must be a positive decimal string.');
        await this.tx.$executeRaw`INSERT INTO anygrok_business.integration_instances(id,environment,kind,instance_key,generation,contract_digest,status,created_at)
        VALUES(${row.id}::uuid,${row.environment},${row.kind},${row.instanceKey},${row.generation}::bigint,${hash(row.contractDigest)}::anygrok_business.digest256,${row.status},${row.createdAt}::timestamptz) ON CONFLICT(id) DO NOTHING`;
        const existing=await this.tx.$queryRaw<{environment:string;instance_key:string;generation:string;contract_digest:string;kind:string}[]>`SELECT environment,kind,instance_key,generation::text,contract_digest FROM anygrok_business.integration_instances WHERE id=${row.id}::uuid`;
        const old=existing[0];
        if(!old||old.environment!==row.environment||old.kind!==row.kind||old.instance_key!==row.instanceKey||old.generation!==row.generation||old.contract_digest!==hash(row.contractDigest))throw new StoreError('INVALID_STATE','Integration namespace identity conflict.');
    }
    async insertMapping(row:GatewayMapping):Promise<void> {
        uuid(row.id);uuid(row.instanceId);nonempty(row.externalId);timestamp(row.createdAt);
        if(row.objectType==='user'?(row.consumerId===null||row.resourceId!==null||row.bindingEpoch!==null):(row.consumerId!==null||row.resourceId===null||!row.bindingEpoch))throw new StoreError('INVALID_STATE','Mapping target mismatch.');
        if(row.consumerId)uuid(row.consumerId);if(row.resourceId)uuid(row.resourceId);
        await this.tx.$executeRaw`INSERT INTO anygrok_business.gateway_mappings(id,instance_id,object_type,external_id,consumer_id,resource_id,binding_epoch,active,created_at)
        VALUES(${row.id}::uuid,${row.instanceId}::uuid,${row.objectType},${row.externalId},${row.consumerId}::uuid,${row.resourceId}::uuid,${row.bindingEpoch}::bigint,true,${row.createdAt}::timestamptz)`;
    }
    async insertNativeSource(row:NativeSource):Promise<void> {
        uuid(row.id);uuid(row.instanceId);nonempty(row.rowKey);nonempty(row.evidenceRef);timestamp(row.fetchedAt);if(row.occurredAt)timestamp(row.occurredAt);
        // Preserve raw amount lexemes; this is an observation, never a financial receipt.
        await this.tx.$executeRaw`INSERT INTO anygrok_business.native_usage_sources(id,instance_id,source_row_key,payload_digest,evidence_ref,native_request_id,native_api_key_id,native_user_id,native_account_id,raw_actual_cost,raw_total_cost,raw_metering,occurred_at,fetched_at,source_contract_digest,observation_level)
        VALUES(${row.id}::uuid,${row.instanceId}::uuid,${row.rowKey},${hash(row.payloadDigest)}::anygrok_business.digest256,${row.evidenceRef},${row.requestId},${row.apiKeyId},${row.userId},${row.accountId},${row.actualCost},${row.totalCost},${canonicalJson(row.metering)}::jsonb,${row.occurredAt}::timestamptz,${row.fetchedAt}::timestamptz,${hash(row.contractDigest)}::anygrok_business.digest256,${row.observation})`;
    }
    async postCashReceipt(receiptId:string,journalId:string,clearingAccountId:string,prepaidAccountId:string):Promise<string> {
        for(const id of [receiptId,journalId,clearingAccountId,prepaidAccountId])uuid(id);
        const rows=await this.tx.$queryRaw<{id:string}[]>`SELECT anygrok_business.post_cash_receipt(${receiptId}::uuid,${journalId}::uuid,${clearingAccountId}::uuid,${prepaidAccountId}::uuid) AS id`;
        if(!rows[0])throw new StoreError('DATABASE_ERROR','Receipt builder did not return its journal.');return rows[0].id;
    }
    async postConsumptionMirror(mirrorId:string,journalId:string,prepaidAccountId:string,revenueAccountId:string):Promise<string> {
        for(const id of [mirrorId,journalId,prepaidAccountId,revenueAccountId])uuid(id);
        const rows=await this.tx.$queryRaw<{id:string}[]>`SELECT anygrok_business.post_consumption_mirror(${mirrorId}::uuid,${journalId}::uuid,${prepaidAccountId}::uuid,${revenueAccountId}::uuid) AS id`;
        if(!rows[0])throw new StoreError('DATABASE_ERROR','Mirror builder did not return its journal.');return rows[0].id;
    }
    async journal(id:string):Promise<{id:string;business_key:string;state:string;currency:string}|undefined> {
        uuid(id); const rows=await this.tx.$queryRaw<{id:string;business_key:string;state:string;currency:string}[]>`SELECT id::text,business_key,state,currency FROM anygrok_business.journals WHERE id=${id}::uuid`;return rows[0];
    }
}
/** A transaction may write a source, append audit and invoke a restricted builder atomically.
 * The supplied connection must be the dedicated approved role. No role switching or DDL occurs here. */
export class RelationalUnitOfWork {
    constructor(private readonly db:RelationalConnection){}
    async transaction<T>(fn:(repos:RelationalRepositories)=>Promise<T>):Promise<T>{
        try{return await this.db.$transaction(async tx=>{
            await tx.$queryRaw`SELECT set_config('lock_timeout','5000ms',true)`;
            return fn(new RelationalRepositories(tx));
        },{maxWait:5000,timeout:15000,isolationLevel:'ReadCommitted'});}catch(error){if(error instanceof StoreError)throw error;throw new StoreError('DATABASE_ERROR','Relational transaction failed or commit acknowledgement is unknown; reconcile before retry.');}
    }
}
/** Real write path used by PostgresStore, mapping v1. Identity and audit are normalized, not a generic JSON mirror. */
export async function syncNormalizedIdentityAndAudit(tx:RelationalTransaction,before:PlatformState|undefined,after:PlatformState,environment:string):Promise<void>{
    nonempty(environment);
    for(const user of Object.values(after.users)){
        const old=before?.users[user.id];if(old&&canonicalJson(old)===canonicalJson(user))continue;
        uuid(user.id);timestamp(user.createdAt);
        const status=user.status==='suspended'?'restricted':user.status;
        await tx.$executeRaw`INSERT INTO anygrok_business.platform_users(id,status,display_name,revision,created_at)
        VALUES(${user.id}::uuid,${status},${user.name},${user.revision}::bigint,${user.createdAt}::timestamptz)
        ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status,display_name=EXCLUDED.display_name,revision=EXCLUDED.revision`;
    }
    for(const [key,row] of Object.entries(after.identities)){
        if(before?.identities[key])continue;uuid(row.userId);nonempty(row.subject);nonempty(row.provider);
        const id=stableUuid('external-identity/v1',canonicalJson([environment,row.provider,row.subject]));
        await tx.$executeRaw`INSERT INTO anygrok_business.external_identities(id,user_id,environment,provider,stable_subject,verified_at)
        VALUES(${id}::uuid,${row.userId}::uuid,${environment},${row.provider},${row.subject},${after.users[row.userId]?.createdAt ?? after.createdAt}::timestamptz) ON CONFLICT(id) DO NOTHING`;
        const prior=await tx.$queryRaw<{user_id:string}[]>`SELECT user_id::text FROM anygrok_business.external_identities WHERE id=${id}::uuid`;
        if(prior[0]?.user_id!==row.userId)throw new StoreError('INVALID_STATE','Permanent external identity ownership conflict.');
    }
    for(let index=before?.audit.length ?? 0;index<after.audit.length;index++){
        const row=after.audit[index]!, id=String(row.audit_id);uuid(id);
        const actor=String(row.actor_ref ?? 'service:unknown'), userId=after.users[actor]?actor:null;
        const subjectId=typeof row.target_id==='string'&&/^[a-f0-9-]{36}$/i.test(row.target_id)?row.target_id:null;
        const correlation=typeof row.request_id==='string'&&/^[a-f0-9-]{36}$/i.test(row.request_id)?row.request_id:stableUuid('audit-correlation/v1',id);
        const previous=index===0?null:digest(after.audit[index-1]); const eventDigest=digest(row);
        await tx.$executeRaw`INSERT INTO anygrok_business.audit_events(id,actor_user_id,actor_service_ref,action,subject_type,subject_id,correlation_id,reason_code,evidence_ref,payload_redacted,previous_digest,event_digest,occurred_at)
        VALUES(${id}::uuid,${userId}::uuid,${userId?null:actor},${String(row.action)},${String(row.target_type)},${subjectId}::uuid,${correlation}::uuid,${typeof row.reason_code==='string'?row.reason_code:null},${typeof row.evidence_ref==='string'?row.evidence_ref:null},${canonicalJson(row)}::jsonb,${previous}::anygrok_business.digest256,${eventDigest}::anygrok_business.digest256,${String(row.occurred_at)}::timestamptz) ON CONFLICT(id) DO NOTHING`;
        const prior=await tx.$queryRaw<{event_digest:string}[]>`SELECT event_digest FROM anygrok_business.audit_events WHERE id=${id}::uuid`;
        if(prior[0]?.event_digest!==eventDigest)throw new StoreError('STATE_CORRUPT','Normalized audit history disagrees with aggregate.');
    }
}
/** Production commits cannot invent a journal by inserting it in the compatibility JSON. */
export async function requireNormalizedJournals(tx:RelationalTransaction,before:PlatformState,after:PlatformState):Promise<void>{
    if(after.demo)return;
    for(const [id,row]of Object.entries(after.journals)){
        if(before.journals[id])continue;const journalId=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id)?id:stableUuid('platform-opaque-id/v2',id);
        const journal=await tx.$queryRaw<{business_key:string;state:string;currency:string}[]>`SELECT business_key,state,currency FROM anygrok_business.journals WHERE id=${journalId}::uuid`;
        if(!journal[0]||journal[0].state!=='posted'||journal[0].business_key!==row.business_key||journal[0].currency!==(after.financialPolicies[String(row.policy_id)]?.payload as DomainRecord|undefined)?.currency_code)throw new StoreError('INVALID_STATE','Production journal must be posted by the restricted normalized source builder first.');
        const lines=await tx.$queryRaw<{owner:string;account:string;side:string;normal:string;amount:string}[]>`SELECT coalesce(ac.consumer_id::text,ac.supplier_id::text,'platform') AS owner,ac.code AS account,l.side,ac.normal_side AS normal,l.amount::text AS amount FROM anygrok_business.journal_lines l JOIN anygrok_business.ledger_accounts ac ON ac.id=l.account_id WHERE l.journal_id=${journalId}::uuid ORDER BY l.line_no`;
        if(!Array.isArray(row.lines)||lines.length!==row.lines.length)throw new StoreError('INVALID_STATE','Normalized journal line coverage mismatch.');
        for(let i=0;i<lines.length;i++){const actual=lines[i]!, expected=row.lines[i] as unknown as Record<string,unknown>;const owner=String(expected.owner),normalizedOwner=owner==='platform'?'platform':/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(owner)?owner.toLowerCase():stableUuid('platform-opaque-id/v2',owner);if(actual.owner!==normalizedOwner||actual.account!==expected.account||actual.side!==expected.side||actual.normal!==expected.normal||exactAmount(actual.amount)!==exactAmount(expected.amount))throw new StoreError('INVALID_STATE','Normalized journal content mismatch.');}
    }
}
