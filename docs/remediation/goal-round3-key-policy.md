# Round 3 — independent verifier native Key policy bootstrap

Status: **implemented and synthetically verified; production release remains HOLD**.

## Scope and API

This work owns only:

- [Native Key policy helper](<packages/db/src/native-key-policy-config.ts>) (new).
- [Verifier bootstrap script](<scripts/normalized-verifier.mjs>) (targeted edits).
- [Policy bootstrap tests](<packages/db/tests/native-key-policy-config.test.ts>) (new).
- This remediation note.

No facade, attestor, domain, schema, migration, or package root-export edits were made in this workstream. The integration owner handles the root exports.

The helper exports:

~~~ts
parseNativeKeyVerifierPolicy(value: unknown, environment: string): NativeKeyPolicy | undefined
requireNativeKeyVerifierPolicyBootstrap(
    state: PlatformState,
    policy: NativeKeyPolicy,
    environment: string,
    now: string,
    lookup: TrustedEvidenceLookup,
): Promise<NativeKeyPolicy>
~~~

Parsing returns undefined only for optional absence. Explicit null, incomplete objects, inherited/accessor/symbol fields, unknown properties (including api_verified), and out-of-bound values fail closed. It does not consult a database or confer evidence authority. All nested objects and feature arrays are independently cloned and frozen. The async bootstrap clones/freezes before its first await, so the caller cannot mutate policy inputs during an outstanding registry read.

## Configuration contract

The script reads optional config.nativeKeyPolicy. Its only fields are:

- writeIdentity: exactly environment, instance, epoch, credentialVersionRef, contractDigest, approvedAt.
- evidenceRef: canonical lowercase UUID (version 1–8, standard variant); never an aggregate verified flag.
- groups: exactly official and market, distinct canonical positive decimal native IDs in signed 64-bit range.
- accessProfiles: 1–256 canonical lowercase UUID keys, each mapping to exactly {group: 'official' | 'market'}.
- optional keyFields: 0–2 unique values from expiry and ip_allowlist. Omission remains omission; no budget/other feature is inferred.

Environment is bounded to 100 characters and must exactly match the verifier environment. Instance, epoch and credentialVersionRef are bounded to 200 characters. Identity text is nonempty, trim-exact, and control-free. contractDigest is exactly sha256 plus 64 lowercase hexadecimal digits. approvedAt is a bounded valid ISO instant with an explicit zone; local timestamps, date rollovers, leap seconds and invalid offsets are rejected.

**contractDigest remains the existing artifact-bound runtime contract reference.** It is not replaced by a new composite hash. The fingerprint remains the existing Round 1 normalized digest of:

~~~ts
{
  write_identity: policy.writeIdentity,
  groups: policy.groups,
  access_profiles: policy.accessProfiles,
  key_fields: [...(policy.keyFields ?? [])],
}
~~~

No sorting/re-encoding/defaulting changes the feature ordering or identity bytes. evidenceRef is not added to that snapshot.

The script caps configuration reads at 1 MiB before parsing. Only the pre-existing top-level fields plus nativeKeyPolicy are accepted. Existing required fields, optional sessionHmacKeyEnv / allowedSessionOrigins / sessionIdleTimeoutMs / rawReceiptAuthorities, and existing issuer key-file boundaries are retained. Trusted source/command/receipt profiles are bounded, allowlisted and scoped to the same environment. This work does not import private signing keys into the API/BFF or infer a shared session secret.

## Parse-only versus serve

### --check-config

Using the existing installed tsx invocation, --check-config reads synthetic/explicit key files as before, validates configuration, and exits before environment-secret reads, generated-client import, database initialization, service creation, or listening.

It reports:

- status: configuration-parsed
- nativeKeyPolicy: configuration-parsed, or absent-closed
- nativeKeyPolicyEvidence: not-checked
- database: not-connected
- a note explicitly stating policy evidence is not checked by this mode

A structurally valid future approvedAt may parse; only the current boot/evidence check can establish its timeliness. Parse success never means independently approved, deployed or production-ready. Malformed JSON and validation errors do not print supplied configuration values. Signing keys, session HMAC contents and service/database credentials are not printed.

### --serve

After the existing separate verifier DB-role check, and **before service creation/listen**, a configured policy requires:

