# Batch 02 — isolated original Key create source

## Scope and hand-off

Only new worker create executor, CLI, focused tests, and this note are owned here. BFF caller/shared raw verifier are root-owned. Durable encrypted secret/fence mechanism is owned by agent key-secret-store. No adapter/core/client/source-attestor implementation was edited.

Implemented exports:

- NativeKeyCreateExecutor(options): execute(operationId), preflight(), capabilities(challenge), close(). It constructs and exclusively owns a real NativeSub2ApiClient; there is no injected fake-client or desired-result branch.
- FileNativeKeyCreateReceiptStore.open(absoluteDirectory, 32ByteIntegrityKey): immutable nonsecret capture/ACK store. It uses owner-only files/native Windows ACL verification, HMAC integrity, fsync, and atomic no-overwrite publication. Existing bytes/times cannot be replaced.
- createNativeKeyCreateServer({executor, serviceToken}): fixed private endpoints below; never exposes native arbitrary forwarding or key delivery.
- runNativeKeyCreateCLI(args, env), parseNativeKeyCreateConfig(value): isolated entry-point with import guard. Config-check performs no network, DB connection, secret/fence store open, login or create.

## Exact private protocol

All endpoints require service bearer authentication. There is no cookie/CSRF/browser session acceptance. Requests are bounded to 4096 bytes and strict JSON schemas. Unknown body fields/paths/queries are rejected.

POST /native-keys/create accepts exactly:

```json
{"operation_id":"canonical-lowercase-UUID"}
```

Success is HTTP 200 and exactly {raw_body_base64, signature}. It contains neither secret nor delivery handle. The raw UTF-8 document is signed Ed25519, schema anygrok.evidence-receipt.v1, kind native_key_create_receipt, subject_id original operation UUID, target_digest original intent digest, exact environment/instance/epoch, source_ref actual native-response-sha256 digest of the original POST response, simulation false. The payload has exactly eight fields:

```json
{"operation_id":"UUID","consumer_id":"UUID","native_user_id":"int64-decimal","native_key_id":"int64-decimal","group_id":"int64-decimal","marker":"agk_UUIDwithoutHyphens","command_digest":"sha256:raw-fixed-plan-digest","dispatch_id":"same-original-operation-UUID"}
```

Unknown/failure returns HTTP 409:

```json
{"status":"result_unknown","operation_id":"UUID","hold":true,"code":"KEY_CREATE_RESULT_UNKNOWN"}
```

The source does not mutate business operation state. Root/BFF must persist its typed hold on every non-attested outcome. Unknown does not imply absent native side effect and never permits resend.

POST /native-keys/capabilities accepts exactly {challenge:UUID}. The signed canonical JSON payload contains schema_version anygrok.native-key-create-capabilities.v1, challenge, exact binding, profile bff, strategy original-native-key-create-v1, fixed registry_endpoint, registry_status ready, kinds [native_key_create_receipt], issued_at, expires_at (60 seconds), key_id. signature is base64url Ed25519 over the payload excluding signature. This is distinct from the readback-attestor capability protocol.

## Authoritative admission and ownership

Only the operation UUID crosses the caller boundary. The executor loads authoritative persisted before-state itself. Before the original dispatch reservation it independently checks the current signed registry policy, original create intent/fixed plan/digests/namespace/owner, current original app session, consumer barrier/risk cases, roles, key revision/no successor, firstsend window, and send fence via nativeKeyDispatchPlan. It resolves private user-delegated credentials and performs scoped native login, then rereads the policy and business snapshot. It reserves the original operation durably before exactly one createKey call. A final policy/snapshot admission after reservation is fail-closed: drift burns the reservation, never releases it.

