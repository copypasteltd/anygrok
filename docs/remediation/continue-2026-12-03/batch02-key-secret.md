# Batch 02: durable one-time native API-key secret mechanism

## Ownership and integration boundary

Only these new files are owned by this batch:

- [Store source](../../../../packages/sub2api-adapter/src/key-secret-store.ts).
- [Bounded filesystem tests](../../../../packages/sub2api-adapter/src/key-secret-store.test.ts).
- This mechanism/evidence note.

No adapter index, package export map, shared worker store, DB schema, existing safe-file implementation or shared configuration is changed. The independent native-key-create executor imports this source module directly and owns its nonsecret original signed receipt/capture journal. The store does not create native keys, accept browser authority, register DB evidence, or replace original-operation authorization.

References inspected first: worker [EncryptedFileNativeSecretStore](../../../../apps/worker/src/native-runner.ts), DB [SafeFiles](../../../../packages/db/src/safe-files.ts), [FileLock](../../../../packages/db/src/file-lock.ts), and [Windows ACL policy](../../../../packages/db/src/windows-permissions.ts). This standalone adapter module adapts those rules without adding a reverse dependency on DB.

## Public API

Import the source module directly (a relative NodeNext key-secret-store.js import) until the root integrator elects to wire exports.

~~~ts
const store = await FileKeySecretStore.open(absolutePrivateDirectory, raw32ByteKey, {
  ttlMs: 120_000,
  // Optional trusted clock; default Date.now.
});
await store.ready();                           // true or nonsecret typed error
await store.reserve(operationId, fingerprint); // reserved | duplicate | conflict
await store.putOnce({ ...originalScope, secret, createdAt, expiresAt });
await store.metadata(originalScope);           // informational exact-scope metadata only
await store.consume(originalScope, async metadata => trustedAuthority(metadata));
await store.expire();                          // number of newly scrubbed records
store.close();                                // zero owned encryption/auth key Buffers
~~~

reserve accepts an exact lowercase UUID operation ID and a **bare lowercase 64-hex fingerprint**, not a sha256:-prefixed digest. Reserve before *any* external native create attempt. duplicate is a permanent fence, not permission to retry. A crash/unknown result after reserve stays fenced even if no key was captured. The reservation is an independent authenticated permanent file; secret expiry never removes it. There is no release API.

The exact original secret scope is five canonical lowercase UUIDs (operationId, keyRefId, userId, consumerId, sessionId), a trusted configured namespace (environment, instance, epoch, each a bounded safe token), and a canonical positive signed-int64 decimal nativeKeyId. No coercion, UUID case folding, namespace inference, unsafe integer conversion, or replacement scope is accepted.

Times use canonical UTC millisecond ISO-8601 strings. The default window is 120 seconds. An operator may configure a shorter/longer window, never above 300 seconds; an explicit record window cannot exceed that configured maximum. New writes with future creation or elapsed expiry are rejected. Exact identity plus exact secret duplicates return the **original** creation/expiry/status without extending the window. Conflicting identity or secret is rejected forever, including after consume/expiry. Returned/callback metadata contains no secret, ciphertext, or secret-derived fingerprint.

