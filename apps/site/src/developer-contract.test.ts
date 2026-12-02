import {describe,it,expect} from 'vitest';
import {publishedRoutes,routeExample} from './developer-contract';
const now=Date.parse('2026-12-02T00:00:00Z');
const catalog=(route:unknown)=>({stale:false,deployment:{valid_until:'2099-01-01T00:00:00Z',evidence_refs:['synthetic-evidence'],api_routes:[route]}});
const approved={method:'POST',path:'/v1/responses',protocol:'responses',streaming:true,base_url:'https://api.example.test'};
describe('published model route examples',()=>{
 it('does not infer endpoint from an OpenAI protocol label',()=>expect(publishedRoutes({items:[{protocols:['openai'],capability_status:'approved'}]},now)).toEqual([]));
 it.each([{},null,{...approved,base_url:'http://api.example.test'},{...approved,base_url:'https://secret:password@example.test'},{...approved,method:'GET'},{...approved,path:'/admin/login'},{...approved,path:'/v1/../admin'},{...approved,streaming:'true'}])('rejects unapproved malformed endpoint %j',route=>expect(publishedRoutes(catalog(route),now)).toEqual([]));
 it('does not publish stale, expired or evidence-free deployment',()=>{expect(publishedRoutes({...catalog(approved),stale:true},now)).toEqual([]);const c=catalog(approved);c.deployment.valid_until='2020-01-01T00:00:00Z';expect(publishedRoutes(c,now)).toEqual([]);c.deployment.valid_until='2099-01-01T00:00:00Z';c.deployment.evidence_refs=[];expect(publishedRoutes(c,now)).toEqual([]);});
 it('generates only the exact approved responses path with no fabricated payload protocol',()=>{const r=publishedRoutes(catalog(approved),now);expect(r).toHaveLength(1);expect(routeExample(r[0]!)).toContain('https://api.example.test/v1/responses');expect(routeExample(r[0]!)).not.toContain('/chat/completions');expect(routeExample(r[0]!)).toContain('@request.json');expect(routeExample(r[0]!)).toContain('--no-buffer');});
});