The source-owned NativeClient has bff profile and ONLY native.user.delegate, native.key.write, optional native.key.expiry/native.key.ip_allowlist scopes; no native read/admin/billing credential is installed. The fetch wrapper permits only fixed-origin POST auth/login and keys paths. Original HTTP response bytes are bounded and independently observed inside this process. Actual native owner/id/name/group/status/restrictions must match both the client projection and original intent, and result.evidenceRef must equal the actual original response digest. Later marker/list/readback cannot fabricate original provenance.

The current native create API only represents expiry as relative days. Exact non-null expiry is therefore explicitly unsupported, rather than rounded or silently relaxed. Original response must explicitly supply expires_at:null, actual ip_whitelist array, and numeric quota zero for a no-budget original intent. Missing fields, positive quota, malformed raw response, mismatched restrictions, unknown transport, or 401 all hold/fence. No later readback substitutes for missing original facts.

## Persistence order and restart

1. Persist permanent original-op dispatch fence using FileKeySecretStore.reserve(operationId, bare64hex fingerprint of full identity + fixed plan). Login reservations are separate random UUIDs.
2. Exactly one NativeClient.createKey with the fixed original actor/idempotency pair.
3. Check actual raw source/owner/id/marker/group/restrictions.
4. takeKeySecret inside this executor only, then encrypted putOnce bound to original user/session/consumer/key/op, trusted namespace, native key ID. Creation TTL is 120 seconds; no renewal API is used.
5. Atomically save nonsecret original signed raw bytes/signature, immutable identity, capture times, deterministic public stable evidence ID and payload digest.
6. POST unchanged raw/signature to independent /evidence-receipt with its separate registry bearer. ACK must exactly match public verifyRawEvidenceReceipt stable ID and payloadDigest. No hand-built v2 ID; namespace-aware verifier changes are inherited.
7. Durably capture exact ACK before returning the original attestation.

Duplicate/concurrent/restarted executors share the permanent fence. A durable saved capture replays byte-identical original receipt/signature and can retry exact registration/ACK; it never calls create again. A fence without capture explicitly returns result_unknown forever. Secret-store or capture-save failure burns creation. Client secret memory is discarded in finally, also when subsequent persistence fails. Receipt replays do not renew original receipt, secret, issued/expires, IDs, event IDs or sourceRef. Past source-verifier intake freshness or receipt expiry, registration remains held; old evidence is not re-signed.

Private local filesystem only: protect immutable fences/secret tombstones and backups; this is not a distributed multi-host lock or defense against an administrator restoring/deleting the entire store. Root directory permissions and signing/encryption material remain operator-owned. POSIX syncs directory metadata; Windows NTFS uses file fsync + atomic hardlink publication (directory handles cannot be fsynced by this Node path). A power/IO failure is held and never authorizes a resend.

## CLI configuration and readiness

Invocation:

```text
node --import tsx apps/worker/src/native-key-create-main.ts --check-config <absolute-config>
node --import tsx apps/worker/src/native-key-create-main.ts --serve <absolute-config>
```

Configuration schema anygrok.native-key-create.v1 requires loopback host, port, native_runtime_policy_path, server-owned key_policy, key_id, issuer, absolute private_key_path, fixed HTTPS registry_endpoint ending /evidence-receipt, distinct absolute secret_store_directory/receipt_store_directory/delegation_secret_directory, delegation_probe {consumer_id,native_user_id}. The native runtime policy must have a separately signed current authorized-native capability manifest. Check-config explicitly reports configuration-parsed-not-ready, DB/native/registry not contacted and stores not opened; it never promotes this to readiness.

Private serve environment domains: NATIVE_KEY_CREATE_CAPABILITY_PUBLIC_KEYS, NATIVE_KEY_CREATE_DATABASE_URL (read-only business role), NATIVE_DATABASE_URL (identity comparison only, never connected), NATIVE_KEY_CREATE_SERVICE_TOKEN, NATIVE_KEY_CREATE_REGISTRY_TOKEN, NATIVE_KEY_CREATE_SECRET_ENCRYPTION_KEY, NATIVE_KEY_CREATE_DELEGATION_DECRYPTION_KEY. Source Ed25519 private key is a separate operator-selected file. Foreign native admin/billing/provision/supply/credit write keys are rejected. CLI uses public openReadOnlyBusinessDatabase plus read-only role validation and current registry lookup; it never constructs Prisma directly, writes runtime_state or accesses native DB.

