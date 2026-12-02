import {spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {selectSource,forbidden} from './package-source.mjs';
const run=(args,input)=>{const r=spawnSync('git',args,{encoding:'utf8',input,timeout:600000,maxBuffer:8*1024*1024,windowsHide:true});if(r.status!==0)throw Error('Git '+args[0]+': '+r.stderr);return r.stdout;};
const selection=await selectSource(process.cwd()),chosen=new Set(selection.files);
const untracked=run(['ls-files','--others','--exclude-standard','-z']).split('\0').filter(Boolean),excluded=untracked.filter(p=>!chosen.has(p));
await mkdir('.runtime/publication',{recursive:true});await writeFile('.runtime/publication/excluded-untracked.json',JSON.stringify(excluded,null,2));console.log(JSON.stringify({selected:chosen.size,untracked:untracked.length,excluded:excluded.map(p=>({path:p,forbidden:forbidden(p)})).slice(0,80)}));
if(!process.argv.includes('--stage'))process.exit(0);
if(excluded.length)throw Error('Unselected untracked paths remain; inspect exact list before Git mutation');
const scan=JSON.parse(await readFile('docs/remediation/continue-2026-12-03/final-secret-scan.json','utf8'));if(!scan.ok||scan.findings.length)throw Error('Publication secret scan failed');
run(['symbolic-ref','HEAD','refs/heads/main']);run(['config','user.name','AnyGrok Automation']);run(['config','user.email','noreply@anygrok.invalid']);
const remote='git@github.com:copypasteltd/anygrok.git';const r=spawnSync('git',['remote','get-url','origin'],{encoding:'utf8',windowsHide:true});if(r.status===2)run(['remote','add','origin',remote]);else if(r.status!==0||r.stdout.trim()!==remote)throw Error('Unexpected origin');
await writeFile('.runtime/publication/paths.nul',selection.files.join('\0')+'\0');for(let offset=0;offset<selection.files.length;offset+=100){const batch=selection.files.slice(offset,offset+100);run(['-c','core.fsmonitor=false','add','--',...batch]);console.log(JSON.stringify({stagedThrough:Math.min(offset+100,selection.files.length),total:selection.files.length}));}
const staged=run(['diff','--cached','--name-only','-z']).split('\0').filter(Boolean);if(staged.some(p=>!chosen.has(p))||staged.length!==chosen.size)throw Error('Staged set differs from reviewed publication selection');
console.log(JSON.stringify({staged:staged.length,remote,branch:'main',identity:'AnyGrok Automation',result:'READY_FOR_REVIEWED_COMMIT'}));
