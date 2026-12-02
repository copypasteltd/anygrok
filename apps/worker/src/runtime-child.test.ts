import {it,expect} from 'vitest';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
it('runs the actual factory and injected HTTP in an independent Node child process',async()=>{const result=await promisify(execFile)(process.execPath,['--import','tsx','apps/worker/src/runtime-child-fixture.mjs'],{cwd:process.cwd(),timeout:20000,windowsHide:true});expect(result.stdout).toContain('"typed_provision_ready":true');expect(result.stdout).toContain('"io_outside_transactions":true');expect(result.stdout).toContain('"real_network":false');},30000);
