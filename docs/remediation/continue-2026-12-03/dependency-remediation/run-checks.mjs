import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const out = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(out, '../../../..');
const scratch = path.join(out, '.scratch'); await mkdir(scratch, { recursive: true });
const db = createRequire(path.join(root, 'packages/db/package.json'));
const allow = ['PATH','Path','SYSTEMROOT','SystemRoot','WINDIR','COMSPEC','ComSpec','PATHEXT'];
const env = Object.fromEntries(allow.filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
Object.assign(env, { HOME: scratch, USERPROFILE: scratch, TEMP: scratch, TMP: scratch, TMPDIR: scratch, CI: '1', NO_COLOR: '1', CHECKPOINT_DISABLE:'1', PRISMA_HIDE_UPDATE_MESSAGE:'1', PRISMA_SKIP_POSTINSTALL_GENERATE:'1' });
const checks = [];
function run(name, args, { cwd = root, extra = {}, expectedExit = 0 } = {}) {
 const startedAt = new Date().toISOString();
 const result = spawnSync(process.execPath, args, { cwd, env: { ...env, ...extra }, encoding:'utf8', maxBuffer:8*1024*1024, timeout:90000, windowsHide:true });
 checks.push({name,args,cwd:path.relative(root,cwd)||'.',expectedExit,exitCode:result.status,error:result.error?.message??null,startedAt,finishedAt:new Date().toISOString(),status:!result.error&&result.status===expectedExit?'PASS':'FAIL'});
 for (const [stream,text] of [['stdout',result.stdout??''],['stderr',result.stderr??'']]) awaitableWrites.push(writeFile(path.join(out,name+'.'+stream+'.txt'),text));
 console.log(JSON.stringify(checks.at(-1))); console.log(result.stdout??''); console.error(result.stderr??'');
}
const awaitableWrites=[];
run('vitest-help',['node_modules/vitest/vitest.mjs','--help']);
run('node-regression',['--test','--test-concurrency=1','scripts/tests/dependency-remediation.test.mjs']);
run('focused-vitest',['node_modules/vitest/vitest.mjs','run','--maxWorkers=1','--coverage','--coverage.reporter=json','--coverage.reportsDirectory='+path.join(out,'focused-coverage'),'packages/ui/src/focus-restoration.test.ts','packages/contracts/src/headers.test.ts','packages/contracts/src/contracts.test.ts','-t','restores connected opener|does not focus missing removed or disabled opener|normalizes names but never changes header value lexemes|requires only headers flagged for the selected operation|checks optional Step-Up UUID and rejects duplicate case-insensitive headers|retains the exact reviewed OpenAPI JSON snapshot']);
run('prisma-validate',[path.join(path.dirname(db.resolve('prisma/package.json')),'build/index.js'),'validate','--schema',path.join(root,'packages/db/prisma/schema.prisma')],{cwd:scratch,extra:{ DATABASE_URL:'postgresql://fixture:fixture@dependency-remediation.invalid:1/synthetic',PRISMA_SCHEMA_ENGINE_BINARY:path.join(root,'node_modules/.pnpm/@prisma+engines@6.19.3/node_modules/@prisma/engines/schema-engine-windows.exe') }});
await Promise.all(awaitableWrites);
await writeFile(path.join(out,'checks.json'), JSON.stringify({schemaVersion:'anygrok.dependency-remediation-checks.v1',node:process.version,checks,limitations:['Only authored inert Prisma config module executes. No lifecycle, generation, migration, seed, database query, build, full suite, browser or remote write.','Local node toolchain checks do not prove public request exploitability or human legal approval.']},null,2)+'\n');
if(checks.some(check=>check.status!=='PASS')) process.exitCode=1;
