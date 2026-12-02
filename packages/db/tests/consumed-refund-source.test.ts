import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {expect,test} from 'vitest';
import {applyFinancialOutcome,approveConsumedRefund,claimFinancialJob,digest,object,policyMoney,str,type DomainRecord,type PlatformState} from '@anygrok/domain';
import {canonicalJson} from '../src/json.js';
import {VerifierPersistencePort,signNormalizedUnit,type NormalizedUnit} from '../src/normalized-unit.js';
import {replayAuthoritativeProposal,type VerifiedCommandProposal,type VerifierServiceOptions} from '../src/normalized-verifier-service.js';
import {validateFinancialSources,type TrustedEvidenceLookup,type TrustedNormalizedEvidence} from '../src/normalized-source-validation.js';
import {normalizedDigest} from '../src/normalized-validation.js';
import type {RelationalTransaction} from '../src/relational.js';
import {consumedRefundFixture as fixture} from './fixtures/consumed-refund-source.js';

type Fixture=ReturnType<typeof fixture>;
type Transition=ReturnType<Fixture['consumed']>;
function fakeTx(unit:NormalizedUnit){
  const calls:{sql:string;values:unknown[]}[]=[];
  const tx:RelationalTransaction={async $executeRaw(q,...values){calls.push({sql:q.join('?'),values});return 1;},async $queryRaw<T>(q:TemplateStringsArray,...values:unknown[]):Promise<T>{calls.push({sql:q.join('?'),values});return [{unit_digest:unit.digest.slice(7),state_digest:unit.stateDigest.slice(7)}] as T;}};
  return{tx,calls};
}
function port(f:Fixture,t:{before:PlatformState;after:PlatformState;at:string},lookup:TrustedEvidenceLookup=f.lookup){
  const unit=f.unit(t.before,t.after),keys=generateKeyPairSync('ed25519'),db=fakeTx(unit),signed=signNormalizedUnit(unit,{issuer:'synthetic-refund-verifier',keyId:'v1',privateKey:keys.privateKey});
  const verifier=new VerifierPersistencePort(db.tx,[{issuer:signed.issuer,keyId:signed.keyId,environment:'synthetic',publicKey:keys.publicKey}],'synthetic',lookup,async()=>({before:t.before,after:t.after,now:t.at}));
  return{unit,signed,db,verifier};
}
function sourcePatch(f:Fixture,id:string,patch:Partial<TrustedNormalizedEvidence>):TrustedEvidenceLookup{return async key=>key===id?{...structuredClone(f.rows.get(id)!),...patch}:f.lookup(key);}
async function rejectSource(f:Fixture,t:Transition,lookup:TrustedEvidenceLookup=f.lookup){
  const p=port(f,t,lookup);await expect(p.verifier.persist(p.signed)).rejects.toThrow(/consumed-|CONSUMED_|original-correction|APPROV|sourceEvidence|SELF_APPROVAL|BENEFICIARY/);expect(p.db.calls).toEqual([]);
}
function reproject(state:PlatformState){
  for(const account of Object.values(state.ledgerAccounts))account.balance='0';
  const balances=new Map<string,bigint>(),scale=1000000000000n;
  const units=(n:string)=>{const [whole,fraction='']=n.split('.');return BigInt(whole!)*scale+BigInt(fraction.padEnd(12,'0'));};
  for(const journal of Object.values(state.journals))for(const line of journal.lines as DomainRecord[]){const key=JSON.stringify([line.owner,line.account,journal.currency]);balances.set(key,(balances.get(key)??0n)+(line.side===line.normal?units(String(line.amount)):-units(String(line.amount))));}
  for(const[key,n]of balances){const negative=n<0n,raw=(negative?-n:n).toString().padStart(13,'0'),whole=raw.slice(0,-12),frac=raw.slice(-12).replace(/0+$/,'');state.ledgerAccounts[key]!.balance=(negative?'-':'')+whole+(frac?'.'+frac:'');}
}
function adjustment(t:Transition):DomainRecord{return Object.values(t.after.adjustments).find(a=>a.kind==='linked_earning_delta')!;}

