# Batch 03 — U30 / W50 secret-content boundaries

## Scope and contract

- The shared [content helper](../../../packages/domain/src/secret-content.ts) performs bounded literal credential detection, safe forensic summaries, and redaction. It has no network access or new dependency.
- The [support content guard](../../../packages/domain/src/support-service.ts) rejects authentication material in message, subject, category, assignment reason, and resolution reason. Requester/staff messages are validated before insertion or ticket revision changes. Errors contain a stable safe code only, never request material.
- The [telemetry value boundary](../../../apps/api/src/telemetry.ts) retains the existing accepted-field whitelist. Accepted resource, registered route, log, and OTLP string values are scrubbed. No request body, arbitrary error, header bag, query bag, prompt, or output is added to logging.
- The [source/candidate scanner](../../../scripts/secret-content-scan.mjs) scans only the caller's exact file list, including candidate documentation. It does not recurse, skip file extensions, accept ignore patterns, or exempt test/fixture directories.

## Detection and false-positive boundary

Detect actual Cookie / Set-Cookie name-value data; OAuth code, code verifier, and client secret assignments or callback query/fragment parameters (including percent-encoded parameter names); structurally recognizable JWT values including Bearer strings; private PEM envelopes (also incomplete envelopes); recognizable provider-token formats; and explicit credential/token assignments.

Ordinary explanatory prose, the word password alone, UUID references, monetary decimals, bare unclassified long alphanumeric identifiers, public-key prose, and symbolic environment/secret-store references pass. A credential's shape is not verified with any provider; detection is not proof that it is live. This is a deliberately finite guard, not an exhaustive high-entropy-secret detector or a way to find transformed/encrypted credentials.

## Admission and complexity

- Content: 1,048,576 UTF-8 bytes. Oversized input is rejected before credential parsing. Its digest is a domain-separated digest of the length plus bounded prefix, **not a claim to hash the full oversized content**.
- Log strings: 4,096 UTF-8 bytes by default. Oversized values are replaced wholesale, rather than truncating through unexamined credentials. Output is also bounded.
- Maximum retained findings: 128 per file/value. Counts continue to record bounded-input matches; redaction fails closed if findings exceed retention.
- Fixed lexical passes consume complete recognized values; JWT candidates are tokenized once. No recursive parser, entropy scan, network check, or unbounded regular-expression backtracking is used. Finding sorting is capped at 128.
- Source scanner: maximum 20,000 exact files, streamed in 64KB reads with bounded 64KB lexical windows and 8KB lookahead. Runtime content stays capped at 1MB; candidate files can be larger and are hashed in full. Directories, missing members, symlinks, path escapes, changed files, and truncated finding sets fail closed. Credential candidates longer than the lookahead fail closed with `credential_value_limit`; incomplete PEM markers are detected at their start. Strict UTF-8 decoding/NUL detection separates binary assets without pretending their contents were scanned as text. Binary paths and full-file digests are explicitly listed as `nonTextFiles`/`binary_not_scanned`, requiring root packaging's asset policy.

## Public helper API and audit hooks

`inspectSecretContent(content)` returns `safe`, `code`, `digest`, `count`, safe `findings`, exact-value `syntheticFindings`, and `findingsTruncated`. A finding contains only line number, rule identifier, and SHA-256 digest. No match text or offsets are exposed.

`redactSecretContent(content, { maxBytes? })` returns a scrubbed string, defaulting to the log limit. Invalid limits throw a fixed reason.

`attachSecretContentAudit(error, inspection)` and `readSecretContentAudit(error)` use a private WeakMap. Only `content_digest`, `secret_content_count`, and `secret_content_code` cross the forensic boundary. They do not add enumerable request text to an exception. The root-owned engine denied-audit hook and audit whitelist preserve these fields and no matched values. Sensitive original request bodies must not be replayed merely to persist a denied audit event; the safe in-memory exception intent is not a claim that every rejected body has a durable audit receipt. Durable metadata-only receipts require the root-owned verified-session audit boundary.

Stable support rejections:

| Code | HTTP status | Effect |
| --- | --- | --- |
| `SENSITIVE_SUPPORT_CONTENT_REJECTED` | 422 | No ticket/message write |
| `SUPPORT_CONTENT_LIMIT_EXCEEDED` | 413 | No ticket/message write |

## Exact candidate/package scan

```sh
node scripts/secret-content-scan.mjs --root . --files-from candidate-files.json
node scripts/secret-content-scan.mjs -- docs/remediation/continue-2026-12-03/batch03-secret.md packages/domain/src/secret-content.ts
```

The JSON manifest is an array of exact relative file paths. Positional exact file paths can be appended. No list means refusal, not an implicit repository scan. Native Node 24 loads the TypeScript helper without building distributions.

