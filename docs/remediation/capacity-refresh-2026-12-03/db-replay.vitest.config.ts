import {defineConfig} from 'vitest/config';
import {fileURLToPath} from 'node:url';
export default defineConfig({resolve:{alias:{'@anygrok/domain':fileURLToPath(new URL('../../../packages/domain/src/index.ts',import.meta.url)),'@anygrok/db':fileURLToPath(new URL('../../../packages/db/src/index.ts',import.meta.url)),'@anygrok/contracts':fileURLToPath(new URL('../../../packages/contracts/src/index.ts',import.meta.url))}},test:{include:['packages/db/tests/supply-refresh-replay.test.ts'],maxWorkers:1,testTimeout:20000}});