for(const stage of ['none','eligible','settled','paid'] as const)test('real consumed refund '+stage+' sources produce a typed unit and independently persist without subtract',async()=>{
  const f=fixture(),t=f.consumed('2',stage),before=canonicalJson(t.before.fundingLots),p=port(f,t);
  expect(t.after.journals[t.journalId]!.evidence_ids).toEqual([t.planId,t.paymentId]);
  expect(Object.values(t.after.operations).filter(o=>o.kind==='native_subtract')).toEqual([]);
  expect(canonicalJson(t.after.fundingLots)).toBe(before);
  expect(p.unit.changes.some(c=>c.table==='refund_cases'&&c.row.id===t.refundId)).toBe(true);
  expect(p.unit.changes.some(c=>c.table==='journals'&&c.row.id===t.journalId&&c.row.source_type==='consumed_refund_control')).toBe(true);
  expect((await validateFinancialSources(t.before,t.after,'synthetic',t.at,f.lookup)).map(e=>e.id).sort()).toEqual([t.planId,t.paymentId].sort());
  await expect(p.verifier.persist(p.signed)).resolves.toBeUndefined();expect(p.db.calls.map(c=>c.sql)).toEqual([expect.stringContaining('INSERT INTO anygrok_business.normalized_prepared_units'),expect.stringContaining('SELECT unit_digest,state_digest')]);
  if(stage!=='none'){const a=adjustment(t);expect(a.signed_delta).toBe('-1');expect(p.unit.changes.some(c=>c.table==='financial_adjustments'&&c.row.id===a.adjustment_id&&c.row.delta==='-1')).toBe(true);expect(a.status).toBe(stage==='eligible'?'posted_pending':'posted_loss_recovery_review');}
  expect(t.after.earnings).toEqual(t.before.earnings);expect(t.after.settlements).toEqual(t.before.settlements);expect(t.after.payouts).toEqual(t.before.payouts);
});

test('authoritative consumed_refund_approve replay reaches real normalized persistence with frozen generated IDs',async()=>{
  const f=fixture(),t=f.consumed('2','eligible'),unit=f.unit(t.before,t.after),keys=generateKeyPairSync('ed25519');
  const proposal:VerifiedCommandProposal={id:unit.id,environment:'synthetic',expectedRevision:'0',expectedStateDigest:unit.stateDigest,kind:'consumed_refund_approve',subjectId:t.refundId,evidenceId:null,evidenceIds:[t.planId,t.paymentId],actorSessionId:null,operationId:null,input:{params:{},query:{},headers:{},body:{approval_ids:t.approvalIds}},generatedIds:t.generatedIds,occurredAt:t.at,expiresAt:unit.expiresAt};
  const options:VerifierServiceOptions={environment:'synthetic',serviceToken:'synthetic-only',signer:{issuer:'synthetic-replay',keyId:'v1',...keys},trustedSourceIssuers:[],trustedCommandIssuers:[],transaction:async fn=>fn({} as never),readSnapshot:async()=>({state:t.before,revision:'0'}),lookup:f.lookup,loadProposal:async()=>proposal,persistProposal:async()=>{},now:()=>t.at};
  const replay=await replayAuthoritativeProposal(options,unit);expect(normalizedDigest(replay.after)).toBe(unit.stateDigest);
  const db=fakeTx(unit),signed=signNormalizedUnit(unit,options.signer);await expect(new VerifierPersistencePort(db.tx,[{issuer:options.signer.issuer,keyId:options.signer.keyId,environment:'synthetic',publicKey:keys.publicKey}],'synthetic',f.lookup,u=>replayAuthoritativeProposal(options,u)).persist(signed)).resolves.toBeUndefined();expect(db.calls).toHaveLength(2);
});

