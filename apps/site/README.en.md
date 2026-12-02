# AnyGrok Site — public website and developer reference

[中文](<README.md>) · [Customer APP](<../console/README.en.md>)

The public site is an independent React/Vite workspace at http://127.0.0.1:5173 by default. It presents the public catalog, pricing, status, supply boundaries, developer contracts and policy explanations, then links to independent APP login. It is not Grok's official site, the native kernel UI or a browser plugin. The site explicitly disclaims official xAI partnership.

## Run and build

Run from the monorepo root with Node.js 24, pnpm 10.34.9 and installed workspace dependencies:

~~~bash
node scripts/bootstrap.mjs --check
node scripts/pnpm.mjs dev
# Or run the site alone, with the API started separately
node scripts/pnpm.mjs --filter @anygrok/site dev
node scripts/pnpm.mjs --filter @anygrok/site typecheck
node scripts/pnpm.mjs --filter @anygrok/site build
node scripts/pnpm.mjs --filter @anygrok/site preview
~~~

Combined dev provides site 5173 / APP 5174 / Admin 5175 / API 4100. Site-only dev still needs the API for dynamic catalog/status data. An accessible static preview does not establish API connectivity.

## Pages and behavior

| Route | Content and limits |
| --- | --- |
| / | Resource entry, public model cards and service status; buttons navigate to APP and never automatically call a model |
| /pricing | API-published models, protocols, unit prices, units and effective versions; unpublished prices are not replaced by zero |
| /supply | Eligibility, independent authorization, isolation, anonymous contribution and settlement; unapproved real supply remains closed |
| /developers, /developers/:slug | Read-only catalog example and exact approved deployment method/path/Base URL; no guessed chat/completions or responses routes |
| /status | Public component observations, timestamps and incident references; no references does not prove no historical failures |
| /faq | Identity versus supply consent, separate asset domains, payment versus credit, unknown recovery and one-time key delivery |
| /legal/:document | terms/privacy/financial/supply boundaries; current explanatory placeholders are not approved legal text |
| /login | Redirect to independent Console login, without creating an ops session on the public site |

Public data comes from /api/v1/public/catalog and /api/v1/public/status. Errors, empty catalogs and stale snapshots are visible rather than fabricated availability. Copying developer examples only copies text and sends no request. SSE is offered only if a current approved deployment manifest declares it; interruption does not mean zero usage, and unknown execution must not be resent automatically.

## Environment and deployment

| Variable | Purpose |
| --- | --- |
| VITE_CONSOLE_ORIGIN | Public APP navigation origin; development defaults to http://127.0.0.1:5174, production needs an approved address |
| ANYGROK_API_TARGET | Vite's server-side development proxy target, http://127.0.0.1:4100 by default |

VITE_* values become public. Never include database URLs, keys, passwords or signing private keys. The [Vite configuration](<vite.config.ts>) proxies /api only, not arbitrary native UI/admin/auth routes. Use approved TLS/same-origin API wiring in production; see [deployment](<../../docs/development/deployment-and-upgrade.md>) and the [blank variable index](<../../.env.example>), which must not be sourced wholesale.

## Mobile, accessibility and contact limits

The site implements skip-to-content, semantic navigation and a mobile menu with aria-expanded. Navigation collapses below 800px, with further changes below 420px. Price tables preserve full columns with horizontal access. Actual keyboard, screen-reader, touch and zoom acceptance remains necessary; this is not accessibility certification.

There is currently no public contact-sales form or promised support mailbox. Existing contact paths are APP /app/support tickets and account notification settings. Demo tickets/contact verification do not prove staff response or email delivery. Operations must approve and publish real contact details, legal texts, sharing permissions and cash rules; this guide invents none.

## Media, sources and validation

The site links to real APP/Admin pages; demonstration media lives at [APP overview](<../../docs/media/screenshots/app-overview.png>) and [APP flow](<../../docs/media/gif/app-flow.gif>). Missing media is not completed recording evidence, and visible media does not prove native, payment or legal permission.

[Page implementation](<src/main.tsx>) · [Developer contract mapping](<src/developer-contract.ts>) · [Responsive styles](<src/site.css>) · [Console guide](<../console/README.en.md>) · [Runbook](<../../docs/remediation/v05-runbook.md>).

Real PostgreSQL/IdP/payment/native connectivity, model execution and SSE were NOT_RUN in this documentation task. Site, APP, Admin and SDK branches retain the monorepo; main is the canonical source integration point and branch landing pages change documentation focus only.
