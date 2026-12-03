import {randomUUID} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {digest,object,str,type DomainRecord} from '@anygrok/domain';
import {bonusSubsidyEvidenceClosure} from '@anygrok/db';
import {BonusIssueSource} from './bonus-issue-source.js';
import {bonusIssueFixture} from './fixtures/bonus-issue.js';

describe('independent BONUS ISSUE original capture source',()=>{
 it('derives exact safe acknowledgement from its own private capture, without using a balance difference',async()=>{
  const f=bonusIssueFixture(),before=digest(f.state),seen:string[]=[];
  const source=new BonusIssueSource({...f.options,lookup:async id=>{seen.push(id);return f.lookup(id);}});
  await source.preflight(['native_bonus_credit_receipt']);
  const candidate=await source.candidate(f.commandId);
  expect(candidate.input).toMatchObject({kind:'native_bonus_credit_receipt',subject_id:f.commandId,target_digest:f.plan.intentDigest,environment:f.binding.environment,instance:f.binding.instance,epoch:f.binding.epoch,simulation:false,payload:{command_id:f.commandId,intent:f.intent,conclusion:'applied',proof_scope:'original_operation',effect_scope:'balance_add_http_ack',native_bonus_bucket:false,admission_id:f.admissionId,writer_instance_id:f.writerInstanceId,original_http_status:200,original_capture_at:f.deps.now(),original_request_at:f.deps.now()}});
  expect(candidate.observation).toMatchObject({kind:'native_http_response',operationId:f.commandId,dispatchId:f.admissionId,commandDigest:f.plan.intentDigest,observedAt:f.deps.now()});
  expect(candidate.input.source_ref).toMatch(/^bonus-http-capture:[a-f0-9]{64}:[a-f0-9]{64}$/);
  expect(candidate.observation.rawFacts).toEqual({capture_digest:digest(f.holder.capture),request_digest:f.plan.requestDigest,response_digest:candidate.input.payload.response_digest});
  expect(new Set(seen)).toEqual(new Set(bonusSubsidyEvidenceClosure(f.state).evidenceIds));
  await source.verifyCandidate(candidate.input,candidate.observation);
  expect(digest(f.state)).toBe(before);
  expect(JSON.stringify(candidate)).not.toMatch(/private-fixture|private synthetic native consumer|responseBodyBase64|restrict_public_groups|allowed_groups/);
  // An acknowledgement balance of 1 is valid even though the requested addition is 10.
  expect(f.plan.intent.native_amount).toBe('10');
 });
 it('rejects original body, digest, status, fatal UTF8, envelope and native consumer schema tampering',async()=>{
  const bodies:Array<string|Uint8Array>=[new Uint8Array([0xc3,0x28]),'{broken',JSON.stringify({code:0}),JSON.stringify({code:500,data:{}}),...([{id:'12'},{id:13},{role:'admin'},{status:'inactive'},{balance:'10'},{balance:-1},{balance:Number.POSITIVE_INFINITY},{email:'bad'}] as DomainRecord[]).map(v=>bonusIssueFixture().response(v))];
  for(const body of bodies){const f=bonusIssueFixture();f.captureBytes(body);await expect(f.source.candidate(f.commandId)).rejects.toThrow(/BONUS_ISSUE_SOURCE_/);}
  for(const mutate of [(f:ReturnType<typeof bonusIssueFixture>)=>{f.holder.capture!.responseBodyBase64=Buffer.from(f.response({balance:2})).toString('base64');},(f:ReturnType<typeof bonusIssueFixture>)=>{Object.assign(f.holder.capture!,{httpStatus:201});},(f:ReturnType<typeof bonusIssueFixture>)=>{f.holder.plan!.body='{}';},(f:ReturnType<typeof bonusIssueFixture>)=>{f.holder.capture=undefined;}]){const f=bonusIssueFixture();mutate(f);await expect(f.source.candidate(f.commandId)).rejects.toThrow(/BONUS_ISSUE_SOURCE_/);}
 });
 it('rejects changed namespace, native owner, admission, writer and current policy on either authoritative read',async()=>{
  const mutations=[(f:ReturnType<typeof bonusIssueFixture>)=>{f.state.bonusCommands[f.commandId]!.dispatch_admission_id=randomUUID();},(f:ReturnType<typeof bonusIssueFixture>)=>{f.state.bonusCommands[f.commandId]!.writer_instance_id=randomUUID();},(f:ReturnType<typeof bonusIssueFixture>)=>{f.state.bonusCommands[f.commandId]!.dispatch_admission='available';},(f:ReturnType<typeof bonusIssueFixture>)=>{f.state.consumers[f.owner.consumerId!]!.native_user_id='13';},(f:ReturnType<typeof bonusIssueFixture>)=>{f.state.configs[f.configId]!.revoked_at=f.deps.now();},(f:ReturnType<typeof bonusIssueFixture>)=>{f.state.users[f.reviewerB.id]!.status='suspended';}];
  for(const mutate of mutations){const f=bonusIssueFixture();let reads=0;const source=new BonusIssueSource({...f.options,readSnapshot:async()=>{if(++reads===2)mutate(f);return structuredClone(f.state);}});await expect(source.candidate(f.commandId)).rejects.toThrow(/BONUS_ISSUE_SOURCE_/);}
  const f=bonusIssueFixture();await expect(new BonusIssueSource({...f.options,binding:{...f.binding,epoch:'other'}}).candidate(f.commandId)).rejects.toThrow('BONUS_ISSUE_SOURCE_BINDING_REJECTED');
 });
 it('independently rechecks every original proof even when aggregate verified flags are unchanged',async()=>{
  for(const field of ['revokedAt','issuer','rawDigest','issuedAt','expiresAt','method'] as const){const f=bonusIssueFixture(),id=str(f.state.bonusGrants['grant-1']!,'source_evidence_id'),before=digest(f.state);const source=new BonusIssueSource({...f.options,lookup:async key=>{const proof=await f.lookup(key);if(proof&&key===id)Object.assign(proof,{[field]:{revokedAt:f.deps.now(),issuer:'forged-issuer',rawDigest:digest('different original bytes'),issuedAt:'2026-12-03T08:00:01.000Z',expiresAt:f.deps.now(),method:'human_attestation'}[field]});return proof;}});await expect(source.candidate(f.commandId)).rejects.toThrow(/BONUS_ISSUE_SOURCE_PROOF_/);expect(digest(f.state)).toBe(before);}
  const f=bonusIssueFixture(),id=str(f.state.bonusGrants['grant-1']!,'source_evidence_id');let count=0;const source=new BonusIssueSource({...f.options,lookup:async key=>{const proof=await f.lookup(key);if(key===id&&++count===2)proof!.revokedAt=f.deps.now();return proof;}});await expect(source.candidate(f.commandId)).rejects.toThrow('BONUS_ISSUE_SOURCE_PROOF_MISMATCH');
 });
 it('enforces explicit original capture age and refuses renewal, future captures and stale or widened candidates',async()=>{
  const f=bonusIssueFixture(),source=new BonusIssueSource({...f.options,maxCaptureAgeMs:1000}),first=await source.candidate(f.commandId);
  f.clock('2026-12-03T08:00:00.500Z');const second=await source.candidate(f.commandId);expect(first.input.expires_at).toBe('2026-12-03T08:00:01.000Z');expect(second.input.expires_at).toBe(first.input.expires_at);await source.verifyCandidate(first.input,first.observation);
  const widened=structuredClone(second);widened.input.expires_at='2026-12-03T08:00:01.001Z';await expect(source.verifyCandidate(widened.input,widened.observation)).rejects.toThrow('BONUS_ISSUE_SOURCE_CANDIDATE_TIME_REJECTED');
  f.clock('2026-12-03T08:00:01.000Z');await expect(source.candidate(f.commandId)).rejects.toThrow('BONUS_ISSUE_SOURCE_CAPTURE_EXPIRED');
  const future=bonusIssueFixture();future.captureBytes(future.response(),'2026-12-03T08:00:00.001Z');await expect(future.source.candidate(future.commandId)).rejects.toThrow('BONUS_ISSUE_SOURCE_CAPTURE_EXPIRED');
  for(const age of [undefined,0,999,300001])await expect(new BonusIssueSource({...f.options,maxCaptureAgeMs:age as number}).preflight(['native_bonus_credit_receipt'])).rejects.toThrow('BONUS_ISSUE_SOURCE_NOT_READY');
  const stale=bonusIssueFixture(),original=await stale.source.candidate(stale.commandId);stale.clock('2026-12-03T08:00:30.001Z');await expect(stale.source.verifyCandidate(original.input,original.observation)).rejects.toThrow('BONUS_ISSUE_SOURCE_CANDIDATE_TIME_REJECTED');
 });
 it('rejects caller-forged facts, observation scope, raw capture claims and unsupported preflight kinds',async()=>{
  const f=bonusIssueFixture(),original=await f.source.candidate(f.commandId);
  for(const mutate of [(c:typeof original)=>{c.input.payload.conclusion='not-applied';},(c:typeof original)=>{object(c.input.payload.intent).native_amount='99';},(c:typeof original)=>{c.input.source_ref='caller-forged';c.observation.sourceRef='caller-forged';},(c:typeof original)=>{c.observation.dispatchId=randomUUID();},(c:typeof original)=>{c.observation.rawFacts.capture_digest=digest('forged');},(c:typeof original)=>{c.observation.rawFacts.body='caller body';},(c:typeof original)=>{c.input.instance='wrong';},(c:typeof original)=>{c.observation.sourceEvidenceIds=[];}]){const candidate=structuredClone(original);mutate(candidate);await expect(f.source.verifyCandidate(candidate.input,candidate.observation)).rejects.toThrow('BONUS_ISSUE_SOURCE_CANDIDATE_REJECTED');}
  await expect(f.source.preflight(['native_bonus_subtract_receipt'])).rejects.toThrow('BONUS_ISSUE_SOURCE_NOT_READY');
  await expect(new BonusIssueSource({...f.options,journal:{} as never}).preflight(['native_bonus_credit_receipt'])).rejects.toThrow('BONUS_ISSUE_SOURCE_NOT_READY');
  await expect(f.source.candidate('issue-1')).rejects.toThrow('BONUS_ISSUE_SOURCE_COMMAND_REJECTED');
 });
});
