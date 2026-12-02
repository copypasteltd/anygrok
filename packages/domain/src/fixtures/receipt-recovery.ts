import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {revenueOutcomeFixture} from './revenue-outcome.js';
import type {EvidenceInput,EvidenceAuthority} from '../evidence-registry.js';
import type {DomainRecord,JsonValue} from '../types.js';
import {canonical,digest,object,str} from '../utils.js';
import {signedReceiptEvidenceId,receiptInboxKey} from '../receipt-identity.js';
import {applyTrustedReceiptTransition} from '../trusted-receipt.js';
import {replayHeldReceipt,type IndependentlyResolvedReceipt} from '../receipt-recovery.js';

/** Uses the actual revenue-outcome funding/debit/attempt builders to issue proofs, then restores the pre-arrival state. */
export function receiptRecoveryFixture(options:{funded?:boolean;outcome?:string}={}){
 const f=revenueOutcomeFixture();if(options.funded!==false)f.fund();f.binding();
 const before=structuredClone(f.state),requestId=f.debit(),attempt=f.makeAttempt(requestId,{extra:{outcome:options.outcome??'succeeded'}});
 f.recordAttempt(attempt);f.basis(requestId,[attempt]);
 const issued=Object.values(f.state.evidenceRecords).filter(row=>!before.evidenceRecords[str(row,'evidence_id')]);
 const issuer='receipt-recovery-independent-verifier',instance='outcome_instance',epoch='1',environment='synthetic';
 const ids=new Map(issued.map(row=>[str(row,'evidence_id'),signedReceiptEvidenceId(issuer,environment,'recovery/'+str(row,'kind'),str(row,'kind'),instance,epoch)]));
 function replace(value:JsonValue):JsonValue {if(typeof value==='string')return ids.get(value)??value;if(Array.isArray(value))return value.map(replace);if(value!==null&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,replace(v)]));return value;}
 const originals=new Map<string,{signature:Buffer;receipt:string}>(),proofs=new Map<string,IndependentlyResolvedReceipt>();
 // Synthetic test-only signing material, not a production credential. Verifier holds only the original issued bytes.
 const signingKey=Buffer.from('receipt-recovery-fixture-offline-signing-material');
 for(const row of issued){
  const kind=str(row,'kind'),payload=object(replace(object(row.payload))),eventId='recovery/'+kind,evidence:EvidenceInput={evidence_id:ids.get(str(row,'evidence_id'))!,kind,subject_id:str(row,'subject_id'),target_digest:digest(payload),payload,environment,instance,epoch,issued_at:str(row,'issued_at'),expires_at:str(row,'expires_at'),source_ref:'recovery-original/'+kind,simulation:false};
  const receipt=canonical({kind,subject_id:evidence.subject_id,target_digest:evidence.target_digest,payload,payload_digest:digest(payload),environment,instance,epoch,issued_at:evidence.issued_at,expires_at:evidence.expires_at,source_ref:evidence.source_ref,simulation:false});
  originals.set(evidence.source_ref,{receipt,signature:createHmac('sha256',signingKey).update(receipt).digest()});
  proofs.set(kind,{evidence,eventId,rawDigest:digest({issuer,event_id:eventId,evidence_id:evidence.evidence_id,receipt:JSON.parse(receipt)})});
 }
 Object.assign(f.state,before);let idCalls=0,verifyCalls=0;f.deps.id=()=>{idCalls++;return randomUUID();};
 const authority:EvidenceAuthority={authorityId:issuer,method:'native_http_verifier',environment,instance,epoch,allowedKinds:[...proofs.keys()],verify:receipt=>{verifyCalls++;const original=originals.get(String(receipt.source_ref));return!!original&&timingSafeEqual(createHmac('sha256',signingKey).update(canonical(receipt)).digest(),original.signature);}};
 const proof=(kind:string)=>structuredClone(proofs.get(kind)!);
 const key=(kind:string)=>receiptInboxKey(issuer,environment,proof(kind).eventId,instance,epoch);
 const apply=(kind:string)=>applyTrustedReceiptTransition(f.state,f.deps,{...proof(kind),authority});
 const replay=(kind:string)=>replayHeldReceipt(f.state,f.deps,key(kind),proof(kind),authority);
 const support=()=>{for(const kind of ['attempt_metering','supply_eligibility','related_party_clearance'])apply(kind);};
 const full=()=>{support();apply('native_debit_receipt');apply('attempt_receipt');return apply('revenue_basis');};
 const scope={authorityId:issuer,environment,instance,epoch};
 return{...f,requestId,attemptId:str(attempt,'attempt_id'),authority,scope,proof,key,apply,replay,support,full,counts:()=>({idCalls,verifyCalls})};
}
