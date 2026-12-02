import * as fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createPublicKey, verify, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { canonical, sha256, promotionPlan, loadManifest, ReleaseError } from './release-controller.mjs';

const hash = z.string().regex(/^[a-f0-9]{64}$/), token = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/), time = z.iso.datetime({ offset: true });
const absolute = z.string().min(1).max(512).refine(value => path.isAbsolute(value) && !/[\0\r\n]/.test(value));
export const executorPolicySchema = z.object({ schema_version: z.literal('anygrok.release-executor-policy.v1'), policy_id: token, environment: token, install_root: absolute, config_file: absolute, helper_executable: absolute, helper_sha256: hash, systemctl_sha256: hash, timeout_ms: z.number().int().min(100).max(300000).default(60000), expires_at: time, authorities: z.array(z.object({ key_id: token, public_key: z.string().min(100).max(4096), allowed_kinds: z.array(token).min(1), valid_until: time }).strict()).min(1).max(20) }).strict();
export const executionBundleSchema = z.object({ schema_version: z.literal('anygrok.release-execution.v1'), execution_id: token, action: z.enum(['promote','rollback']), prior_artifact_sha256: hash, target_artifact_sha256: hash, migration_mode: z.enum(['none','explicit','startup']), database_changed: z.boolean(), proofs: z.record(z.string(), z.object({ raw_body_base64: z.string().max(262144), signature: z.string().max(200) }).strict()), approval_id: token }).strict();
const signedSchema = z.object({ schema_version: z.literal('anygrok.release-receipt.v1'), receipt_id: token, key_id: token, kind: token, execution_id: token, candidate_id: hash, manifest_sha256: hash, evidence_sha256: hash, environment: token, issued_at: time, expires_at: time, payload: z.record(z.string(),z.unknown()) }).strict();
export const executionDigest = value => sha256(canonical(value));
function need(value, code) { if (!value) throw new ReleaseError(code); }
function obj(value) { need(value && typeof value === 'object' && !Array.isArray(value),'EXECUTOR_INVALID_OBJECT'); return value; }
function match(value, expected, code) { need(canonical(value) === canonical(expected), code); }
async function privateDir(value) {
  const directory = path.resolve(value); let at = path.parse(directory).root;
  for (const part of path.relative(at,directory).split(path.sep).filter(Boolean)) { at = path.join(at,part); const st = await fs.lstat(at); need(st.isDirectory() && !st.isSymbolicLink(),'EXECUTOR_UNSAFE_DIRECTORY'); }
  const st = await fs.stat(directory); if (process.platform !== 'win32') need((st.mode & 0o022) === 0 && (process.getuid?.() === 0 || st.uid === process.getuid?.()),'EXECUTOR_PRIVATE_DIRECTORY_REQUIRED'); return directory;
}
async function fileHash(file) { const st = await fs.lstat(file); need(st.isFile() && !st.isSymbolicLink() && st.nlink === 1 && st.size <= 512*1024*1024,'EXECUTOR_UNSAFE_FILE'); return sha256(await fs.readFile(file)); }
async function syncDir(dir) { if(process.platform==='win32') return false; const handle=await fs.open(dir,'r');try{await handle.sync();}finally{await handle.close();}return true; }
async function atomicJSON(file,value) { const temporary=file+'.'+randomUUID()+'.partial';let h;try{h=await fs.open(temporary,'wx',0o600);await h.writeFile(JSON.stringify(value,null,2)+'\n');await h.sync();await h.close();h=null;await fs.rename(temporary,file);await syncDir(path.dirname(file));}finally{await h?.close();await fs.rm(temporary,{force:true});} }
function verifyProof(proof,kind,context,policy,now) {
  need(proof,'EXECUTOR_SIGNED_'+kind.toUpperCase()+'_REQUIRED');
  const raw=Buffer.from(proof.raw_body_base64,'base64');need(raw.length>0&&raw.length<=131072&&raw.toString('base64')===proof.raw_body_base64,'EXECUTOR_RECEIPT_ENCODING');
  const receipt=signedSchema.parse(JSON.parse(raw.toString('utf8'))),authority=policy.authorities.find(row=>row.key_id===receipt.key_id),signature=Buffer.from(proof.signature,'base64url');
  need(authority&&authority.allowed_kinds.includes(kind)&&Date.parse(authority.valid_until)>now.getTime(),'EXECUTOR_RECEIPT_AUTHORITY');
  const key=createPublicKey(authority.public_key);need(key.asymmetricKeyType==='ed25519'&&signature.length===64&&signature.toString('base64url')===proof.signature&&verify(null,raw,key,signature),'EXECUTOR_RECEIPT_SIGNATURE');
  for(const [name,value]of Object.entries(context))need(receipt[name]===value,'EXECUTOR_RECEIPT_BINDING');
  need(receipt.kind===kind&&receipt.environment===policy.environment&&Date.parse(receipt.issued_at)<=now.getTime()&&Date.parse(receipt.expires_at)>now.getTime(),'EXECUTOR_RECEIPT_TIME_OR_KIND');return receipt;
}
function proofRefs(bundle) { return Object.fromEntries(Object.entries(bundle.proofs).filter(([key])=>key!=='approval').map(([key,value])=>{const bytes=Buffer.from(value.raw_body_base64,'base64');return[key,sha256(bytes)];})); }
export async function buildExecutionPlan({root,id,evidence,expectedManifestSha256,policy:rawPolicy,bundle:rawBundle,now=new Date(),approvalTargetOnly=false}) {
  const policy=executorPolicySchema.parse(rawPolicy),bundle=executionBundleSchema.parse(rawBundle);need(Date.parse(policy.expires_at)>now.getTime(),'EXECUTOR_POLICY_EXPIRED');
  const planBase=await promotionPlan({root,id,evidence,expectedManifestSha256,now,apply:false});
  const manifest=await loadManifest(root,id),evidenceHash=executionDigest(evidence),context={execution_id:bundle.execution_id,candidate_id:id,manifest_sha256:expectedManifestSha256,evidence_sha256:evidenceHash};
  const target = bundle.action==='promote'?manifest.candidate.sha256:bundle.target_artifact_sha256;need(bundle.target_artifact_sha256===target&&bundle.prior_artifact_sha256!==target,'EXECUTOR_TARGET_BINDING');
  const preflight=verifyProof(bundle.proofs.preflight,'preflight',context,policy,now),current=verifyProof(bundle.proofs.current,'current',context,policy,now),compat=verifyProof(bundle.proofs.compatibility,'compatibility',context,policy,now);
  need(preflight.payload.result==='pass'&&preflight.payload.manifest_sha256===expectedManifestSha256&&preflight.payload.evidence_sha256===evidenceHash&&Array.isArray(preflight.payload.check_refs)&&preflight.payload.check_refs.length>=3,'EXECUTOR_PREFLIGHT_NOT_PROVEN');
  need(current.payload.artifact_sha256===bundle.prior_artifact_sha256&&hash.safeParse(current.payload.config_sha256).success&&hash.safeParse(current.payload.schema_digest).success&&current.payload.writer_count===1&&current.payload.observed_pid_ref,'EXECUTOR_CURRENT_NOT_PROVEN');
  need(compat.payload.result==='compatible'&&compat.payload.prior_artifact_sha256===bundle.prior_artifact_sha256&&compat.payload.target_artifact_sha256===target&&compat.payload.config_sha256===current.payload.config_sha256&&compat.payload.migration_mode===bundle.migration_mode&&compat.payload.single_writer==='enforced'&&compat.payload.native_updater==='disabled'&&compat.payload.contract_ref&&hash.safeParse(compat.payload.target_schema_digest).success,'EXECUTOR_COMPATIBILITY_NOT_PROVEN');
  if(bundle.migration_mode==='none')need(compat.payload.target_schema_digest===current.payload.schema_digest,'EXECUTOR_UNDECLARED_SCHEMA_CHANGE');
  if(bundle.action==='rollback'&&bundle.database_changed){const restored=verifyProof(bundle.proofs.restore,'restore_verifier',context,policy,now);need(restored.payload.original_schema_digest===current.payload.schema_digest&&restored.payload.target_artifact_sha256===target&&hash.safeParse(restored.payload.restore_set_sha256).success&&restored.payload.financial_responsibility_ref&&restored.payload.restore_test_ref&&restored.payload.result==='restore_authorized'&&restored.payload.target_schema_digest===compat.payload.target_schema_digest,'EXECUTOR_DATABASE_RESTORE_PROOF_REQUIRED');}
  if(bundle.action==='rollback'&&!bundle.database_changed)need(compat.payload.old_binary_new_schema==='compatible','EXECUTOR_ROLLBACK_SCHEMA_UNKNOWN');
  const steps=['maintenance','drain','stop-worker','stop-native','confirm-inactive','backup',...(bundle.action==='rollback'&&bundle.database_changed?['restore']:bundle.migration_mode==='explicit'?['migrate']:[]),'switch','start-native','confirm-active','canary','start-worker','resume'];
  const identity={schema_version:'anygrok.release-plan.v1',execution_id:bundle.execution_id,action:bundle.action,candidate_id:id,manifest_sha256:expectedManifestSha256,evidence_sha256:evidenceHash,policy_sha256:executionDigest(policy),prior_artifact_sha256:bundle.prior_artifact_sha256,target_artifact_sha256:target,config_sha256:current.payload.config_sha256,schema_before:current.payload.schema_digest,target_schema_digest:compat.payload.target_schema_digest,migration_mode:bundle.migration_mode,database_changed:bundle.database_changed,proofs:proofRefs(bundle),steps};
  const planDigest=executionDigest(identity);
  if(approvalTargetOnly)return{status:'approval_required',execute:false,production_promoted:false,plan_digest:planDigest,...identity};
  const approval=verifyProof(bundle.proofs.approval,'approval',context,policy,now);
  need(approval.receipt_id===bundle.approval_id&&approval.payload.plan_digest===planDigest&&approval.payload.action===bundle.action&&typeof approval.payload.requested_by==='string'&&typeof approval.payload.approved_by==='string'&&approval.payload.requested_by!==approval.payload.approved_by&&approval.payload.audit_ref&&approval.payload.decision==='approved','EXECUTOR_HUMAN_APPROVAL_INVALID');
  return{status:'dry_run',execute:false,production_promoted:false,plan_digest:planDigest,...identity,approval_id:approval.receipt_id,approval_expires_at:approval.expires_at,preflight_ref:preflight.receipt_id,current_ref:current.receipt_id,compatibility_ref:compat.receipt_id,commands:steps.map(step=>commandFor(step,policy)),legacy_plan:planBase,limitations:['No execution without --execute plus exact policy/approval environment gates.','Signed attestations establish only their stated scope; no global production readiness is inferred.']};
}
function commandFor(step,policy) {
  const service={ 'stop-worker':['stop','anygrok-worker.service'], 'stop-native':['stop','sub2api.service'], 'confirm-inactive':['is-active','sub2api.service'], 'start-native':['start','sub2api.service'], 'confirm-active':['is-active','sub2api.service'], 'start-worker':['start','anygrok-worker.service'] };
  if(service[step])return{step,executable:'/usr/bin/systemctl',args:service[step],expected_exit_code:step==='confirm-inactive'?3:0};
  if(step==='switch')return{step,filesystem:'atomic verified release current symlink',expected_exit_code:0};
  return{step,executable:policy.helper_executable,args:[step,'--request','<private-request-file>'],expected_exit_code:0};
}
/** Real native runner; argv only, sanitized environment, bounded outputs. No shell or fallback runtime. */
export async function nativeRunner(executable,args,{timeoutMs=60000}={}) {
  return new Promise(resolve=>{
    let settled=false,out='',err='',overflow=false,timedOut=false,forceTimer;
    const child=spawn(executable,args,{shell:false,stdio:['ignore','pipe','pipe'],env:{PATH:'/usr/bin:/bin',LANG:'C',LC_ALL:'C'}});
    const stop=()=>{timedOut=true;child.kill('SIGTERM');forceTimer??=setTimeout(()=>child.kill('SIGKILL'),3000);};
    const timer=setTimeout(stop,timeoutMs);
    const finish=result=>{if(settled)return;settled=true;clearTimeout(timer);clearTimeout(forceTimer);resolve(result);};
    child.stdout.on('data',bytes=>{if(overflow)return;out+=bytes.toString();if(Buffer.byteLength(out)>262144){overflow=true;stop();}});
    child.stderr.on('data',bytes=>{if(overflow)return;err+=bytes.toString();if(Buffer.byteLength(err)>65536){overflow=true;stop();}});
    child.on('error',()=>finish({status:'unknown',exitCode:null,stdout:'',stderr:''}));
    child.on('close',(exitCode,signal)=>finish({status:overflow||signal||timedOut?'unknown':'completed',exitCode,stdout:out.slice(0,262144),stderr:err.slice(0,65536)}));
  });
}
async function currentTarget(policy) {
  await privateDir(policy.install_root);const current=path.join(policy.install_root,'current'),stat=await fs.lstat(current);need(stat.isSymbolicLink(),'EXECUTOR_CURRENT_LINK_REQUIRED');const target=await fs.realpath(current),relative=path.relative(path.join(policy.install_root,'releases'),target);need(hash.safeParse(relative).success,'EXECUTOR_CURRENT_OUTSIDE_RELEASES');await privateDir(target);return{target,digest:relative};
}
async function switchRelease(root,manifest,plan,policy,replaceLink=fs.rename) {
  const releases=path.join(policy.install_root,'releases');await privateDir(releases);
  let target=path.join(releases,plan.target_artifact_sha256);
  await privateDir(path.join(root,manifest.candidate_id));
  if(plan.action==='promote'){
    const source=path.join(root,manifest.candidate_id,'sub2api');need(await fileHash(source)===manifest.candidate.sha256,'EXECUTOR_STAGED_BYTES_CHANGED');
    let exists=true;try{await fs.lstat(target);}catch(error){if(error.code!=='ENOENT')throw error;exists=false;}
    if(!exists){const staging=path.join(releases,'.install-'+randomUUID());await fs.mkdir(staging,{mode:0o700});try{await fs.copyFile(source,path.join(staging,'sub2api'),fs.constants.COPYFILE_EXCL);await fs.chmod(path.join(staging,'sub2api'),0o600);need(await fileHash(path.join(staging,'sub2api'))===plan.target_artifact_sha256,'EXECUTOR_COPY_DIGEST_MISMATCH');const handle=await fs.open(path.join(staging,'sub2api'),'r+');try{await handle.sync();}finally{await handle.close();}await fs.chmod(path.join(staging,'sub2api'),0o555);await fs.rename(staging,target);await syncDir(releases);}finally{await fs.rm(staging,{recursive:true,force:true});}}
  }
  await privateDir(target);need(await fileHash(path.join(target,'sub2api'))===plan.target_artifact_sha256,'EXECUTOR_TARGET_BYTES_CHANGED');
  const old=await currentTarget(policy);need(old.digest===plan.prior_artifact_sha256,'EXECUTOR_PRIOR_TARGET_CHANGED');const temporary=path.join(policy.install_root,'.current-'+randomUUID());try{await fs.symlink(target,temporary,process.platform==='win32'?'junction':'dir');await replaceLink(temporary,path.join(policy.install_root,'current'));await syncDir(policy.install_root);}finally{await fs.rm(temporary,{force:true});}
  need((await currentTarget(policy)).digest===plan.target_artifact_sha256,'EXECUTOR_SWITCH_READBACK_FAILED');
}
function stageFacts(step,payload,plan) {
  need(payload.plan_digest===plan.plan_digest&&payload.step===step&&payload.result==='pass'&&payload.operation_ref===plan.execution_id+'/'+step,'EXECUTOR_STAGE_RECEIPT_MISMATCH');
  const facts=obj(payload.facts);
  if(step==='maintenance')need(facts.ingress==='closed'&&facts.new_mutations==='refused'&&facts.callbacks==='durable','EXECUTOR_MAINTENANCE_NOT_PROVEN');
  if(step==='drain')need(facts.active_requests===0&&facts.financial_unknown==='held'&&facts.billing_coverage==='reconciled_or_held'&&facts.watermark_ref,'EXECUTOR_DRAIN_NOT_PROVEN');
  if(step==='backup')need(facts.snapshot_id&&['native','business','redis','config','external_facts'].every(name=>hash.safeParse(facts[name+'_sha256']).success)&&facts.restore_test_ref&&facts.consistency_ref,'EXECUTOR_BACKUP_NOT_PROVEN');
  if(['migrate','restore'].includes(step))need(facts.schema_digest===plan.target_schema_digest&&facts.migration_ref&&facts.financial_responsibility_ref,'EXECUTOR_MIGRATION_UNKNOWN');
  if(step==='canary')need(facts.artifact_sha256===plan.target_artifact_sha256&&facts.config_sha256===plan.config_sha256&&facts.schema_digest===plan.target_schema_digest&&facts.writer_count===1&&facts.readonly_contract==='pass'&&facts.financial_reconciliation==='matched_or_held'&&facts.observed_pid_ref,'EXECUTOR_CANARY_NOT_PROVEN');
  if(step==='resume')need(facts.ingress==='limited_open'&&facts.new_mutations==='approved_scope_only'&&facts.observation_ref,'EXECUTOR_RESUME_NOT_PROVEN');
}
export async function executeRelease(options) {
  const {execute=false,env={},runner=nativeRunner,now=()=>new Date()}=options,policy=executorPolicySchema.parse(options.policy),bundle=executionBundleSchema.parse(options.bundle);
  const plan=await buildExecutionPlan({...options,policy,bundle,now:now(),approvalTargetOnly:false});
  if(!execute)return plan;
  need(env.ANYGROK_RELEASE_EXECUTE==='explicit-native-release'&&env.ANYGROK_RELEASE_APPROVED_CANDIDATE===plan.candidate_id&&env.ANYGROK_RELEASE_POLICY_SHA256===plan.policy_sha256&&env.ANYGROK_RELEASE_APPROVAL_ID===plan.approval_id&&options.approvalId===plan.approval_id,'EXECUTOR_EXPLICIT_AUTHORIZATION_REQUIRED');
  need(runner!==nativeRunner||process.platform==='linux','EXECUTOR_NATIVE_LINUX_REQUIRED');
  need(!options.replaceLink||runner!==nativeRunner,'EXECUTOR_TEST_FILESYSTEM_PORT_FORBIDDEN');
  const root=await privateDir(options.root),install=await privateDir(policy.install_root),journalDir=path.join(install,'.executions');await fs.mkdir(journalDir,{mode:0o700,recursive:true});await privateDir(journalDir);const journalPath=path.join(journalDir,bundle.execution_id+'.json');
  let journal;try{await fileHash(journalPath);journal=JSON.parse(await fs.readFile(journalPath,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
  if(journal){need(journal.plan_digest===plan.plan_digest,'EXECUTOR_PLAN_REPLAY_CONFLICT');return{...journal,status:journal.status==='completed'?'already_completed':'maintenance_hold',execute:false,replay:'no stage re-dispatched'};}
  const lockPath=path.join(install,'.release-executor.lock');let lock;try{lock=await fs.open(lockPath,'wx',0o600);}catch(error){if(error.code==='EEXIST')throw new ReleaseError('EXECUTOR_LOCKED_MANUAL_REVIEW');throw error;}
  let keepLock=true;
  try {
    await lock.writeFile(JSON.stringify({execution_id:plan.execution_id,approval_id:plan.approval_id,plan_digest:plan.plan_digest}));await lock.sync();
    const prior=await currentTarget(policy);need(prior.digest===plan.prior_artifact_sha256&&await fileHash(path.join(prior.target,'sub2api'))===plan.prior_artifact_sha256,'EXECUTOR_PRIOR_ARTIFACT_CHANGED');
    need(await fileHash(policy.config_file)===plan.config_sha256,'EXECUTOR_CONFIG_CHANGED');need(await fileHash(policy.helper_executable)===policy.helper_sha256,'EXECUTOR_HELPER_CHANGED');
    if(runner===nativeRunner)need(await fileHash('/usr/bin/systemctl')===policy.systemctl_sha256,'EXECUTOR_SYSTEMCTL_CHANGED');
    const manifest=await loadManifest(root,options.id);journal={schema_version:'anygrok.release-journal.v1',execution_id:plan.execution_id,approval_id:plan.approval_id,approval_consumed_at:now().toISOString(),plan_digest:plan.plan_digest,status:'executing',maintenance:'required',database_may_have_changed:bundle.database_changed,stages:[],production_promoted:false};await atomicJSON(journalPath,journal);
    for(const step of plan.steps){
      need(Date.parse(plan.approval_expires_at)>now().getTime()&&Date.parse(policy.expires_at)>now().getTime(),'EXECUTOR_APPROVAL_EXPIRED_DURING_EXECUTION');
      need(await fileHash(path.join(root,options.id,'manifest.json'))===plan.manifest_sha256,'EXECUTOR_APPROVED_MANIFEST_CHANGED');
      need(await fileHash(policy.config_file)===plan.config_sha256&&await fileHash(policy.helper_executable)===policy.helper_sha256,'EXECUTOR_APPROVED_CONFIG_OR_HELPER_CHANGED');
      if(runner===nativeRunner)need(await fileHash('/usr/bin/systemctl')===policy.systemctl_sha256,'EXECUTOR_SYSTEMCTL_CHANGED');
      const row={step,state:'dispatch_unknown',started_at:now().toISOString(),operation_ref:plan.execution_id+'/'+step};journal.stages.push(row);journal.current_step=step;if(step==='migrate'||step==='restore'||step==='start-native'&&bundle.migration_mode==='startup')journal.database_may_have_changed=true;await atomicJSON(journalPath,journal);
      if(step==='switch'){await switchRelease(root,manifest,plan,policy,options.replaceLink);row.receipt_sha256=executionDigest({target:plan.target_artifact_sha256,plan_digest:plan.plan_digest});}
      else {
        const command=commandFor(step,policy),args=[...command.args];
        if(command.executable===policy.helper_executable){const request=path.join(journalDir,plan.execution_id+'-'+step+'.request.json');await atomicJSON(request,{schema_version:'anygrok.release-request.v1',execution_id:plan.execution_id,candidate_id:plan.candidate_id,manifest_sha256:plan.manifest_sha256,evidence_sha256:plan.evidence_sha256,environment:policy.environment,plan_digest:plan.plan_digest,step,operation_ref:row.operation_ref,prior_artifact_sha256:plan.prior_artifact_sha256,target_artifact_sha256:plan.target_artifact_sha256,config_sha256:plan.config_sha256,target_schema_digest:plan.target_schema_digest,restore_proof:step==='restore'?bundle.proofs.restore:null});args[2]=request;}
        const outcome=await runner(command.executable,args,{timeoutMs:policy.timeout_ms});need(outcome?.status==='completed'&&outcome.exitCode===command.expected_exit_code,'EXECUTOR_STAGE_EFFECT_UNKNOWN');
        if(command.executable===policy.helper_executable){const signed=JSON.parse(outcome.stdout),receipt=verifyProof(signed,'stage_result',{execution_id:plan.execution_id,candidate_id:plan.candidate_id,manifest_sha256:plan.manifest_sha256,evidence_sha256:plan.evidence_sha256},policy,now());stageFacts(step,receipt.payload,plan);row.receipt_id=receipt.receipt_id;row.receipt_sha256=sha256(Buffer.from(signed.raw_body_base64,'base64'));}
        else row.receipt_sha256=executionDigest({exitCode:outcome.exitCode,stdout_sha256:sha256(outcome.stdout??'')});
      }
      row.state='completed';row.completed_at=now().toISOString();await atomicJSON(journalPath,journal);
    }
    journal.status='completed';journal.maintenance='limited_resume_confirmed';journal.production_promoted=bundle.action==='promote';journal.completed_at=now().toISOString();await atomicJSON(journalPath,journal);keepLock=false;return{...journal,execute:true,journal_path:journalPath};
  } catch(error){
    journal??={schema_version:'anygrok.release-journal.v1',execution_id:plan.execution_id,approval_id:plan.approval_id,plan_digest:plan.plan_digest,stages:[],production_promoted:false};journal.status='maintenance_hold';journal.maintenance='required';journal.reason=error instanceof ReleaseError?error.code:'EXECUTOR_LOCAL_OR_HELPER_RESULT_UNKNOWN'+(typeof error?.code==='string'?':'+error.code:'');journal.updated_at=now().toISOString();await atomicJSON(journalPath,journal);return{...journal,execute:true,journal_path:journalPath};
  } finally {await lock.close();if(!keepLock){await fs.unlink(lockPath);await syncDir(install);}}
}
async function json(file){const absolute=path.resolve(file);await privateDir(path.dirname(absolute));need((await fs.lstat(absolute)).size<=2097152,'EXECUTOR_INPUT_TOO_LARGE');await fileHash(absolute);return JSON.parse(await fs.readFile(absolute,'utf8'));}
export async function executorCLI(argv=process.argv.slice(2),{env=process.env,output=value=>console.log(JSON.stringify(value,null,2)),runner}={}) {
  const flags={};for(let i=0;i<argv.length;i++){const key=argv[i];need(['--root','--candidate','--evidence','--manifest-sha256','--executor-policy','--execution-bundle','--approval-id','--execute'].includes(key)&&!(key in flags),'EXECUTOR_CLI_INVALID');if(key==='--execute')flags[key]=true;else{need(argv[i+1]&&!argv[i+1].startsWith('--'),'EXECUTOR_CLI_VALUE_REQUIRED');flags[key]=argv[++i];}}
  const policy=await json(flags['--executor-policy']),bundle=await json(flags['--execution-bundle']),evidence=await json(flags['--evidence']);const result=await executeRelease({root:flags['--root'],id:flags['--candidate'],expectedManifestSha256:flags['--manifest-sha256'],policy,bundle,evidence,execute:flags['--execute']===true,approvalId:flags['--approval-id'],env,...(runner?{runner}:{})});output(result);return result.status==='maintenance_hold'?3:0;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)executorCLI().then(code=>process.exitCode=code).catch(error=>{console.error(JSON.stringify({status:'blocked',code:error instanceof ReleaseError?error.code:'EXECUTOR_INVALID_OR_UNAVAILABLE',execute:false}));process.exitCode=1;});
