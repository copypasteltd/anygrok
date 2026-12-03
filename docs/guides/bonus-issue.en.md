# Native bonus issue: single dispatch, original capture and independent attestation

[简体中文](<bonus-issue.md>) · [Deployment](<deployment.en.md>) · [Executed evidence](<../remediation/bonus-native-2026-12-03/README.en.md>)

## Capability and authority

Pinned Sub2API commit f53641e53c8da5efd959595c1eac696bdc0a3a57 exposes generic POST /api/v1/admin/users/{id}/balance. Its response provides no dedicated bonus bucket or transaction ID; notes are not independent financial proof. The native service also invokes an affiliate recharge hook. Actual settings/effects require separate target review.

This entry sends only **newly approved positive additions**. Platform provenance remains source_kind=bonus, refundable=false, earning_eligible=false, without claiming a native bonus balance. Sub2API remains the sole model-debit/execution-balance authority. No second debit or execution-balance write is added. Shared-balance subtraction cannot prove only bonus was reclaimed, so this entry never subtracts or implements conversion as two writes. Historical claimed/held commands may already have sent and cannot be replayed here.

## Explicit approval

Existing bonus_subsidy_policy behavior stays unchanged. Only an independently approved policy adds issue_dispatch_protocol=original_http_single_dispatch_v1 and an original policy-contract bridge whose digest equals native_contract_digest:

~~~json
{
  "protocol": "original_http_single_dispatch_v1",
  "classification": "platform_promotion_only",
  "native_bucket": "shared_execution_balance",
  "affiliate_side_effects": "reviewed",
  "original_ack_scope": "transport_response_only"
}
~~~

This is a protocol shape, not approved configuration. Policy, original promotion/independent treasury evidence, financial policy and two independent current reviewers must be backed by the original registry. Requester/beneficiary self-review is excluded. Actor, credential version, environment, instance, epoch, amount and exact conversion remain fixed. The runtime policy also requires independently executed native.bonus.issue capability evidence; production rejects synthetic executions.

## Two isolated processes

| Process | Entry | Authority |
| --- | --- | --- |
| Dedicated writer | [bonus-issue-main](<../../apps/worker/src/bonus-issue-main.ts>) | bonus_issue profile, billing add credential, low-privilege business PG, separate source role and private permanent journal; no source signing key |
| Independent source/signer | [bonus-issue-source-main](<../../apps/worker/src/bonus-issue-source-main.ts>) | Read-only business source/registry and original journal plus isolated Ed25519 key; no native read/write credential or balance GET |

Writer schema anygrok.bonus-issue-runtime.v1 requires binding,actor,contract_digest,credential_version_ref,writer_instance_id,native_runtime_policy_path,evidence_runtime_config,source_endpoint,journal_path,tick_ms. Files use operator-selected absolute paths. source_endpoint is fixed HTTPS /native-evidence/bonus-candidate; journal_path ends in .runtimestate; tick_ms is1000–60000. The signed native runtime policy fixes baseURL and allows only native.bonus.issue.

Writer variables have the BONUS_ISSUE_ prefix: BILLING_KEY,JOURNAL_HMAC_KEY,SOURCE_TOKEN,ATTESTOR_TOKEN,REGISTRY_TOKEN,VERIFIER_ENDPOINT,VERIFIER_TOKEN,DATABASE_URL,SOURCE_DATABASE_URL,NATIVE_DATABASE_IDENTITY,CAPABILITY_PUBLIC_KEYS; optional CONFIG is a reference only. Mutable/source credentials name the same business database with distinct roles/passwords. Native DB identity is compared only, never connected. SOURCE_TOKEN/ATTESTOR_TOKEN may intentionally address the same source service. Billing remains separate from service credentials and HMAC material.

Source schema anygrok.bonus-issue-source.v1 requires binding,issuer,key_id,private_key_path,host127.0.0.1,port,native_base_url,registry_endpoint,runtime_policy_path,journal_path,actor,contract_digest,credential_version_ref,writer_instance_id,max_capture_age_ms1000–300000. Variables are NATIVE_SOURCE_DATABASE_URL,NATIVE_DATABASE_URL(identity comparison only),NATIVE_SOURCE_SERVICE_TOKEN,NATIVE_SOURCE_REGISTRY_TOKEN,NATIVE_SOURCE_BONUS_JOURNAL_HMAC_KEY,NATIVE_SOURCE_BONUS_CAPABILITY_PUBLIC_KEYS. Writer/native read/write and payment credentials are rejected.

~~~sh
node --conditions=production apps/worker/dist/bonus-issue-main.js --check-config ABSOLUTE_WRITER_CONFIG
node --conditions=production apps/worker/dist/bonus-issue-source-main.js --check-config ABSOLUTE_SOURCE_CONFIG
~~~

check-config parses public configuration only: no key/journal/database/native access or readiness claim. After reviewing migration005, exact signed policies/registry and private-file ACLs, operators run each entry explicitly with --serve. The writer creates the private journal and permanent .initialized marker first; the source opens it read-only and never initializes missing state. A writer whose source is not ready refuses startup while retaining the journal; start the source then restart the writer. No command is sent by initialization. Use controlled TLS/mTLS ingress behind source loopback. Never commit raw journals, HMAC material or private keys. Windows fsync/atomic rename is not claimed to prove power-loss-durable directory metadata; target host acceptance remains required.

## Original execution flow

1. New policy/claim binds the protocol into the original intent digest. Historical commands lack available dispatch admission and cannot send.
2. The writer permanently reserves command, actor/idempotency identity, exact request and random admission, then commits bonus_dispatch_reserve plus its immutable event through normalized persistence. Only this invocation’s unambiguously fresh reservation and committed ACK permits progress.
3. The native adapter reserves the permanent transport fingerprint. After journal lock/fsync waits, fresh clock/state/original-registry checks revalidate policy, reviewers, owner and risk immediately before the one fixed POST.
4. A private callback verifies exact request, success envelope/user and stores unaltered HTTP200response bytes, SHA-256 and time. Balance is never compared to before/after state. PII in original responses stays private.
5. The independent source reconstructs from its own authoritative business state, original registry and read-only journal. It attests that exact HTTP add acknowledgement, without inventing an upstream transaction ID. native_operation_ref is explicitly a capture-derived native-http-operation reference.
6. Original signed bytes pass independent registry verification/persistence. Existing bonus_apply authoritative replay atomically creates nonrefundable/non-earning provenance and balanced journal entries. New candidate requests cannot renew original capture age.

Crash, lost ACK, uncertain journal/commit or missing original response remains unknown, never resent after restart. Permanent uncertain originals do not starve later independent approved commands: bounded rotation progresses. Recovery selects only its own command and does not hold unrelated pending work.

## Remaining acceptance

[140related regressions](<../remediation/bonus-native-2026-12-03/final-exact-request-regression.json>) use synthetic HTTP, independent test signatures, actual local journal files and fake SQL. They do not establish real PostgreSQL migration/roles/concurrency, native addition/affiliate side effects, actual treasury budget or commercial/financial approval. Production remains HOLD. Subtract/conversion retain existing original-proof processing only; no new send capability is provided. UI components did not change and old media is not relabeled as live bonus execution.
