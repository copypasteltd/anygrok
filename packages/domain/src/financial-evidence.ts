import type { DomainRecord, EngineDependencies, PlatformState } from './types.js';
import { assertApprovalRecords, assertEvidenceRecords, type EvidenceMethod } from './evidence-registry.js';
import { assert, digest, object, required, str, strings } from './utils.js';

/** Only service-registered, immutable typed facts enter builders. An approval is not a fact. */
export function financialFact(state: PlatformState, deps: EngineDependencies, id: string, kind: string, subjectId: string, targetDigest?: string): DomainRecord {
    const methods: EvidenceMethod[] = ['settlement_coverage','risk_clearance','related_party_clearance','stop_drain','financial_boundary','allocation_correction_plan','consumed_refund_plan','chargeback_plan'].includes(kind) ? ['provider_signature','native_http_verifier','independent_reconciliation'] : ['provider_signature','native_http_verifier'];
    const records = assertEvidenceRecords(state, { ids: [id], kind, subjectId, ...(targetDigest ? { targetDigest } : {}), ...(deps.environment ? { environment: deps.environment } : {}), now: deps.now(), allowSimulation: state.demo, methods });
    const e = required(records[0]); const p = object(e.payload);
    assert(e.payload_digest === digest(p) && e.simulation === state.demo, 'FINANCIAL_EVIDENCE_CORRUPT', 409);
    assert(!['usage_observation', 'aggregate_reconciliation', 'manual_approval'].includes(kind), 'ORIGINAL_FINANCIAL_FACT_REQUIRED', 503);
    return p;
}
export function assertTwoFinancialApprovers(state:PlatformState,deps:EngineDependencies,ids:string[],action:string,subjectId:string,targetDigest:string,requesterId:string,forbiddenReviewerIds:string[]=[]):void {
    const approvals=assertApprovalRecords(state,{ids,action,subjectId,targetDigest,requesterId,now:deps.now(),stage:'review'});
    const reviewers=new Set(approvals.flatMap(a=>strings(a.approved_by)));assert(reviewers.size>=2,'TWO_INDEPENDENT_APPROVERS_REQUIRED',403);assert(![...reviewers].some(id=>forbiddenReviewerIds.includes(id)),'BENEFICIARY_SELF_APPROVAL_FORBIDDEN',403);
}
export function financialAtomic<T>(state: PlatformState, build: (draft: PlatformState) => T): T {
    const draft = structuredClone(state); const result = build(draft); Object.assign(state, draft); return result;
}
export function financialCase(state: PlatformState, deps: EngineDependencies, subjectType: string, subjectId: string, reason: string, evidenceIds: string[] = []): DomainRecord {
    const key = digest({ subjectType, subjectId, reason });
    const old = Object.values(state.reconciliationCases).find(c => c.business_key === key); if (old) return old;
    const id = deps.id(); const row: DomainRecord = { case_id: id, business_key: key, status: 'open', subject_type: subjectType, subject_id: subjectId, reason_codes: [reason], evidence_refs: evidenceIds, manual_hold: true, revision: '1', created_at: deps.now(), simulation: state.demo };
    state.reconciliationCases[id] = row; return row;
}
export function assertCurrentFinancialRisk(state: PlatformState, supplierId: string): void {
    const supplier = required(state.suppliers[supplierId]);
    const owner = required(state.users[str(supplier, 'user_id')]);
    assert(supplier.status === 'active' && owner.status === 'active', 'SUPPLIER_RESTRICTED', 403);assert(supplier.risk_hold!==true&&supplier.payout_hold!==true&&supplier.manual_hold!==true,'RISK_HOLD');
    assert(!Object.values(state.risks).some(r => [supplierId, owner.id].includes(String(r.target_id)) && r.status !== 'resolved'), 'RISK_HOLD');
    assert(!Object.values(state.reconciliationCases).some(r => r.status !== 'resolved' && [supplierId, owner.id].includes(String(r.subject_id))), 'RECONCILIATION_HOLD');
    assert(!Object.values(state.chargebacks).some(r => r.supplier_id === supplierId && r.status !== 'resolved'), 'CHARGEBACK_HOLD');
}