1. The authoritative runtime snapshot, verified through the existing envelope parser/digest.
2. The current databaseTrustedEvidenceLookup read port, including its independent revocation exclusion. There is no fallback from a registry miss to state.evidenceRecords.
3. The existing requireNativeKeyPolicy check: exact native_key_policy kind, native_http_verifier method, subject/instance/epoch/environment, policy target/payload digests, original issuer/source reference, validity and authoritative evidence-row binding.
4. Additional bootstrap checks: mandatory nonempty rawDigest matching sha256: plus exactly 64 lowercase hex digits, approvedAt <= issuedAt <= now < expiresAt, explicit unrevoked/null status, nonempty bounded issuer/source reference, non-simulation authoritative projection, verified_by matching issuer, verification time, complete receipt fingerprint and matching optional projected source_raw_digest.

Bootstrap does not fetch original bytes or independently repeat their signature verification. It requires the digest-bound original receipt already admitted by the independent registry. A valid-format digest alone is not newly manufactured source evidence.

Any boot policy failure disconnects the DB client and throws before listening. An absent optional policy skips this boot check and leaves existing native Key claim/apply/mapping replay closed. Existing auth-session configuration remains required for serving.

## Lifespan / refresh / revocation

There is no silent policy refresh, TTL extension, evidence renewal, mutable hot replacement, or memoized registry authority. A policy change needs an independently registered matching receipt and explicit process restart/configuration update. Expired/missing/revoked current registry proof is still checked by existing requireNativeKeyPolicy on each policy-bearing replay. Tests verify a boot-approved policy can replay, then rejects after expiry or revocation even though the original aggregate row still appears verified. Optional policy absence also rejects claim replay. Conservative hold behavior remains unchanged.

## Executed synthetic validation

Final command and totals are recorded below after the final local run. All runs used installed native Windows Node 24, one Vitest worker, and synthetic keys/data. No install, Docker, WSL, real PostgreSQL, real native service, external source calls, cash, migration, or role changes were executed. Existing replay regression coverage includes a synthetic local loopback HTTP endpoint only.

~~~sh
node node_modules/vitest/vitest.mjs run packages/db/tests/native-key-policy-config.test.ts packages/db/tests/normalized-unit.test.ts packages/db/tests/native-key-replay.test.ts packages/db/tests/native-key-complete-replay.test.ts --maxWorkers=1 --minWorkers=1

node node_modules/typescript/bin/tsc --noEmit --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --module nodenext --moduleResolution nodenext --target es2023 --skipLibCheck packages/db/src/native-key-policy-config.ts packages/db/tests/native-key-policy-config.test.ts

node --check scripts/normalized-verifier.mjs
node --experimental-strip-types --check packages/db/src/native-key-policy-config.ts
~~~

- New policy tests include strict property/identity/group/UUID/feature/timestamp bounds, a seeded 80-case fast-check property preserving exact JSON digest under valid generated configurations and caller mutation, promise-time mutation isolation, exact original/aggregate proof binding and spoof failures, and boot-then-live replay expiry/revocation.
- Actual --check-config child processes use generated temporary Ed25519 private/public key files, real script argument/file handling, legacy absent-policy compatibility, all prior optional fields, configured policy with evidence-not-checked, unknown fields, byte cap and malformed JSON redaction. Temporary fixtures are removed.
- Actual --serve PostgreSQL startup was **NOT RUN**. Its pre-listen wiring is covered by the helper tests plus exact source-order checks on the actual script. This is deliberately not described as a real DB/listen acceptance test.
- No root tsc -b/build, dist rewrite, package install or full repository regression was run by this workstream. Scoped noEmit is the typecheck boundary.

Initial focused run: 93 new tests plus 20 existing tests = 113 passed / 0 failed, 4 files, exit 0. Initial scoped noEmit found fixture-only readonly and UUID-template map type issues (exit 2); these were corrected in the new test file and scoped noEmit then exited 0. Final focused rerun: **94 new tests + 20 existing tests = 114 passed / 0 failed, 4 files, exit 0** (13.25 seconds). Final scoped strict noEmit: **exit 0**. Both syntax checks: **exit 0**. The repository is currently untracked, so git diff cannot provide a tracked baseline; final review used the actual four owned-file contents and targeted-edit history.

## Remaining acceptance boundaries

This does not prove production policy enrollment, deployed trust/issuer configuration, original-create capture or durable secret delivery, real native update/revoke behavior, PostgreSQL role/trigger/concurrency/rollback correctness, end-to-end deployment or global requirement closure. Formal create remains held in the round's wider integration until original-create and secret stages exist. No production-ready claim is made.
