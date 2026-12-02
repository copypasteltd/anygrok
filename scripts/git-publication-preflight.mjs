import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
const candidates=['C:/Windows/System32/OpenSSH/ssh.exe','C:/Program Files/Git/usr/bin/ssh.exe'];
const ssh=candidates.find(existsSync);if(!ssh)throw Error('No native SSH executable found');
const command='"'+ssh+'" -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15';
const r=spawnSync('git',['-c','core.sshCommand='+command,'ls-remote','--symref','git@github.com:copypasteltd/anygrok.git','HEAD','refs/heads/*'],{encoding:'utf8',timeout:60000,windowsHide:true});
console.log(JSON.stringify({ssh,remote:'git@github.com:copypasteltd/anygrok.git',exitCode:r.status,signal:r.signal,stdout:r.stdout,stderr:r.stderr,error:r.error?.message}));if(r.status!==0)process.exitCode=1;
