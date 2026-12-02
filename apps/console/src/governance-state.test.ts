import {describe,it,expect} from 'vitest';
import {parseArtifactPayload,evidenceMatches,canReviewOwn,checkoutUrl} from './governance-state';
import {opsRouteOperationsFor} from './route-meta';
const subject='00000000-0000-4000-8000-000000000001',digest='sha256:'+'a'.repeat(64),now=Date.parse('2026-12-02T00:00:00Z');
const query={timezone:'UTC',default_window_ms:60000,max_window_ms:86400000,snapshot_ttl_ms:60000};
describe('bounded source artifacts not client verification facts',()=>{
 it('parses only frozen fields and valid UTC query windows',()=>expect(parseArtifactPayload('query_policy',JSON.stringify(query))).toEqual(query));
 it.each([['unknown',{}],['query_policy',{...query,timezone:'local'}],['query_policy',{...query,default_window_ms:999999999999}],['query_policy',{...query,snapshot_ttl_ms:1}],['query_policy',{...query,arbitrary_native_path:'/admin'}],['query_policy',{...query,verified:true}],['model_catalog',{items:[],privateKey:'synthetic-do-not-save'}],['model_catalog',{items:[{verified:true}]}],['identity_policy',{webauthn:{password:'synthetic'}}],['identity_policy',JSON.parse('{"__proto__":{"verified":true}}')]])('rejects malformed or fabricated artifact %s', (kind,payload)=>expect(()=>parseArtifactPayload(kind as string,JSON.stringify(payload))).toThrow());
 it.each(['[]','null','false','{"timezone":','"payload"',' '.repeat(65537)])('rejects invalid JSON object or oversized artifact',raw=>expect(()=>parseArtifactPayload('query_policy',raw)).toThrow());
 it('does not confuse enabled feature request with already verified deployment',()=>expect(parseArtifactPayload('feature_flag','{"scope":"new_supply","enabled":false}')).toEqual({scope:'new_supply',enabled:false}));
});
describe('evidence scope and independent review',()=>{
 const source={subject_id:subject,target_digest:digest,status:'verified',revoked_at:null,expires_at:'2099-01-01T00:00:00Z'};
 it('only selects already verified exactscope evidence',()=>expect(evidenceMatches(source,subject,digest,now)).toBe(true));
 it.each([{status:'pending'},{status:true},{revoked_at:'2026-01-01T00:00:00Z'},{subject_id:'someone-else'},{target_digest:'sha256:'+'b'.repeat(64)},{expires_at:'2000-01-01T00:00:00Z'},{expires_at:'invalid'}])('does not authorize wrongscope revoked or expired evidence %j',patch=>expect(evidenceMatches({...source,...patch},subject,digest,now)).toBe(false));
 it('does not allow self-review or unknown requester',()=>{expect(canReviewOwn(subject,subject)).toBe(false);expect(canReviewOwn(null,subject)).toBe(false);expect(canReviewOwn('independent-reviewer',subject)).toBe(true);});
 it('separates identity/governance nav by exactoperation and never operator wildcard',()=>{expect(opsRouteOperationsFor('/ops/identity')).toEqual(['listOpsBootstrapRequests','listOpsRecoveryCases']);expect(opsRouteOperationsFor('/ops/governance')).toContain('listEvidence');expect(opsRouteOperationsFor('/ops/governance')).not.toContain('operator');expect(opsRouteOperationsFor('/ops/identity/fake')).toEqual(['']);});
});
describe('hosted checkout only explicit server projection',()=>{
 it('accepts an approved server HTTPS checkout only for awaiting receipt',()=>expect(checkoutUrl({checkout_url:'https://checkout.example.test/session/synthetic',receipt_status:'awaiting_confirmation'})).toBe('https://checkout.example.test/session/synthetic'));
 it.each([{checkout_url:'http://checkout.example.test'},{checkout_url:'javascript:alert(1)'},{checkout_url:'https://secret:password@checkout.example.test'},{checkout_url:'https://checkout.example.test/#token'},{checkout_url:null},{receipt_status:'confirmed'},{receipt_status:'unknown'}])('does not navigate invalid or terminal checkout %j',patch=>expect(checkoutUrl({receipt_status:'awaiting_confirmation',checkout_url:'https://checkout.example.test/',...patch})).toBeNull());
 it('does not infer payment from success URL params',()=>{expect(checkoutUrl({receipt_status:'unknown',success:true,checkout_url:'https://checkout.example.test/?success=true'})).toBeNull();expect(checkoutUrl({success:true})).toBeNull();});
});
