# v0.5 browser attempt 1 — failed, retained honestly

- Owned isolated Edge only; actual HTTP loopback forwarding to root-managed 5173/5174/5175 API proxy, no mocked responses, no user profile or real resource.
- Passed: unapproved X login closed; demo consent required; app cookie/CSRF login; separate ops origin; governance/identity screens; cross-tab logout clears private controls; site and console 320/768/1440 viewport overflow-free and visible keyboard Tab focus.
- Failed: controlled dialog Escape did not restore original opener; demo-confirm endpoint absent from shared matcher so UI sent no POST; export Accepted operation.result_ref was not read so task GET never started; support ticket creation HTTP500 RESPONSE_CONTRACT_VIOLATION.
- Additional hidden failure preserved: supplier resource status GET HTTP500 RESPONSE_CONTRACT_VIOLATION despite heading rendering; rerun now requires actual successful DTO and quarantine state, not just the heading.
- Frontend targeted fixes: central Dialog records/restores actual opener; export accepts only verified Accepted.result_ref type=export; 52 targeted unit tests passed and app/ops builds passed. Backend matcher/DTO corrections handled by root.
- Initial cleanup failure retained in [original attempt report](<attempt1-report.json>); own runner job tree terminated, exact browser PID absent, only the corresponding profile removed after exact-profile process inventory returned no matches. [Cleanup recovery](<cleanup-recovery.json>).
- Rerun waits for explicit READYv2 from root. No final browser PASS claimed.
