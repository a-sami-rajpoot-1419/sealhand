# Sealhand

Send files and payment details that only the right person can open, and prove they weren't changed.

Encryption happens in the browser. The server stores ciphertext and never receives a file key.

**Status: in development.** Nothing here is deployed or externally audited yet.

## What it does

- **Files.** Encrypted in the browser with post-quantum hybrid keys. Links can expire, work once or need a
  password. No account needed.
- **Payment details.** Signed on the sender's device and confirmed by phone with six words. Warns when a
  known payee's account or key changes. It moves no money and does not verify who owns an account.
- **Inbox.** A personal link where anyone can send files that only its owner can open.
- **Receipts.** A signed note that a file was opened, in a public log that shows later changes. It does not
  show who opened it.
- **No lock-in.** Any file can be saved with its key and opened with the standard age tool.

How each part works, and what it does not protect against: [docs/crypto-spec.md](docs/crypto-spec.md).
What our own security review found, and the risks we accept: [docs/security-review.md](docs/security-review.md).

## Layout

| Path              | What it holds                                      |
| ----------------- | -------------------------------------------------- |
| `apps/web`        | React interface                                    |
| `apps/api`        | Cloudflare Worker that serves the API and the site |
| `packages/crypto` | Encryption, with no interface or network code      |
| `supabase`        | Database migrations and their tests                |
| `packages/shared` | Error codes and limits used by both sides          |
| `e2e`             | Browser, whole-system and load tests               |

## Run it

Needs Node 22.18+, pnpm 12, Docker and the
[Supabase CLI](https://supabase.com/docs/guides/local-development).

```bash
pnpm install
supabase start              # local database, storage, sign-in and test inbox
scripts/setup-local.sh      # writes the local .env files
pnpm dev
```

## Check it

```bash
pnpm check        # lint, format, types, unit tests, build
pnpm test:db      # permissions, quotas and races on a temporary Postgres
pnpm test:stack   # whole journeys on the local stack
pnpm test:load    # the local stack under pressure, about 40 seconds
pnpm test:e2e     # real browsers against the built site. First: pnpm --filter @sealhand/e2e exec playwright install
pnpm test:audit   # speed, accessibility and search scores of the public pages, at least 95 each
```

`pnpm test:interop` checks our files against the official [age](https://github.com/FiloSottile/age) tool.
It needs `AGE_BIN` set to an age 1.3+ binary. With `AGE_BIN` set, `pnpm test:e2e` also opens a copy saved
from the site.

`pnpm test:audit` checks the last build. It needs `LIGHTHOUSE_BIN` set to a copy of
[Lighthouse](https://github.com/GoogleChrome/lighthouse) 13.

## Before a release

```bash
pnpm release:check
```

It fails while something is still a placeholder: the operator's name and contact, the site's address or the
production database. How to publish new terms: [docs/publishing.md](docs/publishing.md).
