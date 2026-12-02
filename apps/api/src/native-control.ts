import {isIP} from 'node:net';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual,createCipheriv,createDecipheriv } from 'node:crypto';
import { operationsById, parseRequest, parseOperationResponse } from '@anygrok/contracts';
import { PlatformError, commandDigest,assertEvidenceRecords,keySecretDeliveryReadiness } from '@anygrok/domain';
import type { Actor, DomainRecord, EngineInput, EngineResult, PlatformState } from '@anygrok/domain';
import type { PlatformStore, SessionProposalProof } from '@anygrok/db';
import type { NativeKeyCoordinator } from './native-key-coordinator.js';
import type {KeySecretDeliveryCoordinator} from './key-delivery-coordinator.js';
import type {KeyRotationCoordinator} from './key-rotation-coordinator.js';
import { sealNativeSecret, nativeConfigDigest } from '@anygrok/sub2api-adapter';
import type { NativeSub2Api, NativeKey, CreatedNativeKey, RemoteOutcome, WriteOperation, KeyInput, KeyUpdateInput } from '@anygrok/sub2api-adapter';
export interface NativeControlPolicy {
    readonly reads: boolean;
    readonly keyWrites: boolean;
    readonly verified: boolean;
    readonly evidenceRef: string;
    readonly groups: {
        readonly official: string;
        readonly market: string;
    };
    readonly accessProfiles: Readonly<Record<string, {
        readonly group: 'official' | 'market';
    }>>;
    readonly money?: {
        readonly verified: boolean;
        readonly currencyConfigId: string;
        readonly monetaryScaleVersionId: string;
    };
    readonly maxReadPages?: number;
    readonly expiresAt?:string;
    readonly writeIdentity?:{environment:string;instance:string;epoch:string;credentialVersionRef:string;contractDigest:string;approvedAt:string};
    readonly keyFields?:readonly ('expiry'|'ip_allowlist')[];
    readonly rotation?:{readonly enabled:boolean;readonly maxSeconds:number;readonly initialMaxDays:1};
}
export interface NativeControlOptions {
    store: PlatformStore;
    client: NativeSub2Api & {
        takeKeySecret?: (ref: string) => string | undefined;
        discardKeySecret?: (ref: string) => void;
    };
    resolveUserSession: (consumerId: string) => Promise<string | undefined>;
    enabledPolicy: NativeControlPolicy;
    now?: () => string;
    id?: () => string;
    cursorKey?: string;
    cleanupIntervalMs?: number;
    secretDeliveryKey?:Uint8Array;
    /** Production Key transitions need a capability-specific independent normalized replay handler. */
    requireAuthoritativeKeyReplay?:boolean;
    authoritativeKeyCoordinator?:NativeKeyCoordinator;
    authoritativeKeyDelivery?:KeySecretDeliveryCoordinator;
    authoritativeKeyRotation?:KeyRotationCoordinator;
}
type Mapping = {
    consumer: DomainRecord;
    consumerId: string;
    nativeId: string;
    instance: string;
    epoch: string;
};
const s = (v: unknown) => typeof v === 'string' ? v : '';
const obj = (v: unknown): DomainRecord => v && typeof v === 'object' && !Array.isArray(v) ? v as DomainRecord : {};
const hash = (v: unknown) => nativeConfigDigest(v);
const nativeId = (v: string) => /^[1-9][0-9]{0,18}$/.test(v) && BigInt(v) <= 9223372036854775807n;
const unavailable = () => new PlatformError('CAPABILITY_UNAVAILABLE', 503, 'Native capability is unavailable.');
const keyFields = ['key_ref_id', 'consumer_id', 'name', 'masked_prefix', 'state', 'policy', 'revision', 'created_at', 'observed_at', 'operation_id', 'secret_delivery_available'];
const opFields = ['operation_id', 'kind', 'status', 'effect_state', 'credit_state', 'manual_hold', 'handling_case_id', 'subject_type', 'subject_id', 'consumer_id', 'resource_id', 'binding_epoch', 'revision', 'created_at', 'updated_at', 'status_url', 'result_ref', 'error', 'processing_disposition'];
const pick = (row: DomainRecord, fields: string[]): DomainRecord => Object.fromEntries(fields.filter(k => Object.hasOwn(row, k)).map(k => [k, row[k]!])) as DomainRecord;
/** Prepare a callback outside the domain transaction. Ciphertext is readable only by the supply worker private key. */
export async function prepareSupplyAuthorizationResolver(store:PlatformStore,actor:Actor,input:EngineInput,publicKey:string,options:{now?:()=>string;id?:()=>string}={}) {
    const now=options.now?.()??new Date().toISOString(),snapshot=await store.read(),user=snapshot.users[actor.userId],body=obj(input.body),auth=snapshot.supplyAuthorizations[input.params.id??''];
    if(!user||user.status!=='active'||!user.roles.includes('supplier')||actor.audience!=='app'||!actor.sessionId||!auth||auth.user_id!==actor.userId)throw new PlatformError('NOT_FOUND',404);
    const state=s(body.state),callback=s(body.callback_config_id),stateDigest='sha256:'+nativeConfigDigest(state);
    if(auth.state!=='awaiting_authorization'||s(auth.expires_at)<=now||auth.state_digest!==stateDigest||auth.callback_config_id!==callback||!s(auth.native_session_ref))throw new PlatformError('AUTHORIZATION_INVALID',403);
    const code=s(body.authorization_code),handle=s(body.result_handle);if(!!code===!!handle||code.length>8192||code.includes('://'))throw new PlatformError('AUTHORIZATION_INVALID',422);
    const ref=handle||'supply-callback:'+(options.id?.()??randomUUID());
    let row=snapshot.serviceInbox[ref];
    if(code){const expires=new Date(Math.min(Date.parse(s(auth.expires_at)),Date.parse(now)+300000)).toISOString(),secret=JSON.stringify({authorization_id:auth.authorization_id,user_id:actor.userId,callback_config_id:callback,state,code,native_session_ref:auth.native_session_ref,expires_at:expires});
        const cipher=sealNativeSecret(secret,ref,publicKey);row={inbox_id:ref,kind:'supply_callback_secret',authorization_id:auth.authorization_id!,user_id:actor.userId,callback_config_id:callback,state_digest:stateDigest,native_session_ref:auth.native_session_ref!,handle_digest:'sha256:'+nativeConfigDigest(secret),expires_at:expires,ciphertext:cipher,created_at:now,status:'ready'};
        await store.transaction(next=>{const current=next.supplyAuthorizations[s(auth.authorization_id)];if(!current||current.state!=='awaiting_authorization'||current.state_digest!==stateDigest||current.user_id!==actor.userId)throw new PlatformError('AUTHORIZATION_INVALID',403);if(next.serviceInbox[ref])throw new PlatformError('AUTHORIZATION_CONFLICT',409);next.serviceInbox[ref]=row!;});
    }
    if(!row||row.kind!=='supply_callback_secret'||row.authorization_id!==auth.authorization_id||row.user_id!==actor.userId||row.state_digest!==stateDigest||row.callback_config_id!==callback||s(row.expires_at)<=now||row.status!=='ready')throw new PlatformError('AUTHORIZATION_INVALID',403);
    const resolution={authorizationId:s(auth.authorization_id),userId:actor.userId,callbackConfigId:callback,stateDigest,codeHandleRef:ref,handleDigest:s(row.handle_digest),expiresAt:s(row.expires_at),nativeSessionRef:s(auth.native_session_ref)};
    return {resolveCallback:(request:{authorizationId:string;userId:string;callbackConfigId:string;state:string})=>{if(request.authorizationId!==resolution.authorizationId||request.userId!==resolution.userId||request.callbackConfigId!==resolution.callbackConfigId||'sha256:'+nativeConfigDigest(request.state)!==resolution.stateDigest)throw new PlatformError('AUTHORIZATION_INVALID',403);return {...resolution};}};
}
/** Narrow live bridge. Real payments, quotes, Grok and financial posting are NOT provided. */
export class NativeControlFacade {
    #o: NativeControlOptions;
    #policy: NativeControlPolicy;
    #deliveries = new Map<string, {
        userId: string;
        sessionId: string;
        keyRef: string;
        expiresAt: string;
    }>();
    #cursorKey: Buffer;
    #cleanupTimer: ReturnType<typeof setInterval>;
    #closed = false;
    #deliveryKey?:Buffer;
    #reconciling=false;
    constructor(options: NativeControlOptions) {
        this.#o = options; this.#policy = structuredClone(options.enabledPolicy);
        if(options.secretDeliveryKey){if(options.secretDeliveryKey.byteLength!==32)throw new Error('Key delivery key rejected');this.#deliveryKey=Buffer.from(options.secretDeliveryKey);}
        if (options.cursorKey !== undefined && options.cursorKey.length < 32) throw new Error('Native cursor key rejected');
        this.#cursorKey = options.cursorKey ? Buffer.from(options.cursorKey) : randomBytes(32);
        this.#cleanupTimer = setInterval(() => this.cleanupSecrets(), options.cleanupIntervalMs ?? 1000);
        this.#cleanupTimer.unref();
    }
    cleanupSecrets(): void {
        for (const [id, delivery] of this.#deliveries) if (delivery.expiresAt <= this.#now()) {
            this.#o.client.discardKeySecret?.(delivery.keyRef); this.#deliveries.delete(id);
        }
        if(!this.#closed&&this.#deliveryKey&&!this.#o.requireAuthoritativeKeyReplay)void this.#o.store.transaction(state=>{for(const row of Object.values(state.idempotency))if(row.namespace==='native-key-delivery'&&s(row.expires_at)<=this.#now()){delete row.ciphertext;row.expired_at=this.#now();const key=state.keys[s(row.key_ref_id)];if(key)key.secret_delivery_available=false;}}).catch(()=>{});
    }
    close(): void {
        this.#closed = true; clearInterval(this.#cleanupTimer);this.#o.authoritativeKeyCoordinator?.close();this.#o.authoritativeKeyDelivery?.close();this.#o.authoritativeKeyRotation?.close();
        for (const delivery of this.#deliveries.values()) this.#o.client.discardKeySecret?.(delivery.keyRef);
        this.#deliveries.clear(); this.#cursorKey.fill(0);this.#deliveryKey?.fill(0);
    }
    #signCursor(payload: DomainRecord): string {
        const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
        return data + '.' + createHmac('sha256', this.#cursorKey).update(data).digest('base64url');
    }
    #readCursor(value: unknown): DomainRecord {
        const [data, mac, extra] = s(value).split('.');
        if (!data || !mac || extra || data.length > 4096) throw new PlatformError('INVALID_CURSOR', 422);
        const expected = createHmac('sha256', this.#cursorKey).update(data).digest();
        const supplied = Buffer.from(mac, 'base64url');
        if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) throw new PlatformError('INVALID_CURSOR', 422);
        try { return obj(JSON.parse(Buffer.from(data, 'base64url').toString('utf8'))); } catch { throw new PlatformError('INVALID_CURSOR', 422); }
    }
    #now(): string { return this.#o.now?.() ?? new Date().toISOString(); }
    #id(): string { return this.#o.id?.() ?? randomUUID(); }
    #mapping(state: PlatformState, actor: Actor): Mapping {
        const user = state.users[actor.userId];
        if (!user || user.status !== 'active' || actor.audience !== 'app' || !actor.sessionId)
            throw new PlatformError('UNAUTHENTICATED', 401);
        if (!user.roles.some(role => role === 'consumer' || role === 'supplier')) throw new PlatformError('FORBIDDEN', 403);
        if (!actor.consumerId || user.consumerId !== actor.consumerId)
            throw new PlatformError('NOT_FOUND', 404);
        const con = state.consumers[actor.consumerId];
        if (!con || con.user_id !== actor.userId)
            throw new PlatformError('NOT_FOUND', 404);
        if (state.demo || con.simulation === true || con.status !== 'ready' || con.barrier === true || !nativeId(s(con.native_user_id)) || !s(con.native_instance) || !s(con.native_epoch))
            throw unavailable();
        return { consumer: con, consumerId: actor.consumerId, nativeId: s(con.native_user_id), instance: s(con.native_instance), epoch: s(con.native_epoch) };
    }
    #money(value: string): DomainRecord | null { const p = this.#policy.money; if (p?.verified !== true || !/^-?(0|[1-9][0-9]*)([.][0-9]+)?$/.test(value))
        return null; return { amount: value, currency_config_id: p.currencyConfigId, monetary_scale_version_id: p.monetaryScaleVersionId }; }
    #sameMapping(state: PlatformState, actor: Actor, m: Mapping): Mapping { const next = this.#mapping(state, actor); if (next.nativeId !== m.nativeId || next.instance !== m.instance || next.epoch !== m.epoch)
        throw new PlatformError('NATIVE_MAPPING_CHANGED', 409); return next; }
    #ownedKey(state: PlatformState, actor: Actor, id: string, m: Mapping, requireNative = true): DomainRecord { const row = state.keys[id]; if (!row || row.user_id !== actor.userId || row.consumer_id !== m.consumerId || row.native_instance !== m.instance || row.native_epoch !== m.epoch || requireNative && !nativeId(s(row.native_id)))
        throw new PlatformError('NOT_FOUND', 404); return row; }
    #stepup(state: PlatformState, actor: Actor, operationId: string, input: EngineInput): void {
        const id = input.headers['x-step-up-id'];
        const receipt = id ? state.stepUps[id] : undefined;
        if (!receipt || receipt.user_id !== actor.userId || receipt.session_id !== actor.sessionId || receipt.verified !== true || receipt.simulation === true || receipt.consumed_at !== null || s(receipt.expires_at) <= this.#now() || receipt.action !== operationId || receipt.target_id !== (input.params.id ?? null) || receipt.intent_digest !== commandDigest(operationId, input))
            throw new PlatformError('STEP_UP_REQUIRED', 403);
        receipt.consumed_at = this.#now();
    }
    #response(operationId: string, body: unknown, status = 200): EngineResult { const definition = operationsById[operationId]; if (!definition)
        throw unavailable(); return { status, body: parseOperationResponse(definition, body, status) }; }
    async #keys(session: string, m: Mapping): Promise<NativeKey[]> {
        const all: NativeKey[] = [];
        const cap = this.#policy.maxReadPages ?? 20;
        if (!Number.isInteger(cap) || cap < 1 || cap > 1000)
            throw unavailable();
        for (let page = 1; page <= cap; page++) {
            const r = await this.#o.client.listKeys(session, { page, pageSize: 100 });
            if (!r.data || r.data.page !== String(page) || r.data.items.some(k => k.userId !== m.nativeId))
                throw unavailable();
            all.push(...r.data.items);
            if (BigInt(r.data.page) >= BigInt(r.data.pages))
                return all;
        }
        throw unavailable();
    }
    #projectKey(row: DomainRecord, native?: NativeKey): DomainRecord { this.cleanupSecrets(); return { ...pick(row, keyFields), ...(native ? { masked_prefix: native.prefix, state: ['revoked','creating','result_unknown','disable_requested'].includes(s(row.state))?row.state!:native.status === 'active' ? 'active' : native.status === 'inactive' ? 'disabled' : 'result_unknown', observed_at: this.#now() } : {}), secret_delivery_available: row.state==='active'&&(this.#deliveries.has(s(row.key_ref_id))||row.secret_delivery_available===true),ip_allowlist:native?(native.ipAllowlist===undefined?null:[...native.ipAllowlist]):Array.isArray(row.native_ip_allowlist)?[...row.native_ip_allowlist]:null,expires_at:native?(native.expiresAt===undefined?null:native.expiresAt):row.native_expires_at??null,expiry_observation_status:native?(native.expiresAt===undefined?'unknown':'observed'):Object.hasOwn(row,'native_expires_at')?'observed':'unknown',last_used_at:native?.lastUsedAt??row.native_last_used_at??null,effective_policy_version_id:this.#policy.evidenceRef }; }
    #policyInput(value: unknown, m: Mapping): {
        policy: DomainRecord;
        group: 'official' | 'market';
    } {
        const policy = obj(value);
        const profile = this.#policy.accessProfiles[s(policy.access_profile_id)];
        // Do not silently ignore unsupported expiry/budget/IP restrictions.
        if (!profile || policy.expires_at !== null && (!this.#policy.keyFields?.includes('expiry')||typeof policy.expires_at!=='string'||!Number.isFinite(Date.parse(policy.expires_at))||Date.parse(policy.expires_at)<=Date.parse(this.#now())+1000||Date.parse(policy.expires_at)>Date.parse(this.#now())+3650*86400000) || policy.budget !== null || !Array.isArray(policy.ip_allowlist) || policy.ip_allowlist.length !== 0 && !this.#policy.keyFields?.includes('ip_allowlist') || m.consumer.official_only === true && profile.group !== 'official')
            throw unavailable();
        if((policy.ip_allowlist as unknown[]).some(v=>typeof v!=='string'||!(isIP(v)!==0||/^([0-9]{1,3}[.]){3}[0-9]{1,3}[/](?:[0-9]|[12][0-9]|3[0-2])$/.test(v)&&isIP(v.split('/')[0]!)===4))||new Set(policy.ip_allowlist as string[]).size!==(policy.ip_allowlist as string[]).length||(policy.ip_allowlist as string[]).length>32)throw new PlatformError('KEY_IP_PATTERN_UNSUPPORTED',422);
        return { policy, group: profile.group };
    }
    async execute(operationId: string, actor: Actor, input: EngineInput, sessionProof?:SessionProposalProof): Promise<EngineResult | undefined> {
        if (this.#closed || this.#policy.expiresAt && this.#policy.expiresAt <= this.#now()) throw unavailable();
        if(['createKey','updateKey','revokeKey','rotateKey','deliverKeySecret'].includes(operationId)&&this.#o.requireAuthoritativeKeyReplay===true&&!(operationId==='deliverKeySecret'&&this.#o.authoritativeKeyDelivery)&&!(operationId==='rotateKey'&&this.#o.authoritativeKeyRotation)&&(!this.#o.authoritativeKeyCoordinator||!this.#o.authoritativeKeyCoordinator.allowedOperations.some(id=>id===operationId)))throw new PlatformError('NATIVE_KEY_REPLAY_UNAVAILABLE',503,'Independent native Key claim/apply replay is required before dispatch.');
        if(operationId!=='getBalance')this.cleanupSecrets();
        const supported = ['rotateKey', 'getBalance', 'listKeys', 'getKey', 'listUsage', 'createKey', 'updateKey', 'revokeKey', 'deliverKeySecret'];
        if (!supported.includes(operationId))
            return undefined;
        const definition = operationsById[operationId];
        if (!definition)
            throw unavailable();
        const parsed = parseRequest(definition, { body: input.body, params: input.params, query: input.query });
        input = { ...input, body: parsed.body, query: parsed.query };
        if (this.#policy.reads !== true || this.#policy.verified !== true || !this.#policy.evidenceRef)
            throw unavailable();
        let state = await this.#o.store.read();
        const mapping = this.#mapping(state, actor);
        if(this.#o.requireAuthoritativeKeyReplay&&operationId==='rotateKey'&&this.#o.authoritativeKeyRotation){const result=await this.#o.authoritativeKeyRotation.execute(operationId,actor,input,sessionProof);if(!result)throw unavailable();return this.#response(operationId,result.body,result.status);}
        if(this.#o.requireAuthoritativeKeyReplay&&operationId==='deliverKeySecret'&&this.#o.authoritativeKeyDelivery){const result=await this.#o.authoritativeKeyDelivery.execute(operationId,actor,input,sessionProof);if(!result)throw unavailable();return this.#response(operationId,result.body,result.status);}
        if(this.#o.requireAuthoritativeKeyReplay&&this.#o.authoritativeKeyCoordinator&&['createKey','updateKey','revokeKey'].includes(operationId)){const result=await this.#o.authoritativeKeyCoordinator.execute(operationId,actor,input,sessionProof);if(!result)throw unavailable();return this.#response(operationId,result.body,result.status);}
        if (operationId === 'getBalance') {
            const r = await this.#o.client.getConsumer(mapping.nativeId);
            if (!r.data || r.data.id !== mapping.nativeId)
                throw unavailable();
            const observed = this.#now();
            this.#sameMapping(await this.#o.store.read(),actor,mapping); // Pure read observation, never an economic consumer-state mutation.
            return this.#response(operationId, { consumer_id: mapping.consumerId, execution_balance: { amount: this.#money(r.data.balance), source: 'native_observation', observed_at: observed, stale: false, overdraft_possible: true, hard_zero_overdraft_guaranteed: false }, platform_funds: { paid_prepaid_liability: null, reconciliation_status: 'held', as_of: observed }, financial_posting_enabled: false, blocking_reasons: ['NATIVE_DEBIT_RECEIPTS_UNAVAILABLE', ...(this.#money(r.data.balance) ? [] : ['CURRENCY_POLICY_UNAPPROVED'])] });
        }
        if (operationId === 'listUsage')
            return this.#usage(actor, input, mapping, state);
        const session = await this.#o.resolveUserSession(mapping.consumerId);
        if (!session)
            throw unavailable();
        await this.#recoverKeys(actor,mapping,session);
        state=await this.#o.store.read();
        if(operationId==='rotateKey')return this.#rotate(actor,input,mapping,session);
        if (operationId === 'listKeys' || operationId === 'getKey') {
            if (operationId === 'getKey') this.#ownedKey(state, actor, input.params.id ?? '', mapping, false);
            const scope = hash([actor.userId, mapping.consumerId, mapping.instance, mapping.epoch, input.query.limit ?? 50]);
            if (operationId === 'listKeys' && input.query.cursor !== undefined) {
                const cursor = this.#readCursor(input.query.cursor);
                const snapshot = state.querySnapshots[s(cursor.snapshot_id)];
                if (cursor.kind !== 'keys' || cursor.scope !== scope || !snapshot || snapshot.scope !== scope || s(snapshot.expires_at) <= this.#now() || !Array.isArray(snapshot.items) || typeof cursor.offset !== 'number') throw new PlatformError('INVALID_CURSOR', 422);
                const items = snapshot.items as DomainRecord[], offset = cursor.offset, limit = Number(input.query.limit ?? 50);
                if (!Number.isSafeInteger(offset) || offset < 1 || offset >= items.length) throw new PlatformError('INVALID_CURSOR', 422);
                const more = offset + limit < items.length;
                return this.#response(operationId, { items: items.slice(offset, offset + limit), page: { next_cursor: more ? this.#signCursor({kind:'keys',scope,snapshot_id:cursor.snapshot_id!,offset:offset+limit}) : null, has_more:more,snapshot_at:snapshot.created_at } });
            }
            const nativeKeys = await this.#keys(session, mapping);
            const rows = Object.values(state.keys).filter(r => r.user_id === actor.userId && r.consumer_id === mapping.consumerId && r.native_instance === mapping.instance && r.native_epoch === mapping.epoch);
            // Preserve unacknowledged creates and terminal local revocations. Unknown native enums never become disabled.
            await this.#o.store.transaction(next => { this.#sameMapping(next,actor,mapping); for (const row of rows) {
                const native = nativeKeys.find(k => k.id === row.native_id);
                if (!this.#o.requireAuthoritativeKeyReplay&&native && !['active','inactive'].includes(native.status)) { const current=next.keys[s(row.key_ref_id)]!; if(current.state !== 'revoked') current.state='result_unknown'; current.reason_codes=['STATE_UNMAPPED']; current.native_status_raw=native.status; }
            } });
            if (operationId === 'getKey') {
                const row = this.#ownedKey(state, actor, input.params.id ?? '', mapping, false);
                return this.#response(operationId, {...this.#projectKey(row, nativeKeys.find(k => k.id === row.native_id)),secret_delivery_available:this.#o.authoritativeKeyDelivery?!!keySecretDeliveryReadiness(state,{now:()=>this.#now(),environment:mapping.consumer.environment as string},actor,s(row.key_ref_id)):row.secret_delivery_available===true});
            }
            const items = rows.map((row):DomainRecord => ({...this.#projectKey(row,nativeKeys.find(k => k.id===row.native_id)),...(this.#o.authoritativeKeyDelivery?{secret_delivery_available:!!keySecretDeliveryReadiness(state,{now:()=>this.#now(),environment:mapping.consumer.environment as string},actor,s(row.key_ref_id))}:{})})).sort((a,b)=>s(a.created_at).localeCompare(s(b.created_at))||s(a.key_ref_id).localeCompare(s(b.key_ref_id)));
            const limit=Number(input.query.limit??50), snapshotId=this.#id(), created=this.#now(), more=limit<items.length;
            await this.#o.store.transaction(next=>{this.#sameMapping(next,actor,mapping);next.querySnapshots[snapshotId]={snapshot_id:snapshotId,kind:'native_keys',scope,user_id:actor.userId,consumer_id:mapping.consumerId,items,created_at:created,expires_at:new Date(Date.parse(created)+900000).toISOString()};});
            return this.#response(operationId,{items:items.slice(0,limit),page:{next_cursor:more?this.#signCursor({kind:'keys',scope,snapshot_id:snapshotId,offset:limit}):null,has_more:more,snapshot_at:created}});
        }
        if (operationId === 'deliverKeySecret')
            return this.#deliver(actor, input, mapping);
        return this.#write(operationId, actor, input, mapping, session);
    }
    async #usage(actor: Actor, input: EngineInput, m: Mapping, state: PlatformState): Promise<EngineResult> {
        const now = this.#now();
        const limit = input.query.limit === undefined ? 50 : input.query.limit;
        if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > 200) throw new PlatformError('INVALID_REQUEST', 422);
        let start = typeof input.query.window_start === 'string' ? input.query.window_start : new Date(Date.parse(now)-86400000).toISOString();
        let end = typeof input.query.window_end === 'string' ? input.query.window_end : now;
        let page=1, cursorExpiry=new Date(Date.parse(now)+900000).toISOString();
        const ownerScope=hash([actor.userId,m.consumerId,m.instance,m.epoch,limit]);
        if(input.query.cursor!==undefined){
            const cursor=this.#readCursor(input.query.cursor);
            if(cursor.kind!=='usage'||cursor.scope!==ownerScope||typeof cursor.page!=='number'||!Number.isSafeInteger(cursor.page)||cursor.page<2||cursor.page>1000000||
                !s(cursor.start)||!s(cursor.end)||s(cursor.expires_at)<=now||input.query.window_start!==undefined&&input.query.window_start!==cursor.start||input.query.window_end!==undefined&&input.query.window_end!==cursor.end) throw new PlatformError('INVALID_CURSOR',422);
            start=s(cursor.start);end=s(cursor.end);page=cursor.page;cursorExpiry=s(cursor.expires_at);
        }
        if(!Number.isFinite(Date.parse(start))||!Number.isFinite(Date.parse(end))||Date.parse(start)>=Date.parse(end)) throw new PlatformError('INVALID_REQUEST',422);
        const scope=ownerScope;
        const r = await this.#o.client.listUsagePage({ userId: m.nativeId, page, pageSize: limit, startDate: new Date(start).toISOString().slice(0, 10), endDate: new Date(Date.parse(end) - 1).toISOString().slice(0, 10), timezone: 'UTC', sortOrder: 'asc' });
        if (!r.data || r.data.page !== String(page) || r.data.items.some(v => v.userId !== m.nativeId))
            throw unavailable();
        const observations = r.data.items.filter(v => Date.parse(v.createdAt) >= Date.parse(start) && Date.parse(v.createdAt) < Date.parse(end));
        const stored = await this.#o.store.transaction(next => {
            this.#sameMapping(next, actor, m);
            return observations.map(v => {
                const sourceKey = hash([s(m.consumer.environment)||'unspecified', m.instance, m.epoch, v.id]);
                let row = Object.values(next.usage).find(x => x.native_source_key === sourceKey);
                const fingerprint = hash(v);
                if (row) {
                    if (row.native_fingerprint !== fingerprint) {
                        row.state = 'held';
                        row.reason_codes = ['SOURCE_ROW_CONFLICT', 'USAGE_NOT_DEBIT_RECEIPT'];
                    }
                    return row;
                }
                const id = this.#id();
                const key = Object.values(state.keys).find(k => k.user_id === actor.userId && k.consumer_id === m.consumerId && k.native_id === v.apiKeyId && k.native_instance === m.instance && k.native_epoch === m.epoch);
                row = { observation_id: id, consumer_id: m.consumerId, user_id: actor.userId, key_ref_id: key?.key_ref_id ?? null, model_id: null, state: 'held', occurred_at: v.createdAt, observed_at: now, measurement: { status: 'partial', source: 'native_usage_log', input_tokens: v.inputTokens, output_tokens: v.outputTokens, cache_read_tokens: null, cache_write_tokens: null, unknown_reason: 'ATTEMPT_COVERAGE_UNAVAILABLE' }, source_cost: this.#money(v.actualCost), debit_receipt: null, pricing_version_id: null, financial_posted: false, eligibility: 'held_pending_verification', reason_codes: ['USAGE_NOT_DEBIT_RECEIPT', 'ATTEMPT_COVERAGE_UNAVAILABLE'], request_ref: null, attempt_coverage: 'not_complete', simulation: false, native_source_key: sourceKey, native_fingerprint: fingerprint, native_actual_cost_raw: v.actualCost, native_total_cost_raw: v.totalCost, native_environment:s(m.consumer.environment)||'unspecified', native_instance:m.instance, native_epoch:m.epoch, native_row_id:v.id, native_commit:s(m.consumer.native_commit)||null, adapter_version:'anygrok-sub2api-v0.5', schema_version:'native-http-v1' };
                next.usage[id] = row;
                return row;
            });
        });
        const fields = ['observation_id', 'consumer_id', 'key_ref_id', 'model_id', 'state', 'occurred_at', 'observed_at', 'measurement', 'source_cost', 'debit_receipt', 'pricing_version_id', 'financial_posted', 'eligibility', 'reason_codes', 'request_ref', 'attempt_coverage'];
        const hasMore = BigInt(r.data.page) < BigInt(r.data.pages);
        return this.#response('listUsage', { items: stored.map(v => pick(v, fields)), page: { next_cursor: hasMore ? this.#signCursor({kind:'usage',scope,start,end,page:page+1,expires_at:cursorExpiry}) : null, has_more: hasMore, snapshot_at: now }, coverage: { as_of: now, source_watermark: null, window_start: start, window_end: end, complete_for_declared_window: false, attempt_coverage: 'not_complete', debit_receipt_coverage: 'none', gaps: ['NATIVE_USAGE_IS_NOT_DEBIT_RECEIPT', 'OFFSET_PAGINATION_CAN_DRIFT', 'NATIVE_LOG_COVERAGE_UNKNOWN'] } });
    }
    async #write(operationId: string, actor: Actor, input: EngineInput, m: Mapping, session: string): Promise<EngineResult> {
        if (this.#policy.keyWrites !== true)
            throw unavailable();
        const body = obj(input.body);
        let row: DomainRecord | undefined;
        let requestedPolicy: DomainRecord | undefined;
        let group: 'official' | 'market' | undefined;
        if (operationId === 'createKey') {
            const p = this.#policyInput(body.policy, m);
            requestedPolicy = p.policy;
            group = p.group;
        }
        else {
            const state = await this.#o.store.read();
            row = this.#ownedKey(state, actor, input.params.id ?? '', m);
            if (row.state === 'revoked' && operationId !== 'revokeKey') throw new PlatformError('KEY_REVOKED', 409);
            if (row.state === 'result_unknown' && !(operationId==='revokeKey'&&row.mapping_authority_verified===true)) throw new PlatformError('STATE_UNMAPPED', 409);
            if (body.policy !== undefined) {
                const p = this.#policyInput(body.policy, m);
                requestedPolicy = p.policy;
                group = p.group;
            }
        }
        const header = input.headers['idempotency-key'];
        if (!header || header.length < 8 || header.length > 200)
            throw new PlatformError('IDEMPOTENCY_KEY_REQUIRED', 422);
        const idem = 'native-control/' + hash([operationId, actor.userId, m.consumerId, input.params.id ?? '', header]);
        const fingerprint = commandDigest(operationId, input);
        const id = this.#id();
        const keyRef = operationId === 'createKey' ? this.#id() : s(row?.key_ref_id);
        const now = this.#now();
        const claim = await this.#o.store.transaction(next => {
            this.#sameMapping(next, actor, m);
            const prior = next.idempotency[idem];
            if (prior) {
                if (prior.fingerprint !== fingerprint)
                    throw new PlatformError('IDEMPOTENCY_CONFLICT', 409);
                return { fresh: false, id: s(prior.operation_id), keyRef: s(prior.key_ref_id) };
            }
            if (operationId === 'createKey' && Object.values(next.operations).some(o => o.user_id === actor.userId && o.consumer_id === m.consumerId && o.kind === 'create_key' && ['running', 'result_unknown'].includes(s(o.status))))
                throw new PlatformError('OPERATION_IN_PROGRESS', 409);
            if (row?.state === 'revoked' && operationId === 'revokeKey' && s(row.operation_id)) return {fresh:false,id:s(row.operation_id),keyRef:s(row.key_ref_id)};
            this.#stepup(next, actor, operationId, input);
            if (operationId !== 'createKey') {
                const current = this.#ownedKey(next, actor, keyRef, m);
                const version = (input.headers['if-match'] ?? '').replaceAll('"', '');
                if (version !== s(current.revision))
                    throw new PlatformError('REVISION_CONFLICT', 409);
                if (Object.values(next.operations).some(o => o.subject_id === keyRef && ['running', 'result_unknown'].includes(s(o.status)) && !(operationId==='revokeKey'&&current.mapping_authority_verified===true&&o.kind==='create_key')))
                    throw new PlatformError('OPERATION_IN_PROGRESS', 409);
            }
            const op: DomainRecord = { operation_id: id, kind: operationId === 'createKey' ? 'create_key' : operationId === 'updateKey' ? 'update_key' : 'revoke_key', status: 'running', effect_state: 'unknown', credit_state: null, manual_hold: true, handling_case_id: null, subject_type: 'key', subject_id: keyRef, consumer_id: m.consumerId, resource_id: null, binding_epoch: null, revision: '1', created_at: now, updated_at: now, status_url: '/api/v1/operations/' + id, result_ref: { type: 'key', id: keyRef }, error: null, processing_disposition: 'normal', user_id: actor.userId, simulation: false, remote_effect: 'may_have_sent', send_fence: '1', native_actor: 'user:' + m.nativeId, native_key: 'native-control:' + id };
            if(this.#policy.writeIdentity){const identity=this.#policy.writeIdentity;if(identity.environment!==m.consumer.environment||identity.instance!==m.instance||identity.epoch!==m.epoch||!identity.credentialVersionRef||!/^sha256:[a-f0-9]{64}$/.test(identity.contractDigest))throw unavailable();op.intent={consumer_id:m.consumerId,native_user_ref:m.nativeId,native_instance:m.instance,native_epoch:m.epoch,environment:identity.environment,native_actor_ref:'user:'+m.nativeId,credential_version_ref:identity.credentialVersionRef,idempotency_key:'native-control:'+id,native_contract_digest:identity.contractDigest,native_namespace:{environment:identity.environment,instance:m.instance,epoch:m.epoch,created_at:identity.approvedAt,contract_digest:identity.contractDigest,actor_scope_ref:'user:'+m.nativeId,credential_version_ref:identity.credentialVersionRef},request_digest:fingerprint,action:operationId,payload:structuredClone(body)};}
            op.intent_digest=this.#policy.writeIdentity?'sha256:'+hash(op.intent):fingerprint;op.request_session_id=actor.sessionId!; op.fixed_plan={operation_id:id,actor:'user:'+m.nativeId,idempotency_key:'native-control:'+id,native_user_id:m.nativeId,native_key_id:row?.native_id??null,native_instance:m.instance,native_epoch:m.epoch,native_environment:s(m.consumer.environment)||'unspecified',native_name:operationId==='createKey'?'agk_'+id.replaceAll('-',''):row?.native_name??body.name??row?.name??'',body:structuredClone(body),expected_group:group?this.#policy.groups[group]:row?.native_group_id??null};
            op.fixed_plan_digest=hash(op.fixed_plan);
            next.operations[id] = op;
            next.idempotency[idem] = { namespace: 'native-control', fingerprint, operation_id: id, key_ref_id: keyRef, permanent: true };
            if (operationId === 'createKey')
                next.keys[keyRef] = { key_ref_id: keyRef, consumer_id: m.consumerId, user_id: actor.userId, name: s(body.name), masked_prefix: '', state: 'creating', policy: requestedPolicy!, revision: '1', created_at: now, observed_at: now, operation_id: id, secret_delivery_available: false, native_instance: m.instance, native_epoch: m.epoch, simulation: false };
            return { fresh: true, id, keyRef };
        });
        if (!claim.fresh) {
            const state = await this.#o.store.read();
            return this.#response(operationId, { operation: pick(state.operations[claim.id]!, opFields) }, 202);
        }
        const operation: WriteOperation = { operationId: claim.id, idempotencyKey: 'native-control:' + claim.id, actor: 'user:' + m.nativeId };
        let result: RemoteOutcome<NativeKey | CreatedNativeKey>;
        try {
            if (operationId === 'createKey')
                result = await this.#o.client.createKey(session, { name:'agk_'+claim.id.replaceAll('-',''), group: group!, supplier: m.consumer.official_only === true,...(requestedPolicy?.expires_at?{expiresInDays:Math.max(1,Math.ceil((Date.parse(s(requestedPolicy.expires_at))-Date.parse(now))/86400000))}:{}),...(requestedPolicy&&Array.isArray(requestedPolicy.ip_allowlist)&&this.#policy.keyFields?.includes('ip_allowlist')?{ipAllowlist:requestedPolicy.ip_allowlist as string[]}:{} ) }, operation);
            else if (operationId === 'revokeKey')
                result = await this.#o.client.revokeKey(session, s(row?.native_id), operation);
            else {
                const patch: KeyUpdateInput = { ...(typeof body.name === 'string' ? { name: body.name } : {}), ...(group ? { group } : {}), ...(typeof body.enabled === 'boolean' ? { status: body.enabled ? 'active' : 'inactive' } : {}),...(requestedPolicy&&this.#policy.keyFields?.includes('expiry')?{expiresAt:requestedPolicy.expires_at as string|null}:{}),...(requestedPolicy&&this.#policy.keyFields?.includes('ip_allowlist')?{ipAllowlist:requestedPolicy.ip_allowlist as string[]}:{}), supplier: m.consumer.official_only === true };
                result = await this.#o.client.updateKey(session, s(row?.native_id), patch, operation);
            }
        }
        catch {
            result = { effectState: 'unknown' };
        }
        const expectedGroup = group ? this.#policy.groups[group] : s(row?.native_group_id);
        if(operationId==='createKey'&&result.effectState==='confirmed'&&result.data&&result.data.userId===m.nativeId&&result.data.groupId===expectedGroup&&result.data.name==='agk_'+claim.id.replaceAll('-','')){const native=result.data;await this.#o.store.transaction(next=>{next.operations[claim.id]!.native_create_receipt={native_id:native.id,native_name:native.name,user_id:native.userId,group_id:native.groupId,source_ref:result.evidenceRef??null};});if(this.#deliveryKey&&'keyRef' in native&&typeof native.keyRef==='string')await this.#saveDelivery(actor,claim.keyRef,native.keyRef);}
        if(operationId==='createKey'&&result.effectState==='confirmed'&&result.data&&result.data.userId===m.nativeId&&result.data.groupId===expectedGroup&&result.data.name==='agk_'+claim.id.replaceAll('-','')&&requestedPolicy?.expires_at){await this.#o.store.transaction(next=>{const op=next.operations[claim.id]!;op.expiry_stage='may_have_sent';});try{await this.#o.client.updateKey(session,result.data.id,{expiresAt:s(requestedPolicy.expires_at)}, {operationId:claim.id+':expiry',idempotencyKey:'native-control:'+claim.id+':expiry',actor:operation.actor});}catch{}}
        // A successful write DTO is only a receipt, never an independent readback.
        const acknowledged=result.data;
        let native: NativeKey | undefined;
        if (acknowledged && nativeId(acknowledged.id)) {
            try { native=(await this.#keys(session,m)).find(k=>k.id===acknowledged.id); } catch { /* preserve unknown */ }
        }
        const verified = result.effectState === 'confirmed' && !!acknowledged && ['active','inactive'].includes(acknowledged.status) && !!native && ['active','inactive'].includes(native.status) && native.userId === m.nativeId && nativeId(native.id) && (operationId === 'createKey' || native.id === row?.native_id) && !!expectedGroup && native.groupId === expectedGroup && (operationId==='createKey'?native.name==='agk_'+claim.id.replaceAll('-',''):typeof body.name !== 'string' || native.name === body.name) && (typeof body.enabled !== 'boolean' || native.status === (body.enabled ? 'active' : 'inactive')) && (operationId !== 'revokeKey' || native.status === 'inactive')&&(!requestedPolicy||this.#restrictionsMatch(native,requestedPolicy))&&!(operationId==='updateKey'&&requestedPolicy?.expires_at===null&&this.#policy.keyFields?.includes('expiry')&&native.expiresAt!==null);
        await this.#o.store.transaction(next => {
            this.#sameMapping(next, actor, m);
            const op = next.operations[claim.id]!;
            const key = next.keys[claim.keyRef]!;
            if(operationId==='createKey'&&result.effectState==='confirmed'&&acknowledged&&acknowledged.userId===m.nativeId&&acknowledged.groupId===expectedGroup)op.native_create_receipt={native_id:acknowledged.id,native_name:acknowledged.name,user_id:acknowledged.userId,group_id:acknowledged.groupId,source_ref:result.evidenceRef??null};
            if (verified && native) {
                key.native_id = native.id;
                key.native_group_id = native.groupId;
                key.name = operationId==='createKey'?s(body.name):native.name;
                key.native_name=native.name;
                key.native_expires_at=native.expiresAt??null;key.native_last_used_at=native.lastUsedAt??null;
                key.masked_prefix = native.prefix;
                key.state = operationId === 'revokeKey' ? 'revoked' : native.status === 'active' ? 'active' : 'disabled';
                key.operation_id = claim.id;
                key.observed_at = this.#now();
                key.revision = (BigInt(s(key.revision)) + 1n).toString();
                if (requestedPolicy)
                    key.policy = requestedPolicy;
                op.status = 'succeeded';
                op.effect_state = 'confirmed';
                op.manual_hold = false;
                op.remote_effect = 'verified';
                op.processing_disposition = 'normal';
            }
            else {
                op.status = result.effectState === 'none' ? 'definitively_not_applied' : 'result_unknown';
                op.effect_state = result.effectState === 'none' ? 'none' : 'unknown';
                op.manual_hold = true;
                op.processing_disposition = 'manual_hold';
                op.error = { error: { code: result.effectState === 'none' ? 'NATIVE_NOT_APPLIED' : 'NATIVE_RESULT_UNKNOWN', message: result.effectState === 'none' ? 'Native key operation was not applied.' : 'Native key operation could not be confirmed; retain the original operation for review.', request_id: claim.id, operation_id: claim.id, effect_state: result.effectState === 'none' ? 'none' : 'unknown', retry: 'never', details: [{ field: null, reason_code: result.effectState === 'none' ? 'NATIVE_NOT_APPLIED' : 'NATIVE_RESULT_UNKNOWN' }] } };
                if (result.effectState !== 'none')
                    key.state = 'result_unknown';
                else if (operationId === 'createKey')
                    key.state = 'failed';
            }
            op.updated_at = this.#now();
            if (result.evidenceRef && /^native-response-sha256:[a-f0-9]{64}$/.test(result.evidenceRef))
                op.native_evidence_ref = result.evidenceRef;
        });
        if (!this.#deliveryKey && !verified && acknowledged && 'keyRef' in acknowledged && typeof acknowledged.keyRef === 'string') this.#o.client.discardKeySecret?.(acknowledged.keyRef);
        if (!this.#deliveryKey && verified && operationId === 'createKey' && acknowledged && 'keyRef' in acknowledged && typeof acknowledged.keyRef === 'string') await this.#saveDelivery(actor,claim.keyRef,acknowledged.keyRef);
        const final = await this.#o.store.read();
        return this.#response(operationId, { operation: pick(final.operations[claim.id]!, opFields) }, 202);
    }
    #restrictionsMatch(native:NativeKey,policy:DomainRecord):boolean {
        if(policy.expires_at!==null&&native.expiresAt!==policy.expires_at&&(!native.expiresAt||Date.parse(native.expiresAt)!==Date.parse(s(policy.expires_at))))return false;
        if(this.#policy.keyFields?.includes('ip_allowlist')&&Array.isArray(policy.ip_allowlist)&&(native.ipAllowlist===undefined||hash([...native.ipAllowlist].sort())!==hash([...(policy.ip_allowlist as string[])].sort())))return false;
        return true;
    }
    #deliveryRecordId(keyId:string){return 'native-key-delivery/'+keyId;}
    async #saveDelivery(actor:Actor,keyId:string,nativeRef:string):Promise<boolean>{
        const expires=new Date(Date.parse(this.#now())+300000).toISOString();
        if(!this.#deliveryKey){this.#deliveries.set(keyId,{userId:actor.userId,sessionId:actor.sessionId!,keyRef:nativeRef,expiresAt:expires});return true;}
        const secret=this.#o.client.takeKeySecret?.(nativeRef);if(!secret)return false;
        const context=JSON.stringify([keyId,actor.userId,actor.sessionId,expires]),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.#deliveryKey,iv);cipher.setAAD(Buffer.from(context));
        const data=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);
        await this.#o.store.transaction(state=>{state.idempotency[this.#deliveryRecordId(keyId)]={namespace:'native-key-delivery',key_ref_id:keyId,user_id:actor.userId,session_id:actor.sessionId!,expires_at:expires,context,iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),ciphertext:data.toString('base64'),consumed_at:null};const key=state.keys[keyId];if(key)key.secret_delivery_available=true;});return true;
    }
    #openDelivery(row:DomainRecord,actor:Actor,keyId:string):string|undefined{
        if(!this.#deliveryKey||row.user_id!==actor.userId||row.session_id!==actor.sessionId||row.key_ref_id!==keyId||row.consumed_at!==null||s(row.expires_at)<=this.#now()||row.context!==JSON.stringify([keyId,actor.userId,actor.sessionId,row.expires_at]))return undefined;
        const decipher=createDecipheriv('aes-256-gcm',this.#deliveryKey,Buffer.from(s(row.iv),'hex'));decipher.setAAD(Buffer.from(s(row.context)));decipher.setAuthTag(Buffer.from(s(row.tag),'hex'));return Buffer.concat([decipher.update(Buffer.from(s(row.ciphertext),'base64')),decipher.final()]).toString('utf8');
    }
    /** Durable operations are authority; periodic reconciliation never invents a new create dispatch. */
    async reconcilePendingKeys():Promise<void>{
        if(this.#closed||this.#reconciling)return;if(this.#o.requireAuthoritativeKeyReplay){await this.#o.authoritativeKeyCoordinator?.reconcilePending();await this.#o.authoritativeKeyRotation?.reconcilePending();return;}const snapshot=await this.#o.store.read();
        const groups=new Map<string,Actor>();for(const op of Object.values(snapshot.operations).filter(o=>['create_key','rotate_key','update_key','revoke_key'].includes(s(o.kind))&&o.remote_effect==='may_have_sent'&&['running','result_unknown'].includes(s(o.status))).slice(0,20)){
            const plan=obj(op.fixed_plan),sessionId=s(plan.session_id)||s(op.request_session_id),user=snapshot.users[s(op.user_id)];if(!user||user.status!=='active'||!sessionId||!user.roles.some(r=>r==='consumer'||r==='supplier'))continue;
            groups.set(user.id+'/'+sessionId,{userId:user.id,consumerId:s(op.consumer_id),sessionId,audience:'app',roles:user.roles});
        }
        for(const actor of groups.values()){try{const current=await this.#o.store.read(),mapping=this.#mapping(current,actor),session=await this.#o.resolveUserSession(mapping.consumerId);if(session)await this.#recoverKeys(actor,mapping,session);}catch{ /* original liability stays held */ }}
    }
    async #recoverKeys(actor:Actor,m:Mapping,session:string):Promise<void>{
        if(this.#reconciling||this.#o.requireAuthoritativeKeyReplay)return;this.#reconciling=true;
        try{const snapshot=await this.#o.store.read();
            const pending=Object.values(snapshot.operations).filter(op=>op.user_id===actor.userId&&op.consumer_id===m.consumerId&&op.remote_effect==='may_have_sent'&&['running','result_unknown'].includes(s(op.status)));
            let nativeKeys:NativeKey[]|undefined;
            for(const op of pending.filter(op=>op.kind==='create_key').slice(0,10)){
                const plan=obj(op.fixed_plan);if(op.fixed_plan_digest!==hash(plan)||plan.native_instance!==m.instance||plan.native_epoch!==m.epoch||plan.native_user_id!==m.nativeId)continue;
                let receipt=obj(op.native_create_receipt),id=s(receipt.native_id);
                if(!id){const records=Object.values(snapshot.evidenceRecords).filter(e=>e.kind==='native_key_mapping'&&e.subject_id===op.operation_id&&e.target_digest===op.intent_digest);if(records.length===1){
                    try{assertEvidenceRecords(snapshot,{ids:[s(records[0]!.evidence_id)],kind:'native_key_mapping',subjectId:s(op.operation_id),targetDigest:s(op.intent_digest),environment:s(m.consumer.environment)||'unspecified',instance:m.instance,epoch:m.epoch,now:this.#now(),methods:['native_http_verifier','independent_reconciliation']});
                        const fact=obj(records[0]!.payload);if(fact.operation_id!==op.operation_id||fact.native_user_id!==m.nativeId||fact.group_id!==plan.expected_group||fact.marker!==plan.native_name||fact.command_digest!==hash(plan))continue;id=s(fact.native_key_id);receipt={...fact,native_id:id};}catch{continue;}}
                }
                if(!nativeId(id))continue;nativeKeys??=await this.#keys(session,m);const native=nativeKeys.find(k=>k.id===id),policy=obj(obj(plan.body).policy);
                if(!native||native.userId!==m.nativeId||native.groupId!==plan.expected_group||native.name!==plan.native_name||!['active','inactive'].includes(native.status))continue;
                await this.#o.store.transaction(next=>{this.#sameMapping(next,actor,m);const current=next.operations[s(op.operation_id)],key=next.keys[s(op.subject_id)];if(!current||!key||hash(current.fixed_plan)!==hash(plan)||current.status==='succeeded')return;
                    Object.assign(key,{native_id:native.id,native_name:native.name,native_group_id:native.groupId,mapping_authority_verified:true,masked_prefix:native.prefix,state:this.#restrictionsMatch(native,policy)?native.status==='active'?'active':'disabled':'result_unknown',observed_at:this.#now(),native_expires_at:native.expiresAt??null,native_last_used_at:native.lastUsedAt??null,secret_delivery_available:!!next.idempotency[this.#deliveryRecordId(s(key.key_ref_id))]});
                    key.revision=(BigInt(s(key.revision))+1n).toString();if(!this.#restrictionsMatch(native,policy)){current.recovery_proof=receipt;return;}current.status='succeeded';current.effect_state='confirmed';current.remote_effect='verified';current.manual_hold=false;current.processing_disposition='normal';current.error=null;current.updated_at=this.#now();current.recovery_proof=receipt;
                });
            }
            for(const op of pending.filter(op=>op.kind==='revoke_key'||op.kind==='update_key').slice(0,10)){
                const plan=obj(op.fixed_plan),body=obj(plan.body),key=snapshot.keys[s(op.subject_id)];if(op.fixed_plan_digest!==hash(plan)||!key||key.state==='revoked'||plan.native_instance!==m.instance||plan.native_epoch!==m.epoch||plan.native_user_id!==m.nativeId)continue;
                nativeKeys??=await this.#keys(session,m);const native=nativeKeys.find(k=>k.id===plan.native_key_id);
                if(!native||native.userId!==m.nativeId||native.groupId!==plan.expected_group||!['active','inactive'].includes(native.status)||typeof body.name==='string'&&native.name!==body.name||typeof body.enabled==='boolean'&&native.status!==(body.enabled?'active':'inactive')||op.kind==='revoke_key'&&native.status!=='inactive'||body.policy&&!this.#restrictionsMatch(native,obj(body.policy))||body.policy&&obj(body.policy).expires_at===null&&this.#policy.keyFields?.includes('expiry')&&native.expiresAt!==null)continue;
                await this.#o.store.transaction(next=>{this.#sameMapping(next,actor,m);const current=next.operations[s(op.operation_id)],row=next.keys[s(op.subject_id)];if(!current||!row||hash(current.fixed_plan)!==hash(plan)||current.remote_effect!=='may_have_sent')return;row.state=op.kind==='revoke_key'?'revoked':native.status==='active'?'active':'disabled';row.masked_prefix=native.prefix;row.native_name=native.name;row.native_group_id=native.groupId;row.native_expires_at=native.expiresAt??null;row.native_last_used_at=native.lastUsedAt??null;if(typeof body.name==='string')row.name=body.name;if(body.policy)row.policy=body.policy;row.observed_at=this.#now();row.revision=(BigInt(s(row.revision))+1n).toString();current.status='succeeded';current.effect_state='confirmed';current.remote_effect='verified';current.manual_hold=false;current.processing_disposition='normal';current.error=null;current.updated_at=this.#now();});
            }
            for(const op of pending.filter(op=>op.kind==='rotate_key').slice(0,10))await this.#advanceRotation(actor,m,session,s(op.operation_id));
        }finally{this.#reconciling=false;}
    }
    async #rotate(actor:Actor,input:EngineInput,m:Mapping,session:string):Promise<EngineResult>{
        const body=obj(input.body);if(!this.#policy.rotation?.enabled||!this.#deliveryKey||this.#policy.keyWrites!==true||body.overlap_policy!=='revoke_old_after_new'||body.overlap_policy_version_id!=null)throw unavailable();
        const seconds=this.#policy.rotation.maxSeconds;if(!Number.isInteger(seconds)||seconds<1||seconds>300)throw unavailable();
        const header=input.headers['idempotency-key'];if(!header||header.length<8||header.length>200)throw new PlatformError('IDEMPOTENCY_KEY_REQUIRED',422);
        const idem='native-control/'+hash(['rotateKey',actor.userId,m.consumerId,input.params.id??'',header]),fingerprint=commandDigest('rotateKey',input);
        const claim=await this.#o.store.transaction(next=>{this.#sameMapping(next,actor,m);const prior=next.idempotency[idem];if(prior){if(prior.fingerprint!==fingerprint)throw new PlatformError('IDEMPOTENCY_CONFLICT',409);return s(prior.operation_id);}
            const old=this.#ownedKey(next,actor,input.params.id??'',m);if(old.state==='revoked'||old.state==='result_unknown'||old.state!=='active')throw new PlatformError('KEY_NOT_ROTATABLE',409);
            if((input.headers['if-match']??'').replaceAll('"','')!==s(old.revision))throw new PlatformError('REVISION_CONFLICT',409);
            if(Object.values(next.operations).some(o=>o.subject_id===old.key_ref_id&&['running','result_unknown'].includes(s(o.status))))throw new PlatformError('OPERATION_IN_PROGRESS',409);
            const policy=obj(old.policy),profile=this.#policyInput(policy,m),operationId=this.#id(),newKeyId=this.#id(),now=this.#now(),deadline=new Date(Date.parse(now)+seconds*1000).toISOString();this.#stepup(next,actor,'rotateKey',input);
            const plan:DomainRecord={operation_id:operationId,actor:'user:'+m.nativeId,idempotency_key:'rotation:'+operationId,native_user_id:m.nativeId,native_instance:m.instance,native_epoch:m.epoch,environment:s(m.consumer.environment)||'unspecified',old_key_ref_id:old.key_ref_id!,old_native_id:old.native_id!,new_key_ref_id:newKeyId,native_name:'agk_'+operationId.replaceAll('-',''),name:old.name!,group:profile.group,group_id:this.#policy.groups[profile.group],policy:structuredClone(policy),session_id:actor.sessionId!,deadline,initial_max_days:1};
            next.operations[operationId]={operation_id:operationId,kind:'rotate_key',status:'running',effect_state:'unknown',credit_state:null,manual_hold:true,handling_case_id:null,subject_type:'key',subject_id:old.key_ref_id!,consumer_id:m.consumerId,resource_id:null,binding_epoch:null,revision:'1',created_at:now,updated_at:now,status_url:'/api/v1/operations/'+operationId,result_ref:{type:'key',id:newKeyId},error:null,processing_disposition:'normal',user_id:actor.userId,simulation:false,remote_effect:'may_have_sent',send_fence:'1',intent_digest:fingerprint,fixed_plan:plan,fixed_plan_digest:hash(plan),rotation_stage:'create_ready',rotation_started_at:now};
            next.idempotency[idem]={namespace:'native-control',operation_id:operationId,fingerprint,permanent:true};
            next.keys[newKeyId]={key_ref_id:newKeyId,consumer_id:m.consumerId,user_id:actor.userId,name:old.name!,masked_prefix:'',state:'creating',policy:structuredClone(policy),revision:'1',created_at:now,observed_at:now,operation_id:operationId,secret_delivery_available:false,native_instance:m.instance,native_epoch:m.epoch,simulation:false,rotation_old_key_id:old.key_ref_id!};old.rotation_operation_id=operationId;return operationId;
        });
        await this.#advanceRotation(actor,m,session,claim);const final=await this.#o.store.read();return this.#response('rotateKey',{operation:pick(final.operations[claim]!,opFields)},202);
    }
    async #advanceRotation(actor:Actor,m:Mapping,session:string,operationId:string):Promise<void>{
        for(let pass=0;pass<8;pass++){
            const state=await this.#o.store.read(),op=state.operations[operationId];if(!op||op.kind!=='rotate_key'||op.status==='succeeded'||op.status==='definitively_not_applied')return;
            const plan=obj(op.fixed_plan);if(op.fixed_plan_digest!==hash(plan)){await this.#rotationHold(operationId,'KEY_PLAN_DIGEST_CHANGED');return;}if(plan.native_user_id!==m.nativeId||plan.native_instance!==m.instance||plan.native_epoch!==m.epoch||plan.session_id!==actor.sessionId)return;
            const stage=s(op.rotation_stage),newId=s(plan.new_key_ref_id),oldId=s(plan.old_native_id),nativeId=s(op.rotation_new_native_id),expired=s(plan.deadline)<=this.#now();
            const writeOp=(stage:string):WriteOperation=>({operationId:operationId+':'+stage,idempotencyKey:'rotation:'+operationId+':'+stage,actor:s(plan.actor)});
            if(stage==='create_ready'){
                if(expired){await this.#rotationHold(operationId,'ROTATION_EXPIRED_BEFORE_CREATE');return;}
                const allowed=await this.#o.store.transaction(next=>{this.#sameMapping(next,actor,m);const current=next.operations[operationId]!;if(current.rotation_stage!=='create_ready')return false;current.rotation_stage='create_sent';return true;});if(!allowed)continue;
                let result:RemoteOutcome<CreatedNativeKey>;try{result=await this.#o.client.createKey(session,{name:s(plan.native_name),group:s(plan.group) as 'official'|'market',supplier:m.consumer.official_only===true,expiresInDays:1,...(Array.isArray(obj(plan.policy).ip_allowlist)&&this.#policy.keyFields?.includes('ip_allowlist')?{ipAllowlist:obj(plan.policy).ip_allowlist as string[]}:{} )},writeOp('create'));}catch{result={effectState:'unknown'};}
                if(result.effectState!=='confirmed'||!result.data||result.data.userId!==m.nativeId||result.data.groupId!==plan.group_id||result.data.name!==plan.native_name){await this.#rotationHold(operationId,'ROTATION_CREATE_UNKNOWN');return;}
                const stored=await this.#saveDelivery(actor,newId,result.data.keyRef);
                await this.#o.store.transaction(next=>{const current=next.operations[operationId]!;current.rotation_new_native_id=result.data!.id;current.rotation_create_receipt={native_id:result.data!.id,group_id:result.data!.groupId,name:result.data!.name,source_ref:result.evidenceRef??null};current.rotation_secret_stored=stored;});continue;
            }
            if(stage==='create_sent'){
                let id=nativeId;
                if(!id){const proofs=Object.values(state.evidenceRecords).filter(e=>e.kind==='native_key_mapping'&&e.subject_id===operationId&&e.target_digest===op.intent_digest);if(proofs.length===1){try{assertEvidenceRecords(state,{ids:[s(proofs[0]!.evidence_id)],kind:'native_key_mapping',subjectId:operationId,targetDigest:s(op.intent_digest),environment:s(plan.environment),instance:m.instance,epoch:m.epoch,now:this.#now(),methods:['native_http_verifier','independent_reconciliation']});const fact=obj(proofs[0]!.payload);if(fact.operation_id===operationId&&fact.native_user_id===m.nativeId&&fact.group_id===plan.group_id&&fact.marker===plan.native_name&&fact.command_digest===hash(plan))id=s(fact.native_key_id);}catch{}}}
                if(!id){await this.#rotationHold(operationId,'ROTATION_ORIGINAL_MAPPING_REQUIRED');return;}
                const native=(await this.#keys(session,m)).find(k=>k.id===id);if(!native||native.userId!==m.nativeId||native.groupId!==plan.group_id||native.name!==plan.native_name||native.status!=='active'){await this.#rotationHold(operationId,'ROTATION_NEW_READBACK_UNCONFIRMED');return;}
                if(expired||op.rotation_secret_stored!==true){await this.#rotationCompensate(actor,m,session,operationId,plan,id);return;}
                await this.#o.store.transaction(next=>{const current=next.operations[operationId]!,key=next.keys[newId]!;if(current.rotation_stage!=='create_sent')return;key.native_id=id;key.native_name=native.name;key.native_group_id=native.groupId;key.masked_prefix=native.prefix;key.native_expires_at=native.expiresAt??null;current.rotation_new_native_id=id;current.rotation_stage='new_config_ready';});continue;
            }
            if(stage==='new_config_ready'){
                const originalExpiry=obj(plan.policy).expires_at,boundedExpiry=state.keys[newId]?.native_expires_at;const desired=boundedExpiry?new Date(Math.min(Date.parse(s(boundedExpiry)),originalExpiry?Date.parse(s(originalExpiry)):Date.parse(s(boundedExpiry)))).toISOString():null;
                if(desired===undefined||desired===null){await this.#rotationCompensate(actor,m,session,operationId,plan,nativeId);return;}
                const allowed=await this.#o.store.transaction(next=>{const current=next.operations[operationId]!;if(current.rotation_stage!=='new_config_ready')return false;current.rotation_stage='new_config_sent';current.rotation_expiry_target=desired;return true;});if(!allowed)continue;
                try{await this.#o.client.updateKey(session,nativeId,{expiresAt:s(desired)},writeOp('new-config'));}catch{}continue;
            }
            if(stage==='new_config_sent'){
                const replacement=(await this.#keys(session,m)).find(k=>k.id===nativeId),target=s(op.rotation_expiry_target);
                if(!replacement||!replacement.expiresAt||Date.parse(replacement.expiresAt)!==Date.parse(target)||replacement.status!=='active'||!this.#restrictionsMatch(replacement,{...obj(plan.policy),expires_at:target})){await this.#rotationHold(operationId,'ROTATION_POLICY_READBACK_UNCONFIRMED');return;}
                await this.#o.store.transaction(next=>{const current=next.operations[operationId]!,key=next.keys[newId]!;if(current.rotation_stage!=='new_config_sent')return;current.rotation_stage='old_revoke_ready';key.policy={...obj(plan.policy),expires_at:target};key.native_expires_at=replacement.expiresAt!;});continue;
            }
            if(stage==='old_revoke_ready'){
                if(expired){await this.#rotationCompensate(actor,m,session,operationId,plan,nativeId);return;}
                const allowed=await this.#o.store.transaction(next=>{this.#sameMapping(next,actor,m);const current=next.operations[operationId]!;if(current.rotation_stage!=='old_revoke_ready')return false;current.rotation_stage='old_revoke_sent';return true;});if(!allowed)continue;
                try{await this.#o.client.revokeKey(session,oldId,writeOp('old-revoke'));}catch{}continue;
            }
            if(stage==='old_revoke_sent'){
                if(expired){await this.#rotationCompensate(actor,m,session,operationId,plan,nativeId);return;}
                const keys=await this.#keys(session,m),old=keys.find(k=>k.id===oldId),replacement=keys.find(k=>k.id===nativeId);if(!old||old.status!=='inactive'||!replacement||replacement.status!=='active'||old.userId!==m.nativeId||replacement.userId!==m.nativeId||replacement.groupId!==plan.group_id){await this.#rotationHold(operationId,'ROTATION_OLD_REVOKE_UNCONFIRMED');return;}
                await this.#o.store.transaction(next=>{this.#sameMapping(next,actor,m);const current=next.operations[operationId]!,oldKey=next.keys[s(plan.old_key_ref_id)]!,newKey=next.keys[newId]!;if(current.rotation_stage!=='old_revoke_sent'||s(plan.deadline)<=this.#now())return;oldKey.state='revoked';oldKey.operation_id=operationId;oldKey.observed_at=this.#now();oldKey.revision=(BigInt(s(oldKey.revision))+1n).toString();newKey.state='active';newKey.native_expires_at=replacement.expiresAt??null;newKey.native_last_used_at=replacement.lastUsedAt??null;newKey.secret_delivery_available=true;newKey.revision=(BigInt(s(newKey.revision))+1n).toString();current.status='succeeded';current.effect_state='confirmed';current.remote_effect='verified';current.rotation_stage='completed';current.manual_hold=false;current.processing_disposition='normal';current.error=null;current.updated_at=this.#now();});return;
            }
            if(stage==='compensate_sent'){await this.#rotationCompensate(actor,m,session,operationId,plan,nativeId);return;}
            return;
        }
    }
    async #rotationCompensate(actor:Actor,m:Mapping,session:string,operationId:string,plan:DomainRecord,nativeKeyId:string):Promise<void>{
        const allowed=await this.#o.store.transaction(state=>{const op=state.operations[operationId]!;if(op.rotation_stage==='compensate_sent')return false;op.rotation_stage='compensate_sent';op.rotation_new_native_id=nativeKeyId;return true;});
        if(allowed){try{await this.#o.client.revokeKey(session,nativeKeyId,{operationId:operationId+':compensate',idempotencyKey:'rotation:'+operationId+':compensate',actor:s(plan.actor)});}catch{}}
        const keys=await this.#keys(session,m),read=keys.find(k=>k.id===nativeKeyId),old=keys.find(k=>k.id===plan.old_native_id);if(read?.status!=='inactive'){await this.#rotationHold(operationId,'ROTATION_COMPENSATION_UNKNOWN');return;}
        await this.#o.store.transaction(next=>{const op=next.operations[operationId]!,key=next.keys[s(plan.new_key_ref_id)]!;key.native_id=nativeKeyId;key.native_group_id=read.groupId;key.state='revoked';key.secret_delivery_available=false;const delivery=next.idempotency[this.#deliveryRecordId(s(plan.new_key_ref_id))];if(delivery)delete delivery.ciphertext;op.rotation_stage='compensated';op.status=old?.status==='active'?'definitively_not_applied':'result_unknown';op.effect_state=old?.status==='active'?'none':'unknown';op.manual_hold=old?.status!=='active';op.error={error:{code:'ROTATION_COMPENSATED',message:'Replacement key was revoked before delivery.',request_id:operationId,operation_id:operationId,effect_state:'none',retry:'never',details:[]}};});
    }
    async #rotationHold(operationId:string,code:string):Promise<void>{await this.#o.store.transaction(state=>{const op=state.operations[operationId]!;op.status='result_unknown';op.effect_state='unknown';op.manual_hold=true;op.processing_disposition='manual_hold';op.error={error:{code,message:'Original key operation needs authoritative recovery evidence.',request_id:operationId,operation_id:operationId,effect_state:'unknown',retry:'never',details:[]}};if(!op.handling_case_id){const id=this.#id();op.handling_case_id=id;state.reconciliationCases[id]={case_id:id,subject_type:'key',subject_id:op.subject_id!,operation_id:operationId,status:'open',reason_codes:[code],created_at:this.#now(),revision:'1',simulation:false};}});}
    async #deliver(actor: Actor, input: EngineInput, m: Mapping): Promise<EngineResult> {
        const keyId = input.params.id ?? '';
        const durable=(await this.#o.store.read()).idempotency[this.#deliveryRecordId(keyId)];
        if(durable){const secret=await this.#o.store.transaction(state=>{this.#sameMapping(state,actor,m);const key=this.#ownedKey(state,actor,keyId,m),row=state.idempotency[this.#deliveryRecordId(keyId)]!;if(key.state!=='active'||key.delivered_at)throw new PlatformError('SECRET_ALREADY_DELIVERED',409);const value=this.#openDelivery(row,actor,keyId);if(!value)throw new PlatformError('SECRET_ALREADY_DELIVERED',409);this.#stepup(state,actor,'deliverKeySecret',input);row.consumed_at=this.#now();delete row.ciphertext;key.delivered_at=this.#now();key.secret_delivery_available=false;return value;});return {...this.#response('deliverKeySecret',{key_ref_id:keyId,secret,delivered_at:this.#now()}),headers:{'Cache-Control':'no-store'}};}
        const delivery = this.#deliveries.get(keyId);
        if (!delivery || delivery.userId !== actor.userId || delivery.sessionId !== actor.sessionId || delivery.expiresAt <= this.#now())
            throw new PlatformError('SECRET_ALREADY_DELIVERED', 409);
        await this.#o.store.transaction(state => { this.#sameMapping(state, actor, m); const key = this.#ownedKey(state, actor, keyId, m); if (key.state !== 'active')
            throw new PlatformError('SECRET_ALREADY_DELIVERED', 409); this.#stepup(state, actor, 'deliverKeySecret', input); if (key.delivered_at)
            throw new PlatformError('SECRET_ALREADY_DELIVERED', 409); key.delivered_at = this.#now(); key.secret_delivery_available = false; });
        this.#deliveries.delete(keyId);
        const secret = this.#o.client.takeKeySecret?.(delivery.keyRef);
        if (!secret)
            throw new PlatformError('SECRET_ALREADY_DELIVERED', 409);
        return { ...this.#response('deliverKeySecret', { key_ref_id: keyId, secret, delivered_at: this.#now() }), headers: { 'Cache-Control': 'no-store' } };
    }
}

