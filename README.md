# Daybook

A customer-service follow-up CRM for a consumable product. It has a daily follow-up queue, customers, orders that schedule the next reorder follow-up, insights, settings (products, rules, WhatsApp templates) and Excel import. WhatsApp messages are sent through `wa.me` links. The UI is in Indonesian (default) and English.

Each allowlisted Google account has a private CRM. Products, follow-up rules and WhatsApp templates
start with defaults and can be edited independently.

## Stack

- SvelteKit 3 / Svelte 5 (runes)
- Cloudflare Workers + D1 (SQLite)
- Drizzle ORM, with migrations in `drizzle/`
- better-auth with username/email/password sign-in and optional Google OAuth (`ALLOWED_EMAILS` allowlist)
- Paraglide for i18n (`id`, `en`)
- Tailwind CSS v4 + shadcn-svelte

## Prerequisites

- Node.js and pnpm. The repo uses pnpm only (`engineStrict: true` in `pnpm-workspace.yaml`).
- A Cloudflare account, with wrangler logged in (`pnpm exec wrangler login`).
- A Google OAuth client (Google Cloud console), only if enabling `GOOGLE_AUTH_ENABLED="true"`.
- Network access during install and build: Paraglide loads its inlang plugins from a CDN.

## Local setup

1. Install dependencies. This also compiles messages, generates worker types and sets up the git hooks.

   ```sh
   pnpm install
   ```

2. Copy the env file and fill it in:

   ```sh
   cp .env.example .env
   ```

   | Variable               | Purpose                                                                                                         |
   | ---------------------- | --------------------------------------------------------------------------------------------------------------- |
   | `ORIGIN`               | App base URL, `http://localhost:5173` for local dev                                                             |
   | `BETTER_AUTH_SECRET`   | Secret used to sign tokens. In production use 32 characters generated with high entropy                         |
   | `GOOGLE_AUTH_ENABLED`  | Optional. Set to `"true"` to enable Google sign-in and account linking (defaults to off)                        |
   | `GOOGLE_CLIENT_ID`     | Optional Google OAuth client ID (required when `GOOGLE_AUTH_ENABLED="true"`)                                    |
   | `GOOGLE_CLIENT_SECRET` | Optional Google OAuth client secret (required when `GOOGLE_AUTH_ENABLED="true"`)                                |
   | `ALLOWED_EMAILS`       | Optional comma-separated bootstrap/recovery admin Google emails (case-insensitive) when Google OAuth is enabled |

   If you enable Google OAuth (`GOOGLE_AUTH_ENABLED="true"`), register `<ORIGIN>/api/auth/callback/google` as an authorized redirect URI on the Google OAuth client (`http://localhost:5173/api/auth/callback/google` locally) and list your admin Google email in `ALLOWED_EMAILS`. Otherwise, leave `GOOGLE_AUTH_ENABLED="false"` and create an admin user in step 4.

3. Apply the migrations to the local D1 database:

   ```sh
   pnpm db:migrate:local
   ```

   If `0005_personal_crm` reports `legacy_crm_requires_explicit_ownership`, keep that database
   intact. Shared CRM records are not assigned to any account automatically. To use a separate
   local database, apply migrations with
   `pnpm db:migrate:local --persist-to <directory>` and pass the same `--persist-to` to Wrangler dev.

4. Create a local admin user (prompts for name, email, username, and password):

   ```sh
   pnpm admin:create
   ```

5. Start the dev server at http://localhost:5173:

   ```sh
   pnpm dev
   ```

6. Optional: after an account exists, load demo customers, orders and follow-ups into that account.
   Reseeding replaces only that account's fixtures and refuses to overwrite linked non-demo work.
   Set `D1_LOCAL_PERSIST_TO` if you used a separate persistence directory.

   ```sh
   pnpm db:seed:local you@example.com
   ```

## Common scripts

| Script                       | Runs                                                                    |
| ---------------------------- | ----------------------------------------------------------------------- |
| `pnpm dev`                   | `vite dev`                                                              |
| `pnpm check`                 | `wrangler types`, `svelte-kit sync`, `svelte-check` (type check)        |
| `pnpm lint`                  | `prettier --check .` and `eslint .`                                     |
| `pnpm format`                | `prettier --write .`                                                    |
| `pnpm test`                  | `vitest --run` (`pnpm test:unit` for watch mode)                        |
| `pnpm build`                 | `wrangler types` and `vite build`                                       |
| `pnpm preview`               | `wrangler dev` on the built worker, port 4173                           |
| `pnpm db:generate`           | `drizzle-kit generate`: new SQL migration in `drizzle/` from the schema |
| `pnpm db:migrate:local`      | Apply migrations to the local `daybook-db`                              |
| `pnpm db:migrate:remote`     | Apply migrations to the remote `daybook-db`                             |
| `pnpm db:seed:local <email>` | Load demo data for an existing local account                            |
| `pnpm admin:create`          | Create (or `--update-existing`) an admin user in local D1               |
| `pnpm admin:create:remote`   | Create (or `--update-existing`) an admin user in remote D1              |
| `pnpm deploy`                | `pnpm build` and `wrangler deploy`                                      |

Run `pnpm check`, `pnpm lint` and `pnpm test` before committing.

## Deploy

The worker is `daybook`. `wrangler.jsonc` binds `DB` to the D1 database `daybook-db` and applies migrations from `drizzle/`.

1. Sign in to Cloudflare:

   ```sh
   pnpm exec wrangler login
   ```

