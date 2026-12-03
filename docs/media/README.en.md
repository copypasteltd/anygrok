# Actual product media and provenance

[简体中文](<README.md>) · [Project overview](<../../README.en.md>) · [SHA-256 manifest](<manifest.json>) · [Redacted responses](<responses/README.en.md>)

## Capture method and scope

Captured on 2026-12-03 Asia/Taipei in task-owned pages of a native Windows browser. AnyGrok used a separate in-memory demo, random process session keys and synthetic identities. No real X/OIDC, Grok resources, payment provider, bank or funds were used. APP and Admin ran at separate origins on ports5174 and5175; developer contracts ran on5173. No personal business session was borrowed.

MP4 files are actual BrowserSkill interaction recordings without audio. GIFs are ordered sequences of actual PNG screenshots for README previews, not continuous video. No generated or fictitious UI was used. Waiting, unpublished capabilities and safe closed states retain their meaning; a demo is not production acceptance.

| Surface | Actual screenshots | GIF overview | Interaction MP4 |
| --- | --- | --- | --- |
| APP | [Overview](<screenshots/app-overview.png>) · [Key policy](<screenshots/app-key-policy.png>) · [Usage](<screenshots/app-usage.png>) | [APP](<gif/app-flow.gif>) | [Recording](<video/app-flow.mp4>) |
| Admin | [Overview](<screenshots/admin-overview.png>) · [Configuration](<screenshots/admin-config.png>) | [Admin](<gif/admin-flow.gif>) | [Recording](<video/admin-flow.mp4>) |
| Integrations | [Contracts](<screenshots/integrations.png>) · [Copy read-only example](<screenshots/integrations-copy.png>) | [Integrations](<gif/integrations-flow.gif>) | [Recording](<video/integrations-flow.mp4>) |

The integration image shows the actual developer page. The plugins branch contains server-side adapters/connectors, not an implemented browser extension. Unapproved model routes are not invented. The Key policy form was filled and canceled without creating or displaying a plaintext key. No paid model request was made.

## Responses and privacy

Response files come from observed completed HTTP responses, retaining only method/path/status and field-filtered JSON. Cookies, session/CSRF tokens, Authorization, secrets, full keys, raw signatures and request headers are excluded. No authenticated raw HAR is committed. Binary media is hash-inventoried; text scanning cannot prove pixels contain no secrets, so sensitive screens were avoided and actual screenshots visually inspected.

New capacity responses use authenticated synthetic-supplier Nest/Fastify route injection and strict DTO validation: [unverified entitlement](<responses/supply-capacity-unknown-entitlement.json>), [stale source](<responses/supply-capacity-stale-source.json>) and [held source](<responses/supply-capacity-held-source.json>). They verify public responses for synthetic source observations, not a new browser recording, live native refresh or production acceptance. Existing page components did not change; old screenshots are not relabeled as new capability proof.

## Updating

Recapture affected screens/videos when UI changes, run the native Python/Pillow scripts/render-publication-gifs.py helper, and update the manifest plus both README languages. The manifest records relevant source hashes; the Git commit binds the final publication snapshot. Production acceptance remains separate. Close all task-owned pages/services when capture is finished.
