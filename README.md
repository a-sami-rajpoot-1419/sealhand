# Sealhand

Send files and payment details that only the right person can open, and prove they weren't changed.

Encryption happens in the browser. The server stores ciphertext and never receives a file key.

**Status: in development.** Nothing here is deployed or externally audited yet.

## Layout

| Path              | What it holds                                      |
| ----------------- | -------------------------------------------------- |
| `apps/web`        | React interface                                    |
| `apps/api`        | Cloudflare Worker that serves the API and the site |
| `packages/shared` | Error codes and limits used by both sides          |

## Run it

Needs Node 22.12+ and pnpm 12.

```bash
pnpm install
pnpm check
pnpm dev
```