for(const kind of ['plan','payment'] as const)test('expired independent '+kind+' receipt rejects before any prepared SQL',async()=>{const f=fixture(),t=f.consumed(),id=kind==='plan'?t.planId:t.paymentId;await rejectSource(f,t,sourcePatch(f,id,{expiresAt:t.at}));});

test('aggregate caller verified flags never substitute independent original registry authority',async()=>{
  const f=fixture(),t=f.consumed();Object.assign(t.after.refunds[t.refundId]!,{source_verified:true,approved:true,consumed_plan_verified:true});
  const lookup:TrustedEvidenceLookup=async id=>id===t.planId?undefined:f.lookup(id);await rejectSource(f,t,lookup);
});

test('independent valid payment for another order cannot authorize this refund',async()=>{
  const f=fixture(),t=f.consumed();await rejectSource(f,t,sourcePatch(f,t.paymentId,{subjectId:randomUUID()}));
});

test('registry payment payload substitution with a fresh digest still fails exact aggregate source binding',async()=>{
  const f=fixture(),t=f.consumed(),payload={...f.rows.get(t.paymentId)!.payload,transaction_id:'wrong-original'};
  await rejectSource(f,t,sourcePatch(f,t.paymentId,{payload,payloadDigest:digest(payload)}));
});

test('domain preparation rejects a plan naming the wrong original payment transaction',()=>{
  const f=fixture(),{payment}=f.consume(),plan=f.plan(payment,'2',{original_transaction_id:'wrong-original'});
  expect(()=>f.prepare(payment,'2',plan)).toThrow(/CONSUMED_REFUND_RECEIPT_MISMATCH/);expect(Object.values(f.state.refunds)).toEqual([]);
});

test('domain approval rejects stale consumed allocation snapshot without any refund journal',()=>{
  const f=fixture(),{payment}=f.consume(),refund=f.prepare(payment),approvalIds=f.dualReview(refund);f.state.fundingLots[Object.keys(f.state.fundingLots)[0]!]!.available_from='2026-12-02T07:00:00.000Z';
  expect(()=>approveConsumedRefund(f.state,f.deps,str(refund,'refund_id'),approvalIds)).toThrow(/CONSUMED_REFUND_SNAPSHOT_CHANGED/);expect(Object.values(f.state.journals).filter(j=>j.kind==='consumed_refund_control')).toEqual([]);
});

test('refund approved amount cannot be replaced after the plan was reviewed',async()=>{
  const f=fixture(),t=f.consumed();t.after.refunds[t.refundId]!.requested_amount=policyMoney(f.policy,'3');await rejectSource(f,t);
});

test('balanced platform loss journal with the wrong exact total rejects despite valid receipts and approvals',async()=>{
  const f=fixture(),t=f.consumed();for(const line of t.after.journals[t.journalId]!.lines as DomainRecord[])line.amount='3';reproject(t.after);await rejectSource(f,t);
});

test('loss may not be hidden as another platform account',async()=>{
  const f=fixture(),t=f.consumed(),line=(t.after.journals[t.journalId]!.lines as DomainRecord[]).find(l=>l.side==='debit')!,oldKey=JSON.stringify([line.owner,line.account,f.policy.currency]),account=t.after.ledgerAccounts[oldKey]!;line.account='other_loss';delete t.after.ledgerAccounts[oldKey];account.code='other_loss';t.after.ledgerAccounts[JSON.stringify([line.owner,line.account,f.policy.currency])]=account;reproject(t.after);await rejectSource(f,t);
});

test('approval identities must remain two distinct active reviewers independent of the beneficiary',async()=>{
  const f=fixture(),t=f.consumed();t.after.approvals[t.approvalIds[1]!]!.approved_by=[f.reviewer.id];await rejectSource(f,t);
});

