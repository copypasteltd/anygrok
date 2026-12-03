import path from 'node:path';
import {z} from 'zod';
import {canonicalNativeJSON,loadNativeRuntimePolicy,runtimeBindingSchema,type NativeFetch,type RuntimeBinding} from '@anygrok/sub2api-adapter';
import type {BonusIssueBinding} from './bonus-issue-types.js';
import type {BonusIssueSource,BonusIssueSourceCandidate} from './bonus-issue-source.js';

const sha=z.string().regex(/^sha256:[a-f0-9]{64}$/),ref=z.string().min(1).max(200).regex(/^[A-Za-z0-9_.:/@-]+$/);
const configSchema=z.object({
 schema_version:z.literal('anygrok.bonus-issue-runtime.v1'),binding:runtimeBindingSchema.refine(b=>b.profile==='bonus_issue'),
 actor:ref,contract_digest:sha,credential_version_ref:ref,writer_instance_id:z.uuid(),
 native_runtime_policy_path:z.string().min(1),evidence_runtime_config:z.string().min(1),
 source_endpoint:z.string().url(),journal_path:z.string().min(1),tick_ms:z.number().int().min(1000).max(60000),
}).strict();
export type BonusIssueConfig=z.infer<typeof configSchema>;
function check(ok:unknown,code:string):asserts ok{if(!ok)throw Error(code);}
export function bonusIssueFixedURL(value:string,expectedPath:string):string{
 const u=new URL(value);check(u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname===expectedPath,'BONUS_ISSUE_FIXED_HTTPS_REQUIRED');return u.href;
}
export function parseBonusIssueConfig(value:unknown):BonusIssueConfig{
 const c=configSchema.parse(value);
 for(const p of [c.native_runtime_policy_path,c.evidence_runtime_config,c.journal_path])check(path.isAbsolute(p)&&!p.includes('\0'),'BONUS_ISSUE_ABSOLUTE_PATH_REQUIRED');
 check(c.journal_path.endsWith('.runtimestate'),'BONUS_ISSUE_JOURNAL_PATH_REQUIRED');bonusIssueFixedURL(c.source_endpoint,'/native-evidence/bonus-candidate');return c;
}
const allowedEnvironment=new Set(['CONFIG','BILLING_KEY','JOURNAL_HMAC_KEY','SOURCE_TOKEN','ATTESTOR_TOKEN','REGISTRY_TOKEN','VERIFIER_ENDPOINT','VERIFIER_TOKEN','DATABASE_URL','SOURCE_DATABASE_URL','NATIVE_DATABASE_IDENTITY','CAPABILITY_PUBLIC_KEYS'].map(k=>'BONUS_ISSUE_'+k));
/** Inspect names only: forbidden credential getters must never be evaluated. */
export function assertBonusIssueEnvironment(env:NodeJS.ProcessEnv):void{
 for(const key of Object.keys(env)){
  check(!/(?:PRIVATE_KEY|SIGNING_KEY)/i.test(key)&&!/^(?:SUB2API_|NATIVE_|PAYMENTS?_|REFUND_|BONUS_RECOVERY_|PROVISION_|SUPPLY_|CREDIT_|BFF_|KEY_CREATE_)/i.test(key)&&!['DATABASE_URL','SOURCE_DATABASE_URL'].includes(key),'BONUS_ISSUE_CREDENTIAL_DOMAIN_REJECTED');
  if(key.startsWith('BONUS_ISSUE_'))check(allowedEnvironment.has(key),'BONUS_ISSUE_UNKNOWN_ENVIRONMENT_NAME');
 }
}
export function bonusIssueSecret(env:NodeJS.ProcessEnv,name:string):string{
 check(allowedEnvironment.has(name),'BONUS_ISSUE_CREDENTIAL_DOMAIN_REJECTED');const value=env[name];check(typeof value==='string'&&value.length>0&&!/[\r\n]/.test(value),'BONUS_ISSUE_SCOPED_SECRET_MISSING');return value;
}
export function bonusIssueBinding(c:BonusIssueConfig):BonusIssueBinding{return{environment:c.binding.environment,instance:c.binding.instance,epoch:c.binding.epoch,actor:c.actor,contractDigest:c.contract_digest,credentialVersionRef:c.credential_version_ref,writerInstanceId:c.writer_instance_id};}
/** Existing signed authorization only. No synthetic capability approval is created. */
export async function loadBonusIssueApprovedPolicy(c:BonusIssueConfig,env:NodeJS.ProcessEnv,now:string){
 const keys=z.record(z.string(),z.string().min(1)).parse(JSON.parse(bonusIssueSecret(env,'BONUS_ISSUE_CAPABILITY_PUBLIC_KEYS')));
 const loaded=await loadNativeRuntimePolicy(c.native_runtime_policy_path,'bonus_issue',keys,{now});
 check(canonicalNativeJSON(loaded.binding)===canonicalNativeJSON(c.binding)&&loaded.capabilities.scopes.length===1&&loaded.capabilities.scopes[0]==='native.bonus.issue'&&loaded.policy.credential_version_ref===c.credential_version_ref&&!loaded.policy.allow_private_http,'BONUS_ISSUE_SIGNED_BINDING_REJECTED');
 bonusIssueFixedURL(loaded.policy.base_url,'/');return loaded;
}
const time=z.iso.datetime({offset:true}),record=z.record(z.string(),z.json());
const candidateSchema=z.object({input:z.object({evidence_id:z.uuid().optional(),kind:z.literal('native_bonus_credit_receipt'),subject_id:z.uuid(),target_digest:sha,payload:record,environment:z.string(),instance:z.string(),epoch:z.string(),issued_at:time,expires_at:time,source_ref:z.string().min(1),simulation:z.literal(false)}).strict(),observation:z.object({kind:z.literal('native_http_response'),operationId:z.uuid(),dispatchId:z.string().nullable(),commandDigest:sha,sourceRef:z.string().min(1),observedAt:time,rawFacts:record,sourceEvidenceIds:z.array(z.uuid())}).strict()}).strict();
async function boundedCandidate(response:Response):Promise<unknown>{
 check(response.ok,'BONUS_ISSUE_SOURCE_HTTP_REJECTED');const length=response.headers.get('content-length');check(!length||/^[0-9]+$/.test(length)&&BigInt(length)<=2097152n,'BONUS_ISSUE_SOURCE_RESPONSE_LIMIT');check(response.body,'BONUS_ISSUE_SOURCE_EMPTY_RESPONSE');
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const r=await reader.read();if(r.done)break;if(r.value){size+=r.value.byteLength;check(size<=2097152,'BONUS_ISSUE_SOURCE_RESPONSE_LIMIT');chunks.push(r.value);}}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export interface BonusIssueSourceHttpOptions {endpoint:string;binding:RuntimeBinding;token:string;fetcher?:NativeFetch;}
/** Candidate transport only; independent signed readiness is enforced by evidenceRuntime.preflight. */
export function createBonusIssueSourceHttpPort(options:BonusIssueSourceHttpOptions):Pick<BonusIssueSource,'preflight'|'candidate'>{
 const endpoint=bonusIssueFixedURL(options.endpoint,'/native-evidence/bonus-candidate'),binding=runtimeBindingSchema.parse(options.binding),token=options.token,fetcher=options.fetcher??globalThis.fetch;
 check(binding.profile==='bonus_issue'&&token.length>0&&!/[\r\n]/.test(token),'BONUS_ISSUE_SOURCE_CONFIG_REJECTED');
 return{async preflight(kinds:readonly string[]){check(kinds.length===1&&kinds[0]==='native_bonus_credit_receipt','BONUS_ISSUE_SOURCE_SCOPE_REJECTED');},async candidate(commandId:string):Promise<BonusIssueSourceCandidate>{
  check(z.uuid().safeParse(commandId).success,'BONUS_ISSUE_SOURCE_COMMAND_REJECTED');
  const response=await fetcher(endpoint,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({command_id:commandId,binding}),redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
  const candidate=candidateSchema.parse(await boundedCandidate(response)),i=candidate.input,o=candidate.observation;
  check(i.subject_id===commandId&&o.operationId===commandId&&i.environment===binding.environment&&i.instance===binding.instance&&i.epoch===binding.epoch&&i.target_digest===o.commandDigest&&i.source_ref===o.sourceRef&&i.issued_at===o.observedAt,'BONUS_ISSUE_SOURCE_RESPONSE_SCOPE_REJECTED');const {evidence_id,...input}=i;return{input:{...input,...(evidence_id!==undefined?{evidence_id}:{})},observation:o};
 }};
}
