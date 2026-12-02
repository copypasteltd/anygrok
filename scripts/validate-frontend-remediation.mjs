import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const node=process.execPath;
const tests=['apps/console/src/frontend.test.ts','apps/console/src/remediation.test.ts','apps/console/src/passkeys.test.ts','apps/console/src/governance-state.test.ts','apps/site/src/developer-contract.test.ts'];
const commands=[
 ['console-noemit',['node_modules/typescript/bin/tsc','--project','apps/console/tsconfig.json','--noEmit','--pretty','false'],root],
 ['site-noemit',['node_modules/typescript/bin/tsc','--project','apps/site/tsconfig.json','--noEmit','--pretty','false'],root],
 ['local-negative-tests',['node_modules/vitest/vitest.mjs','run',...tests,'--maxWorkers=1','--minWorkers=1','--reporter=json','--outputFile=docs/remediation/frontend-v05-phase2-tests.json'],root],
 ['console-production-build',[path.join(root,'node_modules/vite/bin/vite.js'),'build'],path.join(root,'apps/console')],
 ['ops-production-build',[path.join(root,'node_modules/vite/bin/vite.js'),'build','--mode','ops'],path.join(root,'apps/console')],
 ['site-production-build',[path.join(root,'node_modules/vite/bin/vite.js'),'build'],path.join(root,'apps/site')]
];
const results=[];const began=new Date().toISOString();let log='AnyGrok v0.5 frontend local synthetic validation only\n';
for(const [name,args,cwd] of commands){const started=new Date().toISOString();console.log('START '+name);const r=spawnSync(node,args,{cwd,encoding:'utf8',maxBuffer:16*1024*1024,timeout:600000,windowsHide:true});const entry={name,command:[node,...args],cwd,started,finished:new Date().toISOString(),exitCode:r.status,signal:r.signal,error:r.error?.message??null};results.push(entry);log+='\n=== '+name+' ===\n'+JSON.stringify(entry)+'\n'+(r.stdout??'')+'\nSTDERR\n'+(r.stderr??'');writeFileSync(path.join(root,'docs/remediation/frontend-v05-final-validation.log'),log);console.log('END '+name+' exit='+r.status);if(r.status!==0)break;}
const passed=results.length===commands.length&&results.every(r=>r.exitCode===0);writeFileSync(path.join(root,'docs/remediation/frontend-v05-final-validation.json'),JSON.stringify({began,finished:new Date().toISOString(),passed,scope:'Local synthetic unit/transport and static production builds; no browser, real credentials, resources, payments or providers tested',results},null,2)+'\n');process.exitCode=passed?0:1;
