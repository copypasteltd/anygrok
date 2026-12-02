import { test, afterAll } from 'vitest';
import { registerStoreTests, cleanupStoreTests } from './store-cases.js';
registerStoreTests((name, fn) => test(name, fn));
afterAll(cleanupStoreTests);

