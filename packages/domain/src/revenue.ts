import type { DomainRecord, EngineDependencies, PlatformState } from './types.js';
import { D, add, decimal, fraction, subtract } from './money.js';
import { financialPolicy, nativeToMoney, policyMoney, quantize } from './financial-policy.js';
import { financialAtomic, financialCase, financialFact, assertTwoFinancialApprovers } from './financial-evidence.js';
import { postJournal, type JournalLine } from './journal.js';
import { assertApprovalRecords, assertEvidenceRecords } from './evidence-registry.js';
import { assert, digest, object, required, str, strings, utc } from './utils.js';

/** Preserve source order: original evidence remains first for immutable normalized projections. */
function appendFinancialProofs(row:DomainRecord,ids:string[]):void {
 row.evidence_ids=[...new Set([...strings(row.evidence_ids??[]),...ids])];
}
function assertDebitCore(row:DomainRecord,core:DomainRecord):void {
 for(const [field,value]of Object.entries(core))assert(digest(row[field]??null)===digest(value),'ECONOMIC_DEBIT_CONFLICT');
}
/** Called only with a service-validated original committed debit, never a usage row. */
export function recordDebitReceipt(state:PlatformState,deps:EngineDependencies,logicalRequestId:string,evidenceId:string):DomainRecord {
 return financialAtomic(state,s=>{
    const fact=financialFact(s,deps,evidenceId,'native_debit_receipt',logicalRequestId),p=financialPolicy(s,deps,str(fact,'policy_id'),str(fact,'occurred_at'));
    const con=required(s.consumers[str(fact,'consumer_id')]);
    assertEvidenceRecords(s,{ids:[evidenceId],kind:'native_debit_receipt',subjectId:logicalRequestId,instance:str(fact,'native_instance'),epoch:str(fact,'native_epoch'),now:deps.now(),allowSimulation:s.demo});
    assert(fact.conclusion==='committed' && fact.authority==='individual_commit' && fact.logical_request_id===logicalRequestId,'COMMITTED_DEBIT_PROOF_REQUIRED');
    assert(fact.native_instance===con.native_instance && fact.native_epoch===con.native_epoch && fact.native_user_ref===(con.native_user_id??con.native_user_ref) && fact.native_unit===p.nativeUnit && con.currency_policy_id===p.id,'DEBIT_NAMESPACE_MISMATCH');
    const items=fact.billing_items;assert(Array.isArray(items)&&items.length>0,'BILLING_ITEMS_REQUIRED');
    const normalized=items.map(i=>object(i)),total=decimal(fact.native_amount,p.nativeScale);
    assert(new D(add(...normalized.map(i=>decimal(i.native_amount,p.nativeScale)))).eq(total),'BILLING_ITEM_TOTAL_MISMATCH');
    assert(new Set(normalized.map(i=>str(i,'item_ref'))).size===items.length,'DUPLICATE_BILLING_ITEM');
    const old=s.logicalRequests[logicalRequestId],identity={consumer_id:fact.consumer_id!,key_ref:fact.key_ref!,request_ref:fact.request_ref!,pricing_version_id:fact.pricing_version_id!,occurred_at:utc(fact.occurred_at),policy_id:p.id,native_debit_ref:fact.native_debit_ref!,native_instance:fact.native_instance!,native_epoch:fact.native_epoch!};
    if(old){
        assert(old.identity_digest===digest(identity),'LOGICAL_REQUEST_CONFLICT');for(const [field,value]of Object.entries(identity))assert(digest(old[field]??null)===digest(value),'LOGICAL_REQUEST_CONFLICT');
        const knownItems=Object.values(s.billingMirrors).filter(m=>m.logical_request_id===logicalRequestId).map(m=>str(m,'economic_key')).sort(),incomingItems=normalized.map(item=>digest({instance:fact.native_instance,epoch:fact.native_epoch,debit:fact.native_debit_ref,item:str(item,'item_ref')})).sort();
        assert(digest(knownItems)===digest(incomingItems),'ECONOMIC_DEBIT_CONFLICT');
    }
    const req:DomainRecord=old??{logical_request_id:logicalRequestId,...identity,identity_digest:digest(identity),metering_status:'unknown',attempt_coverage:'unknown',billing_status:'known_debit',user_id:con.user_id!,evidence_ids:[],simulation:s.demo};
    const newProof=!strings(req.evidence_ids).includes(evidenceId);appendFinancialProofs(req,[evidenceId]);
    for(const [field,allowed]of Object.entries({metering_status:['complete','partial','estimated','unknown','conflicting'],attempt_coverage:['complete','partial','unknown','not_complete']})){
        if(fact[field]!==undefined){assert(typeof fact[field]==='string'&&allowed.includes(String(fact[field])),'DEBIT_COVERAGE_FACT_INVALID',422);if(newProof)req[field]=fact[field]!;}
    }
    const results:DomainRecord[]=[];
    for(const item of normalized){
        const economic=digest({instance:fact.native_instance,epoch:fact.native_epoch,debit:fact.native_debit_ref,item:str(item,'item_ref')});
        const converted=nativeToMoney(p,decimal(item.native_amount,p.nativeScale)),amount=converted.amount;
        const core={logical_request_id:logicalRequestId,consumer_id:fact.consumer_id!,economic_key:economic,item_ref:item.item_ref!,native_amount:item.native_amount!,amount:policyMoney(p,amount),policy_id:p.id,occurred_at:identity.occurred_at};
        const existing=Object.values(s.billingMirrors).find(m=>m.economic_key===economic);
        if(existing){
            assert(existing.fact_digest===digest(core),'ECONOMIC_DEBIT_CONFLICT');assertDebitCore(existing,core);
            const itemRow=required(s.billingItems[str(existing,'mirror_id')],'BILLING_ITEM_PROOF_REQUIRED');assertDebitCore(itemRow,core);
            appendFinancialProofs(existing,[evidenceId]);appendFinancialProofs(itemRow,[evidenceId]);
            if(existing.status==='posted'){results.push(existing);continue;}
        }
        const id=existing?str(existing,'mirror_id'):deps.id(),mirror:DomainRecord={mirror_id:id,...core,fact_digest:digest(core),status:'verified',allocation_state:'pending',evidence_ids:existing?strings(existing.evidence_ids):[evidenceId],journal_id:null,conversion_remainder:converted.remainder,verification_id:fact.verification_id??null,mapping_evidence_id:fact.mapping_evidence_id??null,counter_evidence_id:fact.counter_evidence_id??null,coverage_evidence_id:fact.coverage_evidence_id??null,raw_native_amount:item.native_amount!,debit_order_key:fact.debit_order_key??null,user_id:con.user_id!,simulation:s.demo};
        const prior=Object.values(s.allocations).filter(a=>a.consumer_id===con.consumer_id).sort((a,b)=>str(a,'occurred_at').localeCompare(str(b,'occurred_at'))).at(-1);
        const lots=Object.values(s.fundingLots).filter(l=>l.consumer_id===con.consumer_id&&l.state==='active'&&l.policy_id===p.id&&str(l,'available_from')<=identity.occurred_at&&(l.expires_at===null||str(l,'expires_at')>identity.occurred_at)).sort((a,b)=>str(a,'available_from').localeCompare(str(b,'available_from'))||str(a,'lot_id').localeCompare(str(b,'lot_id')));
        const knownSources=lots.every(l=>l.source_kind==='paid'||p.payload.mixed_sources_enabled===true&&l.source_kind==='bonus');
        const reason=new D(converted.remainder).isZero()?prior&&str(prior,'occurred_at')>identity.occurred_at?'LATE_ALLOCATION_REQUIRES_ADJUSTMENT':!knownSources?'FUNDING_SOURCE_UNKNOWN':new D(add(...lots.map(l=>str(l,'remaining')))).lt(amount)?'FUNDING_LOTS_INCOMPLETE':null:'UNIT_CONVERSION_REMAINDER';
        if(reason){mirror.status='held';mirror.allocation_state='held';mirror.reason_codes=[reason];con.allocation_state='held';financialCase(s,deps,'consumer',str(con,'consumer_id'),reason,[evidenceId]);}
        else {
            let need=new D(amount);const parts:DomainRecord[]=[],lines:JournalLine[]=[];
            for(const lot of lots){const n=D.min(need,str(lot,'remaining'));if(n.isZero())continue;
                assert(lot.credit_evidence_id && s.evidenceRecords[str(lot,'credit_evidence_id')],'LOT_CREDIT_PROOF_REQUIRED');
                const aid=deps.id(),part:DomainRecord={allocation_id:aid,mirror_id:id,billing_item_id:id,consumer_id:con.consumer_id!,lot_id:lot.lot_id!,amount:n.toFixed(),source_kind:lot.source_kind!,eligible_paid:lot.source_kind==='paid',occurred_at:identity.occurred_at,policy_id:p.id,simulation:s.demo};
                parts.push(part);need=need.minus(n);
            }
            assert(need.isZero(),'ALLOCATION_CONSERVATION');
            for(const kind of ['paid','bonus']){const n=add(...parts.filter(a=>a.source_kind===kind).map(a=>str(a,'amount')));if(new D(n).gt(0))lines.push({owner:str(con,'consumer_id'),account:kind==='paid'?'prepaid_paid':'prepaid_bonus',normal:'credit',side:'debit',amount:n,nonnegative:true});}
            if(new D(amount).gt(0))lines.push({owner:'platform',account:'earned_revenue',normal:'credit',side:'credit',amount});
            if(lines.length){const j=postJournal(s,{businessKey:'debit/'+economic,kind:'consumption_mirror',currency:p.currency,sourceId:id,simulation:s.demo,policyId:p.id,evidenceIds:[evidenceId],lines},deps);mirror.journal_id=j.journal_id!;}
            for(const part of parts){const lot=required(s.fundingLots[str(part,'lot_id')]);lot.remaining=subtract(str(lot,'remaining'),str(part,'amount'));lot.consumed=add(str(lot,'consumed'),str(part,'amount'));s.allocations[str(part,'allocation_id')]=part;}
            mirror.status='posted';mirror.allocation_state='allocated';mirror.eligible_paid=add(...parts.filter(a=>a.eligible_paid===true).map(a=>str(a,'amount')));
        }
        s.billingMirrors[id]=mirror;if(!s.billingItems[id])s.billingItems[id]={...core,billing_item_id:id,mirror_id:id,evidence_ids:[evidenceId],simulation:s.demo};results.push(mirror);
    }
    s.logicalRequests[logicalRequestId]=req;
    return {logical_request_id:logicalRequestId,billing_status:'known_debit',items:results,metering_status:req.metering_status!,attempt_coverage:req.attempt_coverage!};
 });
}
/** Explicit unknowns are part of the receipt contract; missing legacy facts never mean success. */
export const ATTEMPT_OUTCOMES = ['succeeded','failed','cancelled','timed_out','partial','unknown'] as const;
export type AttemptOutcome = typeof ATTEMPT_OUTCOMES[number];
export type AttemptMeteringSource = 'upstream_reported'|'platform_measured'|'estimated'|'unknown';
export type AttemptMeasurements = {[dimension:string]:string|null};
export interface AttemptReceiptFacts extends DomainRecord {
 attempt_id:string; logical_request_id:string; native_instance:string; native_epoch:string;
 resource_id:string; binding_epoch:string; ownership_version_id:string; supplier_id:string;
 native_account_id:string|null; economic_subject_key:string|null;
 started_at:string|null; completed_at:string|null; outcome:AttemptOutcome;
 metering_evidence_id:string|null; contribution_weight:string;
}
export interface AttemptMeteringFacts extends DomainRecord {
 logical_request_id:string; attempt_id:string; native_instance:string; native_epoch:string;
 native_account_id:string|null; economic_subject_key:string|null;
 started_at:string|null; completed_at:string|null;
 source:AttemptMeteringSource; measurements:AttemptMeasurements|null;
}
function nullableAttemptRef(fact:DomainRecord,key:string):string|null {
 const value=fact[key];if(value===null||value===undefined)return null;
 assert(typeof value==='string'&&value.trim()===value&&value.length>0&&value.length<=500&&!['unknown','undefined','null'].includes(value.toLowerCase()),'ATTEMPT_FACT_INVALID',422);
 return value;
}
function attemptFacts(fact:DomainRecord):DomainRecord {
 const normalized:DomainRecord={...fact,native_account_id:nullableAttemptRef(fact,'native_account_id'),economic_subject_key:nullableAttemptRef(fact,'economic_subject_key'),metering_evidence_id:nullableAttemptRef(fact,'metering_evidence_id')};
 for(const key of ['started_at','completed_at'])normalized[key]=fact[key]===null||fact[key]===undefined?null:utc(fact[key]);
 assert(fact.outcome===undefined||ATTEMPT_OUTCOMES.includes(fact.outcome as AttemptOutcome),'ATTEMPT_OUTCOME_INVALID',422);
 normalized.outcome=fact.outcome??'unknown';
 assert(normalized.completed_at===null||normalized.started_at!==null&&str(normalized,'completed_at')>=str(normalized,'started_at'),'ATTEMPT_TIME_INVALID',422);
 fraction(fact.contribution_weight);
 return normalized;
}
function nativeAttemptFact(state:PlatformState,deps:EngineDependencies,id:string,kind:string,req:DomainRecord):DomainRecord {
 const fact=financialFact(state,deps,id,kind,str(req,'logical_request_id'));
 assertEvidenceRecords(state,{ids:[id],kind,subjectId:str(req,'logical_request_id'),instance:str(req,'native_instance'),epoch:str(req,'native_epoch'),now:deps.now(),allowSimulation:state.demo});
 return fact;
}
function attemptScope(state:PlatformState,deps:EngineDependencies,req:DomainRecord,fact:DomainRecord):{epoch:DomainRecord;complete:boolean} {
 const a=attemptFacts(fact),rid=str(a,'logical_request_id');
 assert(rid===req.logical_request_id&&a.native_instance===req.native_instance&&a.native_epoch===req.native_epoch,'ATTEMPT_REQUEST_MISMATCH');
 const epoch=required(state.bindingEpochs[str(a,'resource_id')+'/'+str(a,'binding_epoch')]);
 assert(epoch.resource_id===a.resource_id&&epoch.binding_epoch===a.binding_epoch&&epoch.ownership_version_id===a.ownership_version_id&&epoch.supplier_id===a.supplier_id,'ATTEMPT_EPOCH_MISMATCH');
 const next=Object.values(state.bindingEpochs).filter(e=>e.resource_id===a.resource_id&&str(e,'started_at')>str(epoch,'started_at')).sort((x,y)=>str(x,'started_at').localeCompare(str(y,'started_at')))[0];
 if(a.completed_at!==null)assert(str(a,'completed_at')<=utc(deps.now()),'ATTEMPT_TIME_INVALID',422);
 if(a.started_at!==null)assert(str(epoch,'started_at')<=str(a,'started_at')&&(!next||str(next,'started_at')>str(a,'started_at'))&&(epoch.ended_at==null||utc(epoch.ended_at)>str(a,'started_at')),'ATTEMPT_EPOCH_MISMATCH');
 const account=nullableAttemptRef(epoch,'native_account_id'),subject=nullableAttemptRef(epoch,'economic_subject_key');
 if(a.native_account_id!==null&&account!==null)assert(a.native_account_id===account,'ATTEMPT_NATIVE_ACCOUNT_MISMATCH');
 if(a.economic_subject_key!==null&&subject!==null)assert(a.economic_subject_key===subject,'ATTEMPT_UPSTREAM_SUBJECT_MISMATCH');
 const ns=epoch.native_namespace===null||epoch.native_namespace===undefined?null:object(epoch.native_namespace);
 if(ns)assert(ns.environment===deps.environment&&ns.instance_id===a.native_instance&&ns.instance_epoch===a.native_epoch,'ATTEMPT_NATIVE_NAMESPACE_MISMATCH');
 let metering=false;
 if(a.metering_evidence_id!==null){
  const m=nativeAttemptFact(state,deps,str(a,'metering_evidence_id'),'attempt_metering',req);
  for(const key of ['logical_request_id','attempt_id','native_instance','native_epoch','native_account_id','economic_subject_key','started_at','completed_at'])assert(m[key]===a[key],'ATTEMPT_METERING_SCOPE_MISMATCH');
  assert(['upstream_reported','platform_measured','estimated','unknown'].includes(String(m.source)),'ATTEMPT_METERING_SOURCE_INVALID',422);
  const measurements=m.measurements===null||m.measurements===undefined?null:object(m.measurements);
  if(measurements)for(const [dimension,quantity]of Object.entries(measurements)){assert(/^[a-z][a-z0-9_]{0,99}$/.test(dimension),'ATTEMPT_METERING_DIMENSION_INVALID',422);if(quantity!==null)decimal(quantity,36);}
  metering=['upstream_reported','platform_measured'].includes(String(m.source))&&measurements!==null&&Object.keys(measurements).length>0&&Object.values(measurements).every(quantity=>quantity!==null);
 }
 return {epoch,complete:a.native_account_id!==null&&account!==null&&a.economic_subject_key!==null&&subject!==null&&ns!==null&&a.started_at!==null&&a.completed_at!==null&&metering};
}
export function recordAttemptReceipt(state:PlatformState,deps:EngineDependencies,logicalRequestId:string,evidenceId:string):DomainRecord {
 const req=required(state.logicalRequests[logicalRequestId]),fact=nativeAttemptFact(state,deps,evidenceId,'attempt_receipt',req),normalized=attemptFacts(fact);
 attemptScope(state,deps,req,normalized);
 const aid=str(fact,'attempt_id'),old=state.attempts[aid];
 if(old){assert(old.fact_digest===digest(fact),'ATTEMPT_CONFLICT');return old;}
 const row:DomainRecord={...normalized,logical_request_id:logicalRequestId,evidence_id:evidenceId,simulation:state.demo,fact_digest:digest(fact)};
 state.attempts[aid]=row;return row;
}
/** Reload original receipt at calculation time: a cached attempt is not live verification authority. */
function verifiedRevenueAttempt(state:PlatformState,deps:EngineDependencies,req:DomainRecord,row:DomainRecord):{attempt:DomainRecord;epoch:DomainRecord;complete:boolean} {
 const fact=nativeAttemptFact(state,deps,str(row,'evidence_id'),'attempt_receipt',req),a=attemptFacts(fact);
 assert(row.fact_digest===digest(fact)&&row.attempt_id===a.attempt_id,'ATTEMPT_RECEIPT_CHANGED');
 const cached=attemptFacts(row);
 for(const [key,value]of Object.entries(a))assert(digest(cached[key]??null)===digest(value),'ATTEMPT_RECEIPT_CHANGED');
 return {attempt:a,...attemptScope(state,deps,req,a)};
}
/** Reusable verifier guard: cached success flags cannot replace the original attempt and metering facts. */
export function assertNormalRevenueAttempt(state:PlatformState,deps:EngineDependencies,attemptId:string):void {
 const row=required(state.attempts[attemptId]),request=required(state.logicalRequests[str(row,'logical_request_id')]),proof=verifiedRevenueAttempt(state,deps,request,row);
 assert(proof.complete&&proof.attempt.outcome==='succeeded'&&proof.attempt.service_kind==='normal','NORMAL_REVENUE_SUCCESSFUL_ATTEMPT_REQUIRED');
}
/** Normal revenue is derived solely from posted paid allocations and verified historical attempts. */
export function buildRevenue(state:PlatformState,deps:EngineDependencies,logicalRequestId:string,evidenceId:string):DomainRecord[] {
 return financialAtomic(state,s=>{
    const req=required(s.logicalRequests[logicalRequestId]),basis=financialFact(s,deps,evidenceId,'revenue_basis',logicalRequestId),p=financialPolicy(s,deps,str(req,'policy_id'),str(req,'occurred_at'));
    const mirrors=Object.values(s.billingMirrors).filter(m=>m.logical_request_id===logicalRequestId),attemptIds=strings(basis.attempt_ids),verified=attemptIds.map(id=>verifiedRevenueAttempt(s,deps,req,required(s.attempts[id]))),attempts=verified.map(v=>v.attempt);
    assert(basis.pricing_version_id===req.pricing_version_id&&basis.policy_digest===p.digest,'REVENUE_POLICY_MISMATCH');
    const complete=basis.attempt_coverage==='complete'&&basis.billing_item_coverage==='complete'&&attempts.length>0&&mirrors.length>0&&mirrors.every(m=>m.status==='posted');
    assert(new Set(attemptIds).size===attemptIds.length,'DUPLICATE_ATTEMPT');
    const weights=attempts.map(a=>fraction(a.contribution_weight));assert(new D(add(...weights)).lte(1),'ATTRIBUTION_WEIGHT_EXCEEDED');
    if(complete&&mirrors.every(m=>typeof object(basis.deductions??{})[str(m,'item_ref')]==='string')){const frozen=digest({attempt_ids:[...attemptIds].sort(),deductions:basis.deductions??null,pricing_version_id:req.pricing_version_id,policy_digest:p.digest,items:mirrors.map(m=>m.economic_key!).sort()});if(req.revenue_basis_digest&&req.revenue_basis_digest!==frozen){const pending=Object.values(s.earnings).filter(e=>e.logical_request_id===logicalRequestId);assert(pending.length>0&&pending.every(e=>e.raw_calculation===null&&e.amount===null&&e.status==='evidence_pending'&&e.journal_id===null&&e.settlement_id===null),'REVENUE_CORRECTION_REQUIRES_ADJUSTMENT');}req.revenue_basis_digest=frozen;}
    const results:DomainRecord[]=[];
    for(const m of mirrors){
        const reversedPaid=add(...Object.values(s.adjustments).filter(a=>a.kind==='consumed_paid_reversal'&&a.mirror_id===m.mirror_id).map(a=>str(a,'amount')));
        const paid=complete?str(m,'eligible_paid'):null,deductions=object(basis.deductions??{}),itemDeductions=deductions[str(m,'item_ref')];
        const deductionKnown=typeof itemDeductions==='string',deduction=deductionKnown?decimal(itemDeductions,p.ledgerScale):null;
        if(paid!==null&&deduction!==null)assert(new D(deduction).lte(paid),'DEDUCTIONS_EXCEED_PAID');
        if(paid!==null)assert(new D(reversedPaid).lte(paid),'CONSUMED_REVERSAL_EXCEEDS_PAID');
        const net=paid!==null&&deduction!==null?D.max(new D(paid).minus(reversedPaid).minus(deduction),0).toFixed():null;
        let sum='0';
        for(const proof of verified){
            const a=proof.attempt,epoch=proof.epoch,supplier=required(s.suppliers[str(epoch,'supplier_id')]);
            const con=required(s.consumers[str(req,'consumer_id')]);
            const excluded=['probe','platform_response_cache','official_paid','self'].includes(String(a.service_kind))||supplier.user_id===con.user_id||a.related_party==='related';
            let eligibility=false;
            if(a.started_at!==null&&a.eligibility_evidence_id&&a.related_party_evidence_id){const permit=financialFact(s,deps,str(a,'eligibility_evidence_id'),'supply_eligibility',str(a,'resource_id')),relation=financialFact(s,deps,str(a,'related_party_evidence_id'),'related_party_clearance',str(req,'consumer_id'));eligibility=permit.binding_epoch===a.binding_epoch&&permit.ownership_version_id===epoch.ownership_version_id&&permit.supplier_id===epoch.supplier_id&&permit.authorization==='commercial_included'&&str(permit,'valid_from')<=str(a,'started_at')&&str(permit,'valid_until')>str(a,'started_at')&&relation.supplier_id===epoch.supplier_id&&relation.classification==='clear'&&relation.request_id===logicalRequestId;}
            const unsuccessful=['failed','cancelled','timed_out','partial'].includes(String(a.outcome));
            const sufficient=proof.complete&&a.outcome==='succeeded'&&a.service_kind==='normal'&&eligibility&&complete&&net!==null&&a.source_kind==='included'&&a.commercial_permission==='authorized'&&a.related_party==='clear'&&a.sharing_policy_id===p.id&&a.sharing_policy_digest===p.digest&&a.pricing_version_id===req.pricing_version_id&&a.ownership_version_id===epoch.ownership_version_id&&a.supplier_id===epoch.supplier_id;
            const key=digest({mirror:m.economic_key,attempt:a.attempt_id,supplier:epoch.supplier_id}),old=Object.values(s.earnings).find(e=>e.business_key===key),frozenReversal=old&&old.raw_calculation!==null?String(old.consumed_reversal_basis??'0'):reversedPaid,earningNet=paid!==null&&deduction!==null?D.max(new D(paid).minus(frozenReversal).minus(deduction),0).toFixed():null;
            const zeroNormal=proof.complete&&complete&&net!==null&&a.outcome!=='unknown'&&(excluded||unsuccessful);
            const raw=zeroNormal?'0':sufficient?new D(earningNet!).times(str(p.payload,'sharing_fraction')).times(fraction(a.contribution_weight)).toFixed():null;
            const q=raw===null?null:quantize(raw,p.ledgerScale,'down');
            if(old&&old.raw_calculation!==null){assert(old.raw_calculation===raw,'EARNING_CORRECTION_REQUIRES_ADJUSTMENT');sum=add(sum,str(object(old.amount),'amount'),...Object.values(s.adjustments).filter(a=>a.original_earning_id===old.earning_id&&typeof a.signed_delta==='string'&&a.journal_id!==null).map(a=>str(a,'signed_delta')));results.push(old);continue;}
            if(old)assert(old.raw_calculation===null&&old.amount===null&&old.status==='evidence_pending'&&old.journal_id===null&&old.settlement_id===null,'EARNING_CORRECTION_REQUIRES_ADJUSTMENT');
            const id=old?str(old,'earning_id'):deps.id(),row:DomainRecord={...old,earning_id:id,business_key:key,mirror_id:m.mirror_id!,billing_item_id:m.mirror_id!,logical_request_id:logicalRequestId,attempt_id:a.attempt_id!,resource_id:a.resource_id!,binding_epoch:a.binding_epoch!,ownership_version_id:epoch.ownership_version_id!,supplier_id:epoch.supplier_id!,user_id:epoch.user_id!,sharing_rule_version_id:p.id,policy_id:p.id,policy_digest:p.digest,occurred_at:req.occurred_at!,status:zeroNormal?'excluded':q?'eligible':'evidence_pending',amount:q?policyMoney(p,q.amount):null,raw_calculation:raw,rounding_remainder:q?.remainder??null,net_paid_basis:earningNet,consumed_reversal_basis:frozenReversal,revenue_basis_evidence_id:evidenceId,paid_base:paid,deductions:deduction,share_ratio:str(p.payload,'sharing_fraction'),weight:fraction(a.contribution_weight),settlement_id:null,journal_id:null,evidence_ids:[...(old?strings(old.evidence_ids):[]),evidenceId,str(required(s.attempts[str(a,'attempt_id')]),'evidence_id'),...(a.metering_evidence_id?[str(a,'metering_evidence_id')]:[]),...(eligibility?[str(a,'eligibility_evidence_id'),str(a,'related_party_evidence_id')]:[]),...strings(m.evidence_ids)],reason_codes:zeroNormal?[excluded?'EXCLUDED_NON_NORMAL_SUPPLY':'ATTEMPT_NOT_SUCCESSFUL']:q?[]:[...(!proof.complete?['ATTEMPT_FACTS_INCOMPLETE']:[]),...(a.outcome==='unknown'?['ATTEMPT_OUTCOME_UNKNOWN']:[]),'FINANCIAL_OR_ATTRIBUTION_EVIDENCE_INCOMPLETE'],revision:old?str(old,'revision'):'1',simulation:s.demo};
            appendFinancialProofs(row,[]);
            if(old){
                for(const field of ['business_key','mirror_id','billing_item_id','logical_request_id','attempt_id','resource_id','binding_epoch','ownership_version_id','supplier_id','user_id','sharing_rule_version_id','policy_id','policy_digest','occurred_at','share_ratio','weight'])assert(digest(old[field]??null)===digest(row[field]??null),'EARNING_CORRECTION_REQUIRES_ADJUSTMENT');
                if(digest(old)===digest(row)){results.push(old);continue;}
                row.revision=(BigInt(str(old,'revision'))+1n).toString();
            }
            if(q&&new D(q.amount).gt(0)){const j=postJournal(s,{businessKey:'earning/'+key,kind:'supply_earning',currency:p.currency,sourceId:id,simulation:s.demo,policyId:p.id,evidenceIds:strings(row.evidence_ids),lines:[{owner:'platform',account:'supply_cost',normal:'debit',side:'debit',amount:q.amount},{owner:str(epoch,'supplier_id'),account:'payable_pending',normal:'credit',side:'credit',amount:q.amount,nonnegative:true}]},deps);row.journal_id=j.journal_id!;}
            sum=add(sum,q?.amount??'0');s.earnings[id]=row;results.push(row);
        }
        const currentEarnings=Object.values(s.earnings).filter(e=>e.mirror_id===m.mirror_id&&e.amount!==null),ids=new Set(currentEarnings.map(e=>e.earning_id));const cumulative=add(...currentEarnings.map(e=>str(object(e.amount),'amount')),...Object.values(s.adjustments).filter(a=>ids.has(a.original_earning_id)&&typeof a.signed_delta==='string'&&a.journal_id!==null).map(a=>str(a,'signed_delta')));
        if(net!==null)assert(new D(sum).lte(net)&&new D(cumulative).lte(net),'EARNINGS_EXCEED_NET_PAID');
    }
    for(const result of results){if(result.amount!==null&&result.rounding_remainder!==null&&new D(str(result,'rounding_remainder')).gt(0)){if(p.payload.rounding_expense_account==='supply_rounding_expense'&&p.payload.rounding_liability_account==='payable_rounding_accrual')accrueEarningRemainder(s,deps,str(result,'earning_id'));else result.rounding_accrual_state='held_policy_required';}}
    return results;
 });
}

