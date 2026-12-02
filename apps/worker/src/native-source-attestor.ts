import {createServer,type Server} from 'node:http';
import {sign,createPublicKey,timingSafeEqual,type KeyLike} from 'node:crypto';
import {databaseTrustedEvidenceLookup,type RelationalTransaction} from '@anygrok/db';
import type {PlatformState,DomainRecord,EvidenceInput} from '@anygrok/domain';
import {canonicalNativeJSON,nativeConfigDigest,NativeSub2ApiClient,type RuntimeBinding} from '@anygrok/sub2api-adapter';
import type {NativeEvidenceObservation} from './native-evidence.js';
import {verifyNativeKeySource} from './native-key-source.js';
const obj=(v:unknown):DomainRecord=>v&&typeof v==='object'&&!Array.isArray(v)?v as DomainRecord:{};
const text=(v:unknown)=>typeof v==='string'?v:'';
const hash=(v:unknown)=>'sha256:'+nativeConfigDigest(v);
const supported=['native_user_provision','native_supply_stop','native_supply_policy_apply','native_supply_enable','native_supply_consumer_stop','native_supply_consumer_groups','native_supply_legacy_key_migrate','native_supply_consumer_inventory','native_supply_isolation_readback','supply_consumer_keys_page'];
export interface NativeSourceAttestorOptions {
 binding:RuntimeBinding;allowedKinds:readonly string[];keyId:string;issuer:string;privateKey:KeyLike;serviceToken:string;registryEndpoint:string;now:()=>string;readSnapshot:()=>Promise<PlatformState>;client:NativeSub2ApiClient;
 resolveUserSession?:(consumerId:string,nativeUserId:string)=>Promise<string|undefined>;
 /** Explicit opt-in to complete readback only; never original-create transport capture. */
 keySource?:{supported:true};
 refundSource?:{preflight:(kinds:readonly string[])=>Promise<void>;verifyCandidate:(input:EvidenceInput,observation:NativeEvidenceObservation)=>Promise<void>};
 /** Trusted independent signed-registry port, NEVER snapshot.evidenceRecords. */
 lookupEvidence?:(evidenceId:string)=>Promise<DomainRecord|undefined>;
 probeRegistry:(kinds:readonly string[])=>Promise<void>;
 originalCapture?:{supportedKinds:readonly string[];verifyOriginal:(input:EvidenceInput,observation:NativeEvidenceObservation,snapshot:PlatformState)=>Promise<void>};
}
type ReadOnlySourceDatabase=Pick<RelationalTransaction,'$queryRaw'>;
/** Check explicit SELECT and absence of table/column writes, including current revocations. No role switching or SQL writes. */
export async function verifyNativeSourceDatabaseRole(db:ReadOnlySourceDatabase):Promise<void>{
 const rows=await db.$queryRaw<{safe:boolean}[]>`SELECT NOT r.rolsuper AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolbypassrls
 AND NOT has_schema_privilege(current_user,'anygrok_business','CREATE')
 AND has_table_privilege(current_user,'anygrok_business.runtime_state','SELECT')
 AND has_table_privilege(current_user,'anygrok_business.normalized_evidence_registry','SELECT')
 AND has_table_privilege(current_user,'anygrok_business.normalized_evidence_revocations','SELECT')
 AND NOT EXISTS (SELECT 1 FROM pg_tables t WHERE t.schemaname='anygrok_business' AND
 (has_table_privilege(current_user,quote_ident(t.schemaname)||'.'||quote_ident(t.tablename),'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR has_any_column_privilege(current_user,quote_ident(t.schemaname)||'.'||quote_ident(t.tablename),'INSERT,UPDATE,REFERENCES')))
 AS safe FROM pg_roles r WHERE r.rolname=current_user`;
 if(rows.length!==1||rows[0]?.safe!==true)throw new Error('Source verifier database login is not read-only with signed-registry SELECT');
}
/** The sole normalized-registry -> DomainRecord authority conversion in this isolated source boundary. */
export function createNativeKeyEvidenceLookup(db:ReadOnlySourceDatabase,binding:RuntimeBinding,now:()=>string,allowedKinds:readonly string[]=['native_key_policy','native_key_create_receipt','native_key_mapping'],methods:readonly string[]=['native_http_verifier']):NonNullable<NativeSourceAttestorOptions['lookupEvidence']>{
 const lookup=databaseTrustedEvidenceLookup({$queryRaw:db.$queryRaw.bind(db),$executeRaw:async()=>{throw new Error('Source registry port is read-only');}});
 return async evidenceId=>{
  const e=await lookup(evidenceId);if(!e||e.revokedAt)return undefined;
  if(e.id!==evidenceId||!allowedKinds.includes(e.kind)||!methods.includes(e.method)||!e.issuer||!e.sourceRef||e.environment!==binding.environment||e.instance!==binding.instance||e.epoch!==binding.epoch||!/^sha256:[a-f0-9]{64}$/.test(e.rawDigest??'')||!/^sha256:[a-f0-9]{64}$/.test(e.targetDigest??'')||e.payloadDigest!==hash(e.payload)||![e.issuedAt,e.expiresAt].every(v=>Number.isFinite(Date.parse(v)))||e.issuedAt>now()||e.expiresAt<=now())throw new Error('Independent signed Key registry authority rejected');
  const receipt={kind:e.kind,subject_id:e.subjectId,target_digest:e.targetDigest!,payload:structuredClone(e.payload),payload_digest:e.payloadDigest,environment:e.environment,instance:e.instance,epoch:e.epoch,issued_at:e.issuedAt,expires_at:e.expiresAt,source_ref:e.sourceRef,simulation:false};
  return {evidence_id:e.id,...receipt,status:'verified',verification_method:e.method,issuer_id:e.issuer,verified_by:e.issuer,verified_at:e.issuedAt,revoked_at:null,receipt_digest:hash(receipt),source_raw_digest:e.rawDigest!};
 };
}
/** Independent source adapter owns the signing key and performs its OWN fixed read-only native calls. */
export class NativeSourceAttestor {
 readonly kinds:readonly string[];#o:NativeSourceAttestorOptions;
 constructor(options:NativeSourceAttestorOptions){
  this.#o={...options,binding:structuredClone(options.binding),allowedKinds:[...options.allowedKinds]};
  const key=createPublicKey(options.privateKey);if(key.asymmetricKeyType!=='ed25519'||!options.serviceToken||!options.keyId||!options.issuer||!options.registryEndpoint||typeof options.probeRegistry!=='function')throw new Error('Isolated source signer configuration rejected');
  this.kinds=Object.freeze(options.allowedKinds.filter(k=>{
   if(['stop_drain','native_subtract_receipt'].includes(k))return options.binding.profile==='refund_control'&&typeof options.refundSource?.preflight==='function'&&typeof options.refundSource?.verifyCandidate==='function';
   if(k.startsWith('native_key_'))return k==='native_key_readback'&&options.keySource?.supported===true&&options.binding.profile==='bff'&&options.client instanceof NativeSub2ApiClient&&typeof options.client.listKeys==='function'&&typeof options.resolveUserSession==='function'&&typeof options.lookupEvidence==='function';
   return supported.includes(k)&&(!['native_supply_consumer_inventory','native_supply_legacy_key_migrate','native_supply_isolation_readback','supply_consumer_keys_page'].includes(k)||!!options.resolveUserSession)||!!options.originalCapture?.supportedKinds.includes(k);
  }));
  if(this.kinds.length!==options.allowedKinds.length)throw new Error('No independent source verifier for requested capability');
 }
 async readiness(challenge:string,kinds:readonly string[]){const o=this.#o;if(kinds.some(k=>!this.kinds.includes(k)))throw new Error('Independent capture/query capability unsupported');await o.readSnapshot();const refundKinds=kinds.filter(k=>['stop_drain','native_subtract_receipt'].includes(k));if(refundKinds.length){if(!o.refundSource)throw new Error('Independent refund source unavailable');await o.refundSource.preflight(refundKinds);}await o.probeRegistry(kinds);const now=o.now();const payload={schema_version:'anygrok.native-source-capabilities.v1',challenge,binding:o.binding,profile:o.binding.profile,strategy:'independent-native-http-readback-v1',registry_endpoint:o.registryEndpoint,registry_status:'ready',kinds,issued_at:now,expires_at:new Date(Date.parse(now)+60000).toISOString(),key_id:o.keyId};return {...payload,signature:sign(null,Buffer.from(canonicalNativeJSON(payload)),o.privateKey).toString('base64url')};}
 async attest(originalInput:EvidenceInput,originalObservation:NativeEvidenceObservation){const input=structuredClone(originalInput),observation=structuredClone(originalObservation),o=this.#o,now=o.now(),state=await o.readSnapshot();if(!this.kinds.includes(input.kind)||state.demo||input.environment!==o.binding.environment||input.instance!==o.binding.instance||input.epoch!==o.binding.epoch||input.simulation===true||!Number.isFinite(Date.parse(input.issued_at))||!Number.isFinite(Date.parse(input.expires_at))||!/^sha256:[a-f0-9]{64}$/.test(input.target_digest)||input.target_digest!==observation.commandDigest||input.issued_at>now||input.expires_at<=now||Date.parse(now)-Date.parse(input.issued_at)>300000)throw new Error('Native source authority scope mismatch');
 if(['stop_drain','native_subtract_receipt'].includes(input.kind)){if(!o.refundSource)throw new Error('Independent refund source unavailable');await o.refundSource.verifyCandidate(input,observation);await o.probeRegistry([input.kind]);return this.#signed(input);}
 const op=state.operations[observation.operationId];if(!op||op.simulation===true||op.remote_effect!=='may_have_sent'||!['running','submitting','result_unknown'].includes(text(op.status)))throw new Error('Registered original operation required');
 if(input.kind==='native_key_readback'){
  await verifyNativeKeySource(input,observation,state,{binding:o.binding,client:o.client,resolveUserSession:o.resolveUserSession!,lookupEvidence:o.lookupEvidence!,now:o.now,readState:o.readSnapshot});
 }else if(input.kind==='native_user_provision'){
  const intent=obj(op.intent),ns=obj(intent.native_namespace),plan=obj(state.idempotency['native-plan/'+observation.operationId]?.command),command=obj(plan.input),p=input.payload;
  if(op.kind!=='provision'||input.subject_id!==intent.consumer_id||input.target_digest!==hash(intent)||p.operation_id!==observation.operationId||ns.environment!==o.binding.environment||ns.instance!==o.binding.instance||ns.epoch!==o.binding.epoch||command.alias!==p.alias||p.consumer_id!==intent.consumer_id||p.user_id!==op.user_id||p.native_user_id===undefined||p.role!=='user'||p.balance!=='0'||p.restrict_public_groups!==true||hash(p.allowed_group_ids)!==hash(intent.allowed_group_ids))throw new Error('Original provision intent binding rejected');
  const read=await o.client.getConsumer(text(p.native_user_id)),v=read.data;if(!v||v.id!==p.native_user_id||v.email!==p.alias||v.username!==command.marker||v.role!=='user'||v.status!=='active'||!/^0(?:[.]0+)?$/.test(v.balance)||!v.restrictPublicGroups||hash([...v.allowedGroups].sort())!==hash([...(p.allowed_group_ids as string[])].sort()))throw new Error('Independent native user readback mismatch');
 }else if(input.kind==='supply_consumer_keys_page'||input.kind.startsWith('native_supply_consumer')||input.kind==='native_supply_legacy_key_migrate'||input.kind==='native_supply_isolation_readback'){
  const c=this.#command(op,input),p=obj(c.payload);if(input.kind==='supply_consumer_keys_page'&&input.subject_id!==p.consumer_id)throw new Error('Source key page subject mismatch');const consumer=state.consumers[text(p.consumer_id)];if(!consumer||consumer.native_user_id!==p.native_user_id||consumer.user_id!==p.consumer_user_id||consumer.barrier!==true||consumer.environment!==o.binding.environment||consumer.native_instance!==o.binding.instance||consumer.native_epoch!==o.binding.epoch)throw new Error('Authoritative related consumer mapping rejected');
  const user=await o.client.getConsumer(text(p.native_user_id));if(!user.data||user.data.status!=='inactive')throw new Error('Independent consumer stop not observed');
  if(input.kind==='supply_consumer_keys_page'){
   const v=input.payload,session=await o.resolveUserSession?.(text(p.consumer_id),text(p.native_user_id));if(!session||v.user_id!==p.consumer_user_id||v.native_user_id!==p.native_user_id||typeof v.page!=='number'||!Number.isSafeInteger(v.page)||v.page<1||v.page>100)throw new Error('Independent key page user binding rejected');
   const read=await o.client.listKeys(session,{page:v.page,pageSize:100}),page=read.data;if(!page||page.items.some(k=>k.userId!==p.native_user_id)||Number(page.pages)!==v.total_pages||Number(page.total)!==v.total_items||hash(page.items.map(k=>k.id))!==hash(v.key_ids))throw new Error('Independent key page mismatch');
  }else{const facts=obj(input.payload.facts);if(input.kind==='native_supply_consumer_stop'&&facts.userStatus!=='inactive')throw new Error('Consumer status fact mismatch');if(facts.stage!==c.stage||facts.userId!==c.userId||facts.consumerId!==p.consumer_id||facts.consumerUserId!==p.consumer_user_id||facts.nativeUserId!==p.native_user_id)throw new Error('Isolation stage subject mismatch');
   if(input.kind==='native_supply_consumer_groups'||input.kind==='native_supply_isolation_readback')if(!user.data.restrictPublicGroups||hash(user.data.allowedGroups)!==hash(facts.allowedGroupIds))throw new Error('Independent allowed groups mismatch');
   if(input.kind==='native_supply_consumer_inventory'||input.kind==='native_supply_legacy_key_migrate'||input.kind==='native_supply_isolation_readback'){
    const session=await o.resolveUserSession?.(text(p.consumer_id),text(p.native_user_id));if(!session)throw new Error('Independent user delegation unavailable');const keys:DomainRecord[]=[];let total='';for(let page=1;page<=100;page++){const read=await o.client.listKeys(session,{page,pageSize:100});if(!read.data||read.data.page!==String(page)||read.data.items.some(k=>k.userId!==p.native_user_id||!['active','inactive'].includes(k.status))||total&&total!==read.data.total)throw new Error('Independent key inventory incomplete');total=read.data.total;keys.push(...read.data.items.map(k=>({nativeKeyId:k.id,groupId:k.groupId,state:k.status})));if(BigInt(read.data.page)>=BigInt(read.data.pages))break;}if(keys.length!==Number(total))throw new Error('Independent key page gap');
    if(input.kind==='native_supply_legacy_key_migrate'){const k=keys.find(k=>k.nativeKeyId===facts.nativeKeyId);if(!k||k.groupId!==facts.groupId||k.state!==facts.state||k.state!=='inactive')throw new Error('Independent legacy migration mismatch');}else if(hash([...keys].sort((a,b)=>text(a.nativeKeyId).localeCompare(text(b.nativeKeyId))))!==hash([...(facts.keys as DomainRecord[])].sort((a,b)=>text(a.nativeKeyId).localeCompare(text(b.nativeKeyId)))))throw new Error('Independent whole key inventory mismatch');
   }
  }
 }else if(['native_supply_stop','native_supply_policy_apply','native_supply_enable'].includes(input.kind)){
  const c=this.#command(op,input),p=obj(c.payload),facts=obj(input.payload.facts),id=text(c.nativeAccountId)||text(p.native_account_id);if(!id||facts.nativeAccountId!==id||facts.userId!==c.userId||facts.stage!==c.stage)throw new Error('Original native account binding required');
  const read=await o.client.readAccount(id),v=read.data;if(!v||v.id!==id||v.platform!=='grok'||v.type!=='oauth'||!['active','inactive'].includes(v.status)||v.schedulable!==facts.schedulable||hash([...v.groupIds].sort())!==hash([...(facts.groupIds as string[])].sort())||input.kind==='native_supply_policy_apply'&&(v.concurrencyLimit!==facts.concurrencyLimit||facts.policyDigest!==hash(p.policy)))throw new Error('Independent native account readback mismatch');
 }else if(o.originalCapture?.supportedKinds.includes(input.kind)){await o.originalCapture.verifyOriginal(input,observation,state);}else throw new Error('Native original capture is unsupported');
 await o.probeRegistry([input.kind]);return this.#signed(input);
 }
 #signed(input:EvidenceInput){const o=this.#o;const eventId=hash([input.kind,input.subject_id,input.target_digest,input.source_ref,input.payload]);const receipt={schema_version:'anygrok.evidence-receipt.v1',event_id:eventId,key_id:o.keyId,kind:input.kind,subject_id:input.subject_id,target_digest:input.target_digest,payload:input.payload,environment:input.environment,instance:input.instance,epoch:input.epoch,issued_at:input.issued_at,expires_at:input.expires_at,source_ref:input.source_ref};const raw=Buffer.from(canonicalNativeJSON(receipt));return {raw_body_base64:raw.toString('base64'),signature:sign(null,raw,o.privateKey).toString('base64url')};
 }
 #command(op:DomainRecord,input:EvidenceInput):DomainRecord{const c=obj(op.stage_command),ns=obj(c.namespace),base={...c};delete base.commandDigest;delete base.leaseToken;delete base.sendFence;if(hash(base)!==c.commandDigest)throw new Error('Source command digest changed');if(c.operationId!==op.operation_id||c.commandDigest!==input.target_digest||input.subject_id!==op.operation_id&&input.kind!=='supply_consumer_keys_page'||ns.environment!==this.#o.binding.environment||ns.instanceId!==this.#o.binding.instance||ns.instanceEpoch!==this.#o.binding.epoch||input.kind!=='supply_consumer_keys_page'&&(input.kind!=='native_'+c.stage||input.payload.operation_id!==op.operation_id||input.payload.dispatch_id!==c.dispatchId||input.payload.user_id!==c.userId||input.payload.authorization_id!==c.authorizationId||input.payload.resource_id!==c.resourceId||input.payload.binding_epoch!==c.bindingEpoch||input.payload.native_account_id!==c.nativeAccountId))throw new Error('Registered supply command binding rejected');return c;}
}
export function createNativeSourceAttestorServer(options:NativeSourceAttestorOptions):Server{const attestor=new NativeSourceAttestor(options);return createServer(async(req,res)=>{try{const actual=req.headers.authorization,expected='Bearer '+options.serviceToken;if(!actual||Buffer.byteLength(actual)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(actual),Buffer.from(expected)))throw new Error('Source attestor authentication required');if(req.method!=='POST'||!['/native-evidence/capabilities','/native-evidence/readback'].includes(req.url??'')){res.writeHead(404).end();return;}let size=0;const chunks:Buffer[]=[];for await(const bytes of req){size+=bytes.length;if(size>2097152)throw new Error('Source attestor body limit');chunks.push(Buffer.from(bytes));}const body=JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string,unknown>;if(canonicalNativeJSON(body.binding)!==canonicalNativeJSON(options.binding))throw new Error('Source binding mismatch');let reply;
 if(req.url==='/native-evidence/capabilities'){if(body.required_strategy!=='independent-native-http-readback-v1'||body.registry_endpoint!==options.registryEndpoint||typeof body.challenge!=='string'||!Array.isArray(body.required_kinds)||!body.required_kinds.every(k=>typeof k==='string'))throw new Error('Source readiness request rejected');reply=await attestor.readiness(body.challenge,body.required_kinds as string[]);}else{if(body.schema_version!=='anygrok.native-independent-readback.v1'||body.verification_strategy!=='independent-native-http-readback-v1')throw new Error('Source verification strategy rejected');reply=await attestor.attest(body.expected_receipt as EvidenceInput,body.observed_source as NativeEvidenceObservation);}
 res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(reply));}catch{res.writeHead(422,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify({error:{code:'INDEPENDENT_NATIVE_SOURCE_UNCONFIRMED'}}));}});}
