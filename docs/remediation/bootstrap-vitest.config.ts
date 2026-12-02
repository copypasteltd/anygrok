import { defineConfig } from 'vitest/config';
export default defineConfig({test:{include:['scripts/bootstrap-operations.test.ts'],testTimeout:20000,hookTimeout:20000,maxWorkers:1,minWorkers:1}});
