import type {PlatformState,DomainRecord} from '@anygrok/domain';
import type {RelationalTransaction} from './relational.js';
import {canonicalJson} from './json.js';
import {normalizedDigest,mappingRequired} from './normalized-validation.js';
import {stableUuid} from './relational.js';
const mappedId=(value:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value)?value:stableUuid('platform-opaque-id/v2',value);
const row=(v:unknown):DomainRecord=>v&&typeof v==='object'&&!Array.isArray(v)?v as DomainRecord:{};
const same=(a:unknown,b:unknown)=>canonicalJson(a??null)===canonicalJson(b??null);
const changed=(a:DomainRecord,b:DomainRecord)=>Object.keys({...a,...b}).filter(k=>!same(a[k],b[k]));
export interface ReconciliationDiagnosticScope {runId:string;consumerId:string;environment:string;instance:string;epoch:string;periodFrom:string;periodTo:string;proposalDigest:string;sourceEvidenceIds:string[];totals:DomainRecord;status:'held'|'proposal_review_required';createdAt:string;}
/** A scan proposal is a report only. It never satisfies a receipt, debit proof or verified boundary. */
export function reconciliationDiagnosticScopes(before:PlatformState,after:PlatformState):ReconciliationDiagnosticScope[]{
 const scopes:ReconciliationDiagnosticScope[]=[];
 for(const [key,r]of Object.entries(after.reconciliationRuns)){
  if(r.scope_kind!=='three_way_scan_proposal')continue;
  if(before.reconciliationRuns[key]){if(!same(before.reconciliationRuns[key],r))mappingRequired('reconciliationScan/'+key,'append-only-report');continue;}
  const p=row(r.proposal),consumer=before.consumers[String(r.consumer_id)],status=String(r.status);
  if(r.verified!==undefined||r.individual_debit_proof===true||p.verified!==undefined||!consumer||!['held','proposal_review_required'].includes(status)||r.simulation!==false||p.individual_debit_proof!==false||p.requires_independent_verifier!==true||p.consumer_id!==r.consumer_id||p.environment!==consumer.environment||p.instance!==consumer.native_instance||p.epoch!==consumer.native_epoch||p.window_start!==r.window_start||p.window_end!==r.window_end||typeof p.window_start!=='string'||typeof p.window_end!=='string'||p.window_start>=p.window_end||!Number.isFinite(Date.parse(p.window_start))||!Number.isFinite(Date.parse(p.window_end))||typeof r.proposal_digest!=='string'||r.proposal_digest!==normalizedDigest(p)||!same(p.source_evidence_ids,r.source_evidence_ids)||!Array.isArray(p.source_evidence_ids)||p.source_evidence_ids.some(x=>typeof x!=='string')||typeof r.created_at!=='string'||!Number.isFinite(Date.parse(r.created_at)))mappingRequired('reconciliationScan/'+key,'diagnostic-namespace-period-digest-and-no-proof');
  const totals=row(p.totals);for(const value of Object.values(totals))if(value!==null&&(typeof value!=='string'||! /^-?(0|[1-9][0-9]*)([.][0-9]{1,12})?$/.test(value)))mappingRequired('reconciliationScan/'+key,'exact-diagnostic-totals');
  scopes.push({runId:key,consumerId:String(r.consumer_id),environment:String(p.environment),instance:String(p.instance),epoch:String(p.epoch),periodFrom:p.window_start,periodTo:p.window_end,proposalDigest:r.proposal_digest,sourceEvidenceIds:p.source_evidence_ids as string[],totals,status:status as ReconciliationDiagnosticScope['status'],createdAt:r.created_at});
 }
 return scopes;
}
/** Only exact report rows and monotone safety holds bound to that report bypass economic-unit creation. */
export function isReconciliationDiagnosticChange(before:PlatformState,after:PlatformState,name:string,key:string,next:DomainRecord):boolean{
 const scopes=reconciliationDiagnosticScopes(before,after);if(!scopes.length)return false;
 if(name==='reconciliationRuns')return scopes.some(s=>s.runId===key);
 const held=scopes.filter(s=>s.status==='held'),prior=(before as unknown as Record<string,Record<string,DomainRecord>>)[name]?.[key];
 const consumerScope=(id:unknown)=>held.find(s=>s.consumerId===id);
 const earningConsumer=(e:DomainRecord)=>after.billingMirrors[String(e.mirror_id)]?.consumer_id;
 if(name==='consumers'&&prior&&consumerScope(key)){const fields=changed(prior,next);return fields.length>0&&fields.every(k=>k==='barrier'||k==='allocation_state')&&(next.barrier===prior.barrier||next.barrier===true)&&(next.allocation_state===prior.allocation_state||next.allocation_state==='held');}
 if(name==='earnings'&&prior&&consumerScope(earningConsumer(prior)))return changed(prior,next).every(k=>k==='manual_hold')&&next.manual_hold===true;
 if(name==='suppliers'&&prior&&held.some(s=>Object.values(after.earnings).some(e=>e.supplier_id===key&&earningConsumer(e)===s.consumerId)))return changed(prior,next).every(k=>k==='manual_hold')&&next.manual_hold===true;
 if(name==='risks'&&!prior){const scope=held.find(s=>s.runId===next.reconciliation_run_id);return !!scope&&next.reason_code==='THREE_WAY_RECONCILIATION_HELD'&&next.status==='open'&&next.target_type==='supplier'&&Object.values(after.earnings).some(e=>e.supplier_id===next.target_id&&earningConsumer(e)===scope.consumerId)&&same(next.evidence_refs,scope.sourceEvidenceIds)&&Object.keys(next).every(k=>['risk_case_id','business_key','target_type','target_id','status','reason_code','evidence_refs','reconciliation_run_id','created_at','revision','simulation'].includes(k));}
 if(name==='outbox'&&!prior){const scope=scopes.find(s=>s.runId===next.aggregate_id),p=row(next.payload);return !!scope&&['reconciliation.scan_held','reconciliation.independent_verifier_required'].includes(String(next.topic))&&next.state==='ready'&&p.proposal_digest===scope.proposalDigest&&p.consumer_id===scope.consumerId&&p.automatic_adjustment===false&&Object.keys(p).every(k=>['proposal_digest','consumer_id','automatic_adjustment'].includes(k));}
 return false;
}
export async function syncReconciliationDiagnostics(tx:RelationalTransaction,before:PlatformState,after:PlatformState):Promise<void>{
 for(const s of reconciliationDiagnosticScopes(before,after)){
  await tx.$executeRaw`INSERT INTO anygrok_business.reconciliation_scan_proposals(id,proposal_digest,environment,instance_ref,epoch,consumer_id,period_from,period_to,source_evidence_ids,totals,status,created_at) VALUES(${mappedId(s.runId)}::uuid,${s.proposalDigest.slice(7)}::anygrok_business.digest256,${s.environment},${s.instance},${s.epoch},${mappedId(s.consumerId)}::uuid,${s.periodFrom}::timestamptz,${s.periodTo}::timestamptz,${canonicalJson(s.sourceEvidenceIds)}::jsonb,${canonicalJson(s.totals)}::jsonb,${s.status},${s.createdAt}::timestamptz)`;
  if(s.status==='held'){
   await tx.$queryRaw`SELECT anygrok_business.apply_reconciliation_diagnostic_hold(${mappedId(s.runId)}::uuid)`;
   // No amount or eligibility upgrade. Existing true earnings/supplier facts remain unchanged.
  }
 }
}
