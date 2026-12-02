import type { PlatformState } from '@anygrok/domain';
import { StoreError } from './errors.js';
import { canonicalJson } from './json.js';

type Row = Record<string, unknown>;
function fail(rule: string): never { throw new StoreError('INVALID_STATE', 'Storage invariant rejected: ' + rule); }
function rows(state: PlatformState, name: string): Record<string, Row> {
    const value = (state as unknown as Row)[name];
    if (value === undefined) return {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(name + ':dictionary');
    return value as Record<string, Row>;
}
function pick(row: Row, fields: readonly string[]): Row { return Object.fromEntries(fields.filter(k => Object.hasOwn(row, k)).map(k => [k, row[k]])); }
function retain(before: PlatformState, after: PlatformState, name: string, fields?: readonly string[]): void {
    const old = rows(before, name), next = rows(after, name);
    for (const [key, row] of Object.entries(old)) {
        const value = next[key];
        if (!value || canonicalJson(fields ? pick(row, fields) : row) !== canonicalJson(fields ? pick(value, fields) : value)) fail(name + ':immutable-history');
    }
}
function unique(state: PlatformState, name: string, fields: readonly string[], required = false): void {
    const seen = new Set<string>();
    for (const row of Object.values(rows(state, name))) {
        const values = fields.map(f => row[f]);
        if (values.some(v => v === null || v === undefined || v === '')) { if (required) fail(name + ':missing-economic-key'); else continue; }
        const key = canonicalJson(values);
        if (seen.has(key)) fail(name + ':permanent-unique');
        seen.add(key);
    }
}
function ref(state: PlatformState, name: string, field: string, parent: string): void {
    for (const row of Object.values(rows(state, name))) {
        const value = row[field];
        if (value !== undefined && value !== null && (typeof value !== 'string' || !Object.hasOwn(rows(state, parent), value))) fail(name + ':foreign-key:' + field);
    }
}
/** Decimal strings are converted to exact fixed-point integers, never Number/rounding. */
export function exactAmount(value: unknown, signed = false): bigint {
    if (typeof value !== 'string' || !(signed ? /^-?(0|[1-9][0-9]*)([.][0-9]{1,12})?$/ : /^(0|[1-9][0-9]*)([.][0-9]{1,12})?$/).test(value) || /^-0([.]0+)?$/.test(value)) fail('amount:lexical-scale');
    const negative = value.startsWith('-'), raw = negative ? value.slice(1) : value;
    const [integer = '', fraction = ''] = raw.split('.');
    if (integer.length > 26) fail('amount:range');
    const amount = BigInt(integer + fraction.padEnd(12, '0'));
    return negative ? -amount : amount;
}
function ledger(state: PlatformState): void {
    const balances = new Map<string, bigint>();
    for (const journal of Object.values(state.journals)) {
        if (journal.status !== 'posted' && journal.state !== 'posted') continue;
        if (!Array.isArray(journal.lines) || journal.lines.length < 2 || typeof journal.currency !== 'string') fail('journal:shape');
        let debit = 0n, credit = 0n;
        for (const item of journal.lines) {
            if (!item || typeof item !== 'object' || Array.isArray(item)) fail('journal:line');
            const line = item as Row, amount = exactAmount(line.amount);
            if (amount <= 0n || typeof line.owner !== 'string' || !line.owner || typeof line.account !== 'string' || !line.account || !['debit','credit'].includes(String(line.side)) || !['debit','credit'].includes(String(line.normal))) fail('journal:line');
            if (line.side === 'debit') debit += amount; else credit += amount;
            const key = JSON.stringify([line.owner, line.account, journal.currency]);
            balances.set(key, (balances.get(key) ?? 0n) + (line.side === line.normal ? amount : -amount));
        }
        if (debit <= 0n || debit !== credit) fail('journal:balance');
    }
    for (const [key, account] of Object.entries(state.ledgerAccounts)) {
        const balance = exactAmount(account.balance, true);
        if (balance !== (balances.get(key) ?? 0n)) fail('ledger:projection');
        if (account.nonnegative_required === true && balance < 0n) fail('ledger:negative');
        balances.delete(key);
    }
    if ([...balances.values()].some(v => v !== 0n)) fail('ledger:missing-account');
    for (const lot of Object.values(state.fundingLots)) {
        const initial = exactAmount(lot.initial);
        const sum = ['consumed','refund_reserved','refunded','expired','remaining'].reduce((n, field) => n + exactAmount(lot[field]), 0n);
        if (initial !== sum) fail('lot:conservation');
    }
}
/** Enforced at the store commit boundary, including callers that bypass the domain engine. */
export function assertStateTransition(before: PlatformState, after: PlatformState): void {
    if (before.demo !== after.demo || before.schemaVersion !== after.schemaVersion || before.createdAt !== after.createdAt) fail('state:identity');
    if (!Array.isArray(before.audit) || !Array.isArray(after.audit) || after.audit.length < before.audit.length) fail('audit:append-only');
    for (let i=0;i<before.audit.length;i++) if (canonicalJson(before.audit[i]) !== canonicalJson(after.audit[i])) fail('audit:immutable-prefix');
    const auditIds = new Set<unknown>();
    for (const event of after.audit) { if (!event.audit_id || auditIds.has(event.audit_id)) fail('audit:unique-id'); auditIds.add(event.audit_id); }
    for (const name of ['identities','journals','paymentReceipts','allocations','settlementLines','agreements']) retain(before, after, name);
    for (const [key, old] of Object.entries(rows(before,'evidenceRecords'))) {
        const next=rows(after,'evidenceRecords')[key];
        const immutable=(row:Row)=>Object.fromEntries(Object.entries(row).filter(([field])=>!['status','revoked_at','revision'].includes(field)));
        if(!next||canonicalJson(immutable(old))!==canonicalJson(immutable(next)))fail('evidence:immutable-facts');
        if(old.revoked_at!=null){if(canonicalJson(old)!==canonicalJson(next))fail('evidence:revocation-final');}
        else if(canonicalJson(old)!==canonicalJson(next)){
            if(old.status!=='verified'||next.status!=='revoked'||typeof next.revoked_at!=='string'||!Number.isFinite(Date.parse(next.revoked_at))||!after.audit.slice(before.audit.length).some(event=>event.target_id===key))fail('evidence:audited-one-way-revocation');
        }
    }
    retain(before, after, 'bindingEpochs', ['resource_id','binding_epoch','supplier_id','user_id','ownership_version_id','policy','started_at','simulation','economic_subject_key','native_namespace','native_account_id']);
    for (const [key, old] of Object.entries(rows(before, 'bindingEpochs'))) {
        const next = rows(after,'bindingEpochs')[key]!;
        if (old.ended_at != null && next.ended_at !== old.ended_at) fail('epoch:single-close');
        if (old.ended_at == null && next.ended_at != null && (typeof next.ended_at !== 'string' || !next.drain_evidence_ref || !next.stop_confirmed_at)) fail('epoch:close-evidence');
    }
    retain(before, after, 'quotes', ['quote_id','quote_version','consumer_id','beneficiary_id','terms','quote_digest','issued_at','expires_at']);
    retain(before, after, 'fundingLots', ['lot_id','consumer_id','order_id','source_kind','source_ref','initial','created_at']);
    retain(before, after, 'users', ['id','userId','subject','createdAt']);
    for (const name of ['consumers','suppliers','payments','creditOperations','operations','outbox','idempotency','supplies','usage','billingMirrors','earnings','settlements','payouts','refunds']) {
        for (const key of Object.keys(rows(before,name))) if (!Object.hasOwn(rows(after,name),key)) fail(name + ':history-retention');
    }
    unique(after,'identities',['provider','subject'],true);
    unique(after,'journals',['business_key'],true);
    unique(after,'paymentReceipts',['instance_id','merchant_ref','provider_transaction_ref']);
    // Legacy demo transaction IDs are global; live transaction identity includes its merchant namespace.
    unique(after,'paymentReceipts',after.demo ? ['transaction_id'] : ['transaction_key']);
    unique(after,'fundingLots',['consumer_id','source_kind','source_ref'],true);
    unique(after,'bindingEpochs',['resource_id','binding_epoch'],true);
    unique(after,'billingMirrors',['environment','native_instance','native_epoch','economic_debit_key']);
    unique(after,'supplies',['provider','economic_subject_ref','team_ref','product_ref']);
    unique(after,'supplies',['economic_subject_key']);
    if (!after.demo) for (const resource of Object.values(after.supplies)) {
        if (!resource.economic_subject_key || !resource.economic_subject || !resource.native_namespace) fail('supply:trusted-identity-required');
    }
    retain(before,after,'supplies',['resource_id','economic_subject_key','economic_subject','user_id','supplier_id']);
    for (const [name,field,parent] of [['consumers','user_id','users'],['suppliers','user_id','users'],['paymentReceipts','order_id','payments'],['payments','consumer_id','consumers'],['bindingEpochs','resource_id','supplies'],['bindingEpochs','supplier_id','suppliers'],['fundingLots','consumer_id','consumers']] as const) ref(after,name,field,parent);
    // Production native mappings require a complete namespace and permanent reverse uniqueness.
    const native = Object.values(after.consumers).filter(r => r.native_user_id != null);
    const namespaces = new Map<string,string>();
    for (const r of native) {
        const fields = ['environment','native_instance','native_epoch','native_user_id'];
        if (!after.demo && fields.some(k => typeof r[k] !== 'string' || !r[k])) fail('mapping:namespace-required');
        if (fields.some(k => !r[k])) continue;
        const key = canonicalJson(fields.map(k => r[k])), owner = String(r.consumer_id);
        if (namespaces.has(key) && namespaces.get(key) !== owner) fail('mapping:reverse-unique');
        namespaces.set(key,owner);
    }
    for (const [key, old] of Object.entries(before.consumers)) {
        if (old.native_user_id == null) continue;
        const next = after.consumers[key]!;
        for (const field of ['environment','native_instance','native_epoch','native_user_id']) if (old[field] != null && old[field] !== next[field]) fail('mapping:immutable-namespace-use-new-generation-record');
    }
    for(const [key,old]of Object.entries(before.operations)){
        const next=after.operations[key]!;if(!next)continue;
        if(old.first_send_at!=null){
            for(const field of ['intent','intent_digest','first_send_at'])if(canonicalJson(old[field]??null)!==canonicalJson(next[field]??null))fail('operation:original-sent-intent');
            if(old.connector_binding!=null&&canonicalJson(old.connector_binding)!==canonicalJson(next.connector_binding??null))fail('operation:original-connector-binding');
            if(next.remote_effect==='not_sent')fail('operation:sent-effect-monotonic');
        }
        if(old.send_fence!=null&&next.send_fence!=null&&BigInt(String(next.send_fence))<BigInt(String(old.send_fence)))fail('operation:send-fence-monotonic');
    }
    ledger(after);
}
