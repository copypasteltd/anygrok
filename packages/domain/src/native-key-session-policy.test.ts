import {expect,test} from 'vitest';
import {createInitialState} from './state.js';
import {nativeKeySessionPolicy} from './native-key-session-policy.js';
const now='2026-12-02T08:00:00.000Z';
test('only genuinely unmanaged legacy state retains the 30-minute default; an expectation is not a new policy',()=>{
    const state=createInitialState({demo:false,now});
    expect(nativeKeySessionPolicy(state,{environment:'fixture',now})).toEqual({idleTtlMs:1800000,managed:false});
    expect(nativeKeySessionPolicy(state,{environment:'fixture',now,expectedIdleTtlMs:1800000})).toEqual({idleTtlMs:1800000,managed:false});
    for(const expectedIdleTtlMs of [120000,0,NaN,Infinity,1800001])expect(()=>nativeKeySessionPolicy(state,{environment:'fixture',now,expectedIdleTtlMs})).toThrow('NATIVE_KEY_IDENTITY_POLICY_UNAVAILABLE');
});
test('managed scope marker without valid current signed artifact/approval never falls back to 30 minutes',()=>{
    const state=createInitialState({demo:false,now});state.gates['config_runtime/identity_policy']={configured:true};
    expect(()=>nativeKeySessionPolicy(state,{environment:'fixture',now,expectedIdleTtlMs:1800000})).toThrow('NATIVE_KEY_IDENTITY_POLICY_UNAVAILABLE');
    expect(()=>nativeKeySessionPolicy(state,{environment:'fixture',now:'not-a-clock'})).toThrow('NATIVE_KEY_IDENTITY_POLICY_UNAVAILABLE');
});
