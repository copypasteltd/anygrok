import type {DomainRecord,EngineResult} from './types.js';
import {Context} from './context.js';
import {assert,canonical,digest,object,str,strings,text} from './utils.js';
import {assertApprovalRecords,assertEvidenceRecords} from './evidence-registry.js';
function active(c:Context,kind:string):DomainRecord|undefined{return Object.values(c.state.configs).filter(r=>r.kind===kind&&r.state==='active'&&typeof r.effective_at==='string'&&r.effective_at<=c.now&&(r.expires_at===null||typeof r.expires_at==='string'&&r.expires_at>c.now)).sort((a,b)=>String(b.effective_at).localeCompare(String(a.effective_at)))[0];}
export function publishedCatalog(c:Context):EngineResult|undefined{
 if(c.state.demo)return undefined;
 const row=active(c,'model_catalog');if(!row)return{status:200,body:{catalog_version_id:'00000000-0000-4000-8000-000000000000',digest:digest({published:false}),items:[],observed_at:c.state.createdAt,stale:true,options:{}}};
 assert(digest(row.payload)===row.payload_digest,'CATALOG_PAYLOAD_CHANGED',409);const p=object(row.payload),ns=object(p.native_namespace);assert(ns.environment===(c.deps.environment??''),'CATALOG_NAMESPACE_MISMATCH',403);
 assertApprovalRecords(c.state,{ids:strings(row.approval_ids),action:'activateConfig',subjectId:str(row,'config_id'),targetDigest:str(row,'payload_digest'),requesterId:str(row,'created_by'),now:c.now});
 const evidence=strings(p.evidence_refs);for(const kind of ['native_model_contract','native_pricing_contract']){const ids=evidence.filter(id=>c.state.evidenceRecords[id]?.kind===kind);assertEvidenceRecords(c.state,{ids,kind,subjectId:str(row,'config_id'),targetDigest:str(row,'payload_digest'),environment:str(ns,'environment'),instance:str(ns,'instance'),epoch:str(ns,'epoch'),now:c.now});}
 assert(Array.isArray(p.items)&&Array.isArray(p.api_routes),'CATALOG_INVALID',503);const consumer=c.actor&&c.user.consumerId?c.state.consumers[c.user.consumerId]:undefined;const options=object(p.options??{});const items=(p.items as DomainRecord[]).filter(item=>item.capability_status==='approved').filter(item=>!consumer||!Array.isArray(consumer.allowed_model_ids)||consumer.allowed_model_ids.includes(item.model_id!)).map(item=>structuredClone(item));
 const routes=(p.api_routes as DomainRecord[]).filter(r=>r.method==='POST'&&typeof r.path==='string'&&/^[/]v1[/][a-z0-9_/-]+$/.test(r.path)).map(r=>({method:r.method!,path:r.path!,protocol:r.protocol!,streaming:r.streaming===true,...(typeof r.base_url==='string'?{base_url:r.base_url}:{})}));
 const validUntil=typeof p.valid_until==='string'?p.valid_until:row.expires_at;assert(typeof validUntil==='string'&&validUntil>c.now,'CATALOG_EXPIRED',503);const body:DomainRecord={catalog_version_id:p.catalog_version_id!,digest:row.payload_digest!,items,observed_at:row.verified_at??row.effective_at!,stale:false,options:structuredClone(options),deployment:{api_routes:routes,evidence_refs:evidence,valid_until:validUntil}};canonical(body);return{status:200,body};
}
