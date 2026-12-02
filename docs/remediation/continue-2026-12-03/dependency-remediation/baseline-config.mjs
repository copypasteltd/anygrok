import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = path.resolve('.'), db = createRequire(path.join(root, 'packages/db/package.json'));
const prisma = createRequire(db.resolve('prisma/package.json'));
const configPath = prisma.resolve('@prisma/config');
const config = createRequire(configPath);
const { deepmerge } = await import(pathToFileURL(config.resolve('deepmerge-ts')).href);
assert.equal(typeof deepmerge, 'function');
assert.deepEqual(deepmerge({ migrations: { path: 'migrations' }, flags: ['a'] }, { migrations: { seed: 'synthetic-never-run' }, flags: ['b'] }), { migrations: { path: 'migrations', seed: 'synthetic-never-run' }, flags: ['a', 'b'] });
const dir = await mkdtemp(path.join(root, 'docs/remediation/continue-2026-12-03/dependency-remediation/config-baseline-'));
try {
 await writeFile(path.join(dir, 'package.json'), JSON.stringify({ private: true }));
 await writeFile(path.join(dir, 'prisma.config.cjs'), 'module.exports = ' + JSON.stringify({ schema: 'schema.prisma', migrations: { path: 'migrations', seed: 'synthetic-never-run' } }));
 const result = await prisma('@prisma/config').loadConfigFromFile({ configRoot: dir, configFile: path.join(dir, 'prisma.config.cjs') });
 assert.equal(result.error, undefined);
 assert.equal(result.config.schema, path.join(dir, 'schema.prisma'));
 assert.equal(result.config.migrations.seed, 'synthetic-never-run');
 assert.equal(result.config.migrations.path, path.join(dir, 'migrations'));
 console.log(JSON.stringify({status:'BASELINE_CONFIG_MERGE_PASS',node:process.version,prisma:prisma('./package.json').version,config:JSON.parse(await readFile(path.join(path.dirname(configPath), '../package.json'), 'utf8')).version,deepmerge:JSON.parse(await readFile(path.join(path.dirname(config.resolve('deepmerge-ts')), '../package.json'), 'utf8')).version}));
} finally { await rm(dir, {recursive:true,force:true}); }
