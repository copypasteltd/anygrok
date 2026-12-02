/** Synthetic test fixtures only. Never used by main or exported from a production package. */
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { decideApproval, registerEvidence, requestApproval, requestConsumerProvisioning, type Actor, type DomainRecord, type PlatformState } from '@anygrok/domain';
import { verifyRawEvidenceReceipt, type PlatformStore, type TrustedNormalizedEvidence } from '@anygrok/db';
import { provisioningProducerFixture } from '../../../../packages/db/tests/fixtures/provisioning-producer.js';
import { canonicalNativeJSON, nativeConfigDigest, type RuntimeBinding } from '@anygrok/sub2api-adapter';
export const FIXTURE_TIME='2026-12-02T00:00:00.000Z';
export class SyntheticNativeStore implements PlatformStore {
    state:PlatformState;inside=false;#tail:Promise<unknown>=Promise.resolve();
    constructor(seed:PlatformState){this.state=structuredClone(seed);}
    async read(){await this.#tail;return structuredClone(this.state);}
    transaction<T>(fn:(s:PlatformState)=>T|Promise<T>):Promise<T>{const run=this.#tail.then(async()=>{const next=structuredClone(this.state);this.inside=true;try{const result=await fn(next);this.state=structuredClone(next);return structuredClone(result);}finally{this.inside=false;}});this.#tail=run.catch(()=>{});return run;}
    async close(){await this.#tail;}
}
export const FIXTURE_PROVISION_CREDENTIAL='10000000-0000-4000-8000-000000000005';
const fixtureDigest=(value:unknown)=>'sha256:'+nativeConfigDigest(value);
/** Reuse the complete approved monetary foundation, but create this worker's own approved native identity.
 * Original signed sources live in a separate registry, never inferred from aggregate evidenceRecords.
 * The global foundation's namespaces, financial policies and original proofs remain unchanged. */
export function provisionSeed(){
    const foundation=provisioningProducerFixture(),s=foundation.state,environment='synthetic',instance='fixture',epoch='1';
    const expires='2026-12-03T00:00:00.000Z',uid=randomUUID(),policyId=randomUUID(),currencyPolicyId=randomUUID();
    const deps={now:()=>FIXTURE_TIME,id:randomUUID,demo:false,environment};
    const namespace:DomainRecord={environment,instance,epoch,created_at:FIXTURE_TIME,contract_digest:'sha256:'+'b'.repeat(64)};
    const identity:DomainRecord={actor_scope_ref:'native-provision:'+instance,credential_version_ref:FIXTURE_PROVISION_CREDENTIAL,contract_digest:namespace.contract_digest!};
    const rows=new Map<string,TrustedNormalizedEvidence>(foundation.rows),keys=generateKeyPairSync('ed25519');
    const {consumerId:_consumer,...user}=s.users[foundation.ids.user]!;
    s.users[uid]={...user,id:uid,userId:uid,subject:'worker-synthetic/'+uid,consumerId:null,createdAt:FIXTURE_TIME};
    const personnel=(sourceId:string):Actor=>{
        const id=randomUUID(),source=s.users[sourceId]!;
        s.users[id]={...source,id,userId:id,subject:'worker-policy-review/'+id,createdAt:FIXTURE_TIME};
        return {userId:id,audience:'ops',roles:[...source.roles]};
    };
    const preparer=personnel(foundation.ids.preparer),reviewer=personnel(foundation.ids.reviewer);
    function original(kind:string,subjectId:string,targetDigest:string,payload:DomainRecord,method:TrustedNormalizedEvidence['method']='native_http_verifier'){
        const eventId=randomUUID(),sourceRef='worker-synthetic-original/'+eventId;
        const raw=Buffer.from(canonicalNativeJSON({schema_version:'anygrok.evidence-receipt.v1',event_id:eventId,key_id:'worker-policy-source',
            kind,subject_id:subjectId,target_digest:targetDigest,payload,environment,instance,epoch,issued_at:FIXTURE_TIME,expires_at:expires,source_ref:sourceRef}));
        const signature=sign(null,raw,keys.privateKey).toString('base64url');
        const e=verifyRawEvidenceReceipt(raw,signature,environment,[{keyId:'worker-policy-source',issuer:'synthetic-worker-policy-source',
            environment,publicKey:keys.publicKey,method,allowedKinds:[kind],validUntil:expires}],FIXTURE_TIME);
        const expected={kind,subject_id:subjectId,target_digest:targetDigest,payload,payload_digest:e.payloadDigest,environment,instance,epoch,
            issued_at:FIXTURE_TIME,expires_at:expires,source_ref:sourceRef,simulation:false};
        registerEvidence(s,{evidence_id:e.id,kind,subject_id:subjectId,target_digest:targetDigest,payload,environment,instance,epoch,
            issued_at:FIXTURE_TIME,expires_at:expires,source_ref:sourceRef,simulation:false},deps,
            {authorityId:e.issuer,method,environment,instance,epoch,allowedKinds:[kind],verify:receipt=>canonicalNativeJSON(receipt)===canonicalNativeJSON(expected)});
        s.evidenceRecords[e.id]!.source_raw_digest=e.rawDigest!;rows.set(e.id,structuredClone(e));return e.id;
    }
    function approve(id:string,action:string,payload:DomainRecord){
        const approvalId=randomUUID(),target=fixtureDigest(payload);
        requestApproval(s,preparer,{action,subject_id:id,target_digest:target,target_revision:'1',target_type:'config',expires_at:expires,evidence_refs:[]},
            {...deps,id:()=>approvalId});
        decideApproval(s,reviewer,approvalId,{decision:'approve',expected_digest:target,reason_code:'SYNTHETIC_INDEPENDENT_REVIEW',permission:'config:approve'},deps);
        s.approvals[approvalId]!.evidence_refs=[original('policy_approval',id,target,{policy_id:id,approval_id:approvalId,policy_version:'1',
            target_digest:target,requested_by:preparer.userId,reviewers:[reviewer.userId],approved_at:FIXTURE_TIME},'human_attestation')];
        return approvalId;
    }
    // Clone the already-complete monetary payload; never invent a minimal monetary/scale config.
    const currency=foundation.state.financialPolicies[foundation.ids.currencyPolicy]!,currencyPayload:DomainRecord={
        ...structuredClone(currency.payload as DomainRecord),native_contract_digest:namespace.contract_digest!};
    const currencyApproval=approve(currencyPolicyId,'financial_policy',currencyPayload);
    s.financialPolicies[currencyPolicyId]={...structuredClone(currency),policy_id:currencyPolicyId,payload:currencyPayload,payload_digest:fixtureDigest(currencyPayload),
        approval_ids:[currencyApproval],created_by:preparer.userId,effective_at:FIXTURE_TIME,approved_at:FIXTURE_TIME,created_at:FIXTURE_TIME,expires_at:expires};
    const payload:DomainRecord={native_namespace:namespace,provisioning_identity:identity,groups:{official:'101',market:'201',quarantine:'301'},
        access_profiles:{[foundation.ids.officialProfile]:{group:'official'},[foundation.ids.marketProfile]:{group:'market'}}};
    const approvalId=approve(policyId,'activateConfig',payload),target=fixtureDigest(payload);
    const groups=original('standard_groups',policyId,target,{groups:payload.groups!,restrict_public_groups:true,no_ungrouped_keys:true});
    const delegation=original('native_user_delegation',policyId,target,{provisioning_identity:identity,role:'user',initial_balance:'0',native_namespace:namespace});
    s.configs[policyId]={config_id:policyId,kind:'integration_policy',state:'active',version:'1',revision:'1',payload,payload_digest:target,approval_ids:[approvalId],
        evidence_refs:[groups,delegation],created_by:preparer.userId,environment,effective_at:FIXTURE_TIME,approved_at:FIXTURE_TIME,created_at:FIXTURE_TIME,
        expires_at:expires,simulation:false,revoked_at:null};
    const consumer=requestConsumerProvisioning(s,uid,{currencyPolicyId,accessProfileId:foundation.ids.officialProfile},deps);
    return {s,uid,cid:String(consumer.consumer_id),opid:String(consumer.operation_id),deps,namespace,identity,policyId,currencyPolicyId,rows,
        lookupEvidence:async(id:string)=>{const source=rows.get(id);return source?structuredClone(source):undefined;}};
}
export async function signedPolicy(profile:RuntimeBinding['profile']='provision'){
    const dir=await mkdtemp(path.join(tmpdir(),'anygrok-native-synthetic-')),file=path.join(dir,'policy.json'),manifestFile=path.join(dir,'manifest.json');
    const policy={schema_version:'anygrok.native-runtime.v2',profile,base_url:'https://native.fixture.invalid',environment:'synthetic',instance:'fixture',epoch:profile==='provision'?'1':'epoch-1',...(profile==='provision'?{credential_version_ref:FIXTURE_PROVISION_CREDENTIAL}:{}),native_commit:'a'.repeat(40),native_artifact_sha256:'b'.repeat(64),manifest_path:manifestFile,groups:{official:'101',market:'201',quarantine:'301'},access_profiles:{},allow_private_http:false};
    const {manifest_path,...bound}=policy;const binding:RuntimeBinding={environment:policy.environment,instance:policy.instance,epoch:policy.epoch,native_commit:policy.native_commit,native_artifact_sha256:policy.native_artifact_sha256,config_sha256:nativeConfigDigest(bound),adapter_version:'anygrok-sub2api-v0.5',schema_version:'native-http-v1',profile};
    const {privateKey,publicKey}=generateKeyPairSync('ed25519');const scope=profile==='bff'||profile==='read'?'native.read':profile==='provision'?'native.provision':profile==='credit'?'native.credit':'native.supply';
    const payload={schema_version:'anygrok.capabilities.v1',binding,issued_at:'2026-12-01T00:00:00.000Z',expires_at:'2026-12-03T00:00:00.000Z',approval_id:'synthetic-fixture-not-external-approval',signer_id:'fixture-only',executions:[...([scope,...(profile==='provision'?['native.read']:[])]).map(scope=>({scope,environment:'synthetic',result:'passed',evidence_sha256:'c'.repeat(64),executed_at:'2026-12-01T00:00:00.000Z'}))]};
    const manifest={...payload,signature:sign(null,Buffer.from(canonicalNativeJSON(payload)),privateKey).toString('base64')};await writeFile(file,JSON.stringify(policy));await writeFile(manifestFile,JSON.stringify(manifest));
    const pub=publicKey.export({type:'spki',format:'pem'}).toString();const env={ANYGROK_MODE:'native',NATIVE_WORKER_PROFILE:profile,['NATIVE_'+profile.toUpperCase()+'_CONFIG']:file,['NATIVE_'+profile.toUpperCase()+'_KEY']:'synthetic-fixture-key-not-real',NATIVE_CAPABILITY_PUBLIC_KEYS:JSON.stringify({'fixture-only':pub}),ANYGROK_ALLOW_SYNTHETIC_TESTS:'true',NODE_ENV:'test'};
    return {dir,file,manifestFile,policy,binding,manifest,pub,env,cleanup:()=>rm(dir,{recursive:true,force:true})};
}
