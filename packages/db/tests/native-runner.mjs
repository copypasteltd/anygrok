// No package install, database, Redis, browser or virtualization required.
// node --experimental-transform-types --import ./packages/db/tests/source-loader.mjs --test ./packages/db/tests/native-runner.mjs
import { test, after } from 'node:test';
import { registerStoreTests, cleanupStoreTests } from './store-cases.ts';
registerStoreTests((name, fn) => test(name, fn));
after(cleanupStoreTests);