test('beneficiary supplied approval identity and caller flags cannot authorize consumed loss',async()=>{
  const f=fixture(),t=f.consumed();t.after.approvals[t.approvalIds[1]!]!.approved_by=[f.consumer.id];t.after.refunds[t.refundId]!.approved=true;await rejectSource(f,t);
});

test('allocation part replacement is rejected even when refund amount stays unchanged',async()=>{
  const f=fixture(),t=f.consumed();(t.after.refunds[t.refundId]!.consumed_parts as DomainRecord[])[0]!.allocation_id=randomUUID();await rejectSource(f,t);
});

test('eligible linked adjustment cannot use another original earning or an unowned refund plan',async()=>{
  const f=fixture(),t=f.consumed('2','eligible'),a=adjustment(t);a.original_earning_id=randomUUID();await rejectSource(f,t);
});

test('a valid consumed plan does not bypass an unrelated generic adjustment source assertion',async()=>{
  const f=fixture(),t=f.consumed('2','eligible'),a=adjustment(t);a.reason_key='unrelated-adjustment';await rejectSource(f,t);
});

test('linked refund adjustment must retain the exact producer delta and amount',async()=>{
  const f=fixture(),t=f.consumed('2','eligible'),a=adjustment(t);a.signed_delta='-2';await rejectSource(f,t);
});

test('paid earning recovery must preserve exact original payout references',async()=>{
  const f=fixture(),t=f.consumed('2','paid'),a=adjustment(t);expect(a.original_payout_ids).toHaveLength(1);a.original_payout_ids=[];await rejectSource(f,t);
});

test('unchanged plan can be retried idempotently without another control journal or native debit',()=>{
  const f=fixture(),t=f.consumed('2','eligible'),before=canonicalJson(f.state);approveConsumedRefund(f.state,f.deps,t.refundId,t.approvalIds);expect(canonicalJson(f.state)).toBe(before);expect(claimFinancialJob(f.state,f.deps,str(f.state.refunds[t.refundId]!,'operation_id')).kind).toBe('send_once');expect(claimFinancialJob(f.state,f.deps,str(f.state.refunds[t.refundId]!,'operation_id')).kind).toBe('query_original');
});

test('real unused principal refund still validates its exact original subtract proof',async()=>{
  const f=fixture(),t=f.unconsumed();await expect(validateFinancialSources(t.before,t.after,'synthetic',t.at,f.lookup)).resolves.toHaveLength(1);
});

test('consumed plan in an unconsumed refund cannot replace its native subtract source',async()=>{
  const f=fixture(),t=f.unconsumed(),unrelated=f.evidence('consumed_refund_plan',str(t.after.refunds[t.refundId]!,'order_id'),{verified:true});t.after.journals[t.journalId]!.evidence_ids=[unrelated];
  await expect(validateFinancialSources(t.before,t.after,'synthetic',t.at,f.lookup)).rejects.toThrow(/original-subtract-receipt/);
});

test('unconsumed subtract must prove the original operation and exact native amount',async()=>{
  const f=fixture(),t=f.unconsumed(),source=f.rows.get(t.proof)!,payload={...source.payload,native_amount:'3'};
  for(const state of [t.before,t.after])Object.assign(state.evidenceRecords[t.proof]!,{payload:structuredClone(payload),payload_digest:digest(payload)});
  const lookup=sourcePatch(f,t.proof,{payload,payloadDigest:digest(payload)});await expect(validateFinancialSources(t.before,t.after,'synthetic',t.at,lookup)).rejects.toThrow(/verified-original-subtract-amount-scope/);
});

test('matching aggregate and registry still require the original received payment conclusion',async()=>{
  const f=fixture(),t=f.consumed(),payload={...f.rows.get(t.paymentId)!.payload,conclusion:'pending'};
  for(const state of [t.before,t.after])Object.assign(state.evidenceRecords[t.paymentId]!,{payload:structuredClone(payload),payload_digest:digest(payload)});
  await rejectSource(f,t,sourcePatch(f,t.paymentId,{payload,payloadDigest:digest(payload)}));
});

