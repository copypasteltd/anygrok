import {AsyncLocalStorage} from 'node:async_hooks';
import type {EngineInput,NativeKeyRotationStage,KeyRotationChildIds} from '@anygrok/domain';
import type {SessionProposalProof} from './normalized-session-admission.js';
import type {VerifiedCommandProposal,SignedVerifierRequest} from './normalized-verifier-service.js';
export interface NormalizedProposalContext {kind:VerifiedCommandProposal['kind'];subjectId:string;actorSessionId:string|null;operationId:string|null;input:EngineInput|null;evidenceId:string|null;evidenceIds:string[];generatedIds:string[];occurredAt:string;sessionProof?:SessionProposalProof;nativeKeyMetadata?:{keyRefId:string};receiptMetadata?:{eventId:string;rawDigest:string;authorityId:string};deniedAuditMetadata?:{expectedCode:string};rotationMetadata?:{parentId?:string;stage?:NativeKeyRotationStage;newKeyRefId?:string;childIds?:KeyRotationChildIds};signedSourceProposal?:SignedVerifierRequest<VerifiedCommandProposal>;}
const context=new AsyncLocalStorage<NormalizedProposalContext>();
/** Root composition supplies immutable request/receipt intent, not an after-state or any signer key. */
export function withNormalizedProposalContext<T>(proposal:NormalizedProposalContext,run:()=>T):T{return context.run(proposal,run);}
export function currentNormalizedProposalContext():NormalizedProposalContext|undefined{const p=context.getStore();return p?structuredClone(p):undefined;}
/** Wrap the authoritative application's deps.id generator to capture its exact deterministic replay sequence. */
export function captureNormalizedId(id:string):string{context.getStore()?.generatedIds.push(id);return id;}
export interface OriginalReceiptMetadata {eventId:string;rawDigest:string;authorityId:string;}
/** Request context only, NOT evidence authority. The verifier independently resolves this exact raw receipt.
 * Pass an unwrapped ID generator; run must use capturedDeps for the shared trusted receipt transition. */
export function withOriginalReceiptProposal<T>(evidence:{evidenceId:string;subjectId:string},metadata:OriginalReceiptMetadata,deps:{now:()=>string;id:()=>string},run:(capturedDeps:{now:()=>string;id:()=>string})=>T):T{
 const occurredAt=deps.now(),proposal:NormalizedProposalContext={kind:'receipt_ingress',subjectId:evidence.subjectId,actorSessionId:null,operationId:null,input:null,evidenceId:evidence.evidenceId,evidenceIds:[evidence.evidenceId],generatedIds:[],occurredAt,receiptMetadata:{...metadata}};
 return withNormalizedProposalContext(proposal,()=>run({now:()=>occurredAt,id:()=>captureNormalizedId(deps.id())}));
}
