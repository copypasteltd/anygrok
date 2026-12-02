import type {PlatformState,DomainRecord} from '@anygrok/domain';
import {canonicalJson} from './json.js';
import type {RelationalTransaction} from './relational.js';
import {mappedId} from './normalized-mapper.js';
const allowed=new Set(['status','remote_effect','effect_state','first_send_at','send_fence','revision','updated_at','lease_token','lease_until','connector_binding','connector_last_action','connector_last_started_at','stage_command','stage_fence','stage_lease_token','stage_status','stage_sent_at']);
/** Scheduling-only mutable fields cannot create cash facts, change economic intent or change a resource owner. */
export function isDispatchOnlyChange(before:DomainRecord|undefined,after:DomainRecord):boolean{
 if(!before)return false;
 const changes=Object.keys({...before,...after}).filter(k=>canonicalJson(before[k]??null)!==canonicalJson(after[k]??null));
 if(!changes.length||changes.some(k=>!allowed.has(k)))return false;
 if(after.remote_effect==='verified'||after.effect_state==='confirmed'||['succeeded','applied','paid','confirmed'].includes(String(after.status)))return false;
 if(!['provision','credit','native_subtract','create_payment','payout','refund'].includes(String(before.kind))&&!before.supply_stage)return false;
 if(before.connector_binding&&canonicalJson(before.connector_binding)!==canonicalJson(after.connector_binding??null))return false;
 return true;
}
export async function syncNormalizedDispatch(tx:RelationalTransaction,before:PlatformState,after:PlatformState):Promise<void>{
 for(const [id,op]of Object.entries(after.operations)){
  if(!isDispatchOnlyChange(before.operations[id],op))continue;
  // If this operation has a normalized native counterpart, update only its scheduling columns.
  await tx.$executeRaw`UPDATE anygrok_business.native_operations SET state=${op.status==='running'?'submitting':String(op.status)},remote_effect=${String(op.remote_effect)},first_send_at=${typeof op.first_send_at==='string'?op.first_send_at:null}::timestamptz,lease_token=${typeof op.lease_token==='string'?mappedId(op.lease_token):null}::uuid,lease_until=${typeof op.lease_until==='string'?op.lease_until:null}::timestamptz,revision=${String(op.revision??'0')}::bigint WHERE id=${mappedId(id)}::uuid`;
 }
}
