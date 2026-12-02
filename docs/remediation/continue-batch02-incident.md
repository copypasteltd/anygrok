# Batch02 W53 — bounded assigned-owner incident acknowledgement

## Scope and evidence boundary

This batch extracts the actual in-memory business-alert acknowledgement into [the domain incident service](<../../packages/domain/src/incident-service.ts>). It does not acknowledge real incidents, deliver real notifications, contact a source or provider, run a database, launch a server, build distribution artifacts, or claim a production deployment.

The inspected defect was the actual governance acknowledge branch: it unconditionally replaced the incident owner with the current user, wrote timestamps and a reason, and bumped revision without changing the workflow state or appending an operational-alert notification. The existing telemetry worker had stricter assigned-owner/current-approved-policy checks and a distinct outbox path. Both callers now have one domain semantic authority; callers must not keep their previous acknowledgement logic alongside it.

## Pure transaction-local API


	type IncidentServiceDependencies = {
	  now: () => string;
	  id: () => string;
	  environment: string;
	};

	acknowledgeApprovedIncident(state, deps, actor, {
	  incidentId,
	  reasonCode,
	  expectedRevision, // exact unquoted decimal; never a JavaScript number
	});

The service resolves the fresh approved observability policy **before** looking up incident data. It checks the active environment-bound gate/config, canonical payload digest, actual independent activation approval records, expiry/revocation and present policy activation time bounds. Future approval creation/decision timestamps are rejected. It never accepts a caller's boolean approval claim.

An acknowledgement requires all of the following:

- An active persisted assigned owner, with explicit incident owner equal to actor user ID and ops audience. A different incident controller, including a security administrator, cannot take over the incident by acknowledging it.
- Current persisted permission for incident:control, evaluated through the existing authorization helper with the exact incident target. Caller role names alone are insufficient; revoked, expired, differently scoped, wrong-audience, future-issued and time-malformed grants fail. The domain helper rejects time-invalid applicable grants directly before calling the unchanged permission evaluator; it does not hide, revoke or rewrite persisted grants.
- An exact decimal revision equal to the incident revision. No numeric coercion, weak tag, wildcard, quoted revision, exponent, leading zero or whitespace normalization is allowed.
- A business-alert incident whose state/status is open, unknown or acknowledged; the current rule must retain both assigned owner and policy identity/digest.
- A bounded uppercase reason code, a positive decimal incident cycle and no future incident observation/update/ack timestamp.

On first acknowledgement, state/status become acknowledged, actor/time/reason are recorded, and revision increments exactly once with arbitrary precision. The return value is detached from the persisted row. Unknown source values, source-observation timestamps, reason codes, operation outcomes, financial records, evidence, approvals and source-health gates are not made green or otherwise rewritten.

A matching owner/reason acknowledgement at the **current** revision is a no-op after all current checks. A stale revision still fails with PRECONDITION_FAILED (412). A changed acknowledgement reason fails with INCIDENT_ACK_CONFLICT (409). Permanent same-command idempotency and original response replay remain the API engine's responsibility; this helper does not introduce a new idempotency store or notification resend.

## Shared notification and policy authority

[The domain service](<../../packages/domain/src/incident-service.ts>) also exports approvedObservabilityPolicy, validateObservabilityPolicy, queueIncidentNotification, ApprovedAlertRule and ApprovedObservabilityPolicy.

queueIncidentNotification preserves the actual worker schema:

- kind operational_alert; event_kind acknowledged (or opened/resolved/reopened for the shared worker builder).
- business_key is the canonical SHA-256 digest of incident ID, incident cycle and event kind.
- Existing business_key prevents duplicate enqueue; no lease is minted during enqueue.
- Routing retains the current approved owner/channel/severity/runbook; the row starts queued with attempts zero, null delivery reference/time/lease-until and revision one.
- The existing worker claim, persisted lease token and completion fence remain responsible for delivery. The existing Ed25519 signed alert-delivery adapter consumes this same schema.

An accepted delivery receipt updates routing/delivery only. It is not a human acknowledgement and does not prove any unknown business operation succeeded.

## Exact shared caller replacements (integrating owner)

In [the domain barrel](<../../packages/domain/src/index.ts>), add:

	export * from './incident-service.js';

In [governance](<../../packages/domain/src/governance.ts>), import acknowledgeApprovedIncident and replace only the acknowledgeIncident branch with a helper call. The real If-Match header has already been validated by [the concurrency guard](<../../packages/domain/src/concurrency.ts>): extract the exact characters between its quotes. Do not use a body field or normalize a number.

	case 'acknowledgeIncident': {
	  const value = c.input.headers['if-match'] ?? c.input.headers['If-Match'];
	  const row = acknowledgeApprovedIncident(s, {
	    now: () => c.now, id: () => c.id(),
	    environment: c.deps.environment ?? (s.demo ? 'simulation' : ''),
	  }, c.actor!, {
	    incidentId: id,
	    reasonCode: text(b.reason_code),
	    expectedRevision: value!.slice(1, -1),
	  });
	  return { status: 200, body: pick(row, [
	    'incident_id', 'scope', 'state', 'owner_id', 'acknowledged_at', 'revision',
	  ]) };
	}

