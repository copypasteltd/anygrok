import {spawn} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';import {randomBytes} from 'node:crypto';
const root=path.resolve('.');await mkdir('.runtime',{recursive:true});
// Development keys live only in the launcher environment; restart intentionally invalidates old sessions.
const secrets={SESSION_HMAC_KEY:randomBytes(32).toString('hex'),MOCK_WEBHOOK_SECRET:randomBytes(32).toString('hex')};
const env={...process.env,...secrets,NODE_ENV:'development',ANYGROK_MODE:'demo',STORE_DRIVER:'file',STATE_FILE:path.join(root,'.runtime/state/platform.runtimestate'),APP_ORIGIN:'http://127.0.0.1:5174',OPS_ORIGIN:'http://127.0.0.1:5175',PORT:'4100',HOST:'127.0.0.1',PNPM_MAX_WORKERS:'2'};
const pnpm=path.join(root,'.tools/pnpm10/bin/pnpm.cjs');
const children=[];let stopping=false;
function start(label,args,extra={}){const c=spawn(process.execPath,[pnpm,...args],{cwd:root,env:{...env,...extra},stdio:['ignore','pipe','pipe'],windowsHide:true});c.stdout.on('data',b=>process.stdout.write('['+label+'] '+b));c.stderr.on('data',b=>process.stderr.write('['+label+'] '+b));c.on('exit',code=>{if(!stopping&&code!==0){console.error(label+' exited: '+code);void stop(code??1);}});children.push(c);}
async function stop(code=0){if(stopping)return;stopping=true;for(const c of children){if(process.platform==='win32'){spawn('taskkill',['/PID',String(c.pid),'/T','/F'],{stdio:'ignore'});}else c.kill('SIGTERM');}process.exitCode=code;}
process.once('SIGINT',()=>{void stop()});process.once('SIGTERM',()=>{void stop()});
start('api',['--filter','@anygrok/api','dev']);
start('site',['--filter','@anygrok/site','dev']);
start('console',['--filter','@anygrok/console','dev']);
start('ops',['--filter','@anygrok/console','exec','vite','--host','127.0.0.1','--port','5175','--strictPort'],{VITE_AUDIENCE:'ops',VITE_OPS_ORIGIN:'http://127.0.0.1:5175'});
console.log('AnyGrok DEMO ONLY: site :5173 / app :5174 / ops :5175 / API :4100. No real payments or upstream calls.');
