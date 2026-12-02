import type {PlatformState} from '@anygrok/domain';
import type {NormalizedUnit} from './normalized-unit.js';
import {StoreError} from './errors.js';
import {canonicalJson} from './json.js';
import type {NormalizedProposalContext} from './normalized-proposal-context.js';
export interface PreparedUnitRequest {before:PlatformState;after:PlatformState;unit:NormalizedUnit;proposal?:NormalizedProposalContext;}
/** Independent verifier service, outside the runtime role's transaction; actual DB apply remains atomic later. */
export interface PreparedUnitPort {prepare(request:PreparedUnitRequest):Promise<void>;}
export interface PreparedUnitHttpOptions {endpoint:string;environment:string;authorization:()=>Promise<string>;timeoutMs?:number;fetch?:typeof fetch;}
/** No credentials/private keys in runtime state or HTTP bodies. Caller injects a short-lived scoped service authorization. */
export function createPreparedUnitHttpPort(options:PreparedUnitHttpOptions):PreparedUnitPort{
 const url=new URL(options.endpoint);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw new StoreError('INVALID_CONFIG','Prepared-unit endpoint must be a fixed HTTPS verifier service URL.');
 const timeout=options.timeoutMs??15000;if(!Number.isSafeInteger(timeout)||timeout<100||timeout>30000)throw new StoreError('INVALID_CONFIG','Prepared-unit verifier deadline invalid.');
 return {async prepare(request){if(request.unit.environment!==options.environment)throw new StoreError('INVALID_STATE','PREPARED_UNIT_ENVIRONMENT_MISMATCH');const token=await options.authorization();if(!token||/[\r\n]/.test(token))throw new StoreError('INVALID_CONFIG','Scoped verifier service authorization required.');
  if(request.proposal){
   const p=request.proposal,proposal={id:request.unit.id,environment:options.environment,expectedRevision:request.unit.expectedRevision,expectedStateDigest:request.unit.stateDigest,kind:p.kind,subjectId:p.subjectId,evidenceId:p.evidenceId,evidenceIds:p.evidenceIds,actorSessionId:p.actorSessionId,operationId:p.operationId,input:p.input,generatedIds:p.generatedIds,occurredAt:p.occurredAt,...(p.nativeKeyMetadata?{nativeKeyMetadata:p.nativeKeyMetadata}:{}),...(p.receiptMetadata?{receiptMetadata:p.receiptMetadata}:{}),...(p.deniedAuditMetadata?{deniedAuditMetadata:p.deniedAuditMetadata}:{}),...(p.rotationMetadata?{rotationMetadata:p.rotationMetadata}:{}),expiresAt:request.unit.expiresAt};
   const endpoint=new URL('/proposals',url);
   const result=await (options.fetch??fetch)(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:canonicalJson(p.signedSourceProposal??{kind:'session_command',proposal,...(p.sessionProof?{sessionProof:p.sessionProof}:{})}),signal:AbortSignal.timeout(timeout),redirect:'error'}).catch(()=>{throw new StoreError('DATABASE_ERROR','PROPOSAL_VERIFIER_UNAVAILABLE');});
   if(!result.ok)throw new StoreError('INVALID_STATE','AUTHORITATIVE_PROPOSAL_REJECTED');
  }
  const response=await (options.fetch??fetch)(url,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:canonicalJson({format:'anygrok-prepare-unit-request',version:2,unit:request.unit,before_revision:request.before.revision,after_revision:request.after.revision}),signal:AbortSignal.timeout(timeout),redirect:'error'}).catch(()=>{throw new StoreError('DATABASE_ERROR','Independent normalized verifier unavailable; no normalized apply or business commit occurred.');});
  if(!response.ok)throw new StoreError('INVALID_STATE','INDEPENDENT_VERIFIER_REJECTED_UNIT');const body=await response.json() as Record<string,unknown>;if(body.unit_id!==request.unit.id||body.digest!==request.unit.digest)throw new StoreError('INVALID_STATE','VERIFIER_UNIT_ACK_MISMATCH');
 }};
}