Readiness requires a successful non-demo authoritative snapshot, independent current signed policy, independent registry capability probe, actual encrypted delegation reader probe, encrypted secret/fence store readiness, and nonsecret capture-store readiness. Missing inputs throw bounded nonsecret errors; readiness does not perform a key create. Serve binds loopback only and requires operator-provided private TLS/mTLS ingress.

## Verification and limits

Focused suite: 28 tests, real NativeSub2ApiClient with injected synthetic fetch, actual temporary FileKeySecretStore and receipt store, independent signed/HMAC fixture authority, Ed25519 public verification, deterministic verifier ID/ACK checks. Includes one POST on duplicate/restart/concurrency; wrong scopes/session/risk before reservation; raw response/missing actual fields/unknown; failed secret storage; exact replay on ACK lost/mismatch; no plaintext in replies/business state/capture/disk/logs; private endpoint strictness; config-check no network.

Final full focused run: 28/28 PASS, one file, 203.57s (tests 198.64s), workers=1, test/hook timeout=25s; background job bash-99daf5f3afde40b1 collected exit 0. Initial source-only tsc --noEmit completed exit 0. Final TypeScript compiler API noEmit check of executor, CLI and test against current package source aliases (strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes) returned zero diagnostics; it emitted no files. The ordinary package-dist check observed a concurrent shared signedReceiptEvidenceId type-export mismatch, not an owned source diagnostic. After converting production imports to the root-exported public package APIs, a final focused smoke rerun passed 2/2 selected tests (real NativeClient capture + CLI no-network check), 27.23s, collected job bash-baa6bd15e2f14acd exit 0. All jobs started by this slice are collected/completed. No build/dist generation, installation, real native/network/DB/payment/cash calls, or virtualization ran.

The initial create-only slice did not include secret delivery. The authorized follow-up below supersedes that implementation limit. BFF caller integration, shared domain/verifier ownership, actual deployment and real native capability execution remain outside this source slice. No production release or actual browser receipt is claimed.

## Authorized follow-up — independent readiness and one-time delivery

Source now exposes these fixed service-bearer routes, with strict schemas and no caller-supplied identity, namespace, key ID or secret-store scope:

- GET /native-keys/original/<create UUID>: only an already captured original with exact durable ACK and matching current independent registry. Never executes another create, login, re-sign, registration or TTL renewal.
- POST /native-keys/secret-ready accepts exactly {create_operation_id:UUID}; returns only {raw_body_base64,signature}, or an explicit result_unknown hold.
- POST /native-keys/deliver accepts exactly {delivery_operation_id:UUID}; first authorized successful response is {secret,raw_body_base64,signature}. Duplicate/restart or failure returns result_unknown with hold true and code KEY_SECRET_RESULT_UNKNOWN, never another plaintext response.

Delivery is opt-in: executor secretDelivery:{enabled:true}, CLI secret_delivery:{enabled:true}. Default create-only capabilities remain unchanged. Only when the actual metadata/consume ports, both private stores and independent registry support are ready do signed capabilities include native_key_create_receipt, native_key_secret_ready and native_key_secret_consumption. Production imports use public package APIs.

FileKeySecretStore.metadata(scope) is the only additional secret-library implementation: an exact detached scope read under its existing authenticated record/private filesystem lock. It returns no plaintext, ciphertext or fingerprint, never decrypts, consumes, expires or renews. The source requires available metadata with the exact original creation/expiry times and a future expiry, including a final check after the registry ACK.

