# U12 pinned native account-usage contract

Verified source only at Wei-Shaw/sub2api commit `f53641e53c8da5efd959595c1eac696bdc0a3a57` on 2026-12-03. **Grok usage is implemented, but a successful snapshot GET does not guarantee entitlement or capacity.** Five distinct official raw Go source files were fetched. No live native service, provider endpoint, credentials, target code, browser, build or VM was used. Machine-readable bounded excerpts and SHA-256 identities are in [upstream-contract.json](upstream-contract.json).

## Endpoint and effects

`GET /api/v1/admin/accounts/:id/usage` is registered under admin authentication, panel rate limiting, audit, compliance, and scoped-account middleware ([routes L26–34](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/admin.go#L26-L34), [L362–409](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/admin.go#L362-L409)). Middleware internals and full HTTP error mapping are outside this bounded review.

The handler parses the path ID as signed decimal int64, defaults `source=active`, and accepts `force=true` only as that exact string. Only exact `source=passive` uses the passive service; every other source string uses active. It passes `service.UsageInfo` directly to `response.Success`; it does not map through `dto.Account` ([handler L2558–2581](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/account_handler.go#L2558-L2581)). The response envelope helper was not fetched, so this report specifies the data value, not an invented `{code,data}` envelope.

**Grok rejects `source=passive`.** The passive implementation accepts only Anthropic OAuth/SetupToken and otherwise returns `passive usage only supported for Anthropic OAuth/SetupToken accounts` ([service L662–679](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go#L662-L679)). Grok is handled by active dispatch ([L401–445](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go#L401-L445)).

Active Grok may call `ProbeBilling` for a Grok OAuth account when the service is wired and billing is missing, partial, has failed windows, or is at least ten minutes old; force bypasses the normal freshness/retry checks. Ordinary attempts have a one-minute per-account retry throttle. A forced probe error returns an error; ordinary probe failures can fall back to stored state ([L1238–1252](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go#L1238-L1252), [L1365–1392](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go#L1365-L1392), [TTL constants L129–139](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go#L129-L139)). A successful Grok read with empty error text may also attempt recoverable account-error clearing ([L440–445](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go#L440-L445)). Thus the GET must not be assumed operationally read-only. The `ProbeBilling` body is outside the five-file cap; upstream endpoints and OAuth token refresh behavior remain unverified.

## Exact minimum safe data projection

This is a documentation-only interface, not implementation. Fields retain native JSON names and omission semantics. Strings are untrusted data. `JsonInt64` means an integer represented without loss; a JS consumer must reject values outside its safe-integer range. Optional values must remain unknown when missing; do not turn them into zero, available capacity, or success.

```ts
type RFC3339 = string;
type JsonInt64 = number; // constrain to exact safe integer at a JS boundary
interface NativeGrokQuotaWindow {
  limit?: JsonInt64;
  remaining?: JsonInt64;
  reset_unix?: JsonInt64; // seconds since Unix epoch
  reset_at?: RFC3339;
}
interface NativeGrokUsageMinimum {
  source?: string; // Grok builder currently reports "passive" even for active GET
  updated_at?: RFC3339;
  grok_request_quota?: NativeGrokQuotaWindow;
  grok_token_quota?: NativeGrokQuotaWindow;
  grok_retry_after_seconds?: number; // integer seconds
  grok_quota_snapshot_state?: string;
  grok_last_quota_probe_at?: string;
  grok_last_headers_seen_at?: string;
  grok_last_status_code?: number; // integer upstream observation, not GET status
  grok_entitlement_status?: string; // raw snapshot/credential signal, no enum or grant
  needs_reauth?: boolean;
  is_forbidden?: boolean;
  error_code?: string; // open string; observed examples below are not exhaustive
}
```

The native struct also always serializes `five_hour` (nullable), and may expose `seven_day`, `thirty_day`, `subscription_tier`, `subscription_tier_raw`, `grok_free_token_limit`, `grok_local_usage`, `grok_local_usage_24h`, `grok_local_usage_7d`, `grok_local_usage_monthly`, `grok_billing`, generic forbidden/verification/error fields and other providers' optional windows ([UsageInfo L220–287](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go#L220-L287)). These are not required by the minimum projection. `grok_billing` is deliberately excluded because its nested type was not fetched. No credentials, raw headers, or whole account/extra objects are needed.

`UsageProgress` is `{utilization:number, utilization_unknown?:boolean, resets_at:RFC3339|null, remaining_seconds:number, window_stats?:WindowStats, used_requests?:int64, limit_requests?:int64}`. `WindowStats` is `{requests:int64,tokens:int64,cost:number,standard_cost:number,user_cost:number,upstream_errors?:int64}` ([L155–177](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go#L155-L177)). Local costs are account/standard/user accounting values; this source does not establish their currency or a transferable balance.

## Binding, time and units

The service loads `accountRepo.GetByID(ctx, pathID)` and checks scoped account access ([L552–560](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go#L552-L560), [L401–408](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go#L401-L408)). **UsageInfo has no account_id, platform, type, receipt ID, signature, work-order ID, or reservation.** A caller must keep native account ID and request provenance separately; those are caller context, not extra native response fields. The account type predicate body was not fetched, so no additional schema is inferred.

Request quotas are request counts; token quotas are token counts parsed from xAI rate-limit headers. Their duration is not guaranteed to be one minute or one day. Reset values normalize epoch milliseconds, epoch seconds, relative seconds, durations, or RFC3339 into Unix seconds and UTC RFC3339. Retry-after is seconds ([quota types L26–51](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/xai/quota.go#L26-L51), [parser L165–241](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/xai/quota.go#L165-L241)). Header absence means unknown. The internal snapshot can record model and observation_source, but these are absent from the public quota projection.

`grok_free_token_limit=500000` is explicitly an **operator soft-gate nominal Free allowance for rolling 24h**, not proof that xAI granted that quota ([L10–18](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/xai/quota.go#L10-L18)). `seven_day` / `thirty_day` progress is a percentage (100 means 100%, possibly above 100); billing windows are derived from billing summary values. Monthly utilization may be computed as used cents / monthly-limit cents * 100; the nested billing contract and any complete entitlement conditions remain outside scope ([fetcher L305–348](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/grok_quota_fetcher.go#L305-L348)). Local counters report observed usage; they do not establish remaining upstream entitlement.

The Grok builder starts with `source="passive"` and `updated_at=now`, then may replace the timestamp using parseable billing/snapshot times. `grok_last_quota_probe_at` and `grok_last_headers_seen_at` are optional and distinct ([fetcher L21–117](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/grok_quota_fetcher.go#L21-L117)). Therefore recent `updated_at` can be construction time without quota evidence; `source` does not disclose whether this GET probed upstream. There is no native `cache_age`, expiry guarantee, or assured fresh-probe result.

## Status and authority limits

Observed snapshot states are `billing_observed`, `observed`, `no_headers`, and `unknown_until_first_response`. They describe evidence state, not an entitlement guarantee. A DTO can return with `quota_unknown`, `unauthenticated`, `forbidden`, `rate_limited`, or `spending_limit`. Billing/snapshot 401 sets needs_reauth/unauthenticated; 403 sets forbidden; 429 sets rate_limited. A later successful active observation can clear a prior forbidden marker ([fetcher L50–160](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/grok_quota_fetcher.go#L50-L160), [service L1253–1261](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go#L1253-L1261)). These are not exhaustive enums, and exact resulting GET HTTP codes are unverified.

`grok_entitlement_status` may come from a stored header or credential metadata; tier can be interpreted from JWT or inferred from other signals ([fetcher L173–213](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/grok_quota_fetcher.go#L173-L213), [quota parser L124–161](https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/xai/quota.go#L124-L161)). No fetched source requires a signed current grant, model-specific capacity reservation, or future success. **A healthy snapshot GET, nonempty tier, recent timestamp, or positive historical remaining counter must not become an entitlement/capacity guarantee.** The root decision between native observation and an independently signed receipt mapping remains separate.

中文结论：Grok 用量接口存在，但默认 active GET 可能探测上游并清除可恢复错误；source=passive 对 Grok 不受支持。公开响应不包含账户 ID，必须保留请求账户绑定。额度、时间戳、套餐及 entitlement 字符串都是观察/缓存信号；HTTP 成功不等于实际权益或可交付容量，不能据此自动放行。

## Evidence identity and coverage

| Pinned source | Complete UTF-8 body SHA-256 | Lines / bytes |
| --- | --- | --- |
| [account_handler.go](https://raw.githubusercontent.com/Wei-Shaw/sub2api/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/account_handler.go) | `1ff165564320d5c553323b8c69c55eae0c9b4583b73c3cd5bab3efcd9ff54f64` | 3398 / 109441 |
| [admin.go](https://raw.githubusercontent.com/Wei-Shaw/sub2api/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/server/routes/admin.go) | `0a7bcccaf6cfecb4a7ee72a2a10ad479c25ef2e4adb13893ba3554b9d69456f8` | 911 / 41797 |
| [account_usage_service.go](https://raw.githubusercontent.com/Wei-Shaw/sub2api/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/account_usage_service.go) | `acfcac710289cd886f4c445cc650fd311220e8a09161110052e335dd5b5df74d` | 2065 / 78596 |
| [grok_quota_fetcher.go](https://raw.githubusercontent.com/Wei-Shaw/sub2api/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/grok_quota_fetcher.go) | `b02d42570a2ab3c39fabf91403ef487ea0ac04d73eff0b4efa746045f0552bfd` | 349 / 10753 |
| [quota.go](https://raw.githubusercontent.com/Wei-Shaw/sub2api/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/xai/quota.go) | `4dfe6bccc115156a63793e4c7c172c4c37a081fd26e79fa44ed3e79ac03872b2` | 264 / 7758 |

Hashes cover the complete untruncated text returned by the fetch tool and encoded as UTF-8. Excerpts are bounded and have original one-based line ranges in the JSON. Repeated reads reused the same five source URLs; tree metadata was used only for path discovery. `service/account.go`, `grok_quota_service.go`, `xai/billing.go`, response helper, and authentication implementations were not fetched after the five-source limit. No runtime assertion, integration test or actual provider entitlement is claimed.
