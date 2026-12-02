import {spawnSync} from 'node:child_process';
import {open,readFile,writeFile,mkdir,stat,realpath,unlink} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {selectSource} from './package-source.mjs';
const root=process.cwd(),git=(a,o={})=>{const r=spawnSync('git',a,{encoding:'utf8',timeout:600000,maxBuffer:8*1024*1024,windowsHide:true,...o});if(r.status!==0)throw Error('Git '+a[0]+': '+r.stderr);return r.stdout;};
const before=spawnSync('git',['rev-parse','--verify','refs/heads/main'],{encoding:'utf8',windowsHide:true});if(before.status===0)throw Error('Initial import refuses existing main history');
const probe=spawnSync('powershell.exe',['-NoProfile','-Command',"@(Get-CimInstance Win32_Process | Where-Object {$_.Name -eq 'git.exe'}).Count"],{encoding:'utf8',timeout:20000,windowsHide:true});if(probe.status!==0||Number(probe.stdout.trim())!==0)throw Error('Active Git process prevents import');
const lock=path.join(root,'.git/index.lock');const l=await stat(lock).catch(()=>null);if(l){if(l.size!==0||path.dirname(await realpath(lock))!==await realpath('.git'))throw Error('Unexpected Git lock');await unlink(lock);}
const scan=JSON.parse(await readFile('docs/remediation/continue-2026-12-03/final-secret-scan.json','utf8'));if(!scan.ok||scan.findings.length)throw Error('Secret scan is not clean');
const selection=await selectSource(root);await mkdir('.runtime/publication',{recursive:true});const file='.runtime/publication/initial-import.bin',h=await open(file,'w');const put=async value=>{await h.write(typeof value==='string'?Buffer.from(value):value);};const message='Publish AnyGrok source, bilingual documentation and actual UI media';
await put('commit refs/heads/main\ncommitter AnyGrok Automation <noreply@anygrok.invalid> '+Math.floor(Date.now()/1000)+' +0800\ndata '+Buffer.byteLength(message)+'\n'+message+'\n');
let size=0;for(const p of selection.files){const b=await readFile(p);await put('M 100644 inline '+JSON.stringify(p)+'\ndata '+b.length+'\n');await put(b);await put('\n');size+=b.length;}await put('\ndone\n');await h.close();
const input=await open(file,'r');try{console.log(git(['fast-import','--quiet','--date-format=raw'],{stdio:[input.fd,'pipe','pipe']}));}finally{await input.close();}
git(['read-tree','--reset','refs/heads/main']);const commit=git(['rev-parse','refs/heads/main']).trim();const paths=git(['ls-tree','-r','--name-only','-z',commit]).split('\0').filter(Boolean);if(paths.length!==selection.files.length||paths.some((p,i)=>p!==selection.files[i]))throw Error('Imported tree member set differs from reviewed source');
const diff=git(['diff','--name-only']);if(diff.trim())throw Error('Imported worktree differs from reviewed bytes: '+diff.slice(0,1000));
console.log(JSON.stringify({commit,files:paths.length,bytes:size,status:'INITIAL_CANONICAL_COMMIT_VERIFIED'}));
