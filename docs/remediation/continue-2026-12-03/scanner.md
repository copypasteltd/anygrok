# W22 / W28 / W55 — authoritative usage-scan producer

## Result and scope

Implemented a bounded scanner-specific protocol, not a new financial authority. The actual [NativeUsageScanner](../../../apps/worker/src/usage-scanner.ts) no longer mutates scan/usage state without a typed normalized proposal. Operational runs are global `usage / all_mapped_consumers` partitions because the actual adapter GET has no `user_id` filter in this scanner. The start transition freezes the real mapped-consumer inventory; rows that cannot be mapped uniquely, or whose mapping changes, remain unresolved/held.

No verified evidence ID is fabricated. All scanner proposals have `evidenceId: null` and `evidenceIds: []`. Raw native log costs never create a debit receipt, financial journal, attempt-complete assertion, or financial eligibility upgrade.

## Owned implementation

- [Pure transitions](../../../packages/domain/src/usage-scan-transitions.ts): bounded immutable policy/namespace, DB-derived initial window and alternating overlap/mature-day rescans, global inventory, lease claim, raw-page apply, bounded retry/hold, immutable row-conflict capture.
- [Independent replay/parser](../../../packages/db/src/usage-scan-replay.ts): exact proposal fields; independent original-GET lookup; original UTF-8 body digest; page/query/namespace/status/time binding; native numeric wire lexemes preserved using the Node 24 JSON reviver source; int64 IDs never rounded through JS Number.
- [Scanner mapper](../../../packages/db/src/usage-scan-mapper.ts): one cursor/run row per changed phase and source-only native usage rows. Missing local consumer mappings do not require a fake consumer or currency-policy join.
- [Read-only source implementation](../../../packages/db/src/usage-scan-source.ts), [worker re-export](../../../apps/worker/src/usage-scan-source-runtime.ts): verifier-side independent scope/digest validation with adapter-owned fixed HTTPS origin and dedicated read credential; actual GET probe; exact GET re-fetch; response-size and timeout limits; no redirects, write routes, caller-supplied desired facts, signing keys, or secret proposal fields.
- [Operational migration](../../../packages/db/prisma/migrations/202612030001_operational_scan/migration.sql): nullable run `evidence_ref` only for the global operational usage cursor; no-page completion rejected; real response-hash reference required after a fetched page. Other cursor scopes still require non-null references. Migration was **not executed**.

## Transition/API contract

| Kind | Exact input body | Authority and effect |
| --- | --- | --- |
| `usage_scan_start` | `{}` | Service-owned policy + DB state derives namespace/window/frozen consumers; no source receipt exists yet. Subject is proposed run UUID. |
| `usage_scan_claim` | `{lease_token}` | Current DB run, retry time, and lease are checked; only one claimant receives the page. |
| `usage_scan_apply` | `{lease_token,page,source_ref,raw_digest}` | Service independently reads exact native GET bytes, parses them, and calls the same domain transition. No caller after-state/page items accepted. |
| `usage_scan_fail` | `{lease_token,page,code}` | Only the active lease may release/retry/hold; bounded failure codes; no page/usage proof is manufactured. |

Root composition injects:

`usageScan: {policy: UsageScanPolicy, receipts: UsageScanReceiptPort}`

into the normalized verifier. The service reads its own DB snapshot and retains all existing expected-revision, generated-ID-consumption, state-digest, normalized-unit reconstruction and signed prepared-unit checks. Worker callbacks perform local state work only; actual adapter and independent source I/O happen outside the transaction.

`createUsageScanSourceRuntime({namespace,transport,now?})`, where `transport = createNativeUsageReadSource({baseUrl,readCredential,fetcher?,now?,timeoutMs?,maxResponseBytes?})` is created by the native adapter. Domain requests use the fixed semantic operation `native.usage.list`, not a native HTTP URL.

returns `{ready(namespace),lookup({namespace,request,sourceRef,rawDigest}),close()}`. A fixed native GET probe is cached for 30 seconds; every page lookup performs the exact requested GET. Raw bytes must hash identically to the actual adapter response. OFFSET drift/cleanup therefore makes the page unconfirmed rather than creating authority over requested facts.

