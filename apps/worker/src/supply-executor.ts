import { nativeSupplyRefreshObservation,applySupplyJobOutcome, claimSupplyJob, supplyProofPayload, assertEvidenceRecords, registerEvidence, type SupplyJobClaim, type SupplyJobProof, type SupplyProofFacts, type DomainRecord, type EngineDependencies } from '@anygrok/domain';
import type { PlatformStore } from '@anygrok/db';
import { nativeConfigDigest, canonicalNativeJSON, openNativeSecret, type NativeSub2ApiClient, type RuntimeBinding, type RemoteOutcome, type AccountObservation } from '@anygrok/sub2api-adapter';
import type { NativeSecretStore } from './native-runner.js';
import {assertNativeEvidencePersistence,prepareNativeEvidence,type NativeEvidencePersistence,type NativeEvidenceObservation} from './native-evidence.js';
import {withNativeNormalizedProposal} from './native-normalized-context.js';
const str=(v:unknown)=>typeof v==='string'?v:'';
const obj=(v:unknown):DomainRecord=>v&&typeof v==='object'&&!Array.isArray(v)?v as DomainRecord:{};
const hash=(v:unknown)=>'sha256:'+nativeConfigDigest(v);
interface Options {store:PlatformStore;client:NativeSub2ApiClient;secrets:NativeSecretStore;binding:RuntimeBinding;actor:string;now:()=>string;id:()=>string;callbackPrivateKey?:string;resolveUserSession?:(consumerId:string,nativeUserId:string)=>Promise<string|undefined>;evidenceRequired?:boolean;evidencePersistence?:NativeEvidencePersistence;supplyObservation?:{maxSnapshotAgeMs:number};}
/** Stage-level single dispatch. A stage's missing receipt can only be resolved with exact reads, never by replaying exchange/create. */
export class NativeSupplyExecutor {
    #o:Options;#busy=false;#sessions=new Map<string,string>();#observations=new Map<string,NativeEvidenceObservation>();
    constructor(options:Options){this.#o=options;}
    #deps():EngineDependencies{return {now:this.#o.now,id:this.#o.id,demo:false,environment:this.#o.binding.environment};}
    async runOnce():Promise<void>{if(this.#busy)return;this.#busy=true;try{
        const snapshot=await this.#o.store.read();
        for(const operation of Object.values(snapshot.operations).filter(o=>o.supply_stage&&!['succeeded','definitively_not_applied'].includes(str(o.status))).slice(0,10)){
            try{await this.#evidencePreflight(this.#requiredEvidenceKinds(str(operation.supply_stage)));}catch{continue;}
            let claim:SupplyJobClaim|null=null;try{claim=await withNativeNormalizedProposal({kind:'supply_claim',operationId:str(operation.operation_id),now:this.#o.now,id:this.#o.id},captured=>this.#o.store.transaction(s=>claimSupplyJob(s,{...this.#deps(),...captured},str(operation.operation_id))));}catch{continue;}if(!claim)continue;
            const c=claim.command,b=this.#o.binding;if(c.namespace.environment!==b.environment||c.namespace.instanceId!==b.instance||c.namespace.instanceEpoch!==b.epoch){await this.#hold(claim,'NATIVE_NAMESPACE_MISMATCH');continue;}
            try{await this.#execute(claim);}catch{await this.#hold(claim,'SUPPLY_STAGE_UNCONFIRMED');}
        }
    }finally{this.#busy=false;}}
    async #hold(claim:SupplyJobClaim,reason:string,unsupported=false){const c=claim.command,o=this.#o;await withNativeNormalizedProposal({kind:'supply_hold',operationId:c.operationId,body:{mode:claim.mode,send_fence:c.sendFence,lease_token:c.leaseToken,command_digest:c.commandDigest,reason_code:reason,outcome_kind:unsupported?'unsupported':'unknown'},now:o.now,id:o.id},captured=>o.store.transaction(s=>applySupplyJobOutcome(s,{...this.#deps(),...captured},claim,{kind:unsupported?'unsupported':'unknown',reason})));}
    async executeClaim(claim:SupplyJobClaim):Promise<void>{return this.#execute(claim);}
    #requiredEvidenceKinds(stage:string):string[]{return [...(stage==='supply_refresh'?['capacity_observation']:[]),'native_'+stage,...(['supply_consumer_inventory','supply_legacy_key_migrate','supply_isolation_readback'].includes(stage)?['supply_consumer_keys_page']:[]),...(stage==='supply_abort_credentials'?['supply_abort_destruction']:[])];}
    async #evidencePreflight(kinds?:readonly string[]):Promise<void>{const o=this.#o;await assertNativeEvidencePersistence(o.evidencePersistence,{profile:'supply',environment:o.binding.environment,instance:o.binding.instance,epoch:o.binding.epoch,kinds:kinds??['native_supply_auth_url','native_supply_exchange','native_supply_create','native_supply_stop','native_supply_policy_apply','native_supply_enable','native_supply_consumer_stop','native_supply_consumer_inventory','native_supply_consumer_groups','native_supply_legacy_key_migrate','native_supply_isolation_readback','supply_consumer_keys_page','native_supply_abort_resolve','native_supply_abort_stop','native_supply_abort_credentials','supply_abort_destruction']},o.evidenceRequired===true,o.now());}
    async #execute(claim:SupplyJobClaim):Promise<void>{
        await this.#evidencePreflight(this.#requiredEvidenceKinds(claim.command.stage));
        const currentOp=(await this.#o.store.read()).operations[claim.command.operationId];if(!currentOp||currentOp.stage_lease_token!==claim.command.leaseToken||currentOp.stage_fence!==claim.command.sendFence||hash(currentOp.stage_command)!==hash(claim.command)||claim.command.namespace.environment!==this.#o.binding.environment||claim.command.namespace.instanceId!==this.#o.binding.instance||claim.command.namespace.instanceEpoch!==this.#o.binding.epoch)throw new Error('Untrusted or stale supply claim');
        if(['supply_consumer_stop','supply_consumer_inventory','supply_consumer_groups','supply_legacy_key_migrate','supply_isolation_readback'].includes(claim.command.stage))return this.#isolation(claim);
        if(['supply_abort_resolve','supply_abort_stop','supply_abort_credentials'].includes(claim.command.stage))return this.#abort(claim);
        if(claim.command.stage==='supply_refresh')return this.#refresh(claim);
        const {command:c}=claim,o=this.#o,op={operationId:c.dispatchId,idempotencyKey:'supply:'+c.dispatchId,actor:o.actor};
        const current=await o.store.read(),saved=current.idempotency['native-supply-result/'+c.dispatchId];
        const savedMatches=saved?.operation_id===c.operationId&&saved?.dispatch_id===c.dispatchId&&saved?.command_digest===c.commandDigest;
        let result:RemoteOutcome<unknown>|undefined=savedMatches?obj(saved.outcome) as unknown as RemoteOutcome<unknown>:undefined;
        const p=c.payload;const originalAccount=c.nativeAccountId||str(p.native_account_id);
        if(!result&&claim.mode==='dispatch'){
            switch(c.stage){
                case 'supply_auth_url':result=await o.client.generateGrokAuthUrl(op);break;
                case 'supply_exchange':{
                    const callbackRow=current.serviceInbox[str(p.code_handle_ref)];
                    const secret=callbackRow?.kind==='supply_callback_secret'&&o.callbackPrivateKey&&str(callbackRow.expires_at)>o.now()&&callbackRow.status==='ready'?openNativeSecret(str(callbackRow.ciphertext),str(p.code_handle_ref),o.callbackPrivateKey):await o.secrets.get(str(p.code_handle_ref));if(!secret){await this.#hold(claim,'CALLBACK_SECRET_EXPIRED');return;}
                    const input=obj(JSON.parse(secret));if(hash(secret)!==p.handle_digest||input.authorization_id!==c.authorizationId||input.user_id!==c.userId||input.native_session_ref!==p.native_session_ref||str(input.expires_at)<=o.now()){await this.#hold(claim,'CALLBACK_SECRET_SCOPE_MISMATCH');return;}
                    result=await o.client.exchangeGrokCode({sessionId:str(p.native_session_ref),code:str(input.code),state:str(input.state)},op);
                    await o.secrets.delete(str(p.code_handle_ref));await o.store.transaction(s=>{const callback=s.serviceInbox[str(p.code_handle_ref)];if(callback){callback.status='consumed';delete callback.ciphertext;callback.consumed_at=o.now();}});
                    const handle=obj(result.data);if(handle.credentialRef){const value=o.client.takeGrokCredential(str(handle.credentialRef));if(value){await o.secrets.put(str(handle.credentialRef),value,{expiresAt:str(handle.expiresAt)});handle.credentialDigest=hash(value);result={...result,data:handle};}}
                    break;
                }
                case 'supply_create':{
                    const ref=str(p.credential_handle_ref),secret=await o.secrets.get(ref);if(!secret||hash(secret)!==p.credential_handle_digest){await this.#hold(claim,'CREDENTIAL_HANDLE_UNAVAILABLE');return;}
                    o.client.restoreGrokCredential(ref,secret);result=await o.client.createQuarantinedAccount({name:str(p.binding_marker),credentialRef:ref},op);break;
                }
                case 'supply_stop':result=await o.client.setSchedulable(originalAccount,false,op);break;
                case 'supply_enable':result=await o.client.setSchedulable(originalAccount,true,op);break;
                case 'supply_policy_apply':{
                    const policy=obj(p.policy);if(!Array.isArray(p.group_ids)||!p.group_ids.every(v=>typeof v==='string')){await this.#hold(claim,'POLICY_GROUPS_UNAVAILABLE');return;}result=await o.client.configureAccount(originalAccount,{groupIds:p.group_ids as string[],concurrencyLimit:Number(policy.concurrency_limit)},op);break;
                }
                case 'supply_credentials_destroy':case 'supply_upstream_revoke':await this.#hold(claim,'UPSTREAM_GRANT_REVOCATION_UNSUPPORTED',true);return;
            }
            if(result)await o.store.transaction(s=>{const currentOp=s.operations[c.operationId];if(currentOp?.stage_lease_token!==c.leaseToken)return;s.idempotency['native-supply-result/'+c.dispatchId]={namespace:'native-supply-stage',operation_id:c.operationId,dispatch_id:c.dispatchId,command_digest:c.commandDigest,outcome:result as unknown as DomainRecord,permanent:true,created_at:o.now()};});
        }
        let facts:SupplyProofFacts|undefined;let source=result?.evidenceRef;
        if(c.stage==='supply_auth_url'&&result?.data){this.#observe(claim,'native_http_response',source??'',obj(result.data));const value=obj(result.data),callback=obj(p.callback);const url=new URL(str(value.authUrl));
            if(url.searchParams.get('state')!==value.state||url.origin!==callback.authorization_origin||url.searchParams.get('client_id')!==callback.client_id||url.searchParams.get('redirect_uri')!==callback.redirect_uri||url.searchParams.get('scope')!==callback.scope){await this.#hold(claim,'AUTHORIZATION_URL_NOT_ALLOWED');return;}
            facts={stage:c.stage,userId:c.userId,authorizationId:c.authorizationId!,callbackConfigId:str(p.callback_config_id),nativeSessionRef:str(value.sessionId),stateDigest:hash(value.state),authorizationUrl:str(value.authUrl),expiresAt:str(current.supplyAuthorizations[c.authorizationId!]?.expires_at)};
        } else if(c.stage==='supply_exchange'&&result?.data){this.#observe(claim,'native_http_response',source??'',obj(result.data));const value=obj(result.data);
            // Native token hints/decoded claims do not establish upstream entitlement. Require independently registered authority.
            const evidence=Object.values(current.evidenceRecords).filter(r=>r.kind==='supply_entitlement'&&r.subject_id===c.authorizationId&&r.target_digest===c.commandDigest&&r.status==='verified'&&str(r.expires_at)>o.now());
            if(evidence.length!==1){await this.#hold(claim,'INDEPENDENT_ENTITLEMENT_EVIDENCE_REQUIRED');return;}
            assertEvidenceRecords(current,{ids:[str(evidence[0]!.evidence_id)],kind:'supply_entitlement',subjectId:c.authorizationId!,targetDigest:c.commandDigest,environment:c.namespace.environment,instance:c.namespace.instanceId,epoch:c.namespace.instanceEpoch,now:o.now(),methods:['provider_signature','independent_reconciliation']});
            const approved=obj(evidence[0]!.payload),subject=obj(approved.economic_subject);
            if(approved.authorization_status!=='valid'||approved.entitlement_status!=='eligible'||!str(subject.subject)||!str(subject.issuer)||!str(subject.team)||!str(subject.product)){await this.#hold(claim,'ENTITLEMENT_PROOF_SCOPE_MISMATCH');return;}
            facts={stage:c.stage,userId:c.userId,authorizationId:c.authorizationId!,nativeSessionRef:str(p.native_session_ref),credentialHandleRef:str(value.credentialRef),credentialHandleDigest:str(value.credentialDigest),credentialExpiresAt:str(value.expiresAt),economicSubject:{issuer:str(subject.issuer),subject:str(subject.subject),team:str(subject.team),product:str(subject.product)},authorizationStatus:'valid',entitlementStatus:'eligible',entitlementEvidenceIds:[str(evidence[0]!.evidence_id)]};
        } else if(['supply_create','supply_stop','supply_enable','supply_policy_apply'].includes(c.stage)){
            let originalCreateProvenance=c.stage!=='supply_create'||result?.effectState==='confirmed'&&(!saved||savedMatches);
            let nativeId=originalAccount||(originalCreateProvenance?str(obj(result?.data).id):'');
            if(!nativeId&&c.stage==='supply_create'&&claim.mode==='resolve'){
                const candidates:AccountObservation[]=[];let complete=false;for(let page=1;page<=20;page++){const r=await o.client.listAccounts({page,pageSize:100});if(!r.data||r.data.page!==String(page))break;candidates.push(...r.data.items.filter(a=>a.name===p.binding_marker));if(BigInt(r.data.page)>=BigInt(r.data.pages)){complete=true;break;}}if(complete&&candidates.length===1){const candidate=candidates[0]!;const mappings=Object.values(current.evidenceRecords).filter(e=>e.kind==='supply_account_mapping'&&e.subject_id===c.operationId&&e.target_digest===c.commandDigest);if(mappings.length===1){assertEvidenceRecords(current,{ids:[str(mappings[0]!.evidence_id)],kind:'supply_account_mapping',subjectId:c.operationId,targetDigest:c.commandDigest,environment:c.namespace.environment,instance:c.namespace.instanceId,epoch:c.namespace.instanceEpoch,now:o.now(),methods:['independent_reconciliation','provider_signature']});const fact=obj(mappings[0]!.payload);if(fact.native_account_id===candidate.id&&fact.dispatch_id===c.dispatchId&&fact.user_id===c.userId&&fact.credential_handle_digest===p.credential_handle_digest&&fact.economic_subject_digest===p.economic_subject_digest){nativeId=candidate.id;originalCreateProvenance=true;}}}
            }
            if(!nativeId){await this.#hold(claim,'ORIGINAL_NATIVE_ACCOUNT_UNRESOLVED');return;}
            const read=await o.client.readAccount(nativeId);source=read.evidenceRef;const value=read.data;if(!value||!source||value.platform!=='grok'||value.type!=='oauth'||!['active','inactive'].includes(value.status)){await this.#hold(claim,'NATIVE_ACCOUNT_READBACK_UNCONFIRMED');return;}
            this.#observe(claim,'native_http_readback',source,{account:structuredClone(value) as unknown as DomainRecord,original_response:obj(result?.data),original_response_ref:result?.evidenceRef??null});
            if(c.stage==='supply_create'){
                if(!originalCreateProvenance){await this.#hold(claim,'ORIGINAL_CREATE_PROVENANCE_REQUIRED');return;}
                if(value.name!==p.binding_marker){await this.#hold(claim,'BINDING_MARKER_MISMATCH');return;}
                facts={stage:c.stage,userId:c.userId,nativeAccountId:value.id,groupIds:value.groupIds,bindingMarker:value.name,economicSubjectDigest:str(p.economic_subject_digest)};
            }else if(c.stage==='supply_stop'){
                if(value.schedulable){await this.#hold(claim,'NATIVE_STOP_NOT_OBSERVED');return;}
                const drain=Object.values(current.evidenceRecords).filter(r=>r.kind==='supply_stop_drain'&&r.subject_id===c.resourceId&&r.target_digest===c.commandDigest).map(r=>str(r.evidence_id));
                facts={stage:c.stage,userId:c.userId,nativeAccountId:value.id,schedulable:false,groupIds:value.groupIds,...(drain.length?{stopEvidenceIds:drain}:{})};
            }else if(c.stage==='supply_enable'){
                if(!value.schedulable){await this.#hold(claim,'NATIVE_ENABLE_NOT_OBSERVED');return;}
                const propagation=Object.values(current.evidenceRecords).filter(r=>r.kind==='supply_activation_propagation'&&r.subject_id===c.resourceId&&r.target_digest===c.commandDigest).map(r=>str(r.evidence_id));
                facts={stage:c.stage,userId:c.userId,nativeAccountId:value.id,schedulable:true,groupIds:value.groupIds,policyDigest:str(p.policy_digest),activationEvidenceIds:propagation};
            }else{
                const desired=obj(p.policy);if(value.schedulable||value.concurrencyLimit!==desired.concurrency_limit){await this.#hold(claim,'NATIVE_POLICY_READBACK_UNCONFIRMED');return;}
                const enforcement=Object.values(current.evidenceRecords).filter(r=>r.kind==='supply_policy_enforcement'&&r.subject_id===c.resourceId&&r.target_digest===c.commandDigest).map(r=>str(r.evidence_id));facts={stage:'supply_policy_apply',userId:c.userId,nativeAccountId:value.id,schedulable:false,groupIds:value.groupIds,policyDigest:hash(desired),concurrencyLimit:value.concurrencyLimit!,enforcementEvidenceIds:enforcement};
            }
        }
        if(!facts||!source){await this.#hold(claim,'ORIGINAL_STAGE_RECEIPT_UNAVAILABLE');return;}
        await this.#applyFacts(claim,facts,source);
    }
    async #isolation(claim:SupplyJobClaim):Promise<void>{
        const c=claim.command,p=c.payload,o=this.#o,snapshot=await o.store.read(),consumer=snapshot.consumers[str(p.consumer_id)],owner=snapshot.users[str(p.consumer_user_id)];
        if(!consumer||!owner||owner.consumerId!==p.consumer_id||consumer.user_id!==p.consumer_user_id||consumer.native_user_id!==p.native_user_id||consumer.environment!==c.namespace.environment||consumer.native_instance!==c.namespace.instanceId||consumer.native_epoch!==c.namespace.instanceEpoch||consumer.barrier!==true){await this.#hold(claim,'ISOLATION_CONSUMER_MAPPING_CHANGED');return;}
        const sessionKey=[p.consumer_id,p.native_user_id,c.namespace.instanceId,c.namespace.instanceEpoch].join('/');let session=this.#sessions.get(sessionKey);
        if(!session&&o.resolveUserSession){session=await o.resolveUserSession(str(p.consumer_id),str(p.native_user_id));if(session)this.#sessions.set(sessionKey,session);}
        if(!session){await this.#hold(claim,'ISOLATION_USER_DELEGATION_UNAVAILABLE',true);return;}
        const write={operationId:c.dispatchId,idempotencyKey:'supply:'+c.dispatchId,actor:o.actor},scope={userId:c.userId,consumerUserId:str(p.consumer_user_id),consumerId:str(p.consumer_id),nativeUserId:str(p.native_user_id)};
        if(claim.mode==='dispatch'){
            if(c.stage==='supply_consumer_stop')await o.client.stopConsumer(scope.nativeUserId,write);
            if(c.stage==='supply_consumer_groups')await o.client.configureUserGroups({userId:scope.nativeUserId,groups:['official'],supplier:true},write);
            if(c.stage==='supply_legacy_key_migrate')await o.client.updateKey(session,str(p.native_key_id),{group:'official',status:'inactive',supplier:true},{...write,actor:'user:'+scope.nativeUserId});
        }
        const user=await o.client.getConsumer(scope.nativeUserId);if(!user.data||!user.evidenceRef||user.data.id!==scope.nativeUserId||user.data.status!=='inactive'){await this.#hold(claim,'ISOLATION_USER_INACTIVE_NOT_OBSERVED');return;}
        this.#observe(claim,'native_http_readback',user.evidenceRef,{consumer:structuredClone(user.data) as unknown as DomainRecord});
        if(c.stage==='supply_consumer_stop'){
            const ids=Object.values((await o.store.read()).evidenceRecords).filter(e=>e.kind==='supply_consumer_stop_drain'&&e.subject_id===scope.consumerId&&e.target_digest===c.commandDigest).map(e=>str(e.evidence_id));
            if(!ids.length){await this.#hold(claim,'ISOLATION_INDEPENDENT_DRAIN_REQUIRED');return;}
            await this.#applyFacts(claim,{...scope,stage:'supply_consumer_stop',userStatus:'inactive',drainEvidenceIds:ids},user.evidenceRef);return;
        }
        if(c.stage==='supply_consumer_groups'){
            if(!user.data.restrictPublicGroups||user.data.allowedGroups.length!==1||user.data.allowedGroups[0]!==p.official_group_id){await this.#hold(claim,'ISOLATION_GROUP_READBACK_UNCONFIRMED');return;}
            await this.#applyFacts(claim,{...scope,stage:'supply_consumer_groups',userStatus:'inactive',allowedGroupIds:user.data.allowedGroups,restrictPublicGroups:true},user.evidenceRef);return;
        }
        const keys:import('@anygrok/domain').SupplyLegacyKey[]=[],pages:{page:number;totalPages:number;totalItems:number;keyIds:string[];evidenceId:string}[]=[],refs:string[]=[];
        for(let page=1;page<=100;page++){
            const response=await o.client.listKeys(session,{page,pageSize:100}),data=response.data;if(!data||!response.evidenceRef||data.page!==String(page)||data.items.some(k=>k.userId!==scope.nativeUserId||!['active','inactive'].includes(k.status))||BigInt(data.total)>10000n||BigInt(data.pages)>100n||pages.length&&(pages[0]!.totalPages!==Number(data.pages)||pages[0]!.totalItems!==Number(data.total))){await this.#hold(claim,'ISOLATION_KEY_INVENTORY_INCOMPLETE');return;}
            const ids=data.items.map(k=>k.id);keys.push(...data.items.map(k=>({nativeKeyId:k.id,groupId:k.groupId,state:k.status as 'active'|'inactive'})));refs.push(response.evidenceRef);
            const payload:DomainRecord={user_id:scope.consumerUserId,native_user_id:scope.nativeUserId,page,total_pages:Number(data.pages),total_items:Number(data.total),key_ids:ids};
            const evidenceId=await this.#registerFactsEvidence(claim,'supply_consumer_keys_page',scope.consumerId,payload,response.evidenceRef,{kind:'native_http_page',operationId:c.operationId,dispatchId:c.dispatchId,commandDigest:c.commandDigest,sourceRef:response.evidenceRef,observedAt:o.now(),rawFacts:{native_page:structuredClone(data) as unknown as DomainRecord,native_user_id:scope.nativeUserId},sourceEvidenceIds:[]});
            pages.push({page,totalPages:Number(data.pages),totalItems:Number(data.total),keyIds:ids,evidenceId});if(BigInt(data.page)>=BigInt(data.pages))break;
        }
        if(!pages.length||pages.length!==pages[0]!.totalPages||keys.length!==pages[0]!.totalItems||new Set(keys.map(k=>k.nativeKeyId)).size!==keys.length){await this.#hold(claim,'ISOLATION_KEY_PAGE_DRIFT');return;}
        this.#observe(claim,'native_http_readback','native-pages-sha256:'+nativeConfigDigest(refs),{consumer:structuredClone(user.data) as unknown as DomainRecord,keys:structuredClone(keys) as unknown as DomainRecord[],pages:structuredClone(pages) as unknown as DomainRecord[],source_refs:refs},pages.map(p=>p.evidenceId));
        if(c.stage==='supply_consumer_inventory'){await this.#applyFacts(claim,{...scope,stage:c.stage,keys,pages},'native-pages-sha256:'+nativeConfigDigest(refs));return;}
        if(c.stage==='supply_legacy_key_migrate'){
            const key=keys.find(k=>k.nativeKeyId===p.native_key_id);if(!key||key.groupId!==p.group_id||key.state!=='inactive'){await this.#hold(claim,'ISOLATION_KEY_MIGRATION_UNCONFIRMED');return;}
            await this.#applyFacts(claim,{...scope,stage:c.stage,nativeKeyId:key.nativeKeyId,groupId:key.groupId!,state:'inactive'},'native-pages-sha256:'+nativeConfigDigest(refs));return;
        }
        if(c.stage==='supply_isolation_readback'){
            const latest=await o.store.read(),ids=(kind:string)=>Object.values(latest.evidenceRecords).filter(e=>e.kind===kind&&e.subject_id===scope.consumerId&&e.target_digest===c.commandDigest).map(e=>str(e.evidence_id));
            const propagation=ids('supply_consumer_propagation'),enforcement=ids('supply_consumer_group_enforcement');
            if(!user.data.restrictPublicGroups||user.data.allowedGroups.length!==1||user.data.allowedGroups[0]!==p.official_group_id||keys.some(k=>k.groupId!==p.official_group_id||k.state!=='inactive')||!propagation.length||!enforcement.length){await this.#hold(claim,'ISOLATION_INDEPENDENT_PROPAGATION_REQUIRED');return;}
            await this.#applyFacts(claim,{...scope,stage:c.stage,userStatus:'inactive',allowedGroupIds:user.data.allowedGroups,restrictPublicGroups:true,keys,propagationEvidenceIds:propagation,enforcementEvidenceIds:enforcement},'native-pages-sha256:'+nativeConfigDigest(refs));return;
        }
    }
    async #abort(claim:SupplyJobClaim):Promise<void>{
        const c=claim.command,o=this.#o,p=c.payload,state=await o.store.read(),op=state.operations[c.operationId],intent=obj(op?.intent);
        if(c.stage==='supply_abort_resolve'){
            const rows=Object.values(state.evidenceRecords).filter(e=>e.kind==='supply_abort_resolution'&&e.subject_id===c.authorizationId&&e.target_digest===c.commandDigest);if(rows.length!==1){await this.#hold(claim,'ABORT_ORIGINAL_EXECUTION_PROOF_REQUIRED');return;}
            assertEvidenceRecords(state,{ids:[str(rows[0]!.evidence_id)],kind:'supply_abort_resolution',subjectId:c.authorizationId!,targetDigest:c.commandDigest,environment:c.namespace.environment,instance:c.namespace.instanceId,epoch:c.namespace.instanceEpoch,now:o.now(),methods:['provider_signature','independent_reconciliation']});
            const fact=obj(rows[0]!.payload);if(fact.user_id!==c.userId||fact.authorization_id!==c.authorizationId||fact.original_dispatch_id!==intent.original_dispatch_id||fact.original_command_digest!==intent.original_command_digest||fact.original_execution_closed!==true||!['account_found','no_account_created'].includes(str(fact.disposition))){await this.#hold(claim,'ABORT_ORIGINAL_SCOPE_MISMATCH');return;}
            this.#observe(claim,'independent_registry_reference',str(rows[0]!.source_ref),{registered_record:structuredClone(rows[0]!)},[str(rows[0]!.evidence_id)]);
            await this.#applyFacts(claim,{stage:c.stage,userId:c.userId,authorizationId:c.authorizationId!,originalDispatchId:typeof intent.original_dispatch_id==='string'?intent.original_dispatch_id:null,disposition:str(fact.disposition) as 'account_found'|'no_account_created',nativeAccountId:typeof fact.native_account_id==='string'?fact.native_account_id:null,credentialHandleRef:typeof fact.credential_handle_ref==='string'?fact.credential_handle_ref:null,resolutionEvidenceIds:[str(rows[0]!.evidence_id)]},str(rows[0]!.source_ref));return;
        }
        const account=c.nativeAccountId||str(p.native_account_id);
        if(c.stage==='supply_abort_stop'){
            if(claim.mode==='dispatch')await o.client.setSchedulable(account,false,{operationId:c.dispatchId,idempotencyKey:'supply:'+c.dispatchId,actor:o.actor});const read=await o.client.readAccount(account);
            if(!read.data||!read.evidenceRef||read.data.id!==account||read.data.schedulable||read.data.platform!=='grok'||read.data.type!=='oauth'){await this.#hold(claim,'ABORT_ACCOUNT_STOP_UNCONFIRMED');return;}
            this.#observe(claim,'native_http_readback',read.evidenceRef,{account:structuredClone(read.data) as unknown as DomainRecord});
            await this.#applyFacts(claim,{stage:c.stage,userId:c.userId,authorizationId:c.authorizationId!,nativeAccountId:read.data.id,schedulable:false,groupIds:read.data.groupIds},read.evidenceRef);return;
        }
        if(c.stage==='supply_abort_credentials'){
            const ref=str(p.credential_handle_ref);await o.secrets.delete(ref);o.client.takeGrokCredential(ref);if(await o.secrets.get(ref)){await this.#hold(claim,'ABORT_LOCAL_SECRET_DESTRUCTION_UNCONFIRMED');return;}
            const payload:DomainRecord={user_id:c.userId,authorization_id:c.authorizationId!,native_account_id:account||null,credential_handle_ref:ref,disposition:'local_destroyed'};
            this.#observe(claim,'local_secret_absence','local-secret-delete:'+ref,{credential_handle_ref:ref,present_after_delete:false,native_account_id:account||null});
            const evidenceId=await this.#registerFactsEvidence(claim,'supply_abort_destruction',c.authorizationId!,payload,'local-secret-delete:'+ref);
            await this.#applyFacts(claim,{stage:c.stage,userId:c.userId,authorizationId:c.authorizationId!,credentialHandleRef:ref,nativeAccountId:account||null,disposition:'local_destroyed',destructionEvidenceIds:[evidenceId]},'local-secret-delete:'+ref);return;
        }
    }
    async #refresh(claim:SupplyJobClaim):Promise<void>{
        const o=this.#o,c=claim.command,policy=o.supplyObservation;
        if(!policy||!o.client.readGrokUsage||!c.nativeAccountId){await this.#hold(claim,'CAPACITY_AUTHORITY_UNAVAILABLE',true);return;}
        const account=await o.client.readAccount(c.nativeAccountId),usage=await o.client.readGrokUsage(c.nativeAccountId);
        if(!account.data||account.error||!usage.data||usage.error||!/^native-response-sha256:[a-f0-9]{64}$/.test(account.evidenceRef??'')||!/^native-response-sha256:[a-f0-9]{64}$/.test(usage.evidenceRef??'')){await this.#hold(claim,'SUPPLY_NATIVE_OBSERVATION_UNCONFIRMED');return;}
        const at=o.now(),projected=nativeSupplyRefreshObservation({command:c,account:account.data,usage:usage.data,observedAt:at,maxSnapshotAgeMs:policy.maxSnapshotAgeMs});
        const base='native-supply-refresh-sha256:'+nativeConfigDigest({account_response_ref:account.evidenceRef,usage_response_ref:usage.evidenceRef});
        const rawFacts:DomainRecord={account:structuredClone(account.data) as unknown as DomainRecord,usage:structuredClone(usage.data) as unknown as DomainRecord};
        this.#observe(claim,'native_http_readback',base,rawFacts);
        const actual=this.#observations.get(c.dispatchId)!;
        const sourceRef=base+':'+c.dispatchId+':capacity:'+at,observation={...actual,sourceRef,observedAt:at,rawFacts:{...rawFacts,original_source_ref:base}};
        const capacity=await prepareNativeEvidence({...(o.evidencePersistence?{port:o.evidencePersistence}:{}),required:o.evidenceRequired===true,input:{evidence_id:o.id(),kind:'capacity_observation',subject_id:c.resourceId!,target_digest:c.commandDigest,payload:projected.capacityPayload,environment:c.namespace.environment,instance:c.namespace.instanceId,epoch:c.namespace.instanceEpoch,issued_at:at,expires_at:new Date(Date.parse(at)+Math.min(policy.maxSnapshotAgeMs,300000)).toISOString(),source_ref:sourceRef},observation,authorityId:o.actor,now:at,verifyObservation:v=>v.operationId===c.operationId&&v.dispatchId===c.dispatchId&&v.commandDigest===c.commandDigest&&hash(v.rawFacts)===hash(observation.rawFacts)});
        projected.facts.capacityEvidenceIds=[str(capacity.input.evidence_id)];
        await this.#applyFacts(claim,projected.facts,base,{at,additional:[capacity]});
    }
    #observe(claim:SupplyJobClaim,kind:NativeEvidenceObservation['kind'],source:string,rawFacts:DomainRecord,ids:readonly string[]=[]):void{this.#observations.set(claim.command.dispatchId,{kind,operationId:claim.command.operationId,dispatchId:claim.command.dispatchId,commandDigest:claim.command.commandDigest,sourceRef:source,observedAt:this.#o.now(),rawFacts:structuredClone(rawFacts),sourceEvidenceIds:[...ids]});}
    async #registerFactsEvidence(claim:SupplyJobClaim,kind:string,subjectId:string,payload:DomainRecord,source:string,captured?:NativeEvidenceObservation):Promise<string>{
        const o=this.#o,c=claim.command,observed=o.now(),expected=canonicalNativeJSON(payload),sourceRef=source+':'+c.dispatchId+':'+o.id();
        const actual=captured??this.#observations.get(c.dispatchId);if(!actual)throw new Error('Actual native source observation is required');const actualDigest=hash(actual.rawFacts),observation={...actual,sourceRef,observedAt:observed,rawFacts:{...actual.rawFacts,original_source_ref:actual.sourceRef}};
        const prepared=await prepareNativeEvidence({...(o.evidencePersistence?{port:o.evidencePersistence}:{}),required:o.evidenceRequired===true,input:{evidence_id:o.id(),kind,subject_id:subjectId,target_digest:c.commandDigest,payload,environment:c.namespace.environment,instance:c.namespace.instanceId,epoch:c.namespace.instanceEpoch,issued_at:observed,expires_at:new Date(Date.parse(observed)+3600000).toISOString(),source_ref:sourceRef},observation,authorityId:o.actor,now:observed,verifyObservation:value=>value.operationId===c.operationId&&value.dispatchId===c.dispatchId&&value.commandDigest===c.commandDigest&&value.rawFacts.original_source_ref===actual.sourceRef&&hash(actual.rawFacts)===actualDigest});
        return o.store.transaction(s=>{const evidence=registerEvidence(s,prepared.input,{now:o.now,id:o.id},prepared.authority);if(prepared.rawDigest)s.evidenceRecords[str(evidence.evidence_id)]!.source_raw_digest=prepared.rawDigest;return str(evidence.evidence_id);});
    }
    async #applyFacts(claim:SupplyJobClaim,facts:SupplyProofFacts,source:string,extra:{at?:string;additional?:Awaited<ReturnType<typeof prepareNativeEvidence>>[]}={}):Promise<void>{
        const c=claim.command,o=this.#o;const proof:SupplyJobProof={evidenceIds:[],observedAt:extra.at??o.now(),facts};const payload=supplyProofPayload(c,proof),expected=canonicalNativeJSON(payload),sourceRef=source+':'+c.dispatchId+':'+proof.observedAt;
        const actual=this.#observations.get(c.dispatchId);if(!actual)throw new Error('Actual supply observation required');const actualDigest=hash(actual.rawFacts),observation={...actual,sourceRef,observedAt:proof.observedAt,rawFacts:{...actual.rawFacts,original_source_ref:actual.sourceRef}};
        const prepared=await prepareNativeEvidence({...(o.evidencePersistence?{port:o.evidencePersistence}:{}),required:o.evidenceRequired===true,input:{evidence_id:o.id(),kind:'native_'+c.stage,subject_id:c.operationId,target_digest:c.commandDigest,payload,environment:c.namespace.environment,instance:c.namespace.instanceId,epoch:c.namespace.instanceEpoch,issued_at:proof.observedAt,expires_at:new Date(Date.parse(proof.observedAt)+(c.stage==='supply_refresh'?Math.min(o.supplyObservation?.maxSnapshotAgeMs??300000,300000):3600000)).toISOString(),source_ref:sourceRef},observation,authorityId:o.actor,now:proof.observedAt,verifyObservation:value=>value.operationId===c.operationId&&value.dispatchId===c.dispatchId&&value.commandDigest===c.commandDigest&&facts.stage===c.stage&&facts.userId===c.userId&&hash(actual.rawFacts)===actualDigest});
        const dependencies=[...new Set([str(prepared.input.evidence_id),...Object.entries(facts).flatMap(([key,v])=>key.endsWith('EvidenceIds')&&Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):key==='pages'&&Array.isArray(v)?v.flatMap(x=>x&&typeof x==='object'&&'evidenceId' in x?[str(x.evidenceId)]:[]):[]),...(actual.sourceEvidenceIds??[])])];
        await withNativeNormalizedProposal({kind:'supply_stage',operationId:c.operationId,evidenceId:str(prepared.input.evidence_id),evidenceIds:dependencies,body:{send_fence:c.sendFence,mode:claim.mode},now:()=>proof.observedAt,id:o.id},captured=>o.store.transaction(s=>{for(const original of extra.additional??[]){const r=registerEvidence(s,original.input,captured,original.authority);if(original.rawDigest)s.evidenceRecords[str(r.evidence_id)]!.source_raw_digest=original.rawDigest;}const evidence=registerEvidence(s,prepared.input,captured,prepared.authority);if(prepared.rawDigest)s.evidenceRecords[str(evidence.evidence_id)]!.source_raw_digest=prepared.rawDigest;proof.evidenceIds=[str(evidence.evidence_id)];applySupplyJobOutcome(s,{...this.#deps(),...captured},claim,{kind:'confirmed',proof});}));this.#observations.delete(c.dispatchId);
    }
}
function operationIntent(state:Awaited<ReturnType<PlatformStore['read']>>,id:string):DomainRecord{return obj(state.operations[id]?.intent);}
