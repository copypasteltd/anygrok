import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,writeFile,stat,realpath} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const sha=b=>createHash('sha256').update(b).digest('hex');
export function isolatedBuildEnvironment(input,runDirectory){
 const allowed=['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','COMSPEC','ComSpec','PATHEXT','HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','http_proxy','https_proxy','all_proxy','no_proxy'];
 const env=Object.fromEntries(allowed.flatMap(k=>input[k]===undefined?[]:[[k,input[k]]]));
 return {...env,HOME:path.join(runDirectory,'home'),USERPROFILE:path.join(runDirectory,'home'),LOCALAPPDATA:path.join(runDirectory,'home/local'),APPDATA:path.join(runDirectory,'home/app'),TEMP:path.join(runDirectory,'temp'),TMP:path.join(runDirectory,'temp'),TMPDIR:path.join(runDirectory,'temp'),npm_config_userconfig:path.join(runDirectory,'empty.npmrc'),npm_config_globalconfig:path.join(runDirectory,'empty-global.npmrc'),CI:'1',COREPACK_ENABLE_NETWORK:'0',npm_config_registry:'https://registry.npmjs.org',npm_config_manage_package_manager_versions:'false',PRISMA_SKIP_POSTINSTALL_GENERATE:'true',ANYGROK_BUNDLE_CANARY:'SYNTHETIC_ONLY_NOT_VALID_BUNDLE_CANARY_'+randomBytes(16).toString('hex').toUpperCase(),npm_config_cache:path.join(runDirectory,'npm-cache'),PNPM_HOME:path.join(runDirectory,'pnpm-home'),PNPM_MAX_WORKERS:'2'};
}
export async function cleanRebuild({archive,validation,python,allowInstall=false,reportPath,commandTimeoutMs=600000}){
 if(!allowInstall)throw Error('Clean reconstruction requires explicit --install-dependencies');
 if([archive,validation,python,reportPath].some(p=>typeof p!=='string'||!path.isAbsolute(p)))throw Error('Clean reconstruction paths must be absolute');
 if(!reportPath.endsWith('.json')||[archive,validation,python].some(p=>path.resolve(p).toLowerCase()===path.resolve(reportPath).toLowerCase())||await stat(reportPath).catch(()=>null))throw Error('Reconstruction report requires a new distinct JSON path');
 if(!Number.isSafeInteger(commandTimeoutMs)||commandTimeoutMs<1000||commandTimeoutMs>1200000)throw Error('Invalid reconstruction command deadline');
 const repository=path.resolve(fileURLToPath(new URL('../',import.meta.url))),runDirectory=await mkdtemp(path.join(tmpdir(),'anygrok-clean-rebuild-')),root=path.join(runDirectory,'source','anygrok');
 const immutable=JSON.parse(await readFile(validation,'utf8'));
 const report={schema_version:'anygrok.clean-source-rebuild.v1',status:'RUNNING',startedAt:new Date().toISOString(),archive:path.basename(archive),archiveSha256:immutable.sha256,sourceCommit:immutable.sourceCommit??null,candidate:immutable.candidate??null,node:process.version,platform:process.platform,arch:process.arch,root,runDirectory,dependencyStore:'new isolated store in reconstruction directory; no original node_modules or generated artifacts copied',network:'explicit official npm metadata/tarball dependencies; no business/native/IdP/payment endpoints',commands:[],originalSources:'NOT_CHANGED',externalAcceptance:'NOT_RUN'};
 const env=isolatedBuildEnvironment(process.env,runDirectory);report.bundleCanary={sha256:sha(env.ANYGROK_BUNDLE_CANARY),scope:"random synthetic environment-only marker supplied to builds and boundary scan; value not recorded"};await mkdir(path.join(runDirectory,'home/local'),{recursive:true});await mkdir(path.join(runDirectory,'home/app'),{recursive:true});await mkdir(path.join(runDirectory,'temp'));await writeFile(env.npm_config_userconfig,'');await writeFile(env.npm_config_globalconfig,'');let originalHashes;
 async function persist(){await mkdir(path.dirname(reportPath),{recursive:true});await writeFile(reportPath,JSON.stringify(report,null,2)+'\n');}
 async function command(name,args,cwd=root,extra={},executable=process.execPath){
  const started=Date.now(),index=report.commands.length,stdout=path.join(runDirectory,index+'-'+name+'.stdout.txt'),stderr=path.join(runDirectory,index+'-'+name+'.stderr.txt');
  const item={name,executable:executable===process.execPath?'node':executable===python?'python':'external',args:args.map(v=>v.startsWith(runDirectory)?'<rebuild>/'+path.relative(runDirectory,v).replaceAll('\\','/'):v),cwd:cwd===root?'<rebuild-source>':'<rebuild>',startedAt:new Date(started).toISOString(),status:'RUNNING',stdout,stderr};report.commands.push(item);await persist();
  const result=await new Promise((resolve,reject)=>{
   const child=spawn(executable,args,{cwd,env:{...env,...extra},windowsHide:true,stdio:['ignore','pipe','pipe']});let out='',err='',timedOut=false;child.stdout.on('data',b=>{out+=b;if(out.length>8*1024*1024)out=out.slice(-8*1024*1024);});child.stderr.on('data',b=>{err+=b;if(err.length>8*1024*1024)err=err.slice(-8*1024*1024);});
   const timer=setTimeout(()=>{timedOut=true;if(process.platform==='win32'){const kill=spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});kill.on('error',()=>child.kill('SIGKILL'));}else child.kill('SIGKILL');},commandTimeoutMs);child.once('error',e=>{clearTimeout(timer);reject(e);});child.once('close',(code,signal)=>{clearTimeout(timer);resolve({code,signal,out,err,timedOut});});
  });
  await writeFile(stdout,result.out);await writeFile(stderr,result.err);Object.assign(item,{exitCode:result.code,signal:result.signal,timedOut:result.timedOut,durationMs:Date.now()-started,status:result.code===0&&!result.timedOut?'PASS':'FAIL',stdoutSha256:sha(result.out),stderrSha256:sha(result.err)});await persist();console.log(JSON.stringify({step:name,...item,durationMs:item.durationMs,stdout:undefined,stderr:undefined}));if(item.status!=='PASS')throw Error('Clean reconstruction step failed: '+name+'; inspect retained logs');return result;
 }
 try{
  const bytes=await readFile(archive);if(sha(bytes)!==immutable.sha256||bytes.length!==immutable.bytes)throw Error('Immutable archive digest/size rejected');
  await command('extract',[path.join(repository,'scripts/clean-rebuild-extract.py'),'--archive',archive,'--validation',validation,'--destination',path.join(runDirectory,'source')],runDirectory,{},python);
  originalHashes=Object.fromEntries(await Promise.all(['package.json','pnpm-lock.yaml'].map(async p=>[p,sha(await readFile(path.join(root,p)))])));
  for(const p of ['node_modules','.tools','apps/api/dist','apps/site/dist','apps/console/dist','apps/console/dist-ops','packages/db/generated'])if(await stat(path.join(root,p)).catch(()=>null))throw Error('Clean source contains preinstalled artifact '+p);
  report.cleanStart={noDependencies:true,noToolCache:true,noBuilds:true,noGeneratedClient:true};await persist();
  await command('bootstrap',['--use-env-proxy','scripts/bootstrap.mjs','--download']);
  const pnpm=path.join(root,'.tools/pnpm10/bin/pnpm.cjs');
  await command('install',['--use-env-proxy',pnpm,'install','--frozen-lockfile','--ignore-scripts','--registry=https://registry.npmjs.org','--store-dir',path.join(runDirectory,'store'),'--package-import-method=copy','--network-concurrency=6']);
  const dependency=await realpath(path.join(root,'node_modules/typescript/lib/typescript.js'));if(!dependency.toLowerCase().startsWith((root+path.sep).toLowerCase()))throw Error('Installed parser escapes reconstruction root');
  report.installedResolution={typescript:dependency,scope:'fresh extracted node_modules only'};
  await command('locked-source',['scripts/verify-lock.mjs']);
  await command('extracted-verifier',['scripts/package-source.mjs','--verify-extracted',root]);
  await command('typecheck',['node_modules/typescript/bin/tsc','-b','--force','--pretty','false']);
  const vite=path.join(root,'node_modules/vite/bin/vite.js');
  await command('site-build',[vite,'build'],path.join(root,'apps/site'));
  await command('app-build',[vite,'build'],path.join(root,'apps/console'));
  await command('admin-build',[vite,'build','--mode','ops'],path.join(root,'apps/console'));
  await command('source-smoke',['--import','tsx','scripts/tests/runtime-smoke.mjs','source']);
  await command('compiled-smoke',['--conditions=production','scripts/tests/runtime-smoke.mjs','compiled']);
  await command('bundle-boundary',['scripts/verify-lock.mjs','--bundle-check']);
  await command('archive-regressions',['--test','--test-concurrency=1','scripts/tests/packaging.test.mjs'],root,{PYTHON_EXECUTABLE:python});
  for(const [p,h]of Object.entries(originalHashes))if(sha(await readFile(path.join(root,p)))!==h)throw Error('Frozen source manifest changed during reconstruction: '+p);
  report.status='PASS';report.completedAt=new Date().toISOString();report.frozenInputs=originalHashes;report.scope='Fresh source extraction, independently installed frozen dependencies, service/app/admin/site builds, source+compiled synthetic in-memory smoke, archive regressions; no production or database acceptance';await persist();return report;
 }catch(error){report.status='FAIL';report.completedAt=new Date().toISOString();report.error=error.message;await persist();throw error;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
 try{const a=process.argv.slice(2),o={};for(let i=0;i<a.length;i++){if(a[i]==='--install-dependencies'){o.allowInstall=true;continue;}const k={'--archive':'archive','--validation':'validation','--python':'python','--report':'reportPath'}[a[i]];if(!k||!a[i+1]||o[k])throw Error('Usage: clean-rebuild.mjs --archive absolute-zip --validation absolute-json --python absolute-executable --report absolute-json --install-dependencies');o[k]=a[++i];}console.log(JSON.stringify(await cleanRebuild(o)));}catch(e){console.error(e.message);process.exitCode=1;}
}
