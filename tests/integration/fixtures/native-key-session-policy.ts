import {createHash, randomUUID} from 'node:crypto';
import {vi} from 'vitest';
import {claimNativeKeyOperation, commandDigest, type DomainRecord, type EngineInput, type EvidenceInput, type NativeKeyClaimInput, type NativeKeyPolicy, type PlatformState} from '@anygrok/domain';
import {normalizedDigest, type PlatformStore, type TrustedNormalizedEvidence} from '@anygrok/db';
import {MemorySingleDispatchStore, NativeSub2ApiClient, type RuntimeBinding} from '@anygrok/sub2api-adapter';
import {NativeKeyCoordinator} from '../../../apps/api/src/native-key-coordinator.js';
import {verifyNativeKeySource} from '../../../apps/worker/src/native-key-source.js';
import {configRuntimeFixture, CONFIG_CLOCK, CONFIG_ENV, CONFIG_EXPIRY, CONFIG_NAMESPACE} from './config-runtime.js';

const rec=(value:unknown)=>value as DomainRecord;
export async function nativeKeySessionFixture() {
    const f=await configRuntimeFixture(); let clock=CONFIG_CLOCK;
    const actor=f.actors.consumer, consumerId=randomUUID(), keyId=randomUUID(), profile=randomUUID(), authenticator=randomUUID();
    actor.consumerId=consumerId; f.state.users[actor.userId]!.consumerId=consumerId;
    const sessionIndex=Object.keys(f.state.sessions).find(id=>f.state.sessions[id]!.sessionId===actor.sessionId)!;
    const session=()=>f.state.sessions[sessionIndex]!;
    session().simulation=false; session().status='active';
    const contract='sha256:'+'b'.repeat(64);
    const binding:RuntimeBinding={profile:'bff',...CONFIG_NAMESPACE,native_commit:'a'.repeat(40),native_artifact_sha256:'b'.repeat(64),config_sha256:'c'.repeat(64),adapter_version:'anygrok-sub2api-v0.5',schema_version:'native-http-v1'};
    const policy:NativeKeyPolicy={writeIdentity:{...CONFIG_NAMESPACE,credentialVersionRef:'fixture-delegation-v1',contractDigest:contract,approvedAt:clock},evidenceRef:randomUUID(),groups:{official:'101',market:'201'},accessProfiles:{[profile]:{group:'official'}},keyFields:['expiry','ip_allowlist']};
    const restrictions:DomainRecord={access_profile_id:profile,expires_at:null,budget:null,ip_allowlist:[]};
    f.state.consumers[consumerId]={consumer_id:consumerId,user_id:actor.userId,status:'ready',simulation:false,barrier:false,native_user_id:'12',environment:CONFIG_ENV,native_instance:binding.instance,native_epoch:binding.epoch,native_namespace:{...CONFIG_NAMESPACE,contract_digest:contract},official_only:false};
    f.state.keys[keyId]={key_ref_id:keyId,user_id:actor.userId,consumer_id:consumerId,state:'active',revision:'1',native_id:'88',native_name:'old',native_group_ref:'101',native_environment:CONFIG_ENV,native_instance:binding.instance,native_epoch:binding.epoch,policy:restrictions,simulation:false};
    f.state.authenticators[authenticator]={credential_id:authenticator,user_id:actor.userId,audience:'app',status:'active',revoked_at:null,simulation:false};
    // Separate verified originals, not a later read of the mutable aggregate evidence records.
    const registry=new Map<string,DomainRecord>();
    function sourceRecord(proof:TrustedNormalizedEvidence):DomainRecord {
        const receipt:DomainRecord={kind:proof.kind,subject_id:proof.subjectId,target_digest:proof.targetDigest!,payload:structuredClone(proof.payload),payload_digest:proof.payloadDigest,environment:proof.environment,instance:proof.instance!,epoch:proof.epoch!,issued_at:proof.issuedAt,expires_at:proof.expiresAt,source_ref:proof.sourceRef,simulation:false};
        return {evidence_id:proof.id,...receipt,status:'verified',verification_method:proof.method,issuer_id:proof.issuer,verified_by:proof.issuer,verified_at:proof.issuedAt,revoked_at:null,receipt_digest:normalizedDigest(receipt),source_raw_digest:proof.rawDigest!};
    }
    const snapshot:DomainRecord={write_identity:policy.writeIdentity as unknown as DomainRecord,groups:policy.groups,access_profiles:policy.accessProfiles,key_fields:[...policy.keyFields!]};
    const evidenceId=f.evidence('native_key_policy',binding.instance,normalizedDigest(snapshot),snapshot,{method:'native_http_verifier'});
    Object.assign(policy,{evidenceRef:evidenceId});registry.set(evidenceId,sourceRecord(f.originalReceipts.get(evidenceId)!));
    function pin(policyRow:DomainRecord) {
        const {approval_id:_,...payload}=policyRow;
        Object.assign(session(),{policyVersion:policyRow.version,keyVersion:rec(policyRow.session).key_version,policyDigest:commandDigest('identityPolicy',{params:{},body:payload})});
    }
    async function activateIdentity(idle=120000,version='session-state-v2') {
        const row=rec({...structuredClone(f.policy),version,session:{...f.policy.session,idle_ttl_ms:idle}});
        const {approval_id:_,...payload}=row,target=commandDigest('identityPolicy',{params:{},body:payload});
        const ev=f.evidence('identity_policy',version,target,{policy_version:version});
        row.approval_id=await f.approve('activateIdentityPolicy',version,target,[ev]);
        const id=await f.draft('identity_policy',row),review=await f.review(id);await f.activate(id);
        // Session pinning is fixture setup AFTER genuine activation, never an active-flag substitute.
        for(const s of Object.values(f.state.sessions))Object.assign(s,{policyVersion:version,keyVersion:rec(row.session).key_version,policyDigest:target});
        f.config.identityPolicy=structuredClone(row) as unknown as typeof f.policy;
        return {id,row,review};
    }
    function request():NativeKeyClaimInput {
        const grant=randomUUID(),input:EngineInput={params:{id:keyId},query:{},body:{name:'updated',enabled:true},headers:{'idempotency-key':randomUUID(),'if-match':'"'+f.state.keys[keyId]!.revision+'"','x-step-up-id':grant}};
        f.state.stepUps[grant]={ceremony_id:grant,user_id:actor.userId,session_id:actor.sessionId!,audience:'app',credential_id:authenticator,action:'updateKey',target_id:keyId,intent_digest:commandDigest('updateKey',input),challenge_hash:normalizedDigest('fixture-native-key-challenge/'+grant),verified_at:clock,expires_at:CONFIG_EXPIRY,verified:true,consumed_at:null,revoked_at:null,simulation:false,policy_version:'fixture-native-key-v1'};
        return {...policy,operationId:'updateKey',input,operationUuid:randomUUID(),keyRefUuid:keyId};
    }
    const deps={now:()=>clock,environment:CONFIG_ENV};
    function claim() {const req=request();return {request:req,result:claimNativeKeyOperation(f.state,deps,actor,req)};}
    const store:PlatformStore={read:async()=>structuredClone(f.state),transaction:async<T>(run:(state:PlatformState)=>T|Promise<T>)=>{const draft=structuredClone(f.state),result=await run(draft);Object.assign(f.state,draft);return structuredClone(result);},close:async()=>{}};
    const nativeCalls:string[]=[],fetcher=vi.fn(async(url:unknown,init?:RequestInit)=>{const u=new URL(String(url));nativeCalls.push((init?.method??'GET')+':'+u.pathname);
        if(u.pathname==='/api/v1/auth/login')return new Response(JSON.stringify({code:0,data:{access_token:'SYNTHETIC_ONLY_NOT_VALID_POLICY_LOGIN',user:{id:12,role:'user'}}}));
        if(u.pathname==='/api/v1/keys'&&(!init?.method||init.method==='GET'))return new Response(rawPage());
        throw Error('UNEXPECTED_NATIVE_WRITE');
    });
    const client=new NativeSub2ApiClient({profile:'source-verifier',baseURL:'https://session-policy.invalid',dispatchStore:new MemorySingleDispatchStore(),writeSafety:{enabled:true,observe_only:false,verified:'passed',evidenceRef:'synthetic-fixture-login'}},fetcher);
    let nativeSession='';
    async function login() {nativeSession=(await client.loginUser({alias:'fixture@accounts.anygrok.invalid',password:'SYNTHETIC_ONLY_NOT_VALID_POLICY_PASSWORD',userId:'12'},{operationId:randomUUID(),idempotencyKey:randomUUID(),actor:'user:12'})).data!.sessionRef;nativeCalls.length=0;fetcher.mockClear();}
    function rawPage() {return JSON.stringify({code:0,data:{items:[{id:88,user_id:12,name:'updated',group_id:101,status:'active',key:'sk_synthetic_invalid_11111111111111111111111111111111',expires_at:null,ip_whitelist:[]}],page:1,page_size:100,pages:1,total:1}});}
    function readback(opid:string):EvidenceInput {const op=f.state.operations[opid]!,source='native-response-sha256:'+createHash('sha256').update(rawPage()).digest('hex');
        return {kind:'native_key_readback',subject_id:opid,target_digest:String(op.intent_digest),payload:{operation_id:opid,consumer_id:consumerId,native_user_id:'12',native_key_id:'88',group_id:'101',name:'updated',prefix:'sk_synt…',status:'active',expires_at:null,ip_allowlist:[],command_digest:'sha256:'+op.fixed_plan_digest,dispatch_id:opid,observed_at:clock,coverage:'complete',source_pages:[{page:1,pages:1,total:1,response_digest:'sha256:'+source.slice('native-response-sha256:'.length)}]},environment:CONFIG_ENV,instance:binding.instance,epoch:binding.epoch,issued_at:clock,expires_at:new Date(Date.parse(clock)+300000).toISOString(),source_ref:source};}
    const lookup=vi.fn(async(id:string)=>structuredClone(registry.get(id)));
    async function source(opid:string,onRead?:()=>void|Promise<void>,clockAfter?:string) {
        if(!nativeSession)await login();const input=readback(opid);
        const listKeys=client.listKeys.bind(client);const wrapped={listKeys:async(...args:Parameters<typeof client.listKeys>)=>{const result=await listKeys(...args);await onRead?.();if(clockAfter)clock=clockAfter;return result;}} as NativeSub2ApiClient;
        return verifyNativeKeySource(input,{kind:'native_http_readback',operationId:opid,dispatchId:opid,commandDigest:input.target_digest,sourceRef:input.source_ref,observedAt:input.issued_at,rawFacts:{},sourceEvidenceIds:[]},f.state,{binding,client:wrapped,resolveUserSession:async()=>nativeSession,lookupEvidence:lookup,readState:store.read,now:()=>clock});
    }
    function coordinator(expected?:number) {return new NativeKeyCoordinator({store,client,policy,evidence:{binding,supportsCreate:false,preflight:async()=>{},attest:async()=>{throw Error('NO_FAKE_ATTESTATION');}},resolveUserSession:async()=>nativeSession||'session_'+'a'.repeat(32),now:()=>clock,...(expected===undefined?{}:{sessionIdleTtlMs:expected})});}
    return {...f,actor,session,sessionIndex,consumerId,keyId,profile,policy:policy,identityPolicy:f.policy,registry,binding,deps,store,request,claim,pin,activateIdentity,readback,source,coordinator,client,login,nativeCalls,fetcher,lookup,now:()=>clock,setClock:(at:string)=>{clock=at;}};
}
