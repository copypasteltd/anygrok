import {createHash,sign,verify,type KeyLike} from 'node:crypto';
import type {DomainRecord,PlatformState,JsonValue} from '@anygrok/domain';
import {canonicalJson} from './json.js';
import {mappedId} from './normalized-mapper.js';
import {StoreError} from './errors.js';
import type {RelationalTransaction} from './relational.js';
import {stableUuid} from './relational.js';
import {supplementalMappings,normalizedInboxEvidenceRefs,type NormalizedSupplement} from './normalized-supplemental.js';
import {normalizedDigest,normalizedKey,validateNormalizedChange,mappingRequired} from './normalized-validation.js';
import type {NormalizedChange} from './normalized-schema.js';
import {validateFinancialSources,type TrustedNormalizedEvidence,type TrustedEvidenceLookup} from './normalized-source-validation.js';
import {validateKeyRotationSources} from './key-rotation-replay.js';
import {validateBonusSubsidySources} from './bonus-subsidy-source-validation.js';
import {validateNativeKeySources} from './native-key-source-validation.js';
export interface NormalizedUnit {format:'anygrok-normalized-unit';version:2;id:string;environment:string;expectedRevision:string;stateDigest:string;issuedAt:string;expiresAt:string;changes:NormalizedChange[];evidenceIds:string[];rootKeys:string[];journalOrder:string[];supplemental:NormalizedSupplement[];digest:string;}
export interface NormalizedUnitOptions {environment:string;expectedRevision:string;issuedAt:string;expiresAt:string;}
export interface SignedNormalizedUnit {unit:NormalizedUnit;issuer:string;keyId:string;signature:string;algorithm:'Ed25519';}
export interface TrustedUnitIssuer {issuer:string;keyId:string;environment:string;publicKey:KeyLike;}
export function buildNormalizedUnit(before:PlatformState,after:PlatformState,changes:NormalizedChange[],options:NormalizedUnitOptions):NormalizedUnit{
 if(before.demo||after.demo||!options.environment||!Number.isFinite(Date.parse(options.issuedAt))||options.expiresAt<=options.issuedAt)mappingRequired('normalized-unit','production-environment-and-expiry');
 const seen=new Set<string>();for(const c of changes){validateNormalizedChange(c);const key=c.table+'/'+normalizedKey(c);if(seen.has(key))mappingRequired(key,'duplicate-table-primary-key');seen.add(key);}
 const sorted=[...changes].sort((a,b)=>a.table.localeCompare(b.table)||normalizedKey(a).localeCompare(normalizedKey(b)));
 const supplemental=supplementalMappings(before,after);
 const base={supplemental,format:'anygrok-normalized-unit' as const,version:2 as const,environment:options.environment,expectedRevision:options.expectedRevision,stateDigest:normalizedDigest(after),changes:sorted,evidenceIds:[...new Set([...sorted.flatMap(c=>c.sourceEvidenceIds),...normalizedInboxEvidenceRefs(supplemental),...supplemental.flatMap(s=>'source_evidence_refs' in s.row?s.row.source_evidence_refs:[])])].sort(),rootKeys:[...new Set(sorted.flatMap(c=>{const row=c.row as unknown as DomainRecord;return ['consumer_id','supplier_id','resource_id'].flatMap(k=>typeof row[k]==='string'?[k+'/'+row[k]]:[]);} ))].sort(),journalOrder:Object.keys(after.journals).filter(id=>!before.journals[id]).map(id=>/^[a-f0-9-]{36}$/i.test(id)?id:stableUuid('platform-opaque-id/v2',id))};
 const digest=normalizedDigest(base),id=stableUuid('normalized-unit/v2',digest);return {...base,id,issuedAt:options.issuedAt,expiresAt:options.expiresAt,digest};
}
/** Signing keys remain in a verifier process. This low-level function does NOT authorize a source. */
export function signNormalizedUnit(unit:NormalizedUnit,signer:{issuer:string;keyId:string;privateKey:KeyLike}):SignedNormalizedUnit{
 const message=canonicalJson({unit,issuer:signer.issuer,keyId:signer.keyId,algorithm:'Ed25519'});return {unit,issuer:signer.issuer,keyId:signer.keyId,algorithm:'Ed25519',signature:sign(null,Buffer.from(message),signer.privateKey).toString('base64')};
}
export function verifyNormalizedUnitSignature(c:SignedNormalizedUnit,trusted:readonly TrustedUnitIssuer[]):void{
 const issuer=trusted.find(t=>t.issuer===c.issuer&&t.keyId===c.keyId&&t.environment===c.unit.environment);if(!issuer||c.algorithm!=='Ed25519'||!verify(null,Buffer.from(canonicalJson({unit:c.unit,issuer:c.issuer,keyId:c.keyId,algorithm:c.algorithm})),issuer.publicKey,Buffer.from(c.signature,'base64')))throw new StoreError('INVALID_STATE','NORMALIZED_UNIT_SIGNATURE_OR_ENVIRONMENT_REJECTED');
}
/** Independent verifier reads original registered receipts and authorized policy state; runtime cannot insert or sign units. */
export class VerifierPersistencePort {
 constructor(private readonly tx:RelationalTransaction,private readonly trusted:readonly TrustedUnitIssuer[],private readonly environment:string,private readonly lookup:TrustedEvidenceLookup,private readonly authoritativeRead:(unit:NormalizedUnit)=>Promise<{before:PlatformState;after:PlatformState;now:string}>){}
 async persist(capsule:SignedNormalizedUnit):Promise<void>{
  const context=await this.authoritativeRead(capsule.unit);
  verifyNormalizedUnitSignature(capsule,this.trusted);const u=capsule.unit;
  if(u.environment!==this.environment||u.expiresAt<=context.now||u.issuedAt>context.now||u.stateDigest!==normalizedDigest(context.after))throw new StoreError('INVALID_STATE','NORMALIZED_UNIT_STALE_OR_SUBSTITUTED');
  const {createNormalizedStoreUnit}=await import('./normalized-plan.js');
  const rebuilt=createNormalizedStoreUnit(context.before,context.after,{environment:u.environment,expectedRevision:u.expectedRevision,issuedAt:u.issuedAt,expiresAt:u.expiresAt});if(rebuilt.digest!==u.digest||rebuilt.id!==u.id||canonicalJson(rebuilt.changes)!==canonicalJson(u.changes)||canonicalJson(rebuilt.evidenceIds)!==canonicalJson(u.evidenceIds)||canonicalJson(rebuilt.rootKeys)!==canonicalJson(u.rootKeys)||canonicalJson(rebuilt.journalOrder)!==canonicalJson(u.journalOrder)||canonicalJson(rebuilt.supplemental)!==canonicalJson(u.supplemental))throw new StoreError('INVALID_STATE','NORMALIZED_UNIT_CONTENT_MISMATCH');
  // Policy approval authority is independently registered, not inferred from a JSON state='active'.
  for(const policyId of [...new Set(u.changes.filter(c=>c.table==='currency_policies').map(c=>String((c.row as unknown as DomainRecord).id)))]){
   const originals=Object.entries(context.after.financialPolicies).filter(([id,p])=>p.policy_id===id&&mappedId(id)===policyId);if(originals.length!==1)mappingRequired('policy/'+policyId,'authoritative-policy');const [originalId,row]=originals[0]!;
   const approvalIds=Array.isArray(row.approval_ids)?row.approval_ids as string[]:[];
   const sourceIds=approvalIds.flatMap(id=>{const a=context.after.approvals[id];return a&&Array.isArray(a.evidence_refs)?a.evidence_refs as string[]:[];});
   if(!sourceIds.length)mappingRequired('policy/'+policyId,'independent-approval-evidence');
   for(const eid of sourceIds){const proof=await this.lookup(eid);if(!proof||proof.environment!==this.environment||proof.revokedAt||!['config_review','policy_approval'].includes(proof.kind)||proof.subjectId!==originalId||proof.targetDigest!==row.payload_digest)mappingRequired('policy/'+policyId,'source-approval-scope/'+eid);}
  }
  const facts=[...await validateKeyRotationSources(context.before,context.after,this.environment,context.now,this.lookup),...await validateBonusSubsidySources(context.before,context.after,this.environment,context.now,this.lookup),...await validateFinancialSources(context.before,context.after,this.environment,context.now,this.lookup),...await validateNativeKeySources(context.before,context.after,this.environment,context.now,this.lookup)];
  for(const eid of u.evidenceIds){const fact=facts.find(f=>f.id===eid)??await this.lookup(eid);if(!fact||fact.environment!==this.environment||fact.revokedAt||fact.expiresAt<=context.now)mappingRequired('prepared-unit/'+u.id,'trusted-evidence/'+eid);}
  await this.tx.$executeRaw`INSERT INTO anygrok_business.normalized_prepared_units(id,environment,expected_revision,state_digest,unit_digest,payload,issuer,key_id,signature,issued_at,expires_at)
  VALUES(${u.id}::uuid,${u.environment},${u.expectedRevision}::bigint,${u.stateDigest.slice(7)}::anygrok_business.digest256,${u.digest.slice(7)}::anygrok_business.digest256,${canonicalJson(u)}::jsonb,${capsule.issuer},${capsule.keyId},${capsule.signature},${u.issuedAt}::timestamptz,${u.expiresAt}::timestamptz) ON CONFLICT(id) DO NOTHING`;
  const existing=await this.tx.$queryRaw<{unit_digest:string;state_digest:string}[]>`SELECT unit_digest,state_digest FROM anygrok_business.normalized_prepared_units WHERE id=${u.id}::uuid`;
  if(existing[0]?.unit_digest!==u.digest.slice(7)||existing[0]?.state_digest!==u.stateDigest.slice(7))throw new StoreError('INVALID_STATE','PREPARED_UNIT_PERMANENT_CONFLICT');
 }
}
/** Call within the SAME PostgresStore transaction as the business state commit. No alternate connection or signing capability. */
export async function applyPreparedUnitRoot(tx:RelationalTransaction,u:NormalizedUnit):Promise<void>{
 if(!u.changes.length&&!u.supplemental.length)return;
 const found=await tx.$queryRaw<{unit_digest:string}[]>`SELECT unit_digest FROM anygrok_business.normalized_prepared_units WHERE id=${u.id}::uuid AND environment=${u.environment} AND expected_revision=${u.expectedRevision}::bigint AND expires_at>CURRENT_TIMESTAMP`;
 if(found[0]?.unit_digest!==u.digest.slice(7))throw new StoreError('INVALID_STATE','SOURCE_UNIT_NOT_PERSISTED:'+u.id+':'+u.digest);
 await tx.$queryRaw`SELECT anygrok_business.apply_prepared_unit_root(${u.id}::uuid,${u.digest.slice(7)}::anygrok_business.digest256,${u.expectedRevision}::bigint,${u.environment})`;
 await tx.$queryRaw`SELECT anygrok_business.apply_prepared_unit_supplements(${u.id}::uuid,${u.digest.slice(7)}::anygrok_business.digest256)`;
}
/** Only the independently trusted verifier login may persist an evidence record after protocol verification. */
export async function persistTrustedNormalizedEvidence(tx:RelationalTransaction,e:TrustedNormalizedEvidence):Promise<void>{
 if(e.payloadDigest!==normalizedDigest(e.payload)||!e.issuer||!e.sourceRef||!e.environment||!e.targetDigest||!/^sha256:[a-f0-9]{64}$/.test(e.targetDigest))mappingRequired('evidence/'+e.id,'trusted-receipt-binding');
 await tx.$executeRaw`INSERT INTO anygrok_business.normalized_evidence_registry(id,kind,subject_id,environment,instance_ref,epoch,issuer,verification_method,source_ref,payload,payload_digest,target_digest,raw_digest,event_id,issued_at,expires_at,revoked_at)
 VALUES(${e.id}::uuid,${e.kind},${e.subjectId},${e.environment},${e.instance},${e.epoch},${e.issuer},${e.method},${e.sourceRef},${canonicalJson(e.payload)}::jsonb,${e.payloadDigest.slice(7)}::anygrok_business.digest256,${(e.targetDigest??'').replace(/^sha256:/,'')}::anygrok_business.digest256,${e.rawDigest?.replace(/^sha256:/,'')??null}::anygrok_business.digest256,${e.eventId??null},${e.issuedAt}::timestamptz,${e.expiresAt}::timestamptz,${e.revokedAt}::timestamptz) ON CONFLICT(id) DO NOTHING`;
 const prior=await tx.$queryRaw<{payload_digest:string;issuer:string;target_digest:string;raw_digest:string|null}[]>`SELECT payload_digest,issuer,target_digest,raw_digest FROM anygrok_business.normalized_evidence_registry WHERE id=${e.id}::uuid`;if(prior[0]?.payload_digest!==e.payloadDigest.slice(7)||prior[0]?.issuer!==e.issuer||prior[0]?.target_digest!==e.targetDigest.slice(7)||prior[0]?.raw_digest!==(e.rawDigest?.slice(7)??null))throw new StoreError('INVALID_STATE','EVIDENCE_PERSISTENCE_CONFLICT');
}
export function databaseTrustedEvidenceLookup(tx:RelationalTransaction):TrustedEvidenceLookup{return async id=>{const rows=await tx.$queryRaw<{id:string;kind:string;subject_id:string;environment:string;instance_ref:string|null;epoch:string|null;issuer:string;verification_method:TrustedNormalizedEvidence['method'];source_ref:string;payload:DomainRecord;payload_digest:string;target_digest:string;raw_digest:string|null;event_id:string|null;issued_at:Date;expires_at:Date;revoked_at:Date|null}[]>`SELECT id::text,kind,subject_id,environment,instance_ref,epoch,issuer,verification_method,source_ref,payload,payload_digest,target_digest,raw_digest,event_id,issued_at,expires_at,revoked_at FROM anygrok_business.normalized_evidence_registry WHERE id=${id}::uuid AND NOT EXISTS(SELECT 1 FROM anygrok_business.normalized_evidence_revocations v WHERE v.evidence_id=${id}::uuid)`;const r=rows[0];return r?{id:r.id,kind:r.kind,subjectId:r.subject_id,environment:r.environment,instance:r.instance_ref,epoch:r.epoch,issuer:r.issuer,method:r.verification_method,sourceRef:r.source_ref,payload:r.payload,payloadDigest:'sha256:'+r.payload_digest,targetDigest:'sha256:'+r.target_digest,...(r.raw_digest?{rawDigest:'sha256:'+r.raw_digest}:{}),...(r.event_id?{eventId:r.event_id}:{}),issuedAt:r.issued_at.toISOString(),expiresAt:r.expires_at.toISOString(),revokedAt:r.revoked_at?.toISOString()??null}:undefined;};}