Scanner construction fails without a receipt port. Root startup must also await `scanner.assertReady()` and the independently configured verifier-side port readiness. Runtime factory/production CLI configuration is root-owned; core readiness is not evidence of deployed readiness. The verifier must pass a **fresh clock callback** to replay after the independent GET; freezing verification time before fetching would falsely reject the response as future-dated. Domain mutation time stays proposal-fixed for deterministic replay.

### Producer/SQL alignment

- `status`: `running | complete | held`; `coverage_state`: `partial | scan_complete | unavailable`.
- `page_count`, decimal-string `row_count`, `finished_at`, `requested_range`, `overlap_seconds`, `continuation`, `partition_key`, and monotonic `cursor_revision` are actual producer fields.
- Cursor `last_success_at` preserves the latest completed scan across new cycles.
- Run `evidence_ref` remains NULL for its whole lifecycle, compatible with the existing prepared-root immutable reference rule. `source_snapshot_ref` stores the actual last response reference. Every page stores `source_ref`, `raw_digest`, exact request and source row IDs. Native usage source rows carry the actual page reference and raw digest, never a synthetic registry ID.
- Native epoch must be a positive decimal int64 because the current normalized `integration_instances.generation` column is bigint. Arbitrary string generations fail startup rather than being hashed/coerced into fake IDs.
- `scan_complete` means only the requested page sequence was fetched. `complete_for_declared_window=false`, `attempt_coverage=not_complete`, `debit_receipt_coverage=none` remain permanent.

## Verification performed (offline)

Commands executed from repository root:

```sh
node packages/db/tests/fixtures/check-usage-scan-types.mjs
node node_modules/vitest/vitest.mjs run packages/db/tests/usage-scan-replay.test.ts packages/db/tests/usage-scan-source.test.ts apps/worker/src/usage-scanner.test.ts apps/worker/src/usage-scanner-authoritative.test.ts --maxWorkers=1 --minWorkers=1
```

Latest run: **50/50 tests, 4 files passed**; no-emit TypeScript check: **6 owned production files, 0 owned diagnostics, 0 transitive diagnostics**. No build/dist artifacts were emitted.

The [actual producer test](../../../apps/worker/src/usage-scanner-authoritative.test.ts) invokes the real scanner and the real `NativeSub2ApiClient` with an injected HTTP response, a separate independent GET source credential/fetcher, real `createNormalizedStoreUnit`, real `replayAuthoritativeProposal`, and real signed `VerifierPersistencePort` preparation against a SQL collector. It checks start/claim/apply, reconstruct/resume, retry, conflict, empty/mature scans, zero financial postings, no invented evidence, and source-only normalized rows. This is a concrete actual-caller code path, **not a live PostgreSQL or native deployment test**.

Additional cases: forged/raw-byte mismatch; altered user filter/query/namespace; expired/future receipts; oversized native IDs; native numeric strings; malformed/oversized responses; 401/network failures; fixed URL/path enforcement; source probe failure; deadline/abort; missing receipt port; numeric-generation partition separation; two process-shaped scanners sharing one lease; immutable same-row conflicts and OFFSET-total drift; legacy active checkpoints rejected rather than silently upgraded; advancing verifier clocks and expired live leases.

## Remaining limits / root-only integration

1. Root owns the shared proposal union/HTTP whitelist, package exports, verifier replay delegate, common mapper dispatch and nullable schema metadata. Hooks must exclude usage-scan records from the legacy scan/usage mapper and call `usageScanMappings` once.
2. Root owns source/production CLI settings and read runtime composition. Worker and verifier use separately configured independent read credentials; never silently reuse the scanner's ordinary read key or the unsupported generic native attestor. Absent source configuration is **NOT_READY**, not synthetic readiness.
3. Root must apply the migration and validate prepared root SQL using an explicitly authorized native DB environment later. No DB, network, financial posting, Docker, WSL, installation, build, or dist action was performed in this work.
4. The included independent GET implementation proves exact current matching response bytes. It does not claim a historical snapshot, log retention, complete request attempts, billing settlement, or a debit authority. Moving OFFSET pages can fail verification and eventually hold the run; that is the intended conservative result.
5. Previous scanner run shapes cannot be silently upgraded to an authoritative policy. Policy/namespace mismatches stop the scanner; root must explicitly reconcile legacy active checkpoints instead of accepting arbitrary after-state migration.
