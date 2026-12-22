# Sealhand

Send files and payment details that only the right person can open, and prove they weren't changed.

Encryption happens in the browser. The server stores ciphertext and never receives a file key.

**Status: in development.** Nothing here is deployed or externally audited yet.

## Layout

| Path              | What it holds                                      |
| ----------------- | -------------------------------------------------- |
| `apps/web`        | React interface                                    |
| `apps/api`        | Cloudflare Worker that serves the API and the site |
| `packages/crypto` | Encryption, with no interface or network code      |
| `supabase`        | Database migrations and their tests                |
| `packages/shared` | Error codes and limits used by both sides          |

## Run it

Needs Node 22.12+, pnpm 12 and Docker (for the database tests).

```bash
pnpm install
pnpm check
pnpm test:db
pnpm dev
```

`pnpm test:interop` checks our files against the official [age](https://github.com/FiloSottile/age) tool.
It needs `AGE_BIN` set to an age 1.3+ binary.
