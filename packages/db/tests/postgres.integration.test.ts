import { test, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PostgresStore } from '../src/postgres-store.js';
import { seed } from './store-cases.js';
const authorized = process.env.ANYGROK_RUN_POSTGRES_TESTS === '1' && !!process.env.ANYGROK_TEST_DATABASE_URL;
if (!authorized) {
    test.skip('PostgreSQL integration skipped: no explicitly authorized, migrated PG17 business database URL (ANYGROK_RUN_POSTGRES_TESTS=1 + ANYGROK_TEST_DATABASE_URL)', () => { });
}
else {
    test('authorized PostgreSQL transaction rollback cross-connection serialization and restart', async () => {
        const key = 'db-integration-' + randomUUID();
        const options = { seed: seed(), demo: true, databaseUrl: process.env.ANYGROK_TEST_DATABASE_URL!, lockTimeoutMs: 20000 };
        const a = await PostgresStore.open(options);
        const b = await PostgresStore.open(options);
        try {
            await a.transaction(state => { state.configs[key] = { count: '0', exact: '999999999999999999.123456789012' }; });
            await expect(a.transaction(state => { state.configs[key]!.count = 'bad'; throw new Error('rollback'); })).rejects.toThrow('rollback');
            expect((await b.read()).configs[key]!.count).toBe('0');
            await Promise.all(Array.from({ length: 20 }, (_, index) => (index % 2 ? a : b).transaction(state => {
                state.configs[key]!.count = (BigInt(String(state.configs[key]!.count)) + 1n).toString();
            })));
            expect((await a.read()).configs[key]).toEqual({ count: '20', exact: '999999999999999999.123456789012' });
            const c = await PostgresStore.open(options);
            try {
                expect((await c.read()).configs[key]!.count).toBe('20');
            }
            finally {
                await c.close();
            }
        }
        finally {
            await a.transaction(state => { delete state.configs[key]; });
            await a.close();
            await b.close();
        }
    }, 60000);
}

