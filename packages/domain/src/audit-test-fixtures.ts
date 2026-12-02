import { randomUUID } from 'node:crypto';
import { createInitialState, createDemoUser } from './state.js';
import { PlatformEngine } from './engine.js';
import type { Actor, DomainRecord, EngineDependencies, EngineInput, PlatformState } from './types.js';
import { commandDigest } from './context.js';
export const auditNow = '2026-12-02T12:00:00.000Z';
export function auditFixture() {
 const state=createInitialState({demo:true,now:auditNow});
 const user=createDemoUser(state,{name:'Audit fixture',subject:'audit-fixture-user'},auditNow);
 const actor:Actor={userId:user.id,roles:[...user.roles],audience:'app',sessionId:randomUUID()};
 const generated:string[]=[],deps:EngineDependencies={now:()=>auditNow,id:()=>{const id=randomUUID();generated.push(id);return id;},demo:true,environment:'audit-fixture'};
 const engine=new PlatformEngine(state,deps);
 const input=(body:unknown={},id?:string):EngineInput=>({params:id?{id}:{},query:{},body,headers:{'idempotency-key':randomUUID(),'x-request-id':randomUUID(),'if-match':'"'+state.users[user.id]!.revision+'"'}});
 const step=(action:string,request:EngineInput)=>{const id=randomUUID();state.stepUps[id]={user_id:user.id,session_id:actor.sessionId!,action,target_id:request.params.id??null,intent_digest:commandDigest(action,request),verified:true,consumed_at:null,expires_at:'2026-12-03T00:00:00.000Z'};request.headers['x-step-up-id']=id;return id;};
 const nativeOperation=(id=randomUUID()):DomainRecord=>{state.operations[id]={operation_id:id,user_id:user.id,subject_type:'key',subject_id:randomUUID(),kind:'create_key',simulation:false,status:'running',effect_state:'unknown',remote_effect:'may_have_sent',manual_hold:true,send_fence:'1',revision:'1',intent:{}};return state.operations[id]!;};
 return {state,user,actor,deps,engine,input,step,generated,nativeOperation};
}
/** A real rollback boundary: throwing callbacks cannot persist either business mutations or an audit append. */
export class AuditRollbackStore {
 constructor(public state:PlatformState){}
 async read():Promise<PlatformState>{return structuredClone(this.state);}
 async transaction<T>(run:(draft:PlatformState)=>T|Promise<T>):Promise<T>{const draft=structuredClone(this.state),value=await run(draft);this.state=draft;return value;}
}
