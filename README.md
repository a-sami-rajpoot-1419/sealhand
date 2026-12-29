# Sealhand

Send files and payment details that only the right person can open, and prove they weren't changed.

Encryption happens in the browser. The server stores ciphertext and never receives a file key.

**Live at [sealhand.abdulsamibinanwar.workers.dev](https://sealhand.abdulsamibinanwar.workers.dev).** It has not
been audited by an outside party yet.

## What it does

- **Files.** Encrypted in the browser with post-quantum hybrid keys. Links can expire, work once or need a
  password. No account needed.
- **Payment details.** Signed on the sender's device and confirmed by phone with six words. Warns when a
  known payee's account or key changes. It moves no money and does not verify who owns an account.
- **Inbox.** A personal link where anyone can send files that only its owner can open.
- **Receipts.** A signed note that a file was opened, in a public log that shows later changes. It does not
  show who opened it.
- **No lock-in.** Any file can be saved with its key and opened with the standard age tool.

## Read more

| Question                                      | Document                                        |
| --------------------------------------------- | ----------------------------------------------- |
| How do the parts fit together?                | [Architecture](docs/architecture.md)            |
| What does it protect from, and where not?     | [Threat model and limits](docs/threat-model.md) |
| How exactly does the encryption work?         | [Encryption specification](docs/crypto-spec.md) |
| What did our own review find?                 | [Security review](docs/security-review.md)      |
| How do I run a live site, and make backups?   | [Operations](docs/operations.md)                |
| Which requests does the API know?             | [API](docs/api.md)                              |
| How do I change public pages and legal texts? | [Publishing](docs/publishing.md)                |
| Why was it built like this?                   | [Case study](docs/case-study.md)                |
| What may come next?                           | [Roadmap](docs/roadmap.md)                      |

Found a security problem? See [SECURITY.md](SECURITY.md). Want to help? See [CONTRIBUTING.md](CONTRIBUTING.md).

## How fast it is

Sealing the largest file you can send takes 0.9 to 1.5 seconds on a laptop, depending on the browser. A
native program is many times faster. hat.sh is faster for files of hundreds of megabytes, and in the
engine of Safari already at 50 MB. All numbers, also the bad ones, are in
[docs/benchmarks.md](docs/benchmarks.md), and `pnpm bench` repeats the main ones in about a minute.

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
pnpm test:extension # the browser extension, in Chromium and in the installed Firefox
pnpm test:audit   # speed, accessibility and search scores of the public pages, at least 95 each
```

`pnpm test:db` also tests backups when `AGE_BIN` is set. `pnpm test:interop` checks our files against the official [age](https://github.com/FiloSottile/age) tool.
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

## License and citation

Copyright 2026 Abdul Sami. The code, documents and benchmark data are under the [Apache License 2.0](LICENSE).
You may use, change and share them, also commercially, if you keep the license and the [notice](NOTICE). The
license does not cover the name Sealhand or its logo. Packages we depend on keep their own licenses.

To cite Sealhand, use "Cite this repository" on GitHub or [CITATION.cff](CITATION.cff). For the benchmark, also
name the date and the commit at the top of [docs/benchmarks.md](docs/benchmarks.md), because the numbers belong
to that code and that computer.