The importable `scanSecretFiles({ root, files })` returns `ok`, `filesScanned`, `findings`, `syntheticFindings`, and explicit `nonTextFiles`. Every reported row contains **only** path, line, rule, and whole-file SHA-256 digest. Scanner-only `inspectSecretContentRanges` provides bounded internal coordinates with no matched values, solely to partition overlapping windows; CLI reports never expose coordinates. Exit statuses: 0 clean; 1 findings; 2 invalid input with fixed `SECRET_SCAN_INPUT_REJECTED` and no raw filesystem error. Root calls this on its final exact candidate/source list before producing the source archive; package selection, barrel export, and source-archive hooks remain root-owned.

## Synthetic fixture classification

Synthetic values are recognized by an exact finite invalid-marker grammar, not by location. The primary spelling is `SYNTHETIC_ONLY_NOT_VALID_<UPPERCASE_LABEL>`. Existing explicit demo/canary marker values are classified similarly. Root additionally approved the exact lowercase native-key fixture grammar `/^sk_synthetic_invalid_[a-z0-9_]{16,128}$/`; it remains runtime-unsafe and is redacted even when bare, while only packaging classifies these exact invalid bytes as synthetic. Adjacent real recognizable token shapes are never exempted. A private PEM fixture is synthetic only if its entire body is exactly the invalid private-key marker. JWT-shaped or provider-token-shaped data is **not** exempted because its file lives under tests.

Runtime support always rejects even explicitly synthetic authentication-shaped material. Packaging reports those exact invalid placeholders separately, while any non-placeholder credential in the same fixture/document still fails. No whole-directory exemption, suppression directive, or user-supplied ignore option exists.

## Validation

The [focused domain/integration tests](../../../packages/domain/src/secret-content.test.ts) cover normal prose, headers, OAuth assignment/URL/encoding, JWT/token material, PEM, byte/finding limits and adversarial input, support no-write rejection and safe audit metadata, requester/staff reply guards, and telemetry accepted-value scrubbing without reading a body getter.

The [native scanner tests](../../../scripts/tests/secret-content-scan.test.mjs) exercise the actual CLI parser/process, exact-list selection, candidate documentation, safe output shape, synthetic classification adjacent to non-placeholder data, and fail-closed missing/directory/oversize inputs.

Initial frozen execution: 9/9 domain/integration cases and 6/6 native scanner CLI/parser/streaming cases passed (15 new cases), Node 24.21.0; existing audit and telemetry regression total was 63/63. A subsequent explicitly authorized precise false-positive pass added three bounded cases, followed by one root-approved exact-marker candidate/runtime case: final 12/12 domain cases, 7/7 native scanner cases, and 66/66 across the three Vitest files passed (19 focused cases total). A strict standalone helper `tsc --noEmit --incremental false` check passed. The seven owned source/test/doc candidates passed the exact-file scanner, with one explicitly synthetic OAuth placeholder finding and no non-text files. Full repository scan is separately root-owned and still requires review/conversion of pre-existing fixture literals; these focused results do not claim a clean entire source package. Commands:

```sh
node node_modules/vitest/vitest.mjs run packages/domain/src/secret-content.test.ts --maxWorkers=1 --minWorkers=1
node --test scripts/tests/secret-content-scan.test.mjs
```

## Exact false-positive triage follow-up

The two source findings in [unchanged markdown-it vendor bytes](../../tools/vendor/markdown-it-14.1.0.min.js) were verified as unquoted dotted token-index arithmetic, not credentials. Only the precise symbolic-expression grammar was extended; quoted literal versions remain unsafe. No vendor-byte edits, path exemptions, fixture-directory exemptions, or provider-token pattern weakening were used. URL-building code and symbolic lease/environment references have normal-text controls, each paired with an adjacent actual callback credential positive control. The single escaped quote terminating an empty source-code callback URL builder is also recognized as syntax rather than an OAuth parameter value; nonempty callback values remain detected. A subsequent exact reported source false positive assigned unquoted identifiers to `.headers.cookie` and `.headers.authorization`; only that property-to-identifier statement syntax was excluded. A quoted cookie name-value assignment remains unsafe and redacted, including adjacent callback credentials. The existing bounded expression/negative-control cases cover this correction without increasing the case count.

The [console supply code](../../../apps/console/src/supply.tsx) and [seed-demo code](../../../scripts/seed-demo.ts) findings were verified as explicit synthetic authorization-code literals, not URL-encoding expressions. The [technical markdown](../../technical/01-native-sub2api-contracts.md) and [generated technical HTML](../../technical/index.html) findings were explicit Bearer example-label literals. They were deliberately left detectable for the root-owned explicit marker/reference conversion rather than exempted. At triage collection the exact five-file scan was clean for markdown-it, while the other four files retained five literal findings; those bytes may subsequently be changed by their authorized owner.

No real secrets, provider network calls, installs, build/dist output, or virtualization were used.
