import {readBoundedNativeJSON,canonicalNativeJSON,type NativeSub2ApiClient,type RuntimeBinding} from '@anygrok/sub2api-adapter';
import type {DomainRecord,PlatformState} from '@anygrok/domain';
import {FileRefundControlJournal,parseRefundControlConfig,refundControlBinding,createRefundControlDrain,loadRefundControlApprovedPolicy,assertRefundControlCurrentPolicy} from './refund-control-config.js';
import {RefundControlSource} from './refund-control-source.js';
import type {NativeEvidenceObservation} from './native-evidence.js';
import type {EvidenceInput} from '@anygrok/domain';
export interface RefundSourceAttestorPorts {binding:RuntimeBinding;client:NativeSub2ApiClient;readSnapshot():Promise<PlatformState>;lookupEvidence(id:string):Promise<DomainRecord|undefined>;resolveUserSession(consumerId:string,nativeUserId:string):Promise<string|undefined>;verifyDatabaseRole():Promise<void>;now():string;}
/** This process receives no native write credential and never opens the journal in writer mode. */
export async function createRefundSourceAttestorRuntime(file:string,ports:RefundSourceAttestorPorts,env:NodeJS.ProcessEnv){
 const c=parseRefundControlConfig(await readBoundedNativeJSON(file));
 if(canonicalNativeJSON(c.binding)!==canonicalNativeJSON(ports.binding))throw Error('REFUND_SOURCE_BINDING_REJECTED');
 const key=env.NATIVE_SOURCE_REFUND_JOURNAL_HMAC_KEY,token=env.NATIVE_SOURCE_REFUND_DRAIN_TOKEN;
 if(!key||!/^[a-f0-9]{64}$/.test(key)||!token||/[\r\n]/.test(token))throw Error('REFUND_SOURCE_SEPARATE_CREDENTIALS_REQUIRED');
 const policy=await loadRefundControlApprovedPolicy(c,{REFUND_CONTROL_CAPABILITY_PUBLIC_KEYS:env.NATIVE_SOURCE_REFUND_CAPABILITY_PUBLIC_KEYS??'{}'},ports.now());
 const check=async()=>{await ports.verifyDatabaseRole();if(policy.capabilities.expiresAt<=ports.now())throw Error('REFUND_SOURCE_CAPABILITY_EXPIRED');const state=await ports.readSnapshot();assertRefundControlCurrentPolicy(state,c,policy.policy.credential_version_ref!,ports.now());return state;};
 await check();const journal=await FileRefundControlJournal.open({filePath:c.journal_path,integrityKey:Buffer.from(key,'hex'),readOnly:true});
 try{const source=new RefundControlSource({binding:refundControlBinding(c),readAuthoritativeState:check,client:ports.client,resolveUserSession:ports.resolveUserSession,controls:journal.controls,lookupEvidence:ports.lookupEvidence,drain:createRefundControlDrain(c,token,globalThis.fetch),originalSubtract:journal.subtract,now:ports.now});
 return{async preflight(kinds:readonly string[]){await check();await source.preflight(kinds);},async verifyCandidate(input:EvidenceInput,observation:NativeEvidenceObservation){await check();await source.verifyCandidate(input,observation);await check();},close(){journal.close();}};
 }catch(e){journal.close();throw e;}
}
