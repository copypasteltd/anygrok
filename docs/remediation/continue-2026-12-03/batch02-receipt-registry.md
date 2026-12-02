# Batch 02 — immutable original receipt registry and quarantine

## Ownership and API

This bounded change owns [receipt-registry.ts](<../../../packages/db/src/receipt-registry.ts>), [its focused tests](<../../../packages/db/tests/receipt-registry.test.ts>), [the scoped noEmit checker](<../../../packages/db/tests/fixtures/check-receipt-registry-types.mjs>), and [the receipt namespace migration](<../../../packages/db/prisma/migrations/202612030002_receipt_namespace/migration.sql>). Existing normalized-unit, source-port, verifier service, and package exports remain the integrating owner's files.

The exported persistence API is:

    persistOriginalReceiptEnvelope(tx, {rawBody, signature, environment, authorities, now})
      -> {status:'accepted', evidenceId, digest, originalAck:boolean}
       | {status:'conflict', evidenceId, digest, reason}

The caller must use its existing verifier transaction and **commit the returned conflict before HTTP 409**. Do not throw a returned conflict inside the transaction. Invalid signatures, malformed receipts, revoked/expired duplicate receipts, and database failures still reject. Accepted/conflict ACK digest is the original normalized payload digest; attempted digest and complete attempted envelope are retained separately in quarantine.

## Persistence guarantees

- Snapshots the caller's raw byte buffer before any await and invokes the actual verifyRawEvidenceReceipt; no caller “verified” flag and no verifier test mock.
- Locks the complete issuer/environment/instance/epoch/event tuple, deliberately excluding kind, via a parameterized transaction-scoped advisory lock. A second namespace-aware source-identity lock serializes separate events claiming the same source identity. JSON tuples distinguish null and prevent delimiter ambiguity; a hash collision can over-serialize, not merge receipt identities.
- Checks stored originals and existing normalized registry event, primary-key, and kind/source identities **before** importing and invoking actual persistTrustedNormalizedEvidence. This includes old normalized rows without original-envelope storage, so a changed payload/source identity is quarantined before a source uniqueness violation can abort the transaction.
- Same exact raw/signature returns the original ACK without updates, new expiry, or signing. Same event with changed kind, subject, payload, source, target, or signed encoding appends a quarantine observation and returns conflict.
- Preserves original evidence, source facts, expiry, signature, and revocation state. It never UPDATEs, DELETEs, revokes, or overwrites either original evidence or quarantine history.
- Full v3 namespace IDs come from the existing receipt helper through actual raw verification. Legacy receipts lacking both namespace fields stay in the explicit null/null namespace; the same textual event in another namespace is not inferred to be the same event.

## Historical recovery, without renewed authority

lookupOriginalReceiptEnvelope(tx, {evidenceId, environment, now}) returns rawBody, signature, evidenceId, digest, rawDigest, targetDigest, issuer, environment, instance, epoch, eventId, kind, subjectId, sourceRef, keyId, method, issuedAt, expiresAt, registeredAt.

This read is bounded and parameterized. It joins exact normalized registry source metadata and requires current expiry, nonfuture issuance/registration, null inline revoked_at, and absence of a separate revocation record. It does not sign, renew, call a remote source, or rerun fresh admission with a fabricated issue time. A trusted service can use the stored raw envelope for receipt_replay; ordinary runtime has no table access.

A repeat POST beyond the five-minute **new-receipt** admission window can ACK only an exact registered raw digest/base64/signature match. It still requires current unrevoked validity and a current matching authority profile. Actual signature verification runs at the immutable database registered_at, never a caller-selected historical time. Unregistered old bytes, modified old bytes, expired original envelopes, and revoked sources do not gain renewed admission.

## Migration contract

The migration discovers the previous source UNIQUE constraint through pg_constraint plus exact pg_attribute columns, requires exactly one match, and quotes the returned constraint identifier using format %I. It does not assume PostgreSQL's possibly truncated generated name.

It replaces UNIQUE(issuer,environment,kind,source_ref) with named UNIQUE NULLS NOT DISTINCT(issuer,environment,instance_ref,epoch,kind,source_ref). A separate event unique index covers issuer/environment/instance/epoch/event_id across kinds and excludes absent event IDs. Existing contradictory history causes a fail-closed migration, not a destructive repair.

normalized_receipt_originals stores exact raw base64/signature, evidence ID, all three digests, and exact issuer/source/namespace/time metadata. normalized_receipt_conflicts stores the complete authenticated attempted envelope, original ID/digest, reason, and a new per-observation UUID. Both have mutation and truncate rejection triggers. Only anygrok_evidence_verifier receives SELECT/INSERT; PUBLIC, anygrok_runtime, and backup reader receive no access to these new raw-envelope tables. There is no SECURITY DEFINER receipt-writing shortcut or role switching.

## Validation and limitations

Focused test command:

    node node_modules/vitest/vitest.mjs run packages/db/tests/receipt-registry.test.ts --maxWorkers=1 --minWorkers=1

Scoped type command:

    node packages/db/tests/fixtures/check-receipt-registry-types.mjs

Final bounded run: **25/25 focused tests passed** (one test file, 2.42 seconds); scoped noEmit reported **0 owned diagnostics and 0 dependency diagnostics**, with no emitted artifacts. All started validation jobs were collected.

The focused suite uses synthetic, locally generated **real Ed25519** signatures and an explicit tagged-SQL transaction adapter fake. It covers first registration, exact ACK, cross-instance/epoch/environment independence, changed kind/payload/source/subject/target, changed raw encoding, repeated append-only quarantine, preexisting normalized event/source/ID conflicts, matching historical normalized facts, null-namespace legacy isolation, invalid admission, historical byte recovery, revocation/expiry/profile rejection, parameterization, full-tuple lock shape, and mutable-byte snapshotting. It executes the real normalized persistence helper, including its readback query; primary-key equality bounds that helper's read even without LIMIT.

**DDL validation is static source-contract validation only — NOT real PostgreSQL validation.** No database was started or contacted. No migration was executed; no actual advisory-lock concurrency, catalog upgrade, triggers, grants, or unique-index behavior is claimed proven. PostgreSQL 15+ and application of the migration are deployment prerequisites. Full builds, dist changes, installs, network calls, and virtualization were intentionally not performed. HTTP authentication, route serialization, committing before 409, and transaction isolation/lifecycle remain integration responsibilities.
