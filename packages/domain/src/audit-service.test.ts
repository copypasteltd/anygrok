import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Context } from './context.js';
import { PlatformEngine, appendDeniedCommandAudit, applyNativeOutcome } from './engine.js';
import { auditBeforeDigest, captureAuditSnapshot, readDeniedAuditIntent } from './audit-service.js';
import { auditFixture, AuditRollbackStore } from './audit-test-fixtures.js';
import { canonical, digest, object, str } from './utils.js';
import { DEMO_IDS, demoMoney } from './money.js';
import type { DomainRecord } from './types.js';

function verifyEvent(event:DomainRecord):void {const {event_digest,...facts}=event;expect(event_digest).toBe(digest(facts));}
describe('W54 immutable structured business audit facts',()=>{
 it('captures the real user at mutation begin and actual final object, separately from the chain',()=>{
  const f=auditFixture(),before=structuredClone(f.state.users[f.user.id]!);
  const request=f.input({display_name:'Updated name',locale:'fr'});
  f.engine.execute('updateProfile',{...f.actor,roles:[...f.actor.roles,'security_admin']},request);
  const first=f.state.audit.at(-1)!;verifyEvent(first);
  expect(first).toMatchObject({schema_version:'anygrok.audit.v2',actor_ref:f.user.id,actor_kind:'user',actor_roles:before.roles.slice().sort(),actor_audience:'app',action:'updateProfile',target_type:'user',target_id:f.user.id,request_id:request.headers['x-request-id'],outcome:'succeeded',outcome_code:'COMMAND_SUCCEEDED',effect_state:'none',before_digest:digest(before),after_digest:digest(f.state.users[f.user.id]),previous_event_digest:null});
  expect(first.event_digest).not.toBe(first.after_digest);
  const secondBefore=digest(f.state.users[f.user.id]);
  f.engine.execute('updateProfile',f.actor,f.input({display_name:'Next name'}));
  const second=f.state.audit.at(-1)!;verifyEvent(second);
  expect(second.before_digest).toBe(secondBefore);expect(second.previous_event_digest).toBe(first.event_digest);
  expect(Object.isFrozen(f.state.audit[0])).toBe(true);expect(()=>{f.state.audit[0]!.reason_code='MUTATED';}).toThrow();
 });
 it('bulk session revocation audits the actual affected session collection instead of an unchanged actor object',()=>{
  const f=auditFixture(),sid=f.actor.sessionId!,other=randomUUID(),foreign=randomUUID();
  f.state.sessions[sid]={sessionId:sid,userId:f.user.id,audience:'app',revokedAt:null};f.state.sessions[other]={sessionId:other,userId:f.user.id,audience:'app',revokedAt:null};f.state.sessions[foreign]={sessionId:foreign,userId:randomUUID(),audience:'app',revokedAt:null};
  const before=digest({[sid]:f.state.sessions[sid],[other]:f.state.sessions[other]}),request=f.input({target:'others'});f.step('revokeSessions',request);
  f.engine.execute('revokeSessions',f.actor,request);const event=f.state.audit.at(-1)!;
  expect(event).toMatchObject({target_type:'session_collection',target_id:f.user.id,before_digest:before,after_digest:digest({[sid]:f.state.sessions[sid],[other]:f.state.sessions[other]})});expect(event.after_digest).not.toBe(before);expect(f.state.sessions[sid]!.revokedAt).toBeNull();expect(f.state.sessions[foreign]!.revokedAt).toBeNull();verifyEvent(event);
 });
 it('newly created business target has absent-before digest and real object-after, never a command digest',()=>{
  const f=auditFixture(),request=f.input({purpose:'top_up',requested_amount:demoMoney('12'),channel_config_id:DEMO_IDS.channel});
  const result=f.engine.execute('createQuote',f.actor,request),id=str(object(result.body),'quote_id'),event=f.state.audit.at(-1)!;
  expect(event).toMatchObject({target_type:'quote',target_id:id,before_digest:digest(null),after_digest:digest(f.state.quotes[id])});verifyEvent(event);
  const before=canonical(f.state);expect(f.engine.execute('createQuote',f.actor,request)).toEqual(result);expect(canonical(f.state)).toBe(before);
 });
 it('reuses the exact open support fingerprint with a fresh idempotency key and a real unchanged target digest',()=>{
  const f=auditFixture(),body={category:'billing',subject:'Receipt question',message:'Please review the payment status',references:[]};
  const first=f.engine.execute('createSupportTicket',f.actor,f.input(body)),id=str(object(first.body),'ticket_id'),before=structuredClone(f.state.supportTickets[id]!),financial=canonical({journals:f.state.journals,fundingLots:f.state.fundingLots,payments:f.state.payments,refunds:f.state.refunds,payouts:f.state.payouts}),count=f.state.audit.length,previous=f.state.audit.at(-1)!.event_digest;
  const second=f.engine.execute('createSupportTicket',f.actor,f.input(body)),event=f.state.audit.at(-1)!;
  expect(second).toEqual(first);expect(f.state.supportTickets[id]).toEqual(before);expect(f.state.audit).toHaveLength(count+1);expect(event).toMatchObject({target_type:'support',target_id:id,before_digest:digest(before),after_digest:digest(before),previous_event_digest:previous});verifyEvent(event);
  expect(Object.keys(f.state.supportTickets)).toHaveLength(1);expect(Object.keys(f.state.supportMessages)).toHaveLength(1);expect(canonical({journals:f.state.journals,fundingLots:f.state.fundingLots,payments:f.state.payments,refunds:f.state.refunds,payouts:f.state.payouts})).toBe(financial);
 });
 it('normalizes support reference aliases for reuse without snapshotting unrelated tickets',()=>{
  const f=auditFixture(),op=f.nativeOperation(),operationId=str(op,'operation_id'),body={category:'technical',subject:'Operation question',message:'Review this operation',references:[{reference_type:'operation',reference_id:operationId}]};
  const first=f.engine.execute('createSupportTicket',f.actor,f.input(body)),id=str(object(first.body),'ticket_id'),before=digest(f.state.supportTickets[id]),unrelated=randomUUID();
  f.state.supportTickets[unrelated]={ticket_id:unrelated,user_id:f.user.id,business_fingerprint:'different-fingerprint',status:'open'};
  const request=f.input(body),snapshot=captureAuditSnapshot(f.state,f.actor,request,'createSupportTicket');expect(auditBeforeDigest(snapshot,{type:'support',id})).toBe(before);expect(()=>auditBeforeDigest(snapshot,{type:'support',id:unrelated})).toThrow('AUDIT_TARGET_NOT_CAPTURED');
  const count=f.state.audit.length;expect(f.engine.execute('createSupportTicket',f.actor,request)).toEqual(first);const event=f.state.audit.at(-1)!;
  expect(event).toMatchObject({target_type:'support',target_id:id,before_digest:before,after_digest:before});expect(f.state.audit).toHaveLength(count+1);expect(Object.keys(f.state.supportMessages)).toHaveLength(1);expect(f.state.journals).toEqual({});verifyEvent(event);
 });
 it('reuses the owned supply application business key on a fresh idempotency key without rebuilding business rows',()=>{
  const f=auditFixture(),body={region_config_id:DEMO_IDS.region,product_scope_id:DEMO_IDS.product,agreement_version_ids:[DEMO_IDS.agreement],consent_digest:digest({simulation:true,agreement:DEMO_IDS.agreement})};
  const first=f.engine.execute('createSupplyApplication',f.actor,f.input(body)),id=str(object(first.body),'application_id'),before=digest(f.state.supplyApplications[id]),foreign=randomUUID(),differentPeriod=randomUUID();
  f.state.supplyApplications[foreign]={application_id:foreign,user_id:randomUUID(),business_key:digest({user:'other',product:DEMO_IDS.product,region:DEMO_IDS.region,period:'simulation'})};f.state.supplyApplications[differentPeriod]={application_id:differentPeriod,user_id:f.user.id,business_key:digest({user:f.user.id,product:DEMO_IDS.product,region:DEMO_IDS.region,period:'different-period'})};
  const request=f.input(body),snapshot=captureAuditSnapshot(f.state,f.actor,request,'createSupplyApplication');expect(auditBeforeDigest(snapshot,{type:'supply_application',id})).toBe(before);for(const other of [foreign,differentPeriod])expect(()=>auditBeforeDigest(snapshot,{type:'supply_application',id:other})).toThrow('AUDIT_TARGET_NOT_CAPTURED');
  const agreements=canonical(f.state.agreements),suppliers=canonical(f.state.suppliers),count=f.state.audit.length;expect(f.engine.execute('createSupplyApplication',f.actor,request)).toEqual(first);const event=f.state.audit.at(-1)!;
  expect(event).toMatchObject({target_type:'supply_application',target_id:id,before_digest:before,after_digest:before});expect(f.state.audit).toHaveLength(count+1);expect(canonical(f.state.agreements)).toBe(agreements);expect(canonical(f.state.suppliers)).toBe(suppliers);expect(f.state.journals).toEqual({});verifyEvent(event);
 });
 it('reuses only an owned application authorization candidate with a fresh idempotency key and unchanged business digest',()=>{
  const f=auditFixture(),application=object(f.engine.execute('createSupplyApplication',f.actor,f.input({region_config_id:DEMO_IDS.region,product_scope_id:DEMO_IDS.product,agreement_version_ids:[DEMO_IDS.agreement],consent_digest:digest({simulation:true,agreement:DEMO_IDS.agreement})})).body),appId=str(application,'application_id'),body={application_id:appId,callback_config_id:DEMO_IDS.callback};
  const firstInput=f.input(body);f.step('beginSupplyAuthorization',firstInput);const first=f.engine.execute('beginSupplyAuthorization',f.actor,firstInput),id=str(object(first.body),'authorization_id'),before=digest(f.state.supplyAuthorizations[id]),foreign=randomUUID(),unrelated=randomUUID();
  f.state.supplyAuthorizations[foreign]={authorization_id:foreign,application_id:randomUUID(),user_id:randomUUID(),state:'awaiting_authorization'};f.state.supplyAuthorizations[unrelated]={authorization_id:unrelated,application_id:randomUUID(),user_id:f.user.id,state:'awaiting_authorization'};
  const request=f.input(body);f.step('beginSupplyAuthorization',request);const snapshot=captureAuditSnapshot(f.state,f.actor,request,'beginSupplyAuthorization');expect(auditBeforeDigest(snapshot,{type:'authorization',id})).toBe(before);for(const other of [foreign,unrelated])expect(()=>auditBeforeDigest(snapshot,{type:'authorization',id:other})).toThrow('AUDIT_TARGET_NOT_CAPTURED');
  const financial=canonical({journals:f.state.journals,fundingLots:f.state.fundingLots,payments:f.state.payments,refunds:f.state.refunds,payouts:f.state.payouts}),count=f.state.audit.length,authCount=Object.keys(f.state.supplyAuthorizations).length;const second=f.engine.execute('beginSupplyAuthorization',f.actor,request);expect(second.status).toBe(200);expect(second.body).toEqual(first.body);const event=f.state.audit.at(-1)!;
  expect(event).toMatchObject({target_type:'authorization',target_id:id,before_digest:before,after_digest:before});expect(f.state.audit).toHaveLength(count+1);expect(Object.keys(f.state.supplyAuthorizations)).toHaveLength(authCount);expect(f.state.operations).toEqual({});expect(canonical({journals:f.state.journals,fundingLots:f.state.fundingLots,payments:f.state.payments,refunds:f.state.refunds,payouts:f.state.payouts})).toBe(financial);verifyEvent(event);
 });
 it('Context snapshots detach at entry and store digests, not plaintext target or client payload',()=>{
  const f=auditFixture(),id=randomUUID(),secret='synthetic-token-cookie-password-code-never-log';
  f.state.keys[id]={key_ref_id:id,user_id:f.user.id,state:'active',revision:'1',secret,token:secret,cookie:secret,password:secret};
  const request=f.input({reason_code:'review_requested',comment:secret,token:secret,password:secret,cookie:secret,authorization_code:secret,client_payload:{secret}},id);
  request.headers.cookie=secret;request.headers.authorization=secret;
  const before=digest(f.state.keys[id]),c=new Context(f.state,f.deps,f.actor,request);f.state.keys[id]!.state='revoked';
  c.audit('key.review','key',id,{comment:secret,unapproved:secret,request_body:{secret},evidence_refs:[secret]});
  const event=f.state.audit.at(-1)!;
  expect(event).toMatchObject({reason_code:'review_requested',comment_redacted:true,before_digest:before,after_digest:digest(f.state.keys[id]),evidence_refs:[]});
  expect(canonical(event)).not.toContain(secret);expect(canonical(event)).not.toContain('client_payload');
  expect(Object.isFrozen(event)).toBe(true);expect(Object.isFrozen(event.evidence_refs)).toBe(true);expect(()=>{(event.evidence_refs as string[]).push(secret);}).toThrow();
  expect(()=>{event.action='tampered';}).toThrow();verifyEvent(event);
 });
 it('uses registered reference IDs, detached arrays, and only explicitly allowed extra fields',()=>{
  const f=auditFixture(),eid=randomUUID(),aid=randomUUID(),pid=randomUUID();f.state.evidenceRecords[eid]={evidence_id:eid};f.state.approvals[aid]={approval_id:aid};f.state.configs[pid]={config_id:pid};
  const evidence:string[]=[eid],approvals:string[]=[aid],c=new Context(f.state,f.deps,f.actor,f.input({evidence_refs:[eid,'fake'],approval_ids:[aid,'fake']}));
  c.audit('user.review','user',f.user.id,{reason_code:'review',evidence_refs:evidence,approval_ids:approvals,policy_id:pid,target_digest:digest({review:true}),payload:{token:'SYNTHETIC_ONLY_NOT_VALID_C4A2A2AD1C37'}});
  evidence.push('later');approvals.push('later');const event=f.state.audit.at(-1)!;
  expect(event).toMatchObject({reason_code:'review',evidence_refs:[eid],approval_ids:[aid],policy_id:pid,target_digest:digest({review:true})});expect(event.payload).toBeUndefined();verifyEvent(event);
 });
 it('denial intent is safe and immutable and a throwing outer transaction persists nothing',async()=>{
  const f=auditFixture(),store=new AuditRollbackStore(f.state),before=canonical(f.state),secret='synthetic-rejected-secret';
  const input=f.input({display_name:'draft-only-name',roles:['admin'],password:secret});let denied:unknown;
  await expect(store.transaction(s=>{try{return new PlatformEngine(s,f.deps).execute('updateProfile',f.actor,input);}catch(e){denied=e;throw e;}})).rejects.toThrow('PROFILE_FIELD_FORBIDDEN');
  expect(canonical(await store.read())).toBe(before);const intent=readDeniedAuditIntent(denied)!;expect(intent).toBeDefined();
  expect(intent.facts).toMatchObject({outcome:'denied',outcome_code:'PROFILE_FIELD_FORBIDDEN',effect_state:'none',before_digest:digest(f.user),after_digest:digest(f.user)});
  expect(canonical(intent)).not.toContain(secret);expect(canonical(intent)).not.toContain('draft-only-name');expect(Object.isFrozen(intent.facts)).toBe(true);expect(Object.keys(denied as object)).not.toContain('facts');
  await store.transaction(s=>appendDeniedCommandAudit(s,f.deps,f.actor,'updateProfile',input,'PROFILE_FIELD_FORBIDDEN'));
  const after=await store.read();expect(after.audit).toHaveLength(1);expect({...after,audit:[]}).toEqual({...f.state,audit:[]});verifyEvent(after.audit[0]!);
 });
 it('rejects substituted denial reasons or a now-successful command without committing the replica',()=>{
  const f=auditFixture(),input=f.input({display_name:'discarded',roles:['admin']}),before=canonical(f.state);
  expect(()=>appendDeniedCommandAudit(f.state,f.deps,f.actor,'updateProfile',input,'FORBIDDEN')).toThrow('AUDIT_DENIAL_NOT_REPRODUCED');expect(canonical(f.state)).toBe(before);
  expect(()=>appendDeniedCommandAudit(f.state,f.deps,f.actor,'updateProfile',f.input({display_name:'would succeed'}),'PROFILE_FIELD_FORBIDDEN')).toThrow('AUDIT_DENIAL_NOT_REPRODUCED');expect(canonical(f.state)).toBe(before);
 });
 it('consumes failed-draft IDs for deterministic verifier replay but never the step-up grant or business draft',()=>{
  const f=auditFixture(),request=f.input({name:0,policy:{access_profile_id:DEMO_IDS.access,expires_at:null,budget:null,ip_allowlist:[]}}),grant=f.step('createKey',request),before=structuredClone(f.state),ids:string[]=[];
  const deps={...f.deps,id:()=>{const id=randomUUID();ids.push(id);return id;}};
  appendDeniedCommandAudit(f.state,deps,f.actor,'createKey',request,'INVALID_REQUEST');
  expect(f.state.stepUps[grant]!.consumed_at).toBeNull();expect({...f.state,audit:[]}).toEqual({...before,audit:[]});expect(ids.length).toBeGreaterThan(1);
  const replay=structuredClone(before);let cursor=0;appendDeniedCommandAudit(replay,{...f.deps,id:()=>ids[cursor++]!},f.actor,'createKey',request,'INVALID_REQUEST');expect(cursor).toBe(ids.length);expect(replay).toEqual(f.state);
 });
 it('permission denial is audit-only and never consumes a provided step-up grant',()=>{
  const f=auditFixture(),request=f.input({},randomUUID()),grant=f.step('decideRisk',request),before=structuredClone(f.state);
  const event=appendDeniedCommandAudit(f.state,f.deps,f.actor,'decideRisk',request,'AUDIENCE_MISMATCH');
  expect(event).toMatchObject({outcome:'denied',reason_code:'AUDIENCE_MISMATCH',effect_state:'none'});expect(f.state.stepUps[grant]!.consumed_at).toBeNull();expect({...f.state,audit:[]}).toEqual({...before,audit:[]});
 });
 it('unknown or missing actors are anonymous and do not spoof registered identity, role or local worker',()=>{
  const f=auditFixture(),spoof='synthetic-unknown-asserted-identity';
  const event=appendDeniedCommandAudit(f.state,f.deps,{...f.actor,userId:spoof,roles:['admin']},'updateProfile',f.input({password:spoof}),'UNAUTHENTICATED');
  expect(event).toMatchObject({actor_ref:'anonymous',actor_kind:'anonymous',actor_roles:[],actor_audience:'public',before_digest:digest(null),after_digest:digest(null)});expect(canonical(event)).not.toContain(spoof);
  const anon=appendDeniedCommandAudit(f.state,f.deps,null,'updateProfile',f.input(),'UNAUTHENTICATED');expect(anon.actor_ref).toBe('anonymous');expect(anon.actor_ref).not.toBe('service:local-worker');
 });
 it('rejects uncaptured existing targets rather than inventing absent-before evidence',()=>{
  const f=auditFixture(),id=randomUUID();f.state.keys[id]={key_ref_id:id,user_id:f.user.id};const snapshot=captureAuditSnapshot(f.state,f.actor,f.input(),'updateProfile');
  expect(Object.keys(snapshot)).toEqual(['beforeDigest']);expect(Object.isFrozen(snapshot)).toBe(true);expect(()=>auditBeforeDigest(snapshot,{type:'key',id})).toThrow('AUDIT_TARGET_NOT_CAPTURED');
 });
 it('legacy chain migration hashes the actual old entry and v2 mutation after hydration fails closed',()=>{
  const f=auditFixture(),legacy={audit_id:randomUUID(),action:'legacy',after_digest:digest({not:'business-before'})};f.state.audit.push(legacy);
  f.engine.execute('updateProfile',f.actor,f.input({display_name:'name'}));const event=f.state.audit.at(-1)!;expect(event.previous_event_digest).toBe(digest(legacy));expect(event.before_digest).not.toBe(legacy.after_digest);
  const hydrated=structuredClone(f.state);hydrated.audit.at(-1)!.reason_code='MUTATED';const before=canonical(hydrated);
  expect(()=>new PlatformEngine(hydrated,f.deps).execute('updateProfile',f.actor,f.input({display_name:'must not commit'}))).toThrow('AUDIT_CHAIN_CORRUPT');expect(canonical(hydrated)).toBe(before);
 });
 it.each(['none','confirmed','unknown'] as const)('audits native %s as a held/not-applied operation fact and never as confirmed cash',effectState=>{
  const f=auditFixture(),op=f.nativeOperation(),id=str(op,'operation_id'),before=digest(op),secret='synthetic-provider-private-payload';
  applyNativeOutcome(f.state,id,{effectState,data:{token:secret,cookie:secret,password:secret},error:secret},f.deps);
  const event=f.state.audit.at(-1)!;verifyEvent(event);expect(event).toMatchObject({actor_ref:'service:native-worker',actor_kind:'service',actor_roles:['service_worker'],target_type:'operation',target_id:id,before_digest:before,after_digest:digest(f.state.operations[id]),effect_state:effectState==='none'?'none':'unknown',outcome:effectState==='none'?'definitively_not_applied':'held'});
  expect(canonical(event)).not.toContain(secret);expect(f.state.journals).toEqual({});expect(f.state.operations[id]!.status).toBe(effectState==='none'?'definitively_not_applied':'result_unknown');
 });
 it('native invalid terminal calls append nothing; legacy 3-argument behavior remains available',()=>{
  const f=auditFixture(),op=f.nativeOperation(),id=str(op,'operation_id');applyNativeOutcome(f.state,id,{effectState:'none'});expect(f.state.audit).toHaveLength(0);
  expect(()=>applyNativeOutcome(f.state,id,{effectState:'confirmed'},f.deps)).toThrow('OPERATION_TERMINAL');expect(f.state.audit).toHaveLength(0);
 });
 it('demo result_unknown gets terminal structured worker audit without native/cash confirmation',()=>{
  const f=auditFixture(),request=f.input({name:'fixture key',policy:{access_profile_id:DEMO_IDS.access,expires_at:null,budget:null,ip_allowlist:[]}});f.step('createKey',request);
  const accepted=object(f.engine.execute('createKey',f.actor,request).body),op=object(accepted.operation),id=str(op,'operation_id'),before=digest(f.state.operations[id]);
  f.engine.advanceDemoOperation(id,'result_unknown');const event=f.state.audit.at(-1)!;
  expect(event).toMatchObject({action:'simulation.worker.outcome',actor_ref:'service:demo-worker',actor_kind:'service',target_type:'operation',target_id:id,outcome:'held',effect_state:'unknown',before_digest:before,after_digest:digest(f.state.operations[id])});expect(f.state.journals).toEqual({});verifyEvent(event);
 });
});
