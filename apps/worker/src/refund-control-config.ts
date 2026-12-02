import {createHash, createHmac, timingSafeEqual, randomUUID} from 'node:crypto';
import {rename} from 'node:fs/promises';
import path from 'node:path';
import {z} from 'zod';
import {readBoundedNativeJSON, runtimeBindingSchema, NativeSub2ApiClient, canonicalNativeJSON, loadNativeRuntimePolicy, type NativeFetch, type RuntimeBinding, type SingleDispatchStore} from '@anygrok/sub2api-adapter';
import {digest, object, str, assertApprovalRecords, assertEvidenceRecords, type DomainRecord, type EngineDependencies, type PlatformState} from '@anygrok/domain';
import {SafeFiles, FileLock, fsyncDirectory, type PlatformStore} from '@anygrok/db';
import {createNativeEvidenceRuntime} from './native-evidence-runtime.js';
import type {NativeEvidencePersistence} from './native-evidence.js';
import {RefundControlRuntime} from './refund-control-runtime.js';
import {RefundControlSource, RefundOriginalSubtractExecutor, type RefundControlBinding, type RefundStopJournal, type RefundOriginalSubtractJournal, type RefundDrainProvider, type RefundSubtractCapture, type RefundStopRecord} from './refund-control-source.js';

const sha = z.string().regex(/^sha256:[a-f0-9]{64}$/), ref = z.string().min(1).max(256).regex(/^[A-Za-z0-9_.:/-]+$/);
const nativeId = z.string().regex(/^[1-9][0-9]{0,18}$/).refine(v => BigInt(v) <= 9223372036854775807n);
const configSchema = z.object({
 schema_version: z.literal('anygrok.refund-control-config.v1'), binding: runtimeBindingSchema.refine(v => v.profile === 'refund_control'),
 actor: ref, contract_digest: sha, cache_ttl_ms: z.number().int().min(0).max(86400000), credential_scope: z.literal('refund-control'),
 base_url: z.string().url(), allow_private_http: z.literal(false).default(false), groups: z.object({official: nativeId, market: nativeId, quarantine: nativeId}).strict(),
 credential_env: z.object({admin: z.literal('REFUND_CONTROL_ADMIN_KEY'), read: z.literal('REFUND_CONTROL_READ_KEY'), billing: z.literal('REFUND_CONTROL_BILLING_KEY'), source_token: z.literal('REFUND_CONTROL_ATTESTOR_TOKEN'), registry_token: z.literal('REFUND_CONTROL_REGISTRY_TOKEN')}).strict(),
 native_runtime_policy_path: z.string().min(1), evidence_runtime_config: z.string().min(1), integration_policy_id: ref,
 drain_endpoint: z.string().url(), original_query_endpoint: z.never().optional(),
 journal_path: z.string().min(1), delegation_secret_directory: z.string().min(1),
}).strict();
export type RefundControlConfig = z.infer<typeof configSchema>;
function check(ok: unknown, code: string): asserts ok {if (!ok) throw new Error(code);}
export function refundControlFixedURL(value: string, expectedPath: string): string {const u = new URL(value); check(u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash && u.pathname === expectedPath, 'REFUND_CONTROL_FIXED_HTTPS_REQUIRED'); return u.href;}
export function parseRefundControlConfig(value: unknown): RefundControlConfig {
 const c = configSchema.parse(value); for (const p of [c.native_runtime_policy_path, c.evidence_runtime_config, c.journal_path, c.delegation_secret_directory]) check(path.isAbsolute(p), 'REFUND_CONTROL_ABSOLUTE_PATH_REQUIRED');
 check(c.journal_path.endsWith('.runtimestate'), 'REFUND_CONTROL_JOURNAL_PATH_REQUIRED'); refundControlFixedURL(c.base_url, '/'); refundControlFixedURL(c.drain_endpoint, '/refund-control/drain'); if (c.original_query_endpoint) refundControlFixedURL(c.original_query_endpoint, '/refund-control/original-subtract'); return c;
}
export function assertRefundControlEnvironment(env: NodeJS.ProcessEnv): void {
 const forbidden = /^(?:SUB2API_.*|NATIVE_(?:ADMIN|READ|BILLING|PROVISION|SUPPLY|CREDIT|BFF|SOURCE|KEY_CREATE)_.*|.*(?:PRIVATE_KEY|SIGNING_KEY)(?:_PATH)?)$/;
 check(!Object.keys(env).some(k => forbidden.test(k)), 'REFUND_CONTROL_CREDENTIAL_DOMAIN_REJECTED');
 for (const k of Object.keys(env).filter(k => /^REFUND_CONTROL_.*(?:KEY|TOKEN)$/.test(k))) check(['REFUND_CONTROL_ADMIN_KEY','REFUND_CONTROL_READ_KEY','REFUND_CONTROL_BILLING_KEY','REFUND_CONTROL_ATTESTOR_TOKEN','REFUND_CONTROL_REGISTRY_TOKEN','REFUND_CONTROL_JOURNAL_HMAC_KEY','REFUND_CONTROL_DELEGATION_ENCRYPTION_KEY','REFUND_CONTROL_VERIFIER_TOKEN'].includes(k), 'REFUND_CONTROL_UNKNOWN_SECRET_NAME');
}
export function refundControlSecret(env: NodeJS.ProcessEnv, name: string): string {const value = env[name]; check(typeof value === 'string' && value.length > 0 && !/[\r\n]/.test(value), 'REFUND_CONTROL_SCOPED_SECRET_MISSING'); return value;}
export async function loadRefundControlConfig(env: NodeJS.ProcessEnv = process.env): Promise<RefundControlConfig> {assertRefundControlEnvironment(env); const file = env.REFUND_CONTROL_CONFIG; check(typeof file === 'string' && path.isAbsolute(file), 'REFUND_CONTROL_CONFIG_REQUIRED'); return parseRefundControlConfig(await readBoundedNativeJSON(file));}
export function refundControlBinding(c: RefundControlConfig): RefundControlBinding {return {environment: c.binding.environment, instance: c.binding.instance, epoch: c.binding.epoch, actor: c.actor, contractDigest: c.contract_digest, cacheTTLms: c.cache_ttl_ms};}
export async function loadRefundControlApprovedPolicy(c: RefundControlConfig, env: NodeJS.ProcessEnv, now: string) {
 const loaded = await loadNativeRuntimePolicy(c.native_runtime_policy_path, 'refund_control', JSON.parse(env.REFUND_CONTROL_CAPABILITY_PUBLIC_KEYS ?? '{}'), {now});
 check(canonicalNativeJSON(loaded.binding) === canonicalNativeJSON(c.binding) && loaded.capabilities.scopes.length === 1 && loaded.capabilities.scopes[0] === 'native.refund_control' && loaded.policy.base_url === c.base_url && !loaded.policy.allow_private_http && digest(loaded.policy.groups) === digest(c.groups) && !!loaded.policy.credential_version_ref, 'REFUND_CONTROL_SIGNED_BINDING_REJECTED'); return loaded;
}
/** No new policy values: these facts must already exist in the approved integration namespace snapshot. */
export function assertRefundControlCurrentPolicy(s: PlatformState, c: RefundControlConfig, credentialVersion: string, now: string): void {
 const row = s.configs[c.integration_policy_id]; check(!s.demo && row && row.kind === 'integration_policy' && row.state === 'active' && row.effective_at! <= now && (!row.expires_at || row.expires_at > now) && row.payload_digest === digest(row.payload), 'REFUND_CONTROL_APPROVED_POLICY_REQUIRED');
 assertApprovalRecords(s, {ids: row.approval_ids as string[], action: 'activateConfig', subjectId: c.integration_policy_id, targetDigest: str(row,'payload_digest'), requesterId: str(row,'created_by'), now, requiredPermission: 'config:approve'});
 assertEvidenceRecords(s, {ids: row.evidence_refs as string[], kind: 'config_review', subjectId: c.integration_policy_id, targetDigest: str(row,'payload_digest'), environment: c.binding.environment, now, allowSimulation: false});
 const p = object(row.payload), ns = object(p.native_namespace); check(ns.environment === c.binding.environment && ns.instance === c.binding.instance && ns.epoch === c.binding.epoch && ns.actor_scope_ref === c.actor && ns.contract_digest === c.contract_digest && ns.cache_ttl_ms === c.cache_ttl_ms && ns.credential_version_ref === credentialVersion && p.contract_digest === c.contract_digest && digest(p.groups) === digest(c.groups), 'REFUND_CONTROL_CURRENT_POLICY_BINDING_REJECTED');
}

