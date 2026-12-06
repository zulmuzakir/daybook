# Security Policy

Daybook is a self-hosted application. There is no public hosted demo, and the project maintainers do
not have access to any deployed instance's data. Reports should be about the code in this repository,
not about a particular deployment.

## Supported versions

Only the latest commit on `main` is supported. Fixes are not backported to older commits or forks.

## Reporting a vulnerability

Please do **not** open a public issue. Use GitHub's private reporting:

1. Open <https://github.com/zulmuzakir/daybook/security/advisories/new>.
2. Describe the issue, the affected files, and the steps to reproduce it.

If you cannot use Security Advisories, email the maintainer listed in the repository profile. Include
enough detail to reproduce the issue; do not include real customer data.

## Threat model

- Every Google account in `ALLOWED_EMAILS` gets its own private CRM. All reads and mutations are
  scoped by the accepted session's `user.id`; the allowlist grants sign-in, not shared access.
- The allowlist is the only access control. Anyone outside it cannot read or write any CRM data.
- Secrets (`BETTER_AUTH_SECRET`, the Google client pair, `ORIGIN`, `ALLOWED_EMAILS`) are set with
  `wrangler secret put` and never committed. `.env` and `.dev.vars*` are gitignored.
- There is no admin role, no file upload storage, and no outbound messaging: WhatsApp messages are
  `wa.me` links the operator clicks.
- `.svelte-kit/` inlines environment values at dev time and is gitignored. If a `.env` or an env
  module is ever committed, rotate `BETTER_AUTH_SECRET` (this invalidates every session) and the
  Google client secret immediately.

## In scope

- Authentication bypass, or access with an email outside `ALLOWED_EMAILS`.
- Reading or mutating another owner's CRM data (customers, orders, follow-ups, settings).
- SQL injection in the Drizzle queries under `src/lib/server/crm/`.
- Stored XSS through customer notes, product names, or WhatsApp templates.
- Leaking secrets through responses, logs, or the `Server-Timing` header.

## Out of scope

- The data, configuration, or availability of a deployment you do not operate.
- Cloudflare account, DNS, or Google OAuth misconfiguration.
- Reports produced only by a scanner, with no proof of concept.
- Rate limiting and denial of service against a specific deployment.