2. Create the database and note its `database_id`:

   ```sh
   pnpm exec wrangler d1 create daybook-db
   ```

   Keep the database name `daybook-db` so the scripts and deploy workflow keep working. To keep `wrangler.jsonc` blank for open source, either pass `D1_DATABASE_ID` in CI (recommended) or copy `wrangler.jsonc` to a gitignored `wrangler.local.jsonc` for manual deploys. (On a private fork you can also paste `database_id` directly into `wrangler.jsonc`.)

3. Apply the migrations to the remote database:

   ```sh
   pnpm db:migrate:remote
   ```

4. Build and deploy (on your first deploy, deploy once so the `daybook` Worker exists before attaching secrets, or pass `--secrets-file` to `wrangler deploy`):

   ```sh
   pnpm build
   pnpm exec wrangler deploy -c wrangler.local.jsonc
   ```

   _(If you put `database_id` directly in `wrangler.jsonc`, `pnpm deploy` works without `-c`.)_

5. Set each secret on the worker:

   ```sh
   pnpm exec wrangler secret put ORIGIN
   pnpm exec wrangler secret put BETTER_AUTH_SECRET
   # Optional: only needed when enabling Google sign-in
   pnpm exec wrangler secret put GOOGLE_AUTH_ENABLED
   pnpm exec wrangler secret put GOOGLE_CLIENT_ID
   pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET
   pnpm exec wrangler secret put ALLOWED_EMAILS
   ```

   `ORIGIN` is the production URL. Generate `BETTER_AUTH_SECRET` with `openssl rand -base64 32`. When Google OAuth is enabled (`GOOGLE_AUTH_ENABLED="true"`), the Google OAuth client must list `<production ORIGIN>/api/auth/callback/google` as a redirect URI.

6. Create your initial production admin user in remote D1 (pass `-c wrangler.local.jsonc` if `database_id` is not in `wrangler.jsonc`):

   ```sh
   pnpm admin:create:remote
   ```

   If an account with that email already exists in remote D1 (for example from an earlier Google sign-in), pass `-- --update-existing` to promote it to `admin` and set a password.

### Operating the deployment

- **Logs.** `wrangler.jsonc` enables Workers Logs: every request and log line, plus 10% of traces. Open the worker in the Cloudflare dashboard → **Logs** to query them. Every 5xx and unknown failure is logged as a single JSON line (`event: "request_error"`) with `kind`, `status`, `version`, `workerVersionId`, route and `userId`; `error(4xx)` is treated as normal control flow and not logged.
- **Health check.** `GET /health` returns `{"ok":true}` after a `select 1` against D1, or `503` when the database is unreachable. It is public (no session) so an uptime monitor can poll it.
- **Headers.** Security headers (HSTS, `nosniff`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`) are set in `src/hooks.server.ts` for every response, including the redirect to `/login`. CSP is emitted per page by SvelteKit from the `csp` option in `vite.config.ts`. `_headers` covers static assets only: on Workers, it never sees Worker-rendered HTML.
- **Your data.** `/more` has **Export my data** (a JSON download of every row owned by the account) and **Delete account and data** (requires typing `DELETE`; removes the CRM rows and the account in one batch). Take an export before deleting — there is no undo.
- **Backups.** D1 [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) is the recovery path: 7 days of history on the Workers Free plan, 30 days on Paid.

### Automated deploys

`.github/workflows/ci.yml` runs `pnpm check`, `pnpm lint`, `pnpm test` and `pnpm build` on every pull request and push to `main`.

`.github/workflows/release-please.yml` runs Release Please on `main` using `release-please-config.json` and `.release-please-manifest.json` to maintain a release PR (`package.json` version and `CHANGELOG.md`) from Conventional Commits. Enable **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests** (or set a `RELEASE_PLEASE_TOKEN` repo secret) so the workflow can open release PRs.

Merging a release PR triggers `.github/workflows/deploy.yml`, which verifies, applies pending remote D1 migrations, and deploys the worker. You can also trigger `.github/workflows/deploy.yml` manually from GitHub Actions (**Run workflow**) or by pushing a `v*` tag.

To enable deploys on your own repository, add these Actions secrets/variables (Settings → Secrets and variables → Actions):

| Name                    | Type               | Value                                                                                        |
| ----------------------- | ------------------ | -------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | Secret             | An API token with the **Workers Scripts: Edit** and **D1: Edit** permissions                 |
| `CLOUDFLARE_ACCOUNT_ID` | Secret             | Your Cloudflare account id, shown on the dashboard's Workers overview page                   |
| `D1_DATABASE_ID`        | Secret or Variable | The `database_id` UUID from `wrangler d1 create daybook-db` (unless set in `wrangler.jsonc`) |

Without `CLOUDFLARE_API_TOKEN` the deploy job skips and only the checks run, which is what happens on forks. The checks need no Cloudflare access, but `pnpm build` validates the required environment variables, so the workflow supplies throwaway placeholder values. They are never inlined into the bundle: the worker reads its real configuration at runtime.

### Fork and self-host

Use this repository as a template rather than deploying a fork of someone else's instance. Every deployment needs its own D1 database, its own Google OAuth client, and its own secrets. Never commit `.env` or `.dev.vars`; `.svelte-kit/` inlines environment values at dev time and is gitignored.

## Project structure

```
src/routes/       pages and form actions; (app)/ is the signed-in area, plus login/ and logout/
src/lib/domain/   pure, client-safe domain logic (follow-up dates, templates) with tests
src/lib/server/   server-only code: auth, D1/Drizzle schema, CRM queries
messages/         translations (id.json, en.json)
drizzle/          SQL migrations applied by wrangler D1
```

See [AGENTS.md](AGENTS.md) for architecture and conventions, [PRODUCT.md](PRODUCT.md) for product context and [DESIGN.md](DESIGN.md) for the design system.

## License

[MIT](LICENSE)