/** Accumulates sub-ledger precision without discarding any economic remainder. */
export function accrueEarningRemainder(state:PlatformState,deps:EngineDependencies,earningId:string):DomainRecord {
 return financialAtomic(state,s=>{
    const earning=required(s.earnings[earningId]),p=financialPolicy(s,deps,str(earning,'policy_id'),str(earning,'occurred_at'));
    assert(earning.status==='eligible'&&earning.raw_calculation!==null&&earning.amount!==null,'ROUNDING_EARNING_FACT_REQUIRED');
    const remainder=decimal(earning.rounding_remainder,36),scope=digest({supplier_id:earning.supplier_id,currency:p.currency,scale:p.scaleVersion,policy_id:p.id,policy_digest:p.digest});
    assert(new D(add(str(object(earning.amount),'amount'),remainder)).eq(str(earning,'raw_calculation')),'ROUNDING_SOURCE_MISMATCH');
    const key='earning/'+earningId,prior=Object.values(s.roundingAccruals).find(r=>r.economic_key===key);
    if(prior){assert(prior.raw_remainder===remainder&&prior.scope_digest===scope,'ROUNDING_ACCRUAL_CONFLICT');return prior;}
    assert(p.payload.rounding_expense_account==='supply_rounding_expense'&&p.payload.rounding_liability_account==='payable_rounding_accrual','ROUNDING_POLICY_UNAPPROVED',503);
    const id=deps.id(),row:DomainRecord={accrual_id:id,economic_key:key,earning_id:earningId,supplier_id:earning.supplier_id!,policy_id:p.id,policy_digest:p.digest,currency_config_id:p.currency,monetary_scale_version_id:p.scaleVersion,scope_digest:scope,raw_remainder:remainder,posted_amount:'0',journal_id:null,evidence_ids:earning.evidence_ids!,created_at:deps.now(),simulation:s.demo};
    const old=Object.values(s.roundingAccruals).filter(r=>r.scope_digest===scope),raw=add(...old.map(r=>str(r,'raw_remainder')),remainder),posted=add(...old.map(r=>str(r,'posted_amount'))),delta=subtract(quantize(raw,p.ledgerScale,'down').amount,posted);
    assert(new D(delta).gte(0),'ROUNDING_ACCRUAL_CONSERVATION');
    if(new D(delta).gt(0)){const j=postJournal(s,{businessKey:'rounding-accrual/'+id,kind:'rounding_accrual',currency:p.currency,sourceId:id,policyId:p.id,evidenceIds:[...new Set([...strings(row.evidence_ids),...old.flatMap(a=>strings(a.evidence_ids))])],simulation:s.demo,lines:[{owner:'platform',account:'supply_rounding_expense',normal:'debit',side:'debit',amount:delta},{owner:str(earning,'supplier_id'),account:'payable_rounding_accrual',normal:'credit',side:'credit',amount:delta,nonnegative:true}]},deps);row.posted_amount=delta;row.journal_id=j.journal_id!;}
    s.roundingAccruals[id]=row;return row;
 });
}


