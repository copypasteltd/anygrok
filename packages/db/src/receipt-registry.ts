import {createHash,randomUUID} from 'node:crypto';
import {StoreError} from './errors.js';
import {receiptOriginalScopeKey} from '@anygrok/domain';
import {canonicalJson} from './json.js';
import type {RelationalTransaction} from './relational.js';
import {verifyRawEvidenceReceipt,type RawReceiptAuthority} from './normalized-source-port.js';
import type {TrustedNormalizedEvidence} from './normalized-source-validation.js';

export interface OriginalReceiptInput {
 rawBody:Uint8Array;signature:string;environment:string;authorities:readonly RawReceiptAuthority[];now:string;
}
export type OriginalReceiptResult =
 | {status:'accepted';evidenceId:string;digest:string;originalAck:boolean}
 | {status:'conflict';evidenceId:string;digest:string;reason:ReceiptConflictReason};
export type ReceiptConflictReason = 'original_event_conflict'|'registry_event_conflict'|'registry_identity_conflict'|'registry_source_conflict';

interface RegistryFact {
 id:string;kind:string;subject_id:string;environment:string;instance_ref:string|null;epoch:string|null;issuer:string;
 verification_method:TrustedNormalizedEvidence['method'];source_ref:string;payload_digest:string;target_digest:string;
 raw_digest:string|null;event_id:string|null;issued_at:Date|string;expires_at:Date|string;revoked_at:Date|string|null;
}
interface OriginalFact extends Omit<RegistryFact,'id'|'revoked_at'|'raw_digest'|'event_id'> {
 evidence_id:string;raw_digest:string;event_id:string;raw_body_base64:string;signature:string;key_id:string;registered_at:Date|string;
}
export interface OriginalReceiptEnvelope {
 rawBody:Uint8Array;signature:string;evidenceId:string;digest:string;rawDigest:string;targetDigest:string;
 issuer:string;environment:string;instance:string|null;epoch:string|null;eventId:string;kind:string;subjectId:string;
 sourceRef:string;keyId:string;method:TrustedNormalizedEvidence['method'];issuedAt:string;expiresAt:string;registeredAt:string;
}
const iso=(value:Date|string):string=>new Date(value).toISOString();
function sameFact(r:RegistryFact,e:TrustedNormalizedEvidence):boolean {
 return r.id===e.id&&r.kind===e.kind&&r.subject_id===e.subjectId&&r.environment===e.environment&&
  r.instance_ref===e.instance&&r.epoch===e.epoch&&r.issuer===e.issuer&&r.verification_method===e.method&&
  r.source_ref===e.sourceRef&&r.payload_digest===e.payloadDigest.slice(7)&&r.target_digest===e.targetDigest?.slice(7)&&
  r.raw_digest===e.rawDigest?.slice(7)&&r.event_id===e.eventId&&iso(r.issued_at)===iso(e.issuedAt)&&
  iso(r.expires_at)===iso(e.expiresAt)&&r.revoked_at===e.revokedAt;
}

/**
 * Verifier-only, caller-owned transaction. Return conflict (do not throw it) so the caller can
 * COMMIT quarantine before sending HTTP 409. Invalid signatures/schemas still fail closed.
 * An ACK is the immutable historical ACK, never new evidence authorization or a renewed TTL.
 */
