import {afterEach,beforeEach,expect,test,vi} from 'vitest';
import {applyNativeKeyReadback,claimNativeKeyOperation,nativeKeyDispatchPlan,nativeKeySessionPolicy,type DomainRecord} from '@anygrok/domain';
import {nativeKeySessionFixture} from './fixtures/native-key-session-policy.js';
import {CONFIG_CLOCK,CONFIG_ENV} from './fixtures/config-runtime.js';
const resources:{close():unknown}[]=[];
let network:{mock:{calls:unknown[][]}};
beforeEach(()=>{network=vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('REAL_NETWORK_FORBIDDEN'));});
afterEach(()=>{expect(network).not.toHaveBeenCalled();for(const r of resources.splice(0))r.close();vi.restoreAllMocks();});
async function fixture(){const f=await nativeKeySessionFixture();resources.push(f.client);return f;}
const at=(ms:number)=>new Date(Date.parse(CONFIG_CLOCK)+ms).toISOString();

test('real signed/independently reviewed config activation drives native claim, dispatch, source and readback at approved shorter TTL',async()=>{
    const f=await fixture(),active=await f.activateIdentity();
    expect(f.state.configs[active.id]!.state).toBe('active');
    expect(f.state.configArtifacts[String(f.state.configs[active.id]!.artifact_ref)]).toBeDefined();
    expect(nativeKeySessionPolicy(f.state,{environment:CONFIG_ENV,now:f.now(),sessionId:f.actor.sessionId!})).toEqual({idleTtlMs:120000,managed:true});
    const pending=f.claim();expect(nativeKeyDispatchPlan(f.state,f.deps,pending.result.operationId).native_key_id).toBe('88');
    await expect(f.coordinator().preflight()).resolves.toBeUndefined();await expect(f.source(pending.result.operationId)).resolves.toBeUndefined();expect(f.nativeCalls).toEqual(['GET:/api/v1/keys']);
    const input=f.readback(pending.result.operationId),evidence=f.evidence(input.kind,input.subject_id,input.target_digest,input.payload,{method:'native_http_verifier',source:input.source_ref});
    applyNativeKeyReadback(f.state,f.deps,pending.result.operationId,evidence);expect(f.state.operations[pending.result.operationId]!.status).toBe('succeeded');
});

test('constructor/deployment TTL expectations constrain but never override a genuinely activated shorter policy',async()=>{
    const f=await fixture();await f.activateIdentity();
    await expect(f.coordinator().preflight()).resolves.toBeUndefined();await expect(f.coordinator(120000).preflight()).resolves.toBeUndefined();
    await expect(f.coordinator(1800000).preflight()).rejects.toThrow('NATIVE_KEY_IDENTITY_POLICY_UNAVAILABLE');
    for(const ttl of [0,NaN,1800001])expect(()=>f.coordinator(ttl)).toThrow('NATIVE_KEY_SOURCE_IDLE_POLICY_UNSUPPORTED');
    expect(f.nativeCalls).toEqual([]);
});

test('claim and dispatch require exact current policy version/key/digest pins, not a longer caller TTL',async()=>{
    const f=await fixture();await f.activateIdentity();const saved=structuredClone(f.session());
    for(const field of ['policyVersion','keyVersion','policyDigest']){
        f.session()[field]='substituted-policy-pin';const req=f.request(),before=structuredClone(f.state);
        expect(()=>claimNativeKeyOperation(f.state,f.deps,f.actor,req)).toThrow('NATIVE_KEY_IDENTITY_POLICY_UNAVAILABLE');expect(f.state).toEqual(before);
        Object.assign(f.session(),saved);
    }
    const pending=f.claim();f.session().policyDigest='sha256:'+'0'.repeat(64);
    expect(()=>nativeKeyDispatchPlan(f.state,f.deps,pending.result.operationId)).toThrow('NATIVE_KEY_IDENTITY_POLICY_UNAVAILABLE');expect(f.nativeCalls).toEqual([]);
});

test('current revoked approvals and tampered artifacts block helper/coordinator/source without unmanaged fallback or native I/O',async()=>{
    const f=await fixture(),active=await f.activateIdentity(),pending=f.claim();await f.login();
    for(const mutate of [()=>{f.state.approvals[String(active.row.approval_id)]!.revoked_at=f.now();},()=>{f.state.configArtifacts[String(f.state.configs[active.id]!.artifact_ref)]!.source_ref='repository:substituted';}]){
        const snapshot=structuredClone(f.state);mutate();
        expect(()=>nativeKeySessionPolicy(f.state,{environment:CONFIG_ENV,now:f.now(),expectedIdleTtlMs:1800000})).toThrow('NATIVE_KEY_IDENTITY_POLICY_UNAVAILABLE');
        await expect(f.coordinator().preflight()).rejects.toThrow('NATIVE_KEY_IDENTITY_POLICY_UNAVAILABLE');
        await expect(f.source(pending.result.operationId)).rejects.toMatchObject({code:'KEY_SOURCE_IDENTITY_POLICY_REJECTED'});expect(f.nativeCalls).toEqual([]);
        Object.assign(f.state,snapshot);
    }
});

test('recovery checks the original current-policy session before any native GET at the exact idle boundary',async()=>{
    const f=await fixture();await f.activateIdentity();const pending=f.claim();await f.login();f.setClock(at(120000));
    await f.coordinator().reconcilePending();
    expect(f.nativeCalls).toEqual([]);expect(f.state.operations[pending.result.operationId]!.status).not.toBe('succeeded');
    expect(f.state.operations[pending.result.operationId]!.send_fence).toBe('1');
});

test('independent source rejects a clock crossing of approved idle boundary after its native GET',async()=>{
    const f=await fixture();await f.activateIdentity();const pending=f.claim();f.setClock(at(119999));
    await expect(f.source(pending.result.operationId,undefined,at(120000))).rejects.toMatchObject({code:'KEY_SOURCE_IDENTITY_POLICY_REJECTED'});
    expect(f.nativeCalls).toEqual(['GET:/api/v1/keys']);expect(f.state.operations[pending.result.operationId]!.status).not.toBe('succeeded');
});

test('independent source final fresh state rejects valid newly activated policy/session even when original operation and namespace are unchanged',async()=>{
    const f=await fixture();await f.activateIdentity();const pending=f.claim(),operation=structuredClone(f.state.operations[pending.result.operationId]);
    await expect(f.source(pending.result.operationId,async()=>{await f.activateIdentity(120000,'session-state-v3');})).rejects.toMatchObject({code:'KEY_SOURCE_CURRENT_AUTHORITY_CHANGED'});
    expect(f.state.operations[pending.result.operationId]).toEqual(operation);expect(f.nativeCalls).toEqual(['GET:/api/v1/keys']);
});

test('independent source final fresh state rejects approval revocation and original session revocation during native read',async()=>{
    const f=await fixture(),active=await f.activateIdentity(),pending=f.claim();
    for(const revoke of [()=>{f.state.approvals[String(active.row.approval_id)]!.revoked_at=f.now();},()=>{f.session().revokedAt=f.now();}]){
        const snapshot=structuredClone(f.state);f.nativeCalls.length=0;
        await expect(f.source(pending.result.operationId,revoke)).rejects.toMatchObject({code:expect.stringMatching(/^KEY_SOURCE_(IDENTITY_POLICY_REJECTED|ORIGINAL_SESSION_REQUIRED)$/)});expect(f.nativeCalls).toEqual(['GET:/api/v1/keys']);Object.assign(f.state,snapshot);
    }
});