function allocationSnapshot(state:PlatformState,plans:DomainRecord[]):string {
 const mirrors=plans.map(plan=>{const id=str(plan,'mirror_id'),m=required(state.billingMirrors[id]);return {mirror:m,allocations:Object.values(state.allocations).filter(a=>a.mirror_id===id).sort((a,b)=>str(a,'allocation_id').localeCompare(str(b,'allocation_id'))),deltas:Object.values(state.adjustments).filter(a=>a.kind==='funding_allocation_delta'&&a.mirror_id===id).sort((a,b)=>str(a,'adjustment_id').localeCompare(str(b,'adjustment_id'))),earnings:Object.values(state.earnings).filter(e=>e.mirror_id===id).sort((a,b)=>str(a,'earning_id').localeCompare(str(b,'earning_id')))};});
 const lotIds=[...new Set(plans.flatMap(plan=>(plan.allocations as DomainRecord[]).map(a=>str(a,'lot_id'))).concat(mirrors.flatMap(m=>m.allocations.map(a=>str(a,'lot_id')))))].sort();
 return digest({mirrors,lots:lotIds.map(id=>required(state.fundingLots[id]))});
}
function effectiveParts(state:PlatformState,mirrorId:string):Map<string,string>{
 const parts=new Map<string,string>();for(const a of Object.values(state.allocations).filter(a=>a.mirror_id===mirrorId))parts.set(str(a,'lot_id'),add(parts.get(str(a,'lot_id'))??'0',str(a,'amount')));
 for(const a of Object.values(state.adjustments).filter(a=>a.kind==='funding_allocation_delta'&&a.mirror_id===mirrorId))parts.set(str(a,'lot_id'),add(parts.get(str(a,'lot_id'))??'0',str(a,'signed_delta')));return parts;
}
function assertFrozenFifoPlan(s:PlatformState,consumerId:string,p:ReturnType<typeof financialPolicy>,fact:DomainRecord,plans:DomainRecord[]):void {
 const from=utc(fact.window_start),to=utc(fact.window_end);assert(from<to&&fact.allocation_order==='fifo'&&fact.continuation===null&&Array.isArray(fact.gaps)&&fact.gaps.length===0,'ALLOCATION_WINDOW_COVERAGE_REQUIRED');
 const mirrors=Object.values(s.billingMirrors).filter(m=>m.consumer_id===consumerId&&m.policy_id===p.id&&str(m,'occurred_at')>=from&&str(m,'occurred_at')<to).sort((a,b)=>str(a,'occurred_at').localeCompare(str(b,'occurred_at'))||str(a,'economic_key').localeCompare(str(b,'economic_key')));
 assert(digest(mirrors.map(m=>str(m,'mirror_id')).sort())===digest(plans.map(plan=>str(plan,'mirror_id')).sort()),'ALLOCATION_WINDOW_SET_INCOMPLETE');
 const lots=Object.values(s.fundingLots).filter(l=>l.consumer_id===consumerId&&l.policy_id===p.id&&l.state==='active').sort((a,b)=>str(a,'available_from').localeCompare(str(b,'available_from'))||str(a,'lot_id').localeCompare(str(b,'lot_id'))),capacities=new Map(lots.map(l=>[str(l,'lot_id'),str(l,'remaining')]));
 for(const mirror of mirrors)for(const [lid,n] of effectiveParts(s,str(mirror,'mirror_id')))capacities.set(lid,add(capacities.get(lid)??'0',n));
 for(const m of mirrors){let need=new D(str(object(m.amount),'amount'));const expected:DomainRecord[]=[];for(const l of lots){if(str(l,'available_from')>str(m,'occurred_at')||l.expires_at!==null&&l.expires_at!==undefined&&str(l,'expires_at')<=str(m,'occurred_at'))continue;const lid=str(l,'lot_id'),n=D.min(need,capacities.get(lid)??'0');if(n.isZero())continue;expected.push({lot_id:lid,amount:n.toFixed()});capacities.set(lid,subtract(capacities.get(lid)!,n.toFixed()));need=need.minus(n);if(need.isZero())break;}
 assert(need.isZero(),'ALLOCATION_FIFO_INSUFFICIENT');const plan=required(plans.find(plan=>plan.mirror_id===m.mirror_id)),actual=(plan.allocations as DomainRecord[]).map(a=>({lot_id:str(a,'lot_id'),amount:decimal(a.amount,p.ledgerScale)})).sort((a,b)=>a.lot_id.localeCompare(b.lot_id));assert(digest(expected.sort((a,b)=>str(a,'lot_id').localeCompare(str(b,'lot_id'))))===digest(actual),'ALLOCATION_PLAN_NOT_FROZEN_FIFO');}
}
export function proposeLateAllocationCorrection(state:PlatformState,deps:EngineDependencies,consumerId:string,evidenceId:string,requestedBy:string):DomainRecord {
 return financialAtomic(state,s=>{
    const fact=financialFact(s,deps,evidenceId,'allocation_correction_plan',consumerId),p=financialPolicy(s,deps,str(fact,'policy_id')),key=str(fact,'proposal_key');
    assert(fact.consumer_id===consumerId&&fact.policy_digest===p.digest&&Array.isArray(fact.mirror_plans)&&fact.mirror_plans.length>0,'ALLOCATION_PLAN_INVALID');
    const plans=fact.mirror_plans.map(i=>object(i));assert(new Set(plans.map(i=>str(i,'mirror_id'))).size===plans.length,'ALLOCATION_PLAN_DUPLICATE_MIRROR');
    for(const plan of plans){const m=required(s.billingMirrors[str(plan,'mirror_id')]);assert(m.consumer_id===consumerId&&m.policy_id===p.id&&m.conversion_remainder==='0'&&['posted','held'].includes(str(m,'status'))&&Array.isArray(plan.allocations),'ALLOCATION_PLAN_SCOPE_MISMATCH');
        assert(new Set((plan.allocations as DomainRecord[]).map(a=>str(a,'lot_id'))).size===(plan.allocations as DomainRecord[]).length,'ALLOCATION_PLAN_DUPLICATE_LOT');
        assert(new D(add(...(plan.allocations as DomainRecord[]).map(a=>decimal(a.amount,p.ledgerScale)))).eq(str(object(m.amount),'amount')),'ALLOCATION_PLAN_CONSERVATION');
        for(const part of plan.allocations as DomainRecord[]){const l=required(s.fundingLots[str(part,'lot_id')]);assert(l.consumer_id===consumerId&&l.policy_id===p.id&&l.state==='active'&&str(l,'available_from')<=str(m,'occurred_at')&&(l.source_kind==='paid'||p.payload.mixed_sources_enabled===true&&l.source_kind==='bonus'),'ALLOCATION_PLAN_LOT_INELIGIBLE');}
    }
    assertFrozenFifoPlan(s,consumerId,p,fact,plans);
    const scope=digest({consumer_id:consumerId,policy_id:p.id,policy_digest:p.digest,reason_key:key,plans,snapshot:allocationSnapshot(s,plans)}),prior=Object.values(s.allocationProposals).find(r=>r.business_key===key);
    if(prior){assert(prior.fact_digest===digest(fact),'ALLOCATION_PROPOSAL_CONFLICT');return prior;}
    const id=deps.id(),row:DomainRecord={proposal_id:id,business_key:key,consumer_id:consumerId,policy_id:p.id,policy_digest:p.digest,evidence_id:evidenceId,fact_digest:digest(fact),plans,snapshot_digest:allocationSnapshot(s,plans),approval_digest:scope,requested_by:requestedBy,status:'review_required',created_at:deps.now(),simulation:s.demo};s.allocationProposals[id]=row;required(s.consumers[consumerId]).allocation_state='held';return row;
 });
}
export function applyLateAllocationCorrection(state:PlatformState,deps:EngineDependencies,proposalId:string,approvalIds:string[]):DomainRecord {
 return financialAtomic(state,s=>{
    const row=required(s.allocationProposals[proposalId]);if(row.status==='applied')return row;
    const plans=row.plans as DomainRecord[],p=financialPolicy(s,deps,str(row,'policy_id'));
    assert(row.status==='review_required'&&row.policy_digest===p.digest&&row.snapshot_digest===allocationSnapshot(s,plans),'ALLOCATION_PROPOSAL_STALE');
    const planFact=financialFact(s,deps,str(row,'evidence_id'),'allocation_correction_plan',str(row,'consumer_id'));assertFrozenFifoPlan(s,str(row,'consumer_id'),p,planFact,plans);
    assertTwoFinancialApprovers(s,deps,approvalIds,'allocation_correction',proposalId,str(row,'approval_digest'),str(row,'requested_by'),[str(required(s.consumers[str(row,'consumer_id')]),'user_id'),...Object.values(s.earnings).filter(e=>plans.some(plan=>plan.mirror_id===e.mirror_id)).map(e=>str(e,'user_id'))]);
    const lotDeltas=new Map<string,string>(),mirrorDeltas:DomainRecord[]=[],kindDeltas=new Map<string,string>();let newlyConsumed='0';
    for(const plan of plans){const mid=str(plan,'mirror_id'),m=required(s.billingMirrors[mid]),before=effectiveParts(s,mid),after=new Map((plan.allocations as DomainRecord[]).map(a=>[str(a,'lot_id'),decimal(a.amount,p.ledgerScale)]));
        const ids=[...new Set([...before.keys(),...after.keys()])].sort();for(const lid of ids){const delta=subtract(after.get(lid)??'0',before.get(lid)??'0');if(new D(delta).isZero())continue;const lot=required(s.fundingLots[lid]);lotDeltas.set(lid,add(lotDeltas.get(lid)??'0',delta));kindDeltas.set(str(lot,'source_kind'),add(kindDeltas.get(str(lot,'source_kind'))??'0',delta));mirrorDeltas.push({mirror_id:mid,lot_id:lid,signed_delta:delta,source_kind:lot.source_kind!});}
        if(m.status==='held')newlyConsumed=add(newlyConsumed,str(object(m.amount),'amount'));
        const eligible=add(...(plan.allocations as DomainRecord[]).filter(a=>s.fundingLots[str(a,'lot_id')]?.source_kind==='paid').map(a=>str(a,'amount'))),earnings=Object.values(s.earnings).filter(e=>e.mirror_id===mid&&e.amount!==null);
        const corrections=(plan.corrected_earnings as DomainRecord[]|undefined)??[];assert(corrections.length===earnings.length&&new Set(corrections.map(c=>str(c,'earning_id'))).size===corrections.length,'ALLOCATION_EARNING_SET_MISMATCH');
        for(const e of earnings){const corrected=quantize(new D(eligible).minus(str(e,'deductions')).times(str(e,'share_ratio')).times(str(e,'weight')).toFixed(),p.ledgerScale,'down').amount;assert(new D(corrected).gte(0),'ALLOCATION_EARNING_NEGATIVE_BASE');const correction=(plan.corrected_earnings as DomainRecord[]|undefined)?.find(c=>c.earning_id===e.earning_id);assert(correction&&decimal(correction.corrected_amount,p.ledgerScale)===corrected,'ALLOCATION_EARNING_CORRECTION_REQUIRED');}
    }
    for(const [lid,delta] of lotDeltas){const l=required(s.fundingLots[lid]);assert(new D(str(l,'remaining')).minus(delta).gte(0)&&new D(str(l,'consumed')).plus(delta).gte(0),'ALLOCATION_CORRECTION_LOT_INSUFFICIENT');}
    const lines:JournalLine[]=[];for(const [kind,delta] of kindDeltas){if(new D(delta).isZero())continue;assert(['paid','bonus'].includes(kind),'ALLOCATION_SOURCE_INVALID');lines.push({owner:str(row,'consumer_id'),account:kind==='paid'?'prepaid_paid':'prepaid_bonus',normal:'credit',side:new D(delta).gt(0)?'debit':'credit',amount:new D(delta).abs().toFixed(),nonnegative:true});}
    if(new D(newlyConsumed).gt(0))lines.push({owner:'platform',account:'earned_revenue',normal:'credit',side:'credit',amount:newlyConsumed});
    if(lines.length){const j=postJournal(s,{businessKey:'allocation-correction/'+proposalId,kind:'allocation_correction',currency:p.currency,sourceId:proposalId,policyId:p.id,evidenceIds:[str(row,'evidence_id'),...plans.flatMap(plan=>strings(required(s.billingMirrors[str(plan,'mirror_id')]).evidence_ids))],simulation:s.demo,lines},deps);row.journal_id=j.journal_id!;}else row.journal_id=null;
    for(const [lid,delta] of lotDeltas){const l=required(s.fundingLots[lid]);l.remaining=subtract(str(l,'remaining'),delta);l.consumed=add(str(l,'consumed'),delta);}
    for(const delta of mirrorDeltas){const id=deps.id();s.adjustments[id]={adjustment_id:id,kind:'funding_allocation_delta',proposal_id:proposalId,...delta,consumer_id:row.consumer_id!,policy_id:p.id,reason_key:row.business_key!,evidence_ids:[row.evidence_id!],approval_ids:approvalIds,journal_id:row.journal_id!,created_at:deps.now(),simulation:s.demo};}
    row.status='applied';row.approval_ids=approvalIds;row.applied_at=deps.now();
    for(const plan of plans){const m=required(s.billingMirrors[str(plan,'mirror_id')]),parts=plan.allocations as DomainRecord[];m.eligible_paid=add(...parts.filter(a=>s.fundingLots[str(a,'lot_id')]?.source_kind==='paid').map(a=>str(a,'amount')));if(m.status==='held'){m.status='posted';m.allocation_state='allocated';m.journal_id=row.journal_id!;}m.allocation_correction_id=proposalId;
        for(const change of (plan.corrected_earnings as DomainRecord[]|undefined)??[]){const e=required(s.earnings[str(change,'earning_id')]);assert(e.mirror_id===m.mirror_id,'ALLOCATION_EARNING_SCOPE_MISMATCH');applyLinkedEarningDelta(s,deps,e,decimal(change.corrected_amount,p.ledgerScale),'allocation/'+proposalId,[str(row,'evidence_id')],approvalIds,p.id);}}
    return row;
 });
}
export function applyLinkedEarningDelta(s:PlatformState,deps:EngineDependencies,e:DomainRecord,corrected:string,reason:string,evidenceIds:string[],approvalIds:string[],policyId:string):DomainRecord {
 const p=financialPolicy(s,deps,policyId,str(e,'occurred_at'));assert(p.payload.adjustment_loss_account==='settled_adjustment_loss','ADJUSTMENT_LOSS_POLICY_REQUIRED');const prior=Object.values(s.adjustments).find(a=>a.original_earning_id===e.earning_id&&a.reason_key===reason);if(prior){assert(prior.corrected_amount===corrected,'LINKED_ADJUSTMENT_CONFLICT');return prior;}
 const current=add(str(object(e.amount),'amount'),...Object.values(s.adjustments).filter(a=>a.original_earning_id===e.earning_id&&typeof a.signed_delta==='string'&&a.journal_id!==null).map(a=>str(a,'signed_delta'))),delta=subtract(corrected,current),n=new D(delta).abs().toFixed(),id=deps.id(),sid=str(e,'supplier_id'),row:DomainRecord={adjustment_id:id,kind:'linked_earning_delta',original_earning_id:e.earning_id!,original_settlement_id:e.settlement_id??null,original_payout_ids:Object.values(s.payouts).filter(x=>x.status==='paid'&&Array.isArray(x.funding_sources)&&x.funding_sources.some(f=>{const ids=object(f).earning_ids;return Array.isArray(ids)&&ids.includes(e.earning_id!);})).map(x=>x.payout_id!),reason_key:reason,corrected_amount:corrected,signed_delta:delta,policy_id:p.id,supplier_id:sid,user_id:e.user_id!,evidence_ids:evidenceIds,approval_ids:approvalIds,journal_id:null,status:'no_effect',created_at:deps.now(),simulation:s.demo};
 if(new D(n).gt(0)){const negative=new D(delta).lt(0),settled=e.settlement_id!==null,lines:JournalLine[]=negative&&settled?[{owner:'platform',account:'settled_adjustment_loss',normal:'debit',side:'debit',amount:n},{owner:'platform',account:'supply_cost',normal:'debit',side:'credit',amount:n}]:[{owner:'platform',account:'supply_cost',normal:'debit',side:negative?'credit':'debit',amount:n},{owner:sid,account:'payable_pending',normal:'credit',side:negative?'debit':'credit',amount:n,nonnegative:true}];const j=postJournal(s,{businessKey:'linked-adjustment/'+id,kind:'financial_adjustment',currency:p.currency,sourceId:id,policyId:p.id,evidenceIds,approvalIds,simulation:s.demo,lines},deps);row.journal_id=j.journal_id!;row.status=negative&&settled?'posted_loss_recovery_review':'posted_pending';}s.adjustments[id]=row;return row;
}