Root subsequently authorized the executor agent to add only metadata(originalScope), reviewed at [source lines 352–359](../../../../packages/sub2api-adapter/src/key-secret-store.ts#L352-L359). It snapshots/validates the original exact scope and reads through the existing exclusive lock and authenticated-record checks, returning a detached safe metadata copy or undefined for a mismatch/missing record. It does not decrypt, consume, expire or renew anything. A past-due record can therefore still report available together with its original elapsed expiresAt until consume/expire scrubs it; trusted source readiness must reject that timestamp independently. The executor agent reports handoff complete with focused coverage of exact/mismatched scope, closed state, nonsecret metadata, no renewal and consumption/restart/ACK failure; its separate source suite reports 48 distinct passing cases (28 baseline + 18 new + 2 final filtered), all jobs collected exit 0. This is executor-reported integration evidence, not an additional local run by the store owner. The 28-test result below is the directly collected original store-mechanism regression and is kept separate from that source-suite count.

## Consume and expiry guarantees

1. Acquire the exclusive filesystem lock shared by independent instances.
2. Read bounded, single-link regular files with before/opened/after identity checks and authenticate the complete record.
3. Compare exact original scope; mismatches never invoke the authorizer.
4. Scrub if expired. Otherwise invoke the trusted executor's asynchronous authorizer with frozen detached metadata. It must validate current DB original creation operation, verified evidence/native key ID, user/consumer/session and configured namespace. Caller booleans or cached UI state are not authority.
5. Recheck expiry and closed state after the await.
6. Persist and fsync a permanent, authenticated, ciphertext-free consumed tombstone by same-directory atomic rename, **before decryption or plaintext return**.
7. Decrypt AES-256-GCM using a fresh 96-bit IV and exact original metadata AAD, recheck the keyed identity/secret fingerprint, and return plaintext only after the durable boundary. Temporary plaintext Buffers are zeroed.

A crash or delivery failure after the committed tombstone loses the delivery opportunity. An authenticated-but-invalid GCM payload also burns the attempt before decrypting. No retry/renewal/release exists. Ordinary metadata/ciphertext tampering is rejected by a filename-bound record MAC before authorization; a corrupt record remains nondeliverable, not auto-repaired or overwritten.

Expiry replaces a live record with an authenticated expired identity/fingerprint tombstone and removes its live-record ciphertext. Expired/consumed tombstones never become available again, including after clock rollback/restart. Same-key restart can recover a still-available key before expiry. Operators should call expire() periodically; no background timers or scheduled tasks are created.

## Filesystem and secret isolation

- Require an absolute, non-root, non-network, traversal-free private directory. Roots/ancestors cannot be symlinks/reparse aliases; root inode/device identity is pinned per instance.
- POSIX files/root require current-user ownership and no group/other bits. Windows uses native Get-Acl validation allowing only current principal, SYSTEM and local Administrators; unsafe existing ACLs are refused, not silently repaired. Only directories freshly created by this call receive explicit private inheritable ACLs.
- Files, including tombstones/fences/locks, must be regular and single-link. Symlinks, hardlinks, unsafe names, directories, over-budget records and unknown files fail closed.
- Secret input is at most 16 KiB UTF-8; records at most 32 KiB; directory iteration at most 8,192 entries. Reads allocate a bounded buffer even if a file grows after stat.
- Writes use exclusive private same-directory temporaries, file fsync, identity/lock rechecks, atomic rename and POSIX directory fsync. Windows provides file-fsync plus atomic-rename/process-crash semantics, **not power-loss durable directory metadata**, matching the existing DB helper's limitation.
- Locks use exclusive creation, PID/host/nonce and inode checks. Live, foreign-host, malformed or uncertain owners are never stolen. Only a definitely dead local PID with an aged unchanged lock is reaped under an exclusive reaper guard. A leftover reaper guard requires all writers stopped and operator verification, not guessed recovery authority.
- A keyed store marker rejects a wrong injected key at restart before reservations. Metadata/fences/tombstones use independent filename-bound MACs; internal secret fingerprints are HMACs, never public metadata.
- The store never generates a fallback master key, logs secrets, writes plaintext secret/key material, or persists keys. close() immediately zeroes its own master/auth key Buffers. The caller owns its original key buffer and unavoidable JavaScript string lifetime.

This is a protected **local filesystem mechanism**, not an OS sandbox, distributed/NFS lock, hardware vault, or anti-rollback store. Processes with the same trusted OS authority can delete/restore files, and old backups can reintroduce records; protect directory, OS identity and backups. Permanent identity/fence retention eventually reaches the bounded-entry limit; do not delete tombstones for capacity, but provision an audited migration before the limit. An abrupt process crash between a temporary-file fsync and rename can leave an encrypted orphan temporary file; it is never replayed, but this version deliberately does not guess cleanup/recovery authority for such remnants. Live-record expiry/consume scrubs the live ciphertext, not orphan temporaries, SSD snapshots, filesystem journals or backups. Operator recovery/retention policy must handle these boundaries with all writers stopped. A large Windows inventory may fail closed on native-command admission before the entry ceiling; this is not a capacity or latency SLA.

## Verification evidence

Final local evidence: **28/28 cases passed**, **one test file passed**, Vitest 3.2.7, exactly one worker, 183.43s total on Windows / Node 24.21.0. The managed test job bash-ba93a89561cd4e24 completed with exit code 0 and its output was collected. The scoped strict TypeScript 5.9.3 noEmit check of only the new source and tests completed with exit code 0. No build/dist output, installation, network, real DB or virtualization was used:

Coverage includes same-key restart; successful consume/response loss; two-instance concurrent consume and reserve; exact duplicate/conflicting secret/identity; wrong original operation/session/user/consumer/key/native ID/all namespace dimensions; async denial/error/expiry race; immutable metadata; permanent expiry plus clock rollback; default120/max300 TTL validation; canonical UUID/int64/time and byte limits; reservation without capture; wrong key; MAC/GCM tamper; tombstone write precondition failure; actual file symlink/hardlink; root/ancestor alias; actual native ACL/mode rejection; oversized file/live or malformed stale-lock refusal; closed and close-during-authority behavior.

Commands:

~~~bash
node node_modules/vitest/vitest.mjs run packages/sub2api-adapter/src/key-secret-store.test.ts --maxWorkers=1 --minWorkers=1
node node_modules/typescript/bin/tsc --noEmit --target ES2023 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --skipLibCheck packages/sub2api-adapter/src/key-secret-store.ts packages/sub2api-adapter/src/key-secret-store.test.ts
~~~

Tests use real temporary files and native ACLs, not a memory filesystem. Mechanism tests/typechecks do **not** establish production ACL deployment acceptance, PostgreSQL acceptance, native-response provenance, executor-service deployment or BFF integration acceptance; those belong to separately owned integration/acceptance work.
