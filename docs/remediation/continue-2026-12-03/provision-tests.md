# Provisioning producer and authoritative replay tests

Scope: only [the bounded producer suite](../../../packages/db/tests/provisioning-producer.test.ts) and [its test fixture](../../../packages/db/tests/fixtures/provisioning-producer.ts) are implemented here. This note records the commands and their limits. No production, shared, worker, or pre-existing test files are changed by this test work.

The suite contains 20 tests. Its successful path calls requestConsumerProvisioning, claimApprovedNativeDispatch, then applyProvisioningReceipt or holdNativeProvisioning, and passes each captured transition through createNormalizedStoreUnit. It also exercises the authenticated PlatformEngine request and replayAuthoritativeProposal, checking equality of both the aggregate and the fully rebuilt normalized unit.

The fixture extends nativeKeyNormalizedFixture as a test-only source foundation. It clears the old ready consumer/user mapping before the request; the actual producer allocates the consumer, operation, and outbox UUIDs. Policies use requestApproval and decideApproval with separate preparer and reviewer users. Human policy approvals remain distinct from native_http_verifier standard_groups and native_user_delegation facts. Original signed receipts and trusted source rows live in separate Maps, and registerEvidence verifies the signed immutable original. Tests do not import modules that register tests.

The frozen native_namespace includes the whole previous approved object, including contract_digest, created_at, and preapproved extras. The provisioning process actor and credential stay in the separate provisioning_identity and operation intent. Native user mappings are absent while pending and appear only after a valid original zero-balance readback. The fixture freezes the worker-shaped original non-secret command only after the real approved claim; the password is represented solely by its persisted reference.

Coverage includes pending UUID rows, exact namespace and identity freezing, real claim replay, changed same-epoch contract, missing metadata or identity, non-UUID credential, revoked approval, incomplete or duplicate capability proofs, duplicate groups, quarantine and browser-controlled native fields, repeated user request/no duplicate task, verified completion, conservative hold/recovery, send fences, exact operation/namespace/consumer/user/alias/groups/balance readback, live independent originals, immutable password reference, injected success outcomes, and authenticated request replay.

## Bounded commands

Run the one test file with existing local dependencies and one worker:

~~~bash
node node_modules/vitest/vitest.mjs run packages/db/tests/provisioning-producer.test.ts --maxWorkers=1 --minWorkers=1 --reporter=dot
~~~

For initial fault isolation, the same command with --bail=1 was used; it stops after the first failing test.

The scoped TypeScript check uses a temporary CommonJS script outside the repository, launched from the repository root with:

~~~bash
node --max-old-space-size=1536 C:/Users/carzy/AppData/Local/Temp/anygrok-provision-noemit-ba183160-69f0-4e80-a3e2-4e2c2dddee67.cjs
~~~

Its complete check configuration is:

~~~js
const ts = require(require.resolve('typescript', {paths: [process.cwd()]}));
const program = ts.createProgram([
  'packages/db/tests/provisioning-producer.test.ts',
  'packages/db/tests/fixtures/provisioning-producer.ts',
], {
  noEmit: true, strict: true, noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true, skipLibCheck: true,
  target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext, baseUrl: process.cwd(),
  paths: {'@anygrok/*': ['packages/*/src/index.ts']},
});
const diagnostics = ts.getPreEmitDiagnostics(program);
for (const diagnostic of diagnostics) {
  const at = diagnostic.file && diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start || 0);
  console.log((diagnostic.file ? diagnostic.file.fileName + ':' + (at.line + 1) + ': ' : '') +
    ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '));
}
console.log('diagnostics=' + diagnostics.length + ' sourceFiles=' + program.getSourceFiles().length);
process.exitCode = diagnostics.length ? 1 : 0;
~~~

This resolves package imports directly to source, so it neither builds nor emits dist artifacts. It typechecks the two roots and their transitive source dependency graph; it is not a full-workspace typecheck.

## Validation record

Initial bounded suite: 17 passed / 3 failed. Exact failures were reported to the root source owner: non-UUID provisioning credentials were accepted; readback operation_id was not checked; native_claim replay accepted aggregate capability copies with a missing independent source. Root source fixes address these predicates.

Initial scoped noEmit: passed, diagnostics=0, 439 transitive source files.

After the independent-source helper landed, the first positive claim replay exposed an additional exact source-owner issue: the native-method filter also rejected the legitimately human-attested policy approval. The fixture approval was kept human_attestation and the root owner was notified; no authority was fabricated to make the test pass.

Final bounded suite: **passed, 20/20 tests**, one file, one worker, 3.52 seconds. Final scoped noEmit: **passed, diagnostics=0, 440 transitive source files**. The human-approval exception is limited to policy approvals; native group, delegation, and user readback facts remain under their native-source method restrictions. Both owned TypeScript files were read back and reviewed; no trailing-whitespace lines or imported test modules were found.

## Limits

No PostgreSQL, SQL execution, network, native service, browser, Docker, WSL, dependency installation, full build, declaration emission, or dist changes are involved. These are synthetic independent-original tests of the in-memory producer, normalized mapping, and authoritative replay. They do not establish a live native deployment, database behavior, real HTTP attestation, or worker runtime readiness.
