// Generate first. This test deliberately does not connect or execute SQL.
import assert from 'node:assert/strict';
const sourcePath = new URL('../src/postgres-store.ts', import.meta.url);
const compiledPath = new URL('../dist/postgres-store.js', import.meta.url);
const generatedFromSource = new URL('../generated/client/index.js', sourcePath);
const generatedFromDist = new URL('../generated/client/index.js', compiledPath);
assert.equal(generatedFromSource.href, generatedFromDist.href);
const generated = await import(generatedFromSource.href);
assert.equal(generated.Prisma.prismaVersion.client, '6.19.3');
const client = new generated.PrismaClient({
  datasourceUrl: 'postgresql://validation_only@127.0.0.1:1/anygrok_schema_validation?schema=anygrok_business',
  log: [],
});
try {
  assert.equal(typeof client.$transaction, 'function');
  assert.equal(typeof client.runtimeState.findUnique, 'function');
  assert.equal(typeof client.platformUser.findUnique, 'function');
  assert.equal(typeof client.externalIdentity.findUnique, 'function');
  assert.equal(typeof client.auditEvent.findUnique, 'function');
  const model = generated.Prisma.dmmf.datamodel.models.find(model => model.name === 'RuntimeState');
  assert.equal(model.dbName, 'runtime_state');
  console.log('Prisma 6.19.3 generated client imports from source/dist sibling path; RuntimeState delegate present; no connection or SQL executed.');
} finally { await client.$disconnect(); }
