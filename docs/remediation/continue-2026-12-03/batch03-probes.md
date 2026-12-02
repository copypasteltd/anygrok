# Batch 03 — real read-only dependency probes and bounded worker OTLP

## Scope and evidence

Owned sources: [dependency-probes.ts](<../../../apps/worker/src/dependency-probes.ts>), [worker-telemetry-exporter.ts](<../../../apps/worker/src/worker-telemetry-exporter.ts>), their two adjacent test files, and only the imports/options, telemetry-port factory and observability branch of [service-runtime.ts](<../../../apps/worker/src/service-runtime.ts>). Payment, notification, local, reconciliation and native execution branches are unchanged. No new package or cross-workspace relative API import.

The observability tick awaits export flush and dependency reads **before** the store transaction. The transaction only merges completed observations, recovers operational notification leases, samples metrics and saves the health projection. Notifications and a further bounded export batch are awaited after commit. Sampling/logging only admits safe in-memory data; it never sends network traffic.

## Exact operator configuration

Both configuration artifacts must be absolute local regular JSON files, not symlinks or URLs, at most 64 KiB. Unknown fields are rejected. Their canonical sha256 digest covers all fields except approval_ids and approved_digest. Approval IDs cannot approve themselves: assertApprovalRecords verifies independent, active approvers, current expiry/revocation, exact action/subject/digest, and non-simulation state. Files and live approvals are rechecked for every probe round / outbound OTLP batch. Configuration changes require process recreation and fresh matching approval; config presence never marks a dependency healthy.

### Read-only probes

Environment: OBSERVABILITY_PROBES_CONFIG_FILE points to:

	{
	  "schema_version": "anygrok.dependency-probes.v1",
	  "config_id": "<uuid>", "environment": "<environment>", "expires_at": "<UTC RFC3339>",
	  "timeout_ms": 1000,
	  "native_read": {
	    "base_url": "https://<approved-native-origin>",
	    "credential_env": "OBSERVER_NATIVE_READ_KEY",
	    "namespace": {
	      "environment": "<same-environment>", "instance": "<approved-instance>", "epoch": "<positive-integer-string>",
	      "native_commit": "<40 lowercase hex>", "native_artifact_sha256": "<64 lowercase hex>",
	      "adapter_version": "anygrok-sub2api-v0.5", "schema_version": "native-http-v1",
	      "contract_digest": "sha256:<canonical digest of native commit+artifact>"
	    }
	  },
	  "queue": {"credential_env": "OBSERVER_QUEUE_REDIS_URL", "redis_identity": "rediss://<approved-host>:6380/0"},
	  "audit_store": {
	    "credential_env": "OBSERVER_AUDIT_DATABASE_URL",
	    "business_database_identity": "postgresql://<approved-business-host>/<business-db>",
	    "native_database_identity": "postgresql://<native-host>/<native-db>"
	  },
	  "approval_ids": ["<independent-approval-uuid>"], "approved_digest": "sha256:<config-digest>"
	}

The three source objects are individually optional. timeout_ms is integer 100..10000. Environment/instance are bounded 1..80 safe identifier characters. Epoch is an int64-positive string; contract digest is recomputed from the native commit/artifact binding. base_url is a canonical HTTPS **origin**, no path/query/hash/userinfo/trailing slash. Native URL + full namespace are within the independent approval scope. The key is issued separately as an observer **read-only** credential, never an admin/provision/supply/credit credential. The code does not accept a native source URL, key, method or SQL string from an HTTP command/user.

Approval action: activateDependencyProbes; subject: config_id; target: approvedObserverConfigDigest(config).

Isolated secret environment variables, no fallback aliases:

- OBSERVER_NATIVE_READ_KEY: dedicated observer usage-read credential; no NATIVE_READ_KEY/admin fallback.
- OBSERVER_QUEUE_REDIS_URL: independent TLS Redis ACL identity restricted to connection/PING, no jobs writes. Public host/port/db identity must equal approved redis_identity after credentials are removed.
- OBSERVER_AUDIT_DATABASE_URL: independent business DB helper role, no runtime writer fallback. Public connection identity must equal business_database_identity. Business URL options are limited to schema, TLS sslmode (require/verify-ca/verify-full), positive bounded connect_timeout/pool_timeout/connection_limit; duplicate and host/options override parameters are rejected before connection. Shared validateBusinessDatabaseUrl rejects same native host/database; native_database_identity is identity-only and is **never connected**.

Observations:

- native_read: actual createNativeUsageReadSource fixed GET /api/v1/admin/usage, page=1/page_size=1, current UTC day only, redirect:error, 64 KiB response bound, configured deadline and close. Parses original usage envelope/page fields via shared lossless parser. Source reference is native-response-sha256 of the actual raw bytes and scope is the approved namespace digest. Read availability is **not debit/credit/payment proof**; no raw usage rows are persisted/exported by this probe.
- queue: one independent ioredis client per attempt, no BullMQ Queue/Worker. lazyConnect, no offline queue, no retries, client-info writes disabled, deadline/command/connect limits, error listener; awaits connect then exact PONG. Always disconnects, including timeout/rejection. No add/upsert/remove/job writes.
- audit_store: shared openReadOnlyBusinessDatabase plus a stricter SELECT-only privilege check across business schema relations, with no executable business-schema SECURITY DEFINER functions. Fixed parameterized SELECT (one row, each JSON projection capped at 64 KiB) joins persisted runtime_state required last audit tail to the expected normalized audit_events ID; exact full event digest, redacted payload digest and predecessor digest must match. A missing expected source tail is unknown; persisted mismatch/missing row is degraded; role/query failure is unavailable. Successful store.read alone **never** proves audit persistence. The probe checks the latest required event, **not a complete historical audit chain**.
- business_store: real snapshot read completion only; not audit durability.
- telemetry_export: only last actual export acceptance/failure at its original timestamp. No config, no observed export, or custom telemetry without an observation port is unknown, not healthy.

