import { defineConfig } from 'vitest/config';
export default defineConfig({esbuild:{jsx:"automatic"},test:{include:['packages/**/*.test.ts','apps/**/*.test.ts','apps/**/*.test.tsx','tests/integration/**/*.test.ts'],exclude:['**/node_modules/**'],testTimeout:20000,hookTimeout:20000,coverage:{provider:'v8',reporter:['text','json','html'],exclude:['**/*.test.ts','**/dist/**','docs/**']}}});
