import {createHash,createPublicKey,verify} from 'node:crypto';
import {signedReceiptEvidenceId,type EvidenceAuthority,type EvidenceInput,type DomainRecord} from '@anygrok/domain';
import type {SourceEvidencePersistencePort} from '@anygrok/db';
import {canonicalNativeJSON,nativeConfigDigest,type RuntimeBinding} from '@anygrok/sub2api-adapter';
const digest=(value:unknown)=>'sha256:'+nativeConfigDigest(value);
export interface NativeEvidenceScope {profile:RuntimeBinding['profile'];environment:string;instance:string;epoch:string;kinds:readonly string[];}
export interface NativeEvidenceObservation {
 kind:'native_http_readback'|'native_http_response'|'native_http_page'|'local_secret_absence'|'independent_registry_reference';
 operationId:string;dispatchId:string|null;commandDigest:string;sourceRef:string;observedAt:string;rawFacts:DomainRecord;sourceEvidenceIds:readonly string[];
}
export interface NativeEvidenceCandidate {input:Readonly<EvidenceInput>;observation:Readonly<NativeEvidenceObservation>;}
export interface NativeEvidenceAuthority {keyId:string;issuer:string;environment:string;instance:string;epoch:string;publicKey:string;allowedKinds:readonly string[];validUntil:string;}
export interface NativeSignedEvidenceReceipt {rawBody:Uint8Array;signature:string;}
export interface NativeEvidencePersistence {
 readonly namespace:{environment:string;instance:string;epoch:string};readonly capabilityKinds:readonly string[];readonly authorities:readonly NativeEvidenceAuthority[];
 /** Independent source attestor + registry availability probe. Runs before native claim/dispatch. */
 preflight(scope:Readonly<NativeEvidenceScope>):Promise<void>;
 /** Isolated attestor checks actual captured observation; this must not sign arbitrary domain JSON. */
 attestObservation(candidate:Readonly<NativeEvidenceCandidate>):Promise<NativeSignedEvidenceReceipt>;
 /** A separate trusted verifier process commits the original signed bytes to its DB registry. */
 readonly persistence:SourceEvidencePersistencePort;
}
export interface PreparedNativeEvidence {input:EvidenceInput;authority:EvidenceAuthority;rawDigest?:string;}
function uuid(namespace:string,value:string):string{const hex=createHash('sha256').update(namespace).update('\0').update(value).digest('hex').slice(0,32).split('');hex[12]='5';hex[16]='a';const h=hex.join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);}
export async function assertNativeEvidencePersistence(port:NativeEvidencePersistence|undefined,scope:NativeEvidenceScope,required:boolean,now:string):Promise<void>{
 if(!port){if(required)throw new Error('Native independent evidence persistence is required before dispatch');return;}
 if(port.namespace.environment!==scope.environment||port.namespace.instance!==scope.instance||port.namespace.epoch!==scope.epoch||port.persistence.environment!==scope.environment||scope.kinds.some(kind=>!port.capabilityKinds.includes(kind)||!port.persistence.capabilityKinds.includes(kind)||!port.authorities.some(a=>a.environment===scope.environment&&a.instance===scope.instance&&a.epoch===scope.epoch&&a.validUntil>now&&a.allowedKinds.includes(kind)))||typeof port.preflight!=='function'||typeof port.attestObservation!=='function')throw new Error('Native evidence writer profile rejected');
 await port.preflight(Object.freeze(structuredClone(scope)));
}
/** Called only after actual source-specific readback validation; the independent signer cannot be replaced by a verified boolean. */
export async function prepareNativeEvidence(options:{port?:NativeEvidencePersistence;required:boolean;input:EvidenceInput;observation:NativeEvidenceObservation;authorityId:string;now:string;verifyObservation:(observation:Readonly<NativeEvidenceObservation>)=>boolean}):Promise<PreparedNativeEvidence>{
 const input=structuredClone(options.input),observation=Object.freeze(structuredClone(options.observation));
 if(!input.evidence_id||!input.instance||!input.epoch||input.simulation===true||input.target_digest!==observation.commandDigest||input.source_ref!==observation.sourceRef||input.issued_at!==observation.observedAt||!/^sha256:[a-f0-9]{64}$/.test(input.target_digest)||!Number.isFinite(Date.parse(options.now))||Date.parse(input.issued_at)>Date.parse(options.now)||Date.parse(input.expires_at)<=Date.parse(options.now)||!options.verifyObservation(observation))throw new Error('Native source observation rejected');
 let issuer=options.authorityId,rawDigest:string|undefined;
 if(options.port){const p=options.port;if(p.namespace.environment!==input.environment||p.namespace.instance!==input.instance||p.namespace.epoch!==input.epoch||!p.capabilityKinds.includes(input.kind)||!p.persistence.capabilityKinds.includes(input.kind))throw new Error('Native evidence persistence namespace rejected');
  const signed=await p.attestObservation(Object.freeze({input:Object.freeze(structuredClone(input)),observation}));if(!signed.rawBody.byteLength||signed.rawBody.byteLength>1048576)throw new Error('Native source receipt size rejected');
  const receipt=JSON.parse(Buffer.from(signed.rawBody).toString('utf8')) as Record<string,unknown>,authority=p.authorities.find(a=>a.keyId===receipt.key_id&&a.environment===input.environment&&a.instance===input.instance&&a.epoch===input.epoch&&a.allowedKinds.includes(input.kind)&&a.validUntil>options.now);
  if(!authority||receipt.schema_version!=='anygrok.evidence-receipt.v1'||typeof receipt.event_id!=='string'||!receipt.event_id||receipt.event_id.length>200||receipt.kind!==input.kind||receipt.subject_id!==input.subject_id||receipt.target_digest!==input.target_digest||receipt.environment!==input.environment||receipt.instance!==input.instance||receipt.epoch!==input.epoch||receipt.source_ref!==input.source_ref||receipt.issued_at!==input.issued_at||receipt.expires_at!==input.expires_at||receipt.simulation===true||canonicalNativeJSON(receipt.payload)!==canonicalNativeJSON(input.payload)||Date.parse(options.now)-Date.parse(input.issued_at)>300000)throw new Error('Independent native attestation scope mismatch');
  const key=createPublicKey(authority.publicKey),sig=Buffer.from(signed.signature,'base64url');if(key.asymmetricKeyType!=='ed25519'||sig.toString('base64url')!==signed.signature||!verify(null,Buffer.from(signed.rawBody),key,sig))throw new Error('Independent native attestation signature rejected');
  const expectedId=signedReceiptEvidenceId(authority.issuer,input.environment,String(receipt.event_id),input.kind,input.instance,input.epoch);
  const ack=await p.persistence.persistOriginalReceipt({rawBody:Buffer.from(signed.rawBody),signature:signed.signature});if(ack.evidenceId!==expectedId||ack.digest!==digest(input.payload))throw new Error('Independent native persistence acknowledgement mismatch');
  input.evidence_id=ack.evidenceId;issuer=authority.issuer;rawDigest='sha256:'+createHash('sha256').update(signed.rawBody).digest('hex');
 }else if(options.required)throw new Error('Native independent evidence writer unavailable');
 const expected=canonicalNativeJSON(input.payload),sourceDigest=digest(input.payload);
 const authority:EvidenceAuthority={authorityId:issuer,method:'native_http_verifier',environment:input.environment,instance:input.instance,epoch:input.epoch,allowedKinds:[input.kind],verify:receipt=>receipt.kind===input.kind&&receipt.subject_id===input.subject_id&&receipt.target_digest===input.target_digest&&receipt.environment===input.environment&&receipt.instance===input.instance&&receipt.epoch===input.epoch&&receipt.source_ref===input.source_ref&&receipt.payload_digest===sourceDigest&&canonicalNativeJSON(receipt.payload)===expected&&receipt.issued_at===input.issued_at&&receipt.expires_at===input.expires_at};
 return {input,authority,...(rawDigest?{rawDigest}:{})};
}
