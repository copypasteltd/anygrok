# Batch02 receipt review

**Result: no new confirmed P1/P2 finding in this bounded source review.** No source or tests were changed. The reviewed call chains did not establish an authority bypass, data-loss defect, or meaningful availability defect meeting the requested concrete-condition threshold.

Reviewed on 2026-12-03 (Asia/Taipei), within the requested ten-minute bound. Findings: **0**. This is scoped source evidence, not execution acceptance or a full historical audit.

## Full namespace and cross-kind conflict quarantine

Event tuple and DB event index exclude kind, include issuer/environment/instance/epoch/event; caller awaits transaction completion before responding 409. Conflicts append observations and do not revoke or overwrite the original.

Evidence: [receipt-registry.ts:65](<D:/dev/copypaste/anygrok/packages/db/src/receipt-registry.ts#L65>); [normalized-verifier-service.ts:85](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L85>); [migration.sql:17](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612030002_receipt_namespace/migration.sql#L17>).

## Historical ACK and accepted duplicate versus revocation

API accepted exact-raw duplicate returns only stored receipt identity/status/effect after signature/authority authentication; it does not execute a business transition or renew TTL. Registry historical verification uses stored registered_at and current revocation/expiry-filtered lookup. Recovery independently checks current authority/expiry and never treats ACK as new authorization.

Evidence: [receipt-registry.ts:50](<D:/dev/copypaste/anygrok/packages/db/src/receipt-registry.ts#L50>); [receipt-registry.ts:79](<D:/dev/copypaste/anygrok/packages/db/src/receipt-registry.ts#L79>); [receipt-registry.ts:112](<D:/dev/copypaste/anygrok/packages/db/src/receipt-registry.ts#L112>); [receipt-ingress.ts:29](<D:/dev/copypaste/anygrok/apps/api/src/receipt-ingress.ts#L29>); [original-receipt-http.ts:106](<D:/dev/copypaste/anygrok/packages/db/src/original-receipt-http.ts#L106>).

## Current independent proof before economic commit

Ingress/replay resolve the original independently, root reexecutes the command and reconstructs the unit, and VerifierPersistencePort validates current financial sources before persisting the prepared unit. A proposed aggregate flag is not the authorization.

Evidence: [normalized-verifier-service.ts:60](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L60>); [receipt-replay.ts:7](<D:/dev/copypaste/anygrok/packages/db/src/receipt-replay.ts#L7>); [normalized-unit.ts:35](<D:/dev/copypaste/anygrok/packages/db/src/normalized-unit.ts#L35>); [normalized-source-validation.ts:11](<D:/dev/copypaste/anygrok/packages/db/src/normalized-source-validation.ts#L11>); [postgres-store.ts:231](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L231>).

## Held dependency changes and duplicate debit suppression

Unchanged held dependency digest skips replay; missing legacy baseline is established without effects. Cases reuse business identity and deduplicate failure entries. Replay stores the post-attempt dependency digest. Posted economic debit items short-circuit before allocation/debit and journal business key is stable.

Evidence: [trusted-receipt.ts:23](<D:/dev/copypaste/anygrok/packages/domain/src/trusted-receipt.ts#L23>); [receipt-recovery.ts:12](<D:/dev/copypaste/anygrok/packages/domain/src/receipt-recovery.ts#L12>); [receipt-recovery.ts:74](<D:/dev/copypaste/anygrok/packages/domain/src/receipt-recovery.ts#L74>); [revenue.ts:28](<D:/dev/copypaste/anygrok/packages/domain/src/revenue.ts#L28>); [receipt-recovery-runtime.ts:128](<D:/dev/copypaste/anygrok/apps/worker/src/receipt-recovery-runtime.ts#L128>).

## Actual worker composition and independent HTTP port

Local service and native-read paths call recovery; credentials are rejected on other profiles. Configured recovery must pass registry readiness. HTTPS endpoint is fixed and cannot come from receipt source_ref; redirects are rejected, response size and timeout are bounded, keys are public Ed25519 and current.

Evidence: [main.ts:16](<D:/dev/copypaste/anygrok/apps/worker/src/main.ts#L16>); [service-runtime.ts:25](<D:/dev/copypaste/anygrok/apps/worker/src/service-runtime.ts#L25>); [service-runtime.ts:42](<D:/dev/copypaste/anygrok/apps/worker/src/service-runtime.ts#L42>); [service-runtime.ts:69](<D:/dev/copypaste/anygrok/apps/worker/src/service-runtime.ts#L69>); [original-receipt-http.ts:64](<D:/dev/copypaste/anygrok/packages/db/src/original-receipt-http.ts#L64>).

## Receipt inbox supplements, DDL immutability, and legacy scope

Mapper derives missing legacy metadata only from the referenced original evidence and preserves immutable identity; root replay checks full/legacy key and original fingerprint. Receipt-only unit includes receipt evidence ID. SQL requires matching prepared row, current original, applied core unit and allows no mutation after accepted.

Evidence: [receipt-inbox-mapper.ts:16](<D:/dev/copypaste/anygrok/packages/db/src/receipt-inbox-mapper.ts#L16>); [normalized-unit.ts:20](<D:/dev/copypaste/anygrok/packages/db/src/normalized-unit.ts#L20>); [migration.sql:17](<D:/dev/copypaste/anygrok/packages/db/prisma/migrations/202612030003_receipt_inbox/migration.sql#L17>); [trusted-receipt.ts:35](<D:/dev/copypaste/anygrok/packages/domain/src/trusted-receipt.ts#L35>); [receipt-recovery-runtime.ts:70](<D:/dev/copypaste/anygrok/apps/worker/src/receipt-recovery-runtime.ts#L70>).

## Ordinary source cannot forge after-state

Public proposal shape rejects undeclared after-state; source/command signatures or session admission govern entry. Root reexecutes named transitions from current snapshot and compares the reconstructed unit. Verifier persistence repeats authoritative replay.

Evidence: [normalized-session-admission.ts:13](<D:/dev/copypaste/anygrok/packages/db/src/normalized-session-admission.ts#L13>); [normalized-verifier-service.ts:29](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L29>); [normalized-verifier-service.ts:79](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L79>); [normalized-unit.ts:35](<D:/dev/copypaste/anygrok/packages/db/src/normalized-unit.ts#L35>).

## Denied audit proof, safe replay input, event-only prepared unit

API validates real token HMAC, CSRF, origin, live session and current actor; independent admission signs proposal, then root verifies admission and current binding. Typed input whitelist rejects unknown/free text/secret fields. Domain actually reexecutes denial on a clone and matches expected code; root restricts persisted change to audit only. audit_events mapping makes audit-only unit nonempty and therefore requires prepare/apply.

Evidence: [denied-audit.ts:15](<D:/dev/copypaste/anygrok/apps/api/src/denied-audit.ts#L15>); [normalized-session-admission.ts:23](<D:/dev/copypaste/anygrok/packages/db/src/normalized-session-admission.ts#L23>); [denied-audit-replay.ts:9](<D:/dev/copypaste/anygrok/packages/db/src/denied-audit-replay.ts#L9>); [engine.ts:109](<D:/dev/copypaste/anygrok/packages/domain/src/engine.ts#L109>); [audit-mapper.ts:6](<D:/dev/copypaste/anygrok/packages/db/src/audit-mapper.ts#L6>); [normalized-plan.ts:12](<D:/dev/copypaste/anygrok/packages/db/src/normalized-plan.ts#L12>); [postgres-store.ts:225](<D:/dev/copypaste/anygrok/packages/db/src/postgres-store.ts#L225>).

## Config independent source hook

Engine replay invokes source validation before shadow/current command: current original proof binds complete immutable scope, artifact/reviews/approval evidence and applicable native activation receipt; desired observed state is not taken as proof.

Evidence: [config-source-validation.ts:17](<D:/dev/copypaste/anygrok/packages/db/src/config-source-validation.ts#L17>); [config-source-validation.ts:31](<D:/dev/copypaste/anygrok/packages/db/src/config-source-validation.ts#L31>); [normalized-verifier-service.ts:77](<D:/dev/copypaste/anygrok/packages/db/src/normalized-verifier-service.ts#L77>).

## Validation boundaries

- No tests, target code, build, dependency installs, network, database, browser or virtualization were run.
- Real PostgreSQL migration/role/transaction checks NOT RUN; this is a validation boundary, not a new defect.
- Focused batch02 review, not the complete historical 65-item audit or a global security assurance.
- Source was concurrently touched before this review. Hashes record final observed core sources; existing earlier test reports are not represented as proof of these exact hashes.
- Repository HEAD is unborn: git rev-parse HEAD reported no revision; local source paths and hashes identify the reviewed snapshot.

The machine-readable companion records scope, evidence, limitations, and the final observed core source SHA-256 values: [batch02-receipt-review.json](<batch02-receipt-review.json>).

No remediation is proposed because no new concrete finding was confirmed. Review stopped after this report.