export async function persistOriginalReceiptEnvelope(tx:RelationalTransaction,input:OriginalReceiptInput):Promise<OriginalReceiptResult> {
 // Snapshot caller-owned mutable memory before the first await; verify these exact bytes.
 const raw=Buffer.from(input.rawBody),signature=input.signature,now=input.now;
 if(!Number.isFinite(Date.parse(now)))throw new StoreError('INVALID_STATE','RAW_RECEIPT_TIME_REJECTED');
 const rawBase64=raw.toString('base64');
 let e:TrustedNormalizedEvidence;
 try{e=verifyRawEvidenceReceipt(raw,signature,input.environment,input.authorities,now);}catch(admissionError){
  // An exact registered envelope may retry beyond the NEW-receipt five-minute window.
  // No caller-supplied issued/registered time is accepted for historical verification.
  if(!raw.byteLength||raw.byteLength>1048576)throw admissionError;
  const historical=await tx.$queryRaw<OriginalFact[]>`SELECT evidence_id::text,raw_body_base64,signature,raw_digest,payload_digest,target_digest,issuer,environment,instance_ref,epoch,event_id,kind,subject_id,source_ref,verification_method,key_id,issued_at,expires_at,registered_at
   FROM anygrok_business.normalized_receipt_originals
   WHERE environment=${input.environment} AND raw_digest=${createHash('sha256').update(raw).digest('hex')}::anygrok_business.digest256
    AND raw_body_base64=${rawBase64} AND signature=${signature} LIMIT 1`;
  const r=historical[0];if(!r)throw admissionError;
  const current=await lookupOriginalReceiptEnvelope(tx,{evidenceId:r.evidence_id,environment:input.environment,now});
  if(!current||!input.authorities.some(a=>a.keyId===r.key_id&&a.environment===r.environment&&a.issuer===r.issuer&&a.method===r.verification_method&&a.allowedKinds.includes(r.kind)&&Date.parse(a.validUntil)>Date.parse(now)))throw admissionError;
  e=verifyRawEvidenceReceipt(raw,signature,input.environment,input.authorities,iso(r.registered_at));
  if(!sameFact({...r,id:r.evidence_id,revoked_at:null},e))throw admissionError;
 }
 const keyId=JSON.parse(raw.toString('utf8')).key_id as string; // Strict-schema/signature verified.
 const eventTuple=canonicalJson(['original-receipt-event/v3',e.issuer,e.environment,e.instance,e.epoch,e.eventId!]);
 // Kind is deliberately absent: one full-namespace event cannot change its kind. JSON tuples
 // retain null and prevent delimiter collisions. Hash collisions only over-serialize locks.
 await tx.$queryRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${eventTuple},0))::text AS lock_result`;
 // A second lock serializes distinct events claiming the same unique source identity.
 const sourceTuple='original-receipt-source/v3/'+receiptOriginalScopeKey(e.issuer,e.environment,e.instance,e.epoch,e.sourceRef,e.kind);
 await tx.$queryRaw`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${sourceTuple},0))::text AS lock_result`;

 const quarantine=async(prior:{id:string;payload_digest:string},reason:ReceiptConflictReason):Promise<OriginalReceiptResult>=>{
  await tx.$executeRaw`INSERT INTO anygrok_business.normalized_receipt_conflicts
   (id,original_evidence_id,original_payload_digest,reason,attempted_evidence_id,raw_body_base64,signature,raw_digest,payload_digest,target_digest,issuer,environment,instance_ref,epoch,event_id,kind,subject_id,source_ref,verification_method,key_id,issued_at,expires_at,quarantined_at)
   VALUES(${randomUUID()}::uuid,${prior.id}::uuid,${prior.payload_digest}::anygrok_business.digest256,${reason},${e.id}::uuid,${rawBase64},${signature},${e.rawDigest!.slice(7)}::anygrok_business.digest256,${e.payloadDigest.slice(7)}::anygrok_business.digest256,${e.targetDigest!.slice(7)}::anygrok_business.digest256,${e.issuer},${e.environment},${e.instance},${e.epoch},${e.eventId!},${e.kind},${e.subjectId},${e.sourceRef},${e.method},${keyId},${e.issuedAt}::timestamptz,${e.expiresAt}::timestamptz,${input.now}::timestamptz)`;
  return{status:'conflict',evidenceId:prior.id,digest:'sha256:'+prior.payload_digest,reason};
 };
 const originals=await tx.$queryRaw<OriginalFact[]>`SELECT evidence_id::text,raw_body_base64,signature,raw_digest,payload_digest,target_digest,issuer,environment,instance_ref,epoch,event_id,kind,subject_id,source_ref,verification_method,key_id,issued_at,expires_at,registered_at
  FROM anygrok_business.normalized_receipt_originals
  WHERE issuer=${e.issuer} AND environment=${e.environment} AND instance_ref IS NOT DISTINCT FROM ${e.instance} AND epoch IS NOT DISTINCT FROM ${e.epoch} AND event_id=${e.eventId!} LIMIT 1`;
 const original=originals[0];
 if(original){
  if(original.raw_body_base64===rawBase64&&original.signature===signature&&sameFact({...original,id:original.evidence_id,revoked_at:null},e)){
   if(!await lookupOriginalReceiptEnvelope(tx,{evidenceId:original.evidence_id,environment:e.environment,now}))throw new StoreError('INVALID_STATE','ORIGINAL_RECEIPT_NOT_CURRENT');
   return{status:'accepted',evidenceId:original.evidence_id,digest:'sha256:'+original.payload_digest,originalAck:true};
  }
  return quarantine({id:original.evidence_id,payload_digest:original.payload_digest},'original_event_conflict');
 }
 // These are independent bounded index lookups, including pre-migration facts with no stored
 // original. Check BEFORE the low-level INSERT; a unique violation would abort quarantine.
 const events=await tx.$queryRaw<RegistryFact[]>`SELECT id::text,kind,subject_id,environment,instance_ref,epoch,issuer,verification_method,source_ref,payload_digest,target_digest,raw_digest,event_id,issued_at,expires_at,revoked_at
  FROM anygrok_business.normalized_evidence_registry
  WHERE issuer=${e.issuer} AND environment=${e.environment} AND instance_ref IS NOT DISTINCT FROM ${e.instance} AND epoch IS NOT DISTINCT FROM ${e.epoch} AND event_id=${e.eventId!} LIMIT 1`;
 if(events[0]&&!sameFact(events[0],e))return quarantine(events[0],'registry_event_conflict');
 const identities=await tx.$queryRaw<RegistryFact[]>`SELECT id::text,kind,subject_id,environment,instance_ref,epoch,issuer,verification_method,source_ref,payload_digest,target_digest,raw_digest,event_id,issued_at,expires_at,revoked_at
  FROM anygrok_business.normalized_evidence_registry WHERE id=${e.id}::uuid LIMIT 1`;
 if(identities[0]&&!sameFact(identities[0],e))return quarantine(identities[0],'registry_identity_conflict');
 const sources=await tx.$queryRaw<RegistryFact[]>`SELECT id::text,kind,subject_id,environment,instance_ref,epoch,issuer,verification_method,source_ref,payload_digest,target_digest,raw_digest,event_id,issued_at,expires_at,revoked_at
  FROM anygrok_business.normalized_evidence_registry
  WHERE issuer=${e.issuer} AND environment=${e.environment} AND instance_ref IS NOT DISTINCT FROM ${e.instance} AND epoch IS NOT DISTINCT FROM ${e.epoch} AND kind=${e.kind} AND source_ref=${e.sourceRef} LIMIT 1`;
 if(sources[0]&&!sameFact(sources[0],e))return quarantine(sources[0],'registry_source_conflict');
 const {persistTrustedNormalizedEvidence}=await import('./normalized-unit.js');
 await persistTrustedNormalizedEvidence(tx,e);
 await tx.$executeRaw`INSERT INTO anygrok_business.normalized_receipt_originals
  (evidence_id,raw_body_base64,signature,raw_digest,payload_digest,target_digest,issuer,environment,instance_ref,epoch,event_id,kind,subject_id,source_ref,verification_method,key_id,issued_at,expires_at,registered_at)
  VALUES(${e.id}::uuid,${rawBase64},${signature},${e.rawDigest!.slice(7)}::anygrok_business.digest256,${e.payloadDigest.slice(7)}::anygrok_business.digest256,${e.targetDigest!.slice(7)}::anygrok_business.digest256,${e.issuer},${e.environment},${e.instance},${e.epoch},${e.eventId!},${e.kind},${e.subjectId},${e.sourceRef},${e.method},${keyId},${e.issuedAt}::timestamptz,${e.expiresAt}::timestamptz,${input.now}::timestamptz)`;
 return{status:'accepted',evidenceId:e.id,digest:e.payloadDigest,originalAck:!!identities[0]};
}

/** Trusted verifier read port only: no freshness-window re-admission, signing or TTL changes. */
export async function lookupOriginalReceiptEnvelope(tx:RelationalTransaction,input:{evidenceId:string;environment:string;now:string}):Promise<OriginalReceiptEnvelope|undefined> {
 const rows=await tx.$queryRaw<OriginalFact[]>`SELECT o.evidence_id::text,o.raw_body_base64,o.signature,o.raw_digest,o.payload_digest,o.target_digest,o.issuer,o.environment,o.instance_ref,o.epoch,o.event_id,o.kind,o.subject_id,o.source_ref,o.verification_method,o.key_id,o.issued_at,o.expires_at,o.registered_at
  FROM anygrok_business.normalized_receipt_originals o JOIN anygrok_business.normalized_evidence_registry e ON e.id=o.evidence_id
  WHERE o.evidence_id=${input.evidenceId}::uuid AND o.environment=${input.environment}
   AND o.issued_at<=${input.now}::timestamptz AND o.registered_at<=${input.now}::timestamptz AND o.expires_at>${input.now}::timestamptz
   AND e.revoked_at IS NULL AND NOT EXISTS(SELECT 1 FROM anygrok_business.normalized_evidence_revocations v WHERE v.evidence_id=o.evidence_id)
   AND (e.kind,e.subject_id,e.environment,e.instance_ref,e.epoch,e.issuer,e.verification_method,e.source_ref,e.payload_digest,e.target_digest,e.raw_digest,e.event_id,e.issued_at,e.expires_at)
    IS NOT DISTINCT FROM (o.kind,o.subject_id,o.environment,o.instance_ref,o.epoch,o.issuer,o.verification_method,o.source_ref,o.payload_digest,o.target_digest,o.raw_digest,o.event_id,o.issued_at,o.expires_at) LIMIT 1`;
 const r=rows[0];return r?{rawBody:Buffer.from(r.raw_body_base64,'base64'),signature:r.signature,evidenceId:r.evidence_id,digest:'sha256:'+r.payload_digest,rawDigest:'sha256:'+r.raw_digest,targetDigest:'sha256:'+r.target_digest,issuer:r.issuer,environment:r.environment,instance:r.instance_ref,epoch:r.epoch,eventId:r.event_id,kind:r.kind,subjectId:r.subject_id,sourceRef:r.source_ref,keyId:r.key_id,method:r.verification_method,issuedAt:iso(r.issued_at),expiresAt:iso(r.expires_at),registeredAt:iso(r.registered_at)}:undefined;
}
