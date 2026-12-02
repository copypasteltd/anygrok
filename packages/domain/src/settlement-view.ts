import { Context } from './context.js';
import type { DomainRecord } from './types.js';
import { add, demoMoney } from './money.js';
import { assert, digest, object, str } from './utils.js';
/** The final per-supplier statement is frozen; a preview is not released money. */
export function supplierSettlement(c: Context, batch: DomainRecord): DomainRecord {
    const supplierId=str(c.supplier(),'supplier_id');
    assert(Array.isArray(batch.supplier_ids)&&batch.supplier_ids.includes(supplierId),'NOT_FOUND',404);
    if(batch.published_at!==null && batch.supplier_statements){
        const final=object(object(batch.supplier_statements)[supplierId]);
        return {...structuredClone(final),revision:batch.revision!,evidence_watermark:'supplier-statement:'+str(final,'evidence_digest').slice(7)};
    }
    const ids=[...(Array.isArray(batch.earning_ids)?batch.earning_ids:[]),...(Array.isArray(batch.held_candidate_ids)?batch.held_candidate_ids:[])];
    const earnings=Object.values(c.state.earnings).filter(e=>e.supplier_id===supplierId&&ids.includes(e.earning_id!));
    const adjustments=Object.values(c.state.adjustments).filter(a=>a.supplier_id===supplierId&&Array.isArray(batch.adjustment_ids)&&batch.adjustment_ids.includes(a.adjustment_id!));
    const confirmed=earnings.filter(e=>e.amount!==null&&['eligible','included_in_statement'].includes(str(e,'status'))),unknown=earnings.some(e=>e.amount===null||e.status==='evidence_pending');
    const money=(n:string)=>{const sample=confirmed[0]?.amount??adjustments.find(a=>a.amount)?.amount??object(batch.totals).gross;return sample?{...object(sample),amount:n}:c.state.demo?{...demoMoney(n)}:null;};
    const snapshot={supplier_id:supplierId,period_start:batch.period_start!,period_end:batch.period_end!,earnings:earnings.map(e=>({earning_id:e.earning_id!,amount:e.amount!,status:e.status!})),adjustments:adjustments.map(a=>({adjustment_id:a.adjustment_id!,signed_delta:a.signed_delta!,status:a.status!}))},d=digest(snapshot);
    return {settlement_id:batch.settlement_id!,period_start:batch.period_start!,period_end:batch.period_end!,status:unknown?'blocked':'collecting',published_at:null,revision:batch.revision!,simulation:c.state.demo,evidence_digest:d,evidence_watermark:'supplier-preview:'+d.slice(7),totals:{gross:money(add(...confirmed.map(e=>str(object(e.amount),'amount')))),adjustments:money(add(...adjustments.map(a=>str(a,'signed_delta')))),held:unknown?null:money('0'),available:money('0')},blocking_reasons:[...(unknown?['UNVERIFIED_USAGE_CANDIDATES_HELD']:[]),...(c.state.demo?['SIMULATION_ONLY']:[])]};
}
