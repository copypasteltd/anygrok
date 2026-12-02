export type PublishedRoute = { method: 'POST'; path: string; protocol: string; streaming: boolean; baseUrl: string };
const record=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
export function publishedRoutes(catalog:unknown, now=Date.now()):PublishedRoute[] {
    const root=record(catalog), deployment=record(root.deployment);
    if(root.stale===true || typeof deployment.valid_until!=='string' || !Number.isFinite(Date.parse(deployment.valid_until)) || Date.parse(deployment.valid_until)<=now || !Array.isArray(deployment.evidence_refs) || !deployment.evidence_refs.length || !Array.isArray(deployment.api_routes)) return [];
    return deployment.api_routes.flatMap(value=>{const route=record(value); if(route.method!=='POST'||typeof route.path!=='string'||!/^\/v1\/[a-z0-9_/-]+$/.test(route.path)||route.path.includes('//')||typeof route.protocol!=='string'||typeof route.streaming!=='boolean'||typeof route.base_url!=='string')return[];try{const url=new URL(route.base_url);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')return[];return[{method:'POST' as const,path:route.path,protocol:route.protocol,streaming:route.streaming,baseUrl:url.origin}];}catch{return[];}});
}
export function routeExample(route:PublishedRoute):string {
    return '# 仅在你自己的服务端主动执行；会产生实际模型用量\n# 先按已发布协议准备 request.json，不在浏览器测试 Key\ncurl --request POST '+JSON.stringify(route.baseUrl+route.path)+' \\\n  --header "Authorization: Bearer $ANYGROK_API_KEY" \\\n  --header "Content-Type: application/json" \\\n  --data-binary @request.json'+(route.streaming?' \\\n  --no-buffer':'');
}