Precise source/code/scope/source_ref/environment/observed_at are retained in observability_sources. The existing projected business-health shape remains unchanged. Missing ports invalidate cached healthy state without advancing its old timestamp. Current policy freshness remains authoritative; sample() does not rejuvenate a probe timestamp. Unknown/failed source scope never authorizes a financial state transition.

### OTLP JSON metrics export

Environment: OBSERVER_OTLP_CONFIG_FILE points to:

	{
	  "schema_version": "anygrok.worker-otlp.v1", "config_id": "<uuid>", "environment": "<environment>",
	  "expires_at": "<UTC RFC3339>", "endpoint": "https://<fixed-collector>/v1/metrics",
	  "allowed_endpoints": ["https://<fixed-collector>/v1/metrics"],
	  "authorization_env": "OBSERVER_OTLP_AUTHORIZATION", "timeout_ms": 1000,
	  "max_queue": 256, "max_batch": 50,
	  "approval_ids": ["<independent-approval-uuid>"], "approved_digest": "sha256:<config-digest>"
	}

Approval action: activateWorkerTelemetryExport; subject: config_id; target: workerOtlpConfigDigest(config). OBSERVER_OTLP_AUTHORIZATION contains the complete configured Authorization value; no generic OTEL_* endpoint/auth fallback. Only exact allowed canonical HTTPS /v1/metrics endpoints; no query/hash/userinfo, localhost or link-local metadata origin; redirects rejected. Queue bounds 1..1000 points (including in-flight); batch bounds 1..100 and <=queue; overall close drain deadline, per-batch deadline, bounded 8 KiB response. Drop-on-overflow/failure is counted; no unbounded retry/requeue or retained failed payloads. Close rejects admission and aborts active export.

Exported data is only existing eleven safe business gauges, known/unknown companion gauges, and five whitelisted event delta counters (worker.sample, alert.opened, alert.acknowledged, alert.resolved, notification.delivery). Optional refs must be valid UUIDs (incident_id, notification_id, case_id); outcome/code use closed enums. Bodies, arbitrary errors/messages, native rows, endpoint URLs, credentials, payment amounts/receipts and arbitrary attributes are never included. Metrics are grouped by name into OTLP gauge/delta-sum messages.

Only a complete OTLP JSON ExportMetricsServiceResponse (HTTP200, correct endpoint/content type, empty or zero-rejection partialSuccess) counts as exporter acceptance. Malformed/partial/oversize/redirect/timeout failures replace prior healthy observation. Acceptance proves **telemetry transport acceptance only**, never notification delivery, payment, native mutation, financial success, or durable collector storage. Stats expose enabled, queued, dropped, failures, accepted; enabled is configuration presence, not health. A newly configured exporter remains unknown until an actual accepted batch.

## Bounded validation and honest limitations

- 24 new cases (16 probes + 8 exporter), injected fetch/Redis/SQL only; no external network, DB, Docker, WSL, virtualization, installs, full build or emitted dist.
- Final scoped Vitest run after SQL lint formatting: 54/54 pass, 3 files, 8.14s; collected job bash-dba37dbadf3d4dfa exit0. Existing 30 service-runtime composition cases remain passing. Network/Redis/SQL admission and completion are asserted outside store transaction. Cases cover unconfigured/isolated credentials, exact native request/parse failure, PING/timeout/close, audit role/tail/digest/missing/concurrent change, revoked/expired/substituted config scopes, cached stale sources, safe event refs, OTLP partial rejection, overflow/inflight bounds/deadline/close, and actual composed profile.
- Reproducible strict source-alias noEmit checker: [dependency-probes.check-types.mjs](<../../../apps/worker/src/dependency-probes.check-types.mjs>) (run with node from workspace root); it resolves workspace package roots to source and enables strict, noUncheckedIndexedAccess and exactOptionalPropertyTypes. It emits no files. Final collected strict job bash-1e8745c9d53b4b7d: 5 roots, 571 source files, **0 diagnostics**, exit0. Earlier concurrent key-rotation diagnostics were reported and fixed by its owner; that branch was not modified here.
- This is code + isolated transport evidence, **not production connectivity/credential-readonly attestation**. Dedicated native/Redis ACL grants and deployment egress/DNS controls must be provisioned independently. No native admin endpoint discovery or arbitrary URL probing.
- Prisma helper exposes disconnect, not a hard query-cancel API. The observer has bounded result deadlines and requests independent connection close, including late-open cleanup, but deployment must set server-side read-only role statement_timeout/connect timeout for a hard server-query wall-clock cap. No SQL write is issued to set it.
- Entry-point wake-up scheduler and global profile isolation remain root-owned; these probe modules never reuse the scheduler client or write jobs.