test('original payment owner must match refund and consumer identity',async()=>{
  const f=fixture(),t=f.consumed();t.after.payments[str(t.payment,'order_id')]!.user_id=f.supplier.id;await rejectSource(f,t);
});

test('adding an unrelated correction receipt cannot bypass exact consumed plan adjustment scope',async()=>{
  const f=fixture(),t=f.consumed('2','eligible'),a=adjustment(t),extra=f.evidence('financial_adjustment',str(a,'adjustment_id'),{approved:true});
  t.after.evidenceRecords[extra]=structuredClone(f.state.evidenceRecords[extra]!);t.after.journals[str(a,'journal_id')]!.evidence_ids=[t.planId,t.paymentId,extra];await rejectSource(f,t);
});


test.each(['revoked-original','wrong-original-tx','changed-plan','prepared-amount','intent-rebound','new-risk-hold'] as const)('fresh consumed refund send rejects %s before changing fences or original funds',kind=>{
  const f=fixture(),t=f.consumed('2','eligible'),refund=f.state.refunds[t.refundId]!,op=f.state.operations[str(refund,'operation_id')]!;
  if(kind==='revoked-original')Object.assign(f.state.evidenceRecords[t.paymentId]!,{status:'revoked',revoked_at:t.at});
  if(kind==='wrong-original-tx'){const e=f.state.evidenceRecords[t.paymentId]!,payload={...object(e.payload),transaction_id:'different-original'};Object.assign(e,{payload,payload_digest:digest(payload)});}
  if(kind==='changed-plan'){const e=f.state.evidenceRecords[t.planId]!,payload={...object(e.payload),amount:policyMoney(f.policy,'3')};Object.assign(e,{payload,payload_digest:digest(payload)});}
  if(kind==='prepared-amount'){refund.requested_amount=policyMoney(f.policy,'3');object(op.intent).amount=refund.requested_amount;op.intent_digest=digest(op.intent);}
  if(kind==='intent-rebound'){object(op.intent).original_transaction_id='different-original';op.intent_digest=digest(op.intent);}
  if(kind==='new-risk-hold')f.state.risks.synthetic={status:'open',target_id:refund.consumer_id!};
  const snapshot=canonicalJson(f.state);expect(()=>claimFinancialJob(f.state,f.deps,str(op,'operation_id'))).toThrow(kind==='new-risk-hold'?/^REFUND_CURRENT_HOLD$/:/CONSUMED_REFUND_|EVIDENCE_EXPIRED_OR_REVOKED/);
  expect(canonicalJson(f.state)).toBe(snapshot);expect(op.send_fence).toBe('0');expect(op.remote_effect).toBe('not_sent');expect(Object.values(f.state.operations).filter(o=>o.kind==='native_subtract')).toEqual([]);
});

test('unknown consumed refund retains original query recovery after source revocation and a later risk hold',()=>{
  const f=fixture(),t=f.consumed('2','paid'),id=str(f.state.refunds[t.refundId]!,'operation_id'),claim=claimFinancialJob(f.state,f.deps,id);expect(claim.kind).toBe('send_once');
  applyFinancialOutcome(f.state,f.deps,id,{kind:'unknown',send_fence:str(claim,'send_fence')});Object.assign(f.state.evidenceRecords[t.paymentId]!,{status:'revoked',revoked_at:f.deps.now()});f.state.risks.synthetic={status:'open',target_id:f.consumer.consumerId!};
  const snapshot=canonicalJson(f.state),again=claimFinancialJob(f.state,f.deps,id);expect(again.kind).toBe('query_original');expect(again.intent).toEqual(claim.intent);expect(again.send_fence).toBe(claim.send_fence);expect(canonicalJson(f.state)).toBe(snapshot);
});

