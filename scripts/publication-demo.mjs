import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
const root=process.cwd(),allowed=['PATH','Path','SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','COMSPEC','PATHEXT'];
const inherited=Object.fromEntries(allowed.flatMap(k=>process.env[k]===undefined?[]:[[k,process.env[k]]]));
const env={...inherited,NODE_ENV:'development',ANYGROK_MODE:'demo',ANYGROK_ENVIRONMENT:'simulation',STORE_DRIVER:'memory',HOST:'127.0.0.1',PORT:'4100',APP_ORIGIN:'http://127.0.0.1:5174',OPS_ORIGIN:'http://127.0.0.1:5175',SESSION_HMAC_KEY:randomBytes(32).toString('hex'),MOCK_WEBHOOK_SECRET:randomBytes(32).toString('hex')};
const children=[];let stopping=false;function start(label,args,cwd=root,extra={}){const c=spawn(process.execPath,args,{cwd,env:{...env,...extra},stdio:['ignore','pipe','pipe'],windowsHide:true});children.push(c);c.stdout.on('data',b=>process.stdout.write('['+label+'] '+b));c.stderr.on('data',b=>process.stderr.write('['+label+'] '+b));c.once('exit',code=>{if(!stopping){console.error(label+' exited '+code);void stop(code??1);}});}
async function stop(code=0){if(stopping)return;stopping=true;for(const c of children)if(c.exitCode===null)c.kill('SIGTERM');process.exitCode=code;}
process.once('SIGINT',()=>void stop());process.once('SIGTERM',()=>void stop());
start('api',['--import','tsx','scripts/demo-api-entry.ts']);const vite=path.join(root,'node_modules/vite/bin/vite.js');
start('site',[vite,'--host','127.0.0.1','--port','5173','--strictPort'],path.join(root,'apps/site'));
start('app',[vite,'--host','127.0.0.1','--port','5174','--strictPort'],path.join(root,'apps/console'));
start('admin',[vite,'--mode','ops','--host','127.0.0.1','--port','5175','--strictPort'],path.join(root,'apps/console'),{VITE_AUDIENCE:'ops'});
console.log('Publication capture: isolated memory DEMO ONLY; no native, identity-provider, payment or real funds.');