export function consumedAllocationSnapshot(state:PlatformState,orderId:string,parts:DomainRecord[]):string {
 return digest({order_id:orderId,parts:parts.map(part=>{const a=required(state.allocations[str(part,'allocation_id')]),m=required(state.billingMirrors[str(a,'mirror_id')]);return {part,allocation:a,lot:required(state.fundingLots[str(a,'lot_id')]),mirror:m,earnings:Object.values(state.earnings).filter(e=>e.mirror_id===m.mirror_id),adjustments:Object.values(state.adjustments).filter(x=>x.mirror_id===m.mirror_id||x.allocation_id===a.allocation_id),refunds:Object.values(state.refunds).filter(r=>r.consumed_parts&&Array.isArray(r.consumed_parts)&&r.consumed_parts.some(p=>object(p).allocation_id===a.allocation_id)),chargebacks:Object.values(state.chargebacks).filter(c=>Array.isArray(c.allocation_parts)&&c.allocation_parts.some(p=>object(p).allocation_id===a.allocation_id))};})});
}
export function validateConsumedAllocationParts(state:PlatformState,deps:EngineDependencies,orderId:string,parts:DomainRecord[],amount:string,excludeId?:string):DomainRecord[] {
 const order=required(state.payments[orderId]),p=financialPolicy(state,deps,str(order,'policy_id'));assert(parts.length>0&&new Set(parts.map(a=>str(a,'allocation_id'))).size===parts.length,'CONSUMED_PARTS_REQUIRED');
 assert(new D(add(...parts.map(a=>decimal(a.amount,p.ledgerScale)))).eq(amount),'CONSUMED_PARTS_AMOUNT_MISMATCH');
 return parts.map(part=>{const a=required(state.allocations[str(part,'allocation_id')]),lot=required(state.fundingLots[str(a,'lot_id')]),m=required(state.billingMirrors[str(a,'mirror_id')]),n=decimal(part.amount,p.ledgerScale);
    assert(a.source_kind==='paid'&&lot.source_kind==='paid'&&lot.order_id===orderId&&a.consumer_id===order.consumer_id&&m.status==='posted'&&new D(n).gt(0),'CONSUMED_PART_SCOPE_MISMATCH');
    const effective=effectiveParts(state,str(m,'mirror_id')).get(str(a,'lot_id'))??'0',sameLot=Object.values(state.allocations).filter(x=>x.mirror_id===m.mirror_id&&x.lot_id===a.lot_id);assert(sameLot.length===1,'CONSUMED_ALLOCATION_AMBIGUOUS');
    const reserved=add(...Object.values(state.refunds).filter(r=>r.refund_id!==excludeId&&!['rejected','cancelled','definitively_not_refunded'].includes(String(r.status))&&Array.isArray(r.consumed_parts)).flatMap(r=>(r.consumed_parts as DomainRecord[]).filter(x=>x.allocation_id===a.allocation_id).map(x=>str(x,'amount'))),...Object.values(state.chargebacks).filter(r=>r.chargeback_id!==excludeId&&Array.isArray(r.allocation_parts)).flatMap(r=>(r.allocation_parts as DomainRecord[]).filter(x=>x.allocation_id===a.allocation_id).map(x=>str(x,'amount'))));
    assert(new D(reserved).plus(n).lte(effective),'CONSUMED_ALLOCATION_ALREADY_REVERSED');return {...part,mirror_id:a.mirror_id!,lot_id:a.lot_id!,source_kind:'paid'};
 });
}
export function reverseConsumedAllocationEarnings(state:PlatformState,deps:EngineDependencies,parts:DomainRecord[],reasonKey:string,evidenceIds:string[],approvalIds:string[],policyId:string):string[] {
 const p=financialPolicy(state,deps,policyId),mirrors=[...new Set(parts.map(a=>str(a,'mirror_id')))],adjustments:string[]=[];
 for(const mid of mirrors){const m=required(state.billingMirrors[mid]),n=add(...parts.filter(a=>a.mirror_id===mid).map(a=>str(a,'amount'))),prior=Object.values(state.adjustments).filter(a=>a.kind==='consumed_paid_reversal'&&a.mirror_id===mid);
    const old=prior.find(a=>a.reason_key===reasonKey);if(old){assert(old.amount===n,'CONSUMED_REVERSAL_CONFLICT');continue;}const total=add(...prior.map(a=>str(a,'amount')),n);assert(new D(total).lte(str(m,'eligible_paid')),'CONSUMED_REVERSAL_EXCEEDS_PAID');
    const remaining=subtract(str(m,'eligible_paid'),total),id=deps.id();state.adjustments[id]={adjustment_id:id,kind:'consumed_paid_reversal',mirror_id:mid,amount:n,reason_key:reasonKey,policy_id:p.id,allocation_parts:parts.filter(a=>a.mirror_id===mid),evidence_ids:evidenceIds,approval_ids:approvalIds,journal_id:null,created_at:deps.now(),simulation:state.demo};adjustments.push(id);
    for(const earning of Object.values(state.earnings).filter(e=>e.mirror_id===mid&&e.amount!==null)){const net=D.max(new D(remaining).minus(str(earning,'deductions')),0),corrected=earning.status==='excluded'&&new D(str(object(earning.amount),'amount')).isZero()?'0':quantize(net.times(str(earning,'share_ratio')).times(str(earning,'weight')).toFixed(),p.ledgerScale,'down').amount,a=applyLinkedEarningDelta(state,deps,earning,corrected,reasonKey,evidenceIds,approvalIds,policyId);adjustments.push(str(a,'adjustment_id'));}
 }
 return adjustments;
}