[The ops access guard](<../../packages/domain/src/access-control.ts>) must pass the exact incident target for this operation's incident:control check without weakening its existing active-user/staff/audience checks or changing other operations' scope rules.

In [the telemetry worker](<../../apps/worker/src/telemetry-runtime.ts>):

1. Import the shared approved policy loader, validator and rule/policy types; remove the duplicate validator/loader, re-export validateObservabilityPolicy for existing consumers, and delegate sample/claim policy resolution to the shared loader.
2. Replace the local notification function body with queueIncidentNotification(state, { now: deps.now, id, environment: deps.environment }, incident, kind, rule).
3. Preserve its existing acknowledge(state, actor, incidentId, reasonCode) internal API and optionally accept an explicit final expectedRevision. Delegate to acknowledgeApprovedIncident with the actual actor unchanged; do not fabricate role names. Existing trusted internal calls may default to the current revision, while real API calls must use the actual validated header.
4. Keep the safe telemetry acknowledgement log (outcome unknown), delivery transport, claim fences and notification-only recovery behavior unchanged.

No new actor/controller role claim is accepted from HTTP JSON. An optional future observation/probe composition should be separately typed and must not gain arbitrary role minting through this helper.

## Focused verification

[The fixture](<../../packages/domain/tests/fixtures/incident-ack.ts>) creates a non-demo aggregate directly, obtains policy approval through actual requestApproval/decideApproval functions with an independent config reviewer, and supplies the owner only a live incident-targeted personnel grant. It does not rely on the broad demo-operator permission list or a verified boolean.

[The domain suite](<../../packages/domain/src/incident-service.test.ts>) contains 18 focused cases covering assigned-owner success, unchanged unknown facts, exact outbox schema/dedupe, active owner/audience, current scoped grants and forged roles, current policy/approval/future time bounds, policy owner/identity drift, arbitrary-precision revision checks, exact no-op/replay boundaries, workflow/reason restrictions, detached snapshots, allocation failure and the actual strict contract/header metadata.

[The worker suite](<../../apps/worker/src/incident-ack.test.ts>) contains 5 focused cases covering shared acknowledgement parity, notification claim/lease/completion compatibility, accepted opened delivery not becoming human acknowledgement, the actual Ed25519 signed adapter with synthetic in-memory transport and no network, and revoked/unconfirmed notification behavior retaining unknown facts.

Single-worker Vitest and no-emit domain typechecking are required. Existing [telemetry](<../../apps/api/src/telemetry.test.ts>), [alert-delivery](<../../apps/worker/src/alert-delivery.test.ts>) and [service-runtime](<../../apps/worker/src/service-runtime.test.ts>) regressions are included only after the shared caller delegation is installed. Test results are recorded below after completion. No full build or dist regeneration is part of this boundary.

## Execution evidence

All commands below ran from the repository root with Node 24.21.0. Every background job started by this boundary was collected. Source is frozen after these checks; no full build, dist regeneration, real database, network notification, or source/provider execution was performed.

| Check | Collected outcome |
| --- | --- |
| New domain + worker boundary (18 + 5) | **23/23 passed** after shared caller integration |
| New boundary + existing telemetry + existing signed alert-delivery suites | **86/86 passed**, 4 files, exit **0** |
| Existing service-runtime observability-only selection | **4 passed, 26 skipped**, exit **0** |
| Integrated domain no-emit typecheck | exit **0**, no output artifacts |
| Broader five-suite run including every service-runtime profile | **115 passed, 1 failed / 116**, exit **1** |

The broader run's sole failure was the existing payment-profile signed-source composition expectation at [service-runtime.test.ts:168](<../../apps/worker/src/service-runtime.test.ts#L168>): expected an applied send_once result, received unknown. All four observability composition tests passed in that same run. The integrating owner identified the remaining payment failure as its independent payment evidence-ID namespace refactor with the legacy fixture acknowledgement; that root-owned fix is pending at this boundary's freeze. This report does **not** claim a green full service-runtime suite. No payment implementation or fixture was edited by this boundary.

Reproducible bounded checks:

    node node_modules/vitest/vitest.mjs run packages/domain/src/incident-service.test.ts apps/worker/src/incident-ack.test.ts apps/api/src/telemetry.test.ts apps/worker/src/alert-delivery.test.ts --maxWorkers=1 --minWorkers=1
    node node_modules/vitest/vitest.mjs run apps/worker/src/service-runtime.test.ts --maxWorkers=1 --minWorkers=1 -t actual.observability.profile
    node node_modules/typescript/bin/tsc -p packages/domain/tsconfig.json --noEmit --composite false --incremental false --pretty false

No further reruns or source changes are included after this freeze.
