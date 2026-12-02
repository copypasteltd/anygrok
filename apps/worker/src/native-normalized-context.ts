import {captureNormalizedId,withNormalizedProposalContext,type NormalizedProposalContext} from '@anygrok/db';
import type {DomainRecord} from '@anygrok/domain';
/** Describes a narrow replayable native transition. It is NOT proof authority and never contains an after-state. */
export function withNativeNormalizedProposal<T>(input:{kind:NormalizedProposalContext['kind'];operationId:string;evidenceId?:string;evidenceIds?:readonly string[];body?:DomainRecord;now:()=>string;id:()=>string},run:(deps:{now:()=>string;id:()=>string})=>T):T{
 const occurredAt=input.now();const context:NormalizedProposalContext={kind:input.kind,subjectId:input.operationId,actorSessionId:null,operationId:null,input:input.body?{params:{},query:{},headers:{},body:structuredClone(input.body)}:null,evidenceId:input.evidenceId??null,evidenceIds:[...(input.evidenceIds??(input.evidenceId?[input.evidenceId]:[]))],generatedIds:[],occurredAt};
 return withNormalizedProposalContext(context,()=>run({now:()=>occurredAt,id:()=>captureNormalizedId(input.id())}));
}
