import type { PlatformState } from '@anygrok/domain';
import { assertStateTransition } from './invariants.js';
import { requireNormalizedJournals, syncNormalizedIdentityAndAudit } from './relational.js';
import { syncNormalizedNamespaces } from './namespace-repository.js';
import {createNormalizedStoreUnit} from './normalized-plan.js';
import {applyPreparedUnitRoot} from './normalized-unit.js';
import type {PreparedUnitPort} from './prepared-unit-port.js';
import {currentNormalizedProposalContext} from './normalized-proposal-context.js';
import {syncNormalizedAuth} from './normalized-auth.js';
import {syncNormalizedDispatch} from './normalized-dispatch.js';
import {syncReconciliationDiagnostics} from './reconciliation-diagnostic.js';
import type { PlatformStore, PostgresStoreOptions } from './store.js';
import { StoreError, positiveInteger } from './errors.js';
import { canonicalJson, cloneState, detachResult, DEFAULT_MAX_STATE_BYTES, makeEnvelope, nextRevision, parseEnvelope, type StateEnvelope } from './json.js';
import { SerialQueue, runCallback } from './serial.js';
/** Narrow structural boundary, so demo imports never require generated Prisma code. */
interface PrismaTransaction {
    $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
    $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<number>;
}
interface PrismaConnection extends PrismaTransaction {
    $transaction<T>(fn: (tx: PrismaTransaction) => Promise<T>, options: {
        maxWait: number;
        timeout: number;
        isolationLevel: 'ReadCommitted';
    }): Promise<T>;
    $disconnect(): Promise<void>;
}
class CallbackFailure {
    constructor(readonly original: unknown) { }
}
interface Row {
    version: number;
    revision: string;
    digest: string;
    payload: unknown;
}
interface GeneratedPrisma {
    PrismaClient: new (options: {
        datasourceUrl: string;
        log: never[];
    }) => PrismaConnection;
}
function connectionIdentity(raw: string): string {
    try {
        const url = new URL(raw);
        if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.hash || !url.pathname || url.pathname === '/')
            throw new Error('url');
        const database = decodeURIComponent(url.pathname.slice(1));
        if (!database || ['postgres', 'template0', 'template1'].includes(database.toLowerCase()))
            throw new Error('system');
        const host = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase()) ? 'loopback' : url.hostname.toLowerCase();
        return host + ':' + (url.port || '5432') + '/' + database;
    }
    catch {
        throw new StoreError('INVALID_CONFIG', 'A dedicated PostgreSQL business database URL is required; system databases are forbidden.');
    }
}
/** No network access: validate identity before Prisma is imported or connected. */
export function validateBusinessDatabaseUrl(databaseUrl: string, nativeDatabaseUrl?: string): string {
    const identity = connectionIdentity(databaseUrl);
    if (nativeDatabaseUrl && identity === connectionIdentity(nativeDatabaseUrl))
        throw new StoreError('INVALID_CONFIG', 'Business and native database identities must be different, regardless of credentials or schema.');
    const url = new URL(databaseUrl);
    const schema = url.searchParams.get('schema');
    if (schema && schema !== 'anygrok_business')
        throw new StoreError('INVALID_CONFIG', 'PostgresStore schema must be anygrok_business.');
    url.searchParams.set('schema', 'anygrok_business');
    return url.toString();
}
/** Independent source processes connect only through the business package and its checked identity. */
export async function openReadOnlyBusinessDatabase(databaseUrl:string,nativeIdentity:string):Promise<Pick<PrismaConnection,'$queryRaw'|'$executeRaw'|'$disconnect'>>{const datasourceUrl=validateBusinessDatabaseUrl(databaseUrl,nativeIdentity);const generated=await import(new URL('../generated/client/index.js',import.meta.url).href) as GeneratedPrisma;const db=new generated.PrismaClient({datasourceUrl,log:[]});try{const rows=await db.$queryRaw<{safe:boolean}[]>`SELECT NOT r.rolsuper AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolbypassrls AND NOT has_schema_privilege(current_user,'anygrok_business','CREATE') AND NOT has_table_privilege(current_user,'anygrok_business.runtime_state','INSERT,UPDATE,DELETE,TRUNCATE') AND NOT has_any_column_privilege(current_user,'anygrok_business.runtime_state','UPDATE') AND NOT has_table_privilege(current_user,'anygrok_business.normalized_evidence_registry','INSERT,UPDATE,DELETE,TRUNCATE') AS safe FROM pg_roles r WHERE r.rolname=current_user`;if(rows.length!==1||rows[0]?.safe!==true)throw new StoreError('INVALID_CONFIG','Independent source requires a read-only business database role');return db;}catch(error){await db.$disconnect().catch(()=>undefined);throw error;}}
/** Production service login must not own tables or inherit financial/verifier powers. */
export async function assertRuntimeDatabaseRole(tx: PrismaTransaction): Promise<void> {
    const rows = await tx.$queryRaw<{ safe: boolean }[]>`SELECT (
      NOT r.rolsuper AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolbypassrls
      AND pg_has_role(current_user,'anygrok_runtime','MEMBER')
      AND NOT pg_has_role(current_user,'anygrok_ledger_builder','MEMBER')
      AND NOT pg_has_role(current_user,'anygrok_evidence_verifier','MEMBER')
      AND NOT pg_has_role(current_user,'anygrok_financial_provisioner','MEMBER')
      AND NOT pg_has_role(current_user,'anygrok_financial_commands','MEMBER')
      AND NOT has_schema_privilege(current_user,'anygrok_business','CREATE')
      AND NOT has_table_privilege(current_user,'anygrok_business.audit_events','UPDATE,DELETE,TRUNCATE')
      AND NOT has_any_column_privilege(current_user,'anygrok_business.audit_events','UPDATE')
      AND NOT has_table_privilege(current_user,'anygrok_business.journals','INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_any_column_privilege(current_user,'anygrok_business.journals','UPDATE')
      AND NOT has_table_privilege(current_user,'anygrok_business.debit_verifications','INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_table_privilege(current_user,'anygrok_business.journal_lines','INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_table_privilege(current_user,'anygrok_business.ledger_balances','INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_table_privilege(current_user,'anygrok_business.payment_receipts','INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_table_privilege(current_user,'anygrok_business.billing_mirrors','INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT has_function_privilege(current_user,'anygrok_business.post_journal(uuid,anygrok_business.digest256)','EXECUTE')
      AND NOT has_function_privilege(current_user,'anygrok_business.post_cash_receipt(uuid,uuid,uuid,uuid)','EXECUTE')
      AND NOT has_function_privilege(current_user,'anygrok_business.post_consumption_mirror(uuid,uuid,uuid,uuid)','EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='anygrok_business' AND c.relowner=r.oid)
    ) AS safe FROM pg_roles r WHERE r.rolname=current_user`;
    if (rows.length!==1 || rows[0]?.safe!==true) throw new StoreError('INVALID_CONFIG','Runtime database role is privileged, owns business objects, or lacks the dedicated runtime role; separate audit/ledger/verifier duties are mandatory.');
}
/** Prisma 6 interactive transaction with one row lock shared by API and worker. */
export class PostgresStore implements PlatformStore {
    private readonly queue = new SerialQueue();
    private readonly timeoutMs: number;
    private readonly lockTimeoutMs: number;
    private readonly maxBytes: number;
    private readonly demo: boolean;
    private readonly environment: string;
    private readonly preparedUnitPort: PreparedUnitPort | undefined;
    private constructor(private readonly db: PrismaConnection, options: PostgresStoreOptions) {
        this.demo = options.demo;
        this.preparedUnitPort = options.preparedUnitPort;
        this.environment = options.environment ?? (options.demo ? 'simulation' : '');
        if (!this.environment) throw new StoreError('INVALID_CONFIG','Production store requires an approved environment namespace.');
        this.timeoutMs = positiveInteger(options.transactionTimeoutMs, 5000, 'transactionTimeoutMs');
        this.lockTimeoutMs = positiveInteger(options.lockTimeoutMs, 5000, 'lockTimeoutMs');
        this.maxBytes = positiveInteger(options.maxStateBytes, DEFAULT_MAX_STATE_BYTES, 'maxStateBytes', 128 * 1024 * 1024);
    }
    static async open(options: PostgresStoreOptions): Promise<PostgresStore> {
        if (!options.demo && !options.nativeDatabaseUrl) throw new StoreError('INVALID_CONFIG', 'Production storage requires the native database identity for explicit isolation validation.');
        const datasourceUrl = validateBusinessDatabaseUrl(options.databaseUrl, options.nativeDatabaseUrl);
        if (process.env.NODE_ENV === 'production' && options.demo)
            throw new StoreError('INVALID_CONFIG', 'Demo state must not be connected by a production process.');
        // Generate to packages/db/generated/client (never write application files in node_modules).
        const generatedUrl = new URL('../generated/client/index.js', import.meta.url);
        let generated: GeneratedPrisma;
        try {
            generated = await import(generatedUrl.href) as GeneratedPrisma;
        }
        catch {
            throw new StoreError('INVALID_CONFIG', 'Prisma client is not generated. Run pnpm --filter @anygrok/db generate first.');
        }
        const db = new generated.PrismaClient({ datasourceUrl, log: [] });
        const store = new PostgresStore(db, options);
        let seed: StateEnvelope;
        try {
            seed = makeEnvelope(options.seed, '0', store.maxBytes);
        }
        catch (error) {
            await db.$disconnect().catch(() => undefined);
            throw error;
        }
        if (seed.payload.demo !== options.demo) {
            await db.$disconnect();
            throw new StoreError('INVALID_CONFIG', 'State demo mode must match PostgresStore configuration.');
        }
        try {
            await store.databaseWork(async (tx) => {
                if (!options.demo) await assertRuntimeDatabaseRole(tx);
                // ON CONFLICT serializes concurrent first-start initialization without overwriting data.
                await tx.$executeRaw `INSERT INTO "anygrok_business"."runtime_state" ("id", "version", "revision", "digest", "payload")
          VALUES ('platform', ${seed.version}, 0, ${seed.digest}, ${canonicalJson(seed.payload)}::jsonb)
          ON CONFLICT ("id") DO NOTHING`;
                const existing = await store.load(tx, true);
                await syncNormalizedIdentityAndAudit(tx, undefined, existing.payload, store.environment);
                await syncNormalizedNamespaces(tx, undefined, existing.payload);
                await syncNormalizedAuth(tx,undefined,existing.payload);
                await requireNormalizedJournals(tx, { ...existing.payload, journals: {} }, existing.payload);
                if (existing.payload.demo !== options.demo)
                    throw new StoreError('INVALID_CONFIG', 'Persisted state demo mode differs from PostgresStore configuration.');
            });
            return store;
        }
        catch (error) {
            await db.$disconnect().catch(() => undefined);
            throw error;
        }
    }
    private async databaseWork<T>(work: (tx: PrismaTransaction) => Promise<T>): Promise<T> {
        try {
            return await this.db.$transaction(async (tx) => {
                await tx.$queryRaw `SELECT set_config('lock_timeout', ${String(this.lockTimeoutMs)} || 'ms', true)`;
                await tx.$queryRaw `SELECT set_config('statement_timeout', ${String(this.timeoutMs + this.lockTimeoutMs)} || 'ms', true)`;
                return work(tx);
            }, { isolationLevel: 'ReadCommitted', maxWait: this.lockTimeoutMs, timeout: this.timeoutMs + this.lockTimeoutMs + 5000 });
        }
        catch (error) {
            // Domain failures propagate, while driver messages (which may embed URLs) do not.
            if (error instanceof CallbackFailure)
                throw error.original;
            if (error instanceof StoreError)
                throw error;
            throw new StoreError('DATABASE_ERROR', 'Business database transaction failed or its commit acknowledgement is unknown; read and reconcile before retrying external effects.');
        }
    }
    private async load(tx: PrismaTransaction, forUpdate: boolean): Promise<StateEnvelope> {
        const rows = forUpdate
            ? await tx.$queryRaw<Row[]> `SELECT "version", "revision"::text AS "revision", "digest", "payload"
          FROM "anygrok_business"."runtime_state" WHERE "id" = 'platform' FOR UPDATE`
            : await tx.$queryRaw<Row[]> `SELECT "version", "revision"::text AS "revision", "digest", "payload"
          FROM "anygrok_business"."runtime_state" WHERE "id" = 'platform'`;
        if (rows.length !== 1)
            throw new StoreError('STATE_CORRUPT', 'Business runtime singleton is missing; refusing to recreate it during normal reads.');
        const row = rows[0]!;
        const envelope = parseEnvelope(canonicalJson({ format: 'anygrok-runtime-state', version: row.version, revision: row.revision, digest: row.digest, payload: row.payload }), this.maxBytes);
        if (envelope.payload.demo !== this.demo)
            throw new StoreError('INVALID_CONFIG', 'Persisted state demo mode differs from PostgresStore configuration.');
        assertStateTransition(envelope.payload, envelope.payload);
        return envelope;
    }
    async read(): Promise<PlatformState> {
        return this.queue.run(() => this.databaseWork(async (tx) => cloneState((await this.load(tx, false)).payload, this.maxBytes)));
    }
    async transaction<T>(fn: (state: PlatformState) => T | Promise<T>): Promise<T> {
        // Preserve the original cross-connection demo transaction semantics and callback timeout tests.
        if (this.demo) return this.queue.run(() => this.databaseWork(async tx => {
            const previous=await this.load(tx,true),draft=cloneState(previous.payload,this.maxBytes);let result:T;
            try { result=await runCallback(()=>fn(draft),this.timeoutMs); } catch(error) { if(error instanceof StoreError)throw error;throw new CallbackFailure(error); }
            assertStateTransition(previous.payload,draft);const next=makeEnvelope(draft,nextRevision(previous.revision),this.maxBytes),detached=detachResult(result);
            await syncNormalizedIdentityAndAudit(tx,previous.payload,next.payload,this.environment);
            const affected=await tx.$executeRaw`UPDATE anygrok_business.runtime_state SET revision=${next.revision}::bigint,version=${next.version},digest=${next.digest},payload=${canonicalJson(next.payload)}::jsonb,updated_at=CURRENT_TIMESTAMP WHERE id='platform' AND revision=${previous.revision}::bigint`;
            if(affected!==1)throw new StoreError('STATE_CORRUPT','Demo runtime revision changed despite its lock.');return detached;
        }));
        return this.queue.run(async () => {
            // Execute local callback exactly once. Independent verifier I/O happens with no DB lock held.
            const previous = await this.databaseWork(tx => this.load(tx, false));
            const draft = cloneState(previous.payload, this.maxBytes);
            let result: T;
            try {
                result = await runCallback(() => fn(draft), this.timeoutMs);
            }
            catch (error) {
                if (error instanceof StoreError)
                    throw error;
                throw error;
            }
            assertStateTransition(previous.payload, draft);
            // A callback-only read must not prepare a unit, acquire the commit lock, or advance CAS.
            // Empty normalized changes alone are insufficient: auth and operational roots still commit.
            if (canonicalJson(previous.payload) === canonicalJson(draft))
                return detachResult(result);
            const now = new Date().toISOString();
            const unit = this.demo ? null : createNormalizedStoreUnit(previous.payload,draft,{environment:this.environment,expectedRevision:previous.revision,issuedAt:now,expiresAt:new Date(Date.parse(now)+30000).toISOString()});
            if (unit && (unit.changes.length || unit.supplemental.length)) {
                if (!this.preparedUnitPort) throw new StoreError('INVALID_CONFIG','PREPARED_UNIT_PORT_REQUIRED:'+unit.id+':'+unit.digest);
                const proposal=currentNormalizedProposalContext();
                await this.preparedUnitPort.prepare({before:previous.payload,after:draft,unit,...(proposal?{proposal}:{})});
            }
            return this.databaseWork(async tx => {
            const locked = await this.load(tx,true);
            if (locked.revision!==previous.revision || locked.digest!==previous.digest) throw new StoreError('INVALID_STATE','NORMALIZED_UNIT_CONCURRENT_REVISION_CHANGED; callback was not retried.');
            if (unit) await applyPreparedUnitRoot(tx,unit);
            await syncNormalizedIdentityAndAudit(tx, previous.payload, draft, this.environment);
            await syncNormalizedNamespaces(tx, previous.payload, draft);
            await syncNormalizedAuth(tx,previous.payload,draft);
            await syncNormalizedDispatch(tx,previous.payload,draft);
            await syncReconciliationDiagnostics(tx,previous.payload,draft);
            await requireNormalizedJournals(tx, previous.payload, draft);
            const detached = detachResult(result);
            const next = makeEnvelope(draft, nextRevision(previous.revision), this.maxBytes);
            if (next.payload.demo !== this.demo)
                throw new StoreError('INVALID_CONFIG', 'Transaction cannot change the persisted state demo mode.');
            if (BigInt(next.revision) > 9223372036854775807n)
                throw new StoreError('INVALID_STATE', 'PostgreSQL revision range exhausted.');
            const affected = await tx.$executeRaw `UPDATE "anygrok_business"."runtime_state"
        SET "revision" = ${next.revision}::bigint, "version" = ${next.version}, "digest" = ${next.digest},
            "payload" = ${canonicalJson(next.payload)}::jsonb, "updated_at" = CURRENT_TIMESTAMP
        WHERE "id" = 'platform' AND "revision" = ${previous.revision}::bigint`;
            if (affected !== 1)
                throw new StoreError('STATE_CORRUPT', 'Runtime revision changed despite its singleton lock.');
            return detached;
            });
        });
    }
    async close(): Promise<void> {
        return this.queue.close(async () => {
            try {
                await this.db.$disconnect();
            }
            catch {
                throw new StoreError('DATABASE_ERROR', 'Business database disconnect failed.');
            }
        });
    }
}