Ready receipt: kind native_key_secret_ready; subject original create operation; target original create intent digest; exact nine payload fields {create_operation_id,key_ref_id,user_id,consumer_id,session_id,native_user_id,native_key_id,native_namespace:{environment,instance,epoch},expires_at}. Envelope expiry equals payload expiry and the original secret expiry. source_ref is native-key-secret-store-sha256:<digest of actual nonsecret metadata>. Its first signed bytes are saved immutably before registration and reused without renewal.

Consumption receipt: kind native_key_secret_consumption; subject delivery operation; target delivery intent digest; exact eleven payload fields {create_operation_id,delivery_operation_id,key_ref_id,user_id,consumer_id,session_id,native_user_id,native_key_id,native_namespace:{environment,instance,epoch},intent_digest,consumed_at}. issued_at equals consumed_at, expiry is 24 hours, source_ref is native-key-secret-consumption-sha256:<digest of actual scope/delivery/time observation>. It proves source consumption only, not delivery to the browser.

The source independently checks current policy, original raw receipt/ACK/current registry, verified current native readback, ownership, key ID/state/restrictions, original secret scope and active current session. Delivery requires a durably committed typed running claim through keySecretDeliveryDispatch, including its permanent idempotency/grant linkage. A durable delivery-operation fence precedes consume. Inside the existing consume authorization callback the source rereads authoritative DB/current independent registry, then performs a final fresh typed DB check. The library writes its permanent ciphertext-free consumption tombstone before any plaintext return. Source saves the nonsecret signed consumption and exact registry ACK before its only plaintext response. Lost/mismatched ACK, capture-save failure, close or transport uncertainty never restores the secret. Even a rejected fresh authorization burns this delivery-attempt fence; clearing a barrier does not retry it.

### Verified session continuation

The original encrypted secret scope and all readiness/consumption receipt payload session_id values remain the original creation session S1. An already committed delivery may use current session S2 only from its persisted request_session_id/current_session_id. The source calls verifiedSessionContinuation(S2,S1) and requires reciprocal server-authored rotatedFrom/rotatedTo links, session_rotation revocation reason, exact revocation/child-creation boundary, same absolute expiry and identity/policy/key pins, as checked by the shared helper. Current S2 idle/active/time checks remain mandatory; the original S1 creation time must precede original dispatch. An unrelated same-user login with no verified rotation chain is rejected before consume. Readiness without a delivery claim does not infer a caller-selected replacement session.

### Follow-up verification

All original 28 cases were preserved and passed again (290.98s, job bash-41ca83b24ed14dfd). Eighteen added source cases passed (462.84s, job bash-5b34038987774b70); two final failure cases plus the updated readiness repeat passed 3/3 (84.37s, job bash-7bc0b337e2f0464b), totaling 48 distinct cases. Strict noEmit of executor/CLI/tests/library completed exit 0 (job bash-162f2179f0504094). A subsequent hardened-domain admission smoke also passed 1/1 (30.37s, job bash-5cde26566e9c4a0a). Each job was collected. For the final continuation correction, only two targeted source rotation cases were rerun: 2/2 PASS (50 total cases, 48 skipped), 62.58s, job bash-a6ee83930cc04e95 collected exit 0. They verify a real-shape server rotation S1→S2 succeeds while preserving S1 metadata/receipt scope, and same-user unrelated login without verified ancestry never calls consume. Source-alias strict/noUncheckedIndexedAccess/exactOptionalPropertyTypes noEmit returned zero diagnostics. The ordinary package-dist type check saw only a stale verifiedSessionContinuation public declaration before root regeneration; no owned source error. The 48-case filesystem suite was not repeated. These are synthetic injected-fetch and actual temporary durable-filesystem results, not actual native/PG/deployment acceptance.

No real network/native/DB/payment/cash calls, installs, virtualization or fullbuild/dist generation were executed by this source agent. Root owns combined build/integration/release evidence.
