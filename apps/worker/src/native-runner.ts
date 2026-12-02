import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, lstat, open, realpath, rename, unlink, readdir } from 'node:fs/promises';
import path from 'node:path';
import { claimPendingNative, applyNativeOutcome } from '@anygrok/domain';
import type { DomainRecord, PlatformState } from '@anygrok/domain';
import type { PlatformStore } from '@anygrok/db';
import type { NativeSub2Api, SingleDispatchStore, FrozenDispatch, WriteOperation, RemoteOutcome, CreateConsumerInput, BalanceInput, KeyInput, KeyUpdateInput, QuarantinedAccountInput, UserGroupsInput } from '@anygrok/sub2api-adapter';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const safeRef = (v: string): boolean => /^[A-Za-z0-9_.:-]{1,200}$/.test(v);
/** Atomically fences both identities in platform business state. Unknown reservations NEVER expire. */
export class DurableNativeDispatchStore implements SingleDispatchStore {
    constructor(private readonly store: PlatformStore, private readonly now: () => string = () => new Date().toISOString()) { }
    async reserve(operation: FrozenDispatch): Promise<'reserved' | 'duplicate' | 'conflict'> {
        if (!safeRef(operation.operationId) || !/^[A-Za-z0-9_.:/-]{1,200}$/.test(operation.idempotencyKey) || !safeRef(operation.actor) || !/^[a-f0-9]{64}$/.test(operation.fingerprint))
            return 'conflict';
        const frozen = Object.freeze({ ...operation });
        return this.store.transaction(state => {
            const id = 'native-dispatch/operation/' + frozen.operationId;
            const key = 'native-dispatch/key/' + digest(JSON.stringify([frozen.actor, frozen.idempotencyKey]));
            const previous = state.idempotency[id];
            if (previous)
                return previous.fingerprint === frozen.fingerprint && previous.actor === frozen.actor && previous.idempotency_key === frozen.idempotencyKey ? 'duplicate' : 'conflict';
            if (state.idempotency[key])
                return 'conflict';
            const record: DomainRecord = { namespace: 'native-dispatch', operation_id: frozen.operationId, actor: frozen.actor, idempotency_key: frozen.idempotencyKey, fingerprint: frozen.fingerprint, created_at: this.now(), permanent: true, effect_state: 'unknown' };
            state.idempotency[id] = record;
            state.idempotency[key] = { ...record };
            return 'reserved';
        });
    }
}
export interface NativeSecretStore {
    get(ref: string): Promise<string | undefined>;
    put(ref: string, value: string, options?:{expiresAt?:string}): Promise<void>;
    cleanupExpired?():Promise<number>;
    delete(ref: string): Promise<void>;
}
/** Unit tests and one process only. Never write values to the domain aggregate. */
export class MemoryNativeSecretStore implements NativeSecretStore {
    #values = new Map<string, string>();
    async get(ref: string): Promise<string | undefined> { return this.#values.get(ref); }
    async put(ref: string, value: string): Promise<void> { if (!safeRef(ref) || value.length > 65536)
        throw new Error('Secret store operation rejected.'); this.#values.set(ref, value); }
    async delete(ref: string): Promise<void> { this.#values.delete(ref); }
    clear(): void { this.#values.clear(); }
}
/** Operator-only encrypted storage. Key is injected separately (32 raw bytes); it is never serialized. */
export class EncryptedFileNativeSecretStore implements NativeSecretStore {
    #key: Buffer;
    #root: string;
    #closed=false;
    private constructor(root: string, key: Uint8Array) { this.#root = root; this.#key = Buffer.from(key); }
    static async open(directory: string, key: Uint8Array): Promise<EncryptedFileNativeSecretStore> {
        if (!path.isAbsolute(directory) || key.byteLength !== 32)
            throw new Error('Secret store configuration rejected.');
        const root = path.resolve(directory);
        await mkdir(root, { recursive: true, mode: 448 });
        const st = await lstat(root);
        if (!st.isDirectory() || st.isSymbolicLink() || path.resolve(await realpath(root)) !== root)
            throw new Error('Secret store directory rejected.');
        return new EncryptedFileNativeSecretStore(root, key);
    }
    #file(ref: string): string { if (!safeRef(ref))
        throw new Error('Secret store reference rejected.'); return path.join(this.#root, digest(ref) + '.secret'); }
    async #rootCheck(): Promise<void> { if(this.#closed)throw new Error('Secret store is closed');const st = await lstat(this.#root); if (!st.isDirectory() || st.isSymbolicLink() || path.resolve(await realpath(this.#root)) !== this.#root)
        throw new Error('Secret store directory rejected.'); }
    async get(ref: string): Promise<string | undefined> {
        const file = this.#file(ref);
        await this.#rootCheck();
        let handle;
        try {
            const st = await lstat(file);
            if (!st.isFile() || st.isSymbolicLink() || st.size > 131072)
                throw new Error('Secret store record rejected.');
            handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
            const before = await handle.stat();
            if (before.ino !== st.ino || before.size !== st.size)
                throw new Error('Secret store record changed.');
            const bytes = await handle.readFile();
            const blob = JSON.parse(bytes.toString('utf8')) as {
                v: number;
                iv: string;
                tag: string;
                data: string;
                expires_at?:string;
            };
            if (blob.v !== 1 || !(/^[a-f0-9]{24}$/.test(blob.iv)) || !(/^[a-f0-9]{32}$/.test(blob.tag)) || typeof blob.data !== 'string')
                throw new Error('Secret store record rejected.');
            const decipher = createDecipheriv('aes-256-gcm', this.#key, Buffer.from(blob.iv, 'hex'));
            decipher.setAAD(Buffer.from(ref));
            decipher.setAuthTag(Buffer.from(blob.tag, 'hex'));
            const decrypted=Buffer.concat([decipher.update(Buffer.from(blob.data, 'base64')), decipher.final()]).toString('utf8');
            let payload:{schema?:string;value?:string;expires_at?:string}|undefined;try{payload=JSON.parse(decrypted);}catch{}
            const expiry=payload?.schema==='anygrok.secret.v2'?payload.expires_at:undefined;
            if(blob.expires_at!==expiry)throw new Error('Secret expiry authentication rejected');
            const value=payload?.schema==='anygrok.secret.v2'?payload.value:decrypted;
            if(typeof value!=='string')throw new Error('Secret payload rejected');
            if(expiry!==undefined&&(!Number.isFinite(Date.parse(expiry))||Date.parse(expiry)<=Date.now())){await handle.close();handle=undefined;await unlink(file);return undefined;}return value;
        }
        catch (e) {
            if ((e as NodeJS.ErrnoException).code === 'ENOENT')
                return undefined;
            throw new Error('Secret store read failed.');
        }
        finally {
            await handle?.close();
        }
    }
    async put(ref: string, value: string, options:{expiresAt?:string}={}): Promise<void> {
        if(options.expiresAt!==undefined&&(!Number.isFinite(Date.parse(options.expiresAt))||Date.parse(options.expiresAt)<=Date.now()))throw new Error('Expired secret rejected');
        if (value.length > 65536)
            throw new Error('Secret store operation rejected.');
        const file = this.#file(ref);
        await this.#rootCheck();
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', this.#key, iv);
        cipher.setAAD(Buffer.from(ref));
        const encrypted = Buffer.concat([cipher.update(JSON.stringify({schema:'anygrok.secret.v2',value,...(options.expiresAt?{expires_at:options.expiresAt}:{})}), 'utf8'), cipher.final()]);
        const body = JSON.stringify({ v: 1, iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: encrypted.toString('base64'),...(options.expiresAt?{expires_at:options.expiresAt}:{}) });
        const temp = path.join(this.#root, randomUUID() + '.tmp');
        let handle;
        try {
            handle = await open(temp, 'wx', 384);
            await handle.writeFile(body);
            await handle.sync();
            await handle.close();
            handle = undefined;
            await rename(temp, file);
        }
        catch {
            await unlink(temp).catch(() => { });
            throw new Error('Secret store write failed.');
        }
        finally {
            await handle?.close();
        }
    }
    async delete(ref: string): Promise<void> { const file = this.#file(ref); await this.#rootCheck(); await unlink(file).catch(e => { if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        throw new Error('Secret store delete failed.'); }); }
    async cleanupExpired():Promise<number>{await this.#rootCheck();let count=0;for(const name of (await readdir(this.#root)).filter(v=>/^[a-f0-9]{64}[.]secret$/.test(v)).slice(0,1000)){const file=path.join(this.#root,name),info=await lstat(file);if(!info.isFile()||info.isSymbolicLink()||info.size>131072)continue;const handle=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));try{const blob=JSON.parse(await handle.readFile('utf8')) as {expires_at?:string};if(blob.expires_at&&Number.isFinite(Date.parse(blob.expires_at))&&Date.parse(blob.expires_at)<=Date.now()){await handle.close();await unlink(file);count++;}}finally{await handle.close().catch(()=>{});}}return count;}
    close(): void { this.#closed=true;this.#key.fill(0); }
}
export type NativeResolvedCommand = {
    kind: 'provision';
    operation: WriteOperation;
    input: Omit<CreateConsumerInput, 'password'>;
    passwordSecretRef: string;
} | {
    kind: 'credit';
    operation: WriteOperation;
    input: BalanceInput;
} | {
    kind: 'key_create';
    operation: WriteOperation;
    sessionRef: string;
    input: KeyInput;
} | {
    kind: 'key_update';
    operation: WriteOperation;
    sessionRef: string;
    nativeId: string;
    input: KeyUpdateInput;
} | {
    kind: 'key_revoke';
    operation: WriteOperation;
    sessionRef: string;
    nativeId: string;
} | {
    kind: 'supply_create';
    operation: WriteOperation;
    input: QuarantinedAccountInput;
} | {
    kind: 'supply_pause' | 'supply_revoke';
    operation: WriteOperation;
    nativeId: string;
} | {
    kind: 'user_groups';
    operation: WriteOperation;
    input: UserGroupsInput;
};
export interface NativeIntentResolver {
    resolve(claim: DomainRecord, snapshot: PlatformState): Promise<NativeResolvedCommand | undefined>;
}
export interface NativeRunnerOptions {
    store: PlatformStore;
    client: NativeSub2Api;
    resolver: NativeIntentResolver;
    secrets: NativeSecretStore;
    enabled?: boolean;
    allowedKinds?: readonly string[];
    claimBatch?:()=>Promise<DomainRecord[]>;
    claim?: (state:PlatformState,deps:{now:()=>string;id:()=>string})=>DomainRecord[];
    verifyAndApply?: (claim:DomainRecord,command:NativeResolvedCommand,outcome:RemoteOutcome<unknown>)=>Promise<boolean>;
    holdUnverified?: (claim:DomainRecord,outcome:RemoteOutcome<unknown>)=>Promise<void>;
    now?: () => string;
    id?: () => string;
}
export const NATIVE_RUNNER_FEATURES = Object.freeze({ provision: 'resolver-required', credit: 'resolver-required', create_key: 'resolver-required', update_key: 'resolver-required', revoke_key: 'resolver-required', supply_create: 'resolver-required', supply_pause: 'local-stop-only', supply_revoke: 'local-stop-only-no-upstream-revoke', user_groups: 'resolver-required', supply_authorize: 'unsupported', supply_resume: 'unsupported', supply_policy: 'unsupported', rotate_key: 'unsupported', production_verified: false });
const kinds: Record<string, NativeResolvedCommand['kind']> = { provision: 'provision', credit: 'credit', create_key: 'key_create', key_create: 'key_create', update_key: 'key_update', key_update: 'key_update', revoke_key: 'key_revoke', key_revoke: 'key_revoke', supply_create: 'supply_create', supply_pause: 'supply_pause', supply_revoke: 'supply_revoke', user_groups: 'user_groups' };
export class NativeRunner {
    #options: NativeRunnerOptions;
    #running = false;
    constructor(options: NativeRunnerOptions) { this.#options = options; }
    async runOnce(): Promise<{
        claimed: number;
        held: number;
    }> {
        if (!this.#options.enabled || this.#running)
            return { claimed: 0, held: 0 };
        this.#running = true;
        const now = this.#options.now ?? (() => new Date().toISOString());
        const id = this.#options.id ?? randomUUID;
        try {
            const claims = this.#options.claimBatch?await this.#options.claimBatch():await this.#options.store.transaction(s => { if (s.demo)
                return []; if(this.#options.claim)return this.#options.claim(s,{now,id});
                if(!this.#options.allowedKinds)return claimPendingNative(s,{now,id});
                const selected=structuredClone(s);for(const [key,op] of Object.entries(selected.operations))if(!this.#options.allowedKinds.includes(String(op.kind)))delete selected.operations[key];
                const claims=claimPendingNative(selected,{now,id});for(const claim of claims)s.operations[String(claim.operation_id)]=selected.operations[String(claim.operation_id)]!;return claims; });
            for (const claim of claims) {
                const operationId = typeof claim.operation_id === 'string' ? claim.operation_id : '';
                if (!operationId)
                    continue;
                let executedCommand:NativeResolvedCommand|undefined;
                let outcome: RemoteOutcome<unknown> = { effectState: 'none', error: { code: 'unsupported', message: 'Native mapping unavailable.' } };
                try {
                    const expectedKind = kinds[String(claim.kind)];
                    const snapshot = await this.#options.store.read();
                    const resolved = expectedKind ? await this.#options.resolver.resolve(structuredClone(claim), snapshot) : undefined;
                    // Detach the command from resolver-owned mutable references before any further await.
                    const command = resolved ? structuredClone(resolved) : undefined;
                    if (command && command.kind === expectedKind && command.operation.operationId === operationId) {
                        // Persist exact non-secret mapping and original key/actor before dispatch. No HTTP in callbacks.
                        const serialized = JSON.stringify(command);
                        const frozenDigest = digest(serialized);
                        const allowed = await this.#options.store.transaction(s => {
                            const op = s.operations[operationId];
                            if (!op || op.remote_effect !== 'may_have_sent' || op.send_fence !== claim.send_fence)
                                return false;
                            const key = 'native-plan/' + operationId;
                            const previous = s.idempotency[key];
                            if (previous)
                                return previous.fingerprint === frozenDigest;
                            s.idempotency[key] = { namespace: 'native-plan', fingerprint: frozenDigest, operation_id: operationId, actor: command.operation.actor, idempotency_key: command.operation.idempotencyKey, created_at: now(), command: structuredClone(command) as unknown as DomainRecord, permanent: true };
                            return true;
                        });
                        if (allowed) {
                            executedCommand=command;
                            outcome = await this.#dispatch(command);
                        }
                        else
                            outcome = { effectState: 'unknown' };
                    }
                }
                catch {
                    outcome = { effectState: 'unknown', error: { code: 'transport', message: 'Native operation could not be confirmed.' } };
                }
                try{if(executedCommand&&this.#options.verifyAndApply&&await this.#options.verifyAndApply(claim,executedCommand,outcome))continue;}catch{ /* Unverified outcomes retain their original operation/fence. */ }
                if(this.#options.holdUnverified){await this.#options.holdUnverified(claim,outcome);continue;}
                await this.#options.store.transaction(s => { const op = s.operations[operationId]; if (!op || op.remote_effect !== 'may_have_sent' || op.send_fence !== claim.send_fence)
                    return; applyNativeOutcome(s, operationId, { effectState: outcome.effectState, ...(outcome.data !== undefined ? { data: outcome.data } : {}), ...(outcome.error ? { error: outcome.error.code } : {}) }); if (outcome.evidenceRef && /^native-response-sha256:[a-f0-9]{64}$/.test(outcome.evidenceRef))
                    op.native_evidence_ref = outcome.evidenceRef; });
            }
            return { claimed: claims.length, held: claims.length };
        }
        finally {
            this.#running = false;
        }
    }
    async #dispatch(command: NativeResolvedCommand): Promise<RemoteOutcome<unknown>> {
        const c = this.#options.client, op = Object.freeze({ ...command.operation });
        switch (command.kind) {
            case 'provision': {
                const password = await this.#options.secrets.get(command.passwordSecretRef);
                if (!password)
                    return { effectState: 'none', error: { code: 'precondition', message: 'Server credential unavailable.' } };
                return c.createConsumer({ ...command.input, password }, op);
            }
            case 'credit': return c.addBalance(command.input, op);
            case 'key_create': return c.createKey(command.sessionRef, command.input, op);
            case 'key_update': return c.updateKey(command.sessionRef, command.nativeId, command.input, op);
            case 'key_revoke': return c.revokeKey(command.sessionRef, command.nativeId, op);
            case 'supply_create': return c.createQuarantinedAccount(command.input, op);
            case 'supply_pause': return c.setSchedulable(command.nativeId, false, op);
            case 'supply_revoke': return {effectState:'none',error:{code:'unsupported',message:'Local stop is not upstream grant revocation.'}};
            case 'user_groups': return c.configureUserGroups(command.input, op);
        }
    }
}