interface JournalState {version: 1; stops: Record<string, RefundStopRecord>; plans: Record<string, DomainRecord>; captures: Record<string, RefundSubtractCapture>; identities: Record<string,string>; dispatches: Record<string,string>;}
const emptyJournal = (): JournalState => ({version: 1, stops: {}, plans: {}, captures: {}, identities: {}, dispatches: {}});
/** Protected non-secret ORIGINAL record store. Missing/corrupt initialized state never resets a send fence. Windows file fsync + rename does not claim power-loss durable directory metadata. */
export class FileRefundControlJournal {
 #closed = false; #key: Buffer;
 private constructor(private readonly files: SafeFiles, key: Uint8Array, private readonly readOnly: boolean) {this.#key = Buffer.from(key);}
 static async open(o: {filePath: string; integrityKey: Uint8Array; readOnly?: boolean; rootPath?: string}): Promise<FileRefundControlJournal> {
  check(path.isAbsolute(o.filePath) && o.integrityKey.byteLength === 32, 'REFUND_JOURNAL_CONFIG_REJECTED');
  const j = new FileRefundControlJournal(await SafeFiles.prepare(o.filePath, o.rootPath), o.integrityKey, o.readOnly === true);
  try {if (o.readOnly) await j.#read(); else await j.#locked(async () => {const exists = await j.files.check(j.files.filePath, true), marker = j.files.filePath + '.initialized'; if (exists) {check(await j.files.check(marker,true), 'REFUND_JOURNAL_INITIALIZATION_UNKNOWN'); await j.#read(); return;} check(!await j.files.check(marker,true), 'REFUND_JOURNAL_MISSING_PERMANENT_STATE'); const h = await j.files.create(marker); try {await h.writeFile('permanent-original-refund-journal-v1'); await h.sync();} finally {await h.close();} await fsyncDirectory(path.dirname(marker)); await j.#write(emptyJournal());}); return j;} catch(e) {j.close(); throw e;}
 }
 #mac(state: JournalState): string {return createHmac('sha256', this.#key).update(canonicalNativeJSON(state)).digest('hex');}
 async #read(): Promise<JournalState> {check(!this.#closed, 'REFUND_JOURNAL_CLOSED'); const file = await this.files.read(this.files.filePath, 8388608); check(file, 'REFUND_JOURNAL_MISSING_PERMANENT_STATE'); const v = JSON.parse(file.text) as {payload: JournalState; mac: string}; check(v.payload?.version === 1 && typeof v.mac === 'string' && /^[a-f0-9]{64}$/.test(v.mac) && timingSafeEqual(Buffer.from(this.#mac(v.payload),'hex'),Buffer.from(v.mac,'hex')), 'REFUND_JOURNAL_INTEGRITY_REJECTED'); for (const k of ['stops','plans','captures','identities','dispatches'] as const) check(v.payload[k] && typeof v.payload[k] === 'object' && !Array.isArray(v.payload[k]), 'REFUND_JOURNAL_SHAPE_REJECTED'); return v.payload;}
 async #write(state: JournalState): Promise<void> {check(!this.readOnly && !this.#closed, 'REFUND_JOURNAL_READ_ONLY'); const tmp = this.files.filePath + '.tmp-' + randomUUID(), h = await this.files.create(tmp); const info = await h.stat(); try {const body = canonicalNativeJSON({payload: state, mac: this.#mac(state)}); check(Buffer.byteLength(body) <= 8388608, 'REFUND_JOURNAL_FULL'); await h.writeFile(body,'utf8'); await h.sync(); await h.close(); await this.files.check(this.files.filePath,true); await rename(tmp,this.files.filePath); await fsyncDirectory(path.dirname(this.files.filePath));} catch(e) {await h.close().catch(()=>{}); await this.files.removeOwned(tmp,info).catch(()=>{}); throw e;}}
 async #locked<T>(fn: () => Promise<T>): Promise<T> {check(!this.#closed, 'REFUND_JOURNAL_CLOSED'); const lock = await FileLock.acquire(this.files, 5000, 30000); try {await lock.assertOwned(); return await fn();} finally {await lock.release();}}
 async #mutate<T>(fn: (s: JournalState) => T): Promise<T> {check(!this.readOnly, 'REFUND_JOURNAL_READ_ONLY'); return this.#locked(async()=>{const s = await this.#read(), result = fn(s); await this.#write(s); return result;});}
 // Read-only consumers use SafeFiles inode-checked atomic reads: no lock-file or mutation rights are granted to the attestor.
 readonly controls: RefundStopJournal = {
  reserve: record => this.#mutate(s => {const old = s.stops[record.refundId]; if(old) return digest(old) === digest(record) ? 'duplicate' as const : 'conflict' as const; check(record.controlsCompletedAt === null && record.cacheDeadlineAt === null, 'REFUND_STOP_INITIAL_STATE_REJECTED'); s.stops[record.refundId] = structuredClone(record); return 'reserved' as const;}),
  load: async id => structuredClone((await this.#read()).stops[id]),
  complete: record => this.#mutate(s => {const old = s.stops[record.refundId]; check(old && old.controlsCompletedAt === null && old.cacheDeadlineAt === null && digest(old) === digest({...record, controlsCompletedAt: null, cacheDeadlineAt: null}) && !!record.controlsCompletedAt && !!record.cacheDeadlineAt, 'REFUND_STOP_FENCE_CHANGED'); s.stops[record.refundId] = structuredClone(record);}),
 };
 readonly subtract: RefundOriginalSubtractJournal = {
  reserve: plan => this.#mutate(s => {const id = String(plan.operation_id), identity = digest([plan.native_actor_ref,plan.idempotency_key]), old = s.plans[id]; if(old) return digest(old) === digest(plan) ? 'duplicate' as const : 'conflict' as const; if(s.identities[identity]) return 'conflict' as const; s.plans[id] = structuredClone(plan); s.identities[identity] = id; return 'reserved' as const;}),
  load: async id => structuredClone((await this.#read()).captures[id]),
  save: capture => this.#mutate(s => {const id = String(capture.plan.operation_id), old = s.captures[id]; check(s.plans[id] && digest(s.plans[id]) === digest(capture.plan), 'REFUND_CAPTURE_WITHOUT_RESERVATION'); if(old) {check(digest(old) === digest(capture), 'REFUND_CAPTURE_CONFLICT'); return;} s.captures[id] = structuredClone(capture);}),
 };
 readonly dispatch: SingleDispatchStore = {reserve: op => this.#mutate(s => {const id = 'op/' + op.operationId, key = 'key/' + digest([op.actor,op.idempotencyKey]), value = digest(op); if(s.dispatches[id]) return s.dispatches[id] === value ? 'duplicate' as const : 'conflict' as const; if(s.dispatches[key]) return 'conflict' as const; s.dispatches[id] = value; s.dispatches[key] = value; return 'reserved' as const;})};
 close(): void {this.#closed = true; this.#key.fill(0);}
}

export async function refundControlResponse(response: Response): Promise<Record<string, unknown>> {check(response.ok && response.body, 'REFUND_CONTROL_SOURCE_HTTP_REJECTED'); const reader = response.body.getReader(), chunks: Uint8Array[] = []; let bytes = 0; for(;;){const r=await reader.read();if(r.done)break;if(r.value){bytes+=r.value.byteLength;if(bytes>2097152){await reader.cancel();throw Error('REFUND_CONTROL_RESPONSE_LIMIT');}chunks.push(r.value);}} const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8')); check(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed), 'REFUND_CONTROL_RESPONSE_REJECTED'); return parsed as Record<string,unknown>;}
function headers(token:string) {return {authorization:'Bearer '+token,'content-type':'application/json','cache-control':'no-store'};}
/** Protocol: POST fixed HTTPS /refund-control/drain. Readiness is dependency availability only; original evidence ID MUST then pass independent signed registry verification. */
export function createRefundControlDrain(c: RefundControlConfig, token: string, fetcher: NativeFetch): RefundDrainProvider {const url=refundControlFixedURL(c.drain_endpoint,'/refund-control/drain'); const post=async(body:unknown)=>refundControlResponse(await fetcher(url,{method:'POST',headers:headers(token),body:JSON.stringify(body),redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)})); return {async preflight(binding){const b=await post({schema_version:'anygrok.refund-control-readiness.v1',binding});check(b.status==='ready'&&b.strategy==='independent-original-drain-v1','REFUND_INFLIGHT_PROVIDER_NOT_READY');},async originalEvidenceId(scope){const b=await post({schema_version:'anygrok.refund-control-drain.v1',scope});check(typeof b.evidence_id==='string'&&b.evidence_id.length>0,'REFUND_INDEPENDENT_DRAIN_MISSING');return b.evidence_id;}};}
export interface RefundControlConfigPorts {
 config?: RefundControlConfig; readAuthoritativeState(): Promise<PlatformState>; verifySourceDatabaseRole(): Promise<void>;
 lookupEvidence(id:string): Promise<DomainRecord|undefined>; resolveUserSession(consumerId:string,nativeUserId:string,client:NativeSub2ApiClient): Promise<string|undefined>;
 evidence?: NativeEvidencePersistence; journal: Pick<FileRefundControlJournal,'controls'|'subtract'|'dispatch'|'close'>; fetcher?: NativeFetch; now():string; id():string;
 loadPolicy?: typeof loadRefundControlApprovedPolicy;
}
export interface RefundControlConfiguredRuntime {runtime: RefundControlRuntime; source: RefundControlSource; executor: RefundOriginalSubtractExecutor; binding: RefundControlBinding; config: RefundControlConfig; tick(): ReturnType<RefundControlRuntime['runOnce']>; close():Promise<void>;}
async function constructRefundControlRuntime(store: PlatformStore, env: NodeJS.ProcessEnv, ports: RefundControlConfigPorts, currentBinding: RuntimeBinding|undefined, deps: EngineDependencies): Promise<RefundControlConfiguredRuntime> {
 assertRefundControlEnvironment(env); const c = ports.config ? parseRefundControlConfig(ports.config) : await loadRefundControlConfig(env); const loaded = await (ports.loadPolicy??loadRefundControlApprovedPolicy)(c,env,ports.now());
 check(!currentBinding||canonicalNativeJSON(currentBinding)===canonicalNativeJSON(c.binding),'REFUND_CONTROL_IDENTITY_MIX'); await ports.verifySourceDatabaseRole();
 const policyCheck=async()=>{check(loaded.capabilities.expiresAt>ports.now(),'REFUND_CONTROL_CAPABILITY_EXPIRED');assertRefundControlCurrentPolicy(await ports.readAuthoritativeState(),c,loaded.policy.credential_version_ref!,ports.now());}; await policyCheck();
 const binding=refundControlBinding(c), fetcher=ports.fetcher??globalThis.fetch;
 const admin=refundControlSecret(env,c.credential_env.admin),read=refundControlSecret(env,c.credential_env.read),billing=refundControlSecret(env,c.credential_env.billing),sourceToken=refundControlSecret(env,c.credential_env.source_token),registryToken=refundControlSecret(env,c.credential_env.registry_token);
 check(new Set([admin,read,billing,sourceToken,registryToken]).size===5,'REFUND_CONTROL_SEPARATE_CREDENTIALS_REQUIRED');
 const client=new NativeSub2ApiClient({baseURL:c.base_url,profile:'refund_control',credentials:{admin:{apiKey:admin,actor:c.actor},read:{apiKey:read,actor:c.actor},billing:{apiKey:billing,actor:c.actor}},capabilityScopes:loaded.capabilities.scopes,capabilityExpiresAt:loaded.capabilities.expiresAt,now:()=>Date.parse(ports.now()),operatorNetwork:{allowPrivateNetwork:true,allowInsecureHttp:false},dispatchStore:ports.journal.dispatch,writeSafety:{enabled:true,observe_only:false,verified:'passed',evidenceRef:loaded.capabilities.manifestDigest}},fetcher);
 let closed=false;
 try {
  const evidence=ports.evidence??await createNativeEvidenceRuntime({NATIVE_EVIDENCE_RUNTIME_CONFIG:c.evidence_runtime_config,NATIVE_EVIDENCE_ATTESTOR_TOKEN:sourceToken,NATIVE_EVIDENCE_REGISTRY_TOKEN:registryToken},c.binding,{fetcher,now:ports.now}); check(evidence,'REFUND_CONTROL_EXTERNAL_EVIDENCE_REQUIRED');
  const resolveUserSession=(consumerId:string,nativeUserId:string)=>ports.resolveUserSession(consumerId,nativeUserId,client);
  const readAuthoritativeState=async()=>{await policyCheck();return ports.readAuthoritativeState();};
  const source=new RefundControlSource({binding,readAuthoritativeState,client,resolveUserSession,controls:ports.journal.controls,lookupEvidence:ports.lookupEvidence,drain:createRefundControlDrain(c,sourceToken,fetcher),originalSubtract:ports.journal.subtract,now:ports.now});
  const executor=new RefundOriginalSubtractExecutor({binding,readAuthoritativeState,client,journal:ports.journal.subtract,now:ports.now});
  // Local candidate source is NOT authority: evidence.attestObservation must independently reconstruct before signing.
  const runtime=new RefundControlRuntime({store,deps:{...deps,environment:binding.environment,demo:false},binding,client,resolveUserSession,controls:ports.journal.controls,source,executor,evidence,evidenceProfile:'refund_control',lookupEvidence:ports.lookupEvidence});
  await runtime.assertReady();
  return {runtime,source,executor,binding,config:c,async tick(){check(!closed,'REFUND_CONTROL_CLOSED');await policyCheck();return runtime.runOnce();},async close(){if(closed)return;closed=true;runtime.close();client.close();ports.journal.close();}};
 } catch(e){client.close();ports.journal.close();throw e;}
}
export async function createRefundControlRuntimeFromConfig(store: PlatformStore, env: NodeJS.ProcessEnv, ports: RefundControlConfigPorts, currentBinding: RuntimeBinding|undefined, deps: EngineDependencies): Promise<RefundControlConfiguredRuntime> {
 try {return await constructRefundControlRuntime(store,env,ports,currentBinding,deps);} catch(e) {ports.journal.close(); throw e;}
}
