import {readFile,writeFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {selectSource} from './package-source.mjs';
const root=process.cwd(),selection=await selectSource(root),hash=b=>createHash('sha256').update(b).digest('hex');
const files=[];for(const p of selection.files){const b=await readFile(p);if(b.length>95000000)throw Error('Git file exceeds publication budget: '+p);files.push({path:p,bytes:b.length,sha256:hash(b)});}
const docs=selection.files.filter(p=>p==='README.md'||p==='README.en.md'||/^(?:apps\/[^/]+|packages\/[^/]+)\/README(?:\.en)?\.md$/.test(p)||/^docs\/(?:guides|branches|media)\/.*\.md$/.test(p));const missing=[];let links=0;
for(const p of docs){const text=await readFile(p,'utf8');for(const m of text.matchAll(/\]\((?:<([^>]+)>|([^\s)]+))(?:\s+[^)]*)?\)/g)){const raw=m[1]??m[2];if(/^(?:[a-z]+:|#|\/)/i.test(raw))continue;links++;const target=decodeURIComponent(raw.split('#')[0].split('?')[0]);const absolute=path.resolve(root,path.dirname(p),target);if(!absolute.startsWith(root+path.sep)||!await stat(absolute).then(x=>x.isFile()||x.isDirectory()).catch(()=>false))missing.push({source:p,target:raw});}}
const report={schema_version:'anygrok.publication-readiness.v1',created_at:new Date().toISOString(),sourceFiles:files.length,totalBytes:files.reduce((n,x)=>n+x.bytes,0),largest:files.toSorted((a,b)=>b.bytes-a.bytes).slice(0,12),readmes:docs.length,linksChecked:links,missingLinks:missing,files};
await writeFile('docs/releases/publication-readiness.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({...report,files:undefined}));if(missing.length)process.exitCode=1;
