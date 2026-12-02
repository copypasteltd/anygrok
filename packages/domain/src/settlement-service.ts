import { Context } from './context.js';
import type { DomainRecord, EngineDependencies, EngineResult, PlatformState } from './types.js';
import { D, DEMO_IDS, add, demoMoney, decimal, subtract } from './money.js';
import { financialPolicy, policyMoney, quantize } from './financial-policy.js';
import { assertApprovalRecords } from './evidence-registry.js';
import { financialAtomic, financialFact, assertCurrentFinancialRisk } from './financial-evidence.js';
import { postJournal, type JournalLine } from './journal.js';
import { assert, bump, digest, object, required, str, strings, text, utc } from './utils.js';

function candidateManifest(s: PlatformState, batch: DomainRecord): DomainRecord[] {
    return Object.values(s.earnings).filter(e => (str(e,'occurred_at')>=batch.period_start!||Object.values(s.settlements).some(old=>old.status==='closed'&&old.settlement_id!==batch.settlement_id&&str(old,'period_start')<=str(e,'occurred_at')&&str(old,'period_end')>str(e,'occurred_at')))&&str(e, 'occurred_at') < batch.period_end! && (e.settlement_id === null || e.settlement_id === batch.settlement_id) && (e.amount === null || object(e.amount).currency_config_id === batch.currency_config_id)).sort((a,b) => str(a,'earning_id').localeCompare(str(b,'earning_id'))).map(e => ({ earning_id: e.earning_id!, supplier_id: e.supplier_id!, resource_id: e.resource_id!, binding_epoch: e.binding_epoch!, ownership_version_id: e.ownership_version_id ?? null, amount: e.amount!, occurred_at: e.occurred_at!, original_period_start:Object.values(s.settlements).find(old=>old.status==='closed'&&str(old,'period_start')<=str(e,'occurred_at')&&str(old,'period_end')>str(e,'occurred_at'))?.period_start??batch.period_start!,status: e.status!, policy_id: e.policy_id ?? null, journal_id: e.journal_id ?? null, evidence_ids: e.evidence_ids ?? [], revision: e.revision ?? '1' }));
}
function adjustmentManifest(s:PlatformState,batch:DomainRecord):DomainRecord[]{
 const candidates=candidateManifest(s,batch),earningIds=candidates.map(e=>e.earning_id);
 return Object.values(s.adjustments).filter(a=>{
    if(typeof a.signed_delta!=='string'||!a.original_earning_id||a.policy_id!==batch.policy_id)return false;
    const e=s.earnings[str(a,'original_earning_id')];if(!e||e.supplier_id!==a.supplier_id)return false;
    if(Object.values(s.settlementLines).some(l=>l.adjustment_id===a.adjustment_id&&l.settlement_id!==batch.settlement_id))return false;
    return earningIds.includes(e.earning_id!)||e.settlement_id!==null&&str(a,'created_at')<str(batch,'period_end');
 }).sort((a,b)=>str(a,'adjustment_id').localeCompare(str(b,'adjustment_id'))).map(a=>({adjustment_id:a.adjustment_id!,original_earning_id:a.original_earning_id!,original_settlement_id:a.original_settlement_id??null,supplier_id:a.supplier_id!,signed_delta:a.signed_delta!,policy_id:a.policy_id!,status:a.status!,journal_id:a.journal_id??null,evidence_ids:a.evidence_ids??[],approval_ids:a.approval_ids??[],created_at:a.created_at!}));
}
export function settlementManifest(s: PlatformState, batch: DomainRecord): DomainRecord {
 return { period_start: batch.period_start!, period_end: batch.period_end!, currency_config_id: batch.currency_config_id!, policy_id: batch.policy_id ?? null, policy_digest: batch.policy_digest ?? null, coverage_evidence_id: batch.coverage_evidence_id ?? null, evidence_watermark: batch.evidence_watermark!, candidates: candidateManifest(s, batch),adjustments:adjustmentManifest(s,batch) };
}
export function prepareSettlement(c: Context): EngineResult {
    const b = c.body, s = c.state, from = utc(b.period_start), to = utc(b.period_end);
    assert(from < to, 'INVALID_PERIOD', 422);
    const p = b.policy_id ? financialPolicy(s,c.deps,text(b.policy_id),to) : null;
    if (!p) { c.demo(); assert(b.currency_config_id === DEMO_IDS.currency && b.sharing_rule_version_id === DEMO_IDS.sharing, 'SETTLEMENT_POLICY_UNAPPROVED',503); }
    const currency = p?.currency ?? DEMO_IDS.currency;
    const previous = Object.values(s.settlements).find(r=>r.period_start===from && r.period_end===to && r.currency_config_id===currency);
    if (previous) return {status:200,body:c.project('Settlement',previous)};
    const id=c.id(), coverageId=p ? text(b.coverage_evidence_id) : null;
    if (p) {
        const coverage=financialFact(s,c.deps,coverageId!,'settlement_coverage',p.id);
        assert(coverage.period_start===from && coverage.period_end===to && coverage.policy_digest===p.digest && coverage.continuation===null && Array.isArray(coverage.gaps) && coverage.gaps.length===0 && coverage.debit_coverage==='individual_receipts' && coverage.cash_reconciliation==='matched', 'SETTLEMENT_COVERAGE_INCOMPLETE');
    }
    const row:DomainRecord={settlement_id:id,period_start:from,period_end:to,currency_config_id:currency,timezone_config_id:b.timezone_config_id ?? null,sharing_rule_version_id:b.sharing_rule_version_id ?? p?.id ?? null,policy_id:p?.id??null,policy_digest:p?.digest??null,coverage_evidence_id:coverageId,evidence_watermark:text(b.evidence_watermark),revision:'1',published_at:null,created_at:c.now,created_by:c.user.id,user_id:c.user.id,simulation:s.demo};
    const manifest=settlementManifest(s,row), candidates=manifest.candidates as DomainRecord[], adjustments=manifest.adjustments as DomainRecord[], held=candidates.filter(e=>e.status!=='eligible'),heldAdjustments=adjustments.filter(a=>a.journal_id===null&&!new D(str(a,'signed_delta')).isZero());
    for(const a of adjustments.filter(a=>a.journal_id!==null))assert(s.journals[str(a,'journal_id')]?.status==='posted','ADJUSTMENT_JOURNAL_REQUIRED');
    for(const e of candidates.filter(e=>e.status==='eligible')) {
        if(p) assert(e.policy_id===p.id && (object(e.amount).amount==='0' || e.journal_id && s.journals[str(e,'journal_id')]?.status==='posted'),'EARNING_FACT_REQUIRED');
        else assert(s.earnings[str(e,'earning_id')]?.simulation===true,'SIMULATED_FIXTURE_REQUIRED');
    }
    row.manifest=manifest; row.evidence_digest=digest(manifest); row.status=held.length||heldAdjustments.length?'blocked':'ready_for_review';
    row.earning_ids=candidates.filter(e=>e.status==='eligible').map(e=>e.earning_id!); row.held_candidate_ids=held.map(e=>e.earning_id!); row.adjustment_ids=adjustments.map(a=>a.adjustment_id!);row.supplier_ids=[...new Set([...candidates.map(e=>str(e,'supplier_id')),...adjustments.map(a=>str(a,'supplier_id'))])];
    const money=(n:string)=>p?policyMoney(p,n):{...demoMoney(n)};
    row.totals={gross:money(add(...candidates.filter(e=>e.amount!==null).map(e=>str(object(e.amount),'amount')))),adjustments:money(add(...adjustments.map(a=>str(a,'signed_delta')))),held:held.length||heldAdjustments.length?null:money('0'),available:money('0')};
    row.blocking_reasons=[...(held.length?['UNVERIFIED_USAGE_CANDIDATES_HELD']:[]),...(s.demo?['SIMULATION_ONLY']:[])]; s.settlements[id]=row;
    const op=c.operation('settlement_preview','settlement',id,{settlement_id:id}); c.done(op); return c.accepted(op);
}
export function reviewSettlement(c:Context):EngineResult {
    const row=required(c.state.settlements[c.input.params.id??'']);
    assert(row.created_by!==c.user.id,'SELF_APPROVAL_FORBIDDEN',403);
    assert(row.status==='ready_for_review' && row.revision===c.body.revision && row.evidence_digest===c.body.evidence_digest && row.evidence_watermark===c.body.evidence_watermark,'SETTLEMENT_SNAPSHOT_CONFLICT');
    assert(digest(settlementManifest(c.state,row))===row.evidence_digest,'SETTLEMENT_MANIFEST_CHANGED');
    const ids=strings(c.body.approval_ids); assertApprovalRecords(c.state,{ids,action:'settlement_publish',subjectId:str(row,'settlement_id'),targetDigest:str(row,'evidence_digest'),requesterId:str(row,'created_by'),now:c.now,stage:'review'});
    const op=c.operation('settlement_publish','settlement',str(row,'settlement_id'),{settlement_id:row.settlement_id!,approval_ids:ids,snapshot_digest:row.evidence_digest!,reviewer:c.user.id},str(row,'user_id'));
    row.approval_ids=ids;row.status='validating';row.approved_by=c.user.id;row.publish_operation_id=op.operation_id!;bump(row);return c.accepted(op);
}
export function publishSettlement(state:PlatformState,deps:EngineDependencies,batchId:string):DomainRecord {
    return financialAtomic(state,s=>{
        const row=required(s.settlements[batchId]);if(row.status==='closed')return row;
        assert(row.status==='validating' && row.published_at===null,'SETTLEMENT_STATE_CONFLICT');
        assert(digest(settlementManifest(s,row))===row.evidence_digest,'SETTLEMENT_MANIFEST_CHANGED');
        const ids=strings(row.approval_ids);assertApprovalRecords(s,{ids,action:'settlement_publish',subjectId:batchId,targetDigest:str(row,'evidence_digest'),requesterId:str(row,'created_by'),now:deps.now(),stage:'review'});
        const p=row.policy_id?financialPolicy(s,deps,str(row,'policy_id')):null;
        if(!p)assert(s.demo&&deps.demo,'FINANCIAL_POLICY_UNAPPROVED',503);
        if(p){const wait=p.payload.weekly_wait_seconds;assert(typeof wait==='number'&&Number.isSafeInteger(wait)&&wait>=0&&Date.parse(str(row,'period_end'))+wait*1000<=Date.parse(deps.now()),'SETTLEMENT_PERIOD_NOT_MATURE');}
        const evidenceIds=p?[str(row,'coverage_evidence_id')]:[];
        if(p) { const proof=financialFact(s,deps,evidenceIds[0]!,'settlement_coverage',p.id);assert(proof.cash_reconciliation==='matched' && proof.continuation===null && Array.isArray(proof.gaps) && proof.gaps.length===0,'SETTLEMENT_COVERAGE_INCOMPLETE'); }
        const statements:DomainRecord={};
        for(const sid of strings(row.supplier_ids)) {
            assertCurrentFinancialRisk(s,sid);
            let gross='0',held='0',available='0',adjustmentTotal='0',nonCashAdjustments='0';const frozenLines:DomainRecord[]=[];
            const batchAdjustments=strings(row.adjustment_ids??[]).map(id=>required(s.adjustments[id])).filter(a=>a.supplier_id===sid);
            for(const earningId of strings(row.earning_ids)) {
                const e=required(s.earnings[earningId]);if(e.supplier_id!==sid)continue;
                assert(e.status==='eligible' && e.settlement_id===null && !Object.values(s.settlementLines).some(l=>l.earning_id===earningId),'EARNING_ALREADY_SETTLED');
                if(p) { assert(e.policy_id===p.id && (object(e.amount).amount==='0' || e.journal_id && s.journals[str(e,'journal_id')]?.status==='posted'),'EARNING_FACT_REQUIRED'); }
                const relatedAdjustments=batchAdjustments.filter(a=>a.original_earning_id===earningId),pendingDelta=add(...relatedAdjustments.map(a=>{const j=a.journal_id?s.journals[str(a,'journal_id')]:null;return j?add(...(j.lines as DomainRecord[]).filter(l=>l.owner===sid&&l.account==='payable_pending').map(l=>l.side==='credit'?str(l,'amount'):'-'+str(l,'amount'))):'0';})),baseAmount=str(object(e.amount),'amount'),amount=add(baseAmount,pendingDelta);assert(new D(amount).gte(0),'SETTLEMENT_ADJUSTED_PENDING_NEGATIVE');const retained=p?quantize(new D(amount).times(str(p.payload,'reserve_fraction')).toFixed(),p.ledgerScale,'down').amount:'0', released=subtract(amount,retained), lines:JournalLine[]=[];
                if(new D(amount).gt(0))lines.push({owner:sid,account:'payable_pending',normal:'credit',side:'debit',amount,nonnegative:true});
                if(new D(retained).gt(0))lines.push({owner:sid,account:'payable_hold',normal:'credit',side:'credit',amount:retained,nonnegative:true});
                if(new D(released).gt(0))lines.push({owner:sid,account:'payable_available',normal:'credit',side:'credit',amount:released,nonnegative:true});
                let transferJournal:DomainRecord|null=null;if(lines.length)transferJournal=postJournal(s,{businessKey:'settlement/'+earningId,kind:'settlement',currency:str(row,'currency_config_id'),sourceId:earningId,simulation:s.demo,lines,...(p?{policyId:p.id,evidenceIds:[...new Set([...evidenceIds,...strings(e.evidence_ids),...relatedAdjustments.flatMap(a=>strings(a.evidence_ids))])]}:{})},deps);
                const money=(n:string)=>p?policyMoney(p,n):{...demoMoney(n)};
                const lid=deps.id(),line:DomainRecord={settlement_line_id:lid,settlement_id:batchId,earning_id:earningId,adjustment_id:null,resource_id:e.resource_id!,binding_epoch:e.binding_epoch!,amount:e.amount!,net_amount:money(amount),journal_id:transferJournal?.journal_id??null,adjustment_ids:relatedAdjustments.map(a=>a.adjustment_id!),held:money(retained),released:money(released),evidence_refs:e.evidence_ids??[],supplier_id:sid,user_id:e.user_id!,simulation:s.demo};s.settlementLines[lid]=line;frozenLines.push(structuredClone(line));
                if(new D(retained).gt(0)){const holdSeconds=p!.payload.reserve_hold_seconds;assert(typeof holdSeconds==='number'&&Number.isSafeInteger(holdSeconds)&&holdSeconds>=0,'RESERVE_HOLD_POLICY_UNAPPROVED');const hid=deps.id();s.reserveHolds[hid]={hold_id:hid,settlement_id:batchId,earning_id:earningId,supplier_id:sid,user_id:e.user_id!,policy_id:p!.id,policy_digest:p!.digest,currency_config_id:p!.currency,initial:retained,released:'0',release_after:new Date(Date.parse(str(row,'period_end'))+holdSeconds*1000).toISOString(),revision:'1',created_at:deps.now(),simulation:s.demo,evidence_ids:evidenceIds};}
                e.status='included_in_statement';e.settlement_id=batchId;gross=add(gross,baseAmount);held=add(held,retained);available=add(available,released);
            }
            for(const adjustment of batchAdjustments){
                const aid=str(adjustment,'adjustment_id'),eid=str(adjustment,'original_earning_id'),earning=required(s.earnings[eid]),delta=str(adjustment,'signed_delta');
                assert(!Object.values(s.settlementLines).some(l=>l.adjustment_id===aid),'ADJUSTMENT_ALREADY_SETTLED');
                const source=adjustment.journal_id?required(s.journals[str(adjustment,'journal_id')]):null;assert(source?.status==='posted'||new D(delta).isZero(),'ADJUSTMENT_FACT_REQUIRED');
                const pending=source?add(...(source.lines as DomainRecord[]).filter(l=>l.owner===sid&&l.account==='payable_pending').map(l=>l.side==='credit'?str(l,'amount'):'-'+str(l,'amount'))):'0',includedEarning=strings(row.earning_ids).includes(eid);
                let released='0',retained='0',transfer:DomainRecord|null=null;
                if(!includedEarning&&new D(pending).gt(0)){
                    assert(p,'FINANCIAL_POLICY_REQUIRED');retained=quantize(new D(pending).times(str(p.payload,'reserve_fraction')).toFixed(),p.ledgerScale,'down').amount;released=subtract(pending,retained);const lines:JournalLine[]=[{owner:sid,account:'payable_pending',normal:'credit',side:'debit',amount:pending,nonnegative:true}];
                    if(new D(retained).gt(0))lines.push({owner:sid,account:'payable_hold',normal:'credit',side:'credit',amount:retained,nonnegative:true});if(new D(released).gt(0))lines.push({owner:sid,account:'payable_available',normal:'credit',side:'credit',amount:released,nonnegative:true});
                    transfer=postJournal(s,{businessKey:'settlement-adjustment/'+aid,kind:'settlement_adjustment',currency:p.currency,sourceId:aid,policyId:p.id,evidenceIds:[...evidenceIds,...strings(adjustment.evidence_ids)],approvalIds:ids,simulation:s.demo,lines},deps);
                    if(new D(retained).gt(0)){const seconds=p.payload.reserve_hold_seconds;assert(typeof seconds==='number'&&Number.isSafeInteger(seconds)&&seconds>=0,'RESERVE_HOLD_POLICY_UNAPPROVED');const hid=deps.id();s.reserveHolds[hid]={hold_id:hid,settlement_id:batchId,earning_id:eid,adjustment_id:aid,supplier_id:sid,user_id:earning.user_id!,policy_id:p.id,policy_digest:p.digest,currency_config_id:p.currency,initial:retained,released:'0',release_after:new Date(Date.parse(str(row,'period_end'))+seconds*1000).toISOString(),journal_id:transfer.journal_id!,revision:'1',evidence_ids:[...evidenceIds,...strings(adjustment.evidence_ids)],created_at:deps.now(),simulation:s.demo};}
                    held=add(held,retained);available=add(available,released);
                }else if(!includedEarning&&new D(pending).lt(0))assert(false,'NEGATIVE_ADJUSTMENT_REQUIRES_ORIGINAL_PENDING_GROUP');
                if(!includedEarning&&new D(pending).isZero())nonCashAdjustments=add(nonCashAdjustments,delta);
                const money=(n:string)=>p?policyMoney(p,n):{...demoMoney(n)},lid=deps.id(),line:DomainRecord={settlement_line_id:lid,settlement_id:batchId,earning_id:null,adjustment_id:aid,original_earning_id:eid,original_settlement_id:adjustment.original_settlement_id??null,resource_id:earning.resource_id!,binding_epoch:earning.binding_epoch!,amount:money(delta),journal_id:transfer?.journal_id??source?.journal_id??null,source_journal_id:source?.journal_id??null,funds_effect:money(includedEarning?'0':D.max(pending,0).toFixed()),held:money(retained),released:money(released),evidence_refs:adjustment.evidence_ids??[],supplier_id:sid,user_id:earning.user_id!,simulation:s.demo};s.settlementLines[lid]=line;frozenLines.push(structuredClone(line));adjustmentTotal=add(adjustmentTotal,delta);
            }
            const money=(n:string)=>p?policyMoney(p,n):{...demoMoney(n)};
            const statement:DomainRecord={settlement_id:batchId,supplier_id:sid,period_start:row.period_start!,period_end:row.period_end!,status:'closed',published_at:deps.now(),lines:frozenLines,totals:{gross:money(gross),held:money(held),available:money(available),adjustments:money(adjustmentTotal),non_cash_adjustments:money(nonCashAdjustments)},blocking_reasons:s.demo?['SIMULATION_ONLY']:[],simulation:s.demo};
            statement.evidence_digest=digest(statement);statements[sid]=statement;
        }
        row.supplier_statements=statements;row.status='closed';row.published_at=deps.now();row.final_manifest_digest=digest({manifest:row.manifest,statements});bump(row);return row;
    });
}
export function releaseReserve(c:Context):EngineResult {
    const h=required(c.state.reserveHolds[c.input.params.id??'']),p=financialPolicy(c.state,c.deps,str(h,'policy_id')),amount=decimal(c.body.amount,p.ledgerScale);
    const replayKey=text(c.body.release_business_key),previous=Object.values(c.state.journals).find(j=>j.business_key==='reserve-release/'+replayKey);
    if(previous){const lines=previous.lines as DomainRecord[];assert(previous.source_id===h.hold_id&&lines[0]?.amount===amount,'IDEMPOTENCY_CONFLICT');return {status:200,body:{hold_id:h.hold_id,released:h.released,remaining:subtract(str(h,'initial'),str(h,'released')),revision:h.revision}};}
    const scope=digest({hold_id:h.hold_id,revision:h.revision,amount,policy_digest:h.policy_digest});
    assert(h.policy_digest===p.digest && new D(amount).gt(0) && new D(amount).lte(subtract(str(h,'initial'),str(h,'released'))) && str(h,'release_after')<=c.now,'RESERVE_RELEASE_AMOUNT_INVALID');
    assertCurrentFinancialRisk(c.state,str(h,'supplier_id'));
    assertApprovalRecords(c.state,{ids:strings(c.body.approval_ids),action:'reserve_release',subjectId:str(h,'hold_id'),targetDigest:scope,requesterId:str(h,'user_id'),now:c.now,stage:'review'});
    const proof=financialFact(c.state,c.deps,text(c.body.evidence_id),'risk_clearance',str(h,'supplier_id'),scope);
    assert(proof.hold_id===h.hold_id && proof.hold_revision===h.revision && proof.cash_available===amount && proof.risk_status==='clear','RESERVE_CONDITIONS_UNVERIFIED');
    const key=text(c.body.release_business_key),old=Object.values(c.state.journals).find(j=>j.business_key==='reserve-release/'+key);
    assert(!old,'RESERVE_RELEASE_ALREADY_APPLIED');
    postJournal(c.state,{businessKey:'reserve-release/'+key,kind:'reserve_release',currency:p.currency,sourceId:str(h,'hold_id'),simulation:c.state.demo,policyId:p.id,evidenceIds:[text(c.body.evidence_id)],approvalIds:strings(c.body.approval_ids),lines:[{owner:str(h,'supplier_id'),account:'payable_hold',normal:'credit',side:'debit',amount,nonnegative:true},{owner:str(h,'supplier_id'),account:'payable_available',normal:'credit',side:'credit',amount,nonnegative:true}]},c.deps);
    h.released=add(str(h,'released'),amount);bump(h);return {status:200,body:{hold_id:h.hold_id,released:h.released,remaining:subtract(str(h,'initial'),str(h,'released')),revision:h.revision}};
}