/** Signed delta only; original allocation/earning/statement/paid records remain immutable. */
export function buildLateAdjustment(state:PlatformState,deps:EngineDependencies,earningId:string,evidenceId:string,approvalIds:string[]):DomainRecord {
 return financialAtomic(state,s=>{
    const original=required(s.earnings[earningId]),fact=financialFact(s,deps,evidenceId,'financial_adjustment',earningId),p=financialPolicy(s,deps,str(original,'policy_id'),str(original,'occurred_at'));
    const corrected=decimal(fact.corrected_amount,p.ledgerScale),oldAmount=str(object(original.amount),'amount'),reasonKey=str(fact,'reason_key');
    const applied=add(...Object.values(s.adjustments).filter(a=>a.original_earning_id===earningId&&a.reason_key!==reasonKey&&a.journal_id!==null).map(a=>str(a,'signed_delta'))),delta=subtract(corrected,add(oldAmount,applied));
    assert(fact.original_policy_digest===original.policy_digest&&fact.original_settlement_id===original.settlement_id&&fact.original_earning_id===earningId,'ADJUSTMENT_ORIGINAL_MISMATCH');
    const business=digest({earningId,reasonKey}),prior=Object.values(s.adjustments).find(a=>a.business_key===business);
    if(prior){assert(prior.corrected_amount===corrected&&prior.fact_digest===digest(fact),'ADJUSTMENT_CONFLICT');return prior;}
    if(original.net_paid_basis!==null)assert(new D(corrected).lte(str(original,'net_paid_basis')),'ADJUSTMENT_EXCEEDS_NET_PAID');
    const snapshot=digest({earning_id:earningId,reason_key:reasonKey,corrected_amount:corrected,delta,policy_digest:p.digest,original_settlement_id:original.settlement_id});
    assertApprovalRecords(s,{ids:approvalIds,action:'financial_adjustment',subjectId:earningId,targetDigest:snapshot,requesterId:str(original,'user_id'),now:deps.now(),stage:'review'});
    const id=deps.id(),row:DomainRecord={adjustment_id:id,business_key:business,original_earning_id:earningId,original_settlement_id:original.settlement_id!,original_period:fact.original_period!,original_payout_ids:fact.original_payout_ids??[],supplier_id:original.supplier_id!,user_id:original.user_id!,policy_id:p.id,corrected_amount:corrected,fact_digest:digest(fact),signed_delta:delta,amount:policyMoney(p,delta),reason_key:reasonKey,evidence_ids:[evidenceId],approval_ids:approvalIds,status:new D(delta).lt(0)?'recovery_review':'pending_review',journal_id:null,created_at:deps.now(),simulation:s.demo};
    // Negative settled/paid deltas are NOT deducted from unrelated current balances.
    const n=new D(delta).abs().toFixed(),sid=str(original,'supplier_id');
    if(new D(n).gt(0)){
        const settled=original.settlement_id!==null;
        if(new D(delta).gt(0)) { const j=postJournal(s,{businessKey:'adjustment/'+business,kind:'financial_adjustment',currency:p.currency,sourceId:id,simulation:s.demo,policyId:p.id,evidenceIds:[evidenceId],lines:[{owner:'platform',account:'supply_cost',normal:'debit',side:'debit',amount:n},{owner:sid,account:'payable_pending',normal:'credit',side:'credit',amount:n,nonnegative:true}]},deps);row.journal_id=j.journal_id!;row.status='posted_pending'; }
        else if(!settled){const j=postJournal(s,{businessKey:'adjustment/'+business,kind:'financial_adjustment',currency:p.currency,sourceId:id,simulation:s.demo,policyId:p.id,evidenceIds:[evidenceId],lines:[{owner:sid,account:'payable_pending',normal:'credit',side:'debit',amount:n,nonnegative:true},{owner:'platform',account:'supply_cost',normal:'debit',side:'credit',amount:n}]},deps);row.journal_id=j.journal_id!;row.status='posted_pending_reversal';}
        else {const j=postJournal(s,{businessKey:'adjustment-loss/'+business,kind:'financial_adjustment',currency:p.currency,sourceId:id,simulation:s.demo,policyId:p.id,evidenceIds:[evidenceId],lines:[{owner:'platform',account:'settled_adjustment_loss',normal:'debit',side:'debit',amount:n},{owner:'platform',account:'supply_cost',normal:'debit',side:'credit',amount:n}]},deps);row.journal_id=j.journal_id!;row.status='posted_loss_recovery_review';}
    }
    s.adjustments[id]=row;return row;
 });
}
