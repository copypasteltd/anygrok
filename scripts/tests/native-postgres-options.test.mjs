import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {nativePgOptions,runNativePostgresAcceptance} from '../native-postgres-acceptance.mjs';
test('native PG runner requires explicit startup and exact operator-selected paths',async()=>{for(const args of [[],['--bin',path.resolve('tools'),'--output','report'],['--run','--bin','relative','--output','report'],['--run','--bin',path.resolve('tools'),'--output','report','--unknown'],['--run','--bin',path.resolve('tools'),'--bin',path.resolve('other'),'--output','report']])assert.throws(()=>nativePgOptions(args));const parsed=nativePgOptions(['--run','--bin',path.resolve('tools'),'--output','report']);assert.equal(parsed.run,true);assert.equal(parsed.bin,path.resolve('tools'));assert.equal(parsed.output,'report');await assert.rejects(runNativePostgresAcceptance({bin:path.resolve('tools'),output:'report'}),/explicit/);});
