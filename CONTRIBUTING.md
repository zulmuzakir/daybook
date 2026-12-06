# Contributing

Thanks for taking a look. Daybook is a reference implementation of a follow-up CRM, meant to be
self-hosted rather than run as a public service.

## Setup

The full instructions are in [README.md](README.md). The short version:

```sh
pnpm install
cp .env.example .env     # fill in the five variables
pnpm db:migrate:local
pnpm dev
```

You need a Google OAuth client, and your own email in `ALLOWED_EMAILS`, or you cannot sign in. Put
`http://localhost:5173/api/auth/callback/google` in the OAuth client's authorized redirect URIs.

## Before pushing

```sh
pnpm check   # types
pnpm lint    # prettier + eslint
pnpm test    # vitest
```

CI runs the same commands on every pull request, plus `pnpm build`. A pull request should be green
before review.

## Conventions

[AGENTS.md](AGENTS.md) is the source of truth for architecture and code conventions: Svelte 5 runes
only, the `#lib` path alias, translations in both `messages/id.json` and `messages/en.json`, and
migrations generated with `pnpm db:generate`. Read it before a non-trivial change rather than
inferring the rules from a single file.

Formatting is Prettier's job, and the pre-commit hook runs `lint-staged` for changed files. Run
`pnpm format` if you are unsure.

## Branches and commits

- Branch from an up-to-date `main`: `feat/…`, `fix/…`, or `chore/…`. Keep branches short-lived.
- Use [Conventional Commits](https://www.conventionalcommits.org/) with a scope where it fits, for
  example `feat(orders): schedule the next follow-up`. Do not add a `Co-authored-by` trailer.
- `main` is the only long-lived branch and should stay deployable.

## Security

Never commit `.env`, `.dev.vars`, tokens, or any real customer data. If you spot a security issue,
report it privately as described in [SECURITY.md](SECURITY.md) instead of opening an issue.
