# Round 3 — isolated Key source attestor runtime progression

## Result and release status

**Source-only synthetic verification passed; current release hold is preserved.** The real isolated class, HTTP server and CLI now route `native_key_readback` through the existing independent Key verifier. This is not native Key create support, a production deployment, a PostgreSQL execution test or a complete root build.

Owned changes only:
- [Isolated attestor, trusted registry projection and read-only-role check](<D:/dev/copypaste/anygrok/apps/worker/src/native-source-attestor.ts>).
- [Isolated executable CLI](<D:/dev/copypaste/anygrok/apps/worker/src/native-source-attestor-main.ts>).
- [Twenty new real-server/CLI tests](<D:/dev/copypaste/anygrok/apps/worker/src/native-key-attestor.test.ts>).
- This report. Existing attestor tests were run unchanged; no native core, source-client, DB implementation, SQL migration, facade or policy-bootstrap edits belong to this change.

## Actual authority path

1. [NativeSourceAttestor options and dispatch](<D:/dev/copypaste/anygrok/apps/worker/src/native-source-attestor.ts#L12-L20>) add `lookupEvidence?: (id) => Promise<DomainRecord | undefined>` and explicit `keySource?: { supported: true }`. The capability is admitted only for a `bff` runtime binding, a real `NativeSub2ApiClient`, delegation resolver and trusted lookup. The CLI constructs that client with profile `source-verifier`, not a native write identity.
2. [The real attest branch](<D:/dev/copypaste/anygrok/apps/worker/src/native-source-attestor.ts#L59-L62>) calls `verifyNativeKeySource` before registry probe or Ed25519 signing. The attestor snapshots the untrusted candidate before awaiting. The helper independently binds original operation/intent/fixed plan, first-send fence, namespace, original app session, policy, owner and complete native inventory. It deliberately ignores caller `rawFacts` and never promotes a worker desired result into authority.
3. **Every Key operation**, including update and revoke, looks up its original `native_key_policy` through the trusted independent port. No `state.evidenceRecords` fallback is added. [The isolated DB projection](<D:/dev/copypaste/anygrok/apps/worker/src/native-source-attestor.ts#L36-L45>) wraps the public `@anygrok/db` `databaseTrustedEvidenceLookup`, which reads the signed normalized registry and excludes current revocations on every call.
4. The projection requires the raw receipt digest, exact native verifier method, namespace, issuer, payload digest, target digest and live timestamps. Only inside this isolated trusted port are normalized fields converted to exact DomainRecord authority fields, including payload, `payload_digest`, `receipt_digest`, issuer/verified-by, `verified_at`, `revoked_at` and `source_raw_digest`. The normalized registry does not expose a separate verification timestamp: the already-verified receipt issuance timestamp is used for the bounded helper projection, not a worker-supplied timestamp. Signature verification and issuer admission remain the DB registry ingestion authority; a digest or a derived DomainRecord is not a substitute for that ingestion trust.
5. [CLI serve setup](<D:/dev/copypaste/anygrok/apps/worker/src/native-source-attestor-main.ts#L22-L29>) opens the dedicated read-only business database, requires SELECT on runtime state, signed registry and revocations, and refuses superuser/create-role/create-DB/bypass-RLS/schema-CREATE or any business-table/column write privilege. It performs a parameterized SELECT lookup and live registry readiness probe. There is no role switch, SQL write, DB mutation credential, native Key write call or original-create capture. Startup failures close the client/DB.

## Readback is not original create provenance

- Advertised and emitted kind is **only `native_key_readback`**. Neither `native_key_mapping` nor `native_key_create_receipt` can be enabled as a Key output, even by routing it through `originalCapture`.
- An original create readback can only be evaluated when another independent authority has **already registered** an exact original `native_key_create_receipt`, or a complete `native_key_mapping`. Both are looked up independently with current revocations. A mutable marker, an asserted returned ID, a state record or a one-page worker claim cannot create that prerequisite. The tests using separately signed synthetic original prerequisites demonstrate this boundary only; they do not implement a capture source.
- The CLI has **no original-create transport capture** and continues to have no auth-url/exchange original capture. No missing native provenance was invented.
- Per root coordination, this round's runtime facade/coordinator allows **update/revoke only**, with create disabled. Generic signed readiness `native_key_readback` means readback capability only, never original-create capability. The existing strict signed readiness body is unchanged; no `key_source` extension is added. CLI check-config output may report configuration-only metadata but explicitly says not ready and original create unsupported.

## Explicit CLI configuration / session limit

The existing CLI schema accepts the optional non-secret fragment:

```json
{
  "allowed_kinds": ["native_key_readback"],
  "key_source": { "supported": true },
  "delegation_secret_directory": "<absolute operator-managed directory>"
}
```

This fragment must be part of the existing complete private attestor configuration with a matching `binding.profile = "bff"`. It adds no new credential domain. `--check-config` does not connect to a database, contact native HTTP or establish readiness; `--serve` requires the existing separate read-only DB, source-read, service/registry and delegation secrets. Native write-domain environment variables are rejected.

**Session idle timeout remains the helper's fixed 1,800,000 ms (30 minutes).** No `sessionIdleTimeoutMs` port/config schema was introduced and no TTL silently changed. Other runtime components using configurable idle timeouts must not assume that configuration was propagated here; root must coordinate any future schema-backed change. Tests exercise the exact cutoff, expiry, revocation and wrong audience.

## Bounded verification, actual commands and exits

Working directory: repository root, Node v24.21.0. No installs, Docker, WSL, real credentials, live native calls or real PostgreSQL were used. Native HTTP is a real `NativeSub2ApiClient` with injected synthetic fetch; the only actual HTTP listeners are ephemeral loopback servers that close after each test. Signed registry data enters the synthetic SQL boundary through the **public** `verifyRawEvidenceReceipt`; emitted raw server bytes are read by that same public verifier, not merely checked for a called promise.

```text
node node_modules/vitest/vitest.mjs run apps/worker/src/native-key-attestor.test.ts apps/worker/src/native-source-attestor.test.ts --maxWorkers=1 --minWorkers=1
# Exit 0: 2 files, 25/25 tests passed (20 new + 5 unchanged); final run 9.73 s.

node node_modules/typescript/bin/tsc -p apps/worker/tsconfig.json --noEmit --incremental false --composite false --pretty false
# Exit 0: scoped worker noEmit.

node node_modules/typescript/bin/tsc --noEmit --target ES2023 --module NodeNext --moduleResolution NodeNext --strict --exactOptionalPropertyTypes --noUncheckedIndexedAccess --skipLibCheck apps/worker/src/native-source-attestor.ts apps/worker/src/native-source-attestor-main.ts apps/worker/src/native-key-attestor.test.ts --pretty false
# Exit 0: owned sources + new tests, strict scoped noEmit.
```

These three commands also completed sequentially in the final collected job with exit 0. An earlier first test run exited 1 (23/25): the new test helper tried parsing empty 404 as JSON and the mapping fixture incorrectly included an original-receipt-only marker/time. Only the new fixture was repaired; unchanged production checks were not weakened. All relevant jobs were collected.

Covered: real raw signing/DB verification and byte/signature tamper; strict readiness; missing flag/signer/lookup/delegation/registry; original namespace/fence/owner/policy binding; current revocations; missing raw digest/weak authority; no aggregate fallback for all operations; complete paginated reads, partial pages, restrictions/enum/owner mismatch; native auth failures; fixed session cutoff; old kind rejection; separate original-create prerequisite; read-only SELECT/no-write query shape; executable CLI configuration rejection and unchanged non-Key attestor compatibility.

## Remaining / not claimed

- Root owns the facade, policy bootstrap, runtime create-disable gate and integrated full build. Those changes are not certified by this scoped attestor run.
- No PostgreSQL query execution, role deployment, migration/trigger, lock/concurrency or production registry/operator deployment was tested. Role SQL is checked structurally via injected SQL port, not a running server.
- No original native create/auth/exchange capture source exists here. No production Key readiness or release-unhold is asserted.
- Independent registry signer/issuer provisioning, live private ingress, delegated secret lifecycle and source client setup still require separately authorized deployment evidence.
