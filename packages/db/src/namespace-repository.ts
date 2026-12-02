import type { DomainRecord, PlatformState } from '@anygrok/domain';
import type { RelationalTransaction } from './relational.js';
import { stableUuid } from './relational.js';
import { canonicalJson } from './json.js';
import { StoreError } from './errors.js';
const text=(row:DomainRecord,key:string):string=>typeof row[key]==='string'?String(row[key]):'';
function required(value:string):string { if(!value)throw new StoreError('INVALID_STATE','Complete native namespace and economic identity required.');return value; }
async function namespace(tx:RelationalTransaction,environment:string,instance:string,generation:string):Promise<string>{
    required(environment);required(instance);if(!/^[1-9][0-9]*$/.test(generation))throw new StoreError('INVALID_STATE','Native generation must be a positive decimal string.');
    const id=stableUuid('native-namespace/v1',canonicalJson([environment,instance,generation]));
    await tx.$executeRaw`INSERT INTO anygrok_business.runtime_native_namespaces(id,environment,instance_key,generation,mapping_version) VALUES(${id}::uuid,${environment},${instance},${generation},1) ON CONFLICT(id) DO NOTHING`;
    return id;
}
async function claim(tx:RelationalTransaction,id:string,namespaceId:string,type:'user'|'account',external:string,subject:string,owner:string,epoch:string|null):Promise<void>{
    required(external);required(subject);required(owner);
    await tx.$executeRaw`INSERT INTO anygrok_business.runtime_gateway_claims(id,namespace_id,object_type,external_id,platform_subject_id,owner_user_id,binding_epoch,mapping_version)
    VALUES(${id}::uuid,${namespaceId}::uuid,${type},${external},${subject}::uuid,${owner}::uuid,${epoch},1) ON CONFLICT(id) DO NOTHING`;
    const old=await tx.$queryRaw<{platform_subject_id:string;owner_user_id:string;binding_epoch:string|null}[]>`SELECT platform_subject_id::text,owner_user_id::text,binding_epoch FROM anygrok_business.runtime_gateway_claims WHERE id=${id}::uuid`;
    if(!old[0]||old[0].platform_subject_id!==subject||old[0].owner_user_id!==owner||old[0].binding_epoch!==epoch)throw new StoreError('INVALID_STATE','Permanent native object ownership conflict.');
}
/** Mappings from the actual v1 store records; no financial policy or permission evidence is synthesized. */
export async function syncNormalizedNamespaces(tx:RelationalTransaction,before:PlatformState|undefined,after:PlatformState):Promise<void>{
    if(after.demo)return;
    for(const row of Object.values(after.consumers)){
        if(!row.native_user_id)continue;
        const ns=await namespace(tx,required(text(row,'environment')),required(text(row,'native_instance')),required(text(row,'native_epoch')));
        const id=stableUuid('gateway-claim/v1',canonicalJson([ns,'user',row.native_user_id]));
        await claim(tx,id,ns,'user',text(row,'native_user_id'),text(row,'consumer_id'),text(row,'user_id'),null);
    }
    for(const row of Object.values(after.supplies)){
        if(row.simulation===true)throw new StoreError('INVALID_STATE','Simulation resource cannot be normalized in production.');
        const key=required(text(row,'economic_subject_key')), subject=row.economic_subject as DomainRecord;
        const ns=row.native_namespace as DomainRecord;
        if(!subject||!ns||!/^([a-f0-9]{64}|sha256:[a-f0-9]{64})$/.test(key))throw new StoreError('INVALID_STATE','Trusted supply economic identity required.');
        const environment=required(text(ns,'environment')), issuer=required(text(subject,'issuer')),stableSubject=required(text(subject,'subject')),team=required(text(subject,'team')),product=required(text(subject,'product'));
        const normalized=key.startsWith('sha256:')?key.slice(7):key;
        await tx.$executeRaw`INSERT INTO anygrok_business.runtime_supply_claims(resource_id,environment,economic_subject_key,issuer,subject,team,product,owner_user_id,mapping_version)
        VALUES(${text(row,'resource_id')}::uuid,${environment},${normalized}::anygrok_business.digest256,${issuer},${stableSubject},${team},${product},${text(row,'user_id')}::uuid,1) ON CONFLICT(resource_id) DO NOTHING`;
        const old=await tx.$queryRaw<{economic_subject_key:string;owner_user_id:string}[]>`SELECT economic_subject_key,owner_user_id::text FROM anygrok_business.runtime_supply_claims WHERE resource_id=${text(row,'resource_id')}::uuid`;
        if(old[0]?.economic_subject_key!==normalized||old[0]?.owner_user_id!==row.user_id)throw new StoreError('INVALID_STATE','Permanent economic resource ownership conflict.');
    }
    for(const [key,row]of Object.entries(after.bindingEpochs)){
        if(before?.bindingEpochs[key])continue;
        const ns=row.native_namespace as DomainRecord;
        if(!ns)throw new StoreError('INVALID_STATE','Native binding history requires namespace.');
        const id=await namespace(tx,text(ns,'environment'),text(ns,'instance_id'),text(ns,'instance_epoch'));
        const external=required(text(row,'native_account_id')),epoch=required(text(row,'binding_epoch'));
        const claimId=stableUuid('gateway-claim/v1',canonicalJson([id,'account',external]));
        await claim(tx,claimId,id,'account',external,text(row,'resource_id'),text(row,'user_id'),epoch);
    }
}
