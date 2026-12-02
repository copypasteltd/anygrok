# Batch 02 — bounded Key caller/executor/delivery review

- Reviewer: review-batch02-key; date: 2026-12-03 (Asia/Taipei).
- Disposition: **no new confirmed strong caller–callee finding in the reviewed scope**. Finding count: 0 (maximum authorized: 2).
- Method: source-first read-only trace of the actual runtime factory/facade, source runtime, executor, secret-store consume, delivery transitions, normalized source validator/mapper and authoritative proposal replay. Existing fixture/test source was inspected, not executed.
- Write boundary: only this report and [machine-readable companion](<batch02-key-review.json>). No source, fixture, dependency, build or deployment changes were made by this reviewer.

## Coverage and evidence

### 1. Actual composition, not a helper-only review

[Runtime factory:43–46](<../../../apps/api/src/native-runtime.ts#L43-L46>) requires prepared-unit availability, exact policy/capability binding and the independent readback runtime; it composes the actual create coordinator and optional delivery coordinator. The facade is constructed with authoritative replay required. [Facade:189–206](<../../../apps/api/src/native-control.ts#L189-L206>) routes create/update/revoke and delivery through those coordinators before the legacy local mutation branch. Unsupported rotation is rejected there; this report does not promote legacy code into an enabled production path.

[Isolated executor startup:61–84,119–123](<../../../apps/worker/src/native-key-create-main.ts#L61-L84>) opens the read-only business DB path, verifies its role, resolves registry records independently and reads the authoritative runtime-state envelope; [executor construction](<../../../apps/worker/src/native-key-create-main.ts#L119-L123>) passes those actual ports to the executor. This is source wiring coverage, not deployment acceptance.

### 2. Original HTTP response and exact-byte provenance

[Executor:184–209](<../../../apps/worker/src/native-key-create-executor.ts#L184-L209>) constrains the native create transport, reads one bounded original response body, applies fatal UTF-8/lossless numeric parsing and computes SHA-256 over those original bytes. It returns those same bytes to its own native client, rather than hashing a re-encoded JSON document or a later marker lookup. [Executor:335–356](<../../../apps/worker/src/native-key-create-executor.ts#L335-L356>) matches parsed client output to the original observed ID/user/group/name/status, requested restrictions and zero quota, and signs the create receipt against that original response hash. The durable capture is the nonsecret signed envelope and original identity, not a persisted plaintext native HTTP response.

[Caller runtime:155–190](<../../../apps/api/src/native-key-create-runtime.ts#L155-L190>) verifies the exact returned signed raw bytes, original operation/namespace/marker/dispatch, fixed lifetime and current configured authority. [Raw verifier:11–15](<../../../packages/db/src/normalized-source-port.ts#L11-L15>) verifies the signature over the input byte sequence and derives a separate digest of those bytes. [Coordinator:59–69,72](<../../../apps/api/src/native-key-coordinator.ts#L59-L72>) binds the receipt to the committed intent and uses its actual native ID for complete independent readback; marker-identical replacement adoption is not the completion path.

### 3. Immutable typed command and durable fence before native POST

[Caller:29–35](<../../../apps/api/src/native-key-coordinator.ts#L29-L35>) awaits the typed authenticated claim commit before source execution and rechecks current dispatch admission. The source command contains only the operation UUID.

[Executor:239–278](<../../../apps/worker/src/native-key-create-executor.ts#L239-L278>) rederives the command from its own snapshot, checks intent/plan/policy digests, exact original identity and namespace, and invokes the current domain dispatch gate. [Executor:324–333](<../../../apps/worker/src/native-key-create-executor.ts#L324-L333>) obtains a permanent filesystem reservation, then repeats policy/current-plan validation before calling its native client. [Secret-store reserve:360–372](<../../../packages/sub2api-adapter/src/key-secret-store.ts#L360-L372>) never releases or renews an existing fence. [Executor:177–188](<../../../apps/worker/src/native-key-create-executor.ts#L177-L188>) also gates the native client's first dispatch.

The bounded property is **at most one native create POST per original operation, assuming the protected durable store is retained**. It is not a claim that a crash/timeout guarantees one successful native creation or eventual recovery. An unknown result can permanently burn the opportunity; it does not authorize replay.

### 4. Exact signed-receipt ACK and independently current registry proof

[Executor:292–302](<../../../apps/worker/src/native-key-create-executor.ts#L292-L302>) compares the independent persistence ACK with the signature-derived evidence ID and payload digest before saving acknowledgement. [Caller runtime:187–190,217–223](<../../../apps/api/src/native-key-create-runtime.ts#L187-L190>) separately persists the exact signed receipt and revalidates after ACK. This is an authenticated registry acknowledgement of signed original bytes, not a separately claimed signed ACK protocol.

[Read-only source registry adapter:65–78](<../../../apps/worker/src/native-key-create-main.ts#L65-L78>) uses [independent registry lookup:71](<../../../packages/db/src/normalized-unit.ts#L71>) rather than an aggregate verified flag; revocations are excluded and namespace/time/raw-digest facts are checked. [Executor:370–414](<../../../apps/worker/src/native-key-create-executor.ts#L370-L414>) checks the current original-create and readback records against the saved capture and actual key identity. [Original lookup:441–450](<../../../apps/worker/src/native-key-create-executor.ts#L441-L450>) requires saved acknowledgement plus a current exact registry match.

### 5. Secret metadata scope, original S1 and server rotation to S2

[Store scope validation:57–66](<../../../packages/sub2api-adapter/src/key-secret-store.ts#L57-L66>) binds original create/key/user/consumer/session UUIDs, namespace and lossless native Key ID. [Metadata:352–358](<../../../packages/sub2api-adapter/src/key-secret-store.ts#L352-L358>) compares that exact original scope under the store lock and returns only detached nonsecret metadata; it does not decrypt, consume or renew TTL. An elapsed metadata timestamp is explicitly rejected by [source readiness:455–471](<../../../apps/worker/src/native-key-create-executor.ts#L455-L471>).

[Actual AuthService rotation:84–96](<../../../apps/api/src/auth-service.ts#L84-L96>) writes reciprocal S1/S2 links, the session_rotation revocation reason and inherited absolute expiry, and moves only the selected grant. [Continuation verifier:3–5](<../../../packages/domain/src/session-continuity.ts#L3-L5>) checks reciprocal links, exact rotation timestamp, user/audience/policy pins, unchanged expiry and a bounded acyclic chain. [Delivery original scope:61–75](<../../../packages/domain/src/key-delivery.ts#L61-L75>) retains S1 in the secret scope; [claim:102–114](<../../../packages/domain/src/key-delivery.ts#L102-L114>) binds active S2 in request_session_id/current_session_id and requires the exact S2 step-up. [Source original-current validation:393–402](<../../../apps/worker/src/native-key-create-executor.ts#L393-L402>) repeats continuation and active-session checks. No S2 rewrite of original secret metadata was observed.

### 6. Fresh read-only DB recheck inside consume and one plaintext response

[Source:475–510](<../../../apps/worker/src/native-key-create-executor.ts#L475-L510>) independently resolves the committed delivery, original capture, saved ready receipt/ACK and current registry records. It reserves the delivery operation before consume. The authorizer runs inside the durable secret-store lock and repeats its own DB/registry validation, followed by another current snapshot/dispatch check; scope/intent/expiry and consumer barriers/risks must still agree.

[Store consume:405–417](<../../../packages/sub2api-adapter/src/key-secret-store.ts#L405-L417>) compares original scope, authorizes under lock, rechecks expiry and durably writes a ciphertext-free consumed tombstone before decryption/return. [Source:512–522](<../../../apps/worker/src/native-key-create-executor.ts#L512-L522>) saves/persists the signed consumption receipt before returning the first secret. It does not claim that source consumption proves browser receipt.

[Caller delivery:50–88](<../../../apps/api/src/key-delivery-coordinator.ts#L50-L88>) commits the permanent claim before source POST, verifies exact signed consumption, checks registry ACK, commits typed apply and rereads durable success/current authorization before its one plaintext response. No plaintext is carried into a later duplicate response.

### 7. Lost ACK / unknown outcomes do not replay native creation or consumption

[Caller create recovery:30,72–74](<../../../apps/api/src/native-key-coordinator.ts#L72-L74>) queries the original capture only; it does not call create again. [Source delivery:495–503](<../../../apps/worker/src/native-key-create-executor.ts#L495-L503>) rejects a saved consumption and rejects duplicate permanent reservations. [Caller delivery:53–54,84–102](<../../../apps/api/src/key-delivery-coordinator.ts#L84-L102>) returns status for durable duplicates, drops plaintext on any unknown/apply failure and attempts hold; the original claim remains the fence even if hold cannot be recorded. [Domain claim/dispatch:123–163](<../../../packages/domain/src/key-delivery.ts#L123-L163>) permanently links the create and delivery, requires the original grant/idempotency record and enforces first-consumption admission. Unknown therefore means possible loss, not permission to resend.

### 8. Actual source validator, native mapper and authoritative verifier

[Authoritative verifier:30–50](<../../../packages/db/src/normalized-verifier-service.ts#L30-L50>) replays from its own before-state, verifies real session admission for claims and resolves source evidence independently. [Delivery replay:17–59](<../../../packages/db/src/key-delivery-replay.ts#L17-L59>) matches complete registry projections, requires original create/readback/policy/ready sources for claim and exact consumption for apply; it evaluates both current and proposal clocks.

[Delivery source validation:72–109](<../../../packages/db/src/key-delivery-replay.ts#L72-L109>) checks exact pure after-images, consumed grant/permanent idempotency and retained create/key linkage. [Native source validator:13–38](<../../../packages/db/src/native-key-source-validation.ts#L13-L38>) invokes that delivery validator first and only exempts its exactly replayed records, while maintaining immutable native plan/intent and original-create/readback identity checks for native transitions. [Actual native mapper:11–21](<../../../packages/db/src/normalized-key-mapper.ts#L11-L21>) preserves the original native controller/binding, adds delivery evidence, maps no secret reference, and does not represent local secret delivery as a native write operation.

## Checked candidate / covered limits

- The facade reconstructs coordinator results and drops their headers at [facade:205](<../../../apps/api/src/native-control.ts#L205>). This is **not a confirmed deployed secret-cache flaw**: the actual [application onRequest hook:48](<../../../apps/api/src/app.ts#L48>) sets Cache-Control: no-store for every route. No speculative alternate hosting path is treated as a finding.
- Expiry, stale/missing independent readback, missing original ACK, unknown send/consume, or source/apply failure can hold or burn an operation. These are conservative fail-closed boundaries, not demonstrated replay or unauthorized disclosure.
- The local store is not anti-rollback or a distributed consensus store. Windows file-fsync/atomic publication does not establish power-loss durability for directory metadata; same-authority store deletion/backup rollback and live deployment permissions remain explicit mechanism/operational boundaries, not newly confirmed caller–callee flaws.

## Validation provenance and stopping boundary

The supplied baseline was already 48 source cases, 26 delivery cases, 28 caller cases and the actual-class integration. During this review the parent additionally reported source50, delivery26 and actual-chain1 green. **This reviewer reran none of those tests and does not independently certify their execution.** The inspected [actual-class integration:177–228](<../../../tests/integration/key-create-delivery.test.ts#L177-L228>) connects the real create/delivery runtimes, executor/server, secret store, facade, AuthService S2 rotation and typed verifier/persistence fixtures, asserting original response hash, S1 scope/S2 request identity, single native POST, single delivery POST and no repeated secret. Its registry/business persistence are fixture ports, not real PostgreSQL acceptance.

No build, test repetition, dependency installation, network call, browser, native service, Docker, WSL or other virtualization was run. No nativeCore or DB-bypass expansion was attempted. No finding is inferred from PostgreSQL not having been run. No production credentials or real secrets were accessed.

**Conclusion:** this is finite source coverage of the listed caller–callee obligations, not global behavioral equivalence, complete application security, or real PostgreSQL/native-deployment acceptance. Zero new strong findings; no root source fix is requested from this batch. Review stopped at delivery of these two final documents.
